import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { authorizePoints } from "../lib/points/client.ts";
import { effectiveActionPrice, formatPointCostBadge, packFreeVoiceMinutes } from "../lib/points/catalog.ts";

function browser(t: TestContext) {
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis,"window");
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis,"sessionStorage");
  const stored = new Map<string,string>();
  const state = { enabled:true, balance:100, price:10, transcribePrice:5, remainingVoiceSeconds:0, userId:"user-a", accept:true, prompts:0, changed:0 };
  Object.defineProperty(globalThis,"window",{configurable:true,value:{confirm:()=>{state.prompts++;return state.accept;},dispatchEvent:()=>{state.changed++;}}});
  Object.defineProperty(globalThis,"sessionStorage",{configurable:true,value:{getItem:(key:string)=>stored.get(key)??null,setItem:(key:string,value:string)=>stored.set(key,value),removeItem:(key:string)=>stored.delete(key)}});
  t.mock.method(globalThis,"fetch",async (url:string)=>Response.json(url.endsWith("/status")?{enabled:state.enabled}:{userId:state.userId,balance:state.balance,voiceFree:{welcomeSeconds:1800,purchasedSeconds:0,totalSeconds:1800,usedSeconds:1800-state.remainingVoiceSeconds,remainingSeconds:state.remainingVoiceSeconds},prices:{rewrite_cv:state.price,transcribe:state.transcribePrice}}));
  t.after(()=>{
    if(oldWindow)Object.defineProperty(globalThis,"window",oldWindow);else Reflect.deleteProperty(globalThis,"window");
    if(oldStorage)Object.defineProperty(globalThis,"sessionStorage",oldStorage);else Reflect.deleteProperty(globalThis,"sessionStorage");
  });
  return state;
}

test("points: rollout disabled never asks for a debit",async t=>{
  const state=browser(t);state.enabled=false;
  const result=await authorizePoints("rewrite_cv","disabled","fr");
  assert.deepEqual(result.headers,{});assert.equal(state.prompts,0);
});
test("points: insufficient funds block the operation without a popup",async t=>{
  const state=browser(t);state.balance=9;
  await assert.rejects(authorizePoints("rewrite_cv","insufficient","fr"),/insuffisant/);
  assert.equal(state.prompts,0);
  state.balance=100;state.accept=false;
  const allowed=await authorizePoints("rewrite_cv","no-popup","en");
  assert.equal(allowed.headers["X-Points-Price"],"10");
  assert.equal(state.prompts,0);allowed.complete();
});
test("points: ambiguous request reuses the operation, successful new generation gets a new identifier",async t=>{
  const state=browser(t);
  const first=await authorizePoints("rewrite_cv","retry","fr");
  const retry=await authorizePoints("rewrite_cv","retry","fr");
  assert.equal(first.headers["X-Points-Operation"],retry.headers["X-Points-Operation"]);
  assert.equal(state.prompts,0);
  retry.complete();
  assert.equal(state.changed,1);
  const fresh=await authorizePoints("rewrite_cv","retry","fr");
  assert.notEqual(fresh.headers["X-Points-Operation"],first.headers["X-Points-Operation"]);
  assert.equal(state.prompts,0);fresh.complete();
});
test("points: account switch cannot reuse another account's pending identifier",async t=>{
  const state=browser(t);
  const first=await authorizePoints("rewrite_cv","same-input","fr");
  state.userId="user-b";
  const second=await authorizePoints("rewrite_cv","same-input","fr");
  assert.notEqual(first.headers["X-Points-Operation"],second.headers["X-Points-Operation"]);
  assert.equal(state.prompts,0);first.complete();second.complete();
});
test("points: a pending retry keeps its accepted price",async t=>{
  const state=browser(t);
  const first=await authorizePoints("rewrite_cv","price-snapshot","fr");
  state.price=30;
  const retry=await authorizePoints("rewrite_cv","price-snapshot","fr");
  assert.equal(retry.headers["X-Points-Price"],"10");
  assert.equal(state.prompts,0);first.complete();
});

test("points: an unavailable price blocks authorization without a confirmation popup",async t=>{
 const state=browser(t);
 t.mock.method(globalThis,"fetch",async (url:string)=>url.endsWith("/status")?Response.json({enabled:true}):new Response(null,{status:503}));
 await assert.rejects(authorizePoints("rewrite_cv","missing-wallet","fr"),/indisponible/);
 assert.equal(state.prompts,0);
});
test("points: a missing or negative price cannot authorize a paid request",async t=>{
 const state=browser(t);state.price=-1;
 await assert.rejects(authorizePoints("rewrite_cv","negative-price","fr"),/indisponible/);
 state.price=NaN;
 await assert.rejects(authorizePoints("rewrite_cv","missing-price","fr"),/indisponible/);
});
test("points: free voice minutes authorize transcribe at 0 points even when balance is 0",async t=>{
 const state=browser(t);state.balance=0;state.remainingVoiceSeconds=600;
 const freeAuth=await authorizePoints("transcribe","voice-free","fr");
 assert.equal(freeAuth.headers["X-Points-Price"],"0");
 freeAuth.complete();
 state.remainingVoiceSeconds=0;
 await assert.rejects(authorizePoints("transcribe","voice-paid-empty","fr"),/insuffisant/);
 state.balance=5;
 const paidAuth=await authorizePoints("transcribe","voice-paid-ok","en");
 assert.equal(paidAuth.headers["X-Points-Price"],"5");
 paidAuth.complete();
});
test("points: pack free voice minutes and effective price helpers",()=>{
 assert.equal(packFreeVoiceMinutes(200),100);
 assert.equal(packFreeVoiceMinutes(500),250);
 assert.equal(packFreeVoiceMinutes(1100),300);
 assert.equal(packFreeVoiceMinutes(1),0);
 const prices={interview_report:10,recruiter_draft_job:10,recruiter_match_cv:10,analyze_job:10,rewrite_cv:10,generate_letter:10,extract_profile:10,prepare_interview:10,structure_experience:5,regenerate_experience:3,review_experience:3,contextualize_transcript:2,transcribe:5};
 assert.equal(effectiveActionPrice("transcribe",{prices,voiceFree:{welcomeSeconds:1800,purchasedSeconds:0,totalSeconds:1800,usedSeconds:0,remainingSeconds:1800}}),0);
 assert.equal(effectiveActionPrice("transcribe",{prices,voiceFree:{welcomeSeconds:1800,purchasedSeconds:0,totalSeconds:1800,usedSeconds:1800,remainingSeconds:0}}),5);
 assert.equal(effectiveActionPrice("rewrite_cv",{prices,voiceFree:{welcomeSeconds:1800,purchasedSeconds:0,totalSeconds:1800,usedSeconds:0,remainingSeconds:1800}}),10);
});

test("points: formatPointCostBadge distinguishes free welcome lots, purchased lots, and insufficient balance",()=>{
 const welcomeLots=[{id:"l1",source:"welcome",original:80,remaining:80,expires_at:"2027-03-01T00:00:00Z"}];
 const mixedLots=[...welcomeLots,{id:"l2",source:"purchase:decouverte",original:200,remaining:200,expires_at:"2027-12-31T00:00:00Z"}];

 const freeFr=formatPointCostBadge({total:10,balance:80,lots:welcomeLots,locale:"fr"});
 assert.equal(freeFr.label,"10 pts · offerts");
 assert.equal(freeFr.tone,"free");
 assert.match(freeFr.title,/70 points/);

 const freeEn=formatPointCostBadge({total:10,balance:80,lots:welcomeLots,locale:"en"});
 assert.equal(freeEn.label,"10 pts · free credits");
 assert.equal(freeEn.tone,"free");

 const paidFr=formatPointCostBadge({total:10,balance:280,lots:mixedLots,locale:"fr"});
 assert.equal(paidFr.label,"10 pts · solde 270 après");
 assert.equal(paidFr.tone,"normal");

 const paidEn=formatPointCostBadge({total:20,balance:280,lots:mixedLots,locale:"en"});
 assert.equal(paidEn.label,"20 pts · 260 left after");
 assert.equal(paidEn.tone,"normal");

 const lowFr=formatPointCostBadge({total:20,balance:10,lots:welcomeLots,locale:"fr"});
 assert.equal(lowFr.label,"20 pts · solde insuffisant");
 assert.equal(lowFr.tone,"insufficient");

 const zero=formatPointCostBadge({total:0,balance:0,lots:[],locale:"fr"});
 assert.equal(zero.label,"Gratuit");
 assert.equal(zero.tone,"free");
});
