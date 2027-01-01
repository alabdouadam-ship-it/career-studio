"use client";
import { useState } from "react";
import { LayoutGrid, List, Pencil, Trash2 } from "lucide-react";
import { usePreferences } from "@/components/preferences";
import { hasJobTarget, type ApplicationSummary } from "@/lib/career/applications";
import type { HistorySummary } from "@/lib/career/history";
import { documentLabel, documentMatches, evaluatedOffers } from "@/lib/career/library";

export type LibraryQuery = { search: string; filter: string; sort: string };

export function DocumentLibrary({
  query,
  onQueryChange,
  applications,
  onOpen,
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
  onTrack: (id: string) => void;
  onCreate: () => void;
  onRename: (id: string, name: string) => Promise<{ ok: boolean; error?: string }>;
  busy: boolean;
}) {
  const { t, locale } = usePreferences();
  const fr = locale === "fr";
  const { search, filter, sort } = query;
  const setSearch = (search: string) => onQueryChange({ ...query, search });
  const setFilter = (filter: string) => onQueryChange({ ...query, filter });
  const setSort = (sort: string) => onQueryChange({ ...query, sort });
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [renameError, setRenameError] = useState("");

  function docTitle(a: ApplicationSummary): string {
    if (a.name?.trim() || a.jobTitle?.trim() || a.company?.trim()) {
      return documentLabel(a, t("Documents without an offer"));
    }
    if (a.updatedAt) {
      const dateStr = new Date(a.updatedAt).toLocaleDateString(locale);
      return fr ? `CV général · ${dateStr}` : `General CV · ${dateStr}`;
    }
    return t("Documents without an offer");
  }

  const library = applications.filter((a) => !hasJobTarget(a) || a.hasDocuments);
  const docs = library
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

  const countText = fr
    ? docs.length <= 1
      ? `${docs.length} dossier trouvé`
      : `${docs.length} dossiers trouvés`
    : docs.length === 1
      ? "1 dossier found"
      : `${docs.length} dossiers found`;

  return (
    <section className="panel document-library">
      <div className="calendar-heading">
        <h1>{t("My documents")}</h1>
        <button className="button button-primary" disabled={busy} onClick={onCreate}>
          {t("Create documents")}
        </button>
      </div>
      <p>{t("Documents grouped by application. Open a dossier to find its CV and cover letter.")}</p>
      <label className="form-field">
        <span>{t("Search")}</span>
        <input dir="auto" type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      <details className="filters-collapsible">
        <summary>
          <span>{fr ? "Filtres et tri" : "Filters & sort"}</span>
          {(filter !== "all" || sort !== "recent") && (
            <small className="filters-active-pill">{fr ? "Actifs" : "Active"}</small>
          )}
        </summary>
        <div className="library-filters">
          <label className="form-field">
            <span>{t("Document type")}</span>
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="all">{t("All documents")}</option>
              <option value="cv">CV</option>
              <option value="letter">{t("Letter")}</option>
              <option value="draft">{t("Drafts")}</option>
            </select>
          </label>
          <label className="form-field">
            <span>{t("Sort by")}</span>
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="recent">{t("Recently updated")}</option>
              <option value="name">{t("Alphabetical order")}</option>
            </select>
          </label>
          <div className="library-layout-toggle" role="group" aria-label={fr ? "Affichage" : "View"}>
            <button
              type="button"
              className={"button button-outline small-button" + (layout === "grid" ? " is-active" : "")}
              aria-pressed={layout === "grid"}
              onClick={() => setLayout("grid")}
            >
              <LayoutGrid size={14} aria-hidden="true" />
              <span>{fr ? "Grille" : "Grid"}</span>
            </button>
            <button
              type="button"
              className={"button button-outline small-button" + (layout === "list" ? " is-active" : "")}
              aria-pressed={layout === "list"}
              onClick={() => setLayout("list")}
            >
              <List size={14} aria-hidden="true" />
              <span>{fr ? "Liste" : "List"}</span>
            </button>
          </div>
        </div>
      </details>
      <p role="status" className="library-count">
        {countText}
      </p>
      <ul className={"document-library-list" + (layout === "list" ? " is-list" : "")}>
        {docs.map((a) => {
          const title = docTitle(a);
          return (
            <li className="doc-card" key={a.id}>
              <button
                type="button"
                className="doc-card-open"
                disabled={busy}
                onClick={() => onOpen(a.id)}
              >
                <div className="doc-card-top">
                  <strong>{title}</strong>
                  <span className="document-types">
                    {a.hasCv && <span className="doc-badge">CV</span>}
                    {a.hasLetter && <span className="doc-badge">{t("Letter")}</span>}
                    {!a.hasDocuments && <span className="doc-badge is-draft">{t("Draft")}</span>}
                  </span>
                </div>
                <div className="doc-card-meta">
                  <span>{t(hasJobTarget(a) ? "Documents for an offer" : "Without an offer")}</span>
                  {a.updatedAt && (
                    <small>
                      {t("Updated: ")}
                      {new Date(a.updatedAt).toLocaleDateString(locale)}
                    </small>
                  )}
                </div>
              </button>

              {editing?.id === a.id ? (
                <form
                  className="library-rename"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (saving || busy) return;
                    setSaving(true);
                    setRenameError("");
                    try {
                      const result = await onRename(a.id, editing.name);
                      if (result.ok) setEditing(null);
                      else
                        setRenameError(
                          result.error ??
                            (fr ? "Enregistrement impossible. Réessayez." : "Could not save. Please retry."),
                        );
                    } catch {
                      setRenameError(
                        fr
                          ? "Enregistrement impossible. Votre saisie est conservée."
                          : "Could not save. Your input is kept.",
                      );
                    } finally {
                      setSaving(false);
                    }
                  }}
                >
                  <input
                    disabled={saving}
                    aria-label={t("Document name")}
                    value={editing.name}
                    maxLength={120}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    autoFocus
                  />
                  <button
                    className="button button-primary small-button"
                    disabled={saving || busy || !editing.name.trim()}
                  >
                    {t("Save")}
                  </button>
                  <button
                    type="button"
                    className="button button-quiet small-button"
                    disabled={saving}
                    onClick={() => setEditing(null)}
                  >
                    {t("Cancel")}
                  </button>
                  {renameError && (
                    <p role="alert" className="inline-error">
                      {renameError}
                    </p>
                  )}
                </form>
              ) : (
                <div className="doc-card-footer">
                  <div className="library-document-actions" aria-label={title}>
                    {a.hasCv && (
                      <button
                        type="button"
                        className="button button-outline small-button"
                        disabled={busy}
                        onClick={() => onOpen(a.id, "cv")}
                      >
                        {t("Open CV")}
                      </button>
                    )}
                    {a.hasLetter && (
                      <button
                        type="button"
                        className="button button-outline small-button"
                        disabled={busy}
                        onClick={() => onOpen(a.id, "letter")}
                      >
                        {t("Open cover letter")}
                      </button>
                    )}
                    {!a.hasDocuments && (
                      <button
                        type="button"
                        className="button button-outline small-button"
                        disabled={busy}
                        onClick={() => onOpen(a.id)}
                      >
                        {t("Continue draft")}
                      </button>
                    )}
                    {hasJobTarget(a) && (
                      <button
                        type="button"
                        className="button button-quiet small-button"
                        disabled={busy}
                        onClick={() => onTrack(a.id)}
                      >
                        {t("Application tracker")}
                      </button>
                    )}
                  </div>
                  <div className="doc-card-secondary">
                    <button
                      type="button"
                      className="button button-quiet small-button"
                      disabled={busy || saving}
                      aria-label={t("Rename")}
                      title={t("Rename")}
                      onClick={() => {
                        setRenameError("");
                        setEditing({ id: a.id, name: a.name || title });
                      }}
                    >
                      <Pencil size={13} aria-hidden="true" />
                      <span>{t("Rename")}</span>
                    </button>
                    <button
                      type="button"
                      className="button button-danger-outline small-button"
                      disabled={busy || saving}
                      aria-label={t(hasJobTarget(a) ? "Delete this application" : "Delete document")}
                      title={t(hasJobTarget(a) ? "Delete this application" : "Delete document")}
                      onClick={() => void onDelete(a.id)}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!docs.length && (
        <p role="status">
          {t(
            library.length
              ? "No documents match your search."
              : "No documents yet. Create a CV or cover letter from your profile, without a job offer.",
          )}
          {library.length > 0 && (
            <button
              className="text-button"
              onClick={() => {
                onQueryChange({ ...query, search: "", filter: "all" });
              }}
            >
              {t("Clear search")}
            </button>
          )}
        </p>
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
