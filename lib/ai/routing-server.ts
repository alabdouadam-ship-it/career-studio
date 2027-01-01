import "server-only";
import { reserveProviderEstimate } from "./budget-server";
import { pointsDb } from "@/lib/points/server";
import { routingSchema, candidates, targetOutputLimit, type RoutingConfig, type Target } from "./routing-config";
import { balance, RoutingError } from "./balancer";
import { AIError, resolveConfig, runOnce, buildPrompt, type AIRequest } from "./engine";
import { resolveTranscriptionConfig, transcribeOnce, TranscriptionError, type TranscriptionConfig } from "@/lib/voice/transcription";

export const routingEnabled=()=>process.env.AI_ROUTING_ENABLED==="true";
export async function loadRouting():Promise<RoutingConfig>{
  const {data,error}=await pointsDb().from("ai_routing_config").select("config").eq("id",true).single();
  if(error)throw new AIError("routing_unavailable","AI routing is temporarily unavailable. Please try again.",503);
  const parsed=routingSchema.safeParse(data.config);
  if(!parsed.success)throw new AIError("routing_unavailable","AI routing is temporarily unavailable. Please try again.",503);
  return parsed.data;
}
const keyNames={gemini:"GEMINI_API_KEY",openai:"OPENAI_API_KEY",anthropic:"ANTHROPIC_API_KEY",openrouter:"OPENROUTER_API_KEY",mistral:"MISTRAL_API_KEY",compatible:"AI_COMPATIBLE_API_KEY"};
function targetEnv(config:RoutingConfig,keyId:string,target:Target){
  const key=config.keys.find(k=>k.id===keyId)!;
  return {...process.env,AI_PROVIDER:target.provider,AI_MODEL:target.model,AI_TIMEOUT_MS:String(target.timeoutMs),AI_FALLBACK_MODEL:"",[keyNames[target.provider]]:process.env[key.secretEnv],AI_COMPATIBLE_BASE_URL:target.baseUrl,MISTRAL_BASE_URL:target.provider==="mistral"?target.baseUrl:process.env.MISTRAL_BASE_URL};
}
function databaseRouting(){
  const db=pointsDb();
  return {
    claim:async(options:ReturnType<typeof candidates>,groups:RoutingConfig["groups"])=>{
      const {data,error}=await db.rpc("ai_route_claim",{p_candidates:options,p_groups:groups});
      if(error)throw new AIError("routing_unavailable","AI routing is temporarily unavailable. Please try again.",503);
      return data as {lease:string;candidate:string}|null;
    },
    finish:async(id:string,outcome:string,elapsed:number,scopes:string[],seconds:number)=>{
      const {error}=await db.rpc("ai_route_finish",{p_id:id,p_outcome:outcome,p_elapsed:elapsed,p_scopes:scopes,p_seconds:seconds});
      // A successful result must not be discarded for a telemetry write failure.
      // The lease still expires; its rate reservation remains counted.
      if(error)console.error("AI routing completion could not be recorded",error.code);
    },
  };
}
export async function routedText(request:AIRequest,beforeAttempt:(tokens:number)=>Promise<void>,signal?:AbortSignal){
  try{
    const pool=await loadRouting();
    const prompt=buildPrompt(request);
    // Conservative reservation, including output ceiling; actual billing stays
    // with the provider. Byte count intentionally overestimates text tokens.
    const inputTokens=Buffer.byteLength(prompt.system+prompt.user,"utf8");
    const options=candidates(pool,process.env,"text",request.task,inputTokens).map(candidate=>{
      const target=pool.targets.find(t=>t.id===candidate.targetId)!;
      const resolved=resolveConfig(targetEnv(pool,candidate.keyId,target),request.task);
      return {...candidate,tokens:candidate.tokens+targetOutputLimit(resolved.maxTokens,target)};
    });
    return await balance(pool,options,{...databaseRouting(),signal,run:async(candidate,target,transport,active)=>{
      const config=resolveConfig(targetEnv(pool,candidate.keyId,target),request.task);
      config.maxTokens=targetOutputLimit(config.maxTokens,target);
      await beforeAttempt(config.maxTokens);
      active.throwIfAborted();
      await reserveProviderEstimate({provider:target.provider==="compatible"?new URL(target.baseUrl!).origin:target.provider,model:target.model,kind:"text",inputTokens,outputTokens:config.maxTokens});
      return runOnce(request,config,transport,active);
    }});
  }catch(error){
    if(error instanceof RoutingError)throw new AIError("routing_busy",error.message,503);
    throw error;
  }
}
// Upload size/duration limits stay global; the pool selects the actual model.
export function pooledVoiceLimits():TranscriptionConfig{
  return resolveTranscriptionConfig({...process.env,TRANSCRIPTION_PROVIDER:"gemini",TRANSCRIPTION_MODEL:"pool",GEMINI_API_KEY:"pool-internal-placeholder"})!;
}
export async function routedAudio(input:{audio:Uint8Array;type:string},seconds:number,signal?:AbortSignal){
  try{
    const pool=await loadRouting();
    const options=candidates(pool,process.env,"audio","transcribe",Math.ceil(seconds*32)+16000);
    return await balance(pool,options,{...databaseRouting(),signal,run:async(candidate,target,transport,active)=>{
      const key=pool.keys.find(k=>k.id===candidate.keyId)!;
      const config:TranscriptionConfig={...pooledVoiceLimits(),provider:target.provider as TranscriptionConfig["provider"],apiKey:process.env[key.secretEnv]!,model:target.model,timeoutMs:target.timeoutMs,baseUrl:target.baseUrl,label:target.label??target.provider,fallbackModels:[]};
      active.throwIfAborted();
      await reserveProviderEstimate({provider:target.provider==="compatible"?new URL(target.baseUrl!).origin:target.provider,model:target.model,kind:"audio",seconds});
      const result=await transcribeOnce(input,config,target.model,transport,active);
      return {...result,model:target.model};
    }});
  }catch(error){
    if(error instanceof RoutingError)throw new TranscriptionError("routing_busy",error.message,503);
    if(error instanceof AIError)throw new TranscriptionError(error.code,error.message,error.status);
    throw error;
  }
}
export async function routingVoiceDescription(){
  const pool=await loadRouting();
  const available=candidates(pool,process.env,"audio","transcribe",0);
  const labels=[...new Set(available.map(c=>{const t=pool.targets.find(t=>t.id===c.targetId)!;return t.label??({gemini:"Google (Gemini API)",openai:"OpenAI"} as Record<string,string>)[t.provider]??t.provider;}))];
  const limits=pooledVoiceLimits();
  return {enabled:available.length>0,provider:labels.join(" / "),maxSeconds:limits.maxSeconds,maxBytes:limits.maxBytes};
}
