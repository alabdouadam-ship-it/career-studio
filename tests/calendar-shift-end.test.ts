import test from "node:test";
import assert from "node:assert/strict";
import {shiftCalendarEnd} from "../lib/calendar/shift-end.ts";
test("moving the start preserves duration across months and years",()=>{
 assert.equal(shiftCalendarEnd("2026-10-07T14:00","2026-10-07T16:00","2026-11-25T14:00"),"2026-11-25T16:00");
 assert.equal(shiftCalendarEnd("2026-12-31T23:30","2027-01-01T00:00","2027-02-01T23:45"),"2027-02-02T00:15");
});
test("invalid or cleared input is safe and old invalid duration is repaired",()=>{
 assert.equal(shiftCalendarEnd("","","2026-11-25T14:00",45),"2026-11-25T14:45");
 assert.equal(shiftCalendarEnd("2026-10-25T14:00","2026-10-07T16:00","2026-11-25T14:00"),"2026-11-25T14:30");
 assert.equal(shiftCalendarEnd("2026-10-07T14:00","2026-10-07T16:00",""),"2026-10-07T16:00");
});
