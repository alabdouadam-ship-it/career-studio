import { pointsEnabled } from "@/lib/points/server";
export function GET() {
  return Response.json({ enabled: pointsEnabled() }, { headers: { "Cache-Control": "no-store" } });
}
