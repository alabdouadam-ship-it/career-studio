"use client";
import { useEffect, useState } from "react";
import { BarChart3, RefreshCw, Table } from "lucide-react";
import { usePreferences } from "@/components/preferences";
import { analyticsResponseSchema, type PrivateAnalyticsPayload } from "@/lib/sharing/analytics-ticket";

export function PrivateAnalyticsPanel({
  endpoint,
  kind,
  compact = false,
}: {
  /** e.g. "/api/showcase-audience" or "/api/shared-cv-audience?shareId=..." */
  endpoint: string;
  kind: "showcase" | "document";
  compact?: boolean;
}) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);

  const [days, setDays] = useState<7 | 30 | 90>(7);
  const [data, setData] = useState<PrivateAnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [showTable, setShowTable] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const c = new AbortController();
    const sep = endpoint.includes("?") ? "&" : "?";
    void fetch(`${endpoint}${sep}days=${days}`, { cache: "no-store", signal: c.signal })
      .then(async (r) => {
        if (!r.ok) throw Error("unavailable");
        const parsed = analyticsResponseSchema.parse(await r.json());
        if (!c.signal.aborted) {
          setData(parsed);
          setError(false);
        }
      })
      .catch(() => {
        if (!c.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [endpoint, days, tick]);

  const secondaryMetricLabel =
    kind === "showcase"
      ? t("Clics sur « Contacter »", "“Contact” clicks")
      : t("Téléchargements PDF", "PDF downloads");
  const secondaryMetricValue =
    kind === "showcase" ? (data?.totals.contactClicks ?? 0) : (data?.totals.pdfClicks ?? 0);

  const maxDayViews = Math.max(1, ...(data?.days.map((d) => d.views) ?? [1]));

  return (
    <section className={"analytics-panel" + (compact ? " is-compact" : "")} aria-label={t("Statistiques privées", "Private statistics")}>
      <div className="analytics-header">
        <div className="analytics-title">
          <BarChart3 size={18} aria-hidden="true" />
          <h3>{t("Statistiques privées", "Private statistics")}</h3>
        </div>
        <div className="analytics-periods" role="group" aria-label={t("Période", "Period")}>
          {([7, 30, 90] as const).map((p) => (
            <button
              key={p}
              type="button"
              className={"button small-button " + (days === p ? "button-primary" : "button-outline")}
              aria-pressed={days === p}
              onClick={() => {
                setLoading(true);
                setError(false);
                setDays(p);
              }}
            >
              {p} {fr ? "j" : "d"}
            </button>
          ))}
        </div>
      </div>

      {loading && <p role="status" className="field-help">{t("Chargement des statistiques…", "Loading statistics…")}</p>}

      {!loading && error && (
        <div className="analytics-state is-error" role="alert">
          <p>{t("Données indisponibles.", "Data unavailable.")}</p>
          <button type="button" className="button button-outline small-button" onClick={() => { setLoading(true); setError(false); setTick((v) => v + 1); }}>
            <RefreshCw size={14} aria-hidden="true" />
            {t("Réessayer", "Retry")}
          </button>
        </div>
      )}

      {!loading && !error && data && !data.enabled && (
        <div className="analytics-state is-disabled" role="status">
          <strong>{t("Statistiques désactivées", "Statistics disabled")}</strong>
          <p className="field-help">
            {t(
              "La mesure d’audience est désactivée sur cette instance. Vos liens et votre vitrine fonctionnent normalement.",
              "Audience measurement is disabled on this instance. Your links and showcase continue working normally.",
            )}
          </p>
        </div>
      )}

      {!loading && !error && data && data.enabled && (
        <>
          {data.newlyStarted && data.totals.views === 0 && (
            <p className="analytics-state is-new" role="status">
              {t(
                "Collecte démarrée récemment. Les premières consultations apparaîtront ici.",
                "Collection started recently. The first views will appear here.",
              )}
            </p>
          )}

          <div className="analytics-kpis">
            <div className="analytics-kpi">
              <span>{t("Consultations", "Views")}</span>
              <strong>{data.totals.views}</strong>
              {data.previousPeriodComparable && data.previousViews !== null && (
                <small>
                  {t(
                    `Période précédente : ${data.previousViews}`,
                    `Previous period: ${data.previousViews}`,
                  )}
                </small>
              )}
            </div>
            <div className="analytics-kpi">
              <span>{secondaryMetricLabel}</span>
              <strong>{secondaryMetricValue}</strong>
            </div>
          </div>

          {data.totals.views === 0 && !data.newlyStarted ? (
            <p className="analytics-state is-empty" role="status">
              {t("Aucune consultation sur cette période.", "No views during this period.")}
            </p>
          ) : (
            <div className="analytics-chart-block">
              <div className="analytics-chart-toolbar">
                <span className="field-help">
                  {t("Agrégation quotidienne (heure de Paris)", "Daily aggregation (Europe/Paris)")}
                </span>
                <button
                  type="button"
                  className="button button-outline small-button"
                  aria-pressed={showTable}
                  onClick={() => setShowTable((v) => !v)}
                >
                  <Table size={14} aria-hidden="true" />
                  {showTable ? t("Masquer le tableau", "Hide table") : t("Afficher en tableau", "Show as table")}
                </button>
              </div>

              <div className="analytics-bars" role="img" aria-label={t(`Évolution quotidienne sur ${days} jours`, `Daily trend over ${days} days`)}>
                {data.days.map((entry) => {
                  const pct = Math.round((entry.views / maxDayViews) * 100);
                  return (
                    <div
                      key={entry.day}
                      className="analytics-bar-col"
                      title={`${entry.day}: ${entry.views} ${t("consultation(s)", "view(s)")}`}
                    >
                      <span className="analytics-bar-fill" style={{ height: `${Math.max(entry.views > 0 ? 8 : 2, pct)}%` }} />
                    </div>
                  );
                })}
              </div>

              {showTable && (
                <div className="analytics-table-wrap">
                  <table className="analytics-table">
                    <thead>
                      <tr>
                        <th>{t("Jour", "Day")}</th>
                        <th>{t("Consultations", "Views")}</th>
                        <th>{secondaryMetricLabel}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.days
                        .slice()
                        .reverse()
                        .map((entry) => (
                          <tr key={entry.day}>
                            <td>{entry.day}</td>
                            <td>{entry.views}</td>
                            <td>{kind === "showcase" ? entry.contactClicks : entry.pdfClicks}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          <details className="analytics-help">
            <summary>{t("Comprendre ces chiffres", "Understand these numbers")}</summary>
            <p className="field-help">
              {t(
                "Un chargement visible compte une consultation ; des visites répétées peuvent augmenter le total. Vos propres visites connecté(e), les robots connus et les signaux DNT/GPC sont exclus. Aucun cookie de suivi ni adresse IP n’est enregistré. Un clic sur un bouton ne prouve pas l’envoi d’un message ni la lecture complète du document. Conservation : 90 jours (heure de Paris).",
                "One visible page load counts as one view; repeat visits may increase the total. Your own signed-in visits, known bots, and DNT/GPC signals are excluded. No tracking cookies or IP addresses are stored. A button click does not prove a message was sent or a document was read in full. Retention: 90 days (Europe/Paris).",
              )}
            </p>
            {data.trackingSince && Number.isFinite(Date.parse(data.trackingSince)) && (
              <p className="field-help">
                {t("Début de la mesure pour cette version : ", "Measurement started for this version: ")}
                <time dateTime={data.trackingSince}>
                  {new Date(data.trackingSince).toLocaleDateString(fr ? "fr-FR" : "en-GB", { dateStyle: "long" })}
                </time>
              </p>
            )}
          </details>
        </>
      )}
    </section>
  );
}
