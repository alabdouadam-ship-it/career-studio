import { z } from "zod";
import { EMPTY_PROFILE, HOBBY_KINDS, type CareerData, type CvImportSummary } from "./types.ts";

// ---------------------------------------------------------------------------
// Database rows → app data. Rows are parsed leniently so that a missing or
// null column never breaks the workspace.

const str = z.preprocess((value) => (typeof value === "string" ? value : ""), z.string());
const bool = z.preprocess((value) => value === true, z.boolean());
const int = z.preprocess((value) => (typeof value === "number" && Number.isFinite(value) ? value : 0), z.number());
const nullableId = z.preprocess((value) => (typeof value === "string" ? value : null), z.string().nullable());
const rows = <T extends z.ZodTypeAny>(row: T) => z.preprocess((value) => (Array.isArray(value) ? value : []), z.array(row));

const profileRow = z.object({
  driving_license: str,
  name: str, title: str, email: str, phone: str, location: str, website: str, linkedin: str, summary: str,
}).transform(({driving_license,...rest})=>({...rest,drivingLicense:driving_license}));
const meta = {
  id: z.string(), notes: str, position: int, source_import_id: nullableId,
  edited_at: z.preprocess((value) => (typeof value === "string" ? value : null), z.string().nullable()),
};
const experienceRow = z.object({
  show_on_cv: z.boolean().optional(),
  ...meta, role: str, company: str, location: str, start_date: str, end_date: str, is_current: bool, description: str,
});
const educationRow = z.object({
  ...meta, qualification: str, institution: str, location: str, start_date: str, end_date: str, details: str,
});
const skillRow = z.object({ ...meta, name: str, category: str });
const credentialRow = z.object({
  ...meta, name: str, issuer: str, type: str, issue_date: str, expiry_date: str, credential_id: str, url: str,
});
const hobbyRow = z.object({
  ...meta, name: str, details: str, show_on_cv: bool,
  kind: z.preprocess((value) => (HOBBY_KINDS.includes(value as never) ? value : "hobby"), z.enum(HOBBY_KINDS)),
});
const linkRow = z.object({ experience_id: z.string(), skill_id: z.string(), position: int });
const importRow = z.object({ file_name: str, extracted_text: str, unassigned_text: str });

export type CareerRows = {
  profile: unknown;
  experiences: unknown;
  education: unknown;
  skills: unknown;
  credentials: unknown;
  hobbies: unknown;
  experienceSkills: unknown;
  latestImport: unknown;
};

const byPosition = <T extends { position: number }>(items: T[]) => [...items].sort((a, b) => a.position - b.position);

export function cvImportSummaryFromRow(row: unknown): CvImportSummary | null {
  const parsed = z.object({
    id: z.string(), file_name: str, created_at: str,
    method: z.preprocess((value) => (value === "rules" ? "rules" : "ai"), z.enum(["ai", "rules"])),
  }).safeParse(row);
  return parsed.success
    ? { id: parsed.data.id, fileName: parsed.data.file_name, method: parsed.data.method, createdAt: parsed.data.created_at }
    : null;
}

export function careerDataFromRows(input: CareerRows): CareerData {
  const profile = profileRow.safeParse(input.profile);
  const skills = byPosition(rows(skillRow).parse(input.skills));
  const skillNames = new Map(skills.map((skill) => [skill.id, skill.name]));
  const links = byPosition(rows(linkRow).parse(input.experienceSkills));
  const latestImport = importRow.safeParse(input.latestImport);
  return {
    profile: profile.success ? { ...EMPTY_PROFILE, ...profile.data } : EMPTY_PROFILE,
    experiences: byPosition(rows(experienceRow).parse(input.experiences)).map((row) => ({
      ...(row.show_on_cv === false ? {showOnCv:false} : {}),
      id: row.id, role: row.role, company: row.company, location: row.location, startDate: row.start_date,
      endDate: row.end_date, current: row.is_current, description: row.description, notes: row.notes,
      sourceImportId: row.source_import_id, edited: row.edited_at !== null,
      skills: links.filter((link) => link.experience_id === row.id).flatMap((link) => skillNames.get(link.skill_id) ?? []),
    })),
    education: byPosition(rows(educationRow).parse(input.education)).map((row) => ({
      id: row.id, qualification: row.qualification, institution: row.institution, location: row.location,
      startDate: row.start_date, endDate: row.end_date, details: row.details, notes: row.notes,
      sourceImportId: row.source_import_id, edited: row.edited_at !== null,
    })),
    skills: skills.map((row) => ({
      id: row.id, name: row.name, category: row.category, notes: row.notes, sourceImportId: row.source_import_id, edited: row.edited_at !== null,
    })),
    credentials: byPosition(rows(credentialRow).parse(input.credentials)).map((row) => ({
      id: row.id, name: row.name, issuer: row.issuer, type: row.type, issueDate: row.issue_date,
      expiryDate: row.expiry_date, credentialId: row.credential_id, url: row.url, notes: row.notes,
      sourceImportId: row.source_import_id, edited: row.edited_at !== null,
    })),
    hobbies: byPosition(rows(hobbyRow).parse(input.hobbies)).map((row) => ({
      id: row.id, name: row.name, details: row.details, showOnCv: row.show_on_cv, kind: row.kind, notes: row.notes,
      sourceImportId: row.source_import_id, edited: row.edited_at !== null,
    })),
    importedText: latestImport.success ? latestImport.data.extracted_text : "",
    importedFileName: latestImport.success ? latestImport.data.file_name : "",
    unassignedText: latestImport.success ? latestImport.data.unassigned_text : "",
  };
}

// ---------------------------------------------------------------------------
// App changes → validated input → RPC payload. Limits mirror the database
// check constraints so invalid input is rejected before reaching Postgres.

const uuid = z.string().uuid();
const field = (max: number) => z.string().max(max).default("");
const required = (max: number) => z.string().trim().min(1).max(max);
const position = z.number().int().min(0).max(100000);
const sourceImportId = uuid.nullable().optional();
// true marks the record as changed by hand; false leaves its edited state unchanged.
const edited = z.boolean().default(false);
const MAX_ITEMS = 500;

const profileInput = z.object({
  drivingLicense: z.string().trim().max(80).optional(),
  name: field(200), title: field(200), email: field(320), phone: field(80),
  location: field(200), website: field(500), linkedin: field(500), summary: field(6000),
});

export const careerChangesSchema = z.object({
  cvImport: z.object({
    id: uuid, fileName: field(300), method: z.enum(["ai", "rules"]),
    extractedText: z.string().max(500000), unassignedText: field(100000),
  }).optional(),
  profile: profileInput.optional(),
  experiences: z.array(z.object({
    id: uuid, role: field(200), company: field(200), location: field(200), startDate: field(60), endDate: field(60),
    showOnCv: z.boolean().optional(),
    current: z.boolean().default(false), description: field(10000), notes: field(10000), position, sourceImportId, edited,
  })).max(MAX_ITEMS).optional(),
  education: z.array(z.object({
    id: uuid, qualification: field(300), institution: field(200), location: field(200), startDate: field(60),
    endDate: field(60), details: field(6000), notes: field(10000), position, sourceImportId, edited,
  })).max(MAX_ITEMS).optional(),
  skills: z.array(z.object({
    id: uuid, name: required(120), category: field(80), notes: field(4000), position, sourceImportId, edited,
  })).max(MAX_ITEMS).optional(),
  credentials: z.array(z.object({
    id: uuid, name: field(300), issuer: field(200), type: field(80), issueDate: field(60), expiryDate: field(60),
    credentialId: field(120), url: field(500), notes: field(10000), position, sourceImportId, edited,
  })).max(MAX_ITEMS).optional(),
  hobbies: z.array(z.object({
    id: uuid, name: required(200), details: field(2000), showOnCv: z.boolean().default(false),
    kind: z.enum(HOBBY_KINDS).default("hobby"), notes: field(4000), position, sourceImportId, edited,
  })).max(MAX_ITEMS).optional(),
  experienceSkills: z.array(z.object({ experienceId: uuid, skillIds: z.array(uuid).max(200) })).max(MAX_ITEMS).optional(),
  deletes: z.object({
    experiences: z.array(uuid).max(MAX_ITEMS).optional(),
    education: z.array(uuid).max(MAX_ITEMS).optional(),
    skills: z.array(uuid).max(MAX_ITEMS).optional(),
    credentials: z.array(uuid).max(MAX_ITEMS).optional(),
    hobbies: z.array(uuid).max(MAX_ITEMS).optional(),
  }).optional(),
});
export type ValidCareerChanges = z.infer<typeof careerChangesSchema>;

/** Converts validated changes to the snake_case payload of save_career_records. */
export function toRpcPayload(changes: ValidCareerChanges): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  const source = (value: string | null | undefined) => value ?? null;
  if (changes.cvImport) {
    payload.cv_import = {
      id: changes.cvImport.id, file_name: changes.cvImport.fileName, method: changes.cvImport.method,
      extracted_text: changes.cvImport.extractedText, unassigned_text: changes.cvImport.unassignedText,
    };
  }
  if (changes.profile) { const {drivingLicense,...profile}=changes.profile; payload.profile = {...profile,...(drivingLicense!==undefined?{driving_license:drivingLicense}:{})}; }
  if (changes.experiences) {
    payload.experiences = changes.experiences.map((item) => ({
      ...(item.showOnCv !== undefined ? {show_on_cv:item.showOnCv} : {}),
      id: item.id, role: item.role, company: item.company, location: item.location, start_date: item.startDate,
      end_date: item.current ? "" : item.endDate, is_current: item.current, description: item.description,
      notes: item.notes, position: item.position, source_import_id: source(item.sourceImportId), edited: item.edited,
    }));
  }
  if (changes.education) {
    payload.education = changes.education.map((item) => ({
      id: item.id, qualification: item.qualification, institution: item.institution, location: item.location,
      start_date: item.startDate, end_date: item.endDate, details: item.details, notes: item.notes,
      position: item.position, source_import_id: source(item.sourceImportId), edited: item.edited,
    }));
  }
  if (changes.skills) {
    payload.skills = changes.skills.map((item) => ({
      id: item.id, name: item.name, category: item.category, notes: item.notes, position: item.position,
      source_import_id: source(item.sourceImportId), edited: item.edited,
    }));
  }
  if (changes.credentials) {
    payload.credentials = changes.credentials.map((item) => ({
      id: item.id, name: item.name, issuer: item.issuer, type: item.type, issue_date: item.issueDate,
      expiry_date: item.expiryDate, credential_id: item.credentialId, url: item.url, notes: item.notes,
      position: item.position, source_import_id: source(item.sourceImportId), edited: item.edited,
    }));
  }
  if (changes.hobbies) {
    payload.hobbies = changes.hobbies.map((item) => ({
      id: item.id, kind: item.kind, name: item.name, details: item.details, show_on_cv: item.showOnCv,
      notes: item.notes, position: item.position, source_import_id: source(item.sourceImportId), edited: item.edited,
    }));
  }
  if (changes.experienceSkills) {
    payload.experience_skills = changes.experienceSkills.map((link) => ({
      experience_id: link.experienceId, skill_ids: link.skillIds,
    }));
  }
  if (changes.deletes) payload.deletes = changes.deletes;
  return payload;
}
