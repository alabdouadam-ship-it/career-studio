import "server-only";
import {pointsDb} from "@/lib/points/server";
import {budgetContext} from "./budget-context";
import {AIError} from "./engine";

export async function reserveProviderEstimate(args:{provider:string;model:string;kind:"text"|"audio";inputTokens?:number;outputTokens?:number;seconds?:number}) {
  const context=budgetContext.getStore();
  if(!context)throw new AIError("maintenance","AI usage protection is unavailable.",503);
  const {data,error}=await pointsDb().rpc("ai_budget_attempt",{
    p_user:context.userId,p_operation:context.operationId??null,p_provider:args.provider,p_model:args.model,p_kind:args.kind,
    p_input:args.inputTokens??0,p_output:args.outputTokens??0,p_seconds:args.seconds??0,
  });
  if(error||!data)throw new AIError("maintenance","AI usage protection is unavailable.",503);
  if(!data.allowed)throw new AIError("maintenance","AI is temporarily paused. Your input is kept. Please try again later.",503);
}
