import { test } from "node:test";
import assert from "node:assert/strict";
import { calendarReadState } from "../lib/calendar/feed.ts";

test("calendar failures preserve the last confirmed data and timestamp until recovery", () => {
 const empty={data: {entries: [] as string[]}, loadedAt:0, error:""};
 const firstFailure=calendarReadState(empty,{ok:false,error:"Offline"},100);
 assert.equal(firstFailure.loadedAt,0);
 const success=calendarReadState(firstFailure,{ok:true,data:{entries:["reserved"]}},200);
 const failed=calendarReadState(success,{ok:false,error:"Offline"},300);
 assert.equal(failed.data,success.data);
 assert.equal(failed.loadedAt,200);
 assert.equal(failed.error,"Offline");
 assert.deepEqual(calendarReadState(failed,{ok:true,data:{entries:["free"]}},400),{data:{entries:["free"]},loadedAt:400,error:""});
});
import { weekTimeline, weekEventSegments } from "../lib/calendar/week.ts";
import { availableSelection } from "../lib/calendar/selection.ts";

test("booking preflight rejects removed, changed and expired selections",()=>{
 const slot={slot_id:"00000000-0000-4000-8000-000000000001",starts_at:"2026-10-01T14:00:00Z",ends_at:"2026-10-01T14:30:00Z",duration:30,mode:"fixed" as const};
 const now=Date.parse("2026-10-01T09:00:00Z");
 assert.equal(availableSelection(slot,[slot],4,now),true);
 assert.equal(availableSelection(slot,[],4,now),false);
 assert.equal(availableSelection(slot,[{...slot,ends_at:"2026-10-01T15:00:00Z"}],4,now),false);
 assert.equal(availableSelection(slot,[slot],4,now+2*3600000),false);
 assert.equal(availableSelection(null,[slot],4,now),false);
});

test("week cells distinguish repeated hours and exclude nonexistent spring hours",()=>{
 const previous=process.env.TZ;process.env.TZ="Europe/Paris";
 try{
  const autumn=weekTimeline([new Date(2026,9,24),new Date(2026,9,25)]);
  assert.equal(autumn.labels.length,50);
  assert.equal(autumn.cells[0].filter(Boolean).length,48);
  assert.equal(autumn.cells[1].filter(Boolean).length,50);
  const segments=weekEventSegments("2026-10-25T00:30:00Z","2026-10-25T01:30:00Z",autumn.cells[1]);
  assert.deepEqual(segments,[{top:150,bottom:210}]);
  const spring=weekTimeline([new Date(2026,2,28),new Date(2026,2,29)]);
  assert.equal(spring.cells[1].filter(Boolean).length,46);
  assert.equal(spring.cells[1][4],null);
  assert.equal(spring.cells[1][5],null);
  assert.deepEqual(weekEventSegments("2026-03-29T00:30:00Z","2026-03-29T01:30:00Z",spring.cells[1]),[{top:90,bottom:120},{top:180,bottom:210}]);
 }finally{if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous;}
});
import { calendarItems } from "../lib/calendar/display.ts";
import { entryInput, entrySchema, invitationInput, bookingInput, bookingSchema, calendarSchema, guestSchema, quotaUsage, fromLocalInput, toLocalInput } from "../lib/calendar/types.ts";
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
test("one appointment stored outside the app's rules never stops the calendar or the invitation page from loading",()=>{
 // Allowed by the table's length checks but refused by the app's input rules.
 const odd={...displayBooking,person:"\t",email:"wrong",company:"😀".repeat(200),details:""};
 assert.equal(bookingInput.safeParse(odd).success,false,"the app never writes it");
 const owner=calendarSchema.parse({entries:[{...displayEntry,title:"é".repeat(200)}],invitations:[],bookings:[odd,displayBooking]});
 assert.equal(owner.bookings.length,2,"both appointments are shown, so the owner can correct or cancel the odd one");
 assert.equal(owner.bookings[0].email,"wrong");
 const guest=guestSchema.parse({reservation_limit_reached:false,invitation:{label:"x".repeat(250),company:"",active:true,expires_at:null,approval:false,cutoff_hours:4},slots:[],bookings:[odd]});
 assert.equal(guest.bookings.length,1);
 // Structure is still checked: an unknown status or a malformed time is refused.
 assert.equal(bookingSchema.safeParse({...displayBooking,status:"lost"}).success,false);
 assert.equal(bookingSchema.safeParse({...displayBooking,starts_at:"tomorrow"}).success,false);
});
test("quotas count pending and completed correctly and free cancelled or declined bookings",()=>{
 const now=Date.parse("2026-10-01T12:00:00Z");const past="2026-09-30T12:00:00Z",future="2026-10-02T12:00:00Z";
 assert.deepEqual(quotaUsage([{status:"confirmed",starts_at:past,ends_at:future},{status:"confirmed",starts_at:past,ends_at:past},{status:"pending",starts_at:past,ends_at:past},{status:"completed",starts_at:past,ends_at:past},{status:"cancelled",starts_at:past,ends_at:future},{status:"declined",starts_at:past,ends_at:future}],now),{total:3,active:1});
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

test("recruiter identity exposes only explicit invitation contact, supports legacy invitations and validates email",()=>{
 const invitation={label:"Recruiter",company:"Acme",active:true,expires_at:null,approval:false,cutoff_hours:4};
 const base={reservation_limit_reached:false,invitation,slots:[],bookings:[]};
 assert.equal(guestSchema.parse(base).invitation.host_email,undefined);
 const result=guestSchema.parse({...base,invitation:{...invitation,host_name:"Candidate",host_email:"contact@example.com",profile_email:"private@example.com"}});
 assert.equal(result.invitation.host_name,"Candidate");
 assert.equal(result.invitation.host_email,"contact@example.com");
 assert.equal(JSON.stringify(result).includes("private@example.com"),false);
 for(const host_email of ["not-an-email","candidate@example.com\r\nBcc:someone@example.com"]){
  assert.equal(guestSchema.safeParse({...base,invitation:{...invitation,host_email}}).success,false);
 }
 assert.equal(guestSchema.parse({...base,invitation:{...invitation,host_email:""}}).invitation.host_email,"");
});

import { calendarError } from "../lib/calendar/types.ts";
test("calendar failures distinguish reading, saving and validation without leaking diagnostics", () => {
  assert.equal(calendarError("42703 host_name missing", "read"), "The calendar could not be loaded. Try refreshing it.");
  assert.equal(calendarError("PGRST202"), "The change could not be saved. Please try again.");
  assert.equal(calendarError("INVALID_INPUT"), "Check the required fields and the values entered, then try again.");
  assert.equal(calendarError("AUTH_REQUIRED", "read"), "Please sign in again.");
  assert.equal(calendarError("CONFLICT"), "This time is no longer available. Choose another time.");
});

import { invitationState } from "../lib/calendar/types.ts";
test("invitation expiration and pending quotas follow the booking server rules",()=>{
 const now=Date.parse("2026-10-04T12:00:00Z");
 assert.equal(invitationState({active:true,expires_at:"2026-10-04T12:00:00Z"},now),"expired");
 assert.equal(invitationState({active:false,expires_at:null},now),"inactive");
 assert.equal(invitationState({active:true,expires_at:null},now),"active");
 const pending={status:"pending" as const,starts_at:"2026-10-04T12:00:00Z",ends_at:"2026-10-04T13:00:00Z"};
 assert.deepEqual(quotaUsage([pending],now),{total:0,active:0});
 assert.deepEqual(quotaUsage([{...pending,starts_at:"2026-10-04T12:01:00Z"}],now),{total:1,active:1});
});
