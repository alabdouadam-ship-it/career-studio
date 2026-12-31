import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
const source=readFileSync(new URL("../app/actions/workspace-secondary.ts",import.meta.url),"utf8");
const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
function setup(authenticated:boolean,fail:boolean){
 const calls:unknown[][]=[];
 const client={auth:{getClaims:async()=>({data:{claims:authenticated?{sub:"current-user"}:null},error:null})}};
 const load=async(...args:unknown[])=>{calls.push(args);if(fail)throw Error("network");return [];};
 const exported:{loadSecondaryData?:(kind:string)=>Promise<{ok:boolean;kind?:string;items?:unknown[]}>}={};
 runInNewContext(code,{exports:exported,require:(id:string)=>id.includes("supabase/server")?{createClient:async()=>client}:{loadHistory:load,loadCvImports:load}});
 return {run:exported.loadSecondaryData!,calls,client};
}
test("secondary lists use the authenticated identity and strict loading",async()=>{
 const s=setup(true,false);
 for(const kind of ["history","imports"]){const result=await s.run(kind);assert.equal(result.ok,true);assert.equal(result.kind,kind);assert.equal(result.items?.length,0);}
 assert.equal(s.calls.length,2);
 for(const call of s.calls){assert.equal(call[0],s.client);assert.equal(call[1],"current-user");assert.equal(call[2],true);}
});
test("secondary failures are distinct from successful empty lists",async()=>{
 const s=setup(true,true);const result=await s.run("history");assert.equal(result.ok,false);assert.equal(result.items,undefined);
});
test("no list is read without a session or for an invalid input",async()=>{
 const s=setup(false,false);assert.equal((await s.run("imports")).ok,false);assert.equal(s.calls.length,0);
 const valid=setup(true,false);assert.equal((await valid.run("other")).ok,false);assert.equal(valid.calls.length,0);
});
