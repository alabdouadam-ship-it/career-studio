import "server-only";
import {allowanceMessage} from "./allowance-message";
import { resolveConfig, resolveFallbackConfig, shouldFallbackToAlternateProvider, runAI, buildPrompt, AIError, type AIRequest, type AIConfig } from "./engine";
import {
  contextTooLargeMessage,
  maxContextCharsForTask,
  nameApplicationLimitMessage,
} from "./free-abuse-guards";
import { checkAndRecordNameApplicationQuota } from "./free-abuse-guards-server";
import { applyActiveGeminiKey, getRuntimeAiEnv, handleGeminiKeyFailover } from "./key-failover";
import { budgetContext } from "./budget-context";
import { reserveProviderEstimate } from "./budget-server";
import {accountKind} from "@/lib/account-kind";
import { createClient } from "@/lib/supabase/server";
import { accountAccess, aiServiceAvailable } from "@/lib/account-access";
import { routedText, routingEnabled } from "./routing-server";
import { recordAiTelemetry } from "../telemetry";
import { getRuntimeSecret } from "@/lib/runtime-secrets";
import { safeLogError } from "@/lib/safe-log";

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
  if (request.context.trim().length > maxContextCharsForTask(request.task)) {
    throw new AIError("context_too_large", contextTooLargeMessage(request.task, request.language), 413);
  }
  if (request.task === "name_application") {
    const allowed = await checkAndRecordNameApplicationQuota(context.userId);
    if (!allowed) {
      throw new AIError("user_budget", nameApplicationLimitMessage(request.language), 429);
    }
  }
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
  const runtimeEnv = { ...(await getRuntimeAiEnv()) };
  if (runtimeEnv.AI_PROVIDER?.trim() === "mistral" || runtimeEnv.AI_FALLBACK_PROVIDER?.trim() === "mistral") {
    const mistralKey = await getRuntimeSecret("MISTRAL_API_KEY");
    if (mistralKey) runtimeEnv.MISTRAL_API_KEY = mistralKey;
  }
  if (runtimeEnv.AI_PROVIDER?.trim() === "gemini" || runtimeEnv.AI_FALLBACK_PROVIDER?.trim() === "gemini") {
    const [geminiKey, geminiFallbackKey] = await Promise.all([
      getRuntimeSecret("GEMINI_API_KEY"),
      getRuntimeSecret("GEMINI_API_KEY_FALLBACK"),
    ]);
    if (geminiKey) runtimeEnv.GEMINI_API_KEY = geminiKey;
    if (geminiFallbackKey) runtimeEnv.GEMINI_API_KEY_FALLBACK = geminiFallbackKey;
  }
  const config = await applyActiveGeminiKey(resolveConfig(runtimeEnv, request.task));
  const prompt = buildPrompt(request);
  const executeWithConfig = async (activeConfig: AIConfig) => {
    let usageInfo: { provider: string; model: string; usage?: { inputTokens: number; outputTokens: number } } | undefined;
    const result = await runAI(request, activeConfig, fetch, undefined, {
      signal: context.signal,
      beforeAttempt: async (model) => {
        await beforeAttempt(activeConfig.maxTokens);
        await reserveProviderEstimate({
          provider: activeConfig.provider === "compatible" ? new URL(activeConfig.baseUrl!).origin : activeConfig.provider,
          model,
          kind: "text",
          inputTokens: Buffer.byteLength(prompt.system + prompt.user, "utf8"),
          outputTokens: activeConfig.maxTokens,
        });
      },
      onUsage: (info) => { usageInfo = info; },
      onKeyFailover: (info) => handleGeminiKeyFailover({ service: "text", ...info }),
    });
    return { result, usageInfo };
  };

  try {
    const { result, usageInfo } = await executeWithConfig(config);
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
    if (!context.signal?.aborted && err instanceof AIError && shouldFallbackToAlternateProvider(err.code)) {
      const rawFallback = resolveFallbackConfig(runtimeEnv, request.task);
      if (rawFallback) {
        const fallbackConfig = await applyActiveGeminiKey(rawFallback);
        safeLogError("AI_PROVIDER_FALLBACK", {
          task: request.task,
          fromProvider: config.provider,
          fromModel: config.model,
          toProvider: fallbackConfig.provider,
          toModel: fallbackConfig.model,
          code: err.code,
          detail: err.detail,
        });
        try {
          const { result, usageInfo } = await executeWithConfig(fallbackConfig);
          void recordAiTelemetry({
            userId: context.userId,
            task: request.task,
            provider: usageInfo?.provider ?? fallbackConfig.provider,
            model: usageInfo?.model ?? fallbackConfig.model,
            inputTokens: usageInfo?.usage?.inputTokens ?? 0,
            outputTokens: usageInfo?.usage?.outputTokens ?? 0,
            latencyMs: Date.now() - startedAt,
            status: "ok",
          });
          return result;
        } catch (fallbackErr) {
          void recordAiTelemetry({
            userId: context.userId,
            task: request.task,
            provider: fallbackConfig.provider,
            model: fallbackConfig.model,
            latencyMs: Date.now() - startedAt,
            status: "error",
            errorCode: fallbackErr instanceof AIError ? fallbackErr.code : "unknown",
          });
          throw fallbackErr;
        }
      }
    }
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
