import { test } from "node:test";
import assert from "node:assert/strict";
import { calendarItems } from "../lib/calendar/display.ts";
import { entryInput, entrySchema, invitationInput, bookingInput, guestSchema, quotaUsage, fromLocalInput, toLocalInput } from "../lib/calendar/types.ts";
const id="00000000-0000-4000-8000-000000000001";
const entry={category:"availability",title:"Interview",starts_at:"2026-10-01T14:00:00Z",ends_at:"2026-10-01T16:00:00Z",mode:"range",duration:30,notes:""};
const displayEntry = entrySchema.parse({...entry,id,revision:0});
const displayBooking = {id:"00000000-0000-4000-8000-000000000002",slot_id:id,starts_at:entry.starts_at,ends_at:"2026-10-01T14:30:00Z",person:"Pat",company:"Example",email:"",job_title:"",offer_url:"",details:"",revision:0,status:"confirmed" as const,history:[]};
test("a reserved fixed availability becomes one interview and cancellation restores it",()=>{
 const fixed={...displayEntry,mode:"fixed" as const,ends_at:displayBooking.ends_at};
 const data={entries:[fixed],bookings:[displayBooking],invitations:[]};
 assert.deepEqual(calendarItems(data).map(i=>i.category),["interviews"]);
 const cancelled={...data,bookings:[{...displayBooking,status:"cancelled" as const}]};
 assert.deepEqual(calendarItems(cancelled).map(i=>i.category),["availability"]);
 assert.equal(calendarItems(cancelled,true).length,2);
});
test("partial reservations split the free window and moving restores the previous time",()=>{
 const booking={...displayBooking,starts_at:"2026-10-01T14:30:00Z",ends_at:"2026-10-01T15:00:00Z"};
 const data={entries:[displayEntry],bookings:[booking],invitations:[]};
 const free=calendarItems(data).filter(i=>i.category==="availability");
 assert.deepEqual(free.map(i=>[i.start,i.end]),[["2026-10-01T14:00:00.000Z","2026-10-01T14:30:00.000Z"],["2026-10-01T15:00:00.000Z","2026-10-01T16:00:00.000Z"]]);
 assert.notEqual(free[0].id,free[1].id);
 assert.equal(free[0].entry,displayEntry);
 const moved=calendarItems({...data,bookings:[{...booking,starts_at:"2026-10-02T14:30:00Z",ends_at:"2026-10-02T15:00:00Z"}]}).filter(i=>i.category==="availability");
 assert.equal(moved.length,1);
 assert.equal(moved[0].end,"2026-10-01T16:00:00.000Z");
});
test("pending requests leave availability open; completed interviews do not become free again",()=>{
 const fixed={...displayEntry,mode:"fixed" as const,ends_at:displayBooking.ends_at};
 assert.equal(calendarItems({entries:[fixed],bookings:[{...displayBooking,status:"pending"}],invitations:[]}).length,2);
 assert.deepEqual(calendarItems({entries:[fixed],bookings:[{...displayBooking,status:"completed"}],invitations:[]}).map(i=>i.category),["interviews"]);
});
test("availability validates ranges, exact starts and interview durations",()=>{
 assert.equal(entryInput.safeParse(entry).success,true);
 assert.equal(entryInput.safeParse({...entry,duration:35}).success,true);
 assert.equal(entryInput.safeParse({...entry,duration:37}).success,false);
 assert.equal(entrySchema.safeParse({...entry,id,revision:0,duration:37}).success,true);
 assert.equal(entryInput.safeParse({...entry,mode:"fixed"}).success,false);
 assert.equal(entryInput.safeParse({...entry,mode:"fixed",ends_at:"2026-10-01T14:30:00Z"}).success,true);
 for(const changes of [{ends_at:entry.starts_at},{duration:0},{duration:241},{ends_at:"2026-10-03T14:00:00Z"},{title:" "}])assert.equal(entryInput.safeParse({...entry,...changes}).success,false);
});
test("invitation selection distinguishes all times from no selected times",()=>{
 const base={label:"Recruiter",company:"",active:true,expires_at:null,total_limit:3,active_limit:1,approval:false,cutoff_hours:4,slot_ids:null};
 assert.equal(invitationInput.parse(base).slot_ids,null);
 assert.deepEqual(invitationInput.parse({...base,slot_ids:[]}).slot_ids,[]);
 for(const changes of [{total_limit:0},{active_limit:101},{cutoff_hours:-1},{slot_ids:["bad"]}])assert.equal(invitationInput.safeParse({...base,...changes}).success,false);
});
test("interview contacts require person and company, not email verification",()=>{
 const base={id,slot_id:id,starts_at:entry.starts_at,ends_at:entry.ends_at,person:"Pat",company:"Example",email:"",job_title:"",offer_url:"",details:""};
 assert.equal(bookingInput.safeParse(base).success,true);
 assert.equal(bookingInput.safeParse({...base,person:" "}).success,false);
 assert.equal(bookingInput.safeParse({...base,company:" "}).success,false);
 assert.equal(bookingInput.safeParse({...base,email:"wrong"}).success,false);
});
test("quotas count pending and completed correctly and free cancelled or declined bookings",()=>{
 const now=Date.parse("2026-10-01T12:00:00Z");const past="2026-09-30T12:00:00Z",future="2026-10-02T12:00:00Z";
 assert.deepEqual(quotaUsage([{status:"confirmed",ends_at:future},{status:"confirmed",ends_at:past},{status:"pending",ends_at:past},{status:"completed",ends_at:past},{status:"cancelled",ends_at:future},{status:"declined",ends_at:future}],now),{total:4,active:2});
});
test("local datetime roundtrip preserves wall time and rejects invalid input",()=>{
 assert.equal(toLocalInput(fromLocalInput("2026-10-01T14:30")),"2026-10-01T14:30");
 assert.throws(()=>fromLocalInput("invalid"));assert.throws(()=>fromLocalInput(""));
});
test("public calendar contract omits owner metadata and never needs private activity data",()=>{
 const data=guestSchema.parse({reservation_limit_reached:false,invitation:{label:"Recruiter",company:"",active:true,expires_at:null,total_limit:1,active_limit:1,approval:false,cutoff_hours:4,user_id:"private"},slots:[],bookings:[],entries:[{notes:"private"}]});
 assert.equal(JSON.stringify(data).includes("private"),false);
 assert.equal("total_limit" in data.invitation,false);
 assert.equal("active_limit" in data.invitation,false);
 assert.equal(data.reservation_limit_reached,false);
});
