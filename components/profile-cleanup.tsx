"use client";
import { useEffect, useState } from "react";
import { usePreferences } from "@/components/preferences";
import { cleanupFindings, type CleanupFinding, type CleanupTarget } from "@/lib/career/cleanup";
import type { CareerData } from "@/lib/career/types";
import { loadCleanupDismissals, saveCleanupDismissal } from "@/app/actions/cleanup";

export function ProfileCleanup({ data, initial, onReview, onSkills }: { data: CareerData; initial: Awaited<ReturnType<typeof loadCleanupDismissals>>; onReview: (target: CleanupTarget) => void; onSkills: () => void }) {
  const { t } = usePreferences();
  const [dismissals, setDismissals] = useState(initial.ok ? initial.dismissals : {});
  const [error, setError] = useState(initial.ok ? "" : initial.error);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("all");
  const [showIgnored, setShowIgnored] = useState(false);
  const [scan, setScan] = useState<{ source: CareerData; findings: CleanupFinding[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    // Persist only a digest, not another copy of the user's career records.
    void Promise.all(cleanupFindings(data).map(async (finding) => {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(finding.snapshot));
      return { ...finding, snapshot: Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("") };
    })).then((findings) => { if (!cancelled) setScan({ source: data, findings }); })
      .catch(() => { if (!cancelled) setError("Cleanup preferences could not be saved. Check your connection and database migration."); });
    return () => { cancelled = true; };
  }, [data]);
  const scanning = scan?.source !== data;
  const findings = scanning ? [] : scan.findings;
  const ignored = (finding: CleanupFinding) => dismissals[finding.id] === finding.snapshot;
  const visible = findings.filter((finding) => ignored(finding) === showIgnored && (filter === "all" || filter === finding.kind));
  async function dismiss(finding: CleanupFinding, value: boolean) {
    setBusy(true); setError("");
    try {
      const result = await saveCleanupDismissal({ id: finding.id, snapshot: finding.snapshot, ignored: value });
      if (!result.ok) { setError(result.error); return; }
      setDismissals((current) => { const next = { ...current }; if (value) next[finding.id] = finding.snapshot; else delete next[finding.id]; return next; });
    } catch { setError("Cleanup preferences could not be saved. Check your connection and database migration."); }
    finally { setBusy(false); }
  }
  async function reload() {
    setBusy(true);
    try { const result = await loadCleanupDismissals(); if (result.ok) { setDismissals(result.dismissals); setError(""); } else setError(result.error); }
    finally { setBusy(false); }
  }
  return <div className="view-stack">
    <div className="page-heading">
      <div className="eyebrow">{t("YOUR CAREER WORKSPACE")}</div>
      <h1>{t("Profile cleanup")}</h1>
      <p>{t("Review suggestions before making changes. Nothing is merged or deleted automatically.")} {t("Ignored suggestions stay hidden until their records change. Certificates and hobbies are optional.")}</p>
    </div>
    <section className="panel cleanup-panel">
      <div className="cleanup-controls">
        <label className="form-field cleanup-filter"><span className="field-label">{t("Filter suggestions")}</span><select value={filter} onChange={(event) => setFilter(event.target.value)}>{[["all", "All suggestions"], ["duplicate", "Duplicates"], ["missing", "Missing details"], ["dates", "Date checks"]].map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</select></label>
        <label><input type="checkbox" checked={showIgnored} onChange={(event) => setShowIgnored(event.target.checked)} /> {t("Show ignored suggestions")} ({findings.filter(ignored).length})</label>
      </div>
      {error && <p role="alert" className="inline-error">{t(error)} <button className="button button-outline" disabled={busy} onClick={() => void reload()}>{t("Retry")}</button></p>}
      <p role="status">{scanning ? t("Checking your profile…") : visible.length + " " + t("suggestions to review")}</p>
      {!scanning && !visible.length && <p>{t("No suggestions in this view.")}</p>}
      <ul className="cleanup-list">{visible.map((finding) => <li key={finding.id}>
        <strong>{t(finding.message)}</strong>
        <div className="cleanup-targets">{finding.targets.map((target) => <div key={target.id}>
          <span>{target.subject || t(target.section === "profile" ? "Personal profile" : "Profile record")}</span>
          <button className="button button-outline small-button" onClick={() => onReview(target)}>{t("Review / Edit")}</button>
        </div>)}</div>
        {finding.kind === "duplicate" && finding.targets[0]?.section === "skill" && <button className="button button-outline small-button" onClick={onSkills}>{t("Review skill merges")}</button>}
        <button className="button button-quiet small-button" disabled={busy} onClick={() => void dismiss(finding, !showIgnored)}>{t(showIgnored ? "Restore suggestion" : "Ignore suggestion")}</button>
      </li>)}</ul>
    </section>
  </div>;
}
