import { test } from "node:test";
import assert from "node:assert/strict";
import { historyEntryFromRow, historyInputSchema, historySummaryFromRow, historySummaryOf, historyToRow } from "../lib/career/history.ts";

const ID = "00000000-0000-4000-8000-0000000000e1";
const APP = { id: "00000000-0000-4000-8000-0000000000a1", jobTitle: "Data engineer", company: "Acme", jobOffer: "Kubernetes and SQL" };
const report = {
  score: 72, verdict: "prepare_then_apply", summary: "Solid base.",
  strengths: [{ point: "SQL", evidence: "Analyst at Acme" }], gaps: [{ point: "Kubernetes", importance: "required", advice: "" }],
  recommendation: "Apply after a course.",
};

test("a match analysis becomes a dated history row with score, verdict, and the offer at that time", () => {
  const entry = historyInputSchema.parse({ id: ID, kind: "match_report", report });
  const row = historyToRow(entry, APP);
  assert.equal(row.application_id, APP.id);
  assert.equal(row.score, 72);
  assert.equal(row.verdict, "prepare_then_apply");
  assert.equal(row.job_offer, "Kubernetes and SQL");
  assert.equal(row.letter_text, "");
  const stored = historyEntryFromRow({ ...row, created_at: "2026-09-28T09:15:00Z" });
  assert.equal(stored?.createdAt, "2026-09-28T09:15:00Z");
  assert.equal(stored?.matchReport?.score, 72);
  assert.equal(stored?.tailoredCv, null);
});

test("letters record whether AI or the basic template produced them", () => {
  const entry = historyInputSchema.parse({ id: ID, kind: "letter", method: "template", text: "Madame, Monsieur," });
  const row = historyToRow(entry, APP);
  assert.equal(row.method, "template");
  assert.equal(row.content, null);
  assert.equal(row.score, null);
  const summary = historySummaryOf(entry, APP, "2026-09-28T10:00:00Z");
  assert.deepEqual(summary, {
    id: ID, applicationId: APP.id, kind: "letter", method: "template", jobTitle: "Data engineer", company: "Acme",
    score: null, verdict: null, createdAt: "2026-09-28T10:00:00Z",
  });
});

test("invalid input and unusable stored rows are rejected", () => {
  assert.equal(historyInputSchema.safeParse({ id: "bad", kind: "letter", method: "ai", text: "x" }).success, false);
  assert.equal(historyInputSchema.safeParse({ id: ID, kind: "letter", method: "ai", text: "" }).success, false);
  assert.equal(historyInputSchema.safeParse({ id: ID, kind: "match_report", report: { ...report, score: 140 } }).success, false);
  assert.equal(historySummaryFromRow({ id: ID, application_id: APP.id, kind: "unknown" }), null);
  const broken = historyEntryFromRow({ id: ID, application_id: APP.id, kind: "match_report", content: { score: "n/a" }, created_at: "2026-09-28" });
  assert.equal(broken?.matchReport, null, "a stored report that no longer validates is not shown");
});
