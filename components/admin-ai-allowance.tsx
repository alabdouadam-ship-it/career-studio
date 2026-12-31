"use client";
import { useEffect, useState } from "react";
import { usePreferences } from "./preferences";
import { useConfirmAction } from "./confirm-action";
import { allowanceUpdateSchema, type AllowancePolicy } from "@/lib/ai/allowance-config";

export function AdminAiAllowance() {
  const { locale } = usePreferences();
  const t = (fr: string, en: string) => (locale === "fr" ? fr : en);
  const { confirm, confirmation } = useConfirmAction();

  const [policy, setPolicy] = useState<AllowancePolicy | null>(null);
  const [attempts, setAttempts] = useState("");
  const [tokens, setTokens] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);

  const dirty = Boolean(policy && (attempts !== String(policy.daily_attempts) || tokens !== String(policy.daily_output_tokens)));

  useEffect(() => {
    const c = new AbortController();
    fetch("/api/admin/ai-allowance", { signal: c.signal, cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw Error();
        return (await r.json()) as AllowancePolicy;
      })
      .then((p) => {
        if (c.signal.aborted) return;
        setPolicy(p);
        setAttempts(String(p.daily_attempts));
        setTokens(String(p.daily_output_tokens));
        setError("");
      })
      .catch(() => {
        if (!c.signal.aborted) setError("load");
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [refresh]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty || busy) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);

  async function save() {
    if (!policy || busy || loading) return;
    const parsed = allowanceUpdateSchema.safeParse({
      ...policy,
      daily_attempts: Number(attempts),
      daily_output_tokens: Number(tokens),
      reason,
    });
    if (!parsed.success) {
      setError("invalid");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/admin/ai-allowance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      if (!r.ok) {
        setError(r.status === 409 ? "conflict" : "save");
        return;
      }
      setPolicy({
        revision: policy.revision + 1,
        daily_attempts: parsed.data.daily_attempts,
        daily_output_tokens: parsed.data.daily_output_tokens,
      });
      setAttempts(String(parsed.data.daily_attempts));
      setTokens(String(parsed.data.daily_output_tokens));
      setReason("");
      setNotice(
        t(
          "Limites enregistrées. Elles s’appliquent aux prochaines tentatives, sans remettre les compteurs à zéro.",
          "Limits saved. They apply to upcoming attempts without resetting counters.",
        ),
      );
    } catch {
      setError("save");
    } finally {
      setBusy(false);
    }
  }

  async function reloadLimits() {
    if (dirty) {
      const ok = await confirm({
        title: t("Abandonner les limites non enregistrées ?", "Discard unsaved limits?"),
        description: t("Vos saisies locales seront remplacées par les valeurs enregistrées.", "Your local edits will be replaced with saved values."),
        action: t("Recharger", "Reload"),
      });
      if (!ok) return;
    }
    setLoading(true);
    setNotice("");
    setRefresh((v) => v + 1);
  }

  return (
    <section id="admin-ai-allowance" className="panel">
      <h2>{t("Limites internes IA — par utilisateur / 24 h", "Internal AI limits — per user / 24h")}</h2>
      <p>
        {t(
          "Indépendantes du solde Gemini, des points et du budget mensuel. Atteindre l’un des deux plafonds sur 24 heures glissantes bloque les nouvelles tentatives pour cet utilisateur.",
          "Independent of Gemini credit, points and monthly budget. Reaching either rolling 24-hour cap blocks new attempts for that user.",
        )}
      </p>
      {loading && <p role="status">{t("Chargement…", "Loading…")}</p>}
      {policy && (
        <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <fieldset disabled={busy || loading || error === "load"}>
            <label>
              {t("Tentatives maximum", "Maximum attempts")}
              <input type="number" min={1} max={10000} step={1} required value={attempts} onChange={(e) => setAttempts(e.target.value)} />
            </label>
            <label>
              {t("Tokens de sortie réservés maximum", "Maximum reserved output tokens")}
              <input type="number" min={32768} max={100000000} step={1} required value={tokens} onChange={(e) => setTokens(e.target.value)} />
            </label>
            <p>{t("Recommandation de départ : 200 tentatives et 1 000 000 de tokens.", "Starting recommendation: 200 attempts and 1,000,000 tokens.")}</p>
            <label>
              {t("Motif de modification — journal administrateur", "Change reason — administrator log")}
              <input required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <div className="admin-action-row">
              <button className="button button-primary" disabled={!dirty || reason.trim().length < 3}>
                {t(busy ? "Enregistrement…" : "Enregistrer les limites", busy ? "Saving…" : "Save limits")}
              </button>
              <button type="button" className="button button-outline" disabled={busy || loading} onClick={() => void reloadLimits()}>
                {t("Recharger les limites", "Reload limits")}
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {error && (
        <p role="alert">
          {error === "load"
            ? t("Limites indisponibles. Vérifiez que la migration des limites IA est appliquée, puis réessayez.", "Limits unavailable. Check the AI allowance migration, then retry.")
            : error === "conflict"
              ? t("Ces limites ont changé ailleurs. Actualisez avant de réessayer ; votre saisie est conservée.", "Limits changed elsewhere. Reload before retrying; your input is kept.")
              : t("Enregistrement non confirmé. Vérifiez les valeurs et réessayez ; votre saisie est conservée.", "Save not confirmed. Check the values and retry; your input is kept.")}
        </p>
      )}
      <p role="status">{notice}</p>
      {confirmation}
    </section>
  );
}
