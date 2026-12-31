import test from "node:test";
import assert from "node:assert/strict";
import {allowanceMessage} from "../lib/ai/allowance-message.ts";
import {readWorkspaceRoute,workspaceRouteUrl} from "../lib/career/navigation.ts";
const details={attempts:200,attempt_limit:200,tokens:900000,token_limit:1000000,requested:16000,retry_at:"2026-10-14T12:00:00Z"};
test("allowance separates attempts and reserved tokens",()=>{
 assert.match(allowanceMessage(JSON.stringify(details)),/Limite de tentatives atteinte/);
 assert.match(allowanceMessage(JSON.stringify({...details,attempts:10,tokens:990000})),/Limite de tokens réservés atteinte/);
 assert.match(allowanceMessage(JSON.stringify({...details,tokens:990000})),/Limites de tentatives et de tokens/);
 assert.match(allowanceMessage(JSON.stringify(details),"en"),/Estimated availability/);
});
test("missing or invalid details never invent a retry time",()=>{
 for(const detail of [undefined,"bad",JSON.stringify({...details,tokens:"wrong"})])assert.doesNotMatch(allowanceMessage(detail),/Reprise estimée/);
 assert.doesNotMatch(allowanceMessage(JSON.stringify({...details,retry_at:null})),/Reprise estimée/);
});
test("support links preserve context only while in support",()=>{
 const url="https://example.com/?view=support&request=abc&purpose=points";
 assert.equal(readWorkspaceRoute("?view=support","offer").view,"support");
 assert.match(workspaceRouteUrl(url,{view:"support",step:"offer"}),/request=abc/);
 assert.doesNotMatch(workspaceRouteUrl(url,{view:"overview",step:"offer"}),/request|purpose/);
});
