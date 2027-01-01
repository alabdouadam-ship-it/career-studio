import test from "node:test";
import assert from "node:assert/strict";
import {budgetSettingsSchema,defaultBudgetSettings} from "../lib/ai/budget-config.ts";
import {budgetContext} from "../lib/ai/budget-context.ts";
import {AIError,runAI} from "../lib/ai/engine.ts";
import {transcribeAudio,type TranscriptionConfig} from "../lib/voice/transcription.ts";

test("financial controls default to manual and reject invalid or ambiguous rates",()=>{
  assert.equal(budgetSettingsSchema.parse(defaultBudgetSettings).mode,"manual");
  assert.equal(budgetSettingsSchema.safeParse({...defaultBudgetSettings,alertUsd:201}).success,false);
  const rate={provider:"test",model:"m",kind:"text",inputUsdPerMillion:1,outputUsdPerMillion:2,audioUsdPerMinute:0};
  assert.equal(budgetSettingsSchema.safeParse({...defaultBudgetSettings,rates:[rate,rate]}).success,false);
  assert.equal(budgetSettingsSchema.safeParse({...defaultBudgetSettings,rates:[{...rate,inputUsdPerMillion:-1}]}).success,false);
});
test("simultaneous account requests retain independent trusted funding contexts",async()=>{
  await Promise.all(["first","second"].map(userId=>budgetContext.run({userId,operationId:userId+"-operation"},async()=>{
    await new Promise(resolve=>setTimeout(resolve,userId==="first"?5:1));
    assert.deepEqual(budgetContext.getStore(),{userId,operationId:userId+"-operation"});
  })));
  assert.equal(budgetContext.getStore(),undefined);
});
test("text retries report the actual fallback model to financial admission",async()=>{
  const models:string[]=[];let requests=0;
  await runAI({task:"generate_letter",context:"Factual experience"},{provider:"gemini",model:"first",fallbackModels:["second"],apiKey:"fake",maxTokens:256,timeoutMs:1000},async()=>{
    requests++;return requests===1?Response.json({}, {status:404}):Response.json({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify({letterText:"Letter",confirmations:[]})}]}}]});
  },async()=>{},{beforeAttempt:async model=>{models.push(model);}});
  assert.deepEqual(models,["first","second"]);
});
test("voice financial admission runs for every retry and stops before sending if suspended",async()=>{
  const config:TranscriptionConfig={provider:"openai",model:"first",fallbackModels:["second"],apiKey:"fake",label:"test",maxSeconds:300,maxBytes:1000,dailySeconds:1000,timeoutMs:1000};
  let requests=0;const models:string[]=[];
  await assert.rejects(transcribeAudio({audio:new Uint8Array([1]),type:"audio/webm"},config,async()=>{
    requests++;return Response.json({}, {status:429});
  },async()=>{},async model=>{
    models.push(model);if(model==="second")throw new AIError("maintenance","paused",503);
  }),/paused/);
  assert.equal(requests,1);assert.deepEqual(models,["first","second"]);
});
