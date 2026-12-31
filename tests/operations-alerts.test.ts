import test from 'node:test';
import assert from 'node:assert/strict';
import {capacityWarnings,highErrorRate} from '../lib/operations-alerts.ts';
test('error alert requires five finished attempts and respects threshold',()=>{
 assert.equal(highErrorRate(0,4,20),false);
 assert.equal(highErrorRate(4,1,20),true);
 assert.equal(highErrorRate(9,1,20),false);
 assert.equal(highErrorRate(0,0,20),false);
});
test('capacity warns at threshold without treating estimates as financial usage',()=>{
 const group={id:'shared',name:'Shared project',rpm:8,rpd:10,tpm:900,concurrency:1,limits:{rpm:10,rpd:100,tpm:1000,concurrency:5}};
 assert.deepEqual(capacityWarnings([group],80).map(w=>w.metric),['rpm','tpm']);
 assert.equal(capacityWarnings([group],100).length,0);
});
