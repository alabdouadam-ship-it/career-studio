import { test } from "node:test";
import assert from "node:assert/strict";
import { trackerFormInput } from "../lib/career/tracker.ts";
import { formatTrackerDate } from "../lib/career/tracker.ts";

test("tracker calendar dates stay on the same day in UTC+13 and UTC+14",()=>{
 const previous=process.env.TZ;
 try{
  for(const zone of ["Pacific/Kiritimati","Pacific/Apia","Europe/Paris","America/Los_Angeles"]){
   process.env.TZ=zone;
   assert.equal(formatTrackerDate("2026-09-30","fr-FR"),"30/09/2026",zone);
  }
 }finally{if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous;}
});
import { APPLICATION_STATUSES, reminderSchema, reminderTiming, emptyTracker, trackerDate, trackerInput, trackerSchema } from "../lib/career/tracker.ts";

const id = "00000000-0000-4000-8000-000000000001";
const event = { id, status: "interview", date: "2026-09-28", note: "Second interview" };
test("tracker forms cannot save unrelated draft fields or create an event from notes",()=>{
 const stored={...emptyTracker(id),revision:4,notes:"Saved note",reminder:{action:"Call",date:"2026-10-01",done:false}};
 const notesOnly=trackerFormInput(stored,{kind:"notes",notes:"Changed note",reminder:null});
 assert.equal(notesOnly.event,null);
 assert.equal(notesOnly.edit,false);
 assert.equal(notesOnly.reminder,null);
 assert.equal(notesOnly.revision,4);
 const statusOnly=trackerFormInput(stored,{kind:"event",event:{...event,status:"interview"},edit:false});
 assert.equal(statusOnly.notes,"Saved note");
 assert.deepEqual(statusOnly.reminder,stored.reminder);
 assert.equal(statusOnly.event?.status,"interview");
 assert.equal(trackerInput.safeParse(statusOnly).success,true);
});
test("legacy applications start in preparing without inventing a historical date", () => {
  assert.deepEqual(trackerSchema.parse(emptyTracker(id)), { application_id: id, status: "preparing", notes: "", events: [], revision: 0 });
});
test("calendar dates reject rollover and ambiguous date formats", () => {
  for (const date of ["2026-02-29", "2026-02-30", "2026-13-01", "28/09/2026", "", "2026-09-28T00:00:00Z"]) assert.equal(trackerDate.safeParse(date).success, false, date);
  assert.equal(trackerDate.safeParse("2024-02-29").success, true);
});
test("every supported status accepts notes and a dated event", () => {
  for (const status of APPLICATION_STATUSES) assert.equal(trackerInput.safeParse({ applicationId: id, revision: 0, notes: "Follow up", event: { ...event, status }, edit: false }).success, true);
});
test("invalid identity, unknown status, missing revision, and oversized notes are rejected", () => {
  const input = { applicationId: id, revision: 0, notes: "", event, edit: false };
  for (const change of [{ applicationId: "someone-else" }, { revision: -1 }, { revision: undefined }, { notes: "x".repeat(10001) }, { event: { ...event, status: "unknown" } }, { event: { ...event, note: "x".repeat(4001) } }]) assert.equal(trackerInput.safeParse({ ...input, ...change }).success, false);
});
test("notes-only saves do not need a status event and history retains repeat interviews", () => {
  assert.equal(trackerInput.safeParse({ applicationId: id, revision: 3, notes: "Call Friday", event: null, edit: false }).success, true);
  const history = [{ ...event, status: "interview" }, { ...event, id: "00000000-0000-4000-8000-000000000002", date: "2026-10-01" }];
  assert.equal(trackerSchema.parse({ ...emptyTracker(id), events: history, status: "interview", revision: 2 }).events.length, 2);
});


test("reminder needs a nonempty action, a real date and an explicit completion state", () => {
  const good = { action: "Call recruiter", date: "2026-10-01", done: false };
  assert.equal(reminderSchema.safeParse(good).success, true);
  for (const invalid of [{ action: " " }, { action: "x".repeat(501) }, { date: "2026-02-30" }, { date: "" }, { done: "false" }]) {
    assert.equal(reminderSchema.safeParse({ ...good, ...invalid }).success, false);
  }
  assert.equal(trackerInput.parse({ applicationId: id, revision: 0, notes: "", event: null, edit: false, reminder: null }).reminder, null);
  assert.deepEqual(trackerSchema.parse({ ...emptyTracker(id), reminder: good }).reminder, good);
});
test("reminder timing uses the local calendar day and completion takes precedence", () => {
  const reminder = { action: "Call", date: "2026-10-01", done: false };
  assert.equal(reminderTiming(reminder, "2026-09-30"), "upcoming");
  assert.equal(reminderTiming(reminder, "2026-10-01"), "today");
  assert.equal(reminderTiming(reminder, "2026-10-02"), "overdue");
  assert.equal(reminderTiming({ ...reminder, done: true }, "2026-10-02"), "done");
});


test("next action prioritizes unfinished reminders and resumes suggestions when done", async () => {
  const { nextApplicationAction, emptyTracker } = await import("../lib/career/tracker.ts");
  const tracker = { ...emptyTracker("test"), status: "interview" as const, reminder: { action: "Call Alex", date: "2026-10-02", done: false } };
  assert.equal(nextApplicationAction(tracker, true).label, "Call Alex");
  assert.equal(nextApplicationAction({ ...tracker, reminder: { ...tracker.reminder, done: true } }, true).target, "interview");
  assert.equal(nextApplicationAction(undefined, false).target, "documents");
  assert.equal(nextApplicationAction(undefined, true).target, "tracker");
  // When an offer is not recommended, suggest reviewing requirements instead of generating documents,
  // while an explicit active reminder still wins.
  const blocked = nextApplicationAction(undefined, false, "not_recommended");
  assert.equal(blocked.target, "tracker");
  assert.equal(blocked.label, "Review blocking requirements or archive this offer");
  const withReminder = { ...emptyTracker("test"), reminder: { action: "Check licence", date: "2026-10-05", done: false } };
  assert.equal(nextApplicationAction(withReminder, false, "not_recommended").label, "Check licence");
});
