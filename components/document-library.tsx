"use client";
import { useState } from "react";
import { usePreferences } from "@/components/preferences";
import { applicationLabel, hasJobTarget, type ApplicationSummary } from "@/lib/career/applications";
import type { HistorySummary } from "@/lib/career/history";

export function DocumentLibrary({ applications, onOpen, onCreate, busy }: { applications: ApplicationSummary[]; onOpen: (id: string) => void; onCreate: () => void; busy: boolean }) {
  const { t, locale } = usePreferences();
  const [search, setSearch] = useState("");
  const docs = applications.filter(a => (!hasJobTarget(a) || a.hasDocuments) && applicationLabel(a).toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  return <section className="panel document-library"><div className="calendar-heading"><h1>{t("My documents")}</h1><button className="button button-primary" disabled={busy} onClick={onCreate}>{t("Create a general CV")}</button></div>
    <p>{t("Your general CVs and job-specific documents, with their saved versions.")}</p>
    <label className="form-field"><span>{t("Search")}</span><input value={search} onChange={e => setSearch(e.target.value)} /></label>
    <ul className="document-library-list">{docs.map(a => <li key={a.id}><button className="button button-outline" disabled={busy} onClick={() => onOpen(a.id)}><strong>{applicationLabel(a) || t("General CV")}</strong><span>{t(hasJobTarget(a) ? "Documents for an offer" : "General CV")}{!a.hasDocuments && <> · {t("Draft")}</>}</span>{a.updatedAt && <small>{new Date(a.updatedAt).toLocaleDateString(locale)}</small>}</button></li>)}</ul>
    {!docs.length && <p>{t("No documents yet. Create a CV from your profile, without a job offer.")}</p>}
  </section>;
}

export function EvaluatedOfferPicker({ entries, applications, busy, currentId, onAdapt, onOpen }: { entries: HistorySummary[]; applications: ApplicationSummary[]; busy: boolean; currentId: string; onAdapt: (id: string) => void; onOpen: (id: string) => void }) {
  const { t, locale } = usePreferences();
  const [search, setSearch] = useState("");
  const [all, setAll] = useState(false);
  const seen = new Set<string>();
  const offers = [...entries].sort((a,b) => b.createdAt.localeCompare(a.createdAt)).filter(e => {
    if (e.kind !== "match_report" || seen.has(e.applicationId) || !applications.some(a => a.id === e.applicationId && hasJobTarget(a))) return false;
    seen.add(e.applicationId); return true;
  }).filter(e => `${e.jobTitle} ${e.company}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  return <div className="evaluated-offers"><h3>{t("Previously evaluated offers")}</h3>
    <p className="field-help">{t("Adapt creates a separate draft with your current vision, document choices and layout. Open retrieves the offer's saved documents.")}</p>
    <label className="form-field"><span>{t("Search offers")}</span><input value={search} onChange={e => setSearch(e.target.value)} /></label>
    <ul className="document-library-list">{(all ? offers : offers.slice(0,3)).map(e => <li className="evaluated-offer-card" key={e.id}><strong>{e.jobTitle || t("Offer")}</strong><span>{e.company}</span><small>{new Date(e.createdAt).toLocaleDateString(locale)}{e.score !== null && <> · {e.score}/100</>}</small><div className="evaluated-offer-actions"><button className="button button-primary" disabled={busy || e.applicationId === currentId} onClick={() => onAdapt(e.applicationId)}>{t(e.applicationId === currentId ? "Current offer dossier" : "Adapt my documents to this offer")}</button><button className="button button-outline" disabled={busy} onClick={() => onOpen(e.applicationId)}>{t("Open this offer's documents")}</button></div></li>)}</ul>
    {offers.length > 3 && <button className="text-button" onClick={() => setAll(!all)}>{t(all ? "Show less" : "See all")}</button>}
    {!offers.length && <p>{t("No evaluated offers found. You can continue without an offer.")}</p>}
  </div>;
}
