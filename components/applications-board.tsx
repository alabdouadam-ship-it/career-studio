"use client";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  BriefcaseBusiness,
  Check,
  Columns3,
  FileText,
  Filter,
  History as HistoryIcon,
  List,
  LoaderCircle,
  Mail,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { usePreferences } from "@/components/preferences";
import { EmptyState } from "@/components/ui/empty-state";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { loadHistoryEntryResult } from "@/app/actions/history";
import {
  applicationLabel,
  MAX_APPLICATION_NAME,
  type ApplicationSummary,
} from "@/lib/career/applications";
import {
  applicationDisplayTitle,
  buildOfferLines,
  computeApplicationKpis,
  DEFAULT_APPLICATIONS_PAGE_SIZE,
  filterAndSortApplications,
  formatCompactApplicationDate,
  KANBAN_COLUMNS,
  latestScoreOfLine,
  paginateApplicationsPage,
  pruneSelectedIds,
  reconcileArchivedIds,
  resolveApplicationPrimaryCta,
  statusOfApplication,
  type ApplicationBoardLine,
  type ApplicationSortBy,
} from "@/lib/career/applications-board";
import type { HistoryEntry, HistoryKind, HistorySummary } from "@/lib/career/history";
import { APPLICATION_STATUSES, STATUS_LABELS, nextApplicationAction, type ApplicationStatus, type Tracker } from "@/lib/career/tracker";
import type { Experience } from "@/lib/career/types";
import type { JobMatch } from "@/lib/ai/schemas";

const HISTORY_KIND_LABELS: Record<HistoryKind, { fr: string; en: string }> = {
  match_report: { fr: "Analyse de l’offre", en: "Job match analysis" },
  tailored_cv: { fr: "CV adapté", en: "Tailored CV" },
  letter: { fr: "Lettre de motivation", en: "Cover letter" },
};

function scoreBandClass(score: number): "match-high" | "match-medium" | "match-low" {
  return score >= 75 ? "match-high" : score >= 50 ? "match-medium" : "match-low";
}

function readArchivedIds(storageKey: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === "string"));
  } catch {
    return new Set();
  }
}

function writeArchivedIds(storageKey: string, ids: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify([...ids]));
  } catch {}
}

type RowProps = {
  item: ApplicationBoardLine;
  status: ApplicationStatus;
  tracker?: Tracker;
  hasDocuments: boolean;
  archived: boolean;
  localArchiveOnly: boolean;
  selected: boolean;
  expanded: boolean;
  density: "compact" | "detailed";
  locale: "fr" | "en";
  trackingBusy: boolean;
  namingBusy: boolean;
  loadingHistoryId: string;
  isEditing: boolean;
  editValue: string;
  renameSaving: boolean;
  renameError: string;
  t: (key: string) => string;
  onToggleSelect: (id: string) => void;
  onToggleExpand: (id: string) => void;
  onOpenApplication: (id: string) => void;
  onInterview: (id: string) => void;
  onTrack: (id: string) => void;
  onOpenHistory: (entryId: string, versions: HistorySummary[]) => void;
  onStartRename: (id: string, name: string) => void;
  onEditChange: (value: string) => void;
  onSaveRename: () => void;
  onCancelRename: () => void;
  onNameWithAI: (id: string) => void;
  onToggleArchive: (id: string) => void;
  onDeleteApplication: (id: string) => void;
};

const ApplicationCompactRow = memo(function ApplicationCompactRow({
  item,
  status,
  tracker,
  hasDocuments,
  archived,
  localArchiveOnly,
  selected,
  expanded,
  density,
  locale,
  trackingBusy,
  namingBusy,
  loadingHistoryId,
  isEditing,
  editValue,
  renameSaving,
  renameError,
  t,
  onToggleSelect,
  onToggleExpand,
  onOpenApplication,
  onInterview,
  onTrack,
  onOpenHistory,
  onStartRename,
  onEditChange,
  onSaveRename,
  onCancelRename,
  onNameWithAI,
  onToggleArchive,
  onDeleteApplication,
}: RowProps) {
  const fr = locale === "fr";
  const tx = (a: string, b: string) => (fr ? a : b);
  const score = latestScoreOfLine(item);
  const title = applicationDisplayTitle(item, locale);
  const companyPart = item.name.trim()
    ? [item.company, item.city, item.jobTitle].filter(Boolean).join(" · ")
    : [item.company.trim(), item.city?.trim()].filter(Boolean).join(" · ");
  const subtitle = companyPart;
  const primaryCta = resolveApplicationPrimaryCta(status);
  const report = item.byKind.match_report[0];
  const cvEntry = item.byKind.tailored_cv[0];
  const letterEntry = item.byKind.letter[0];
  const showDetail = density === "detailed" || expanded;
  const nextStep = showDetail ? nextApplicationAction(tracker, hasDocuments, report?.verdict ?? undefined) : null;
  const appliedDate = tracker?.events?.find((ev) => ev.status === "applied" && ev.date)?.date;
  const dateLabel = appliedDate
    ? tx(`Envoyée le ${formatCompactApplicationDate(appliedDate, locale)}`, `Applied ${formatCompactApplicationDate(appliedDate, locale)}`)
    : formatCompactApplicationDate(item.lastActivity, locale);
  const checkPrereqs = report?.verdict === "not_recommended";

  const runPrimary = () => {
    if (primaryCta.kind === "prepare") {
      onInterview(item.applicationId);
    } else {
      onOpenApplication(item.applicationId);
    }
  };

  return (
    <li className={"cand-row" + (selected ? " is-selected" : "")}>
      <label className="cand-row-check">
        <input
          type="checkbox"
          checked={selected}
          aria-label={tx(`Sélectionner ${title}`, `Select ${title}`)}
          onChange={() => onToggleSelect(item.applicationId)}
        />
      </label>

      <div className="cand-row-body">
        {isEditing ? (
          <form
            className="history-offer history-rename"
            onSubmit={(event) => {
              event.preventDefault();
              onSaveRename();
            }}
          >
            <input
              aria-label={t("Application name")}
              disabled={renameSaving}
              autoFocus
              maxLength={MAX_APPLICATION_NAME}
              onChange={(event) => onEditChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && !renameSaving) onCancelRename();
              }}
              placeholder={applicationLabel({ name: "", jobTitle: item.jobTitle, company: item.company }) || t("Untitled application")}
              value={editValue}
            />
            <span className="history-rename-actions">
              <button disabled={renameSaving} className="button button-primary small-button" type="submit">
                <Check size={14} aria-hidden="true" /> {t("Save")}
              </button>
              <button disabled={renameSaving} className="button button-quiet small-button" onClick={onCancelRename} type="button">
                {t("Cancel")}
              </button>
            </span>
            {renameError && <p role="alert" className="inline-error">{renameError}</p>}
          </form>
        ) : (
          <>
            {/* Line 1: Role + Match Score */}
            <div className="cand-row-line1">
              <span className="cand-row-title" dir="auto">
                {title}
              </span>
              {score !== null && (
                <span className={"cand-score-pill " + scoreBandClass(score)} aria-label={tx(`Score ${score} %`, `Score ${score}%`)}>
                  {score} %
                </span>
              )}
            </div>

            {/* Line 2: Company + Status badge */}
            <div className="cand-row-line2">
              {subtitle ? (
                <span className="cand-row-company" dir="auto">
                  {subtitle}
                </span>
              ) : (
                <span />
              )}
              <span className="cand-row-badges">
                {checkPrereqs && (
                  <span className="cand-prereq-pill">{tx("Prérequis à vérifier", "Check requirements")}</span>
                )}
                {archived && <span className="cand-archived-pill">{tx("Archivée", "Archived")}</span>}
                <span className={"history-status-pill status-" + status}>
                  {t(STATUS_LABELS[status])}
                </span>
              </span>
            </div>

            {/* Line 3: Date + Single contextual Primary CTA + [⋯] menu */}
            <div className="cand-row-line3">
              <span className="cand-row-date">{dateLabel}</span>
              <div className="cand-row-actions">
                <button
                  type="button"
                  className="button button-primary small-button"
                  disabled={trackingBusy}
                  onClick={runPrimary}
                >
                  {fr ? primaryCta.fr : primaryCta.en}
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="button button-outline small-button history-more-btn"
                      aria-label={tx(`Actions pour ${title}`, `Actions for ${title}`)}
                      disabled={trackingBusy}
                    >
                      <MoreHorizontal size={16} aria-hidden="true" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => onToggleExpand(item.applicationId)}>
                      {expanded ? tx("Masquer les détails", "Hide details") : tx("Voir les détails", "View details")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    {primaryCta.kind === "prepare" && (
                      <DropdownMenuItem onSelect={() => onOpenApplication(item.applicationId)}>
                        <ArrowRight size={14} aria-hidden="true" /> {tx("Ouvrir le dossier", "Open dossier")}
                      </DropdownMenuItem>
                    )}
                    {report && (
                      <DropdownMenuItem
                        disabled={loadingHistoryId === report.id}
                        onSelect={() => onOpenHistory(report.id, item.byKind.match_report)}
                      >
                        <Sparkles size={14} aria-hidden="true" />{" "}
                        {tx("Voir l’analyse", "View analysis")}
                        {report.score !== null ? ` (${report.score}/100)` : ""}
                      </DropdownMenuItem>
                    )}
                    {cvEntry && (
                      <DropdownMenuItem
                        disabled={loadingHistoryId === cvEntry.id}
                        onSelect={() => onOpenHistory(cvEntry.id, item.byKind.tailored_cv)}
                      >
                        <FileText size={14} aria-hidden="true" /> {tx("Vérifier le CV", "Inspect CV")}
                      </DropdownMenuItem>
                    )}
                    {letterEntry && (
                      <DropdownMenuItem
                        disabled={loadingHistoryId === letterEntry.id}
                        onSelect={() => onOpenHistory(letterEntry.id, item.byKind.letter)}
                      >
                        <Mail size={14} aria-hidden="true" /> {tx("Voir la lettre", "View letter")}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem disabled={trackingBusy} onSelect={() => onTrack(item.applicationId)}>
                      <HistoryIcon size={14} aria-hidden="true" /> {tx("Mettre à jour le suivi", "Update follow-up")}
                    </DropdownMenuItem>
                    {primaryCta.kind !== "prepare" && (
                      <DropdownMenuItem disabled={trackingBusy} onSelect={() => onInterview(item.applicationId)}>
                        <BriefcaseBusiness size={14} aria-hidden="true" /> {t("Prepare for interview")}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem disabled={renameSaving} onSelect={() => onStartRename(item.applicationId, item.name)}>
                      <Pencil size={14} aria-hidden="true" /> {t("Rename")}
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={namingBusy} onSelect={() => onNameWithAI(item.applicationId)}>
                      <Sparkles size={14} aria-hidden="true" /> {t("Name with AI")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onToggleArchive(item.applicationId)}>
                      {archived ? <ArchiveRestore size={14} aria-hidden="true" /> : <Archive size={14} aria-hidden="true" />}
                      {archived
                        ? tx("Désarchiver", "Unarchive")
                        : localArchiveOnly
                          ? tx("Archiver (cet appareil)", "Archive (this device)")
                          : tx("Archiver", "Archive")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="menu-item-danger"
                      disabled={trackingBusy || namingBusy}
                      onSelect={() => onDeleteApplication(item.applicationId)}
                    >
                      <Trash2 size={14} aria-hidden="true" /> {t("Delete this application")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>

            {nextStep && (
              <div className="cand-row-detail-extra">
                <span>
                  {tx("Prochaine étape :", "Next step:")} <strong>{t(nextStep.label)}</strong>
                </span>
                {cvEntry && <span>· CV</span>}
                {letterEntry && <span>· {t("Letter")}</span>}
              </div>
            )}
          </>
        )}
      </div>
    </li>
  );
});

export function ApplicationsBoard({
  accountKey,
  initialAnalyzedOnly = false,
  trackers,
  onTrack,
  onInterview,
  onChangeStatus,
  onBulkStatusChange,
  onBulkDelete,
  onSetArchived,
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
  renderMatchReport,
}: {
  accountKey: string;
  initialAnalyzedOnly?: boolean;
  entries: HistorySummary[];
  trackers: Record<string, Tracker>;
  onInterview: (id: string) => void;
  onTrack: (id: string) => void;
  onChangeStatus: (id: string, status: ApplicationStatus) => Promise<{ succeeded: string[]; failed: string[] } | void>;
  onBulkStatusChange: (ids: string[], status: ApplicationStatus) => Promise<{ succeeded: string[]; failed: string[] } | void>;
  onBulkDelete: (ids: string[]) => Promise<void>;
  onSetArchived?: (ids: string[], archived: boolean) => Promise<void>;
  trackingBusy: boolean;
  applications: ApplicationSummary[];
  experiences: Experience[];
  onDeleteApplication: (id: string) => Promise<void>;
  onOpenApplication: (applicationId: string) => void;
  onDelete: (id: string) => void;
  onCreate: () => void;
  namingIds: string[];
  onRename: (applicationId: string, name: string) => Promise<{ ok: boolean; error?: string }>;
  onNameWithAI: (applicationId: string) => Promise<void>;
  renderMatchReport: (report: JobMatch) => ReactNode;
}) {
  const { t, locale } = usePreferences();
  const fr = locale === "fr";
  const tx = (a: string, b: string) => (fr ? a : b);

  const archiveStorageKey = `career-studio:archived-apps:${accountKey}`;
  const [localArchivedIds, setLocalArchivedIds] = useState<Set<string>>(() => readArchivedIds(archiveStorageKey));
  const archiveState = useMemo(
    () => reconcileArchivedIds(applications, localArchivedIds),
    [applications, localArchivedIds],
  );
  const serverArchiveSupported = archiveState.serverBacked;
  const archivedIds = archiveState.ids;
  const listRef = useRef<HTMLUListElement | null>(null);
  const pendingPageScrollRef = useRef(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [required, setRequired] = useState<HistoryKind[]>(initialAnalyzedOnly ? ["match_report"] : []);
  const [showArchived, setShowArchived] = useState(false);
  const [sortBy, setSortBy] = useState<ApplicationSortBy>("date_desc");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"list" | "kanban">("list");
  const [density, setDensity] = useState<"compact" | "detailed">("compact");
  const [page, setPage] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkStatusFeedback, setBulkStatusFeedback] = useState<{
    failedIds: string[];
    status: ApplicationStatus;
    succeededCount: number;
  } | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);

  // Inline rename state
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);
  const [renameSaving, setRenameSaving] = useState(false);
  const [renameError, setRenameError] = useState("");

  // History entry inspection modal
  const [selectedHistory, setSelectedHistory] = useState<{ entry: HistoryEntry; versions: HistorySummary[] } | null>(null);
  const [loadingHistoryId, setLoadingHistoryId] = useState("");
  const [loadError, setLoadError] = useState<{ message: string; actionLabel?: string; onAction?: () => void } | null>(null);

  const allLines = useMemo(() => buildOfferLines(entries, applications), [entries, applications]);
  const hasDocsById = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const app of applications) map.set(app.id, Boolean(app.hasDocuments));
    return map;
  }, [applications]);
  const roles = useMemo(
    () => new Map(experiences.map((item) => [item.id, [item.role, item.company].filter(Boolean).join(" · ")])),
    [experiences],
  );

  const kpis = useMemo(() => computeApplicationKpis(allLines, trackers, archivedIds), [allLines, trackers, archivedIds]);

  const filtered = useMemo(
    () =>
      filterAndSortApplications(allLines, trackers, {
        search: query,
        statusFilter,
        requiredKinds: required,
        showArchived,
        archivedIds,
        sortBy,
      }),
    [allLines, trackers, query, statusFilter, required, showArchived, archivedIds, sortBy],
  );

  const paged = useMemo(
    () => paginateApplicationsPage(filtered, page, DEFAULT_APPLICATIONS_PAGE_SIZE),
    [filtered, page],
  );
  const pagedIdSet = useMemo(() => new Set(paged.items.map((item) => item.applicationId)), [paged.items]);
  const effectiveSelectedIds = useMemo(() => {
    const next = new Set<string>();
    for (const id of selectedIds) {
      if (pagedIdSet.has(id)) next.add(id);
    }
    return next;
  }, [selectedIds, pagedIdSet]);
  const activeFilterCount = (statusFilter !== "all" ? 1 : 0) + required.length + (showArchived ? 1 : 0);

  const goToPage = useCallback((nextPage: number) => {
    pendingPageScrollRef.current = true;
    setSelectedIds(new Set());
    setPage(nextPage);
  }, []);

  const updateCriteria = useCallback(
    (next: {
      query?: string;
      statusFilter?: string;
      required?: HistoryKind[];
      showArchived?: boolean;
      sortBy?: ApplicationSortBy;
    }) => {
      const nextQuery = next.query !== undefined ? next.query : query;
      const nextStatus = next.statusFilter !== undefined ? next.statusFilter : statusFilter;
      const nextRequired = next.required !== undefined ? next.required : required;
      const nextShowArchived = next.showArchived !== undefined ? next.showArchived : showArchived;
      const nextSort = next.sortBy !== undefined ? next.sortBy : sortBy;

      const nextFiltered = filterAndSortApplications(allLines, trackers, {
        search: nextQuery,
        statusFilter: nextStatus,
        requiredKinds: nextRequired,
        showArchived: nextShowArchived,
        archivedIds,
        sortBy: nextSort,
      });
      const nextVisible = paginateApplicationsPage(nextFiltered, 0, DEFAULT_APPLICATIONS_PAGE_SIZE).items;
      const nextVisibleIds = new Set(nextVisible.map((item) => item.applicationId));

      if (next.query !== undefined) setQuery(next.query);
      if (next.statusFilter !== undefined) setStatusFilter(next.statusFilter);
      if (next.required !== undefined) setRequired(next.required);
      if (next.showArchived !== undefined) setShowArchived(next.showArchived);
      if (next.sortBy !== undefined) setSortBy(next.sortBy);
      setPage(0);
      setSelectedIds((prev) => pruneSelectedIds(prev, nextVisibleIds));
    },
    [allLines, trackers, archivedIds, query, statusFilter, required, showArchived, sortBy],
  );

  useEffect(() => {
    if (!pendingPageScrollRef.current) return;
    pendingPageScrollRef.current = false;
    const frame = window.requestAnimationFrame(() => {
      const reduced =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      listRef.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [paged.page]);

  const persistArchive = useCallback(
    (updater: (prev: Set<string>) => Set<string>) => {
      setLocalArchivedIds((prev) => {
        const next = updater(new Set(prev));
        writeArchivedIds(archiveStorageKey, next);
        return next;
      });
    },
    [archiveStorageKey],
  );

  const toggleArchiveOne = useCallback(
    (id: string) => {
      const nextArchived = !archivedIds.has(id);
      if (!serverArchiveSupported) {
        persistArchive((next) => {
          if (nextArchived) next.add(id);
          else next.delete(id);
          return next;
        });
      }
      if (onSetArchived) void onSetArchived([id], nextArchived);
      setSelectedIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    },
    [archivedIds, serverArchiveSupported, onSetArchived, persistArchive],
  );

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleExpand = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  async function saveName() {
    if (!editing || renameSaving) return;
    setRenameSaving(true);
    setRenameError("");
    try {
      const result = await onRename(editing.id, editing.value);
      if (result.ok) setEditing(null);
      else setRenameError(result.error ?? tx("Enregistrement impossible. Réessayez.", "Could not save. Please retry."));
    } catch {
      setRenameError(tx("Enregistrement impossible. Votre saisie est conservée.", "Could not save. Your input is kept."));
    } finally {
      setRenameSaving(false);
    }
  }

  async function openHistory(id: string, versions: HistorySummary[]) {
    setLoadingHistoryId(id);
    setLoadError(null);
    const res = await loadHistoryEntryResult(id).catch(() => ({ ok: false as const, reason: "network" as const }));
    setLoadingHistoryId("");
    if (res.ok) {
      setSelectedHistory({ entry: res.data, versions });
      return;
    }
    if (res.reason === "session") {
      setLoadError({
        message: fr
          ? "Votre session a expiré. Rechargez la page pour ouvrir cette analyse (vos données sont conservées)."
          : "Your session expired. Refresh the page to open this analysis (your data is safe).",
        actionLabel: fr ? "Recharger la page" : "Refresh page",
        onAction: () => window.location.reload(),
      });
    } else if (res.reason === "not_found") {
      setLoadError({
        message: fr ? "Cette entrée de l’historique n’est plus disponible." : "This history entry is no longer available.",
      });
    } else {
      setLoadError({
        message: fr
          ? "Connexion interrompue : impossible d’ouvrir cette entrée pour le moment."
          : "Connection interrupted: this history entry could not be opened right now.",
        actionLabel: fr ? "Réessayer" : "Retry",
        onAction: () => void openHistory(id, versions),
      });
    }
  }

  async function handleBulkStatus(nextStatus: ApplicationStatus, overrideIds?: string[]) {
    const ids = overrideIds ?? [...effectiveSelectedIds];
    if (!ids.length || bulkBusy) return;
    setBulkBusy(true);
    setBulkStatusFeedback(null);
    try {
      const res = await onBulkStatusChange(ids, nextStatus);
      if (res && res.failed.length > 0) {
        setBulkStatusFeedback({
          failedIds: res.failed,
          status: nextStatus,
          succeededCount: res.succeeded.length,
        });
      }
      if (!overrideIds) setSelectedIds(new Set());
    } finally {
      setBulkBusy(false);
    }
  }

  function handleBulkArchive(archive: boolean) {
    const ids = [...effectiveSelectedIds];
    if (!ids.length) return;
    if (!serverArchiveSupported) {
      persistArchive((next) => {
        for (const id of ids) {
          if (archive) next.add(id);
          else next.delete(id);
        }
        return next;
      });
    }
    if (onSetArchived) void onSetArchived(ids, archive);
    setSelectedIds(new Set());
  }

  async function handleBulkDelete() {
    const ids = [...effectiveSelectedIds];
    if (!ids.length || bulkBusy) return;
    const idSet = new Set(ids);
    const titles = paged.items
      .filter((item) => idSet.has(item.applicationId))
      .map((item) => applicationDisplayTitle(item, locale));
    const previewList = titles.slice(0, 3).join(", ");
    const extraCount = Math.max(0, ids.length - 3);
    const details = previewList
      ? extraCount > 0
        ? ` (${previewList}${fr ? ` + ${extraCount} autre(s)` : ` + ${extraCount} more`})`
        : ` (${previewList})`
      : "";
    const confirmed = window.confirm(
      fr
        ? `Supprimer définitivement ${ids.length} candidature(s) sélectionnée(s)${details} ? Cette action est irréversible.`
        : `Permanently delete ${ids.length} selected application(s)${details}? This cannot be undone.`,
    );
    if (!confirmed) return;
    setBulkBusy(true);
    try {
      await onBulkDelete(ids);
      setSelectedIds(new Set());
    } finally {
      setBulkBusy(false);
    }
  }

  const filterChips: Array<{ kind: HistoryKind; label: string }> = [
    { kind: "match_report", label: "Analyzed" },
    { kind: "tailored_cv", label: "With a tailored CV" },
    { kind: "letter", label: "With a letter" },
  ];

  const allSelectedAreArchived =
    effectiveSelectedIds.size > 0 && [...effectiveSelectedIds].every((id) => archivedIds.has(id));

  return (
    <div className="view-stack cand-page">
      {/* Header */}
      <header className="cand-header">
        <h1>{tx("Mes candidatures", "My applications")}</h1>
        <button className="button button-primary" type="button" onClick={onCreate}>
          <Plus size={16} aria-hidden="true" />
          {tx("Nouvelle candidature", "New application")}
        </button>
      </header>

      {/* Clickable KPI Strip */}
      <div className="cand-kpi-strip" role="group" aria-label={tx("Filtrer par étape", "Filter by stage")}>
        <button
          type="button"
          className={"cand-kpi-pill" + (statusFilter === "all" && !showArchived ? " is-active" : "")}
          aria-pressed={statusFilter === "all" && !showArchived}
          onClick={() => updateCriteria({ statusFilter: "all", showArchived: false })}
        >
          <strong>{kpis.total}</strong>
          <span>{tx("Total", "Total")}</span>
        </button>
        <button
          type="button"
          className={"cand-kpi-pill" + (statusFilter === "applied" ? " is-active" : "")}
          aria-pressed={statusFilter === "applied"}
          onClick={() => updateCriteria({ statusFilter: statusFilter === "applied" ? "all" : "applied" })}
        >
          <strong>{kpis.applied}</strong>
          <span>{tx("Envoyées", "Applied")}</span>
        </button>
        <button
          type="button"
          className={"cand-kpi-pill" + (statusFilter === "interview" ? " is-active" : "")}
          aria-pressed={statusFilter === "interview"}
          onClick={() => updateCriteria({ statusFilter: statusFilter === "interview" ? "all" : "interview" })}
        >
          <strong>{kpis.interview}</strong>
          <span>{tx("Entretiens", "Interviews")}</span>
        </button>
        <button
          type="button"
          className={"cand-kpi-pill" + (statusFilter === "offer" ? " is-active" : "")}
          aria-pressed={statusFilter === "offer"}
          onClick={() => updateCriteria({ statusFilter: statusFilter === "offer" ? "all" : "offer" })}
        >
          <strong>{kpis.offer}</strong>
          <span>{tx("Offres", "Offers")}</span>
        </button>
      </div>

      {/* Board Panel */}
      <section className="panel cand-board-panel">
        {/* Compact Toolbar */}
        <div className="cand-toolbar">
          <label className="cand-search-wrap">
            <span className="visually-hidden">{t("Search")}</span>
            <Search size={15} className="cand-search-icon" aria-hidden="true" />
            <input
              dir="auto"
              type="search"
              value={query}
              onChange={(event) => updateCriteria({ query: event.target.value })}
              placeholder={tx("Rechercher une entreprise ou un poste…", "Search a company or role…")}
            />
          </label>

          <div className="cand-toolbar-controls">
            <button
              type="button"
              className={"button small-button " + (activeFilterCount > 0 ? "button-primary" : "button-outline")}
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((v) => !v)}
            >
              <Filter size={14} aria-hidden="true" />
              {tx("Filtres", "Filters")}
              {activeFilterCount > 0 && ` (${activeFilterCount})`}
            </button>

            <select
              aria-label={tx("Trier par", "Sort by")}
              className="cand-sort-select"
              value={sortBy}
              onChange={(e) => updateCriteria({ sortBy: e.target.value as ApplicationSortBy })}
            >
              <option value="date_desc">{tx("Plus récentes", "Newest first")}</option>
              <option value="date_asc">{tx("Plus anciennes", "Oldest first")}</option>
              <option value="score_desc">{tx("Score % (élevé)", "Score % (high)")}</option>
              <option value="score_asc">{tx("Score % (faible)", "Score % (low)")}</option>
            </select>

            <div className="cand-view-switch" role="group" aria-label={tx("Mode d’affichage", "View mode")}>
              <button
                type="button"
                className={"button small-button " + (viewMode === "list" ? "button-primary" : "button-outline")}
                aria-pressed={viewMode === "list"}
                onClick={() => setViewMode("list")}
              >
                <List size={14} aria-hidden="true" />
                <span>{tx("Liste", "List")}</span>
              </button>
              <button
                type="button"
                className={"button small-button cand-kanban-toggle " + (viewMode === "kanban" ? "button-primary" : "button-outline")}
                aria-pressed={viewMode === "kanban"}
                onClick={() => setViewMode("kanban")}
              >
                <Columns3 size={14} aria-hidden="true" />
                <span>{tx("Kanban", "Kanban")}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Expandable Filter Panel */}
        {filtersOpen && (
          <div className="cand-filters-panel">
            <label className="cand-filter-field">
              <span>{t("Status")}</span>
              <select
                value={statusFilter}
                onChange={(event) => updateCriteria({ statusFilter: event.target.value })}
              >
                <option value="all">{t("All statuses")}</option>
                {APPLICATION_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {t(STATUS_LABELS[value])}
                  </option>
                ))}
              </select>
            </label>

            <div className="history-chips" role="group" aria-label={t("Show only offers")}>
              {filterChips.map((chip) => (
                <button
                  aria-pressed={required.includes(chip.kind)}
                  key={chip.kind}
                  onClick={() => {
                    const nextRequired = required.includes(chip.kind)
                      ? required.filter((kind) => kind !== chip.kind)
                      : [...required, chip.kind];
                    updateCriteria({ required: nextRequired });
                  }}
                  type="button"
                >
                  {t(chip.label)}
                </button>
              ))}
            </div>

            <label className="cand-archive-check">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => updateCriteria({ showArchived: e.target.checked })}
              />
              <span>
                {serverArchiveSupported
                  ? tx(`Afficher les archivées (${kpis.archived})`, `Show archived (${kpis.archived})`)
                  : tx(
                      `Afficher les archivées (${kpis.archived} · sur cet appareil)`,
                      `Show archived (${kpis.archived} · this device only)`,
                    )}
              </span>
            </label>

            {viewMode === "list" && (
              <label className="cand-archive-check">
                <input
                  type="checkbox"
                  checked={density === "detailed"}
                  onChange={(e) => setDensity(e.target.checked ? "detailed" : "compact")}
                />
                <span>{tx("Affichage détaillé", "Detailed rows")}</span>
              </label>
            )}

            {activeFilterCount > 0 && (
              <button
                type="button"
                className="button button-quiet small-button"
                onClick={() =>
                  updateCriteria({ statusFilter: "all", required: [], showArchived: false, query: "" })
                }
              >
                {t("Clear filters")}
              </button>
            )}
          </div>
        )}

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

        {bulkStatusFeedback && (
          <div className="inline-error" role="alert" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
            <span>
              {tx(
                `${bulkStatusFeedback.succeededCount} mise(s) à jour réussie(s), ${bulkStatusFeedback.failedIds.length} en échec.`,
                `${bulkStatusFeedback.succeededCount} updated, ${bulkStatusFeedback.failedIds.length} failed.`,
              )}
            </span>
            <button
              type="button"
              className="button button-outline small-button"
              disabled={bulkBusy || trackingBusy}
              onClick={() => void handleBulkStatus(bulkStatusFeedback.status, bulkStatusFeedback.failedIds)}
            >
              {tx("Réessayer les échecs", "Retry failed")}
            </button>
            <button
              type="button"
              className="button button-quiet small-button"
              onClick={() => setBulkStatusFeedback(null)}
            >
              {tx("Fermer", "Dismiss")}
            </button>
          </div>
        )}

        {/* LIST VIEW (Default mobile & desktop) */}
        {filtered.length === 0 ? (
          <EmptyState
            icon={<HistoryIcon size={21} />}
            title={allLines.length ? t("No offer matches these filters") : tx("Aucune candidature enregistrée", "No applications yet")}
            detail={
              allLines.length
                ? tx(
                    "Ajustez votre recherche ou réinitialisez les filtres pour afficher toutes vos candidatures.",
                    "Adjust your search or clear filters to display all your applications.",
                  )
                : tx(
                    "Analysez votre première offre d’emploi pour générer un CV et une lettre adaptés.",
                    "Analyze your first job offer to generate a tailored CV and cover letter.",
                  )
            }
            action={allLines.length ? t("Clear filters") : tx("Nouvelle candidature", "New application")}
            primary={!allLines.length}
            onAction={
              allLines.length
                ? () => updateCriteria({ required: [], query: "", statusFilter: "all", showArchived: false })
                : onCreate
            }
          />
        ) : viewMode === "list" ? (
          <>
            <ul className="cand-list" ref={listRef}>
              {paged.items.map((item) => {
                const status = statusOfApplication(item.applicationId, trackers);
                return (
                  <ApplicationCompactRow
                    key={item.applicationId}
                    item={item}
                    status={status}
                    tracker={trackers[item.applicationId]}
                    hasDocuments={Boolean(hasDocsById.get(item.applicationId))}
                    archived={archivedIds.has(item.applicationId)}
                    localArchiveOnly={!serverArchiveSupported}
                    selected={effectiveSelectedIds.has(item.applicationId)}
                    expanded={expandedIds.has(item.applicationId)}
                    density={density}
                    locale={locale}
                    trackingBusy={trackingBusy || bulkBusy}
                    namingBusy={namingIds.includes(item.applicationId)}
                    loadingHistoryId={loadingHistoryId}
                    isEditing={editing?.id === item.applicationId}
                    editValue={editing?.id === item.applicationId ? editing.value : ""}
                    renameSaving={renameSaving}
                    renameError={editing?.id === item.applicationId ? renameError : ""}
                    t={t}
                    onToggleSelect={toggleSelect}
                    onToggleExpand={toggleExpand}
                    onOpenApplication={onOpenApplication}
                    onInterview={onInterview}
                    onTrack={onTrack}
                    onOpenHistory={(id, versions) => void openHistory(id, versions)}
                    onStartRename={(id, name) => {
                      setRenameError("");
                      setEditing({ id, value: name });
                    }}
                    onEditChange={(value) => setEditing((cur) => (cur ? { ...cur, value } : cur))}
                    onSaveRename={() => void saveName()}
                    onCancelRename={() => setEditing(null)}
                    onNameWithAI={(id) => void onNameWithAI(id)}
                    onToggleArchive={toggleArchiveOne}
                    onDeleteApplication={(id) => void onDeleteApplication(id)}
                  />
                );
              })}
            </ul>

            <div className="cand-pagination">
              <span className="cand-pagination-meta" role="status" aria-live="polite">
                {tx(
                  `Affichage ${paged.start}–${paged.end} sur ${filtered.length} candidature${filtered.length > 1 ? "s" : ""}${paged.pageCount > 1 ? ` · Page ${paged.page + 1} sur ${paged.pageCount}` : ""}`,
                  `Showing ${paged.start}–${paged.end} of ${filtered.length} application${filtered.length === 1 ? "" : "s"}${paged.pageCount > 1 ? ` · Page ${paged.page + 1} of ${paged.pageCount}` : ""}`,
                )}
              </span>
              {paged.pageCount > 1 && (
                <div className="cand-pagination-controls" role="navigation" aria-label={tx("Pagination des candidatures", "Applications pagination")}>
                  <button
                    type="button"
                    className="button button-outline small-button"
                    disabled={!paged.hasPrev}
                    onClick={() => goToPage(Math.max(0, paged.page - 1))}
                  >
                    {tx("Précédent", "Previous")}
                  </button>
                  <span className="cand-pagination-page">
                    {tx(`Page ${paged.page + 1} / ${paged.pageCount}`, `Page ${paged.page + 1} / ${paged.pageCount}`)}
                  </span>
                  <button
                    type="button"
                    className="button button-outline small-button"
                    disabled={!paged.hasNext}
                    onClick={() => goToPage(Math.min(paged.pageCount - 1, paged.page + 1))}
                  >
                    {tx("Suivant", "Next")}
                  </button>
                </div>
              )}
            </div>
          </>
        ) : (
          /* KANBAN VIEW (Desktop >= 1024px) */
          <div className="cand-kanban" aria-label={tx("Tableau Kanban des candidatures", "Applications Kanban board")}>
            {KANBAN_COLUMNS.map((col) => {
              const colItems = filtered.filter((item) => col.statuses.includes(statusOfApplication(item.applicationId, trackers)));
              return (
                <div
                  key={col.id}
                  className={"cand-kanban-col" + (dragOverCol === col.id ? " is-drag-over" : "")}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOverCol !== col.id) setDragOverCol(col.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverCol === col.id) setDragOverCol(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverCol(null);
                    const appId = e.dataTransfer.getData("text/plain");
                    if (appId && !trackingBusy) {
                      void onChangeStatus(appId, col.targetStatus);
                    }
                  }}
                >
                  <div className="cand-kanban-col-head">
                    <strong>{fr ? col.fr : col.en}</strong>
                    <span className="cand-kanban-col-count">{colItems.length}</span>
                  </div>
                  {colItems.slice(0, 30).map((item) => {
                    const status = statusOfApplication(item.applicationId, trackers);
                    const score = latestScoreOfLine(item);
                    const cta = resolveApplicationPrimaryCta(status);
                    return (
                      <article
                        key={item.applicationId}
                        className="cand-kanban-card"
                        draggable={!trackingBusy}
                        onDragStart={(e) => {
                          e.dataTransfer.setData("text/plain", item.applicationId);
                          e.dataTransfer.effectAllowed = "move";
                        }}
                      >
                        <div className="cand-row-line1">
                          <strong className="cand-row-title" dir="auto">
                            {applicationDisplayTitle(item, locale)}
                          </strong>
                          {score !== null && (
                            <span className={"cand-score-pill " + scoreBandClass(score)}>{score} %</span>
                          )}
                        </div>
                        {item.company.trim() && (
                          <span className="cand-row-company" dir="auto">
                            {item.company}
                          </span>
                        )}
                        <div className="cand-row-line3">
                          <span className="cand-row-date">{formatCompactApplicationDate(item.lastActivity, locale)}</span>
                          <div className="cand-row-actions">
                            <button
                              type="button"
                              className="button button-outline small-button"
                              onClick={() =>
                                cta.kind === "prepare" ? onInterview(item.applicationId) : onOpenApplication(item.applicationId)
                              }
                            >
                              {fr ? cta.fr : cta.en}
                            </button>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <button
                                  type="button"
                                  className="button button-quiet small-button"
                                  aria-label={tx("Déplacer ou actions", "Move or actions")}
                                >
                                  <MoreHorizontal size={14} aria-hidden="true" />
                                </button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {APPLICATION_STATUSES.filter((s) => s !== status).map((nextStatus) => (
                                  <DropdownMenuItem
                                    key={nextStatus}
                                    disabled={trackingBusy}
                                    onSelect={() => void onChangeStatus(item.applicationId, nextStatus)}
                                  >
                                    <ArrowRight size={13} aria-hidden="true" /> {t(STATUS_LABELS[nextStatus])}
                                  </DropdownMenuItem>
                                ))}
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onSelect={() => onTrack(item.applicationId)}>
                                  {tx("Mettre à jour le suivi", "Update follow-up")}
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => toggleArchiveOne(item.applicationId)}>
                                  {archivedIds.has(item.applicationId) ? tx("Désarchiver", "Unarchive") : tx("Archiver", "Archive")}
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Floating Bulk Action Bar */}
      {effectiveSelectedIds.size > 0 && (
        <div className="cand-bulk-bar" role="region" aria-label={tx("Actions groupées", "Bulk actions")}>
          <div className="cand-bulk-info">
            <span>
              {tx(
                `${effectiveSelectedIds.size} sélectionnée${effectiveSelectedIds.size > 1 ? "s" : ""}`,
                `${effectiveSelectedIds.size} selected`,
              )}
            </span>
            <button
              type="button"
              className="button button-quiet small-button"
              style={{ color: "#ffffff" }}
              onClick={() => setSelectedIds(new Set(paged.items.map((i) => i.applicationId)))}
            >
              {tx(`Tout sélectionner (page · ${paged.items.length})`, `Select page (${paged.items.length})`)}
            </button>
            <button
              type="button"
              className="button button-quiet small-button"
              style={{ color: "#cbd5e1" }}
              onClick={() => setSelectedIds(new Set())}
            >
              {tx("Effacer", "Clear")}
            </button>
          </div>
          <div className="cand-bulk-actions">
            <select
              aria-label={tx("Changer le statut en lot", "Bulk change status")}
              disabled={bulkBusy || trackingBusy}
              value=""
              onChange={(e) => {
                if (e.target.value) void handleBulkStatus(e.target.value as ApplicationStatus);
              }}
            >
              <option value="">{tx("Changer le statut…", "Change status…")}</option>
              {APPLICATION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(STATUS_LABELS[s])}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="button button-outline small-button"
              disabled={bulkBusy}
              onClick={() => handleBulkArchive(!allSelectedAreArchived)}
            >
              {allSelectedAreArchived ? <ArchiveRestore size={14} aria-hidden="true" /> : <Archive size={14} aria-hidden="true" />}
              {allSelectedAreArchived
                ? tx("Désarchiver", "Unarchive")
                : !serverArchiveSupported
                  ? tx("Archiver (cet appareil)", "Archive (this device)")
                  : tx("Archiver", "Archive")}
            </button>
            <button
              type="button"
              className="button button-danger small-button"
              disabled={bulkBusy || trackingBusy}
              onClick={() => void handleBulkDelete()}
            >
              {bulkBusy ? <LoaderCircle size={14} className="spin" aria-hidden="true" /> : <Trash2 size={14} aria-hidden="true" />}
              {tx("Supprimer", "Delete")}
            </button>
          </div>
        </div>
      )}

      {/* History Entry Inspection Dialog */}
      <Dialog open={Boolean(selectedHistory)} onOpenChange={(open) => !open && setSelectedHistory(null)}>
        <DialogContent className="import-dialog history-dialog" closeLabel={t("Close")}>
          {selectedHistory && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {(fr ? HISTORY_KIND_LABELS[selectedHistory.entry.kind].fr : HISTORY_KIND_LABELS[selectedHistory.entry.kind].en)} ·{" "}
                  {applicationLabel(
                    allLines.find((item) => item.applicationId === selectedHistory.entry.applicationId) ?? {
                      name: "",
                      jobTitle: selectedHistory.entry.jobTitle,
                      company: selectedHistory.entry.company,
                    },
                  ) || t("Untitled application")}
                </DialogTitle>
                <DialogDescription>
                  {[selectedHistory.entry.company, new Date(selectedHistory.entry.createdAt).toLocaleString(fr ? "fr-FR" : "en-GB")]
                    .filter(Boolean)
                    .join(" · ")}
                  {selectedHistory.entry.method === "template" && " · " + t("Basic template (AI unavailable)")}
                </DialogDescription>
              </DialogHeader>
              {selectedHistory.versions.length > 1 && (
                <div className="history-versions" role="group" aria-label={t("Versions")}>
                  <span className="field-label">{t("Versions")}</span>
                  {selectedHistory.versions.map((version) => (
                    <button
                      aria-pressed={version.id === selectedHistory.entry.id}
                      disabled={loadingHistoryId === version.id}
                      key={version.id}
                      onClick={() => version.id !== selectedHistory.entry.id && void openHistory(version.id, selectedHistory.versions)}
                      type="button"
                    >
                      {new Date(version.createdAt).toLocaleString(fr ? "fr-FR" : "en-GB")}
                      {version.score !== null && ` · ${version.score}/100`}
                    </button>
                  ))}
                </div>
              )}
              <div className="history-detail">
                {selectedHistory.entry.kind === "match_report" &&
                  (selectedHistory.entry.matchReport ? (
                    renderMatchReport(selectedHistory.entry.matchReport)
                  ) : (
                    <p>{t("This result could not be displayed.")}</p>
                  ))}
                {selectedHistory.entry.kind === "tailored_cv" &&
                  (selectedHistory.entry.tailoredCv ? (
                    <div className="history-cv">
                      <strong>{selectedHistory.entry.tailoredCv.title}</strong>
                      {selectedHistory.entry.tailoredCv.summary && <p>{selectedHistory.entry.tailoredCv.summary}</p>}
                      {selectedHistory.entry.tailoredCv.experiences.map((item) => (
                        <section key={item.id}>
                          <h4>{item.role?.trim() || roles.get(item.id) || t("Experience no longer in your profile")}</h4>
                          <p>{item.description}</p>
                        </section>
                      ))}
                      {selectedHistory.entry.tailoredCv.skills.length > 0 && (
                        <p>
                          <strong>{t("Skills")}: </strong>
                          {selectedHistory.entry.tailoredCv.skills.join(" · ")}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p>{t("This result could not be displayed.")}</p>
                  ))}
                {selectedHistory.entry.kind === "letter" && <pre className="history-letter">{selectedHistory.entry.letterText}</pre>}
                {selectedHistory.entry.jobOffer && (
                  <details className="source-text">
                    <summary>{t("Job offer at that time")}</summary>
                    <pre>{selectedHistory.entry.jobOffer}</pre>
                  </details>
                )}
              </div>
              <DialogFooter className="form-actions">
                <button
                  className="button button-quiet"
                  onClick={() => {
                    const id = selectedHistory.entry.id;
                    setSelectedHistory(null);
                    onDelete(id);
                  }}
                  type="button"
                >
                  <X size={15} aria-hidden="true" /> {t("Delete this version")}
                </button>
                <button
                  className="button button-primary"
                  onClick={() => {
                    const id = selectedHistory.entry.applicationId;
                    setSelectedHistory(null);
                    onOpenApplication(id);
                  }}
                  type="button"
                >
                  {t("Open the application")} <ArrowRight size={15} aria-hidden="true" />
                </button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
