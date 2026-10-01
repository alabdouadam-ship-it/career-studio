"use client";
import { DocumentLibrary, EvaluatedOfferPicker } from "@/components/document-library";
import { flushSync } from "react-dom";
import { measureCvPages } from "@/lib/measure-cv";
import { preExportWarnings, type ExportWarning } from "@/lib/career/pre-export";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  Award,
  BriefcaseBusiness,
  Check,
  ChevronRight,
  CircleHelp,
  FileBadge,
  FileText,
  GraduationCap,
  House,
  Heart,
  CalendarDays,
  History as HistoryIcon,
  LayoutTemplate,
  Link as LinkIcon,
  LoaderCircle,
  Mail,
  Menu,
  Mic,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Sparkles,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { signOut } from "@/app/auth/actions";
import { usePreferences, PreferenceControls } from "@/components/preferences";
import { CareerCalendar } from "@/components/career-calendar";
import { useCalendarFeed, useCalendarSeen } from "@/components/use-calendar-feed";
import { calendarAttention } from "@/lib/calendar/attention";
import { useWorkspaceNavigation } from "@/hooks/use-workspace-navigation";
import { ApplicationReminders } from "@/components/application-reminders";
import { ApplicationTracker } from "@/components/application-tracker";
import { loadTrackers } from "@/app/actions/tracker";
import { APPLICATION_STATUSES, STATUS_LABELS, emptyTracker, type Tracker } from "@/lib/career/tracker";
import { requestAI } from "@/lib/ai/client";
import { extractedProfileSchema, jobMatchSchema, tailoredCvSchema, type JobMatch, type TailoredCv } from "@/lib/ai/schemas";
import { extractDocumentText } from "@/lib/document-text";
import { accountInitials, type AccountIdentity } from "@/lib/account";
import Image from "next/image";
import { savedCount, type Locale } from "@/lib/i18n";
import { parseExperienceSkills } from "@/lib/experience-skills";
import { SuggestionInput } from "@/components/suggestion-input";
import { skillSuggestions, hobbySuggestions } from "@/lib/suggestions";
import {
  EMPTY_PROFILE,
  type CareerChanges,
  type CareerData,
  type CvImportSummary,
  type Credential,
  type Education,
  type Experience,
  type Hobby,
  type Profile,
  type Skill,
} from "@/lib/career/types";
import { fingerprint, newId } from "@/lib/career/ids";
import { careerFacts, legacyCareerFacts } from "@/lib/career/facts";
import {
  CV_STRUCTURES,
  CV_THEMES,
  DOCUMENT_LANGUAGES,
  DOCUMENT_LANGUAGE_NAMES,
  MAX_APPLICATION_NAME,
  applicationLabel,
  emptyApplication,
  adaptDocumentsToOffer,
  documentsWithoutOffer,
  cleanApplicationName,
  hasApplicationContent,
  hasJobTarget,
  summaryOf,
  type Application,
  type ApplicationSummary,
  type DocumentLanguage,
} from "@/lib/career/applications";
import {
  deleteApplication,
  loadApplication,
  nameSavedApplication,
  renameApplication,
  saveApplication,
  suggestApplicationName,
} from "@/app/actions/applications";
import { deleteHistoryEntry, loadHistoryEntry, recordHistory } from "@/app/actions/history";
import { historySummaryOf, type HistoryEntry, type HistoryInput, type HistoryKind, type HistorySummary } from "@/lib/career/history";
import { deleteRecordChanges, saveExperienceChanges, saveRecordChanges, upsertInList } from "@/lib/career/changes";
import { applyImportPlan, buildImportPlan, profileHasRecords, type ImportPlan } from "@/lib/career/import-merge";
import { changesProblem, type ChangesProblem } from "@/lib/career/validate";
import { sortByRecent } from "@/lib/career/chronology";
import { profilePrompts, type ProfilePrompt } from "@/lib/career/completion";
import { mergeSkills, skillUsage } from "@/lib/career/skill-tools";
import { ProfileCleanup } from "@/components/profile-cleanup";
import { loadCleanupDismissals } from "@/app/actions/cleanup";
import type { CleanupTarget } from "@/lib/career/cleanup";
import { ExperienceReviewDialog } from "@/components/experience-review";
import { SkillsList } from "@/components/skills-list";
import { ExperienceOrderChoice } from "@/components/experience-order";
import { VoiceExperienceDialog, type VoiceDraft } from "@/components/voice-experience";
import { VOICE_DISABLED, type VoiceSettings } from "@/lib/voice/settings";
import { REJECTED_MESSAGE, type RejectedChange } from "@/lib/save-queue";
import { ImportReview } from "@/components/import-review";
import { CvImportsPanel } from "@/components/cv-imports-panel";
import { LetterDocument } from "@/components/letter-document";
import { VersionHistory } from "@/components/version-history";
import { AiConfirmationNotice } from "@/components/ai-confirmation-notice";
import { confirmationMarkers } from "@/lib/ai/confirmations";
import { CvSharing } from "@/components/cv-sharing";
import { ResumeDocument } from "@/components/resume-document";
import { linkedinHref, shortLink } from "@/lib/links";
import { deleteCvImport } from "@/app/actions/imports";
import { clearCareerData, saveCareerChanges } from "@/app/actions/career";
import { clearAfterPendingSaves } from "@/lib/career/clear-workspace";
import { savePayloadFits, SAVE_SIZE_MESSAGE } from "@/lib/career/payload-size";
import { useCareerSync } from "@/hooks/use-career-sync";
import { RecoveredWork, type RecoveredItem } from "@/components/recovered-work";
import { applyCareerEntries, recoveredLabels, usableApplicationEntries, usableCareerEntries, type ApplicationOperation } from "@/lib/career/recovered-work";
import { clearRecovery } from "@/lib/recovery";
import { clearVoiceRecovery, deleteVoiceRecovery, listVoiceRecovery, suspendVoiceRecovery, resumeVoiceRecovery, type VoiceRecoveryRecord } from "@/lib/voice/recovery";

type ViewKey =
  | "calendar"
  | "overview"
  | "profile"
  | "experience"
  | "education"
  | "skills"
  | "credentials"
  | "hobbies"
  | "create"
  | "documents"
  | "history"
  | "cleanup"
  | "settings";

type RecordSection = "experience" | "education" | "skill" | "credential" | "hobby";
type ListKey = "experiences" | "education" | "skills" | "credentials" | "hobbies";
const SECTION_LIST: Record<RecordSection, ListKey> = {
  experience: "experiences", education: "education", skill: "skills", credential: "credentials", hobby: "hobbies",
};
const LIST_SECTION = Object.fromEntries(Object.entries(SECTION_LIST).map(([section, list]) => [list, section])) as Record<ListKey, RecordSection>;
// Form labels for validation messages, by field name in the saved data.
const FIELD_LABELS: Record<string, string> = {
  role: "Job title", company: "Company", location: "Location", startDate: "From", endDate: "To",
  description: "What you did", notes: "Notes (optional)", qualification: "Degree or qualification",
  institution: "School or institution", details: "Details", name: "Name", category: "Category (optional)",
  issuer: "Issued by", type: "Type", issueDate: "Issue date", expiryDate: "Expiry date",
  credentialId: "Credential ID (optional)", url: "Verification link (optional)",
};
type OutputTab = "cv" | "letter";
/** Steps of the document studio: the offer (and its analysis), the documents to create, review and export. */
type StudioStep = "offer" | "documents" | "review";
// An application with generated documents reopens on review; otherwise on the offer.
const studioStepFor = (app: Application): StudioStep => (app.tailoredCv || app.letterGenerated ? "review" : "documents");
type PrintMode = "cv" | "letter" | "both";

type ImportedDraft = {
  fileName: string;
  text: string;
  /** "ai" when the AI sorted the text; "rules" for the heading/date fallback. */
  method: "ai" | "rules";
  /** Why AI sorting was not used, when it failed. */
  aiNotice: string;
  /** PDF pages made only of images, which were ignored. */
  imageOnlyPages: number;
  /** True when only the first part of a long CV was sent to AI. */
  truncated: boolean;
  profile: Profile;
  experience: Experience[];
  education: Education[];
  skills: Skill[];
  credentials: Credential[];
  hobbies: Hobby[];
  /** CV text the AI could not attach to any record. */
  unassignedText: string;
};

type GeneratedDoc = "cv" | "letter";

// Keeps the extraction request within the AI endpoint's context limit.
const AI_IMPORT_LIMIT = 55000;

const NAV_ITEMS = [
  { id: "calendar", label: "Calendar", icon: CalendarDays },
  { id: "overview", label: "Overview", icon: House },
  { id: "profile", label: "Personal profile", icon: UserRound },
  { id: "experience", label: "Experience", icon: BriefcaseBusiness },
  { id: "education", label: "Education", icon: GraduationCap },
  { id: "skills", label: "Skills", icon: Sparkles },
  { id: "credentials", label: "Certificates", icon: Award },
  { id: "hobbies", label: "Hobbies & interests", icon: Heart },
  { id: "create", label: "Create documents", icon: FileText },
  { id: "documents", label: "My documents", icon: FileText },
  { id: "history", label: "Applications", icon: HistoryIcon },
  { id: "cleanup", label: "Profile cleanup", icon: Sparkles },
] as const;



const SECTION_HEADING_PATTERNS: Array<[string, RegExp]> = [
  [
    "experience",
    /^(professional\s+)?(work\s+)?(experience|employment history|career history|professional background|experience professionnelle|expériences? professionnelles?|parcours professionnel)$/i,
  ],
  [
    "education",
    /^(education|education and training|academic background|qualifications|formation|études|diplômes?|parcours scolaire)$/i,
  ],
  [
    "skills",
    /^(skills|key skills|core skills|technical skills|competencies|competences|compétences|savoir-faire|aptitudes)$/i,
  ],
  [
    "credentials",
    /^(certifications?|licenses and certificates|certificats?|qualifications and certificates|licences et certifications)$/i,
  ],
  [
    "summary",
    /^(summary|profile|professional summary|personal statement|objective|about me|profil|résumé|à propos|accroche)$/i,
  ],
  ["languages", /^(languages|langues)$/i],
  ["projects", /^(projects|selected projects|projets)$/i],
];

function cleanLine(line: string) {
  return line
    .replace(/^\s*(?:[-*•▪◦‣]|\d+[.)])\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function sectionForHeading(line: string) {
  const heading = line.trim().replace(/[:：]\s*$/, "").replace(/\s+/g, " ");
  for (const [section, pattern] of SECTION_HEADING_PATTERNS) {
    if (pattern.test(heading)) return section;
  }
  return null;
}

function hasDateRange(line: string) {
  return (
    /\b(?:19|20)\d{2}\b/.test(line) &&
    /[-–—]| to | through |present|current|ongoing|présent|actuel/i.test(line)
  );
}

function dateParts(lines: string[]) {
  const allText = lines.join(" ");
  const years = Array.from(allText.matchAll(/\b(?:19|20)\d{2}\b/g)).map(
    (match) => match[0],
  );
  const current = /\b(present|current|ongoing|now|présent|actuel|aujourd'hui)\b/i.test(
    allText,
  );
  return {
    startDate: years[0] ?? "",
    endDate: current ? "Present" : (years[1] ?? ""),
  };
}

function splitIntoEntries(lines: string[]) {
  const groups: string[][] = [];
  let current: string[] = [];
  for (const original of lines) {
    const line = cleanLine(original);
    if (!line) {
      if (current.length) groups.push(current);
      current = [];
      continue;
    }
    if (hasDateRange(line) && current.length) {
      groups.push(current);
      current = [line];
      continue;
    }
    current.push(line);
  }
  if (current.length) groups.push(current);
  return groups;
}

function entryHeadline(group: string[]) {
  return (
    group.find(
      (line) =>
        line &&
        !hasDateRange(line) &&
        !/^(19|20)\d{2}\s*[-–—]/.test(line),
    ) ?? group[0] ?? ""
  );
}

function entryDescription(group: string[], headline: string) {
  return group
    .filter((line) => line !== headline && !hasDateRange(line))
    .map(cleanLine)
    .filter(Boolean)
    .join("\n");
}

function extractEntries(lines: string[], kind: "experience"): Experience[];
function extractEntries(lines: string[], kind: "education"): Education[];
function extractEntries(
  lines: string[],
  kind: "experience" | "education",
): Array<Experience | Education> {
  return splitIntoEntries(lines)
    .map((group) => {
      const headline = entryHeadline(group);
      const [startDate, endDate] = [
        dateParts(group).startDate,
        dateParts(group).endDate,
      ];
      const splitHeadline =
        kind === "experience" ? headline.split(/\s+\|\s+|\s+@\s+/) : [headline];
      const details = entryDescription(group, headline);
      if (kind === "experience") {
        return {
          id: newId(),
          role: splitHeadline[0] ?? headline,
          company: splitHeadline[1] ?? "",
          location: "",
          startDate,
          endDate: endDate === "Present" ? "" : endDate,
          current: endDate === "Present",
          description: details,
        } satisfies Experience;
      }
      return {
        id: newId(),
        qualification: headline,
        institution: "",
        location: "",
        startDate,
        endDate: endDate === "Present" ? "" : endDate,
        details,
      } satisfies Education;
    })
    .filter((entry) =>
      kind === "experience"
        ? Boolean((entry as Experience).role.trim())
        : Boolean((entry as Education).qualification.trim()),
    );
}

function parseResumeText(fileName: string, text: string): ImportedDraft {
  const lines = text.replace(/\r/g, "").split("\n");
  const sections: Record<string, string[]> = { other: [] };
  let current = "other";

  for (const line of lines) {
    const section = sectionForHeading(line);
    if (section) {
      current = section;
      if (!sections[current]) sections[current] = [];
      continue;
    }
    if (!sections[current]) sections[current] = [];
    sections[current].push(line);
  }

  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? "";
  const phone =
    text.match(/(?:\+?\d[\d\s()./-]{6,}\d)/)?.[0]?.replace(/\s+/g, " ").trim() ??
    "";
  const candidateName = lines
    .map((line) =>
      line
        .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "")
        .replace(/(?:\+?\d[\d\s()./-]{6,}\d)/g, "")
        .replace(/[|,•·]+/g, " ")
        .trim(),
    )
    .find(
      (line) =>
        line.length >= 2 &&
        line.length <= 55 &&
        !/\d/.test(line) &&
        !sectionForHeading(line) &&
        !/^(curriculum vitae|resume|résumé|cv)$/i.test(line),
    );
  const skills = (sections.skills ?? [])
    .flatMap((line) => cleanLine(line).split(/[,;|•]/))
    .map((skill) => skill.trim())
    .filter((skill) => skill.length > 1 && skill.length < 60);
  const credentials = (sections.credentials ?? [])
    .map(cleanLine)
    .filter((line) => line.length > 1);

  return {
    fileName,
    text,
    method: "rules",
    aiNotice: "",
    imageOnlyPages: 0,
    truncated: false,
    profile: {
      ...EMPTY_PROFILE,
      name: candidateName ?? "",
      email,
      phone,
      summary: (sections.summary ?? []).map(cleanLine).filter(Boolean).join("\n"),
    },
    experience: extractEntries(sections.experience ?? [], "experience"),
    education: extractEntries(sections.education ?? [], "education"),
    skills: Array.from(new Set(skills)).map((name) => ({ id: newId(), name, category: "" })),
    credentials: credentials.map((name) => ({
      id: newId(), name, issuer: "", type: "Certificate", issueDate: "", expiryDate: "", credentialId: "", url: "",
    })),
    hobbies: [],
    unassignedText: "",
  };
}

// Sends the extracted CV text (never the file or its images) to the AI, which
// sorts each fact into the profile structure. The result is still a draft the
// user reviews before anything enters the profile.
async function extractProfileWithAI(fileName: string, text: string, locale: Locale): Promise<ImportedDraft> {
  const result = await requestAI({ task: "extract_profile", context: text.slice(0, AI_IMPORT_LIMIT), language: locale });
  const data = extractedProfileSchema.parse(JSON.parse(result.text));
  const seenSkills = new Set<string>();
  const draft: ImportedDraft = {
    fileName,
    text,
    method: "ai",
    aiNotice: "",
    imageOnlyPages: 0,
    truncated: text.length > AI_IMPORT_LIMIT,
    profile: { ...EMPTY_PROFILE, ...data.profile },
    experience: data.experiences
      .filter((item) => item.role || item.company)
      .map((item) => ({ id: newId(), ...item, endDate: item.current ? "" : item.endDate, skills: parseExperienceSkills(item.skills) })),
    education: data.education
      .filter((item) => item.qualification || item.institution)
      .map((item) => ({ id: newId(), ...item })),
    skills: data.skills
      .filter((item) => {
        const key = item.name.toLocaleLowerCase();
        if (!key || seenSkills.has(key)) return false;
        seenSkills.add(key);
        return true;
      })
      .map((item) => ({ id: newId(), ...item })),
    credentials: data.credentials
      .filter((item) => item.name)
      .map((item) => ({ id: newId(), ...item, type: item.type || "Certificate" })),
    // Imported hobbies stay off the CV until the user chooses to show them.
    hobbies: data.hobbies
      .filter((item) => item.name)
      .map((item) => ({ id: newId(), ...item, showOnCv: false })),
    unassignedText: data.unassignedText,
  };
  const found =
    Object.values(draft.profile).some(Boolean) ||
    draft.experience.length + draft.education.length + draft.skills.length + draft.credentials.length + draft.hobbies.length > 0;
  if (!found) throw new Error("AI returned an unusable response. Please try again.");
  return draft;
}

// Keeps only experiences and skills that exist in the profile, so an AI result
// cannot add records. Skill names are restored to the profile's spelling.
function sanitizeTailoredCv(value: TailoredCv, experiences: Experience[], skills: Skill[]): TailoredCv {
  const ids = new Set(experiences.map((item) => item.id));
  const skillNames = new Map(skills.map((item) => [item.name.toLocaleLowerCase(), item.name]));
  const seen = new Set<string>();
  return {
    ...value,
    experiences: value.experiences.filter((item) => ids.has(item.id) && !seen.has(item.id) && Boolean(seen.add(item.id))),
    skills: Array.from(new Set(value.skills.map((name) => skillNames.get(name.toLocaleLowerCase())).filter((name): name is string => Boolean(name)))),
  };
}

function humanDate(start: string, end: string, current?: boolean, locale: Locale = "fr") {
  const left = start.trim();
  const right = current ? (locale === "fr" ? "Aujourd’hui" : "Present") : end.trim();
  if (left && right) return left + " — " + right;
  return left || right;
}

function sectionLabel(view: ViewKey) {
  const labels: Record<ViewKey, string> = {
    calendar: "Calendar",
    overview: "Overview",
    profile: "Personal profile",
    experience: "Experience",
    education: "Education",
    skills: "Skills",
    credentials: "Certificates & diplomas",
    hobbies: "Hobbies & interests",
    create: "Create documents",
    documents: "My documents",
    history: "Applications",
    cleanup: "Profile cleanup",
    settings: "Settings & privacy",
  };
  return labels[view];
}

/** Current values of a form, to tell whether the user changed anything. */
function formSnapshot(form: HTMLFormElement) {
  return JSON.stringify([...new FormData(form).entries()].map(([name, value]) => [name, typeof value === "string" ? value : value.name]));
}

// Application saves, deletions, and history entries share one queue so they
// reach the database in order (an entry needs its application to exist).
function sendApplicationOperation(operation: ApplicationOperation) {
  if (operation.kind === "save") return saveApplication(operation.app);
  if (operation.kind === "delete") return deleteApplication(operation.id);
  if (operation.kind === "delete_history") return deleteHistoryEntry(operation.id);
  return recordHistory({ application: operation.app, entry: operation.entry });
}

export default function CareerWorkspace({
  account,
  initialData,
  initialApplications,
  initialApplication,
  initialHistory,
  initialImports,
  initialTracking,
  initialCleanup,
  voice = VOICE_DISABLED,
  ownerId = "",
}: {
  account: AccountIdentity;
  initialData: CareerData;
  initialApplications: ApplicationSummary[];
  initialApplication: Application;
  initialHistory: HistorySummary[];
  initialImports: CvImportSummary[];
  initialTracking: Awaited<ReturnType<typeof loadTrackers>>;
  initialCleanup: Awaited<ReturnType<typeof loadCleanupDismissals>>;
  /** Voice entry availability and who receives the audio (no secrets). */
  voice?: VoiceSettings;
  /** Signed-in user id: interrupted work is kept per account in this browser. */
  ownerId?: string;
}) {
  const { t, locale } = usePreferences();
  const { view, setView, step: studioStep, setStep: setStudioStep, blocked: navigationBlocked } = useWorkspaceNavigation(studioStepFor(initialApplication));
  // Calendar data for the whole workspace: refreshed when the owner comes back
  // to the page, so external bookings show up and the menu can flag them.
  const calendarFeed = useCalendarFeed(view === "calendar");
  const { seen: calendarSeen, markSeen: markCalendarSeen } = useCalendarSeen(account.email || "account");
  const calendarAlert = calendarAttention(calendarFeed.data.bookings, calendarSeen, calendarFeed.loadedAt);
  // First use in this browser: what is already there counts as seen.
  useEffect(() => {
    if (calendarSeen === "" && calendarFeed.loaded && !calendarFeed.error) {
      markCalendarSeen(calendarAlert.latest || new Date(calendarFeed.loadedAt).toISOString());
    }
  }, [calendarSeen, calendarFeed.loaded, calendarFeed.error, calendarFeed.loadedAt, calendarAlert.latest, markCalendarSeen]);
  const [trackers, setTrackers] = useState<Record<string, Tracker>>(() => Object.fromEntries(initialTracking.ok ? initialTracking.trackers.map((item) => [item.application_id, item]) : []));
  const [trackingError, setTrackingError] = useState(initialTracking.ok ? "" : initialTracking.error);
  const [trackingId, setTrackingId] = useState<string | null>(null);
  const [trackingBusy, setTrackingBusy] = useState(false);
  async function openTracker(id: string) {
    if (trackingBusy) return;
    setTrackingBusy(true); setTrackingError("");
    try {
      if (id === applicationId) {
        if (!hasApplicationContent(currentApplication)) { setTrackingError("Add a job title, a company, or a job offer first."); return; }
        const saved = await saveApplication(currentApplication);
        if (!saved.ok) { setTrackingError(saved.error); return; }
      }
      const result = await loadTrackers();
      if (!result.ok) { setTrackingError(result.error); return; }
      setTrackers(Object.fromEntries(result.trackers.map((item) => [item.application_id, item])));
      setTrackingId(id);
    } catch { setTrackingError("Application tracking data could not be read."); }
    finally { setTrackingBusy(false); }
  }
  // Loaded on the server from Supabase; every change is saved back through Server Actions.
  const [workspace, setWorkspace] = useState<CareerData>(initialData);
  const latestWorkspace = useRef(workspace);
  useEffect(() => { latestWorkspace.current = workspace; }, [workspace]);
  const importBasis = useRef("");
  const [signingOut, setSigningOut] = useState(false);
  const sync = useCareerSync<CareerChanges>(saveCareerChanges, ownerId, "career");

  const [activeForm, setActiveForm] = useState<{
    section: RecordSection;
    item: Record<string, unknown> | null;
    /** Field to focus when the form opens (from a profile suggestion). */
    focus?: string;
    /** A new record prefilled from voice entry: not saved yet, so closing always asks. */
    draft?: boolean;
  } | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [sharingOpen, setSharingOpen] = useState<false | "list" | "create">(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [reviewExperience, setReviewExperience] = useState<Experience | null>(null);
  // Selector of a field to focus once the view showing it has rendered.
  const [focusRequest, setFocusRequest] = useState("");
  useEffect(() => {
    if (!focusRequest) return;
    const frame = window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(focusRequest)?.focus();
      setFocusRequest("");
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusRequest, view]);
  const [importDraft, setImportDraft] = useState<ImportedDraft | null>(null);
  // Entry form: validation message, and the values it opened with (to detect changes).
  const [formError, setFormError] = useState("");
  const [importReviewError, setImportReviewError] = useState("");
  const recordFormRef = useRef<HTMLFormElement>(null);
  const recordFormSnapshot = useRef("");
  useEffect(() => {
    if (!activeForm) return;
    // After the form and its fields (including suggestion tags) have rendered.
    const frame = window.requestAnimationFrame(() => {
      const form = recordFormRef.current;
      if (!form) return;
      // A voice draft is unsaved work from the start, so closing it asks first.
      recordFormSnapshot.current = activeForm.draft ? "\u0000draft" : formSnapshot(form);
      if (activeForm.focus) form.querySelector<HTMLElement>(`[name="${activeForm.focus}"]`)?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeForm]);
  const [importSelection, setImportSelection] = useState({ contact: true });
  // Per-item choices for the CV being imported (see lib/career/import-merge.ts).
  const [importPlan, setImportPlan] = useState<ImportPlan | null>(null);
  // Every CV imported into this account; the files themselves are not stored.
  const [cvImports, setCvImports] = useState(initialImports);
  const [importing, setImporting] = useState(false);
  const importRunning = useRef(false);
  const [clearing, setClearing] = useState(false);
  const clearingRef = useRef(false);
  const [importStage, setImportStage] = useState<"" | "reading" | "sorting">("");
  const [importError, setImportError] = useState("");
  // The open job application; every field below is saved with it.
  const [applicationId, setApplicationId] = useState(initialApplication.id);
  const [applications, setApplications] = useState(initialApplications);
  const [applicationName, setApplicationName] = useState(initialApplication.name);
  const [jobTitle, setJobTitle] = useState(initialApplication.jobTitle);
  const [company, setCompany] = useState(initialApplication.company);
  const [jobOffer, setJobOffer] = useState(initialApplication.jobOffer);
  const [cvInstructions, setCvInstructions] = useState(initialApplication.cvInstructions);
  const [letterInstructions, setLetterInstructions] = useState(initialApplication.letterInstructions);
  const [includeCv, setIncludeCv] = useState(initialApplication.includeCv);
  const [includeLetter, setIncludeLetter] = useState(initialApplication.includeLetter);
  // Imported facts are filed into sections, so the raw text is off by default to avoid repetition.
  const [includeImportedText, setIncludeImportedText] = useState(initialApplication.includeImportedText);
  const [theme, setTheme] = useState<string>(initialApplication.cvTheme);
  const [structure, setStructure] = useState<string>(initialApplication.cvStructure);
  const [cvOrder, setCvOrder] = useState<"recent" | "relevance">(initialApplication.tailoredCv?.experienceOrder ?? "recent");
  const [showLinkedinQr, setShowLinkedinQr] = useState(initialApplication.showLinkedinQr);
  // Language of this application's CV and letter; independent of the interface language.
  const [documentLanguage, setDocumentLanguage] = useState<DocumentLanguage>(initialApplication.documentLanguage);
  const [generated, setGenerated] = useState(initialApplication.letterGenerated);
  const [letterDraft, setLetterDraft] = useState(initialApplication.letterText);
  const [tailoredCv, setTailoredCv] = useState<TailoredCv | null>(initialApplication.tailoredCv);
  const [generating, setGenerating] = useState<GeneratedDoc[]>([]);
  const [generationNotices, setGenerationNotices] = useState<string[]>([]);
  const [outputTab, setOutputTab] = useState<OutputTab>(initialApplication.tailoredCv || !initialApplication.letterGenerated ? "cv" : "letter");
  const [jobMatch, setJobMatch] = useState<JobMatch | null>(initialApplication.matchReport);
  const [jobMatchSnapshot, setJobMatchSnapshot] = useState(initialApplication.matchKey);
  const [analyzingMatch, setAnalyzingMatch] = useState(false);
  const [jobMatchError, setJobMatchError] = useState("");
  const [cvSnapshot, setCvSnapshot] = useState(initialApplication.tailoredCvKey);
  const [letterSnapshot, setLetterSnapshot] = useState(initialApplication.letterKey);
  const applicationSync = useCareerSync<ApplicationOperation>(sendApplicationOperation, ownerId, "applications");
  const saveApplicationDebounced = applicationSync.saveDebounced;
  // One save indicator for career records and applications.
  const syncError = sync.state === "error" ? sync.error : applicationSync.state === "error" ? applicationSync.error : "";
  const syncState = syncError ? "error" : sync.state === "saving" || applicationSync.state === "saving" ? "saving" : "saved";
  const saveStatus = syncState === "saving" ? "Saving…" : syncState === "error" ? syncError : "All changes saved";
  const retrySync = () => {
    sync.retry();
    applicationSync.retry();
  };
  // A rejected change is on screen but not in the database; resending cannot
  // help, so the way out is reloading the saved data.
  const rejectedChanges: RejectedChange[] = [...sync.rejected, ...applicationSync.rejected];
  // Where a refused record can be corrected: its form, the profile, or the application.
  // The record on screen still holds the refused version, so the user edits it and saves again.
  function rejectedTarget(key: string): (() => void) | null {
    const [kind, id] = key.split(":");
    if (kind === "profile") return () => setView("profile");
    if (kind === "application") return () => void openHistoryApplication(id);
    if (kind in LIST_SECTION && id) {
      const list = workspace[kind as ListKey] as Array<{ id: string }>;
      const item = list.find((entry) => entry.id === id);
      if (item) return () => openForm(LIST_SECTION[kind as ListKey], item as Record<string, unknown>);
    }
    return null;
  }
  function fixRejected(key: string) {
    rejectedTarget(key)?.();
  }
  const reloadSavedData = () => {
    if (!window.confirm(t("Reload your saved data? Changes that were not saved will be lost."))) return;
    sync.discardRejected();
    applicationSync.discardRejected();
    window.location.reload();
  };
  const [switchingApplication, setSwitchingApplication] = useState(false);
  // Dated record of match analyses, tailored CVs, and letters (newest first).
  const [history, setHistory] = useState(initialHistory);
  const [historyAnalyzedOnly,setHistoryAnalyzedOnly]=useState(false);
  const [printMode, setPrintMode] = useState<PrintMode>("both");
  const [exportCheck, setExportCheck] = useState<{ mode: PrintMode; checking: boolean; warnings: ExportWarning[] } | null>(null);
  const exportBusy = useRef(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const importInput = useRef<HTMLInputElement>(null);

  // ---- Interrupted work ----------------------------------------------------
  // Saves not sent and voice work of a page that closed before finishing are
  // kept in this browser (lib/recovery.ts, lib/voice/recovery.ts) and offered
  // back here: resume (save again or reopen) or delete.
  const [voiceRecoveries, setVoiceRecoveries] = useState<VoiceRecoveryRecord[]>([]);
  const [restoredVoice, setRestoredVoice] = useState<VoiceRecoveryRecord | null>(null);
  const [restoredVision, setRestoredVision] = useState<VoiceRecoveryRecord | null>(null);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState("");
  useEffect(() => {
    if (!ownerId || typeof indexedDB === "undefined") return;
    let active = true;
    void listVoiceRecovery(ownerId).then((list) => { if (active) setVoiceRecoveries(list); }).catch(() => undefined);
    return () => { active = false; };
  }, [ownerId]);

  const voiceClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  const recoveredItems: RecoveredItem[] = [
    ...sync.recovery.map((item) => {
      const { labels, more } = recoveredLabels(Array.isArray(item.data) ? item.data : []);
      return {
        id: "career:" + item.id, updatedAt: item.updatedAt,
        title: t("Profile changes not saved: ") + item.data.length.toLocaleString(locale),
        detail: labels.join(", ") + (more ? " " + t("and ") + more.toLocaleString(locale) + " " + t("more") : ""),
      };
    }),
    ...applicationSync.recovery.map((item) => {
      const { labels, more } = recoveredLabels(Array.isArray(item.data) ? item.data : []);
      return {
        id: "applications:" + item.id, updatedAt: item.updatedAt,
        title: t("Application changes not saved: ") + item.data.length.toLocaleString(locale),
        detail: labels.join(", ") + (more ? " " + t("and ") + more.toLocaleString(locale) + " " + t("more") : ""),
      };
    }),
    ...voiceRecoveries.map((item) => {
      const { audio, transcript, proposal, target } = item.data;
      return {
        id: "voice:" + item.id, updatedAt: item.updatedAt,
        title: target
          ? t(target.field === "cv" ? "Dictation of your vision for the CV" : "Dictation of your vision for the letter") + " · " + (applicationLabel(target.application) || t("Untitled application"))
          : t("Voice description of an experience"),
        detail: [
          audio ? t("Recording") + " " + voiceClock(audio.seconds) + " (" + t(audio.transcribed ? "transcribed" : "not transcribed") + ")" : "",
          transcript.trim() ? t("transcript") : "",
          proposal ? t("proposed experience") : "",
        ].filter(Boolean).join(", "),
      };
    }),
  ].sort((a, b) => b.updatedAt - a.updatedAt);

  function resumeCareer(id: string) {
    const { entries, skipped } = usableCareerEntries(sync.takeRecovery(id));
    setWorkspace((current) => applyCareerEntries(current, entries));
    for (const entry of entries) sync.save(entry.changes, entry.meta);
    if (!skipped && entries.length) sync.completeRecovery(id);
    setRecoveryNotice(skipped ? t("Changes resumed. Unreadable changes remain in the recovery copy: ") + skipped : t("Changes resumed and being saved."));
  }

  function resumeApplications(id: string) {
    const { entries, skipped } = usableApplicationEntries(applicationSync.takeRecovery(id));
    const now = new Date().toISOString();
    for (const { changes: operation, meta } of entries) {
      if (operation.kind === "save") {
        setApplications((list) => [summaryOf(operation.app, now), ...list.filter((item) => item.id !== operation.app.id)]);
        // The application on screen shows the recovered version.
        if (operation.app.id === applicationId) showApplication(operation.app);
      } else if (operation.kind === "delete") {
        setApplications((list) => list.filter((item) => item.id !== operation.id));
        if (operation.id === applicationId) showApplication(emptyApplication(newId(), locale));
      } else if (operation.kind === "delete_history") {
        setHistory((list) => list.filter((item) => item.id !== operation.id));
      } else {
        setHistory((list) => [historySummaryOf(operation.entry, operation.app, now), ...list.filter((item) => item.id !== operation.entry.id)]);
      }
      applicationSync.save(operation, meta);
    }
    if (!skipped && entries.length) applicationSync.completeRecovery(id);
    setRecoveryNotice(skipped ? t("Changes resumed. Unreadable changes remain in the recovery copy: ") + skipped : t("Changes resumed and being saved."));
  }

  async function resumeVoice(record: VoiceRecoveryRecord) {
    setVoiceRecoveries((list) => list.filter((item) => item.id !== record.id));
    const target = record.data.target;
    if (!target) {
      setView("experience");
      setRestoredVoice(record);
      setVoiceOpen(true);
      return;
    }
    // A dictated vision goes back to its application: the saved one, or the copy kept with the dictation.
    if (target.application.id !== applicationId) {
      setSwitchingApplication(true);
      const saved = await loadApplication(target.application.id).catch(() => null);
      setSwitchingApplication(false);
      rememberCurrentApplication();
      showApplication(saved ?? target.application);
    }
    setStudioStep("documents");
    setView("create");
    setRestoredVision(record);
  }

  async function resumeRecovered(id: string) {
    if (recoveryBusy || generating.length || analyzingMatch || switchingApplication) return;
    setRecoveryNotice("");
    const [source, recordId] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
    setRecoveryBusy(true);
    try {
      if (source === "career") resumeCareer(recordId);
      else if (source === "applications") resumeApplications(recordId);
      else {
        const record = voiceRecoveries.find((item) => item.id === recordId);
        if (record) await resumeVoice(record);
      }
    } finally { setRecoveryBusy(false); }
  }

  async function discardRecovered(id: string) {
    if (!window.confirm(t("Delete this interrupted work? It cannot be recovered afterwards."))) return;
    const [source, recordId] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
    if (source === "career") sync.dismissRecovery(recordId);
    else if (source === "applications") applicationSync.dismissRecovery(recordId);
    else {
      await deleteVoiceRecovery(recordId).catch(() => undefined);
      setVoiceRecoveries((list) => list.filter((item) => item.id !== recordId));
    }
  }

  /** Removes this account's local copies (sign-out, clearing the workspace). */
  async function forgetLocalCopies() {
    if (!ownerId) return;
    clearRecovery(localStorage, ownerId);
    await clearVoiceRecovery(ownerId);
  }

  // The mobile navigation drawer closes with Escape.
  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isMobileMenuOpen]);

  const importedLabel = useMemo(() => {
    if (!workspace.importedFileName) return "";
    return workspace.importedFileName;
  }, [workspace.importedFileName]);

  // Inputs each generated document depends on; a change marks that draft outdated.
  // Stored with the application as short fingerprints.
  // Computed once per profile change, not on every keystroke in the studio.
  const factsJson = useMemo(() => JSON.stringify(careerFacts(workspace)), [workspace]);
  // Drafts saved before the facts were made canonical carry a fingerprint of
  // the records as held in memory; they stay current until regenerated.
  const legacyFactsJson = useMemo(() => JSON.stringify(legacyCareerFacts(workspace)), [workspace]);
  // Documents depend on their own language, not on the interface language. The
  // field keeps its former name, so drafts made in the same language stay current.
  const { cvKey, letterKey, matchKey, legacyCvKey, legacyLetterKey, legacyMatchKey } = useMemo(() => {
    const cvKeyFor = (facts: string) => fingerprint(JSON.stringify({ locale: documentLanguage, factsJson: facts, jobTitle, company, jobOffer, cvInstructions }));
    const letterKeyFor = (facts: string) => fingerprint(JSON.stringify({ locale: documentLanguage, factsJson: facts, jobTitle, company, jobOffer, letterInstructions }));
    const matchKeyFor = (facts: string) => fingerprint(JSON.stringify({ locale, factsJson: facts, jobTitle, company, jobOffer }));
    return {
      cvKey: cvKeyFor(factsJson), letterKey: letterKeyFor(factsJson), matchKey: matchKeyFor(factsJson),
      legacyCvKey: cvKeyFor(legacyFactsJson), legacyLetterKey: letterKeyFor(legacyFactsJson), legacyMatchKey: matchKeyFor(legacyFactsJson),
    };
  }, [factsJson, legacyFactsJson, documentLanguage, locale, jobTitle, company, jobOffer, cvInstructions, letterInstructions]);
  const isCvOutdated = tailoredCv !== null && cvSnapshot !== cvKey && cvSnapshot !== legacyCvKey;
  const isLetterOutdated = generated && Boolean(letterDraft) && letterSnapshot !== letterKey && letterSnapshot !== legacyLetterKey;
  const isMatchOutdated = jobMatch !== null && jobMatchSnapshot !== matchKey && jobMatchSnapshot !== legacyMatchKey;

  // The open application, saved automatically (debounced) once it has content.
  const currentApplication: Application = {
    id: applicationId, name: applicationName, jobTitle, company, jobOffer, cvInstructions, letterInstructions,
    includeCv, includeLetter, includeImportedText,
    cvTheme: CV_THEMES.find((value) => value === theme) ?? "cobalt",
    cvStructure: CV_STRUCTURES.find((value) => value === structure) ?? "single",
    showLinkedinQr, documentLanguage,
    tailoredCv, tailoredCvKey: cvSnapshot,
    letterText: letterDraft, letterGenerated: generated, letterKey: letterSnapshot,
    matchReport: jobMatch, matchKey: jobMatchSnapshot,
  };
  const applicationJson = JSON.stringify(currentApplication);
  const adaptationSource = useRef({ app: currentApplication, order: cvOrder });
  useEffect(() => { adaptationSource.current = { app: JSON.parse(applicationJson) as Application, order: cvOrder }; }, [applicationJson, cvOrder]);
  const [adaptationNotice, setAdaptationNotice] = useState("");
  const lastApplicationJson = useRef(applicationJson);
  // Set when an application is opened, so loading it does not count as an edit.
  const skipApplicationSave = useRef<string | null>(null);
  useEffect(() => {
    if (skipApplicationSave.current === applicationId) {
      skipApplicationSave.current = null;
      lastApplicationJson.current = applicationJson;
      return;
    }
    if (applicationJson === lastApplicationJson.current) return;
    const app = JSON.parse(applicationJson) as Application;
    if (!hasApplicationContent(app)) return;
    lastApplicationJson.current = applicationJson;
    saveApplicationDebounced("application:" + app.id, { kind: "save", app }, {
      delay: 1000,
      label: t("Application") + " · " + (applicationLabel(app) || t("Untitled application")),
    });
    // t only changes with the language; the label is informational.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applicationId, applicationJson, saveApplicationDebounced]);

  const applicationList: ApplicationSummary[] = hasApplicationContent(currentApplication)
    ? [summaryOf(currentApplication, applications.find(item => item.id === applicationId)?.updatedAt), ...applications.filter((item) => item.id !== applicationId)]
    : applications.filter((item) => item.id !== applicationId);

  // Adds a dated history line for a result, saved with the application it belongs to.
  // `app` is the application as it was when the work started, plus the new result.
  function recordHistoryEntry(app: Application, entry: HistoryInput) {
    setHistory((current) => [historySummaryOf(entry, app, new Date().toISOString()), ...current]);
    applicationSync.save({ kind: "history", app, entry }, {
      key: "history:" + entry.id,
      label: t("History") + " · " + (applicationLabel(app) || t("Untitled application")),
    });
  }

  function removeHistoryEntry(id: string) {
    if (!window.confirm(t("Delete this history entry?"))) return;
    applicationSync.save({ kind: "delete_history", id }, {
      key: "history:" + id,
      label: t("Delete history entry"),
    });
    setHistory((current) => current.filter((item) => item.id !== id));
  }

  async function openHistoryApplication(applicationId: string) {
    if (switchingApplication || generating.length || analyzingMatch) return;
    setView("create");
    if (applicationId !== currentApplication.id) await openApplication(applicationId);
  }

  function showApplication(app: Application) {
    setAdaptationNotice("");
    skipApplicationSave.current = app.id;
    setApplicationId(app.id);
    setApplicationName(app.name);
    setJobTitle(app.jobTitle);
    setCompany(app.company);
    setJobOffer(app.jobOffer);
    setCvInstructions(app.cvInstructions);
    setLetterInstructions(app.letterInstructions);
    setIncludeCv(app.includeCv);
    setIncludeLetter(app.includeLetter);
    setIncludeImportedText(app.includeImportedText);
    setTheme(app.cvTheme);
    setStructure(app.cvStructure);
    setCvOrder(app.tailoredCv?.experienceOrder ?? "recent");
    setShowLinkedinQr(app.showLinkedinQr);
    setDocumentLanguage(app.documentLanguage);
    setTailoredCv(app.tailoredCv);
    setCvSnapshot(app.tailoredCvKey);
    setLetterDraft(app.letterText);
    setGenerated(app.letterGenerated);
    setLetterSnapshot(app.letterKey);
    setJobMatch(app.matchReport);
    setJobMatchSnapshot(app.matchKey);
    setGenerationNotices([]);
    setJobMatchError("");
    setOutputTab(app.tailoredCv || !app.letterGenerated ? "cv" : "letter");
    setStudioStep(studioStepFor(app));
  }

  // Keeps the application being left in the list before another one is shown.
  function rememberCurrentApplication() {
    if (!hasApplicationContent(currentApplication)) return;
    setApplications((list) => [
      summaryOf(currentApplication, new Date().toISOString()),
      ...list.filter((item) => item.id !== applicationId),
    ]);
  }

  async function openApplication(id: string) {
    if (id === applicationId || switchingApplication || generating.length || analyzingMatch) return;
    setSwitchingApplication(true);
    const app = await loadApplication(id).catch(() => null);
    setSwitchingApplication(false);
    if (!app) {
      setView("documents");
      window.alert(t("This application could not be opened."));
      return;
    }
    rememberCurrentApplication();
    showApplication(app);
  }

  // Explicit application entry points retain the offer-first route. General CVs
  // use createGeneralCv and are listed separately from the application tracker.
  function openNewInStudio(step: StudioStep) {
    if (view === "create") return;
    if (!generating.length && !analyzingMatch) {
      if (hasApplicationContent(currentApplication)) startNewApplication();
      setStudioStep(step);
      setOutputTab("cv");
    }
    setView("create");
  }
  function startOfferAnalysis() {
    if(generating.length || analyzingMatch || switchingApplication)return;
    startNewApplication();
    setView("create");
  }
  function showAnalyzedOffers(){setHistoryAnalyzedOnly(true);setView("history");}
  function createGeneralCv() {
    if (generating.length || analyzingMatch || switchingApplication) return;
    rememberCurrentApplication();
    showApplication({ ...emptyApplication(newId(), locale), includeLetter: false });
    setStudioStep("documents");
    setView("create");
  }
  async function adaptToEvaluatedOffer(id: string) {
    if (id === applicationId || switchingApplication || generating.length || analyzingMatch) return;
    const sourceId = applicationId;
    setSwitchingApplication(true);
    setAdaptationNotice("");
    try {
      const target = await loadApplication(id);
      if (!target) throw new Error("This application could not be opened.");
      const { app: source, order } = adaptationSource.current;
      if (source.id !== sourceId) return;
      const draft = adaptDocumentsToOffer(source, target, newId());
      draft.name = cleanApplicationName([applicationLabel(target), t("Document adaptation")].filter(Boolean).join(" - "));
      if (hasApplicationContent(source)) {
        applicationSync.cancel("application:" + source.id);
        applicationSync.save({ kind: "save", app: source }, { key: "application:" + source.id, label: applicationLabel(source) || t("Documents without an offer") });
        setApplications(list => [summaryOf(source, new Date().toISOString()), ...list.filter(a => a.id !== source.id)]);
      }
      showApplication(draft);
      setCvOrder(order);
      setStudioStep("documents");
      applicationSync.save({ kind: "save", app: draft }, { key: "application:" + draft.id, label: draft.name });
      setAdaptationNotice("Your vision and document choices have been kept in a separate draft. Generate the documents to adapt their content to this offer. The original dossiers are unchanged.");
    } catch {
      window.alert(t("This application could not be opened."));
    } finally { setSwitchingApplication(false); }
  }
  async function openEvaluatedOffer(id: string) {
    if (id === applicationId) setStudioStep(studioStepFor(currentApplication));
    else await openApplication(id);
  }
  function removeOfferFromDocuments() {
    if (switchingApplication || generating.length || analyzingMatch || !hasJobTarget(currentApplication)) return;
    const draft = documentsWithoutOffer(currentApplication, newId());
    draft.name = t("Documents without an offer");
    // Persist both states explicitly: showApplication intentionally skips the
    // first autosave after opening a dossier, including a newly created copy.
    applicationSync.cancel("application:" + currentApplication.id);
    applicationSync.save({ kind: "save", app: currentApplication }, {
      key: "application:" + currentApplication.id, label: applicationLabel(currentApplication) || t("Application"),
    });
    rememberCurrentApplication();
    showApplication(draft);
    setCvOrder(cvOrder);
    setStudioStep("documents");
    applicationSync.save({ kind: "save", app: draft }, { key: "application:" + draft.id, label: draft.name });
    setAdaptationNotice("A separate copy without an offer has been created. Your CV/letter choices, vision, texts and layout are kept. The original dossier is preserved. Review or regenerate existing texts before using them without an offer.");
  }

  function startNewApplication() {
    if (generating.length || analyzingMatch) return;
    rememberCurrentApplication();
    showApplication(emptyApplication(newId(), locale));
    setStudioStep("offer");
  }

  function removeCurrentApplication() {
    if (!window.confirm(t(hasJobTarget(currentApplication) ? "Delete this application, its documents, its match report, and its history?" : "Delete this document and its saved versions?"))) return;
    const id = applicationId;
    applicationSync.cancel("application:" + id);
    // Deleting an application that was never stored is a harmless no-op.
    applicationSync.save({ kind: "delete", id }, { key: "application:" + id, label: t("Delete this application") });
    setApplications((list) => list.filter((item) => item.id !== id));
    // The database removes the application's history entries with it.
    setHistory((list) => list.filter((item) => item.applicationId !== id));
    showApplication(emptyApplication(newId(), locale));
  }

  // ---- Application names -------------------------------------------------
  // Unnamed applications get an AI name once (after an analysis or a generated
  // document, or when History opens). A name the user typed is never replaced
  // automatically; "Name with AI" replaces it on request.
  const openApplicationId = useRef(applicationId);
  useEffect(() => {
    openApplicationId.current = applicationId;
  }, [applicationId]);
  const namingTried = useRef(new Set<string>());
  const [namingIds, setNamingIds] = useState<string[]>([]);
  const markNaming = (id: string, busy: boolean) =>
    setNamingIds((current) => (busy ? [...current, id] : current.filter((item) => item !== id)));

  /** Names the open application. force: explicit request, replaces an existing name. */
  async function nameOpenApplication(app: Application, force: boolean) {
    if (clearingRef.current) return;
    const hasDetails = Boolean(app.jobTitle.trim() || app.company.trim() || app.jobOffer.trim());
    if (!force && (app.name.trim() || !hasDetails || namingTried.current.has(app.id))) return;
    if (!hasDetails) {
      window.alert(t("Add a job title, a company, or a job offer first."));
      return;
    }
    namingTried.current.add(app.id);
    markNaming(app.id, true);
    const result = await suggestApplicationName({ jobTitle: app.jobTitle, company: app.company, jobOffer: app.jobOffer, language: locale })
      .catch(() => null);
    markNaming(app.id, false);
    if (!result?.ok) {
      if (force) window.alert(t(result?.error ?? "AI could not complete this request. Please try again."));
      return;
    }
    // The autosave stores the new name with the application.
    if (openApplicationId.current === app.id) {
      setApplicationName((current) => (force || !current.trim() ? result.name : current));
    }
  }

  /** Names up to five saved, unnamed applications other than the open one. */
  async function nameUnnamedApplications() {
    const targets = applications
      .filter((item) => item.id !== applicationId && !item.name.trim() && !namingTried.current.has(item.id))
      .slice(0, 5);
    for (const target of targets) {
      if (clearingRef.current) return;
      namingTried.current.add(target.id);
      markNaming(target.id, true);
      const result = await nameSavedApplication({ id: target.id, language: locale, onlyIfUnnamed: true }).catch(() => null);
      markNaming(target.id, false);
      if (result?.ok) {
        setApplications((list) => list.map((item) => (item.id === target.id && !item.name.trim() ? { ...item, name: result.name } : item)));
      }
    }
  }

  function openHistory() {
    setView("history");
    void nameOpenApplication(currentApplication, false);
    void nameUnnamedApplications();
  }

  /** Renames from the History page; the open application is saved by its autosave. */
  async function renameFromHistory(id: string, value: string) {
    const name = value.replace(/\s+/g, " ").trim().slice(0, MAX_APPLICATION_NAME);
    if (id === applicationId) {
      setApplicationName(name);
      return;
    }
    const result = await renameApplication({ id, name });
    if (!result.ok) {
      window.alert(t(result.error));
      return;
    }
    setApplications((list) => list.map((item) => (item.id === id ? { ...item, name } : item)));
  }

  /** "Name with AI" from the History page. */
  async function nameFromHistory(id: string) {
    if (id === applicationId) {
      await nameOpenApplication(currentApplication, true);
      return;
    }
    markNaming(id, true);
    const result = await nameSavedApplication({ id, language: locale, onlyIfUnnamed: false }).catch(() => null);
    markNaming(id, false);
    if (!result?.ok) {
      window.alert(t(result?.error ?? "AI could not complete this request. Please try again."));
      return;
    }
    setApplications((list) => list.map((item) => (item.id === id ? { ...item, name: result.name } : item)));
  }

  // AI compares the profile with the offer by meaning, not shared words, and
  // returns a fit score, strengths, gaps, and an application recommendation.
  async function analyzeMatch() {
    if (analyzingMatch || !jobOffer.trim()) return;
    const startKey = matchKey;
    const startApplication = currentApplication;
    setAnalyzingMatch(true);
    setJobMatchError("");
    try {
      const result = await requestAI({
        task: "analyze_job",
        context: JSON.stringify({ ...careerFacts(workspace), jobTitle, company, jobOffer }),
        language: locale,
      });
      const report = jobMatchSchema.parse(JSON.parse(result.text));
      setJobMatch(report);
      setJobMatchSnapshot(startKey);
      recordHistoryEntry(
        { ...startApplication, matchReport: report, matchKey: startKey },
        { id: newId(), kind: "match_report", report },
      );
      void nameOpenApplication(startApplication, false);
    } catch (error) {
      setJobMatchError(error instanceof Error ? error.message : "AI could not complete this request. Please try again.");
    } finally {
      setAnalyzingMatch(false);
    }
  }

  // Concrete next steps for the CV essentials (optional sections are not included).
  const prompts = profilePrompts(workspace);

  async function handleImport(event: FormEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    if (importRunning.current || importDraft) return;
    const file = input.files?.[0];
    if (!file) return;
    importRunning.current = true;
    setImportError("");
    setImportReviewError("");
    setImporting(true);
    setImportStage("reading");
    try {
      // 1. Standard extractors read the selectable text; image-based files are rejected.
      const document = await extractDocumentText(file);
      // 2. AI files each fact into its section; the rule-based parser is the fallback.
      setImportStage("sorting");
      let draft: ImportedDraft;
      try {
        draft = await extractProfileWithAI(file.name, document.text, locale);
      } catch (error) {
        draft = {
          ...parseResumeText(file.name, document.text),
          aiNotice: error instanceof Error ? error.message : "AI could not complete this request. Please try again.",
        };
      }
      draft.imageOnlyPages = document.imageOnlyPages;
      setImportSelection({ contact: Object.values(draft.profile).some(Boolean) });
      // Every CV item is compared with the profile; merge is the default mode.
      const current = latestWorkspace.current;
      importBasis.current = JSON.stringify(current);
      setImportPlan(buildImportPlan(current, {
        experiences: draft.experience,
        education: draft.education,
        skills: draft.skills,
        credentials: draft.credentials,
        hobbies: draft.hobbies,
      }, "merge"));
      setImportDraft(draft);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "The file could not be read.";
      setImportError(message);
    } finally {
      importRunning.current = false;
      setImporting(false);
      setImportStage("");
      input.value = "";
    }
  }

  function cancelImportReview() {
    if (importDraft && !window.confirm(t("Discard this import review? Your choices have not been saved."))) return;
    setImportDraft(null);
    setImportPlan(null);
    setImportReviewError("");
    setImportError("");
    setImportSelection({ contact: true });
    importBasis.current = "";
  }

  // Applies the reviewed import plan (merge, replace, or start from scratch)
  // and saves everything with the CV text in one transaction. Contact details
  // and the summary are only filled where empty, in every mode.
  function applyImport() {
    if (!importDraft || !importPlan) return;
    const current = workspace;
    if (importBasis.current !== JSON.stringify(current)) {
      setImportPlan(buildImportPlan(current, {
        experiences: importDraft.experience, education: importDraft.education,
        skills: importDraft.skills, credentials: importDraft.credentials, hobbies: importDraft.hobbies,
      }, importPlan.mode));
      importBasis.current = JSON.stringify(current);
      setImportReviewError(t("Your profile changed during import. The comparison has been refreshed; review your choices again before saving."));
      return;
    }
    const importId = newId();
    const profile = { ...current.profile };
    if (importSelection.contact) {
      for (const key of Object.keys(profile) as Array<keyof Profile>) {
        if (!profile[key].trim() && importDraft.profile[key]) profile[key] = importDraft.profile[key];
      }
    }
    const { records, changes } = applyImportPlan(current, importPlan, importId, newId);
    const batch: CareerChanges = {
      ...changes,
      cvImport: {
        id: importId,
        fileName: importDraft.fileName.slice(0, 300),
        method: importDraft.method,
        extractedText: importDraft.text.slice(0, 500000),
        unassignedText: importDraft.unassignedText.slice(0, 100000),
      },
      profile,
    };
    // Checked like the server does: the review stays open instead of showing unsaved items.
    if (!savePayloadFits(batch)) {
      setImportReviewError(t(SAVE_SIZE_MESSAGE));
      return;
    }
    const problem = changesProblem(batch);
    if (problem) {
      setImportReviewError(describeProblem(problem));
      return;
    }
    setImportReviewError("");
    sync.save(batch, { key: "import:" + importId, label: t("CV import") + " · " + importDraft.fileName });
    setWorkspace({
      ...current,
      ...records,
      profile,
      importedText: importDraft.text,
      importedFileName: importDraft.fileName,
      unassignedText: importDraft.unassignedText,
    });
    setCvImports((list) => [{ id: importId, fileName: importDraft.fileName, method: importDraft.method, createdAt: new Date().toISOString() }, ...list]);
    setImportDraft(null);
    setImportPlan(null);
    setView("overview");
  }

  /** focus: name of the field to focus instead of the first one. */
  function openForm(
    section: RecordSection,
    item?: Record<string, unknown> | Experience | Education | Skill | Credential,
    focus?: string,
    draft?: boolean,
  ) {
    setFormError("");
    setActiveForm({ section, item: item ? { ...item } : null, focus, draft });
  }

  // A voice proposal opens in the usual experience form; the user saves it there.
  function reviewVoiceDraft(draft: VoiceDraft) {
    setVoiceOpen(false);
    setView("experience");
    openForm("experience", { ...draft, endDate: draft.current ? "" : draft.endDate }, "role", true);
  }

  // Closing a changed form asks first, so typed work is never lost silently.
  function closeForm() {
    const form = recordFormRef.current;
    if (form && formSnapshot(form) !== recordFormSnapshot.current && !window.confirm(t("Discard your changes to this item?"))) return;
    setFormError("");
    setActiveForm(null);
  }

  // Validates the record like the server does. On a problem the form stays
  // open with a message; nothing is shown as saved that would be refused.
  function saveRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeForm) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const text = (name: string, fallback = "") => String(form.get(name) ?? fallback).trim();
    // A tag being typed but not added is not saved silently: the user adds or discards it.
    const pending = [...form.entries()].find(([name, value]) => name.endsWith(":pending") && String(value).trim());
    if (pending) {
      setFormError(t("Add or discard the skill you started typing: ") + String(pending[1]).trim());
      formElement.querySelector<HTMLInputElement>("[data-pending-input]")?.focus();
      return;
    }
    const id = String(activeForm.item?.id ?? newId());
    // Editing keeps the record's link to the CV it was imported from.
    // Saving the form marks the record as edited, which protects it from "Replace" on a later CV import.
    const meta = {
      id,
      notes: text("notes"),
      sourceImportId: typeof activeForm.item?.sourceImportId === "string" ? activeForm.item.sourceImportId : null,
      edited: true,
    };
    let key: ListKey;
    let label: string;
    let changes: CareerChanges;
    let apply: (current: CareerData) => CareerData;
    let nextView: ViewKey;
    if (activeForm.section === "experience") {
      const item: Experience = {
        ...meta,
        role: text("role"),
        company: text("company"),
        location: text("location"),
        startDate: text("startDate"),
        endDate: text("endDate"),
        current: form.get("current") === "on",
        description: text("description"),
        skills: parseExperienceSkills(form.getAll("experienceSkills")),
      };
      const result = saveExperienceChanges(workspace, item, newId);
      key = "experiences";
      label = t("Experience") + " · " + ([item.role, item.company].filter(Boolean).join(", ") || t("Untitled role"));
      changes = result.changes;
      apply = (current) => ({ ...current, experiences: upsertInList(current.experiences, item), skills: result.skills });
      nextView = "experience";
    } else if (activeForm.section === "education") {
      const item: Education = {
        ...meta,
        qualification: text("qualification"),
        institution: text("institution"),
        location: text("location"),
        startDate: text("startDate"),
        endDate: text("endDate"),
        details: text("details"),
      };
      key = "education";
      label = t("Education") + " · " + (item.qualification || t("Untitled qualification"));
      changes = saveRecordChanges(workspace, "education", item);
      apply = (current) => ({ ...current, education: upsertInList(current.education, item) });
      nextView = "education";
    } else if (activeForm.section === "skill") {
      const item: Skill = { ...meta, name: text("name"), category: text("category") };
      // One profile skill per name (case-insensitive), as enforced by the database.
      const duplicate = workspace.skills.some((entry) => entry.id !== id && entry.name.toLocaleLowerCase() === item.name.toLocaleLowerCase());
      if (duplicate) {
        setFormError(t("This skill is already in your profile."));
        return;
      }
      key = "skills";
      label = t("Skill") + " · " + item.name;
      changes = saveRecordChanges(workspace, "skills", item);
      apply = (current) => ({ ...current, skills: upsertInList(current.skills, item) });
      nextView = "skills";
    } else if (activeForm.section === "hobby") {
      const kind = text("kind", "hobby");
      const item: Hobby = {
        ...meta,
        name: text("name"),
        details: text("details"),
        showOnCv: form.get("showOnCv") === "on",
        kind: kind === "interest" || kind === "habit" ? kind : "hobby",
      };
      key = "hobbies";
      label = t("Hobby") + " · " + item.name;
      changes = saveRecordChanges(workspace, "hobbies", item);
      apply = (current) => ({ ...current, hobbies: upsertInList(current.hobbies, item) });
      nextView = "hobbies";
    } else {
      const item: Credential = {
        ...meta,
        name: text("name"),
        issuer: text("issuer"),
        type: text("type", "Certificate"),
        issueDate: text("issueDate"),
        expiryDate: text("expiryDate"),
        credentialId: text("credentialId"),
        url: text("url"),
      };
      key = "credentials";
      label = t("Certificate") + " · " + (item.name || t("Untitled credential"));
      changes = saveRecordChanges(workspace, "credentials", item);
      apply = (current) => ({ ...current, credentials: upsertInList(current.credentials, item) });
      nextView = "credentials";
    }
    const problem = changesProblem(changes);
    if (problem) {
      setFormError(describeProblem(problem));
      formElement.querySelector<HTMLElement>(`[name="${problem.field}"]`)?.focus();
      return;
    }
    setWorkspace(apply);
    sync.save(changes, { key: `${key}:${id}`, label });
    setView(nextView);
    setFormError("");
    setActiveForm(null);
  }

  function describeProblem(problem: ChangesProblem) {
    const field = t(FIELD_LABELS[problem.field] ?? problem.field);
    if (problem.kind === "too_long") return t("This field is too long: ") + field + " (" + t("max. ") + (problem.max ?? 0).toLocaleString(locale) + ")";
    if (problem.kind === "required") return t("This field is required: ") + field;
    return t("This field is not valid: ") + field;
  }

  // Merges reviewed duplicate skills into the one kept, in one save.
  function mergeSkillRecords(keepId: string, mergeIds: string[]) {
    const result = mergeSkills(workspace, keepId, mergeIds);
    if (!result) return;
    const problem = changesProblem(result.changes);
    if (problem) {
      window.alert(describeProblem(problem));
      return;
    }
    setWorkspace((current) => mergeSkills(current, keepId, mergeIds)?.data ?? current);
    const kept = result.data.skills.find((skill) => skill.id === keepId);
    sync.save(result.changes, { key: `skills:${keepId}`, label: t("Merge skills") + " · " + (kept?.name ?? "") });
  }

  // Opens what a profile suggestion is about, with the missing field focused.
  function openPrompt(prompt: CleanupTarget) {
    if (prompt.section === "profile") {
      setView("profile");
      if (prompt.field) setFocusRequest(`[data-profile-field="${prompt.field}"]`);
      return;
    }
    const list = SECTION_LIST[prompt.section];
    const item = prompt.recordId ? (workspace[list] as Array<{ id: string }>).find((entry) => entry.id === prompt.recordId) : undefined;
    openForm(prompt.section, item as Record<string, unknown> | undefined, prompt.field);
  }

  function removeRecord(section: RecordSection, id: string) {
    if (!window.confirm(t("Remove this item from your career profile?"))) return;
    const key = SECTION_LIST[section];
    const removedItem = (workspace[key] as Array<{ id: string; name?: string; role?: string; qualification?: string }>).find((item) => item.id === id);
    setWorkspace((current) => {
      const next = { ...current, [key]: (current[key] as Array<{ id: string }>).filter((item) => item.id !== id) };
      // Deleting a profile skill also removes it from experiences (the database cascades the links).
      if (key === "skills") {
        const removed = current.skills.find((item) => item.id === id)?.name.toLocaleLowerCase();
        next.experiences = current.experiences.map((item) => ({
          ...item,
          skills: (item.skills ?? []).filter((name) => name.toLocaleLowerCase() !== removed),
        }));
      }
      return next as CareerData;
    });
    // Same key as the record's saves: deleting it clears an earlier rejection of that record.
    sync.save(deleteRecordChanges(key, id), {
      key: `${key}:${id}`,
      label: t("Remove ") + (removedItem?.name ?? removedItem?.role ?? removedItem?.qualification ?? ""),
    });
  }

  // Generate a saved CV snapshot with or without an offer, honoring the owner
  // instructions. Provider failures fall back to confirmed profile facts.
  async function generateDocuments(docs: GeneratedDoc[]) {
    if (!docs.length || generating.length) return;
    const replacing =
      (docs.includes("letter") && generated && Boolean(letterDraft.trim())) ||
      (docs.includes("cv") && tailoredCv !== null);
    if (replacing && !window.confirm(t("Replace your current draft with a new one? Your edits will be lost."))) return;
    const startCvKey = cvKey;
    const startLetterKey = letterKey;
    // The application as it was when generation started, updated with each result for the history.
    let application = currentApplication;
    const facts = careerFacts(workspace);
    const job = { jobTitle, company, jobOffer };
    const tailorCv = docs.includes("cv");
    setGenerating(docs);
    setGenerationNotices((current) =>
      current.filter((notice) => !docs.some((doc) => notice.startsWith(doc + ":"))),
    );
    const [cvResult, letterResult] = await Promise.allSettled([
      tailorCv
        ? requestAI({ task: "rewrite_cv", context: JSON.stringify({ ...facts, ...job }), language: documentLanguage, instructions: cvInstructions.trim() || undefined }, undefined, locale)
        : Promise.resolve(null),
      docs.includes("letter")
        ? requestAI({ task: "generate_letter", context: JSON.stringify({ language: documentLanguage, ...facts, ...job }), language: documentLanguage, instructions: letterInstructions.trim() || undefined }, undefined, locale)
        : Promise.resolve(null),
    ]);
    const notices: string[] = [];
    const reason = (result: PromiseRejectedResult) =>
      result.reason instanceof Error ? result.reason.message : "AI could not complete this request. Please try again.";

    if (docs.includes("cv")) {
      let next: TailoredCv | null = null;
      if (cvResult.status === "fulfilled" && cvResult.value) {
        try {
          next = sanitizeTailoredCv(tailoredCvSchema.parse(JSON.parse(cvResult.value.text)), workspace.experiences, workspace.skills);
          // A new version keeps the experience order the user chose.
          next = { ...next, experienceOrder: cvOrder };
        } catch {
          notices.push("cv:AI returned an unusable response. Please try again.");
        }
      } else if (cvResult.status === "rejected") {
        notices.push("cv:" + reason(cvResult));
      }
      if(next){
      setTailoredCv(next);
      setCvSnapshot(startCvKey);
      application = { ...application, tailoredCv: next, tailoredCvKey: startCvKey };
      recordHistoryEntry(application, { id: newId(), kind: "tailored_cv", cv: next });
      }
    }
    if (docs.includes("letter")) {
      if(letterResult.status === "fulfilled" && letterResult.value){
      const text=letterResult.value.text;
      const method="ai" as const;
      setLetterDraft(text);
      setLetterSnapshot(startLetterKey);
      application = { ...application, letterText: text.slice(0, 30000), letterGenerated: true, letterKey: startLetterKey };
      recordHistoryEntry(application, { id: newId(), kind: "letter", method, text: text.slice(0, 30000) });
      setGenerated(true);
      }else if(letterResult.status === "rejected")notices.push("letter:" + reason(letterResult));
    }
    setGenerationNotices((current) => [...current, ...notices]);

    setGenerating([]);
    if (hasJobTarget(application)) void nameOpenApplication(application, false);
    setOutputTab(docs.includes("cv") ? "cv" : "letter");
    setStudioStep("review");
  }

  function finishPrint() {
    setExportCheck(null);
    // Let React remove the modal and its focus lock before opening print preview.
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      document.getElementById("print-area")?.setAttribute("data-export-approved","true");
      window.print();
    }));
  }

  async function printDocuments(mode: PrintMode) {
    if (exportBusy.current) return;
    exportBusy.current = true;
    flushSync(() => {
      setPrintMode(mode);
      setExportCheck({ mode, checking: true, warnings: [] });
    });
    try {
      const area = document.getElementById("print-area");
      const pages = mode !== "letter" && area ? await measureCvPages(area) : null;
      const warnings = preExportWarnings({
        mode, profile: workspace.profile, cvOutdated: isCvOutdated, letterOutdated: isLetterOutdated, cvPages: pages, cvConfirmations: tailoredCv?.confirmations, letterText: letterDraft,
        // The letter's recipient is checked against the selected offer and the other applications' companies.
        company, otherCompanies: applicationList.filter((item) => item.id !== applicationId).map((item) => item.company), employers: workspace.experiences.map((item) => item.company),
      });
      if (warnings.length) setExportCheck({ mode, checking: false, warnings });
      else finishPrint();
    } finally { exportBusy.current = false; }
  }

  // Browser shortcuts use the currently visible document, not the last export choice.
  // Native browser-menu printing cannot be cancelled: CSS shows guidance until approved.
  useEffect(()=>{
    const keyboard=(event:KeyboardEvent)=>{
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="p"){
        event.preventDefault();
        if(!exportCheck)void printDocuments(view==="create"&&outputTab==="letter"&&letterDraft.trim()?"letter":"cv");
      }
    };
    const after=()=>document.getElementById("print-area")?.removeAttribute("data-export-approved");
    window.addEventListener("keydown",keyboard);window.addEventListener("afterprint",after);
    return ()=>{window.removeEventListener("keydown",keyboard);window.removeEventListener("afterprint",after);};
  });

  function fixExportWarning(warning: ExportWarning) {
    setExportCheck(null);
    if (warning.action === "contact") {
      setView("profile");
      setFocusRequest(`[data-profile-field="${warning.field}"]`);
    } else {
      setView("create");
      setStudioStep("review");
      setOutputTab(warning.action);
    }
  }

  function exportBackup() {
    const blob = new Blob(
      [JSON.stringify({ format: "career-studio-backup-v2", exportedAt: new Date().toISOString(), workspace }, null, 2)],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "career-studio-profile-" + new Date().toISOString().slice(0, 10) + ".json";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  // Profile items still linked to each CV import (shown in Settings).
  const importItemCounts = new Map<string, number>();
  for (const record of [...workspace.experiences, ...workspace.education, ...workspace.skills, ...workspace.credentials, ...workspace.hobbies]) {
    if (record.sourceImportId) importItemCounts.set(record.sourceImportId, (importItemCounts.get(record.sourceImportId) ?? 0) + 1);
  }

  // Deletes a CV import; optionally also the items it created that were never edited.
  async function removeCvImport(id: string, removeUneditedItems: boolean) {
    const result = await deleteCvImport({ id, removeUnedited: removeUneditedItems });
    if (!result.ok) {
      window.alert(t(result.error));
      return;
    }
    setWorkspace((current) => {
      const removed = (record: { sourceImportId?: string | null; edited?: boolean }) =>
        removeUneditedItems && record.sourceImportId === id && !record.edited;
      // Remaining items keep their data and lose their link to the import, as in the database.
      const unlink = <T extends { sourceImportId?: string | null; edited?: boolean }>(list: T[]) =>
        list.filter((record) => !removed(record)).map((record) => (record.sourceImportId === id ? { ...record, sourceImportId: null } : record));
      const removedSkills = new Set(current.skills.filter(removed).map((skill) => skill.name.toLocaleLowerCase()));
      const remaining = cvImports.filter((item) => item.id !== id);
      const wasLatest = cvImports[0]?.id === id;
      return {
        ...current,
        experiences: unlink(current.experiences).map((item) => ({
          ...item,
          skills: (item.skills ?? []).filter((name) => !removedSkills.has(name.toLocaleLowerCase())),
        })),
        education: unlink(current.education),
        skills: unlink(current.skills),
        credentials: unlink(current.credentials),
        hobbies: unlink(current.hobbies),
        // The text of the previous import is loaded again on the next visit.
        ...(wasLatest ? { importedText: "", unassignedText: "", importedFileName: remaining[0]?.fileName ?? "" } : {}),
      };
    });
    setCvImports((list) => list.filter((item) => item.id !== id));
  }

  // Deletes all career data and applications in the database after confirmation.
  const clearBlocked = generating.length > 0 || analyzingMatch || importing || switchingApplication || namingIds.length > 0 || recoveryBusy;
  async function clearWorkspace() {
    if (clearingRef.current || clearBlocked) return;
    if (!window.confirm(t("Delete all your career data, applications, calendar and sharing links? Links given to recruiters will stop working. This cannot be undone."))) return;
    clearingRef.current = true;
    setClearing(true);
    const result = await clearAfterPendingSaves([sync, applicationSync], clearCareerData);
    if (!result.ok) {
      clearingRef.current = false;
      setClearing(false);
      window.alert(t(result.error));
      return;
    }
    // Only a confirmed deletion may erase recovery copies. Keep queues paused
    // and reload every view (including calendar and sharing) from the server.
    if (ownerId) {
      try { clearRecovery(localStorage, ownerId); } catch { /* storage unavailable */ }
      await clearVoiceRecovery(ownerId).catch(() => undefined);
    }
    window.location.reload();
  }

  function fieldValue(name: string) {
    const value = activeForm?.item?.[name];
    return typeof value === "string" || typeof value === "number"
      ? String(value)
      : "";
  }

  const sortedCredentials = [...workspace.credentials];
  const documentTheme = "document-theme-" + theme;
  const printClass =
    printMode === "cv"
      ? "print-only-cv"
      : printMode === "letter"
        ? "print-only-letter"
        : "print-both";

  if (clearing) return <main className="auth-page" aria-busy="true"><section className="auth-card" role="status"><LoaderCircle className="spin" aria-hidden="true" /><p>{t("Deleting your data. Please keep this page open.")}</p></section></main>;
  if (signingOut) return <main className="auth-page" aria-busy="true"><section className="auth-card" role="status">{t("Signing out…")}</section></main>;

  return (
    <>
      <div className="career-app" id="career-app">
        <aside className={"app-sidebar" + (isMobileMenuOpen ? " mobile-open" : "")}>
          <div className="brand-lockup">
            <div className="brand-mark"><span>c</span></div>
            <div>
              <strong>Career Studio</strong>
              <span>{t("YOUR CAREER, IN ONE PLACE")}</span>
            </div>
            <button
              aria-label={t("Close navigation")}
              className="mobile-close icon-button"
              onClick={() => setIsMobileMenuOpen(false)}
              type="button"
            >
              <X size={18} />
            </button>
          </div>

          <div className="sidebar-caption">{t("WORKSPACE")}</div>
          <nav className="primary-nav" aria-label={t("Main navigation")}>
            {[
              { label: "Overview", ids: ["overview"] },
              { label: "My profile", ids: ["profile", "experience", "education", "skills", "credentials", "hobbies"] },
              { label: "Documents & applications", ids: ["create", "documents", "history"] },
              { label: "Appointments", ids: ["calendar"] },
              { label: "Tools", ids: ["cleanup"] },
            ].map(group => <div className="nav-group" key={group.label}><div className="nav-group-label">{t(group.label)}</div>{NAV_ITEMS.filter(item => group.ids.includes(item.id)).map((item) => {
              const Icon = item.icon;
              const active = item.id === view;
              return (
                <button
                  aria-current={active ? "page" : undefined}
                  className={"nav-item" + (active ? " active" : "")}
                  key={item.id}
                  onClick={() => {
                    if (item.id === "history") openHistory();
                    else if (item.id === "create") createGeneralCv();
                    else {setHistoryAnalyzedOnly(false);setView(item.id);}
                    setIsMobileMenuOpen(false);
                  }}
                  type="button"
                >
                  <Icon size={18} strokeWidth={1.8} />
                  <span>{t(item.label)}</span>
                  {item.id === "calendar" && calendarAlert.count > 0 && (
                    <span className="nav-count" title={t("To look at in the calendar: ") + calendarAlert.count}>
                      <span aria-hidden="true">{calendarAlert.count}</span>
                      <span className="visually-hidden">{t("To look at in the calendar: ") + calendarAlert.count}</span>
                    </span>
                  )}
                  {item.id === "create" && (
                    <span className="nav-new-mark" aria-label={t("Main action")}>↗</span>
                  )}
                </button>
              );
            })}
            {group.label === "Documents & applications" && <button className="nav-item" onClick={() => { setSharingOpen("list"); setIsMobileMenuOpen(false); }}><LinkIcon size={18} /><span>{t("My sharing links")}</span></button>}
            {group.label === "Tools" && <button className="nav-item" disabled={syncState !== "saved" || generating.length > 0 || analyzingMatch} onClick={() => { setVersionsOpen(true); setIsMobileMenuOpen(false); }}><HistoryIcon size={18} /><span>{t("Version history")}</span></button>}
            </div>)}
          </nav>

          <div className="sidebar-bottom">
            <PreferenceControls />
            <AccountCard account={account} />
            <form
              action={async () => {
                setSigningOut(true);
                suspendVoiceRecovery(ownerId);
                await Promise.all([sync.pause(), applicationSync.pause()]);
                sync.reset(); applicationSync.reset();
                try { await forgetLocalCopies(); }
                catch {
                  sync.resume(); applicationSync.resume();
                  resumeVoiceRecovery(ownerId);
                  setSigningOut(false);
                  window.alert(t("Local copies could not be removed. Please try signing out again."));
                  return;
                }
                await signOut();
              }}
              onSubmit={(event) => {
                // On a shared computer, nothing of this account stays in the browser after signing out.
                const unsaved = syncState !== "saved" || recoveredItems.length > 0;
                if (unsaved && !window.confirm(t("Some work is not saved yet. Sign out anyway? It will be deleted from this browser."))) {
                  event.preventDefault();
                  return;
                }
              }}
            >
              <button className="nav-item" type="submit">{t("Sign out")}</button>
            </form>
            <div className="storage-note">
              <span className="storage-dot" />
              <div>
                <strong>{t("Cloud workspace")}</strong>
                <span>{t("Saved to your account")}</span>
              </div>
            </div>
            <button
              className={"nav-item settings-link" + (view === "settings" ? " active" : "")}
              onClick={() => {
                setView("settings");
                setIsMobileMenuOpen(false);
              }}
              type="button"
            >
              <CircleHelp size={18} strokeWidth={1.8} />
              <span>{t("Settings & privacy")}</span>
            </button>
          </div>
        </aside>

        {isMobileMenuOpen && (
          <button
            aria-label={t("Close navigation")}
            className="sidebar-backdrop"
            onClick={() => setIsMobileMenuOpen(false)}
            tabIndex={-1}
            type="button"
          />
        )}

        <section className="workspace-shell">
          <header className="topbar">
            <div className="topbar-leading">
              <button
                aria-label={t("Open navigation")}
                className="icon-button mobile-menu-trigger"
                onClick={() => setIsMobileMenuOpen(true)}
                data-alert={calendarAlert.count > 0 ? "" : undefined}
                type="button"
              >
                <Menu size={20} />
              </button>
              <div className="breadcrumb">
                <span>{t("Workspace")}</span>
                <ChevronRight size={14} />
                <strong>{t(sectionLabel(view))}</strong>
              </div>
            </div>
            <div className="topbar-actions">
              <div className={"save-indicator" + (syncState === "error" ? " save-error" : "")} aria-live="polite">
                {syncState === "saving" ? <LoaderCircle className="spin" size={15} /> : <Save size={15} />}
                {rejectedChanges.length > 0 ? (
                  <Popover>
                    <PopoverTrigger asChild>
                      <button className="text-button save-rejected-trigger" type="button">
                        {t("Not saved: ") + rejectedChanges.length}
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="save-rejected">
                      <p>{t(REJECTED_MESSAGE)}</p>
                      <ul>
                        {rejectedChanges.map((item) => (
                          <li key={item.key}>
                            <span>
                              <strong>{item.label || t("A change")}</strong>
                              <small>{t(item.reason)}</small>
                            </span>
                            {rejectedTarget(item.key) && (
                              <button className="button button-outline small-button" onClick={() => fixRejected(item.key)} type="button">
                                <Pencil size={14} /> {t("Fix")}
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                      <button className="button button-quiet small-button" onClick={reloadSavedData} type="button">
                        <RotateCcw size={14} /> {t("Reload saved data")}
                      </button>
                    </PopoverContent>
                  </Popover>
                ) : <span>{t(activeForm && syncState !== "saving" && syncState !== "error" ? "Form draft — save to apply" : saveStatus)}</span>}
                {rejectedChanges.length > 0 ? null : syncState === "error" && (
                  <button className="text-button" onClick={retrySync} type="button">{t("Retry")}</button>
                )}
              </div>
              <button
                className="button button-outline top-import-button"
                disabled={importing || Boolean(importDraft)}
                onClick={() => importInput.current?.click()}
                type="button"
              >
                {importing ? <LoaderCircle className="spin" size={17} /> : <Upload size={16} />}
                <span>{t("Import CV")}</span>
              </button>
              <span className="import-stage" role="status" aria-atomic="true">
                  {importStage ? (importStage === "reading" ? t("Reading the text of your CV…") : t("Sorting your information with AI…")) : ""}
              </span>
              <input
                accept=".pdf,.docx,.txt"
                disabled={importing || Boolean(importDraft)}
                className="visually-hidden"
                onChange={handleImport}
                ref={importInput}
                type="file"
              />
            </div>
          </header>

          <main className="main-content">
            <RecoveredWork items={recoveredItems} busy={recoveryBusy || switchingApplication || generating.length > 0 || analyzingMatch} onResume={(id) => void resumeRecovered(id)} onDiscard={(id) => void discardRecovered(id)} />
            <p className="recovered-work-notice" role="status" aria-atomic="true">{recoveryNotice}</p>
            {(sync.recoveryError || applicationSync.recoveryError) && syncState !== "saved" && (
              <p className="inline-error" role="alert">{t("The backup copy in this browser is unavailable (storage full or blocked). Keep this page open until your changes are saved.")}</p>
            )}
            {navigationBlocked && <p role="status">{t("Close or save the current dialog before navigating back.")}</p>}
            {(view === "overview" || view === "history") && applicationList.some(app => hasJobTarget(app) && trackers[app.id]?.reminder && !trackers[app.id].reminder?.done) && <ApplicationReminders trackers={trackers} applications={applicationList.filter(hasJobTarget)} onOpen={(id) => void openTracker(id)} busy={trackingBusy} />}
            {view === "calendar" && (
              <CareerCalendar
                feed={calendarFeed}
                ownerName={workspace.profile.name}
                seenAt={calendarSeen}
                onSeen={markCalendarSeen}
                applications={applicationList.filter(hasJobTarget)}
                trackers={trackers}
                onOpenApplication={(id) => void openHistoryApplication(id)}
                onOpenTracker={(id) => void openTracker(id)}
                onTrackerSaved={(item) => setTrackers((current) => ({ ...current, [item.application_id]: item }))}
              />
            )}
            {view === "overview" && (
              <OverviewView
                workspace={workspace}
                prompts={prompts}
                onPrompt={openPrompt}
                importError={importError}
                importedLabel={importedLabel}
                onAdd={(section) => openForm(section)}
                onImport={() => importInput.current?.click()}
                importDisabled={importing || Boolean(importDraft)}
                onNavigate={setView}
                onCreateCv={createGeneralCv}
                onOpenStudio={startOfferAnalysis}
                onAnalyzedOffers={showAnalyzedOffers}
                analyzedOfferCount={new Set(history.filter(entry=>entry.kind==="match_report"&&applicationList.some(app=>app.id===entry.applicationId&&hasJobTarget(app))).map(entry=>entry.applicationId)).size}
                studioBusy={switchingApplication || generating.length>0 || analyzingMatch}
                account={account}
              />
            )}

            {view === "profile" && (
              <ProfileView
                profile={workspace.profile}
                onChange={(profile) => {
                  setWorkspace((current) => ({ ...current, profile }));
                  // Typing is coalesced into one save shortly after the last keystroke.
                  sync.saveDebounced("profile", { profile }, { label: t("Personal profile") });
                }}
              />
            )}

            {view === "experience" && (
              <RecordsView
                title={t("Experience")}
                eyebrow={t("CAREER HISTORY")}
                description={t("Capture roles, responsibilities, and the work you want to bring forward.")}
                actionLabel={t("Add experience")}
                icon={<BriefcaseBusiness size={20} />}
                count={workspace.experiences.length}
                onAdd={() => openForm("experience")}
                secondaryAction={
                  <button className="button button-outline" onClick={() => setVoiceOpen(true)} type="button">
                    <Mic size={16} /> {t("Describe out loud")}
                  </button>
                }
              >
                {workspace.experiences.length ? (
                  <div className="record-list">
                    {sortByRecent(workspace.experiences).map((item) => (
                      <ExperienceCard
                        item={item}
                        key={item.id}
                        onEdit={() => openForm("experience", item)}
                        onReview={() => setReviewExperience({ ...item })}
                        onRemove={() => removeRecord("experience", item.id)}
                      />
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={<BriefcaseBusiness size={21} />}
                    title={t("No experience added yet")}
                    detail={t("Add a role, contract, internship, or other relevant work.")}
                    action={t("Add experience")}
                    onAction={() => openForm("experience")}
                  />
                )}
              </RecordsView>
            )}

            {view === "education" && (
              <RecordsView
                title={t("Education")}
                eyebrow={t("STUDY & TRAINING")}
                description={t("Add degrees, diplomas, courses, and other formal study.")}
                actionLabel={t("Add education")}
                icon={<GraduationCap size={20} />}
                count={workspace.education.length}
                onAdd={() => openForm("education")}
              >
                {workspace.education.length ? (
                  <div className="record-list">
                    {workspace.education.map((item) => (
                      <EducationCard
                        item={item}
                        key={item.id}
                        onEdit={() => openForm("education", item)}
                        onRemove={() => removeRecord("education", item.id)}
                      />
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={<GraduationCap size={21} />}
                    title={t("No education added yet")}
                    detail={t("List your diplomas, qualifications, and training.")}
                    action={t("Add education")}
                    onAction={() => openForm("education")}
                  />
                )}
              </RecordsView>
            )}

            {view === "skills" && (
              <RecordsView
                title={t("Skills")}
                eyebrow={t("WHAT YOU CAN DO")}
                description={t("Keep a reusable list of strengths, tools, and specialist knowledge.")}
                actionLabel={t("Add skill")}
                icon={<Sparkles size={20} />}
                count={workspace.skills.length}
                onAdd={() => openForm("skill")}
              >
                {workspace.skills.length ? (
                  <SkillsList
                    skills={workspace.skills}
                    usage={(name) => skillUsage(workspace, name)}
                    onEdit={(skill) => openForm("skill", skill)}
                    onRemove={(skill) => removeRecord("skill", skill.id)}
                    onMerge={mergeSkillRecords}
                  />
                ) : (
                  <EmptyState
                    icon={<Sparkles size={21} />}
                    title={t("No skills added yet")}
                    detail={t("Add skills you want available when tailoring a CV.")}
                    action={t("Add skill")}
                    onAction={() => openForm("skill")}
                  />
                )}
              </RecordsView>
            )}

            {view === "credentials" && (
              <RecordsView
                title={t("Certificates & diplomas")}
                eyebrow={t("CREDENTIALS")}
                description={t("Keep certificates, licences, professional memberships, and other credentials together.")}
                actionLabel={t("Add credential")}
                icon={<Award size={20} />}
                count={workspace.credentials.length}
                onAdd={() => openForm("credential")}
              >
                {workspace.credentials.length ? (
                  <div className="record-list">
                    {sortedCredentials.map((item) => (
                      <CredentialCard
                        item={item}
                        key={item.id}
                        onEdit={() => openForm("credential", item)}
                        onRemove={() => removeRecord("credential", item.id)}
                      />
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={<Award size={21} />}
                    title={t("No certificates added yet")}
                    detail={t("Add a certificate, licence, membership, or other qualification.")}
                    action={t("Add credential")}
                    onAction={() => openForm("credential")}
                  />
                )}
              </RecordsView>
            )}

            {view === "hobbies" && (
              <RecordsView
                title={t("Hobbies & interests")}
                eyebrow={t("FREE TIME")}
                description={t("Share what you enjoy doing outside work. Choose which interests to show on your CV.")}
                actionLabel={t("Add hobby")}
                icon={<Heart size={20} />}
                count={workspace.hobbies.length}
                onAdd={() => openForm("hobby")}
              >
                {workspace.hobbies.length ? (
                  <div className="record-list">
                    {workspace.hobbies.map((item) => (
                      <article className="record-card" key={item.id}>
                        <div className="record-symbol"><Heart size={18} /></div>
                        <div className="record-main">
                          <div className="record-card-top">
                            <h3>{item.name}</h3>
                            <RecordActions label={item.name} onEdit={() => openForm("hobby", item)} onRemove={() => removeRecord("hobby", item.id)} />
                          </div>
                          {item.details && <p className="record-description">{item.details}</p>}
                          <RecordNotes notes={item.notes} />
                          <div className="record-date">{t(item.showOnCv ? "Shown on your CV" : "Not shown on your CV")}</div>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <EmptyState icon={<Heart size={21} />} title={t("No hobbies added yet")} detail={t("Add activities you enjoy, such as reading, hiking, music, or volunteering.")} action={t("Add hobby")} onAction={() => openForm("hobby")} />
                )}
              </RecordsView>
            )}

            {view === "documents" && <DocumentLibrary applications={applicationList} onOpen={openHistoryApplication} onCreate={createGeneralCv} busy={switchingApplication || generating.length > 0 || analyzingMatch}/>}
            {view === "create" && (switchingApplication ? <section className="panel dossier-loading" role="status" aria-live="polite" aria-busy="true"><LoaderCircle className="spin" size={22}/><p>{t("Opening the dossier…")}</p></section> :
              <>
              <StudioHeader
                general={!hasJobTarget(currentApplication)}
                applications={applicationList}
                currentId={applicationId}
                busy={switchingApplication || generating.length > 0 || analyzingMatch}
                name={applicationName}
                fallbackName={applicationLabel({ name: "", jobTitle, company })}
                naming={namingIds.includes(applicationId)}
                onNameChange={(value) => setApplicationName(value.slice(0, MAX_APPLICATION_NAME))}
                onSuggestName={() => void nameOpenApplication(currentApplication, true)}
                onOpen={openApplication}
                onNew={hasJobTarget(currentApplication) ? startNewApplication : createGeneralCv}
                onDelete={removeCurrentApplication}
                step={studioStep}
                onStepChange={setStudioStep}
                offerStatus={jobMatch ? `${jobMatch.score}/100` : ""}
                documentsStatus={[tailoredCv && t("CV"), generated && t("Letter")].filter(Boolean).join(" · ")}
              />
              {hasJobTarget(currentApplication) && <div className="tracker-strip"><button className="button button-outline" disabled={trackingBusy} onClick={() => void openTracker(applicationId)}>{t("Application tracker")} · {t(STATUS_LABELS[trackers[applicationId]?.status ?? "preparing"])}</button></div>}
              <div role="status" aria-atomic="true">{adaptationNotice && <p className="panel document-adaptation-notice">{t(adaptationNotice)}</p>}</div>
              <CreateDocumentsView
                cvOrder={cvOrder}
                onCvOrderChange={setCvOrder}
                voice={voice}
                key={applicationId}
                step={studioStep}
                onStepChange={setStudioStep}
                profile={workspace.profile}
                workspace={workspace}
                jobMatch={jobMatch}
                analyzingMatch={analyzingMatch}
                jobMatchError={jobMatchError}
                isMatchOutdated={isMatchOutdated}
                onAnalyzeMatch={analyzeMatch}
                jobTitle={jobTitle}
                company={company}
                jobOffer={jobOffer}
                includeCv={includeCv}
                includeLetter={includeLetter}
                includeImportedText={includeImportedText}
                theme={theme}
                structure={structure}
                showLinkedinQr={showLinkedinQr}
                documentLanguage={documentLanguage}
                onDocumentLanguageChange={setDocumentLanguage}
                generated={generated}
                generating={generating}
                notices={generationNotices}
                isCvOutdated={isCvOutdated}
                isLetterOutdated={isLetterOutdated}
                letterDraft={letterDraft}
                tailoredCv={tailoredCv}
                cvInstructions={cvInstructions}
                letterInstructions={letterInstructions}
                outputTab={outputTab}
                onJobTitleChange={setJobTitle}
                onCompanyChange={setCompany}
                onJobOfferChange={setJobOffer}
                onCvInstructionsChange={setCvInstructions}
                onLetterInstructionsChange={setLetterInstructions}
                recoveryOwner={ownerId}
                recoveryApplication={currentApplication}
                onTailoredCvChange={(next) => { if (next && !tailoredCv) setCvSnapshot(cvKey); setTailoredCv(next); }}
                onIncludeCvChange={setIncludeCv}
                onIncludeLetterChange={setIncludeLetter}
                onIncludeImportedTextChange={setIncludeImportedText}
                onThemeChange={setTheme}
                onStructureChange={setStructure}
                onShowLinkedinQrChange={setShowLinkedinQr}
                onGenerate={generateDocuments}
                onDismissNotice={(notice) =>
                  setGenerationNotices((current) => current.filter((item) => item !== notice))
                }
                onLetterChange={setLetterDraft}
                onOutputTabChange={setOutputTab}
                onPrint={printDocuments}
                onShare={() => setSharingOpen("create")}
              />
              {studioStep !== "offer" && <section className="panel studio-offer-choice">
                <h2>{t(hasJobTarget(currentApplication) ? "Selected offer" : "Adapt your documents to an offer?")}</h2>
                {hasJobTarget(currentApplication) ? <><p><strong>{jobTitle || t("Offer")}</strong> {company}</p><div className="calendar-actions"><button className="button button-outline" onClick={() => setStudioStep("offer")}>{t("Edit offer")}</button><button className="button button-quiet" disabled={switchingApplication || generating.length > 0 || analyzingMatch} onClick={removeOfferFromDocuments}>{t("Continue without this offer")}</button></div></> : <><p>{t("Choose an offer to tailor your CV, cover letter, or both. Without an offer, create your documents from your profile.")}</p><button className="button button-outline" onClick={() => setStudioStep("offer")}>{t("Add a job offer")}</button></>}
                <EvaluatedOfferPicker entries={history} applications={applicationList} busy={switchingApplication || generating.length > 0 || analyzingMatch} currentId={applicationId} onAdapt={adaptToEvaluatedOffer} onOpen={openEvaluatedOffer}/>
              </section>}

              </>
            )}

            {view === "history" && (
              <HistoryView
                initialAnalyzedOnly={historyAnalyzedOnly}
                trackers={trackers}
                onTrack={(id) => void openTracker(id)}
                trackingBusy={trackingBusy}
                entries={history.filter(e => applicationList.some(a => a.id === e.applicationId && hasJobTarget(a)))}
                applications={applicationList.filter(hasJobTarget)}
                experiences={workspace.experiences}
                onOpenApplication={openHistoryApplication}
                namingIds={namingIds}
                onRename={renameFromHistory}
                onNameWithAI={nameFromHistory}
                onDelete={removeHistoryEntry}
                onCreate={() => openNewInStudio("offer")}
              />
            )}

{(view === "overview" || view === "history") && !applicationList.some(app => hasJobTarget(app) && trackers[app.id]?.reminder && !trackers[app.id].reminder?.done) && <ApplicationReminders trackers={trackers} applications={applicationList.filter(hasJobTarget)} onOpen={(id) => void openTracker(id)} busy={trackingBusy} />}
            <div hidden={view !== "cleanup"}><ProfileCleanup data={workspace} initial={initialCleanup} onReview={openPrompt} onSkills={() => setView("skills")} /></div>
            {view === "settings" && (
              <SettingsView
                saveStatus={saveStatus}
                importedFileName={workspace.importedFileName}
                onExport={exportBackup}
                onClear={clearWorkspace}
                clearDisabled={clearBlocked}
                importsPanel={<CvImportsPanel imports={cvImports} itemCounts={importItemCounts} onDelete={removeCvImport} />}
              />
            )}
            {(view === "overview" || view === "history" || view === "create" || view === "calendar") && trackingError && <p className="inline-error" role="alert">{t(trackingError)}</p>}
          </main>
        </section>
      </div>

      {trackingId && <ApplicationTracker key={trackingId} initial={trackers[trackingId] ?? emptyTracker(trackingId)} title={applicationLabel(applicationList.find((item) => item.id === trackingId) ?? { name: "", jobTitle: "", company: "" }) || t("Untitled application")} onSaved={(item) => setTrackers((current) => ({ ...current, [item.application_id]: item }))} onClose={() => setTrackingId(null)} />}
      {versionsOpen && <VersionHistory canRestore={syncState === "saved" && generating.length === 0 && !analyzingMatch} onClose={() => setVersionsOpen(false)} />}
      {sharingOpen && <CvSharing initialMode={sharingOpen} letter={letterDraft} letterOutdated={isLetterOutdated} data={workspace} tailored={tailoredCv} theme={theme} structure={structure} linkedinQr={showLinkedinQr} language={documentLanguage} applicationId={applicationId} outdated={isCvOutdated} onClose={() => setSharingOpen(false)} />}
      {reviewExperience && <ExperienceReviewDialog item={reviewExperience} onClose={() => setReviewExperience(null)} onApply={(description) => {
        const position = workspace.experiences.findIndex((item) => item.id === reviewExperience.id);
        const current = workspace.experiences[position];
        if (!current || JSON.stringify(current) !== JSON.stringify(reviewExperience)) return "This experience changed during the review. Close and reopen the review before applying.";
        const item = { ...current, description, edited: true };
        const changes: CareerChanges = { experiences: [{ ...item, position }] };
        const problem = changesProblem(changes);
        if (problem) return describeProblem(problem);
        setWorkspace((data) => ({ ...data, experiences: data.experiences.map((entry) => entry.id === item.id ? item : entry) }));
        sync.save(changes, { key: "experiences:" + item.id, label: item.role || t("Experience") });
        return null;
      }} />}
      <VoiceExperienceDialog
        // A resumed recording starts a fresh dialog with its saved state.
        key={restoredVoice?.id ?? "voice"}
        open={voiceOpen}
        settings={voice}
        profileSkills={workspace.skills.map((skill) => skill.name)}
        onClose={() => { setVoiceOpen(false); setRestoredVoice(null); }}
        onReview={(draft) => { setRestoredVoice(null); reviewVoiceDraft(draft); }}
        recoveryOwner={ownerId}
        restored={restoredVoice ?? undefined}
      />
      {restoredVision?.data.target && restoredVision.data.target.application.id === applicationId && (() => {
        const field = restoredVision.data.target.field;
        const text = field === "cv" ? cvInstructions : letterInstructions;
        return (
          <VoiceExperienceDialog
            key={restoredVision.id}
            open
            settings={voice}
            profileSkills={[]}
            onClose={() => setRestoredVision(null)}
            recoveryOwner={ownerId}
            recoveryTarget={{ application: currentApplication, field }}
            restored={restoredVision}
            textEntry={{
              title: field === "cv" ? "Your vision for the CV (optional)" : "Your vision for the letter (optional)",
              maxLength: Math.max(0, 3000 - text.length - (text ? 2 : 0)),
              onApply: (value) => {
                const combined = text + (text ? "\n\n" : "") + value;
                if (combined.length > 3000) return;
                if (field === "cv") setCvInstructions(combined); else setLetterInstructions(combined);
              },
            }}
          />
        );
      })()}
      <Dialog open={Boolean(activeForm)} onOpenChange={(open) => !open && closeForm()}>
        <DialogContent className="record-dialog" closeLabel={t("Close")}>
          <DialogHeader>
            <DialogTitle>
              {activeForm?.item && !activeForm.draft ? t("Edit ") : t("Add ")}
              {activeForm?.section === "experience"
                ? t("experience")
                : activeForm?.section === "education"
                  ? t("education")
                  : activeForm?.section === "skill"
                    ? t("skill")
                    : activeForm?.section === "hobby" ? t("hobby") : t("credential")}
            </DialogTitle>
            <DialogDescription>
              {t("Changes in this form are added to your profile only when you save.")}</DialogDescription>
          </DialogHeader>
          {activeForm && (
            <form className="record-form" onSubmit={saveRecord} ref={recordFormRef}>
              {activeForm.section === "experience" && (
                <>
                  <div className="form-grid">
                    <FormField label={t("Job title")} required>
                      <input
                        autoFocus
                        defaultValue={fieldValue("role")}
                        name="role"
                        placeholder={t("e.g. Project manager")}
                        required
                      />
                    </FormField>
                    <FormField label={t("Company")}>
                      <input
                        defaultValue={fieldValue("company")}
                        name="company"
                        placeholder={t("Organization")}
                      />
                    </FormField>
                    <FormField label={t("Location")}>
                      <input
                        defaultValue={fieldValue("location")}
                        name="location"
                        placeholder={t("City, country or Remote")}
                      />
                    </FormField>
                    <div className="form-grid two-columns">
                      <FormField label={t("From")}>
                        <input
                          defaultValue={fieldValue("startDate")}
                          name="startDate"
                          placeholder={t("e.g. Jan 2022")}
                        />
                      </FormField>
                      <FormField label={t("To")}>
                        <input
                          defaultValue={fieldValue("endDate")}
                          disabled={Boolean(activeForm.item?.current)}
                          name="endDate"
                          placeholder={t("e.g. Mar 2025")}
                        />
                      </FormField>
                    </div>
                  </div>
                  <label className="check-row">
                    <input
                      defaultChecked={Boolean(activeForm.item?.current)}
                      name="current"
                      onChange={(event) => {
                        const end = document.querySelector<HTMLInputElement>(
                          'input[name="endDate"]',
                        );
                        if (end) end.disabled = event.currentTarget.checked;
                      }}
                      type="checkbox"
                    />
                    <span>{t("I currently work here")}</span>
                  </label>
                  <FormField label={t("What you did")}>
                    <textarea
                      defaultValue={fieldValue("description")}
                      name="description"
                      placeholder={t("Responsibilities, achievements, or outcomes — one point per line.")}
                      rows={5}
                    />
                  </FormField>
                  <SuggestionInput
                    key={String(activeForm.item?.id ?? "new-experience")}
                    name="experienceSkills"
                    multiple
                    initial={parseExperienceSkills(activeForm.item?.skills)}
                    catalog={skillSuggestions}
                    existing={workspace.skills.map((skill) => skill.name)}
                    label={t("Skills used in this experience")}
                    help={t("Pick skills or type your own and press Enter. You can paste a comma-separated list. Skills are added to your profile; removing a tag only unlinks it from this experience.")}
                  />
                </>
              )}
              {activeForm.section === "education" && (
                <>
                  <FormField label={t("Degree or qualification")} required>
                    <input
                      autoFocus
                      defaultValue={fieldValue("qualification")}
                      name="qualification"
                      placeholder={t("e.g. Diploma in business management")}
                      required
                    />
                  </FormField>
                  <div className="form-grid">
                    <FormField label={t("School or institution")}>
                      <input
                        defaultValue={fieldValue("institution")}
                        name="institution"
                        placeholder={t("Institution name")}
                      />
                    </FormField>
                    <FormField label={t("Location")}>
                      <input
                        defaultValue={fieldValue("location")}
                        name="location"
                        placeholder={t("City, country")}
                      />
                    </FormField>
                    <FormField label={t("From")}>
                      <input
                        defaultValue={fieldValue("startDate")}
                        name="startDate"
                        placeholder={t("e.g. 2018")}
                      />
                    </FormField>
                    <FormField label={t("To")}>
                      <input
                        defaultValue={fieldValue("endDate")}
                        name="endDate"
                        placeholder={t("e.g. 2020")}
                      />
                    </FormField>
                  </div>
                  <FormField label={t("Details")}>
                    <textarea
                      defaultValue={fieldValue("details")}
                      name="details"
                      placeholder={t("Relevant subjects, honours, or additional details.")}
                      rows={3}
                    />
                  </FormField>
                </>
              )}
              {activeForm.section === "skill" && (
                <div className="form-grid">
                  <SuggestionInput key={String(activeForm.item?.id ?? "new-skill")} name="name" label={t("Skill")} initial={fieldValue("name")} catalog={skillSuggestions} existing={workspace.skills.map((skill) => skill.name)} required />
                  <FormField label={t("Category (optional)")} help={t("Choose an existing category or type your own. This makes your skills easier to find.")}>
                    <input list="profile-skill-categories"
                      defaultValue={fieldValue("category")}
                      name="category"
                      placeholder={t("e.g. Leadership, software, language")}
                    /><datalist id="profile-skill-categories">{[...new Set(workspace.skills.map(s => s.category.trim()).filter(Boolean))].sort((a,b) => a.localeCompare(b,locale)).map(category => <option key={category} value={category}/>)}</datalist>
                  </FormField>
                </div>
              )}
              {activeForm.section === "hobby" && (
                <>
                  <SuggestionInput key={String(activeForm.item?.id ?? "new-hobby")} name="name" label={t("Hobby or interest")} initial={fieldValue("name")} catalog={hobbySuggestions} required />
                  <FormField label={t("Type")}>
                    <select name="kind" defaultValue={fieldValue("kind") || "hobby"}>
                      <option value="hobby">{t("Hobby")}</option>
                      <option value="interest">{t("Interest")}</option>
                      <option value="habit">{t("Habit")}</option>
                    </select>
                  </FormField>
                  <FormField label={t("Details (optional)")}>
                    <textarea name="details" defaultValue={fieldValue("details")} placeholder={t("What do you enjoy about this activity?")} rows={3} maxLength={2000} />
                  </FormField>
                  <label className="check-row">
                    <input type="checkbox" name="showOnCv" defaultChecked={Boolean(activeForm.item?.showOnCv)} />
                    <span>{t("Show this interest on my CV")}</span>
                  </label>
                </>
              )}
              {activeForm.section === "credential" && (
                <>
                  <div className="form-grid">
                    <FormField label={t("Name")} required>
                      <input
                        autoFocus
                        defaultValue={fieldValue("name")}
                        name="name"
                        placeholder={t("e.g. First aid certificate")}
                        required
                      />
                    </FormField>
                    <FormField label={t("Type")}>
                      <input
                        defaultValue={fieldValue("type") || t("Certificate")}
                        name="type"
                        placeholder={t("Certificate, licence, membership…")}
                      />
                    </FormField>
                    <FormField label={t("Issued by")}>
                      <input
                        defaultValue={fieldValue("issuer")}
                        name="issuer"
                        placeholder={t("Awarding organization")}
                      />
                    </FormField>
                    <FormField label={t("Credential ID (optional)")}>
                      <input
                        defaultValue={fieldValue("credentialId")}
                        name="credentialId"
                        placeholder={t("Reference number")}
                      />
                    </FormField>
                    <FormField label={t("Issue date")}>
                      <input
                        defaultValue={fieldValue("issueDate")}
                        name="issueDate"
                        placeholder={t("e.g. Jun 2024")}
                      />
                    </FormField>
                    <FormField label={t("Expiry date")}>
                      <input
                        defaultValue={fieldValue("expiryDate")}
                        name="expiryDate"
                        placeholder={t("e.g. Jun 2027")}
                      />
                    </FormField>
                  </div>
                  <FormField label={t("Verification link (optional)")}>
                    <input
                      defaultValue={fieldValue("url")}
                      name="url"
                      placeholder="https://"
                      type="url"
                    />
                  </FormField>
                </>
              )}
              {/* Text attached to this item, e.g. CV details that fit no other field. */}
              <FormField
                label={t("Notes (optional)")}
                help={activeForm.item?.sourceImportId ? t("Includes details from your imported CV that belong to this item.") : undefined}
              >
                <textarea
                  defaultValue={fieldValue("notes")}
                  maxLength={activeForm.section === "skill" || activeForm.section === "hobby" ? 4000 : 10000}
                  name="notes"
                  placeholder={t("Context, level, results, or anything else about this item.")}
                  rows={3}
                />
              </FormField>
              {formError && <p className="form-error" role="alert">{formError}</p>}
              <DialogFooter className="form-actions">
                <button
                  className="button button-quiet"
                  onClick={closeForm}
                  type="button"
                >
                  {t("Cancel")}</button>
                <button className="button button-primary" type="submit">
                  {t("Save to profile")}</button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(importDraft)}
        onOpenChange={(open) => { if (!open) cancelImportReview(); }}
      >
        <DialogContent className="import-dialog" closeLabel={t("Close")}>
          <DialogHeader>
            <div className="dialog-icon"><FileText size={19} /></div>
            <DialogTitle>{t("Review extracted information")}</DialogTitle>
            <DialogDescription>
              {importDraft?.fileName} {t("· Check the text before adding it to your profile.")}</DialogDescription>
          </DialogHeader>
          {importDraft && (
            <div className="import-review">
              <div className="privacy-callout">
                <span><Check size={15} /></span>
                <p>
                  {importDraft.method === "ai"
                    ? t("The file was read in this browser. Only its text was sent to the AI service to sort it into your profile. The text is saved to your account; the file and its images are not uploaded.")
                    : t("The file was read in this browser and is not uploaded. Its text is saved to your account with the items you add.")}</p>
              </div>
              {importDraft.aiNotice && (
                <p className="import-notice" role="status">
                  {t("AI sorting was not available, so basic heading and date detection was used.")} {t(importDraft.aiNotice)}
                </p>
              )}
              {importDraft.imageOnlyPages > 0 && (
                <p className="import-notice" role="status">
                  {t("Pages made only of images were ignored: ")}{importDraft.imageOnlyPages}
                </p>
              )}
              {importDraft.truncated && (
                <p className="import-notice" role="status">
                  {t("This CV is very long; only its first part was sorted by AI.")}
                </p>
              )}
              <div className="import-section">
                <label className="check-row import-check">
                  <input
                    checked={importSelection.contact}
                    onChange={(event) =>
                      setImportSelection((current) => ({
                        ...current,
                        contact: event.currentTarget.checked,
                      }))
                    }
                    type="checkbox"
                  />
                  <span>
                    <strong>{t("Contact details and profile summary")}</strong>
                    <small>
                      {[
                        importDraft.profile.name,
                        importDraft.profile.title,
                        importDraft.profile.email,
                        importDraft.profile.phone,
                        importDraft.profile.location,
                        importDraft.profile.website,
                        importDraft.profile.linkedin,
                      ]
                        .filter(Boolean)
                        .join(" · ") || t("No contact details detected")}
                    </small>
                    {importDraft.profile.summary && (
                      <small className="summary-snippet">
                        {importDraft.profile.summary.slice(0, 260)}
                      </small>
                    )}
                  </span>
                </label>
              </div>
              {importPlan && (
                <ImportReview
                  onChange={setImportPlan}
                  plan={importPlan}
                  showModes={profileHasRecords(workspace)}
                />
              )}
              {importDraft.unassignedText && (
                <details className="source-text" open>
                  <summary>{t("Text not attached to any item")}</summary>
                  <pre>{importDraft.unassignedText}</pre>
                </details>
              )}
              <details className="source-text">
                <summary>{t("View extracted CV text")}</summary>
                <pre>{importDraft.text}</pre>
              </details>
              <p className="import-footnote">
                {importDraft.method === "ai"
                  ? t("AI sorted this information from your CV text. Check it before adding it; every item can be edited afterwards in its section.")
                  : t("Headings and dates are recognized heuristically. Review imported items for accuracy; scanned PDFs without selectable text need manual entry.")}</p>
            </div>
          )}
          {importReviewError && <p className="form-error" role="alert">{importReviewError}</p>}
          <DialogFooter className="form-actions">
            <button
              className="button button-quiet"
              onClick={cancelImportReview}
              type="button"
            >
              {t("Cancel")}</button>
            <button
              className="button button-primary"
              onClick={applyImport}
              type="button"
            >
              {t("Add selected information")}</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {importError && (
        <div className="toast-error" role="status">
          <FileText size={17} />
          <span>{t(importError)}</span>
          <button aria-label={t("Dismiss")} onClick={() => setImportError("")} type="button">
            <X size={16} />
          </button>
        </div>
      )}

      <Dialog open={exportCheck !== null} onOpenChange={(open) => { if (!open && !exportCheck?.checking) setExportCheck(null); }}>
        <DialogContent className="record-dialog export-check-dialog" closeLabel={t("Close")} showCloseButton={!exportCheck?.checking}>
          <DialogHeader>
            <DialogTitle>{t("Before you export")}</DialogTitle>
            <DialogDescription>{t("Review these suggestions, or export the document as it is.")}</DialogDescription>
          </DialogHeader>
          {exportCheck?.checking ? <p role="status">{t("Checking document length…")}</p> : <>
            <ul className="export-check-list">{exportCheck?.warnings.map((warning) => <li key={warning.id}>
              <div><strong>{t(warning.message)}</strong>{warning.pages && <p>{t("Estimated A4 pages: ") + warning.pages}</p>}{warning.detail && <p>{t(warning.detail.label)}<span className="export-check-detail">{warning.detail.value}</span></p>}</div>
              <button className="button button-outline small-button" onClick={() => fixExportWarning(warning)}>{t(warning.action === "contact" ? "Edit contact details" : warning.action === "cv" ? "Review CV" : "Review letter")}</button>
            </li>)}</ul>
            <p className="export-check-note">{t("Page counts are estimates based on the A4 print layout. Check the final print preview; margins, scaling, and page breaks can change the result.")}</p>
            <DialogFooter className="form-actions">
              <button className="button button-quiet" onClick={() => setExportCheck(null)}>{t("Cancel")}</button>
              <button className="button button-primary" onClick={finishPrint}>{t("Export anyway")}</button>
            </DialogFooter>
          </>}
        </DialogContent>
      </Dialog>
      <div
        className={"print-area " + printClass}
        data-print-mode={printMode}
        id="print-area"
        data-export-guard="true"
      >
        <p className="print-check-required">{t("Close this print preview and use Export or Ctrl+P in the application to check and choose your documents.")}</p>
        {/* The export menu chooses what is printed, independent of the Documents step toggles. */}
        {printMode !== "letter" && (
          <div className="print-page print-cv">
            <ResumeDocument
              profile={workspace.profile}
              experiences={workspace.experiences}
              education={workspace.education}
              skills={workspace.skills}
              credentials={workspace.credentials}
              hobbies={workspace.hobbies}
              includeImportedText={includeImportedText}
              importedText={workspace.importedText}
              theme={theme}
              structure={structure}
              linkedinQr={showLinkedinQr}
              tailored={tailoredCv}
              language={documentLanguage}
            />
          </div>
        )}
        {printMode !== "cv" && letterDraft.trim() !== "" && (
          <div className="print-page print-letter-page">
            <LetterDocument
              profile={workspace.profile}
              text={letterDraft}
              theme={theme}
              className={documentTheme}
              language={documentLanguage}
            />
          </div>
        )}
      </div>
    </>
  );
}

/** Suggestions shown before "Show all". */
const VISIBLE_PROMPTS = 4;

/** Chooses the language of the CV and letter; each name is written in its own language. */
function DocumentLanguageSelect({ value, onChange }: { value: DocumentLanguage; onChange: (value: DocumentLanguage) => void }) {
  return (
    <select value={value} onChange={(event) => onChange(event.target.value === "en" ? "en" : "fr")}>
      {DOCUMENT_LANGUAGES.map((language) => <option key={language} lang={language} value={language}>{DOCUMENT_LANGUAGE_NAMES[language]}</option>)}
    </select>
  );
}

function OverviewView({
  workspace,
  prompts,
  onPrompt,
  importError,
  importedLabel,
  onAdd,
  onImport,
  importDisabled,
  onNavigate,
  onCreateCv,
  onOpenStudio,
  onAnalyzedOffers,
  analyzedOfferCount,
  studioBusy,
  account,
}: {
  workspace: CareerData;
  prompts: ProfilePrompt[];
  onPrompt: (prompt: ProfilePrompt) => void;
  importError: string;
  importedLabel: string;
  onAdd: (section: RecordSection) => void;
  onImport: () => void;
  importDisabled: boolean;
  onNavigate: (view: ViewKey) => void;
  /** Starts a new, blank application showing the general CV. */
  onCreateCv: () => void;
  /** Starts a new, blank application on the offer step. */
  onOpenStudio: () => void;
  onAnalyzedOffers: () => void;
  analyzedOfferCount: number;
  studioBusy: boolean;
  account: AccountIdentity;
}) {
  const { t, locale } = usePreferences();
  const [showAllPrompts, setShowAllPrompts] = useState(false);
  const visiblePrompts = showAllPrompts ? prompts : prompts.slice(0, VISIBLE_PROMPTS);
  const pending = (section: ProfilePrompt["section"]) => prompts.filter((prompt) => prompt.section === section).length;
  // Saved count, plus what is left to complete in that section.
  const rowDetail = (count: number, saved: string, empty: string, section: ProfilePrompt["section"]) => {
    if (!count) return empty;
    const left = pending(section);
    return left ? saved + " · " + left.toLocaleString(locale) + " " + t(left === 1 ? "detail to add" : "details to add") : saved;
  };
  // Google's given name is more reliable than splitting the name when the profile still uses it.
  const profileName = workspace.profile.name.trim();
  const firstName = profileName
    ? (profileName === account.fullName && account.givenName) || profileName.split(" ")[0]
    : account.givenName;
  const stats = [
    { label: t("Experience"), value: workspace.experiences.length, icon: BriefcaseBusiness },
    { label: t("Education"), value: workspace.education.length, icon: GraduationCap },
    { label: t("Skills"), value: workspace.skills.length, icon: Sparkles },
    { label: t("Certificates"), value: workspace.credentials.length, icon: Award },
  ];

  return (
    <div className="view-stack">
      <div className="page-heading overview-heading">
        <div>
          <div className="eyebrow">{t("YOUR CAREER WORKSPACE")}</div>
          <h1>{firstName ? t("Welcome back, ") + firstName : t("Your career profile")}</h1>
          <p>{t("Keep your experience in one place. Shape a clear version for every opportunity.")}</p>
        </div>
        <div className="overview-actions">
          <div className="overview-action-buttons">
            <button className="button button-primary" disabled={studioBusy} onClick={onCreateCv} type="button">
              <FileText size={16} aria-hidden="true" />{t("Create documents")}
            </button>
            <button className="button button-outline" disabled={studioBusy} onClick={onOpenStudio} type="button">
              <Sparkles size={16} aria-hidden="true" />{t("Analyze an offer")}
            </button>
          </div>
          <button className="text-button overview-analyzed-link" onClick={onAnalyzedOffers} type="button">
            {t("Analyzed offers")} <span className="overview-offer-count">{analyzedOfferCount.toLocaleString(locale)}</span><ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="overview-stats">
        {stats.map((stat, index) => {
          const Icon = stat.icon;
          return (
            <div className={"stat-card stat-accent-" + index} key={stat.label}>
              <div className="stat-icon"><Icon size={18} /></div>
              <div className="stat-copy"><strong>{stat.value}</strong><span>{stat.label}</span></div>
              <div className="stat-rule" />
            </div>
          );
        })}
      </div>

      <section className="overview-main-grid">
        <div className="panel setup-panel">
          <div className="panel-heading">
            <div>
              <div className="eyebrow">{t("PROFILE SETUP")}</div>
              <h2>{t("Build your career record")}</h2>
            </div>
            <div className={"completion-badge" + (prompts.length ? "" : " complete")}>
              {prompts.length
                ? <><span className="completion-number">{prompts.length.toLocaleString(locale)}</span><span>{t(prompts.length === 1 ? "suggestion" : "suggestions")}</span></>
                : <><Check size={14} /><span>{t("Essentials complete")}</span></>}
            </div>
          </div>
          {prompts.length > 0 ? (
            <div className="profile-prompts">
              <p className="profile-prompts-intro">{t("To strengthen your CV:")}</p>
              <ul>
                {visiblePrompts.map((prompt) => (
                  <li key={prompt.id}>
                    <button className="profile-prompt" onClick={() => onPrompt(prompt)} type="button">
                      <span>
                        {t(prompt.message)}
                        {prompt.subject && <small>{prompt.subject}</small>}
                      </span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
              {prompts.length > VISIBLE_PROMPTS && (
                <button aria-expanded={showAllPrompts} className="text-button" onClick={() => setShowAllPrompts((value) => !value)} type="button">
                  {showAllPrompts ? t("Show fewer") : t("Show all suggestions") + " (" + prompts.length.toLocaleString(locale) + ")"}
                </button>
              )}
            </div>
          ) : (
            <p className="profile-prompts-intro">{t("Your CV essentials are filled in. Certificates and hobbies are optional.")}</p>
          )}
          <div className="setup-list">
            <SetupRow icon={<UserRound size={17} />} title={t("Personal profile")} detail={workspace.profile.name || t("Add your contact details and summary")} complete={pending("profile") === 0} onOpen={() => onNavigate("profile")} />
            <SetupRow icon={<BriefcaseBusiness size={17} />} title={t("Experience")} detail={rowDetail(workspace.experiences.length, savedCount(locale, "roles", workspace.experiences.length), t("Add past and current roles"), "experience")} complete={workspace.experiences.length > 0 && pending("experience") === 0} onOpen={() => onNavigate("experience")} onAdd={() => onAdd("experience")} addLabel={t("Add experience")} />
            <SetupRow icon={<GraduationCap size={17} />} title={t("Education")} detail={rowDetail(workspace.education.length, savedCount(locale, "education", workspace.education.length), t("Add degrees and study"), "education")} complete={workspace.education.length > 0 && pending("education") === 0} onOpen={() => onNavigate("education")} onAdd={() => onAdd("education")} addLabel={t("Add education")} />
            <SetupRow icon={<Sparkles size={17} />} title={t("Skills")} detail={workspace.skills.length ? savedCount(locale, "skills", workspace.skills.length) : t("Keep a list of relevant strengths")} complete={workspace.skills.length > 0} onOpen={() => onNavigate("skills")} onAdd={() => onAdd("skill")} addLabel={t("Add skill")} />
            <SetupRow icon={<Award size={17} />} title={t("Certificates")} detail={workspace.credentials.length ? savedCount(locale, "credentials", workspace.credentials.length) : t("Add certificates and licences")} complete={workspace.credentials.length > 0} optional onOpen={() => onNavigate("credentials")} onAdd={() => onAdd("credential")} addLabel={t("Add credential")} />
            <SetupRow icon={<Heart size={17} />} title={t("Hobbies & interests")} detail={workspace.hobbies.length ? workspace.hobbies.length.toLocaleString(locale) + " " + t(workspace.hobbies.length === 1 ? "item" : "items") : t("Add what you enjoy outside work")} complete={workspace.hobbies.length > 0} optional onOpen={() => onNavigate("hobbies")} onAdd={() => onAdd("hobby")} addLabel={t("Add hobby")} />
          </div>
        </div>

        <div className="panel import-panel">
          <div className="import-panel-art"><div className="file-illustration"><FileText size={31} /><span><Check size={13} /></span></div></div>
          <div className="eyebrow">{t("START WITH A CV")}</div>
          <h2>{t("Import your existing CV")}</h2>
          <p>{t("Extract contact details, roles, study, skills, and certificates. Review everything before it enters your profile.")}</p>
          <button className="button button-primary import-call-to-action" disabled={importDisabled} onClick={onImport} type="button">
            <Upload size={16} /> {t("Import a CV")}</button>
          <span className="file-types">{t("PDF, DOCX or TXT · up to 20 MB")}</span>
          {importedLabel && (
            <div className="imported-file-note"><Check size={14} /> {t("Last imported:")}{" "}{importedLabel}</div>
          )}
          {importError && <p className="inline-error">{t(importError)}</p>}
          <div className="local-note"><span className="local-note-dot" /> {t("Read in your browser, saved to your account")}</div>
        </div>
      </section>

      <section className="next-step-banner">
        <div className="next-step-symbol"><LayoutTemplate size={19} /></div>
        <div>
          <strong>{t("Ready to tailor a CV?")}</strong>
          <span>{t("Paste a job offer to rank matching experience and draft a motivation letter.")}</span>
        </div>
        <button className="button button-light" disabled={studioBusy} onClick={onOpenStudio} type="button">
          {t("Analyze an offer")}<ArrowRight size={15} />
        </button>
      </section>
    </div>
  );
}

// A section of the profile: the row opens its saved records, the + button adds one.
function SetupRow({
  icon,
  title,
  detail,
  complete,
  optional,
  onOpen,
  onAdd,
  addLabel,
}: {
  icon: ReactNode;
  title: string;
  detail: string;
  complete: boolean;
  /** Optional sections never look incomplete. */
  optional?: boolean;
  onOpen: () => void;
  onAdd?: () => void;
  addLabel?: string;
}) {
  const { t } = usePreferences();
  return (
    <div className="setup-row">
      <button className="setup-row-open" onClick={onOpen} type="button">
        <span className={"setup-row-icon" + (complete ? " complete" : optional ? " optional" : "")}>
          {complete ? <Check size={15} /> : icon}
        </span>
        <span className="setup-row-copy">
          <strong>{title}{optional && <em className="setup-row-optional">{t("Optional")}</em>}</strong>
          <small>{detail}</small>
        </span>
        <ChevronRight size={16} />
      </button>
      {onAdd && (
        <button aria-label={addLabel} className="mini-icon-button setup-row-add" onClick={onAdd} title={addLabel} type="button">
          <Plus size={16} />
        </button>
      )}
    </div>
  );
}

function ProfileView({
  profile,
  onChange,
}: {
  profile: Profile;
  onChange: (profile: Profile) => void;
}) {
  const { t } = usePreferences();
  function update(name: keyof Profile, value: string) {
    onChange({ ...profile, [name]: value });
  }

  return (
    <div className="view-stack">
      <PageHeading eyebrow={t("YOUR DETAILS")} title={t("Personal profile")} description={t("Your contact details and professional introduction appear at the top of your CV.")} />
      <div className="profile-layout">
        <section className="panel form-panel">
          <div className="panel-heading">
            <div><h2>{t("Contact information")}</h2><p>{t("Enter the details you want employers to use.")}</p></div>
            <div className="profile-avatar">{profile.name ? profile.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() : <UserRound size={20} />}</div>
          </div>
          <div className="form-grid">
            <FormField label={t("Full name")} required>
              <input autoComplete="name" data-profile-field="name" onChange={(event) => update("name", event.target.value)} placeholder={t("Your full name")} value={profile.name} />
            </FormField>
            <FormField label={t("Professional title")}>
              <input data-profile-field="title" onChange={(event) => update("title", event.target.value)} placeholder={t("e.g. Operations manager")} value={profile.title} />
            </FormField>
            <FormField label={t("Email")}>
              <input autoComplete="email" data-profile-field="email" onChange={(event) => update("email", event.target.value)} placeholder="you@example.com" type="email" value={profile.email} />
            </FormField>
            <FormField label={t("Phone")}>
              <input autoComplete="tel" data-profile-field="phone" onChange={(event) => update("phone", event.target.value)} placeholder="+1 555 010 2040" type="tel" value={profile.phone} />
            </FormField>
            <FormField label={t("Location")}>
              <input autoComplete="address-level2" data-profile-field="location" onChange={(event) => update("location", event.target.value)} placeholder={t("City, country or Remote")} value={profile.location} />
            </FormField>
            <FormField label={t("Website")}>
              <input onChange={(event) => update("website", event.target.value)} placeholder="yourwebsite.com" value={profile.website} />
            </FormField>
            <FormField
              label="LinkedIn"
              help={profile.linkedin.trim()
                ? linkedinHref(profile.linkedin)
                  ? t("Shown on your CV as a clickable link: ") + shortLink(linkedinHref(profile.linkedin) ?? "")
                  : t("This is not a valid web address.")
                : t("Your profile address or just your handle, e.g. adele-martin.")}
            >
              <input onChange={(event) => update("linkedin", event.target.value)} placeholder="linkedin.com/in/you" value={profile.linkedin} />
            </FormField>
            <div className="field-spacer" />
            <FormField label={t("Professional summary")} help={t("A short introduction in your own words.")}>
              <textarea data-profile-field="summary" onChange={(event) => update("summary", event.target.value)} placeholder={t("Summarize your focus, experience, and strengths.")} rows={6} value={profile.summary} />
            </FormField>
          </div>
          <div className="inline-save-state"><Check size={14} /> {t("Changes save automatically to your account.")}</div>
        </section>
        <aside className="panel profile-tip">
          <span className="tip-icon"><FileBadge size={18} /></span>
          <h3>{t("Keep it specific")}</h3>
          <p>{t("Use a clear job title and a short summary that describes your own work. You can update it for each application.")}</p>
          <div className="tip-divider" />
          <span className="tip-label">{t("VISIBLE ON YOUR CV")}</span>
          <div className="profile-preview-name">{profile.name || t("Your name")}</div>
          <div className="profile-preview-title">{profile.title || t("Professional title")}</div>
          <div className="profile-preview-contact">{profile.email || t("Email address")}{profile.location ? " · " + profile.location : ""}</div>
        </aside>
      </div>
    </div>
  );
}

function PageHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {

  return (
    <div className="page-heading">
      <div className="eyebrow">{eyebrow}</div>
      <h1>{title}</h1>
      <p>{description}</p>
    </div>
  );
}

function RecordsView({
  title,
  eyebrow,
  description,
  actionLabel,
  icon,
  count,
  onAdd,
  secondaryAction,
  children,
}: {
  title: string;
  eyebrow: string;
  description: string;
  actionLabel: string;
  icon: ReactNode;
  count: number;
  onAdd: () => void;
  /** Another way to add, shown next to the main button. */
  secondaryAction?: ReactNode;
  children: ReactNode;
}) {
  const { t, locale } = usePreferences();
  return (
    <div className="view-stack">
      <div className="page-heading records-heading">
        <div>
          <div className="eyebrow">{eyebrow}</div>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        <div className="records-heading-actions">
          {secondaryAction}
          <button className="button button-primary" onClick={onAdd} type="button"><Plus size={17} /> {actionLabel}</button>
        </div>
      </div>
      <div className="records-subheading">
        <span className="section-icon">{icon}</span>
        <strong>{count.toLocaleString(locale)} {t(count === 1 ? "item" : "items")}</strong>
        <span>{t("in your career profile")}</span>
      </div>
      {children}
    </div>
  );
}

function EmptyState({
  icon,
  title,
  detail,
  action,
  onAction,
}: {
  icon: ReactNode;
  title: string;
  detail: string;
  action: string;
  onAction: () => void;
}) {

  return (
    <div className="empty-state">
      <div className="empty-state-icon">{icon}</div>
      <h2>{title}</h2>
      <p>{detail}</p>
      <button className="button button-outline" onClick={onAction} type="button"><Plus size={15} /> {action}</button>
    </div>
  );
}

function RecordActions({
  onEdit,
  onRemove,
  label,
}: {
  onEdit: () => void;
  onRemove: () => void;
  label: string;
}) {
  const { t } = usePreferences();
  return (
    <div className="record-actions">
      <button aria-label={t("Edit ") + label} className="mini-icon-button" onClick={onEdit} type="button"><Pencil size={15} /></button>
      <button aria-label={t("Remove ") + label} className="mini-icon-button remove-button" onClick={onRemove} type="button"><X size={16} /></button>
    </div>
  );
}

function ExperienceCard({
  item,
  onEdit,
  onReview,
  onRemove,
}: {
  item: Experience;
  onEdit: () => void;
  onReview: () => void;
  onRemove: () => void;
}) {
  const { t, locale } = usePreferences();
  const [expanded, setExpanded] = useState(false);
  return (
    <article className="record-card">
      <div className="record-symbol experience-symbol"><BriefcaseBusiness size={18} /></div>
      <div className="record-main">
        <div className="record-card-top">
          <div>
            <h3>{item.role || t("Untitled role")}</h3>
            <div className="record-subtitle">{[item.company, item.location].filter(Boolean).join(" · ") || t("Add a company or location")}</div>
          </div>
          <RecordActions label={item.role || t("experience")} onEdit={onEdit} onRemove={onRemove} />
        </div>
        {(item.startDate || item.endDate || item.current) && <div className="record-date">{humanDate(item.startDate, item.endDate, item.current, locale)}</div>}
        {item.description && <p className={"record-description" + (expanded ? "" : " record-description-compact")}>{item.description}</p>}
        {expanded && <RecordNotes notes={item.notes} />}
        <button className="text-button experience-expand" aria-expanded={expanded} onClick={() => setExpanded(!expanded)} type="button">{t(expanded ? "Show less" : "Show experience details")}{!expanded && !!item.skills?.length && ` · ${item.skills.length} ${t("Skills")}`}</button>
        <button className="button experience-review-button small-button" onClick={onReview} type="button"><Sparkles size={14} /> {t("Review with AI")}</button>
        {expanded && !!item.skills?.length && (
          <div className="experience-skills">
            <span className="field-label">{t("Skills used in this experience")}</span>
            <ul>{item.skills.map((skill) => <li key={skill}>{skill}</li>)}</ul>
          </div>
        )}
      </div>
    </article>
  );
}

function EducationCard({
  item,
  onEdit,
  onRemove,
}: {
  item: Education;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const { t, locale } = usePreferences();
  return (
    <article className="record-card">
      <div className="record-symbol education-symbol"><GraduationCap size={19} /></div>
      <div className="record-main">
        <div className="record-card-top">
          <div>
            <h3>{item.qualification || t("Untitled qualification")}</h3>
            <div className="record-subtitle">{[item.institution, item.location].filter(Boolean).join(" · ") || t("Add an institution or location")}</div>
          </div>
          <RecordActions label={item.qualification || t("education")} onEdit={onEdit} onRemove={onRemove} />
        </div>
        {(item.startDate || item.endDate) && <div className="record-date">{humanDate(item.startDate, item.endDate, false, locale)}</div>}
        {item.details && <p className="record-description">{item.details}</p>}
        <RecordNotes notes={item.notes} />
      </div>
    </article>
  );
}

function CredentialCard({
  item,
  onEdit,
  onRemove,
}: {
  item: Credential;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const { t } = usePreferences();
  return (
    <article className="record-card">
      <div className="record-symbol credential-symbol"><Award size={19} /></div>
      <div className="record-main">
        <div className="record-card-top">
          <div>
            <h3>{item.name || t("Untitled credential")}</h3>
            <div className="record-subtitle">{[item.type, item.issuer].filter(Boolean).join(" · ") || t("Add a type or issuer")}</div>
          </div>
          <RecordActions label={item.name || t("credential")} onEdit={onEdit} onRemove={onRemove} />
        </div>
        <div className="credential-meta">
          {item.issueDate && <span>{t("Issued")}{" "}{item.issueDate}</span>}
          {item.expiryDate && <span>{t("Expires")}{" "}{item.expiryDate}</span>}
          {item.credentialId && <span>ID {item.credentialId}</span>}
          {item.url && <a href={item.url} rel="noreferrer" target="_blank"><LinkIcon size={13} /> {t("Verify")}</a>}
        </div>
        <RecordNotes notes={item.notes} />
      </div>
    </article>
  );
}

// Notes attached to a record, such as CV details that fit no other field.
function RecordNotes({ notes }: { notes?: string }) {
  const { t } = usePreferences();
  if (!notes?.trim()) return null;
  return (
    <div className="record-notes">
      <span className="field-label">{t("Notes")}</span>
      <p>{notes}</p>
    </div>
  );
}

function FormField({
  label,
  required,
  help,
  children,
}: {
  label: string;
  required?: boolean;
  help?: string;
  children: ReactNode;
}) {

  return (
    <label className="form-field">
      <span className="field-label">{label}{required && <i> *</i>}</span>
      {children}
      {help && <small className="field-help">{help}</small>}
    </label>
  );
}

function CreateDocumentsView({
  recoveryOwner,
  recoveryApplication,
  cvOrder,
  onCvOrderChange,
  voice,
  profile,
  workspace,
  step,
  onStepChange,
  jobMatch,
  analyzingMatch,
  jobMatchError,
  isMatchOutdated,
  onAnalyzeMatch,
  jobTitle,
  company,
  jobOffer,
  includeCv,
  includeLetter,
  includeImportedText,
  theme,
  structure,
  showLinkedinQr,
  documentLanguage,
  onDocumentLanguageChange,
  generated,
  generating,
  notices,
  isCvOutdated,
  isLetterOutdated,
  letterDraft,
  tailoredCv,
  cvInstructions,
  letterInstructions,
  outputTab,
  onJobTitleChange,
  onCompanyChange,
  onJobOfferChange,
  onCvInstructionsChange,
  onLetterInstructionsChange,
  onTailoredCvChange,
  onIncludeCvChange,
  onIncludeLetterChange,
  onIncludeImportedTextChange,
  onThemeChange,
  onStructureChange,
  onShowLinkedinQrChange,
  onGenerate,
  onDismissNotice,
  onLetterChange,
  onOutputTabChange,
  onPrint,
  onShare,
}: {
  cvOrder: "recent" | "relevance";
  onCvOrderChange: (value: "recent" | "relevance") => void;
  voice: VoiceSettings;
  profile: Profile;
  workspace: CareerData;
  step: StudioStep;
  onStepChange: (step: StudioStep) => void;
  jobMatch: JobMatch | null;
  analyzingMatch: boolean;
  jobMatchError: string;
  isMatchOutdated: boolean;
  onAnalyzeMatch: () => void;
  jobTitle: string;
  company: string;
  jobOffer: string;
  includeCv: boolean;
  includeLetter: boolean;
  includeImportedText: boolean;
  theme: string;
  structure: string;
  showLinkedinQr: boolean;
  /** Language the CV and letter are written in, independent of the interface. */
  documentLanguage: DocumentLanguage;
  onDocumentLanguageChange: (value: DocumentLanguage) => void;
  generated: boolean;
  generating: GeneratedDoc[];
  notices: string[];
  isCvOutdated: boolean;
  isLetterOutdated: boolean;
  letterDraft: string;
  tailoredCv: TailoredCv | null;
  cvInstructions: string;
  letterInstructions: string;
  outputTab: OutputTab;
  onJobTitleChange: (value: string) => void;
  onCompanyChange: (value: string) => void;
  onJobOfferChange: (value: string) => void;
  onCvInstructionsChange: (value: string) => void;
  onLetterInstructionsChange: (value: string) => void;
  /** Account whose interrupted dictations are kept in this browser, and the application they belong to. */
  recoveryOwner: string;
  recoveryApplication: Application;
  onTailoredCvChange: (value: TailoredCv | null) => void;
  onIncludeCvChange: (value: boolean) => void;
  onIncludeLetterChange: (value: boolean) => void;
  onIncludeImportedTextChange: (value: boolean) => void;
  onThemeChange: (value: string) => void;
  onStructureChange: (value: string) => void;
  onShowLinkedinQrChange: (value: boolean) => void;
  onGenerate: (docs: GeneratedDoc[]) => void;
  onDismissNotice: (notice: string) => void;
  onLetterChange: (value: string) => void;
  onOutputTabChange: (value: OutputTab) => void;
  onPrint: (mode: PrintMode) => void;
  onShare: () => void;
}) {
  const { t, locale } = usePreferences();
  const busy = generating.length > 0;
  const selectedDocs: GeneratedDoc[] = [...(includeCv ? ["cv" as const] : []), ...(includeLetter ? ["letter" as const] : [])];
  const hasJobTarget = Boolean(jobTitle.trim() || company.trim() || jobOffer.trim());
  const cvNotices = notices.filter((notice) => notice.startsWith("cv:"));
  const letterNotices = notices.filter((notice) => notice.startsWith("letter:"));
  const cvReady =
    Boolean(profile.name || profile.title) ||
    workspace.experiences.length > 0 ||
    workspace.education.length > 0 ||
    Boolean(workspace.importedText);
  const letterReady = Boolean(profile.name || profile.summary || workspace.experiences.length);
  const profileReady =
    workspace.experiences.length + workspace.education.length + workspace.skills.length + workspace.credentials.length > 0 ||
    Boolean(profile.summary);
  const canAnalyze = Boolean(jobOffer.trim()) && profileReady && !analyzingMatch;
  const hasDocuments = Boolean(tailoredCv) || generated;
  const letterExportable = generated && Boolean(letterDraft.trim());
  // Vision fields stay folded unless the user already wrote something.
  const [voiceVision, setVoiceVision] = useState<"cv" | "letter" | null>(null);
  const visionText = voiceVision === "cv" ? cvInstructions : letterInstructions;
  const remainingVision = Math.max(0, 3000 - visionText.length - (visionText ? 2 : 0));
  const [cvVisionOpen, setCvVisionOpen] = useState(Boolean(cvInstructions.trim()));
  const [letterVisionOpen, setLetterVisionOpen] = useState(Boolean(letterInstructions.trim()));
  const [editorOpen, setEditorOpen] = useState(false);
  const outdatedDocs: GeneratedDoc[] = [...(isCvOutdated ? ["cv" as const] : []), ...(isLetterOutdated ? ["letter" as const] : [])];
  const analyzeHint = analyzingMatch || canAnalyze
    ? ""
    : !jobOffer.trim()
      ? t("Paste the offer to see how well your profile fits it. This step is optional.")
      : t("Add experience, education, or skills to your profile first.");
  // Once the offer is analyzed, continuing becomes the main action.
  const analyzed = Boolean(jobMatch) && !isMatchOutdated;

  return (
    <div className="view-stack studio">
      <p className="visually-hidden" role="status" aria-atomic="true">{[
        ...cvNotices.map(notice=>t("AI could not update the CV. Your existing document is kept.")+" "+t(notice.slice(3))),
        ...letterNotices.map(notice=>t("AI could not update the letter. Your existing document is kept.")+" "+t(notice.slice(7))),
        outdatedDocs.length?t(hasJobTarget ? "Your profile, the offer, your vision or the document language changed since these documents were generated." : "Your profile, your vision or the document language changed since these documents were generated."):"",
      ].filter(Boolean).join(" ")}</p>
      {voiceVision && <VoiceExperienceDialog open settings={voice} profileSkills={[]} onClose={() => setVoiceVision(null)} recoveryOwner={recoveryOwner} recoveryTarget={{ application: recoveryApplication, field: voiceVision }} textEntry={{
        title: voiceVision === "cv" ? "Your vision for the CV (optional)" : "Your vision for the letter (optional)",
        maxLength: remainingVision,
        onApply: text => {
          const combined = visionText + (visionText ? "\n\n" : "") + text;
          if (combined.length > 3000) return;
          if (voiceVision === "cv") onCvInstructionsChange(combined); else onLetterInstructionsChange(combined);
        },
      }}/>}
      {step === "offer" && (
        <>
          <section className="panel studio-step">
            <div className="form-grid studio-job-grid">
              <FormField label={t("Job title")}>
                <input onChange={(event) => onJobTitleChange(event.target.value)} placeholder={t("e.g. Customer success manager")} value={jobTitle} />
              </FormField>
              <FormField label={t("Company")}>
                <input onChange={(event) => onCompanyChange(event.target.value)} placeholder={t("Organization name")} value={company} />
              </FormField>
            </div>
            <FormField label={t("Job offer")}>
              <textarea
                maxLength={30000}
                onChange={(event) => onJobOfferChange(event.target.value)}
                placeholder={t("Paste the job description here. AI compares it with your profile and uses it to tailor your documents.")}
                rows={10}
                value={jobOffer}
              />
              <span className="field-counter">{jobOffer.length.toLocaleString(locale)} {t("characters")}</span>
            </FormField>
            <div className="studio-actions">
              <button className={"button " + (analyzed ? "button-outline" : "button-primary")} disabled={!canAnalyze} onClick={onAnalyzeMatch} type="button">
                {analyzingMatch ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}
                {analyzingMatch ? t("Analyzing with AI…") : jobMatch ? t("Analyze again") : t("Analyze the offer")}
              </button>
              <button className={"button " + (analyzed ? "button-primary" : "button-quiet")} onClick={() => onStepChange("documents")} type="button">
                {t(analyzed ? "Adapt my documents to this offer" : "Continue to documents")} <ArrowRight size={16} />
              </button>
            </div>
            {analyzeHint && <p className="studio-hint">{analyzeHint}</p>}
            {jobMatchError && <p className="match-error" role="alert">{t(jobMatchError)}</p>}
          </section>
          {jobMatch && (
            <JobMatchReport
              report={jobMatch}
              analyzing={analyzingMatch}
              error=""
              outdated={isMatchOutdated}
              canAnalyze={false}
              hasOffer
              onAnalyze={() => {}}
              readOnly
            />
          )}
        </>
      )}

      {step === "documents" && (
        <section className="panel studio-step">
          <h2 className="studio-title">{t("What do you want to create?")}</h2>
          <div className="studio-doc-cards">
            <div className={"studio-doc-card" + (includeCv ? " selected" : "")}>
              <div className="studio-doc-card-head">
                <div className="doc-toggle-icon"><FileText size={18} /></div>
                <div>
                  <strong>{t(hasJobTarget ? "Tailored CV" : "General CV")}</strong>
                  <small>
                    {!cvReady
                      ? t("Add profile information first")
                      : hasJobTarget
                        ? t("Reordered and reworded for this offer, using only your profile.")
                        : t("Create a general CV from your profile and your instructions.")}
                  </small>
                </div>
                <Switch checked={includeCv} onCheckedChange={onIncludeCvChange} aria-label={t("Include CV")} />
              </div>
              {includeCv && (cvVisionOpen ? (
                <div className="studio-vision-entry"><FormField label={t("Your vision for the CV (optional)")}>
                  <textarea
                    maxLength={3000}
                    onChange={(event) => onCvInstructionsChange(event.target.value)}
                    placeholder={t("e.g. Emphasize my cloud projects, keep it to one page, leave out my first internship…")}
                    rows={3}
                    value={cvInstructions}
                  />
                </FormField><button className="button button-outline small-button" type="button" disabled={busy} onClick={() => setVoiceVision("cv")}><Mic size={16}/>{t("Dictate or import audio")}</button></div>
              ) : (
                <button className="text-button studio-vision-link" onClick={() => setCvVisionOpen(true)} type="button">+ {t("Add your vision")}</button>
              ))}
              {tailoredCv && <small className="studio-doc-done"><Check size={13} /> {t("Already generated")}</small>}
            </div>

            <div className={"studio-doc-card" + (includeLetter ? " selected" : "")}>
              <div className="studio-doc-card-head">
                <div className="doc-toggle-icon letter-toggle-icon"><Mail size={18} /></div>
                <div>
                  <strong>{t("Motivation letter")}</strong>
                  <small>{letterReady ? t(hasJobTarget ? "Written for this job and company, using only your profile." : "Write a general cover letter from your profile and instructions, without a job offer.") : t("Add a profile summary or experience")}</small>
                </div>
                <Switch checked={includeLetter} onCheckedChange={onIncludeLetterChange} aria-label={t("Include motivation letter")} />
              </div>
              {includeLetter && (letterVisionOpen ? (
                <div className="studio-vision-entry"><FormField label={t("Your vision for the letter (optional)")}>
                  <textarea
                    maxLength={3000}
                    onChange={(event) => onLetterInstructionsChange(event.target.value)}
                    placeholder={t("e.g. Formal tone, mention my move to Lyon, under 250 words…")}
                    rows={3}
                    value={letterInstructions}
                  />
                </FormField><button className="button button-outline small-button" type="button" disabled={busy} onClick={() => setVoiceVision("letter")}><Mic size={16}/>{t("Dictate or import audio")}</button></div>
              ) : (
                <button className="text-button studio-vision-link" onClick={() => setLetterVisionOpen(true)} type="button">+ {t("Add your vision")}</button>
              ))}
              {generated && <small className="studio-doc-done"><Check size={13} /> {t("Already generated")}</small>}
            </div>
          </div>
          {selectedDocs.length > 0 && <div className="studio-preparation-options">
            {/* The documents' own language: the interface can stay in French for an English letter. */}
            <label className="form-field"><span>{t("Document language")}</span><DocumentLanguageSelect value={documentLanguage} onChange={onDocumentLanguageChange} /><small className="field-help">{t(documentLanguage === locale ? "Same as the interface." : "Different from the interface, which stays unchanged.")}</small></label>
            {includeCv && <details className="studio-presentation-options"><summary>{t("Document presentation")}</summary><div className="studio-preparation-options">
              <label className="form-field"><span>{t("Theme")}</span><select value={theme} onChange={e => onThemeChange(e.target.value)}>{[["cobalt","Cobalt & ink"],["ocean","Deep ocean"],["plum","Plum & slate"],["forest","Forest"],["mono","Monochrome"]].map(([value,label]) => <option key={value} value={value}>{t(label)}</option>)}</select></label>
              <label className="form-field"><span>{t("Structure")}</span><select value={structure} onChange={e => onStructureChange(e.target.value)}><option value="single">{t("Single column")}</option><option value="sidebar">{t("Profile sidebar")}</option></select></label>
              <label className="form-field"><span>{t("Experience order")}</span><select value={cvOrder} onChange={e => onCvOrderChange(e.target.value as "recent" | "relevance")}><option value="recent">{t("Most recent first")}</option><option value="relevance">{t("Most relevant first")}</option></select></label>
            </div></details>}
          </div>}
          <div className="studio-actions studio-generate-actions">
            <button className="button button-primary" disabled={!selectedDocs.length || busy} onClick={() => onGenerate(selectedDocs)} type="button">
              {busy ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}
              {busy ? t("Generating with AI…") : t("Generate")}
            </button>
            {hasDocuments && !busy && (
              <button className="button button-outline" onClick={() => onStepChange("review")} type="button">
                {t("See my documents")} <ArrowRight size={16} />
              </button>
            )}
            {hasJobTarget && <button className="button button-quiet" onClick={() => onStepChange("offer")} type="button">← {t("Back to the offer")}</button>}
          </div>
        </section>
      )}

      {step === "review" && (
        <section className="panel studio-review">
          {outdatedDocs.length > 0 && (
            <div className="studio-stale">
              <RotateCcw size={15} />
              <span>{t(hasJobTarget ? "Your profile, the offer, your vision or the document language changed since these documents were generated." : "Your profile, your vision or the document language changed since these documents were generated.")}</span>
              <button className="button button-outline small-button" disabled={busy} onClick={() => onGenerate(outdatedDocs)} type="button">{t("Regenerate")}</button>
            </div>
          )}
          <div>
          {cvNotices.map((notice) => (
            <GenerationNotice key={notice} onDismiss={() => onDismissNotice(notice)}>
              {t("AI could not update the CV. Your existing document is kept.")} {t(notice.slice(3))}
            </GenerationNotice>
          ))}
          {letterNotices.map((notice) => (
            <GenerationNotice key={notice} onDismiss={() => onDismissNotice(notice)}>
              {t("AI could not update the letter. Your existing document is kept.")} {t(notice.slice(7))}
            </GenerationNotice>
          ))}

          </div>
          {!hasJobTarget && (
            <div className="studio-general-hint" role="note">
              <FileText size={15} aria-hidden="true" />
              <span>{t(outputTab === "letter" ? "This cover letter is based on your profile, without a job offer. You can add an offer to tailor it." : "This CV is based on your profile, without a job offer. You can add an offer to tailor it.")}</span>
              <button className="button button-outline small-button" onClick={() => onStepChange("offer")} type="button">{t("Add a job offer")}</button>
            </div>
          )}
          <Tabs value={outputTab} onValueChange={(value) => onOutputTabChange(value as OutputTab)} className="preview-tabs">
            <div className="studio-toolbar">
              <TabsList className="preview-tabs-list studio-tabs">
                <TabsTrigger value="cv"><FileText size={15} /> {t("CV")}</TabsTrigger>
                <TabsTrigger value="letter"><Mail size={15} /> {t("Letter")}</TabsTrigger>
              </TabsList>
              <div className="studio-toolbar-actions">
                {outputTab === "cv" && <span className="studio-badge">{tailoredCv ? t("Personalized CV") : t("General CV")}</span>}
                {/* Shown when the documents are not in the interface language, so the difference is never a surprise. */}
                {documentLanguage !== locale && <span className="studio-badge studio-language-badge">{t("Document language: ")}<span lang={documentLanguage}>{DOCUMENT_LANGUAGE_NAMES[documentLanguage]}</span></span>}
                <Popover>
                  <PopoverTrigger asChild>
                    <button className="button button-outline small-button" type="button"><LayoutTemplate size={15} /> {t("Appearance")}</button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="studio-appearance">
                    <label className="select-field">
                      <span>{t("Document language")}</span>
                      <Select value={documentLanguage} onValueChange={(value) => onDocumentLanguageChange(value === "en" ? "en" : "fr")}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {DOCUMENT_LANGUAGES.map((value) => <SelectItem key={value} lang={value} value={value}>{DOCUMENT_LANGUAGE_NAMES[value]}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </label>
                    <label className="select-field">
                      <span>{t("Theme")}</span>
                      <Select value={theme} onValueChange={onThemeChange}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="cobalt">{t("Cobalt & ink")}</SelectItem>
                          <SelectItem value="ocean">{t("Deep ocean")}</SelectItem>
                          <SelectItem value="plum">{t("Plum & slate")}</SelectItem>
                          <SelectItem value="forest">{t("Forest")}</SelectItem>
                          <SelectItem value="mono">{t("Monochrome")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </label>
                    <label className="select-field">
                      <span>{t("Structure")}</span>
                      <Select value={structure} onValueChange={onStructureChange}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="single">{t("Single column")}</SelectItem>
                          <SelectItem value="sidebar">{t("Profile sidebar")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </label>
                    <label className="check-row imported-text-check">
                      <input
                        checked={showLinkedinQr && Boolean(linkedinHref(profile.linkedin))}
                        disabled={!linkedinHref(profile.linkedin)}
                        onChange={(event) => onShowLinkedinQrChange(event.currentTarget.checked)}
                        type="checkbox"
                      />
                      <span>
                        {t("Show a QR code for my LinkedIn profile")}
                        <small>{linkedinHref(profile.linkedin) ? shortLink(linkedinHref(profile.linkedin) ?? "") : t("Add your LinkedIn address in your personal profile first.")}</small>
                      </span>
                    </label>
                    {workspace.importedText && (
                      <label className="check-row imported-text-check">
                        <input checked={includeImportedText} onChange={(event) => onIncludeImportedTextChange(event.currentTarget.checked)} type="checkbox" />
                        <span>{t("Append full extracted CV text")}<small>{t("May repeat details already filed above.")}</small></span>
                      </label>
                    )}
                  </PopoverContent>
                </Popover>
                {outputTab === "cv" && (
                  <button className="button button-outline small-button" disabled={busy} onClick={() => { if (!tailoredCv) onTailoredCvChange({ title: profile.title, summary: profile.summary, experiences: workspace.experiences.map(({ id, description }) => ({ id, description })), skills: workspace.skills.map(skill => skill.name), experienceOrder: cvOrder }); setEditorOpen(true); }} type="button"><Pencil size={15} /> {t("Choose content and edit")}</button>
                )}
                {outputTab === "cv" ? (
                  hasJobTarget && cvReady && (
                    <button className="button button-outline small-button" disabled={busy} onClick={() => onGenerate(["cv"])} type="button">
                      {generating.includes("cv") ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />}
                      {generating.includes("cv") ? t("Tailoring with AI…") : tailoredCv ? t("Regenerate") : t("Tailor with AI")}
                    </button>
                  )
                ) : (
                  <button className="button button-outline small-button" disabled={busy || !letterReady} onClick={() => onGenerate(["letter"])} type="button">
                    {generating.includes("letter") ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />}
                    {generating.includes("letter") ? t("Writing with AI…") : generated ? t("Regenerate") : t("Write with AI")}
                  </button>
                )}
                <button className="button button-outline small-button" disabled={busy || (!cvReady && !letterExportable)} onClick={onShare} type="button"><LinkIcon size={15} /> {t("Share documents")}</button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="button button-primary small-button" disabled={busy} type="button"><ArrowDownToLine size={15} /> {t("Check and export PDF")}</button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem disabled={!cvReady} onSelect={() => onPrint("cv")}><FileText size={15} /> {t("CV")}</DropdownMenuItem>
                    <DropdownMenuItem disabled={!letterExportable} onSelect={() => onPrint("letter")}><Mail size={15} /> {t("Letter")}</DropdownMenuItem>
                    <DropdownMenuItem disabled={!cvReady || !letterExportable} onSelect={() => onPrint("both")}><Printer size={15} /> {t("CV and letter")}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
            <TabsContent value="cv" className="document-preview-wrap">
              <AiConfirmationNotice points={tailoredCv?.confirmations} />
              {tailoredCv && (
                <div className="studio-order">
                  <ExperienceOrderChoice
                    value={tailoredCv.experienceOrder ?? "relevance"}
                    onChange={(experienceOrder) => onTailoredCvChange({ ...tailoredCv, experienceOrder })}
                  />
                </div>
              )}
              <div className="document-preview-scroll">
                <ResumeDocument showGuidance
                  profile={profile}
                  experiences={workspace.experiences}
                  education={workspace.education}
                  skills={workspace.skills}
                  credentials={workspace.credentials}
                  hobbies={workspace.hobbies}
                  includeImportedText={includeImportedText}
                  importedText={workspace.importedText}
                  theme={theme}
                  structure={structure}
                  linkedinQr={showLinkedinQr}
                  tailored={tailoredCv}
                  language={documentLanguage}
                />
                {!cvReady && <div className="preview-empty-note">{t("Add your profile details or import a CV to fill this preview.")}</div>}
              </div>
            </TabsContent>
            <TabsContent value="letter" className="document-preview-wrap">
              <AiConfirmationNotice points={confirmationMarkers(letterDraft)} />
              {generated ? (
                <div className="letter-editor">
                  <div className="letter-editor-help"><Pencil size={14} /> {t("Edit the draft before printing.")}</div>
                  <textarea aria-label={t("Edit motivation letter")} lang={documentLanguage} onChange={(event) => onLetterChange(event.target.value)} value={letterDraft} />
                </div>
              ) : (
                <div className="letter-empty">
                  <div className="letter-empty-icon"><Mail size={21} /></div>
                  <h3>{t("Your motivation letter")}</h3>
                  <p>{t("Generate a draft using your profile, job title, company, and the job offer.")}</p>
                  <button className="button button-primary" disabled={busy || !letterReady} onClick={() => onGenerate(["letter"])} type="button">
                    {generating.includes("letter") ? <LoaderCircle size={16} className="spin" /> : <Sparkles size={16} />}
                    {generating.includes("letter") ? t("Writing with AI…") : t("Write with AI")}
                  </button>
                </div>
              )}
            </TabsContent>
          </Tabs>
          <div className="studio-actions">
            <button className="button button-quiet" onClick={() => onStepChange("documents")} type="button">← {t("Back to documents")}</button>
          </div>
        </section>
      )}

      {/* The tailored CV is edited in a side panel so the preview stays visible. */}
      <Sheet open={editorOpen && Boolean(tailoredCv)} onOpenChange={setEditorOpen}>
        <SheetContent className="tailored-sheet w-full sm:max-w-2xl" showCloseButton={false} side="right">
          <SheetHeader>
            <SheetTitle>{t("Edit this CV")}</SheetTitle>
            <SheetDescription>{t("Changes appear in the preview right away.")}</SheetDescription>
          </SheetHeader>
          <div className="tailored-sheet-body">
            {tailoredCv && (
              <TailoredCvEditor value={tailoredCv} experiences={workspace.experiences} skills={workspace.skills} onChange={onTailoredCvChange} />
            )}
          </div>
          <SheetFooter className="tailored-sheet-footer">
            <button className="button button-quiet" onClick={() => { if(!window.confirm(t("Replace this edited CV with the general CV? Your current wording and selection will be removed from this document.")))return; onTailoredCvChange(null); setEditorOpen(false); }} type="button">{t("Use general CV")}</button>
            <button className="button button-primary" onClick={() => setEditorOpen(false)} type="button">{t("Done")}</button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  );
}

const HISTORY_LABELS: Record<HistoryKind, string> = {
  match_report: "Match analysis",
  tailored_cv: "Tailored CV",
  letter: "Motivation letter",
};

function formatDateTime(value: string, locale: Locale) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(locale === "fr" ? "fr-FR" : "en-GB", { dateStyle: "medium", timeStyle: "short" });
}

// One line per offer (application), with everything done for it: match
// analysis, tailored CV, letter. Buttons open the latest version; older
// versions stay available in the detail window.
type OfferLine = {
  applicationId: string;
  name: string;
  jobTitle: string;
  company: string;
  /** Latest activity; empty for the application being edited that has no result yet. */
  lastActivity: string;
  byKind: Record<HistoryKind, HistorySummary[]>;
};

function buildOfferLines(entries: HistorySummary[], applications: ApplicationSummary[]): OfferLine[] {
  const lines = new Map<string, OfferLine>();
  const line = (id: string, jobTitle: string, company: string) => {
    let found = lines.get(id);
    if (!found) {
      found = { applicationId: id, name: "", jobTitle, company, lastActivity: "", byKind: { match_report: [], tailored_cv: [], letter: [] } };
      lines.set(id, found);
    }
    return found;
  };
  // Current titles come from the applications; entries keep the title they had at the time.
  for (const app of applications) {
    Object.assign(line(app.id, app.jobTitle, app.company), { name: app.name, lastActivity: app.updatedAt });
  }
  for (const entry of [...entries].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const found = line(entry.applicationId, entry.jobTitle, entry.company);
    found.byKind[entry.kind].push(entry);
    if (found.lastActivity && entry.createdAt > found.lastActivity) found.lastActivity = entry.createdAt;
    if (!found.jobTitle && !found.company) Object.assign(found, { jobTitle: entry.jobTitle, company: entry.company });
  }
  // The application being edited (no date yet) first, then the most recent activity.
  return [...lines.values()].sort((a, b) =>
    !a.lastActivity ? -1 : !b.lastActivity ? 1 : b.lastActivity.localeCompare(a.lastActivity),
  );
}

function HistoryView({
  initialAnalyzedOnly = false,
  trackers,
  onTrack,
  trackingBusy,
  entries,
  applications,
  experiences,
  onOpenApplication,
  onDelete,
  onCreate,
  namingIds,
  onRename,
  onNameWithAI,
}: {
  initialAnalyzedOnly?: boolean;
  entries: HistorySummary[];
  trackers: Record<string, Tracker>;
  onTrack: (id: string) => void;
  trackingBusy: boolean;
  applications: ApplicationSummary[];
  experiences: Experience[];
  onOpenApplication: (applicationId: string) => void;
  onDelete: (id: string) => void;
  onCreate: () => void;
  /** Applications currently being named by AI. */
  namingIds: string[];
  onRename: (applicationId: string, name: string) => Promise<void>;
  onNameWithAI: (applicationId: string) => Promise<void>;
}) {
  const { t, locale } = usePreferences();
  // Optional filters: show only offers that have all the selected results.
  const [required, setRequired] = useState<HistoryKind[]>(initialAnalyzedOnly?["match_report"]:[]);
  const [query, setQuery] = useState("");
  // Inline rename of one line.
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);
  async function saveName() {
    if (!editing) return;
    const { id, value } = editing;
    setEditing(null);
    await onRename(id, value);
  }
  const [selected, setSelected] = useState<{ entry: HistoryEntry; versions: HistorySummary[] } | null>(null);
  const [loadingId, setLoadingId] = useState("");
  const [loadError, setLoadError] = useState("");
  const search = query.trim().toLocaleLowerCase();
  const allLines = buildOfferLines(entries, applications);
  const [statusFilter, setStatusFilter] = useState("all");
  const visible = allLines.filter((item) =>
    (statusFilter === "all" || (trackers[item.applicationId]?.status ?? "preparing") === statusFilter) &&
    required.every((kind) => item.byKind[kind].length > 0) &&
    (!search || [item.name, item.jobTitle, item.company].join(" ").toLocaleLowerCase().includes(search)),
  );
  const roles = new Map(experiences.map((item) => [item.id, [item.role, item.company].filter(Boolean).join(" · ")]));
  const filters: Array<{ kind: HistoryKind; label: string }> = [
    { kind: "match_report", label: "Analyzed" },
    { kind: "tailored_cv", label: "With a tailored CV" },
    { kind: "letter", label: "With a letter" },
  ];

  async function open(id: string, versions: HistorySummary[]) {
    setLoadingId(id);
    setLoadError("");
    const entry = await loadHistoryEntry(id).catch(() => null);
    setLoadingId("");
    if (entry) setSelected({ entry, versions });
    else setLoadError("This history entry could not be opened.");
  }

  function resultButton(kind: HistoryKind, versions: HistorySummary[]) {
    const latest = versions[0];
    if (!latest) return null;
    const icon = kind === "match_report" ? <Sparkles size={14} /> : kind === "tailored_cv" ? <FileText size={14} /> : <Mail size={14} />;
    const label = kind === "match_report" ? "Analysis" : kind === "tailored_cv" ? "CV" : "Letter";
    return (
      <button
        className={"button button-outline small-button history-result-button" + (kind === "match_report" && latest.score !== null ? " match-" + matchBand(latest.score) : "")}
        disabled={loadingId === latest.id}
        key={kind}
        onClick={() => open(latest.id, versions)}
        title={t(HISTORY_LABELS[kind]) + " · " + formatDateTime(latest.createdAt, locale)}
        type="button"
      >
        {loadingId === latest.id ? <LoaderCircle className="spin" size={14} /> : icon}
        {t(label)}
        {kind === "match_report" && latest.score !== null && <strong>{latest.score}/100</strong>}
        {versions.length > 1 && <span className="history-count">×{versions.length}</span>}
      </button>
    );
  }

  return (
    <div className="view-stack">
      <PageHeading
        eyebrow={t("YOUR WORK")}
        title={t("Applications")}
        description={t("Track your applications, status dates, notes, and generated documents.")}
      />
      <section className="panel history-panel">
        <div className="history-filters">
          <label>{t("Status")}<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">{t("All statuses")}</option>{APPLICATION_STATUSES.map((value) => <option key={value} value={value}>{t(STATUS_LABELS[value])}</option>)}</select></label>
          <div className="history-chips" role="group" aria-label={t("Show only offers")}>
            {filters.map((filter) => (
              <button
                aria-pressed={required.includes(filter.kind)}
                key={filter.kind}
                onClick={() => setRequired((current) => current.includes(filter.kind) ? current.filter((kind) => kind !== filter.kind) : [...current, filter.kind])}
                type="button"
              >
                {t(filter.label)}
              </button>
            ))}
          </div>
          <label className="history-search">
            <span className="visually-hidden">{t("Search")}</span>
            <input onChange={(event) => setQuery(event.target.value)} placeholder={t("Search a job title or company")} type="search" value={query} />
          </label>
        </div>
        {loadError && <p className="inline-error" role="alert">{t(loadError)}</p>}
        {visible.length ? (
          <ul className="history-list">
            {visible.map((item) => {
              const report = item.byKind.match_report[0];
              return (
                <li className="history-line" key={item.applicationId}>
                  {editing?.id === item.applicationId ? (
                    <form className="history-offer history-rename" onSubmit={(event) => { event.preventDefault(); void saveName(); }}>
                      <input
                        aria-label={t("Application name")}
                        autoFocus
                        maxLength={MAX_APPLICATION_NAME}
                        onChange={(event) => setEditing({ id: item.applicationId, value: event.target.value })}
                        onKeyDown={(event) => { if (event.key === "Escape") setEditing(null); }}
                        placeholder={applicationLabel({ name: "", jobTitle: item.jobTitle, company: item.company }) || t("Untitled application")}
                        value={editing.value}
                      />
                      <span className="history-rename-actions">
                        <button className="button button-primary small-button" type="submit"><Check size={14} /> {t("Save")}</button>
                        <button className="button button-quiet small-button" onClick={() => setEditing(null)} type="button">{t("Cancel")}</button>
                      </span>
                    </form>
                  ) : (
                    <div className="history-offer">
                      <span className="history-title">
                        <strong>{applicationLabel(item) || t("Untitled application")}</strong>
                        <button
                          aria-label={t("Rename")}
                          className="mini-icon-button"
                          onClick={() => setEditing({ id: item.applicationId, value: item.name })}
                          title={t("Rename")}
                          type="button"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          aria-label={t("Name with AI")}
                          className="mini-icon-button"
                          disabled={namingIds.includes(item.applicationId)}
                          onClick={() => void onNameWithAI(item.applicationId)}
                          title={t("Name with AI")}
                          type="button"
                        >
                          {namingIds.includes(item.applicationId) ? <LoaderCircle className="spin" size={13} /> : <Sparkles size={13} />}
                        </button>
                      </span>
                      <span>
                        {[
                          // Without a name the title already shows the job and company.
                          item.name.trim() ? [item.jobTitle, item.company].filter(Boolean).join(" · ") : "",
                          item.lastActivity ? formatDateTime(item.lastActivity, locale) : t("In progress"),
                        ].filter(Boolean).join(" · ")}
                      </span>
                    </div>
                  )}
                  {report?.verdict && <VerdictBadge verdict={report.verdict} />}
                  <div className="history-actions">
                    <button className="button button-outline small-button" disabled={trackingBusy} onClick={() => onTrack(item.applicationId)} aria-label={t("Application tracker") + ": " + (applicationLabel(item) || t("Untitled application"))}>{t(STATUS_LABELS[trackers[item.applicationId]?.status ?? "preparing"])}</button>
                    {(Object.keys(item.byKind) as HistoryKind[]).map((kind) => resultButton(kind, item.byKind[kind]))}
                    <button className="button button-quiet small-button" onClick={() => onOpenApplication(item.applicationId)} type="button">
                      {t("Open")} <ArrowRight size={14} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            icon={<HistoryIcon size={21} />}
            title={allLines.length ? t("No offer matches these filters") : t("No history yet")}
            detail={t("Analyze a job offer or generate a CV or letter in Create documents; each offer then appears here with its results.")}
            action={allLines.length ? t("Clear filters") : t("Open document studio")}
            onAction={allLines.length ? () => { setRequired([]); setQuery(""); setStatusFilter("all"); } : onCreate}
          />
        )}
      </section>

      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="import-dialog history-dialog" closeLabel={t("Close")}>
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {t(HISTORY_LABELS[selected.entry.kind])} ·{" "}
                  {applicationLabel(allLines.find((item) => item.applicationId === selected.entry.applicationId) ?? { name: "", jobTitle: selected.entry.jobTitle, company: selected.entry.company }) || t("Untitled application")}
                </DialogTitle>
                <DialogDescription>
                  {[selected.entry.company, formatDateTime(selected.entry.createdAt, locale)].filter(Boolean).join(" · ")}
                  {selected.entry.method === "template" && " · " + t("Basic template (AI unavailable)")}
                </DialogDescription>
              </DialogHeader>
              {selected.versions.length > 1 && (
                <div className="history-versions" role="group" aria-label={t("Versions")}>
                  <span className="field-label">{t("Versions")}</span>
                  {selected.versions.map((version) => (
                    <button
                      aria-pressed={version.id === selected.entry.id}
                      disabled={loadingId === version.id}
                      key={version.id}
                      onClick={() => version.id !== selected.entry.id && open(version.id, selected.versions)}
                      type="button"
                    >
                      {formatDateTime(version.createdAt, locale)}
                      {version.score !== null && ` · ${version.score}/100`}
                    </button>
                  ))}
                </div>
              )}
              <div className="history-detail">
                {selected.entry.kind === "match_report" && (
                  selected.entry.matchReport
                    ? <JobMatchReport report={selected.entry.matchReport} analyzing={false} error="" outdated={false} canAnalyze={false} hasOffer onAnalyze={() => {}} readOnly />
                    : <p>{t("This result could not be displayed.")}</p>
                )}
                {selected.entry.kind === "tailored_cv" && (
                  selected.entry.tailoredCv ? (
                    <div className="history-cv">
                      <strong>{selected.entry.tailoredCv.title}</strong>
                      {selected.entry.tailoredCv.summary && <p>{selected.entry.tailoredCv.summary}</p>}
                      {selected.entry.tailoredCv.experiences.map((item) => (
                        <section key={item.id}>
                          <h4>{roles.get(item.id) || t("Experience no longer in your profile")}</h4>
                          <p>{item.description}</p>
                        </section>
                      ))}
                      {selected.entry.tailoredCv.skills.length > 0 && <p><strong>{t("Skills")}: </strong>{selected.entry.tailoredCv.skills.join(" · ")}</p>}
                    </div>
                  ) : <p>{t("This result could not be displayed.")}</p>
                )}
                {selected.entry.kind === "letter" && <pre className="history-letter">{selected.entry.letterText}</pre>}
                {selected.entry.jobOffer && (
                  <details className="source-text">
                    <summary>{t("Job offer at that time")}</summary>
                    <pre>{selected.entry.jobOffer}</pre>
                  </details>
                )}
              </div>
              <DialogFooter className="form-actions">
                <button className="button button-quiet" onClick={() => { const id = selected.entry.id; setSelected(null); onDelete(id); }} type="button">
                  <X size={15} /> {t("Delete this version")}
                </button>
                <button className="button button-primary" onClick={() => { const id = selected.entry.applicationId; setSelected(null); onOpenApplication(id); }} type="button">
                  {t("Open the application")} <ArrowRight size={15} />
                </button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Document studio header: the application's name (editable, or named by AI),
// switching and managing applications, and the three steps with their status.
function StudioHeader({
  general,
  applications,
  currentId,
  busy,
  name,
  fallbackName,
  naming,
  onNameChange,
  onSuggestName,
  onOpen,
  onNew,
  onDelete,
  step,
  onStepChange,
  offerStatus,
  documentsStatus,
}: {
  general: boolean;
  applications: ApplicationSummary[];
  currentId: string;
  busy: boolean;
  /** Name of the open application; fallbackName is shown while it is empty. */
  name: string;
  fallbackName: string;
  naming: boolean;
  onNameChange: (value: string) => void;
  onSuggestName: () => void;
  onOpen: (id: string) => void;
  onNew: () => void;
  onDelete: () => void;
  step: StudioStep;
  onStepChange: (step: StudioStep) => void;
  /** Short result per step, e.g. "72/100" or "CV · Letter"; empty while not done. */
  offerStatus: string;
  documentsStatus: string;
}) {
  const { t, locale } = usePreferences();
  const isSaved = applications.some((item) => item.id === currentId);
  const others = applications.filter((item) => item.id !== currentId);
  const label = (item: ApplicationSummary) => {
    const title = applicationLabel(item) || t(hasJobTarget(item) ? "Untitled application" : "Documents without an offer");
    const date = item.updatedAt ? new Date(item.updatedAt).toLocaleDateString(locale === "fr" ? "fr-FR" : "en-GB") : "";
    return date ? `${title} · ${date}` : title;
  };
  const steps: Array<{ id: StudioStep; label: string; status: string }> = [
    ...(!general || step === "offer" ? [{ id: "offer" as const, label: "Offer", status: offerStatus }] : []),
    { id: "documents", label: "Documents", status: documentsStatus },
    { id: "review", label: "Review and export", status: "" },
  ];
  return (
    <section className="panel studio-header" aria-label={t(general ? "My documents" : "Applications")}>
      <div className="studio-header-top">
        <label className="studio-name">
          <span className="visually-hidden">{t(general ? "Document name" : "Application name")}</span>
          <input
            maxLength={MAX_APPLICATION_NAME}
            onChange={(event) => onNameChange(event.target.value)}
            placeholder={fallbackName || t(general ? "Documents without an offer" : "Untitled application")}
            value={name}
          />
        </label>
        {!general && <button
          aria-label={t("Name with AI")}
          className="mini-icon-button studio-name-ai"
          disabled={naming}
          onClick={onSuggestName}
          title={t("Name with AI")}
          type="button"
        >
          {naming ? <LoaderCircle className="spin" size={15} /> : <Sparkles size={15} />}
        </button>}
        <div className="studio-header-menus">
          <button className="button button-outline small-button studio-new" disabled={busy} onClick={onNew} type="button">
            <Plus size={15} /> {t(general ? "Create documents" : "New application")}
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="button button-outline small-button" disabled={busy || others.length === 0} type="button">
                {t("Open saved work")} <ChevronRight className="studio-chevron" size={14} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="studio-menu">
              {others.map((item) => (
                <DropdownMenuItem key={item.id} onSelect={() => onOpen(item.id)}>{label(item)}</DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button aria-label={t("More actions")} className="button button-outline small-button" disabled={busy} title={t("More actions")} type="button">⋯</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={!isSaved} onSelect={onDelete} variant="destructive"><X size={15} /> {t(general ? "Delete document" : "Delete this application")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <ol className="studio-steps">
        {steps.map((item, index) => {
          const done = Boolean(item.status);
          const current = step === item.id;
          return (
            <li key={item.id}>
              <button
                // Named even when only the number or a check mark is visible (small screens).
                aria-label={[`${index + 1}. ${t(item.label)}`, item.status, done && !current ? t("completed") : ""].filter(Boolean).join(", ")}
                aria-current={current ? "step" : undefined}
                className={"studio-step-button" + (current ? " current" : "") + (done ? " done" : "")}
                onClick={() => onStepChange(item.id)}
                type="button"
              >
                <span aria-hidden="true" className="studio-step-dot">{done && !current ? <Check size={13} /> : index + 1}</span>
                <span className="studio-step-label">{t(item.label)}</span>
                {item.status && <span className="studio-step-status">{item.status}</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// Signed-in Google account: picture (or initials), name, and email.
function AccountCard({ account }: { account: AccountIdentity }) {
  const { t } = usePreferences();
  const [pictureFailed, setPictureFailed] = useState(false);
  const displayName = account.fullName || account.email;
  if (!displayName) return null;
  return (
    <div className="account-card" aria-label={t("Signed-in account")} role="group">
      {account.avatarUrl && !pictureFailed ? (
        <Image
          alt=""
          className="account-avatar"
          height={36}
          onError={() => setPictureFailed(true)}
          referrerPolicy="no-referrer"
          src={account.avatarUrl}
          width={36}
        />
      ) : (
        <span aria-hidden="true" className="account-avatar account-initials">{accountInitials(account)}</span>
      )}
      <div>
        <strong>{displayName}</strong>
        {account.fullName && account.email && <span>{account.email}</span>}
      </div>
    </div>
  );
}

function matchBand(score: number) {
  return score >= 80 ? "strong" : score >= 60 ? "good" : score >= 40 ? "partial" : "weak";
}

function MatchScore({ score, large }: { score: number; large?: boolean }) {
  const { t } = usePreferences();
  const band = matchBand(score);
  const bandLabel = { strong: "Strong fit", good: "Good fit", partial: "Partial fit", weak: "Weak fit" }[band];
  return (
    <div className={"match-score match-" + band + (large ? " match-score-large" : "")}>
      <div className="match-score-value">
        <strong>{score}</strong><span>/100</span>
      </div>
      <div className="match-score-bar" aria-hidden="true"><span style={{ width: score + "%" }} /></div>
      <small>{t(bandLabel)}</small>
    </div>
  );
}

function VerdictBadge({ verdict }: { verdict: JobMatch["verdict"] }) {
  const { t } = usePreferences();
  const labels: Record<JobMatch["verdict"], string> = {
    apply: "Recommended: apply",
    prepare_then_apply: "Apply after preparing",
    not_recommended: "Not recommended for now",
  };
  return (
    <span className={"verdict-badge verdict-" + verdict}>
      {verdict === "apply" ? <Check size={14} /> : verdict === "prepare_then_apply" ? <ArrowRight size={14} /> : <X size={14} />}
      {t(labels[verdict])}
    </span>
  );
}

function JobMatchReport({
  report,
  analyzing,
  error,
  outdated,
  canAnalyze,
  hasOffer,
  onAnalyze,
  readOnly,
}: {
  report: JobMatch | null;
  analyzing: boolean;
  error: string;
  outdated: boolean;
  canAnalyze: boolean;
  hasOffer: boolean;
  onAnalyze: () => void;
  /** History view: shows a saved report without the analyze action. */
  readOnly?: boolean;
}) {
  const { t } = usePreferences();
  const analyzeButton = readOnly ? null : (
    <button className="button button-primary small-button" disabled={!canAnalyze} onClick={onAnalyze} type="button">
      {analyzing ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />}
      {analyzing ? t("Analyzing with AI…") : report ? t("Analyze again") : t("Analyze my match")}
    </button>
  );

  if (!report) {
    return (
      <div className="match-report match-report-empty">
        <div className="letter-empty-icon"><Sparkles size={21} /></div>
        <h3>{t("How well does your profile fit this job?")}</h3>
        <p>
          {hasOffer
            ? t("AI scores your fit, lists what matches and what is missing, and recommends whether to apply.")
            : t("Paste an offer, then let AI score how your profile fits it.")}
        </p>
        {error && <p role="alert" className="match-error">{t(error)}</p>}
        {analyzeButton}
      </div>
    );
  }

  return (
    <article className="match-report" aria-busy={analyzing}>
      <header className="match-report-header">
        <MatchScore score={report.score} large />
        <div className="match-report-heading">
          <VerdictBadge verdict={report.verdict} />
          {report.summary && <p>{report.summary}</p>}
        </div>
      </header>
      {outdated && (
        <div className="generation-notice">
          <RotateCcw size={15} />
          <span>{t("Your profile or the offer changed. Analyze again for an up-to-date report.")}</span>
        </div>
      )}
      {error && <p role="alert" className="match-error">{t(error)}</p>}
      <div className="match-columns">
        <section className="match-list match-strengths">
          <h4><Check size={15} /> {t("What matches")}</h4>
          {report.strengths.length ? (
            <ul>
              {report.strengths.map((item, index) => (
                <li key={index}><strong>{item.point}</strong>{item.evidence && <span>{item.evidence}</span>}</li>
              ))}
            </ul>
          ) : <p>{t("No clear match was found in your profile.")}</p>}
        </section>
        <section className="match-list match-gaps">
          <h4><CircleHelp size={15} /> {t("What is missing")}</h4>
          {report.gaps.length ? (
            <ul>
              {report.gaps.map((item, index) => (
                <li key={index}>
                  <strong>
                    {item.point}{" "}
                    <em className={"gap-importance gap-" + item.importance}>{t(item.importance === "required" ? "Required" : "Preferred")}</em>
                  </strong>
                  {item.advice && <span>{item.advice}</span>}
                </li>
              ))}
            </ul>
          ) : <p>{t("No gaps were found for this offer.")}</p>}
        </section>
      </div>
      {report.recommendation && (
        <section className="match-recommendation">
          <h4>{t("Recommendation")}</h4>
          <p>{report.recommendation}</p>
        </section>
      )}
      <footer className="match-report-footer">
        <small>{t("This score is an AI assessment of how your profile fits the offer, not a hiring probability. Skills or experience missing from your profile count as gaps, so keep your profile complete.")}</small>
        {analyzeButton}
      </footer>
    </article>
  );
}

function GenerationNotice({ children, onDismiss }: { children: ReactNode; onDismiss: () => void }) {
  const { t } = usePreferences();
  return (
    <div className="generation-notice">
      <CircleHelp size={15} />
      <span>{children}</span>
      <button aria-label={t("Dismiss")} className="mini-icon-button" onClick={onDismiss} type="button"><X size={14} /></button>
    </div>
  );
}

// Lets the user edit the AI-tailored CV: wording, experience order and
// selection, and which profile skills to show. Roles, employers, and dates
// stay read-only here and are edited in the profile.
function TailoredCvEditor({
  value,
  experiences,
  skills,
  onChange,
}: {
  value: TailoredCv;
  experiences: Experience[];
  skills: Skill[];
  onChange: (value: TailoredCv) => void;
}) {
  const { t, locale } = usePreferences();
  const [skillSearch, setSkillSearch] = useState("");
  const byId = new Map(experiences.map((item) => [item.id, item]));
  const order = value.experienceOrder ?? "relevance";
  // By date, the list is shown sorted; the saved order (AI + manual moves) is kept for "most relevant first".
  const kept = value.experiences.filter((entry) => byId.has(entry.id));
  const shown = order === "recent"
    ? sortByRecent(kept.map((entry) => ({ entry, ...byId.get(entry.id)! }))).map((item) => item.entry)
    : kept;
  const hidden = experiences.filter((item) => !shown.some((entry) => entry.id === item.id));
  const selectedSkills = new Set(value.skills.map((name) => name.toLocaleLowerCase()));

  function updateExperience(id: string, description: string) {
    onChange({ ...value, experiences: kept.map((entry) => (entry.id === id ? { ...entry, description } : entry)) });
  }
  function moveExperience(index: number, offset: number) {
    const next = [...shown];
    const [entry] = next.splice(index, 1);
    next.splice(index + offset, 0, entry);
    onChange({ ...value, experiences: next });
  }
  function toggleSkill(name: string) {
    const key = name.toLocaleLowerCase();
    onChange({
      ...value,
      skills: selectedSkills.has(key) ? value.skills.filter((item) => item.toLocaleLowerCase() !== key) : [...value.skills, name],
    });
  }

  return (
    <div className="tailored-editor">
      <div className="tailored-editor-body">
        {skills.length > 0 && (
          <div className="tailored-group" role="group" aria-label={t("Skills shown on this CV")}>
            <strong>{t("Skills shown on this CV")} · {value.skills.length}/{skills.length}</strong>
            <p className="field-help">{t("Select the skills relevant to this document. Your profile stays unchanged.")}</p>
            <input type="search" aria-label={t("Search skills")} placeholder={t("Search skills")} value={skillSearch} onChange={event => setSkillSearch(event.target.value)} />
            <div className="tailored-skills">
              {skills.filter(skill => skill.name.toLocaleLowerCase().includes(skillSearch.trim().toLocaleLowerCase())).map((skill) => (
                <button aria-pressed={selectedSkills.has(skill.name.toLocaleLowerCase())} key={skill.id} onClick={() => toggleSkill(skill.name)} type="button">
                  {skill.name}
                </button>
              ))}
            </div>
          </div>
        )}
        <FormField label={t("Professional title")}>
          <input onChange={(event) => onChange({ ...value, title: event.target.value })} value={value.title} />
        </FormField>
        <FormField label={t("Professional summary")}>
          <textarea onChange={(event) => onChange({ ...value, summary: event.target.value })} rows={4} value={value.summary} />
        </FormField>
        <div className="tailored-group">
          <strong>{t("Experience")}</strong>
          <ExperienceOrderChoice value={order} onChange={(experienceOrder) => onChange({ ...value, experienceOrder })} />
          {shown.map((entry, index) => {
            const base = byId.get(entry.id)!;
            const label = [base.role || t("Untitled role"), base.company].filter(Boolean).join(" · ");
            return (
              <div className="tailored-experience" key={entry.id}>
                <div className="tailored-experience-heading">
                  <span>
                    <strong>{label}</strong>
                    <small>{humanDate(base.startDate, base.endDate, base.current, locale)}</small>
                  </span>
                  <span className="tailored-experience-actions">
                    {/* Sorted by date, the order is not set by hand. */}
                    {order === "relevance" && (
                      <>
                        <button aria-label={t("Move up: ") + label} className="mini-icon-button" disabled={index === 0} onClick={() => moveExperience(index, -1)} type="button">↑</button>
                        <button aria-label={t("Move down: ") + label} className="mini-icon-button" disabled={index === shown.length - 1} onClick={() => moveExperience(index, 1)} type="button">↓</button>
                      </>
                    )}
                    <button aria-label={t("Remove from this CV: ") + label} className="mini-icon-button remove-button" onClick={() => onChange({ ...value, experiences: kept.filter((item) => item.id !== entry.id) })} type="button"><X size={14} /></button>
                  </span>
                </div>
                <textarea
                  aria-label={t("Description for this job: ") + label}
                  onChange={(event) => updateExperience(entry.id, event.target.value)}
                  rows={4}
                  value={entry.description}
                />
              </div>
            );
          })}
          {hidden.length > 0 && (
            <div className="tailored-hidden">
              <small>{t("Not shown on this CV:")}</small>
              {hidden.map((item) => (
                <button
                  className="button button-quiet small-button"
                  key={item.id}
                  onClick={() => onChange({ ...value, experiences: [...kept, { id: item.id, description: item.description }] })}
                  type="button"
                >
                  <Plus size={14} /> {[item.role || t("Untitled role"), item.company].filter(Boolean).join(" · ")}
                </button>
              ))}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}

function SettingsView({
  saveStatus,
  importedFileName,
  onExport,
  onClear,
  clearDisabled,
  importsPanel,
}: {
  saveStatus: string;
  importedFileName: string;
  onExport: () => void;
  onClear: () => void;
  clearDisabled: boolean;
  importsPanel: ReactNode;
}) {
  const { t } = usePreferences();
  return (
    <div className="view-stack">
      <PageHeading eyebrow={t("WORKSPACE PREFERENCES")} title={t("Settings & privacy")} description={t("See where your career profile is stored and download a copy of it.")} />
      <div className="settings-grid">
        <section className="panel settings-card">
          <h2>{t("Appearance")}</h2>
          <p>{t("Choose your language and the appearance of your workspace.")}</p>
          <PreferenceControls />
        </section>
        <section className="panel settings-card">
          <div className="settings-card-icon"><Save size={19} /></div>
          <div className="eyebrow">{t("CLOUD STORAGE")}</div>
          <h2>{t("Your data is saved to your account")}</h2>
          <p>{t("Career Studio stores your profile, the text of imported CVs, and your applications in its database, linked to your Google account and visible only to you. The CV file itself is not kept.")}</p>
          <div className="settings-status"><span className="storage-dot" />{t(saveStatus)}</div>
          {importedFileName && <div className="settings-import-file"><FileText size={15} /> {t("Last CV imported:")}{importedFileName}</div>}
          <div className="settings-actions">
            <button className="button button-primary" onClick={onExport} type="button"><ArrowDownToLine size={16} /> {t("Download my profile (JSON)")}</button>
          </div>
          <div className="settings-warning">
            <CircleHelp size={16} />
            <span>{t("Your data follows your account on every device. The download is a copy for your own records.")}</span>
          </div>
        </section>
        {importsPanel}
        <section className="panel settings-card delete-card">
          <div className="settings-card-icon delete-icon"><X size={19} /></div>
          <div className="eyebrow">{t("RESET")}</div>
          <h2>{t("Clear this workspace")}</h2>
          <p>{t("Permanently delete your career details, imported CV text, applications, calendar and sharing links from your account. Your sign-in stays active.")}</p>
          <button className="button button-danger-outline" disabled={clearDisabled} onClick={onClear} type="button">{t("Delete all saved data")}</button>
          {clearDisabled && <p role="status">{t("Wait for the current operation to finish before deleting your data.")}</p>}
        </section>
      </div>
    </div>
  );
}
