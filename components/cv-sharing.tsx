"use client";
import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AiConfirmationNotice } from "@/components/ai-confirmation-notice";
import { confirmationMarkers } from "@/lib/ai/confirmations";
import { SharedDocuments } from "@/components/shared-documents";
import { usePreferences } from "@/components/preferences";
import { buildSharedCv, DEFAULT_SHARE_OPTIONS, SHARE_FIELDS, shareStatus, usesApplication, type CvShare, type SharedCv, type ShareSettings } from "@/lib/career/sharing";
import { CV_STRUCTURES, CV_THEMES, DOCUMENT_LANGUAGE_NAMES, type DocumentLanguage } from "@/lib/career/applications";
import { listCvShares, publishCv, deactivateCvShare } from "@/app/actions/sharing";
import type { CareerData } from "@/lib/career/types";
import type { TailoredCv } from "@/lib/ai/schemas";

const labels = { email: "Email", phone: "Phone", location: "Location", website: "Website", linkedin: "LinkedIn", summary: "Profile", experiences: "Experience", education: "Education", skills: "Skills", credentials: "Certificates", hobbies: "Hobbies & interests" };
export function CvSharing({ initialMode = "create", letter, letterOutdated, data, tailored, theme, structure, linkedinQr, language, applicationId, outdated, onClose }: {
  initialMode?: "list" | "create";
  letter: string; letterOutdated: boolean; data: CareerData; tailored: TailoredCv | null; theme: string; structure: string; linkedinQr: boolean;
  /** Language of the application's documents; the shared version is written in it. */
  language: DocumentLanguage;
  /** Application open in the studio: source of its tailored CV and letter. */
  applicationId: string;
  outdated: boolean; onClose: () => void;
}) {
  const { t, locale } = usePreferences();
  const [panel, setPanel] = useState(initialMode);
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
  // What the next publication stores, so the link can later be compared with the current documents.
  const settings = useMemo<ShareSettings>(() => {
    const effectiveKind = kind === "tailored" && tailored ? "tailored" : "general";
    return {
      documentMode, kind: effectiveKind, options,
      display: { locale: language, theme: CV_THEMES.find((value) => value === theme) ?? "cobalt", structure: CV_STRUCTURES.find((value) => value === structure) ?? "single", linkedinQr },
      applicationId: usesApplication({ documentMode, kind: effectiveKind }) ? applicationId : null,
    };
  }, [kind, tailored, documentMode, options, language, theme, structure, linkedinQr, applicationId]);
  const snapshot = useMemo(() => {
    try { return buildSharedCv(data, settings.options, settings.display, settings.kind === "tailored" ? tailored : null, settings.documentMode, letter); }
    catch { return null; }
  }, [data, settings, tailored, letter]);
  // Each link compared with what its own settings produce from the current documents.
  const statuses = useMemo(() => new Map(shares.map((share) => [share.id, shareStatus(share, { data, applicationId, tailored, letter })])), [shares, data, applicationId, tailored, letter]);
  useEffect(() => {
    let cancelled = false;
    void listCvShares().then((result) => {
      if (cancelled) return;
      if (result.ok) setShares(result.shares); else setError(result.error);
    }).catch(() => { if (!cancelled) setError("Sharing could not be saved. Check your connection and the database migration."); }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);
  async function save(input: { id?: string; label: string; snapshot: SharedCv; settings: ShareSettings }, done: string) {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await publishCv(input);
      if (!result.ok) { setError(result.error); return false; }
      setShares((list) => [result.share, ...list.filter((item) => item.id !== result.share.id)]);
      setNotice(done);
      return true;
    } catch { setError("Sharing could not be saved. Check your connection and the database migration."); return false; }
    finally { setBusy(false); }
  }
  async function publish() {
    if (!snapshot) return;
    if (await save({ id: target || undefined, label, snapshot, settings }, "Shared version saved. You can copy its link below.")) { setTarget(""); setPanel("list"); }
  }
  // Publishes the current documents with the link's own settings; the link stays the same.
  async function update(share: CvShare, next: { snapshot: SharedCv; settings: ShareSettings }) {
    if (!window.confirm(t("Update this link? People who open it will see the current documents."))) return;
    await save({ id: share.id, label: share.label, snapshot: next.snapshot, settings: next.settings }, "Link updated. It now shows the current documents.");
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
  const published = (share: CvShare) => new Date(share.published_at || share.updated_at).toLocaleString(locale, { dateStyle: "long", timeStyle: "short" });
  function status(share: CvShare) {
    const current = statuses.get(share.id);
    if (!current) return null;
    if (current.state === "current") return <p className="share-status is-current">{t("Up to date with the current documents.")}</p>;
    if (current.state === "changed") return <>
      <p className="share-status is-changed">{t("Unpublished changes")}</p>
      <p className="field-help">{t("The documents changed since this version was published. The link still shows the published version.")}</p>
    </>;
    if (current.state === "other-application") return <p className="field-help">{t("Published from another application. Open it in the studio to compare with its current documents.")}</p>;
    if (current.state === "invalid") return <p className="field-help">{t("The current documents cannot be published with this link's settings. Check them in the studio.")}</p>;
    return <p className="field-help">{t("Published before changes were tracked. Choose replacement documents to start tracking changes.")}</p>;
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
    <DialogContent className="cv-sharing-dialog" closeLabel={t("Close")}>
      <DialogHeader><DialogTitle>{t(panel === "list" ? "My sharing links" : "Share documents")}</DialogTitle><DialogDescription>{t("Anyone with this link can view the selected documents without an account and save a PDF. Only the version you publish is shared.")}</DialogDescription></DialogHeader>
      <p className="field-help">{t("Private notes, imported source text and application history are never included. A downloaded PDF cannot be recalled.")}</p>
      <div className="calendar-actions"><button type="button" className="button button-outline" disabled={busy} aria-pressed={panel === "list"} onClick={() => setPanel("list")}>{t("My sharing links")}</button><button type="button" className="button button-outline" disabled={busy} aria-pressed={panel === "create"} onClick={() => {setTarget(""); setPanel("create");}}>{t("New sharing link")}</button></div>
      {panel === "create" && <>
      <fieldset disabled={busy} className="share-options">
        <legend>{t("Sharing options")}</legend>
        <label className="form-field"><span>{t("Documents to share")}</span><select value={documentMode} onChange={(event) => setDocumentMode(event.target.value as "cv" | "letter" | "both")}><option value="cv">{t("CV only")}</option><option value="letter" disabled={!letter.trim()}>{t("Motivation letter only")}</option><option value="both" disabled={!letter.trim()}>{t("CV and motivation letter")}</option></select></label>
        {!letter.trim() && <p className="field-help">{t("Prepare a motivation letter in the studio to share it.")}</p>}
        {documentMode !== "cv" && <p className="field-help">{t("The letter from the current application will be shared. Check its recipient and content in the preview.")}</p>}
        {documentMode !== "letter" && <label className="form-field"><span>{t("CV version")}</span><select value={kind} onChange={(event) => setKind(event.target.value)}><option value="general">{t("General CV")}</option>{tailored && <option value="tailored">{t("Tailored CV")}</option>}</select></label>}
        <label className="form-field"><span>{t("Name of this shared version")}</span><input maxLength={120} value={label} onChange={(event) => setLabel(event.target.value)} /></label>
        <fieldset className="share-checkboxes"><legend>{t("Information included in the shared documents")}</legend>{SHARE_FIELDS.filter((field) => documentMode !== "letter" || ["email", "phone", "location"].includes(field)).map((field) => <label key={field}><input type="checkbox" checked={options[field]} onChange={(event) => setOptions({ ...options, [field]: event.target.checked })} /> {t(labels[field])}</label>)}</fieldset>
      </fieldset>
      {language !== locale && <p className="field-help">{t("Document language: ")}<span lang={language}>{DOCUMENT_LANGUAGE_NAMES[language]}</span></p>}
      {documentMode !== "letter" && kind === "tailored" && outdated && <p className="inline-error">{t("This tailored CV is outdated. Review it before sharing.")}</p>}
      {documentMode !== "cv" && letterOutdated && <p className="inline-error">{t("This letter is outdated. Review it before sharing.")}</p>}
      {((documentMode !== "letter" && kind === "tailored" && tailored?.confirmations?.length) || (documentMode !== "cv" && confirmationMarkers(letter).length > 0)) ? <AiConfirmationNotice points={[...(documentMode !== "letter" && kind === "tailored" ? tailored?.confirmations ?? [] : []), ...(documentMode !== "cv" ? confirmationMarkers(letter) : [])]} /> : null}
      {!snapshot && <p role="alert">{t("Check the shared documents name and content.")}</p>}
      <p className="field-help">{t("Review the preview, including contact details written inside descriptions.")}</p>
      {snapshot && <details><summary>{t("Preview exactly what will be shared")}</summary><div className="share-preview"><SharedDocuments snapshot={snapshot} /></div></details>}
      {target && <p>{t("The next save replaces the selected shared version, keeping the same link.")} <button className="button button-quiet small-button" disabled={busy} onClick={() => setTarget("")}>{t("Cancel")}</button></p>}
      <button className="button button-primary" disabled={busy || !snapshot || !label.trim()} onClick={() => void publish()}>{t(busy ? "Saving…" : target ? "Update shared version" : "Create sharing link")}</button></>}
      {error && <p role="alert" className="inline-error">{t(error)}</p>}
      <p role="status" aria-atomic="true">{notice ? t(notice) : ""}</p>
      {panel === "list" && <>
      <h3>{t("My sharing links")}</h3>
      {!loading && !shares.length && <p>{t("No sharing links yet. Create one when your documents are ready.")}</p>}
      {loading && <p>{t("Loading…")}</p>}
      <ul className="share-links">{shares.map((share) => {
        const current = statuses.get(share.id);
        return <li key={share.id}>
          <strong>{share.label}</strong> <span>{t(share.active ? "Active link" : "Deactivated link")}</span>
          <p className="share-published">{t("Version published on ")}<time dateTime={share.published_at || share.updated_at}>{published(share)}</time></p>
          {share.active && <>
            {status(share)}
            <input aria-label={t("Sharing link")} readOnly value={typeof window === "undefined" ? "" : url(share)} onFocus={(event) => event.target.select()} />
            <div className="voice-actions">
              {current?.state === "changed" && <button className="button button-primary small-button" disabled={busy} onClick={() => void update(share, current)}>{t("Update the link")}</button>}
              <button className="button button-outline small-button" onClick={async () => { try { await navigator.clipboard.writeText(url(share)); setNotice("Link copied."); } catch { setNotice("Select and copy the link above."); } }}>{t("Copy link")}</button>
              <a className="button button-outline small-button" href={"/cv/" + share.token} target="_blank" rel="noreferrer">{t("Open")}</a>
              <button className="button button-outline small-button" disabled={busy} onClick={() => { setTarget(share.id); setLabel(share.label); setNotice(""); setPanel("create"); }}>{t("Choose replacement documents")}</button>
              <button className="button button-quiet small-button" disabled={busy} onClick={() => void deactivate(share)}>{t("Deactivate")}</button>
            </div>
          </>}
        </li>;
      })}</ul></>}
      {typeof window !== "undefined" && ["localhost", "127.0.0.1"].includes(window.location.hostname) && <p>{t("This site is running locally. Recruiters can use these links once the site is deployed on a public domain.")}</p>}
    </DialogContent>
  </Dialog>;
}
