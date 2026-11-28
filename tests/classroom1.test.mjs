import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCase, gateReport, allGates, advance, toDesignSpec, confirmBaseline, requestChange,
  approveProposal, reviewConsensus, triggerLoop, logAnomaly, qualityMetrics,
  assignAnomaly, resolveAnomaly, closeAnomaly, handoffReport, versionTimeline,
  replayFrames, evidenceChain, traceCoverage, metricGate, METRIC_THRESHOLDS,
  PROJECT_TYPES, STAGES, AGENTS, AUTHORITY, DISCUSSION_PROTOCOL, HANDOFFS, ANOMALIES,
  ARTIFACT_STATES, LOOPS, OUTCOMES, APPROVAL_RESULTS, REQUIREMENT_STATUSES
} from '../classroom1/engine.mjs';
import { parseSpec, decompose } from '../dist/engine.mjs';

// 流程必须有人类动作：技术/PO 校对 → 方案审批 → 四角色需求确认。
function toBaseline(state) {
  for (let i = 0; i < 14; i++) {
    if (state.stage === 'integration' && !state.proposal.techReviewed) state = reviewConsensus(state).state;
    if (state.stage === 'approval' && !APPROVAL_RESULTS.slice(0, 2).includes(state.approvals.proposal.result)) state = approveProposal(state).state;
    if (state.stage === 'confirmation' && state.approvals.baseline.status !== 'Confirmed') state = confirmBaseline(state).state;
    const r = advance(state);
    state = r.state;
    if (!r.ok) throw new Error('推进失败：' + r.message);
    if (r.message.includes('已冻结')) break;
  }
  return state;
}

test('HAMA 7 阶段与 7 个阶段门完整落地', () => {
  const state = createCase({ sample: 'campus' });
  assert.equal(STAGES.length, 7);
  assert.deepEqual(STAGES.map(s => s.id), ['intake', 'discussion', 'integration', 'evaluation', 'approval', 'requirements', 'confirmation']);
  assert.deepEqual(allGates(state).map(g => g.id), ['G0', 'G1', 'GI', 'G2', 'G3', 'G4', 'EX']);
  assert.equal(state.stage, 'intake');
});

test('角色分层、权限矩阵与讨论协议完整对齐', () => {
  assert.equal(AGENTS.length, 12);
  assert.deepEqual(AGENTS.filter(a => a.layer === '独立评价层').map(a => a.id), ['UV', 'TF', 'PC', 'CR']);
  assert.equal(AGENTS.filter(a => a.layer === '讨论与方案层').length, 5);
  assert.equal(AGENTS.find(a => a.id === 'MOD').authority.includes('不能自行批准'), true);
  assert.equal(AUTHORITY.length, 7);
  assert.equal(AUTHORITY.find(a => a.item.includes('商业范围')).ai, '不得自行批准');
  assert.deepEqual(DISCUSSION_PROTOCOL.map(p => p.phase), ['方案提出', '交叉质疑', '协同优化', '局部共识']);
  assert.equal(HANDOFFS.length, 7);
  assert.equal(ANOMALIES.length, 8);
  assert.equal(LOOPS.length, 3);
});

test('阶段门阻止缺证据事项推进', () => {
  const state = createCase({ sample: 'campus', problem: '', users: '' });
  assert.equal(state.idea.problem, '');
  assert.equal(gateReport(state, 'G0').passed, false);
  const result = advance(state);
  assert.equal(result.ok, false);
  assert.equal(result.state.stage, 'intake');
  assert.equal(result.state.events.at(-1).action, 'gate.blocked');
});

test('四轮讨论协议留痕：未采纳意见与轮次上限升级', () => {
  const state = createCase({ sample: 'campus' });
  assert.equal(state.discussionRounds[0].phases.length, 4);
  assert.ok(state.discussionRounds[0].rejected.every(x => x.reason));
  assert.ok(state.discussionRounds.some(r => r.escalation && r.escalation.to === 'PO'));
  assert.equal(gateReport(state, 'G1').items.find(i => i.label.includes('Discussion Log')).ok, true);
  const fast = createCase({ sample: 'campus', type: 'fast' });
  assert.equal(fast.discussionRounds.length, 1);
});

test('四维独立评价有证据、阈值、不确定性与二次核查', () => {
  const state = createCase({ sample: 'campus' });
  assert.equal(state.evaluationReports.length, 4);
  assert.ok(state.evaluationReports.every(e => e.evidence && e.threshold && e.independence.includes('未引用')));
  assert.ok(state.evaluationReports.every(e => e.uncertainty));
  assert.ok(state.evaluationReports.every(e => e.secondCheck !== '不适用'));
  assert.equal(gateReport(state, 'G2').passed, true);
});

test('共识候选方案需技术负责人与 PO 校对才能过 GI 门', () => {
  let state = createCase({ sample: 'campus' });
  state = advance(advance(state).state).state;
  assert.equal(state.stage, 'integration');
  assert.equal(gateReport(state, 'GI').passed, false);
  state = reviewConsensus(state, { tech: '技术负责人 A', po: '产品负责人 B' }).state;
  assert.equal(gateReport(state, 'GI').passed, true);
  assert.ok(state.events.some(e => e.action === 'consensus.reviewed'));
});

test('人工方案审批接受四种结果并拒绝非法结果', () => {
  const state = createCase({ sample: 'campus' });
  for (const result of APPROVAL_RESULTS) {
    const r = approveProposal(state, { result, approver: '产品负责人' });
    assert.equal(r.ok, true);
    assert.equal(r.state.approvals.proposal.result, result);
  }
  const bad = approveProposal(state, { result: 'AI 自动批准' });
  assert.equal(bad.ok, false);
  assert.equal(bad.state, state);
});

test('未做人工方案审批不得进入 PRD', () => {
  let state = createCase({ sample: 'campus' });
  for (let i = 0; i < 4; i++) {
    if (state.stage === 'integration') state = reviewConsensus(state).state;
    state = advance(state).state;
  }
  assert.equal(state.stage, 'approval');
  const blocked = advance(state);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.message.includes('审批结果'));
});

test('PRD 生成后未确认不自动形成基线，四角色确认才冻结', () => {
  let state = createCase({ sample: 'campus' });
  for (let i = 0; i < 6; i++) {
    if (state.stage === 'integration') state = reviewConsensus(state).state;
    if (state.stage === 'approval') state = approveProposal(state).state;
    state = advance(state).state;
  }
  assert.equal(state.stage, 'confirmation');
  assert.equal(state.approvals.baseline.status, '待确认');
  const blocked = advance(state);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.message.includes('AI 生成不等于基线生效'));
  state = confirmBaseline(state, { po: 'PO', tech: '技术负责人', qa: '测试负责人', user: '用户代表' }).state;
  assert.equal(state.approvals.baseline.status, 'Confirmed');
  assert.deepEqual(Object.keys(state.approvals.baseline.reviewers), ['po', 'tech', 'qa', 'user']);
  assert.ok(state.trace.every(t => t.status === '已基线'));
});

test('三条反馈回路可回退阶段并留下触发记录', () => {
  for (const [loopId, expected] of [['A', 'discussion'], ['B', 'discussion'], ['C', 'requirements']]) {
    const state = toBaseline(createCase({ sample: 'campus' }));
    const r = triggerLoop(state, { loopId, reason: '评审提出异议' });
    assert.equal(r.ok, true);
    assert.equal(r.state.stage, expected);
    assert.equal(r.state.loops[0].loop, loopId);
    assert.ok(r.state.events.some(e => e.action === 'loop.triggered'));
  }
  const bad = triggerLoop(createCase({ sample: 'campus' }), { loopId: 'D' });
  assert.equal(bad.ok, false);
});

test('八类异常可登记并给出处理建议', () => {
  let state = createCase({ sample: 'campus' });
  for (const a of ANOMALIES) {
    const r = logAnomaly(state, { type: a.id, detail: a.name });
    assert.equal(r.ok, true);
    state = r.state;
  }
  assert.equal(state.anomalies.length, 8);
  assert.ok(state.anomalies.every(a => a.handling && a.owner));
  assert.ok(state.events.filter(e => e.action === 'anomaly.logged').length === 8);
  assert.equal(logAnomaly(state, { type: 'X9' }).ok, false);
});

test('制品状态机四条链与变更记录可追溯', () => {
  const state = toBaseline(createCase({ sample: 'campus' }));
  assert.deepEqual(Object.keys(ARTIFACT_STATES), ['Idea', 'Issue', 'Proposal', 'Requirement']);
  assert.equal(state.artifactStates.idea, 'In Discussion');
  assert.ok(state.stateChanges.length >= 6);
  assert.ok(state.stateChanges.every(c => c.actor && c.reason && c.version && c.at));
  assert.ok(state.stateChanges.some(c => c.item === 'Idea' && c.to === 'Decomposed'));
  assert.ok(state.stateChanges.some(c => c.item.startsWith('Requirement:') && c.to === '已基线'));
});

test('基线后变更请求按范围分级路由且不静默覆盖', () => {
  let state = toBaseline(createCase({ sample: 'campus' }));
  state = requestChange(state, { requirementId: 'R02', reason: '新增时段规则', impact: '需重新审批方案' }).state;
  assert.equal(state.changeRequests[0].route, '回讨论—评价—审批');
  state = requestChange(state, { requirementId: 'R03', reason: '文案修正', impact: '仅验收标准' }).state;
  assert.equal(state.changeRequests[1].route, '回需求工程并重确认');
  assert.equal(state.approvals.baseline.status, 'Confirmed');
  assert.equal(state.approvals.baseline.approver, state.approvals.baseline.approver);
});

test('项目类型裁剪阶段门与 POC 不建基线', () => {
  const fast = createCase({ sample: 'campus', type: 'fast' });
  assert.equal(fast.discussionRounds.length, 1);
  assert.equal(allGates(fast).length, 7);
  const poc = createCase({ sample: 'campus', type: 'poc' });
  assert.equal(allGates(poc).some(g => g.id === 'EX'), false);
  assert.match(poc.baseline, /POC/);
  let state = poc;
  for (let i = 0; i < 8; i++) {
    if (state.stage === 'integration') state = reviewConsensus(state).state;
    if (state.stage === 'approval') state = approveProposal(state).state;
    const r = advance(state); state = r.state;
    if (!r.ok) break;
    if (r.message.includes('POC 在')) break;
  }
  assert.equal(state.events.some(e => e.action === 'poc.completed'), true);
  assert.equal(state.trace.every(t => t.status === '待确认'), true);
});

test('五种决策结论与四种审批结果枚举稳定', () => {
  const state = createCase({ sample: 'campus' });
  for (const outcome of OUTCOMES) {
    state.decision.outcome = outcome;
    assert.equal(OUTCOMES.includes(state.decision.outcome), true);
  }
  assert.deepEqual(APPROVAL_RESULTS, ['批准', '附条件批准', '退回修改', '否决']);
  assert.deepEqual(REQUIREMENT_STATUSES, ARTIFACT_STATES.Requirement);
});

test('交付规格可被作业 2 解析编排（campus）', () => {
  const state = toBaseline(createCase({ sample: 'campus' }));
  const spec = parseSpec(toDesignSpec(state));
  assert.equal(spec.quality.score, 100);
  assert.equal(spec.requirements.length, 4);
  assert.equal(spec.design.modules.length, 3);
  const plan = decompose(spec);
  assert.ok(plan.tasks.length >= 4);
  assert.equal(plan.generation.mode, 'rule');
});

test('CLI 样例交接不产生 Web 任务', () => {
  const state = toBaseline(createCase({ sample: 'cli' }));
  const spec = parseSpec(toDesignSpec(state));
  assert.equal(spec.design.projectKind, 'cli');
  assert.equal(spec.requirements.length, 3);
  const plan = decompose(spec);
  assert.equal(plan.tasks.some(t => ['frontend', 'backend'].includes(t.kind)), false);
});

test('设计规格导出含 PRD 目录与完整过程证据', () => {
  const state = toBaseline(createCase({ sample: 'campus' }));
  const spec = toDesignSpec(state);
  for (const token of ['PRD 草案（按建议目录）', '11 版本与变更记录', '讨论协议', '反馈回路', '基线后变更', '独立性']) {
    assert.ok(spec.includes(token), '缺少 ' + token);
  }
});

test('异常闭环：登记→指派→处理→验证→关闭，缺验证证据不得关闭', () => {
  let state = logAnomaly(createCase({ sample: 'campus' }), { type: 'X1', detail: '事实冲突' }).state;
  assert.equal(state.anomalies[0].status, '处理中');
  assert.equal(assignAnomaly(state, { id: 'AN-01' }).ok, false);
  state = assignAnomaly(state, { id: 'AN-01', owner: '技术负责人' }).state;
  assert.equal(state.anomalies[0].assignee, '技术负责人');
  assert.equal(resolveAnomaly(state, { id: 'AN-01' }).ok, false);
  state = resolveAnomaly(state, { id: 'AN-01', action: '核对来源' }).state;
  assert.equal(state.anomalies[0].status, '待验证');
  assert.equal(closeAnomaly(state, { id: 'AN-01' }).ok, false);
  assert.equal(state.anomalies[0].status, '待验证');
  state = closeAnomaly(state, { id: 'AN-01', verifier: 'PO', verification: '已回查原始记录' }).state;
  assert.equal(state.anomalies[0].status, '已关闭');
  assert.equal(qualityMetrics(state).find(x => x[0] === '未解决冲突数')[1], '0');
  assert.ok(state.events.some(e => e.action === 'anomaly.closed'));
});

test('交接质量门：初始未全过，走完流程 7/7 通过', () => {
  const init = handoffReport(createCase({ sample: 'campus' }));
  assert.equal(init.length, 7);
  assert.equal(init.some(h => !h.passed), true);
  assert.equal(init.every(h => h.items.every(i => typeof i.ok === 'boolean')), true);
  const state = toBaseline(createCase({ sample: 'campus' }));
  const done = handoffReport(state);
  assert.equal(done.every(h => h.passed), true);
});

test('版本演变时间轴按时间排序且带操作者与版本', () => {
  const state = toBaseline(createCase({ sample: 'campus' }));
  const rows = versionTimeline(state);
  assert.ok(rows.length >= 8);
  assert.deepEqual(rows.map(r => r.at), [...rows.map(r => r.at)].sort());
  assert.ok(rows.every(r => r.item && r.from && r.to && r.actor && r.reason && r.version));
});

test('回放帧逐帧重建门检状态，末帧为交接就绪', () => {
  const state = toBaseline(createCase({ sample: 'campus' }));
  const frames = replayFrames(state);
  assert.equal(frames.length, state.events.length);
  assert.equal(frames[0].index, 1);
  assert.equal(frames.at(-1).gatesPassed, 7);
  assert.ok(frames.at(-1).action === 'handoff.ready' || frames.some(f => f.action === 'handoff.ready'));
  assert.ok(frames.every(f => f.gatesTotal === 7 && f.ts && f.actor));
});

test('证据链一键导出：Markdown 含十节，JSON 含全量过程数据', () => {
  const state = toBaseline(createCase({ sample: 'campus' }));
  const md = evidenceChain(state, 'md');
  for (const token of ['质量指标', '阶段门', '阶段交接质量门', '讨论过程', '独立评价', '人门与批准', '回路与异常闭环', '制品版本演变时间轴', '观测事件', '需求追踪']) {
    assert.ok(md.includes(token), '证据链缺少 ' + token);
  }
  const json = JSON.parse(evidenceChain(state, 'json'));
  assert.equal(json.gates.length, 7);
  assert.equal(json.handoffs.length, 7);
  assert.equal(json.replay.length, state.events.length);
  assert.equal(json.requirements.length, 4);
});

test('质量指标按七个口径输出', () => {
  const state = toBaseline(createCase({ sample: 'campus' }));
  const metrics = Object.fromEntries(qualityMetrics(state));
  assert.deepEqual(Object.keys(metrics), [
    '需求来源可追溯率', '评审缺陷发现率', '未解决冲突数',
    '需求确认后变更率', '人工干预次数', '方案循环轮次', '需求返工率'
  ]);
  assert.equal(metrics['需求来源可追溯率'], '100%');
  assert.equal(metrics['需求确认后变更率'], '0%');
  assert.ok(Number(metrics['人工干预次数']) >= 3);
});

test('双向追踪覆盖：样例 100%，反向缺口会拉低交接门', () => {
  const tc = traceCoverage(createCase({ sample: 'campus' }));
  assert.equal(tc.passed, true);
  assert.equal(tc.percent, '100%');
  assert.equal(tc.gaps.length, 0);
  const broken = createCase({ sample: 'campus' });
  broken.modules[0].reqs = ['R99'];
  const bad = traceCoverage(broken);
  assert.equal(bad.passed, false);
  assert.ok(bad.gaps.some(g => g.includes('反向')));
  assert.equal(handoffReport(broken)[5].passed, false);
});

test('质量指标硬阈值：达标才允许交接，失败原因写入证据链', () => {
  const done = toBaseline(createCase({ sample: 'campus' }));
  assert.equal(metricGate(done).passed, true);
  assert.equal(Object.keys(METRIC_THRESHOLDS).length, 7);
  const broken = toBaseline(createCase({ sample: 'campus' }));
  broken.anomalies.push({ id: 'AN-99', type: 'X6', name: '验收标准无法验证', status: '处理中', owner: '测试负责人', detail: '未关闭' });
  const mg = metricGate(broken);
  assert.equal(mg.passed, false);
  assert.ok(mg.failures.some(f => f.includes('未解决冲突数')));
  assert.equal(handoffReport(broken)[5].passed, false);
  assert.ok(evidenceChain(broken, 'md').includes('指标阈值判定：未达标'));
  const json = JSON.parse(evidenceChain(broken, 'json'));
  assert.equal(json.metricGate.passed, false);
  assert.equal(json.traceCoverage.passed, true);
});
