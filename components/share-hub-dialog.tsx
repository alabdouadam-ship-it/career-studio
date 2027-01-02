"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  BarChart3,
  Check,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Mail,
  QrCode as QrIcon,
  Share2,
  Shield,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { usePreferences } from "@/components/preferences";
import { ShareQrPanel } from "@/components/share-qr-panel";
import { ShareLinkedInPanel } from "@/components/share-linkedin-panel";
import { PrivateAnalyticsPanel } from "@/components/private-analytics-panel";
import { canShareToLinkedIn, type DocumentLinkState, type ShowcaseLinkState } from "@/lib/sharing/status-model";
import type { SharingFeatureFlags } from "@/lib/sharing/feature-flags";

export type ShareHubView = "hub" | "qr" | "linkedin" | "other" | "access" | "analytics";

export type ShareHubTarget =
  | {
      kind: "document";
      id: string;
      token: string;
      title: string;
      subtitle: string;
      state: DocumentLinkState;
      publishedAt?: string;
      expiresAt?: string | null;
      passcodeProtected?: boolean;
      onRecheck?: () => Promise<DocumentLinkState>;
      onUpdateAccess?: (input: {
        expiresAt?: string | null;
        passcodeAction: "keep" | "set" | "clear";
        passcode?: string;
      }) => Promise<{ ok: boolean; error?: string }>;
      onDisable?: () => Promise<void>;
    }
  | {
      kind: "showcase";
      id: string;
      token: string;
      shortAlias?: string | null;
      title: string;
      displayName: string;
      summary: string;
      hasWorkExamples: boolean;
      neutralSocialPreview: boolean;
      state: ShowcaseLinkState;
      publishedAt?: string;
      onRecheck?: () => Promise<ShowcaseLinkState>;
      onGoToUpdate?: () => void;
      onOpenSettings?: () => void;
      onToggleNeutralPreview?: (next: boolean) => void;
      onDisable?: () => Promise<void>;
    };

function expiryIsoFromDays(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

export function ShareHubDialog({
  open,
  initialView = "hub",
  target,
  flags,
  onClose,
}: {
  open: boolean;
  initialView?: ShareHubView;
  target: ShareHubTarget | null;
  flags: SharingFeatureFlags;
  onClose: () => void;
}) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);

  const [view, setView] = useState<ShareHubView>(initialView);
  const [liveState, setLiveState] = useState<DocumentLinkState | ShowcaseLinkState | null>(null);
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFallback, setCopyFallback] = useState(false);
  const [shareMessage, setShareMessage] = useState(() =>
    target?.kind === "document"
      ? fr
        ? `Voici mon dossier partagé (${target.title}) : `
        : `Here are my shared documents (${target.title}): `
      : fr
        ? "Voici ma vitrine professionnelle : "
        : "Here is my professional showcase: ",
  );
  const [copiedMsg, setCopiedMsg] = useState(false);
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  // Access panel state for documents
  const [expiryPreset, setExpiryPreset] = useState<"none" | "7" | "30" | "90" | "custom">(() =>
    target?.kind === "document" && target.expiresAt ? "custom" : "none",
  );
  const [scheduledExpiryIso, setScheduledExpiryIso] = useState<string | null>(() =>
    target?.kind === "document" && target.expiresAt ? target.expiresAt : null,
  );
  const [customExpiry, setCustomExpiry] = useState(() =>
    target?.kind === "document" && target.expiresAt ? target.expiresAt.slice(0, 16) : "",
  );
  const [passcodeInput, setPasscodeInput] = useState("");
  const [passcodeAction, setPasscodeAction] = useState<"keep" | "set" | "clear">("keep");
  const [accessBusy, setAccessBusy] = useState(false);
  const [accessError, setAccessError] = useState("");
  const [accessNotice, setAccessNotice] = useState("");

  const fallbackInputRef = useRef<HTMLInputElement>(null);
  const recheckRef = useRef(target?.onRecheck);
  const targetKind = target?.kind;
  const targetId = target?.id;

  useEffect(() => {
    recheckRef.current = target?.onRecheck;
  });

  useEffect(() => {
    if (!open || !targetId || !recheckRef.current) return;
    let cancelled = false;
    void Promise.resolve()
      .then(() => {
        if (!cancelled) setChecking(true);
        return recheckRef.current?.();
      })
      .then((next) => {
        if (!cancelled && next) setLiveState(next);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, targetKind, targetId]);

  if (!open || !target) return null;

  const effectiveState = liveState ?? target.state;
  const isAvailable =
    target.kind === "document"
      ? effectiveState === "active"
      : effectiveState === "live" || effectiveState === "live_unpublished_changes";

  const stableUrl = origin + (target.kind === "document" ? `/cv/${target.token}` : `/p/${target.token}`);
  const displayUrl =
    target.kind === "showcase" && target.shortAlias && flags.showcaseShortUrlEnabled
      ? `${origin}/v/${target.shortAlias}`
      : stableUrl;

  const allowLinkedIn = canShareToLinkedIn({
    kind: target.kind,
    state: effectiveState,
    passcodeProtected: target.kind === "document" ? target.passcodeProtected : false,
  });

  const publishedDateText =
    target.publishedAt && Number.isFinite(Date.parse(target.publishedAt))
      ? new Date(target.publishedAt).toLocaleDateString(fr ? "fr-FR" : "en-GB", { dateStyle: "long" })
      : null;

  async function copyLink() {
    if (!isAvailable) return;
    // Live recheck before handing out URL when supported.
    if (target?.onRecheck) {
      const fresh = await target.onRecheck().catch(() => effectiveState);
      setLiveState(fresh);
      const stillOk = target.kind === "document" ? fresh === "active" : fresh === "live" || fresh === "live_unpublished_changes";
      if (!stillOk) return;
    }
    try {
      await navigator.clipboard.writeText(displayUrl);
      setCopied(true);
      setCopyFallback(false);
      window.setTimeout(() => setCopied(false), 2800);
    } catch {
      setCopyFallback(true);
      window.requestAnimationFrame(() => fallbackInputRef.current?.select());
    }
  }

  async function nativeShare() {
    if (!isAvailable || typeof navigator === "undefined" || typeof navigator.share !== "function") return;
    try {
      await navigator.share({
        title: target!.title,
        text: shareMessage.trim(),
        url: displayUrl,
      });
    } catch (err) {
      // AbortError on user cancel returns silently to panel without error banner.
      if (err instanceof Error && err.name === "AbortError") return;
    }
  }

  function selectExpiryPreset(val: "none" | "7" | "30" | "90" | "custom") {
    setExpiryPreset(val);
    if (val === "none") {
      setScheduledExpiryIso(null);
    } else if (val === "7" || val === "30" || val === "90") {
      setScheduledExpiryIso(expiryIsoFromDays(Number(val)));
    } else if (customExpiry) {
      const ms = Date.parse(customExpiry);
      setScheduledExpiryIso(Number.isFinite(ms) ? new Date(ms).toISOString() : null);
    } else {
      setScheduledExpiryIso(null);
    }
  }

  function updateCustomExpiry(raw: string) {
    setCustomExpiry(raw);
    const ms = Date.parse(raw);
    setScheduledExpiryIso(Number.isFinite(ms) ? new Date(ms).toISOString() : null);
  }

  async function saveDocumentAccess() {
    if (target?.kind !== "document" || !target.onUpdateAccess || accessBusy) return;
    setAccessBusy(true);
    setAccessError("");
    setAccessNotice("");
    try {
      const res = await target.onUpdateAccess({
        expiresAt: flags.shareExpiryEnabled ? scheduledExpiryIso : undefined,
        passcodeAction: flags.sharePasscodeEnabled ? passcodeAction : "keep",
        passcode: passcodeAction === "set" ? passcodeInput : undefined,
      });
      if (!res.ok) {
        setAccessError(res.error ?? t("Mise à jour impossible.", "Could not update access."));
      } else {
        setPasscodeInput("");
        setPasscodeAction("keep");
        setAccessNotice(t("Réglages d’accès mis à jour.", "Access settings updated."));
      }
    } finally {
      setAccessBusy(false);
    }
  }

  const headerTitle =
    target.kind === "showcase"
      ? t("Partager ma vitrine", "Share my showcase")
      : target.title;

  const statusText =
    target.kind === "showcase"
      ? effectiveState === "live"
        ? publishedDateText
          ? t(`En ligne · Version publiée le ${publishedDateText}`, `Live · Published on ${publishedDateText}`)
          : t("En ligne", "Live")
        : effectiveState === "live_unpublished_changes"
          ? t("En ligne · Modifications non publiées", "Live · Unpublished changes")
          : effectiveState === "offline"
            ? t("Hors ligne", "Offline")
            : t("Brouillon privé", "Private draft")
      : effectiveState === "active"
        ? target.subtitle
        : effectiveState === "expired"
          ? t("Lien expiré", "Expired link")
          : effectiveState === "disabled"
            ? t("Lien désactivé", "Disabled link")
            : t("État indisponible", "Status unavailable");

  const hasNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const tzLabel = Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris";

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent
        scrollable
        className="share-hub-dialog"
        closeLabel={t("Fermer", "Close")}
      >
        <DialogHeader className="share-hub-header">
          <div className="share-hub-header-top">
            {view !== "hub" && (
              <button
                type="button"
                className="button button-outline small-button share-hub-back"
                onClick={() => setView("hub")}
                aria-label={t("Retour aux options de partage", "Back to share options")}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                {t("Retour", "Back")}
              </button>
            )}
            <DialogTitle>{headerTitle}</DialogTitle>
          </div>
          <DialogDescription className="share-hub-status-line">
            <span className={"share-status-dot " + (isAvailable ? "is-live" : "is-off")} aria-hidden="true" />
            <span>{checking ? t("Vérification de l’état…", "Checking status…") : statusText}</span>
          </DialogDescription>
        </DialogHeader>

        {!isAvailable && view !== "access" && view !== "analytics" && (
          <div className="share-hub-notice is-warning" role="alert">
            <p>
              {t(
                "Ce lien n’est pas actif actuellement. Le partage et le code QR sont indisponibles tant que le lien n’est pas actif.",
                "This link is not currently active. Sharing and QR code are unavailable until the link is active.",
              )}
            </p>
          </div>
        )}

        {target.kind === "showcase" && effectiveState === "live_unpublished_changes" && view === "hub" && (
          <div className="share-hub-notice is-warning" role="status">
            <p>
              <strong>{t("Le lien montre encore la version publiée.", "The link still shows the published version.")}</strong>
            </p>
            <div className="share-hub-row">
              <a className="button button-outline small-button" href={displayUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={14} aria-hidden="true" />
                {t("Voir la version en ligne", "View live version")}
              </a>
              {target.onGoToUpdate && (
                <button
                  type="button"
                  className="button button-primary small-button"
                  onClick={() => {
                    onClose();
                    target.onGoToUpdate?.();
                  }}
                >
                  {t("Mettre à jour la vitrine", "Update showcase")}
                </button>
              )}
            </div>
          </div>
        )}

        {view === "hub" && (
          <div className="share-hub-body">
            {isAvailable && (
              <>
                <p className="field-help share-hub-audience-note">
                  {target.kind === "document" && target.passcodeProtected ? (
                    <>
                      <KeyRound size={15} aria-hidden="true" />{" "}
                      {t(
                        "Un code d’accès est requis pour consulter cette version. Envoyez le code par un canal séparé.",
                        "An access code is required to view this version. Send the code through a separate channel.",
                      )}
                    </>
                  ) : (
                    t(
                      "Toute personne disposant du lien peut consulter cette version.",
                      "Anyone with the link can view this version.",
                    )
                  )}
                </p>

                <a
                  className="button button-outline share-hub-full-btn"
                  href={displayUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink size={16} aria-hidden="true" />
                  {t("Voir ce que les visiteurs verront", "See what visitors will see")}
                </a>

                <button
                  type="button"
                  className="button button-primary share-hub-full-btn"
                  onClick={() => void copyLink()}
                >
                  {copied ? <Check size={17} aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />}
                  {copied ? t("Copié", "Copied") : t("Copier le lien", "Copy link")}
                </button>
                <span role="status" aria-live="polite" className="visually-hidden">
                  {copied ? t("Lien copié dans le presse-papiers.", "Link copied to clipboard.") : ""}
                </span>

                {copyFallback && (
                  <label className="form-field">
                    <span>{t("Sélectionnez et copiez le lien manuellement :", "Select and copy the link manually:")}</span>
                    <input
                      ref={fallbackInputRef}
                      readOnly
                      value={displayUrl}
                      onFocus={(e) => e.target.select()}
                    />
                  </label>
                )}

                <div className="share-hub-secondary-grid">
                  {allowLinkedIn && (
                    <button type="button" className="button button-outline" onClick={() => setView("linkedin")}>
                      <Globe size={16} aria-hidden="true" />
                      LinkedIn
                    </button>
                  )}
                  <button type="button" className="button button-outline" onClick={() => setView("qr")}>
                    <QrIcon size={16} aria-hidden="true" />
                    {t("Code QR", "QR code")}
                  </button>
                  <button type="button" className="button button-outline" onClick={() => setView("other")}>
                    <Share2 size={16} aria-hidden="true" />
                    {t("Autres options", "Other options")}
                  </button>
                </div>
              </>
            )}

            <div className="share-hub-footer-links">
              <button
                type="button"
                className="button button-outline share-hub-full-btn"
                onClick={() => {
                  if (target.kind === "showcase" && target.onOpenSettings) {
                    onClose();
                    target.onOpenSettings();
                  } else {
                    setView("access");
                  }
                }}
              >
                <Shield size={16} aria-hidden="true" />
                {t("Accès et confidentialité", "Access & privacy")}
              </button>

              <button
                type="button"
                className="button button-outline share-hub-full-btn"
                onClick={() => setView("analytics")}
              >
                <BarChart3 size={16} aria-hidden="true" />
                {t("Statistiques privées", "Private statistics")}
              </button>
            </div>
          </div>
        )}

        {view === "qr" && isAvailable && (
          <ShareQrPanel
            url={stableUrl}
            kind={target.kind}
            title={target.title}
            expiresAt={target.kind === "document" ? target.expiresAt : null}
            usesStableTokenNote={Boolean(target.kind === "showcase" && target.shortAlias)}
          />
        )}

        {view === "linkedin" && target.kind === "showcase" && allowLinkedIn && (
          <ShareLinkedInPanel
            url={displayUrl}
            title={target.title}
            displayName={target.displayName}
            summary={target.summary}
            hasWorkExamples={target.hasWorkExamples}
            neutralSocialPreview={target.neutralSocialPreview}
            onToggleNeutralPreview={target.onToggleNeutralPreview}
          />
        )}

        {view === "other" && isAvailable && (
          <div className="share-hub-body">
            {hasNativeShare && (
              <button type="button" className="button button-primary share-hub-full-btn" onClick={() => void nativeShare()}>
                <Share2 size={16} aria-hidden="true" />
                {t("Partager via cet appareil", "Share via this device")}
              </button>
            )}

            <a
              className="button button-outline share-hub-full-btn"
              href={`mailto:?subject=${encodeURIComponent(target.title)}&body=${encodeURIComponent(shareMessage + displayUrl)}`}
            >
              <Mail size={16} aria-hidden="true" />
              {t("Envoyer par e-mail", "Send by email")}
            </a>

            <label className="form-field">
              <span>{t("Message court personnalisable", "Editable short message")}</span>
              <textarea
                rows={3}
                value={shareMessage}
                onChange={(e) => setShareMessage(e.target.value)}
              />
            </label>

            <button
              type="button"
              className="button button-outline share-hub-full-btn"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(`${shareMessage.trim()} ${displayUrl}`.trim());
                  setCopiedMsg(true);
                  window.setTimeout(() => setCopiedMsg(false), 2500);
                } catch {}
              }}
            >
              {copiedMsg ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
              {copiedMsg ? t("Message et lien copiés", "Message & link copied") : t("Copier le message avec le lien", "Copy message with link")}
            </button>
          </div>
        )}

        {view === "access" && target.kind === "document" && (
          <div className="share-hub-body">
            {flags.shareExpiryEnabled && (
              <fieldset className="share-access-group" disabled={accessBusy}>
                <legend>{t("Durée de validité", "Link expiration")}</legend>
                <div className="share-preset-row">
                  {([
                    ["7", t("7 jours", "7 days")],
                    ["30", t("30 jours", "30 days")],
                    ["90", t("90 jours", "90 days")],
                    ["custom", t("Date précise", "Custom date")],
                    ["none", t("Sans expiration", "No expiry")],
                  ] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      className={"button small-button " + (expiryPreset === val ? "button-primary" : "button-outline")}
                      aria-pressed={expiryPreset === val}
                      onClick={() => selectExpiryPreset(val)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                {expiryPreset === "custom" && (
                  <label className="form-field">
                    <span>{t(`Date et heure (${tzLabel})`, `Date and time (${tzLabel})`)}</span>
                    <input
                      type="datetime-local"
                      value={customExpiry}
                      onChange={(e) => updateCustomExpiry(e.target.value)}
                    />
                  </label>
                )}
                {expiryPreset !== "none" && scheduledExpiryIso && (
                  <p className="field-help">
                    {t("Expiration prévue : ", "Scheduled expiry: ")}
                    <strong>
                      {new Date(scheduledExpiryIso).toLocaleString(fr ? "fr-FR" : "en-GB", {
                        dateStyle: "long",
                        timeStyle: "short",
                      })}{" "}
                      ({tzLabel})
                    </strong>
                  </p>
                )}
              </fieldset>
            )}

            {flags.sharePasscodeEnabled && (
              <fieldset className="share-access-group" disabled={accessBusy}>
                <legend>{t("Code d’accès (facultatif)", "Access code (optional)")}</legend>
                <p className="field-help">
                  {target.passcodeProtected
                    ? t(
                        "Ce lien est actuellement protégé par un code. Modifier ou retirer le code invalide immédiatement les accès déjà ouverts.",
                        "This link is currently protected by a code. Changing or removing it immediately invalidates active sessions.",
                      )
                    : t(
                        "Ajoutez un code pour les documents sensibles et transmettez-le par un canal séparé. Il n’est jamais inclus dans le lien ni le code QR.",
                        "Add a code for sensitive documents and send it through a separate channel. It is never included in the link or QR code.",
                      )}
                </p>
                <div className="share-preset-row">
                  <button
                    type="button"
                    className={"button small-button " + (passcodeAction === "keep" ? "button-primary" : "button-outline")}
                    onClick={() => setPasscodeAction("keep")}
                  >
                    {t("Conserver", "Keep current")}
                  </button>
                  <button
                    type="button"
                    className={"button small-button " + (passcodeAction === "set" ? "button-primary" : "button-outline")}
                    onClick={() => setPasscodeAction("set")}
                  >
                    {target.passcodeProtected ? t("Changer le code", "Change code") : t("Définir un code", "Set a code")}
                  </button>
                  {target.passcodeProtected && (
                    <button
                      type="button"
                      className={"button small-button " + (passcodeAction === "clear" ? "button-primary" : "button-outline")}
                      onClick={() => setPasscodeAction("clear")}
                    >
                      {t("Retirer le code", "Remove code")}
                    </button>
                  )}
                </div>
                {passcodeAction === "set" && (
                  <label className="form-field">
                    <span>{t("Nouveau code (4 à 64 caractères)", "New code (4 to 64 characters)")}</span>
                    <input
                      type="text"
                      autoComplete="off"
                      maxLength={64}
                      value={passcodeInput}
                      onChange={(e) => setPasscodeInput(e.target.value)}
                      placeholder={t("Ex. Candidat-2027", "e.g. Candidate-2027")}
                    />
                  </label>
                )}
              </fieldset>
            )}

            {accessError && <p role="alert" className="inline-error">{accessError}</p>}
            {accessNotice && <p role="status" className="share-status is-current">{accessNotice}</p>}

            {(flags.shareExpiryEnabled || flags.sharePasscodeEnabled) && (
              <button
                type="button"
                className="button button-primary share-hub-full-btn"
                disabled={accessBusy}
                onClick={() => void saveDocumentAccess()}
              >
                {accessBusy ? t("Enregistrement…", "Saving…") : t("Enregistrer les réglages d’accès", "Save access settings")}
              </button>
            )}

            {target.onDisable && effectiveState === "active" && (
              <div className="share-destructive-zone">
                <p className="field-help">
                  {t(
                    "Désactiver ce lien coupe immédiatement l’accès en ligne. Les copies PDF déjà téléchargées restent chez leurs destinataires.",
                    "Disabling this link immediately stops online access. PDF copies already downloaded remain with recipients.",
                  )}
                </p>
                <button
                  type="button"
                  className="button button-danger share-hub-full-btn"
                  disabled={accessBusy}
                  onClick={async () => {
                    await target.onDisable?.();
                    onClose();
                  }}
                >
                  {t("Désactiver le lien", "Disable link")}
                </button>
              </div>
            )}
          </div>
        )}

        {view === "analytics" && (
          <PrivateAnalyticsPanel
            kind={target.kind}
            endpoint={
              target.kind === "showcase"
                ? "/api/showcase-audience"
                : `/api/shared-cv-audience?shareId=${encodeURIComponent(target.id)}`
            }
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
