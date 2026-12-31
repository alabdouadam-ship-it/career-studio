import {test} from "node:test";
import assert from "node:assert/strict";
import {interactionInput} from "../lib/recruitment-interactions.ts";
const id="11111111-1111-4111-8111-111111111111",token="a".repeat(64);
test("sending an application requires explicit consent and the preview fingerprint",()=>{
 const p={action:"apply",job_token:token,cv_token:token};
 assert.equal(interactionInput.safeParse(p).success,false);
 assert.equal(interactionInput.safeParse({...p,preview:true}).success,true);
 assert.equal(interactionInput.safeParse({...p,consent:true,fingerprint:token}).success,true);
 assert.equal(interactionInput.safeParse({...p,consent:true,fingerprint:token,recruiter_id:id}).success,false);
});
test("targeted replies and CV replacement require record revisions and target IDs",()=>{
 assert.equal(interactionInput.safeParse({action:"reply",id,revision:1,text:"Hello"}).success,false);
 assert.equal(interactionInput.safeParse({action:"reply",id,revision:1,text:"Hello",request:id}).success,true);
 assert.equal(interactionInput.safeParse({action:"cv_accept",id,revision:1,version:id}).success,false);
 assert.equal(interactionInput.safeParse({action:"cv_accept",id,revision:1,version:id,dossier_revision:2}).success,true);
 assert.equal(interactionInput.safeParse({action:"status",id,revision:1,status:"private_score"}).success,false);
});
test("clarifications stay bounded and blank messages are refused",()=>{
 assert.equal(interactionInput.safeParse({action:"request",id,revision:1,text:"  "}).success,false);
 assert.equal(interactionInput.safeParse({action:"request",id,revision:1,text:"x".repeat(2001)}).success,false);
 assert.equal(interactionInput.safeParse({action:"reply",id,revision:1,request:id,text:"x".repeat(4000)}).success,true);
});

test("private exchange drafts are bounded and sharing requires explicit consent",async()=>{
 const {personalInput}=await import("../lib/exchange-personal.ts");const id="11111111-1111-4111-8111-111111111111";
 assert.equal(personalInput.safeParse({action:"report",id,text:"A debrief"}).success,false);
 assert.equal(personalInput.safeParse({action:"report",id,text:"A debrief",consent:true}).success,true);
 assert.equal(personalInput.safeParse({action:"notes",id,revision:0,notes:"N".repeat(12001),report:"",preferences:""}).success,false);
});
