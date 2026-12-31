import {test} from "node:test";
import assert from "node:assert/strict";
import {licenceSelections,toggleLicenceCategory,LICENCE_CATEGORIES} from "../lib/career/driving-licence.ts";
test("enabled without categories stays enabled after removing the last selection",()=>{
 assert.deepEqual(licenceSelections("Oui"),[]);
 assert.equal(toggleLicenceCategory("Oui","B"),"B");
 assert.equal(toggleLicenceCategory("B","B"),"Oui");
});
test("several categories are supported but B variants are mutually exclusive",()=>{
 assert.equal(toggleLicenceCategory("B, A2","B (boîte automatique)"),"A2, B (boîte automatique)");
 assert.equal(toggleLicenceCategory("B (boîte automatique)","B"),"B");
 assert.ok(LICENCE_CATEGORIES.join(", ").length<=80);
});
test("legacy text remains available until explicitly removed",()=>{
 assert.deepEqual(licenceSelections("B; Ancien permis"),["B","Ancien permis"]);
 assert.equal(toggleLicenceCategory("B; Ancien permis","Ancien permis"),"B");
});
