"use client";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { usePreferences } from "@/components/preferences";
import { listVersions, previewVersion, restoreVersion } from "@/app/actions/versions";
import { VERSION_LABELS, versionFields, type VersionEntity, type VersionPreview, type VersionSummary } from "@/lib/career/versions";

export function VersionHistory({ canRestore, onClose }: { canRestore: boolean; onClose: () => void }) {
  const { t, locale } = usePreferences();
  const [entity, setEntity] = useState<VersionEntity | "">("");
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<VersionSummary[]>([]);
  const [more, setMore] = useState(false);
  const [preview, setPreview] = useState<VersionPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    void listVersions({ entity: entity || undefined, page }).then((result) => {
      if (!active) return;
      if (result.ok) { setItems(result.items); setMore(result.more); } else setError(result.error);
    }).catch(() => { if (active) setError("Version history is unavailable. Check your connection and the database migration."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [entity, page, refresh]);
  async function inspect(id: string) {
    setBusy(true); setError(""); setPreview(null);
    try { const result = await previewVersion(id); if (result.ok) setPreview(result.preview); else setError(result.error); }
    catch { setError("Version history is unavailable. Check your connection and the database migration."); }
    finally { setBusy(false); }
  }
  async function restore() {
    if (!preview || !canRestore || !window.confirm(t("Restore this version? The current saved version remains in history. The page will reload."))) return;
    setBusy(true); setError("");
    try {
      const result = await restoreVersion({ id: preview.version.id, revision: preview.revision });
      if (result.ok) { window.location.reload(); return; }
      setError(result.error); setPreview(null);
    } catch { setError("Version history is unavailable. Check your connection and the database migration."); }
    setBusy(false);
  }
  function restart() { setLoading(true); setError(""); setPreview(null); setRefresh((value) => value + 1); }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}><DialogContent className="version-history-dialog" closeLabel={t("Close")}>
    <DialogHeader><DialogTitle>{t("Version history")}</DialogTitle><DialogDescription>{t("The latest 50 saved versions per item are kept from activation onward. Unsaved edits and deleted items are not recoverable here.")}</DialogDescription></DialogHeader>
    <p className="field-help">{t("Restore profile fields, an experience description, or a candidature’s CV and letter with their layout. Skills, job details, tracking and public sharing links stay unchanged.")}</p>
    <p className="field-help">{t("A restored CV uses the current profile. Its source experiences are not restored automatically.")}</p>
    <div className="voice-actions"><label>{t("Filter")} <select disabled={busy} value={entity} onChange={(event) => { setEntity(event.target.value as VersionEntity | ""); setPage(0); restart(); }}><option value="">{t("All")}</option>{Object.entries(VERSION_LABELS).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}</select></label><button className="button button-outline small-button" disabled={busy || loading} onClick={restart}>{t("Refresh")}</button></div>
    {error && <p role="alert" className="inline-error">{t(error)}</p>}
    <p role="status" aria-atomic="true">{loading ? t("Loading…") : ""}</p>
    {!loading && <ul className="version-list">{items.map((item) => <li key={item.id}><button disabled={busy} className="button button-outline" aria-pressed={preview?.version.id === item.id} onClick={() => void inspect(item.id)}><span><strong>{item.label || t(VERSION_LABELS[item.entity])}</strong> · {t(VERSION_LABELS[item.entity])}<br /><time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString(locale)}</time></span></button></li>)}</ul>}
    {!loading && !error && items.length === 0 && <p>{t("No versions yet. History starts with your next saved changes after the migration is applied.")}</p>}
    <div className="voice-actions"><button className="button button-quiet" disabled={busy || loading || page === 0} onClick={() => { setPage(page - 1); restart(); }}>{t("Previous")}</button><button className="button button-quiet" disabled={busy || loading || !more} onClick={() => { setPage(page + 1); restart(); }}>{t("Next")}</button></div>
    {preview && <section className="version-preview"><h3>{preview.version.label} · {new Date(preview.version.created_at).toLocaleString(locale)}</h3><div className="version-comparison">{[["Selected version", preview.version.snapshot], ["Current saved version", preview.current]].map(([label, value]) => <section key={String(label)}><h4>{t(String(label))}</h4>{versionFields(value as Record<string, unknown>).map((field) => <div key={field.label}><strong>{t(field.label)}</strong><p className="voice-original">{field.text || t("Not mentioned")}</p></div>)}</section>)}</div>
      {!canRestore && <p role="status">{t("Wait until all changes are saved before restoring a version.")}</p>}
      <button className="button button-primary" disabled={busy || !canRestore || JSON.stringify(preview.current) === JSON.stringify(preview.version.snapshot)} onClick={() => void restore()}>{t("Restore this version")}</button>
    </section>}
  </DialogContent></Dialog>;
}
