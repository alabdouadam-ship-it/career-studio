"use client";
import { usePreferences } from "@/components/preferences";
import type { ExportWarning } from "@/lib/career/pre-export";
const groups = ["Contact details", "Information to confirm", "Document freshness", "Recipient", "Document length"];
function group(w: ExportWarning) {
  if (w.action === "contact") return 0;
  if (w.id.includes("confirmations") || w.id.includes("placeholders")) return 1;
  if (w.id.includes("outdated")) return 2;
  if (w.id.includes("company")) return 3;
  return 4;
}
export function DocumentChecklist({ warnings, onFix }: { warnings: ExportWarning[]; onFix?: (warning: ExportWarning) => void }) {
  const { t } = usePreferences();
  return <div className="document-checklist">
    {!warnings.length && <p className="document-check-clear">{t("No issue detected by these checks. Please read the final document; this is not a verification of its accuracy.")}</p>}
    {groups.map((title, index) => {
      const items = warnings.filter(w => group(w) === index);
      return items.length ? <section key={title}><h3>{t(title)} <span>({items.length})</span></h3><ul className="export-check-list">{items.map(w => <li key={w.id}><div><strong>{t(w.message)}</strong>{w.pages && <p>{t("Estimated A4 pages: ")}{w.pages}</p>}{w.detail && <p>{t(w.detail.label)}<span className="export-check-detail">{w.detail.value}</span></p>}</div>{onFix && <button type="button" className="button button-outline small-button" onClick={() => onFix(w)}>{t(w.action === "contact" ? "Edit contact details" : w.action === "cv" ? "Review CV" : "Review letter")}</button>}</li>)}</ul></section> : null;
    })}
  </div>;
}
