import qrcode from "qrcode-generator";

export type QrPathOptions = {
  /** Quiet-zone margin in modules. Defaults to 2 to preserve CV LinkedIn QR layout; Share QR uses 4 (DENSO WAVE). */
  margin?: number;
};

/**
 * SVG path of a QR code for `value`. Returns null when the value is too long to encode.
 * Medium error correction ("M") survives printing and minor wear.
 */
export function qrPath(value: string, options?: QrPathOptions): { size: number; moduleCount: number; margin: number; path: string } | null {
  try {
    const qr = qrcode(0, "M");
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    const margin = Math.max(0, Math.floor(options?.margin ?? 2));
    let path = "";
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        if (qr.isDark(row, col)) path += `M${col + margin} ${row + margin}h1v1h-1z`;
      }
    }
    return { size: count + margin * 2, moduleCount: count, margin, path };
  } catch {
    return null;
  }
}

/**
 * Builds a standalone crisp SVG string with a 4-module quiet zone (DENSO WAVE spec) for download/print.
 */
export function qrSvgMarkup(value: string, options?: { margin?: number; pixelSize?: number }): string | null {
  const margin = options?.margin ?? 4;
  const code = qrPath(value, { margin });
  if (!code) return null;
  const pixelSize = options?.pixelSize ?? 1024;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${pixelSize}" height="${pixelSize}" viewBox="0 0 ${code.size} ${code.size}" shape-rendering="crispEdges">`,
    `<rect width="${code.size}" height="${code.size}" fill="#ffffff"/>`,
    `<path d="${code.path}" fill="#000000"/>`,
    `</svg>`,
  ].join("");
}

/**
 * Returns the raw boolean matrix + quiet zone so client canvas rendering can draw crisp integer-scaled PNGs (~1024px) with zero blur.
 */
export function qrMatrix(value: string, margin = 4): { moduleCount: number; margin: number; totalSize: number; isDark: (r: number, c: number) => boolean } | null {
  try {
    const qr = qrcode(0, "M");
    qr.addData(value);
    qr.make();
    const moduleCount = qr.getModuleCount();
    const safeMargin = Math.max(0, Math.floor(margin));
    return {
      moduleCount,
      margin: safeMargin,
      totalSize: moduleCount + safeMargin * 2,
      isDark: (r: number, c: number) => qr.isDark(r, c),
    };
  } catch {
    return null;
  }
}

/**
 * Produces a clean, human-readable QR download filename that NEVER contains a secret share token.
 */
export function cleanQrFilename(kind: "showcase" | "document", label: string | undefined, ext: "png" | "svg"): string {
  const base = kind === "showcase" ? "vitrine-professionnelle" : "document-partage";
  const slug = (label ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[a-f0-9]{24,}/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42);
  return `${slug || base}-qr.${ext}`;
}
