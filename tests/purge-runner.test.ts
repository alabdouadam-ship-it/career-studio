import test from "node:test";
import assert from "node:assert/strict";
import { runPurge, type PurgeBackend } from "../lib/purge-runner.ts";
test("disabled purge never touches its backend", async () => {
 const backend=new Proxy({},{get(){throw Error("Must not call");}}) as PurgeBackend;
 assert.equal((await runPurge(false,["id"],backend)).mode,"disabled");
});
test("ambiguous Auth success is reconciled without marking failure",async()=>{
 let failures=0,deletes=0;
 const result=await runPurge(true,["id","id"],{claim:async()=>({claim:"token"}),deleteUser:async()=>{deletes++;throw Error("timeout");},completed:async()=>true,fail:async()=>{failures++;},expire:async()=>2});
 assert.equal(deletes,1);assert.equal(failures,0);assert.equal(result.results[0].state,"completed");assert.equal(result.expired,2);
});
test("failed jobs remain retryable and busy jobs are not deleted",async()=>{
 let failures=0,deletes=0;
 const result=await runPurge(true,["busy","failed"],{claim:async id=>id==="busy"?{busy:true}:{claim:"token"},deleteUser:async()=>{deletes++;throw Error();},completed:async()=>false,fail:async()=>{failures++;},expire:async()=>0});
 assert.equal(failures,1);assert.equal(deletes,1);assert.deepEqual(result.results.map(r=>r.state),["busy","failed"]);
});
