"use client";
import { CandidateContextHelp } from "./candidate-context-help";
import { WorkspaceCommandPalette } from "@/components/workspace-command-palette";
import { loadSecondaryData } from "@/app/actions/workspace-secondary";
import { DrivingLicenceControl } from "./driving-licence-control";
import { buildLetterWordBlocks, detectLetterHeaderPresence, type LetterHeaderOptions } from "@/lib/word-export";
import { prepareLetterForExport } from "@/lib/career/letter-header";
import { buildExportFileBase } from "@/lib/career/export-filename";
import { formatGenerationFailureNotice } from "@/lib/career/generation-feedback";
import { inspectOfferInput } from "@/lib/career/offer-sanity";
import { authorizePointsBatch } from "@/lib/points/client";
import { AccountActivity } from "./account-activity";
import { ResponsiveTools } from "@/components/responsive-tools";
import { useConfirmAction } from "@/components/confirm-action";
import { GettingStarted } from "@/components/getting-started";
import { SharedLinkImport } from "./shared-link-import";
import { DocumentLibrary, EvaluatedOfferPicker } from "@/components/document-library";
import { flushSync } from "react-dom";
import { measureCvPages } from "@/lib/measure-cv";
import { DocumentChecklist } from "@/components/document-checklist";
import { CvPageGuides } from "@/components/cv-page-guides";
import { preExportWarnings, type ExportWarning } from "@/lib/career/pre-export";
import { createQuickExportController, type QuickExportController } from "@/lib/career/quick-export";

import {
  useCallback,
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
  MoreHorizontal,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Settings,
  Sparkles,
  Target,
  Trash2,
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
import { usePreferences, PreferenceControls, LanguageControls } from "@/components/preferences";
import { clearWalletCache, PointsAvailabilityNotice, PointsBadge, PointsWallet, PointCost, useWalletPricingReady } from "@/components/points-wallet";
import { WorkspaceSupport } from "./workspace-support";
import { SupportNotifications } from "@/components/support-notifications";
import { CareerCalendar } from "@/components/career-calendar";
import { useCalendarFeed, useCalendarSeen } from "@/components/use-calendar-feed";
import { calendarAttention } from "@/lib/calendar/attention";
import { useWorkspaceNavigation } from "@/hooks/use-workspace-navigation";
import { ApplicationReminders } from "@/components/application-reminders";
import { InterviewPreparationDialog } from "@/components/interview-preparation";
import { ApplicationNextAction } from "@/components/application-next-action";
import { ApplicationTracker } from "@/components/application-tracker";
import { loadTrackers, saveTracker } from "@/app/actions/tracker";
import { APPLICATION_STATUSES, STATUS_LABELS, emptyTracker, localToday, trackerFormInput, type ApplicationStatus, type Tracker } from "@/lib/career/tracker";
import { EmptyState } from "@/components/ui/empty-state";
import { ApplicationsBoard } from "@/components/applications-board";
import { ProfileReadinessCard } from "@/components/profile-readiness-card";
import { resolveHomePriorityCard } from "@/lib/career/home-priority";
import { requestAI, validateAIRequestsBatch } from "@/lib/ai/client";
import { extractedProfileSchema, jobMatchSchema, parseGeneratedLetter, tailoredCvSchema, type JobMatch, type TailoredCv } from "@/lib/ai/schemas";
import { postCheckGeneratedCv, postCheckGeneratedLetter, postCheckJobMatch } from "@/lib/ai/post-check";
import { extractDocumentText } from "@/lib/document-text";
import { safeSlice, stripInvisibleControlChars } from "@/lib/text-safe";

const PROFILE_LIMITS: Record<keyof Profile, number> = {
  name: 200,
  title: 200,
  email: 320,
  phone: 80,
  location: 200,
  website: 500,
  linkedin: 500,
  summary: 6000,
  drivingLicense: 80,
};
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
import { careerFacts, legacyCareerFacts, minimizedCareerFacts } from "@/lib/career/facts";
import {
  CV_STRUCTURES,
  CV_THEMES,
  DOCUMENT_LANGUAGES,
  DOCUMENT_LANGUAGE_NAMES,
  MAX_APPLICATION_NAME,
  applicationLabel,
  canonicalApplicationJson,
  emptyApplication,
  adaptDocumentsToOffer,
  documentsWithoutOffer,
  cleanApplicationName,
  canAnalyzeJobOffer,
  hasApplicationContent,
  hasJobTarget,
  summaryOf,
  type Application,
  type ApplicationSummary,
  type DocumentLanguage,
} from "@/lib/career/applications";
import {
  classifyRemoteSync,
  decidePreExportAction,
  deriveWorkspaceSaveBannerState,
  getLetterLengthStatus,
  isSelfWorkspaceMessage,
  shouldOpenExportDialog,
  shouldSkipAutosave,
  summarizeApplicationConflictDiff,
  type TextDiffSegment,
} from "@/lib/career/sync-policy";
import {
  deleteApplication,
  loadApplication,
  loadApplicationResult,
  nameSavedApplication,
  renameApplication,
  saveApplication,
  setApplicationsArchived,
  suggestApplicationName,
  syncWorkspaceLists,
} from "@/app/actions/applications";
import { deleteHistoryEntry, loadHistoryEntryResult, recordHistory } from "@/app/actions/history";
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
import { REJECTED_MESSAGE, type RejectedChange, type SaveResult } from "@/lib/save-queue";
import { ImportReview } from "@/components/import-review";
import { CvImportsPanel } from "@/components/cv-imports-panel";
import { LetterDocument } from "@/components/letter-document";
import { VersionHistory } from "@/components/version-history";
import { AiConfirmationNotice } from "@/components/ai-confirmation-notice";
import { confirmationMarkers } from "@/lib/ai/confirmations";
import { ProfileSharePanel } from "@/components/profile-share-panel";
import { CvSharing } from "@/components/cv-sharing";
import { ResumeDocument } from "@/components/resume-document";
import { linkedinHref, shortLink } from "@/lib/links";
import { deleteCvImport } from "@/app/actions/imports";
import { clearCareerData, saveCareerChanges } from "@/app/actions/career";
import { clearAfterPendingSaves } from "@/lib/career/clear-workspace";
import { savePayloadFits, SAVE_SIZE_MESSAGE } from "@/lib/career/payload-size";
import { useCareerSync } from "@/hooks/use-career-sync";
import { RecoveredWork, type RecoveredItem } from "@/components/recovered-work";
import {
  applyCareerEntries,
  isRedundantApplicationRecovery,
  recoveredLabels,
  summarizeApplicationRecoveryPreview,
  summarizeCareerRecoveryPreview,
  usableApplicationEntries,
  usableCareerEntries,
  type ApplicationOperation,
} from "@/lib/career/recovered-work";
import { broadcastRecoveryChanged, clearRecovery } from "@/lib/recovery";
import { clearAccountLocalCopies, type LocalClearResult } from "@/lib/career/local-clear";
import { clearVoiceRecovery, deleteVoiceRecovery, listVoiceRecovery, suspendVoiceRecovery, resumeVoiceRecovery, type VoiceRecoveryRecord } from "@/lib/voice/recovery";

import { CvLayoutControls, CvTemplateSelect } from "./cv-layout-controls";
import { DEFAULT_CV_LAYOUT, type CvLayout } from "@/lib/career/cv-layout";

import { MemberDirectory } from "./member-directory";

function trackProductEvent(
  event: "session_started" | "cv_import_succeeded" | "cv_import_failed" | "document_exported",
  meta?: Record<string, string | number | boolean>,
) {
  try {
    void fetch("/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event, meta }),
      keepalive: true,
    }).catch(() => { });
  } catch {
    // Non-blocking telemetry
  }
}

const CV_THEME_OPTIONS: ReadonlyArray<{ value: (typeof CV_THEMES)[number]; label: string; color: string }> = [
  { value: "cobalt", label: "Cobalt & ink", color: "#3558d9" },
  { value: "ocean", label: "Deep ocean", color: "#087f8c" },
  { value: "plum", label: "Plum & slate", color: "#814993" },
  { value: "forest", label: "Forest", color: "#377a64" },
  { value: "mono", label: "Monochrome", color: "#313a49" },
];

type ViewKey =
  | "support"
  | "publication"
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
  | "points"
  | "sharing"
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
// An application with generated documents reopens on review; a not_recommended offer reopens on the offer evidence; otherwise on documents.
const studioStepFor = (app: Application): StudioStep =>
  app.tailoredCv || app.letterGenerated
    ? "review"
    : app.matchReport?.verdict === "not_recommended"
      ? "offer"
      : "documents";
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
  { id: "publication", label: "My professional showcase", icon: UserRound },
  { id: "calendar", label: "My interviews", icon: CalendarDays },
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
  const result = await requestAI({ task: "extract_profile", context: safeSlice(text, AI_IMPORT_LIMIT), language: locale });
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
    publication: "My professional showcase",
    calendar: "My interviews",
    overview: "Overview",
    profile: "Personal profile",
    experience: "Experience",
    education: "Education",
    skills: "Skills",
    credentials: "Certificates & diplomas",
    hobbies: "Hobbies & interests",
    create: "Document studio",
    documents: "My documents",
    support: "Support",
    points: "My points",
    sharing: "My sharing links",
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
const WORKSPACE_SYNC_CHANNEL = "career-workspace-sync";
const WORKSPACE_SYNC_STORAGE_KEY = "career-workspace-sync-ts";
const WORKSPACE_TAB_ID =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : "tab-" + Math.random().toString(36).slice(2);
const LETTER_PLACEHOLDER_PATTERN =
  /\[(?:à confirmer|a confirmer|to confirm|entreprise|company|poste|position|votre nom|your name|nom du recruteur|recipient|date|destinataire|adresse)[^\]]*\]/iu;

function broadcastWorkspaceUpdated(meta?: { applicationId?: string; updatedAt?: string }) {
  const payload = {
    sourceTabId: WORKSPACE_TAB_ID,
    applicationId: meta?.applicationId,
    updatedAt: meta?.updatedAt,
    ts: Date.now(),
  };
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(WORKSPACE_SYNC_CHANNEL);
      ch.postMessage(payload);
      ch.close();
    }
  } catch { /* ignore */ }
  try {
    localStorage.setItem(WORKSPACE_SYNC_STORAGE_KEY, JSON.stringify(payload));
  } catch { /* ignore */ }
}

export default function CareerWorkspace({
  account,
  isAdmin = false,
  initialData,
  initialApplications,
  initialApplication,
  secondaryFailures = [],
  initialHistory,
  initialImports,
  initialTracking,
  initialCleanup,
  voice = VOICE_DISABLED,
  ownerId = "",
}: {
  account: AccountIdentity;
  isAdmin?: boolean;
  initialData: CareerData;
  initialApplications: ApplicationSummary[];
  initialApplication: Application;
  secondaryFailures?: Array<"history" | "imports">;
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
  const { confirm: confirmAction, confirmation: actionConfirmation } = useConfirmAction();
  const { document: outputTab, setDocument: setOutputTab, view, setView, step: studioStep, setStep: setStudioStep, blocked: navigationBlocked, restoring: restoringRoute, setDossier } = useWorkspaceNavigation(studioStepFor(initialApplication), initialApplication.id, restoreWorkspaceRoute, initialApplication.tailoredCv || !initialApplication.letterGenerated ? "cv" : "letter");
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
  async function retryTracking() {
    if (trackingBusy) return;
    setTrackingBusy(true);
    try { const result = await loadTrackers(); if (!result.ok) { setTrackingError(result.error); return; } setTrackers(Object.fromEntries(result.trackers.map(item => [item.application_id, item]))); setTrackingError(""); }
    catch { setTrackingError("Application tracking data could not be read."); }
    finally { setTrackingBusy(false); }
  }
  async function openTracker(id: string) {
    if (trackingBusy) return;
    setTrackingBusy(true); setTrackingError("");
    try {
      if (id === applicationId) {
        if (!hasApplicationContent(currentApplication)) { setTrackingError("Add a job title, a company, or a job offer first."); return; }
        const expected = loadedApplicationUpdatedAtRef.current || undefined;
        const saved = await saveApplication(currentApplication, expected ? { expectedUpdatedAt: expected } : undefined);
        if (!saved.ok) {
          if (saved.conflict) {
            setConflictError("");
            setRemoteConflict({ app: saved.latest, updatedAt: saved.latestUpdatedAt });
            return;
          }
          setTrackingError(saved.error);
          return;
        }
        if (saved.updatedAt) {
          loadedApplicationUpdatedAtRef.current = saved.updatedAt;
          setApplications((list) => list.map((item) => (item.id === currentApplication.id ? { ...item, updatedAt: saved.updatedAt! } : item)));
        }
        lastSavedJsonRef.current = canonicalApplicationJson(currentApplication);
        applicationSync.dropKey("application:" + currentApplication.id);
        broadcastWorkspaceUpdated({ applicationId: currentApplication.id, updatedAt: saved.updatedAt });
      }
      const result = await loadTrackers();
      if (!result.ok) { setTrackingError(result.error); return; }
      setTrackers(Object.fromEntries(result.trackers.map((item) => [item.application_id, item])));
      setTrackingId(id);
    } catch { setTrackingError("Application tracking data could not be read."); }
    finally { setTrackingBusy(false); }
  }
  const [interviewApplication, setInterviewApplication] = useState<Application | null>(null);
  async function openInterview(id: string) {
    if (trackingBusy) return;
    setTrackingBusy(true); setTrackingError("");
    try {
      const app = id === applicationId ? currentApplication : await loadApplication(id);
      if (!app) { setTrackingError("This application could not be opened."); return; }
      if (id === applicationId) {
        const expected = loadedApplicationUpdatedAtRef.current || undefined;
        const saved = await saveApplication(app, expected ? { expectedUpdatedAt: expected } : undefined);
        if (!saved.ok) {
          if (saved.conflict) {
            setConflictError("");
            setRemoteConflict({ app: saved.latest, updatedAt: saved.latestUpdatedAt });
            return;
          }
          setTrackingError(saved.error);
          return;
        }
        if (saved.updatedAt) {
          loadedApplicationUpdatedAtRef.current = saved.updatedAt;
          setApplications((list) => list.map((item) => (item.id === app.id ? { ...item, updatedAt: saved.updatedAt! } : item)));
        }
        lastSavedJsonRef.current = canonicalApplicationJson(app);
        applicationSync.dropKey("application:" + app.id);
        broadcastWorkspaceUpdated({ applicationId: app.id, updatedAt: saved.updatedAt });
      }
      const result = await loadTrackers();
      if (!result.ok) { setTrackingError(result.error); return; }
      setTrackers(Object.fromEntries(result.trackers.map(item => [item.application_id, item])));
      setInterviewApplication(app);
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
    /** Incremented on "Save & add another" so the uncontrolled form remounts cleanly. */
    nonce?: number;
    /** Count of items saved in the current "Save & add another" streak. */
    savedCount?: number;
  } | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [sharingOpen, setSharingOpen] = useState<false | "list" | "create">(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [reviewExperience, setReviewExperience] = useState<Experience | null>(null);
  // Selector of a field to focus once the view/tab showing it has rendered.
  const [focusRequest, setFocusRequest] = useState<{ selector: string; selectPlaceholder?: boolean; seq: number } | null>(null);
  useEffect(() => {
    if (!focusRequest) return;
    const timer = window.setTimeout(() => {
      const el = document.querySelector<HTMLElement>(focusRequest.selector);
      if (el) {
        el.scrollIntoView?.({ behavior: "smooth", block: "center" });
        el.focus({ preventScroll: true });
        if (focusRequest.selectPlaceholder && el instanceof HTMLTextAreaElement) {
          const match = LETTER_PLACEHOLDER_PATTERN.exec(el.value);
          if (match && typeof match.index === "number") {
            el.setSelectionRange(match.index, match.index + match[0].length);
          }
        }
      }
      setFocusRequest(null);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusRequest, view, studioStep, outputTab]);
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
  const [cvLayout, setCvLayout] = useState<CvLayout | undefined>(initialApplication.cvLayout);
  const [structure, setStructure] = useState<string>(initialApplication.cvStructure);
  const [cvOrder, setCvOrder] = useState<"recent" | "relevance">(initialApplication.tailoredCv?.experienceOrder ?? "recent");
  const [showLinkedinQr, setShowLinkedinQr] = useState(initialApplication.showLinkedinQr);
  // Language of this application's CV and letter; independent of the interface language.
  const [documentLanguage, setDocumentLanguage] = useState<DocumentLanguage>(initialApplication.documentLanguage);
  const [generated, setGenerated] = useState(initialApplication.letterGenerated);
  const [letterDraft, setLetterDraft] = useState(initialApplication.letterText);
  const [letterConfirmations, setLetterConfirmations] = useState<string[]>(initialApplication.letterConfirmations ?? []);
  const [tailoredCv, setTailoredCv] = useState<TailoredCv | null>(initialApplication.tailoredCv);
  const [generating, setGenerating] = useState<GeneratedDoc[]>([]);
  const [generationNotices, setGenerationNotices] = useState<Array<{
    id: string;
    doc: GeneratedDoc;
    hadExisting: boolean;
    otherDocSucceeded: boolean;
    rawReason: string;
  }>>([]);
  const [focusOfferTick, setFocusOfferTick] = useState(0);
  const [matchFocusTick, setMatchFocusTick] = useState(0);
  const [libraryQuery, setLibraryQuery] = useState({ search: "", filter: "all", sort: "recent" });
  const [workspaceNotice, setWorkspaceNotice] = useState("");
  const [workspaceRetry, setWorkspaceRetry] = useState<{ label: string; run: () => void } | null>(null);

  useEffect(() => {
    const key = "cs_session_started:" + ownerId;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      // Proceed without sessionStorage when unavailable.
    }
    trackProductEvent("session_started");
  }, [ownerId]);

  function reportOpenFailure(reason: "session" | "not_found" | "network", onRetry: () => void) {
    if (reason === "session") {
      setWorkspaceNotice(
        locale === "fr"
          ? "Votre session a expiré. Rechargez la page pour ouvrir cette candidature (vos données sont conservées)."
          : "Your session expired. Refresh the page to open this application (your data is safe).",
      );
      setWorkspaceRetry({
        label: locale === "fr" ? "Recharger la page" : "Refresh page",
        run: () => window.location.reload(),
      });
    } else if (reason === "not_found") {
      setWorkspaceNotice(
        locale === "fr"
          ? "Cette candidature n’est plus disponible."
          : "This application is no longer available.",
      );
      setWorkspaceRetry(null);
    } else {
      setWorkspaceNotice(
        locale === "fr"
          ? "Connexion interrompue : impossible d’ouvrir cette candidature pour le moment."
          : "Connection interrupted: this application could not be opened right now.",
      );
      setWorkspaceRetry({
        label: locale === "fr" ? "Réessayer" : "Retry",
        run: onRetry,
      });
    }
  }
  const [jobMatch, setJobMatch] = useState<JobMatch | null>(initialApplication.matchReport);
  const [jobMatchSnapshot, setJobMatchSnapshot] = useState(initialApplication.matchKey);
  const [analyzingMatch, setAnalyzingMatch] = useState(false);
  const [jobMatchError, setJobMatchError] = useState("");
  const [cvSnapshot, setCvSnapshot] = useState(initialApplication.tailoredCvKey);
  const [letterSnapshot, setLetterSnapshot] = useState(initialApplication.letterKey);
  const loadedApplicationUpdatedAtRef = useRef<string>(
    initialApplications.find((item) => item.id === initialApplication.id)?.updatedAt ?? ""
  );
  const [remoteConflict, setRemoteConflict] = useState<{ app: Application; updatedAt: string; thirdEditArrived?: boolean } | null>(null);
  const remoteConflictRef = useRef(remoteConflict);
  useEffect(() => { remoteConflictRef.current = remoteConflict; }, [remoteConflict]);
  const [resolvingConflict, setResolvingConflict] = useState(false);
  const [conflictError, setConflictError] = useState("");
  const conflictBannerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!remoteConflict) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [remoteConflict]);
  const applicationSenderRef = useRef<(operation: ApplicationOperation) => Promise<SaveResult>>(async () => ({
    ok: false,
    error: "Your application could not be saved. Please try again.",
    retryable: true,
  }));
  const sendQueuedApplicationOperation = useCallback(
    (operation: ApplicationOperation) => applicationSenderRef.current(operation),
    [],
  );
  const applicationSync = useCareerSync<ApplicationOperation>(sendQueuedApplicationOperation, ownerId, "applications");
  const saveApplicationDebounced = applicationSync.saveDebounced;
  const [restoredLocalDraft, setRestoredLocalDraft] = useState<{ applicationId: string; label: string } | null>(null);
  const [discardingDraft, setDiscardingDraft] = useState(false);
  // A rejected change is on screen but not in the database; resending cannot
  // help, so the way out is reloading the saved data.
  const rejectedChanges: RejectedChange[] = [...sync.rejected, ...applicationSync.rejected];
  // One save indicator for career records and applications.
  const syncError = sync.state === "error" ? sync.error : applicationSync.state === "error" ? applicationSync.error : "";
  const rawQueueState: "saved" | "saving" | "error" =
    sync.state === "error" || applicationSync.state === "error"
      ? "error"
      : sync.state === "saving" || applicationSync.state === "saving"
        ? "saving"
        : "saved";
  const openApplicationRejection = rejectedChanges.find((item) => item.key === "application:" + applicationId);
  const saveBanner = deriveWorkspaceSaveBannerState({
    hasConflict: Boolean(remoteConflict),
    rejectedCount: rejectedChanges.length,
    queueState: rawQueueState,
    queueError: syncError,
    hasRestoredLocalDraft: Boolean(restoredLocalDraft && restoredLocalDraft.applicationId === applicationId),
    openApplicationRejectedReason: openApplicationRejection?.reason,
    openApplicationRetryableError: applicationSync.retryable ? applicationSync.error : "",
  });
  const syncState = saveBanner.topbarState;
  const saveStatus = saveBanner.topbarLabel;
  const retrySync = () => {
    sync.retry();
    applicationSync.retry();
  };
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
  const [unavailableLists, setUnavailableLists] = useState(secondaryFailures);
  const [retryingList, setRetryingList] = useState<string | null>(null);
  const listRetryLock = useRef(false);
  const crossTabSyncLock = useRef(false);
  const crossTabRefreshRef = useRef<() => Promise<void>>(async () => undefined);
  useEffect(() => {
    const trigger = () => void crossTabRefreshRef.current();
    const onVisibility = () => {
      if (document.visibilityState === "visible") trigger();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== WORKSPACE_SYNC_STORAGE_KEY) return;
      if (isSelfWorkspaceMessage(event.newValue, WORKSPACE_TAB_ID)) return;
      trigger();
    };
    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel(WORKSPACE_SYNC_CHANNEL);
        channel.onmessage = (event: MessageEvent) => {
          if (isSelfWorkspaceMessage(event.data, WORKSPACE_TAB_ID)) return;
          trigger();
        };
      }
    } catch { channel = null; }
    window.addEventListener("focus", trigger);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("focus", trigger);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("storage", onStorage);
      channel?.close();
    };
  }, []);
  async function retrySecondary(kind: "history" | "imports") {
    if (listRetryLock.current) return;
    listRetryLock.current = true; setRetryingList(kind);
    try {
      const result = await loadSecondaryData(kind);
      if (!result.ok) return;
      // Keep locally added entries while restoring the unavailable server list.
      if (result.kind === "history") setHistory(current => [...new Map([...result.items, ...current].map(item => [item.id, item])).values()]);
      else setCvImports(current => [...new Map([...result.items, ...current].map(item => [item.id, item])).values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      setUnavailableLists(current => current.filter(item => item !== kind));
    } catch { /* Keep the unavailable notice and all local input for another retry. */ } finally { listRetryLock.current = false; setRetryingList(null); }
  }

  const [historyAnalyzedOnly, setHistoryAnalyzedOnly] = useState(false);
  const [printMode, setPrintMode] = useState<PrintMode>("both");
  const [printMounted, setPrintMounted] = useState(false);
  const [exportCheck, setExportCheck] = useState<{ mode: PrintMode; format: "pdf" | "word"; checking: boolean; warnings: ExportWarning[]; unsavedLocalExport?: string; missingLetterContact?: Array<"email" | "phone" | "location">; onConfirmWord?: (headerOptions?: LetterHeaderOptions) => Promise<void> } | null>(null);
  const [letterWordHeaderOpts, setLetterWordHeaderOpts] = useState<LetterHeaderOptions>({ includeEmail: true, includePhone: true, includeLocation: true });
  const exportBusy = useRef(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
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
    let resumedDraft: { applicationId: string; label: string } | null = null;
    for (const { changes: operation, meta } of entries) {
      if (operation.kind === "save") {
        setApplications((list) => [summaryOf(operation.app, now), ...list.filter((item) => item.id !== operation.app.id)]);
        // The application on screen shows the recovered version (not yet saved on server).
        if (operation.app.id === applicationId) {
          showApplication(operation.app, false, undefined, { markAsSaved: false });
          resumedDraft = {
            applicationId: operation.app.id,
            label: applicationLabel(operation.app) || t("Untitled application"),
          };
        }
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
    if (resumedDraft) {
      setRestoredLocalDraft(resumedDraft);
      setRecoveryNotice(skipped ? t("Changes resumed. Unreadable changes remain in the recovery copy: ") + skipped : "");
    } else {
      setRecoveryNotice(skipped ? t("Changes resumed. Unreadable changes remain in the recovery copy: ") + skipped : t("Changes resumed and being saved."));
    }
  }

  async function resumeVoice(record: VoiceRecoveryRecord) {
    const target = record.data.target;
    if (!target) {
      setView("experience", () => {
        setVoiceRecoveries(list => list.filter(item => item.id !== record.id));
        setRestoredVoice(record); setVoiceOpen(true);
      });
      return;
    }
    // Read first; only an accepted transition may consume the visible recovery
    // or replace the current application.
    const saved = target.application.id === applicationId ? null : await loadApplication(target.application.id).catch(() => null);
    setView("create", () => {
      if (target.application.id !== applicationId) {
        rememberCurrentApplication(); showApplication(saved ?? target.application);
      }
      setStudioStep("documents"); setRestoredVision(record);
      setVoiceRecoveries(list => list.filter(item => item.id !== record.id));
    });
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

  /** Removes this account's local copies (sign-out, clearing the workspace) and reports per-store status. */
  async function forgetLocalCopies(): Promise<LocalClearResult> {
    if (!ownerId) return { draftsCleared: true, voiceCleared: true, ok: true };
    return clearAccountLocalCopies({
      ownerId,
      storage: localStorage,
      clearVoice: clearVoiceRecovery,
      broadcast: broadcastRecoveryChanged,
    });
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
    cvLayout,
    cvStructure: CV_STRUCTURES.find((value) => value === structure) ?? "single",
    showLinkedinQr, documentLanguage,
    tailoredCv, tailoredCvKey: cvSnapshot,
    letterText: letterDraft, letterGenerated: generated, letterKey: letterSnapshot, letterConfirmations,
    matchReport: jobMatch, matchKey: jobMatchSnapshot,
  };
  const applicationJson = canonicalApplicationJson(currentApplication);
  const voiceClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  const recoveredItems: RecoveredItem[] = [
    ...sync.recovery.map((item) => {
      const { labels, more } = recoveredLabels(Array.isArray(item.data) ? item.data : []);
      return {
        id: "career:" + item.id, updatedAt: item.updatedAt,
        title: t("Profile changes not saved: ") + item.data.length.toLocaleString(locale),
        detail: labels.join(", ") + (more ? " " + t("and ") + more.toLocaleString(locale) + " " + t("more") : ""),
        preview: summarizeCareerRecoveryPreview(item.data, locale, workspace),
      };
    }),
    ...applicationSync.recovery.map((item) => {
      const { labels, more } = recoveredLabels(Array.isArray(item.data) ? item.data : []);
      return {
        id: "applications:" + item.id, updatedAt: item.updatedAt,
        title: t("Application changes not saved: ") + item.data.length.toLocaleString(locale),
        detail: labels.join(", ") + (more ? " " + t("and ") + more.toLocaleString(locale) + " " + t("more") : ""),
        preview: summarizeApplicationRecoveryPreview(item.data, locale, currentApplication),
      };
    }),
    ...voiceRecoveries.map((item) => {
      const { audio, transcript, proposal, target } = item.data;
      return {
        id: "voice:" + item.id, updatedAt: item.updatedAt,
        title: target
          ? t(target.field === "cv" ? "Voice instructions for the CV" : "Voice instructions for the letter") + " · " + (applicationLabel(target.application) || t("Untitled application"))
          : t("Voice description of an experience"),
        detail: [
          audio ? t("Recording") + " " + voiceClock(audio.seconds) + " (" + t(audio.transcribed ? "transcribed" : "not transcribed") + ")" : "",
          transcript.trim() ? t("transcript") : "",
          proposal ? t("proposed experience") : "",
        ].filter(Boolean).join(", "),
      };
    }),
  ].sort((a, b) => b.updatedAt - a.updatedAt);
  const adaptationSource = useRef({ app: currentApplication, order: cvOrder });
  useEffect(() => { adaptationSource.current = { app: JSON.parse(applicationJson) as Application, order: cvOrder }; }, [applicationJson, cvOrder]);
  const [adaptationNotice, setAdaptationNotice] = useState("");
  const lastApplicationJson = useRef(applicationJson);
  const lastSavedJsonRef = useRef(applicationJson);
  const transientDraftIdsRef = useRef<Set<string>>(new Set());
  // Content-bound snapshot set when an application is loaded, so loading it
  // does not count as an edit — while any genuine subsequent edit is never swallowed.
  const skipApplicationSaveRef = useRef<string | null>(null);
  useEffect(() => {
    const decision = shouldSkipAutosave({
      currentCanonical: applicationJson,
      lastQueuedCanonical: lastApplicationJson.current,
      skipSnapshot: skipApplicationSaveRef.current,
      hasActiveConflict: Boolean(remoteConflictRef.current && remoteConflictRef.current.app.id === applicationId),
    });
    if (decision.clearSkip) skipApplicationSaveRef.current = null;
    if (decision.skip) {
      if (!remoteConflictRef.current) lastApplicationJson.current = applicationJson;
      return;
    }
    const app = JSON.parse(applicationJson) as Application;
    if (app.tailoredCv || app.letterGenerated || app.matchReport) {
      transientDraftIdsRef.current.delete(app.id);
    }
    if (!hasApplicationContent(app)) {
      applicationSync.cancel("application:" + app.id);
      lastApplicationJson.current = applicationJson;
      if (transientDraftIdsRef.current.has(app.id)) {
        transientDraftIdsRef.current.delete(app.id);
        setApplications((list) => list.filter((item) => item.id !== app.id));
        applicationSync.save({ kind: "delete", id: app.id }, { key: "application:" + app.id, label: t("Delete this application"), supersede: true });
      }
      return;
    }
    if (!applications.some((item) => item.id === app.id) && !app.tailoredCv && !app.letterGenerated && !app.matchReport) {
      transientDraftIdsRef.current.add(app.id);
    }
    lastApplicationJson.current = applicationJson;
    saveApplicationDebounced("application:" + app.id, { kind: "save", app }, {
      delay: 1000,
      label: t("Application") + " · " + (applicationLabel(app) || t("Untitled application")),
      supersede: true,
    });
    // t only changes with the language; the label is informational.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applicationId, applicationJson, saveApplicationDebounced]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const frame = window.requestAnimationFrame(() => {
      const activeTab = document.querySelector<HTMLElement>(".hub-tabs .hub-tab.active");
      if (!activeTab) return;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      activeTab.scrollIntoView({ inline: "center", block: "nearest", behavior: reduced ? "instant" : "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [view]);

  const applicationList: ApplicationSummary[] = hasApplicationContent(currentApplication)
    ? [summaryOf(currentApplication, applications.find(item => item.id === applicationId)?.updatedAt), ...applications.filter((item) => item.id !== applicationId)]
    : applications.filter((item) => item.id !== applicationId);
  const jobApplicationCount = applicationList.filter(hasJobTarget).length;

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

  async function openHistoryApplication(
    id: string,
    document?: "cv" | "letter",
    options?: { preservePendingExport?: boolean },
  ): Promise<boolean> {
    if (!options?.preservePendingExport) {
      quickExportCtrl.onDirectNavigate();
    }
    if (switchingApplication || generating.length || analyzingMatch) return false;
    setSwitchingApplication(true);
    try {
      if (id === currentApplication.id) {
        let targetApp = currentApplication;
        if (
          !remoteConflictRef.current &&
          applicationSync.state === "saved" &&
          applicationJson === lastSavedJsonRef.current &&
          applicationJson === lastApplicationJson.current
        ) {
          const fresh = await loadApplicationResult(id).catch(() => ({ ok: false as const, reason: "network" as const }));
          if (fresh.ok) {
            if (canonicalApplicationJson(fresh.data) !== applicationJson) {
              targetApp = fresh.data;
              showApplication(fresh.data, false, fresh.updatedAt);
            } else if (fresh.updatedAt) {
              loadedApplicationUpdatedAtRef.current = fresh.updatedAt;
            }
          }
        }
        setWorkspaceNotice("");
        setWorkspaceRetry(null);
        setView("create", () => {
          setDossier(id);
          if (document) { setOutputTab(document); setStudioStep("review"); }
          else setStudioStep(studioStepFor(targetApp));
        });
        return true;
      }
      const res = await loadApplicationResult(id).catch(() => ({ ok: false as const, reason: "network" as const }));
      if (!res.ok) {
        reportOpenFailure(res.reason, () => void openHistoryApplication(id, document));
        return false;
      }
      setWorkspaceNotice("");
      setWorkspaceRetry(null);
      setView("create", () => {
        rememberCurrentApplication();
        showApplication(res.data, true, res.updatedAt);
        setDossier(id);
        if (document) { setOutputTab(document); setStudioStep("review"); }
      });
      return true;
    } finally { setSwitchingApplication(false); }
  }

  async function restoreWorkspaceRoute(route: import("@/lib/career/navigation").WorkspaceRoute, signal: AbortSignal) {
    if (route.view !== "create") return true;
    if (!route.applicationId || route.applicationId === applicationId) { route.document ??= outputTab; return true; }
    if (generating.length || analyzingMatch) return false;
    const res = await loadApplicationResult(route.applicationId).catch(() => ({ ok: false as const, reason: "network" as const }));
    if (signal.aborted) return false;
    if (!res.ok) {
      const targetId = route.applicationId;
      const targetDoc = route.document;
      reportOpenFailure(res.reason, () => void openHistoryApplication(targetId, targetDoc));
      return false;
    }
    setWorkspaceNotice("");
    setWorkspaceRetry(null);
    rememberCurrentApplication();
    route.document ??= res.data.tailoredCv || !res.data.letterGenerated ? "cv" : "letter";
    showApplication(res.data, false, res.updatedAt);
    return true;
  }

  function showApplication(
    app: Application,
    updateRoute = true,
    updatedAt?: string,
    options?: { markAsSaved?: boolean },
  ) {
    const markAsSaved = options?.markAsSaved ?? true;
    const normalizedApp: Application = {
      ...app,
      cvTheme: CV_THEMES.find((value) => value === app.cvTheme) ?? "cobalt",
      cvStructure: CV_STRUCTURES.find((value) => value === app.cvStructure) ?? "single",
    };
    const snap = canonicalApplicationJson(normalizedApp);
    if (markAsSaved) applicationSync.dropKey("application:" + app.id);
    else applicationSync.cancel("application:" + app.id);
    setRemoteConflict(null);
    setConflictError("");
    if (markAsSaved) setRestoredLocalDraft(null);
    loadedApplicationUpdatedAtRef.current = updatedAt ?? applications.find((item) => item.id === app.id)?.updatedAt ?? "";
    setAdaptationNotice("");
    skipApplicationSaveRef.current = snap;
    lastApplicationJson.current = snap;
    lastSavedJsonRef.current = markAsSaved ? snap : "";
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
    setTheme(normalizedApp.cvTheme);
    setStructure(normalizedApp.cvStructure);
    setCvLayout(app.cvLayout);
    setCvOrder(app.tailoredCv?.experienceOrder ?? "recent");
    setShowLinkedinQr(app.showLinkedinQr);
    setDocumentLanguage(app.documentLanguage);
    setTailoredCv(app.tailoredCv);
    setCvSnapshot(app.tailoredCvKey);
    setLetterDraft(app.letterText);
    setLetterConfirmations(app.letterConfirmations ?? []);
    setGenerated(app.letterGenerated);
    setLetterSnapshot(app.letterKey);
    setJobMatch(app.matchReport);
    setJobMatchSnapshot(app.matchKey);
    setGenerationNotices([]);
    setJobMatchError("");
    if (updateRoute) setOutputTab(app.tailoredCv || !app.letterGenerated ? "cv" : "letter");
    if (updateRoute) { setDossier(app.id); setStudioStep(studioStepFor(app)); }
  }

  // Keeps the application being left in the list before another one is shown.
  function rememberCurrentApplication() {
    if (!hasApplicationContent(currentApplication)) return;
    const knownUpdatedAt = loadedApplicationUpdatedAtRef.current || applications.find((item) => item.id === applicationId)?.updatedAt || "";
    setApplications((list) => [
      summaryOf(currentApplication, knownUpdatedAt),
      ...list.filter((item) => item.id !== applicationId),
    ]);
  }

  async function openApplication(id: string) {
    if (id === applicationId || switchingApplication || generating.length || analyzingMatch) return;
    setSwitchingApplication(true);
    const res = await loadApplicationResult(id).catch(() => ({ ok: false as const, reason: "network" as const }));
    setSwitchingApplication(false);
    if (!res.ok) {
      setView("documents");
      reportOpenFailure(res.reason, () => void openApplication(id));
      return;
    }
    setWorkspaceNotice("");
    setWorkspaceRetry(null);
    rememberCurrentApplication();
    showApplication(res.data, true, res.updatedAt);
    return true;
  }

  // Explicit application entry points retain the offer-first route. General CVs
  // use createGeneralCv and are listed separately from the application tracker.
  function openNewInStudio(step: StudioStep) {
    if (view === "create") return;
    setView("create", () => {
      if (!generating.length && !analyzingMatch) {
        if (hasApplicationContent(currentApplication)) startNewApplication();
        setStudioStep(step); setOutputTab("cv");
      }
    });
  }
  function startOfferAnalysis() {
    if (generating.length || analyzingMatch || switchingApplication) return false;
    setFocusOfferTick((n) => n + 1);
    return setView("create", startNewApplication);
  }
  function showAnalyzedOffers() { setView("history", () => setHistoryAnalyzedOnly(true)); }
  function createGeneralCv() {
    if (generating.length || analyzingMatch || switchingApplication) return;
    setView("create", () => {
      if (hasJobTarget(currentApplication) || !hasApplicationContent(currentApplication)) {
        rememberCurrentApplication();
        showApplication({ ...emptyApplication(newId(), locale), includeLetter: false });
      }
      setOutputTab("cv");
      setStudioStep("review");
    });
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
        applicationSync.save({ kind: "save", app: source }, { key: "application:" + source.id, label: applicationLabel(source) || t("Documents without an offer"), supersede: true });
        setApplications(list => [summaryOf(source, new Date().toISOString()), ...list.filter(a => a.id !== source.id)]);
      }
      showApplication(draft);
      setCvOrder(order);
      setStudioStep("documents");
      applicationSync.save({ kind: "save", app: draft }, { key: "application:" + draft.id, label: draft.name, supersede: true });
      setAdaptationNotice("Your AI instructions and document choices have been kept in a separate draft. Generate the documents to adapt their content to this offer. The original dossiers are unchanged.");
    } catch {
      setWorkspaceNotice(t("This application could not be opened."));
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
      key: "application:" + currentApplication.id, label: applicationLabel(currentApplication) || t("Application"), supersede: true,
    });
    rememberCurrentApplication();
    showApplication(draft);
    setCvOrder(cvOrder);
    setStudioStep("documents");
    applicationSync.save({ kind: "save", app: draft }, { key: "application:" + draft.id, label: draft.name, supersede: true });
    setAdaptationNotice("A separate copy without an offer has been created. Your CV/letter choices, instructions, texts and layout are kept. The original dossier is preserved. Review or regenerate existing texts before using them without an offer.");
  }

  function startNewApplication() {
    if (generating.length || analyzingMatch) return;
    rememberCurrentApplication();
    showApplication(emptyApplication(newId(), locale));
    setStudioStep("offer");
  }

  // Seamless one-click job import from the Career Studio Chrome Extension (#ext-offer=...).
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.startsWith("#ext-offer=")) return;
    const timer = window.setTimeout(() => {
      try {
        const encoded = hash.slice("#ext-offer=".length);
        const b64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
        const binary = atob(b64);
        const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
        const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { title?: string; company?: string; offer?: string };
        const importedOffer = typeof parsed.offer === "string" ? parsed.offer.trim() : "";
        if (!importedOffer) return;
        const fresh = {
          ...emptyApplication(newId(), locale),
          jobTitle: typeof parsed.title === "string" ? safeSlice(parsed.title.trim(), 200) : "",
          company: typeof parsed.company === "string" ? safeSlice(parsed.company.trim(), 200) : "",
          jobOffer: safeSlice(importedOffer, 24000),
        };
        showApplication(fresh);
        setView("create");
        setStudioStep("offer");
        setWorkspaceNotice(
          locale === "fr"
            ? "Offre importée depuis l’extension navigateur. Cliquez sur « Analyser l’offre » pour lancer l’analyse."
            : "Job offer imported from the browser extension. Click “Analyze the offer” to run your fit check.",
        );
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      } catch {
        // Ignore malformed hash payloads safely.
      }
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function removeApplicationById(id: string) {
    if (generating.length || analyzingMatch || switchingApplication || namingIds.includes(id)) return;
    const target = id === applicationId ? currentApplication : applicationList.find((item) => item.id === id);
    if (!target) return;
    const targetTitle = applicationLabel(target) || t(hasJobTarget(target) ? "Untitled application" : "Documents without an offer");
    const docCount = ("tailoredCv" in target ? Number(Boolean(target.tailoredCv)) + Number(Boolean(target.letterGenerated)) : Number(Boolean(target.hasCv)) + Number(Boolean(target.hasLetter)));
    const docSuffix = docCount > 0 ? ` (${docCount} ${locale === "fr" ? (docCount > 1 ? "documents" : "document") : (docCount > 1 ? "documents" : "document")})` : "";
    if (!await confirmAction({ title: t(hasJobTarget(target) ? "Delete this application" : "Delete document"), subject: targetTitle + docSuffix, description: t(hasJobTarget(target) ? "Delete this application, its documents, its match report, and its history?" : "Delete this document and its saved versions?") + " " + t("Shared links and calendar appointments are kept. Manage shared copies in My shared links."), action: t("Delete"), destructive: true })) return;
    applicationSync.cancel("application:" + id);
    applicationSync.save({ kind: "delete", id }, { key: "application:" + id, label: t("Delete this application") });
    setApplications((list) => list.filter((item) => item.id !== id));
    setHistory((list) => list.filter((item) => item.applicationId !== id));
    if (id === applicationId) showApplication(emptyApplication(newId(), locale));
  }

  const [quickExportCtrl] = useState(() => createQuickExportController());
  const [quickWordTick, setQuickWordTick] = useState(0);

  function clearPendingQuickExport() {
    quickExportCtrl.cancel();
  }

  async function quickExportFromLibrary(id: string, format: "pdf" | "word", doc: "cv" | "letter") {
    quickExportCtrl.request({ id, format, doc });
    const opened = await openHistoryApplication(id, doc, { preservePendingExport: true });
    quickExportCtrl.onOpenFinished(opened);
  }

  async function quickUpdateApplicationStatus(
    ids: string[],
    nextStatus: ApplicationStatus,
  ): Promise<{ succeeded: string[]; failed: string[] }> {
    const succeeded: string[] = [];
    const failed: string[] = [];
    if (!ids.length) return { succeeded, failed };
    setTrackingBusy(true);
    try {
      for (const id of ids) {
        const current = trackers[id] ?? emptyTracker(id);
        if (current.status === nextStatus) {
          succeeded.push(id);
          continue;
        }
        const payload = trackerFormInput(current, {
          kind: "event",
          event: { id: crypto.randomUUID(), status: nextStatus, date: localToday(), note: "" },
          edit: false,
        });
        const res = await saveTracker(payload).catch(() => ({ ok: false as const }));
        if (res.ok) {
          setTrackers((prev) => ({ ...prev, [id]: res.tracker }));
          succeeded.push(id);
        } else {
          failed.push(id);
        }
      }
      return { succeeded, failed };
    } finally {
      setTrackingBusy(false);
    }
  }

  async function syncArchivedApplications(ids: string[], archived: boolean) {
    if (!ids.length) return;
    const idSet = new Set(ids);
    setApplications((list) => list.map((item) => (idSet.has(item.id) ? { ...item, archived } : item)));
    void setApplicationsArchived({ ids, archived });
  }

  async function bulkRemoveApplicationsById(ids: string[]) {
    if (!ids.length || generating.length || analyzingMatch || switchingApplication) return;
    const safeIds = ids.filter((id) => !namingIds.includes(id));
    if (!safeIds.length) return;
    for (const id of safeIds) {
      applicationSync.cancel("application:" + id);
      applicationSync.save({ kind: "delete", id }, { key: "application:" + id, label: t("Delete this application") });
    }
    const idSet = new Set(safeIds);
    setApplications((list) => list.filter((item) => !idSet.has(item.id)));
    setHistory((list) => list.filter((item) => !idSet.has(item.applicationId)));
    if (idSet.has(applicationId)) showApplication(emptyApplication(newId(), locale));
  }

  async function removeCurrentApplication() {
    await removeApplicationById(applicationId);
  }

  // ---- Application names -------------------------------------------------
  // Unnamed applications get an AI name once (after an analysis or a generated
  // document, or when History opens). A name the user typed is never replaced
  // automatically; "Name with AI" replaces it on request.
  const openApplicationId = useRef(applicationId);
  useEffect(() => {
    openApplicationId.current = applicationId;
  }, [applicationId]);
  const [namingError, setNamingError] = useState<{ id: string; message: string } | null>(null);
  const namingTried = useRef(new Set<string>());
  const [namingIds, setNamingIds] = useState<string[]>([]);
  const markNaming = (id: string, busy: boolean) =>
    setNamingIds((current) => (busy ? [...current, id] : current.filter((item) => item !== id)));

  /** Names the open application. force: explicit request, replaces an existing name. */
  async function nameOpenApplication(app: Application, force: boolean) {
    if (clearingRef.current) return;
    if (force) setNamingError(null);
    const hasDetails = Boolean(app.jobTitle.trim() || app.company.trim() || app.jobOffer.trim());
    if (!force && (app.name.trim() || !hasDetails || namingTried.current.has(app.id))) return;
    if (!hasDetails) {
      setNamingError({ id: app.id, message: "Add a job title, a company, or a job offer first." });
      return;
    }
    namingTried.current.add(app.id);
    markNaming(app.id, true);
    const result = await suggestApplicationName({ jobTitle: app.jobTitle, company: app.company, jobOffer: app.jobOffer, language: locale })
      .catch(() => null);
    markNaming(app.id, false);
    if (!result?.ok) {
      if (force) setNamingError({ id: app.id, message: result?.error ?? "AI could not complete this request. Please try again." });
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
    if (!setView("history")) return false;
    void nameOpenApplication(currentApplication, false);
    void nameUnnamedApplications();
    return true;
  }

  /** Renames from the History page; the open application is saved by its autosave. */
  async function renameFromHistory(id: string, value: string): Promise<{ ok: boolean; error?: string }> {
    const name = value.replace(/\s+/g, " ").trim().slice(0, MAX_APPLICATION_NAME);
    if (id === applicationId) { setApplicationName(name); return { ok: true }; }
    try {
      const result = await renameApplication({ id, name });
      if (!result.ok) return { ok: false, error: t(result.error) };
      setApplications(list => list.map(item => item.id === id ? { ...item, name } : item));
      return { ok: true };
    } catch { return { ok: false, error: locale === "fr" ? "Enregistrement impossible. Votre saisie est conservée ; réessayez." : "Could not save. Your input is kept; please retry." }; }
  }

  /** "Name with AI" from the History page. */
  async function nameFromHistory(id: string) {
    setNamingError(null);
    if (id === applicationId) {
      await nameOpenApplication(currentApplication, true);
      return;
    }
    markNaming(id, true);
    const result = await nameSavedApplication({ id, language: locale, onlyIfUnnamed: false }).catch(() => null);
    markNaming(id, false);
    if (!result?.ok) {
      setNamingError({ id, message: result?.error ?? "AI could not complete this request. Please try again." });
      return;
    }
    setApplications((list) => list.map((item) => (item.id === id ? { ...item, name: result.name } : item)));
  }

  // AI compares the profile with the offer by meaning, not shared words, and
  // returns a fit score, strengths, gaps, and an application recommendation.
  async function analyzeMatch(billing?: { expectedPrice?: number; expectedUserId?: string }) {
    if (analyzingMatch || !jobOffer.trim()) return;
    const sanity = inspectOfferInput(jobOffer, jobTitle, company);
    if (sanity.suspicious) {
      const warning =
        locale === "fr"
          ? sanity.reason === "ui_dump"
            ? "Le texte collé ressemble à une page d’interface plutôt qu’à une offre d’emploi. Voulez-vous quand même lancer l’analyse payante ? (Annulez pour corriger le texte sans consommer de points.)"
            : "Le texte collé ne contient pas les repères habituels d’une offre d’emploi (poste, missions, compétences). Voulez-vous quand même lancer l’analyse payante ? (Annulez pour vérifier le texte sans consommer de points.)"
          : sanity.reason === "ui_dump"
            ? "The pasted text looks like an interface page rather than a job offer. Continue with the paid analysis anyway? (Cancel to fix the text without spending points.)"
            : "The pasted text lacks typical job-offer details (role, responsibilities, skills). Continue with the paid analysis anyway? (Cancel to review the text without spending points.)";
      if (!window.confirm(warning)) return;
    }
    const startKey = matchKey;
    const startApplication = currentApplication;
    setAnalyzingMatch(true);
    setJobMatchError("");
    try {
      const result = await requestAI(
        {
          task: "analyze_job",
          context: JSON.stringify({ ...minimizedCareerFacts(workspace, "analyze_job"), jobTitle, company, jobOffer }),
          language: locale,
        },
        undefined,
        locale,
        undefined,
        billing,
      );
      const profileEvidenceText = [
        workspace.profile.summary,
        ...workspace.education.map((e) => `${e.qualification} ${e.institution} ${e.details}`),
        ...workspace.experiences.map((e) => `${e.role} ${e.company} ${e.description}`),
        ...workspace.skills.map((s) => s.name),
      ].filter(Boolean).join("\n");
      const rawReport = jobMatchSchema.parse(JSON.parse(result.text));
      const report = postCheckJobMatch({
        report: rawReport,
        offer: startApplication.jobOffer,
        profileText: profileEvidenceText,
        credentials: workspace.credentials,
        locale,
      });
      setJobMatch(report);
      setJobMatchSnapshot(startKey);
      setMatchFocusTick((n) => n + 1);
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
        if (!profile[key]?.trim() && importDraft.profile[key]) profile[key] = importDraft.profile[key];
      }
    }
    const { records, changes } = applyImportPlan(current, importPlan, importId, newId);
    const batch: CareerChanges = {
      ...changes,
      cvImport: {
        id: importId,
        fileName: safeSlice(importDraft.fileName, 300),
        method: importDraft.method,
        extractedText: safeSlice(importDraft.text, 500000),
        unassignedText: safeSlice(importDraft.unassignedText, 100000),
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
    trackProductEvent("cv_import_succeeded", { method: importDraft.method });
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
    const text = (name: string, fallback = "", max?: number) => {
      const cleaned = stripInvisibleControlChars(String(form.get(name) ?? fallback).trim());
      return typeof max === "number" ? safeSlice(cleaned, max) : cleaned;
    };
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
    const notesLimit = activeForm.section === "skill" || activeForm.section === "hobby" ? 4000 : 10000;
    const meta = {
      id,
      notes: text("notes", "", notesLimit),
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
        role: text("role", "", 200),
        company: text("company", "", 200),
        location: text("location", "", 200),
        startDate: text("startDate", "", 60),
        endDate: text("endDate", "", 60),
        showOnCv: activeForm.item?.showOnCv !== false,
        current: form.get("current") === "on",
        description: text("description", "", 10000),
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
        qualification: text("qualification", "", 300),
        institution: text("institution", "", 200),
        location: text("location", "", 200),
        startDate: text("startDate", "", 60),
        endDate: text("endDate", "", 60),
        details: text("details", "", 6000),
      };
      key = "education";
      label = t("Education") + " · " + (item.qualification || t("Untitled qualification"));
      changes = saveRecordChanges(workspace, "education", item);
      apply = (current) => ({ ...current, education: upsertInList(current.education, item) });
      nextView = "education";
    } else if (activeForm.section === "skill") {
      const item: Skill = { ...meta, name: text("name", "", 120), category: text("category", "", 80) };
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
        name: text("name", "", 200),
        details: text("details", "", 2000),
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
        name: text("name", "", 300),
        issuer: text("issuer", "", 200),
        type: text("type", "Certificate", 80),
        issueDate: text("issueDate", "", 60),
        expiryDate: text("expiryDate", "", 60),
        credentialId: text("credentialId", "", 120),
        url: text("url", "", 500),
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
    const submitter = (event.nativeEvent as SubmitEvent | undefined)?.submitter as HTMLButtonElement | null;
    const addAnother = submitter?.value === "another" || form.get("addAnother") === "1";
    setWorkspace(apply);
    sync.save(changes, { key: `${key}:${id}`, label });
    setView(nextView);
    setFormError("");
    if (addAnother) {
      const firstField: Record<RecordSection, string> = {
        experience: "role",
        education: "qualification",
        skill: "name",
        hobby: "name",
        credential: "name",
      };
      setActiveForm({
        section: activeForm.section,
        item: null,
        focus: firstField[activeForm.section],
        nonce: (activeForm.nonce ?? 0) + 1,
        savedCount: (activeForm.savedCount ?? 0) + 1,
      });
    } else {
      setActiveForm(null);
    }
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
      if (prompt.field) setFocusRequest((prev) => ({ selector: `[data-profile-field="${prompt.field}"]`, seq: (prev?.seq ?? 0) + 1 }));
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
  async function generateDocuments(
    docs: GeneratedDoc[],
    billing?: { expectedPrices?: Partial<Record<GeneratedDoc, number>>; expectedUserId?: string },
  ) {
    if (!docs.length || generating.length) return;
    const replacing =
      (docs.includes("letter") && generated && Boolean(letterDraft.trim())) ||
      (docs.includes("cv") && tailoredCv !== null);
    if (replacing && !window.confirm(t("Replace your current draft with a new one? Your edits will be lost."))) return;
    const startCvKey = cvKey;
    const startLetterKey = letterKey;
    // The application as it was when generation started, updated with each result for the history.
    let application = currentApplication;
    const cvFacts = minimizedCareerFacts(workspace, "rewrite_cv");
    const letterFacts = minimizedCareerFacts(workspace, "generate_letter");
    const job = { jobTitle, company, jobOffer };
    const tailorCv = docs.includes("cv");
    const hadExistingCv = tailoredCv !== null;
    const hadExistingLetter = generated || Boolean(letterDraft.trim());
    setGenerating(docs);
    setGenerationNotices((current) =>
      current.filter((notice) => !docs.includes(notice.doc)),
    );
    const cvRequest = tailorCv
      ? { task: "rewrite_cv" as const, context: JSON.stringify({ ...cvFacts, ...job }), language: documentLanguage, instructions: cvInstructions.trim() || undefined }
      : null;
    const letterRequest = docs.includes("letter")
      ? { task: "generate_letter" as const, context: JSON.stringify({ language: documentLanguage, ...letterFacts, ...job }), language: documentLanguage, instructions: letterInstructions.trim() || undefined }
      : null;

    let batchGrants: Record<string, { headers: Record<string, string>; complete: () => void }> = {};
    try {
      validateAIRequestsBatch(
        [cvRequest, letterRequest].filter((req): req is NonNullable<typeof req> => Boolean(req)),
        locale,
      );
      const batchItems = [
        ...(cvRequest
          ? [{ key: "cv", action: "rewrite_cv" as const, fingerprint: JSON.stringify(cvRequest), expectedPrice: billing?.expectedPrices?.cv }]
          : []),
        ...(letterRequest
          ? [{ key: "letter", action: "generate_letter" as const, fingerprint: JSON.stringify(letterRequest), expectedPrice: billing?.expectedPrices?.letter }]
          : []),
      ];
      batchGrants = await authorizePointsBatch(batchItems, locale, { expectedUserId: billing?.expectedUserId });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "The price changed. Start again to confirm the new price.";
      setGenerationNotices((current) => [
        ...current,
        {
          id: newId(),
          doc: docs[0],
          hadExisting: docs[0] === "cv" ? hadExistingCv : hadExistingLetter,
          otherDocSucceeded: false,
          rawReason: message,
        },
      ]);
      setGenerating([]);
      setStudioStep("review");
      return;
    }

    const [cvResult, letterResult] = await Promise.allSettled([
      cvRequest
        ? requestAI(cvRequest, undefined, locale, undefined, { preAuthorized: batchGrants.cv })
        : Promise.resolve(null),
      letterRequest
        ? requestAI(letterRequest, undefined, locale, undefined, { preAuthorized: batchGrants.letter })
        : Promise.resolve(null),
    ]);
    let cvErrorReason: string | null = null;
    let letterErrorReason: string | null = null;
    let cvSucceeded = false;
    let letterSucceeded = false;
    const reason = (result: PromiseRejectedResult) =>
      result.reason instanceof Error ? result.reason.message : "AI could not complete this request. Please try again.";

    const profileEvidenceText = [
      workspace.profile.summary,
      ...workspace.education.map((e) => `${e.qualification} ${e.institution} ${e.details}`),
      ...workspace.experiences.map((e) => `${e.role} ${e.company} ${e.description}`),
      ...workspace.skills.map((s) => s.name),
    ].filter(Boolean).join("\n");

    if (docs.includes("cv")) {
      let next: TailoredCv | null = null;
      if (cvResult.status === "fulfilled" && cvResult.value) {
        try {
          next = sanitizeTailoredCv(tailoredCvSchema.parse(JSON.parse(cvResult.value.text)), workspace.experiences, workspace.skills);
          // A new version keeps the experience order the user chose.
          next = postCheckGeneratedCv({
            cv: { ...next, experienceOrder: cvOrder },
            offer: application.jobOffer,
            experiences: workspace.experiences,
            profileText: profileEvidenceText,
            profileSkills: workspace.skills.map((s) => s.name),
            credentials: workspace.credentials,
            documentLanguage,
          });
        } catch {
          cvErrorReason = "AI returned an unusable response. Please try again.";
        }
      } else if (cvResult.status === "rejected") {
        cvErrorReason = reason(cvResult);
      }
      if (next) {
        cvSucceeded = true;
        setTailoredCv(next);
        setCvSnapshot(startCvKey);
        application = { ...application, tailoredCv: next, tailoredCvKey: startCvKey };
        recordHistoryEntry(application, { id: newId(), kind: "tailored_cv", cv: next });
      }
    }
    if (docs.includes("letter")) {
      if (letterResult.status === "fulfilled" && letterResult.value) {
        const parsed = parseGeneratedLetter(letterResult.value.text);
        if (!parsed) {
          letterErrorReason = "AI returned an unusable response. Please try again.";
        } else {
          const checkedLetter = postCheckGeneratedLetter({
            letterText: parsed.letterText,
            confirmations: parsed.confirmations,
            offer: application.jobOffer,
            experiences: workspace.experiences,
            profileText: profileEvidenceText,
            credentials: workspace.credentials,
            documentLanguage,
          });
          const text = checkedLetter.letterText;
          const normalizedConfirmations = checkedLetter.confirmations;
          const method = "ai" as const;
          letterSucceeded = true;
          setLetterDraft(text);
          setLetterConfirmations(normalizedConfirmations);
          setLetterSnapshot(startLetterKey);
          application = { ...application, letterText: safeSlice(text, 30000), letterGenerated: true, letterKey: startLetterKey, letterConfirmations: normalizedConfirmations };
          recordHistoryEntry(application, { id: newId(), kind: "letter", method, text: safeSlice(text, 30000), confirmations: normalizedConfirmations });
          setGenerated(true);
        }
      } else if (letterResult.status === "rejected") letterErrorReason = reason(letterResult);
    }
    const notices: Array<{
      id: string;
      doc: GeneratedDoc;
      hadExisting: boolean;
      otherDocSucceeded: boolean;
      rawReason: string;
    }> = [];
    if (cvErrorReason) {
      notices.push({
        id: newId(),
        doc: "cv",
        hadExisting: hadExistingCv,
        otherDocSucceeded: letterSucceeded,
        rawReason: cvErrorReason,
      });
    }
    if (letterErrorReason) {
      notices.push({
        id: newId(),
        doc: "letter",
        hadExisting: hadExistingLetter,
        otherDocSucceeded: cvSucceeded,
        rawReason: letterErrorReason,
      });
    }
    setGenerationNotices((current) => [...current, ...notices]);

    setGenerating([]);
    if (hasJobTarget(application)) void nameOpenApplication(application, false);
    setOutputTab(docs.includes("cv") ? "cv" : "letter");
    setStudioStep("review");
  }

  const originalTitleRef = useRef<string | null>(null);
  function printDocumentTitle(mode: PrintMode) {
    return buildExportFileBase({
      mode,
      ownerName: workspace.profile.name,
      company,
      applicationName,
      applicationId,
      role: tailoredCv?.title || jobTitle || workspace.profile.title || "",
      locale,
      forDownload: false,
    });
  }
  function finishPrint() {
    const mode = exportCheck?.mode ?? printMode;
    setExportCheck(null);
    trackProductEvent("document_exported", { format: "pdf", mode });
    // Let React remove the modal and its focus lock before opening print preview.
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      document.getElementById("print-area")?.setAttribute("data-export-approved", "true");
      if (originalTitleRef.current === null) originalTitleRef.current = document.title;
      document.title = printDocumentTitle(mode);
      window.print();
    }));
  }

  async function keepLocalConflictVersion() {
    if (!remoteConflict || resolvingConflict) return;
    setResolvingConflict(true);
    setConflictError("");
    const expected = remoteConflict.updatedAt || undefined;
    applicationSync.cancel("application:" + applicationId);
    await applicationSync.pause();
    const appToSave = currentApplication;
    const snapToSave = canonicalApplicationJson(appToSave);
    try {
      const res = await saveApplication(appToSave, expected ? { expectedUpdatedAt: expected } : undefined);
      if (res.ok) {
        const nextUpdatedAt = res.updatedAt || expected || loadedApplicationUpdatedAtRef.current;
        if (nextUpdatedAt) {
          loadedApplicationUpdatedAtRef.current = nextUpdatedAt;
          setApplications((list) => list.map((item) => (item.id === appToSave.id ? { ...item, updatedAt: nextUpdatedAt } : item)));
        }
        lastApplicationJson.current = snapToSave;
        lastSavedJsonRef.current = snapToSave;
        applicationSync.dropKey("application:" + appToSave.id);
        setRemoteConflict(null);
        setConflictError("");
        broadcastWorkspaceUpdated({ applicationId: appToSave.id, updatedAt: nextUpdatedAt || undefined });
      } else if (res.conflict) {
        setRemoteConflict({ app: res.latest, updatedAt: res.latestUpdatedAt, thirdEditArrived: true });
      } else {
        setConflictError(t(res.error));
      }
    } catch {
      setConflictError(t("Your application could not be saved. Please try again."));
    } finally {
      applicationSync.resume();
      setResolvingConflict(false);
    }
  }

  function loadRemoteConflictVersion() {
    if (!remoteConflict || resolvingConflict) return;
    applicationSync.cancel("application:" + applicationId);
    setConflictError("");
    showApplication(remoteConflict.app, false, remoteConflict.updatedAt);
  }

  function reviewUnsavedDraft() {
    setView("create");
    setStudioStep("review");
    const targetTab = letterDraft.length > 0 ? "letter" : "cv";
    setOutputTab(targetTab);
    setFocusRequest((prev) => ({
      selector: targetTab === "letter" ? '[data-letter-editor="true"]' : '[data-cv-review="true"]',
      seq: (prev?.seq ?? 0) + 1,
    }));
  }

  async function discardUnsavedDraftAndReload() {
    if (discardingDraft) return;
    const confirmed = window.confirm(
      locale === "fr"
        ? "Ignorer vos modifications locales non enregistrées et charger la version enregistrée sur le serveur ?"
        : "Discard your unsaved local edits and load the version saved on the server?",
    );
    if (!confirmed) return;
    setDiscardingDraft(true);
    try {
      applicationSync.dropKey("application:" + applicationId);
      applicationSync.discardRejected();
      const res = await loadApplicationResult(applicationId).catch(() => ({ ok: false as const, reason: "network" as const }));
      if (res.ok) {
        showApplication(res.data, false, res.updatedAt);
        setRestoredLocalDraft(null);
      } else {
        reportOpenFailure(res.reason, () => void discardUnsavedDraftAndReload());
      }
    } finally {
      setDiscardingDraft(false);
    }
  }

  async function refreshBeforeExport(): Promise<{ app: Application; refreshed: boolean; blocked?: boolean; localSaveFailed?: boolean; saveError?: string }> {
    const isDirtyOrBusy =
      applicationSync.state !== "saved" ||
      applicationJson !== lastSavedJsonRef.current ||
      applicationJson !== lastApplicationJson.current;
    const action = decidePreExportAction({
      hasActiveConflict: Boolean(remoteConflictRef.current),
      isDirtyOrBusy,
    });

    if (action === "block_conflict") {
      conflictBannerRef.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      conflictBannerRef.current?.focus?.({ preventScroll: true });
      return { app: currentApplication, refreshed: false, blocked: true };
    }

    if (action === "flush_local_first") {
      if (generating.length || analyzingMatch) return { app: currentApplication, refreshed: false };
      applicationSync.cancel("application:" + applicationId);
      await applicationSync.pause();
      const appToSave = currentApplication;
      const snapToSave = canonicalApplicationJson(appToSave);
      try {
        if (snapToSave !== lastSavedJsonRef.current && hasApplicationContent(appToSave)) {
          const expected = loadedApplicationUpdatedAtRef.current || undefined;
          const res = await saveApplication(appToSave, expected ? { expectedUpdatedAt: expected } : undefined);
          if (res.ok) {
            if (res.updatedAt) {
              loadedApplicationUpdatedAtRef.current = res.updatedAt;
              setApplications((list) => list.map((item) => (item.id === appToSave.id ? { ...item, updatedAt: res.updatedAt! } : item)));
            }
            lastSavedJsonRef.current = snapToSave;
            lastApplicationJson.current = snapToSave;
            applicationSync.dropKey("application:" + appToSave.id);
            broadcastWorkspaceUpdated({ applicationId: appToSave.id, updatedAt: res.updatedAt });
            return { app: appToSave, refreshed: false };
          }
          if (res.conflict) {
            setConflictError("");
            setRemoteConflict({ app: res.latest, updatedAt: res.latestUpdatedAt });
            window.requestAnimationFrame(() => {
              conflictBannerRef.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
              conflictBannerRef.current?.focus?.({ preventScroll: true });
            });
            return { app: appToSave, refreshed: false, blocked: true };
          }
          return { app: appToSave, refreshed: false, localSaveFailed: true, saveError: res.error };
        }
        return { app: appToSave, refreshed: false };
      } catch {
        return {
          app: appToSave,
          refreshed: false,
          localSaveFailed: true,
          saveError: "Your application could not be saved. Please try again.",
        };
      } finally {
        applicationSync.resume();
      }
    }

    if (!generating.length && !analyzingMatch) {
      const fresh = await loadApplicationResult(applicationId).catch(() => ({ ok: false as const, reason: "network" as const }));
      if (fresh.ok) {
        if (canonicalApplicationJson(fresh.data) !== applicationJson) {
          flushSync(() => {
            showApplication(fresh.data, false, fresh.updatedAt);
          });
          return { app: fresh.data, refreshed: true };
        }
        if (fresh.updatedAt) {
          loadedApplicationUpdatedAtRef.current = fresh.updatedAt;
        }
      }
    }
    return { app: currentApplication, refreshed: false };
  }

  // Safely prune redundant local recovery entries whose canonical content is
  // already saved on the server (never removes entries with any unique edits).
  const dismissApplicationRecovery = applicationSync.dismissRecovery;
  useEffect(() => {
    if (
      applicationSync.recovery.length === 0 ||
      applicationSync.state !== "saved" ||
      remoteConflict !== null ||
      applicationJson !== lastSavedJsonRef.current
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      const savedApp = JSON.parse(applicationJson) as Application;
      for (const item of applicationSync.recovery) {
        if (isRedundantApplicationRecovery(item.data, savedApp)) {
          dismissApplicationRecovery(item.id);
        }
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [applicationSync.recovery, applicationSync.state, dismissApplicationRecovery, applicationId, applicationJson, remoteConflict]);

  useEffect(() => {
    applicationSenderRef.current = async (operation: ApplicationOperation): Promise<SaveResult> => {
      if (operation.kind === "save") {
        const isCurrent = operation.app.id === applicationId;
        const expectedUpdatedAt = isCurrent
          ? (loadedApplicationUpdatedAtRef.current || undefined)
          : (applications.find((item) => item.id === operation.app.id)?.updatedAt || undefined);
        const res = await saveApplication(operation.app, expectedUpdatedAt ? { expectedUpdatedAt } : undefined);
        if (res.ok) {
          if (isCurrent) {
            if (res.updatedAt) loadedApplicationUpdatedAtRef.current = res.updatedAt;
            lastSavedJsonRef.current = canonicalApplicationJson(operation.app);
          }
          if (res.updatedAt) {
            setApplications((list) => list.map((item) => (item.id === operation.app.id ? { ...item, updatedAt: res.updatedAt! } : item)));
          }
          broadcastWorkspaceUpdated({ applicationId: operation.app.id, updatedAt: res.updatedAt });
          return { ok: true };
        }
        if (res.conflict) {
          if (isCurrent) {
            const localCanon = canonicalApplicationJson(operation.app);
            if (canonicalApplicationJson(res.latest) === localCanon) {
              loadedApplicationUpdatedAtRef.current = res.latestUpdatedAt;
              lastSavedJsonRef.current = localCanon;
              setRemoteConflict(null);
              return { ok: true };
            }
            setConflictError("");
            setRemoteConflict((prev) => ({
              app: res.latest,
              updatedAt: res.latestUpdatedAt,
              thirdEditArrived: Boolean(prev && prev.updatedAt !== res.latestUpdatedAt),
            }));
          }
          return { ok: true };
        }
        return res;
      }
      const result =
        operation.kind === "delete"
          ? await deleteApplication(operation.id)
          : operation.kind === "delete_history"
            ? await deleteHistoryEntry(operation.id)
            : await recordHistory({ application: operation.app, entry: operation.entry });
      if (result.ok) broadcastWorkspaceUpdated();
      return result;
    };

    crossTabRefreshRef.current = async () => {
      if (crossTabSyncLock.current || generating.length > 0 || analyzingMatch || switchingApplication) return;
      crossTabSyncLock.current = true;
      try {
        const [listsRes, trackersRes] = await Promise.all([
          syncWorkspaceLists().catch(() => ({ ok: false as const })),
          loadTrackers().catch(() => ({ ok: false as const })),
        ]);
        if (listsRes.ok) {
          setApplications(listsRes.applications);
          setHistory(listsRes.history);
          const remoteCurrent = listsRes.applications.find((item) => item.id === applicationId);
          const remoteUpdatedAt = remoteCurrent?.updatedAt ?? "";
          const shouldFetchOpen = Boolean(
            remoteCurrent &&
            (
              (remoteUpdatedAt && remoteUpdatedAt !== loadedApplicationUpdatedAtRef.current) ||
              Boolean(remoteConflictRef.current) ||
              (remoteCurrent.hasDocuments && !tailoredCv && !generated)
            )
          );
          if (shouldFetchOpen) {
            const loaded = await loadApplicationResult(applicationId).catch(() => ({ ok: false as const, reason: "network" as const }));
            if (loaded.ok) {
              const nextUpdatedAt = loaded.updatedAt || remoteUpdatedAt;
              const decision = classifyRemoteSync({
                localCanonical: applicationJson,
                lastSavedCanonical: lastSavedJsonRef.current,
                isQueueBusy: applicationSync.state !== "saved",
                hasActiveConflict: Boolean(remoteConflictRef.current && remoteConflictRef.current.app.id === applicationId),
                activeConflictUpdatedAt: remoteConflictRef.current?.updatedAt,
                remoteCanonical: canonicalApplicationJson(loaded.data),
                remoteUpdatedAt: nextUpdatedAt,
              });
              if (decision === "clear_conflict") {
                if (nextUpdatedAt) loadedApplicationUpdatedAtRef.current = nextUpdatedAt;
                lastSavedJsonRef.current = applicationJson;
                setRemoteConflict(null);
                setConflictError("");
              } else if (decision === "update_version_only") {
                if (nextUpdatedAt) loadedApplicationUpdatedAtRef.current = nextUpdatedAt;
                lastSavedJsonRef.current = applicationJson;
              } else if (decision === "auto_reload") {
                showApplication(loaded.data, false, nextUpdatedAt);
              } else if (decision === "conflict") {
                setConflictError("");
                setRemoteConflict({ app: loaded.data, updatedAt: nextUpdatedAt });
              } else if (decision === "refresh_conflict") {
                setConflictError("");
                setRemoteConflict({ app: loaded.data, updatedAt: nextUpdatedAt, thirdEditArrived: true });
              }
            }
          }
        }
        if (trackersRes.ok) {
          setTrackers(Object.fromEntries(trackersRes.trackers.map((item) => [item.application_id, item])));
        }
      } finally {
        crossTabSyncLock.current = false;
      }
    };
  });

  async function printDocuments(mode: PrintMode) {
    if (exportBusy.current) return;
    exportBusy.current = true;
    flushSync(() => {
      setPrintMounted(true);
      setPrintMode(mode);
      setExportCheck({ mode, format: "pdf", checking: true, warnings: [] });
    });
    try {
      const refreshRes = await refreshBeforeExport();
      if (refreshRes.blocked) {
        setExportCheck(null);
        setPrintMounted(false);
        return;
      }
      const { app: freshApp, localSaveFailed, saveError } = refreshRes;
      const freshCvOutdated = freshApp.tailoredCv !== null && freshApp.tailoredCvKey !== cvKey && freshApp.tailoredCvKey !== legacyCvKey;
      const freshLetterOutdated = freshApp.letterGenerated && Boolean(freshApp.letterText) && freshApp.letterKey !== letterKey && freshApp.letterKey !== legacyLetterKey;
      const area = document.getElementById("print-area");
      const pages = mode !== "letter" && area ? await measureCvPages(area) : null;
      const warnings = preExportWarnings({
        mode, profile: workspace.profile, cvOutdated: freshCvOutdated, letterOutdated: freshLetterOutdated, cvPages: pages, cvConfirmations: freshApp.tailoredCv?.confirmations, letterConfirmations: freshApp.letterConfirmations ?? letterConfirmations, letterText: freshApp.letterText,
        // The letter's recipient is checked against the selected offer and the other applications' companies.
        company: freshApp.company, otherCompanies: applicationList.filter((item) => item.id !== applicationId).map((item) => item.company), employers: workspace.experiences.map((item) => item.company),
        experiences: workspace.experiences, education: workspace.education,
      });
      setExportCheck({
        mode,
        format: "pdf",
        checking: false,
        warnings,
        unsavedLocalExport: localSaveFailed ? t(saveError || "Your application could not be saved. Please try again.") : undefined,
      });
    } finally { exportBusy.current = false; }
  }

  useEffect(() => {
    const req = quickExportCtrl.consumeWhenReady({
      view,
      step: studioStep,
      applicationId,
      outputTab,
      switching: switchingApplication,
    });
    if (!req) return;
    const timer = window.setTimeout(() => {
      if (!quickExportCtrl.isEpochActive(req.epoch)) return;
      if (req.format === "pdf") {
        void printDocuments(req.doc);
      } else {
        setQuickWordTick((n) => n + 1);
      }
    }, 180);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickExportCtrl, view, studioStep, applicationId, outputTab, switchingApplication]);

  useEffect(() => {
    if (view !== "create" && !switchingApplication) {
      quickExportCtrl.cancel();
    }
  }, [quickExportCtrl, view, switchingApplication]);

  async function requestWordExport(mode: "cv" | "letter", executeDownload: (headerOptions?: LetterHeaderOptions) => Promise<void>) {
    if (exportBusy.current) return;
    exportBusy.current = true;
    try {
      const refreshRes = await refreshBeforeExport();
      if (refreshRes.blocked) {
        clearPendingQuickExport();
        setExportCheck(null);
        return;
      }
      const { app: freshApp, refreshed, localSaveFailed, saveError } = refreshRes;
      const freshCvOutdated = freshApp.tailoredCv !== null && freshApp.tailoredCvKey !== cvKey && freshApp.tailoredCvKey !== legacyCvKey;
      const freshLetterOutdated = freshApp.letterGenerated && Boolean(freshApp.letterText) && freshApp.letterKey !== letterKey && freshApp.letterKey !== legacyLetterKey;
      const warnings = preExportWarnings({
        mode,
        profile: workspace.profile,
        cvOutdated: freshCvOutdated,
        letterOutdated: freshLetterOutdated,
        cvPages: null,
        checkCvLength: false,
        cvConfirmations: freshApp.tailoredCv?.confirmations,
        letterConfirmations: freshApp.letterConfirmations ?? letterConfirmations,
        letterText: freshApp.letterText,
        company: freshApp.company,
        otherCompanies: applicationList.filter((item) => item.id !== applicationId).map((item) => item.company),
        employers: workspace.experiences.map((item) => item.company),
        experiences: workspace.experiences,
        education: workspace.education,
      });
      const missingLetterContact =
        mode === "letter"
          ? detectLetterHeaderPresence(freshApp.letterText || letterDraft, workspace.profile).missingContactFields
          : [];
      if (missingLetterContact.length > 0) {
        setLetterWordHeaderOpts({ includeEmail: true, includePhone: true, includeLocation: true });
      }
      if (!shouldOpenExportDialog({ warningsCount: warnings.length, localSaveFailed: Boolean(localSaveFailed) }) && missingLetterContact.length === 0) {
        if (refreshed) {
          await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
        }
        await executeDownload();
        trackProductEvent("document_exported", { format: "word", mode });
        return;
      }
      setExportCheck({
        mode,
        format: "word",
        checking: false,
        warnings,
        missingLetterContact,
        unsavedLocalExport: localSaveFailed ? t(saveError || "Your application could not be saved. Please try again.") : undefined,
        onConfirmWord: async (headerOptions?: LetterHeaderOptions) => {
          await executeDownload(headerOptions);
          trackProductEvent("document_exported", { format: "word", mode });
        },
      });
    } finally { exportBusy.current = false; }
  }

  // Browser shortcuts use the currently visible document, not the last export choice.
  // Native browser-menu printing cannot be cancelled: CSS shows guidance until approved.
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "p") {
        event.preventDefault();
        if (!exportCheck) void printDocuments(view === "create" && outputTab === "letter" && letterDraft.trim() ? "letter" : "cv");
      }
    };
    const after = () => {
      document.getElementById("print-area")?.removeAttribute("data-export-approved");
      if (originalTitleRef.current !== null) {
        document.title = originalTitleRef.current;
        originalTitleRef.current = null;
      }
      setPrintMounted(false);
    };
    window.addEventListener("keydown", keyboard); window.addEventListener("afterprint", after);
    return () => { window.removeEventListener("keydown", keyboard); window.removeEventListener("afterprint", after); };
  });

  function fixExportWarning(warning: ExportWarning) {
    setExportCheck(null);
    setPrintMounted(false);
    if (warning.action === "contact") {
      setView("profile");
      setFocusRequest((prev) => ({ selector: `[data-profile-field="${warning.field}"]`, seq: (prev?.seq ?? 0) + 1 }));
    } else if (warning.action === "letter") {
      setView("create");
      setStudioStep("review");
      setOutputTab("letter");
      setFocusRequest((prev) => ({ selector: '[data-letter-editor="true"]', selectPlaceholder: true, seq: (prev?.seq ?? 0) + 1 }));
    } else {
      setView("create");
      setStudioStep("review");
      setOutputTab("cv");
      setFocusRequest((prev) => ({ selector: '[data-cv-review="true"]', seq: (prev?.seq ?? 0) + 1 }));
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
      setWorkspaceNotice(t(result.error));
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
      setWorkspaceNotice(t(result.error));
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
        <AccountActivity />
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

          <button type="button" className="button button-primary sidebar-prepare" disabled={switchingApplication || generating.length > 0 || analyzingMatch} onClick={() => { if (startOfferAnalysis()) setIsMobileMenuOpen(false); }}><Plus size={18} aria-hidden="true" />{locale === "fr" ? "Nouvelle candidature" : "New application"}</button>
          <nav className="primary-nav" aria-label={t("Main navigation")}>
            <button
              aria-current={view === "overview" ? "page" : undefined}
              className={"nav-item" + (view === "overview" ? " active" : "")}
              onClick={() => { if (setView("overview")) setIsMobileMenuOpen(false); }}
              type="button"
            >
              <House size={18} strokeWidth={1.8} />
              <span>{locale === "fr" ? "Accueil" : "Overview"}</span>
            </button>
            <button
              aria-current={["profile", "experience", "education", "skills", "credentials", "hobbies", "cleanup"].includes(view) ? "page" : undefined}
              className={"nav-item" + (["profile", "experience", "education", "skills", "credentials", "hobbies", "cleanup"].includes(view) ? " active" : "")}
              onClick={() => { if (setView("profile")) setIsMobileMenuOpen(false); }}
              type="button"
            >
              <UserRound size={18} strokeWidth={1.8} />
              <span>{t("My profile")}</span>
            </button>
            <button
              aria-current={["history", "create", "documents"].includes(view) ? "page" : undefined}
              className={"nav-item" + (["history", "create", "documents"].includes(view) ? " active" : "")}
              onClick={() => { if (openHistory()) setIsMobileMenuOpen(false); }}
              type="button"
            >
              <BriefcaseBusiness size={18} strokeWidth={1.8} />
              <span>{locale === "fr" ? "Candidatures" : "Applications"}</span>
              {jobApplicationCount > 0 && <span className="nav-pill-count">{jobApplicationCount}</span>}
            </button>
            <button
              aria-current={["sharing", "publication"].includes(view) ? "page" : undefined}
              className={"nav-item" + (["sharing", "publication"].includes(view) ? " active" : "")}
              onClick={() => { if (setView("sharing")) setIsMobileMenuOpen(false); }}
              type="button"
            >
              <LinkIcon size={18} strokeWidth={1.8} />
              <span>{locale === "fr" ? "Partage & Vitrine" : "Share & Showcase"}</span>
            </button>
            <button
              aria-current={view === "calendar" ? "page" : undefined}
              className={"nav-item" + (view === "calendar" ? " active" : "")}
              onClick={() => { if (setView("calendar")) setIsMobileMenuOpen(false); }}
              type="button"
            >
              <CalendarDays size={18} strokeWidth={1.8} />
              <span>{locale === "fr" ? "Entretiens" : "Interviews"}</span>
              {calendarAlert.count > 0 && (
                <span className="nav-count" title={t("To look at in the calendar: ") + calendarAlert.count}>
                  <span aria-hidden="true">{calendarAlert.count}</span>
                  <span className="visually-hidden">{t("To look at in the calendar: ") + calendarAlert.count}</span>
                </span>
              )}
            </button>

            <div className="candidate-nav-group sidebar-secondary-group" role="group" aria-label={locale === "fr" ? "Outils et aide" : "Tools & help"}>
              <button type="button" className="nav-item" onClick={() => { setIsMobileMenuOpen(false); setCommandOpen(true); }}>
                <Search size={17} strokeWidth={1.8} />
                <span>{locale === "fr" ? "Recherche rapide" : "Quick search"}</span>
                <kbd className="nav-kbd">Ctrl K</kbd>
              </button>
              <button type="button" className={"nav-item" + (view === "points" ? " active" : "")} aria-current={view === "points" ? "page" : undefined} onClick={() => { if (setView("points")) setIsMobileMenuOpen(false); }}>
                <Sparkles size={17} strokeWidth={1.8} />
                <span>{locale === "fr" ? "Points & tarifs" : "Points"}</span>
              </button>
              <button type="button" className={"nav-item" + (view === "support" ? " active" : "")} aria-current={view === "support" ? "page" : undefined} onClick={() => { if (setView("support")) setIsMobileMenuOpen(false); }}>
                <CircleHelp size={17} strokeWidth={1.8} />
                <span>{locale === "fr" ? "Assistance" : "Support"}</span>
              </button>
            </div>
          </nav>

          <div className="sidebar-bottom">
            <details
              className="sidebar-account-menu"
              onToggle={(event) => {
                if (event.currentTarget.open) {
                  event.currentTarget.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
                }
              }}
            >
              <summary aria-label={t("Account and settings")}><AccountCard account={account} /><span className="account-settings-label"><Settings size={16} aria-hidden="true" />{t("Settings")}</span></summary>
              <div className="sidebar-account-actions">
                <button
                  className={"nav-item settings-link" + (view === "settings" ? " active" : "")}
                  onClick={() => {
                    if (setView("settings")) setIsMobileMenuOpen(false);
                  }}
                  type="button"
                >
                  <Settings size={17} strokeWidth={1.8} />
                  <span>{t("Settings & privacy")}</span>
                </button>
                {isAdmin && <a href="/admin" className="nav-item settings-link"><CircleHelp size={18} strokeWidth={1.8} /><span>Administration</span></a>}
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
                    clearWalletCache();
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
              </div>
            </details>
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
              <nav className="breadcrumb" aria-label={t("Breadcrumb")}>
                <button type="button" className="breadcrumb-link" onClick={() => { if (setView("overview")) setIsMobileMenuOpen(false); }}>{t("Workspace")}</button>
                <ChevronRight size={14} aria-hidden="true" />
                <strong aria-current="page">{view === "create" && (jobTitle || company) ? applicationLabel(currentApplication) : t(sectionLabel(view))}</strong>
              </nav>
            </div>
            <div className="topbar-actions">
              <div className="topbar-desktop-tools">
                <button type="button" className="topbar-search-btn" onClick={() => setCommandOpen(true)} aria-label={locale === "fr" ? "Recherche rapide (Ctrl+K)" : "Quick search (Ctrl+K)"}>
                  <Search size={15} aria-hidden="true" />
                  <span>{locale === "fr" ? "Aller à…" : "Jump to…"}</span>
                  <kbd>Ctrl K</kbd>
                </button>
              </div>
              <PointsBadge active={view === "points"} onOpen={() => setView("points")} />
              <CandidateContextHelp view={view} />
              <div className="topbar-desktop-tools">
                <SupportNotifications />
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
                <LanguageControls compact />
              </div>
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="icon-button mobile-topbar-more"
                    aria-label={locale === "fr" ? "Recherche, aide et langue" : "Search, help and language"}
                  >
                    <MoreHorizontal size={18} aria-hidden="true" />
                  </button>
                </PopoverTrigger>
                <PopoverContent align="end" className="mobile-topbar-popover">
                  <button
                    type="button"
                    className="button button-outline small-button"
                    onClick={() => setCommandOpen(true)}
                  >
                    <Search size={15} aria-hidden="true" />
                    <span>{locale === "fr" ? "Recherche rapide" : "Quick search"}</span>
                  </button>
                  <div className="mobile-topbar-popover-row">
                    <SupportNotifications />
                    <LanguageControls compact />
                  </div>
                </PopoverContent>
              </Popover>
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
            {["profile", "experience", "education", "skills", "credentials", "hobbies"].includes(view) && (
              <nav className="hub-tabs" aria-label={t("My profile")}>
                <div className="hub-tabs-list">
                  {([
                    ["profile", locale === "fr" ? "Infos" : "Info", null],
                    ["experience", t("Experience"), workspace.experiences.length],
                    ["education", t("Education"), workspace.education.length],
                    ["skills", t("Skills"), workspace.skills.length],
                    ["credentials", t("Certificates"), workspace.credentials.length],
                    ["hobbies", locale === "fr" ? "Loisirs" : "Hobbies", workspace.hobbies.length],
                  ] as Array<[ViewKey, string, number | null]>).map(([id, label, count]) => (
                    <button key={id} type="button" className={"hub-tab" + (view === id ? " active" : "")} aria-current={view === id ? "page" : undefined} onClick={() => setView(id)}>
                      <span>{label}</span>
                      {typeof count === "number" && count > 0 && <small>{count}</small>}
                    </button>
                  ))}
                </div>
                <div className="hub-tabs-actions">
                  <button className="button button-outline hub-tabs-action" disabled={generating.length > 0 || analyzingMatch || switchingApplication} onClick={createGeneralCv} type="button">
                    <FileText size={15} />
                    <span>{locale === "fr" ? "Voir mon CV" : "Preview my CV"}</span>
                  </button>
                  {Boolean(workspace.profile.name.trim() || workspace.experiences.length) ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          className="button button-outline hub-tabs-action"
                          disabled={importing || Boolean(importDraft)}
                          aria-label={locale === "fr" ? "Autres actions du profil" : "More profile actions"}
                          type="button"
                        >
                          {importing ? <LoaderCircle className="spin" size={15} /> : <MoreHorizontal size={15} />}
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem disabled={importing || Boolean(importDraft)} onSelect={() => importInput.current?.click()}>
                          <Upload size={14} /> {t("Import CV")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    <button className="button button-outline hub-tabs-action" disabled={importing || Boolean(importDraft)} onClick={() => importInput.current?.click()} type="button">
                      {importing ? <LoaderCircle className="spin" size={15} /> : <Upload size={15} />}
                      <span>{t("Import CV")}<PointCost action="extract_profile" pending={importing} /></span>
                    </button>
                  )}
                </div>
              </nav>
            )}
            {["history", "create", "documents"].includes(view) && (
              <nav className="hub-tabs" aria-label={locale === "fr" ? "Candidatures et documents" : "Applications & documents"}>
                <div className="hub-tabs-list">
                  <button type="button" className={"hub-tab" + (view === "history" ? " active" : "")} aria-current={view === "history" ? "page" : undefined} onClick={() => { openHistory(); }}>
                    <span>{locale === "fr" ? "Toutes mes candidatures" : "All applications"}</span>
                    {jobApplicationCount > 0 && <small>{jobApplicationCount}</small>}
                  </button>
                  <button type="button" className={"hub-tab" + (view === "create" ? " active" : "")} aria-current={view === "create" ? "page" : undefined} onClick={() => { setView("create", () => setDossier(applicationId)); }}>
                    <span>{hasJobTarget(currentApplication) ? (applicationLabel(currentApplication) || (locale === "fr" ? "Candidature en cours" : "Active offer")) : (locale === "fr" ? "Analyser une offre" : "Analyze an offer")}</span>
                  </button>
                  <button type="button" className={"hub-tab" + (view === "documents" ? " active" : "")} aria-current={view === "documents" ? "page" : undefined} onClick={() => setView("documents")}>
                    <span>{t("My documents")}</span>
                  </button>
                </div>
              </nav>
            )}
            {["sharing", "publication"].includes(view) && (
              <div className="partage-vitrine-shell-header">
                <div className="partage-vitrine-title-row">
                  <h1>{locale === "fr" ? "Partage & Vitrine" : "Share & Showcase"}</h1>
                </div>
                <nav className="hub-tabs" aria-label={locale === "fr" ? "Partage et vitrine" : "Share & showcase"}>
                  <div className="hub-tabs-list">
                    <button type="button" className={"hub-tab" + (view === "sharing" ? " active" : "")} aria-current={view === "sharing" ? "page" : undefined} onClick={() => setView("sharing")}>
                      <span>{locale === "fr" ? "Mes documents partagés" : "Shared documents"}</span>
                    </button>
                    <button type="button" className={"hub-tab" + (view === "publication" ? " active" : "")} aria-current={view === "publication" ? "page" : undefined} onClick={() => setView("publication")}>
                      <span>{locale === "fr" ? "Ma vitrine professionnelle" : "Professional showcase"}</span>
                    </button>
                  </div>
                </nav>
                <p className="partage-vitrine-subtitle">
                  {view === "sharing"
                    ? (locale === "fr"
                        ? "Une version figée par lien, indépendante de votre dossier de travail."
                        : "One frozen version per link, independent of your working dossier.")
                    : (locale === "fr"
                        ? "Une page professionnelle unique dont vous choisissez chaque détail publié."
                        : "One professional page where you control every published detail.")}
                </p>
              </div>
            )}
            <PointsAvailabilityNotice />
            {workspaceNotice && (
              <div className="workspace-recovery-notice" role="alert">
                <p>{workspaceNotice}</p>
                <p>
                  {locale === "fr"
                    ? "Votre travail est conservé. Aucun point n’est débité lors de l’ouverture d’un dossier enregistré."
                    : "Your work is kept. Opening a saved dossier never charges points."}
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {workspaceRetry && (
                    <button
                      type="button"
                      className="button button-primary small-button"
                      onClick={() => {
                        const action = workspaceRetry.run;
                        setWorkspaceNotice("");
                        setWorkspaceRetry(null);
                        action();
                      }}
                    >
                      {workspaceRetry.label}
                    </button>
                  )}
                  <button
                    type="button"
                    className="button button-outline small-button"
                    onClick={() => {
                      setWorkspaceNotice("");
                      setWorkspaceRetry(null);
                    }}
                  >
                    {t("Close")}
                  </button>
                </div>
              </div>
            )}
            {remoteConflict && (() => {
              const conflictDiff = summarizeApplicationConflictDiff(currentApplication, remoteConflict.app);
              const fr = locale === "fr";
              const hasSkillDiff =
                conflictDiff.skills.onlyInLocal.length > 0 ||
                conflictDiff.skills.onlyInRemote.length > 0 ||
                conflictDiff.skills.orderChanged;
              const hasCvContentDiff =
                Boolean(conflictDiff.cv.presenceChanged) ||
                Boolean(conflictDiff.cv.titleDiff) ||
                Boolean(conflictDiff.cv.summaryDiff) ||
                Boolean(conflictDiff.cv.orderDiff) ||
                conflictDiff.cv.experienceDiffs.length > 0 ||
                conflictDiff.cv.presentationChanged;
              let firstDiffAssigned = false;
              const takeFirstDiffAttr = () => {
                if (firstDiffAssigned) return {};
                firstDiffAssigned = true;
                return { "data-conflict-first-diff": "true" as const };
              };
              const renderExcerpt = (segment: TextDiffSegment, tone: "local" | "remote") => (
                <>
                  {segment.hasMoreBefore && <span style={{ opacity: 0.6 }}>…</span>}
                  {segment.prefix}
                  <mark
                    style={{
                      background: tone === "local" ? "#dbeafe" : "#fef3c7",
                      color: "inherit",
                      padding: "0 3px",
                      borderRadius: 3,
                      fontWeight: 600,
                    }}
                  >
                    {segment.changed || (fr ? "(supprimé)" : "(removed)")}
                  </mark>
                  {segment.suffix}
                  {segment.hasMoreAfter && <span style={{ opacity: 0.6 }}>…</span>}
                </>
              );
              const fieldLabel = (field: (typeof conflictDiff.otherFields)[number]) => {
                const labels: Record<(typeof conflictDiff.otherFields)[number], [string, string]> = {
                  name: ["Nom du dossier", "Dossier name"],
                  jobTitle: ["Intitulé du poste", "Job title"],
                  company: ["Entreprise", "Company"],
                  jobOffer: ["Texte de l’offre", "Job offer text"],
                  cvInstructions: ["Instructions pour le CV", "CV instructions"],
                  letterInstructions: ["Instructions pour la lettre", "Letter instructions"],
                  includeCv: ["Option CV", "CV selection"],
                  includeLetter: ["Option lettre", "Letter selection"],
                };
                return fr ? labels[field][0] : labels[field][1];
              };
              return (
                <div className="workspace-recovery-notice" role="alert" ref={conflictBannerRef} tabIndex={-1}>
                  <p>
                    <strong>
                      {remoteConflict.thirdEditArrived
                        ? (fr
                          ? "Une nouvelle modification a encore été enregistrée depuis un autre onglet."
                          : "Another newer edit was saved in another tab.")
                        : (fr
                          ? "Une version plus récente de ce dossier a été enregistrée dans un autre onglet."
                          : "A newer version of this dossier was saved in another tab.")}
                    </strong>
                  </p>
                  <p>
                    {fr
                      ? "Vos modifications locales ne sont pas encore enregistrées sur le serveur. Choisissez la version à conserver avant d’exporter."
                      : "Your local edits are not saved on the server yet. Choose which version to keep before exporting."}
                  </p>
                  {conflictError && <p className="inline-error" role="alert">{conflictError}</p>}
                  <details
                    open
                    style={{ margin: "6px 0 10px" }}
                    onToggle={(event) => {
                      if (event.currentTarget.open) {
                        event.currentTarget
                          .querySelector<HTMLElement>('[data-conflict-first-diff="true"]')
                          ?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
                      }
                    }}
                  >
                    <summary style={{ cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
                      {fr ? "Comparer les deux versions" : "Compare both versions"}
                    </summary>
                    <div style={{ display: "grid", gap: 10, marginTop: 8 }}>
                      {hasSkillDiff && (
                        <div
                          {...takeFirstDiffAttr()}
                          style={{ padding: 10, borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface)" }}
                        >
                          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                            {fr
                              ? `Compétences du CV (locale : ${conflictDiff.skills.localCount} · enregistrée : ${conflictDiff.skills.remoteCount})`
                              : `CV skills (local: ${conflictDiff.skills.localCount} · saved: ${conflictDiff.skills.remoteCount})`}
                          </div>
                          {conflictDiff.skills.onlyInLocal.length > 0 && (
                            <div style={{ marginBottom: 6 }}>
                              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                                {fr ? "Présentes uniquement dans votre version locale :" : "Only in your local version:"}
                              </div>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                                {conflictDiff.skills.onlyInLocal.map((skill) => (
                                  <span
                                    key={"local-" + skill}
                                    style={{ fontSize: 12, padding: "2px 8px", borderRadius: 999, background: "#dbeafe", color: "#1e3a8a", fontWeight: 600 }}
                                  >
                                    + {skill}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                          {conflictDiff.skills.onlyInRemote.length > 0 && (
                            <div style={{ marginBottom: 4 }}>
                              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                                {fr ? "Présentes uniquement dans la version enregistrée :" : "Only in the saved version:"}
                              </div>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                                {conflictDiff.skills.onlyInRemote.map((skill) => (
                                  <span
                                    key={"remote-" + skill}
                                    style={{ fontSize: 12, padding: "2px 8px", borderRadius: 999, background: "#fef3c7", color: "#92400e", fontWeight: 600 }}
                                  >
                                    + {skill}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                          {conflictDiff.skills.orderChanged && (
                            <div style={{ fontSize: 12 }}>
                              {fr ? "Les mêmes compétences sont sélectionnées, mais dans un ordre différent." : "The same skills are selected, but in a different order."}
                            </div>
                          )}
                        </div>
                      )}

                      {hasCvContentDiff && (
                        <div
                          {...takeFirstDiffAttr()}
                          style={{ padding: 10, borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface)", display: "grid", gap: 8 }}
                        >
                          <div style={{ fontSize: 12, fontWeight: 700 }}>
                            {fr ? "Différences dans le CV" : "CV differences"}
                          </div>
                          {conflictDiff.cv.presenceChanged && (
                            <div style={{ fontSize: 12 }}>
                              {conflictDiff.cv.presenceChanged === "local_only"
                                ? (fr ? "CV personnalisé présent uniquement dans votre version locale." : "Tailored CV exists only in your local version.")
                                : (fr ? "CV personnalisé présent uniquement dans la version enregistrée." : "Tailored CV exists only in the saved version.")}
                            </div>
                          )}
                          {conflictDiff.cv.titleDiff && (
                            <div style={{ fontSize: 12 }}>
                              <strong>{fr ? "Titre du CV :" : "CV title:"}</strong>{" "}
                              <mark style={{ background: "#dbeafe", padding: "0 3px", borderRadius: 3 }}>{conflictDiff.cv.titleDiff.local || "—"}</mark>
                              {" / "}
                              <mark style={{ background: "#fef3c7", padding: "0 3px", borderRadius: 3 }}>{conflictDiff.cv.titleDiff.remote || "—"}</mark>
                            </div>
                          )}
                          {conflictDiff.cv.summaryDiff && (
                            <div style={{ display: "grid", gap: 6, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", fontSize: 12 }}>
                              <div>
                                <div style={{ fontWeight: 600, marginBottom: 2 }}>{fr ? "Résumé (local)" : "Summary (local)"}</div>
                                <div style={{ whiteSpace: "pre-wrap" }}>{renderExcerpt(conflictDiff.cv.summaryDiff.local, "local")}</div>
                              </div>
                              <div>
                                <div style={{ fontWeight: 600, marginBottom: 2 }}>{fr ? "Résumé (enregistré)" : "Summary (saved)"}</div>
                                <div style={{ whiteSpace: "pre-wrap" }}>{renderExcerpt(conflictDiff.cv.summaryDiff.remote, "remote")}</div>
                              </div>
                            </div>
                          )}
                          {conflictDiff.cv.experienceDiffs.map((expDiff) => {
                            const expMeta = workspace.experiences.find((item) => item.id === expDiff.id);
                            const expTitle = expMeta
                              ? [expMeta.role, expMeta.company].filter(Boolean).join(" — ")
                              : (fr ? "Expérience modifiée" : "Changed experience");
                            return (
                              <div key={expDiff.id} style={{ borderTop: "1px solid var(--border)", paddingTop: 6 }}>
                                <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>{expTitle}</div>
                                <div style={{ display: "grid", gap: 6, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", fontSize: 12 }}>
                                  <div>
                                    <div style={{ fontWeight: 600, marginBottom: 2 }}>{fr ? "Version locale" : "Local version"}</div>
                                    <div style={{ whiteSpace: "pre-wrap" }}>{renderExcerpt(expDiff.local, "local")}</div>
                                  </div>
                                  <div>
                                    <div style={{ fontWeight: 600, marginBottom: 2 }}>{fr ? "Version enregistrée" : "Saved version"}</div>
                                    <div style={{ whiteSpace: "pre-wrap" }}>{renderExcerpt(expDiff.remote, "remote")}</div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                          {conflictDiff.cv.orderDiff && (
                            <div style={{ fontSize: 12 }}>
                              {fr
                                ? `Ordre des expériences : local (${conflictDiff.cv.orderDiff.local}) · enregistré (${conflictDiff.cv.orderDiff.remote})`
                                : `Experience order: local (${conflictDiff.cv.orderDiff.local}) · saved (${conflictDiff.cv.orderDiff.remote})`}
                            </div>
                          )}
                          {conflictDiff.cv.presentationChanged && (
                            <div style={{ fontSize: 12 }}>
                              {fr ? "Présentation / mise en page ou langue du document modifiée." : "Document presentation, layout, or language changed."}
                            </div>
                          )}
                        </div>
                      )}

                      {conflictDiff.letter.changed && conflictDiff.letter.localExcerpt && conflictDiff.letter.remoteExcerpt && (
                        <div
                          {...takeFirstDiffAttr()}
                          style={{ padding: 10, borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface)" }}
                        >
                          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                            {fr
                              ? `Différence dans la lettre (position ${conflictDiff.letter.firstDiffIndex + 1} · locale : ${conflictDiff.letter.localLength} car. · enregistrée : ${conflictDiff.letter.remoteLength} car.)`
                              : `Letter difference (pos. ${conflictDiff.letter.firstDiffIndex + 1} · local: ${conflictDiff.letter.localLength} chars · saved: ${conflictDiff.letter.remoteLength} chars)`}
                          </div>
                          <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
                            <div style={{ padding: 8, borderRadius: 6, border: "1px solid var(--border)" }}>
                              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                                {fr ? "Votre version locale" : "Your local version"}
                              </div>
                              <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12 }}>
                                {renderExcerpt(conflictDiff.letter.localExcerpt, "local")}
                              </pre>
                            </div>
                            <div style={{ padding: 8, borderRadius: 6, border: "1px solid var(--border)" }}>
                              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                                {fr ? "Version enregistrée (autre onglet)" : "Saved version (other tab)"}
                              </div>
                              <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12 }}>
                                {renderExcerpt(conflictDiff.letter.remoteExcerpt, "remote")}
                              </pre>
                            </div>
                          </div>
                          <details style={{ marginTop: 8 }}>
                            <summary style={{ cursor: "pointer", fontSize: 12 }}>
                              {fr ? "Voir les lettres complètes" : "View full letters"}
                            </summary>
                            <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", marginTop: 6 }}>
                              <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12, maxHeight: 160, overflow: "auto", padding: 6, border: "1px solid var(--border)", borderRadius: 6 }}>
                                {letterDraft || (fr ? "(Aucune lettre)" : "(No letter)")}
                              </pre>
                              <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12, maxHeight: 160, overflow: "auto", padding: 6, border: "1px solid var(--border)", borderRadius: 6 }}>
                                {remoteConflict.app.letterText || (fr ? "(Aucune lettre)" : "(No letter)")}
                              </pre>
                            </div>
                          </details>
                        </div>
                      )}

                      {conflictDiff.otherFields.length > 0 && (
                        <div
                          {...takeFirstDiffAttr()}
                          style={{ padding: 8, borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface)", fontSize: 12 }}
                        >
                          <strong>{fr ? "Autres champs modifiés : " : "Other changed fields: "}</strong>
                          {conflictDiff.otherFields.map(fieldLabel).join(" · ")}
                        </div>
                      )}
                    </div>
                  </details>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    <button
                      type="button"
                      className="button button-primary small-button"
                      disabled={resolvingConflict}
                      onClick={loadRemoteConflictVersion}
                    >
                      {fr ? "Charger la version enregistrée" : "Load saved version"}
                    </button>
                    <button
                      type="button"
                      className="button button-outline small-button"
                      disabled={resolvingConflict}
                      onClick={() => void keepLocalConflictVersion()}
                    >
                      {resolvingConflict && <LoaderCircle size={14} className="spin" />}
                      {fr ? "Garder mes modifications" : "Keep my edits"}
                    </button>
                  </div>
                </div>
              );
            })()}
            <RecoveredWork items={recoveredItems} busy={recoveryBusy || switchingApplication || generating.length > 0 || analyzingMatch} onResume={(id) => void resumeRecovered(id)} onDiscard={(id) => void discardRecovered(id)} />
            {!remoteConflict && (saveBanner.showRestoredBanner || saveBanner.showRejectedBanner || saveBanner.showRetryableBanner) && (
              <div
                className="workspace-recovery-notice"
                role={saveBanner.restoredBannerMode === "saved" ? "status" : "alert"}
              >
                <p>
                  <strong>
                    {saveBanner.showRestoredBanner
                      ? saveBanner.restoredBannerMode === "rejected"
                        ? (locale === "fr"
                          ? "Nous avons restauré des modifications locales non enregistrées (refusées par le serveur)."
                          : "We restored unsaved local edits (rejected by the server).")
                        : saveBanner.restoredBannerMode === "saving"
                          ? (locale === "fr"
                            ? "Nous avons restauré des modifications locales non enregistrées depuis ce navigateur."
                            : "We restored unsaved local edits from this browser.")
                          : (locale === "fr"
                            ? "Vos modifications locales restaurées ont été enregistrées."
                            : "Your restored local edits have been saved.")
                      : saveBanner.showRetryableBanner
                        ? (locale === "fr"
                          ? "Enregistrement temporairement interrompu."
                          : "Saving temporarily interrupted.")
                        : (locale === "fr"
                          ? "Modifications locales non enregistrées sur le serveur."
                          : "Local edits are not saved on the server.")}
                  </strong>
                </p>
                <p>
                  {saveBanner.showRetryableBanner
                    ? (locale === "fr"
                      ? `${t(saveBanner.retryableError)} Votre brouillon reste affiché localement. Vous pouvez réessayer ou recharger la version enregistrée.`
                      : `${t(saveBanner.retryableError)} Your draft remains visible locally. You can retry or load the saved version.`)
                    : saveBanner.rejectedReason
                      ? (locale === "fr"
                        ? `${t(saveBanner.rejectedReason)} Votre brouillon reste affiché localement sans modifier la version enregistrée.`
                        : `${t(saveBanner.rejectedReason)} Your draft remains visible locally without modifying the saved version.`)
                      : saveBanner.restoredBannerMode === "saving"
                        ? (locale === "fr"
                          ? "Enregistrement de la version restaurée en cours…"
                          : "Saving the restored local version…")
                        : (locale === "fr"
                          ? "La version restaurée depuis ce navigateur est désormais synchronisée avec votre compte."
                          : "The version restored from this browser is now synced to your account.")}
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {saveBanner.showRetryableBanner && (
                    <button
                      type="button"
                      className="button button-primary small-button"
                      onClick={retrySync}
                    >
                      {t("Retry")}
                    </button>
                  )}
                  <button
                    type="button"
                    className={"button small-button " + (saveBanner.showRetryableBanner ? "button-outline" : "button-primary")}
                    onClick={reviewUnsavedDraft}
                  >
                    {locale === "fr" ? "Examiner le brouillon" : "Review draft"}
                  </button>
                  {saveBanner.restoredBannerMode === "saved" ? (
                    <button
                      type="button"
                      className="button button-outline small-button"
                      onClick={() => setRestoredLocalDraft(null)}
                    >
                      {t("Close")}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="button button-outline small-button"
                      disabled={discardingDraft}
                      onClick={() => void discardUnsavedDraftAndReload()}
                    >
                      {discardingDraft && <LoaderCircle size={14} className="spin" />}
                      {locale === "fr" ? "Ignorer et charger la version enregistrée" : "Discard & load saved version"}
                    </button>
                  )}
                </div>
              </div>
            )}
            {rejectedChanges.length === 0 && recoveryNotice && (
              <p className="recovered-work-notice" role="status" aria-atomic="true">{recoveryNotice}</p>
            )}
            {(sync.recoveryError || applicationSync.recoveryError) && syncState !== "saved" && (
              <p className="inline-error" role="alert">{t("The backup copy in this browser is unavailable (storage full or blocked). Keep this page open until your changes are saved.")}</p>
            )}
            {navigationBlocked && <p role="status">{navigationBlocked === "dialog" ? t("Close or save the current dialog before navigating back.") : locale === "fr" ? "Vous êtes resté sur cette page. Vos modifications sont conservées." : "You stayed on this page. Your changes are kept."}</p>}
            {(view === "overview" || view === "history") && applicationList.some(app => hasJobTarget(app) && trackers[app.id]?.reminder && !trackers[app.id].reminder?.done) && <ApplicationReminders trackers={trackers} applications={applicationList.filter(hasJobTarget)} onOpen={(id) => void openTracker(id)} busy={trackingBusy} />}
            {unavailableLists.map(kind => <section className="panel workspace-recovery" role="status" key={kind}><div><strong>{t(kind === "history" ? "Saved versions are temporarily unavailable" : "Imported CV list is temporarily unavailable")}</strong><p>{t("Your profile and current work remain available. Retry loading this list without leaving the page.")}</p></div><button type="button" className="button button-outline" disabled={retryingList !== null} onClick={() => void retrySecondary(kind)}>{t(retryingList === kind ? "Loading…" : "Retry")}</button></section>)}
            {namingError && (view === "create" || view === "history") && <div className="inline-error" role="alert"><p>{t(namingError.message)}</p><button type="button" className="button button-outline" disabled={namingIds.includes(namingError.id)} onClick={() => void nameFromHistory(namingError.id)}>{locale === "fr" ? "Réessayer le nommage" : "Retry naming"}</button><button type="button" className="button button-quiet" onClick={() => setNamingError(null)}>{locale === "fr" ? "Fermer" : "Close"}</button></div>}
            {view === "support" && <WorkspaceSupport />}
            {view === "points" && <PointsWallet />}
            {view === "publication" && <MemberDirectory key="publish" mode="publish" kind="candidate" data={workspace} />}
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
                onPrepareInterview={(booking) => {
                  if (booking.application_id) {
                    const existing = applicationList.find((a) => a.id === booking.application_id);
                    if (existing) {
                      void loadApplication(existing.id).then((full) => {
                        if (full) setInterviewApplication(full);
                      });
                      return;
                    }
                  }
                  setInterviewApplication({
                    ...currentApplication,
                    id: booking.application_id || currentApplication.id,
                    company: booking.company || currentApplication.company,
                    jobTitle: booking.job_title || currentApplication.jobTitle,
                    jobOffer: booking.details || currentApplication.jobOffer,
                  });
                }}
              />
            )}
            {view === "overview" && (
              <OverviewView
                ownerId={ownerId}
                hasSavedWork={applicationList.length > 0 || hasApplicationContent(currentApplication)}
                workspace={workspace}
                prompts={prompts}
                onPrompt={openPrompt}
                importError={importError}
                importedLabel={importedLabel}
                onAdd={(section) => openForm(section)}
                onImport={() => importInput.current?.click()}
                importDisabled={importing || Boolean(importDraft)}
                onNavigate={setView}
                applications={applicationList}
                documentsCount={applicationList.filter((app) => !hasJobTarget(app) || app.hasDocuments).length}
                trackers={trackers}
                history={history}
                upcomingBookings={calendarFeed.data.bookings
                  .filter((b) => b.status === "confirmed" && Date.parse(b.ends_at) > calendarFeed.loadedAt)
                  .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
                  .slice(0, 3)}
                allBookings={calendarFeed.data.bookings}
                onOpenTracker={(id) => void openTracker(id)}
                calendarError={calendarFeed.error}
                activeApplicationLabel={applicationLabel(currentApplication) || ""}
                onResumeCurrent={() => {
                  setDossier(applicationId);
                  setView("create");
                }}
                onOpenApplication={(id) => void openHistoryApplication(id)}
                onCreateCv={createGeneralCv}
                onOpenStudio={startOfferAnalysis}
                onAnalyzedOffers={showAnalyzedOffers}
                analyzedOfferCount={new Set(history.filter(entry => entry.kind === "match_report" && applicationList.some(app => app.id === entry.applicationId && hasJobTarget(app))).map(entry => entry.applicationId)).size}
                studioBusy={switchingApplication || generating.length > 0 || analyzingMatch}
                account={account}
              />
            )}

            {view === "profile" && (
              <>
                <ProfileReadinessCard
                  workspace={workspace}
                  onPrompt={openPrompt}
                  onNavigateSection={(section) => setView(section === "skill" ? "skills" : section)}
                />
                <ProfileView
                  profile={workspace.profile}
                  onChange={(profile) => {
                    setWorkspace((current) => ({ ...current, profile }));
                    // Typing is coalesced into one save shortly after the last keystroke.
                    sync.saveDebounced("profile", { profile }, { label: t("Personal profile") });
                  }}
                />
                <section className="panel profile-tools" aria-label={t("Profile tools")}><button type="button" className="button button-outline" onClick={() => setView("cleanup")}><Sparkles size={16} />{t("Profile cleanup")}</button><button type="button" className="button button-outline" disabled={syncState !== "saved" || generating.length > 0 || analyzingMatch} onClick={() => setVersionsOpen(true)}><HistoryIcon size={16} />{t("Version history")}</button></section>
              </>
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
                        onToggle={() => {
                          const next = { ...item, showOnCv: item.showOnCv === false, edited: true };
                          setWorkspace(data => ({ ...data, experiences: data.experiences.map(record => record.id === item.id ? next : record) }));
                          sync.save({ experiences: [{ ...next, position: workspace.experiences.findIndex(record => record.id === item.id) }] }, { key: "experiences:" + item.id, label: item.role || t("Experience") });
                        }}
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
                          {item.details && <p dir="auto" className="record-description">{item.details}</p>}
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

            {view === "documents" && <DocumentLibrary query={libraryQuery} onQueryChange={setLibraryQuery} onTrack={(id) => void openTracker(id)} onDelete={removeApplicationById} onRename={renameFromHistory} applications={applicationList} onOpen={openHistoryApplication} onQuickExport={(id, format, doc) => void quickExportFromLibrary(id, format, doc)} onCreate={createGeneralCv} busy={trackingBusy || switchingApplication || generating.length > 0 || analyzingMatch} />}
            {view === "create" && (switchingApplication || restoringRoute ? <section className="panel dossier-loading" role="status" aria-live="polite" aria-busy="true"><LoaderCircle className="spin" size={22} /><p>{t("Opening the dossier…")}</p></section> :
              <>
                <StudioHeader
                  general={!hasJobTarget(currentApplication)}
                  emptyOffer={studioStep === "offer" && !hasJobTarget(currentApplication)}
                  applications={applicationList}
                  currentId={applicationId}
                  busy={switchingApplication || generating.length > 0 || analyzingMatch}
                  name={applicationName}
                  fallbackName={applicationLabel({ name: "", jobTitle, company })}
                  naming={namingIds.includes(applicationId)}
                  onNameChange={(value) => setApplicationName(safeSlice(value, MAX_APPLICATION_NAME))}
                  onSuggestName={() => void nameOpenApplication(currentApplication, true)}
                  onOpen={openApplication}
                  onNew={hasJobTarget(currentApplication) ? startNewApplication : createGeneralCv}
                  onDelete={removeCurrentApplication}
                  step={studioStep}
                  onStepChange={setStudioStep}
                  onSwitchToOffer={() => setStudioStep("offer")}
                  onSwitchToGeneral={() => {
                    if (hasJobTarget(currentApplication)) createGeneralCv();
                    else setStudioStep("documents");
                  }}
                  documentStatus={
                    hasJobTarget(currentApplication) && (tailoredCv || generated)
                      ? { kind: "tailored", label: locale === "fr" ? "Adapté à cette offre" : "Tailored to this offer" }
                      : !hasJobTarget(currentApplication) && (tailoredCv || generated)
                        ? { kind: "general_ai", label: locale === "fr" ? "CV général (IA)" : "General CV (AI)" }
                        : studioStep === "review"
                          ? { kind: "profile_preview", label: locale === "fr" ? "Aperçu gratuit du profil (0 pt)" : "Free profile preview (0 pts)" }
                          : { kind: "draft", label: locale === "fr" ? "Brouillon en cours" : "Draft in progress" }
                  }
                  offerStatus={jobMatch ? `${jobMatch.score}/100` : ""}
                  documentsStatus={[tailoredCv && t("CV"), generated && t("Letter")].filter(Boolean).join(" · ")}
                />
                {studioStep !== "review" && hasJobTarget(currentApplication) && <ApplicationNextAction tracker={trackers[applicationId]} hasDocuments={Boolean(tailoredCv || letterDraft.trim())} verdict={jobMatch?.verdict} busy={trackingBusy} onDocuments={() => setStudioStep("review")} onTracker={() => void openTracker(applicationId)} onInterview={() => void openInterview(applicationId)} />}
                {studioStep !== "review" && hasJobTarget(currentApplication) && <div className="tracker-strip"><button className="button button-outline" disabled={trackingBusy} onClick={() => void openTracker(applicationId)}>{t("Application tracker")} · {t(STATUS_LABELS[trackers[applicationId]?.status ?? "preparing"])}</button></div>}
                <div role="status" aria-atomic="true">{adaptationNotice && <p className="panel document-adaptation-notice">{t(adaptationNotice)}</p>}</div>
                <CreateDocumentsView
                  focusOfferTick={focusOfferTick}
                  matchFocusTick={matchFocusTick}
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
                  onPrepareInterview={() => void openInterview(applicationId)}
                  applicationId={applicationId}
                  applicationName={applicationName}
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
                  letterConfirmations={letterConfirmations}
                  onResolveLetterConfirmation={(point) => setLetterConfirmations((cur) => cur.filter((item) => item !== point))}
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
                  cvLayout={cvLayout}
                  onCvLayoutChange={setCvLayout}
                  onStructureChange={setStructure}
                  onShowLinkedinQrChange={setShowLinkedinQr}
                  onGenerate={generateDocuments}
                  onDismissNotice={(noticeId) =>
                    setGenerationNotices((current) => current.filter((item) => item.id !== noticeId))
                  }
                  onLetterChange={setLetterDraft}
                  onOutputTabChange={setOutputTab}
                  onPrint={printDocuments}
                  onWordCheck={requestWordExport}
                  quickExportController={quickExportCtrl}
                  quickWordTick={quickWordTick}
                  onShare={() => setSharingOpen("create")}
                />
                {studioStep === "review" && hasJobTarget(currentApplication) && <ApplicationNextAction tracker={trackers[applicationId]} hasDocuments={Boolean(tailoredCv || letterDraft.trim())} verdict={jobMatch?.verdict} busy={trackingBusy} onDocuments={() => setStudioStep("review")} onTracker={() => void openTracker(applicationId)} onInterview={() => void openInterview(applicationId)} />}
                {studioStep === "review" && hasJobTarget(currentApplication) && <div className="tracker-strip"><button className="button button-outline" disabled={trackingBusy} onClick={() => void openTracker(applicationId)}>{t("Application tracker")} · {t(STATUS_LABELS[trackers[applicationId]?.status ?? "preparing"])}</button></div>}
                {studioStep !== "offer" && <section className="panel studio-offer-choice">
                  <h2>{t(hasJobTarget(currentApplication) ? "Selected offer" : "Adapt your documents to an offer?")}</h2>
                  {hasJobTarget(currentApplication) ? <><p><strong>{jobTitle || t("Offer")}</strong> {company}</p><div className="calendar-actions"><button className="button button-outline" onClick={() => setStudioStep("offer")}>{t("Edit offer")}</button><button className="button button-quiet" disabled={switchingApplication || generating.length > 0 || analyzingMatch} onClick={removeOfferFromDocuments}>{t("Continue without this offer")}</button></div></> : <><p>{t("Choose an offer to tailor your CV, cover letter, or both. Without an offer, create your documents from your profile.")}</p><button className="button button-outline" onClick={() => setStudioStep("offer")}>{t("Add a job offer")}</button></>}
                  <EvaluatedOfferPicker entries={history} applications={applicationList} busy={switchingApplication || generating.length > 0 || analyzingMatch} currentId={applicationId} onAdapt={adaptToEvaluatedOffer} onOpen={openEvaluatedOffer} />
                </section>}

              </>
            )}

            {view === "history" && (
              <ApplicationsBoard
                accountKey={account.email || "account"}
                initialAnalyzedOnly={historyAnalyzedOnly}
                trackers={trackers}
                onInterview={(id) => void openInterview(id)}
                onTrack={(id) => void openTracker(id)}
                onChangeStatus={(id, status) => quickUpdateApplicationStatus([id], status)}
                onBulkStatusChange={quickUpdateApplicationStatus}
                onBulkDelete={bulkRemoveApplicationsById}
                onSetArchived={syncArchivedApplications}
                trackingBusy={trackingBusy}
                entries={history.filter(e => applicationList.some(a => a.id === e.applicationId && hasJobTarget(a)))}
                applications={applicationList.filter(hasJobTarget)}
                experiences={workspace.experiences}
                onOpenApplication={openHistoryApplication}
                namingIds={namingIds}
                onRename={renameFromHistory}
                onNameWithAI={nameFromHistory}
                onDeleteApplication={removeApplicationById}
                onDelete={removeHistoryEntry}
                onCreate={() => openNewInStudio("offer")}
                renderMatchReport={(report) => (
                  <JobMatchReport report={report} analyzing={false} error="" outdated={false} canAnalyze={false} hasOffer onAnalyze={() => {}} readOnly />
                )}
              />
            )}

            {(view === "overview" || view === "history") && !applicationList.some(app => hasJobTarget(app) && trackers[app.id]?.reminder && !trackers[app.id].reminder?.done) && <ApplicationReminders trackers={trackers} applications={applicationList.filter(hasJobTarget)} onOpen={(id) => void openTracker(id)} busy={trackingBusy} />}
            <div hidden={view !== "cleanup"}><ProfileCleanup data={workspace} initial={initialCleanup} onReview={openPrompt} onSkills={() => setView("skills")} /></div>
            <div hidden={view !== "sharing"}><CvSharing sourceApplication={currentApplication} applications={applicationList} presentation="page" initialMode="list" letter={letterDraft} letterOutdated={isLetterOutdated} data={workspace} tailored={tailoredCv} theme={theme} structure={structure} linkedinQr={showLinkedinQr} language={documentLanguage} applicationId={applicationId} outdated={isCvOutdated} onClose={() => setView("overview")} /></div>
            {view === "settings" && (
              <SettingsView
                isAdmin={isAdmin}
                saveStatus={saveStatus}
                importedFileName={workspace.importedFileName}
                onExport={exportBackup}
                onClearLocalDevice={async () => {
                  const res = await forgetLocalCopies();
                  if (res.voiceCleared) setVoiceRecoveries([]);
                  if (res.draftsCleared) setRestoredLocalDraft(null);
                  return res;
                }}
                onClear={clearWorkspace}
                clearDisabled={clearBlocked}
                importsPanel={unavailableLists.includes("imports") ? <p role="status">{t("Imported CV list is temporarily unavailable")}</p> : <CvImportsPanel imports={cvImports} itemCounts={importItemCounts} onDelete={removeCvImport} />}
              />
            )}
            {(view === "overview" || view === "history" || view === "create" || view === "calendar") && trackingError && <div className="inline-error" role="alert">{t(trackingError)} <button type="button" className="button button-outline" disabled={trackingBusy} onClick={() => void retryTracking()}>{t(trackingBusy ? "Loading…" : "Reload tracker")}</button></div>}
          </main>
        </section>
        <WorkspaceCommandPalette
          open={commandOpen}
          onOpenChange={setCommandOpen}
          applications={applicationList}
          onNavigate={(v) => {
            if (v === "history") openHistory();
            else setView(v as ViewKey);
          }}
          onOpenApplication={(id) => void openHistoryApplication(id)}
          onNewApplication={() => { startOfferAnalysis(); }}
          onNewGeneralCv={() => { createGeneralCv(); }}
          onImportCv={() => importInput.current?.click()}
        />
      </div>

      {actionConfirmation}
      {interviewApplication && <InterviewPreparationDialog application={interviewApplication} data={workspace} tracker={trackers[interviewApplication.id] ?? emptyTracker(interviewApplication.id)} onSaved={item => setTrackers(current => ({ ...current, [item.application_id]: item }))} onClose={() => setInterviewApplication(null)} />}
      {trackingId && <ApplicationTracker voice={voice} recoveryOwner={ownerId} key={trackingId} initial={trackers[trackingId] ?? emptyTracker(trackingId)} title={applicationLabel(applicationList.find((item) => item.id === trackingId) ?? { name: "", jobTitle: "", company: "" }) || t("Untitled application")} onSaved={(item) => setTrackers((current) => ({ ...current, [item.application_id]: item }))} onClose={() => setTrackingId(null)} />}
      {versionsOpen && <VersionHistory canRestore={syncState === "saved" && generating.length === 0 && !analyzingMatch} onClose={() => setVersionsOpen(false)} />}
      {sharingOpen && <CvSharing sourceApplication={currentApplication} applications={applicationList} initialMode={sharingOpen} letter={letterDraft} letterOutdated={isLetterOutdated} data={workspace} tailored={tailoredCv} theme={theme} structure={structure} linkedinQr={showLinkedinQr} language={documentLanguage} applicationId={applicationId} outdated={isCvOutdated} onClose={() => setSharingOpen(false)} />}
      {reviewExperience && <ExperienceReviewDialog voice={voice} ownerId={ownerId} item={reviewExperience} onClose={() => setReviewExperience(null)} onApply={(description) => {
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
              title: field === "cv" ? "AI instructions for the CV (optional)" : "AI instructions for the letter (optional)",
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
          {activeForm && (activeForm.savedCount ?? 0) > 0 && (
            <p className="record-saved-banner" role="status">
              <Check size={14} aria-hidden="true" />
              {locale === "fr"
                ? `${activeForm.savedCount} élément${activeForm.savedCount! > 1 ? "s" : ""} enregistré${activeForm.savedCount! > 1 ? "s" : ""} — vous pouvez en ajouter un autre ou fermer.`
                : `${activeForm.savedCount} item${activeForm.savedCount! > 1 ? "s" : ""} saved — add another or close.`}
            </p>
          )}
          {activeForm && (
            <form
              key={`${activeForm.section}:${String(activeForm.item?.id ?? "new")}:${activeForm.nonce ?? 0}`}
              className="record-form"
              onSubmit={saveRecord}
              ref={recordFormRef}
            >
              {activeForm.section === "experience" && (
                <>
                  <div className="form-grid">
                    <FormField label={t("Job title")} required>
                      <input
                        autoFocus
                        defaultValue={fieldValue("role")}
                        maxLength={200}
                        name="role"
                        placeholder={t("e.g. Project manager")}
                        required
                      />
                    </FormField>
                    <FormField label={t("Company")}>
                      <input
                        defaultValue={fieldValue("company")}
                        maxLength={200}
                        name="company"
                        placeholder={t("Organization")}
                      />
                    </FormField>
                    <FormField label={t("Location")}>
                      <input
                        defaultValue={fieldValue("location")}
                        maxLength={200}
                        name="location"
                        placeholder={t("City, country or Remote")}
                      />
                    </FormField>
                    <div className="form-grid two-columns">
                      <FormField label={t("From")}>
                        <input
                          defaultValue={fieldValue("startDate")}
                          maxLength={60}
                          name="startDate"
                          placeholder={t("MM/YYYY")}
                        />
                      </FormField>
                      <FormField label={t("To")}>
                        <input
                          defaultValue={fieldValue("endDate")}
                          disabled={Boolean(activeForm.item?.current)}
                          maxLength={60}
                          name="endDate"
                          placeholder={t("MM/YYYY")}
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
                      maxLength={10000}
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
                      maxLength={300}
                      name="qualification"
                      placeholder={t("e.g. Diploma in business management")}
                      required
                    />
                  </FormField>
                  <div className="form-grid">
                    <FormField label={t("School or institution")}>
                      <input
                        defaultValue={fieldValue("institution")}
                        maxLength={200}
                        name="institution"
                        placeholder={t("Institution name")}
                      />
                    </FormField>
                    <FormField label={t("Location")}>
                      <input
                        defaultValue={fieldValue("location")}
                        maxLength={200}
                        name="location"
                        placeholder={t("City, country")}
                      />
                    </FormField>
                    <FormField label={t("From")}>
                      <input
                        defaultValue={fieldValue("startDate")}
                        maxLength={60}
                        name="startDate"
                        placeholder={t("e.g. 2018")}
                      />
                    </FormField>
                    <FormField label={t("To")}>
                      <input
                        defaultValue={fieldValue("endDate")}
                        maxLength={60}
                        name="endDate"
                        placeholder={t("e.g. 2020")}
                      />
                    </FormField>
                  </div>
                  <FormField label={t("Details")}>
                    <textarea
                      defaultValue={fieldValue("details")}
                      maxLength={6000}
                      name="details"
                      placeholder={t("Relevant subjects, honours, or additional details.")}
                      rows={3}
                    />
                  </FormField>
                </>
              )}
              {activeForm.section === "skill" && (
                <div className="form-grid">
                  <SuggestionInput key={String(activeForm.item?.id ?? "new-skill")} name="name" label={t("Skill")} initial={fieldValue("name")} catalog={skillSuggestions} existing={workspace.skills.map((skill) => skill.name)} maxLength={120} required />
                  <FormField label={t("Category (optional)")} help={t("Choose an existing category or type your own. This makes your skills easier to find.")}>
                    <input list="profile-skill-categories"
                      defaultValue={fieldValue("category")}
                      maxLength={80}
                      name="category"
                      placeholder={t("e.g. Leadership, software, language")}
                    /><datalist id="profile-skill-categories">{[...new Set(workspace.skills.map(s => s.category.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, locale)).map(category => <option key={category} value={category} />)}</datalist>
                  </FormField>
                </div>
              )}
              {activeForm.section === "hobby" && (
                <>
                  <SuggestionInput key={String(activeForm.item?.id ?? "new-hobby")} name="name" label={t("Hobby or interest")} initial={fieldValue("name")} catalog={hobbySuggestions} maxLength={200} required />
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
                        maxLength={300}
                        name="name"
                        placeholder={t("e.g. First aid certificate")}
                        required
                      />
                    </FormField>
                    <FormField label={t("Type")}>
                      <input
                        defaultValue={fieldValue("type") || t("Certificate")}
                        maxLength={80}
                        name="type"
                        placeholder={t("Certificate, licence, membership…")}
                      />
                    </FormField>
                    <FormField label={t("Issued by")}>
                      <input
                        defaultValue={fieldValue("issuer")}
                        maxLength={200}
                        name="issuer"
                        placeholder={t("Awarding organization")}
                      />
                    </FormField>
                    <FormField label={t("Credential ID (optional)")}>
                      <input
                        defaultValue={fieldValue("credentialId")}
                        maxLength={120}
                        name="credentialId"
                        placeholder={t("Reference number")}
                      />
                    </FormField>
                    <FormField label={t("Issue date")}>
                      <input
                        defaultValue={fieldValue("issueDate")}
                        maxLength={60}
                        name="issueDate"
                        placeholder={t("e.g. Jun 2024")}
                      />
                    </FormField>
                    <FormField label={t("Expiry date")}>
                      <input
                        defaultValue={fieldValue("expiryDate")}
                        maxLength={60}
                        name="expiryDate"
                        placeholder={t("e.g. Jun 2027")}
                      />
                    </FormField>
                  </div>
                  <FormField label={t("Verification link (optional)")}>
                    <input
                      defaultValue={fieldValue("url")}
                      maxLength={500}
                      name="url"
                      placeholder="https://"
                      type="url"
                    />
                  </FormField>
                </>
              )}
              {/* Text attached to this item, e.g. CV details that fit no other field. */}
              <details className="optional-fields-group" open={Boolean(fieldValue("notes")) || undefined}>
                <summary>{t("More details (optional)")}</summary>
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
              </details>
              {(!activeForm.item || activeForm.draft) && (
                <label className="check-row form-add-another">
                  <input type="checkbox" name="addAnother" value="1" />
                  <span>{t("Add another after saving")}</span>
                </label>
              )}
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
                        {safeSlice(importDraft.profile.summary, 260)}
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
                <details className="source-text">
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

      <Dialog open={exportCheck !== null} onOpenChange={(open) => { if (!open && !exportCheck?.checking) { clearPendingQuickExport(); setExportCheck(null); setPrintMounted(false); } }}>
        <DialogContent className="record-dialog export-check-dialog" closeLabel={t("Close")} showCloseButton={!exportCheck?.checking}>
          <DialogHeader>
            <DialogTitle>{t("Before you export")}</DialogTitle>
            <DialogDescription>{t("Review these suggestions, or export the document as it is.")}</DialogDescription>
          </DialogHeader>
          {exportCheck?.checking ? <p role="status">{t("Checking document length…")}</p> : <>
            {exportCheck?.unsavedLocalExport && (
              <div className="inline-error" role="alert" style={{ marginBottom: 12 }}>
                <p style={{ margin: 0 }}>
                  <strong>
                    {locale === "fr"
                      ? "Enregistrement dans votre compte impossible pour le moment."
                      : "Could not save to your account right now."}
                  </strong>
                </p>
                <p style={{ margin: "4px 0 0" }}>
                  {locale === "fr"
                    ? "Vos dernières modifications restent locales. L’export ci-dessous créera un fichier à partir de cette copie locale sans l’enregistrer sur le serveur."
                    : "Your latest edits remain local. Exporting below will create a file from this local copy without saving it to the server."}
                  {" "}({exportCheck.unsavedLocalExport})
                </p>
              </div>
            )}
            <DocumentChecklist warnings={exportCheck?.warnings ?? []} onFix={fixExportWarning} />
            {exportCheck && exportCheck.mode !== "letter" && exportCheck.warnings.some((w) => w.id === "cv-length") && cvLayout?.spacing !== "compact" && (
              <div style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="button button-outline small-button"
                  onClick={() => setCvLayout((prev) => ({ ...(prev ?? DEFAULT_CV_LAYOUT), spacing: "compact" }))}
                >
                  {locale === "fr" ? "Activer la mise en page condensée (sans supprimer de contenu)" : "Switch to compact layout (keeps all content)"}
                </button>
              </div>
            )}
            {exportCheck && exportCheck.mode !== "cv" && (workspace.profile.email || workspace.profile.phone || workspace.profile.location) && (() => {
              const previewPrepared = prepareLetterForExport(letterDraft, workspace.profile, letterWordHeaderOpts);
              return (
                <fieldset className="export-letter-contact-opts" style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "10px 12px", marginTop: 10 }}>
                  <legend style={{ fontSize: 12.5, fontWeight: 600, padding: "0 4px" }}>
                    {locale === "fr"
                      ? `Coordonnées affichées dans l’en-tête de la lettre (${exportCheck.format === "word" ? "Word" : "PDF"}) :`
                      : `Contact details shown in the letter header (${exportCheck.format === "word" ? "Word" : "PDF"}):`}
                  </legend>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 14px", fontSize: 13 }}>
                    {workspace.profile.email && (
                      <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <input
                          type="checkbox"
                          checked={letterWordHeaderOpts.includeEmail !== false}
                          onChange={(e) => setLetterWordHeaderOpts((prev) => ({ ...prev, includeEmail: e.target.checked }))}
                        />
                        <span>{locale === "fr" ? "E-mail" : "Email"}</span>
                      </label>
                    )}
                    {workspace.profile.phone && (
                      <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <input
                          type="checkbox"
                          checked={letterWordHeaderOpts.includePhone !== false}
                          onChange={(e) => setLetterWordHeaderOpts((prev) => ({ ...prev, includePhone: e.target.checked }))}
                        />
                        <span>{locale === "fr" ? "Téléphone" : "Phone"}</span>
                      </label>
                    )}
                    {workspace.profile.location && (
                      <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <input
                          type="checkbox"
                          checked={letterWordHeaderOpts.includeLocation !== false}
                          onChange={(e) => setLetterWordHeaderOpts((prev) => ({ ...prev, includeLocation: e.target.checked }))}
                        />
                        <span>{locale === "fr" ? "Localisation" : "Location"}</span>
                      </label>
                    )}
                  </div>
                  {previewPrepared.embeddedExcludedFields.length > 0 && (
                    <p className="field-help" style={{ marginTop: 6, marginBottom: 0 }}>
                      {locale === "fr"
                        ? "Remarque : un champ décoché reste présent dans le corps du texte que vous avez rédigé ; modifiez le texte si vous souhaitez aussi l’en retirer."
                        : "Note: an unchecked field still appears inside the body text you wrote; edit the letter text if you want to remove it there too."}
                    </p>
                  )}
                </fieldset>
              );
            })()}
            {exportCheck?.format !== "word" && (
              <>
                <p className="export-print-guidance" role="note">
                  {locale === "fr"
                    ? "Astuce PDF : dans la fenêtre d’impression qui va s’ouvrir, choisissez « Enregistrer au format PDF » comme destination et décochez « En-têtes et pieds de page » pour un rendu propre."
                    : "PDF tip: in the print dialog that opens, choose “Save as PDF” as destination and uncheck “Headers and footers” for a clean result."}
                </p>
                <p className="export-check-note">{t("Page counts are estimates based on the A4 print layout. Check the final print preview; margins, scaling, and page breaks can change the result.")}</p>
              </>
            )}
            <DialogFooter className="form-actions">
              <button className="button button-quiet" onClick={() => { clearPendingQuickExport(); setExportCheck(null); setPrintMounted(false); }}>{t("Cancel")}</button>
              {exportCheck?.format === "word" ? (
                <button
                  className="button button-primary"
                  onClick={() => {
                    const run = exportCheck.onConfirmWord;
                    const opts = exportCheck.mode === "letter" ? letterWordHeaderOpts : undefined;
                    setExportCheck(null);
                    if (run) void run(opts);
                  }}
                >
                  {exportCheck.unsavedLocalExport
                    ? (locale === "fr" ? "Télécharger la copie locale (.docx)" : "Download local copy (.docx)")
                    : (locale === "fr" ? "Télécharger comme brouillon (.docx)" : "Download as draft (.docx)")}
                </button>
              ) : (
                <button className="button button-primary" onClick={finishPrint}>
                  {exportCheck?.unsavedLocalExport
                    ? (locale === "fr" ? "Ouvrir l’aperçu (copie locale)" : "Open print preview (local copy)")
                    : t(exportCheck?.warnings.length ? "Continue to print preview anyway" : "Continue to print preview")}
                </button>
              )}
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
        {printMounted && printMode !== "letter" && (
          <div className="print-page print-cv">
            <ResumeDocument
              cvLayout={cvLayout}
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
        {printMounted && printMode !== "cv" && letterDraft.trim() !== "" && (
          <div className="print-page print-letter-page">
            <LetterDocument
              profile={workspace.profile}
              text={letterDraft}
              theme={theme}
              className={documentTheme}
              language={documentLanguage}
              headerOptions={letterWordHeaderOpts}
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
  ownerId,
  hasSavedWork,
  workspace,
  prompts,
  onPrompt,
  importError,
  importedLabel,
  onAdd,
  onImport,
  importDisabled,
  onNavigate,
  applications,
  documentsCount,
  trackers,
  history,
  upcomingBookings,
  allBookings = [],
  onOpenTracker,
  calendarError,
  activeApplicationLabel,
  onResumeCurrent,
  onOpenApplication,
  onCreateCv,
  onOpenStudio,
  onAnalyzedOffers,
  analyzedOfferCount,
  studioBusy,
  account,
}: {
  ownerId: string;
  hasSavedWork: boolean;
  workspace: CareerData;
  prompts: ProfilePrompt[];
  onPrompt: (prompt: ProfilePrompt) => void;
  importError: string;
  importedLabel: string;
  onAdd: (section: RecordSection) => void;
  onImport: () => void;
  importDisabled: boolean;
  onNavigate: (view: ViewKey) => void;
  applications: ApplicationSummary[];
  documentsCount: number;
  trackers: Record<string, Tracker>;
  history: HistorySummary[];
  upcomingBookings: Array<{ id: string; starts_at: string; company: string }>;
  allBookings?: Array<{ id: string; status: string; starts_at: string; ends_at: string; company: string; job_title?: string }>;
  onOpenTracker?: (id: string) => void;
  calendarError: string;
  activeApplicationLabel: string;
  onResumeCurrent: () => void;
  onOpenApplication: (id: string) => void;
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
  const fr = locale === "fr";
  const established = hasSavedWork || (workspace.experiences.length > 0 && workspace.skills.length > 0);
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
  const jobApplications = applications.filter(hasJobTarget);
  const recentApplications = jobApplications.slice(0, 3);
  const latestScoreByApp = new Map<string, number>();
  for (const entry of history) {
    if (entry.kind === "match_report" && entry.score !== null && !latestScoreByApp.has(entry.applicationId)) {
      latestScoreByApp.set(entry.applicationId, entry.score);
    }
  }
  const priorityCard = resolveHomePriorityCard({
    workspace,
    hasSavedWork,
    applications,
    trackers,
    bookings: allBookings,
  });

  function runPriorityAction() {
    switch (priorityCard.kind) {
      case "new_user":
        if (!importDisabled) onImport();
        else onNavigate("profile");
        break;
      case "interview_ended":
      case "interview_upcoming":
        onNavigate("calendar");
        break;
      case "followup_due":
        if (priorityCard.targetId && onOpenTracker) onOpenTracker(priorityCard.targetId);
        else onNavigate("history");
        break;
      case "profile_incomplete":
        if (prompts[0]) onPrompt(prompts[0]);
        else onNavigate("profile");
        break;
      case "active_ready":
        onOpenStudio();
        break;
    }
  }

  return (
    <div className="view-stack">
      <div className="page-heading overview-heading">
        <div>
          <div className="eyebrow">{t("YOUR CAREER WORKSPACE")}</div>
          <h1>{firstName ? t("Welcome back, ") + firstName : t("Your career profile")}</h1>
          <p>{t("Keep your experience in one place. Shape a clear version for every opportunity.")}</p>
        </div>
        {established && (
          <div className={"completion-badge" + (prompts.length ? "" : " complete")}>
            {prompts.length ? (
              <>
                <span className="completion-number">{prompts.length.toLocaleString(locale)}</span>
                <span>{fr ? (prompts.length === 1 ? "information à compléter" : "informations à compléter") : (prompts.length === 1 ? "profile item left" : "profile items left")}</span>
              </>
            ) : (
              <>
                <Check size={14} />
                <span>{t("Essentials complete")}</span>
              </>
            )}
          </div>
        )}
      </div>

      {/* HOME-01: Dynamic "What should I do today?" priority card */}
      {established && (
        <section className={"panel home-priority-card is-" + priorityCard.kind} aria-label={fr ? "Priorité du jour" : "Today’s priority"}>
          <div className="home-priority-body">
            <span className="home-priority-eyebrow">{fr ? priorityCard.eyebrowFr : priorityCard.eyebrowEn}</span>
            <h2 className="home-priority-title">{fr ? priorityCard.titleFr : priorityCard.titleEn}</h2>
            <p className="home-priority-detail">{fr ? priorityCard.detailFr : priorityCard.detailEn}</p>
          </div>
          <button
            type="button"
            className="button button-primary"
            disabled={studioBusy}
            onClick={runPriorityAction}
          >
            {fr ? priorityCard.ctaFr : priorityCard.ctaEn}
            <ArrowRight size={15} aria-hidden="true" />
          </button>
        </section>
      )}

      {!established ? (
        <section className="panel dash-first-run" aria-label={fr ? "Bien démarrer" : "Quick start"}>
          <span className="onboarding-gift-pill">
            {fr ? "Points de bienvenue + 2 h audio offertes" : "Welcome points + 2 h free voice"}
          </span>
          <h2>{fr ? "Vous avez déjà un CV ?" : "Already have a CV?"}</h2>
          <p>
            {fr
              ? "Importez-le pour remplir votre profil en 1 minute, ou partez de zéro gratuitement."
              : "Import it to fill your profile in 1 minute, or start from scratch for free."}
          </p>
          <div className="dash-first-run-actions">
            {!importDisabled && (
              <button
                type="button"
                className="button button-primary"
                disabled={studioBusy}
                onClick={onImport}
              >
                <Upload size={16} aria-hidden="true" />
                {fr ? "Importer mon CV (PDF, DOCX, TXT)" : "Import my CV (PDF, DOCX, TXT)"}
              </button>
            )}
            <button
              type="button"
              className="button button-outline"
              onClick={() => onNavigate("profile")}
            >
              {fr ? "Partir de zéro" : "Start from scratch"}
            </button>
          </div>
          <div className="dash-first-run-links">
            <button type="button" className="text-button" disabled={studioBusy} onClick={onOpenStudio}>
              {fr ? "Analyser directement une offre" : "Analyze a job offer directly"}{" "}
              <ArrowRight size={13} aria-hidden="true" />
            </button>
            <button type="button" className="text-button" disabled={studioBusy} onClick={onCreateCv}>
              {fr ? "Aperçu gratuit de mon CV" : "Preview my free CV"}{" "}
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          </div>
          {importError && <p className="form-error" role="alert">{t(importError)}</p>}
        </section>
      ) : (
        <>
          {(() => {
            const step1 = workspace.experiences.length > 0 || workspace.skills.length > 0;
            const step2 = analyzedOfferCount > 0;
            const step3 = hasSavedWork;
            const doneCount = Number(step1) + Number(step2) + Number(step3);
            if (doneCount >= 3) return null;
            const nextNum = !step1 ? "1" : !step2 ? "2" : "3";
            const milestones = [
              { done: step1, num: "1", label: fr ? "Compléter mon profil (CV ou voix)" : "Complete my profile (CV or voice)", onClick: () => onNavigate("profile") },
              { done: step2, num: "2", label: fr ? "Analyser une première offre" : "Analyze a first job offer", onClick: onOpenStudio },
              { done: step3, num: "3", label: fr ? "Préparer un CV, une lettre ou un entretien" : "Prepare a CV, letter or interview", onClick: onCreateCv },
            ];
            return (
              <section className="panel onboarding-progress" aria-label={fr ? "Progression de démarrage" : "Getting started progress"}>
                <div className="onboarding-progress-head">
                  <div>
                    <strong>{fr ? `Votre démarrage (${doneCount}/3)` : `Your quick start (${doneCount}/3)`}</strong>
                    {doneCount === 0 && (
                      <span className="onboarding-gift-pill">
                        {fr ? "Points de bienvenue + 2 h audio offertes" : "Welcome points + 2 h free voice"}
                      </span>
                    )}
                  </div>
                  {!step1 && !importDisabled && (
                    <button type="button" className="button button-outline small-button onboarding-quick-import" disabled={studioBusy} onClick={onImport}>
                      <Upload size={14} aria-hidden="true" />
                      {fr ? "Importer un CV existant" : "Import an existing CV"}
                    </button>
                  )}
                </div>
                <div className="onboarding-progress-grid">
                  {milestones.map((m) => (
                    <button key={m.num} type="button" className={"onboarding-step-btn" + (m.done ? " is-done" : m.num === nextNum ? " is-next" : "")} onClick={m.onClick}>
                      <span className="onboarding-step-badge">{m.done ? <Check size={14} /> : m.num}</span>
                      <span>{m.label}</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </section>
            );
          })()}

          <GettingStarted initiallyCollapsed={true} ownerId={ownerId} busy={studioBusy} onCv={onCreateCv} onOffer={onOpenStudio} onTracker={() => onNavigate("history")} onImport={onImport} importDisabled={importDisabled} />

          <div className="dash-primary-grid" role="region" aria-label={fr ? "Actions principales" : "Main actions"}>
            <button type="button" className="dash-primary-card is-primary" disabled={studioBusy} onClick={onOpenStudio}>
              <span className="dash-primary-icon"><Target size={20} aria-hidden="true" /></span>
              <strong>{fr ? "Analyser une offre" : "Analyze a job offer"}</strong>
              <span>{fr ? "Collez une annonce et obtenez un score d’adéquation honnête." : "Paste a job ad and get an honest fit score."}</span>
              <em className="dash-primary-cta">{fr ? "Commencer" : "Start"} <ArrowRight size={14} aria-hidden="true" /></em>
            </button>
            <button type="button" className="dash-primary-card" disabled={studioBusy} onClick={onCreateCv}>
              <span className="dash-primary-icon"><FileText size={20} aria-hidden="true" /></span>
              <strong>{fr ? "Créer un CV" : "Create a CV"}</strong>
              <span>{fr ? "Préparez un CV général ou ciblé (export PDF/Word gratuit)." : "Build a general or tailored CV (free PDF/Word export)."}</span>
              <em className="dash-primary-cta">{fr ? "Ouvrir l’atelier" : "Open studio"} <ArrowRight size={14} aria-hidden="true" /></em>
            </button>
            <button type="button" className="dash-primary-card" onClick={() => onNavigate("history")}>
              <span className="dash-primary-icon"><HistoryIcon size={20} aria-hidden="true" /></span>
              <strong>{fr ? "Suivre mes candidatures" : "Track my applications"}</strong>
              <span>{fr ? "Reprenez vos dossiers, relances et préparations d’entretien." : "Continue your dossiers, follow-ups, and interview prep."}</span>
              <em className="dash-primary-cta">{fr ? "Voir la liste" : "View list"} <ArrowRight size={14} aria-hidden="true" /></em>
            </button>
          </div>
        </>
      )}

      {established && (
        <div className="dash-kpi-grid" role="region" aria-label={fr ? "Résumé d’activité" : "Activity summary"}>
          <button type="button" className="dash-kpi-card" onClick={() => onNavigate("history")}>
            <BriefcaseBusiness size={18} aria-hidden="true" />
            <div>
              <strong>{jobApplications.length.toLocaleString(locale)}</strong>
              <span>{fr ? "Candidatures" : "Applications"}</span>
            </div>
          </button>
          <button type="button" className="dash-kpi-card" onClick={onAnalyzedOffers}>
            <Target size={18} aria-hidden="true" />
            <div>
              <strong>{analyzedOfferCount.toLocaleString(locale)}</strong>
              <span>{fr ? "Offres analysées" : "Analyzed offers"}</span>
            </div>
          </button>
          <button type="button" className="dash-kpi-card" onClick={() => onNavigate("documents")}>
            <FileText size={18} aria-hidden="true" />
            <div>
              <strong>{documentsCount.toLocaleString(locale)}</strong>
              <span>{fr ? "Dossiers documents" : "Document dossiers"}</span>
            </div>
          </button>
          <button type="button" className="dash-kpi-card" onClick={() => onNavigate("calendar")}>
            <CalendarDays size={18} aria-hidden="true" />
            <div>
              <strong>{upcomingBookings.length.toLocaleString(locale)}</strong>
              <span>{fr ? "Entretiens à venir" : "Upcoming interviews"}</span>
            </div>
          </button>
        </div>
      )}

      {established && (
        <div className="dash-live-grid">
          <section className="panel dash-card">
            <div className="dash-card-head">
              <h2>{fr ? "Dernières candidatures" : "Recent applications"}</h2>
              <button type="button" className="text-button" onClick={() => onNavigate("history")}>
                {fr ? "Tout voir" : "See all"} <ArrowRight size={13} aria-hidden="true" />
              </button>
            </div>
            {recentApplications.length > 0 ? (
              <ul className="dash-recent-list">
                {recentApplications.map((app) => {
                  const score = latestScoreByApp.get(app.id);
                  const status = trackers[app.id]?.status ?? "preparing";
                  return (
                    <li key={app.id} className="dash-recent-row">
                      <div className="dash-recent-info">
                        <strong>{applicationLabel(app) || t("Untitled application")}</strong>
                        <div className="dash-recent-meta">
                          <span className="dash-status-pill">{t(STATUS_LABELS[status])}</span>
                          {score !== undefined && (
                            <span className={"dash-score-pill match-" + matchBand(score)}>{score}/100</span>
                          )}
                          {app.updatedAt && <small>{new Date(app.updatedAt).toLocaleDateString(locale)}</small>}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="button button-outline small-button"
                        disabled={studioBusy}
                        onClick={() => onOpenApplication(app.id)}
                      >
                        {t("Open")} <ArrowRight size={13} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="dash-resume-bar">
                <div>
                  <strong>{activeApplicationLabel || (fr ? "CV général en cours" : "Active general CV")}</strong>
                  <p>{fr ? "Continuez votre dossier actif ou analysez votre première offre." : "Continue your active draft or analyze your first offer."}</p>
                </div>
                <button type="button" className="button button-outline small-button" disabled={studioBusy} onClick={onResumeCurrent}>
                  {t("Resume dossier")}
                </button>
              </div>
            )}
          </section>

          <section className="panel dash-card">
            <div className="dash-card-head">
              <h2>{fr ? "À surveiller" : "Up next & profile"}</h2>
              <button type="button" className="text-button" onClick={() => onNavigate("calendar")}>
                {fr ? "Mes entretiens" : "My interviews"} <ArrowRight size={13} aria-hidden="true" />
              </button>
            </div>
            <div className="dash-subsection">
              <h3>{fr ? "Entretiens à venir" : "Upcoming interviews"}</h3>
              {calendarError ? (
                <p className="field-help">{t(calendarError)}</p>
              ) : upcomingBookings.length > 0 ? (
                <ul className="dash-interview-list">
                  {upcomingBookings.map((b) => (
                    <li key={b.id} className="dash-interview-item">
                      <CalendarDays size={15} aria-hidden="true" />
                      <span>
                        <strong>{b.company}</strong> · {new Date(b.starts_at).toLocaleString(locale)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="field-help">{fr ? "Aucun entretien planifié pour le moment." : "No interviews scheduled yet."}</p>
              )}
            </div>
            <div className="dash-subsection">
              <div className="dash-subsection-head">
                <h3>{fr ? "Profil à renforcer" : "Profile to complete"}</h3>
                <button type="button" className="text-button" onClick={() => onNavigate("profile")}>
                  {t("Personal profile")}
                </button>
              </div>
              {prompts.length > 0 ? (
                <ul className="dash-prompts-compact">
                  {prompts.slice(0, 3).map((prompt) => (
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
              ) : (
                <p className="dash-profile-ok">
                  <Check size={15} aria-hidden="true" />{" "}
                  {fr ? "Votre profil contient tous les éléments essentiels." : "Your profile has all essential details."}
                </p>
              )}
            </div>
          </section>
        </div>
      )}

      <details className="overview-profile-details"><summary>{t("My profile and improvement suggestions")}<span>{t("Experience, skills and CV import")}</span></summary>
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

          <details className="panel import-panel" open={!established}><summary>{t("Import your existing CV")}</summary>
            <div className="import-panel-art"><div className="file-illustration"><FileText size={31} /><span><Check size={13} /></span></div></div>
            <div className="eyebrow">{t("START WITH A CV")}</div>
            <h2>{t("Import your existing CV")}</h2>
            <p>{t("Extract contact details, roles, study, skills, and certificates. Review everything before it enters your profile.")}</p>
            <button className="button button-primary import-call-to-action" disabled={importDisabled} onClick={onImport} type="button">
              <Upload size={16} /> {t("Import a CV")}<PointCost action="extract_profile" /></button>
            <span className="file-types">{t("PDF, DOCX or TXT · up to 20 MB")}</span>
            {importedLabel && (
              <div className="imported-file-note"><Check size={14} /> {t("Last imported:")}{" "}{importedLabel}</div>
            )}
            {importError && <p className="inline-error">{t(importError)}</p>}
            <div className="local-note"><span className="local-note-dot" /> {t("Read in your browser, saved to your account")}</div>
          </details>
        </section>

      </details>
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
    const limit = PROFILE_LIMITS[name];
    const sanitized = safeSlice(stripInvisibleControlChars(value), limit);
    onChange({ ...profile, [name]: sanitized });
  }
  const nearLimitHelp = (value: string, max: number) =>
    value.length >= Math.floor(max * 0.8) ? `${value.length} / ${max}` : undefined;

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
            <FormField label={t("Full name")} help={nearLimitHelp(profile.name, PROFILE_LIMITS.name)} required>
              <input autoComplete="name" dir="auto" data-profile-field="name" maxLength={PROFILE_LIMITS.name} onChange={(event) => update("name", event.target.value)} placeholder={t("Your full name")} value={profile.name} />
            </FormField>
            <FormField label={t("Professional title")} help={nearLimitHelp(profile.title, PROFILE_LIMITS.title)}>
              <input dir="auto" data-profile-field="title" maxLength={PROFILE_LIMITS.title} onChange={(event) => update("title", event.target.value)} placeholder={t("e.g. Operations manager")} value={profile.title} />
            </FormField>
            <FormField label={t("Email")} help={nearLimitHelp(profile.email, PROFILE_LIMITS.email)}>
              <input autoComplete="email" data-profile-field="email" maxLength={PROFILE_LIMITS.email} onChange={(event) => update("email", event.target.value)} placeholder="you@example.com" type="email" value={profile.email} />
            </FormField>
            <FormField label={t("Phone")} help={nearLimitHelp(profile.phone, PROFILE_LIMITS.phone)}>
              <input autoComplete="tel" data-profile-field="phone" maxLength={PROFILE_LIMITS.phone} onChange={(event) => update("phone", event.target.value)} placeholder="+1 555 010 2040" type="tel" value={profile.phone} />
            </FormField>
            <FormField label={t("Location")} help={nearLimitHelp(profile.location, PROFILE_LIMITS.location)}>
              <input autoComplete="address-level2" dir="auto" data-profile-field="location" maxLength={PROFILE_LIMITS.location} onChange={(event) => update("location", event.target.value)} placeholder={t("City, country or Remote")} value={profile.location} />
            </FormField>
            <div className="field-spacer" />
            <FormField label={t("Professional summary")} help={`${t("A short introduction in your own words.")} (${profile.summary.length} / ${PROFILE_LIMITS.summary})`}>
              <textarea dir="auto" data-profile-field="summary" maxLength={PROFILE_LIMITS.summary} onChange={(event) => update("summary", event.target.value)} placeholder={t("Summarize your focus, experience, and strengths.")} rows={5} value={profile.summary} />
            </FormField>
            <details className="optional-fields-group">
              <summary>{t("Additional links & driving licence")}</summary>
              <div className="form-grid">
                <FormField label={t("Website")} help={nearLimitHelp(profile.website, PROFILE_LIMITS.website)}>
                  <input maxLength={PROFILE_LIMITS.website} onChange={(event) => update("website", event.target.value)} placeholder="yourwebsite.com" value={profile.website} />
                </FormField>
                <FormField
                  label="LinkedIn"
                  help={profile.linkedin.trim()
                    ? linkedinHref(profile.linkedin)
                      ? t("Shown on your CV as a clickable link: ") + shortLink(linkedinHref(profile.linkedin) ?? "")
                      : t("This is not a valid web address.")
                    : t("Your profile address or just your handle, e.g. adele-martin.")}
                >
                  <input maxLength={PROFILE_LIMITS.linkedin} onChange={(event) => update("linkedin", event.target.value)} placeholder="linkedin.com/in/you" value={profile.linkedin} />
                </FormField>
                <DrivingLicenceControl value={profile.drivingLicense ?? ""} onChange={value => update("drivingLicense", value)} />
              </div>
            </details>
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

function RecordActions({
  children,
  onEdit,
  onRemove,
  label,
}: {
  onEdit: () => void;
  onRemove: () => void;
  label: string;
  children?: ReactNode;
}) {
  const { t } = usePreferences();
  return (
    <div className="record-actions">
      {children}
      <button aria-label={t("Edit ") + label} className="mini-icon-button" onClick={onEdit} type="button"><Pencil size={15} /></button>
      <button aria-label={t("Remove ") + label} className="mini-icon-button remove-button" onClick={onRemove} type="button"><X size={16} /></button>
    </div>
  );
}

function ExperienceCard({
  item,
  onEdit,
  onReview,
  onToggle,
  onRemove,
}: {
  item: Experience;
  onEdit: () => void;
  onReview: () => void;
  onToggle: () => void;
  onRemove: () => void;
}) {
  const { t, locale } = usePreferences();
  const [expanded, setExpanded] = useState(false);
  return (
    <article className={"record-card experience-card" + (item.showOnCv === false ? " experience-excluded" : "")}>
      <div className="record-symbol experience-symbol"><BriefcaseBusiness size={18} /></div>
      <div className="record-main">
        <div className="record-card-top">
          <div>
            <h3 dir="auto">{item.role || t("Untitled role")}</h3>
            <div className="record-subtitle" dir="auto">{[item.company, item.location].filter(Boolean).join(" · ") || t("Add a company or location")}</div>
          </div>
          <RecordActions label={item.role || t("experience")} onEdit={onEdit} onRemove={onRemove}>
            <button className="button experience-review-button small-button" onClick={onReview} type="button"><Sparkles size={14} /> {t("Review with AI")}<PointCost action="review_experience" /></button>
          </RecordActions>
        </div>
        <label className="experience-inclusion"><input type="checkbox" checked={item.showOnCv !== false} onChange={onToggle} /><span>{t(item.showOnCv === false ? "Excluded from CV" : "Included in CV")}</span></label>
        {item.showOnCv === false && <p className="field-help">{t("Kept in your profile, excluded from new CVs and AI context. Previously shared copies stay unchanged.")}</p>}
        {(item.startDate || item.endDate || item.current) && <div className="record-date">{humanDate(item.startDate, item.endDate, item.current, locale)}</div>}
        {item.description && <p dir="auto" className={"record-description" + (expanded ? "" : " record-description-compact")}>{item.description}</p>}
        {expanded && <RecordNotes notes={item.notes} />}
        <button className="text-button experience-expand" aria-expanded={expanded} onClick={() => setExpanded(!expanded)} type="button">{t(expanded ? "Show less" : "Show experience details")}{!expanded && !!item.skills?.length && ` · ${item.skills.length} ${t("Skills")}`}</button>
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
        {item.details && <p dir="auto" className="record-description">{item.details}</p>}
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
      <p dir="auto">{notes}</p>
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
  focusOfferTick,
  matchFocusTick,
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
  onPrepareInterview,
  applicationId,
  applicationName,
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
  letterConfirmations,
  onResolveLetterConfirmation,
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
  cvLayout,
  onCvLayoutChange,
  onStructureChange,
  onShowLinkedinQrChange,
  onGenerate,
  onDismissNotice,
  onLetterChange,
  onOutputTabChange,
  onPrint,
  onWordCheck,
  quickExportController,
  quickWordTick,
  onShare,
}: {
  focusOfferTick: number;
  matchFocusTick: number;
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
  onAnalyzeMatch: (billing?: { expectedPrice?: number; expectedUserId?: string }) => void;
  onPrepareInterview: () => void;
  applicationId: string;
  applicationName: string;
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
  notices: Array<{
    id: string;
    doc: GeneratedDoc;
    hadExisting: boolean;
    otherDocSucceeded: boolean;
    rawReason: string;
  }>;
  isCvOutdated: boolean;
  isLetterOutdated: boolean;
  letterDraft: string;
  letterConfirmations: string[];
  onResolveLetterConfirmation: (point: string) => void;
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
  cvLayout?: CvLayout;
  onCvLayoutChange: (value: CvLayout | undefined) => void;
  onStructureChange: (value: string) => void;
  onShowLinkedinQrChange: (value: boolean) => void;
  onGenerate: (
    docs: GeneratedDoc[],
    billing?: { expectedPrices?: Partial<Record<GeneratedDoc, number>>; expectedUserId?: string },
  ) => void;
  onDismissNotice: (notice: string) => void;
  onLetterChange: (value: string) => void;
  onOutputTabChange: (value: OutputTab) => void;
  onPrint: (mode: PrintMode) => void;
  onWordCheck: (mode: "cv" | "letter", executeDownload: (headerOptions?: LetterHeaderOptions) => Promise<void>) => void;
  quickExportController?: QuickExportController;
  quickWordTick?: number;
  onShare: () => void;
}) {
  const { t, locale } = usePreferences();
  const pricing = useWalletPricingReady();
  const paidActionBlocked = !pricing.ready;
  const generateWithDisplayedPrice = (docs: GeneratedDoc[]) =>
    onGenerate(docs, {
      expectedPrices: {
        cv: pricing.priceFor("rewrite_cv"),
        letter: pricing.priceFor("generate_letter"),
      },
      expectedUserId: pricing.userId,
    });
  const analyzeWithDisplayedPrice = () =>
    onAnalyzeMatch({
      expectedPrice: pricing.priceFor("analyze_job"),
      expectedUserId: pricing.userId,
    });
  const wordCvPreview = useRef<HTMLDivElement>(null);
  const offerTextareaRef = useRef<HTMLTextAreaElement>(null);
  const latestLetterDraft = useRef(letterDraft);
  useEffect(() => { latestLetterDraft.current = letterDraft; }, [letterDraft]);
  useEffect(() => {
    if (step === "offer" && focusOfferTick > 0) {
      offerTextareaRef.current?.focus();
      offerTextareaRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [step, focusOfferTick]);
  const busy = generating.length > 0;
  const [wordBusy, setWordBusy] = useState(false);
  function triggerWordExport(docOverride?: "cv" | "letter") {
    if (wordBusy || busy) return;
    const targetDoc = docOverride ?? outputTab;
    onWordCheck(targetDoc, async (headerOptions?: LetterHeaderOptions) => {
      setWordBusy(true);
      try {
        const content = targetDoc === "cv"
          ? wordCvPreview.current?.querySelector<HTMLElement>(".resume-paper") ?? null
          : buildLetterWordBlocks(latestLetterDraft.current, profile, headerOptions);
        if (!content) throw new Error("NO_PREVIEW");
        const { documentBlocks, makeWordDocument } = await import("@/lib/word-export");
        const blob = await makeWordDocument(Array.isArray(content) ? content : documentBlocks(content), documentLanguage ?? locale);
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        const rawName = buildExportFileBase({
          mode: targetDoc === "cv" ? "cv" : "letter",
          ownerName: profile.name,
          company,
          applicationName,
          applicationId,
          role: tailoredCv?.title || jobTitle || profile.title || "",
          locale,
          forDownload: true,
        });
        link.href = url;
        link.download = rawName + ".docx";
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      } finally {
        setWordBusy(false);
      }
    });
  }
  useEffect(() => {
    if (!quickExportController || !quickWordTick) return;
    const ready = quickExportController.consumeWordWhenReady({
      step,
      applicationId,
      outputTab,
      wordBusy,
      busy,
    });
    if (!ready) return;
    triggerWordExport(ready.doc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickExportController, quickWordTick, step, applicationId, outputTab, wordBusy, busy]);
  const selectedDocs: GeneratedDoc[] = [...(includeCv ? ["cv" as const] : []), ...(includeLetter ? ["letter" as const] : [])];
  const allSelectedGenerated = selectedDocs.length > 0 && selectedDocs.every((doc) => (doc === "cv" ? Boolean(tailoredCv) : generated));
  const hasJobTarget = Boolean(jobTitle.trim() || company.trim() || jobOffer.trim());
  const formattedNotices = notices.map((notice) => ({
    id: notice.id,
    info: formatGenerationFailureNotice({
      doc: notice.doc,
      hadExisting: notice.hadExisting,
      otherDocSucceeded: notice.otherDocSucceeded,
      rawReason: t(notice.rawReason),
      locale,
    }),
  }));
  const cvReady =
    Boolean(profile.name || profile.title) ||
    workspace.experiences.length > 0 ||
    workspace.education.length > 0 ||
    Boolean(workspace.importedText);
  const letterReady = Boolean(profile.name || profile.summary || workspace.experiences.length);
  const letterLimit = getLetterLengthStatus(letterDraft.length);
  const profileReady =
    workspace.experiences.length + workspace.education.length + workspace.skills.length + workspace.credentials.length > 0 ||
    Boolean(profile.summary);
  const canAnalyze = canAnalyzeJobOffer(jobOffer, profileReady, analyzingMatch);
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
      : jobOffer.trim().length < 30
        ? t("Paste the full job description (at least 30 characters, e.g. role, missions, and required skills) before running a paid analysis.")
        : t("Add experience, education, or skills to your profile first.");
  // Once the offer is analyzed, continuing becomes the main action.
  const analyzed = Boolean(jobMatch) && !isMatchOutdated;

  return (
    <div className="view-stack studio">
      <p className="visually-hidden" role="status" aria-atomic="true">{formattedNotices.map(({ info }) => `${info.headline} ${info.detail}`).join(" ")}</p>
      {voiceVision && <VoiceExperienceDialog open settings={voice} profileSkills={[]} onClose={() => setVoiceVision(null)} recoveryOwner={recoveryOwner} recoveryTarget={{ application: recoveryApplication, field: voiceVision }} textEntry={{
        title: voiceVision === "cv" ? "AI instructions for the CV (optional)" : "AI instructions for the letter (optional)",
        maxLength: remainingVision,
        onApply: text => {
          const combined = visionText + (visionText ? "\n\n" : "") + text;
          if (combined.length > 3000) return;
          if (voiceVision === "cv") onCvInstructionsChange(combined); else onLetterInstructionsChange(combined);
        },
      }} />}
      {step === "offer" && (
        <>
          <section className="panel studio-step">
            <FormField label={t("Job offer")}>
              <textarea
                ref={offerTextareaRef}
                dir="auto"
                maxLength={30000}
                onChange={(event) => onJobOfferChange(event.target.value)}
                placeholder={t("Paste the job description here. AI compares it with your profile and uses it to tailor your documents.")}
                rows={7}
                value={jobOffer}
              />
              <div className="offer-textarea-footer">
                <span className="field-counter">{jobOffer.length.toLocaleString(locale)} {t("characters")}</span>
              </div>
            </FormField>
            <div className="studio-actions">
              {analyzed ? (
                <>
                  <button className={"button " + (jobMatch?.verdict !== "not_recommended" ? "button-primary" : "button-outline")} onClick={() => onStepChange("documents")} type="button">
                    {t("Adapt my documents to this offer")} <ArrowRight size={16} />
                  </button>
                  {jobMatch?.verdict !== "not_recommended" && (
                    <button className="button button-outline" disabled={paidActionBlocked || !pricing.isActionReady("prepare_interview")} onClick={onPrepareInterview} type="button">
                      <Sparkles size={16} />
                      {t("Prepare for interview")}
                      <PointCost action="prepare_interview" />
                    </button>
                  )}
                  <button className={"button " + (isMatchOutdated ? "button-outline" : "button-quiet")} disabled={!canAnalyze || paidActionBlocked || !pricing.isActionReady("analyze_job")} onClick={analyzeWithDisplayedPrice} type="button">
                    {analyzingMatch ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}
                    {analyzingMatch ? t("Analyzing with AI…") : t("Analyze again")}
                    <PointCost action="analyze_job" pending={analyzingMatch} />
                  </button>
                </>
              ) : (
                <>
                  <button className="button button-primary" disabled={!canAnalyze || paidActionBlocked || !pricing.isActionReady("analyze_job")} onClick={analyzeWithDisplayedPrice} type="button">
                    {analyzingMatch ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}
                    {analyzingMatch ? t("Analyzing with AI…") : t("Analyze the offer")}
                    <PointCost action="analyze_job" pending={analyzingMatch} />
                  </button>
                  <button className="button button-quiet" onClick={() => onStepChange("documents")} type="button">
                    {t("Continue to documents")} <ArrowRight size={16} />
                  </button>
                </>
              )}
            </div>
            {analyzeHint && <p className="studio-hint">{analyzeHint}</p>}
            {jobMatchError && <p className="match-error" role="alert">{t(jobMatchError)}</p>}
            <SharedLinkImport key={recoveryApplication.id} kind="job" disabled={analyzingMatch} onApply={value => { onJobTitleChange(value.title); onCompanyChange(value.company); onJobOfferChange(value.text); }} />
            <div className="form-grid studio-job-grid">
              <FormField label={t("Job title")}>
                <input dir="auto" onChange={(event) => onJobTitleChange(event.target.value)} placeholder={t("e.g. Customer success manager")} value={jobTitle} />
              </FormField>
              <FormField label={t("Company")}>
                <input dir="auto" onChange={(event) => onCompanyChange(event.target.value)} placeholder={t("Organization name")} value={company} />
              </FormField>
            </div>
          </section>
          {jobMatch && (
            <JobMatchReport
              focusTick={matchFocusTick}
              report={jobMatch}
              analyzing={analyzingMatch}
              error=""
              outdated={isMatchOutdated}
              canAnalyze={false}
              hasOffer
              onAnalyze={() => { }}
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
                <div className="studio-vision-entry"><FormField label={t("AI instructions for the CV (optional)")}>
                  <textarea
                    maxLength={3000}
                    onChange={(event) => onCvInstructionsChange(event.target.value)}
                    placeholder={t("e.g. Emphasize my cloud projects, keep it to one page, leave out my first internship…")}
                    rows={3}
                    value={cvInstructions}
                  />
                </FormField><button className="button button-outline small-button" type="button" disabled={busy} onClick={() => setVoiceVision("cv")}><Mic size={16} />{t("Dictate or import audio")}</button></div>
              ) : (
                <button className="text-button studio-vision-link" onClick={() => setCvVisionOpen(true)} type="button">+ {t("Add AI instructions")}</button>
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
                <div className="studio-vision-entry"><FormField label={t("AI instructions for the letter (optional)")}>
                  <textarea
                    maxLength={3000}
                    onChange={(event) => onLetterInstructionsChange(event.target.value)}
                    placeholder={t("e.g. Formal tone, mention my move to Lyon, under 250 words…")}
                    rows={3}
                    value={letterInstructions}
                  />
                </FormField><button className="button button-outline small-button" type="button" disabled={busy} onClick={() => setVoiceVision("letter")}><Mic size={16} />{t("Dictate or import audio")}</button></div>
              ) : (
                <button className="text-button studio-vision-link" onClick={() => setLetterVisionOpen(true)} type="button">+ {t("Add AI instructions")}</button>
              ))}
              {generated && <small className="studio-doc-done"><Check size={13} /> {t("Already generated")}</small>}
            </div>
          </div>
          {selectedDocs.length > 0 && <div className="studio-preparation-options">
            {/* The documents' own language: the interface can stay in French for an English letter. */}
            <label className="form-field"><span>{t("Document language")}</span><DocumentLanguageSelect value={documentLanguage} onChange={onDocumentLanguageChange} /><small className="field-help">{t(documentLanguage === locale ? "Same as the interface." : "Different from the interface, which stays unchanged.")}</small></label>
            {includeCv && <CvTemplateSelect value={cvLayout} onChange={onCvLayoutChange} />}
            {includeCv && <details className="studio-presentation-options"><summary>{t("Document presentation")}</summary><div className="studio-preparation-options">
              <div className="form-field">
                <span>{t("Theme")}</span>
                <div className="theme-swatch-group" role="radiogroup" aria-label={t("Theme")}>
                  {CV_THEME_OPTIONS.map(({ value, label, color }) => {
                    const activeTheme = cvLayout?.mode === "ats" ? "mono" : theme;
                    const checked = activeTheme === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        disabled={cvLayout?.mode === "ats"}
                        className={"theme-swatch-btn" + (checked ? " is-active" : "")}
                        onClick={() => onThemeChange(value)}
                      >
                        <span className="theme-swatch-dot" style={{ backgroundColor: color }} aria-hidden="true" />
                        <span>{t(label)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <label className="form-field"><span>{t("Structure")}</span><select disabled={cvLayout?.mode === "ats"} value={cvLayout?.mode === "ats" ? "single" : structure} onChange={e => onStructureChange(e.target.value)}><option value="single">{t("Single column")}</option><option value="sidebar">{t("Profile sidebar")}</option></select></label>
              <label className="form-field"><span>{t("Experience order")}</span><select value={cvOrder} onChange={e => onCvOrderChange(e.target.value as "recent" | "relevance")}><option value="recent">{t("Most recent first")}</option><option value="relevance">{t("Most relevant first")}</option></select></label>
            </div><CvLayoutControls showTemplate={false} value={cvLayout} onChange={onCvLayoutChange} /></details>}
          </div>}
          <div className="studio-actions studio-generate-actions">
            {allSelectedGenerated && !busy ? (
              <>
                <button className="button button-primary" onClick={() => onStepChange("review")} type="button">
                  {t("See my documents")} <ArrowRight size={16} />
                </button>
                <button className="button button-outline" disabled={!selectedDocs.length || busy || paidActionBlocked || !pricing.isActionReady(selectedDocs.map(doc => doc === "cv" ? "rewrite_cv" : "generate_letter"))} onClick={() => generateWithDisplayedPrice(selectedDocs)} type="button">
                  <Sparkles size={16} />
                  {t("Regenerate")}
                  <PointCost action={selectedDocs.map(doc => doc === "cv" ? "rewrite_cv" : "generate_letter")} pending={busy} />
                </button>
              </>
            ) : (
              <>
                <button className="button button-primary" disabled={!selectedDocs.length || busy || paidActionBlocked || !pricing.isActionReady(selectedDocs.map(doc => doc === "cv" ? "rewrite_cv" : "generate_letter"))} onClick={() => generateWithDisplayedPrice(selectedDocs)} type="button">
                  {busy ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}
                  {busy ? t("Generating with AI…") : t("Generate")}
                  <PointCost action={selectedDocs.map(doc => doc === "cv" ? "rewrite_cv" : "generate_letter")} pending={busy} />
                </button>
                {hasDocuments && !busy && (
                  <button className="button button-outline" onClick={() => onStepChange("review")} type="button">
                    {t("See my documents")} <ArrowRight size={16} />
                  </button>
                )}
              </>
            )}
            {hasJobTarget && <button className="button button-quiet" onClick={() => onStepChange("offer")} type="button">← {t("Back to the offer")}</button>}
          </div>
        </section>
      )}

      {step === "review" && (
        <section className="panel studio-review">
          {outdatedDocs.length > 0 && (
            <div className="studio-stale" role="status">
              <RotateCcw size={15} />
              <span><strong>{t("To review")}: {outdatedDocs.map(doc => t(doc === "cv" ? "CV" : "Letter")).join(" + ")}. </strong>{t(hasJobTarget ? "Your profile, the offer, your AI instructions or the document language changed since these documents were generated." : "Your profile, your AI instructions or the document language changed since these documents were generated.")}</span>
              <button className="button button-outline small-button" disabled={busy || paidActionBlocked || !pricing.isActionReady(outdatedDocs.map(doc => doc === "cv" ? "rewrite_cv" : "generate_letter"))} onClick={() => generateWithDisplayedPrice(outdatedDocs)} type="button">{t("Regenerate")}<PointCost action={outdatedDocs.map(doc => doc === "cv" ? "rewrite_cv" : "generate_letter")} pending={busy} /></button>
            </div>
          )}
          <div>
            {formattedNotices.map(({ id, info }) => (
              <GenerationNotice key={id} onDismiss={() => onDismissNotice(id)}>
                <strong>{info.headline}</strong> {info.detail}{" "}
                <button
                  className="button button-outline small-button"
                  disabled={busy || paidActionBlocked || !pricing.isActionReady(info.retryAction)}
                  onClick={() => generateWithDisplayedPrice([info.doc])}
                  type="button"
                >
                  {info.retryLabel}
                  <PointCost action={info.retryAction} pending={busy} />
                </button>
              </GenerationNotice>
            ))}

          </div>
          {!tailoredCv && outputTab === "cv" && (
            <div className="studio-preview-banner" role="note">
              <FileText size={15} aria-hidden="true" />
              <span>
                {locale === "fr"
                  ? "Aperçu gratuit basé directement sur votre profil (0 point consommé). Vous pouvez l’exporter tel quel ou générer une version optimisée par l’IA."
                  : "Free preview built directly from your profile (0 points spent). You can export it as-is or generate an AI-tailored version."}
              </span>
              <button className="button button-outline small-button" onClick={() => onStepChange("documents")} type="button">
                <Sparkles size={14} aria-hidden="true" />
                {locale === "fr" ? "Personnaliser avec l’IA" : "Tailor with AI"}
              </button>
            </div>
          )}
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
                <ResponsiveTools className="studio-secondary" label={t("Edit and appearance")}><div className="studio-secondary-actions">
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
                        <Select disabled={outputTab === "cv" && cvLayout?.mode === "ats"} value={outputTab === "cv" && cvLayout?.mode === "ats" ? "mono" : theme} onValueChange={onThemeChange}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {CV_THEME_OPTIONS.map(({ value, label, color }) => (
                              <SelectItem key={value} value={value}>
                                <span className="theme-swatch-label">
                                  <span className="theme-swatch-dot" style={{ backgroundColor: color }} aria-hidden="true" />
                                  {t(label)}
                                </span>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </label>
                      <label className="select-field">
                        <span>{t("Structure")}</span>
                        <Select disabled={cvLayout?.mode === "ats"} value={cvLayout?.mode === "ats" ? "single" : structure} onValueChange={onStructureChange}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="single">{t("Single column")}</SelectItem>
                            <SelectItem value="sidebar">{t("Profile sidebar")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </label>
                      {outputTab === "cv" && <CvLayoutControls value={cvLayout} onChange={onCvLayoutChange} />}
                      <label className="check-row imported-text-check">
                        <input
                          checked={cvLayout?.mode !== "ats" && showLinkedinQr && Boolean(linkedinHref(profile.linkedin))}
                          disabled={cvLayout?.mode === "ats" || !linkedinHref(profile.linkedin)}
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
                    hasJobTarget && cvReady && !isCvOutdated && (
                      <button className="button button-outline small-button" disabled={busy || paidActionBlocked || !pricing.isActionReady("rewrite_cv")} onClick={() => generateWithDisplayedPrice(["cv"])} type="button">
                        {generating.includes("cv") ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />}
                        {generating.includes("cv") ? t("Tailoring with AI…") : tailoredCv ? t("Regenerate") : t("Tailor with AI")}
                        <PointCost action="rewrite_cv" pending={generating.includes("cv")} />
                      </button>
                    )
                  ) : !isLetterOutdated && (
                    <button className="button button-outline small-button" disabled={busy || !letterReady || paidActionBlocked || !pricing.isActionReady("generate_letter")} onClick={() => generateWithDisplayedPrice(["letter"])} type="button">
                      {generating.includes("letter") ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />}
                      {generating.includes("letter") ? t("Writing with AI…") : generated ? t("Regenerate") : t("Write with AI")}
                      <PointCost action="generate_letter" pending={generating.includes("letter")} />
                    </button>
                  )}
                  <button className="button button-outline small-button" disabled={busy || (!cvReady && !letterExportable)} onClick={onShare} type="button"><LinkIcon size={15} /> {t("Share documents")}</button>
                </div></ResponsiveTools>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="button button-primary studio-export-trigger" disabled={busy || wordBusy} type="button">
                      {wordBusy ? <LoaderCircle size={15} className="spin" /> : <ArrowDownToLine size={15} />}
                      {locale === "fr" ? "Exporter" : "Export"}
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem disabled={!cvReady} onSelect={() => onPrint("cv")}>
                      <FileText size={15} /> PDF — {t("CV")}{!cvReady ? (locale === "fr" ? " (profil vide)" : " (empty profile)") : ""}
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={!letterExportable} onSelect={() => onPrint("letter")}>
                      <Mail size={15} /> PDF — {t("Letter")}{!letterExportable ? (locale === "fr" ? " (non générée)" : " (not generated)") : ""}
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={!cvReady || !letterExportable} onSelect={() => onPrint("both")}>
                      <Printer size={15} /> PDF — {t("CV and letter")}{(!cvReady || !letterExportable) ? (locale === "fr" ? " (incomplet)" : " (incomplete)") : ""}
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={wordBusy || (outputTab === "cv" ? !cvReady : !letterExportable)} onSelect={() => triggerWordExport()}>
                      <FileText size={15} /> {locale === "fr" ? `Word (.docx) — ${outputTab === "cv" ? "CV actif" : "Lettre active"}` : `Word (.docx) — ${outputTab === "cv" ? "Active CV" : "Active letter"}`}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
            <TabsContent value="cv" className="document-preview-wrap">
              <div className="cv-skill-guide"><span><strong>{(tailoredCv?.skills ?? workspace.skills).length} {t("Skills shown on this CV")}</strong><small>{t("Keep the skills that matter for this document. Your profile stays unchanged.")}</small></span><button className="button button-outline small-button" disabled={busy} type="button" onClick={() => { if (!tailoredCv) onTailoredCvChange({ title: profile.title, summary: profile.summary, experiences: workspace.experiences.map(({ id, description }) => ({ id, description })), skills: workspace.skills.map(skill => skill.name), experienceOrder: cvOrder }); setEditorOpen(true); }}>{t("Refine this CV's skills")}</button></div>
              <AiConfirmationNotice points={tailoredCv?.confirmations} />
              {tailoredCv && (
                <div className="studio-order">
                  <ExperienceOrderChoice
                    value={tailoredCv.experienceOrder ?? "relevance"}
                    onChange={(experienceOrder) => onTailoredCvChange({ ...tailoredCv, experienceOrder })}
                  />
                </div>
              )}
              <div className="document-preview-scroll" data-cv-review="true" tabIndex={-1} ref={wordCvPreview}>
                <ResumeDocument cvLayout={cvLayout} showGuidance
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
                <CvPageGuides containerRef={wordCvPreview} label={t("End of page")} />
                {!cvReady && <div className="preview-empty-note">{t("Add your profile details or import a CV to fill this preview.")}</div>}
              </div>
            </TabsContent>
            <TabsContent value="letter" className="document-preview-wrap">
              <AiConfirmationNotice
                compact
                points={Array.from(new Set([...letterConfirmations, ...confirmationMarkers(letterDraft)]))}
                onResolve={(point) => {
                  if (letterConfirmations.includes(point)) onResolveLetterConfirmation(point);
                }}
                jumpLabel={locale === "fr" ? "Aller au texte de la lettre" : "Jump to letter text"}
                onJumpToEditor={generated ? () => {
                  const editor = document.querySelector<HTMLTextAreaElement>('[data-letter-editor="true"]');
                  if (editor) {
                    editor.scrollIntoView({ behavior: "smooth", block: "start" });
                    editor.focus({ preventScroll: true });
                  }
                } : undefined}
              />
              {generated ? (
                <div className="letter-editor">
                  <div className="letter-editor-help">
                    <span><Pencil size={14} /> {t("Edit the draft before printing.")}</span>
                    {(letterConfirmations.length > 0 || confirmationMarkers(letterDraft).length > 0) && (
                      <button
                        type="button"
                        className="text-button ai-confirmation-jump"
                        onClick={() => {
                          const notice = document.querySelector<HTMLElement>('[data-confirmation-notice="true"]');
                          if (notice) {
                            notice.scrollIntoView({ behavior: "smooth", block: "start" });
                            notice.focus({ preventScroll: true });
                          }
                        }}
                      >
                        {locale === "fr" ? "Retour aux questions" : "Back to questions"}
                      </button>
                    )}
                  </div>
                  <textarea
                    data-letter-editor="true"
                    dir="auto"
                    aria-label={t("Edit motivation letter")}
                    aria-invalid={letterLimit.status === "over" || undefined}
                    className={letterLimit.status === "over" ? "is-over-limit" : undefined}
                    lang={documentLanguage}
                    onChange={(event) => onLetterChange(event.target.value)}
                    value={letterDraft}
                  />
                  <div className={"letter-editor-footer is-" + letterLimit.status}>
                    <span className="letter-char-count">
                      {letterLimit.length.toLocaleString(locale)} / {letterLimit.max.toLocaleString(locale)}{" "}
                      {locale === "fr" ? "caractères" : "characters"}
                    </span>
                    {letterLimit.status === "warning" && (
                      <span className="letter-char-hint">
                        {locale === "fr"
                          ? `Plus que ${letterLimit.remaining.toLocaleString(locale)} caractère${letterLimit.remaining > 1 ? "s" : ""} avant la limite.`
                          : `${letterLimit.remaining.toLocaleString(locale)} character${letterLimit.remaining > 1 ? "s" : ""} remaining before the limit.`}
                      </span>
                    )}
                  </div>
                  {letterLimit.status === "over" && (
                    <p className="letter-limit-alert" role="alert">
                      {locale === "fr"
                        ? `Votre lettre dépasse la limite de 30 000 caractères. Supprimez ${letterLimit.excess.toLocaleString("fr-FR")} caractère${letterLimit.excess > 1 ? "s" : ""} pour réactiver l’enregistrement automatique.`
                        : `Your letter exceeds the 30,000-character limit. Remove ${letterLimit.excess.toLocaleString("en-GB")} character${letterLimit.excess > 1 ? "s" : ""} to re-enable autosave.`}
                    </p>
                  )}
                </div>
              ) : (
                <div className="letter-empty">
                  <div className="letter-empty-icon"><Mail size={21} /></div>
                  <h3>{t("Your motivation letter")}</h3>
                  <p>{t("Generate a draft using your profile, job title, company, and the job offer.")}</p>
                  <button className="button button-primary" disabled={busy || !letterReady || paidActionBlocked || !pricing.isActionReady("generate_letter")} onClick={() => generateWithDisplayedPrice(["letter"])} type="button">
                    {generating.includes("letter") ? <LoaderCircle size={16} className="spin" /> : <Sparkles size={16} />}
                    {generating.includes("letter") ? t("Writing with AI…") : t("Write with AI")}
                    <PointCost action="generate_letter" pending={generating.includes("letter")} />
                  </button>
                  {pricing.error && (
                    <button className="text-button" onClick={() => void pricing.refresh()} type="button">
                      {locale === "fr" ? "Recharger le tarif" : "Reload pricing"}
                    </button>
                  )}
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
            <button className="button button-quiet" onClick={() => { if (!window.confirm(t("Replace this edited CV with the general CV? Your current wording and selection will be removed from this document."))) return; onTailoredCvChange(null); setEditorOpen(false); }} type="button">{t("Use general CV")}</button>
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
  onInterview,
  trackingBusy,
  entries,
  applications,
  experiences,
  onOpenApplication,
  onDeleteApplication,
  onDelete,
  onCreate,
  namingIds,
  onRename,
  onNameWithAI,
}: {
  initialAnalyzedOnly?: boolean;
  entries: HistorySummary[];
  trackers: Record<string, Tracker>;
  onInterview: (id: string) => void;
  onTrack: (id: string) => void;
  trackingBusy: boolean;
  applications: ApplicationSummary[];
  experiences: Experience[];
  onDeleteApplication: (id: string) => Promise<void>;
  onOpenApplication: (applicationId: string) => void;
  onDelete: (id: string) => void;
  onCreate: () => void;
  /** Applications currently being named by AI. */
  namingIds: string[];
  onRename: (applicationId: string, name: string) => Promise<{ ok: boolean; error?: string }>;
  onNameWithAI: (applicationId: string) => Promise<void>;
}) {
  const { t, locale } = usePreferences();
  // Optional filters: show only offers that have all the selected results.
  const [required, setRequired] = useState<HistoryKind[]>(initialAnalyzedOnly ? ["match_report"] : []);
  const [query, setQuery] = useState("");
  // Inline rename of one line.
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);
  const [renameSaving, setRenameSaving] = useState(false);
  const [renameError, setRenameError] = useState("");
  async function saveName() {
    if (!editing || renameSaving) return;
    setRenameSaving(true); setRenameError("");
    try {
      const result = await onRename(editing.id, editing.value);
      if (result.ok) setEditing(null);
      else setRenameError(result.error ?? (locale === "fr" ? "Enregistrement impossible. Réessayez." : "Could not save. Please retry."));
    } catch { setRenameError(locale === "fr" ? "Enregistrement impossible. Votre saisie est conservée." : "Could not save. Your input is kept."); }
    finally { setRenameSaving(false); }
  }
  const [selected, setSelected] = useState<{ entry: HistoryEntry; versions: HistorySummary[] } | null>(null);
  const [loadingId, setLoadingId] = useState("");
  const [loadError, setLoadError] = useState<{
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);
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
    setLoadError(null);
    const res = await loadHistoryEntryResult(id).catch(() => ({ ok: false as const, reason: "network" as const }));
    setLoadingId("");
    if (res.ok) {
      setSelected({ entry: res.data, versions });
      return;
    }
    if (res.reason === "session") {
      setLoadError({
        message:
          locale === "fr"
            ? "Votre session a expiré. Rechargez la page pour ouvrir cette analyse (vos données sont conservées)."
            : "Your session expired. Refresh the page to open this analysis (your data is safe).",
        actionLabel: locale === "fr" ? "Recharger la page" : "Refresh page",
        onAction: () => window.location.reload(),
      });
    } else if (res.reason === "not_found") {
      setLoadError({
        message:
          locale === "fr"
            ? "Cette entrée de l’historique n’est plus disponible."
            : "This history entry is no longer available.",
      });
    } else {
      setLoadError({
        message:
          locale === "fr"
            ? "Connexion interrompue : impossible d’ouvrir cette entrée pour le moment."
            : "Connection interrupted: this history entry could not be opened right now.",
        actionLabel: locale === "fr" ? "Réessayer" : "Retry",
        onAction: () => void open(id, versions),
      });
    }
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
      <div><button className="button button-primary" type="button" onClick={onCreate}>{t("Analyze an offer")}</button></div>
      <section className="panel history-panel">
        <div className="history-filters">
          <label className="history-search">
            <span className="visually-hidden">{t("Search")}</span>
            <input dir="auto" onChange={(event) => setQuery(event.target.value)} placeholder={t("Search a job title or company")} type="search" value={query} />
          </label>
          <details className="filters-collapsible">
            <summary>
              <span>{locale === "fr" ? "Filtres" : "Filters"}</span>
              {(statusFilter !== "all" || required.length > 0) && (
                <small className="filters-active-pill">{(statusFilter !== "all" ? 1 : 0) + required.length}</small>
              )}
            </summary>
            <div className="history-filters-body">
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
            </div>
          </details>
        </div>
        {loadError && (
          <div className="inline-error" role="alert" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
            <span>{loadError.message}</span>
            {loadError.onAction && loadError.actionLabel && (
              <button type="button" className="button button-outline small-button" onClick={loadError.onAction}>
                {loadError.actionLabel}
              </button>
            )}
          </div>
        )}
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
                        disabled={renameSaving}
                        autoFocus
                        maxLength={MAX_APPLICATION_NAME}
                        onChange={(event) => setEditing({ id: item.applicationId, value: event.target.value })}
                        onKeyDown={(event) => { if (event.key === "Escape" && !renameSaving) setEditing(null); }}
                        placeholder={applicationLabel({ name: "", jobTitle: item.jobTitle, company: item.company }) || t("Untitled application")}
                        value={editing.value}
                      />
                      <span className="history-rename-actions">
                        <button disabled={renameSaving} className="button button-primary small-button" type="submit"><Check size={14} /> {t("Save")}</button>
                        <button disabled={renameSaving} className="button button-quiet small-button" onClick={() => setEditing(null)} type="button">{t("Cancel")}</button>
                      </span>
                      {renameError && <p role="alert" className="inline-error">{renameError}</p>}
                    </form>
                  ) : (
                    <div className="history-offer history-offer-head">
                      <div>
                        <span className="history-title">
                          <strong dir="auto">{applicationLabel(item) || t("Untitled application")}</strong>
                          <span className={"history-status-pill status-" + (trackers[item.applicationId]?.status ?? "preparing")}>
                            {t(STATUS_LABELS[trackers[item.applicationId]?.status ?? "preparing"])}
                          </span>
                        </span>
                        <span className="history-meta">
                          {[
                            // Without a name the title already shows the job and company.
                            item.name.trim() ? [item.jobTitle, item.company].filter(Boolean).join(" · ") : "",
                            item.lastActivity ? formatDateTime(item.lastActivity, locale) : t("In progress"),
                          ].filter(Boolean).join(" · ")}
                        </span>
                      </div>
                      <button className="button button-primary small-button history-open-primary" onClick={() => onOpenApplication(item.applicationId)} type="button">
                        {t("Open")} <ArrowRight size={14} />
                      </button>
                    </div>
                  )}
                  {report?.verdict && <VerdictBadge verdict={report.verdict} />}
                  <ApplicationNextAction tracker={trackers[item.applicationId]} hasDocuments={Boolean(applications.find(app => app.id === item.applicationId)?.hasDocuments)} verdict={report?.verdict ?? undefined} busy={trackingBusy} onDocuments={() => onOpenApplication(item.applicationId)} onTracker={() => onTrack(item.applicationId)} onInterview={() => onInterview(item.applicationId)} />
                  <div className="history-actions">
                    {(Object.keys(item.byKind) as HistoryKind[]).map((kind) => resultButton(kind, item.byKind[kind]))}
                    <button
                      className="button button-outline small-button"
                      disabled={trackingBusy}
                      onClick={() => onTrack(item.applicationId)}
                      type="button"
                    >
                      {locale === "fr" ? "Mettre à jour le suivi" : "Update follow-up"}
                    </button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className="button button-quiet small-button history-more-btn"
                          aria-label={locale === "fr" ? "Plus d’actions" : "More actions"}
                          disabled={trackingBusy}
                        >
                          <MoreHorizontal size={16} aria-hidden="true" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          disabled={renameSaving}
                          onSelect={() => {
                            setRenameError("");
                            setEditing({ id: item.applicationId, value: item.name });
                          }}
                        >
                          <Pencil size={14} aria-hidden="true" /> {t("Rename")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={namingIds.includes(item.applicationId)}
                          onSelect={() => void onNameWithAI(item.applicationId)}
                        >
                          <Sparkles size={14} aria-hidden="true" /> {t("Name with AI")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={trackingBusy}
                          onSelect={() => onInterview(item.applicationId)}
                        >
                          <BriefcaseBusiness size={14} aria-hidden="true" /> {t("Prepare for interview")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="menu-item-danger"
                          disabled={trackingBusy || namingIds.includes(item.applicationId)}
                          onSelect={() => void onDeleteApplication(item.applicationId)}
                        >
                          <Trash2 size={14} aria-hidden="true" /> {t("Delete this application")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            icon={<HistoryIcon size={21} />}
            title={allLines.length ? t("No offer matches these filters") : t("No history yet")}
            detail={
              allLines.length
                ? locale === "fr"
                  ? "Aucune candidature ne correspond à vos filtres actuels. Réinitialisez les filtres pour afficher toute votre liste."
                  : "No applications match your current filters. Clear filters to show your full list."
                : t("Analyze a job offer or generate a CV or letter in Create documents; each offer then appears here with its results.")
            }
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
                    ? <JobMatchReport report={selected.entry.matchReport} analyzing={false} error="" outdated={false} canAnalyze={false} hasOffer onAnalyze={() => { }} readOnly />
                    : <p>{t("This result could not be displayed.")}</p>
                )}
                {selected.entry.kind === "tailored_cv" && (
                  selected.entry.tailoredCv ? (
                    <div className="history-cv">
                      <strong>{selected.entry.tailoredCv.title}</strong>
                      {selected.entry.tailoredCv.summary && <p>{selected.entry.tailoredCv.summary}</p>}
                      {selected.entry.tailoredCv.experiences.map((item) => (
                        <section key={item.id}>
                          <h4>{item.role?.trim() || roles.get(item.id) || t("Experience no longer in your profile")}</h4>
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
  emptyOffer = false,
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
  onSwitchToOffer,
  onSwitchToGeneral,
  documentStatus,
  offerStatus,
  documentsStatus,
}: {
  general: boolean;
  emptyOffer?: boolean;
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
  onSwitchToOffer: () => void;
  onSwitchToGeneral: () => void;
  documentStatus: { kind: "tailored" | "general_ai" | "profile_preview" | "draft"; label: string };
  /** Short result per step, e.g. "72/100" or "CV · Letter"; empty while not done. */
  offerStatus: string;
  documentsStatus: string;
}) {
  const { t, locale } = usePreferences();
  const fr = locale === "fr";
  const isOfferMode = !general || step === "offer";
  const isSaved = applications.some((item) => item.id === currentId);
  const others = applications.filter((item) => item.id !== currentId);
  const label = (item: ApplicationSummary) => {
    const title = applicationLabel(item) || t(hasJobTarget(item) ? "Untitled application" : "Documents without an offer");
    const date = item.updatedAt ? new Date(item.updatedAt).toLocaleDateString(fr ? "fr-FR" : "en-GB") : "";
    return date ? `${title} · ${date}` : title;
  };
  const steps: Array<{ id: StudioStep; label: string; status: string }> = [
    ...(isOfferMode ? [{ id: "offer" as const, label: "Offer", status: offerStatus }] : []),
    { id: "documents", label: "CV and cover letter", status: documentsStatus },
    { id: "review", label: "Review and export", status: "" },
  ];
  return (
    <section className={"panel studio-header" + (step === "review" ? " is-review" : "") + (emptyOffer ? " is-empty-offer" : "")} aria-label={t(isOfferMode ? "Applications" : "My documents")}>
      <div className="studio-mode-bar">
        <div className="studio-mode-switch" role="group" aria-label={fr ? "Type de parcours" : "Document track"}>
          <button
            type="button"
            className={"studio-mode-btn" + (isOfferMode ? " is-active" : "")}
            aria-pressed={isOfferMode}
            disabled={busy}
            onClick={onSwitchToOffer}
          >
            <BriefcaseBusiness size={14} aria-hidden="true" />
            <span>{fr ? "Pour une offre d’emploi" : "For a job offer"}</span>
          </button>
          <button
            type="button"
            className={"studio-mode-btn" + (!isOfferMode ? " is-active" : "")}
            aria-pressed={!isOfferMode}
            disabled={busy}
            onClick={onSwitchToGeneral}
          >
            <FileText size={14} aria-hidden="true" />
            <span>{fr ? "CV général (sans offre)" : "General CV (no offer)"}</span>
          </button>
        </div>
        <span className={"studio-status-pill is-" + documentStatus.kind}>{documentStatus.label}</span>
      </div>
      <div className="studio-header-top">
        <label className="studio-name">
          <span className="visually-hidden">{t(isOfferMode ? "Application name" : "Document name")}</span>
          <input
            maxLength={MAX_APPLICATION_NAME}
            onChange={(event) => onNameChange(event.target.value)}
            placeholder={
              fallbackName ||
              (isOfferMode
                ? fr ? "Nouvelle candidature" : "New application"
                : fr ? "CV général" : "General CV")
            }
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
        <ResponsiveTools className="studio-header-tools" label={t("Dossier actions")}><div className="studio-header-menus">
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
          <button className="button button-danger-outline small-button" disabled={busy || !isSaved} onClick={onDelete} type="button"><X size={15} /> {t(general ? "Delete document" : "Delete this application")}</button>
        </div></ResponsiveTools>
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
        <strong>{account.fullName ? account.fullName.split(/\s+/)[0] : t("My account")}</strong>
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
    not_recommended: "Significant differences to review",
  };
  return (
    <span className={"verdict-badge verdict-" + verdict}>
      {verdict === "apply" ? <Check size={14} /> : verdict === "prepare_then_apply" ? <ArrowRight size={14} /> : <X size={14} />}
      {t(labels[verdict])}
    </span>
  );
}

function JobMatchReport({
  focusTick = 0,
  report,
  analyzing,
  error,
  outdated,
  canAnalyze,
  hasOffer,
  onAnalyze,
  readOnly,
}: {
  focusTick?: number;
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
  const { t, locale } = usePreferences();
  const reportHeaderRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focusTick > 0 && report) {
      reportHeaderRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
      reportHeaderRef.current?.focus({ preventScroll: true });
    }
  }, [focusTick, report]);
  const analyzeButton = readOnly ? null : (
    <button className="button button-primary small-button" disabled={!canAnalyze} onClick={onAnalyze} type="button">
      {analyzing ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />}
      {analyzing ? t("Analyzing with AI…") : report ? t("Analyze again") : t("Analyze my match")}
      <PointCost action="analyze_job" pending={analyzing} />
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

  const requiredGaps = report.gaps.filter((item) => item.importance === "required");
  const unconfirmedChecks = report.checks ?? [];
  const requiredChecks = unconfirmedChecks.filter((item) => item.importance === "required");
  const preferredChecks = unconfirmedChecks.filter((item) => item.importance !== "required");
  const showMandatoryAlert = requiredGaps.length > 0 || requiredChecks.length > 0 || (preferredChecks.length > 0 && report.score >= 50);

  return (
    <article className="match-report" aria-busy={analyzing}>
      <header ref={reportHeaderRef} tabIndex={-1} className="match-report-header">
        <MatchScore score={report.score} large />
        <div className="match-report-heading">
          <VerdictBadge verdict={report.verdict} />
          {report.summary && <p>{report.summary}</p>}
        </div>
      </header>
      <div className="match-summary-strip" aria-label={locale === "fr" ? "Synthèse des critères" : "Criteria summary"}>
        <span className="match-summary-chip is-positive">
          <Check size={13} aria-hidden="true" />
          {locale === "fr"
            ? `${report.strengths.length} point${report.strengths.length > 1 ? "s" : ""} fort${report.strengths.length > 1 ? "s" : ""}`
            : `${report.strengths.length} match${report.strengths.length === 1 ? "" : "es"}`}
        </span>
        <span className={"match-summary-chip" + (requiredGaps.length > 0 || requiredChecks.length > 0 ? " is-warn" : " is-neutral")}>
          {requiredGaps.length > 0
            ? (locale === "fr"
              ? `${requiredGaps.length} prérequis obligatoire${requiredGaps.length > 1 ? "s" : ""} manquant${requiredGaps.length > 1 ? "s" : ""}`
              : `${requiredGaps.length} required gap${requiredGaps.length > 1 ? "s" : ""}`)
            : requiredChecks.length > 0
              ? (locale === "fr"
                ? `${requiredChecks.length} prérequis obligatoire${requiredChecks.length > 1 ? "s" : ""} non documenté${requiredChecks.length > 1 ? "s" : ""}`
                : `${requiredChecks.length} mandatory check${requiredChecks.length > 1 ? "s" : ""} undocumented`)
              : (locale === "fr" ? "Aucun bloquant confirmé" : "No confirmed blocker")}
        </span>
        {preferredChecks.length > 0 && (
          <span className="match-summary-chip is-neutral">
            <CircleHelp size={13} aria-hidden="true" />
            {locale === "fr"
              ? `${preferredChecks.length} compétence${preferredChecks.length > 1 ? "s" : ""} appréciée${preferredChecks.length > 1 ? "s" : ""} à préciser`
              : `${preferredChecks.length} preferred skill${preferredChecks.length > 1 ? "s" : ""} to clarify`}
          </span>
        )}
      </div>
      {showMandatoryAlert && (
        <div className="match-mandatory-alert" role="note">
          {requiredGaps.length > 0 && (
            <div className="match-mandatory-group">
              <strong>
                {locale === "fr"
                  ? `⚠️ ${requiredGaps.length} prérequis obligatoire${requiredGaps.length > 1 ? "s" : ""} manquant${requiredGaps.length > 1 ? "s" : ""} :`
                  : `⚠️ ${requiredGaps.length} missing mandatory requirement${requiredGaps.length > 1 ? "s" : ""}:`}
              </strong>
              <ul>
                {requiredGaps.slice(0, 4).map((item, idx) => <li key={"req-" + idx}>{item.point}</li>)}
              </ul>
            </div>
          )}
          {requiredChecks.length > 0 && (
            <div className="match-mandatory-group">
              <strong>
                {locale === "fr"
                  ? `⚠️ ${requiredChecks.length} condition${requiredChecks.length > 1 ? "s" : ""} obligatoire${requiredChecks.length > 1 ? "s" : ""} non documentée${requiredChecks.length > 1 ? "s" : ""} dans votre profil :`
                  : `⚠️ ${requiredChecks.length} mandatory requirement${requiredChecks.length > 1 ? "s" : ""} not documented in your profile:`}
              </strong>
              <ul>
                {requiredChecks.slice(0, 4).map((item, idx) => (
                  <li key={"req-chk-" + idx}>
                    <strong>{item.point}</strong>
                    {item.sourceQuote ? (
                      <span className="match-offer-deadline">
                        {" "}— {locale === "fr" ? "Exigence de l’offre : " : "Offer requirement: "}
                        <em>« {item.sourceQuote} »</em>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
              <p className="match-app-reminder">
                {locale === "fr"
                  ? "Rappel Career Studio : vérifiez que vous remplissez l’échéance indiquée dans l’offre avant d’envoyer votre candidature."
                  : "Career Studio reminder: verify you meet the deadline stated in the offer before applying."}
              </p>
            </div>
          )}
          {preferredChecks.length > 0 && (
            <div className="match-mandatory-group">
              <strong>
                {locale === "fr"
                  ? `${preferredChecks.length} critère${preferredChecks.length > 1 ? "s" : ""} apprécié${preferredChecks.length > 1 ? "s" : ""} (non obligatoire${preferredChecks.length > 1 ? "s" : ""}) à préciser :`
                  : `${preferredChecks.length} preferred criterion${preferredChecks.length > 1 ? "s" : ""} (optional) to clarify:`}
              </strong>
              <ul>
                {preferredChecks.slice(0, 4).map((item, idx) => (
                  <li key={"pref-chk-" + idx}>
                    {item.point}
                    {item.sourceQuote ? <> — <em>« {item.sourceQuote} »</em></> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <div className="match-meaning"><strong>{t("An assessment, not a hiring probability")}</strong><p>{t("This score compares the information in your profile with this offer. A low score does not prevent you from applying. Missing information may change the assessment.")}</p></div>
      <section className="match-score-explanation"><h4>{t("Why this score?")}</h4><p>{report.scoreExplanation || t("This saved analysis does not include a detailed score explanation. Review the supporting evidence below; a new analysis can provide more detail.")}</p></section>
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
                <li key={index}><strong>{item.point}</strong>{item.evidence && <span><em>{t("Profile evidence")}: </em>{item.evidence}</span>}</li>
              ))}
            </ul>
          ) : <p>{t("No clear match was found in your profile.")}</p>}
        </section>
        <section className="match-list match-gaps">
          <h4><CircleHelp size={15} /> {t("Differences to review")}</h4>
          <p className="field-help">{t("Older analyses may list undocumented information here. Check it before treating it as a missing qualification.")}</p>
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
          ) : (
            <p>
              {report.score < 85 && (report.checks?.length ?? 0) > 0
                ? (locale === "fr"
                  ? "Aucun écart confirmé : ce score reflète uniquement des informations non documentées dans votre profil (voir « Informations à confirmer » ci-dessous)."
                  : "No confirmed gaps: this score only reflects requirements not yet documented in your profile (see “Information to confirm” below).")
                : t("No explicit differences were reported. This does not confirm that every requirement is met.")}
            </p>
          )}
        </section>
      </div>
      <section className="match-checks"><h4><CircleHelp size={16} aria-hidden="true" /> {t("Information to confirm")}</h4>{report.checks?.length ? <ul>{report.checks.map((item, index) => <li key={index}><strong>{item.point}</strong><p>{item.question}</p></li>)}</ul> : <p>{t("No specific questions were saved in this analysis. Check that your relevant skills and experience are documented before deciding.")}</p>}<p className="field-help">{t("Add only information you can confirm to your profile, then analyze again if needed.")}</p></section>
      {report.recommendation && (
        <section className="match-recommendation">
          <h4>{t("Recommendation")}</h4>
          <p>{report.recommendation}</p>
        </section>
      )}
      <footer className="match-report-footer">
        <small>{t("The final decision to apply is yours. This analysis cannot predict a recruiter’s decision.")}</small>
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
            const label = [entry.role?.trim() || base.role || t("Untitled role"), base.company].filter(Boolean).join(" · ");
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
                <FormField label={t("Job title")}>
                  <input maxLength={200} value={entry.role ?? base.role} onChange={event => onChange({ ...value, experiences: value.experiences.map(item => item.id === entry.id ? { ...item, role: event.target.value } : item) })} />
                </FormField>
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
  isAdmin,
  saveStatus,
  importedFileName,
  onExport,
  onClearLocalDevice,
  onClear,
  clearDisabled,
  importsPanel,
}: {
  isAdmin: boolean;
  saveStatus: string;
  importedFileName: string;
  onExport: () => void;
  onClearLocalDevice: () => Promise<LocalClearResult>;
  onClear: () => void;
  clearDisabled: boolean;
  importsPanel: ReactNode;
}) {
  const { t, locale } = usePreferences();
  const [deviceClearState, setDeviceClearState] = useState<LocalClearResult | null>(null);
  const [deviceClearBusy, setDeviceClearBusy] = useState(false);
  const text = (fr: string, en: string) => locale === "fr" ? fr : en;
  async function handleClearLocalDevice(skipConfirm = false) {
    if (deviceClearBusy) return;
    if (
      !skipConfirm &&
      !window.confirm(
        text(
          "Effacer les brouillons locaux et les enregistrements audio interrompus de ce compte sur cet appareil ? Vos données enregistrées sur le serveur restent intactes. Enregistrez d’abord toute modification en cours.",
          "Clear unsaved local drafts and interrupted audio recordings for this account on this device? Your saved account data on the server stays untouched. Save any active edits first.",
        ),
      )
    ) {
      return;
    }
    setDeviceClearBusy(true);
    try {
      const res = await onClearLocalDevice();
      setDeviceClearState(res);
    } catch {
      setDeviceClearState({ draftsCleared: false, voiceCleared: false, ok: false });
    } finally {
      setDeviceClearBusy(false);
    }
  }
  const shortcut = (href: string, title: string, description: string) => (
    <a className="settings-shortcut" href={href}>
      <span><strong>{title}</strong><small>{description}</small></span>
      <ChevronRight size={18} aria-hidden="true" />
    </a>
  );
  return (
    <div className="view-stack settings-page">
      <PageHeading eyebrow={t("WORKSPACE PREFERENCES")} title={t("Settings & privacy")} description={text("Personnalisez votre espace, gérez vos données et retrouvez de l’aide.", "Personalise your workspace, manage your data and find help.")} />
      <div className="settings-columns">
        <div className="settings-column">
          <section className="panel settings-card">
            <h2>{t("Appearance")}</h2>
            <p>{t("Choose your language and the appearance of your workspace.")}</p>
            <PreferenceControls />
          </section>
          {importsPanel}
          <section className="panel settings-card">
            <h2><CircleHelp size={19} aria-hidden="true" /> {text("Aide et utilisation", "Help and usage")}</h2>
            <div className="settings-shortcuts">
              {shortcut("/support", text("Contacter l’assistance", "Contact support"), text("Signaler un problème et retrouver les réponses à vos demandes.", "Report a problem and follow replies to your requests."))}
              {shortcut("/points", text("Points et tarifs", "Points and pricing"), text("Consulter votre solde, les coûts IA et votre historique.", "View your balance, AI costs and usage history."))}
            </div>
            <details className="settings-help"><summary>{text("Avant de lancer une action IA", "Before using AI")}</summary><p>{text("Consultez le coût annoncé avant de continuer. Relisez les suggestions avant de les appliquer ou de partager vos documents. En cas de problème, indiquez à l’assistance l’action concernée et le message d’erreur, sans transmettre de clé API.", "Check the displayed cost before continuing. Review suggestions before applying them or sharing documents. If something goes wrong, tell support which action failed and the error message, without sending an API key.")}</p></details>
          </section>
        </div>
        <div className="settings-column">
          <section className="panel settings-card">
            <h2><Save size={19} aria-hidden="true" /> {text("Données et confidentialité", "Data and privacy")}</h2>
            <p>{t("Career Studio stores your career data in your account. Requested AI features send relevant data to the configured providers. Sharing links give their recipients access to published documents. The imported CV file itself is not kept.")}</p>
            <div className="settings-status"><span className="storage-dot" />{t(saveStatus)}</div>
            {importedFileName && <div className="settings-import-file"><FileText size={15} /> {t("Last CV imported:")}{importedFileName}</div>}
            <div className="settings-actions">
              <button className="button button-primary" onClick={onExport} type="button"><ArrowDownToLine size={16} /> {t("Download my profile (JSON)")}</button>
              <button
                className="button button-outline"
                disabled={deviceClearBusy}
                onClick={() => void handleClearLocalDevice(false)}
                type="button"
              >
                <Trash2 size={16} /> {t("Clear local data on this device")}
              </button>
            </div>
            {deviceClearState?.ok && (
              <p className="field-help" role="status">
                {t("Local drafts and temporary recordings on this device have been cleared. Your saved account data is untouched.")}
              </p>
            )}
            {deviceClearState && !deviceClearState.ok && (
              <div className="inline-error" role="alert">
                <span>
                  {text(
                    `Effacement partiel sur cet appareil : ${!deviceClearState.draftsCleared ? "brouillons locaux non effacés" : "brouillons locaux effacés"} · ${!deviceClearState.voiceCleared ? "enregistrements audio non effacés" : "enregistrements audio effacés"}.`,
                    `Partial clear on this device: ${!deviceClearState.draftsCleared ? "local drafts could not be cleared" : "local drafts cleared"} · ${!deviceClearState.voiceCleared ? "voice recordings could not be cleared" : "voice recordings cleared"}.`,
                  )}
                </span>{" "}
                <button
                  type="button"
                  className="button button-outline small-button"
                  disabled={deviceClearBusy}
                  onClick={() => void handleClearLocalDevice(true)}
                >
                  {t("Retry")}
                </button>
              </div>
            )}
            <div className="settings-shortcuts">
              {shortcut("/privacy/rights", t("My data and rights"), text("Exporter toutes vos données ou demander leur rectification et l’effacement du compte.", "Export all your data or request corrections and account erasure."))}
              {shortcut("/privacy", text("Confidentialité et informations légales", "Privacy and legal information"), text("Cookies, conservation, fournisseurs IA et contact de l’éditeur.", "Cookies, retention, AI providers and operator contact."))}
              {shortcut("/terms", text("Conditions d’utilisation", "Terms of use"), text("Fonctionnement du service et conditions en cours de finalisation.", "How the service works and terms being finalised."))}
            </div>
            <div className="settings-warning">
              <CircleHelp size={16} />
              <span>{t("Your data follows your account on every device. The download is a copy for your own records.")}</span>
            </div>
          </section>
          {isAdmin && <section className="panel settings-card settings-admin">
            <div className="eyebrow">{text("RÉSERVÉ AUX ADMINISTRATEURS", "ADMINISTRATORS ONLY")}</div>
            <h2><Settings size={19} aria-hidden="true" /> {text("Administration", "Administration")}</h2>
            <div className="settings-shortcuts">
              {shortcut("/admin", text("Comptes et points", "Accounts and points"), text("Gérer les accès, ajouter des points et consulter les opérations.", "Manage access, add points and review operations."))}
              {shortcut("/admin/requests", text("Assistance et demandes RGPD", "Support and privacy requests"), text("Répondre, attribuer et suivre les échéances des demandes.", "Reply, assign requests and track deadlines."))}
              {shortcut("/admin/operations", text("Pilotage du service", "Service operations"), text("Tarifs, fournisseurs IA, erreurs et alertes.", "Pricing, AI providers, errors and alerts."))}
            </div>
          </section>}
        </div>
      </div>
      <section className="panel settings-card delete-card">
        <div className="settings-card-icon delete-icon"><X size={19} /></div>
        <div className="eyebrow">{t("RESET")}</div>
        <h2>{t("Clear this workspace")}</h2>
        <p>{t("Permanently delete your career details, imported CV text, applications, calendar and sharing links from your account. Your sign-in stays active.")}</p>
        <p>{t("Saved AI results are also deleted. Your points balance and points history are kept.")}</p>
        <button className="button button-danger-outline" disabled={clearDisabled} onClick={onClear} type="button">{t("Delete all saved data")}</button>
        {clearDisabled && <p role="status">{t("Wait for the current operation to finish before deleting your data.")}</p>}
      </section>
    </div>
  );
}
