import test from "node:test";
import assert from "node:assert/strict";
import { routingSchema,routingExample,candidates,retrySeconds,routingReadiness,targetOutputLimit } from "../lib/ai/routing-config.ts";
import { balance,RoutingError } from "../lib/ai/balancer.ts";
const env={AI_KEY_GEMINI_A:"fake-a",AI_KEY_GEMINI_B:"fake-b",AI_KEY_OPENAI_A:"fake-c"};
const config=()=>routingSchema.parse(structuredClone(routingExample));
test("routing readiness distinguishes missing coverage, sibling keys and independent alternatives",()=>{
  const c=config();
  assert.equal(routingReadiness(c,{}).every(r=>r.status==="missing"),true);
  const one=routingReadiness(c,{AI_KEY_GEMINI_A:"secret",AI_KEY_GEMINI_B:"secret2"});
  assert.equal(one.every(r=>r.status==="configured"),true);
  assert.ok(!JSON.stringify(one).includes("secret"));
  assert.equal(routingReadiness(c,env).every(r=>r.status==="configured_with_alternative"),true);
  c.attempts=1;
  assert.equal(routingReadiness(c,env).every(r=>r.status==="configured"),true);
  c.targets.forEach(t=>t.tasks=["review_experience"]);
  assert.equal(routingReadiness(c,env).find(r=>r.task==="rewrite_cv")?.status,"missing");
});
test("target output ceiling preserves legacy defaults and never raises the task allowance",()=>{
  const c=config();const target=c.targets[0];
  assert.equal(targetOutputLimit(8192,target),8192);
  target.maxOutputTokens=4096;
  assert.equal(targetOutputLimit(8192,target),4096);
  assert.equal(targetOutputLimit(512,target),512);
  target.maxOutputTokens=0;
  assert.equal(routingSchema.safeParse(c).success,false);
});
test("routing: two keys of one project retain the same quota group",()=>{
  const options=candidates(config(),env,"text","rewrite_cv",12000);
  assert.equal(options.length,3);assert.deepEqual(options[0].groupIds,options[1].groupIds);
  assert.notEqual(options[0].keyId,options[1].keyId);
});
test("routing: missing and disabled keys are excluded without revealing secret values",()=>{
  const c=config();c.keys[1].enabled=false;
  const options=candidates(c,{AI_KEY_GEMINI_A:"do-not-expose"},"text","rewrite_cv",2);
  assert.equal(options.length,1);assert.ok(!JSON.stringify(options).includes("do-not-expose"));
});
test("routing: invalid group, unsafe secret references and incompatible audio fail validation",()=>{
  const missing=config();missing.keys[0].groups=["missing"];assert.equal(routingSchema.safeParse(missing).success,false);
  const secret=config();secret.keys[0].secretEnv="SUPABASE_SERVICE_ROLE_KEY";assert.equal(routingSchema.safeParse(secret).success,false);
  const audio=config();audio.targets[0].kind="audio";audio.targets[0].provider="anthropic";assert.equal(routingSchema.safeParse(audio).success,false);
});
test("routing: task-specific routes do not receive unrelated tasks",()=>{
  const c=config();c.targets.forEach(t=>t.tasks=["review_experience"]);
  assert.equal(candidates(c,env,"text","rewrite_cv",100).length,0);
  assert.equal(candidates(c,env,"text","review_experience",100).length,3);
});
test("routing: Retry-After handles seconds, dates and malformed values",()=>{
  assert.equal(retrySeconds("12"),12);assert.equal(retrySeconds(null),60);assert.equal(retrySeconds("garbage"),60);
  assert.equal(retrySeconds("Fri, 02 Oct 2026 12:00:20 GMT",Date.parse("2026-10-02T12:00:00Z")),20);
  assert.equal(retrySeconds("9999999"),86400);
});
test("routing: a shared quota refusal switches provider, not the sibling key",async()=>{
  const c=config();const blocked=new Set<string>();const used:string[]=[];const results:string[]=[];
  const result=await balance(c,candidates(c,env,"text","rewrite_cv",100),{
    claim:async options=>{const next=options.find(o=>!o.groupIds.some(g=>blocked.has(`group:${g}`)));return next?{lease:next.id,candidate:next.id}:null;},
    finish:async(_id,outcome,_elapsed,scopes,seconds)=>{results.push(outcome);scopes.forEach(s=>blocked.add(s));if(outcome!=="success")assert.equal(seconds,35);},
    transport:async()=>new Response("",{status:429,headers:{"retry-after":"35"}}),
    run:async(candidate,_target,transport)=>{used.push(candidate.keyId);if(candidate.provider==="gemini"){await transport("https://example.test");throw Object.assign(new Error(),{code:"busy"});}return "done";},
  });
  assert.equal(result,"done");assert.deepEqual(used,["gemini-a","openai-a"]);assert.deepEqual(results,["busy","success"]);
});
test("routing: a refused credential allows a healthy sibling credential",async()=>{
  const c=config();const blocked=new Set<string>();let calls=0;
  await balance(c,candidates(c,env,"text","rewrite_cv",100),{
    claim:async options=>{const next=options.find(o=>!blocked.has(`key:${o.keyId}`));return next?{lease:next.id,candidate:next.id}:null;},
    finish:async(_id,_outcome,_elapsed,scopes)=>{scopes.forEach(s=>blocked.add(s));},
    transport:async()=>new Response("",{status:401}),
    run:async(candidate,_target,transport)=>{calls++;if(calls===1){await transport("https://example.test");throw Object.assign(new Error(),{code:"provider_access"});}assert.equal(candidate.keyId,"gemini-b");return "done";},
  });assert.equal(calls,2);assert.ok(blocked.has("key:gemini-a"));
});
test("routing: no capacity returns promptly and makes no provider request",async()=>{
  let calls=0;
  await assert.rejects(balance(config(),candidates(config(),env,"text","rewrite_cv",100),{claim:async()=>null,finish:async()=>{},run:async()=>{calls++;}}),RoutingError);
  assert.equal(calls,0);
});
test("routing: user budget rejection releases the slot without fallback",async()=>{
  let finished=0;let calls=0;
  await assert.rejects(balance(config(),candidates(config(),env,"text","rewrite_cv",100),{
    claim:async options=>({lease:"lease",candidate:options[0].id}),finish:async()=>{finished++;},
    run:async()=>{calls++;throw Object.assign(new Error("budget"),{code:"user_budget"});},
  }),/budget/);assert.equal(calls,1);assert.equal(finished,1);
});
test("routing: attempt ceiling and cancellation stop further provider calls",async()=>{
  const c=config();c.attempts=1;let calls=0;
  const options=candidates(c,env,"text","rewrite_cv",100);
  await assert.rejects(balance(c,options,{claim:async o=>({lease:"lease",candidate:o[0].id}),finish:async()=>{},run:async()=>{calls++;throw Object.assign(new Error(),{code:"timeout"});}}),RoutingError);
  assert.equal(calls,1);
  const abort=new AbortController();abort.abort();
  await assert.rejects(balance(c,options,{signal:abort.signal,claim:async()=>{throw new Error("must not claim");},finish:async()=>{},run:async()=>{calls++;}}));
  assert.equal(calls,1);
});
