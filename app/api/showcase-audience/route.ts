import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { accountAccess } from "@/lib/account-access";
import { pointsDb, PointsError, pointFailure } from "@/lib/points/server";
import { getSharingFeatureFlags } from "@/lib/sharing/feature-flags";
import {
  analyticsResponseSchema,
  buildDailySeries,
  shouldSkipAudienceTracking,
  verifyAudienceTicket,
} from "@/lib/sharing/analytics-ticket";

const headers = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

const periodSchema = z.coerce.number().int().refine((v): v is 7 | 30 | 90 => v === 7 || v === 30 || v === 90);

export async function GET(request: Request) {
  try {
    const db = await createClient();
    const {
      data: { user },
    } = await db.auth.getUser();
    if (!user) throw new PointsError("unauthorized", 401);
    if ((await accountAccess(db)) === "account") throw new PointsError("forbidden", 403);

    const url = new URL(request.url);
    const rawDays = url.searchParams.get("days") ?? "7";
    const parsedDays = periodSchema.safeParse(rawDays);
    const periodDays: 7 | 30 | 90 = parsedDays.success ? parsedDays.data : 7;

    const flags = getSharingFeatureFlags();
    if (!flags.showcaseAnalyticsEnabled) {
      const payload = analyticsResponseSchema.parse({
        enabled: false,
        ...buildDailySeries([], periodDays, null),
      });
      return Response.json(payload, { headers });
    }

    const admin = pointsDb();
    // Strictly ignore any browser-supplied profile id; resolve exclusively from authenticated session.
    const { data: profile, error: profileErr } = await admin
      .from("member_directory")
      .select("id,updated_at")
      .eq("user_id", user.id)
      .eq("kind", "profile")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (profileErr) throw new PointsError("unavailable", 503);
    if (!profile) {
      const payload = analyticsResponseSchema.parse({
        enabled: true,
        ...buildDailySeries([], periodDays, null),
      });
      return Response.json(payload, { headers });
    }

    const { data: rows, error: rowsErr } = await admin
      .from("showcase_audience_daily")
      .select("day,event,count")
      .eq("profile_id", profile.id);

    if (rowsErr) throw new PointsError("unavailable", 503);

    const normalized = (rows ?? []).map((r) => ({
      day: String(r.day),
      event: String(r.event),
      count: Number(r.count) || 0,
    }));
    const trackingSince = typeof profile.updated_at === "string" ? profile.updated_at : null;
    const payload = analyticsResponseSchema.parse({
      enabled: true,
      ...buildDailySeries(normalized, periodDays, trackingSince),
    });
    return Response.json(payload, { headers });
  } catch (error) {
    return pointFailure(error);
  }
}

const eventPostSchema = z.object({
  ticket: z.string().min(10).max(300),
  event: z.enum(["view", "pdf", "message", "booking"]),
});

export async function POST(request: Request) {
  try {
    if (!getSharingFeatureFlags().showcaseAnalyticsEnabled) {
      return new Response(null, { status: 204, headers });
    }
    if (shouldSkipAudienceTracking(request.headers)) {
      return new Response(null, { status: 204, headers });
    }
    const raw = await request.text();
    if (raw.length > 2048) return new Response(null, { status: 204, headers });
    const parsed = eventPostSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return new Response(null, { status: 204, headers });

    const verified = verifyAudienceTicket(parsed.data.ticket, "showcase");
    if (!verified) return new Response(null, { status: 204, headers });

    const admin = pointsDb();
    // Exclude logged-in owner visits from counters.
    const { data: profile } = await admin
      .from("member_directory")
      .select("user_id")
      .eq("id", verified.targetId)
      .maybeSingle();

    if (!profile) return new Response(null, { status: 204, headers });
    try {
      const sessionClient = await createClient();
      const {
        data: { user },
      } = await sessionClient.auth.getUser();
      if (user && user.id === profile.user_id) {
        return new Response(null, { status: 204, headers });
      }
    } catch {
      // Anonymous visitor without session cookie.
    }

    await admin.rpc("record_showcase_audience", {
      p_profile: verified.targetId,
      p_receipt: verified.receipt,
      p_expires: verified.expiresAt,
      p_event: parsed.data.event,
      p_country: "",
      p_region: "",
      p_city: "",
    });
    return new Response(null, { status: 204, headers });
  } catch {
    // Analytics errors stay silent for visitors and never disrupt page viewing.
    return new Response(null, { status: 204, headers });
  }
}
