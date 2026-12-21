import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,access} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {orderedImplementationTasks,acceptanceBaseline,validateTracePlan,buildAcceptanceMatrix} from '../server/incremental.mjs';
import {executionNodesFor} from '../server/workflows.mjs';
import {executeAgenticNode,readAcceptanceMatrix} from '../server/agentic.mjs';
const original=`# 计算器设计规格
交付形态：web
## 产品目标
个人计算
## 用户角色
用户
## 功能需求
R01 加法：计算两个数字
- 角色：用户
- 规则：返回正确和
- 数据：两个数字
- 接口：POST /api/calculate
- 验收：AC-01
R02 页面：显示计算结果
- 角色：用户
- 规则：点击后显示结果
- 数据：结果
- 接口：同源页面
- 验收：AC-02
## 验收标准
- AC-01 R01：2+3 返回 5
- AC-02 R02：点击按钮显示 5
`;
const tasks=[{id:'T02',kind:'frontend',title:'页面',deps:['T01'],requirementIds:['R02']},{id:'T01',kind:'backend',title:'计算',deps:[],requirementIds:['R01']}];
const design={spec:{original},plan:{tasks}};
const sourceTest='import test from "node:test";import assert from "node:assert/strict";import {add} from "../src/math.mjs";test("add",()=>assert.equal(add(2,3),5));';
const UItest='import test from "node:test";import assert from "node:assert/strict";import {createApp} from "../src/index.mjs";test("api",async()=>assert.equal((await createApp({}).handle({method:"POST",path:"/api/calculate",body:{a:2,b:3}})).body.value,5));';
test('implementation nodes follow transitive dependencies rather than PM array order',()=>{
  assert.deepEqual(orderedImplementationTasks(tasks).map(t=>t.id),['T01','T02']);
  const nodes=executionNodesFor({},'agentic',tasks);
  assert.deepEqual(nodes.slice(0,2).map(n=>n.taskIds),[['T01'],['T02']]);
  assert.deepEqual(nodes[1].dependsOnKeys,['impl-T01']);
  assert.deepEqual(nodes[2].dependsOnKeys,['impl-T02']);
  assert.throws(()=>orderedImplementationTasks([{id:'T01',deps:['T02']},{id:'T02',deps:['T01']}]),/循环/);
});
test('trace validation rejects unknown, missing and unexecuted acceptance criteria',()=>{
  const baseline=acceptanceBaseline(design),ids=baseline.flatMap(r=>r.criteria.map(c=>c.id));
  const plan={httpCases:[{name:'HTTP'}],browserCases:[{name:'browser'}]};
  const raw={httpCases:[{name:'HTTP',criterionIds:[ids[0]]}],browserCases:[{name:'browser',criterionIds:ids.slice(1)}]};
  assert.throws(()=>validateTracePlan({...raw,browserCases:[{name:'browser',criterionIds:['fake']}]},plan,baseline),/有效/);
  assert.throws(()=>validateTracePlan({...raw,browserCases:[{name:'browser',criterionIds:[ids[0]]}]},plan,baseline),/缺少独立/);
  const trace=validateTracePlan(raw,plan,baseline);
  assert.equal(buildAcceptanceMatrix(baseline,trace,{},['T01','T02']).complete,false);
  assert.equal(buildAcceptanceMatrix(baseline,trace,{http:{cases:[{name:'HTTP',passed:true}]},browser:{cases:[{name:'browser',passed:true}]}},['T01']).complete,false);
  assert.equal(buildAcceptanceMatrix(baseline,trace,{http:{cases:[{name:'HTTP',passed:true}]},browser:{cases:[{name:'browser',passed:true}]}},['T01','T02']).complete,true);
});
test('incremental coding uses real Node self-tests, preserves checkpoints and blocks missing matrix evidence',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'sequence-incremental-'));
  const baseline=acceptanceBaseline(design),ids=baseline.flatMap(r=>r.criteria.map(c=>c.id));
  const outputs=[
    {files:[{path:'src/math.mjs',content:'export const add=(a,b)=>a-b;'}],tests:sourceTest},
    {files:[{path:'src/math.mjs',content:'export const add=(a,b)=>a+b;'}],tests:'ignored attempted test rewrite'},
    {files:[{path:'src/index.mjs',content:'import {add} from "./math.mjs";export function createApp(){return {async handle({body}){return {status:200,body:{value:add(body.a,body.b)}}}}}'},{path:'public/index.html',content:'<button id="go">5</button>'}],tests:UItest},
    {findings:[],tests:'import test from "node:test";import assert from "node:assert/strict";import {add} from "../src/math.mjs";test("negative",()=>assert.equal(add(-3,1),-2));',
      reviewCases:[{name:'negative',criterionIds:[ids[0]]}],
      httpCases:[{name:'business',method:'POST',path:'/api/calculate',body:{a:2,b:3},expect:{status:200,jsonPath:['value'],equals:5},criterionIds:[ids[0]]}],
      browserCases:[{name:'interface',path:'/',steps:[{action:'click',selector:'#go'},{action:'assertText',selector:'#go',value:'5'}],criterionIds:ids.slice(1)}]}
  ];
  const call=async(messages)=>{assert.ok(outputs.length,'unexpected model call');return {data:outputs.shift()};};
  const browserRunner=async()=>[{name:'interface',passed:true}];
  const run=(kind,taskId,previousResult)=>executeAgenticNode({kind,taskId,previousResult,root,design,incremental:true,webAcceptance:true,call,browserRunner});
  await assert.rejects(()=>run('task-development','T02'),/前置/);
  const failed=await run('task-development','T01');assert.notEqual(failed.exitCode,0);
  await assert.rejects(()=>access(path.join(root,'current.json')));
  assert.equal((await run('task-development','T01',failed)).exitCode,0);
  const first=JSON.parse(await readFile(path.join(root,'current.json')));
  assert.deepEqual(first.completedTasks,['T01']);
  assert.equal((await run('task-development','T02')).exitCode,0);
  const second=JSON.parse(await readFile(path.join(root,'current.json')));
  assert.deepEqual(second.completedTasks,['T01','T02']);
  assert.equal(await readFile(path.join(root,second.version,'tests/task-T01.test.mjs'),'utf8'),sourceTest);
  assert.equal((await run('agent-test')).exitCode,0);
  assert.equal((await run('code-review')).exitCode,0);
  assert.equal((await run('review-test')).exitCode,0);
  assert.equal((await run('http-acceptance')).exitCode,0);
  assert.equal((await readAcceptanceMatrix(root,design)).complete,false);
  await assert.rejects(()=>run('agent-package'),/交付阻断/);
  assert.equal((await run('browser-acceptance')).exitCode,0);
  assert.equal((await readAcceptanceMatrix(root,design)).complete,true);
  const packed=await run('agent-package');assert.equal(packed.exitCode,0);
  assert.equal(outputs.length,0);
  assert.ok((await readFile(packed.artifact.path)).includes(Buffer.from('delivery/acceptance-matrix.json')));
});
test('multi-part acceptance IDs resolve to descriptions exactly once',()=>{
 const spec=original.replace('验收：AC-01','验收：AC-01-1、AC-01-2').replace('AC-01 R01','AC-01-1 R01：校验输入\n- AC-01-2 R01');
 const rows=acceptanceBaseline({...design,spec:{original:spec}});
 assert.deepEqual(rows[0].criteria.map(c=>c.text),['AC-01-1 R01：校验输入','AC-01-2 R01：2+3 返回 5']);
 assert.equal(rows[1].criteria.length,1);
});
