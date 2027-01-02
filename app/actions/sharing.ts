"use server";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { shareSettingsSchema, sharedCvSchema, snapshotFingerprint, type CvShare } from "@/lib/career/sharing";
import { getSharingFeatureFlags } from "@/lib/sharing/feature-flags";
import { hashPasscode, isValidPasscodeInput } from "@/lib/sharing/passcode";

const v2Fields = "id,token,label,active,updated_at,published_at,settings,fingerprint,expires_at,passcode_hash,passcode_version,analytics_started_at";
const v1Fields = "id,token,label,active,updated_at,published_at,settings,fingerprint";
const legacyFields = "id,token,label,active,updated_at";
const missingColumn = (error: { code?: string } | null) => error?.code === "42703" || error?.code === "PGRST204";
const failure = "Sharing could not be saved. Check your connection and the database migration.";

/** A stored link as the owner sees it; passcode_hash is reduced to a boolean and never sent to the client. */
function shareFromRow(row: Record<string, unknown>): CvShare {
  const settings = shareSettingsSchema.safeParse(row.settings);
  return {
    id: String(row.id),
    token: String(row.token),
    label: String(row.label ?? ""),
    active: row.active === true,
    updated_at: String(row.updated_at ?? ""),
    published_at: typeof row.published_at === "string" ? row.published_at : undefined,
    settings: settings.success ? settings.data : null,
    fingerprint: typeof row.fingerprint === "string" ? row.fingerprint : "",
    expires_at: typeof row.expires_at === "string" ? row.expires_at : null,
    has_passcode: typeof row.passcode_hash === "string" && row.passcode_hash.length > 0,
    passcode_version: typeof row.passcode_version === "number" ? row.passcode_version : 0,
    analytics_started_at: typeof row.analytics_started_at === "string" ? row.analytics_started_at : null,
  };
}

function parseOptionalExpiry(raw: string | null | undefined): { ok: true; value: string | null } | { ok: false } {
  if (raw === undefined || raw === null || raw === "") return { ok: true, value: null };
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms) || ms <= Date.now()) return { ok: false };
  return { ok: true, value: new Date(ms).toISOString() };
}

export async function listCvShares(): Promise<{ ok: true; shares: CvShare[] } | { ok: false; error: string }> {
  try {
    const client = await createClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) return { ok: false, error: "Please sign in again." };
    const list = (columns: string) =>
      client.from("shared_cvs").select(columns).eq("user_id", auth.user.id).order("updated_at", { ascending: false });
    let result = await list(v2Fields);
    if (missingColumn(result.error)) result = await list(v1Fields);
    if (missingColumn(result.error)) result = await list(legacyFields);
    if (result.error) return { ok: false, error: failure };
    return { ok: true, shares: ((result.data ?? []) as unknown as Record<string, unknown>[]).map(shareFromRow) };
  } catch {
    return { ok: false, error: failure };
  }
}

/** Re-checks the live server state of a single share before handing out its URL in the Share Hub. */
export async function checkCvShareStatus(id: string): Promise<{ ok: true; share: CvShare | null } | { ok: false; error: string }> {
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: failure };
  try {
    const client = await createClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) return { ok: false, error: "Please sign in again." };
    const read = (columns: string) =>
      client.from("shared_cvs").select(columns).eq("id", id).eq("user_id", auth.user.id).maybeSingle();
    let result = await read(v2Fields);
    if (missingColumn(result.error)) result = await read(v1Fields);
    if (missingColumn(result.error)) result = await read(legacyFields);
    if (result.error) return { ok: false, error: failure };
    return { ok: true, share: result.data ? shareFromRow(result.data as unknown as Record<string, unknown>) : null };
  } catch {
    return { ok: false, error: failure };
  }
}

/**
 * Creates a link, or replaces the version an existing link shows (same token).
 * Supports optional expiration and hashed access passcode when their feature flags are enabled.
 */
export async function publishCv(input: unknown): Promise<{ ok: true; share: CvShare } | { ok: false; error: string }> {
  const parsed = z
    .object({
      id: z.string().uuid().optional(),
      label: z.string().trim().min(1).max(120),
      snapshot: sharedCvSchema,
      settings: shareSettingsSchema.optional(),
      expiresAt: z.string().nullable().optional(),
      passcode: z.string().max(64).optional(),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the shared documents name and content." };
  try {
    const client = await createClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) return { ok: false, error: "Please sign in again." };
    const flags = getSharingFeatureFlags();
    const { id, label, snapshot, settings, expiresAt, passcode } = parsed.data;
    const now = new Date().toISOString();

    const expiryCheck = flags.shareExpiryEnabled ? parseOptionalExpiry(expiresAt) : { ok: true as const, value: null };
    if (!expiryCheck.ok) return { ok: false, error: "Choose an expiration date in the future." };

    let passcodeFields: Record<string, unknown> = {};
    if (flags.sharePasscodeEnabled && passcode && passcode.trim()) {
      if (!isValidPasscodeInput(passcode)) {
        return { ok: false, error: "The access code must contain between 4 and 64 characters." };
      }
      passcodeFields = { passcode_hash: hashPasscode(passcode), passcode_version: 1 };
    }

    const legacy = { label, snapshot, updated_at: now };
    const v1 = { ...legacy, published_at: now, settings: settings ?? {}, fingerprint: settings ? snapshotFingerprint(snapshot) : "" };
    const v2: Record<string, unknown> = {
      ...v1,
      ...(expiresAt !== undefined && flags.shareExpiryEnabled ? { expires_at: expiryCheck.value } : {}),
      ...(!id ? { analytics_started_at: now, ...passcodeFields } : {}),
    };

    const save = (row: Record<string, unknown>, columns: string) =>
      id
        ? client.from("shared_cvs").update(row).eq("id", id).eq("user_id", auth.user.id).select(columns).single()
        : client
            .from("shared_cvs")
            .insert({ ...row, user_id: auth.user.id, token: randomBytes(32).toString("hex") })
            .select(columns)
            .single();

    let result = await save(v2, v2Fields);
    if (missingColumn(result.error)) result = await save(v1, v1Fields);
    if (missingColumn(result.error)) result = await save(legacy, legacyFields);
    return result.error
      ? { ok: false, error: failure }
      : { ok: true, share: shareFromRow(result.data as unknown as Record<string, unknown>) };
  } catch {
    return { ok: false, error: failure };
  }
}

export async function renameCvShare(id: string, rawLabel: string): Promise<{ ok: true; share: CvShare } | { ok: false; error: string }> {
  const parsed = z.object({ id: z.string().uuid(), label: z.string().trim().min(1).max(120) }).safeParse({ id, label: rawLabel });
  if (!parsed.success) return { ok: false, error: "Check the link name." };
  try {
    const client = await createClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) return { ok: false, error: "Please sign in again." };
    const run = (columns: string) =>
      client
        .from("shared_cvs")
        .update({ label: parsed.data.label, updated_at: new Date().toISOString() })
        .eq("id", parsed.data.id)
        .eq("user_id", auth.user.id)
        .select(columns)
        .single();
    let result = await run(v2Fields);
    if (missingColumn(result.error)) result = await run(v1Fields);
    if (missingColumn(result.error)) result = await run(legacyFields);
    return result.error
      ? { ok: false, error: failure }
      : { ok: true, share: shareFromRow(result.data as unknown as Record<string, unknown>) };
  } catch {
    return { ok: false, error: failure };
  }
}

export async function updateCvShareAccess(input: {
  id: string;
  expiresAt?: string | null;
  passcodeAction?: "keep" | "set" | "clear";
  passcode?: string;
}): Promise<{ ok: true; share: CvShare } | { ok: false; error: string }> {
  const parsed = z
    .object({
      id: z.string().uuid(),
      expiresAt: z.string().nullable().optional(),
      passcodeAction: z.enum(["keep", "set", "clear"]).default("keep"),
      passcode: z.string().max(64).optional(),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid access settings." };
  try {
    const client = await createClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) return { ok: false, error: "Please sign in again." };
    const flags = getSharingFeatureFlags();

    const current = await client
      .from("shared_cvs")
      .select("id,passcode_version")
      .eq("id", parsed.data.id)
      .eq("user_id", auth.user.id)
      .maybeSingle();
    if (current.error || !current.data) return { ok: false, error: failure };

    const updateRow: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (parsed.data.expiresAt !== undefined && flags.shareExpiryEnabled) {
      const check = parseOptionalExpiry(parsed.data.expiresAt);
      if (!check.ok) return { ok: false, error: "Choose an expiration date in the future." };
      updateRow.expires_at = check.value;
    }

    const currentVersion = typeof current.data.passcode_version === "number" ? current.data.passcode_version : 0;
    if (flags.sharePasscodeEnabled && parsed.data.passcodeAction === "set") {
      if (!parsed.data.passcode || !isValidPasscodeInput(parsed.data.passcode)) {
        return { ok: false, error: "The access code must contain between 4 and 64 characters." };
      }
      updateRow.passcode_hash = hashPasscode(parsed.data.passcode);
      updateRow.passcode_version = currentVersion + 1;
    } else if (flags.sharePasscodeEnabled && parsed.data.passcodeAction === "clear") {
      updateRow.passcode_hash = null;
      updateRow.passcode_version = currentVersion + 1;
    }

    const result = await client
      .from("shared_cvs")
      .update(updateRow)
      .eq("id", parsed.data.id)
      .eq("user_id", auth.user.id)
      .select(v2Fields)
      .single();
    if (result.error) return { ok: false, error: failure };
    return { ok: true, share: shareFromRow(result.data as unknown as Record<string, unknown>) };
  } catch {
    return { ok: false, error: failure };
  }
}

async function setCvShareActive(id: string, active: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: failure };
  try {
    const client = await createClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) return { ok: false, error: "Please sign in again." };
    if (active) {
      // Never auto-reactivate an expired link; owner must explicitly extend expiry first.
      const check = await client
        .from("shared_cvs")
        .select("expires_at")
        .eq("id", id)
        .eq("user_id", auth.user.id)
        .maybeSingle();
      if (!missingColumn(check.error) && check.data && typeof check.data.expires_at === "string") {
        const expMs = Date.parse(check.data.expires_at);
        if (Number.isFinite(expMs) && expMs <= Date.now()) {
          return { ok: false, error: "This link has expired. Extend its expiration date in Manage access or create a new link." };
        }
      }
    }
    const { error } = await client
      .from("shared_cvs")
      .update({ active, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", auth.user.id)
      .select("id")
      .single();
    return error ? { ok: false, error: failure } : { ok: true };
  } catch {
    return { ok: false, error: failure };
  }
}

/** Changes access only: the token, published snapshot and publication date stay unchanged. */
export async function deactivateCvShare(id: string) {
  return setCvShareActive(id, false);
}
export async function reactivateCvShare(id: string) {
  return setCvShareActive(id, true);
}
