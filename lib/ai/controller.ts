import "server-only";
import {allowanceMessage} from "./allowance-message";
import { resolveConfig, runAI, buildPrompt, AIError, type AIRequest } from "./engine";
import { applyActiveGeminiKey, getRuntimeAiEnv, handleGeminiKeyFailover } from "./key-failover";
import { budgetContext } from "./budget-context";
import { reserveProviderEstimate } from "./budget-server";
import {accountKind} from "@/lib/account-kind";
import { createClient } from "@/lib/supabase/server";
import { accountAccess, aiServiceAvailable } from "@/lib/account-access";
import { routedText, routingEnabled } from "./routing-server";
import { recordAiTelemetry } from "../telemetry";

export type GenerateAIContext = {
  userId: string;
  signal?: AbortSignal;
  /** Pre-created authenticated Supabase client from the route handler. */
  client?: Awaited<ReturnType<typeof createClient>>;
  /** Pre-verified account kind from the route handler. */
  accountKind?: Awaited<ReturnType<typeof accountKind>>;
  /** True when aiServiceAvailable and accountAccess were already verified for this request. */
  accessVerified?: boolean;
};

export async function generateAI(request: AIRequest, context: GenerateAIContext) {
  return budgetContext.run(budgetContext.getStore()??{userId:context.userId},()=>generateWithBudget(request,context));
}
async function generateWithBudget(request: AIRequest, context: GenerateAIContext) {
  if (!context.userId) throw new Error("Authentication required");
  const client = context.client ?? (await createClient());
  const kind = context.accountKind ?? (await accountKind(client));
  if(request.task!=="interview_report"&&request.task!=="contextualize_transcript"&&request.task.startsWith("recruiter_")!==(kind==="recruiter"))throw new AIError("forbidden","This action is not available for this account type.",403);
  let firstAttempt = true;
  const beforeAttempt=async(tokens:number)=>{
    if (!(firstAttempt && context.accessVerified)) {
      if(!await aiServiceAvailable(client))throw new AIError("maintenance","AI is temporarily paused. Please try again later.",503);
      if(await accountAccess(client)!=="active")throw new AIError("access_suspended","AI access is suspended. Contact support.",403);
    }
    firstAttempt = false;
    const {error}=await client.rpc("reserve_ai_attempt",{output_tokens:tokens});
    if(error)throw new AIError(error.code==="CS429"?"user_budget":"budget_unavailable",
      error.code==="CS429"?allowanceMessage(error.details,request.language):"AI usage protection is unavailable. Check the database migration.",error.code==="CS429"?429:503);
  };
  const startedAt = Date.now();
  if(routingEnabled()) {
    try {
      const result = await routedText(request,beforeAttempt,context.signal);
      void recordAiTelemetry({
        userId: context.userId,
        task: request.task,
        provider: "routed",
        model: "routed",
        latencyMs: Date.now() - startedAt,
        status: "ok",
      });
      return result;
    } catch (err) {
      void recordAiTelemetry({
        userId: context.userId,
        task: request.task,
        provider: "routed",
        model: "routed",
        latencyMs: Date.now() - startedAt,
        status: "error",
        errorCode: err instanceof AIError ? err.code : "unknown",
      });
      throw err;
    }
  }
  const runtimeEnv=await getRuntimeAiEnv();
  const config=await applyActiveGeminiKey(resolveConfig(runtimeEnv,request.task));
  const prompt=buildPrompt(request);
  let usageInfo: { provider: string; model: string; usage?: { inputTokens: number; outputTokens: number } } | undefined;
  try {
    const result = await runAI(request,config,fetch,undefined,{
      signal:context.signal,
      beforeAttempt:async(model)=>{
        await beforeAttempt(config.maxTokens);
        await reserveProviderEstimate({provider:config.provider==="compatible"?new URL(config.baseUrl!).origin:config.provider,model,kind:"text",inputTokens:Buffer.byteLength(prompt.system+prompt.user,"utf8"),outputTokens:config.maxTokens});
      },
      onUsage:(info)=>{ usageInfo = info; },
      onKeyFailover:(info)=>handleGeminiKeyFailover({service:"text",...info}),
    });
    void recordAiTelemetry({
      userId: context.userId,
      task: request.task,
      provider: usageInfo?.provider ?? config.provider,
      model: usageInfo?.model ?? config.model,
      inputTokens: usageInfo?.usage?.inputTokens ?? 0,
      outputTokens: usageInfo?.usage?.outputTokens ?? 0,
      latencyMs: Date.now() - startedAt,
      status: "ok",
    });
    return result;
  } catch (err) {
    void recordAiTelemetry({
      userId: context.userId,
      task: request.task,
      provider: config.provider,
      model: config.model,
      latencyMs: Date.now() - startedAt,
      status: "error",
      errorCode: err instanceof AIError ? err.code : "unknown",
    });
    throw err;
  }
}
