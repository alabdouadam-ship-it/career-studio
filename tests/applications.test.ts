import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applicationFromRow,
  adaptDocumentsToOffer,
  documentsWithoutOffer,
  applicationInputSchema,
  applicationLabel,
  applicationToRow,
  cleanApplicationName,
  emptyApplication,
  hasApplicationContent,
  hasJobTarget,
  summaryOf,
  legacyApplicationColumns,
  summaryFromRow,
  withoutColumn,
  isMissingColumn,
} from "../lib/career/applications.ts";

const ID = "00000000-0000-4000-8000-0000000000aa";

test("removing an offer retains each document selection and content in a separately saveable dossier", () => {
  for (const [includeCv, includeLetter] of [[true,false],[false,true],[true,true]]) {
    const source = { ...emptyApplication(ID), name: "Original dossier", jobTitle: "Engineer", company: "Acme", jobOffer: "Target job", includeCv, includeLetter,
      cvInstructions: "Keep my projects", letterInstructions: "Use a personal tone", cvTheme: "forest" as const, cvStructure: "sidebar" as const,
      includeImportedText: true, showLinkedinQr: true, letterText: "Dear Acme, my edited letter", letterGenerated: true, letterKey: "old-letter", tailoredCvKey: "old-cv",
      tailoredCv: { title: "My CV", summary: "Edited summary", experiences: [], skills: [], experienceOrder: "relevance" as const },
      matchReport: { scoreExplanation: "", checks: [], score: 70, verdict: "apply" as const, summary: "", strengths: [], gaps: [], recommendation: "" }, matchKey: "old-match" };
    const before = structuredClone(source);
    const copy = documentsWithoutOffer(source, "00000000-0000-4000-8000-0000000000cc");
    assert.deepEqual(copy, { ...source, id: "00000000-0000-4000-8000-0000000000cc", name: "", jobTitle: "", company: "", jobOffer: "", matchReport: null, matchKey: "" });
    assert.deepEqual(source, before);
    assert.equal(hasJobTarget(copy), false);
    assert.equal(hasApplicationContent(copy), true);
    assert.equal(summaryOf(copy).hasDocuments, true);
    assert.deepEqual(applicationFromRow(applicationToRow(applicationInputSchema.parse(copy))), copy);
    // Old generation keys must remain so detaching the offer cannot make stale content look current.
    assert.equal(copy.tailoredCvKey, source.tailoredCvKey);
    assert.equal(copy.letterKey, source.letterKey);
  }
});

test("adapting documents changes only the offer and preserves CV-only, letter-only and combined drafts", () => {
  const target = { ...emptyApplication("00000000-0000-4000-8000-0000000000bb"), jobTitle: "Engineer", company: "Target company", jobOffer: "The target offer", cvInstructions: "Old target vision", letterText: "Existing target letter", matchKey: "target-match" };
  const targetBefore = structuredClone(target);
  for (const [includeCv, includeLetter] of [[true,false],[false,true],[true,true]]) {
    const source = { ...emptyApplication(ID), includeCv, includeLetter, name: "My original", cvInstructions: "Emphasize Python", letterInstructions: "A personal tone", cvTheme: "forest" as const, cvStructure: "sidebar" as const, includeImportedText: true, showLinkedinQr: true, letterText: "My edited letter", letterGenerated: true, letterKey: "old-letter", tailoredCvKey: "old-cv", tailoredCv: { title: "My title", summary: "My edited summary", experiences: [], skills: [], experienceOrder: "recent" as const } };
    const before = structuredClone(source);
    const copy = adaptDocumentsToOffer(source, target, "00000000-0000-4000-8000-0000000000cc");
    assert.deepEqual(copy, { ...source, id: "00000000-0000-4000-8000-0000000000cc", name: "", jobTitle: target.jobTitle, company: target.company, jobOffer: target.jobOffer, matchReport: target.matchReport, matchKey: target.matchKey });
    assert.deepEqual(source, before);
    assert.deepEqual(target, targetBefore);
    assert.equal(applicationInputSchema.safeParse(copy).success, true);
    assert.deepEqual(applicationFromRow(applicationToRow(copy)), copy);
  }
});

test("applications round-trip between the app and database rows", () => {
  const app = {
    ...emptyApplication(ID),
    jobTitle: "Data engineer", company: "Acme", jobOffer: "Kubernetes", cvTheme: "ocean" as const,
    tailoredCv: { title: "Engineer", summary: "", experiences: [{ id: "e1", description: "APIs" }], skills: ["SQL"] },
    tailoredCvKey: "abc", letterText: "Dear team", letterGenerated: true,
    matchReport: { scoreExplanation: "", checks: [], score: 70, verdict: "apply" as const, summary: "", strengths: [], gaps: [], recommendation: "" },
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

test("the document language is stored per application, independent of the interface, and older data defaults to French", () => {
  assert.equal(emptyApplication(ID).documentLanguage, "fr");
  assert.equal(emptyApplication(ID, "en").documentLanguage, "en", "a new application starts in the interface language");
  const row = applicationToRow(applicationInputSchema.parse({ ...emptyApplication(ID), documentLanguage: "en" }));
  assert.equal(row.document_language, "en");
  assert.equal(applicationFromRow(row)?.documentLanguage, "en");
  assert.equal(applicationFromRow({ id: ID })?.documentLanguage, "fr", "a row without the column (before the migration)");
  assert.equal(applicationFromRow({ id: ID, document_language: "de" })?.documentLanguage, "fr", "an unknown language is not used");
  const { documentLanguage: _omitted, ...queued } = emptyApplication(ID);
  void _omitted;
  assert.equal(applicationInputSchema.parse(queued).documentLanguage, "fr", "saves queued before the field existed still parse");
  assert.equal(applicationInputSchema.safeParse({ ...emptyApplication(ID), documentLanguage: "de" }).success, false);
  assert.equal(legacyApplicationColumns("id, name, show_linkedin_qr, document_language"), "id");
  assert.equal(withoutColumn("id, name, show_linkedin_qr, document_language", "document_language"), "id, name, show_linkedin_qr", "only the newest column is dropped first");
  assert.equal(isMissingColumn({ code: "PGRST204" }) && isMissingColumn({ code: "42703" }) && !isMissingColumn({ code: "23505" }) && !isMissingColumn(null), true);
  // Adapting documents to another offer keeps their language.
  assert.equal(adaptDocumentsToOffer({ ...emptyApplication(ID), documentLanguage: "en" }, emptyApplication("00000000-0000-4000-8000-0000000000bb"), ID).documentLanguage, "en");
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
    { id: ID, name: "", jobTitle: "Dev", company: "", updatedAt: "2026-09-27T10:00:00Z", hasTarget: true, hasDocuments: false, hasCv: false, hasLetter: false });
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

test("general document drafts are saved without becoming job applications", () => {
  const draft = { ...emptyApplication(ID), cvInstructions: "Keep it concise", includeLetter: false };
  assert.equal(hasApplicationContent(draft), true);
  assert.equal(hasJobTarget(draft), false);
  assert.equal(summaryOf(draft).hasTarget, false);
  assert.equal(hasJobTarget({ ...draft, jobOffer: "Job description without title" }), true);
  const restored = applicationFromRow(applicationToRow(draft));
  assert.ok(restored);
  assert.equal(restored.cvInstructions, draft.cvInstructions);
  assert.equal(hasJobTarget(restored), false);
  assert.equal(summaryFromRow({ id: ID, job_offer: "Offer only" })?.hasTarget, true);
});

import { documentMatches, evaluatedOffers } from "../lib/career/library.ts";
import { readWorkspaceRoute, workspaceRouteUrl } from "../lib/career/navigation.ts";
test("document search includes the displayed fallback and distinguishes document types", () => {
  const draft = summaryOf(emptyApplication(ID));
  assert.equal(documentMatches(draft, "sans offre", "Documents sans offre"), true);
  assert.equal(documentMatches(draft, "absent", "Documents sans offre"), false);
  assert.equal(documentMatches({ ...draft, hasLetter: true }, "lettre", "Documents sans offre"), true);
});
test("evaluated offers use the current dossier identity and retain only the latest analysis", () => {
  const app = summaryOf({ ...emptyApplication(ID), name: "Acme — Engineer", jobOffer: "Description" });
  const base = { id: "old", applicationId: ID, kind: "match_report" as const, createdAt: "2026-09-01", jobTitle: "", company: "", score: 70, verdict: null, method: "ai" as const };
  const offers = evaluatedOffers([base, { ...base, id: "new", createdAt: "2026-09-30" }], [app]);
  assert.equal(offers.length, 1); assert.equal(offers[0].id, "new"); assert.equal(offers[0].title, "Acme — Engineer");
});
test("workspace URLs restore known sections and steps without adding profile data", () => {
  assert.deepEqual(readWorkspaceRoute("?view=create&step=review", "offer"), { view: "create", step: "review" });
  assert.deepEqual(readWorkspaceRoute("?view=invalid&step=invalid", "documents"), { view: "overview", step: "documents" });
  assert.equal(workspaceRouteUrl("https://example.test/?view=create&step=offer", { view: "experience", step: "review" }), "/?view=experience");
});

test("document metadata identifies manually edited CVs without relying on a generation key", () => {
  const row = { id: ID, name: "Draft", cv_title: "", tailored_cv_key: "", letter_generated: false };
  assert.equal(summaryFromRow(row)?.hasCv, true);
  assert.equal(summaryFromRow({ ...row, cv_title: null, tailored_cv_key: "old-key" })?.hasCv, false);
  assert.equal(summaryFromRow({ ...row, cv_title: null, letter_generated: true })?.hasLetter, true);
});

 test("workspace dossier links preserve identity and strip it outside the studio", () => {
  assert.deepEqual(readWorkspaceRoute(`?view=create&step=review&dossier=${ID}`, "offer"), { view: "create", step: "review", applicationId: ID });
  assert.deepEqual(readWorkspaceRoute("?view=create&dossier=invalid", "offer"), { view: "create", step: "offer" });
  assert.equal(workspaceRouteUrl("https://example.test/", { view: "create", step: "documents", applicationId: ID }), `/?view=create&step=documents&dossier=${ID}`);
  assert.equal(workspaceRouteUrl(`https://example.test/?view=create&step=review&dossier=${ID}`, { view: "sharing", step: "review", applicationId: ID }), "/?view=sharing");
});

 test("CV layout survives saving, reopening and independent adaptation; invalid sizes are rejected",async()=>{
 const {DEFAULT_CV_LAYOUT}=await import("../lib/career/cv-layout.ts");
 const app={...emptyApplication(ID),cvLayout:{...DEFAULT_CV_LAYOUT,font:"georgia" as const,size:12}};
 assert.deepEqual(applicationFromRow(applicationToRow(applicationInputSchema.parse(app)))?.cvLayout,app.cvLayout);
 assert.deepEqual(documentsWithoutOffer(app,"copy").cvLayout,app.cvLayout);
 assert.equal(applicationInputSchema.safeParse({...app,cvLayout:{...app.cvLayout,size:3}}).success,false);
 assert.equal(applicationFromRow({...applicationToRow(app),cv_layout:{font:"malformed"}})?.cvLayout,undefined);
 });

test("workspace restores the selected letter and removes document state outside the studio", () => {
 const route = readWorkspaceRoute(`?view=create&step=review&dossier=${ID}&document=letter`, "offer");
 assert.equal(route.document,"letter");
 const url = workspaceRouteUrl("https://example.test/",route);
 assert.equal(readWorkspaceRoute(url.slice(url.indexOf("?")),"offer").document,"letter");
 assert.equal(readWorkspaceRoute("?view=create&document=unknown","offer").document,undefined);
 assert.equal(workspaceRouteUrl("https://example.test"+url,{...route,view:"documents"}),"/?view=documents");
});
