import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {ATS_CV_LAYOUT,DEFAULT_CV_LAYOUT,cvLayoutSchema,effectiveCvLayout} from "../lib/career/cv-layout.ts";
import {EMPTY_DATA} from "../lib/career/types.ts";
import {buildSharedCv,DEFAULT_SHARE_OPTIONS,sharedCvSchema} from "../lib/career/sharing.ts";
import {translate} from "../lib/i18n.ts";
import {emptyApplication,applicationToRow,applicationFromRow} from "../lib/career/applications.ts";
import {normalizeCvDate} from "../lib/career/date-format.ts";
import {descriptionBlocks} from "../lib/career/description-blocks.ts";

// Render the actual component with only the browser preferences/QR boundary replaced.
const require=createRequire(import.meta.url);
const source=readFileSync(new URL("../components/resume-document.tsx",import.meta.url),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS}}).outputText;
const renderedModule={exports:{} as {ResumeDocument:typeof import("../components/resume-document").ResumeDocument}};
runInNewContext(compiled,{exports:renderedModule.exports,module:renderedModule,require:(id:string)=>{
 if(id==="@/components/preferences")return {usePreferences:()=>({locale:"fr",t:(text:string)=>translate("fr",text)})};
 if(id==="@/components/qr-code")return {QrCode:()=>createElement("svg",{"data-test-qr":true})};
 if(id.startsWith("@/"))return require("../"+id.slice(2)+".ts");
 return require(id);
}});
const fixture={...EMPTY_DATA,profile:{...EMPTY_DATA.profile,name:"Élodie Martin",summary:"Mon parcours",email:"test@example.com",linkedin:"https://www.linkedin.com/in/example"},
 experiences:[{id:"e1",role:"Ingénieure",company:"Entreprise",location:"Paris",startDate:"2020",endDate:"2024",current:false,description:"Conception de services",notes:"",skills:[]},{id:"e2",role:"Expérience masquée",company:"Privé",location:"",startDate:"",endDate:"",current:false,description:"",notes:"",skills:[],showOnCv:false}],
 education:[{id:"ed",qualification:"Master",institution:"Université",location:"Paris",startDate:"2018",endDate:"2020",details:"",notes:""}],
 skills:[{id:"s1",name:"Python",category:"Technique",notes:""},{id:"s2",name:"SQL",category:"Technique",notes:""}]};
function render(ats:boolean,language:"fr"|"en"="fr"){
 return renderToStaticMarkup(createElement(renderedModule.exports.ResumeDocument,{...fixture,includeImportedText:false,theme:"cobalt",structure:"sidebar",linkedinQr:true,language,cvLayout:ats?ATS_CV_LAYOUT:undefined}));
}
test("ATS produces linear semantic text, no sidebar, icons, QR or skills table",()=>{
 const html=render(true);
 assert.match(html,/data-ats="true"/);assert.match(html,/resume-structure-single/);
 assert.doesNotMatch(html,/<svg|<table|<aside|resume-compact-skills|resume-qr|Expérience masquée/);
 assert.match(html,/Python ; SQL/);assert.match(html,/test@example.com/);
 const positions=["Mon parcours","Expériences professionnelles","Master","Technique"].map(text=>html.indexOf(text));
 assert.ok(positions.every((pos,index)=>pos>=0&&(!index||pos>positions[index-1])));
 assert.match(render(true,"en"),/Professional experience/);
});
test("standard CVs retain sidebar, compact skills and QR",()=>{
 const html=render(false);assert.match(html,/resume-structure-sidebar/);assert.match(html,/resume-compact-skills/);assert.match(html,/resume-qr/);
});
test("English CV localizes French dates, driving licence and standard skill categories",()=>{
 const frFixture={...fixture,profile:{...fixture.profile,drivingLicense:"Oui"},
  experiences:[{...fixture.experiences[0],startDate:"juillet 2025",endDate:"",current:true}],
  skills:[{id:"s1",name:"Agile",category:"Compétences fonctionnelles",notes:""},{id:"s2",name:"Postgres",category:"Base de données",notes:""}]};
 const html=renderToStaticMarkup(createElement(renderedModule.exports.ResumeDocument,{...frFixture,includeImportedText:false,theme:"cobalt",structure:"sidebar",linkedinQr:false,language:"en"}));
 assert.match(html,/Driving licence : Yes/);
 assert.match(html,/Jul 2025 — Present/);
 assert.match(html,/Functional Skills/);
 assert.match(html,/Databases/);
});
test("ATS survives shared snapshot validation; old layouts remain valid",()=>{
 assert.deepEqual(cvLayoutSchema.parse(DEFAULT_CV_LAYOUT),DEFAULT_CV_LAYOUT);
 const shared=sharedCvSchema.parse(buildSharedCv(fixture,DEFAULT_SHARE_OPTIONS,{locale:"fr",theme:"cobalt",structure:"sidebar",linkedinQr:true,cvLayout:ATS_CV_LAYOUT},null));
 assert.equal(shared.cvLayout?.mode,"ats");
 assert.equal(effectiveCvLayout({...ATS_CV_LAYOUT,font:"georgia",background:"slate",alignment:"justify"})?.background,"white");
 const application={...emptyApplication("cfd85879-a74b-4390-a54c-798260b732e8"),cvLayout:ATS_CV_LAYOUT};
 assert.equal(applicationFromRow(applicationToRow(application))?.cvLayout?.mode,"ats");
});

test("CV omits CURRICULUM VITAE kicker so candidate name is first, and single-column puts Experience before Skills & Hobbies", () => {
 const withHobby = { ...fixture, hobbies: [{ id: "h1", name: "Course à pied", details: "", showOnCv: true, kind: "hobby" as const, notes: "" }] };
 const singleHtml = renderToStaticMarkup(createElement(renderedModule.exports.ResumeDocument, { ...withHobby, includeImportedText: false, theme: "cobalt", structure: "single", linkedinQr: false, language: "fr" }));
 const atsHtml = renderToStaticMarkup(createElement(renderedModule.exports.ResumeDocument, { ...withHobby, includeImportedText: false, theme: "cobalt", structure: "single", linkedinQr: false, language: "fr", cvLayout: ATS_CV_LAYOUT }));

 for (const html of [singleHtml, atsHtml]) {
  assert.doesNotMatch(html, /CURRICULUM VITAE|resume-kicker/);
  const h1Pos = html.indexOf("<h1");
  assert.ok(h1Pos > 0 && html.indexOf("Élodie Martin") > h1Pos);
 }

 // Single-column layout must put Experience & Education BEFORE Skills & Hobbies (no <aside> before main).
 assert.doesNotMatch(singleHtml, /<aside/);
 const expPos = singleHtml.indexOf("Ingénieure");
 const eduPos = singleHtml.indexOf("Master");
 const skillsPos = singleHtml.indexOf("Python");
 const hobbyPos = singleHtml.indexOf("Course à pied");
 assert.ok(expPos > 0 && eduPos > expPos && skillsPos > eduPos && hobbyPos > skillsPos);

 // Skill chips include hidden text separator between items (not after last).
 assert.match(singleHtml, /Python<span class="visually-hidden"> ; <\/span><\/li><li[^>]*>SQL<\/li>/);
});

test("normalizeCvDate standardizes numeric and textual dates in FR and EN", () => {
 assert.equal(normalizeCvDate("2021-03", "fr"), "Mars 2021");
 assert.equal(normalizeCvDate("2021-03", "en"), "Mar 2021");
 assert.equal(normalizeCvDate("03/2021", "fr"), "Mars 2021");
 assert.equal(normalizeCvDate("15/07/2025", "en"), "Jul 2025");
 assert.equal(normalizeCvDate("juillet 2025", "fr"), "Juil. 2025");
 assert.equal(normalizeCvDate("juillet 2025", "en"), "Jul 2025");
 assert.equal(normalizeCvDate("2019", "fr"), "2019");
});

test("RTL/LTR safety: Arabic-Indic phone, Arabic summary date range, unsafe links, invisible chars, and uncategorized skills", () => {
 const edgeFixture = {
  ...fixture,
  profile: {
   ...fixture.profile,
   name: "أحمد\u202E علي\u200B",
   phone: "٠٦ ١٢ ٣٤ ٥٦ ٧٨",
   website: "javascript:alert(1)",
   summary: "خبرة 8 سنوات في React و Node.js (2019–2024)\n\n\n\nفقرة ثانية",
  },
  skills: [
   { id: "s1", name: "Jira", category: "Outils", notes: "" },
   { id: "s2", name: "Gestion d'équipe", category: "", notes: "" },
  ],
 };
 const html = renderToStaticMarkup(createElement(renderedModule.exports.ResumeDocument, { ...edgeFixture, includeImportedText: false, theme: "cobalt", structure: "single", linkedinQr: false, language: "fr" }));

 // BiDi override U+202E and ZWSP U+200B stripped
 assert.ok(!html.includes("\u202E") && !html.includes("\u200B"));
 // Unsafe javascript: URL omitted from contacts
 assert.doesNotMatch(html, /javascript:alert/);
 // Arabic-Indic phone isolated in LTR with <bdi> per digit group
 assert.match(html, /<span dir="ltr" class="resume-ltr-isolate"><bdi>٠٦<\/bdi> <bdi>١٢<\/bdi> <bdi>٣٤<\/bdi> <bdi>٥٦<\/bdi> <bdi>٧٨<\/bdi><\/span>/);
 // Arabic summary has dir="auto", isolates (2019–2024) in <bdi dir="ltr">, and collapses 4 newlines into 2
 assert.match(html, /<p dir="auto">خبرة 8 سنوات في React و Node\.js \(<bdi dir="ltr">2019–2024<\/bdi>\)\n\nفقرة ثانية<\/p>/);
 // Uncategorized skill alongside a categorized skill gets its own "Autres compétences" heading
 assert.match(html, /<strong dir="auto">Outils<\/strong>/);
 assert.match(html, /<strong dir="auto">Autres compétences<\/strong>/);
});

test("descriptionBlocks recognizes dashes, bullets, and numbered lists", () => {
 const blocks = descriptionBlocks("Intro\n– Point un\n— Point deux\n1. Numéro un\n2) Numéro deux\n▪ Carré");
 assert.equal(blocks.length, 2);
 assert.equal(blocks[0].kind, "paragraph");
 assert.equal(blocks[1].kind, "list");
 assert.deepEqual(blocks[1].lines, ["Point un", "Point deux", "Numéro un", "Numéro deux", "Carré"]);
});
