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
  const [openedNote, setOpenedNote] = useState(false);

  const previewTitle = neutralSocialPreview
    ? "Vitrine professionnelle · Career Studio"
    : scrubSocialContacts(title) || "Vitrine professionnelle";
  const previewDesc = neutralSocialPreview
    ? "Consultez ce profil professionnel partagé sur Career Studio."
    : scrubSocialContacts(summary) || [scrubSocialContacts(displayName), scrubSocialContacts(title)].filter(Boolean).join(" — ");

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

  function openLinkedIn() {
    const target = buildLinkedInShareUrl(url);
    window.open(target, "_blank", "noopener,noreferrer");
    setOpenedNote(true);
  }

  return (
    <div className="share-linkedin-panel">
      <p className="field-help">
        {t(
          "Publier ce lien sur LinkedIn élargit son audience. Votre lien reste public sans connexion et aucun compte LinkedIn n’est connecté à Career Studio.",
          "Posting this link on LinkedIn widens its audience. Your link remains public without sign-in and no LinkedIn account is connected to Career Studio.",
        )}
      </p>

      <div className="share-social-preview" aria-label={t("Aperçu de la carte de partage", "Social card preview")}>
        <span className="share-social-domain">careerstudio.botsify.app</span>
        <strong>{previewTitle}</strong>
        <p>{previewDesc.length > 180 ? previewDesc.slice(0, 177) + "…" : previewDesc}</p>
        <small>
          {t(
            "Les e-mails, téléphones et adresses sont exclus des métadonnées d’aperçu. LinkedIn peut conserver temporairement un aperçu précédent.",
            "Emails, phone numbers and addresses are excluded from preview metadata. LinkedIn may temporarily cache an earlier preview.",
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

      <button type="button" className="button button-primary share-hub-full-btn" onClick={openLinkedIn}>
        <ExternalLink size={16} aria-hidden="true" />
        {t("Continuer sur LinkedIn", "Continue on LinkedIn")}
      </button>

      {openedNote && (
        <p role="status" className="field-help">
          {t(
            "La fenêtre LinkedIn s’est ouverte. Vous décidez librement de publier ou non là-bas ; si la fenêtre a été bloquée, utilisez les boutons de copie ci-dessus.",
            "LinkedIn opened in a new window. You choose whether to post there; if the popup was blocked, use the copy buttons above.",
          )}
        </p>
      )}
    </div>
  );
}
