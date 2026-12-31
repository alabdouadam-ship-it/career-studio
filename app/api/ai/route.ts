import { createClient } from "@/lib/supabase/server";
import { accountAccess, aiServiceAvailable } from "@/lib/account-access";
import { generateAI } from "@/lib/ai/controller";
import { AIError, requestSchema } from "@/lib/ai/engine";
import { paidOperation, hashInput, pointFailure, PointsError, pointsDb, pointsEnabled } from "@/lib/points/server";
import type { PointAction } from "@/lib/points/catalog";
import {accountKind} from "@/lib/account-kind";

export const runtime = "nodejs";

function json(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const siteUrl = process.env.SITE_URL;
  if (!siteUrl || request.headers.get("origin") !== new URL(siteUrl).origin) {
    return json({ error: { code: "forbidden", message: "Request not allowed." } }, 403);
  }
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return json({ error: { code: "unauthorized", message: "Please sign in again." } }, 401);
    if(!await aiServiceAvailable(supabase))return json({error:{code:"maintenance",message:"AI is temporarily paused. Please try again later."}},503);
    if(await accountAccess(supabase)!=="active")return json({error:{code:"access_suspended",message:"AI access is suspended. Contact support."}},403);
    const reader = request.body?.getReader();
    if (!reader) return json({ error: { code: "invalid_request", message: "A request is required." } }, 400);
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 256000) {
        await reader.cancel();
        return json({ error: { code: "too_large", message: "Please shorten the supplied information." } }, 413);
      }
      chunks.push(value);
    }
    let input: unknown;
    try { input = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
    catch { return json({ error: { code: "invalid_request", message: "Invalid request." } }, 400); }
    if(typeof input==="object"&&input!==null&&"context" in input&&typeof input.context==="string"&&input.context.trim().length>60000)
      return json({error:{code:"context_too_large",message:"The profile and offer exceed 60,000 characters. Shorten the supplied text before trying again."}},413);
    const parsed = requestSchema.safeParse(input);
    if (!parsed.success) return json({ error: { code: "invalid_request", message: "Check the task and supplied information." } }, 400);
    const kind=await accountKind(supabase);
    if(parsed.data.task!=="interview_report"&&parsed.data.task!=="contextualize_transcript"&&parsed.data.task.startsWith("recruiter_")!==(kind==="recruiter"))return json({error:{code:"forbidden",message:"This action is not available for this account type."}},403);
    const run = () => generateAI(parsed.data, {
      userId: data.user.id,
      signal: request.signal,
      client: supabase,
      accountKind: kind,
      accessVerified: true,
    });
    const inputHash = hashInput(JSON.stringify(parsed.data));
    let action = parsed.data.task as PointAction;
    const parent = request.headers.get("x-points-regenerate");
    if (pointsEnabled() && parent) {
      const previous = await pointsDb().from("points_operations").select("action,state,request_hash").eq("id",parent).eq("user_id",data.user.id).maybeSingle();
      if (parsed.data.task !== "structure_experience" || !previous.data || previous.data.state !== "succeeded" || !["structure_experience","regenerate_experience"].includes(previous.data.action) || previous.data.request_hash !== inputHash) throw new PointsError("invalid_regeneration",400);
      action = "regenerate_experience";
    }
    const result = parsed.data.task === "name_application" ? await run() : await paidOperation({ userId: data.user.id, request, action, inputHash, run });
    return json({ data: result, operationId: pointsEnabled() ? request.headers.get("x-points-operation") : undefined });
  } catch (error) {
    if (error instanceof PointsError) return pointFailure(error);
    if(request.signal.aborted)return json({error:{code:"cancelled",message:"Request cancelled."}},499);
    if (error instanceof AIError) {
      // The provider's own reason, for the site owner; the browser gets a short status only.
      if (error.log) console.error("AI request failed: " + error.log);
      return json({ error: { code: error.code, message: error.message, detail: error.detail || undefined } }, error.status);
    }
    return json({ error: { code: "unavailable", message: "AI is temporarily unavailable. Please try again." } }, 503);
  }
}
