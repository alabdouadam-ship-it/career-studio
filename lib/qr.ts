import qrcode from "qrcode-generator";

/**
 * SVG path of a QR code for `value`, with a 2-module quiet zone. Returns null
 * when the value is too long to encode. Medium error correction survives
 * printing and a slightly damaged page.
 */
export function qrPath(value: string): { size: number; path: string } | null {
  try {
    const qr = qrcode(0, "M");
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    const margin = 2;
    let path = "";
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        if (qr.isDark(row, col)) path += `M${col + margin} ${row + margin}h1v1h-1z`;
      }
    }
    return { size: count + margin * 2, path };
  } catch {
    return null;
  }
}
