import { timingSafeEqual } from "node:crypto";
import { drainCalendarNotificationOutbox } from "@/lib/calendar/notifications";

const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

function authorized(request: Request): boolean {
  const expected = process.env.CRON_SECRET || process.env.INTERNAL_CRON_SECRET || "";
  if (!expected) return false;
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token || token.length !== expected.length) return false;
  try {
    return timingSafeEqual(Buffer.from(token), Buffer.from(expected));
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  if (!authorized(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers });
  }
  const stats = await drainCalendarNotificationOutbox({ limit: 25 });
  return Response.json({ ok: true, ...stats }, { headers });
}
