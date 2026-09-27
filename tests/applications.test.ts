import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applicationFromRow,
  applicationInputSchema,
  applicationLabel,
  applicationToRow,
  cleanApplicationName,
  emptyApplication,
  hasApplicationContent,
  legacyApplicationColumns,
  summaryFromRow,
} from "../lib/career/applications.ts";

const ID = "00000000-0000-4000-8000-0000000000aa";

test("applications round-trip between the app and database rows", () => {
  const app = {
    ...emptyApplication(ID),
    jobTitle: "Data engineer", company: "Acme", jobOffer: "Kubernetes", cvTheme: "ocean" as const,
    tailoredCv: { title: "Engineer", summary: "", experiences: [{ id: "e1", description: "APIs" }], skills: ["SQL"] },
    tailoredCvKey: "abc", letterText: "Dear team", letterGenerated: true,
    matchReport: { score: 70, verdict: "apply" as const, summary: "", strengths: [], gaps: [], recommendation: "" },
  };
  const row = applicationToRow(applicationInputSchema.parse(app));
  assert.equal(row.job_title, "Data engineer");
  assert.equal(row.cv_theme, "ocean");
  assert.deepEqual(applicationFromRow({ ...row, updated_at: "2026-09-27" }), app);
});

test("the LinkedIn QR setting is stored per application and older rows default to off", () => {
  const row = applicationToRow(applicationInputSchema.parse({ ...emptyApplication(ID), showLinkedinQr: true }));
  assert.equal(row.show_linkedin_qr, true);
  assert.equal(applicationFromRow(row)?.showLinkedinQr, true);
  assert.equal(applicationFromRow({ id: ID })?.showLinkedinQr, false, "a row without the column (before the migration)");
  assert.equal(
    legacyApplicationColumns("id, name, job_title, match_key, show_linkedin_qr"),
    "id, job_title, match_key",
    "the fallback drops columns added by later migrations",
  );
});

test("stored rows are normalized and unusable AI results are dropped", () => {
  const app = applicationFromRow({
    id: ID, job_title: null, cv_theme: "neon", cv_structure: "sidebar", include_cv: null,
    tailored_cv: { title: 5 }, match_report: { score: 500, verdict: "apply" },
  });
  assert.ok(app);
  assert.equal(app.jobTitle, "");
  assert.equal(app.cvTheme, "cobalt");
  assert.equal(app.cvStructure, "sidebar");
  assert.equal(app.includeCv, true);
  assert.equal(app.tailoredCv?.title, "5", "lenient AI schema keeps coercible values");
  assert.equal(app.matchReport, null, "a score outside 0-100 is not shown");
  assert.equal(applicationFromRow({ job_title: "no id" }), null);
});

test("only applications with content are stored; input limits apply", () => {
  assert.equal(hasApplicationContent(emptyApplication(ID)), false);
  assert.equal(hasApplicationContent({ ...emptyApplication(ID), company: "Acme" }), true);
  assert.equal(applicationInputSchema.safeParse({ ...emptyApplication("not-a-uuid") }).success, false);
  assert.equal(applicationInputSchema.safeParse({ ...emptyApplication(ID), cvTheme: "neon" }).success, false);
  assert.equal(applicationInputSchema.safeParse({ ...emptyApplication(ID), letterText: "x".repeat(30001) }).success, false);
  assert.deepEqual(summaryFromRow({ id: ID, job_title: "Dev", company: null, updated_at: "2026-09-27T10:00:00Z" }),
    { id: ID, name: "", jobTitle: "Dev", company: "", updatedAt: "2026-09-27T10:00:00Z" });
});

test("application names: label fallback, cleaning, and limits", () => {
  assert.equal(applicationLabel({ name: "  Data role at Acme ", jobTitle: "Dev", company: "Acme" }), "Data role at Acme");
  assert.equal(applicationLabel({ name: "", jobTitle: "Dev", company: "Acme" }), "Dev — Acme");
  assert.equal(applicationLabel({ name: "", jobTitle: "", company: "" }), "");
  assert.equal(cleanApplicationName("  Data\n engineer  "), "Data engineer");
  assert.equal(cleanApplicationName("x".repeat(200)).length, 120);
  assert.equal(hasApplicationContent({ ...emptyApplication(ID), name: "Named only" }), true);
  assert.equal(applicationInputSchema.safeParse({ ...emptyApplication(ID), name: "x".repeat(121) }).success, false);
  const row = applicationToRow(applicationInputSchema.parse({ ...emptyApplication(ID), name: "Acme" }));
  assert.equal(row.name, "Acme");
  assert.equal(applicationFromRow({ ...row })?.name, "Acme");
});
