"use client";

import { useId, useMemo, useState } from "react";
import { Copy, Pencil, Search, X } from "lucide-react";
import { usePreferences } from "@/components/preferences";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  duplicateGroupKey,
  filterSkills,
  findDuplicateSkills,
  skillCategories,
  sortSkills,
  type SkillCategoryFilter,
  type SkillSort,
} from "@/lib/career/skill-tools";
import type { Skill } from "@/lib/career/types";
import { suggestionKey } from "@/lib/suggestions";

// The skills of the profile, made manageable when there are many: search,
// category filter, sorting, and a review of likely duplicates. Duplicates are
// only merged when the user confirms each group.
export function SkillsList({
  skills,
  usage,
  onEdit,
  onRemove,
  onMerge,
}: {
  skills: Skill[];
  /** Number of experiences using a skill name. */
  usage: (name: string) => number;
  onEdit: (skill: Skill) => void;
  onRemove: (skill: Skill) => void;
  onMerge: (keepId: string, mergeIds: string[]) => void;
}) {
  const { t, locale } = usePreferences();
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<SkillCategoryFilter>(null);
  const [sort, setSort] = useState<SkillSort>("category");
  const [reviewOpen, setReviewOpen] = useState(false);
  // Groups the user chose to keep separate, for this session.
  const [keptSeparate, setKeptSeparate] = useState<string[]>([]);
  // Categories opened manually by the user; collapsed by default when browsing all categories.
  const [openCategories, setOpenCategories] = useState<string[]>([]);

  const categories = useMemo(() => skillCategories(skills, locale), [skills, locale]);
  // A category that no longer exists (after an edit or merge) falls back to all.
  const categoryValue = category === null || categories.some((entry) => suggestionKey(entry.category) === suggestionKey(category)) ? category : null;
  const shown = useMemo(() => sortSkills(filterSkills(skills, query, categoryValue), sort, locale), [skills, query, categoryValue, sort, locale]);
  const duplicates = useMemo(
    () => findDuplicateSkills(skills).filter((group) => !keptSeparate.includes(duplicateGroupKey(group))),
    [skills, keptSeparate],
  );
  // Ending a review clears its open state; later duplicates only show the banner.
  if(reviewOpen && duplicates.length===0)setReviewOpen(false);
  const filtered = Boolean(query.trim()) || categoryValue !== null;

  // Headings per category when sorted by category and every category is shown.
  const sections = sort === "category" && categoryValue === null
    ? categories.flatMap((entry) => {
        const items = shown.filter((skill) => suggestionKey(skill.category) === suggestionKey(entry.category));
        return items.length ? [{ title: entry.category || t("No category"), items }] : [];
      })
    : [{ title: "", items: shown }];

  return (
    <div className="skills-manager">
      <div className="skills-toolbar" role="search">
        <label className="skills-search" htmlFor={searchId}>
          <Search size={15} aria-hidden="true" />
          <span className="visually-hidden">{t("Search your skills")}</span>
          <input
            dir="auto"
            id={searchId}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Search your skills")}
            type="search"
            value={query}
          />
          {query.trim() && (
            <button
              aria-label={locale === "fr" ? "Effacer la recherche" : "Clear search"}
              className="mini-icon-button skills-search-clear"
              onClick={() => setQuery("")}
              type="button"
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </label>
        <label className="skills-select">
          <span>{t("Category")}</span>
          <select
            onChange={(event) => setCategory(event.target.value === "*" ? null : event.target.value)}
            value={categoryValue === null ? "*" : categoryValue}
          >
            <option value="*">{t("All categories") + ` (${skills.length.toLocaleString(locale)})`}</option>
            {categories.map((entry) => (
              <option key={entry.category || "-"} value={entry.category}>
                {(entry.category || t("No category")) + ` (${entry.count.toLocaleString(locale)})`}
              </option>
            ))}
          </select>
        </label>
        <label className="skills-select">
          <span>{t("Sort")}</span>
          <select onChange={(event) => setSort(event.target.value as SkillSort)} value={sort}>
            <option value="category">{t("By category")}</option>
            <option value="name">{t("A to Z")}</option>
            <option value="saved">{t("Order saved")}</option>
          </select>
        </label>
      </div>

      <p className="skills-result" aria-live="polite">
        {filtered
          ? (locale === "fr"
            ? `${shown.length.toLocaleString(locale)} résultat${shown.length > 1 ? "s" : ""} sur ${skills.length.toLocaleString(locale)}`
            : `${shown.length.toLocaleString(locale)} result${shown.length === 1 ? "" : "s"} of ${skills.length.toLocaleString(locale)}`)
          : (locale === "fr"
            ? `${categories.length.toLocaleString(locale)} catégories · ouvrez une catégorie ou recherchez`
            : `${categories.length.toLocaleString(locale)} categories · expand a category or search`)}
        {filtered && (
          <button className="text-button" onClick={() => { setQuery(""); setCategory(null); }} type="button">
            {locale === "fr" ? "Effacer" : "Clear"}
          </button>
        )}
      </p>

      {duplicates.length > 0 && (
        <div className="skills-duplicates" role="status">
          <Copy size={16} />
          <span>
            <strong>{t("Possible duplicates: ") + duplicates.length}</strong>
            <small>{duplicates.slice(0, 2).map((group) => group.map((skill) => skill.name).join(" / ")).join(" · ")}</small>
          </span>
          <button className="button button-outline small-button" onClick={() => setReviewOpen(true)} type="button">{t("Review")}</button>
        </div>
      )}

      {skills.some(skill => !skill.category.trim()) && <div className="skills-duplicates"><span>{skills.filter(skill => !skill.category.trim()).length} {t("skills have no category. Edit a skill to classify it.")}</span><button className="button button-outline small-button" onClick={() => { setQuery(""); setCategory(""); }} type="button">{t("Classify uncategorized skills")}</button></div>}

      {shown.length === 0 ? (
        <p className="skills-empty">{t("No skill matches your search.")}</p>
      ) : (
        sections.map((section) => {
          const isCollapsible = Boolean(section.title);
          const isOpen = Boolean(query.trim()) || openCategories.includes(section.title);
          const grid = (
            <div className="skill-grid">
              {section.items.map((skill) => (
                <div className="skill-chip" key={skill.id}>
                  <span className="skill-dot" />
                  <div>
                    <strong dir="auto">{skill.name}</strong>
                    {skill.category && sort !== "category" && <span>{skill.category}</span>}
                    {skill.notes && <span className="skill-notes" dir="auto" title={skill.notes}>{skill.notes}</span>}
                  </div>
                  <button aria-label={t("Edit ") + skill.name} className="mini-icon-button" onClick={() => onEdit(skill)} type="button">
                    <Pencil size={14} />
                  </button>
                  <button aria-label={t("Remove ") + skill.name} className="mini-icon-button remove-button" onClick={() => onRemove(skill)} type="button">
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          );
          if (!isCollapsible) {
            return (
              <section className="skills-section" key="all">
                {grid}
              </section>
            );
          }
          return (
            <details
              className="skills-section skills-category-accordion"
              key={section.title}
              open={isOpen}
              onToggle={(event) => {
                if (query.trim()) return;
                const nextOpen = event.currentTarget.open;
                setOpenCategories((current) =>
                  nextOpen
                    ? current.includes(section.title) ? current : [...current, section.title]
                    : current.filter((item) => item !== section.title),
                );
              }}
            >
              <summary className="skills-section-title">
                <span>{section.title}</span>
                <small>{section.items.length.toLocaleString(locale)}</small>
              </summary>
              {grid}
            </details>
          );
        })
      )}

      <Dialog open={reviewOpen && duplicates.length > 0} onOpenChange={setReviewOpen}>
        <DialogContent className="import-dialog" closeLabel={t("Close")}>
          <DialogHeader>
            <DialogTitle>{t("Review possible duplicates")}</DialogTitle>
            <DialogDescription>
              {t("Choose the name to keep. Experiences using the other names will use it, and notes are combined. Nothing is merged until you confirm.")}
            </DialogDescription>
          </DialogHeader>
          <div className="duplicate-groups">
            {duplicates.map((group) => (
              <DuplicateGroup
                group={group}
                key={duplicateGroupKey(group)}
                usage={usage}
                onMerge={(keepId) => onMerge(keepId, group.filter((skill) => skill.id !== keepId).map((skill) => skill.id))}
                onKeepSeparate={() => setKeptSeparate((current) => [...current, duplicateGroupKey(group)])}
              />
            ))}
          </div>
          <DialogFooter className="form-actions">
            <button className="button button-quiet" onClick={() => setReviewOpen(false)} type="button">{t("Close")}</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DuplicateGroup({
  group,
  usage,
  onMerge,
  onKeepSeparate,
}: {
  group: Skill[];
  usage: (name: string) => number;
  onMerge: (keepId: string) => void;
  onKeepSeparate: () => void;
}) {
  const { t, locale } = usePreferences();
  const name = useId();
  // The most used name is proposed first.
  const [keepId, setKeepId] = useState(() => [...group].sort((a, b) => usage(b.name) - usage(a.name))[0].id);
  return (
    <fieldset className="duplicate-group">
      <legend>{t("Name to keep")}</legend>
      {group.map((skill) => {
        const used = usage(skill.name);
        return (
          <label className="check-row" key={skill.id}>
            <input checked={keepId === skill.id} name={name} onChange={() => setKeepId(skill.id)} type="radio" />
            <span>
              <strong>{skill.name}</strong>
              <small>
                {[skill.category, used ? t("Used in experiences: ") + used.toLocaleString(locale) : t("Not used in an experience")].filter(Boolean).join(" · ")}
              </small>
            </span>
          </label>
        );
      })}
      <div className="duplicate-actions">
        <button className="button button-primary small-button" onClick={() => onMerge(keepId)} type="button">{t("Merge")}</button>
        <button className="button button-quiet small-button" onClick={onKeepSeparate} type="button">{t("Keep separate")}</button>
      </div>
    </fieldset>
  );
}
