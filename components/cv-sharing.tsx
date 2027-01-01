"use client";
import { DocumentChecklist } from "@/components/document-checklist";
import { preExportWarnings, type ExportWarning } from "@/lib/career/pre-export";
import { ShareCopyButton } from "@/components/share-copy-button";
import { ExternalLink, Link as LinkIcon } from "lucide-react";
import { useConfirmAction } from "@/components/confirm-action";
import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AiConfirmationNotice } from "@/components/ai-confirmation-notice";
import { confirmationMarkers } from "@/lib/ai/confirmations";
import { SharedDocuments } from "@/components/shared-documents";
import { usePreferences } from "@/components/preferences";
import { buildSharedCv, detectFreeTextContactDetails, SHARE_FIELDS, SHARE_PRESETS, shareStatus, usesApplication, type CvShare, type SharedCv, type ShareSettings } from "@/lib/career/sharing";
import { CV_STRUCTURES, CV_THEMES, DOCUMENT_LANGUAGE_NAMES, type DocumentLanguage, type Application, type ApplicationSummary } from "@/lib/career/applications";
import { loadApplication } from "@/app/actions/applications";
import { applicationLabel } from "@/lib/career/applications";
import { listCvShares, publishCv, deactivateCvShare, reactivateCvShare } from "@/app/actions/sharing";
import type { CareerData } from "@/lib/career/types";
import type { TailoredCv } from "@/lib/ai/schemas";

const labels = { drivingLicense: "Driving licence", email: "Email", phone: "Phone", location: "Location", website: "Website", linkedin: "LinkedIn", summary: "Profile", experiences: "Experience", education: "Education", skills: "Skills", credentials: "Certificates", hobbies: "Hobbies & interests" };
export function CvSharing({ presentation = "dialog", initialMode = "create", sourceApplication, applications, letterOutdated, data, outdated, onClose }: {
  sourceApplication: Application; applications: ApplicationSummary[];
  presentation?: "dialog" | "page";
  initialMode?: "list" | "create";
  letter: string; letterOutdated: boolean; data: CareerData; tailored: TailoredCv | null; theme: string; structure: string; linkedinQr: boolean;
  /** Language of the application's documents; the shared version is written in it. */
  language: DocumentLanguage;
  /** Application open in the studio: source of its tailored CV and letter. */
  applicationId: string;
  outdated: boolean; onClose: () => void;
}) {
  const { t, locale } = usePreferences();
  const { confirm, confirmation } = useConfirmAction();
  const [selectedSource, setSource] = useState(sourceApplication);
  const [dirty, setDirty] = useState(false);
  const source = !dirty && selectedSource.id === sourceApplication.id ? sourceApplication : selectedSource;
  const [sourceLoading, setSourceLoading] = useState(false);
  const { id: applicationId, letterText: letter, tailoredCv: tailored, cvTheme: theme, cvStructure: structure, showLinkedinQr: linkedinQr, documentLanguage: language } = source;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function chooseSource(id: string) {
    if (id === source.id) return;
    setSourceLoading(true); setError("");
    const next = id === sourceApplication.id ? sourceApplication : await loadApplication(id).catch(() => null);
    setSourceLoading(false);
    if (!next) { setError("This application could not be opened."); return; }
    setSource(next); setKind(next.tailoredCv ? "tailored" : "general");
    setDocumentMode("cv"); setLabel(applicationLabel(next) || data.profile.name || "CV");
    setDirty(true);
  }
  const [panel, setPanel] = useState(initialMode);
  const [documentMode, setDocumentMode] = useState<"cv" | "letter" | "both">("cv");
  // Privacy by default (SEC-06): new sharing links start with Minimal (no personal contact or location fields).
  const [options, setOptions] = useState(SHARE_PRESETS.minimal);
  const [kind, setKind] = useState(tailored ? "tailored" : "general");
  const [label, setLabel] = useState(data.profile.name || "CV");
  const [target, setTarget] = useState("");
  const [shares, setShares] = useState<CvShare[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [review, setReview] = useState<{ input: { id?: string; label: string; snapshot: SharedCv; settings: ShareSettings }; warnings: ExportWarning[] } | null>(null);
  function reviewPublication(input: { id?: string; label: string; snapshot: SharedCv; settings: ShareSettings }) {
    const { snapshot: next, settings: config } = input;
    const warnings = preExportWarnings({
      mode: config.documentMode, profile: next.profile, letterText: next.letter,
      cvPages: null, checkCvLength: false,
      hiddenContactFields: ["email", "phone", "location"].filter(field => !config.options[field as "email" | "phone" | "location"]),
      cvConfirmations: config.kind === "tailored" ? tailored?.confirmations : [],
      letterConfirmations: source.letterConfirmations ?? [],
      cvOutdated: config.kind === "tailored" && source.id === sourceApplication.id && outdated,
      letterOutdated: source.id === sourceApplication.id && letterOutdated,
      company: source.company, otherCompanies: applications.filter(item => item.id !== source.id).map(item => item.company),
      employers: data.experiences.map(item => item.company),
    });
    setReview({ input, warnings });
  }
  async function confirmPublication() {
    if (!review || busy) return;
    if (await save(review.input, "Shared version saved. You can copy its link below.")) {
      setReview(null); setTarget(""); setPanel("list"); setDirty(false);
    }
  }
  // What the next publication stores, so the link can later be compared with the current documents.
  const settings = useMemo<ShareSettings>(() => {
    const effectiveKind = kind === "tailored" && tailored ? "tailored" : "general";
    return {
      documentMode, kind: effectiveKind, options,
      display: { cvLayout: source.cvLayout, locale: language, theme: CV_THEMES.find((value) => value === theme) ?? "cobalt", structure: CV_STRUCTURES.find((value) => value === structure) ?? "single", linkedinQr },
      applicationId: usesApplication({ documentMode, kind: effectiveKind }) ? applicationId : null,
    };
  }, [kind, tailored, documentMode, options, language, theme, structure, linkedinQr, applicationId, source.cvLayout]);
  const snapshot = useMemo(() => {
    try { return buildSharedCv(data, settings.options, settings.display, settings.kind === "tailored" ? tailored : null, settings.documentMode, letter); }
    catch { return null; }
  }, [data, settings, tailored, letter]);
  const freeTextContacts = useMemo(
    () => (snapshot ? detectFreeTextContactDetails(snapshot, settings.options) : []),
    [snapshot, settings.options],
  );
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
  function publish() {
    if (snapshot) reviewPublication({ id: target || undefined, label, snapshot, settings });
  }
  function update(share: CvShare, next: { snapshot: SharedCv; settings: ShareSettings }) {
    reviewPublication({ id: share.id, label: share.label, ...next });
  }
  async function deactivate(share: CvShare) {
    if (!await confirm({title:t("Deactivate"), subject:share.label, description:t("Deactivate this link? People with it will no longer be able to open the documents."), action:t("Deactivate"), destructive:true})) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await deactivateCvShare(share.id);
      if (!result.ok) { setError(result.error); return; }
      setShares((list) => list.map((item) => item.id === share.id ? { ...item, active: false } : item));
      if (target === share.id) setTarget("");
    } catch { setError("Sharing could not be saved. Check your connection and the database migration."); }
    finally { setBusy(false); }
  }
  async function reactivate(share: CvShare) {
    if (!await confirm({title:t("Reactivate link"), subject:share.label, description:t("Reactivate this link? Anyone with the same address will be able to view the previously published documents again. Your current drafts will not be published."), action:t("Reactivate link")})) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await reactivateCvShare(share.id);
      if (!result.ok) { setError(result.error); return; }
      setShares(list => list.map(item => item.id === share.id ? { ...item, active: true } : item));
      setNotice("Link reactivated. Its address and published documents are unchanged.");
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
  const description = t("Anyone with this link can view the selected documents without an account and save a PDF. Only the version you publish is shared.");
  const content = <div className="sharing-content" onChangeCapture={() => { if (!dirty) setSource(source); setDirty(true); }}>
      {presentation === "page" ? <header className="sharing-page-header"><h1>{t("My sharing links")}</h1><p>{t("Manage the versions you share with recruiters.")}</p></header> : <DialogHeader><DialogTitle>{t(panel === "list" ? "My sharing links" : "Share documents")}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>}
      <p className="field-help">{locale==="fr"?"Un recruteur peut importer votre CV publié dans son dossier sur Career Studio. Désactiver le lien bloque les nouveaux imports, mais ne supprime pas les copies déjà reçues.":"A recruiter can import your published CV into their Career Studio record. Disabling the link blocks new imports but does not delete copies already received."}</p><details className="share-help"><summary>{t("How sharing works")}</summary><p>{description}</p><p className="field-help">{t("Private notes, imported source text and application history are never included. A downloaded PDF cannot be recalled.")}</p></details>
      <div className="calendar-actions"><button type="button" className="button button-outline" disabled={busy} aria-pressed={panel === "list"} onClick={() => setPanel("list")}>{t("My sharing links")}</button><button type="button" className="button button-primary" disabled={busy} aria-pressed={panel === "create"} onClick={() => {setTarget(""); setPanel("create");}}>{t("New sharing link")}</button></div>
      {panel === "create" && <>
      <aside className="share-source">
        <strong>{t("Source dossier")}</strong>
        <p>{applicationLabel(source) || t("Documents without an offer")}{source.company && <> · {source.company}</>}</p>
        <label className="form-field"><span>{t("Choose another dossier")}</span><select value={source.id} disabled={busy || sourceLoading} onChange={event => void chooseSource(event.target.value)}>
          {[source, ...applications.filter(item => item.id !== source.id)].map(item => <option key={item.id} value={item.id}>{applicationLabel(item) || t("Documents without an offer")}</option>)}
        </select></label>
        <p className="field-help">{t("The selected dossier supplies the tailored CV and letter. The general CV uses your profile.")}</p>
        {sourceLoading && <p role="status">{t("Loading…")}</p>}
      </aside>
      <p className="share-draft" role="status">{t(dirty ? "Unpublished draft — your choices are kept while navigating this workspace. Publish to create or update the link." : "Nothing is published until you confirm the preview and create or update the link.")}</p>
      <fieldset disabled={busy || sourceLoading} className="share-options">
        <legend>{t("Sharing options")}</legend>
        <label className="form-field"><span>{t("Documents to share")}</span><select value={documentMode} onChange={(event) => setDocumentMode(event.target.value as "cv" | "letter" | "both")}><option value="cv">{t("CV only")}</option><option value="letter" disabled={!letter.trim()}>{t("Motivation letter only")}</option><option value="both" disabled={!letter.trim()}>{t("CV and motivation letter")}</option></select></label>
        {!letter.trim() && <p className="field-help">{t("Prepare a motivation letter in the studio to share it.")}</p>}
        {documentMode !== "cv" && <p className="field-help">{t("The letter from the current application will be shared. Check its recipient and content in the preview.")}</p>}
        {documentMode !== "letter" && <label className="form-field"><span>{t("CV version")}</span><select value={kind} onChange={(event) => setKind(event.target.value)}><option value="general">{t("General CV")}</option>{tailored && <option value="tailored">{t("Tailored CV")}</option>}</select></label>}
        <label className="form-field"><span>{t("Name of this shared version")}</span><input maxLength={120} value={label} onChange={(event) => setLabel(event.target.value)} /></label>
        <div className="calendar-actions" role="group" aria-label={t("Privacy presets")}>
          <button type="button" className="button button-outline small-button" onClick={() => setOptions(SHARE_PRESETS.minimal)}>{t("Minimal (no contact)")}</button>
          <button type="button" className="button button-outline small-button" onClick={() => setOptions(SHARE_PRESETS.recruiter)}>{t("Recruiter")}</button>
          <button type="button" className="button button-outline small-button" onClick={() => setOptions(SHARE_PRESETS.complete)}>{t("Complete")}</button>
        </div>
        <fieldset className="share-checkboxes"><legend>{t("Information included in the shared documents")}</legend>{SHARE_FIELDS.filter((field) => documentMode !== "letter" || ["email", "phone", "location"].includes(field)).map((field) => <label key={field}><input type="checkbox" checked={options[field]} onChange={(event) => setOptions({ ...options, [field]: event.target.checked })} /> {t(labels[field])}</label>)}</fieldset>
        <p className="field-help" role="status">
          {locale === "fr" ? "Champs qui seront publiés : " : "Fields that will be published: "}
          <strong>
            {SHARE_FIELDS.filter((field) => (documentMode !== "letter" || ["email", "phone", "location"].includes(field)) && options[field])
              .map((field) => t(labels[field]))
              .join(", ") || (locale === "fr" ? "Aucun champ optionnel" : "No optional fields")}
          </strong>
          {" · "}
          {options.location
            ? (locale === "fr" ? "Ville/localisation visible" : "City/location visible")
            : (locale === "fr" ? "Ville/localisation masquée" : "City/location hidden")}
        </p>
      </fieldset>
      {freeTextContacts.length > 0 && (
        <p className="inline-error" role="alert">
          {t("Hidden contact details appear inside your free text (summary, experience, or letter): ") + freeTextContacts.map((item) => t(item === "email" ? "Email" : "Phone")).join(", ") + "."}
        </p>
      )}
      {language !== locale && <p className="field-help">{t("Document language: ")}<span lang={language}>{DOCUMENT_LANGUAGE_NAMES[language]}</span></p>}
      {documentMode !== "letter" && kind === "tailored" && source.id === sourceApplication.id && outdated && <p className="inline-error">{t("This tailored CV is outdated. Review it before sharing.")}</p>}
      {documentMode !== "cv" && source.id === sourceApplication.id && letterOutdated && <p className="inline-error">{t("This letter is outdated. Review it before sharing.")}</p>}
      {((documentMode !== "letter" && kind === "tailored" && tailored?.confirmations?.length) || (documentMode !== "cv" && ((source.letterConfirmations?.length ?? 0) > 0 || confirmationMarkers(letter).length > 0))) ? <AiConfirmationNotice points={Array.from(new Set([...(documentMode !== "letter" && kind === "tailored" ? tailored?.confirmations ?? [] : []), ...(documentMode !== "cv" ? [...(source.letterConfirmations ?? []), ...confirmationMarkers(letter)] : [])]))} /> : null}
      {!snapshot && <p role="alert">{t("Check the shared documents name and content.")}</p>}
      <p className="field-help">{t("Review the preview, including contact details written inside descriptions.")}</p>
      {snapshot && <details><summary>{t("Preview exactly what will be shared")}</summary><div className="share-preview"><SharedDocuments snapshot={snapshot} /></div></details>}
      {target && <p>{t("The next save replaces the selected shared version, keeping the same link.")} <button className="button button-quiet small-button" disabled={busy} onClick={() => setTarget("")}>{t("Cancel")}</button></p>}
      <button className="button button-primary" disabled={busy || sourceLoading || !snapshot || !label.trim()} onClick={() => void publish()}>{t(busy ? "Saving…" : target ? "Update shared version" : "Create sharing link")}</button></>}
      {error && <p role="alert" className="inline-error">{t(error)}</p>}
      <p role="status" aria-atomic="true">{notice ? t(notice) : ""}</p>
      {panel === "list" && <>

      {!loading && !shares.length && <p>{t("No sharing links yet. Create one when your documents are ready.")}</p>}
      {loading && <p>{t("Loading…")}</p>}
      <ul className="share-links">{shares.map((share) => {
        const current = statuses.get(share.id);
        return <li key={share.id} className={share.active ? "share-card is-active" : "share-card is-inactive"}>
          <div className="share-card-heading"><div className="share-card-title"><span className="share-card-icon"><LinkIcon size={20} aria-hidden="true"/></span><strong>{share.label}</strong></div><div className="share-status-actions"><span className={"share-state " + (share.active ? "active" : "inactive")}>{t(share.active ? "Active link" : "Deactivated link")}</span>{!share.active && <button type="button" className="button button-primary small-button" disabled={busy} onClick={() => void reactivate(share)}>{t("Reactivate link")}</button>}</div></div>
          {share.settings && <p className="share-metadata"><strong>{t(share.settings.documentMode === "both" ? "CV and motivation letter" : share.settings.documentMode === "letter" ? "Motivation letter only" : "CV only")}</strong> · {share.settings.applicationId ? applicationLabel(applications.find(item => item.id === share.settings?.applicationId) ?? {name:"",jobTitle:"",company:""}) || t("Source dossier unavailable") : t("General CV")}</p>}
          <p className="share-published">{t("Version published on ")}<time dateTime={share.published_at || share.updated_at}>{published(share)}</time></p>
          {!share.active && <div className="share-reactivate"><p className="field-help">{t("This link is disabled. Reactivate it to restore access to the same published version.")}</p></div>}
          {share.active && <>
            {status(share)}
            <div className="share-link-row"><label className="share-link-field"><span>{t("Sharing link")}</span><input aria-label={t("Sharing link")} readOnly value={typeof window === "undefined" ? "" : url(share)} onFocus={(event) => event.target.select()} /></label><ShareCopyButton token={share.token}/></div>
            <div className="voice-actions">
              {current?.state === "changed" && <button className="button button-primary small-button" disabled={busy} onClick={() => void update(share, current)}>{t("Update the link")}</button>}

              <a className="button button-outline small-button" href={"/cv/" + share.token} target="_blank" rel="noreferrer"><ExternalLink size={15} aria-hidden="true"/>{t("Open")}</a>
              <details className="share-more"><summary>{t("More actions")}</summary><div className="voice-actions"><button className="button button-outline small-button" disabled={busy} onClick={() => { setTarget(share.id); setLabel(share.label); setNotice(""); setPanel("create"); }}>{t("Choose replacement documents")}</button>
              <button className="button button-quiet small-button" disabled={busy} onClick={() => void deactivate(share)}>{t("Deactivate")}</button></div></details>
            </div>
          </>}
        </li>;
      })}</ul></>}
      {!loading && typeof window !== "undefined" && ["localhost", "127.0.0.1"].includes(window.location.hostname) && <p>{t("This site is running locally. Recruiters can use these links once the site is deployed on a public domain.")}</p>}
    </div>;
  const reviewDialog = <Dialog open={review !== null} onOpenChange={open => { if (!open && !busy) setReview(null); }}>
    <DialogContent className="cv-sharing-dialog document-review-dialog" closeLabel={t("Close")} showCloseButton={!busy}>
      <DialogHeader><DialogTitle>{t("Review before sharing")}</DialogTitle><DialogDescription>{t("Check the exact version below before making it accessible through the link.")}</DialogDescription></DialogHeader>
      {review && <>
        <strong>{review.input.label}</strong>
        <DocumentChecklist warnings={review.warnings} />
        <p className="field-help">{t("Hidden contact fields are not reported as missing. Check any contact details written in the document text.")}</p>
        <p className="field-help">{t("Page length is not measured for this online preview. Check the print preview when downloading a PDF.")}</p>
        {source.id !== sourceApplication.id && <p className="field-help">{t("Freshness has not been checked for this dossier. Compare its content with your current profile.")}</p>}
        <div className="share-preview"><SharedDocuments snapshot={review.input.snapshot} /></div>
        {error && <p role="alert" className="inline-error">{t(error)}</p>}
        <div className="form-actions"><button type="button" className="button button-outline" disabled={busy} onClick={() => setReview(null)}>{t("Back to corrections")}</button><button type="button" className="button button-primary" disabled={busy} onClick={() => void confirmPublication()}>{t(busy ? "Saving…" : review.warnings.length ? "Publish despite warnings" : "Confirm publication")}</button></div>
      </>}
    </DialogContent>
  </Dialog>;
  if (presentation === "page") return <section className="panel sharing-page">{content}{confirmation}{reviewDialog}</section>;
  return <Dialog open onOpenChange={async (open) => { if (!open && !busy && (!dirty || await confirm({title:t("Discard sharing draft"), description:t("Discard this sharing draft? Nothing has been published."), subject:label, action:t("Discard"), destructive:true}))) onClose(); }}>
    <DialogContent className="cv-sharing-dialog" closeLabel={t("Close")}>{content}{confirmation}{reviewDialog}</DialogContent>
  </Dialog>;
}
