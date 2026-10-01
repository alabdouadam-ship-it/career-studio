import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanupDate, cleanupFindings } from "../lib/career/cleanup.ts";
import { EMPTY_DATA, type CareerData, type Experience } from "../lib/career/types.ts";

const job = (id: string, extra: Partial<Experience> = {}): Experience => ({ id, role: "Developer", company: "Acme", location: "", startDate: "2020-01", endDate: "2021-06", current: false, description: "Built software", ...extra });
const data: CareerData = { ...EMPTY_DATA, profile: { ...EMPTY_DATA.profile, name: "Ada", email: "ada@example.com", title: "Engineer", summary: "Builds software" }, experiences: [job("a")], education: [{ id: "edu", qualification: "MSc", institution: "University", location: "", startDate: "2015", endDate: "2018", details: "" }], skills: [{ id: "s", name: "Python", category: "" }] };
const today = new Date(2026, 8, 28);

test("date checks accept bilingual month names and reject impossible dates", () => {
  for (const value of ["Jan.2019", "Mai.2016", "septembre 2020", "Jan 2022", "03/2021", "2018", "2024-02-29", "31/12/2020", "29.02.2024"]) assert.ok(cleanupDate(value), value);
  for (const value of ["2026-02-29", "2020-13", "00/2021", "wrong 2020", "2020-04-31", "2020-00-01", "31/04/2020"]) assert.equal(cleanupDate(value), null, value);
});
test("complete profiles need no certificates or hobbies and empty names do not become duplicate groups", () => {
  assert.deepEqual(cleanupFindings(data, today), []);
  const findings = cleanupFindings({ ...data, experiences: [job("a", { role: "", company: "" }), job("b", { role: "", company: "" })] }, today);
  assert.ok(findings.some((f) => f.id === "experience:a:company"));
  assert.equal(findings.some((f) => f.kind === "duplicate"), false);
});
test("duplicates use skill aliases and group experiences and qualifications for review", () => {
  const findings = cleanupFindings({ ...data, skills: [...data.skills, { id: "s2", name: "Programmation Python", category: "" }], experiences: [job("a"), job("b", { role: " developer ", company: "ACME" })], education: [...data.education, { ...data.education[0], id: "edu2" }] }, today);
  assert.equal(findings.filter((f) => f.kind === "duplicate").length, 3);
});
test("dismissal snapshots change only when affected records change and survive list reordering", () => {
  const source = { ...data, experiences: [job("a"), job("b")] };
  const finding = cleanupFindings(source, today).find((f) => f.kind === "duplicate")!;
  const unrelated = cleanupFindings({ ...source, hobbies: [{ id: "h", name: "Music", details: "", showOnCv: true }], experiences: [...source.experiences].reverse() }, today).find((f) => f.id === finding.id)!;
  assert.equal(unrelated.snapshot, finding.snapshot);
  const changed = cleanupFindings({ ...source, experiences: [job("a", { description: "Changed" }), job("b")] }, today).find((f) => f.id === finding.id)!;
  assert.notEqual(changed.snapshot, finding.snapshot);
});
test("dates flag reversals, current roles with end dates, and future dates", () => {
  const findings = cleanupFindings({ ...data, experiences: [job("a", { startDate: "2023", endDate: "2022" }), job("b", { current: true }), job("c", { startDate: "2028", endDate: "" })] }, today);
  for (const id of ["reversed:a", "current-end:b", "future:c"]) assert.ok(findings.some((f) => f.id === id), id);
});
test("partial years do not create false reversals or uncertain overlaps; ongoing dates are recognized", () => {
  const findings = cleanupFindings({ ...data, experiences: [job("a", { startDate: "2020-11", endDate: "2020" }), job("b", { startDate: "2021", endDate: "Aujourd’hui", current: true })] }, today);
  assert.deepEqual(findings.filter((f) => f.kind === "dates"), []);
  assert.ok(cleanupFindings({ ...data, experiences: [job("a"), job("b", { startDate: "2020-02", endDate: "2021-02" })] }, today).some((f) => f.id === "overlap:a:b"));
});
test("future certificate expiry is valid but expiry before issue is flagged", () => {
  const credential = { id: "c", name: "Certificate", issuer: "", type: "", issueDate: "2025", expiryDate: "2030", credentialId: "", url: "" };
  assert.deepEqual(cleanupFindings({ ...data, credentials: [credential] }, today), []);
  assert.ok(cleanupFindings({ ...data, credentials: [{ ...credential, expiryDate: "2024" }] }, today).some((f) => f.id === "reversed:c"));
});
