import { canonicalJson, type Application } from "./applications.ts";

/**
 * Pure synchronization, autosave-suppression, and conflict-resolution policies
 * for multi-tab application editing and pre-export freshness checks.
 */

export function shouldSkipAutosave(params: {
  currentCanonical: string;
  lastQueuedCanonical: string;
  skipSnapshot: string | null;
  hasActiveConflict: boolean;
}): { skip: boolean; clearSkip: boolean } {
  const { currentCanonical, lastQueuedCanonical, skipSnapshot, hasActiveConflict } = params;
  if (skipSnapshot !== null) {
    if (currentCanonical === skipSnapshot) {
      return { skip: true, clearSkip: true };
    }
    return {
      skip: hasActiveConflict || currentCanonical === lastQueuedCanonical,
      clearSkip: true,
    };
  }
  if (hasActiveConflict || currentCanonical === lastQueuedCanonical) {
    return { skip: true, clearSkip: false };
  }
  return { skip: false, clearSkip: false };
}

export function isSelfWorkspaceMessage(raw: unknown, ownTabId: string): boolean {
  if (!ownTabId) return false;
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return false;
    }
  }
  if (!parsed || typeof parsed !== "object") return false;
  return (parsed as { sourceTabId?: unknown }).sourceTabId === ownTabId;
}

export type RemoteSyncDecision =
  | "clear_conflict"
  | "update_version_only"
  | "auto_reload"
  | "conflict"
  | "refresh_conflict"
  | "ignore";

export function classifyRemoteSync(params: {
  localCanonical: string;
  lastSavedCanonical: string;
  isQueueBusy: boolean;
  hasActiveConflict: boolean;
  activeConflictUpdatedAt?: string;
  remoteCanonical: string;
  remoteUpdatedAt: string;
}): RemoteSyncDecision {
  const {
    localCanonical,
    lastSavedCanonical,
    isQueueBusy,
    hasActiveConflict,
    activeConflictUpdatedAt,
    remoteCanonical,
    remoteUpdatedAt,
  } = params;

  if (remoteCanonical === localCanonical) {
    return hasActiveConflict ? "clear_conflict" : "update_version_only";
  }
  if (hasActiveConflict) {
    return remoteUpdatedAt && remoteUpdatedAt !== activeConflictUpdatedAt ? "refresh_conflict" : "ignore";
  }
  if (!isQueueBusy && localCanonical === lastSavedCanonical) {
    return "auto_reload";
  }
  return "conflict";
}

export type PreExportAction = "block_conflict" | "flush_local_first" | "check_remote_freshness";

export function decidePreExportAction(params: {
  hasActiveConflict: boolean;
  isDirtyOrBusy: boolean;
}): PreExportAction {
  if (params.hasActiveConflict) return "block_conflict";
  if (params.isDirtyOrBusy) return "flush_local_first";
  return "check_remote_freshness";
}

export function shouldOpenExportDialog(params: {
  warningsCount: number;
  localSaveFailed: boolean;
}): boolean {
  return params.warningsCount > 0 || params.localSaveFailed;
}

export type WorkspaceSaveBannerState = {
  topbarState: "saved" | "saving" | "error";
  topbarLabel: string;
  showRestoredBanner: boolean;
  restoredBannerMode: "saving" | "rejected" | "saved" | null;
  showRejectedBanner: boolean;
  rejectedReason: string;
  showRetryableBanner: boolean;
  retryableError: string;
};

export function deriveWorkspaceSaveBannerState(params: {
  hasConflict: boolean;
  rejectedCount: number;
  queueState: "saved" | "saving" | "error";
  queueError: string;
  hasRestoredLocalDraft: boolean;
  openApplicationRejectedReason?: string;
  openApplicationRetryableError?: string;
}): WorkspaceSaveBannerState {
  const topbarState: "saved" | "saving" | "error" =
    params.hasConflict || params.rejectedCount > 0 || params.queueState === "error"
      ? "error"
      : params.queueState === "saving"
        ? "saving"
        : "saved";

  const topbarLabel = params.hasConflict
    ? "Conflict to resolve"
    : topbarState === "saving"
      ? "Saving…"
      : topbarState === "error"
        ? params.queueError || "Your changes could not be saved. Please try again."
        : "All changes saved";

  const openReason = (params.openApplicationRejectedReason ?? "").trim();
  const retryableErr = (params.openApplicationRetryableError ?? "").trim();
  if (params.hasRestoredLocalDraft) {
    const restoredBannerMode: "saving" | "rejected" | "saved" = openReason
      ? "rejected"
      : params.queueState === "saving"
        ? "saving"
        : params.queueState === "error"
          ? "rejected"
          : "saved";
    return {
      topbarState,
      topbarLabel,
      showRestoredBanner: true,
      restoredBannerMode,
      showRejectedBanner: false,
      rejectedReason: openReason || (restoredBannerMode === "rejected" ? retryableErr : ""),
      showRetryableBanner: false,
      retryableError: "",
    };
  }

  return {
    topbarState,
    topbarLabel,
    showRestoredBanner: false,
    restoredBannerMode: null,
    showRejectedBanner: Boolean(openReason),
    rejectedReason: openReason,
    showRetryableBanner: !params.hasConflict && !openReason && Boolean(retryableErr),
    retryableError: !params.hasConflict && !openReason ? retryableErr : "",
  };
}

export type TextDiffSegment = {
  prefix: string;
  changed: string;
  suffix: string;
  hasMoreBefore: boolean;
  hasMoreAfter: boolean;
};

/**
 * Isolates the exact differing span between two strings with compact surrounding context,
 * so even a 1-character change at the end of a long letter is immediately visible.
 */
export function buildTextDiffExcerpts(
  localText: string,
  remoteText: string,
  contextChars = 70,
): {
  changed: boolean;
  firstDiffIndex: number;
  local: TextDiffSegment;
  remote: TextDiffSegment;
} {
  if (localText === remoteText) {
    const empty: TextDiffSegment = { prefix: "", changed: "", suffix: "", hasMoreBefore: false, hasMoreAfter: false };
    return { changed: false, firstDiffIndex: -1, local: empty, remote: empty };
  }
  const minLen = Math.min(localText.length, remoteText.length);
  let p = 0;
  while (p < minLen && localText.charCodeAt(p) === remoteText.charCodeAt(p)) p++;

  let s = 0;
  const maxSuffix = minLen - p;
  while (
    s < maxSuffix &&
    localText.charCodeAt(localText.length - 1 - s) === remoteText.charCodeAt(remoteText.length - 1 - s)
  ) {
    s++;
  }

  const localChanged = localText.slice(p, localText.length - s);
  const remoteChanged = remoteText.slice(p, remoteText.length - s);
  const prefixStart = Math.max(0, p - contextChars);
  const prefix = localText.slice(prefixStart, p);
  const hasMoreBefore = prefixStart > 0;

  const localSuffixStart = localText.length - s;
  const localSuffixEnd = Math.min(localText.length, localSuffixStart + contextChars);
  const suffix = localText.slice(localSuffixStart, localSuffixEnd);
  const hasMoreAfter = localSuffixEnd < localText.length;

  return {
    changed: true,
    firstDiffIndex: p,
    local: { prefix, changed: localChanged, suffix, hasMoreBefore, hasMoreAfter },
    remote: { prefix, changed: remoteChanged, suffix, hasMoreBefore, hasMoreAfter },
  };
}

export type ApplicationConflictDiff = {
  skills: {
    localCount: number;
    remoteCount: number;
    onlyInLocal: string[];
    onlyInRemote: string[];
    orderChanged: boolean;
  };
  cv: {
    presenceChanged: "local_only" | "remote_only" | null;
    titleDiff: { local: string; remote: string } | null;
    summaryDiff: { firstDiffIndex: number; local: TextDiffSegment; remote: TextDiffSegment } | null;
    orderDiff: { local: string; remote: string } | null;
    experienceDiffs: Array<{ id: string; firstDiffIndex: number; local: TextDiffSegment; remote: TextDiffSegment }>;
    presentationChanged: boolean;
  };
  letter: {
    changed: boolean;
    localLength: number;
    remoteLength: number;
    firstDiffIndex: number;
    localExcerpt: TextDiffSegment | null;
    remoteExcerpt: TextDiffSegment | null;
  };
  otherFields: Array<
    "name" | "jobTitle" | "company" | "jobOffer" | "cvInstructions" | "letterInstructions" | "includeCv" | "includeLetter"
  >;
};

export function summarizeApplicationConflictDiff(local: Application, remote: Application): ApplicationConflictDiff {
  const localSkills = local.tailoredCv?.skills ?? [];
  const remoteSkills = remote.tailoredCv?.skills ?? [];
  const norm = (value: string) => value.trim().toLowerCase();
  const localSkillSet = new Set(localSkills.map(norm));
  const remoteSkillSet = new Set(remoteSkills.map(norm));
  const onlyInLocal = localSkills.filter((skill) => !remoteSkillSet.has(norm(skill)));
  const onlyInRemote = remoteSkills.filter((skill) => !localSkillSet.has(norm(skill)));
  const orderChanged =
    onlyInLocal.length === 0 &&
    onlyInRemote.length === 0 &&
    JSON.stringify(localSkills) !== JSON.stringify(remoteSkills);

  const presenceChanged: "local_only" | "remote_only" | null =
    local.tailoredCv && !remote.tailoredCv
      ? "local_only"
      : !local.tailoredCv && remote.tailoredCv
        ? "remote_only"
        : null;

  let titleDiff: { local: string; remote: string } | null = null;
  let summaryDiff: { firstDiffIndex: number; local: TextDiffSegment; remote: TextDiffSegment } | null = null;
  let orderDiff: { local: string; remote: string } | null = null;
  const experienceDiffs: Array<{ id: string; firstDiffIndex: number; local: TextDiffSegment; remote: TextDiffSegment }> = [];

  if (local.tailoredCv && remote.tailoredCv) {
    if (local.tailoredCv.title !== remote.tailoredCv.title) {
      titleDiff = { local: local.tailoredCv.title, remote: remote.tailoredCv.title };
    }
    if (local.tailoredCv.summary !== remote.tailoredCv.summary) {
      const diff = buildTextDiffExcerpts(local.tailoredCv.summary, remote.tailoredCv.summary, 60);
      summaryDiff = { firstDiffIndex: diff.firstDiffIndex, local: diff.local, remote: diff.remote };
    }
    const localOrder = local.tailoredCv.experienceOrder ?? "recent";
    const remoteOrder = remote.tailoredCv.experienceOrder ?? "recent";
    if (localOrder !== remoteOrder) {
      orderDiff = { local: localOrder, remote: remoteOrder };
    }
    const localExpMap = new Map(local.tailoredCv.experiences.map((item) => [item.id, item.description]));
    const remoteExpMap = new Map(remote.tailoredCv.experiences.map((item) => [item.id, item.description]));
    const expIds = Array.from(new Set([...localExpMap.keys(), ...remoteExpMap.keys()]));
    for (const id of expIds) {
      const localDesc = localExpMap.get(id) ?? "";
      const remoteDesc = remoteExpMap.get(id) ?? "";
      if (localDesc !== remoteDesc) {
        const diff = buildTextDiffExcerpts(localDesc, remoteDesc, 60);
        experienceDiffs.push({ id, firstDiffIndex: diff.firstDiffIndex, local: diff.local, remote: diff.remote });
      }
    }
  }

  const presentationOf = (app: Application) =>
    canonicalJson({
      cvTheme: app.cvTheme,
      cvStructure: app.cvStructure,
      cvLayout: app.cvLayout,
      showLinkedinQr: app.showLinkedinQr,
      documentLanguage: app.documentLanguage,
      includeImportedText: app.includeImportedText,
    });
  const presentationChanged = presentationOf(local) !== presentationOf(remote);

  const letterDiff = buildTextDiffExcerpts(local.letterText, remote.letterText, 80);

  const otherFields: ApplicationConflictDiff["otherFields"] = [];
  if (local.name !== remote.name) otherFields.push("name");
  if (local.jobTitle !== remote.jobTitle) otherFields.push("jobTitle");
  if (local.company !== remote.company) otherFields.push("company");
  if (local.jobOffer !== remote.jobOffer) otherFields.push("jobOffer");
  if (local.cvInstructions !== remote.cvInstructions) otherFields.push("cvInstructions");
  if (local.letterInstructions !== remote.letterInstructions) otherFields.push("letterInstructions");
  if (local.includeCv !== remote.includeCv) otherFields.push("includeCv");
  if (local.includeLetter !== remote.includeLetter) otherFields.push("includeLetter");

  return {
    skills: {
      localCount: localSkills.length,
      remoteCount: remoteSkills.length,
      onlyInLocal,
      onlyInRemote,
      orderChanged,
    },
    cv: {
      presenceChanged,
      titleDiff,
      summaryDiff,
      orderDiff,
      experienceDiffs,
      presentationChanged,
    },
    letter: {
      changed: letterDiff.changed,
      localLength: local.letterText.length,
      remoteLength: remote.letterText.length,
      firstDiffIndex: letterDiff.firstDiffIndex,
      localExcerpt: letterDiff.changed ? letterDiff.local : null,
      remoteExcerpt: letterDiff.changed ? letterDiff.remote : null,
    },
    otherFields,
  };
}

export const MAX_LETTER_LENGTH = 30000;
export const NEAR_LETTER_LIMIT = 28000;

export type LetterLengthStatus = {
  length: number;
  max: number;
  remaining: number;
  excess: number;
  status: "ok" | "warning" | "over";
};

export function getLetterLengthStatus(
  length: number,
  max = MAX_LETTER_LENGTH,
  nearThreshold = NEAR_LETTER_LIMIT,
): LetterLengthStatus {
  const safeLen = Math.max(0, Math.floor(length));
  const excess = Math.max(0, safeLen - max);
  const remaining = Math.max(0, max - safeLen);
  const status: LetterLengthStatus["status"] =
    safeLen > max ? "over" : safeLen >= nearThreshold ? "warning" : "ok";
  return { length: safeLen, max, remaining, excess, status };
}
