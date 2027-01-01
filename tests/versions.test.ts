import { test } from "node:test";
import assert from "node:assert/strict";
import { versionFields, versionEntitySchema, versionPreviewSchema } from "../lib/career/versions.ts";
import { confirmationMarkers } from "../lib/ai/confirmations.ts";
import { tailoredCvSchema, voiceExperienceSchema } from "../lib/ai/schemas.ts";
import { buildPrompt } from "../lib/ai/engine.ts";
import { preExportWarnings } from "../lib/career/pre-export.ts";
import { EMPTY_PROFILE } from "../lib/career/types.ts";

test("version previews show document text without internal identifiers or generation keys", () => {
  const fields = versionFields({ id: "private-id", user_id: "private-owner", tailored_cv_key: "private-key", letter_key: "private-key", letter_text: "My letter", tailored_cv: { title: "Engineer", summary: "Summary", experiences: [{ id: "private-id", description: "Built tools" }], skills: ["Python"] } });
  assert.ok(fields.some((field) => field.text.includes("Built tools")));
  assert.ok(fields.some((field) => field.text === "My letter"));
  assert.equal(JSON.stringify(fields).includes("private"), false);
  assert.equal(versionEntitySchema.safeParse("auth.users").success, false);
  assert.equal(versionPreviewSchema.safeParse({}).success, false);
});
test("confirmation markers recognize French and English, deduplicate questions and ignore ordinary text", () => {
  assert.deepEqual(confirmationMarkers("[À confirmer : date ?] [To confirm: employer?] [À confirmer: date ?] [ordinary]"), ["date ?", "employer?"]);
  assert.deepEqual(confirmationMarkers("Built Python tools."), []);
});
test("CV and voice schemas preserve optional confirmation questions while accepting older results", () => {
  const cv = { title: "Engineer", summary: "", experiences: [], skills: [] };
  assert.equal(tailoredCvSchema.parse(cv).confirmations, undefined);
  assert.deepEqual(tailoredCvSchema.parse({ ...cv, confirmations: ["Which team?"] }).confirmations, ["Which team?"]);
  assert.equal(tailoredCvSchema.safeParse({ ...cv, confirmations: [""] }).success, false);
  assert.deepEqual(voiceExperienceSchema.parse({ confirmations: ["Which year?"] }).confirmations, ["Which year?"]);
});
test("generation prompts distinguish questions from supported facts", () => {
  for (const task of ["rewrite_cv", "generate_letter", "structure_experience", "review_experience"] as const) {
    const prompt = buildPrompt({ task, context: "Uncertain date", language: "fr" }).system;
    assert.match(prompt, /Never invent/);
    assert.match(prompt, /confirmation question instead of guessing/);
  }
  assert.match(buildPrompt({ task: "generate_letter", context: "" }).system, /confirmations/);
});
test("export checks flag unresolved questions only for included documents", () => {
  const input = { profile: EMPTY_PROFILE, cvOutdated: false, letterOutdated: false, cvPages: 1, cvConfirmations: ["Confirm role?"], letterText: "[À confirmer : destinataire ?]" };
  const both = preExportWarnings({ ...input, mode: "both" });
  assert.ok(both.some((warning) => warning.id === "letter-confirmations"));
  assert.ok(both.some((warning) => warning.id === "cv-confirmations"));
  assert.equal(preExportWarnings({ ...input, mode: "cv" }).some((warning) => warning.id === "letter-confirmations"), false);
  assert.equal(preExportWarnings({ ...input, mode: "letter" }).some((warning) => warning.id === "cv-confirmations"), false);
});
