import test from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLES, DEFAULT_CONFIG, AGENT_DEFINITIONS, parseSpec, decompose, schedule, validateTasks } from '../dist/engine.mjs';
import { DEFAULT_SAMPLE_ID } from '../dist/personal-notes-sample.mjs';

test('default personal notes example has executable Web scope and complete specification',()=>{
  const sample=SAMPLES[DEFAULT_SAMPLE_ID],spec=parseSpec(sample.text),plan=decompose(spec,DEFAULT_CONFIG);
  assert.equal(sample.title,'个人笔记记录系统');
  assert.equal(spec.design.projectKind,'web');
  assert.equal(spec.quality.score,100);
  assert.equal(spec.requirements.length,4);
  assert.equal(spec.design.modules.length,3);
  assert.match(sample.text,/node:sqlite/);
  assert.match(sample.text,/:memory:/);
  assert.match(sample.text,/关键词搜索/);
  assert.match(sample.text,/标签分类/);
  assert.ok(!sample.text.includes('预约'));
  for(const r of spec.requirements)assert.ok(plan.tasks.some(t=>['backend','frontend','feature'].includes(t.kind)&&t.requirementIds.includes(r.id)));
  assert.ok(schedule(plan.tasks,DEFAULT_CONFIG.concurrency).makespan>0);
  assert.match(SAMPLES.campus.title,/校园实验室预约/);
});

test('different products produce their own tasks and complete requirement coverage', () => {
  const a = decompose(parseSpec(SAMPLES.social.text)), b = decompose(parseSpec(SAMPLES.notes.text));
  assert.equal(a.spec.requirements.length, 4);
  assert.ok(a.tasks.some(t => t.title.includes('单人聊天')));
  assert.ok(b.tasks.some(t => t.title.includes('图文发布')));
  assert.ok(!b.tasks.some(t => t.title.includes('单人聊天')));
  for (const r of a.spec.requirements) assert.ok(a.tasks.some(t => t.requirementIds.includes(r.id) && ['backend','frontend'].includes(t.kind)));
});
test('custom product is parsed dynamically without using a built-in product fixture', () => {
  const spec = parseSpec('# 校园预约系统\n\n## 功能需求\nR01 实验室查询：按日期与楼栋查询可用实验室。\nR02 预约申请：提交预约并显示审批状态。依赖 R01。');
  const plan = decompose(spec);
  assert.ok(plan.tasks.some(t=>t.title.includes('实验室查询')));
  assert.ok(plan.tasks.some(t=>t.title.includes('预约申请')));
  const first=plan.tasks.find(t=>t.kind==='feature'&&t.requirementIds.includes('R01'));
  const dependent=plan.tasks.find(t=>t.kind==='feature'&&t.requirementIds.includes('R02'));
  assert.ok(dependent.deps.includes(first.id));
});
test('concurrency limit and every dependency are respected by scheduling', () => {
  const tasks = [
    { id:'A', hours:2, deps:[] }, { id:'B', hours:4, deps:[] },
    { id:'C', hours:3, deps:['A'] }, { id:'D', hours:1, deps:['B','C'] }
  ];
  const result = schedule(tasks, 2), slots = new Map(result.slots.map(s=>[s.id,s]));
  assert.equal(result.makespan,6); assert.equal(result.peak,2); assert.equal(result.criticalHours,6);
  assert.deepEqual(result.critical,['A','C','D']);
  for(const t of tasks) for(const dep of t.deps) assert.ok(slots.get(t.id).start >= slots.get(dep).end);
  for(let time=0;time<result.makespan;time+=.5) assert.ok(result.slots.filter(s=>s.start<=time&&s.end>time).length<=2);
  assert.equal(schedule(tasks,1).makespan,10);
});
test('configuration changes granularity, review strategy, and execution ordering', () => {
  const spec=parseSpec(SAMPLES.notes.text);
  const coarse=decompose(spec,{granularity:'coarse'}), fine=decompose(spec,{granularity:'fine',quality:'strict'});
  assert.ok(fine.tasks.length>coarse.tasks.length);
  assert.ok(fine.tasks.some(t=>t.kind==='review'));
  const serial=decompose(spec,{...DEFAULT_CONFIG,template:'serial'});
  const scheduled=schedule(serial.tasks,6);
  assert.equal(scheduled.peak,1);
  assert.equal(scheduled.makespan,scheduled.totalHours);
});
test('cycles, invalid estimates, duplicate task ids, and missing dependencies are rejected', () => {
  assert.throws(()=>validateTasks([{id:'A',hours:1,deps:['B']},{id:'B',hours:1,deps:['A']}]),/循环依赖/);
  assert.throws(()=>validateTasks([{id:'A',hours:1,deps:['Z']}]),/不存在/);
  assert.throws(()=>validateTasks([{id:'A',hours:0,deps:[]}]),/大于 0/);
  assert.throws(()=>validateTasks([{id:'A',hours:1,deps:[]},{id:'A',hours:1,deps:[]}]),/重复/);
});
test('source-level cycles, missing requirement references, and insufficient specs are rejected', () => {
  assert.throws(()=>parseSpec('我要做微信'),/补充设计规格/);
  assert.throws(()=>parseSpec('# 需求测试\n## 功能需求\nR01 测试功能甲：完整描述测试功能甲。依赖 R02。\nR02 测试功能乙：完整描述测试功能乙。依赖 R01。'),/循环依赖/);
  assert.throws(()=>parseSpec('# 需求测试\n## 功能需求\nR01 测试功能：完整描述测试功能。依赖 R99。'),/不存在/);
});

test('structured requirements support heading style, nested rules and acceptance criteria', () => {
  const spec = parseSpec(`# 校园预约系统设计规格

## 用户角色
学生、管理员

## 功能需求
### R01 预约申请
学生选择实验室和时间段并提交预约。
- 角色：学生
- 规则：同一实验室同一时间段不能重复预约
- 数据：预约单、实验室
- 接口：POST /reservations
- 验收：合法预约成功；重复预约被拒绝

### R02 预约审批
管理员批准或拒绝预约。依赖 R01。
- 角色：管理员
- 规则：只有管理员可以审批
- 验收：审批状态可以被学生查询

## 非功能约束
所有接口需要鉴权。
`);
  assert.equal(spec.schemaVersion, 2);
  assert.equal(spec.requirements.length, 2);
  assert.equal(spec.requirements[0].actor, '学生');
  assert.ok(spec.requirements[0].businessRules[0].includes('不能重复预约'));
  assert.ok(spec.requirements[0].acceptanceCriteria.length > 0);
  assert.deepEqual(spec.requirements[1].dependencies, ['R01']);
  assert.ok(spec.quality.score > 0);
});

test('plan exposes explicit agents and keeps runtime state out of design tasks', () => {
  const plan = decompose(parseSpec(SAMPLES.social.text), { granularity:'fine', quality:'strict' });
  assert.equal(plan.version, 3);
  assert.ok(plan.agents.length >= 3);
  assert.ok(plan.tasks.every(task => plan.agents.some(agent => agent.id === task.ownerAgentId)));
  assert.ok(plan.agents.every(agent => Array.isArray(agent.taskIds) && agent.totalHours > 0));
  assert.ok(plan.tasks.every(task => task.ownerAgentId && task.designState === 'modeled'));
  assert.ok(plan.tasks.every(task => !Object.hasOwn(task, 'status')));
  assert.ok(plan.tasks.every(task => Array.isArray(task.evidence) && task.evidenceStatus === 'missing'));
  assert.equal(plan.designApproved, false);
  assert.ok(Array.isArray(plan.designHistory));
  assert.ok(plan.tasks.some(task => task.reviewAgentIds.includes('agent-review')));
});
