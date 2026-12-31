import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function mount() {
  let time=1000000, cleanup, tick, calls=0, cleared=false;
  const events=new Map();
  const doc={visibilityState:'visible',addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name)};
  const win={addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name),setInterval:fn=>{tick=fn;return 1;},clearInterval:()=>{cleared=true;}};
  const exports={};
  const code=ts.transpileModule(readFileSync(new URL('../components/account-activity.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  vm.runInNewContext(code,{exports,require:()=>({useEffect:fn=>{cleanup=fn();}}),document:doc,window:win,Date:{now:()=>time},fetch:()=>{calls++;return Promise.resolve();}});
  exports.AccountActivity();
  return {doc,events,advance:ms=>{time+=ms;},tick:()=>tick(),calls:()=>calls,unmount:()=>cleanup(),cleared:()=>cleared};
}

test('visible accounts report once per minute; focus does not flood requests',()=>{
  const page=mount();assert.equal(page.calls(),1);
  page.events.get('focus')();assert.equal(page.calls(),1);
  page.advance(60000);page.tick();assert.equal(page.calls(),2);
});
test('hidden pages stop reporting and report again when shown',()=>{
  const page=mount();page.doc.visibilityState='hidden';page.advance(120000);page.tick();assert.equal(page.calls(),1);
  page.doc.visibilityState='visible';page.events.get('visibilitychange')();assert.equal(page.calls(),2);
});
test('unmount removes timer and event listeners',()=>{
  const page=mount();page.unmount();assert.equal(page.cleared(),true);assert.equal(page.events.size,0);
});
