"use client";

import { usePreferences } from "@/components/preferences";
import {
  IMPORT_SECTIONS,
  normalizeText,
  originOf,
  planCounts,
  withImportMode,
  type ImportMode,
  type ImportPlan,
  type ImportSection,
  type PlanItem,
  type RecordOf,
} from "@/lib/career/import-merge";

const SECTION_TITLES: Record<ImportSection, string> = {
  experiences: "Experience",
  education: "Education",
  skills: "Skills",
  credentials: "Certificates",
  hobbies: "Hobbies & interests",
};

const MODES: Array<{ value: ImportMode; title: string; detail: string }> = [
  { value: "merge", title: "Merge with my profile", detail: "Adds what is new and updates items from earlier CVs you never edited. Nothing is removed." },
  { value: "replace", title: "Replace what came from my earlier CVs", detail: "Like merge, and removes items from earlier CVs that you never edited. Items you typed or edited are kept." },
  { value: "scratch", title: "Start from scratch", detail: "Keeps only what is in this CV. Your contact details, summary, applications, and history are kept." },
];

const STATUS_LABELS: Record<PlanItem<unknown>["status"], string> = {
  new: "New",
  same: "Already in your profile",
  changed: "Updated in the CV",
  similar: "Possibly the same",
  existing: "Only in your profile",
};

const ORIGIN_LABELS = { manual: "Added by you", edited: "Edited by you", imported: "From an earlier CV" } as const;

function title<K extends ImportSection>(section: K, item: RecordOf[K]): string {
  const record = item as RecordOf[ImportSection];
  switch (section) {
    case "experiences": {
      const value = record as RecordOf["experiences"];
      return [value.role, value.company].filter(Boolean).join(" · ");
    }
    case "education": {
      const value = record as RecordOf["education"];
      return [value.qualification, value.institution].filter(Boolean).join(" · ");
    }
    default:
      return (record as { name: string }).name;
  }
}

function detail<K extends ImportSection>(section: K, item: RecordOf[K]): string {
  if (section === "experiences" || section === "education") {
    const value = item as RecordOf["experiences"] | RecordOf["education"];
    const current = "current" in value && value.current;
    return [value.startDate, current ? "…" : value.endDate].filter(Boolean).join(" – ");
  }
  if (section === "credentials") {
    const value = item as RecordOf["credentials"];
    return [value.issuer, value.issueDate].filter(Boolean).join(" · ");
  }
  if (section === "skills") return (item as RecordOf["skills"]).category;
  return (item as RecordOf["hobbies"]).details;
}

export function ImportReview({
  plan,
  showModes,
  onChange,
}: {
  plan: ImportPlan;
  /** Hidden when the profile had no records: every item is simply new. */
  showModes: boolean;
  onChange: (plan: ImportPlan) => void;
}) {
  const { t } = usePreferences();

  function setDecision<K extends ImportSection>(section: K, index: number, decision: PlanItem<RecordOf[K]>["decision"]) {
    const items = plan.sections[section].map((item, position) =>
      position === index ? ({ ...item, decision } as PlanItem<RecordOf[K]>) : item,
    );
    onChange({ ...plan, sections: { ...plan.sections, [section]: items } });
  }

  function setAll<K extends ImportSection>(section: K, include: boolean) {
    const items = plan.sections[section].map((item) => {
      if (item.status === "new") return { ...item, decision: include ? "add" : "skip" };
      if (item.status === "existing") return { ...item, decision: include ? "keep" : "remove" };
      return item;
    }) as PlanItem<RecordOf[K]>[];
    onChange({ ...plan, sections: { ...plan.sections, [section]: items } });
  }

  return (
    <div className="import-plan">
      {showModes && (
        <fieldset className="import-modes">
          <legend>{t("Your profile already has information. How should this CV be used?")}</legend>
          {MODES.map((mode) => (
            <label className={"import-mode" + (plan.mode === mode.value ? " selected" : "")} key={mode.value}>
              <input
                checked={plan.mode === mode.value}
                name="import-mode"
                onChange={() => onChange(withImportMode(plan, mode.value))}
                type="radio"
              />
              <span>
                <strong>{t(mode.title)}{mode.value === "merge" && <em> · {t("Recommended")}</em>}</strong>
                <small>{t(mode.detail)}</small>
              </span>
            </label>
          ))}
        </fieldset>
      )}

      {IMPORT_SECTIONS.map((section) => {
        const items = plan.sections[section] as PlanItem<RecordOf[typeof section]>[];
        if (!items.length) return null;
        const counts = planCounts(items);
        const summary = [
          counts.added && `${counts.added} ${t("added")}`,
          counts.updated && `${counts.updated} ${t("updated")}`,
          counts.removed && `${counts.removed} ${t("removed")}`,
          counts.kept && `${counts.kept} ${t("unchanged")}`,
        ].filter(Boolean).join(" · ");
        // Short, uneventful lists stay closed; sections with removals or updates open.
        const open = counts.removed > 0 || counts.updated > 0 || items.some((item) => item.status === "similar");
        return (
          <details className="import-plan-section" key={section} open={open}>
            <summary>
              <strong>{t(SECTION_TITLES[section])}</strong>
              <span>{summary}</span>
            </summary>
            <div className="import-plan-tools">
              <button className="text-button" onClick={() => setAll(section, true)} type="button">{t("Keep and add all")}</button>
              {showModes && <button className="text-button" onClick={() => setAll(section, false)} type="button">{t("Skip new and remove others")}</button>}
            </div>
            <ul>
              {items.map((item, index) => {
                const record = item.status === "new" ? item.incoming : item.existing;
                const origin = item.status === "new" ? null : originOf(item.existing);
                const incomingTitle = item.status !== "new" && item.status !== "existing" ? title(section, item.incoming) : "";
                const recordTitle = title(section, record) || t("Untitled item");
                return (
                  <li className={"import-plan-item status-" + item.status + " decision-" + item.decision} key={record.id + index}>
                    <div className="import-plan-text">
                      <strong>{recordTitle}</strong>
                      <small>
                        {[t(STATUS_LABELS[item.status]), origin && t(ORIGIN_LABELS[origin]), detail(section, record)].filter(Boolean).join(" · ")}
                      </small>
                      {incomingTitle && normalizeText(incomingTitle) !== normalizeText(recordTitle) && (
                        <small className="import-plan-cv">{t("In the CV:")} {incomingTitle}</small>
                      )}
                    </div>
                    <select
                      aria-label={t("Choice for") + " " + recordTitle}
                      onChange={(event) => setDecision(section, index, event.target.value as PlanItem<RecordOf[typeof section]>["decision"])}
                      value={item.decision}
                    >
                      {item.status === "new" && (
                        <>
                          <option value="add">{t("Add")}</option>
                          <option value="skip">{t("Skip")}</option>
                        </>
                      )}
                      {item.status === "existing" && (
                        <>
                          <option value="keep">{t("Keep")}</option>
                          <option value="remove">{t("Remove")}</option>
                        </>
                      )}
                      {(item.status === "same" || item.status === "changed" || item.status === "similar") && (
                        <>
                          <option value="keep">{t(item.status === "same" ? "Keep" : "Keep mine (fill empty fields)")}</option>
                          {item.status !== "same" && <option value="cv">{t("Take the CV version")}</option>}
                          {item.status === "same" && <option value="cv">{t("Keep (link to this CV)")}</option>}
                          {item.status === "similar" && <option value="separate">{t("Not the same: add both")}</option>}
                        </>
                      )}
                    </select>
                  </li>
                );
              })}
            </ul>
          </details>
        );
      })}
    </div>
  );
}
