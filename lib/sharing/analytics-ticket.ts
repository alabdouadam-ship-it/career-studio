import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const TICKET_TTL_SECONDS = 15 * 60;

function ticketSecret(): string {
  const base =
    process.env.SHOWCASE_ANALYTICS_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "career-studio-dev-analytics-secret";
  return createHmac("sha256", base).update("career-studio:audience-ticket:v1").digest("hex");
}

export type AudienceKind = "showcase" | "shared_cv";

export function signAudienceTicket(
  kind: AudienceKind,
  targetId: string,
  nowMs = Date.now(),
): { ticket: string; expiresAt: string } {
  const receipt = randomUUID();
  const exp = Math.floor(nowMs / 1000) + TICKET_TTL_SECONDS;
  const payload = `${kind}.${targetId}.${receipt}.${exp}`;
  const sig = createHmac("sha256", ticketSecret()).update(payload).digest("base64url");
  return {
    ticket: `${payload}.${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifyAudienceTicket(
  ticket: string,
  expectedKind: AudienceKind,
  nowMs = Date.now(),
): { targetId: string; receipt: string; expiresAt: string } | null {
  if (!ticket || ticket.length > 300) return null;
  const parts = ticket.split(".");
  if (parts.length !== 5) return null;
  const [kind, targetId, receipt, expRaw, sig] = parts;
  if (kind !== expectedKind) return null;
  if (!/^[0-9a-f-]{36}$/i.test(targetId) || !/^[0-9a-f-]{36}$/i.test(receipt)) return null;
  const exp = Number(expRaw);
  const nowSec = Math.floor(nowMs / 1000);
  if (!Number.isFinite(exp) || exp <= nowSec || exp > nowSec + TICKET_TTL_SECONDS + 60) return null;

  const payload = `${kind}.${targetId}.${receipt}.${expRaw}`;
  const expectedSig = createHmac("sha256", ticketSecret()).update(payload).digest("base64url");
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }

  return {
    targetId,
    receipt,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

const BOT_UA_RE =
  /bot|crawl|spider|slurp|facebookexternalhit|linkedinbot|twitterbot|whatsapp|telegrambot|slackbot|discordbot|bingpreview|headlesschrome|lighthouse|pingdom|uptimerobot|curl|wget|python-requests|go-http-client/i;

/**
 * Excludes known bots, DNT, and GPC signals per privacy spec.
 */
export function shouldSkipAudienceTracking(headers: Headers): boolean {
  if (headers.get("dnt") === "1") return true;
  if (headers.get("sec-gpc") === "1") return true;
  const ua = headers.get("user-agent") ?? "";
  if (!ua.trim() || BOT_UA_RE.test(ua)) return true;
  const purpose = (headers.get("purpose") || headers.get("sec-purpose") || "").toLowerCase();
  if (purpose.includes("prefetch") || purpose.includes("preview")) return true;
  return false;
}

/**
 * Formats a Date into YYYY-MM-DD in Europe/Paris timezone.
 */
export function parisDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export const analyticsResponseSchema = z.object({
  enabled: z.boolean(),
  periodDays: z.union([z.literal(7), z.literal(30), z.literal(90)]),
  trackingSince: z.string().nullable(),
  newlyStarted: z.boolean(),
  totals: z.object({
    views: z.number().int().min(0),
    contactClicks: z.number().int().min(0),
    pdfClicks: z.number().int().min(0),
    messageClicks: z.number().int().min(0),
    bookingClicks: z.number().int().min(0),
  }),
  days: z.array(
    z.object({
      day: z.string(),
      views: z.number().int().min(0),
      contactClicks: z.number().int().min(0),
      pdfClicks: z.number().int().min(0),
    }),
  ),
  previousPeriodComparable: z.boolean(),
  previousViews: z.number().int().min(0).nullable(),
});

export type PrivateAnalyticsPayload = z.infer<typeof analyticsResponseSchema>;

export function buildDailySeries(
  rows: Array<{ day: string; event: string; count: number }>,
  periodDays: 7 | 30 | 90,
  trackingSince: string | null,
  now = new Date(),
): Omit<PrivateAnalyticsPayload, "enabled"> {
  const dayKeys: string[] = [];
  for (let i = periodDays - 1; i >= 0; i -= 1) {
    const d = new Date(now.getTime() - i * 86_400_000);
    dayKeys.push(parisDateKey(d));
  }
  const currentSet = new Set(dayKeys);

  const prevKeys = new Set<string>();
  for (let i = periodDays * 2 - 1; i >= periodDays; i -= 1) {
    const d = new Date(now.getTime() - i * 86_400_000);
    prevKeys.add(parisDateKey(d));
  }

  const byDay = new Map<string, { views: number; contactClicks: number; pdfClicks: number }>();
  for (const key of dayKeys) {
    byDay.set(key, { views: 0, contactClicks: 0, pdfClicks: 0 });
  }

  let views = 0;
  let pdfClicks = 0;
  let messageClicks = 0;
  let bookingClicks = 0;
  let previousViews = 0;

  for (const row of rows) {
    const count = Number(row.count) || 0;
    if (currentSet.has(row.day)) {
      const bucket = byDay.get(row.day)!;
      if (row.event === "view") {
        bucket.views += count;
        views += count;
      } else if (row.event === "pdf") {
        bucket.pdfClicks += count;
        pdfClicks += count;
      } else if (row.event === "message") {
        bucket.contactClicks += count;
        messageClicks += count;
      } else if (row.event === "booking") {
        bucket.contactClicks += count;
        bookingClicks += count;
      }
    } else if (prevKeys.has(row.day) && row.event === "view") {
      previousViews += count;
    }
  }

  const sinceMs = trackingSince ? Date.parse(trackingSince) : NaN;
  const ageDays = Number.isFinite(sinceMs) ? (now.getTime() - sinceMs) / 86_400_000 : Infinity;
  const newlyStarted = Number.isFinite(sinceMs) && ageDays < 1;
  // Compare with previous period only when tracking covers the full previous window.
  const previousPeriodComparable = Number.isFinite(sinceMs) && ageDays >= periodDays * 2;

  return {
    periodDays,
    trackingSince,
    newlyStarted,
    totals: {
      views,
      contactClicks: messageClicks + bookingClicks,
      pdfClicks,
      messageClicks,
      bookingClicks,
    },
    days: dayKeys.map((day) => ({
      day,
      ...byDay.get(day)!,
    })),
    previousPeriodComparable,
    previousViews: previousPeriodComparable ? previousViews : null,
  };
}
