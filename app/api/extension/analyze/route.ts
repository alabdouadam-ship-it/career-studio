import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { accountAccess, aiServiceAvailable } from "@/lib/account-access";
import { accountKind } from "@/lib/account-kind";
import { loadCareerData } from "@/lib/career/server";
import { careerFacts } from "@/lib/career/facts";
import { generateAI } from "@/lib/ai/controller";
import { AIError } from "@/lib/ai/engine";
import { jobMatchSchema } from "@/lib/ai/schemas";
import { hashInput, paidOperation, PointsError, pointsEnabled, wallet } from "@/lib/points/server";

export const runtime = "nodejs";

const bodySchema = z.object({
  jobTitle: z.string().max(200).optional().default(""),
  company: z.string().max(200).optional().default(""),
  jobOffer: z.string().trim().min(20).max(24000),
  language: z.enum(["fr", "en"]).optional().default("fr"),
});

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

export async function POST(request: Request) {
  const headers = corsHeaders(request);
  const origin = request.headers.get("origin") || "";
  const siteOrigin = process.env.SITE_URL ? new URL(process.env.SITE_URL).origin : "";
  if (!isAllowedExtensionOrigin(origin, siteOrigin)) {
    return Response.json({ error: { code: "forbidden", message: "Origin not allowed." } }, { status: 403, headers });
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      return Response.json({ error: { code: "unauthorized", message: "Please sign in to Career Studio first." } }, { status: 401, headers });
    }
    if (!(await aiServiceAvailable(supabase))) {
      return Response.json({ error: { code: "maintenance", message: "AI is temporarily paused." } }, { status: 503, headers });
    }
    if ((await accountAccess(supabase)) !== "active") {
      return Response.json({ error: { code: "access_suspended", message: "AI access is suspended." } }, { status: 403, headers });
    }
    if ((await accountKind(supabase)) === "recruiter") {
      return Response.json({ error: { code: "forbidden", message: "Available for candidate accounts only." } }, { status: 403, headers });
    }

    const raw = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(raw);
    if (!parsed.success) {
      return Response.json({ error: { code: "invalid_request", message: "Please provide a valid job description (at least 20 characters)." } }, { status: 400, headers });
    }

    const career = await loadCareerData(supabase, data.user.id, {
      name: (data.user.user_metadata?.full_name as string) || "",
      email: data.user.email || "",
    });
    const context = JSON.stringify({
      ...careerFacts(career),
      jobTitle: parsed.data.jobTitle,
      company: parsed.data.company,
      jobOffer: parsed.data.jobOffer,
    });
    if (context.length > 60000) {
      return Response.json({ error: { code: "context_too_large", message: "Offer text is too long. Please shorten it slightly." } }, { status: 413, headers });
    }

    const aiReq = { task: "analyze_job" as const, context, language: parsed.data.language };
    const run = () => generateAI(aiReq, { userId: data.user.id, signal: request.signal });
    const inputHash = hashInput(JSON.stringify(aiReq));
    const result = await paidOperation({ userId: data.user.id, request, action: "analyze_job", inputHash, run });
    const report = jobMatchSchema.parse(JSON.parse(result.text));

    let balance: number | null = null;
    if (pointsEnabled()) {
      try {
        const w = await wallet(data.user.id);
        balance = typeof w?.balance === "number" ? w.balance : null;
      } catch {
        balance = null;
      }
    }

    return Response.json({ report, balance }, { status: 200, headers });
  } catch (err) {
    if (err instanceof PointsError) {
      const msg =
        err.code === "points_insufficient"
          ? "Insufficient points. Open My points to check your balance."
          : err.code;
      return Response.json({ error: { code: err.code, message: msg } }, { status: err.status, headers });
    }
    if (err instanceof AIError) {
      if (err.log) console.error("Extension AI error: " + err.log);
      return Response.json({ error: { code: err.code, message: err.message } }, { status: err.status, headers });
    }
    return Response.json({ error: { code: "unavailable", message: "AI analysis could not be completed. Please try again." } }, { status: 503, headers });
  }
}
