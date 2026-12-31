import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSharedCv, DEFAULT_SHARE_OPTIONS, sharedCvSchema, shareSettingsSchema, shareStatus, snapshotFingerprint, usesApplication, type ShareSettings } from "../lib/career/sharing.ts";
import { EMPTY_DATA, type CareerData } from "../lib/career/types.ts";

const display = { locale: "fr" as const, theme: "cobalt", structure: "single", linkedinQr: true };

test("licence disclosure is opt-in for shared CVs and excluded from letters",()=>{
 const data={...EMPTY_DATA,profile:{...EMPTY_DATA.profile,drivingLicense:"B"}};
 assert.equal(buildSharedCv(data,DEFAULT_SHARE_OPTIONS,display,null).profile.drivingLicense,"");
 assert.equal(buildSharedCv(data,{...DEFAULT_SHARE_OPTIONS,drivingLicense:true},display,null).profile.drivingLicense,"B");
 assert.equal(buildSharedCv(data,{...DEFAULT_SHARE_OPTIONS,drivingLicense:true},display,null,"letter","Hello").profile.drivingLicense,"");
 const legacyOptions={...DEFAULT_SHARE_OPTIONS} as Partial<typeof DEFAULT_SHARE_OPTIONS>;
 delete legacyOptions.drivingLicense;
 assert.equal(shareSettingsSchema.parse({documentMode:"cv",kind:"general",options:legacyOptions,display,applicationId:null}).options.drivingLicense,false);
});
function fixture(): CareerData {
  return { ...EMPTY_DATA, profile: { ...EMPTY_DATA.profile, name: "Ada", phone: "private-phone", linkedin: "ada", email: "ada@example.com" },
    importedText: "private-source", importedFileName: "private-file", unassignedText: "private-unassigned",
    experiences: [2020, 2024].map((year) => ({ id: String(year), role: "Developer", company: "Example", location: "Paris", startDate: String(year), endDate: String(year + 1), current: false, description: "Original", notes: "private-notes", sourceImportId: "private-id", skills: ["private-link"] })),
    skills: [{ id: "private-skill-id", name: "Python", category: "Programming", notes: "private-skill-note" }],
    hobbies: [{ id: "visible", name: "Reading", details: "", showOnCv: true }, { id: "hidden", name: "private-hobby", details: "", showOnCv: false }],
  };
}
test("public snapshot excludes private metadata, source text and unchecked contact fields", () => {
  const data = fixture();
  const result = buildSharedCv(data, { ...DEFAULT_SHARE_OPTIONS, linkedin: false }, display, null);
  assert.equal(JSON.stringify(result).includes("private"), false);
  assert.equal(result.linkedinQr, false);
  assert.deepEqual(result.hobbies, []);
  assert.equal(result.experiences[0].id, "e0");
  data.profile.name = "Changed";
  data.experiences[0].description = "Changed";
  assert.equal(result.profile.name, "Ada");
  assert.equal(result.experiences[0].description, "Original");
});
test("selected hobbies still respect individual CV visibility and excluded sections are empty", () => {
  const result = buildSharedCv(fixture(), { ...DEFAULT_SHARE_OPTIONS, hobbies: true, experiences: false, skills: false }, display, null);
  assert.deepEqual(result.hobbies.map((h) => h.name), ["Reading"]);
  assert.deepEqual(result.experiences, []);
  assert.deepEqual(result.skills, []);
});
test("tailored snapshot preserves rewritten text, chosen order and matched skills", () => {
  const tailored = { title: "Engineer", summary: "Tailored", experiences: [{ id: "2020", description: "Rewritten" }, { id: "2024", description: "Recent" }, { id: "deleted", description: "Missing" }], skills: ["PYTHON", "Unknown"] };
  const relevant = buildSharedCv(fixture(), DEFAULT_SHARE_OPTIONS, display, tailored);
  assert.equal(relevant.profile.title, "Engineer");
  assert.deepEqual(relevant.experiences.map((e) => e.description), ["Rewritten", "Recent"]);
  assert.deepEqual(relevant.skills.map((s) => s.name), ["Python"]);
  const recent = buildSharedCv(fixture(), DEFAULT_SHARE_OPTIONS, display, { ...tailored, experienceOrder: "recent" });
  assert.deepEqual(recent.experiences.map((e) => e.description), ["Recent", "Rewritten"]);
});
test("server validation strips unknown nested properties and rejects invalid display settings", () => {
  const snapshot = buildSharedCv(fixture(), DEFAULT_SHARE_OPTIONS, display, null);
  const parsed = sharedCvSchema.parse({ ...snapshot, owner: "private", profile: { ...snapshot.profile, notes: "private" } });
  assert.equal(JSON.stringify(parsed).includes("private"), false);
  assert.equal(sharedCvSchema.safeParse({ ...snapshot, theme: "invalid" }).success, false);
});

test("old CV snapshots remain valid without the new document fields", () => {
  const snapshot = buildSharedCv(fixture(), DEFAULT_SHARE_OPTIONS, display, null);
  const legacy = { ...snapshot } as Partial<typeof snapshot>;
  delete legacy.documentMode;
  delete legacy.letter;
  const result = sharedCvSchema.parse(legacy);
  assert.equal(result.documentMode, "cv");
  assert.equal(result.letter, "");
  assert.equal(result.experiences.length, 2);
});

test("letter-only snapshots exclude CV content and respect contact choices", () => {
  const result = buildSharedCv(fixture(), { ...DEFAULT_SHARE_OPTIONS, email: false }, display, null, "letter", "Dear recruiter,\n\nMy letter.");
  assert.equal(result.documentMode, "letter");
  assert.equal(result.letter, "Dear recruiter,\n\nMy letter.");
  assert.deepEqual(result.experiences, []);
  assert.deepEqual(result.skills, []);
  assert.equal(result.profile.name, "Ada");
  assert.equal(result.profile.email, "");
  assert.equal(result.profile.phone, "");
  assert.equal(result.profile.linkedin, "");
  assert.equal(result.profile.summary, "");
  assert.equal(result.linkedinQr, false);
});

test("both includes a frozen letter; CV only strips it; empty letters are rejected", () => {
  const both = buildSharedCv(fixture(), DEFAULT_SHARE_OPTIONS, display, null, "both", "My letter");
  assert.equal(both.letter, "My letter");
  assert.equal(both.experiences.length, 2);
  assert.equal(buildSharedCv(fixture(), DEFAULT_SHARE_OPTIONS, display, null, "cv", "Do not share").letter, "");
  for (const mode of ["letter", "both"] as const) {
    assert.equal(sharedCvSchema.safeParse({ ...both, documentMode: mode, letter: "  " }).success, false);
  }
  assert.equal(sharedCvSchema.parse({ ...both, documentMode: "letter" }).experiences.length, 0);
  assert.equal(sharedCvSchema.parse({ ...both, documentMode: "cv" }).letter, "");
});

const APP = "00000000-0000-4000-8000-0000000000aa";
const OTHER = "00000000-0000-4000-8000-0000000000bb";
/** A link as published from the given settings and documents. */
function published(settings: ShareSettings, data: CareerData, tailored: Parameters<typeof buildSharedCv>[3], letter = "") {
  const snapshot = buildSharedCv(data, settings.options, settings.display, settings.kind === "tailored" ? tailored : null, settings.documentMode, letter);
  return { settings, fingerprint: snapshotFingerprint(snapshot) };
}
const general: ShareSettings = { documentMode: "cv", kind: "general", options: DEFAULT_SHARE_OPTIONS, display: { locale: "fr", theme: "cobalt", structure: "single", linkedinQr: false }, applicationId: null };

test("a published link is current until the documents it shows change", () => {
  const data = fixture();
  const share = published(general, data, null);
  const current = { data, applicationId: APP, tailored: null, letter: "" };
  assert.equal(shareStatus(share, current).state, "current");
  // Private fields and fields left out of the link do not count as changes.
  assert.equal(shareStatus(share, { ...current, data: { ...data, importedText: "new private text", profile: { ...data.profile, phone: "new-phone" } } }).state, "current");
  const changed = shareStatus(share, { ...current, data: { ...data, profile: { ...data.profile, name: "Ada Lovelace" } } });
  assert.equal(changed.state, "changed");
  if (changed.state !== "changed") return;
  assert.equal(changed.snapshot.profile.name, "Ada Lovelace", "the update publishes the current documents");
  assert.deepEqual(changed.settings, general, "with the link's own settings");
  assert.equal(sharedCvSchema.safeParse(changed.snapshot).success, true);
  // The same documents always give the same fingerprint, whatever the object came from.
  assert.equal(snapshotFingerprint(sharedCvSchema.parse(JSON.parse(JSON.stringify(changed.snapshot)))), snapshotFingerprint(changed.snapshot));
});

test("the general CV is compared from any application; tailored CVs and letters only from their own", () => {
  const data = fixture();
  const tailored = { title: "Engineer", summary: "Tailored", experiences: [{ id: "2020", description: "Rewritten" }], skills: ["Python"] };
  assert.equal(shareStatus(published(general, data, null), { data, applicationId: OTHER, tailored, letter: "Other letter" }).state, "current");
  const tailoredSettings: ShareSettings = { ...general, kind: "tailored", applicationId: APP };
  const tailoredShare = published(tailoredSettings, data, tailored);
  assert.equal(shareStatus(tailoredShare, { data, applicationId: APP, tailored, letter: "" }).state, "current");
  assert.equal(shareStatus(tailoredShare, { data, applicationId: OTHER, tailored: null, letter: "" }).state, "other-application");
  assert.equal(shareStatus(tailoredShare, { data, applicationId: APP, tailored: { ...tailored, summary: "Edited" }, letter: "" }).state, "changed");
  const letterSettings: ShareSettings = { ...general, documentMode: "letter", applicationId: APP };
  const letterShare = published(letterSettings, data, null, "Dear Globex");
  assert.equal(shareStatus(letterShare, { data, applicationId: APP, tailored: null, letter: "Dear Globex" }).state, "current");
  assert.equal(shareStatus(letterShare, { data, applicationId: APP, tailored: null, letter: "Dear Initech" }).state, "changed");
  assert.equal(shareStatus(letterShare, { data, applicationId: APP, tailored: null, letter: "  " }).state, "invalid", "an emptied letter cannot be published");
});

test("links from before settings were stored only show their date; stored settings are validated", () => {
  assert.equal(shareStatus({ settings: null, fingerprint: "" }, { data: fixture(), applicationId: APP, tailored: null, letter: "" }).state, "legacy");
  assert.equal(shareSettingsSchema.safeParse({}).success, false);
  assert.equal(shareSettingsSchema.safeParse({ ...general, display: { ...general.display, theme: "neon" } }).success, false);
  assert.equal(shareSettingsSchema.safeParse(general).success, true);
  assert.equal(usesApplication({ documentMode: "cv", kind: "general" }), false);
  assert.equal(usesApplication({ documentMode: "both", kind: "general" }), true);
});

test("a shared version keeps the document language, not the interface language", () => {
  const snapshot = buildSharedCv(fixture(), DEFAULT_SHARE_OPTIONS, { ...display, locale: "en" }, null);
  assert.equal(snapshot.locale, "en");
});

import {sharedToken,importCv,importJob} from "../lib/shared-import.ts";
test("shared imports accept only matching same-origin links and never arbitrary fetch URLs",()=>{
 const token="a".repeat(64),origin="https://career.example";
 assert.equal(sharedToken(origin+"/cv/"+token,"cv",origin),token);
 for(const link of ["https://evil.example/cv/"+token,origin+"/jobs/"+token,origin+"/cv/"+token+"?x=1","file:///cv/"+token,"https://user:pass@career.example/cv/"+token])assert.throws(()=>sharedToken(link,"cv",origin));
});
test("CV import keeps only published CV content and refuses letter-only shares",()=>{
 const cv=buildSharedCv(fixture(),DEFAULT_SHARE_OPTIONS,display,null,"both","LETTER_ONLY_CONTENT");
 const imported=importCv(cv);
 assert.equal(imported.name,"Ada");assert.ok(imported.text.includes("Developer"));
 assert.ok(!imported.text.includes("private"));assert.ok(!imported.text.includes("LETTER_ONLY_CONTENT"));
 assert.throws(()=>importCv({...cv,documentMode:"letter"}),/not_cv/);
});
test("job import includes published criteria without copying private fields",()=>{
 const result=importJob({title:"Developer",company:"Example",location:"Paris",description:"Build software",criteria:"Python",notes:"PRIVATE"});
 assert.ok(result.text.includes("Python"));assert.ok(!result.text.includes("PRIVATE"));
});

 test("public CV freezes typography without changing old publications",async()=>{
 const {DEFAULT_CV_LAYOUT}=await import("../lib/career/cv-layout.ts");
 const cvLayout={...DEFAULT_CV_LAYOUT,background:"ivory" as const};
 const snapshot=buildSharedCv(fixture(),DEFAULT_SHARE_OPTIONS,{...display,cvLayout},null);
 cvLayout.size=13;
 assert.equal(snapshot.cvLayout?.size,10);
 assert.equal(snapshot.cvLayout?.background,"ivory");
 assert.equal(buildSharedCv(fixture(),DEFAULT_SHARE_OPTIONS,display,null).cvLayout,undefined);
 assert.notEqual(snapshotFingerprint(snapshot),snapshotFingerprint({...snapshot,cvLayout:{...snapshot.cvLayout!,size:12}}));
 });

 test("excluded experiences never enter general or tailored publications; old snapshots stay frozen",()=>{
 const data=fixture();const old=buildSharedCv(data,DEFAULT_SHARE_OPTIONS,display,null);const id=data.experiences[0].id;
 data.experiences[0].showOnCv=false;
 const general=buildSharedCv(data,DEFAULT_SHARE_OPTIONS,display,null);
 assert.equal(general.experiences.length,1);assert.equal(old.experiences.length,2);
 const tailored=buildSharedCv(data,DEFAULT_SHARE_OPTIONS,display,{title:"Engineer",summary:"",experiences:[{id,description:"Hidden role"}],skills:[],experienceOrder:"recent"});
 assert.equal(tailored.experiences.length,0);
 });


test("translated titles survive public snapshots without altering source facts; legacy titles fall back",()=>{
 const data=fixture();data.experiences[0].role="Chef de projet informatique";
 const tailored={title:"IT Project Manager",summary:"",experiences:[{id:"2020",role:"IT Project Manager",description:"Managed projects"},{id:"2024",description:"Legacy"}],skills:[]};
 const result=buildSharedCv(data,DEFAULT_SHARE_OPTIONS,{...display,locale:"en"},tailored);
 assert.equal(result.experiences[0].role,"IT Project Manager");
 assert.equal(result.experiences[1].role,data.experiences[1].role);
 assert.equal(result.experiences[0].company,data.experiences[0].company);
 assert.equal(result.experiences[0].startDate,data.experiences[0].startDate);
 assert.equal(data.experiences[0].role,"Chef de projet informatique");
 assert.equal(buildSharedCv(data,DEFAULT_SHARE_OPTIONS,display,{...tailored,experiences:[{...tailored.experiences[0],role:" "}]}).experiences[0].role,"Chef de projet informatique");
});
