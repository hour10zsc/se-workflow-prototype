import test from 'node:test';
import assert from 'node:assert/strict';
import { createCase, gateReport, allGates, advance, toDesignSpec, confirmBaseline, requestChange, qualityMetrics, PROJECT_TYPES, OUTCOMES, REQUIREMENT_STATUSES } from '../classroom1/engine.mjs';
import { parseSpec, decompose } from '../dist/engine.mjs';

test('classroom1 默认案例通过全部阶段门并形成需求基线', () => {
  let state = createCase({ sample: 'campus' });
  assert.equal(allGates(state).length, 5);
  for (let i = 0; i < 8 && !state.trace.every(t => t.status === '已基线'); i++) state = advance(state).state;
  assert.ok(state.trace.every(t => t.status === '已基线'));
  assert.ok(allGates(state).every(g => g.passed));
  assert.ok(state.events.length >= 5);
});

test('classroom1 阶段门会阻止缺证据的事项推进', () => {
  const state = createCase({ sample: 'campus' });
  state.idea.problem = '';
  const g = gateReport(state, 'G1');
  assert.equal(g.passed, false);
  assert.ok(g.items.some(i => !i.ok));
  const result = advance(state);
  assert.equal(result.ok, false);
  assert.equal(result.state.stage, 'idea');
  assert.equal(result.state.events.at(-1).action, 'gate.blocked');
});

test('classroom1 显式清空输入不再回退样例值，界面推进会被 G1 阻断', () => {
  const state = createCase({ sample: 'campus', problem: '', users: '' });
  assert.equal(state.idea.problem, '');
  assert.equal(state.idea.users, '');
  assert.equal(gateReport(state, 'G1').passed, false);
  const result = advance(state);
  assert.equal(result.ok, false);
  assert.equal(result.state.stage, 'idea');
  assert.equal(result.state.events.at(-1).action, 'gate.blocked');
});

test('classroom1 项目类型裁剪阶段与门', () => {
  const fast = createCase({ sample: 'campus', type: 'fast' });
  assert.deepEqual(PROJECT_TYPES.fast.stages, ['idea', 'proposal', 'evaluation', 'requirement']);
  assert.equal(allGates(fast).some(g => g.id === 'G2'), false);
  const poc = createCase({ sample: 'campus', type: 'poc' });
  assert.equal(allGates(poc).some(g => g.id === 'G4'), false);
  assert.equal(allGates(poc).some(g => g.id === 'EX'), false);
  assert.match(poc.baseline, /POC/);
  let state = poc;
  for (let i = 0; i < 6; i++) state = advance(state).state;
  assert.equal(state.stage, 'proposal');
  assert.equal(state.trace.every(t => t.status === '待确认'), true);
  assert.equal(state.events.some(e => e.action === 'poc.completed'), true);
});

test('classroom1 五种决策结论均被接受，非法结论被拒绝', () => {
  const state = createCase({ sample: 'campus' });
  for (const outcome of OUTCOMES) {
    state.decision.outcome = outcome;
    assert.equal(gateReport(state, 'G4').items[0].ok, true);
  }
  state.decision.outcome = 'Aye';
  assert.equal(gateReport(state, 'G4').items[0].ok, false);
});

test('classroom1 产出可被课堂作业 2 解析并编排', () => {
  let state = createCase({ sample: 'campus' });
  for (let i = 0; i < 8 && !state.trace.every(t => t.status === '已基线'); i++) state = advance(state).state;
  const spec = parseSpec(toDesignSpec(state));
  assert.equal(spec.quality.score, 100);
  assert.equal(spec.requirements.length, 4);
  assert.equal(spec.design.modules.length, 3);
  const plan = decompose(spec);
  assert.ok(plan.tasks.length >= 4);
  assert.equal(plan.generation.mode, 'rule');
});

test('classroom1 CLI 样例交接后不产生 Web 任务', () => {
  let state = createCase({ sample: 'cli' });
  for (let i = 0; i < 8 && !state.trace.every(t => t.status === '已基线'); i++) state = advance(state).state;
  const spec = parseSpec(toDesignSpec(state));
  assert.equal(spec.design.projectKind, 'cli');
  const plan = decompose(spec);
  assert.equal(plan.tasks.some(t => ['frontend', 'backend'].includes(t.kind)), false);
});

test('classroom1 补齐议题看板、讨论轮次与四维独立评价', () => {
  const state = createCase({ sample: 'campus' });
  assert.equal(state.issues.length, 4);
  assert.ok(state.issues.every(i => i.id && i.owner && i.requirement));
  assert.equal(state.discussionRounds.length, 3);
  assert.ok(state.discussionRounds.every(r => r.phase && r.evidence));
  assert.equal(state.evaluationReports.length, 4);
  assert.ok(state.evaluationReports.every(e => e.evidence && e.threshold && e.independence));
  assert.ok(gateReport(state, 'G2').items.some(i => i.label === '议题看板已建立'));
  assert.ok(gateReport(state, 'G4').items.some(i => i.label === '独立评价报告齐全'));
});

test('classroom1 需求带业务价值、优先级与状态机', () => {
  let state = createCase({ sample: 'campus' });
  assert.ok(state.requirements.every(r => r.value && r.priority && REQUIREMENT_STATUSES.includes(r.status)));
  state = advance(state).state;
  state = advance(state).state;
  state = advance(state).state;
  state = advance(state).state;
  assert.ok(state.requirements.every(r => r.status === '评审中' || r.status === '已基线'));
  state = advance(state).state;
  assert.ok(state.requirements.every(r => r.status === '已基线'));
  const spec = toDesignSpec(state);
  assert.match(spec, /业务价值：/);
  assert.match(spec, /优先级：/);
  assert.match(spec, /过程证据/);
});

test('classroom1 两道人门与基线后变更请求留痕', () => {
  let state = createCase({ sample: 'campus' });
  assert.equal(state.approvals.proposal.status, 'Approved');
  assert.equal(state.approvals.baseline.status, '待确认');
  state = advance(state).state;
  state = advance(state).state;
  state = advance(state).state;
  state = advance(state).state;
  const r = confirmBaseline(state, { approver: '产品负责人', conditions: ['POC 通过'] });
  state = r.state;
  assert.equal(state.approvals.baseline.status, 'Confirmed');
  assert.equal(state.approvals.baseline.approver, '产品负责人');
  assert.ok(state.events.some(e => e.action === 'human.confirmation'));
  const c = requestChange(state, { requirementId: 'R02', reason: '用户提出新时段规则', impact: '需重新审批' });
  state = c.state;
  assert.equal(state.changeRequests[0].status, '待评估');
  assert.equal(state.approvals.baseline.status, 'Confirmed');
  assert.ok(state.events.some(e => e.action === 'change.requested'));
});

test('classroom1 质量指标可计算', () => {
  const state = createCase({ sample: 'campus' });
  const metrics = Object.fromEntries(qualityMetrics(state));
  assert.equal(metrics['验收覆盖率'], '100%');
  assert.equal(metrics['未决开放问题'], 0);
  assert.equal(metrics['讨论轮次'], 3);
  assert.equal(metrics['基线后变更请求'], 0);
});
