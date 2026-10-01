import "server-only";
import { resolveConfig, runAI, AIError, type AIRequest } from "./engine";
import { createClient } from "@/lib/supabase/server";

export async function generateAI(request: AIRequest, context: { userId: string; signal?: AbortSignal }) {
  if (!context.userId) throw new Error("Authentication required");
  const config=resolveConfig(process.env,request.task);
  const client=await createClient();
  return runAI(request,config,fetch,undefined,{
    signal:context.signal,
    beforeAttempt:async()=>{
      const {error}=await client.rpc("reserve_ai_attempt",{output_tokens:config.maxTokens});
      if(error)throw new AIError(error.code==="CS429"?"user_budget":"budget_unavailable",
        error.code==="CS429"?"Your AI allowance for the last 24 hours is used up. Please try again later.":"AI usage protection is unavailable. Check the database migration.",error.code==="CS429"?429:503);
    },
  });
}
