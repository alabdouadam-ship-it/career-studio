import { test } from "node:test";
import assert from "node:assert/strict";
import { changesProblem } from "../lib/career/validate.ts";

const ID = "00000000-0000-4000-8000-0000000000e1";
const experience = { id: ID, role: "Analyst", company: "", location: "", startDate: "", endDate: "", current: false, description: "", position: 0 };

test("valid changes pass, as they would on the server", () => {
  assert.equal(changesProblem({ experiences: [experience] }), null);
});

test("problems name the field and the limit so the form can point at it", () => {
  assert.deepEqual(changesProblem({ experiences: [{ ...experience, description: "x".repeat(10001) }] }), { field: "description", kind: "too_long", max: 10000 });
  assert.deepEqual(changesProblem({ skills: [{ id: ID, name: "   ", category: "", position: 0 }] }), { field: "name", kind: "required" });
  assert.deepEqual(changesProblem({ skills: [{ id: ID, name: "x".repeat(121), category: "", position: 0 }] }), { field: "name", kind: "too_long", max: 120 });
  assert.equal(changesProblem({ credentials: [{ id: "not-a-uuid", name: "", issuer: "", type: "", issueDate: "", expiryDate: "", credentialId: "", url: "", position: 0 }] })?.field, "id");
});
