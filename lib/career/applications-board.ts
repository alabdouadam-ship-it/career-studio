import type { ApplicationStatus, Tracker } from "./tracker.ts";
import type { HistoryKind, HistorySummary } from "./history.ts";
import type { ApplicationSummary } from "./applications.ts";

export const DEFAULT_APPLICATIONS_PAGE_SIZE = 15;

export type ApplicationSortBy = "date_desc" | "date_asc" | "score_desc" | "score_asc";

export type ApplicationBoardLine = {
  applicationId: string;
  name: string;
  jobTitle: string;
  company: string;
  city?: string;
  lastActivity: string;
  byKind: Record<HistoryKind, HistorySummary[]>;
};

export type ApplicationKpis = {
  total: number;
  applied: number;
  interview: number;
  offer: number;
  archived: number;
};

export type ApplicationPrimaryCta = {
  kind: "continue" | "open" | "prepare";
  fr: string;
  en: string;
};

export const KANBAN_COLUMNS: ReadonlyArray<{
  id: "preparing" | "applied" | "interview" | "offer" | "closed";
  targetStatus: ApplicationStatus;
  statuses: ReadonlyArray<ApplicationStatus>;
  fr: string;
  en: string;
}> = [
  { id: "preparing", targetStatus: "preparing", statuses: ["preparing"], fr: "Préparation", en: "Preparing" },
  { id: "applied", targetStatus: "applied", statuses: ["applied"], fr: "Envoyées", en: "Applied" },
  { id: "interview", targetStatus: "interview", statuses: ["interview"], fr: "Entretien", en: "Interview" },
  { id: "offer", targetStatus: "offer", statuses: ["offer"], fr: "Offres", en: "Offers" },
  { id: "closed", targetStatus: "rejected", statuses: ["rejected", "withdrawn"], fr: "Clôturées", en: "Closed" },
];

export function statusOfApplication(
  applicationId: string,
  trackers: Record<string, Pick<Tracker, "status">>,
): ApplicationStatus {
  return trackers[applicationId]?.status ?? "preparing";
}

/**
 * Reconciles archived application IDs between server-backed `applications.archived`
 * and the localStorage fallback. Whenever the server returns explicit boolean `archived`
 * flags, the server is strictly authoritative so a stale device can never re-archive
 * an item that was unarchived on another device.
 */
export function reconcileArchivedIds(
  applications: ReadonlyArray<Pick<ApplicationSummary, "id" | "archived">>,
  localArchivedIds: ReadonlySet<string>,
): { ids: Set<string>; serverBacked: boolean } {
  const serverBacked = applications.some((app) => typeof app.archived === "boolean");
  if (serverBacked) {
    return {
      ids: new Set(applications.filter((app) => app.archived === true).map((app) => app.id)),
      serverBacked: true,
    };
  }
  return {
    ids: new Set(localArchivedIds),
    serverBacked: false,
  };
}

/**
 * Prunes a selection set down to only the IDs currently visible in the active page.
 * Called on explicit user scope changes (search, filter, sort) so hidden items
 * never silently resurface later when the user clears search/filters.
 */
export function pruneSelectedIds(
  selectedIds: ReadonlySet<string>,
  visibleIds: ReadonlySet<string>,
): Set<string> {
  const next = new Set<string>();
  for (const id of selectedIds) {
    if (visibleIds.has(id)) next.add(id);
  }
  return next;
}

export function latestScoreOfLine(line: Pick<ApplicationBoardLine, "byKind">): number | null {
  const report = line.byKind.match_report[0];
  return typeof report?.score === "number" ? report.score : null;
}

/**
 * Computes clickable KPI strip metrics across active (non-archived) applications,
 * plus the separate archived count.
 */
export function computeApplicationKpis(
  lines: ReadonlyArray<Pick<ApplicationBoardLine, "applicationId">>,
  trackers: Record<string, Pick<Tracker, "status">>,
  archivedIds: ReadonlySet<string>,
): ApplicationKpis {
  let total = 0;
  let applied = 0;
  let interview = 0;
  let offer = 0;
  let archived = 0;

  for (const line of lines) {
    if (archivedIds.has(line.applicationId)) {
      archived += 1;
      continue;
    }
    total += 1;
    const status = statusOfApplication(line.applicationId, trackers);
    if (status === "applied") applied += 1;
    else if (status === "interview") interview += 1;
    else if (status === "offer") offer += 1;
  }

  return { total, applied, interview, offer, archived };
}

/**
 * CAND-01 contextual primary CTA mapping:
 * - preparing -> Continuer / Continue
 * - applied -> Ouvrir / Open
 * - interview -> Préparer / Prepare
 * - offer / rejected / withdrawn -> Ouvrir / Open
 */
export function resolveApplicationPrimaryCta(status: ApplicationStatus): ApplicationPrimaryCta {
  switch (status) {
    case "preparing":
      return { kind: "continue", fr: "Continuer", en: "Continue" };
    case "interview":
      return { kind: "prepare", fr: "Préparer", en: "Prepare" };
    case "applied":
    case "offer":
    case "rejected":
    case "withdrawn":
    default:
      return { kind: "open", fr: "Ouvrir", en: "Open" };
  }
}

export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .trim();
}

export function applicationDisplayTitle(
  item: Pick<ApplicationBoardLine, "name" | "jobTitle" | "company" | "lastActivity">,
  locale: "fr" | "en",
): string {
  const custom = item.name.trim();
  if (custom) return custom;
  const fromJob = [item.jobTitle.trim(), item.company.trim()].filter(Boolean).join(" — ");
  if (fromJob) return fromJob;
  if (item.lastActivity) {
    const ms = Date.parse(item.lastActivity);
    if (Number.isFinite(ms)) {
      const formatted = new Date(ms).toLocaleString(locale === "fr" ? "fr-FR" : "en-GB", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
      return locale === "fr" ? `Brouillon du ${formatted}` : `Draft from ${formatted}`;
    }
  }
  return locale === "fr" ? "Brouillon" : "Draft";
}

export function filterAndSortApplications<T extends ApplicationBoardLine>(
  lines: ReadonlyArray<T>,
  trackers: Record<string, Pick<Tracker, "status">>,
  options: {
    search?: string;
    statusFilter?: string;
    requiredKinds?: ReadonlyArray<HistoryKind>;
    showArchived?: boolean;
    archivedIds?: ReadonlySet<string>;
    sortBy?: ApplicationSortBy;
  } = {},
): T[] {
  const q = normalizeSearchText(options.search ?? "");
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
  const statusFilter = options.statusFilter ?? "all";
  const requiredKinds = options.requiredKinds ?? [];
  const showArchived = Boolean(options.showArchived);
  const archivedIds = options.archivedIds ?? new Set<string>();
  const sortBy = options.sortBy ?? "date_desc";

  const filtered = lines.filter((item) => {
    const isArchived = archivedIds.has(item.applicationId);
    if (isArchived && !showArchived) return false;
    if (statusFilter !== "all") {
      const status = statusOfApplication(item.applicationId, trackers);
      if (status !== statusFilter) return false;
    }
    if (requiredKinds.length > 0 && !requiredKinds.every((kind) => item.byKind[kind].length > 0)) {
      return false;
    }
    if (tokens.length > 0) {
      const haystack = normalizeSearchText(`${item.name} ${item.jobTitle} ${item.company} ${item.city ?? ""}`);
      if (!tokens.every((tok) => haystack.includes(tok))) return false;
    }
    return true;
  });

  return filtered.sort((a, b) => {
    if (sortBy === "score_desc" || sortBy === "score_asc") {
      const sa = latestScoreOfLine(a);
      const sb = latestScoreOfLine(b);
      if (sa === null && sb === null) {
        const d = (b.lastActivity || "").localeCompare(a.lastActivity || "");
        return d !== 0 ? d : a.applicationId.localeCompare(b.applicationId);
      }
      if (sa === null) return 1;
      if (sb === null) return -1;
      if (sa !== sb) return sortBy === "score_desc" ? sb - sa : sa - sb;
      const d = (b.lastActivity || "").localeCompare(a.lastActivity || "");
      return d !== 0 ? d : a.applicationId.localeCompare(b.applicationId);
    }
    const cmp = (a.lastActivity || "").localeCompare(b.lastActivity || "");
    if (cmp !== 0) return sortBy === "date_asc" ? cmp : -cmp;
    return a.applicationId.localeCompare(b.applicationId);
  });
}

export function paginateApplications<T>(
  items: ReadonlyArray<T>,
  visibleLimit: number = DEFAULT_APPLICATIONS_PAGE_SIZE,
): { items: T[]; hasMore: boolean; remaining: number } {
  const safeLimit = Math.max(1, visibleLimit);
  const slice = items.slice(0, safeLimit);
  const remaining = Math.max(0, items.length - slice.length);
  return { items: slice, hasMore: remaining > 0, remaining };
}

export function paginateApplicationsPage<T>(
  items: ReadonlyArray<T>,
  pageIndex: number,
  pageSize: number = DEFAULT_APPLICATIONS_PAGE_SIZE,
): {
  items: T[];
  page: number;
  pageCount: number;
  start: number;
  end: number;
  hasPrev: boolean;
  hasNext: boolean;
} {
  const safeSize = Math.max(1, pageSize);
  const pageCount = Math.max(1, Math.ceil(items.length / safeSize));
  const page = Math.min(Math.max(0, Math.floor(pageIndex)), pageCount - 1);
  const startIdx = page * safeSize;
  const slice = items.slice(startIdx, startIdx + safeSize);
  return {
    items: slice,
    page,
    pageCount,
    start: items.length === 0 ? 0 : startIdx + 1,
    end: startIdx + slice.length,
    hasPrev: page > 0,
    hasNext: page < pageCount - 1,
  };
}

export function buildOfferLines(
  entries: ReadonlyArray<HistorySummary>,
  applications: ReadonlyArray<ApplicationSummary>,
): ApplicationBoardLine[] {
  const lines = new Map<string, ApplicationBoardLine>();
  const line = (id: string, jobTitle: string, company: string) => {
    let found = lines.get(id);
    if (!found) {
      found = {
        applicationId: id,
        name: "",
        jobTitle,
        company,
        lastActivity: "",
        byKind: { match_report: [], tailored_cv: [], letter: [] },
      };
      lines.set(id, found);
    }
    return found;
  };
  for (const app of applications) {
    Object.assign(line(app.id, app.jobTitle, app.company), {
      name: app.name,
      ...(app.city ? { city: app.city } : {}),
      lastActivity: app.updatedAt,
    });
  }
  for (const entry of [...entries].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const found = line(entry.applicationId, entry.jobTitle, entry.company);
    found.byKind[entry.kind].push(entry);
    if (found.lastActivity && entry.createdAt > found.lastActivity) found.lastActivity = entry.createdAt;
    if (!found.jobTitle && !found.company) Object.assign(found, { jobTitle: entry.jobTitle, company: entry.company });
  }
  return [...lines.values()].sort((a, b) =>
    !a.lastActivity ? -1 : !b.lastActivity ? 1 : b.lastActivity.localeCompare(a.lastActivity),
  );
}

export function formatCompactApplicationDate(iso: string, locale: "fr" | "en"): string {
  if (!iso) return locale === "fr" ? "En cours" : "In progress";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return locale === "fr" ? "En cours" : "In progress";
  return new Date(ms).toLocaleDateString(locale === "fr" ? "fr-FR" : "en-GB", {
    day: "numeric",
    month: "short",
  });
}
