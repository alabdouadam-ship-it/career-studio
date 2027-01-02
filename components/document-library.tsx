"use client";
import { memo, useMemo, useState } from "react";
import {
  FileDown,
  FileText,
  Filter,
  LayoutGrid,
  List,
  Mail,
  MoreHorizontal,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
} from "lucide-react";
import { usePreferences } from "@/components/preferences";
import { EmptyState } from "@/components/ui/empty-state";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { hasJobTarget, type ApplicationSummary } from "@/lib/career/applications";
import { DEFAULT_APPLICATIONS_PAGE_SIZE, paginateApplications } from "@/lib/career/applications-board";
import type { HistorySummary } from "@/lib/career/history";
import { documentLabel, documentMatches, evaluatedOffers, resolveUniqueDocumentTitles } from "@/lib/career/library";

export type LibraryQuery = { search: string; filter: string; sort: string };

const DocumentCompactCard = memo(function DocumentCompactCard({
  doc,
  title,
  locale,
  busy,
  isEditing,
  editName,
  saving,
  renameError,
  t,
  onOpen,
  onQuickExport,
  onTrack,
  onStartRename,
  onEditNameChange,
  onSaveRename,
  onCancelRename,
  onDelete,
}: {
  doc: ApplicationSummary;
  title: string;
  locale: "fr" | "en";
  busy: boolean;
  isEditing: boolean;
  editName: string;
  saving: boolean;
  renameError: string;
  t: (key: string) => string;
  onOpen: (id: string, document?: "cv" | "letter") => void;
  onQuickExport?: (id: string, format: "pdf" | "word", document: "cv" | "letter") => void;
  onTrack: (id: string) => void;
  onStartRename: (id: string, currentName: string) => void;
  onEditNameChange: (name: string) => void;
  onSaveRename: () => void;
  onCancelRename: () => void;
  onDelete: (id: string) => void;
}) {
  const fr = locale === "fr";
  const tx = (a: string, b: string) => (fr ? a : b);
  const primaryDoc: "cv" | "letter" = doc.hasCv ? "cv" : "letter";

  return (
    <li className="doc-compact-card">
      {isEditing ? (
        <form
          className="library-rename"
          onSubmit={(e) => {
            e.preventDefault();
            onSaveRename();
          }}
        >
          <input
            disabled={saving}
            aria-label={t("Document name")}
            value={editName}
            maxLength={120}
            onChange={(e) => onEditNameChange(e.target.value)}
            autoFocus
          />
          <button className="button button-primary small-button" disabled={saving || busy || !editName.trim()}>
            {t("Save")}
          </button>
          <button type="button" className="button button-quiet small-button" disabled={saving} onClick={onCancelRename}>
            {t("Cancel")}
          </button>
          {renameError && (
            <p role="alert" className="inline-error">
              {renameError}
            </p>
          )}
        </form>
      ) : (
        <>
          <div className="doc-compact-top">
            <span className="doc-compact-title" dir="auto">
              {title}
            </span>
            <span className="document-types">
              {doc.hasCv && <span className="doc-badge">CV</span>}
              {doc.hasLetter && <span className="doc-badge">{t("Letter")}</span>}
              {!doc.hasDocuments && <span className="doc-badge is-draft">{t("Draft")}</span>}
            </span>
          </div>

          <div className="doc-compact-bottom">
            <span className="doc-compact-meta">
              {t(hasJobTarget(doc) ? "Documents for an offer" : "Without an offer")}
              {doc.updatedAt && ` · ${new Date(doc.updatedAt).toLocaleDateString(fr ? "fr-FR" : "en-GB", { day: "numeric", month: "short" })}`}
            </span>

            <div className="cand-row-actions">
              <button
                type="button"
                className="button button-primary small-button"
                disabled={busy}
                onClick={() => onOpen(doc.id, doc.hasDocuments ? primaryDoc : undefined)}
              >
                {!doc.hasDocuments
                  ? tx("Continuer", "Continue")
                  : doc.hasCv && !doc.hasLetter
                    ? tx("Ouvrir le CV", "Open CV")
                    : !doc.hasCv && doc.hasLetter
                      ? tx("Ouvrir la lettre", "Open letter")
                      : tx("Ouvrir", "Open")}
              </button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="button button-outline small-button history-more-btn"
                    aria-label={tx(`Actions pour ${title}`, `Actions for ${title}`)}
                    disabled={busy}
                  >
                    <MoreHorizontal size={16} aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel dir="auto" className="doc-menu-title" title={title}>
                    {title}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {doc.hasCv && (
                    <DropdownMenuItem onSelect={() => onOpen(doc.id, "cv")}>
                      <FileText size={14} aria-hidden="true" /> {t("Open CV")}
                    </DropdownMenuItem>
                  )}
                  {doc.hasLetter && (
                    <DropdownMenuItem onSelect={() => onOpen(doc.id, "letter")}>
                      <Mail size={14} aria-hidden="true" /> {t("Open cover letter")}
                    </DropdownMenuItem>
                  )}
                  {onQuickExport && doc.hasDocuments && (
                    <>
                      <DropdownMenuSeparator />
                      {doc.hasCv && (
                        <>
                          <DropdownMenuItem onSelect={() => onQuickExport(doc.id, "pdf", "cv")}>
                            <Printer size={14} aria-hidden="true" /> {tx("Télécharger le CV (PDF)", "Download CV (PDF)")}
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => onQuickExport(doc.id, "word", "cv")}>
                            <FileDown size={14} aria-hidden="true" /> {tx("Télécharger le CV (Word)", "Download CV (Word)")}
                          </DropdownMenuItem>
                        </>
                      )}
                      {doc.hasLetter && (
                        <>
                          <DropdownMenuItem onSelect={() => onQuickExport(doc.id, "pdf", "letter")}>
                            <Printer size={14} aria-hidden="true" /> {tx("Télécharger la lettre (PDF)", "Download cover letter (PDF)")}
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => onQuickExport(doc.id, "word", "letter")}>
                            <FileDown size={14} aria-hidden="true" /> {tx("Télécharger la lettre (Word)", "Download cover letter (Word)")}
                          </DropdownMenuItem>
                        </>
                      )}
                    </>
                  )}
                  <DropdownMenuSeparator />
                  {hasJobTarget(doc) && (
                    <DropdownMenuItem onSelect={() => onTrack(doc.id)}>
                      {t("Application tracker")}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem disabled={saving} onSelect={() => onStartRename(doc.id, doc.name || title)}>
                    <Pencil size={14} aria-hidden="true" /> {t("Rename")}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="menu-item-danger"
                    disabled={saving}
                    onSelect={() => onDelete(doc.id)}
                  >
                    <Trash2 size={14} aria-hidden="true" /> {t(hasJobTarget(doc) ? "Delete this application" : "Delete document")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </>
      )}
    </li>
  );
});

export function DocumentLibrary({
  query,
  onQueryChange,
  applications,
  onOpen,
  onQuickExport,
  onTrack,
  onCreate,
  onRename,
  onDelete,
  busy,
}: {
  query: LibraryQuery;
  onQueryChange: (query: LibraryQuery) => void;
  applications: ApplicationSummary[];
  onDelete: (id: string) => Promise<void>;
  onOpen: (id: string, document?: "cv" | "letter") => void;
  onQuickExport?: (id: string, format: "pdf" | "word", document: "cv" | "letter") => void;
  onTrack: (id: string) => void;
  onCreate: () => void;
  onRename: (id: string, name: string) => Promise<{ ok: boolean; error?: string }>;
  busy: boolean;
}) {
  const { t, locale } = usePreferences();
  const fr = locale === "fr";
  const tx = (a: string, b: string) => (fr ? a : b);
  const { search, filter, sort } = query;
  const setSearch = (next: string) => {
    onQueryChange({ ...query, search: next });
    setVisibleLimit(DEFAULT_APPLICATIONS_PAGE_SIZE);
  };
  const setFilter = (next: string) => {
    onQueryChange({ ...query, filter: next });
    setVisibleLimit(DEFAULT_APPLICATIONS_PAGE_SIZE);
  };
  const setSort = (next: string) => onQueryChange({ ...query, sort: next });

  const [layout, setLayout] = useState<"grid" | "list">("list");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(DEFAULT_APPLICATIONS_PAGE_SIZE);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [renameError, setRenameError] = useState("");

  const library = useMemo(() => applications.filter((a) => !hasJobTarget(a) || a.hasDocuments), [applications]);
  const titleById = useMemo(
    () => resolveUniqueDocumentTitles(library, locale, t("Documents without an offer")),
    [library, locale, t],
  );
  function docTitle(a: ApplicationSummary): string {
    return titleById.get(a.id) ?? documentLabel(a, t("Documents without an offer"));
  }
  const docs = useMemo(() => {
    return library
      .filter(
        (a) =>
          documentMatches(a, search, docTitle(a)) &&
          (filter === "all" ||
            (filter === "cv" && a.hasCv) ||
            (filter === "letter" && a.hasLetter) ||
            (filter === "draft" && !a.hasDocuments)),
      )
      .sort((a, b) =>
        sort === "name"
          ? docTitle(a).localeCompare(docTitle(b), locale)
          : (b.updatedAt || "").localeCompare(a.updatedAt || ""),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library, search, filter, sort, locale]);

  const paginated = useMemo(() => paginateApplications(docs, visibleLimit), [docs, visibleLimit]);
  const activeFilters = (filter !== "all" ? 1 : 0) + (sort !== "recent" ? 1 : 0);

  async function saveRename() {
    if (!editing || saving || busy) return;
    setSaving(true);
    setRenameError("");
    try {
      const result = await onRename(editing.id, editing.name);
      if (result.ok) setEditing(null);
      else setRenameError(result.error ?? tx("Enregistrement impossible. Réessayez.", "Could not save. Please retry."));
    } catch {
      setRenameError(tx("Enregistrement impossible. Votre saisie est conservée.", "Could not save. Your input is kept."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel cand-board-panel document-library">
      {/* Compact Header — contextual (?) help is unified in topbar */}
      <div className="doc-lib-header">
        <div className="doc-lib-title-row">
          <h1>{t("My documents")}</h1>
        </div>
        <button type="button" className="button button-primary small-button" disabled={busy} onClick={onCreate}>
          <Plus size={15} aria-hidden="true" />
          {t("Create documents")}
        </button>
      </div>

      {/* Single-Row Compact Toolbar */}
      <div className="doc-lib-toolbar">
        <label className="cand-search-wrap">
          <span className="visually-hidden">{t("Search")}</span>
          <Search size={15} className="cand-search-icon" aria-hidden="true" />
          <input
            dir="auto"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tx("Rechercher un document…", "Search documents…")}
          />
        </label>
        <button
          type="button"
          className={"button small-button " + (activeFilters > 0 ? "button-primary" : "button-outline")}
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen((v) => !v)}
        >
          <Filter size={14} aria-hidden="true" />
          {tx("Filtres", "Filters")}
          {activeFilters > 0 && ` (${activeFilters})`}
        </button>
      </div>

      {filtersOpen && (
        <div className="cand-filters-panel filters-collapsible">
          <label className="cand-filter-field">
            <span>{t("Document type")}</span>
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="all">{t("All documents")}</option>
              <option value="cv">CV</option>
              <option value="letter">{t("Letter")}</option>
              <option value="draft">{t("Drafts")}</option>
            </select>
          </label>
          <label className="cand-filter-field">
            <span>{t("Sort by")}</span>
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="recent">{t("Recently updated")}</option>
              <option value="name">{t("Alphabetical order")}</option>
            </select>
          </label>
          <div className="cand-view-switch" role="group" aria-label={tx("Affichage", "View")}>
            <button
              type="button"
              className={"button small-button " + (layout === "list" ? "button-primary" : "button-outline")}
              aria-pressed={layout === "list"}
              onClick={() => setLayout("list")}
            >
              <List size={14} aria-hidden="true" />
              <span>{tx("Liste", "List")}</span>
            </button>
            <button
              type="button"
              className={"button small-button " + (layout === "grid" ? "button-primary" : "button-outline")}
              aria-pressed={layout === "grid"}
              onClick={() => setLayout("grid")}
            >
              <LayoutGrid size={14} aria-hidden="true" />
              <span>{tx("Grille", "Grid")}</span>
            </button>
          </div>
        </div>
      )}

      {paginated.items.length > 0 ? (
        <>
          <ul className={"doc-lib-compact-list" + (layout === "list" ? " is-list" : "")}>
            {paginated.items.map((doc) => (
              <DocumentCompactCard
                key={doc.id}
                doc={doc}
                title={docTitle(doc)}
                locale={locale}
                busy={busy}
                isEditing={editing?.id === doc.id}
                editName={editing?.id === doc.id ? editing.name : ""}
                saving={saving}
                renameError={editing?.id === doc.id ? renameError : ""}
                t={t}
                onOpen={onOpen}
                onQuickExport={onQuickExport}
                onTrack={onTrack}
                onStartRename={(id, currentName) => {
                  setRenameError("");
                  setEditing({ id, name: currentName });
                }}
                onEditNameChange={(name) => setEditing((cur) => (cur ? { ...cur, name } : cur))}
                onSaveRename={() => void saveRename()}
                onCancelRename={() => setEditing(null)}
                onDelete={(id) => void onDelete(id)}
              />
            ))}
          </ul>

          <div className="cand-pagination">
            <span className="cand-pagination-meta" role="status">
              {tx(
                `${paginated.items.length} sur ${docs.length} dossier${docs.length > 1 ? "s" : ""}`,
                `${paginated.items.length} of ${docs.length} dossier${docs.length === 1 ? "" : "s"}`,
              )}
            </span>
            {paginated.hasMore && (
              <button
                type="button"
                className="button button-outline small-button"
                onClick={() => setVisibleLimit((v) => v + DEFAULT_APPLICATIONS_PAGE_SIZE)}
              >
                {tx(`Charger plus (${paginated.remaining} restants)`, `Load more (${paginated.remaining} left)`)}
              </button>
            )}
          </div>
        </>
      ) : (
        <EmptyState
          icon={<FileText size={21} />}
          title={library.length ? tx("Aucun document trouvé", "No matching documents") : tx("Aucun document pour l’instant", "No documents yet")}
          detail={
            library.length
              ? tx("Essayez un autre mot-clé ou réinitialisez vos filtres.", "Try another keyword or clear your filters.")
              : tx("Créez votre premier CV général ou adapté à une offre.", "Create your first general or tailored CV.")
          }
          action={library.length ? t("Clear search") : t("Create documents")}
          primary={!library.length}
          onAction={library.length ? () => onQueryChange({ ...query, search: "", filter: "all" }) : onCreate}
        />
      )}
    </section>
  );
}

export function EvaluatedOfferPicker({
  entries,
  applications,
  busy,
  currentId,
  onAdapt,
  onOpen,
}: {
  entries: HistorySummary[];
  applications: ApplicationSummary[];
  busy: boolean;
  currentId: string;
  onAdapt: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const { t, locale } = usePreferences();
  const [search, setSearch] = useState("");
  const [all, setAll] = useState(false);
  const offers = evaluatedOffers(entries, applications).filter((e) =>
    e.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  return (
    <div className="evaluated-offers">
      <h3>{t("Previously evaluated offers")}</h3>
      <p className="field-help">
        {t(
          "Adapt creates a separate draft with your current vision, document choices and layout. Open retrieves the offer's saved documents.",
        )}
      </p>
      <label className="form-field">
        <span>{t("Search offers")}</span>
        <input value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      <ul className="document-library-list">
        {(all ? offers : offers.slice(0, 3)).map((e) => (
          <li className="evaluated-offer-card" key={e.id}>
            <strong>{e.title || t("Offer")}</strong>
            <small>
              {new Date(e.createdAt).toLocaleDateString(locale)}
              {e.score !== null && <> · {e.score}/100</>}
            </small>
            <div className="evaluated-offer-actions">
              <button
                className="button button-primary"
                disabled={busy || e.applicationId === currentId}
                onClick={() => onAdapt(e.applicationId)}
              >
                {t(e.applicationId === currentId ? "Current offer dossier" : "Adapt my documents to this offer")}
              </button>
              <button
                className="button button-outline"
                disabled={busy}
                onClick={() => onOpen(e.applicationId)}
              >
                {t("Open this offer's documents")}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {offers.length > 3 && (
        <button className="text-button" onClick={() => setAll(!all)}>
          {t(all ? "Show less" : "See all")}
        </button>
      )}
      {!offers.length && <p>{t("No evaluated offers found. You can continue without an offer.")}</p>}
    </div>
  );
}
