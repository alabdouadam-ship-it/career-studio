import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { accountAccess } from "@/lib/account-access";
import { accountKind } from "@/lib/account-kind";
import { pointsDb, checkOrigin, PointsError, pointFailure } from "@/lib/points/server";
import { getSharingFeatureFlags } from "@/lib/sharing/feature-flags";
import { validateShowcaseAlias } from "@/lib/sharing/status-model";

const headers = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

async function requireCandidateOwner() {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) throw new PointsError("unauthorized", 401);
  if ((await accountAccess(db)) === "account" || (await accountKind(db)) !== "candidate") {
    throw new PointsError("forbidden", 403);
  }
  return user.id;
}

export async function GET(request: Request) {
  try {
    if (!getSharingFeatureFlags().showcaseShortUrlEnabled) {
      return Response.json({ enabled: false, currentAlias: null }, { headers });
    }
    const uid = await requireCandidateOwner();
    const admin = pointsDb();
    const { data: current } = await admin
      .from("showcase_aliases")
      .select("alias,active")
      .eq("user_id", uid)
      .eq("active", true)
      .maybeSingle();

    const checkRaw = new URL(request.url).searchParams.get("check");
    if (checkRaw !== null) {
      const check = validateShowcaseAlias(checkRaw);
      if (!check.ok) {
        return Response.json({ enabled: true, currentAlias: current?.alias ?? null, available: false, reason: check.reason }, { headers });
      }
      const { data: existing } = await admin
        .from("showcase_aliases")
        .select("alias,user_id,active")
        .eq("alias", check.alias)
        .maybeSingle();
      // Retired aliases stay permanently unavailable for everyone else; own active alias is available to keep.
      const available = !existing || (existing.user_id === uid && existing.active === true);
      return Response.json(
        {
          enabled: true,
          currentAlias: current?.alias ?? null,
          alias: check.alias,
          available,
          reason: available ? null : "taken",
        },
        { headers },
      );
    }

    return Response.json({ enabled: true, currentAlias: current?.alias ?? null }, { headers });
  } catch (error) {
    return pointFailure(error);
  }
}

const mutateSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("set"), alias: z.string().min(1).max(60) }).strict(),
  z.object({ action: z.literal("remove") }).strict(),
]);

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    if (!getSharingFeatureFlags().showcaseShortUrlEnabled) {
      throw new PointsError("feature_disabled", 403);
    }
    const uid = await requireCandidateOwner();
    const parsed = mutateSchema.parse(await request.json());
    const admin = pointsDb();

    const { data: profile } = await admin
      .from("member_directory")
      .select("id")
      .eq("user_id", uid)
      .eq("kind", "profile")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!profile) {
      throw new PointsError("publish_required", 400);
    }

    if (parsed.action === "remove") {
      // Retire current active alias permanently (active=false, never deleted or reassigned).
      await admin
        .from("showcase_aliases")
        .update({ active: false, retired_at: new Date().toISOString() })
        .eq("user_id", uid)
        .eq("active", true);
      return Response.json({ currentAlias: null }, { headers });
    }

    const valid = validateShowcaseAlias(parsed.alias);
    if (!valid.ok) {
      return Response.json({ error: { code: valid.reason } }, { status: 400, headers });
    }

    const { data: existing } = await admin
      .from("showcase_aliases")
      .select("alias,user_id,active")
      .eq("alias", valid.alias)
      .maybeSingle();

    if (existing) {
      if (existing.user_id === uid && existing.active) {
        return Response.json({ currentAlias: existing.alias }, { headers });
      }
      return Response.json({ error: { code: "taken" } }, { status: 409, headers });
    }

    // Retire any previous active alias for this user before creating the new one.
    await admin
      .from("showcase_aliases")
      .update({ active: false, retired_at: new Date().toISOString() })
      .eq("user_id", uid)
      .eq("active", true);

    const { error: insertErr } = await admin.from("showcase_aliases").insert({
      alias: valid.alias,
      profile_id: profile.id,
      user_id: uid,
      active: true,
    });

    if (insertErr) {
      if (insertErr.code === "23505") {
        return Response.json({ error: { code: "taken" } }, { status: 409, headers });
      }
      throw new PointsError("save_failed", 503);
    }

    return Response.json({ currentAlias: valid.alias }, { headers });
  } catch (error) {
    return pointFailure(error instanceof z.ZodError ? new PointsError("invalid_request", 400) : error);
  }
}
