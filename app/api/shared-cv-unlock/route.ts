import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { pointsDb, checkOrigin } from "@/lib/points/server";
import { getSharingFeatureFlags } from "@/lib/sharing/feature-flags";
import { passcodeCookieName, signPasscodeSession, verifyPasscode } from "@/lib/sharing/passcode";

const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

const bodySchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/),
  passcode: z.string().min(1).max(64),
});

function rateLimitBucket(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const ua = request.headers.get("user-agent")?.slice(0, 80) || "";
  return createHash("sha256").update(`${fwd}|${ua}`).digest("hex").slice(0, 32);
}

export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };
  try {
    checkOrigin(request);
    if (!getSharingFeatureFlags().sharePasscodeEnabled) {
      return NextResponse.json({ error: "unavailable" }, { status: 404, headers });
    }
    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "invalid_code" }, { status: 400, headers });
    }

    const admin = pointsDb();
    const { data, error } = await admin.rpc("read_shared_cv_unlocked", {
      share_token: parsed.data.token,
    });
    if (error || !data || typeof data !== "object") {
      return NextResponse.json({ error: "unavailable" }, { status: 404, headers });
    }
    const row = data as {
      share_id: string;
      passcode_hash: string | null;
      passcode_version: number;
    };
    if (!row.passcode_hash) {
      return NextResponse.json({ ok: true }, { headers });
    }

    const bucket = rateLimitBucket(request);
    const { data: attempt } = await admin
      .from("shared_cv_passcode_attempts")
      .select("failed_count,locked_until")
      .eq("share_id", row.share_id)
      .eq("bucket", bucket)
      .maybeSingle();

    if (attempt?.locked_until && Date.parse(attempt.locked_until) > Date.now()) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429, headers });
    }

    if (!verifyPasscode(parsed.data.passcode, row.passcode_hash)) {
      const nextCount = (attempt?.failed_count ?? 0) + 1;
      const lockedUntil =
        nextCount >= MAX_ATTEMPTS ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null;
      await admin.from("shared_cv_passcode_attempts").upsert({
        share_id: row.share_id,
        bucket,
        failed_count: nextCount >= MAX_ATTEMPTS ? 0 : nextCount,
        locked_until: lockedUntil,
        updated_at: new Date().toISOString(),
      });
      return NextResponse.json(
        { error: lockedUntil ? "rate_limited" : "invalid_code" },
        { status: lockedUntil ? 429 : 403, headers },
      );
    }

    // Clear failed counter on success.
    await admin
      .from("shared_cv_passcode_attempts")
      .delete()
      .eq("share_id", row.share_id)
      .eq("bucket", bucket);

    const cookieVal = signPasscodeSession(row.share_id, row.passcode_version);
    const response = NextResponse.json({ ok: true }, { headers });
    response.cookies.set(passcodeCookieName(parsed.data.token), cookieVal, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: `/cv/${parsed.data.token}`,
      maxAge: 60 * 60 * 12,
    });
    return response;
  } catch {
    return NextResponse.json({ error: "invalid_code" }, { status: 400, headers });
  }
}
