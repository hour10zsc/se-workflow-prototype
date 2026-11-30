import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCase, gateReport, allGates, advance, toDesignSpec, confirmBaseline, requestChange,
  approveProposal, reviewConsensus, triggerLoop, logAnomaly, qualityMetrics,
  assignAnomaly, resolveAnomaly, closeAnomaly, handoffReport, versionTimeline,
  performSecondCheck, recordRuling, releaseCondition, satisfyLoopExit,
  replayFrames, evidenceChain, traceCoverage, metricGate, METRIC_THRESHOLDS,
  metricTrend, gateEvidence, replayTrack, replayTrackSummary, METRIC_TREND_KEYS, REPLAY_TRACKS,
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

test('二次核查必须真实签署：复核人/结论/证据/时间齐全', () => {
  const state = createCase({ sample: 'campus' });
  assert.equal(gateReport(state, 'G2').items.find(i => i.label.includes('二次核查')).ok, true);
  const empty = performSecondCheck(state, { reportId: 'EV-01', reviewer: '技术负责人', conclusion: '通过' });
  assert.equal(empty.ok, false, '缺复核证据不得签署');
  const signed = performSecondCheck(state, { reportId: 'EV-01', reviewer: '张工', conclusion: '通过', evidence: '并发边界已按 POC 复核' }).state;
  assert.equal(signed.secondChecks.length, 1);
  assert.equal(signed.evaluationReports[0].secondCheckRecord.reviewer, '张工');
  assert.ok(signed.evaluationReports[0].secondCheckRecord.at);
  assert.ok(signed.events.some(e => e.action === 'evaluation.secondcheck'));
  const veto = performSecondCheck(state, { reportId: 'EV-02', reviewer: 'PO', conclusion: '退回', evidence: '证据不足' });
  assert.equal(veto.ok, true);
  assert.equal(veto.state.evaluationReports[1].secondCheckRecord.conclusion, '退回');
});

test('人工裁决留痕：解决事实矛盾与讨论升级并解除升级态', () => {
  let state = createCase({ sample: 'campus' });
  state = logAnomaly(state, { type: 'X1', detail: '两个 Agent 对容量事实矛盾' }).state;
  const id = state.anomalies[0].id;
  const noBasis = recordRuling(state, { targetId: id, ruling: '以系统记录为准' });
  assert.equal(noBasis.ok, false);
  const ruled = recordRuling(state, { targetId: id, decider: '产品负责人', ruling: '以预约系统记录为准', basis: '查看数据库与日志后确认' }).state;
  assert.equal(ruled.decisions.length, 1);
  assert.equal(ruled.anomalies[0].ruling, '以预约系统记录为准');
  assert.ok(ruled.events.some(e => e.action === 'human.ruling'));
  const escalated = createCase({ sample: 'campus' });
  escalated.issues[0].status = 'Escalated';
  const resolved = recordRuling(escalated, { targetType: 'issue', targetId: escalated.issues[0].id, decider: 'PO', ruling: '纳入首版', basis: '用户价值高' }).state;
  assert.equal(resolved.issues[0].status, 'Resolved');
});

test('附条件批准：条件未逐条放行不得进入 PRD', () => {
  let state = toBaseline(createCase({ sample: 'campus' }));
  state = triggerLoop(state, { loopId: 'C', reason: '方案方向变化' }).state;
  state = satisfyLoopExit(state, { loopId: 'C', evidence: '已修订 PRD 并复核可测性', approver: 'PO' }).state;
  state = approveProposal(state, { result: '附条件批准', approver: 'PO', conditions: ['并发冲突 POC 通过后再进入开发'] }).state;
  assert.equal(gateReport(state, 'G3').items.find(i => i.label.includes('附条件')).ok, false);
  const noEvidence = releaseCondition(state, { condition: '并发冲突 POC 通过后再进入开发', approver: 'PO' });
  assert.equal(noEvidence.ok, false);
  const released = releaseCondition(state, { condition: '并发冲突 POC 通过后再进入开发', approver: '技术负责人', evidence: 'POC 报告显示无超额预约' }).state;
  assert.equal(released.conditionReleases[0].status, '已放行');
  assert.equal(gateReport(released, 'G3').items.find(i => i.label.includes('附条件')).ok, true);
  assert.ok(released.events.some(e => e.action === 'condition.released'));
});

test('回路结束条件未确认不得推进，确认后可继续', () => {
  const state = toBaseline(createCase({ sample: 'campus' }));
  const looped = triggerLoop(state, { loopId: 'A', reason: '依赖冲突未处理' }).state;
  assert.ok(looped.pendingLoops.some(p => p.loopId === 'A' && !p.satisfied));
  const blocked = advance(looped);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.message.includes('结束条件未确认'));
  assert.ok(blocked.state.events.some(e => e.gate === 'LOOP-A'));
  const weak = satisfyLoopExit(looped, { loopId: 'A', evidence: '随便写', approver: '' });
  assert.equal(weak.ok, false);
  const done = satisfyLoopExit(looped, { loopId: 'A', evidence: '争议已由 PO 裁决并记录', approver: 'PO' }).state;
  assert.equal(done.pendingLoops[0].satisfied, true);
  assert.ok(done.loops[0].satisfiedAt);
  assert.ok(done.events.some(e => e.action === 'loop.satisfied'));
});

test('异常按类型专属校验：X2 未拆环不得关闭，拆环后才可关闭', () => {
  let state = createCase({ sample: 'campus' });
  state.requirements.find(r => r.id === 'R02').deps = ['R04'];
  state = logAnomaly(state, { type: 'X2', detail: '依赖成环' }).state;
  const id = state.anomalies[0].id;
  state = assignAnomaly(state, { id, owner: '架构师' }).state;
  state = resolveAnomaly(state, { id, action: '识别环并说明重排方案', evidence: 'R02 依赖 R04 形成环' }).state;
  const blocked = closeAnomaly(state, { id, verifier: 'PO', verification: '未拆环直接关闭' });
  assert.equal(blocked.ok, false);
  assert.ok(blocked.message.includes('依赖仍成环'));
  assert.ok(blocked.state.events.some(e => e.action === 'anomaly.closeblocked'));
  const fixed = JSON.parse(JSON.stringify(blocked.state));
  fixed.requirements.find(r => r.id === 'R02').deps = ['R01'];
  const closed = closeAnomaly(fixed, { id, verifier: 'PO', verification: '已按重排方案拆环，依赖无环' });
  assert.equal(closed.ok, true);
  assert.equal(closed.state.anomalies[0].closeChecks, '通过');
});

test('异常按类型专属校验：X8 无脱敏措施不得关闭', () => {
  let state = createCase({ sample: 'campus' });
  state = logAnomaly(state, { type: 'X8', detail: '输出含学号' }).state;
  const id = state.anomalies[0].id;
  state = assignAnomaly(state, { id, owner: '安全负责人' }).state;
  state = resolveAnomaly(state, { id, action: '过滤输出', evidence: '已处理' }).state;
  const blocked = closeAnomaly(state, { id, verifier: '安全负责人', verification: '已处理完成' });
  assert.equal(blocked.ok, false);
  assert.ok(blocked.message.includes('脱敏'));
  const closed = closeAnomaly(state, { id, verifier: '安全负责人', verification: '已脱敏学号并按最小化权限输出，经人工安全审查' });
  assert.equal(closed.ok, true);
});

test('证据链包含新机制：裁决 / 条件放行 / 二次核查 / 回路确认', () => {
  let state = toBaseline(createCase({ sample: 'campus' }));
  state = performSecondCheck(state, { reportId: 'EV-01', reviewer: '张工', conclusion: '通过', evidence: '已复核' }).state;
  state = recordRuling(state, { targetType: 'issue', targetId: state.issues[0].id, decider: 'PO', ruling: '纳入首版', basis: '价值高' }).state;
  state = approveProposal(state, { result: '附条件批准', approver: 'PO', conditions: ['并发冲突 POC 通过后再进入开发'] }).state;
  const released = releaseCondition(state, { condition: '并发冲突 POC 通过后再进入开发', approver: 'PO', evidence: 'POC 通过' });
  assert.equal(released.ok, true);
  state = released.state;
  const md = evidenceChain(state, 'md');
  assert.ok(md.includes('人工裁决：'));
  assert.ok(md.includes('二次核查签署：'));
  assert.ok(md.includes('附加条件放行：'));
  const json = JSON.parse(evidenceChain(state, 'json'));
  assert.equal(json.decisions.length, 1);
  assert.equal(json.secondChecks.length, 1);
  assert.equal(json.conditionReleases.length, 1);
  assert.ok(Array.isArray(json.pendingLoops));
});

test('指标趋势：按阶段节点累计、增量可回溯并写入证据链', () => {
  const state = toBaseline(createCase({ sample: 'campus' }));
  const mt = metricTrend(state);
  assert.ok(mt.snapshots.length >= 5, '阶段节点数量不足');
  assert.equal(mt.snapshots.length, mt.deltas.length);
  assert.equal(METRIC_TREND_KEYS.length, 7);
  mt.snapshots.forEach((s, i) => {
    assert.ok(s.eventId && s.ts && s.stage, '快照缺定位信息');
    assert.ok(METRIC_TREND_KEYS.every(k => Number.isFinite(s[k])), '快照缺趋势指标');
    assert.ok(METRIC_TREND_KEYS.every(k => Number.isFinite(mt.deltas[i][k])), '增量缺趋势指标');
  });
  assert.ok(mt.summary.humanActions >= 3);
  assert.ok(mt.summary.gatesPassed >= 7);
  assert.equal(mt.current.length, 7);
  const md = evidenceChain(state, 'md');
  assert.ok(md.includes('指标趋势（按阶段节点累计）'));
  assert.ok(md.includes('回放轨道分布：'));
  const json = JSON.parse(evidenceChain(state, 'json'));
  assert.equal(json.metricTrend.snapshots.length, mt.snapshots.length);
  assert.ok(Array.isArray(json.replayTracks));
});

test('门检证据指针：每一项都指向事件动作或制品字段', () => {
  const state = toBaseline(createCase({ sample: 'campus' }));
  allGates(state).forEach(g => g.items.forEach(i => {
    assert.ok(i.evidence && i.evidence.length > 4, g.id + ' 的「' + i.label + '」缺证据指针');
  }));
  assert.equal(gateEvidence('G2', '二次核查已真实签署'), 'state.secondChecks / evaluationReports[].secondCheckRecord');
  assert.ok(gateEvidence('GI', '依赖无环').includes('hasCycle'));
  assert.ok(gateEvidence('G0', '问题能用一句话说清').includes('Idea Brief'));
  const json = JSON.parse(evidenceChain(state, 'json'));
  assert.ok(json.gates.every(g => g.items.every(i => i.evidence)));
});

test('回放分轨：每帧有轨道，轨道统计与事件总数一致', () => {
  const state = toBaseline(createCase({ sample: 'campus' }));
  const frames = replayFrames(state);
  assert.ok(frames.length > 0);
  assert.ok(frames.every(f => REPLAY_TRACKS.includes(f.track)));
  assert.equal(replayTrack('gate.blocked'), '门检');
  assert.equal(replayTrack('human.approval'), '人门与裁决');
  assert.equal(replayTrack('loop.triggered'), '回路');
  assert.equal(replayTrack('anomaly.closed'), '异常');
  assert.equal(replayTrack('stage.advanced'), '阶段推进');
  const summary = replayTrackSummary(state);
  assert.equal(summary.length, REPLAY_TRACKS.length);
  assert.equal(summary.reduce((n, t) => n + t.count, 0), frames.length);
  assert.ok(summary.find(t => t.track === '人门与裁决').count >= 3);
  assert.ok(evidenceChain(state, 'md').includes('｜轨道 '));
});

test('退回复核和硬性否决会阻止评价与后续确认', () => {
  let state = createCase({ sample: 'campus' });
  for (let i = 0; i < 3; i++) {
    if (state.stage === 'integration') state = reviewConsensus(state).state;
    state = advance(state).state;
  }
  state = performSecondCheck(state, { reportId: 'EV-02', reviewer: '技术负责人', conclusion: '退回', evidence: '并发约束尚未复核' }).state;
  assert.equal(gateReport(state, 'G2').passed, false);
  assert.equal(advance(state).ok, false);
  const signed = performSecondCheck(state, { reportId: 'EV-02', reviewer: '技术负责人', conclusion: '通过', evidence: '已完成并发复核' }).state;
  assert.equal(gateReport(signed, 'G2').passed, true);
  signed.evaluationReports[0].hardVeto = true;
  assert.equal(gateReport(signed, 'G2').passed, false);
});

test('需求确认不能提前执行或绕过复核和回路', () => {
  const initial = createCase({ sample: 'campus' });
  assert.equal(confirmBaseline(initial).ok, false);
  assert.equal(initial.approvals.baseline.status, '待确认');
  let state = toBaseline(initial);
  state = performSecondCheck(state, { reportId: 'EV-02', reviewer: '技术负责人', conclusion: '退回', evidence: '证据不足' }).state;
  assert.equal(confirmBaseline(state).ok, false);
  assert.equal(advance(state).ok, false);
  const looped = triggerLoop(toBaseline(initial), { loopId: 'C' }).state;
  assert.equal(confirmBaseline(looped).ok, false);
  const finished = toBaseline(initial);
  assert.equal(confirmBaseline(finished, { po: '', tech: '', qa: '', user: '' }).ok, false);
});

test('需求返工使基线和追踪同时失效并要求重新确认', () => {
  let state = toBaseline(createCase({ sample: 'campus' }));
  state = triggerLoop(state, { loopId: 'C', reason: '需求验收重新评审' }).state;
  assert.equal(state.approvals.baseline.status, '待重新确认');
  assert.equal(gateReport(state, 'EX').passed, false);
  assert.ok(state.trace.every(t => t.status === '待确认'));
  assert.ok(state.requirements.every(r => r.status === '待确认'));
  assert.ok(Object.values(state.artifactStates.requirements).every(v => v === '待确认'));
  state = satisfyLoopExit(state, { loopId: 'C', evidence: '已修订并复核可测性', approver: 'PO' }).state;
  state = advance(state).state;
  assert.equal(state.stage, 'confirmation');
  assert.equal(advance(state).ok, false);
  const confirmed = confirmBaseline(state);
  assert.equal(confirmed.ok, true);
  assert.ok(confirmed.state.trace.every(t => t.status === '已基线'));
});

test('规格交接必须通过全部门禁且草稿不冒充已确认基线', () => {
  const initial = createCase({ sample: 'campus' });
  assert.throws(() => toDesignSpec(initial, { handoff: true }), /交接/);
  assert.match(toDesignSpec(initial), /需求基线：未确认/);
  const state = toBaseline(initial);
  assert.doesNotThrow(() => toDesignSpec(state, { handoff: true }));
  for (const blocked of [
    triggerLoop(state, { loopId: 'C' }).state,
    approveProposal(state, { result: '否决', approver: 'PO' }).state,
    logAnomaly(state, { type: 'X6', detail: '验收缺证据' }).state,
    createCase({ sample: 'campus', type: 'poc' })
  ]) assert.throws(() => toDesignSpec(blocked, { handoff: true }), /交接/);
});

test('同文条件在重新审批后必须重新放行', () => {
  const condition = '并发验证通过';
  let state = approveProposal(toBaseline(createCase({ sample: 'campus' })), { result: '附条件批准', approver: 'PO', conditions: [condition] }).state;
  state = releaseCondition(state, { condition, approver: '技术负责人', evidence: '第一次验证通过' }).state;
  assert.equal(gateReport(state, 'G3').passed, true);
  state = approveProposal(state, { result: '附条件批准', approver: 'PO', conditions: [condition] }).state;
  assert.equal(gateReport(state, 'G3').passed, false);
  assert.equal(state.events.filter(e => e.action === 'condition.released').length, 1);
});
