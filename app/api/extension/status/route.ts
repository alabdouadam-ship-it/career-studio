import { createClient } from "@/lib/supabase/server";
import { accountAccess, aiServiceAvailable } from "@/lib/account-access";
import { accountKind } from "@/lib/account-kind";
import { pointsEnabled, wallet } from "@/lib/points/server";

export const runtime = "nodejs";

function isAllowedExtensionOrigin(origin: string, siteOrigin: string): boolean {
  return (
    origin.startsWith("chrome-extension://") ||
    origin.startsWith("moz-extension://") ||
    origin.startsWith("extension://") ||
    Boolean(siteOrigin && origin === siteOrigin)
  );
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin") || "";
  const siteOrigin = process.env.SITE_URL ? new URL(process.env.SITE_URL).origin : "";
  const allowed = isAllowedExtensionOrigin(origin, siteOrigin);
  return {
    "Cache-Control": "private, no-store",
    ...(allowed
      ? {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Credentials": "true",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, x-points-operation, x-points-price",
          Vary: "Origin",
        }
      : {}),
  };
}

export async function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function GET(request: Request) {
  const headers = corsHeaders(request);
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      return Response.json({ signedIn: false }, { status: 200, headers });
    }
    const kind = await accountKind(supabase);
    const access = await accountAccess(supabase);
    const aiAvailable = await aiServiceAvailable(supabase);
    const ptsEnabled = pointsEnabled();
    let balance: number | null = null;
    let analyzeCost = 0;

    if (ptsEnabled) {
      try {
        const w = await wallet(data.user.id);
        balance = typeof w?.balance === "number" ? w.balance : 0;
        analyzeCost = typeof w?.prices?.analyze_job === "number" ? w.prices.analyze_job : 10;
      } catch {
        balance = null;
        analyzeCost = 10;
      }
    }

    return Response.json(
      {
        signedIn: true,
        email: data.user.email || "",
        fullName: (data.user.user_metadata?.full_name as string) || data.user.email || "",
        kind,
        access,
        aiAvailable,
        pointsEnabled: ptsEnabled,
        balance,
        analyzeCost,
      },
      { status: 200, headers },
    );
  } catch {
    return Response.json({ signedIn: false }, { status: 200, headers });
  }
}
