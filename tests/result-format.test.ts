import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatOperationResult } from "../lib/points/result-format.ts";

describe("formatOperationResult — readable History 'View result' formatting", () => {
  it("formats analyze_job cleanly in EN and FR without exposing raw JSON or internal keys", () => {
    const sample = {
      text: JSON.stringify({
        score: 93,
        verdict: "apply",
        summary: "Your profile aligns directly with the requirements for the Lead Tech C# role at Infotel in Tours.",
        strengths: [
          {
            point: "Meets the educational qualification required by the employer",
            evidence: "Holds a Bac+5 in Information Systems and Engineering from ISSAT (2009).",
          },
        ],
        gaps: [],
        recommendation: "Apply directly and highlight your .NET Tech Lead experience.",
        scoreExplanation: "All mandatory eligibility requirements are confirmed.",
        checks: [
          {
            point: "Experience with Azure DevOps for continuous integration",
            question: "Do you have practical experience using Azure DevOps for CI/CD?",
            importance: "preferred",
            sourceQuote: "Environnement technique : C#, .NET Core, SQL, SQL Server, Azure DevOps.",
          },
        ],
      }),
    };

    const en = formatOperationResult("analyze_job", sample, "en");
    assert.equal(en.filename, "offer-analysis.txt");
    assert.deepEqual(
      en.badges.map((b) => b.label),
      ["Score: 93 / 100", "Apply"],
    );
    assert.ok(en.sections.some((s) => s.heading === "Summary" && s.body?.includes("Infotel")));
    assert.ok(en.sections.some((s) => s.heading === "Strengths" && s.items?.length === 1));
    assert.ok(en.sections.some((s) => s.heading === "Points to verify" && s.items?.[0]?.detail?.includes("Azure DevOps")));
    assert.ok(!en.sections.some((s) => s.heading === "Gaps"), "Empty gaps section should be omitted");
    assert.doesNotMatch(en.plainText, /"score"|"verdict"|"sourceQuote"|"scoreExplanation"|\{"/);

    const fr = formatOperationResult("analyze_job", sample, "fr");
    assert.equal(fr.filename, "analyse-offre.txt");
    assert.deepEqual(
      fr.badges.map((b) => b.label),
      ["Score : 93 / 100", "Postuler"],
    );
    assert.ok(fr.sections.some((s) => s.heading === "Synthèse"));
  });

  it("formats rewrite_cv without leaking internal experience UUIDs", () => {
    const uuid = "11111111-2222-3333-4444-555555555555";
    const res = formatOperationResult(
      "rewrite_cv",
      {
        text: JSON.stringify({
          title: "Lead Tech .NET",
          summary: "Experienced .NET architect.",
          experiences: [{ id: uuid, role: "Lead Developer", description: "Designed C# microservices." }],
          skills: ["C#", ".NET Core", "SQL Server"],
          confirmations: ["Confirm Azure DevOps usage."],
        }),
      },
      "en",
    );

    assert.equal(res.subtitle, "Lead Tech .NET");
    assert.equal(res.filename, "generated-cv.txt");
    assert.ok(!res.plainText.includes(uuid), "Internal experience UUID must never appear in formatted output");
    assert.ok(res.plainText.includes("Lead Developer"));
    assert.ok(res.plainText.includes("C#, .NET Core, SQL Server"));
  });

  it("formats generate_letter for both structured JSON and legacy plain text", () => {
    const structured = formatOperationResult(
      "generate_letter",
      { text: JSON.stringify({ letterText: "Dear Hiring Team,\n\nI am excited to apply.", confirmations: ["Verify start date."] }) },
      "en",
    );
    assert.equal(structured.filename, "cover-letter.txt");
    assert.ok(structured.plainText.includes("Dear Hiring Team,"));
    assert.doesNotMatch(structured.plainText, /"letterText"/);

    const legacy = formatOperationResult("generate_letter", { text: "Madame, Monsieur,\n\nJe candidate." }, "fr");
    assert.equal(legacy.filename, "lettre-motivation.txt");
    assert.ok(legacy.plainText.includes("Madame, Monsieur,"));
  });

  it("formats prepare_interview, interview_report, extract_profile, structure_experience, review_experience, contextualize_transcript, and transcribe", () => {
    const interview = formatOperationResult(
      "prepare_interview",
      {
        text: JSON.stringify({
          introduction: "Focus on architecture.",
          questions: [{ question: "How do you scale .NET?", evidence: "Tde-Transdata", guidance: "Use STAR." }],
          askRecruiter: ["What does the team roadmap look like?"],
          confirmations: [],
        }),
      },
      "en",
    );
    assert.ok(interview.plainText.includes("1. How do you scale .NET?"));

    const report = formatOperationResult("interview_report", { text: JSON.stringify({ text: "Strong technical alignment." }) }, "en");
    assert.ok(report.plainText.includes("Strong technical alignment."));
    assert.doesNotMatch(report.plainText, /"text"/);

    const extracted = formatOperationResult(
      "extract_profile",
      {
        text: JSON.stringify({
          profile: { name: "Alice Martin", title: "QA Lead", summary: "10 years in QA." },
          experiences: [{ role: "QA Lead", company: "Acme", startDate: "2022", current: true, description: "Led QA team." }],
          education: [{ qualification: "MSc CS", institution: "Lyon 1", details: "" }],
          skills: [{ name: "Playwright" }, { name: "SQL" }],
        }),
      },
      "fr",
    );
    assert.equal(extracted.subtitle, "Alice Martin — QA Lead");
    assert.ok(extracted.plainText.includes("Playwright, SQL"));

    const structuredExp = formatOperationResult(
      "structure_experience",
      {
        text: JSON.stringify({
          role: "Backend Engineer",
          company: "Delta",
          location: "Lyon",
          startDate: "2023",
          endDate: "2025",
          current: false,
          description: "Built Node.js APIs.",
          skills: ["Node.js", "PostgreSQL"],
        }),
      },
      "en",
    );
    assert.equal(structuredExp.subtitle, "Backend Engineer — Delta");
    assert.ok(structuredExp.badges.some((b) => b.label === "2023 – 2025"));

    const review = formatOperationResult(
      "review_experience",
      {
        text: JSON.stringify({
          assessment: "needs_detail",
          explanation: "Add concrete scope.",
          strengths: ["Clear role"],
          improvements: ["Clarify team size"],
          questions: ["How many engineers?"],
          description: "Improved description.",
        }),
      },
      "fr",
    );
    assert.ok(review.badges.some((b) => b.label === "À préciser"));

    const cleaned = formatOperationResult(
      "contextualize_transcript",
      { text: JSON.stringify({ text: "Cleaned transcript.", uncertainties: [{ text: "K8s", question: "Did you mean Kubernetes?" }] }) },
      "en",
    );
    assert.ok(cleaned.plainText.includes("Cleaned transcript."));
    assert.ok(cleaned.plainText.includes("Did you mean Kubernetes?"));

    const audio = formatOperationResult("transcribe", { text: "Spoken experience text." }, "fr");
    assert.ok(audio.plainText.includes("Spoken experience text."));
  });

  it("never dumps raw JSON braces for unrecognized objects", () => {
    const unknown = formatOperationResult("unknown_action", { text: JSON.stringify({ id: "abc", token: "secret", note: "Readable note" }) }, "en");
    assert.ok(unknown.plainText.includes("Readable note"));
    assert.ok(!unknown.plainText.includes("secret"));
    assert.doesNotMatch(unknown.plainText, /\{|\}/);
  });
});
