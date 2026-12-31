import type { Candidate, RoutingConfig, Target } from "./routing-config.ts";
import { retrySeconds } from "./routing-config.ts";
export class RoutingError extends Error {
  constructor() { super("AI is temporarily busy. Please try again in a moment. Your input is kept."); }
}
type Dependencies<T> = {
  claim:(candidates:Candidate[],groups:RoutingConfig["groups"])=>Promise<{lease:string;candidate:string}|null>;
  finish:(id:string,outcome:string,elapsed:number,scopes:string[],seconds:number)=>Promise<void>;
  run:(candidate:Candidate,target:Target,transport:typeof fetch,signal:AbortSignal)=>Promise<T>;
  transport?:typeof fetch; signal?:AbortSignal;
};
/** No in-process counters, no nested retry loop and no parallel duplicate call. */
export async function balance<T>(config:RoutingConfig,options:Candidate[],deps:Dependencies<T>):Promise<T>{
  const started=Date.now();
  const deadline=AbortSignal.timeout(config.deadlineMs);
  const signal=deps.signal?AbortSignal.any([deadline,deps.signal]):deadline;
  const attempted=new Set<string>();
  for(let attempt=0;attempt<config.attempts;attempt++){
    deps.signal?.throwIfAborted();
    if(signal.aborted)break;
    const remaining=options.filter(c=>!attempted.has(c.id));
    if(!remaining.length)break;
    const claim=await deps.claim(remaining,config.groups);
    if(!claim)break;
    const candidate=remaining.find(c=>c.id===claim.candidate);
    if(!candidate)throw new RoutingError();
    attempted.add(candidate.id);
    const target=config.targets.find(t=>t.id===candidate.targetId)!;
    let http=0;let retryAfter:string|null=null;
    const transport:typeof fetch=async(input,init)=>{
      const response=await (deps.transport??fetch)(input,init);
      http=response.status;retryAfter=response.headers.get("retry-after");return response;
    };
    const callStart=Date.now();let outcome="success";let scopes:string[]=[];let seconds=0;
    try{
      signal.throwIfAborted();
      return await deps.run(candidate,target,transport,signal);
    }catch(error){
      const code=error&&typeof error==="object"&&"code" in error?String(error.code):"unknown";
      const detail=error&&typeof error==="object"&&"detail" in error?String(error.detail):"";
      outcome=deps.signal?.aborted?"cancelled":code;
      if(deps.signal?.aborted)throw error;
      if(http===401||http===403){scopes=[`key:${candidate.keyId}`];seconds=86400;}
      else if(http===429){scopes=candidate.groupIds.map(id=>`group:${id}`);seconds=/daily quota|insufficient_quota|billing_hard_limit/i.test(detail)?86400:retrySeconds(retryAfter);}
      else if(http>=500||["provider_unreachable","timeout"].includes(code)){scopes=[`provider:${candidate.provider}`];seconds=retryAfter?retrySeconds(retryAfter):10;}
      else if(http===404||code==="model_unavailable"){scopes=[`target:${candidate.targetId}`];seconds=300;}
      else if(code==="invalid_response"){scopes=[`target:${candidate.targetId}`];seconds=15;}
      else if(signal.aborted)break;
      else throw error; // Bad input, user budget and permission errors are not retried.
    }finally{
      await deps.finish(claim.lease,outcome,Date.now()-callStart,scopes,seconds);
    }
    if(Date.now()-started>=config.deadlineMs)break;
  }
  throw new RoutingError();
}
