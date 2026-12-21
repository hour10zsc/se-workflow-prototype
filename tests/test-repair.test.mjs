import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareTest,diagnose} from '../server/test-repair.mjs';
const files=[{path:'src/calc.mjs'}];
test('repair only module specifier; reject ambiguity',()=>{
 const t="import {calc} from './calc.mjs'; assert.equal(calc(1,2),3)";
 assert.equal(prepareTest(t,files),t.replace('./calc','../src/calc'));
 assert.throws(()=>prepareTest(t,[...files,{path:'src/b/calc.mjs'}]),/唯一/);
});
test('only append syntax closure and keep failures',()=>{
 const t="test('sum',()=>{assert.equal(1,2);";
 assert.equal(prepareTest(t,files),t+'\n})');
 assert.throws(()=>prepareTest('const = ;',files),/语法/);
 const r=diagnose({exitCode:1,stdout:'ERR_ASSERTION'});
 assert.equal(r.exitCode,1);assert.match(r.stderr,/断言/);
 assert.match(diagnose({exitCode:1,stdout:'ERR_MODULE_NOT_FOUND imported from /src/app.mjs'}).stderr,/业务源码/);
});
