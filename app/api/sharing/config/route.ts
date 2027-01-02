import { createClient } from "@/lib/supabase/server";
import { accountAccess } from "@/lib/account-access";
import { PointsError, pointFailure } from "@/lib/points/server";
import { getSharingFeatureFlags } from "@/lib/sharing/feature-flags";

const headers = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

export async function GET() {
  try {
    const db = await createClient();
    const {
      data: { user },
    } = await db.auth.getUser();
    if (!user) throw new PointsError("unauthorized", 401);
    if ((await accountAccess(db)) === "account") throw new PointsError("forbidden", 403);
    return Response.json({ flags: getSharingFeatureFlags() }, { headers });
  } catch (error) {
    return pointFailure(error);
  }
}
