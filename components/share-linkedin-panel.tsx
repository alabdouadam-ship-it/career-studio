"use client";
import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { usePreferences } from "@/components/preferences";
import { buildLinkedInShareUrl, defaultLinkedInMessage } from "@/lib/sharing/linkedin";
import { scrubSocialContacts } from "@/lib/publication-preview-metadata";

export function ShareLinkedInPanel({
  url,
  title,
  displayName,
  summary,
  hasWorkExamples,
  neutralSocialPreview,
  onToggleNeutralPreview,
  busy = false,
}: {
  url: string;
  title: string;
  displayName: string;
  summary: string;
  hasWorkExamples: boolean;
  neutralSocialPreview: boolean;
  onToggleNeutralPreview?: (next: boolean) => void;
  busy?: boolean;
}) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);

  const [message, setMessage] = useState(() => defaultLinkedInMessage(locale, hasWorkExamples));
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [openedState, setOpenedState] = useState<"idle" | "copied_and_opened" | "opened_only">("idle");

  const previewTitle = neutralSocialPreview
    ? "Vitrine professionnelle · Career Studio"
    : scrubSocialContacts(title) || "Vitrine professionnelle";
  const previewName = neutralSocialPreview ? "" : scrubSocialContacts(displayName);
  const previewSummary = neutralSocialPreview
    ? "Consultez ce profil professionnel partagé sur Career Studio."
    : scrubSocialContacts(summary);

  async function copyText(text: string, which: "msg" | "link") {
    try {
      await navigator.clipboard.writeText(text);
      if (which === "msg") {
        setCopiedMsg(true);
        window.setTimeout(() => setCopiedMsg(false), 2500);
      } else {
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 2500);
      }
    } catch {
      // Fallback: inputs remain selectable for manual copy.
    }
  }

  async function openLinkedIn() {
    let copied = false;
    if (message.trim()) {
      try {
        await navigator.clipboard.writeText(message.trim());
        copied = true;
        setCopiedMsg(true);
        window.setTimeout(() => setCopiedMsg(false), 3500);
      } catch {
        copied = false;
      }
    }
    const target = buildLinkedInShareUrl(url);
    window.open(target, "_blank", "noopener,noreferrer");
    setOpenedState(copied ? "copied_and_opened" : "opened_only");
  }

  return (
    <div className="share-linkedin-panel">
      <p className="field-help">
        {t(
          "Publier ce lien sur LinkedIn élargit son audience. Aucun compte LinkedIn n’est connecté à Career Studio.",
          "Posting this link on LinkedIn widens its audience. No LinkedIn account is connected to Career Studio.",
        )}
      </p>

      {/* Miniature preview mirroring the 1200x630 OpenGraph card LinkedIn scrapes */}
      <div className="share-social-preview" aria-label={t("Aperçu de la carte LinkedIn", "LinkedIn card preview")}>
        <div className="share-social-og-banner">
          <span className="share-social-og-brand">Career Studio</span>
          <div className="share-social-og-inner">
            {previewName && <span className="share-social-og-name">{previewName}</span>}
            <strong>{previewTitle}</strong>
            {previewSummary && (
              <p>{previewSummary.length > 130 ? previewSummary.slice(0, 127) + "…" : previewSummary}</p>
            )}
          </div>
        </div>
        <div className="share-social-meta-footer">
          <strong>{previewTitle}</strong>
          <span className="share-social-domain">careerstudio.botsify.app</span>
        </div>
        <small>
          {t(
            "Les e-mails, téléphones et adresses sont exclus des métadonnées. Si LinkedIn affiche encore un ancien aperçu, actualisez-le via LinkedIn Post Inspector.",
            "Emails, phone numbers and addresses are excluded from metadata. If LinkedIn still shows an older preview, refresh it via LinkedIn Post Inspector.",
          )}
        </small>
      </div>

      {onToggleNeutralPreview && (
        <label className="share-checkbox-inline">
          <input
            type="checkbox"
            checked={neutralSocialPreview}
            disabled={busy}
            onChange={(e) => onToggleNeutralPreview(e.target.checked)}
          />
          <span>
            {t(
              "Aperçu neutre sans nom ni photo (publiez la vitrine pour appliquer)",
              "Neutral preview without name or photo (publish showcase to apply)",
            )}
          </span>
        </label>
      )}

      <label className="form-field">
        <span>{t("Message suggéré (modifiable et facultatif)", "Suggested message (editable and optional)")}</span>
        <textarea
          rows={3}
          maxLength={600}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
      </label>

      <p className="field-help">
        {t(
          "LinkedIn ne permet pas de pré-remplir le texte automatiquement : votre message sera copié automatiquement au clic, il vous suffira de le coller dans LinkedIn.",
          "LinkedIn does not allow automatic text pre-filling: your message is copied automatically on click so you can paste it into LinkedIn.",
        )}
      </p>

      <div className="share-linkedin-copy-row">
        <button type="button" className="button button-outline" onClick={() => void copyText(message, "msg")}>
          {copiedMsg ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
          {copiedMsg ? t("Message copié", "Message copied") : t("Copier le message", "Copy message")}
        </button>
        <button type="button" className="button button-outline" onClick={() => void copyText(url, "link")}>
          {copiedLink ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
          {copiedLink ? t("Lien copié", "Link copied") : t("Copier le lien", "Copy link")}
        </button>
      </div>

      <button type="button" className="button button-primary share-hub-full-btn" onClick={() => void openLinkedIn()}>
        <ExternalLink size={16} aria-hidden="true" />
        {t("Copier le message et continuer sur LinkedIn", "Copy message & continue on LinkedIn")}
      </button>

      {openedState !== "idle" && (
        <p role="status" className="share-status is-current">
          {openedState === "copied_and_opened"
            ? t(
                "Message copié ! Collez-le (Ctrl+V / Coller) dans le post LinkedIn qui vient de s’ouvrir.",
                "Message copied! Paste it (Ctrl+V / Paste) into the LinkedIn post window that just opened.",
              )
            : t(
                "La fenêtre LinkedIn s’est ouverte. Utilisez « Copier le message » ci-dessus pour coller votre texte.",
                "LinkedIn opened. Use “Copy message” above to paste your text.",
              )}
        </p>
      )}
    </div>
  );
}
