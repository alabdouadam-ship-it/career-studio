import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import {inboxPage,markInboxRead,keepOpenedMessage,type ProfileInbox} from "../lib/profile-inbox.ts";

const message={id:"one",name:"Visitor",company:"",email:"visitor@example.test",message:"Hello",kind:"message" as const,created_at:"2026-10-14",read_at:null};
test("reading the last unread message updates counts but keeps the text until closed",()=>{
 const data:ProfileInbox={items:[message],total:21,unread:21};
 const read=markInboxRead(data,"one",20,true);
 assert.equal(read.total,20);assert.equal(read.items[0].message,"Hello");
 assert.equal(markInboxRead(read,"one",20,true).total,20);
 assert.equal(inboxPage(1,read.total),0);
 const refreshed={items:[],total:20,unread:20};
 assert.equal(keepOpenedMessage(refreshed,read,"one").items[0].id,"one");
 assert.equal(keepOpenedMessage(refreshed,read,null).items.length,0);
 assert.equal(markInboxRead(data,"one",20,false).total,21);
 assert.equal(inboxPage(5,0),0);
});

const workspace=readFileSync(new URL("../components/career-workspace.tsx",import.meta.url),"utf8");
function workspaceFunction(name:string,end:string,context:Record<string,unknown>){
 const start=workspace.indexOf("  async function "+name+"(");
 const source=workspace.slice(start,workspace.indexOf(end,start));
 const code=ts.transpileModule(source+";globalThis.run="+name,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const sandbox={...context,run:undefined as unknown};runInNewContext(code,sandbox);return sandbox.run as (...args:unknown[])=>Promise<unknown>;
}
test("declining voice recovery leaves the dossier, visible recovery and dialog untouched",async()=>{
 for(const targeted of [true,false]){
  const changes:string[]=[];
  const context={applicationId:"current",loadApplication:async()=>null,setView:()=>false,setVoiceRecoveries:()=>changes.push("recovery"),setRestoredVoice:()=>changes.push("voice"),setVoiceOpen:()=>changes.push("dialog"),rememberCurrentApplication:()=>changes.push("remember"),showApplication:()=>changes.push("dossier"),setStudioStep:()=>changes.push("step"),setRestoredVision:()=>changes.push("vision")};
  const run=workspaceFunction("resumeVoice","\n  async function resumeRecovered",context);
  await run({id:"recovery",data:{target:targeted?{application:{id:"saved"}}:null}});
  assert.deepEqual(changes,[]);
 }
});
test("accepted voice recovery uses its backup if the saved dossier cannot be read",async()=>{
 let shown:unknown;let removed=false;
 const run=workspaceFunction("resumeVoice","\n  async function resumeRecovered",{applicationId:"current",loadApplication:async()=>{throw Error("offline");},setView:(_:string,commit:()=>void)=>{commit();return true;},setVoiceRecoveries:()=>{removed=true;},rememberCurrentApplication:()=>{},showApplication:(app:unknown)=>{shown=app;},setStudioStep:()=>{},setRestoredVision:()=>{}});
 const backup={id:"saved",name:"Backup"};await run({id:"recovery",data:{target:{application:backup}}});assert.equal(shown,backup);assert.equal(removed,true);
});
test("rename returns an explicit failure for rejected and interrupted saves",async()=>{
 for(const throws of [false,true]){
  const run=workspaceFunction("renameFromHistory","\n  /** \"Name with AI\"",{MAX_APPLICATION_NAME:120,applicationId:"current",locale:"fr",t:(s:string)=>s,renameApplication:async()=>{if(throws)throw Error("network");return {ok:false,error:"Failed"};},setApplications:()=>{throw Error("must not change the list");}});
  const result=await run("other","New name") as {ok:boolean;error:string};assert.equal(result.ok,false);assert.ok(result.error);
 }
});

test("compensating a rejected browser Back does not prompt or restore twice",async()=>{
 const source=readFileSync(new URL("../hooks/use-workspace-navigation.ts",import.meta.url),"utf8");
 const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const effects:(()=>unknown)[]=[];let pop:((event:{state:{careerPosition:number}})=>void)|undefined;
 let prompts=0,restores=0;const moves:number[]=[];let dialog=false;
 const states:unknown[]=[];
 const react={useRef:(value:unknown)=>({current:value}),useState:(value:unknown)=>{const index=states.push(value)-1;return [value,(next:unknown)=>{states[index]=typeof next==="function"?next(states[index]):next;}];},useEffect:(fn:()=>unknown)=>effects.push(fn),useEffectEvent:(fn:unknown)=>fn};
 const exported:{useWorkspaceNavigation?:(...args:unknown[])=>unknown}={};
 runInNewContext(code,{exports:exported,Event,AbortController,document:{querySelector:()=>dialog?{}:null},window:{location:{search:"",href:"https://example.test/",pathname:"/",hash:""},history:{state:{careerPosition:2},replaceState:()=>{},go:(delta:number)=>moves.push(delta)},addEventListener:(name:string,fn:typeof pop)=>{if(name==="popstate")pop=fn;},removeEventListener:()=>{},dispatchEvent:()=>{prompts++;return false;}},require:(name:string)=>name==="react"?react:{readWorkspaceRoute:()=>({view:"overview",step:"offer"}),workspaceRouteUrl:()=>"/"}});
 exported.useWorkspaceNavigation!("offer","current",async()=>{restores++;return true;});effects[0]();await Promise.resolve();
 pop!({state:{careerPosition:1}});assert.equal(prompts,1);assert.deepEqual(moves,[1]);assert.equal(states[2],"draft");
 pop!({state:{careerPosition:2}});assert.equal(prompts,1);assert.equal(restores,1);
 // An open modal is handled before any unrelated draft confirmation.
 dialog=true;pop!({state:{careerPosition:1}});assert.equal(prompts,1);assert.equal(states[2],"dialog");
 pop!({state:{careerPosition:2}});assert.equal(restores,1);
});
