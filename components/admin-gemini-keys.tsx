"use client";

import { useEffect, useState } from "react";
import { KeyRound, Mail, RefreshCw } from "lucide-react";
import { usePreferences } from "./preferences";
import { useConfirmAction } from "./confirm-action";
import {
  EMPTY_MODEL_OVERRIDES,
  type AiModelOverrides,
  type GeminiKeySlot,
} from "@/lib/ai/key-failover-shared";

type KeyState = {
  activeKey: GeminiKeySlot;
  lastFailoverAt: string | null;
  lastFailoverFrom: GeminiKeySlot | null;
  lastFailoverReason: string;
  updatedAt: string | null;
  primaryConfigured: boolean;
  secondaryConfigured: boolean;
  primaryVersion?: string | null;
  secondaryVersion?: string | null;
  primarySource?: "secret_manager" | "env" | "missing";
  secondarySource?: "secret_manager" | "env" | "missing";
  resendConfigured?: boolean;
  resendVersion?: string | null;
  adminAlertEmail?: string;
  stripeConfigured?: boolean;
  stripeMode?: "live" | "test" | "off";
  stripeVersion?: string | null;
  stripeWebhookConfigured?: boolean;
  models?: AiModelOverrides;
  effectiveModels?: AiModelOverrides;
};

export function AdminGeminiKeys() {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);
  const { confirm, confirmation } = useConfirmAction();

  const [state, setState] = useState<KeyState | null>(null);
  const [models, setModels] = useState<AiModelOverrides>({ ...EMPTY_MODEL_OVERRIDES });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [rev, setRev] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/admin/gemini-keys", { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        return (await r.json()) as KeyState;
      })
      .then((json) => {
        if (!controller.signal.aborted) {
          setState(json);
          setModels(json.models ? { ...json.models } : { ...EMPTY_MODEL_OVERRIDES });
          setError("");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(t("État des clés Gemini indisponible.", "Gemini key state unavailable."));
        }
      });
    return () => controller.abort();
  }, [rev, fr]);

  async function selectKey(slot: GeminiKeySlot) {
    const label = slot === "primary" ? t("la clé #1 (principale)", "Key #1 (primary)") : t("la clé #2 (secours)", "Key #2 (backup)");
    const ok = await confirm({
      title: t(`Forcer ${label} ?`, `Switch to ${label}?`),
      description: t(
        "Toutes les requêtes Gemini (texte et audio) utiliseront immédiatement cette clé. La bascule automatique vers l’autre clé reste active en cas d’épuisement de quota.",
        "All Gemini text and audio requests will immediately use this key. Automatic failover to the other key remains active if quota runs out.",
      ),
      action: t("Confirmer", "Confirm"),
    });
    if (!ok) return;

    setBusy(true);
    setNotice("");
    setError("");
    try {
      const r = await fetch("/api/admin/gemini-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active_key: slot }),
      });
      if (!r.ok) {
        const err = (await r.json().catch(() => null)) as { error?: { code?: string } } | null;
        if (err?.error?.code === "key_not_configured") {
          setError(t("Cette clé n’est pas configurée dans les secrets Cloud Run.", "This key is not configured in Cloud Run secrets."));
        } else {
          setError(t("Impossible de changer la clé active.", "Unable to switch active key."));
        }
        return;
      }
      const next = (await r.json()) as KeyState;
      setState(next);
      setNotice(
        slot === "primary"
          ? t("Clé Gemini #1 (principale) activée.", "Gemini Key #1 (primary) activated.")
          : t("Clé Gemini #2 (secours) activée.", "Gemini Key #2 (backup) activated."),
      );
    } catch {
      setError(t("Erreur réseau.", "Network error."));
    } finally {
      setBusy(false);
    }
  }

  async function reloadFromSecretManager() {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const r = await fetch("/api/admin/gemini-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reload" }),
      });
      if (!r.ok) throw new Error();
      const next = (await r.json()) as KeyState;
      setState(next);
      setNotice(
        t(
          "Clés rechargées depuis Google Secret Manager (dernier numéro de version actif).",
          "Keys reloaded from Google Secret Manager (latest version active).",
        ),
      );
    } catch {
      setError(t("Impossible de recharger les clés.", "Unable to reload keys."));
    } finally {
      setBusy(false);
    }
  }

  async function sendTestEmail() {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const r = await fetch("/api/admin/gemini-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test_email" }),
      });
      if (!r.ok) throw new Error();
      setNotice(
        t(
          `E-mail de test envoyé à ${state?.adminAlertEmail || "l’administrateur"} via Resend.`,
          `Test email sent to ${state?.adminAlertEmail || "admin"} via Resend.`,
        ),
      );
    } catch {
      setError(
        t(
          "Échec de l’envoi de l’e-mail de test. Vérifiez RESEND_API_KEY et ADMIN_ALERT_EMAIL.",
          "Test email failed. Check RESEND_API_KEY and ADMIN_ALERT_EMAIL.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function saveModels(nextModels: AiModelOverrides, okMsg: string, title: string, description: string) {
    const ok = await confirm({ title, description, action: t("Confirmer", "Confirm") });
    if (!ok) return;

    setBusy(true);
    setNotice("");
    setError("");
    try {
      const r = await fetch("/api/admin/gemini-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_models", models: nextModels }),
      });
      if (!r.ok) {
        const err = (await r.json().catch(() => null)) as { error?: { code?: string } } | null;
        if (err?.error?.code === "invalid_model_name") {
          setError(
            t(
              "Nom de modèle invalide. Utilisez uniquement des identifiants valides (ex. gemini-3.8-flash).",
              "Invalid model name. Use valid model identifiers only (e.g. gemini-3.8-flash).",
            ),
          );
        } else {
          setError(t("Impossible d’enregistrer les modèles.", "Unable to save models."));
        }
        return;
      }
      const next = (await r.json()) as KeyState;
      setState(next);
      setModels(next.models ? { ...next.models } : { ...EMPTY_MODEL_OVERRIDES });
      setNotice(okMsg);
    } catch {
      setError(t("Erreur réseau.", "Network error."));
    } finally {
      setBusy(false);
    }
  }

  const eff = state?.effectiveModels;

  return (
    <section id="admin-gemini-keys" className="panel">
      <div className="registration-directory-heading" style={{ marginBottom: 10 }}>
        <h2 style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <KeyRound size={18} aria-hidden="true" />
          {t("Clés API et modèles Gemini", "Gemini API keys & models")}
        </h2>
        <div className="admin-action-row" style={{ marginTop: 0 }}>
          <button
            type="button"
            className="button button-outline"
            disabled={busy}
            onClick={() => void reloadFromSecretManager()}
          >
            <RefreshCw size={14} aria-hidden="true" />
            {t("Recharger depuis Secret Manager", "Reload from Secret Manager")}
          </button>
          <button
            type="button"
            className="button button-outline"
            disabled={busy}
            onClick={() => setRev((v) => v + 1)}
          >
            {t("Actualiser", "Refresh")}
          </button>
        </div>
      </div>

      <p>
        {t(
          "Choisissez quelle clé Gemini est prioritaire et ajustez les modèles actifs sans redéploiement. Si la clé active atteint son quota ou échoue, le système bascule automatiquement vers l’autre clé (1 ↔ 2) et vous alerte.",
          "Choose the priority Gemini key and update active models without redeploying. If the active key hits quota or fails, traffic automatically fails over to the other key (1 ↔ 2) and alerts you.",
        )}
      </p>

      {error && <p role="alert" style={{ marginTop: 8 }}>{error}</p>}
      {notice && <p role="status" style={{ marginTop: 8 }}>{notice}</p>}

      {state && (
        <div style={{ display: "grid", gap: 14, marginTop: 12 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <span className={`admin-badge ${state.primaryConfigured ? "active" : "account"}`}>
              {t("Clé #1 (GEMINI_API_KEY) :", "Key #1 (GEMINI_API_KEY):")}{" "}
              {state.primaryConfigured
                ? `${t("configurée", "configured")}${state.primaryVersion ? ` (v${state.primaryVersion})` : ""}`
                : t("manquante", "missing")}
            </span>
            <span className={`admin-badge ${state.secondaryConfigured ? "active" : "account"}`}>
              {t("Clé #2 (GEMINI_API_KEY_FALLBACK) :", "Key #2 (GEMINI_API_KEY_FALLBACK):")}{" "}
              {state.secondaryConfigured
                ? `${t("configurée", "configured")}${state.secondaryVersion ? ` (v${state.secondaryVersion})` : ""}`
                : t("manquante", "missing")}
            </span>
            <span className={`admin-badge ${state.resendConfigured ? "active" : "account"}`}>
              {t("Resend e-mail :", "Resend email:")}{" "}
              {state.resendConfigured
                ? `${t("configuré", "configured")}${state.resendVersion ? ` (v${state.resendVersion})` : ""}`
                : t("manquant", "missing")}
            </span>
            <span className={`admin-badge ${state.stripeConfigured ? "active" : "account"}`}>
              Stripe:{" "}
              {state.stripeConfigured
                ? `${state.stripeMode === "live" ? "LIVE" : "TEST"}${state.stripeVersion ? ` (v${state.stripeVersion})` : ""}${state.stripeWebhookConfigured ? " · webhook ✓" : ""}`
                : t("non configuré", "not configured")}
            </span>
            <span className="admin-badge ai">
              {t("Clé active :", "Active key:")}{" "}
              <strong>
                {state.activeKey === "primary"
                  ? t("Clé #1 (principale)", "Key #1 (primary)")
                  : t("Clé #2 (secours)", "Key #2 (backup)")}
              </strong>
            </span>
          </div>

          {state.lastFailoverAt && (
            <p style={{ fontSize: "0.9rem", opacity: 0.85, margin: 0 }}>
              {t("Dernière bascule automatique :", "Last automatic failover:")}{" "}
              <strong>{new Date(state.lastFailoverAt).toLocaleString(fr ? "fr-FR" : "en-US")}</strong>
              {state.lastFailoverFrom
                ? ` (${state.lastFailoverFrom === "primary" ? t("Clé #1 → Clé #2", "Key #1 → Key #2") : t("Clé #2 → Clé #1", "Key #2 → Key #1")})`
                : ""}
              {state.lastFailoverReason ? ` · ${state.lastFailoverReason}` : ""}
            </p>
          )}

          <div className="admin-action-row" style={{ marginTop: 4 }}>
            <button
              type="button"
              className={`button ${state.activeKey === "primary" ? "button-primary" : "button-outline"}`}
              disabled={busy || !state.primaryConfigured || state.activeKey === "primary"}
              onClick={() => void selectKey("primary")}
            >
              {t("Utiliser la clé #1 (principale)", "Use Key #1 (primary)")}
            </button>
            <button
              type="button"
              className={`button ${state.activeKey === "secondary" ? "button-primary" : "button-outline"}`}
              disabled={busy || !state.secondaryConfigured || state.activeKey === "secondary"}
              onClick={() => void selectKey("secondary")}
            >
              {t("Utiliser la clé #2 (secours)", "Use Key #2 (backup)")}
            </button>
            <button
              type="button"
              className="button button-outline"
              disabled={busy || !state.resendConfigured}
              onClick={() => void sendTestEmail()}
            >
              <Mail size={14} aria-hidden="true" />
              {t("Tester l’e-mail (Resend)", "Send test email (Resend)")}
            </button>
          </div>

          <form
            style={{ borderTop: "1px solid var(--border)", paddingTop: 14, display: "grid", gap: 12 }}
            onSubmit={(e) => {
              e.preventDefault();
              void saveModels(
                models,
                t("Modèles IA enregistrés et appliqués.", "AI models saved and active."),
                t("Appliquer ces modèles IA ?", "Apply these AI models?"),
                t(
                  "Les nouveaux modèles seront utilisés immédiatement par toutes les requêtes texte et audio (les champs vides conservent les valeurs Cloud Run).",
                  "These models will be used immediately for text and audio requests (empty fields inherit Cloud Run defaults).",
                ),
              );
            }}
          >
            <div>
              <h3 style={{ margin: "0 0 4px" }}>
                {t("Modèles actifs (sans redéploiement)", "Active models (no redeploy)")}
              </h3>
              <small style={{ opacity: 0.8 }}>
                {t(
                  "Laissez un champ vide pour utiliser la valeur par défaut de Cloud Run.",
                  "Leave any field empty to inherit the Cloud Run environment default.",
                )}
              </small>
            </div>

            <div className="admin-meter-grid">
              <label className="form-field">
                <span>AI_MODEL ({t("principal texte", "main text")})</span>
                <input
                  type="text"
                  maxLength={120}
                  value={models.aiModel}
                  onChange={(e) => setModels((m) => ({ ...m, aiModel: e.target.value }))}
                  placeholder={eff?.aiModel || "gemini-3.8-flash"}
                />
              </label>
              <label className="form-field">
                <span>AI_FALLBACK_MODEL ({t("secours texte", "text fallback")})</span>
                <input
                  type="text"
                  maxLength={300}
                  value={models.aiFallbackModel}
                  onChange={(e) => setModels((m) => ({ ...m, aiFallbackModel: e.target.value }))}
                  placeholder={eff?.aiFallbackModel || "gemini-3.1-flash-lite"}
                />
              </label>
              <label className="form-field">
                <span>AI_FAST_MODEL ({t("tâches légères", "fast tasks")})</span>
                <input
                  type="text"
                  maxLength={120}
                  value={models.aiFastModel}
                  onChange={(e) => setModels((m) => ({ ...m, aiFastModel: e.target.value }))}
                  placeholder={eff?.aiFastModel || "gemini-3.1-flash-lite"}
                />
              </label>
              <label className="form-field">
                <span>TRANSCRIPTION_MODEL ({t("audio principal", "main audio")})</span>
                <input
                  type="text"
                  maxLength={120}
                  value={models.transcriptionModel}
                  onChange={(e) => setModels((m) => ({ ...m, transcriptionModel: e.target.value }))}
                  placeholder={eff?.transcriptionModel || "gemini-3.1-flash-lite"}
                />
              </label>
              <label className="form-field">
                <span>TRANSCRIPTION_FALLBACK_MODEL ({t("secours audio", "audio fallback")})</span>
                <input
                  type="text"
                  maxLength={300}
                  value={models.transcriptionFallbackModel}
                  onChange={(e) => setModels((m) => ({ ...m, transcriptionFallbackModel: e.target.value }))}
                  placeholder={eff?.transcriptionFallbackModel || "gemini-3.8-flash"}
                />
              </label>
            </div>

            <div className="admin-action-row" style={{ marginTop: 0 }}>
              <button className="button button-primary" disabled={busy}>
                {t("Enregistrer les modèles", "Save models")}
              </button>
              <button
                type="button"
                className="button button-outline"
                disabled={busy}
                onClick={() =>
                  void saveModels(
                    { ...EMPTY_MODEL_OVERRIDES },
                    t("Modèles réinitialisés aux valeurs Cloud Run.", "Models reset to Cloud Run defaults."),
                    t("Réinitialiser aux valeurs par défaut ?", "Reset to environment defaults?"),
                    t(
                      "Toutes les surcharges de modèles seront effacées pour revenir aux variables Cloud Run.",
                      "All model overrides will be cleared to restore Cloud Run environment defaults.",
                    ),
                  )
                }
              >
                {t("Réinitialiser (défauts Cloud Run)", "Reset to env defaults")}
              </button>
            </div>
          </form>
        </div>
      )}

      {confirmation}
    </section>
  );
}
