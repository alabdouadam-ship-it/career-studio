"use client";
import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { usePreferences } from "./preferences";
import { useConfirmAction } from "./confirm-action";
import { RETRY_ALERTS_BATCH_LIMIT } from "@/lib/privacy/purge-status";

type Preview = {
  enabled: boolean;
  serviceFlagEnabled?: boolean;
  policyEnabled?: boolean;
  executionMode?: "manual_confirmed" | "simulation";
  disabledReason?: "none" | "service_flag_off" | "db_policy_off" | "both_off";
  alertHealth?:
    | {
        status: "ok";
        pendingOrFailed: number;
        expiredProcessing: number;
        missingAlerts: number;
        missingActive: number;
        missingCancellations: number;
        actionableTotal: number;
      }
    | { status: "unavailable" };
  failedAlerts?: { status: "ok"; count: number } | { status: "unavailable" };
  failedAlertsCount?: number | null;
  jobs: { user_id: string; state: string; attempts: number; error_code: string | null; expires_at: string | null }[];
  total: number;
  ready: number;
  inactive: number;
  asOf: string;
  items: { id: string; email: string; eligible_at: string | null; last_activity: string; reason: string; eligible: boolean }[];
};

export function PurgePreview() {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);
  const { confirm, confirmation } = useConfirmAction();

  const [data, setData] = useState<Preview | null>(null);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [auditState, setAuditState] = useState<{
    status: "idle" | "checking" | "done" | "error";
    checkedAt?: string;
    lastSuccessAt?: string;
  }>({ status: "idle" });
  const auditRequestedRef = useRef(false);

  async function reconcileAlertsOnly() {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      const r = await fetch("/api/admin/purge/retry-alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "reconcile_only" }),
      });
      if (!r.ok) {
        setNotice(t("Impossible de synchroniser la file d’alertes.", "Could not backfill the alert queue."));
      } else {
        const res = (await r.json()) as { reconciled?: number };
        setNotice(
          t(
            `Synchronisation sans envoi terminée : ${res.reconciled ?? 0} alerte(s) ajoutée(s) à la file pour révision.`,
            `Backfill without sending finished: ${res.reconciled ?? 0} alert(s) added to the queue for review.`,
          ),
        );
      }
      setRevision((v) => v + 1);
    } catch {
      setNotice(t("Erreur lors de la synchronisation de la file d’alertes.", "Error while backfilling the alert queue."));
    } finally {
      setBusy(false);
    }
  }

  async function retryAlerts() {
    if (busy) return;
    const retryableCount =
      data?.alertHealth?.status === "ok"
        ? data.alertHealth.pendingOrFailed + data.alertHealth.expiredProcessing
        : data?.failedAlerts?.status === "ok"
          ? data.failedAlerts.count
          : 0;
    const batchCount = Math.min(retryableCount, RETRY_ALERTS_BATCH_LIMIT);
    const ok = await confirm({
      title: t("Relancer l’envoi des alertes en file ?", "Retry sending queued alerts?"),
      subject:
        retryableCount > RETRY_ALERTS_BATCH_LIMIT
          ? t(
              `${batchCount} alerte(s) traitée(s) dans ce lot (sur ${retryableCount} en file, limite ${RETRY_ALERTS_BATCH_LIMIT}/lot)`,
              `${batchCount} alert(s) processed in this batch (of ${retryableCount} queued, max ${RETRY_ALERTS_BATCH_LIMIT}/batch)`,
            )
          : t(
              `${batchCount} alerte(s) en attente/échec ou à verrou expiré`,
              `${batchCount} pending/failed or expired-lease alert(s)`,
            ),
      description: t(
        "Seules les alertes déjà présentes dans la file seront relancées. Les événements manquants ne sont pas envoyés sans synchronisation préalable.",
        "Only alerts already present in the outbox will be retried. Missing events are not sent without explicit backfill first.",
      ),
      action: t("Envoyer maintenant", "Send now"),
      destructive: false,
    });
    if (!ok) return;

    setBusy(true);
    setNotice("");
    try {
      const r = await fetch("/api/admin/purge/retry-alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "retry" }),
      });
      const res = (await r.json().catch(() => null)) as {
        delivered?: number;
        failed?: number;
        superseded?: number;
        unavailable?: number;
        listFailed?: boolean;
        reconcileFailed?: boolean;
      } | null;
      if (!r.ok || res?.listFailed) {
        setNotice(
          res?.listFailed
            ? t(
                "Échec de lecture de la file d’alertes : aucun e-mail n’a été envoyé. Réessayez ou vérifiez les journaux serveur.",
                "Failed to read the alert queue: no emails were sent. Retry or check server logs.",
              )
            : t("Impossible de relancer les alertes e-mail.", "Could not retry email alerts."),
        );
      } else {
        const unavailableCount = res?.unavailable ?? 0;
        const base = t(
          `Relance terminée : ${res?.delivered ?? 0} envoyée(s), ${res?.failed ?? 0} en échec, ${res?.superseded ?? 0} obsolète(s)`,
          `Retry finished: ${res?.delivered ?? 0} delivered, ${res?.failed ?? 0} failed, ${res?.superseded ?? 0} superseded`,
        );
        const extra =
          unavailableCount > 0 || res?.reconcileFailed
            ? t(
                `, ${unavailableCount} indisponible(s) (vérification partielle).`,
                `, ${unavailableCount} unavailable (partial check).`,
              )
            : ".";
        setNotice(base + extra);
      }
      setRevision((v) => v + 1);
    } catch {
      setNotice(t("Erreur lors de la relance des alertes.", "Error while retrying alerts."));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const c = new AbortController();
    fetch(`/api/admin/purge?page=${page}`, { cache: "no-store", signal: c.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const d = (await r.json()) as Preview;
        if (!c.signal.aborted) {
          setData(d);
          setError(false);
          const wasAudit = auditRequestedRef.current;
          auditRequestedRef.current = false;
          setAuditState({
            status: wasAudit ? "done" : "idle",
            checkedAt: d.asOf,
            lastSuccessAt: d.asOf,
          });
        }
      })
      .catch(() => {
        if (!c.signal.aborted) {
          setError(true);
          const wasAudit = auditRequestedRef.current;
          auditRequestedRef.current = false;
          if (wasAudit) {
            setAuditState((prev) => ({ status: "error", lastSuccessAt: prev.lastSuccessAt }));
          }
        }
      });
    return () => c.abort();
  }, [page, revision]);

  async function run(id: string, label: string) {
    if (busy || !data?.enabled) return;
    const ok = await confirm({
      title: t("Supprimer définitivement ce compte ?", "Permanently delete this account?"),
      subject: label,
      description: t(
        "Cette action est irréversible : le profil, les documents, candidatures, liens publics et l’accès seront effacés.",
        "This action cannot be undone: profile, documents, applications, shared links and sign-in access will be permanently erased.",
      ),
      action: t("Supprimer définitivement", "Delete permanently"),
      destructive: true,
    });
    if (!ok) return;

    setBusy(true);
    setNotice("");
    try {
      const r = await fetch("/api/admin/purge/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [id], confirm: "DELETE" }),
      });
      const d = (await r.json()) as { results?: { id?: string; state?: string; status?: string; error?: string }[] };
      if (!r.ok) {
        setNotice(t("Exécution refusée ou indisponible.", "Execution denied or unavailable."));
      } else {
        const first = Array.isArray(d.results) ? d.results[0] : null;
        const outcome = first?.state ?? first?.status ?? (first?.error ? `${t("Erreur", "Error")}: ${first.error}` : t("Traitement lancé", "Job processed"));
        setNotice(`${label} — ${outcome}`);
      }
      setRevision((v) => v + 1);
    } catch {
      setNotice(t("Résultat incertain. Actualisez avant de réessayer.", "Uncertain result. Refresh before retrying."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="privacy-page">
      <header className="admin-page-header">
        <div className="admin-page-header-copy">
          <span className="registration-eyebrow">{t("CONFORMITÉ RGPD", "GDPR COMPLIANCE")}</span>
          <h1>{t("Conservation et purge des comptes", "Account retention and purge")}</h1>
          <p>{t("Suivi des demandes de suppression volontaires après délai de grâce et des comptes inactifs. Les administrateurs sont toujours exclus.", "Track voluntary deletion requests past their grace period and inactive accounts. Administrators are always excluded.")}</p>
        </div>
        <div className="admin-page-header-actions">
          <button className="button button-outline" disabled={busy} onClick={() => { setData(null); setRevision((v) => v + 1); }}>
            <RefreshCw size={15} /> {t("Actualiser", "Refresh")}
          </button>
        </div>
      </header>

      <p role="status">{notice}</p>

      {data && (
        <div className={`admin-alert-item ${data.enabled ? "is-warning" : "is-info"}`}>
          <span className={`admin-severity ${data.enabled ? "is-warning" : "is-info"}`}>
            {data.enabled ? t("Moteur activé", "Engine active") : t("Simulation", "Dry run")}
          </span>
          <div>
            <div>
              {data.enabled
                ? t("Moteur activé — exécution manuelle compte par compte avec confirmation.", "Engine enabled — manual per-account execution with confirmation.")
                : data.disabledReason === "db_policy_off"
                  ? t("Simulation uniquement — la variable de service ACCOUNT_PURGE_ENABLED est activée, mais la politique base de données (purge_policy.enabled) est désactivée.", "Simulation only — service flag ACCOUNT_PURGE_ENABLED is on, but database policy (purge_policy.enabled) is disabled.")
                  : data.disabledReason === "service_flag_off"
                    ? t("Simulation uniquement — la politique base de données est activée, mais la variable de service ACCOUNT_PURGE_ENABLED est désactivée.", "Simulation only — database policy is on, but service flag ACCOUNT_PURGE_ENABLED is disabled.")
                    : t("Simulation uniquement — les deux verrous (ACCOUNT_PURGE_ENABLED et purge_policy.enabled) sont désactivés, aucune donnée ne peut être effacée.", "Simulation only — both locks (ACCOUNT_PURGE_ENABLED and purge_policy.enabled) are disabled, no data can be erased.")}
            </div>
            <div className="admin-member-indicators" style={{ marginTop: 8 }}>
              <span className={`admin-badge ${data.serviceFlagEnabled ? "active" : ""}`}>
                {t("Variable service (ACCOUNT_PURGE_ENABLED) : ", "Service flag (ACCOUNT_PURGE_ENABLED): ")}
                {data.serviceFlagEnabled ? t("Activée", "Enabled") : t("Désactivée", "Disabled")}
              </span>
              <span className={`admin-badge ${data.policyEnabled ? "active" : ""}`}>
                {t("Politique BD (purge_policy.enabled) : ", "DB policy (purge_policy.enabled): ")}
                {data.policyEnabled ? t("Activée", "Enabled") : t("Désactivée", "Disabled")}
              </span>
              <span className={`admin-badge ${data.enabled ? "account" : "ai"}`}>
                {t("Mode effectif : ", "Effective mode: ")}
                {data.enabled ? t("Exécution manuelle confirmée", "Confirmed manual execution") : t("Simulation uniquement", "Simulation only")}
              </span>
            </div>
          </div>
        </div>
      )}

      {data && data.failedAlerts && (
        <div className={`admin-alert-item ${data.failedAlerts.status === "unavailable" || data.failedAlerts.count > 0 ? "is-warning" : "is-info"}`}>
          <span className={`admin-severity ${data.failedAlerts.status === "unavailable" || data.failedAlerts.count > 0 ? "is-warning" : "is-info"}`}>
            {t("Alertes e-mail admin", "Admin email alerts")}
          </span>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div>
              {data.failedAlerts.status === "unavailable"
                ? t("Statut des alertes indisponible (erreur de lecture du journal d’envoi — vérifiez la migration ou les journaux serveur).", "Alert status unavailable (outbox read error — check migration or server logs).")
                : data.alertHealth?.status === "ok"
                  ? data.alertHealth.actionableTotal === 0
                    ? t("0 alerte en attente/échec, 0 verrou expiré, 0 événement manquant (indépendant des demandes de suppression ci-dessous).", "0 pending/failed alerts, 0 expired leases, 0 missing events (independent from deletion requests below).")
                    : t(
                        `${data.alertHealth.pendingOrFailed} en attente/échec · ${data.alertHealth.expiredProcessing} verrou(s) expiré(s) · ${data.alertHealth.missingAlerts} événement(s) sans ligne dans la file.`,
                        `${data.alertHealth.pendingOrFailed} pending/failed · ${data.alertHealth.expiredProcessing} expired lease(s) · ${data.alertHealth.missingAlerts} event(s) missing from outbox.`,
                      )
                  : data.failedAlerts.count === 0
                    ? t("0 alerte e-mail en attente ou en échec (indépendant des demandes de suppression ci-dessous).", "0 pending or failed email alerts (independent from deletion requests below).")
                    : t(`${data.failedAlerts.count} alerte(s) e-mail en attente ou en échec.`, `${data.failedAlerts.count} pending or failed email alert(s).`)}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              <button
                type="button"
                className="button button-outline small-button"
                disabled={busy || auditState.status === "checking"}
                onClick={() => {
                  auditRequestedRef.current = true;
                  setAuditState((prev) => ({ status: "checking", lastSuccessAt: prev.lastSuccessAt }));
                  setRevision((v) => v + 1);
                }}
              >
                {auditState.status === "checking"
                  ? t("Vérification en cours…", "Auditing…")
                  : t("Vérifier la file (sans envoi)", "Audit alert queue (no send)")}
              </button>
              {data.alertHealth?.status === "ok" && data.alertHealth.missingAlerts > 0 && (
                <button
                  type="button"
                  className="button button-outline small-button"
                  disabled={busy}
                  onClick={() => void reconcileAlertsOnly()}
                >
                  {t("Synchroniser les manquants (sans envoi)", "Backfill missing (no send)")}
                </button>
              )}
              {((data.alertHealth?.status === "ok" && (data.alertHealth.pendingOrFailed + data.alertHealth.expiredProcessing) > 0) ||
                (!data.alertHealth && data.failedAlerts.status === "ok" && data.failedAlerts.count > 0)) && (
                <button type="button" className="button button-outline small-button" disabled={busy} onClick={() => void retryAlerts()}>
                  {t("Réessayer l’envoi (manuel)", "Retry sending (manual)")}
                </button>
              )}
            </div>
            {auditState.status !== "idle" && (
              <small role="status" style={{ opacity: 0.85 }}>
                {auditState.status === "checking"
                  ? t("Vérification de la file d’alertes en cours…", "Auditing alert queue…")
                  : auditState.status === "done" && auditState.checkedAt
                    ? t(
                        `File vérifiée à ${new Date(auditState.checkedAt).toLocaleTimeString(locale)}.`,
                        `Alert queue audited at ${new Date(auditState.checkedAt).toLocaleTimeString(locale)}.`,
                      )
                    : t(
                        `Échec de la vérification de la file${auditState.lastSuccessAt ? ` (dernier succès : ${new Date(auditState.lastSuccessAt).toLocaleTimeString(locale)})` : ""}.`,
                        `Alert queue audit failed${auditState.lastSuccessAt ? ` (last success: ${new Date(auditState.lastSuccessAt).toLocaleTimeString(locale)})` : ""}.`,
                      )}
              </small>
            )}
          </div>
        </div>
      )}

      <details className="panel">
        <summary>{t("Règles de suppression et périmètre", "Deletion rules and scope")}</summary>
        <p>{t("Demandes volontaires : délai minimal de 7 jours. Inactivité : 12 mois avec préavis de 30 jours. Aucun préavis par e-mail n’est encore envoyé : les comptes inactifs restent bloqués pour la purge.", "Voluntary requests: minimum 7-day delay. Inactivity: 12 months with 30 days notice. Email notices are not sent yet: inactive accounts remain blocked from purge.")}</p>
        <p>{t("Périmètre : profil, imports, documents et versions, candidatures, calendrier, invitations, liens publics et connexion. Historique minimal après fermeture : 3 mois ; factures séparées.", "Scope: profile, imports, documents and versions, applications, calendar, invitations, public links and sign-in. Minimal history after closure: 3 months; invoices separate.")}</p>
      </details>

      {error ? (
        <p role="alert">{t("Simulation indisponible. Vérifiez la migration ou réessayez.", "Simulation unavailable. Check the migration or retry.")}</p>
      ) : !data ? (
        <p role="status">{t("Chargement…", "Loading…")}</p>
      ) : (
        <section className="panel">
          <h2>{data.total} {t("comptes concernés", "affected accounts")}</h2>
          <p>
            {data.ready} {t("demandes après délai", "requests past grace period")} · {data.inactive} {t("comptes inactifs sans préavis", "inactive accounts without notice")} · <small>{new Date(data.asOf).toLocaleString(locale)}</small>
          </p>
          {data.items.length === 0 ? (
            <p>{t("Aucun compte concerné pour le moment.", "No affected accounts at this time.")}</p>
          ) : (
            <ul>
              {data.items.map((i) => {
                const statusLabel =
                  i.reason === "inactive"
                    ? t("Inactivité — préavis requis", "Inactive — notice required")
                    : i.eligible
                      ? data.enabled
                        ? t("Prêt pour suppression manuelle", "Ready for manual deletion")
                        : t("Délai écoulé — simulation uniquement", "Grace period elapsed — simulation only")
                      : t("Délai d’annulation en cours", "Cancellation period in progress");
                const badgeTone = i.reason === "inactive" ? "" : i.eligible ? "account" : "ai";
                return (
                  <li key={i.id}>
                    <div className="admin-detail-header" style={{ borderBottom: 0, paddingBottom: 0 }}>
                      <div>
                        <strong>{i.email || i.id}</strong>
                        <div className="admin-member-indicators" style={{ marginTop: 6 }}>
                          <span className={`admin-badge ${badgeTone}`}>{statusLabel}</span>
                        </div>
                        <p style={{ marginTop: 6, marginBottom: 0, fontSize: 13 }}>
                          {t("Dernière activité : ", "Last activity: ")}{new Date(i.last_activity).toLocaleString(locale)}
                          {i.eligible_at && <> · {t("Éligible : ", "Eligible: ")}{new Date(i.eligible_at).toLocaleString(locale)}</>}
                        </p>
                      </div>
                      {data.enabled && i.eligible && (
                        <button className="button button-danger-outline" disabled={busy} onClick={() => void run(i.id, i.email || i.id)}>
                          {t("Exécuter la suppression", "Execute deletion")}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="admin-pagination">
            <button className="button button-outline" disabled={page === 1} onClick={() => { setData(null); setPage((v) => v - 1); }}>
              {t("Précédent", "Previous")}
            </button>
            <span>{page} / {Math.max(1, Math.ceil(data.total / 25))}</span>
            <button className="button button-outline" disabled={page * 25 >= data.total} onClick={() => { setData(null); setPage((v) => v + 1); }}>
              {t("Suivant", "Next")}
            </button>
          </div>
        </section>
      )}

      {data && (
        <section className="panel">
          <h2>{t("50 derniers traitements", "Latest 50 jobs")}</h2>
          {data.jobs.length === 0 ? (
            <p>{t("Aucun traitement enregistré.", "No purge jobs recorded.")}</p>
          ) : (
            <ul>
              {data.jobs.map((j) => (
                <li key={j.user_id}>
                  <span className={`admin-badge ${j.state === "completed" ? "active" : j.error_code ? "account" : "ai"}`}>{j.state}</span>{" "}
                  <code>{j.user_id}</code> · {j.attempts} {t("tentatives", "attempts")}
                  {j.error_code && <strong> · {j.error_code}</strong>}
                  {j.expires_at && <small style={{ display: "block" }}>{t("Effacement de la trace : ", "Trace expires: ")}{new Date(j.expires_at).toLocaleString(locale)}</small>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {confirmation}
    </main>
  );
}
