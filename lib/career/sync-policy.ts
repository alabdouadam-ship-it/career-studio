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
