import { qrPath } from "@/lib/qr";

/** QR code as crisp SVG, black on white so it scans on screen and in print. */
export function QrCode({ value, size = 76, margin = 2, label }: { value: string; size?: number; margin?: number; label: string }) {
  const code = qrPath(value, { margin });
  if (!code) return null;
  return (
    <svg
      aria-label={label}
      height={size}
      role="img"
      shapeRendering="crispEdges"
      viewBox={`0 0 ${code.size} ${code.size}`}
      width={size}
    >
      <rect fill="#fff" height={code.size} width={code.size} />
      <path d={code.path} fill="#000" />
    </svg>
  );
}
