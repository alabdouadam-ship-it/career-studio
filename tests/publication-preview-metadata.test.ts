import test from "node:test";
import assert from "node:assert/strict";
import {publicationPreviewMetadata} from "../lib/publication-preview-metadata.ts";

test("share preview uses the current shared introduction, never experience titles",()=>{
 const body={title:"Chef de projet MOE",displayName:"Adam",summary:"Pilotage de projets.\n Management des équipes.",sections:[{heading:"Développeur C#, PHP, SQL"}],contactEmail:"private@example.invalid"};
 const result=publicationPreviewMetadata(body);
 assert.deepEqual(result.title,{absolute:body.title});
 assert.equal(result.openGraph?.title,body.title);
 assert.equal(result.twitter?.title,body.title);
 assert.equal(result.description,"Pilotage de projets. Management des équipes.");
 assert.ok(!JSON.stringify(result).includes("Développeur"));
 assert.ok(!JSON.stringify(result).includes("private@example.invalid"));
 assert.equal(publicationPreviewMetadata({...body,title:"Technical Lead"}).openGraph?.title,"Technical Lead");
});
test("empty and long summaries have bounded, relevant descriptions",()=>{
 assert.equal(publicationPreviewMetadata({title:"Project Manager",displayName:"Adam",summary:"  "}).description,"Adam — Project Manager");
 const result=publicationPreviewMetadata({title:"Project Manager",displayName:"Adam",summary:"a".repeat(4000)});
 assert.ok(result.description!.length<=300);
 assert.ok(result.description!.endsWith("…"));
});
