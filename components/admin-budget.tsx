"use client";
import { useEffect, useState } from "react";
import { Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { AdminAiAllowance } from "./admin-ai-allowance";
import { AdminGeminiKeys } from "./admin-gemini-keys";
import { usePreferences } from "./preferences";
import { useConfirmAction } from "./confirm-action";
import { defaultBudgetSettings, type BudgetSettings } from "@/lib/ai/budget-config";

type ModelRate = BudgetSettings["rates"][number];

type Month = { month: string; offered_usd: number; purchased_usd: number; attempts: number; unpriced_attempts: number };
type Snapshot = {
  month: string;
  policy: { settings: BudgetSettings; version: string };
  months: Month[];
  overrides: { user_id: string; mode: string; reason: string }[];
  unpriced: { provider: string; model: string; kind: string; attempts: number }[];
  audit: { id: number; kind: string; summary: unknown; created_at: string }[];
};
type UserHit = { id: string; email: string | null; name: string };

const EMPTY_RATE: ModelRate = {
  provider: "mistral",
  model: "",
  kind: "text",
  inputUsdPerMillion: 0,
  outputUsdPerMillion: 0,
  audioUsdPerMinute: 0,
};

const PRESET_CURRENT_RATES: ModelRate[] = [
  { provider: "mistral", model: "mistral-5-flash", kind: "text", inputUsdPerMillion: 0.231, outputUsdPerMillion: 0.66, audioUsdPerMinute: 0 },
  { provider: "mistral", model: "mistral-5-nano", kind: "text", inputUsdPerMillion: 0.1155, outputUsdPerMillion: 0.33, audioUsdPerMinute: 0 },
  { provider: "gemini", model: "gemini-3.8-flash", kind: "text", inputUsdPerMillion: 1.5, outputUsdPerMillion: 7.5, audioUsdPerMinute: 0 },
  { provider: "gemini", model: "gemini-3.1-flash-lite", kind: "text", inputUsdPerMillion: 0.25, outputUsdPerMillion: 1.5, audioUsdPerMinute: 0 },
  { provider: "gemini", model: "gemini-3.1-flash-lite", kind: "audio", inputUsdPerMillion: 0, outputUsdPerMillion: 0, audioUsdPerMinute: 0.001 },
];

export function AdminBudget() {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);
  const { confirm, confirmation } = useConfirmAction();

  const [data, setData] = useState<Snapshot | null>(null);
  const [settings, setSettings] = useState(defaultBudgetSettings);
  const [rateRows, setRateRows] = useState<ModelRate[]>([]);
  const [ratesJson, setRatesJson] = useState("[]");
  const [jsonValid, setJsonValid] = useState(true);

  const [manualReason, setManualReason] = useState("");
  const [settingsReason, setSettingsReason] = useState("");
  const [userReason, setUserReason] = useState("");

  const [userId, setUserId] = useState("");
  const [userMode, setUserMode] = useState("deny");
  const [userQuery, setUserQuery] = useState("");
  const [userHits, setUserHits] = useState<UserHit[]>([]);
  const [userSearching, setUserSearching] = useState(false);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/admin/budget", { signal: controller.signal, cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw Error();
        return (await r.json()) as Snapshot;
      })
      .then((d) => {
        setData(d);
        setSettings(d.policy.settings);
        setRateRows(d.policy.settings.rates);
        setRatesJson(JSON.stringify(d.policy.settings.rates, null, 2));
        setJsonValid(true);
        setError(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [revision]);

  const dirty = Boolean(
    data &&
      (JSON.stringify({ ...settings, rates: rateRows }) !== JSON.stringify(data.policy.settings) ||
        ratesJson !== JSON.stringify(data.policy.settings.rates, null, 2)),
  );

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function syncRows(next: ModelRate[]) {
    setRateRows(next);
    setRatesJson(JSON.stringify(next, null, 2));
    setJsonValid(true);
  }

  function handleJsonChange(raw: string) {
    setRatesJson(raw);
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        setRateRows(parsed as ModelRate[]);
        setJsonValid(true);
      } else {
        setJsonValid(false);
      }
    } catch {
      setJsonValid(false);
    }
  }

  async function lookupUsers() {
    if (!userQuery.trim() || userSearching) return;
    setUserSearching(true);
    try {
      const r = await fetch(`/api/admin/users?q=${encodeURIComponent(userQuery.trim())}&page=1`, { cache: "no-store" });
      if (!r.ok) throw Error();
      const d = (await r.json()) as { users: UserHit[] };
      setUserHits(d.users.slice(0, 6));
    } catch {
      setUserHits([]);
    } finally {
      setUserSearching(false);
    }
  }

  async function save(kind: "settings" | "user", scope?: BudgetSettings["pausedScope"]) {
    const activeReason = kind === "user" ? userReason : scope ? manualReason : settingsReason;
    if (!data || busy || activeReason.trim().length < 3) return;
    const proposed = scope ? { ...data.policy.settings, pausedScope: scope } : { ...settings, rates: [] as ModelRate[] };
    if (kind === "settings" && !scope) {
      try {
        proposed.rates = JSON.parse(ratesJson) as ModelRate[];
      } catch {
        setNotice(t("JSON des tarifs invalide.", "Invalid rate JSON."));
        return;
      }
    }
    const ok = await confirm({
      title:
        kind === "user"
          ? t("Appliquer cette règle individuelle ?", "Apply this user rule?")
          : proposed.mode === "automatic"
            ? t("Confirmer le mode automatique ?", "Confirm automatic mode?")
            : t("Enregistrer cette décision budgétaire ?", "Save this budget decision?"),
      description:
        kind === "user"
          ? t("Une autorisation ne contourne pas un compte suspendu ni une maintenance générale.", "Allow does not bypass account suspension or global maintenance.")
          : proposed.mode === "automatic"
            ? t("Le mode automatique pourra suspendre le périmètre choisi au seuil estimé. Les opérations gratuites sans tarif seront refusées.", "Automatic mode can pause the selected scope at the estimated limit. Unpriced free operations will be refused.")
            : t("En mode manuel, les seuils ne déclenchent aucune suspension. Une pause existante reste appliquée jusqu’à réactivation.", "In manual mode thresholds never trigger suspension. Existing pauses remain until resumed."),
      action: t("Confirmer", "Confirm"),
      destructive: scope === "all" || (kind === "user" && userMode === "deny"),
    });
    if (!ok) return;

    setBusy(true);
    setNotice("");
    try {
      const r = await fetch("/api/admin/budget", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          version: data.policy.version,
          reason: activeReason.trim(),
          ...(kind === "user" ? { userId, mode: userMode } : { settings: proposed, confirmAutomatic: proposed.mode === "automatic" }),
        }),
      });
      if (!r.ok) throw Error();
      setNotice(t("Décision enregistrée.", "Decision saved."));
      if (kind === "user") setUserReason("");
      else if (scope) setManualReason("");
      else setSettingsReason("");
      setRevision((v) => v + 1);
    } catch {
      setNotice(t("Enregistrement non confirmé. Vérifiez les champs et actualisez avant de réessayer.", "Save not confirmed. Check the fields and refresh before retrying."));
    } finally {
      setBusy(false);
    }
  }

  async function handleRefresh() {
    if (dirty) {
      const ok = await confirm({
        title: t("Abandonner les réglages non enregistrés ?", "Discard unsaved settings?"),
        description: t("Les modifications locales de seuils et tarifs seront perdues.", "Unsaved threshold and rate changes will be lost."),
        action: t("Actualiser", "Refresh"),
      });
      if (!ok) return;
    }
    setRevision((v) => v + 1);
  }

  const month = data?.months.find((m) => m.month === data.month);
  const spent = Number(month?.offered_usd ?? 0);
  const freeLimit = data?.policy.settings.freeLimitUsd ?? 1;
  const spentPct = Math.min(100, freeLimit > 0 ? (spent / freeLimit) * 100 : 0);
  const usd = (v: number) =>
    new Intl.NumberFormat(locale, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(v);

  return (
    <main className="privacy-page">
      <header className="admin-page-header">
        <div className="admin-page-header-copy">
          <span className="registration-eyebrow">{t("CONTRÔLE DES COÛTS", "COST CONTROLS")}</span>
          <h1>{t("Budget et accès IA", "AI budget and access")}</h1>
          <p>{t("Estimations cumulées par mois civil UTC, distinctes du solde réel fournisseur. Alertes affichées sur cette page uniquement.", "Cumulative estimates per UTC calendar month, separate from actual provider balances. Alerts shown on this page only.")}</p>
        </div>
        <div className="admin-page-header-actions">
          <button className="button button-outline" disabled={busy} onClick={() => void handleRefresh()}>
            <RefreshCw size={15} /> {t("Actualiser", "Refresh")}
          </button>
        </div>
      </header>

      <nav className="admin-section-nav" aria-label={t("Accès rapide", "Quick access")}>
        <a href="#admin-gemini-keys">{t("Clés Gemini", "Gemini keys")}</a>
        <a href="#admin-budget-month">{t("Ce mois-ci", "This month")}</a>
        <a href="#admin-section-0">{t("Décision manuelle", "Manual decision")}</a>
        <a href="#admin-section-1">{t("Seuils et tarifs", "Thresholds & rates")}</a>
        <a href="#admin-section-2">{t("Règles individuelles", "Individual rules")}</a>
        <a href="#admin-ai-allowance">{t("Limites / 24 h", "Per-user / 24h")}</a>
        <a href="#admin-section-4">{t("Historique", "History")}</a>
      </nav>

      <AdminGeminiKeys />

      <p role="status">{notice}</p>
      {error && <p role="alert">{t("Budget indisponible. Vérifiez la migration. Les valeurs précédentes ne sont plus à jour.", "Budget unavailable. Check the migration. Previous values are stale.")}</p>}

      {data && (
        <>
          <section id="admin-budget-month" className="panel">
            <h2>{t("Ce mois-ci", "This month")} · {data.month.slice(0, 7)}</h2>
            <div className="admin-meter" style={{ marginBottom: 14 }}>
              <div className="admin-meter-label">
                <span>{t("Points offerts consommés", "Offered points spent")}</span>
                <strong>{usd(spent)} / {usd(data.policy.settings.freeLimitUsd)} ({Math.round(spentPct)}%)</strong>
              </div>
              <div className="admin-meter-track">
                <div
                  className={`admin-meter-fill ${spent >= data.policy.settings.freeLimitUsd ? "is-danger" : spent >= data.policy.settings.alertUsd ? "is-warn" : ""}`}
                  style={{ width: `${spentPct}%` }}
                />
              </div>
            </div>
            <p>{t("Points achetés :", "Purchased points:")} <strong>{usd(Number(month?.purchased_usd ?? 0))}</strong> — {t("pas de plafond financier automatique dédié", "no separate automatic financial ceiling")}</p>
            <p>{month?.attempts ?? 0} {t("tentatives comptabilisées (nouvelles tentatives et échecs inclus).", "recorded attempts (retries and failures included).")}</p>
            <p>
              <strong>{t("Pause budgétaire actuelle :", "Current budget pause:")} </strong>
              <span className={`admin-badge ${data.policy.settings.pausedScope === "none" ? "active" : data.policy.settings.pausedScope === "free" ? "ai" : "account"}`}>
                {({ none: t("Aucune", "None"), free: t("Points offerts", "Offered points"), all: t("Tous sauf exceptions", "All except overrides") })[data.policy.settings.pausedScope]}
              </span>
            </p>
            {!data.policy.settings.rates.length && (
              <p role="alert"><strong>{t("Aucun tarif renseigné : les alertes en dollars ne peuvent pas refléter vos dépenses. Configurez les tarifs des modèles ci-dessous.", "No rates configured: dollar alerts cannot reflect spending. Configure model rates below.")}</strong></p>
            )}
            {spent >= data.policy.settings.alertUsd && (
              <p role="alert">
                <strong>{spent >= data.policy.settings.freeLimitUsd ? t("Budget offert atteint ou dépassé.", "Offered budget reached or exceeded.") : t("Seuil d’alerte atteint.", "Alert threshold reached.")}</strong>{" "}
                {data.policy.settings.mode === "manual"
                  ? t("Mode manuel : vous décidez de suspendre ou de continuer.", "Manual mode: you decide whether to pause or continue.")
                  : t("Mode automatique activé.", "Automatic mode enabled.")}
              </p>
            )}
            {Number(month?.unpriced_attempts ?? 0) > 0 && (
              <p role="alert">{month!.unpriced_attempts} {t("tentatives sans tarif : total incomplet.", "unpriced attempts: incomplete total.")}</p>
            )}
          </section>

          <section id="admin-section-0" className="panel">
            <h2>{t("Décision manuelle", "Manual decision")}</h2>
            <p>{t("Ces commandes appliquent immédiatement une pause aux prochains appels. Les exceptions Autoriser restent prioritaires sur la pause budgétaire.", "These commands pause upcoming calls immediately. Allow overrides take priority over budget pauses.")}</p>
            <label>
              {t("Motif de la décision (obligatoire, min. 3 caractères)", "Decision reason (required, min 3 chars)")}
              <input maxLength={300} minLength={3} required value={manualReason} onChange={(e) => setManualReason(e.target.value)} placeholder={t("Ex. contrôle de fin de mois", "E.g. end-of-month cost check")} />
            </label>
            <div className="admin-action-row">
              {(["free", "all", "none"] as const).map((scope) => (
                <button
                  className={scope === "all" ? "button button-danger-outline" : "button button-outline"}
                  key={scope}
                  disabled={busy || error || manualReason.trim().length < 3}
                  onClick={() => void save("settings", scope)}
                >
                  {scope === "free" ? t("Suspendre les points offerts", "Pause offered points") : scope === "all" ? t("Suspendre l’IA sauf exceptions", "Pause AI except overrides") : t("Lever la pause budgétaire", "Remove budget pause")}
                </button>
              ))}
            </div>
          </section>

          <section id="admin-section-1" className="panel">
            <h2>{t("Seuils, mode et tarifs des modèles", "Thresholds, mode and model rates")}</h2>
            <fieldset disabled={busy || error}>
              <label>
                {t("Mode", "Mode")}
                <select value={settings.mode} onChange={(e) => setSettings({ ...settings, mode: e.target.value as BudgetSettings["mode"] })}>
                  <option value="manual">{t("Manuel — alertes seulement", "Manual — alerts only")}</option>
                  <option value="automatic">{t("Automatique", "Automatic")}</option>
                </select>
              </label>
              <label>
                {t("Budget mensuel des points offerts (USD)", "Monthly offered-point budget (USD)")}
                <input type="number" min={0.01} step={0.01} value={settings.freeLimitUsd} onChange={(e) => setSettings({ ...settings, freeLimitUsd: Number(e.target.value) })} />
              </label>
              <label>
                {t("Alerte à partir de (USD consommés)", "Alert at (USD consumed)")}
                <input type="number" min={0.01} step={0.01} value={settings.alertUsd} onChange={(e) => setSettings({ ...settings, alertUsd: Number(e.target.value) })} />
              </label>
              <label>
                {t("Périmètre à suspendre automatiquement au seuil offert", "Scope to pause automatically at the offered budget limit")}
                <select value={settings.automaticScope} onChange={(e) => setSettings({ ...settings, automaticScope: e.target.value as "free" | "all" })}>
                  <option value="free">{t("Utilisation des points offerts uniquement", "Offered-point usage only")}</option>
                  <option value="all">{t("Toute l’IA, sauf exceptions", "All AI except overrides")}</option>
                </select>
              </label>

              <h3>{t("Tarifs des modèles (USD)", "Model rates (USD)")}</h3>
              <div className="admin-rates-table-wrap">
                <table className="admin-rates-table">
                  <thead>
                    <tr>
                      <th>{t("Fournisseur", "Provider")}</th>
                      <th>{t("Modèle", "Model")}</th>
                      <th>{t("Type", "Kind")}</th>
                      <th>{t("Entrée / 1M", "Input / 1M")}</th>
                      <th>{t("Sortie / 1M", "Output / 1M")}</th>
                      <th>{t("Audio / min", "Audio / min")}</th>
                      <th aria-label={t("Actions", "Actions")} />
                    </tr>
                  </thead>
                  <tbody>
                    {rateRows.length === 0 ? (
                      <tr>
                        <td colSpan={7}>{t("Aucun tarif configuré. Ajoutez une ligne ci-dessous.", "No rates configured. Add a row below.")}</td>
                      </tr>
                    ) : (
                      rateRows.map((row, idx) => (
                        <tr key={idx}>
                          <td><input value={row.provider} onChange={(e) => syncRows(rateRows.map((r, i) => (i === idx ? { ...r, provider: e.target.value } : r)))} /></td>
                          <td><input value={row.model} onChange={(e) => syncRows(rateRows.map((r, i) => (i === idx ? { ...r, model: e.target.value } : r)))} placeholder="mistral-5-flash" /></td>
                          <td>
                            <select value={row.kind} onChange={(e) => syncRows(rateRows.map((r, i) => (i === idx ? { ...r, kind: e.target.value as "text" | "audio" } : r)))}>
                              <option value="text">text</option>
                              <option value="audio">audio</option>
                            </select>
                          </td>
                          <td><input type="number" min={0} step="0.001" value={row.inputUsdPerMillion ?? 0} onChange={(e) => syncRows(rateRows.map((r, i) => (i === idx ? { ...r, inputUsdPerMillion: Number(e.target.value) } : r)))} /></td>
                          <td><input type="number" min={0} step="0.001" value={row.outputUsdPerMillion ?? 0} onChange={(e) => syncRows(rateRows.map((r, i) => (i === idx ? { ...r, outputUsdPerMillion: Number(e.target.value) } : r)))} /></td>
                          <td><input type="number" min={0} step="0.0001" value={row.audioUsdPerMinute ?? 0} onChange={(e) => syncRows(rateRows.map((r, i) => (i === idx ? { ...r, audioUsdPerMinute: Number(e.target.value) } : r)))} /></td>
                          <td>
                            <button type="button" className="button button-danger-outline small-button" aria-label={t("Supprimer cette ligne", "Remove row")} onClick={() => syncRows(rateRows.filter((_, i) => i !== idx))}>
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="admin-action-row">
                <button type="button" className="button button-outline" onClick={() => syncRows([...rateRows, { ...EMPTY_RATE }])}>
                  <Plus size={15} /> {t("Ajouter un modèle", "Add model rate")}
                </button>
                <button
                  type="button"
                  className="button button-outline"
                  onClick={() => {
                    const keyOf = (r: ModelRate) => `${r.provider}::${r.model}::${r.kind}`;
                    const merged = new Map<string, ModelRate>();
                    for (const row of rateRows) merged.set(keyOf(row), row);
                    for (const preset of PRESET_CURRENT_RATES) merged.set(keyOf(preset), { ...preset });
                    syncRows(Array.from(merged.values()));
                  }}
                >
                  {t("Charger tarifs Mistral EU + Gemini 2027", "Load Mistral EU + Gemini 2027 preset")}
                </button>
              </div>

              <details>
                <summary>{t("Mode JSON avancé", "Advanced JSON mode")} {!jsonValid && "⚠"}</summary>
                <label>
                  {t("Tarifs des modèles — JSON brut (USD)", "Model rates — raw JSON (USD)")}
                  <textarea rows={8} spellCheck={false} value={ratesJson} onChange={(e) => handleJsonChange(e.target.value)} />
                </label>
                {!jsonValid && <p role="alert">{t("Syntaxes JSON invalide.", "Invalid JSON syntax.")}</p>}
              </details>

              <label>
                {t("Motif de modification des seuils/tarifs (obligatoire)", "Reason for threshold/rate change (required)")}
                <input maxLength={300} minLength={3} required value={settingsReason} onChange={(e) => setSettingsReason(e.target.value)} placeholder={t("Ex. mise à jour des tarifs Mistral EU + Gemini 2027", "E.g. Mistral EU + Gemini 2027 rate update")} />
              </label>
              <button className="button button-primary" disabled={!dirty || !jsonValid || settingsReason.trim().length < 3} onClick={() => void save("settings")}>
                {t("Vérifier et enregistrer", "Review and save")}
              </button>
            </fieldset>
          </section>

          <section id="admin-section-2" className="panel">
            <h2>{t("Règles individuelles", "Individual rules")}</h2>
            <p>{t("Une autorisation contourne uniquement les pauses budgétaires. Les suspensions de compte et la maintenance générale restent prioritaires.", "Allow bypasses budget pauses only. Account suspensions and global maintenance still apply.")}</p>

            <div className="admin-user-picker">
              <div className="admin-action-row" style={{ margin: 0 }}>
                <input
                  type="search"
                  style={{ flex: "1 1 220px" }}
                  value={userQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void lookupUsers(); } }}
                  placeholder={t("Rechercher un utilisateur par e-mail ou nom…", "Find user by email or name…")}
                />
                <button type="button" className="button button-outline" disabled={userSearching || !userQuery.trim()} onClick={() => void lookupUsers()}>
                  <Search size={15} /> {userSearching ? t("Recherche…", "Searching…") : t("Chercher", "Find")}
                </button>
              </div>
              {userHits.length > 0 && (
                <div className="admin-user-picker-results">
                  {userHits.map((hit) => (
                    <button key={hit.id} type="button" className="admin-filter-pill" aria-pressed={userId === hit.id} onClick={() => setUserId(hit.id)}>
                      {hit.email || hit.name || hit.id}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <label>
              {t("Identifiant du compte (UUID)", "Account ID (UUID)")}
              <input value={userId} onChange={(e) => setUserId(e.target.value.trim())} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
            </label>
            <label>
              {t("Règle", "Rule")}
              <select value={userMode} onChange={(e) => setUserMode(e.target.value)}>
                <option value="deny">{t("Suspendre l’IA pour ce compte", "Pause AI for this account")}</option>
                <option value="allow">{t("Autoriser malgré la pause budgétaire", "Allow despite budget pause")}</option>
                <option value="inherit">{t("Revenir à la règle générale", "Use general rule")}</option>
              </select>
            </label>
            <label>
              {t("Motif de la règle individuelle (obligatoire)", "Reason for individual rule (required)")}
              <input maxLength={300} minLength={3} required value={userReason} onChange={(e) => setUserReason(e.target.value)} placeholder={t("Ex. compte testeur prioritaire", "E.g. priority tester account")} />
            </label>
            <button className="button button-primary" disabled={busy || error || userReason.trim().length < 3 || !userId} onClick={() => void save("user")}>
              {t("Appliquer la règle individuelle", "Apply user rule")}
            </button>

            {data.overrides.length > 0 && (
              <ul style={{ marginTop: 16 }}>
                {data.overrides.map((o) => (
                  <li key={o.user_id} style={{ overflowWrap: "anywhere" }}>
                    <span className={`admin-badge ${o.mode === "allow" ? "active" : "account"}`}>{o.mode === "allow" ? t("Autorisé", "Allowed") : t("Suspendu", "Paused")}</span>{" "}
                    <code>{o.user_id}</code> · {o.reason}{" "}
                    <button className="button button-outline small-button" onClick={() => { setUserId(o.user_id); setUserMode("inherit"); }}>
                      {t("Modifier", "Edit")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <AdminAiAllowance />

          <section id="admin-section-3" className="panel">
            <h2>{t("Modèles utilisés sans tarif", "Models used without a rate")}</h2>
            {data.unpriced.length === 0 ? (
              <p>{t("Tous les modèles utilisés disposent d’un tarif.", "All used models have a configured rate.")}</p>
            ) : (
              <ul>
                {data.unpriced.map((r) => (
                  <li key={[r.provider, r.model, r.kind].join(":")}>
                    {r.provider} · <strong>{r.model}</strong> · {r.kind} · {r.attempts} {t("tentatives", "attempts")}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section id="admin-section-4" className="panel">
            <h2>{t("Historique mensuel", "Monthly history")}</h2>
            <ul>
              {data.months.map((m) => (
                <li key={m.month}>
                  <strong>{m.month.slice(0, 7)}</strong> · {t("Offerts", "Offered")} {usd(Number(m.offered_usd))} · {t("Achetés", "Purchased")} {usd(Number(m.purchased_usd))} · {m.unpriced_attempts} {t("sans tarif", "unpriced")}
                </li>
              ))}
            </ul>
          </section>

          <section id="admin-section-5" className="panel">
            <h2>{t("50 dernières décisions", "Last 50 decisions")}</h2>
            {data.audit.map((a) => (
              <details key={a.id}>
                <summary>{new Date(a.created_at).toLocaleString(locale)} · {a.kind}</summary>
                <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{JSON.stringify(a.summary, null, 2)}</pre>
              </details>
            ))}
          </section>
        </>
      )}
      {confirmation}
    </main>
  );
}
