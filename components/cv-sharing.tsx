"use client";
import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AiConfirmationNotice } from "@/components/ai-confirmation-notice";
import { confirmationMarkers } from "@/lib/ai/confirmations";
import { SharedDocuments } from "@/components/shared-documents";
import { usePreferences } from "@/components/preferences";
import { buildSharedCv, DEFAULT_SHARE_OPTIONS, SHARE_FIELDS, type CvShare } from "@/lib/career/sharing";
import { listCvShares, publishCv, deactivateCvShare } from "@/app/actions/sharing";
import type { CareerData } from "@/lib/career/types";
import type { TailoredCv } from "@/lib/ai/schemas";

const labels = { email: "Email", phone: "Phone", location: "Location", website: "Website", linkedin: "LinkedIn", summary: "Profile", experiences: "Experience", education: "Education", skills: "Skills", credentials: "Certificates", hobbies: "Hobbies & interests" };
export function CvSharing({ letter, letterOutdated, data, tailored, theme, structure, linkedinQr, outdated, onClose }: { letter: string; letterOutdated: boolean; data: CareerData; tailored: TailoredCv | null; theme: string; structure: string; linkedinQr: boolean; outdated: boolean; onClose: () => void }) {
  const { t, locale } = usePreferences();
  const [documentMode, setDocumentMode] = useState<"cv" | "letter" | "both">("cv");
  const [options, setOptions] = useState(DEFAULT_SHARE_OPTIONS);
  const [kind, setKind] = useState(tailored ? "tailored" : "general");
  const [label, setLabel] = useState(data.profile.name || "CV");
  const [target, setTarget] = useState("");
  const [shares, setShares] = useState<CvShare[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const snapshot = useMemo(() => {
    try { return buildSharedCv(data, options, { locale, theme, structure, linkedinQr }, kind === "tailored" ? tailored : null, documentMode, letter); }
    catch { return null; }
  }, [data, options, locale, theme, structure, linkedinQr, kind, tailored, documentMode, letter]);
  useEffect(() => {
    let cancelled = false;
    void listCvShares().then((result) => {
      if (cancelled) return;
      if (result.ok) setShares(result.shares); else setError(result.error);
    }).catch(() => { if (!cancelled) setError("Sharing could not be saved. Check your connection and the database migration."); }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);
  async function publish() {
    if (!snapshot) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await publishCv({ id: target || undefined, label, snapshot });
      if (!result.ok) { setError(result.error); return; }
      setShares((list) => [result.share, ...list.filter((item) => item.id !== result.share.id)]);
      setTarget(""); setNotice("Shared version saved. You can copy its link below.");
    } catch { setError("Sharing could not be saved. Check your connection and the database migration."); }
    finally { setBusy(false); }
  }
  async function deactivate(share: CvShare) {
    if (!window.confirm(t("Deactivate this link? People with it will no longer be able to open the documents."))) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await deactivateCvShare(share.id);
      if (!result.ok) { setError(result.error); return; }
      setShares((list) => list.map((item) => item.id === share.id ? { ...item, active: false } : item));
      if (target === share.id) setTarget("");
    } catch { setError("Sharing could not be saved. Check your connection and the database migration."); }
    finally { setBusy(false); }
  }
  function url(share: CvShare) { return window.location.origin + "/cv/" + share.token; }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
    <DialogContent className="cv-sharing-dialog" closeLabel={t("Close")}>
      <DialogHeader><DialogTitle>{t("Share documents")}</DialogTitle><DialogDescription>{t("Anyone with this link can view the selected documents without an account and save a PDF. Only the version you publish is shared.")}</DialogDescription></DialogHeader>
      <p className="field-help">{t("Private notes, imported source text and application history are never included. A downloaded PDF cannot be recalled.")}</p>
      <fieldset disabled={busy} className="share-options">
        <label className="form-field"><span>{t("Documents to share")}</span><select value={documentMode} onChange={(event) => setDocumentMode(event.target.value as "cv" | "letter" | "both")}><option value="cv">{t("CV only")}</option><option value="letter" disabled={!letter.trim()}>{t("Motivation letter only")}</option><option value="both" disabled={!letter.trim()}>{t("CV and motivation letter")}</option></select></label>
        {!letter.trim() && <p className="field-help">{t("Prepare a motivation letter in the studio to share it.")}</p>}
        {documentMode !== "cv" && <p className="field-help">{t("The letter from the current application will be shared. Check its recipient and content in the preview.")}</p>}
        {documentMode !== "letter" && <label className="form-field"><span>{t("CV version")}</span><select value={kind} onChange={(event) => setKind(event.target.value)}><option value="general">{t("General CV")}</option>{tailored && <option value="tailored">{t("Tailored CV")}</option>}</select></label>}
        <label className="form-field"><span>{t("Name of this shared version")}</span><input maxLength={120} value={label} onChange={(event) => setLabel(event.target.value)} /></label>
        <div className="share-checkboxes">{SHARE_FIELDS.filter((field) => documentMode !== "letter" || ["email", "phone", "location"].includes(field)).map((field) => <label key={field}><input type="checkbox" checked={options[field]} onChange={(event) => setOptions({ ...options, [field]: event.target.checked })} /> {t(labels[field])}</label>)}</div>
      </fieldset>
      {documentMode !== "letter" && kind === "tailored" && outdated && <p className="inline-error">{t("This tailored CV is outdated. Review it before sharing.")}</p>}
      {documentMode !== "cv" && letterOutdated && <p className="inline-error">{t("This letter is outdated. Review it before sharing.")}</p>}
      {((documentMode !== "letter" && kind === "tailored" && tailored?.confirmations?.length) || (documentMode !== "cv" && confirmationMarkers(letter).length > 0)) ? <AiConfirmationNotice points={[...(documentMode !== "letter" && kind === "tailored" ? tailored?.confirmations ?? [] : []), ...(documentMode !== "cv" ? confirmationMarkers(letter) : [])]} /> : null}
      {!snapshot && <p role="alert">{t("Check the shared documents name and content.")}</p>}
      <p className="field-help">{t("Review the preview, including contact details written inside descriptions.")}</p>
      {snapshot && <details><summary>{t("Preview exactly what will be shared")}</summary><div className="share-preview"><SharedDocuments snapshot={snapshot} /></div></details>}
      {target && <p>{t("The next save replaces the selected shared version, keeping the same link.")} <button className="button button-quiet small-button" disabled={busy} onClick={() => setTarget("")}>{t("Cancel")}</button></p>}
      <button className="button button-primary" disabled={busy || !snapshot || !label.trim()} onClick={() => void publish()}>{t(busy ? "Saving…" : target ? "Update shared version" : "Create sharing link")}</button>
      {error && <p role="alert" className="inline-error">{t(error)}</p>}
      {notice && <p role="status">{t(notice)}</p>}
      <h3>{t("My sharing links")}</h3>
      {loading && <p>{t("Loading…")}</p>}
      <ul className="share-links">{shares.map((share) => <li key={share.id}>
        <strong>{share.label}</strong> <span>{t(share.active ? "Active link" : "Deactivated link")}</span>
        {share.active && <>
          <input aria-label={t("Sharing link")} readOnly value={typeof window === "undefined" ? "" : url(share)} onFocus={(event) => event.target.select()} />
          <div className="voice-actions">
            <button className="button button-outline small-button" onClick={async () => { try { await navigator.clipboard.writeText(url(share)); setNotice("Link copied."); } catch { setNotice("Select and copy the link above."); } }}>{t("Copy link")}</button>
            <a className="button button-outline small-button" href={"/cv/" + share.token} target="_blank" rel="noreferrer">{t("Open")}</a>
            <button className="button button-outline small-button" disabled={busy} onClick={() => { setTarget(share.id); setLabel(share.label); setNotice(""); }}>{t("Replace with the documents above")}</button>
            <button className="button button-quiet small-button" disabled={busy} onClick={() => void deactivate(share)}>{t("Deactivate")}</button>
          </div>
        </>}
      </li>)}</ul>
      {typeof window !== "undefined" && ["localhost", "127.0.0.1"].includes(window.location.hostname) && <p>{t("This site is running locally. Recruiters can use these links once the site is deployed on a public domain.")}</p>}
    </DialogContent>
  </Dialog>;
}
