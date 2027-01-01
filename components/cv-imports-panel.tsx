"use client";

import { useState } from "react";
import { FileText, LoaderCircle, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePreferences } from "@/components/preferences";
import { loadCvImportText } from "@/app/actions/imports";
import type { CvImportSummary } from "@/lib/career/types";

/** Every imported CV with its date and file name. The files themselves are not stored. */
export function CvImportsPanel({
  imports,
  itemCounts,
  onDelete,
}: {
  imports: CvImportSummary[];
  /** Profile items still linked to each import. */
  itemCounts: Map<string, number>;
  onDelete: (id: string, removeUneditedItems: boolean) => Promise<void>;
}) {
  const { t, locale } = usePreferences();
  const [confirming, setConfirming] = useState("");
  const [busy, setBusy] = useState("");
  const [viewing, setViewing] = useState<{ item: CvImportSummary; text: string; unassignedText: string } | null>(null);
  const [error, setError] = useState("");
  const date = (value: string) => {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime())
      ? ""
      : parsed.toLocaleString(locale === "fr" ? "fr-FR" : "en-GB", { dateStyle: "medium", timeStyle: "short" });
  };

  async function view(item: CvImportSummary) {
    setBusy(item.id);
    setError("");
    const result = await loadCvImportText(item.id).catch(() => null);
    setBusy("");
    if (result) setViewing({ item, ...result });
    else setError("This import could not be opened.");
  }

  async function remove(id: string, removeUneditedItems: boolean) {
    setBusy(id);
    setConfirming("");
    await onDelete(id, removeUneditedItems);
    setBusy("");
  }

  return (
    <section className="panel settings-card cv-imports-card">
      <div className="settings-card-icon"><FileText size={19} /></div>
      <div className="eyebrow">{t("IMPORTED CVS")}</div>
      <h2>{t("Your imported CVs")}</h2>
      <p>{t("Each import keeps its date, file name, and extracted text. The file itself is not stored.")}</p>
      <p className="field-help">
        {locale === "fr"
          ? "Supprimer uniquement l’import efface immédiatement le texte brut extrait (extracted_text / unassigned_text) tout en conservant vos expériences et compétences déjà enregistrées dans votre profil. Les sauvegardes techniques suivent la durée de rétention documentée."
          : "Deleting the import only immediately removes the stored raw extracted text while keeping all structured experiences and skills in your profile. Technical backups follow the documented retention policy."}
      </p>
      {error && <p className="inline-error" role="alert">{t(error)}</p>}
      {imports.length ? (
        <ul className="cv-imports-list">
          {imports.map((item) => {
            const count = itemCounts.get(item.id) ?? 0;
            return (
              <li key={item.id}>
                <div className="cv-import-text">
                  <strong title={item.fileName}>{item.fileName || t("Untitled file")}</strong>
                  <small>
                    {[date(item.createdAt), t(item.method === "ai" ? "Sorted by AI" : "Basic detection"), `${count} ${t(count === 1 ? "item in your profile" : "items in your profile")}`].filter(Boolean).join(" · ")}
                  </small>
                </div>
                {confirming === item.id ? (
                  <div className="cv-import-confirm" role="group" aria-label={t("Delete this import")}>
                    <button className="button button-danger-outline small-button" onClick={() => remove(item.id, true)} type="button">
                      {t("Delete with its unedited items")}
                    </button>
                    <button className="button button-outline small-button" onClick={() => remove(item.id, false)} type="button">
                      {t("Delete the import only")}
                    </button>
                    <button className="button button-quiet small-button" onClick={() => setConfirming("")} type="button">{t("Cancel")}</button>
                  </div>
                ) : (
                  <div className="cv-import-actions">
                    <button className="button button-outline small-button" disabled={busy === item.id} onClick={() => view(item)} type="button">
                      {busy === item.id ? <LoaderCircle className="spin" size={14} /> : <FileText size={14} />} {t("View text")}
                    </button>
                    <button className="button button-quiet small-button" disabled={busy === item.id} onClick={() => setConfirming(item.id)} type="button">
                      <X size={14} /> {t("Delete")}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="cv-imports-empty">{t("No CV imported yet.")}</p>
      )}

      <Dialog open={Boolean(viewing)} onOpenChange={(open) => !open && setViewing(null)}>
        <DialogContent className="import-dialog" closeLabel={t("Close")}>
          {viewing && (
            <>
              <DialogHeader>
                <DialogTitle>{viewing.item.fileName || t("Untitled file")}</DialogTitle>
                <DialogDescription>{date(viewing.item.createdAt)}</DialogDescription>
              </DialogHeader>
              {viewing.unassignedText && (
                <details className="source-text" open>
                  <summary>{t("Text not attached to any item")}</summary>
                  <pre>{viewing.unassignedText}</pre>
                </details>
              )}
              <details className="source-text" open={!viewing.unassignedText}>
                <summary>{t("View extracted CV text")}</summary>
                <pre>{viewing.text}</pre>
              </details>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
