"use client";
import { useEffect, useState } from "react";
import { Check, Link2, Trash2 } from "lucide-react";
import { usePreferences } from "@/components/preferences";
import { normalizeShowcaseAlias, validateShowcaseAlias } from "@/lib/sharing/status-model";

export function ShowcaseAliasPanel({
  hasPublishedShowcase,
  onAliasChanged,
}: {
  hasPublishedShowcase: boolean;
  onAliasChanged?: (alias: string | null) => void;
}) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);

  const [enabled, setEnabled] = useState(true);
  const [currentAlias, setCurrentAlias] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [availability, setAvailability] = useState<"idle" | "checking" | "available" | "unavailable">("idle");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/showcase-alias", { cache: "no-store" })
      .then(async (r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d) return;
        setEnabled(d.enabled !== false);
        setCurrentAlias(d.currentAlias ?? null);
        if (d.currentAlias) setInput(d.currentAlias);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const clean = normalizeShowcaseAlias(input);
    if (!clean || clean === currentAlias) return;
    const localCheck = validateShowcaseAlias(clean);
    if (!localCheck.ok) return;
    const timer = window.setTimeout(() => {
      setAvailability("checking");
      void fetch("/api/showcase-alias?check=" + encodeURIComponent(clean), { cache: "no-store" })
        .then(async (r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!d) {
            setAvailability("idle");
            return;
          }
          setAvailability(d.available ? "available" : "unavailable");
          setReason(d.reason ?? "");
        })
        .catch(() => setAvailability("idle"));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [input, currentAlias]);

  function handleInputChange(nextRaw: string) {
    const lower = nextRaw.toLowerCase();
    setInput(lower);
    const clean = normalizeShowcaseAlias(lower);
    if (!clean || clean === currentAlias) {
      setAvailability("idle");
      setReason("");
      return;
    }
    const localCheck = validateShowcaseAlias(clean);
    if (!localCheck.ok) {
      setAvailability("unavailable");
      setReason(localCheck.reason);
    } else {
      setAvailability("checking");
      setReason("");
    }
  }

  if (!enabled) {
    return (
      <p className="field-help">
        {t("Les adresses courtes sont actuellement désactivées.", "Short URLs are currently disabled.")}
      </p>
    );
  }

  async function saveAlias() {
    if (busy || !hasPublishedShowcase) return;
    setBusy(true);
    setNotice("");
    try {
      const r = await fetch("/api/showcase-alias", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set", alias: normalizeShowcaseAlias(input) }),
      });
      const d = await r.json();
      if (!r.ok) {
        setAvailability("unavailable");
        setReason(d.error?.code ?? "taken");
        return;
      }
      setCurrentAlias(d.currentAlias ?? null);
      onAliasChanged?.(d.currentAlias ?? null);
      setNotice(t("Adresse courte enregistrée.", "Short URL saved."));
    } finally {
      setBusy(false);
    }
  }

  async function removeAlias() {
    if (busy || !currentAlias) return;
    setBusy(true);
    setNotice("");
    try {
      const r = await fetch("/api/showcase-alias", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "remove" }),
      });
      if (r.ok) {
        setCurrentAlias(null);
        setInput("");
        onAliasChanged?.(null);
        setNotice(t("Adresse courte retirée. Elle ne sera pas réattribuée à une autre personne.", "Short URL removed. It will not be reassigned to anyone else."));
      }
    } finally {
      setBusy(false);
    }
  }

  const reasonText =
    reason === "too_short"
      ? t("Au moins 3 caractères.", "At least 3 characters.")
      : reason === "too_long"
        ? t("40 caractères maximum.", "Maximum 40 characters.")
        : reason === "reserved"
          ? t("Ce nom est réservé.", "This name is reserved.")
          : reason === "taken"
            ? t("Cette adresse n’est pas disponible.", "This address is not available.")
            : reason === "invalid_chars"
              ? t("Utilisez uniquement des lettres minuscules, chiffres et tirets simples.", "Use only lowercase letters, numbers, and single hyphens.")
              : "";

  return (
    <div className="showcase-alias-panel">
      <p className="field-help">
        {t(
          "Optionnel : choisissez une adresse courte mémorisable (/v/votre-choix). Une adresse simple peut être devinée et ne garantit pas la confidentialité. Votre code QR imprimé conserve par défaut l’adresse permanente.",
          "Optional: choose a memorable short URL (/v/your-choice). A simple address can be guessed and does not provide privacy. Printed QR codes keep your permanent URL by default.",
        )}
      </p>

      {!hasPublishedShowcase && (
        <p className="field-help">
          {t("Publiez d’abord votre vitrine pour activer une adresse courte.", "Publish your showcase first to enable a short URL.")}
        </p>
      )}

      <label className="form-field">
        <span>{t("Votre alias personnalisé", "Your custom alias")}</span>
        <div className="alias-input-group">
          <span className="alias-prefix">{origin ? `${origin}/v/` : "/v/"}</span>
          <input
            value={input}
            disabled={busy || !hasPublishedShowcase}
            maxLength={40}
            placeholder={t("ex. prenom-nom", "e.g. jane-doe")}
            onChange={(e) => handleInputChange(e.target.value)}
          />
        </div>
      </label>

      {availability === "checking" && <p role="status" className="field-help">{t("Vérification…", "Checking…")}</p>}
      {availability === "available" && (
        <p role="status" className="share-status is-current">
          <Check size={14} aria-hidden="true" /> {t("Adresse disponible : ", "Address available: ")}
          <code>{`${origin}/v/${normalizeShowcaseAlias(input)}`}</code>
        </p>
      )}
      {availability === "unavailable" && reasonText && (
        <p role="alert" className="inline-error">{reasonText}</p>
      )}

      <div className="share-hub-row">
        <button
          type="button"
          className="button button-primary small-button"
          disabled={busy || !hasPublishedShowcase || availability !== "available"}
          onClick={() => void saveAlias()}
        >
          <Link2 size={14} aria-hidden="true" />
          {t("Confirmer l’adresse courte", "Confirm short URL")}
        </button>
        {currentAlias && (
          <button
            type="button"
            className="button button-outline small-button"
            disabled={busy}
            onClick={() => void removeAlias()}
          >
            <Trash2 size={14} aria-hidden="true" />
            {t("Retirer l’adresse courte", "Remove short URL")}
          </button>
        )}
      </div>

      {notice && <p role="status" className="field-help">{notice}</p>}
    </div>
  );
}
