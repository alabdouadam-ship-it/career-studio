import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { redactForLog } from "../safe-log";
import { careerDataFromRows, cvImportSummaryFromRow } from "./rows";
import type { CareerData, CvImportSummary } from "./types";
import {
  APPLICATION_COLUMNS,
  APPLICATION_SUMMARY_COLUMNS,
  applicationFromRow,
  isMissingColumn,
  legacyApplicationColumns,
  summaryFromRow,
  withoutColumn,
  type Application,
  type ApplicationSummary,
} from "./applications";
import { HISTORY_SUMMARY_COLUMNS, historySummaryFromRow, type HistorySummary } from "./history";

// Every CV import (newest first): date, file name, and method. Texts load on demand.
export async function loadCvImports(supabase: SupabaseClient, userId: string, strict = false): Promise<CvImportSummary[]> {
  const { data, error } = await supabase
    .from("cv_imports")
    .select("id, file_name, method, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) {
    console.error(`CV imports could not be loaded (${error.code ?? "unknown"}).`);
    if (strict) throw new Error("IMPORTS_UNAVAILABLE");
    return [];
  }
  return (data ?? []).flatMap((row) => cvImportSummaryFromRow(row) ?? []);
}

// The most recent history entries (newest first); details load on demand.
// History is secondary: if it cannot load (e.g. its migration is not applied
// yet), the workspace still opens with an empty history instead of failing.
export async function loadHistory(supabase: SupabaseClient, userId: string, strict = false): Promise<HistorySummary[]> {
  const { data, error } = await supabase
    .from("application_events")
    .select(HISTORY_SUMMARY_COLUMNS)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) {
    console.error(`History could not be loaded (${error.code ?? "unknown"}).`);
    if (strict) throw new Error("HISTORY_UNAVAILABLE");
    return [];
  }
  return (data ?? []).flatMap((row) => historySummaryFromRow(row) ?? []);
}

export async function loadApplicationSummariesOnly(
  supabase: SupabaseClient,
  userId: string,
): Promise<ApplicationSummary[]> {
  // Until the latest application migrations are applied, their columns are
  // missing (Postgres 42703); load without them so the workspace still opens.
  const list = async (columns: string) => supabase
    .from("applications")
    .select(columns)
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(200);
  let listed = await list(APPLICATION_SUMMARY_COLUMNS);
  if (listed.error?.code === "42703") {
    console.error("Application columns are missing; apply the latest Supabase migrations.");
    listed = await list(legacyApplicationColumns(APPLICATION_SUMMARY_COLUMNS));
  }
  if (listed.error) throw loadFailure("Applications", listed.error);
  return ((listed.data ?? []) as unknown[]).flatMap((row) => summaryFromRow(row) ?? []);
}

// Lists the user's applications (newest first) and loads the most recent one,
// so the document studio reopens where the user left off.
export async function loadApplications(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ summaries: ApplicationSummary[]; latest: Application | null }> {
  const summaries = await loadApplicationSummariesOnly(supabase, userId);
  if (!summaries.length) return { summaries, latest: null };
  return { summaries, latest: await loadApplicationRow(supabase, summaries[0].id) };
}

export type LoadRowOutcome<T> =
  | { ok: true; data: T; updatedAt: string }
  | { ok: false; reason: "session" | "not_found" | "network"; code?: string };

/** One full application with typed failure reason; falls back to older columns until latest migrations are applied. */
export async function loadApplicationRowResult(
  supabase: SupabaseClient,
  id: string,
): Promise<LoadRowOutcome<Application>> {
  const select = (columns: string) => {
    const withUpdatedAt: string = `${columns}, updated_at`;
    return supabase.from("applications").select(withUpdatedAt).eq("id", id).maybeSingle();
  };
  let result = await select(APPLICATION_COLUMNS);
  if (result.error?.code === "42703") result = await select(withoutColumn(APPLICATION_COLUMNS, "letter_confirmations"));
  if (result.error?.code === "42703") result = await select(withoutColumn(withoutColumn(APPLICATION_COLUMNS, "letter_confirmations"), "cv_layout"));
  // Only the newest column missing: keep the name and QR setting.
  if (result.error?.code === "42703") result = await select(withoutColumn(withoutColumn(withoutColumn(APPLICATION_COLUMNS, "letter_confirmations"), "cv_layout"), "document_language"));
  if (result.error?.code === "42703") result = await select(legacyApplicationColumns(APPLICATION_COLUMNS));
  if (result.error) {
    const code = result.error.code;
    return {
      ok: false,
      reason: SESSION_CODES.has(code ?? "") ? "session" : "network",
      code,
    };
  }
  const app = applicationFromRow(result.data);
  if (!app) return { ok: false, reason: "not_found" };
  const rawRow = result.data as unknown as { updated_at?: unknown } | null;
  const updatedAt = typeof rawRow?.updated_at === "string" ? rawRow.updated_at : "";
  return { ok: true, data: app, updatedAt };
}

/** One full application; falls back to the older columns until the latest migrations are applied. */
export async function loadApplicationRow(supabase: SupabaseClient, id: string): Promise<Application | null> {
  const res = await loadApplicationRowResult(supabase, id);
  return res.ok ? res.data : null;
}

/**
 * Creates or updates an application row. Until the document language
 * migration is applied, the row is saved without that column, so saving
 * keeps working (documents then follow the stored default, French).
 */
export async function upsertApplicationRow(supabase: SupabaseClient, row: Record<string, unknown>) {
  let saved = await supabase.from("applications").upsert(row, { onConflict: "id" }).select("updated_at").maybeSingle();
  if (isMissingColumn(saved.error) && "letter_confirmations" in row) {
    console.error("applications.letter_confirmations is missing; apply the latest Supabase migrations.");
    const withoutConf = { ...row };
    delete withoutConf.letter_confirmations;
    saved = await supabase.from("applications").upsert(withoutConf, { onConflict: "id" }).select("updated_at").maybeSingle();
    if (!isMissingColumn(saved.error) || !("document_language" in withoutConf)) return saved;
    console.error("applications.document_language is missing; apply the latest Supabase migrations.");
    const legacy = { ...withoutConf };
    delete legacy.document_language;
    return supabase.from("applications").upsert(legacy, { onConflict: "id" }).select("updated_at").maybeSingle();
  }
  if (!isMissingColumn(saved.error) || !("document_language" in row)) return saved;
  console.error("applications.document_language is missing; apply the latest Supabase migrations.");
  const legacy = { ...row };
  delete legacy.document_language;
  return supabase.from("applications").upsert(legacy, { onConflict: "id" }).select("updated_at").maybeSingle();
}

/**
 * Conditionally updates an existing application row only if its server updated_at
 * still matches expectedUpdatedAt (optimistic concurrency control).
 */
export async function updateApplicationRowChecked(
  supabase: SupabaseClient,
  row: Record<string, unknown>,
  userId: string,
  expectedUpdatedAt: string,
) {
  const payload = { ...row };
  const run = (data: Record<string, unknown>) =>
    supabase
      .from("applications")
      .update(data)
      .eq("id", String(row.id))
      .eq("user_id", userId)
      .eq("updated_at", expectedUpdatedAt)
      .select("updated_at")
      .maybeSingle();
  let saved = await run(payload);
  if (isMissingColumn(saved.error) && "letter_confirmations" in payload) {
    console.error("applications.letter_confirmations is missing; apply the latest Supabase migrations.");
    const withoutConf = { ...payload };
    delete withoutConf.letter_confirmations;
    saved = await run(withoutConf);
    if (!isMissingColumn(saved.error) || !("document_language" in withoutConf)) return saved;
    console.error("applications.document_language is missing; apply the latest Supabase migrations.");
    const legacy = { ...withoutConf };
    delete legacy.document_language;
    return run(legacy);
  }
  if (!isMissingColumn(saved.error) || !("document_language" in payload)) return saved;
  console.error("applications.document_language is missing; apply the latest Supabase migrations.");
  const legacy = { ...payload };
  delete legacy.document_language;
  return run(legacy);
}

type Seed = { name: string; email: string };

/** The database refused the session token (PostgREST PGRST301/PGRST303): signing in again is needed. */
export class SessionRejectedError extends Error {
  constructor(reason: string) {
    super("The database refused the session: " + reason);
    this.name = "SessionRejectedError";
  }
}

const SESSION_CODES = new Set(["PGRST301", "PGRST303"]);

/** A load error, as a session problem when the token was refused. The reason is logged, never the token. */
function loadFailure(what: string, error: { code?: string; message?: string }) {
  if (SESSION_CODES.has(error.code ?? "")) {
    const safeMsg = redactForLog(error.message ?? "no details", 140);
    console.error(`${what}: session token refused (${error.code}: ${safeMsg}).`);
    return new SessionRejectedError(`${error.code}: ${safeMsg}`);
  }
  return new Error(`${what} could not be loaded (${error.code ?? "unknown"}).`);
}

// Loads every career record of the signed-in user. RLS limits each query to
// the caller's rows; the explicit user filter keeps the queries index-friendly.
export async function loadCareerData(supabase: SupabaseClient, userId: string, seed: Seed): Promise<CareerData> {
  const byUser = <T extends string>(table: T, columns: string) =>
    supabase.from(table).select(columns).eq("user_id", userId);
  const load = (meta: string) => Promise.all([
    byUser("career_profiles", "name, title, email, phone, location, website, linkedin, summary, driving_license").maybeSingle(),
    byUser("experiences", `id, role, company, location, start_date, end_date, is_current, show_on_cv, description, ${meta}`).order("position"),
    byUser("education", `id, qualification, institution, location, start_date, end_date, details, ${meta}`).order("position"),
    byUser("skills", `id, name, category, ${meta}`).order("position"),
    byUser("credentials", `id, name, issuer, type, issue_date, expiry_date, credential_id, url, ${meta}`).order("position"),
    byUser("hobbies", `id, kind, name, details, show_on_cv, ${meta}`).order("position"),
    byUser("experience_skills", "experience_id, skill_id, position").order("position"),
    byUser("cv_imports", "file_name, extracted_text, unassigned_text").order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  let results = await load("notes, position, source_import_id, edited_at");
  // Until the cv_reimport migration is applied, edited_at is missing (Postgres 42703).
  if (results.some((result) => result.error?.code === "42703")) {
    console.error("edited_at is missing; apply the latest Supabase migration.");
    results = await load("notes, position, source_import_id");
  }
  const [profile, experiences, education, skills, credentials, hobbies, experienceSkills, latestImport] = results;
  const failed = results.find((result) => result.error);
  if (failed?.error) throw loadFailure("Career data", failed.error);

  let profileRow: unknown = profile.data;
  if (!profileRow) {
    // First visit: the profile starts with the Google account's name and email.
    const created = await supabase
      .from("career_profiles")
      .upsert({ user_id: userId, name: seed.name.slice(0, 200), email: seed.email.slice(0, 320) }, { onConflict: "user_id", ignoreDuplicates: true })
      .select("name, title, email, phone, location, website, linkedin, summary, driving_license")
      .maybeSingle();
    profileRow = created.data ?? { name: seed.name, email: seed.email };
  }

  return careerDataFromRows({
    profile: profileRow,
    experiences: experiences.data,
    education: education.data,
    skills: skills.data,
    credentials: credentials.data,
    hobbies: hobbies.data,
    experienceSkills: experienceSkills.data,
    latestImport: latestImport.data,
  });
}
