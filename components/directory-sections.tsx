"use client";
import { addShowcaseExperience, visibleDraftSections, type DraftSection } from "@/lib/showcase-draft";
import { useEffect, useState } from "react";
import { BriefcaseBusiness, ChevronUp, ChevronDown } from "lucide-react";
import type { DirectoryBody } from "@/lib/directory";
import { usePreferences } from "./preferences";

type Section = DirectoryBody["sections"][number];

export function DirectorySections({
  sections,
  onChange,
  sectionIdPrefix,
  onNavigationChange,
  initialDraft,
  onDraftChange,
  activeSectionIndex,
  onActiveSectionChange,
}: {
  initialDraft?: DraftSection[];
  onDraftChange?: (draft: DraftSection[]) => void;
  sectionIdPrefix?: string;
  onNavigationChange?: (headings: string[]) => void;
  sections: Section[];
  onChange: (sections: Section[]) => void;
  /** Controlled single-open accordion index (null = all collapsed). */
  activeSectionIndex?: number | null;
  onActiveSectionChange?: (index: number | null) => void;
}) {
  const { locale } = usePreferences();
  const t = (a: string, b: string) => (locale === "fr" ? a : b);
  // Hidden content stays only in this editor; published payload contains visible items exclusively.
  const [draft, setDraft] = useState(
    () => initialDraft ?? sections.map((s) => ({ ...s, visible: true, items: s.items?.map((i) => ({ ...i, visible: true })) })),
  );
  const [internalOpen, setInternalOpen] = useState<number | null>(null);
  const [newExperience, setNewExperience] = useState<string | null>(null);
  const openIndex = activeSectionIndex !== undefined ? activeSectionIndex : internalOpen;
  const setOpenIndex = (next: number | null) => {
    setInternalOpen(next);
    onActiveSectionChange?.(next);
  };
  const [sectionFilters, setSectionFilters] = useState<Record<number, string>>({});
  const navigation = JSON.stringify(draft.map((s) => s.heading));
  useEffect(() => {
    onNavigationChange?.(JSON.parse(navigation) as string[]);
  }, [navigation, onNavigationChange]);

  function commit(next: typeof draft) {
    setDraft(next);
    onDraftChange?.(next);
    onChange(visibleDraftSections(next));
  }
  function move(index: number, delta: number) {
    const next = [...draft];
    [next[index], next[index + delta]] = [next[index + delta], next[index]];
    if (openIndex === index) setOpenIndex(index + delta);
    else if (openIndex === index + delta) setOpenIndex(index);
    commit(next);
  }

  return (
    <div className="directory-section-builder">
      <h3>{t("2. Choisir et organiser mon parcours", "2. Select and arrange my background")}</h3>
      <p>
        {t(
          "Ouvrez une seule rubrique à la fois depuis l’index. Vos sélections restent privées jusqu’à la publication.",
          "Open one section at a time from the index. Your selections stay private until you publish.",
        )}
      </p>
      <button
        type="button"
        className="button button-outline"
        disabled={(draft.find((s) => s.heading === "Expériences")?.items?.length ?? 0) >= 500}
        onClick={() => {
          const next = addShowcaseExperience(draft, t("Nouvelle expérience", "New experience"));
          setNewExperience("Expériences");
          const expIdx = next.findIndex((s) => s.heading === "Expériences");
          if (expIdx >= 0) setOpenIndex(expIdx);
          commit(next);
        }}
      >
        {t("Ajouter une expérience à ma vitrine", "Add an experience to my showcase")}
      </button>

      {draft.map((s, n) => {
        const totalItems = s.items?.length ?? 0;
        const visibleItems = s.items ? s.items.filter((it) => it.visible).length : s.visible ? 1 : 0;
        const filterQuery = (sectionFilters[n] ?? "").trim().toLocaleLowerCase();
        const isOpen = openIndex === n;
        return (
          <details
            id={sectionIdPrefix ? sectionIdPrefix + n : undefined}
            tabIndex={-1}
            className="directory-section-edit directory-section-accordion"
            key={n}
            open={isOpen}
          >
            <summary
              className="directory-section-summary"
              onClick={(e) => {
                e.preventDefault();
                setOpenIndex(isOpen ? null : n);
              }}
            >
              <label onClick={(e) => e.stopPropagation()}>
                <input
                  type="checkbox"
                  checked={s.visible}
                  onChange={(e) => commit(draft.map((v, k) => (k === n ? { ...v, visible: e.target.checked } : v)))}
                />
                <strong>{s.heading}</strong>
              </label>
              <span className="directory-section-count">
                {!s.visible
                  ? t("Masquée", "Hidden")
                  : totalItems > 0
                    ? `${visibleItems}/${totalItems} ${t("visibles", "visible")}`
                    : t("Visible", "Visible")}
              </span>
              <span className="directory-section-reorder" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  className="button button-outline small-button"
                  disabled={!n}
                  onClick={() => move(n, -1)}
                  aria-label={t("Monter la section ", "Move section up ") + s.heading}
                >
                  <ChevronUp size={15} />
                </button>
                <button
                  type="button"
                  className="button button-outline small-button"
                  disabled={n === draft.length - 1}
                  onClick={() => move(n, 1)}
                  aria-label={t("Descendre la section ", "Move section down ") + s.heading}
                >
                  <ChevronDown size={15} />
                </button>
              </span>
            </summary>

            {!s.visible ? (
              <p className="field-help">{t("Section masquée — ne sera pas publiée.", "Hidden section — will not be published.")}</p>
            ) : (
              <div className="directory-section-body">
                {totalItems > 10 && (
                  <input
                    type="search"
                    className="directory-section-filter"
                    value={sectionFilters[n] ?? ""}
                    onChange={(e) => setSectionFilters((prev) => ({ ...prev, [n]: e.target.value }))}
                    placeholder={t("Filtrer dans cette section…", "Filter in this section…")}
                    aria-label={t("Filtrer ", "Filter ") + s.heading}
                  />
                )}
                <div className={s.heading === "Compétences" ? "directory-skills-grid" : ""}>
                  {s.items ? (
                    s.items.map((item, i) => {
                      if (
                        filterQuery &&
                        !`${item.heading} ${item.company ?? ""} ${item.text}`.toLocaleLowerCase().includes(filterQuery)
                      ) {
                        return null;
                      }
                      return (
                        <article className="directory-record" key={i}>
                          <BriefcaseBusiness size={20} aria-hidden="true" />
                          <div>
                            <label>
                              <input
                                type="checkbox"
                                checked={item.visible}
                                onChange={(e) =>
                                  commit(
                                    draft.map((v, k) =>
                                      k === n
                                        ? { ...v, items: v.items?.map((it, j) => (j === i ? { ...it, visible: e.target.checked } : it)) }
                                        : v,
                                    ),
                                  )
                                }
                              />
                              <strong>{item.heading}</strong>
                            </label>
                            {item.company && (
                              <p>
                                <strong>{item.company}</strong>
                              </p>
                            )}
                            {item.location && <p>{item.location}</p>}
                            {(item.startDate || item.endDate) && (
                              <p className="directory-experience-dates">
                                {item.startDate} — {item.endDate}
                              </p>
                            )}
                            {item.text && <p className="directory-prose">{item.text}</p>}
                            {!!item.skills?.length && (
                              <div className="directory-skill-badges">
                                {item.skills.map((skill, j) => (
                                  <span key={j}>{skill}</span>
                                ))}
                              </div>
                            )}
                            <details open={s.heading === newExperience && i === 0 ? true : undefined}>
                              <summary>{t("Modifier les informations", "Edit details")}</summary>
                              <input
                                autoFocus={s.heading === newExperience && i === 0}
                                aria-label={t("Intitulé", "Title")}
                                maxLength={300}
                                value={item.heading}
                                onChange={(e) =>
                                  commit(
                                    draft.map((v, k) =>
                                      k === n
                                        ? { ...v, items: v.items?.map((it, j) => (j === i ? { ...it, heading: e.target.value } : it)) }
                                        : v,
                                    ),
                                  )
                                }
                              />
                              {item.company !== undefined &&
                                (["company", "location", "startDate", "endDate"] as const).map((field, k) => (
                                  <label key={field}>
                                    {t(["Entreprise", "Lieu", "Début", "Fin"][k], ["Company", "Location", "Start", "End"][k])}
                                    <input
                                      maxLength={field.includes("Date") ? 60 : 200}
                                      value={item[field] ?? ""}
                                      onChange={(e) =>
                                        commit(
                                          draft.map((v, kIdx) =>
                                            kIdx === n
                                              ? {
                                                  ...v,
                                                  items: v.items?.map((it, j) => (j === i ? { ...it, [field]: e.target.value } : it)),
                                                }
                                              : v,
                                          ),
                                        )
                                      }
                                    />
                                  </label>
                                ))}
                              <textarea
                                aria-label={t("Description", "Description")}
                                rows={4}
                                maxLength={8000}
                                value={item.text}
                                onChange={(e) =>
                                  commit(
                                    draft.map((v, k) =>
                                      k === n
                                        ? { ...v, items: v.items?.map((it, j) => (j === i ? { ...it, text: e.target.value } : it)) }
                                        : v,
                                    ),
                                  )
                                }
                              />
                              {item.company !== undefined && (
                                <label>
                                  {t("Compétences utilisées — une par ligne", "Skills used — one per line")}
                                  <textarea
                                    rows={3}
                                    value={(item.skills ?? []).join("\n")}
                                    onChange={(e) => {
                                      const skills = e.target.value
                                        .split("\n")
                                        .slice(0, 500)
                                        .map((value) => value.slice(0, 120));
                                      commit(
                                        draft.map((v, k) =>
                                          k === n
                                            ? { ...v, items: v.items?.map((it, j) => (j === i ? { ...it, skills } : it)) }
                                            : v,
                                        ),
                                      );
                                    }}
                                  />
                                </label>
                              )}
                            </details>
                            <div className="recruiter-actions">
                              {[-1, 1].map((delta) => (
                                <button
                                  key={delta}
                                  type="button"
                                  className="button button-outline small-button"
                                  disabled={i + delta < 0 || i + delta >= (s.items?.length ?? 0)}
                                  onClick={() => {
                                    const items = [...s.items!];
                                    [items[i], items[i + delta]] = [items[i + delta], items[i]];
                                    commit(draft.map((v, k) => (k === n ? { ...v, items } : v)));
                                  }}
                                >
                                  {t(delta < 0 ? "Monter" : "Descendre", delta < 0 ? "Move up" : "Move down")}
                                </button>
                              ))}
                            </div>
                          </div>
                        </article>
                      );
                    })
                  ) : (
                    <textarea
                      aria-label={s.heading}
                      rows={5}
                      value={s.text}
                      onChange={(e) => commit(draft.map((v, k) => (k === n ? { ...v, text: e.target.value } : v)))}
                    />
                  )}
                </div>
              </div>
            )}
          </details>
        );
      })}
    </div>
  );
}
