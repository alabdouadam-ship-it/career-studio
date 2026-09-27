import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { careerDataFromRows } from "./rows";
import type { CareerData } from "./types";

type Seed = { name: string; email: string };

// Loads every career record of the signed-in user. RLS limits each query to
// the caller's rows; the explicit user filter keeps the queries index-friendly.
export async function loadCareerData(supabase: SupabaseClient, userId: string, seed: Seed): Promise<CareerData> {
  const byUser = <T extends string>(table: T, columns: string) =>
    supabase.from(table).select(columns).eq("user_id", userId);
  const [profile, experiences, education, skills, credentials, hobbies, experienceSkills, latestImport] = await Promise.all([
    byUser("career_profiles", "name, title, email, phone, location, website, linkedin, summary").maybeSingle(),
    byUser("experiences", "id, role, company, location, start_date, end_date, is_current, description, notes, position, source_import_id").order("position"),
    byUser("education", "id, qualification, institution, location, start_date, end_date, details, notes, position, source_import_id").order("position"),
    byUser("skills", "id, name, category, notes, position, source_import_id").order("position"),
    byUser("credentials", "id, name, issuer, type, issue_date, expiry_date, credential_id, url, notes, position, source_import_id").order("position"),
    byUser("hobbies", "id, kind, name, details, show_on_cv, notes, position, source_import_id").order("position"),
    byUser("experience_skills", "experience_id, skill_id, position").order("position"),
    byUser("cv_imports", "file_name, extracted_text, unassigned_text").order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const failed = [profile, experiences, education, skills, credentials, hobbies, experienceSkills, latestImport].find((result) => result.error);
  if (failed?.error) throw new Error(`Career data could not be loaded (${failed.error.code ?? "unknown"}).`);

  let profileRow: unknown = profile.data;
  if (!profileRow) {
    // First visit: the profile starts with the Google account's name and email.
    const created = await supabase
      .from("career_profiles")
      .upsert({ user_id: userId, name: seed.name.slice(0, 200), email: seed.email.slice(0, 320) }, { onConflict: "user_id", ignoreDuplicates: true })
      .select("name, title, email, phone, location, website, linkedin, summary")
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
