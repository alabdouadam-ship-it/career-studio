"use client";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { usePreferences } from "./preferences";
import type { ProductEventName, TelemetrySummary } from "@/lib/telemetry-shared";

type AnalyticsResponse = {
  days: number;
  migrationRequired: boolean;
  summary: TelemetrySummary;
};

const FUNNEL_LABELS: Record<ProductEventName, [string, string]> = {
  landing_viewed: ["Visites page d’accueil", "Landing page views"],
  signup_started: ["Clics « Continuer avec Google »", "Google sign-in clicks"],
  signup_completed: ["Inscriptions", "Sign-ups"],
  session_started: ["Sessions actives (retour)", "Active sessions (return)"],
  cv_import_succeeded: ["Imports CV réussis", "CV imports succeeded"],
  cv_import_failed: ["Imports CV échoués", "CV imports failed"],
  offer_analyzed: ["Offres analysées", "Offers analyzed"],
  documents_generated: ["Documents générés (CV / lettre)", "Documents generated (CV / letter)"],
  document_exported: ["Documents exportés (PDF / Word) ★", "Documents exported (PDF / Word) ★"],
  points_insufficient_seen: ["Solde insuffisant affiché", "Insufficient points seen"],
  checkout_started: ["Paiements Stripe démarrés", "Stripe checkouts started"],
  checkout_completed: ["Achats confirmés", "Completed purchases"],
};

export function AdminAnalytics() {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const tr = (a: string, b: string) => (fr ? a : b);

  const [days, setDays] = useState<7 | 30>(30);
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/admin/analytics?days=${days}`, { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error("load_failed");
        const json = (await r.json()) as AnalyticsResponse;
        if (!controller.signal.aborted) {
          setData(json);
          setError(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [days, refresh]);

  const summary = data?.summary;
  const usd = (v: number) =>
    new Intl.NumberFormat(fr ? "fr-FR" : "en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 4,
      maximumFractionDigits: 4,
    }).format(v);

  return (
    <div className="admin-stack">
      <div className="admin-page-head">
        <div>
          <h1>{tr("Mesures produit et marges IA", "Product analytics & AI margins")}</h1>
          <p>
            {tr(
              "Funnel d’activation (sans cookies tiers) et consommation réelle de tokens par tâche IA.",
              "Activation funnel (cookie-free, hosted in Supabase) and real AI token consumption per task.",
            )}
          </p>
        </div>
        <div className="admin-inline-actions">
          <button
            type="button"
            className={`button small-button ${days === 7 ? "button-primary" : "button-outline"}`}
            onClick={() => { setLoading(true); setDays(7); }}
          >
            {tr("7 jours", "7 days")}
          </button>
          <button
            type="button"
            className={`button small-button ${days === 30 ? "button-primary" : "button-outline"}`}
            onClick={() => { setLoading(true); setDays(30); }}
          >
            {tr("30 jours", "30 days")}
          </button>
          <button
            type="button"
            className="button button-outline small-button"
            onClick={() => { setLoading(true); setRefresh((n) => n + 1); }}
          >
            <RefreshCw size={14} aria-hidden="true" />
            {tr("Actualiser", "Refresh")}
          </button>
        </div>
      </div>

      {data?.migrationRequired && (
        <section className="panel" role="status">
          <strong>{tr("Migration SQL requise", "SQL migration required")}</strong>
          <p>
            {tr(
              "Exécutez le fichier supabase/migrations/20261117100000_product_telemetry.sql dans Supabase SQL Editor pour activer l’enregistrement du funnel et des tokens réels.",
              "Run supabase/migrations/20261117100000_product_telemetry.sql in the Supabase SQL Editor to enable funnel events and real token telemetry.",
            )}
          </p>
        </section>
      )}

      {error && (
        <p className="inline-error" role="alert">
          {tr("Impossible de charger les mesures.", "Could not load analytics.")}
        </p>
      )}

      {loading && !summary ? (
        <p role="status">{tr("Chargement…", "Loading…")}</p>
      ) : summary ? (
        <>
          <section className="admin-kpi-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12 }}>
            <div className="panel">
              <small>{tr("Indicateur clé (exportateurs)", "North Star (exporters)")}</small>
              <strong style={{ display: "block", fontSize: 26, marginTop: 4 }}>{summary.northStarExporters}</strong>
            </div>
            <div className="panel">
              <small>{tr("Appels IA mesurés", "Measured AI calls")}</small>
              <strong style={{ display: "block", fontSize: 26, marginTop: 4 }}>{summary.totalAiCalls}</strong>
            </div>
            <div className="panel">
              <small>{tr("Taux d’erreur IA", "AI error rate")}</small>
              <strong style={{ display: "block", fontSize: 26, marginTop: 4 }}>{summary.overallAiErrorRatePct}%</strong>
            </div>
            <div className="panel">
              <small>{tr("Coût IA réel estimé (USD)", "Estimated real AI cost (USD)")}</small>
              <strong style={{ display: "block", fontSize: 26, marginTop: 4 }}>{usd(summary.totalEstimatedAiUsd)}</strong>
            </div>
          </section>

          <section className="panel">
            <h2>{tr(`Entonnoir d’activation (${days} j)`, `Activation funnel (${days} d)`)}</h2>
            <table className="admin-table" style={{ width: "100%", borderCollapse: "collapse", marginTop: 10 }}>
              <thead>
                <tr>
                  <th style={{ textAlign: "left", padding: "8px 6px" }}>{tr("Étape", "Step")}</th>
                  <th style={{ textAlign: "right", padding: "8px 6px" }}>{tr("Utilisateurs uniques", "Unique users")}</th>
                  <th style={{ textAlign: "right", padding: "8px 6px" }}>{tr("Événements", "Events")}</th>
                </tr>
              </thead>
              <tbody>
                {summary.funnel.map((step) => (
                  <tr key={step.eventName} style={{ borderTop: "1px solid var(--border)" }}>
                    <td style={{ padding: "8px 6px" }}>{tr(FUNNEL_LABELS[step.eventName][0], FUNNEL_LABELS[step.eventName][1])}</td>
                    <td style={{ textAlign: "right", padding: "8px 6px", fontWeight: 600 }}>{step.uniqueUsers}</td>
                    <td style={{ textAlign: "right", padding: "8px 6px" }}>{step.totalEvents}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="panel">
            <h2>{tr(`Tokens réels et coût par tâche IA (${days} j)`, `Real tokens & cost per AI task (${days} d)`)}</h2>
            {summary.tasks.length === 0 ? (
              <p className="field-help">{tr("Aucun appel IA mesuré sur cette période.", "No measured AI calls in this period.")}</p>
            ) : (
              <table className="admin-table" style={{ width: "100%", borderCollapse: "collapse", marginTop: 10 }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: "left", padding: "8px 6px" }}>{tr("Tâche", "Task")}</th>
                    <th style={{ textAlign: "right", padding: "8px 6px" }}>{tr("Appels", "Calls")}</th>
                    <th style={{ textAlign: "right", padding: "8px 6px" }}>{tr("Erreurs", "Errors")}</th>
                    <th style={{ textAlign: "right", padding: "8px 6px" }}>{tr("Moy. entrée", "Avg in")}</th>
                    <th style={{ textAlign: "right", padding: "8px 6px" }}>{tr("Moy. sortie", "Avg out")}</th>
                    <th style={{ textAlign: "right", padding: "8px 6px" }}>p95 (ms)</th>
                    <th style={{ textAlign: "right", padding: "8px 6px" }}>{tr("Coût moy.", "Avg cost")}</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.tasks.map((task) => (
                    <tr key={task.task} style={{ borderTop: "1px solid var(--border)" }}>
                      <td style={{ padding: "8px 6px", fontFamily: "monospace" }}>{task.task}</td>
                      <td style={{ textAlign: "right", padding: "8px 6px" }}>{task.calls}</td>
                      <td style={{ textAlign: "right", padding: "8px 6px" }}>{task.errorRatePct}%</td>
                      <td style={{ textAlign: "right", padding: "8px 6px" }}>{task.avgInputTokens.toLocaleString(locale)}</td>
                      <td style={{ textAlign: "right", padding: "8px 6px" }}>{task.avgOutputTokens.toLocaleString(locale)}</td>
                      <td style={{ textAlign: "right", padding: "8px 6px" }}>{task.p95LatencyMs.toLocaleString(locale)}</td>
                      <td style={{ textAlign: "right", padding: "8px 6px", fontWeight: 600 }}>{usd(task.avgCostUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
