"use client";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { usePreferences } from "./preferences";
import { useConfirmAction } from "./confirm-action";

type Preview = {
  enabled: boolean;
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

  useEffect(() => {
    const c = new AbortController();
    fetch(`/api/admin/purge?page=${page}`, { cache: "no-store", signal: c.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const d = (await r.json()) as Preview;
        if (!c.signal.aborted) {
          setData(d);
          setError(false);
        }
      })
      .catch(() => {
        if (!c.signal.aborted) setError(true);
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
          <span>
            {data.enabled
              ? t("Moteur activé — exécution manuelle compte par compte avec confirmation.", "Engine enabled — manual per-account execution with confirmation.")
              : t("Moteur désactivé — simulation uniquement, aucune donnée ne peut être effacée depuis cet écran.", "Engine disabled — simulation only, no data can be erased from this screen.")}
          </span>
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
