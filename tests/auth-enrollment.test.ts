import {test} from "node:test";
import assert from "node:assert/strict";
import {enrollWithCompatibility} from "../lib/auth-enrollment.ts";

test("login uses session enrollment without a service key",async()=>{
  assert.deepEqual(await enrollWithCompatibility(async()=>({data:"recruiter",error:null})),{data:"recruiter",error:null});
});
test("missing migration uses the existing immutable enrollment",async()=>{
  let calls=0;
  const result=await enrollWithCompatibility(async()=>({data:null,error:{code:"PGRST202"}}),async()=>{calls++;return {data:"candidate",error:null};});
  assert.equal(calls,1);
  assert.equal(result.data,"candidate"); // Callback must still reject a recruiter selection.
});
test("permission and identity failures never invoke privileged enrollment",async()=>{
  for(const code of ["42501","23505","P0001"]){
    const result=await enrollWithCompatibility(async()=>({data:null,error:{code}}),async()=>{throw Error("Privileged fallback must not run");});
    assert.equal(result.error?.code,code);
  }
});
test("missing migration without service key stays an explicit failure",async()=>{
  const result=await enrollWithCompatibility(async()=>({data:null,error:{code:"PGRST202"}}));
  assert.equal(result.error?.code,"PGRST202");
});
