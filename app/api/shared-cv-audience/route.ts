import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { accountAccess } from "@/lib/account-access";
import { pointsDb, PointsError, pointFailure } from "@/lib/points/server";
import { getSharingFeatureFlags } from "@/lib/sharing/feature-flags";
import {
  analyticsResponseSchema,
  buildDailySeries,
  parisDateKey,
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
    const parsedDays = periodSchema.safeParse(url.searchParams.get("days") ?? "30");
    const periodDays: 7 | 30 | 90 = parsedDays.success ? parsedDays.data : 30;
    const flags = getSharingFeatureFlags();

    // Summary mode: returns aggregate view counts per owned share_id (for document list badges).
    if (url.searchParams.get("summary") === "true") {
      if (!flags.showcaseAnalyticsEnabled) {
        return Response.json({ enabled: false, counts: {} }, { headers });
      }
      // Query shared_cvs via the authenticated RLS client (service_role has no table grant on shared_cvs).
      const { data: shares, error: shareErr } = await db
        .from("shared_cvs")
        .select("id")
        .eq("user_id", user.id);
      if (shareErr) throw new PointsError("unavailable", 503);
      const ids = (shares ?? []).map((s) => String(s.id));
      if (!ids.length) return Response.json({ enabled: true, counts: {} }, { headers });

      const admin = pointsDb();
      const cutoff = parisDateKey(new Date(Date.now() - (periodDays - 1) * 86_400_000));
      const { data: rows, error: rowsErr } = await admin
        .from("shared_cv_audience_daily")
        .select("share_id,event,count")
        .in("share_id", ids)
        .gte("day", cutoff);
      if (rowsErr) throw new PointsError("unavailable", 503);

      const counts: Record<string, { views: number; pdfClicks: number }> = {};
      for (const r of rows ?? []) {
        const sid = String(r.share_id);
        if (!counts[sid]) counts[sid] = { views: 0, pdfClicks: 0 };
        if (r.event === "view") counts[sid].views += Number(r.count) || 0;
        if (r.event === "pdf") counts[sid].pdfClicks += Number(r.count) || 0;
      }
      return Response.json({ enabled: true, counts }, { headers });
    }

    const shareId = url.searchParams.get("shareId") ?? "";
    if (!z.string().uuid().safeParse(shareId).success) {
      throw new PointsError("invalid_request", 400);
    }

    if (!flags.showcaseAnalyticsEnabled) {
      const payload = analyticsResponseSchema.parse({
        enabled: false,
        ...buildDailySeries([], periodDays, null),
      });
      return Response.json(payload, { headers });
    }

    // Strict owner verification via authenticated RLS client before reading share metrics.
    const { data: share, error: shareErr } = await db
      .from("shared_cvs")
      .select("id,published_at,analytics_started_at")
      .eq("id", shareId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (shareErr) throw new PointsError("unavailable", 503);
    if (!share) throw new PointsError("not_found", 404);

    const admin = pointsDb();

    const { data: rows, error: rowsErr } = await admin
      .from("shared_cv_audience_daily")
      .select("day,event,count")
      .eq("share_id", share.id);
    if (rowsErr) throw new PointsError("unavailable", 503);

    const normalized = (rows ?? []).map((r) => ({
      day: String(r.day),
      event: String(r.event),
      count: Number(r.count) || 0,
    }));
    const trackingSince =
      typeof share.analytics_started_at === "string"
        ? share.analytics_started_at
        : typeof share.published_at === "string"
          ? share.published_at
          : null;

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
  event: z.enum(["view", "pdf"]),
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

    const verified = verifyAudienceTicket(parsed.data.ticket, "shared_cv");
    if (!verified) return new Response(null, { status: 204, headers });

    // Exclude logged-in owner self-views using the RLS-authenticated session client.
    try {
      const sessionClient = await createClient();
      const {
        data: { user },
      } = await sessionClient.auth.getUser();
      if (user) {
        const { data: ownedShare } = await sessionClient
          .from("shared_cvs")
          .select("id")
          .eq("id", verified.targetId)
          .maybeSingle();
        if (ownedShare) {
          return new Response(null, { status: 204, headers });
        }
      }
    } catch {
      // Anonymous visitor.
    }

    const admin = pointsDb();
    await admin.rpc("record_shared_cv_audience", {
      p_share_id: verified.targetId,
      p_receipt: verified.receipt,
      p_expires: verified.expiresAt,
      p_event: parsed.data.event,
    });
    return new Response(null, { status: 204, headers });
  } catch {
    return new Response(null, { status: 204, headers });
  }
}
