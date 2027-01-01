import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { matchSupportFaq } from "../lib/support-faq.ts";
import { buildPrompt } from "../lib/ai/engine.ts";

test("P0-Balance: PointCost supports pending state without subtracting live balance mid-flight", () => {
  const walletSource = readFileSync(resolve(process.cwd(), "components/points-wallet.tsx"), "utf8");
  assert.match(walletSource, /pending\?: boolean/);
  assert.match(walletSource, /if \(pending\)/);
  assert.match(walletSource, /en cours/);

  const workspaceSource = readFileSync(resolve(process.cwd(), "components/career-workspace.tsx"), "utf8");
  assert.match(workspaceSource, /<PointCost action="analyze_job" pending=\{analyzingMatch\}/);
  assert.match(workspaceSource, /pending=\{busy\}/);
});

test("P0-Support: Arabic language and accuracy questions match calibrated FAQ items", () => {
  const langMatch = matchSupportFaq("أحتاج سيرة وخطابًا بالعربية اليوم. ما لغات توليد المستندات المتاحة؟", "fr");
  assert.ok(
    langMatch.related.some((item) => item.id === "supported-languages"),
    "expected supported-languages FAQ in related items for Arabic query",
  );

  const accuracyMatch = matchSupportFaq("هل أقدر أعتمد على الأرقام والشهادات من غير مراجعة؟", "fr");
  assert.ok(
    accuracyMatch.related.some((item) => item.id === "ai-truthfulness"),
    "expected ai-truthfulness FAQ in related items for Arabic query",
  );
});

test("P1-AI: prompts separate eligibility vs tasks, enforce Arabic past-tense verbs, exclude negative notes, and ban negative management judgment", () => {
  const analyze = buildPrompt({ task: "analyze_job", language: "fr", context: "{}" }).system;
  assert.match(analyze, /separate explicit eligibility requirements/i);
  assert.match(analyze, /exact source phrase/i);

  const voice = buildPrompt({ task: "structure_experience", context: "{}" }).system;
  assert.match(voice, /finite past-tense action verbs/i);
  assert.match(voice, /unimplemented ideas or proposals/i);
  assert.match(voice, /Never place negative disclaimers/i);

  const cv = buildPrompt({ task: "rewrite_cv", language: "fr", context: "{}" }).system;
  assert.match(cv, /Never copy internal negative guardrails from notes/i);
  assert.match(cv, /unverifiable derived multipliers/i);

  const letter = buildPrompt({ task: "generate_letter", language: "fr", context: "{}" }).system;
  assert.match(letter, /Never turn the absence of a job requirement/i);
});

test("P1-Layout & RTL: mobile 16px letter editor, text-align start, mobile topbar menu, and unified Export", () => {
  const css = readFileSync(resolve(process.cwd(), "app/globals.css"), "utf8");
  assert.match(css, /\[dir="auto"\][\s\S]*?text-align:\s*start;/);
  assert.match(css, /\.mobile-topbar-more/);
  assert.match(css, /\.letter-editor textarea[\s\S]*?font-size:\s*16px;/);

  const workspace = readFileSync(resolve(process.cwd(), "components/career-workspace.tsx"), "utf8");
  assert.match(workspace, /mobile-topbar-more/);
  assert.match(workspace, /studioStep === "review" && hasJobTarget/);
  assert.match(workspace, /Word \(\.docx\)/);
});

test("P2-Length: Skills search-first collapsed accordions, History/Library collapsible filters, and Showcase single-section accordion", () => {
  const skills = readFileSync(resolve(process.cwd(), "components/skills-list.tsx"), "utf8");
  const toolbarIdx = skills.indexOf('className="skills-toolbar"');
  const dupIdx = skills.indexOf('className="skills-duplicates"');
  assert.ok(toolbarIdx > 0 && dupIdx > toolbarIdx, "skills-toolbar must render before duplicates banner");
  assert.match(skills, /skills-category-accordion/);

  const library = readFileSync(resolve(process.cwd(), "components/document-library.tsx"), "utf8");
  assert.match(library, /filters-collapsible/);

  const sections = readFileSync(resolve(process.cwd(), "components/directory-sections.tsx"), "utf8");
  assert.match(sections, /activeSectionIndex/);
  assert.match(sections, /const isOpen = openIndex === n;/);
});
