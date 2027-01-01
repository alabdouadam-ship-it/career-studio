import test from "node:test";
import assert from "node:assert/strict";
import {inflateRawSync} from "node:zlib";
import {buildLetterWordBlocks, makeWordDocument} from "../lib/word-export.ts";
function entry(zip:Buffer,name:string){
 for(let pos=0;pos<zip.length-46;pos++)if(zip.readUInt32LE(pos)===0x02014b50){
  const size=zip.readUInt32LE(pos+20),length=zip.readUInt16LE(pos+28);
  if(zip.subarray(pos+46,pos+46+length).toString()!==name)continue;
  const local=zip.readUInt32LE(pos+42),start=local+30+zip.readUInt16LE(local+26)+zip.readUInt16LE(local+28);
  const content=zip.subarray(start,start+size);return (zip.readUInt16LE(pos+10)===8?inflateRawSync(content):content).toString();
 }throw Error("Missing "+name);
}
test("Word export is a real editable DOCX with headings, bullets and escaped text",async()=>{
 const blob=await makeWordDocument([{text:"Élodie & Martin",kind:"title"},{text:"Expériences",kind:"heading"},{text:"C# <Python>",kind:"bullet"},{text:"Première ligne\nDeuxième ligne"}],"fr");
 const zip=Buffer.from(await blob.arrayBuffer());assert.equal(zip.readUInt16LE(0),0x4b50);
 const xml=entry(zip,"word/document.xml");assert.match(xml,/Élodie &amp; Martin/);assert.match(xml,/&lt;Python&gt;/);assert.match(xml,/w:pStyle w:val="Title"/);assert.match(xml,/w:numPr/);assert.match(xml,/w:br/);assert.match(entry(zip,"word/styles.xml"),/fr-FR/);
 assert.match(entry(zip,"[Content_Types].xml"),/wordprocessingml.document.main/);
});
test("empty Word exports are refused",async()=>{await assert.rejects(()=>makeWordDocument([{text:"  "}]),/EMPTY_DOCUMENT/);});

test("ATS text paragraphs remain editable and never become a table",async()=>{
 const blob=await makeWordDocument([{text:"Élodie",kind:"title"},{text:"Expériences professionnelles",kind:"heading"},{text:"Ingénieure — 2020–2024"},{text:"Compétences",kind:"heading"},{text:"Python ; SQL"}]);
 const xml=entry(Buffer.from(await blob.arrayBuffer()),"word/document.xml");
 assert.doesNotMatch(xml,/<w:tbl[ >]|<w:drawing/);
 assert.ok(xml.indexOf("Expériences professionnelles")<xml.indexOf("Compétences"));
 assert.match(xml,/Python ; SQL/);
});

test("skills export as compact three-column tables without dropping the last row",async()=>{
 const blob=await makeWordDocument([{text:"Skills",kind:"heading"},{text:"skills",cells:["TypeScript","SQL","Gestion de projet\nÉquipe de 6","Français"]}]);
 const xml=entry(Buffer.from(await blob.arrayBuffer()),"word/document.xml");
 assert.equal((xml.match(/<w:tr>/g)||[]).length,2);
 assert.equal((xml.match(/<w:tc>/g)||[]).length,6);
 for(const value of ["TypeScript","SQL","Gestion de projet","Équipe de 6","Français"])assert.ok(xml.includes(value));
 assert.match(xml,/<w:cantSplit/);
});

test("subtitle and styled headings export cleanly without introducing tables",async()=>{
 const blob=await makeWordDocument([{text:"Adam Al abdou",kind:"title"},{text:"IT Project Manager & AI Architect",kind:"subtitle"},{text:"Experience",kind:"heading"},{text:"Tech Lead",kind:"subheading"},{text:"Delivered production RAG platform",kind:"bullet"}],"en");
 const xml=entry(Buffer.from(await blob.arrayBuffer()),"word/document.xml");
 assert.match(xml,/IT Project Manager &amp; AI Architect/);
 assert.match(xml,/176553/);
 assert.doesNotMatch(xml,/<w:tbl[ >]/);
});

test("buildLetterWordBlocks avoids duplicating embedded sender details and highlights draft placeholders",async()=>{
 const profile={name:"Adam Al abdou",email:"adam@example.com",phone:"+33 6 12 34 56 78",location:"Paris"};
 const letterWithHeader=[
  "Adam Al abdou\nadam@example.com · +33 6 12 34 56 78 · Paris",
  "Paris, le 31 décembre 2026",
  "[À confirmer : nom du recruteur]\nAtelier Boréal",
  "Objet : Candidature au poste de Chef de projet IA",
  "Madame, Monsieur,",
  "Votre projet RAG correspond directement à mon parcours.",
  "Cordialement,\nAdam Al abdou",
 ].join("\n\n");
 const blocks=buildLetterWordBlocks(letterWithHeader,profile);
 const nameMatches=JSON.stringify(blocks).match(/Adam Al abdou/g)||[];
 assert.equal(nameMatches.length,2,"sender name appears once in top header and once in closing signature (never duplicated)");
 assert.ok(blocks.length>=6,"letter should produce multiple distinct paragraphs");
 const xml=entry(Buffer.from(await (await makeWordDocument(blocks,"fr")).arrayBuffer()),"word/document.xml");
 assert.equal((xml.match(/adam@example\.com/g)||[]).length,1,"email appears only once");
 assert.match(xml,/w:highlight w:val="yellow"/,"draft placeholder is visually highlighted in Word");
 assert.match(xml,/<w:br\/>/,"single line breaks inside sender/closing blocks emit explicit Word breaks");
});

test("buildLetterWordBlocks prepends header when absent and segments wall-of-text letters into paragraphs",async()=>{
 const profile={name:"Adam Al abdou",email:"adam@example.com",phone:"",location:"Lyon"};
 const wallOfText="Adam Al abdou adam@example.com Paris Objet : Candidature Java/SQL Madame, Monsieur, Je vous propose ma candidature pour ce poste technique avec une expérience solide en SQL et PostgreSQL et gestion de projets complexes. Cordialement, Adam Al abdou";
 const segmented=buildLetterWordBlocks(wallOfText,profile);
 assert.ok(segmented.length>=4,"wall-of-text letter is split at standard letter landmarks");
 const noHeader=buildLetterWordBlocks("Madame, Monsieur,\n\nJe souhaite postuler.\n\nCordialement,",profile);
 assert.equal(noHeader[0]?.kind,"title");
 assert.equal(noHeader[0]?.text,"Adam Al abdou");
 assert.equal(noHeader[1]?.kind,"subtitle");
});

test("Word export emits w:bidi and w:rtl for Arabic paragraphs and strips invisible control characters",async()=>{
 const blob=await makeWordDocument([
  {text:"خبرة 8 سنوات في React و Node.js (2019–2024)\u202E\u200B"},
  {text:"English paragraph without RTL"},
 ],"fr");
 const xml=entry(Buffer.from(await blob.arrayBuffer()),"word/document.xml");
 assert.match(xml,/<w:bidi\b/,"Arabic paragraph emits w:bidi");
 assert.match(xml,/<w:rtl\b/,"Arabic run emits w:rtl");
 assert.ok(!xml.includes("\u202E") && !xml.includes("\u200B"),"invisible BiDi/ZWSP control chars are stripped");
});
