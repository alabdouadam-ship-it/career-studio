import test from "node:test";
import assert from "node:assert/strict";
import {showcaseDraftSchema,visibleDraftSections} from "../lib/showcase-draft.ts";
import {emptyDirectoryBody,directoryBody} from "../lib/directory.ts";
test("private drafts allow unfinished contact fields and preserve hidden content",()=>{
 const sections=[{heading:"Expériences",text:"",visible:true,items:[{heading:"Poste masqué",text:"privé",visible:false},{heading:"Poste visible",text:"public",company:"Entreprise",visible:true}]},{heading:"Loisirs",text:"privé",visible:false}];
 const saved=showcaseDraftSchema.parse({revision:0,body:{...emptyDirectoryBody,contactEmail:"unfinished"},sections});
 assert.equal(saved.sections[0].items?.length,2);
 const visible=visibleDraftSections(saved.sections);
 assert.equal(visible.length,1);assert.equal(visible[0].items?.length,1);
 assert.equal(JSON.stringify(visible).includes("privé"),false);
 assert.equal(directoryBody.safeParse({...saved.body,title:"Titre",displayName:"Nom",contactEmail:"",sections:visible}).success,true);
 assert.equal(saved.sections[0].items?.[0].visible,false);
});
test("draft payload rejects injected ownership and excessive text",()=>{
 assert.equal(showcaseDraftSchema.safeParse({revision:0,body:emptyDirectoryBody,sections:[],user_id:"other"}).success,false);
 assert.equal(showcaseDraftSchema.safeParse({revision:0,body:{...emptyDirectoryBody,summary:"x".repeat(4001)},sections:[]}).success,false);
});

import {prepareShowcaseDraft,addShowcaseExperience} from "../lib/showcase-draft.ts";
import {EMPTY_DATA} from "../lib/career/types.ts";
test("rebuilding includes recently added experiences and retains CV-excluded records privately",()=>{
 const original=prepareShowcaseDraft(EMPTY_DATA);
 const experience={id:"new",role:"New role",company:"Company",location:"Paris",startDate:"2026-01",endDate:"",current:true,description:"Description",skills:["TypeScript"],showOnCv:false};
 const data={...EMPTY_DATA,experiences:[experience]};
 const rebuilt=prepareShowcaseDraft(data);
 assert.equal(original.sections.some(s=>s.heading==="Expériences"),false);
 const section=rebuilt.sections.find(s=>s.heading==="Expériences")!;
 assert.equal(section.items?.[0].heading,"New role");
 assert.equal(section.items?.[0].visible,false);
 assert.equal(rebuilt.body.sections.find(s=>s.heading==="Expériences")?.items?.length,0);
 const enabled=prepareShowcaseDraft({...data,experiences:[{...experience,showOnCv:true}]});
 assert.equal(enabled.body.sections.find(s=>s.heading==="Expériences")?.items?.[0].heading,"New role");
 assert.equal(data.experiences[0].showOnCv,false);
});
test("showcase-only experience survives saving without changing source or hidden records",()=>{
 const prepared=prepareShowcaseDraft(EMPTY_DATA);
 const original=JSON.stringify(prepared);
 const sections=addShowcaseExperience(prepared.sections,"Independent role");
 const saved=showcaseDraftSchema.parse({revision:0,body:prepared.body,sections});
 assert.equal(visibleDraftSections(saved.sections)[0].items?.[0].heading,"Independent role");
 assert.equal(JSON.stringify(prepared),original);
 const hidden=[{...saved.sections[0],visible:false}];
 const added=addShowcaseExperience(hidden,"Second role");
 assert.equal(added[0].visible,true);
 assert.equal(added[0].items?.length,2);
 assert.equal(hidden[0].visible,false);
});


import {syncSharedShowcase} from "../lib/showcase-save.ts";
import type {DirectoryEntry} from "../lib/directory.ts";
const shared:DirectoryEntry={id:"profile-id",kind:"profile",job_id:null,revision:3,active:true,external_enabled:true,share_token:"same-token",updated_at:"",body:{...emptyDirectoryBody,title:"Developer",displayName:"Ada"}};
test("saving an active showcase updates selected content in order on the same link",async()=>{
 const sections=[{heading:"Expériences",text:"",visible:true,items:[{heading:"New first role",text:"New description",visible:true},{heading:"Private role",text:"secret",visible:false},{heading:"Older role",text:"Updated description",visible:true}]},{heading:"Formations",text:"Education",visible:true}];
 const body={...shared.body,sections:visibleDraftSections(sections)};
 let calls=0;
 const saved=await syncSharedShowcase(shared,body,async(url,init)=>{
  calls++;
  if(calls===1){const payload=JSON.parse(String(init?.body));assert.equal(payload.id,shared.id);assert.equal(payload.revision,3);assert.deepEqual(payload.body.sections,body.sections);assert.doesNotMatch(String(init?.body),/secret|Private role/);return Response.json({id:shared.id});}
  assert.equal(init?.cache,"no-store");return Response.json({items:[{...shared,body,revision:4}]});
 });
 assert.equal(saved?.share_token,"same-token");assert.equal(saved?.revision,4);assert.equal(calls,2);
});
test("saving a private or disabled showcase never activates its link",async()=>{
 const transport:typeof fetch=async()=>{throw Error("must not call");};
 assert.equal(await syncSharedShowcase(undefined,shared.body,transport),null);
 assert.equal(await syncSharedShowcase({...shared,active:false},shared.body,transport),null);
 assert.equal(await syncSharedShowcase({...shared,external_enabled:false},shared.body,transport),null);
});
test("conflicts and failed link refreshes do not report successful synchronization",async()=>{
 await assert.rejects(syncSharedShowcase(shared,shared.body,async()=>new Response(null,{status:409})),/share_conflict/);
 let calls=0;await assert.rejects(syncSharedShowcase(shared,shared.body,async()=>++calls===1?Response.json({id:shared.id}):new Response(null,{status:503})),/share_failed/);
});
