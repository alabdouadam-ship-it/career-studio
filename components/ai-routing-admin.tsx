"use client";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { usePreferences } from "./preferences";
import { useConfirmAction } from "./confirm-action";
import type { RoutingConfig } from "@/lib/ai/routing-config";
import type { routingReadiness } from "@/lib/ai/routing-config";
import { AIRoutingReadiness } from "@/components/ai-routing-readiness";

type Snapshot = {
  readiness: ReturnType<typeof routingReadiness>;
  asOf: string;
  config: RoutingConfig;
  version: string;
  enabled: boolean;
  example: RoutingConfig;
  keys: { id: string; configured: boolean }[];
  health: { scope: string; reason: string; blocked_until: string }[];
  attempts: {
    key_id: string;
    target_id: string;
    outcome: string | null;
    elapsed_ms: number | null;
    created_at: string;
    lease_until: string;
    finished_at: string | null;
  }[];
};

type AttemptFilter = "all" | "failed" | "running";

export function AIRoutingAdmin() {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);
  const { confirm, confirmation } = useConfirmAction();

  const [data, setData] = useState<Snapshot | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [attemptFilter, setAttemptFilter] = useState<AttemptFilter>("all");
  const [attemptPage, setAttemptPage] = useState(1);

  const failure = fr
    ? "Impossible de charger ou d’enregistrer la configuration. Vérifiez la migration et la clé serveur."
    : "Could not load or save configuration. Check the migration and server key.";

  useEffect(() => {
    let alive = true;
    void fetch("/api/ai-routing")
      .then(async (r) => {
        if (!r.ok) throw new Error();
        return (await r.json()) as Snapshot;
      })
      .then(
        (s) => {
          if (alive) {
            setData(s);
            setDraft(JSON.stringify(s.config, null, 2));
          }
        },
        () => {
          if (alive) setError(failure);
        },
      );
    return () => {
      alive = false;
    };
  }, [failure]);

  const dirty = Boolean(data && draft !== JSON.stringify(data.config, null, 2));
  let jsonValid = true;
  if (draft.trim()) {
    try {
      JSON.parse(draft);
    } catch {
      jsonValid = false;
    }
  }

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function refresh(replace = false) {
    const r = await fetch("/api/ai-routing");
    if (!r.ok) throw new Error();
    const s = (await r.json()) as Snapshot;
    setData((current) => (replace || !current ? s : { ...s, config: current.config, version: current.version }));
    if (replace) setDraft(JSON.stringify(s.config, null, 2));
  }

  async function save(reset?: string) {
    if (!data || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const body = reset ? { reset } : { config: JSON.parse(draft), version: data.version };
      const r = await fetch("/api/ai-routing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await r.json();
      if (!r.ok) {
        throw new Error(
          r.status === 409
            ? fr
              ? "La configuration a changé. Rechargez la page avant de modifier."
              : "Configuration changed. Reload before editing."
            : result.details?.join(" · ") ?? failure,
        );
      }
      await refresh(!reset);
      setNotice(fr ? "Enregistré." : "Saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : failure);
    } finally {
      setBusy(false);
    }
  }

  async function loadExample() {
    if (!data) return;
    if (dirty) {
      const ok = await confirm({
        title: t("Remplacer par l’exemple ?", "Replace with example?"),
        description: t("Vos modifications non enregistrées dans l’éditeur JSON seront remplacées.", "Unsaved edits in the JSON editor will be replaced."),
        action: t("Remplacer", "Replace"),
      });
      if (!ok) return;
    }
    setDraft(JSON.stringify(data.example, null, 2));
  }

  function formatJson() {
    try {
      setDraft(JSON.stringify(JSON.parse(draft), null, 2));
      setError("");
    } catch {
      setError(t("JSON invalide : impossible de formater.", "Invalid JSON: cannot format."));
    }
  }

  const filteredAttempts = data
    ? data.attempts.filter((a) => {
        const isRunning = !a.finished_at && new Date(a.lease_until).getTime() > Date.parse(data.asOf);
        if (attemptFilter === "running") return isRunning;
        if (attemptFilter === "failed") return Boolean(a.outcome && a.outcome !== "success" && a.outcome !== "succeeded");
        return true;
      })
    : [];
  const pageSize = 25;
  const totalAttemptPages = Math.max(1, Math.ceil(filteredAttempts.length / pageSize));
  const pagedAttempts = filteredAttempts.slice((attemptPage - 1) * pageSize, attemptPage * pageSize);

  return (
    <main className="points-page">
      <header className="admin-page-header">
        <div className="admin-page-header-copy">
          <span className="registration-eyebrow">{t("ROUTAGE MULTI-FOURNISSEURS", "MULTI-PROVIDER ROUTING")}</span>
          <h1>{t("Fournisseurs et modèles IA", "AI providers and models")}</h1>
          <p>{t("Répartition des appels entre clés et modèles, couverture par fonctionnalité, suspensions temporaires et traces techniques.", "Traffic distribution across credentials and models, feature coverage, temporary suspensions and technical logs.")}</p>
        </div>
        <div className="admin-page-header-actions">
          <button className="button button-outline" disabled={busy} onClick={() => void refresh().catch(() => setError(failure))}>
            <RefreshCw size={15} /> {t("Actualiser", "Refresh")}
          </button>
        </div>
      </header>

      <nav className="admin-section-nav" aria-label={t("Accès rapide", "Quick access")}>
        <a href="#admin-section-0">{t("Clés configurées", "Configured credentials")}</a>
        <a href="#admin-section-1">{t("Configuration", "Configuration")}</a>
        <a href="#admin-section-2">{t("Suspensions", "Suspensions")}</a>
        <a href="#admin-section-3">{t("200 dernières tentatives", "Last 200 attempts")}</a>
      </nav>

      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      {data && (
        <>
          <div className={`admin-alert-item ${data.enabled ? "is-ok" : "is-info"}`}>
            <span className={`admin-severity ${data.enabled ? "is-ok" : "is-info"}`}>{data.enabled ? t("Actif", "Enabled") : t("Clé unique", "Single key")}</span>
            <span>
              {data.enabled
                ? t("Routage actif. Les compteurs de capacité sont partagés entre les serveurs.", "Routing enabled. Capacity counters are shared across servers.")
                : t("Routage désactivé : la configuration à clé unique reste utilisée. Activez AI_ROUTING_ENABLED après configuration.", "Routing disabled: legacy single-key configuration is still used. Enable AI_ROUTING_ENABLED after setup.")}
            </span>
          </div>

          <AIRoutingReadiness rows={data.readiness} fr={fr} />

          <section id="admin-section-0" className="panel">
            <h2>{t("Clés configurées", "Configured credentials")}</h2>
            <p>{t("Les valeurs secrètes restent dans les variables d’environnement du serveur. Plusieurs clés d’un même projet doivent partager un groupe de quotas.", "Secrets stay in server environment variables. Keys from one project must share a quota group.")}</p>
            <ul className="points-lots">
              {data.config.keys.map((key) => {
                const recent = data.attempts.filter((a) => a.key_id === key.id);
                const blocked = data.health.filter(
                  (h) => h.scope === `key:${key.id}` || h.scope === `provider:${key.provider}` || key.groups.some((g) => h.scope === `group:${g}`),
                );
                const configured = data.keys.find((k) => k.id === key.id)?.configured;
                const statusTone = !key.enabled ? "" : !configured ? "account" : blocked.length ? "ai" : "active";
                return (
                  <li key={key.id}>
                    <div>
                      <strong>{key.name}</strong>
                      <small style={{ display: "block" }}>{key.provider} · {key.secretEnv} · {key.groups.join(", ")}</small>
                    </div>
                    <span className={`admin-badge ${statusTone}`}>
                      {!key.enabled ? t("Désactivée", "Disabled") : !configured ? t("Secret manquant", "Missing secret") : blocked.length ? t("En pause", "Paused") : t("Prête", "Ready")}
                    </span>
                    <span>
                      {recent.filter((a) => !a.finished_at && new Date(a.lease_until).getTime() > Date.parse(data.asOf)).length} {t("en cours", "running")}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>

          <section id="admin-section-1" className="panel">
            <h2>{t("Configuration", "Configuration")}</h2>
            <p>{t("Réglez les quotas d’après vos tableaux de bord fournisseurs. Une priorité plus basse est préférée. Les modèles audio sont séparés des modèles texte.", "Use your actual provider quotas. Lower priority numbers are preferred. Audio and text models are configured separately.")}</p>
            <div className="admin-action-row">
              <button type="button" className="button button-outline" disabled={busy} onClick={() => void loadExample()}>
                {t("Charger un exemple à adapter", "Load an example to customize")}
              </button>
              <button type="button" className="button button-outline" disabled={busy || !jsonValid} onClick={formatJson}>
                {t("Formater JSON", "Format JSON")}
              </button>
              <span className={`admin-badge ${jsonValid ? "active" : "account"}`}>
                {jsonValid ? t("JSON valide", "Valid JSON") : t("JSON invalide", "Invalid JSON")}
              </span>
            </div>
            <label style={{ display: "block", marginTop: 12 }}>
              {t("Groupes, clés et modèles — JSON sans secrets", "Groups, credentials and models — JSON without secrets")}
              <textarea rows={20} spellCheck={false} value={draft} onChange={(e) => setDraft(e.target.value)} />
            </label>
            <button className="button button-primary" disabled={busy || !dirty || !jsonValid} onClick={() => void save()}>
              {t("Enregistrer la configuration", "Save configuration")}
            </button>
          </section>

          <section id="admin-section-2" className="panel">
            <h2>{t("Suspensions temporaires", "Temporary suspensions")}</h2>
            {data.health.length === 0 ? (
              <div className="admin-alert-item is-ok">
                <span className="admin-severity is-ok">OK</span>
                <span>{t("Aucune suspension temporaire active.", "No active temporary suspensions.")}</span>
              </div>
            ) : (
              <ul className="points-lots">
                {data.health.map((h) => (
                  <li key={h.scope}>
                    <span>
                      <strong>{h.scope}</strong> · {h.reason}
                      <small style={{ display: "block" }}>{new Date(h.blocked_until).toLocaleString(locale)}</small>
                    </span>
                    <button className="button button-outline" disabled={busy} onClick={() => void save(h.scope)}>
                      {t("Réactiver après correction", "Reactivate after fixing")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section id="admin-section-3" className="panel">
            <h2>{t("Les 200 dernières tentatives (7 jours max)", "Last 200 attempts (up to 7 days)")}</h2>
            <p>{t("Aucun texte de profil, audio ou clé secrète n’est conservé dans ces traces.", "No profile text, audio or secrets are kept in these records.")}</p>
            <div className="admin-filter-pills">
              {([
                ["all", t(`Toutes (${data.attempts.length})`, `All (${data.attempts.length})`)],
                ["failed", t("Échecs uniquement", "Failures only")],
                ["running", t("En cours", "Running")],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className="admin-filter-pill"
                  aria-pressed={attemptFilter === key}
                  onClick={() => { setAttemptFilter(key); setAttemptPage(1); }}
                >
                  {label}
                </button>
              ))}
            </div>
            {pagedAttempts.length === 0 ? (
              <p>{t("Aucune tentative dans ce filtre.", "No attempts match this filter.")}</p>
            ) : (
              <ul className="points-history">
                {pagedAttempts.map((a, i) => (
                  <li key={`${a.created_at}-${i}`}>
                    <span>
                      <strong>{a.target_id}</strong> · {a.key_id}
                      <small>{new Date(a.created_at).toLocaleString(locale)}</small>
                    </span>
                    <span>
                      {a.outcome ?? (new Date(a.lease_until).getTime() > Date.parse(data.asOf) ? t("En cours", "Running") : t("Interrompu", "Interrupted"))}
                    </span>
                    <span>{a.elapsed_ms === null ? "—" : `${(a.elapsed_ms / 1000).toFixed(1)} s`}</span>
                  </li>
                ))}
              </ul>
            )}
            {filteredAttempts.length > pageSize && (
              <div className="admin-pagination">
                <button className="button button-outline" disabled={attemptPage === 1} onClick={() => setAttemptPage((p) => p - 1)}>
                  {t("Précédent", "Previous")}
                </button>
                <span>{attemptPage} / {totalAttemptPages}</span>
                <button className="button button-outline" disabled={attemptPage >= totalAttemptPages} onClick={() => setAttemptPage((p) => p + 1)}>
                  {t("Suivant", "Next")}
                </button>
              </div>
            )}
          </section>
        </>
      )}
      {confirmation}
    </main>
  );
}
