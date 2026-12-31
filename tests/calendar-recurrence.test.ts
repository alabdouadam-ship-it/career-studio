import {test} from "node:test";
import assert from "node:assert/strict";
import {recurrenceTimes} from "../lib/calendar/recurrence.ts";

const options={from:"2026-10-15",until:"2026-12-15",time:"14:00",duration:60,weekdays:[1,2,3,4],excluded:[] as string[]};
test("two months, Monday to Thursday, with a specific excluded date",()=>{
 const times=recurrenceTimes({...options,excluded:["2026-10-19"]});
 assert.equal(times.length,34);
 assert.ok(times.every(slot=>[1,2,3,4].includes(new Date(slot.starts_at).getDay())));
 assert.ok(times.every(slot=>new Date(slot.starts_at).getHours()===14));
 assert.ok(times.every(slot=>Date.parse(slot.ends_at)-Date.parse(slot.starts_at)===3600000));
 assert.ok(!times.some(slot=>new Date(slot.starts_at).getDate()===19&&new Date(slot.starts_at).getMonth()===9));
});
test("local 14:00 stays 14:00 across Paris winter clock change",()=>{
 const prior=process.env.TZ;process.env.TZ="Europe/Paris";
 try {const times=recurrenceTimes({...options,from:"2026-10-24",until:"2026-10-26",weekdays:[0,1,6]});
 assert.deepEqual(times.map(slot=>slot.starts_at),["2026-10-24T12:00:00.000Z","2026-10-25T13:00:00.000Z","2026-10-26T13:00:00.000Z"]);
 } finally {if(prior===undefined)delete process.env.TZ;else process.env.TZ=prior;}
});
test("nonexistent local time fails instead of silently shifting the appointment",()=>{
 const prior=process.env.TZ;process.env.TZ="Europe/Paris";
 try {assert.throws(()=>recurrenceTimes({...options,from:"2027-03-28",until:"2027-03-28",weekdays:[0],time:"02:30"}),/dst/);}
 finally {if(prior===undefined)delete process.env.TZ;else process.env.TZ=prior;}
});
test("invalid ranges, empty weekdays, invalid dates and excessive counts are rejected",()=>{
 assert.throws(()=>recurrenceTimes({...options,until:"2026-10-01"}),/dates/);
 assert.throws(()=>recurrenceTimes({...options,from:"2026-02-30"}),/dates/);
 assert.throws(()=>recurrenceTimes({...options,weekdays:[]}),/weekdays/);
 assert.throws(()=>recurrenceTimes({...options,duration:61}),/time/);
 assert.throws(()=>recurrenceTimes({...options,until:"2027-10-15",weekdays:[0,1,2,3,4,5,6]}),/limit/);
 assert.equal(recurrenceTimes({...options,from:"2026-10-15",until:"2026-10-15",excluded:["2026-10-15"]}).length,0);
});
