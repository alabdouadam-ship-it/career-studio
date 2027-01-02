"use client";
import { useState } from "react";
import { Check, Copy, Download, Maximize2, Minimize2 } from "lucide-react";
import { QrCode } from "@/components/qr-code";
import { usePreferences } from "@/components/preferences";
import { cleanQrFilename, qrMatrix, qrSvgMarkup } from "@/lib/qr";

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Generates a crisp ~1024px PNG with integer module scaling (zero blur) and an uncropped 4-module quiet zone.
 */
function downloadCrispQrPng(value: string, filename: string): boolean {
  const matrix = qrMatrix(value, 4);
  if (!matrix) return false;
  const scale = Math.max(4, Math.floor(1024 / matrix.totalSize));
  const pixelSize = matrix.totalSize * scale;
  const canvas = document.createElement("canvas");
  canvas.width = pixelSize;
  canvas.height = pixelSize;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, pixelSize, pixelSize);
  ctx.fillStyle = "#000000";
  for (let r = 0; r < matrix.moduleCount; r += 1) {
    for (let c = 0; c < matrix.moduleCount; c += 1) {
      if (matrix.isDark(r, c)) {
        ctx.fillRect((c + matrix.margin) * scale, (r + matrix.margin) * scale, scale, scale);
      }
    }
  }
  canvas.toBlob((blob) => {
    if (blob) downloadBlob(blob, filename);
  }, "image/png");
  return true;
}

export function ShareQrPanel({
  url,
  kind,
  title,
  expiresAt,
  usesStableTokenNote,
}: {
  url: string;
  kind: "showcase" | "document";
  title: string;
  expiresAt?: string | null;
  usesStableTokenNote?: boolean;
}) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const t = (a: string, b: string) => (fr ? a : b);
  const [fullscreen, setFullscreen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [downloadError, setDownloadError] = useState("");

  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }

  function handlePng() {
    setDownloadError("");
    const ok = downloadCrispQrPng(url, cleanQrFilename(kind, title, "png"));
    if (!ok) setDownloadError(t("Impossible de générer l’image PNG.", "Could not generate the PNG image."));
  }

  function handleSvg() {
    setDownloadError("");
    const svg = qrSvgMarkup(url, { margin: 4, pixelSize: 1024 });
    if (!svg) {
      setDownloadError(t("Impossible de générer le fichier SVG.", "Could not generate the SVG file."));
      return;
    }
    downloadBlob(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }), cleanQrFilename(kind, title, "svg"));
  }

  const formattedExpiry =
    expiresAt && Number.isFinite(Date.parse(expiresAt))
      ? new Date(expiresAt).toLocaleDateString(fr ? "fr-FR" : "en-GB", { dateStyle: "long" })
      : null;

  if (fullscreen) {
    return (
      <div className="share-qr-fullscreen" role="region" aria-label={t("Code QR en plein écran", "Fullscreen QR code")}>
        <div className="share-qr-fullscreen-bar">
          <strong>{title}</strong>
          <button type="button" className="button button-outline" onClick={() => setFullscreen(false)}>
            <Minimize2 size={16} aria-hidden="true" />
            {t("Réduire", "Exit fullscreen")}
          </button>
        </div>
        <div className="share-qr-stage is-large">
          <QrCode
            value={url}
            size={300}
            margin={4}
            label={t(`Code QR vers ${title}`, `QR code for ${title}`)}
          />
        </div>
        <p className="field-help share-qr-alt">
          {t("Scannez ce code avec l’appareil photo d’un téléphone ou copiez le lien ci-dessous.", "Scan this code with a phone camera or copy the link below.")}
        </p>
        <div className="share-qr-copy-inline">
          <input readOnly value={url} aria-label={t("Lien publié", "Published link")} onFocus={(e) => e.target.select()} />
          <button type="button" className="button button-primary" onClick={() => void copyUrl()}>
            {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
            {copied ? t("Copié", "Copied") : t("Copier le lien", "Copy link")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="share-qr-panel">
      <div className="share-qr-stage">
        <QrCode
          value={url}
          size={260}
          margin={4}
          label={t(`Code QR vers ${title}`, `QR code for ${title}`)}
        />
      </div>

      <div className="share-qr-actions">
        <button type="button" className="button button-outline" onClick={() => setFullscreen(true)}>
          <Maximize2 size={16} aria-hidden="true" />
          {t("Agrandir", "Enlarge")}
        </button>
        <button type="button" className="button button-primary" onClick={handlePng}>
          <Download size={16} aria-hidden="true" />
          {t("Télécharger en PNG", "Download PNG")}
        </button>
        <button type="button" className="button button-outline" onClick={handleSvg}>
          <Download size={16} aria-hidden="true" />
          {t("SVG", "SVG")}
        </button>
      </div>

      {downloadError && <p role="alert" className="inline-error">{downloadError}</p>}

      {kind === "document" && (
        <div className="share-hub-notice is-warning">
          {formattedExpiry && (
            <p>
              <strong>{t(`Expire le ${formattedExpiry}`, `Expires on ${formattedExpiry}`)}</strong>
            </p>
          )}
          <p>
            {t(
              "Ce code mène vers une version de document spécifique. Évitez de le diffuser à un large public ; désactiver le lien bloque immédiatement l’accès.",
              "This code points to a specific document version. Avoid distributing it broadly; disabling the link immediately blocks access.",
            )}
          </p>
        </div>
      )}

      {kind === "showcase" && (
        <p className="field-help">
          {usesStableTokenNote
            ? t(
                "Ce code utilise votre adresse permanente (/p/…) pour rester fiable sur vos supports imprimés. Mettre à jour votre vitrine conserve la même destination.",
                "This code uses your permanent address (/p/…) so printed copies remain reliable. Updating your showcase keeps the same destination.",
              )
            : t(
                "Généré localement sans service externe. Une image déjà imprimée ne peut pas être rappelée, mais désactiver le lien coupe immédiatement l’accès.",
                "Generated locally with no external service. Printed images cannot be recalled, but disabling the link immediately blocks access.",
              )}
        </p>
      )}
    </div>
  );
}
