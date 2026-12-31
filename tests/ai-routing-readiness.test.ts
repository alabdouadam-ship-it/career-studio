import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import ts from "typescript";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {routingReadiness,routingSchema} from "../lib/ai/routing-config.ts";
const source=readFileSync(new URL("../components/ai-routing-readiness.tsx",import.meta.url),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS}}).outputText;
const exports:Record<string,unknown>={};
new Function("require","exports",compiled)(createRequire(import.meta.url),exports);
const Component=exports.AIRoutingReadiness as React.ComponentType<{rows:unknown[];fr:boolean}>;
test("admin readiness renders all current tasks in French and English",()=>{
 const rows=routingReadiness(routingSchema.parse({keys:[],groups:[],targets:[],attempts:1}),{});
 for(const fr of [true,false]){
  const html=renderToStaticMarkup(createElement(Component,{rows,fr}));
  assert.ok(html.includes(fr?"Compte rendu d’entretien":"Interview debrief"));
  assert.equal((html.match(/<li>/g)||[]).length,rows.length);
 }
});
test("unknown future AI task does not crash administration",()=>{
 const html=renderToStaticMarkup(createElement(Component,{rows:[{task:"future_task",targets:[],status:"missing"}],fr:true}));
 assert.ok(html.includes("future_task"));
});
