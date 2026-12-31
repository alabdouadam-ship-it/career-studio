// Domain types for the career profile. Stored in Supabase (see
// supabase/migrations) and mapped to rows in lib/career/rows.ts.

export type Profile = {
  drivingLicense?: string;
  name: string;
  title: string;
  email: string;
  phone: string;
  location: string;
  website: string;
  linkedin: string;
  summary: string;
};

/**
 * Common to every career record: "notes" holds CV text that explains the item
 * but fits no other field; sourceImportId links it to the CV it came from.
 */
type RecordMeta = {
  id: string;
  notes?: string;
  sourceImportId?: string | null;
  /** True once the user changed the record by hand (it is then protected from CV replacement). */
  edited?: boolean;
};

/** A CV import as listed in Settings; the file itself is never stored. */
export type CvImportSummary = {
  id: string;
  fileName: string;
  method: "ai" | "rules";
  createdAt: string;
};

export type Experience = RecordMeta & {
  /** Included by default; false keeps this record private in the profile. */
  showOnCv?: boolean;
  role: string;
  company: string;
  location: string;
  startDate: string;
  endDate: string;
  current: boolean;
  description: string;
  /** Names of profile skills used in this experience. */
  skills?: string[];
};

export type Education = RecordMeta & {
  qualification: string;
  institution: string;
  location: string;
  startDate: string;
  endDate: string;
  details: string;
};

export type Skill = RecordMeta & {
  name: string;
  category: string;
};

export type Credential = RecordMeta & {
  name: string;
  issuer: string;
  type: string;
  issueDate: string;
  expiryDate: string;
  credentialId: string;
  url: string;
};

export const HOBBY_KINDS = ["hobby", "interest", "habit"] as const;
export type HobbyKind = (typeof HOBBY_KINDS)[number];

export type Hobby = RecordMeta & {
  name: string;
  details: string;
  showOnCv: boolean;
  kind?: HobbyKind;
};

export type CareerData = {
  profile: Profile;
  experiences: Experience[];
  education: Education[];
  skills: Skill[];
  credentials: Credential[];
  hobbies: Hobby[];
  /** Text of the most recent CV import, and its file name. */
  importedText: string;
  importedFileName: string;
  /** Text of the most recent import that AI could not attach to any record. */
  unassignedText: string;
};

export const EMPTY_PROFILE: Profile = {
  drivingLicense: "",
  name: "",
  title: "",
  email: "",
  phone: "",
  location: "",
  website: "",
  linkedin: "",
  summary: "",
};

export const EMPTY_DATA: CareerData = {
  profile: EMPTY_PROFILE,
  experiences: [],
  education: [],
  skills: [],
  credentials: [],
  hobbies: [],
  importedText: "",
  importedFileName: "",
  unassignedText: "",
};

/** Several career changes saved together in one database transaction. */
export type CareerChanges = {
  cvImport?: {
    id: string;
    fileName: string;
    method: "ai" | "rules";
    extractedText: string;
    unassignedText: string;
  };
  profile?: Profile;
  /** Records to insert or update; position is their order in the list. */
  experiences?: Array<Experience & { position: number }>;
  education?: Array<Education & { position: number }>;
  skills?: Array<Skill & { position: number }>;
  credentials?: Array<Credential & { position: number }>;
  hobbies?: Array<Hobby & { position: number }>;
  /** Replaces the skill links of each listed experience. */
  experienceSkills?: Array<{ experienceId: string; skillIds: string[] }>;
  deletes?: Partial<Record<"experiences" | "education" | "skills" | "credentials" | "hobbies", string[]>>;
};
