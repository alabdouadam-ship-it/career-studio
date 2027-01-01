import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  applicationFromRow,
  applicationInputSchema,
  applicationToRow,
  canonicalApplicationJson,
  emptyApplication,
} from "../lib/career/applications.ts";
import { historyEntryFromRow, historyInputSchema, historyToRow } from "../lib/career/history.ts";
import { preExportWarnings } from "../lib/career/pre-export.ts";
import { EMPTY_PROFILE } from "../lib/career/types.ts";
import { jobMatchSchema } from "../lib/ai/schemas.ts";
import { buildPrompt } from "../lib/ai/engine.ts";
import { buildSupportKnowledgePrompt } from "../lib/support-faq.ts";

test("P0-01: letterConfirmations persist across Application schema, DB row mapping, history, canonical JSON, and pre-export warnings", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const base = emptyApplication(id, "fr");
  const withQuestions = {
    ...base,
    jobTitle: "Développeur C++ scientifique",
    company: "Optique Boréale QA",
    letterText: "Madame, Monsieur,\n\nJe soumets ma candidature chez Optique Boréale QA.",
    letterGenerated: true,
    letterKey: "k1",
    letterConfirmations: [
      "Confirmez-vous la certification NVIDIA DLI obligatoire dès la prise de poste ?",
    ],
  };

  // Schema + DB row round-trip
  const parsed = applicationInputSchema.parse(withQuestions);
  assert.deepEqual(parsed.letterConfirmations, withQuestions.letterConfirmations);
  const row = applicationToRow(parsed);
  assert.deepEqual(row.letter_confirmations, withQuestions.letterConfirmations);
  const restored = applicationFromRow(row);
  assert.ok(restored);
  assert.deepEqual(restored.letterConfirmations, withQuestions.letterConfirmations);
  assert.equal(restored.letterText.includes("À confirmer"), false, "letterText stays clean");

  // Canonical JSON distinguishes resolved vs unresolved confirmations for cross-tab sync
  const resolved = { ...withQuestions, letterConfirmations: [] };
  assert.notEqual(canonicalApplicationJson(withQuestions), canonicalApplicationJson(resolved));

  // History entry round-trip
  const hInput = historyInputSchema.parse({
    id: "22222222-2222-4222-8222-222222222222",
    kind: "letter",
    method: "ai",
    text: withQuestions.letterText,
    confirmations: withQuestions.letterConfirmations,
  });
  const hRow = historyToRow(hInput, withQuestions);
  const hRestored = historyEntryFromRow({ ...hRow, created_at: "2027-01-01T10:00:00Z" });
  assert.ok(hRestored);
  assert.deepEqual(hRestored.letterConfirmations, withQuestions.letterConfirmations);

  // Pre-export check flags persisted letterConfirmations even when letterText is clean
  const warnings = preExportWarnings({
    mode: "letter",
    profile: { ...EMPTY_PROFILE, name: "Camille Test", email: "c@example.test", phone: "+33600000000", location: "Tours" },
    cvOutdated: false,
    letterOutdated: false,
    cvPages: 1,
    letterText: restored.letterText,
    letterConfirmations: restored.letterConfirmations,
    company: "Optique Boréale QA",
  });
  const confirmWarning = warnings.find((w) => w.id === "letter-confirmations");
  assert.ok(confirmWarning);
  assert.ok(confirmWarning.detail?.value.includes("NVIDIA DLI"));

  // Legacy application row without letter_confirmations column defaults safely to []
  const legacyRow = { ...row };
  delete (legacyRow as Record<string, unknown>).letter_confirmations;
  const legacyApp = applicationFromRow(legacyRow);
  assert.ok(legacyApp);
  assert.deepEqual(legacyApp.letterConfirmations, []);
});

test("P0-02: History list CSS constrains grid track with minmax(0, 1fr) and wraps titles/actions cleanly", () => {
  const css = readFileSync(resolve(process.cwd(), "app/globals.css"), "utf8");
  assert.match(css, /\.history-list\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(css, /\.history-line\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/);
  assert.match(css, /\.history-offer-head\s*\{[^}]*flex-direction:\s*column;/);
  assert.match(css, /\.application-next-action\s*\{[^}]*min-width:\s*0;/);
});

test("P1-01, P1-04, P2-01: AI prompts enforce evidence/frequency/reach guardrails, single-year date clarity, and Arabic support dir=auto", () => {
  const letter = buildPrompt({ task: "generate_letter", language: "fr", context: "{}" }).system;
  assert.match(letter, /Preserve who did what, the scope of each metric/i);
  assert.match(letter, /Never upgrade product reach/i);
  assert.match(letter, /Vary the opening angle/i);

  const voice = buildPrompt({ task: "structure_experience", context: "{}" }).system;
  assert.match(voice, /A known working year alone NEVER establishes a start date or an end date/i);
  assert.match(voice, /Never treat an empty or unknown end date as ongoing/i);
  assert.match(voice, /redundant Arabic synonym doublets/i);

  const supportPrompt = buildSupportKnowledgePrompt("fr", []);
  assert.match(supportPrompt, /خطاب التقديم/);

  const supportUi = readFileSync(resolve(process.cwd(), "components/support-help-center.tsx"), "utf8");
  assert.match(supportUi, /ref=\{chatInputRef\}[\s\S]*?dir="auto"/);
  assert.match(supportUi, /<p key=\{idx\} dir="auto">/);
});

test("P1-02: jobMatchSchema separates required vs preferred undocumented checks with sourceQuote and stays backward-compatible", () => {
  const parsed = jobMatchSchema.parse({
    score: 75,
    verdict: "prepare_then_apply",
    summary: "Bonne adéquation.",
    strengths: [{ point: "C++ et SQL", evidence: "Expérience ISSAT" }],
    gaps: [],
    recommendation: "Confirmez la certification avant envoi.",
    checks: [
      {
        point: "Certification NVIDIA DLI",
        question: "Détenez-vous la certification NVIDIA DLI ?",
        importance: "required",
        sourceQuote: "Certification NVIDIA DLI obligatoire dès la prise de poste",
      },
      {
        point: "CUDA",
        question: "Avez-vous une expérience CUDA ?",
        importance: "preferred",
        sourceQuote: "CUDA souhaité, non obligatoire",
      },
    ],
  });
  assert.equal(parsed.checks[0].importance, "required");
  assert.equal(parsed.checks[0].sourceQuote, "Certification NVIDIA DLI obligatoire dès la prise de poste");
  assert.equal(parsed.checks[1].importance, "preferred");

  // Legacy saved report without importance or sourceQuote still parses cleanly
  const legacy = jobMatchSchema.parse({
    score: 80,
    verdict: "apply",
    summary: "Ok",
    strengths: [],
    gaps: [],
    recommendation: "Apply",
    checks: [{ point: "Permis B", question: "Avez-vous le permis B ?" }],
  });
  assert.equal(legacy.checks[0].importance, "preferred");
  assert.equal(legacy.checks[0].sourceQuote, "");
});

test("P2-02: Export trigger raises font-size to >= 13.5px with 44px min-height and labels active Word tab clearly", () => {
  const css = readFileSync(resolve(process.cwd(), "app/globals.css"), "utf8");
  assert.match(css, /\.studio-export-trigger\s*\{[^}]*font-size:\s*13\.5px/);
  assert.match(css, /\.studio-export-trigger\s*\{[^}]*min-height:\s*44px/);

  const workspace = readFileSync(resolve(process.cwd(), "components/career-workspace.tsx"), "utf8");
  assert.match(workspace, /CV actif/);
  assert.match(workspace, /Lettre active/);
  assert.match(workspace, /non générée/);
});
