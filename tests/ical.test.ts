import test from "node:test";
import assert from "node:assert/strict";
import { calendarFile } from "../lib/calendar/ical.ts";
test("calendar export preserves timezone instants and escapes injected properties", () => {
  const result = calendarFile({ id: "booking-1", title: "Entretien, équipe; C#\nATTENDEE:evil", start: "2026-10-25T02:30:00+02:00", end: "2026-10-25T02:30:00+01:00" });
  assert.match(result, /DTSTART:20261025T003000Z/);
  assert.match(result, /DTEND:20261025T013000Z/);
  assert.ok(!result.includes("\r\nATTENDEE:"));
  assert.ok(result.includes("Entretien\\, équipe\\; C#\\nATTENDEE:evil"));
});
test("calendar export folds UTF-8 without splitting characters and keeps reminders all day", () => {
  const title = "é🗓".repeat(60);
  const result = calendarFile({ id: "reminder-1", title, start: "2026-10-02", day: true });
  for (const line of result.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
  assert.ok(result.replace(/\r\n /g, "").includes(`SUMMARY:${title}`));
  assert.match(result, /DTSTART;VALUE=DATE:20261002/);
  assert.throws(() => calendarFile({ id: "x", title: "x", start: "2026-02-30", day: true }));
});
