"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { usePreferences } from "./preferences";
import { useConfirmAction } from "./confirm-action";
import { capacityWarnings, highErrorRate, type Capacity } from "@/lib/operations-alerts";

type Snapshot = {
  asOf: string;
  policy: { ai_paused: boolean; error_percent: number; capacity_percent: number; updated_at: string };
  routingEnabled: boolean;
  pointsEnabled: boolean;
  enabledTargets: number;
  readyTargets: number;
  keys: { id: string; provider: string; enabled: boolean; configured: boolean }[];
  traffic: { attempts: number; success: number; failed: number; cancelled: number; running: number; interrupted: number };
  groups: Capacity[];
  health: { scope: string; reason: string; blocked_until: string }[];
  errors: { id: string; provider: string; target_id: string; key_id: string; outcome: string; created_at: string }[];
  overduePrivacy: number;
  overdueSupport: number;
  staleReservations: number;
  audit: { id: number; actor_id: string | null; kind: string; summary: unknown; created_at: string }[];
};

type AlertItem = { key: string; level: "critical" | "warning" | "info"; text: string; href?: string };

function meterClass(used: number, limit: number) {
  if (!limit) return "";
  const pct = (used / limit) * 100;
  return pct >= 90 ? "is-danger" : pct >= 75 ? "is-warn" : "";
}

export function AdminOperations() {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);
  const { confirm, confirmation } = useConfirmAction();

  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [paused, setPaused] = useState(false);
  const [errorPercent, setErrorPercent] = useState(20);
  const [capacityPercent, setCapacityPercent] = useState(80);

  useEffect(() => {
    const c = new AbortController();
    fetch("/api/admin/operations", { cache: "no-store", signal: c.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const d = (await r.json()) as Snapshot;
        if (!c.signal.aborted) {
          setData(d);
          setPaused(d.policy.ai_paused);
          setErrorPercent(d.policy.error_percent);
          setCapacityPercent(d.policy.capacity_percent);
          setError(false);
        }
      })
      .catch(() => {
        if (!c.signal.aborted) setError(true);
      });
    return () => c.abort();
  }, [revision]);

  const dirty = Boolean(
    data &&
      (paused !== data.policy.ai_paused ||
        errorPercent !== data.policy.error_percent ||
        capacityPercent !== data.policy.capacity_percent),
  );

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function save() {
    if (!data || busy) return;
    const ok = await confirm({
      title: t("Enregistrer les réglages du service ?", "Save service settings?"),
      description: t(
        `IA ${paused ? "en pause générale" : "autorisée"}. Les requêtes déjà envoyées peuvent se terminer.`,
        `AI ${paused ? "globally paused" : "allowed"}. Already dispatched requests may finish.`,
      ),
      action: t("Enregistrer", "Save"),
      destructive: paused,
    });
    if (!ok) return;
    setBusy(true);
    setNotice("");
    try {
      const r = await fetch("/api/admin/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ai_paused: paused,
          error_percent: errorPercent,
          capacity_percent: capacityPercent,
          version: data.policy.updated_at,
        }),
      });
      if (!r.ok) {
        setNotice(
          t(
            "Enregistrement non confirmé ou configuration modifiée. Actualisez pour vérifier avant de recommencer.",
            "Save not confirmed or settings changed. Refresh to check before retrying.",
          ),
        );
        return;
      }
      setNotice(t("Réglages enregistrés et journalisés.", "Settings saved and recorded."));
      setRevision((v) => v + 1);
    } catch {
      setNotice(t("Connexion interrompue. Actualisez pour vérifier l’état.", "Connection interrupted. Refresh to check the state."));
    } finally {
      setBusy(false);
    }
  }

  async function handleRefresh() {
    if (dirty) {
      const ok = await confirm({
        title: t("Abandonner les réglages non enregistrés ?", "Discard unsaved settings?"),
        description: t("Vos modifications locales seront remplacées par l’état du serveur.", "Your local edits will be replaced with server state."),
        action: t("Actualiser", "Refresh"),
      });
      if (!ok) return;
    }
    setRevision((v) => v + 1);
    setError(false);
  }

  const date = (v: string) => new Date(v).toLocaleString(locale);

  const alerts: AlertItem[] = [];
  if (data) {
    if (data.policy.ai_paused) alerts.push({ key: "paused", level: "critical", text: t("IA en pause générale.", "AI globally paused.") });
    if (data.routingEnabled && !data.enabledTargets) alerts.push({ key: "no-target", level: "critical", text: t("Aucun modèle actif dans le routage.", "No active model in routing."), href: "/ai-routing" });
    if (data.routingEnabled && data.enabledTargets > 0 && data.readyTargets === 0) alerts.push({ key: "no-ready", level: "critical", text: t("Aucun modèle actif ne dispose d’une clé utilisable.", "No active model has a usable credential."), href: "/ai-routing" });
    if (data.routingEnabled) {
      for (const k of data.keys.filter((item) => item.enabled && !item.configured)) {
        alerts.push({ key: `key:${k.id}`, level: "critical", text: `${t("Secret absent pour la clé", "Missing secret for key")} ${k.id} (${k.provider})`, href: "/ai-routing" });
      }
      if (highErrorRate(data.traffic.success, data.traffic.failed, data.policy.error_percent)) {
        const pct = Math.round((100 * data.traffic.failed) / (data.traffic.success + data.traffic.failed));
        alerts.push({ key: "err-rate", level: "critical", text: `${t("Taux d’échec élevé sur 15 min :", "High failure rate (15 min):")} ${pct}%` });
      }
      for (const w of capacityWarnings(data.groups, data.policy.capacity_percent)) {
        alerts.push({ key: `cap:${w.group}:${w.metric}`, level: "warning", text: `${w.name} · ${w.metric.toUpperCase()} : ${w.used} / ${w.limit}` });
      }
      for (const h of data.health) {
        alerts.push({ key: `health:${h.scope}`, level: "warning", text: `${h.scope} · ${h.reason} · ${t("pause jusqu’au", "paused until")} ${date(h.blocked_until)}`, href: "/ai-routing" });
      }
    }
    if (data.overduePrivacy > 0) alerts.push({ key: "privacy", level: "critical", text: `${data.overduePrivacy} ${t("demandes RGPD au-delà de l’échéance indicative.", "privacy requests past indicative deadline.")}`, href: "/admin/requests" });
    if (data.overdueSupport > 0) alerts.push({ key: "support", level: "warning", text: `${data.overdueSupport} ${t("demandes d’assistance dépassent l’objectif de 7 jours.", "support requests exceed 7-day target.")}`, href: "/admin/requests" });
    if (data.traffic.interrupted > 0) alerts.push({ key: "interrupted", level: "warning", text: `${data.traffic.interrupted} ${t("tentatives interrompues à examiner.", "interrupted attempts to investigate.")}` });
    if (data.staleReservations > 0) alerts.push({ key: "stale", level: "warning", text: `${data.staleReservations} ${t("réservations de points expirées en attente de régularisation.", "expired point reservations awaiting reconciliation.")}` });
    if (!data.routingEnabled) alerts.push({ key: "routing-off", level: "info", text: t("Routage multi-clés désactivé : les appels à clé unique ne figurent pas dans les compteurs de routage.", "Multi-key routing disabled: single-key calls are excluded from routing counters.") });
    if (!data.pointsEnabled) alerts.push({ key: "points-off", level: "info", text: t("Facturation en points désactivée.", "Point charging disabled.") });
  }

  return (
    <main className="privacy-page">
      <header className="admin-page-header">
        <div className="admin-page-header-copy">
          <span className="registration-eyebrow">{t("PILOTAGE TEMPS RÉEL", "LIVE OPERATIONS")}</span>
          <h1>{t("État du service", "Service health")}</h1>
          <p>{t("Alertes actives, trafic IA, capacité des quotas et pause d’urgence. Les mesures s’actualisent à l’ouverture ou sur demande.", "Active alerts, AI traffic, quota capacity and emergency pause. Metrics refresh on load or on demand.")}</p>
        </div>
        <div className="admin-page-header-actions">
          <button className="button button-outline" disabled={busy} onClick={() => void handleRefresh()}>
            <RefreshCw size={15} /> {t("Actualiser", "Refresh")}
          </button>
        </div>
      </header>

      <nav className="admin-section-nav" aria-label={t("Accès rapide", "Quick access")}>
        <a href="#admin-section-0">{t("Alertes", "Alerts")}</a>
        <a href="#admin-section-1">{t("Trafic · 15 min", "Traffic · 15m")}</a>
        <a href="#admin-section-2">{t("Capacité", "Capacity")}</a>
        <a href="#admin-section-3">{t("Contrôles & seuils", "Controls & thresholds")}</a>
        <a href="#admin-section-4">{t("Erreurs · 24 h", "Errors · 24h")}</a>
        <a href="#admin-section-5">{t("Journal", "Audit log")}</a>
      </nav>

      <p role="status">{notice}</p>
      {error && <p role="alert">{t("Pilotage indisponible. Vérifiez la migration et la clé serveur. Les valeurs précédentes ne sont plus à jour.", "Operations unavailable. Check the migration and server key. Previous values are stale.")}</p>}
      {!data && !error && <p role="status">{t("Chargement…", "Loading…")}</p>}

      {data && (
        <>
          <small style={{ color: "var(--muted-foreground)" }}>{t("Mesure au", "Snapshot at")} {date(data.asOf)}</small>

          <section id="admin-section-0" className="panel">
            <h2>{t("Alertes et configuration", "Alerts and configuration")}</h2>
            {alerts.length === 0 ? (
              <div className="admin-alert-item is-ok">
                <span className="admin-severity is-ok">OK</span>
                <span>{t("Service opérationnel — aucune alerte active sur ce périmètre.", "Service operational — no active alerts in this scope.")}</span>
              </div>
            ) : (
              <ul className="admin-alert-list">
                {alerts.map((a) => (
                  <li key={a.key} className={`admin-alert-item is-${a.level}`}>
                    <span className={`admin-severity is-${a.level}`}>
                      {a.level === "critical" ? t("Critique", "Critical") : a.level === "warning" ? t("Attention", "Warning") : t("Info", "Info")}
                    </span>
                    <span>{a.href ? <Link href={a.href}>{a.text}</Link> : a.text}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section id="admin-section-1" className="panel">
            <h2>{t("Tentatives du routage · 15 minutes", "Routing attempts · 15 minutes")}</h2>
            <p>{t("Tentatives techniques enregistrées par le routeur IA (pas le nombre d’utilisateurs uniques).", "Technical attempts recorded by the AI router (not unique users).")}</p>
            <ul className="admin-traffic">
              {Object.entries(data.traffic).map(([key, value]) => (
                <li key={key}>
                  {({
                    attempts: t("Tentatives", "Attempts"),
                    success: t("Réussites", "Successes"),
                    failed: t("Échecs", "Failures"),
                    cancelled: t("Annulations", "Cancellations"),
                    running: t("En cours", "Running"),
                    interrupted: t("Interrompues", "Interrupted"),
                  } as Record<string, string>)[key]}
                  <strong>{value}</strong>
                </li>
              ))}
            </ul>
          </section>

          <section id="admin-section-2" className="panel">
            <h2>{t("Capacité configurée", "Configured capacity")}</h2>
            <p>{t("RPM et TPM : dernière minute. RPD : 24 heures glissantes. Tokens estimés réservés (les quotas réels restent ceux du fournisseur).", "RPM and TPM: last minute. RPD: rolling 24 hours. Tokens are reserved estimates (provider limits remain authoritative).")}</p>
            {data.groups.length === 0 ? (
              <p>{t("Aucun groupe de quotas configuré.", "No quota groups configured.")}</p>
            ) : (
              <ul>
                {data.groups.map((g) => (
                  <li key={g.id}>
                    <strong>{g.name}</strong>
                    <div className="admin-meter-grid">
                      {[
                        { label: "RPM", used: g.rpm, limit: g.limits.rpm },
                        { label: "TPM", used: g.tpm, limit: g.limits.tpm },
                        { label: "RPD", used: g.rpd, limit: g.limits.rpd },
                        { label: t("Simultanés", "Concurrent"), used: g.concurrency, limit: g.limits.concurrency },
                      ].map((m) => (
                        <div className="admin-meter" key={m.label}>
                          <div className="admin-meter-label">
                            <span>{m.label}</span>
                            <span>{m.used} / {m.limit}</span>
                          </div>
                          <div className="admin-meter-track">
                            <div className={`admin-meter-fill ${meterClass(m.used, m.limit)}`} style={{ width: `${Math.min(100, m.limit ? (m.used / m.limit) * 100 : 0)}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section id="admin-section-3" className="panel">
            <h2>{t("Contrôle et seuils", "Controls and thresholds")}</h2>
            <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
              <fieldset disabled={busy || error}>
                <label>
                  <span>
                    <input type="checkbox" checked={paused} onChange={(e) => setPaused(e.target.checked)} />{" "}
                    {t("Mettre toutes les nouvelles opérations IA en pause", "Pause all new AI operations")}
                  </span>
                </label>
                <p>{t("Consultation, modification manuelle, export et partage restent disponibles. Aucun appel refusé avant son lancement ne consomme de points.", "Viewing, manual editing, export and sharing remain available. Rejected calls consume no points.")}</p>
                <label>
                  {t("Seuil d’alerte d’échec (%) — minimum 5 tentatives", "Failure alert threshold (%) — min 5 attempts")}
                  <input type="number" min={1} max={100} required value={errorPercent} onChange={(e) => setErrorPercent(Number(e.target.value))} />
                </label>
                <label>
                  {t("Seuil d’alerte de capacité (%)", "Capacity alert threshold (%)")}
                  <input type="number" min={1} max={100} required value={capacityPercent} onChange={(e) => setCapacityPercent(Number(e.target.value))} />
                </label>
                <button className="button button-primary" disabled={!dirty}>{t("Vérifier et enregistrer", "Review and save")}</button>
              </fieldset>
            </form>
          </section>

          <section id="admin-section-4" className="panel">
            <h2>{t("50 dernières erreurs · 24 heures", "Last 50 errors · 24 hours")}</h2>
            <p>{t("Codes techniques uniquement, sans CV, transcription ni secret.", "Technical codes only, without CVs, transcripts or secrets.")}</p>
            {!data.errors.length && <p>{t("Aucune erreur enregistrée dans ce périmètre.", "No errors recorded in this scope.")}</p>}
            <ul>
              {data.errors.map((e) => (
                <li key={e.id}>
                  <span className="admin-badge account">{e.outcome}</span>{" "}
                  <strong>{e.provider}</strong> · {e.target_id} · {e.key_id} · <small>{date(e.created_at)}</small>
                </li>
              ))}
            </ul>
          </section>

          <section id="admin-section-5" className="panel">
            <h2>{t("50 derniers changements de réglages", "Last 50 settings changes")}</h2>
            <ul>
              {data.audit.map((a) => (
                <li key={a.id}>
                  <strong>{a.kind}</strong> · {date(a.created_at)}
                  <br />
                  <small style={{ overflowWrap: "anywhere" }}>Admin : {a.actor_id ?? "—"}</small>
                  <details>
                    <summary>{t("Détail", "Details")}</summary>
                    <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{JSON.stringify(a.summary, null, 2)}</pre>
                  </details>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      {confirmation}
    </main>
  );
}
