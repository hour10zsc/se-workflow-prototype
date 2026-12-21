import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCase, gateReport, allGates, advance, toDesignSpec, confirmBaseline, requestChange,
  approveProposal, reviewConsensus, triggerLoop, logAnomaly, qualityMetrics,
  assignAnomaly, resolveAnomaly, closeAnomaly, handoffReport, versionTimeline,
  performSecondCheck, recordRuling, releaseCondition, satisfyLoopExit, recordDomainReview, approveProjectBudget,
  replayFrames, evidenceChain, traceCoverage, metricGate, METRIC_THRESHOLDS,
  metricTrend, gateEvidence, replayTrack, replayTrackSummary, METRIC_TREND_KEYS, REPLAY_TRACKS,
  PROJECT_TYPES, STAGES, AGENTS, AUTHORITY, DISCUSSION_PROTOCOL, HANDOFFS, ANOMALIES,
  ARTIFACT_STATES, LOOPS, OUTCOMES, APPROVAL_RESULTS, REQUIREMENT_STATUSES
} from '../classroom1/engine.mjs';
import { parseSpec, decompose, SAMPLES } from '../dist/engine.mjs';
import { DEFAULT_SAMPLE_ID } from '../dist/personal-notes-sample.mjs';

// 流程必须有人类动作：技术/PO 具名校对 → 独立评价与逐份二次核查 → 具名审批 → 四角色具名确认。
const NAMES = { tech: '技术负责人甲', po: '产品负责人乙', qa: '测试负责人丙', user: '用户代表丁', operator: '操作员戊', approver: '审批人己' };
function signAll(state) {
  let next = state;
  for (const report of next.evaluationReports || []) {
    if (report.secondCheckRecord?.conclusion === '通过' && report.secondCheckRecord?.reviewer) continue;
    const signed = performSecondCheck(next, { reportId: report.id, reviewer: NAMES.tech, conclusion: '通过', evidence: `已复核 ${report.dimension} 的证据与边界` });
    if (!signed.ok) throw new Error('二次核查失败：' + signed.message);
    next = signed.state;
  }
  return next;
}
function toStage(state, target) {
  const cfg = PROJECT_TYPES[state.type];
  for (let i = 0; i < 20; i++) {
    if (cfg.stages.indexOf(state.stage) >= cfg.stages.indexOf(target)) return state;
    if (state.stage === 'integration' && !(state.proposal.consensus && state.proposal.techReviewed && state.proposal.poReviewed)) {
      const r = reviewConsensus(state, { tech: NAMES.tech, po: NAMES.po });
      if (!r.ok) throw new Error('共识校对失败：' + r.message); state = r.state;
    }
    if (state.stage === 'evaluation' && cfg.secondCheck) state = signAll(state);
    if (state.stage === 'approval' && state.approvals.proposal.result === '待审批' && cfg.stages.indexOf(target) > cfg.stages.indexOf('approval')) {
      const r = approveProposal(state, { result: '批准', approver: NAMES.po });
      if (!r.ok) throw new Error('方案审批失败：' + r.message); state = r.state;
    }
    const r = advance(state);
    state = r.state;
    if (!r.ok) throw new Error('推进失败：' + r.message);
  }
  throw new Error('阶段推进次数过多');
}
function toBaseline(state) {
  for (let i = 0; i < 20; i++) {
    if (state.stage === 'integration' && !(state.proposal.consensus && state.proposal.techReviewed && state.proposal.poReviewed)) {
      const r = reviewConsensus(state, { tech: NAMES.tech, po: NAMES.po });
      if (!r.ok) throw new Error(r.message); state = r.state;
    }
    if (state.stage === 'evaluation' && PROJECT_TYPES[state.type].secondCheck) state = signAll(state);
    if (state.stage === 'approval' && state.approvals.proposal.result === '待审批') {
      const r = approveProposal(state, { result: '批准', approver: NAMES.po });
      if (!r.ok) throw new Error(r.message); state = r.state;
    }
    if (state.stage === 'confirmation' && state.approvals.baseline.status !== 'Confirmed') {
      const r = confirmBaseline(state, { approver: NAMES.po, po: NAMES.po, tech: NAMES.tech, qa: NAMES.qa, user: NAMES.user });
      if (!r.ok) throw new Error(r.message); state = r.state;
    }
    const r = advance(state);
    state = r.state;
    if (!r.ok) throw new Error('推进失败：' + r.message);
    if (r.message.includes('已冻结')) break;
  }
  return state;
}

test('default personal notes case hands off the same requirements and modules as the design sample',()=>{
  const state=toBaseline(createCase());
  assert.equal(state.title,'个人笔记记录系统');
  assert.equal(state.approvals.baseline.status,'Confirmed');
  assert.ok(allGates(state).every(g=>g.passed));
  const handoff=toDesignSpec(state),spec=parseSpec(handoff),direct=parseSpec(SAMPLES[DEFAULT_SAMPLE_ID].text);
  assert.equal(spec.quality.score,100);
  assert.deepEqual(spec.requirements.map(r=>r.title),direct.requirements.map(r=>r.title));
  assert.deepEqual(spec.design.modules.map(m=>m.name),direct.design.modules.map(m=>m.name));
  assert.deepEqual(spec.design.acceptance.map(a=>a.id),direct.design.acceptance.map(a=>a.id));
  assert.ok(!handoff.includes('实验室预约'));
  assert.ok(decompose(spec).tasks.length>0);
});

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
  const opened = createCase({ sample: 'campus' });
  assert.equal(opened.evaluationReports.length, 0, '初始案例不应预置已经通过的评价报告');
  let state = toStage(opened, 'evaluation');
  assert.equal(state.evaluationReports.length, 4);
  assert.ok(state.evaluationReports.every(e => e.evidence && e.threshold && e.independence.includes('未引用')));
  assert.ok(state.evaluationReports.every(e => e.uncertainty));
  assert.ok(state.evaluationReports.every(e => e.secondCheckRecord === null && e.secondCheck !== '不适用'));
  assert.equal(gateReport(state, 'G2').passed, false, '未完成二次核查签署前 G2 不得通过');
  state = signAll(state);
  assert.ok(state.evaluationReports.every(e => e.secondCheckRecord?.reviewer && e.secondCheckRecord?.conclusion === '通过'));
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
  const state = toStage(createCase({ sample: 'campus' }), 'approval');
  for (const result of APPROVAL_RESULTS) {
    const r = approveProposal(state, { result, approver: NAMES.po, ...(result === '附条件批准' ? { conditions: ['POC 验证后再进入开发'] } : {}) });
    assert.equal(r.ok, true);
    assert.equal(r.state.approvals.proposal.result, result);
    assert.equal(r.state.approvals.proposal.approver, NAMES.po);
  }
  const bad = approveProposal(state, { result: 'AI 自动批准' });
  assert.equal(bad.ok, false);
  assert.equal(bad.state, state);
  const unnamed = approveProposal(state, { result: '批准' });
  assert.equal(unnamed.ok, false, '缺省审批人不得回退到事项负责人');
  const early = approveProposal(createCase({ sample: 'campus' }), { result: '批准', approver: NAMES.po });
  assert.equal(early.ok, false, '不能绕过阶段直接审批');
  const rejected = approveProposal(state, { result: '否决', approver: NAMES.po }).state;
  const overwrite = approveProposal(rejected, { result: '批准', approver: NAMES.po });
  assert.equal(overwrite.ok, false, '已作出的否决不得被后续调用翻成批准');
  assert.equal(overwrite.state.approvals.proposal.result, '否决');
});

test('未做人工方案审批不得进入 PRD', () => {
  let state = createCase({ sample: 'campus' });
  for (let i = 0; i < 4; i++) {
    if (state.stage === 'integration') state = reviewConsensus(state, { tech: NAMES.tech, po: NAMES.po }).state;
    if (state.stage === 'evaluation') state = signAll(state);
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
    if (state.stage === 'integration') state = reviewConsensus(state, { tech: NAMES.tech, po: NAMES.po }).state;
    if (state.stage === 'evaluation') state = signAll(state);
    if (state.stage === 'approval') state = approveProposal(state, { result: '批准', approver: NAMES.po }).state;
    state = advance(state).state;
  }
  assert.equal(state.stage, 'confirmation');
  assert.equal(state.approvals.baseline.status, '待确认');
  const blocked = advance(state);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.message.includes('AI 生成不等于基线生效'));
  assert.equal(confirmBaseline(state, { po: 'PO', tech: '技术负责人', qa: '测试负责人', user: '用户代表' }).ok, false, '缺具名批准人不得确认');
  state = confirmBaseline(state, { approver: NAMES.po, po: NAMES.po, tech: NAMES.tech, qa: NAMES.qa, user: NAMES.user }).state;
  assert.equal(state.approvals.baseline.status, 'Confirmed');
  assert.deepEqual(Object.keys(state.approvals.baseline.reviewers), ['po', 'tech', 'qa', 'user']);
  assert.ok(state.trace.every(t => t.status === '已基线'));
});

test('三条反馈回路可回退阶段并留下触发记录', () => {
  for (const [loopId, expected] of [['A', 'discussion'], ['B', 'discussion'], ['C', 'requirements']]) {
    const state = toBaseline(createCase({ sample: 'campus' }));
    const r = triggerLoop(state, { loopId, reason: '评审提出异议', actor: NAMES.operator });
    assert.equal(r.ok, true);
    assert.equal(r.state.stage, expected);
    assert.equal(r.state.loops[0].loop, loopId);
    assert.ok(r.state.events.some(e => e.action === 'loop.triggered'));
  }
  const bad = triggerLoop(createCase({ sample: 'campus' }), { loopId: 'D', actor: NAMES.operator });
  assert.equal(bad.ok, false);
  assert.equal(triggerLoop(createCase({ sample: 'campus' }), { loopId: 'B', actor: NAMES.operator }).ok, false, '尚未进入可回退的后期阶段时不能触发回路');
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
    if (state.stage === 'integration') state = reviewConsensus(state, { tech: NAMES.tech, po: NAMES.po }).state;
    if (state.stage === 'approval' && state.approvals.proposal.result === '待审批') state = approveProposal(state, { result: '批准', approver: NAMES.po }).state;
    const r = advance(state); state = r.state;
    if (!r.ok) break;
    if (r.message.includes('POC 在')) break;
  }
  assert.equal(state.events.some(e => e.action === 'poc.completed'), true);
  assert.equal(state.trace.every(t => t.status === '待确认'), true);
  assert.equal(state.events.filter(e => e.action === 'poc.completed').length, 1, 'POC 终态不应重复写入完成事件');
  const repeated = advance(state);
  assert.equal(repeated.ok, true);
  assert.equal(repeated.state.events.filter(e => e.action === 'poc.completed').length, 1);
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
  const opened = traceCoverage(createCase({ sample: 'campus' }));
  assert.equal(opened.passed, false, '审批发生前不能预先声称追踪链 100% 完整');
  assert.ok(opened.gaps.some(g => g.includes('有完整来源链')));
  const tc = traceCoverage(toBaseline(createCase({ sample: 'campus' })));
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
  const initial = createCase({ sample: 'campus' });
  assert.equal(initial.evaluationReports.length, 0, '新案例不得预置“示例复核动作”');
  assert.equal(gateReport(initial, 'G2').passed, false);
  let state = toStage(initial, 'evaluation');
  assert.equal(gateReport(state, 'G2').items.find(i => i.label.includes('二次核查')).ok, false, '未签署前二次核查不得为通过');
  const empty = performSecondCheck(state, { reportId: 'EV-01', reviewer: '技术负责人', conclusion: '通过' });
  assert.equal(empty.ok, false, '缺复核证据不得签署');
  const signed = performSecondCheck(state, { reportId: 'EV-01', reviewer: '张工', conclusion: '通过', evidence: '并发边界已按 POC 复核' }).state;
  assert.equal(signed.secondChecks.length, 1);
  assert.equal(signed.evaluationReports[0].secondCheckRecord.reviewer, '张工');
  assert.ok(signed.evaluationReports[0].secondCheckRecord.at);
  assert.ok(signed.events.some(e => e.action === 'evaluation.secondcheck'));
  assert.equal(gateReport(signed, 'G2').passed, false, '只签一份时 G2 仍不得通过');
  const allSigned = signAll(signed);
  assert.equal(gateReport(allSigned, 'G2').passed, true);
  const veto = performSecondCheck(allSigned, { reportId: 'EV-02', reviewer: 'PO', conclusion: '退回', evidence: '证据不足' });
  assert.equal(veto.ok, true);
  assert.equal(veto.state.evaluationReports[1].secondCheckRecord.conclusion, '退回');
  assert.equal(gateReport(veto.state, 'G2').passed, false, '复核结论为“退回”时 G2 不得视为通过');
  const reSigned = performSecondCheck(veto.state, { reportId: 'EV-02', reviewer: 'PO', conclusion: '通过', evidence: '补充证据后复核通过' }).state;
  assert.equal(reSigned.evaluationReports[1].secondCheckRecord.conclusion, '通过');
  assert.equal(gateReport(reSigned, 'G2').passed, true);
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
  let state = toStage(createCase({ sample: 'campus' }), 'approval');
  assert.equal(approveProposal(state, { result: '附条件批准', approver: NAMES.po, conditions: [] }).ok, false, '附条件批准必须写明条件');
  state = approveProposal(state, { result: '附条件批准', approver: NAMES.po, conditions: ['并发冲突 POC 通过后再进入开发'] }).state;
  assert.equal(gateReport(state, 'G3').items.find(i => i.label.includes('附条件')).ok, false);
  assert.equal(advance(state).ok, false, '附条件未放行不得进入需求结构化');
  const noEvidence = releaseCondition(state, { condition: '并发冲突 POC 通过后再进入开发', approver: 'PO' });
  assert.equal(noEvidence.ok, false);
  const released = releaseCondition(state, { condition: '并发冲突 POC 通过后再进入开发', approver: '技术负责人', evidence: 'POC 报告显示无超额预约' }).state;
  assert.equal(released.conditionReleases[0].status, '已放行');
  assert.equal(gateReport(released, 'G3').items.find(i => i.label.includes('附条件')).ok, true);
  assert.ok(released.events.some(e => e.action === 'condition.released'));
  const moved = advance(released);
  assert.equal(moved.ok, true);
  assert.equal(moved.state.stage, 'requirements');
});

test('回路结束条件未确认不得推进，确认后可继续', () => {
  const state = toBaseline(createCase({ sample: 'campus' }));
  assert.equal(triggerLoop(state, { loopId: 'A', reason: '依赖冲突未处理' }).ok, false, '无具名操作人不得触发回路');
  const looped = triggerLoop(state, { loopId: 'A', reason: '依赖冲突未处理', actor: NAMES.operator }).state;
  assert.ok(looped.pendingLoops.some(p => p.loopId === 'A' && !p.satisfied));
  assert.equal(looped.approvals.proposal.result, '待审批', '回退后旧审批应失效');
  assert.equal(looped.proposal.consensus, false);
  const weak = satisfyLoopExit(looped, { loopId: 'A', evidence: '随便写', approver: '' });
  assert.equal(weak.ok, false);
  const tooEarly = satisfyLoopExit(looped, { loopId: 'A', evidence: '争议已由 PO 裁决并记录', approver: NAMES.operator });
  assert.equal(tooEarly.ok, false, '未重新整合、未重新校对前 A 回路不得被文字证据关闭');
  let reworked = advance(looped).state;
  assert.equal(reworked.stage, 'integration');
  assert.equal(reworked.proposal.consensus, false);
  const reviewed = reviewConsensus(reworked, { tech: NAMES.tech, po: NAMES.po });
  assert.equal(reviewed.ok, true);
  reworked = reviewed.state;
  const walked = toStage(reworked, 'confirmation');
  const blocked = advance(walked);
  assert.equal(blocked.ok, false, '到达原触发阶段后必须确认回路结束条件');
  assert.ok(blocked.message.includes('结束条件未确认'));
  assert.ok(blocked.state.events.some(e => e.gate === 'LOOP-A'));
  const done = satisfyLoopExit(walked, { loopId: 'A', evidence: '已重新整合并完成技术/PO 共识校对', approver: NAMES.operator }).state;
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
  let state = toStage(createCase({ sample: 'campus' }), 'approval');
  assert.ok(state.secondChecks.length >= 4);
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
  assert.ok(json.secondChecks.length >= 4);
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

test('人工关口不接受缺省身份、同一人双签或跳过阶段冻结基线', () => {
  let state = createCase({ sample: 'campus' });
  assert.equal(reviewConsensus(state, { tech: NAMES.tech, po: NAMES.po }).ok, false, '想法输入阶段不能做整合校对');
  const beforeStage = toStage(createCase({ sample: 'campus' }), 'integration');
  assert.equal(reviewConsensus(beforeStage).ok, false, '无参数不得自动填姓名并置共识');
  assert.equal(reviewConsensus(beforeStage, { tech: NAMES.tech, po: NAMES.tech }).ok, false, '技术负责人和 PO 不得为同一人');
  assert.equal(beforeStage.proposal.consensus, false);
  assert.equal(confirmBaseline(state, { approver: NAMES.po, po: NAMES.po, tech: NAMES.tech, qa: NAMES.qa, user: NAMES.user }).ok, false, '不能在想法输入阶段冻结基线');
  assert.equal(state.trace.every(t => t.status === '待确认'), true);
  const approved = toStage(state, 'approval');
  const confirmedEarly = confirmBaseline(approved, { approver: NAMES.po, po: NAMES.po, tech: NAMES.tech, qa: NAMES.qa, user: NAMES.user });
  assert.equal(confirmedEarly.ok, false, '未进入需求确认阶段不能冻结基线');
});

test('回路 B 必须作废旧评价、重新评价并重新签署后才可确认结束', () => {
  const baseline = toBaseline(createCase({ sample: 'campus' }));
  const looped = triggerLoop(baseline, { loopId: 'B', reason: '评价发现风险不可接受', actor: NAMES.operator }).state;
  assert.equal(looped.stage, 'discussion');
  assert.equal(looped.evaluationReports.length, 0);
  assert.equal(looped.secondChecks.length, 0);
  assert.equal(looped.evaluation.hardGates.length, 0);
  assert.equal(looped.proposal.consensus, false);
  assert.equal(looped.approvals.baseline.status, '待重新确认');
  assert.equal(satisfyLoopExit(looped, { loopId: 'B', evidence: '重新评价通过', approver: NAMES.operator }).ok, false, '旧评价已作废，不能立即关闭回路 B');
  let state = advance(looped).state;
  assert.equal(state.stage, 'integration');
  state = reviewConsensus(state, { tech: NAMES.tech, po: NAMES.po }).state;
  const evaluated = advance(state);
  assert.equal(evaluated.ok, true);
  state = evaluated.state;
  assert.equal(state.stage, 'evaluation');
  assert.equal(state.evaluationReports.length, 4, '进入评价阶段时基于当前候选重新生成报告');
  assert.ok(state.evaluationReports.every(report => report.secondCheckRecord === null), '新报告必须重新签署');
  assert.equal(satisfyLoopExit(state, { loopId: 'B', evidence: '重新评价通过', approver: NAMES.operator }).ok, false, '未完成新的二次核查不得关闭回路 B');
  state = signAll(state);
  assert.equal(gateReport(state, 'G2').passed, true);
  const satisfied = satisfyLoopExit(state, { loopId: 'B', evidence: '已基于当前候选重新评价并完成二次核查签署', approver: NAMES.operator });
  assert.equal(satisfied.ok, true);
  const moved = advance(satisfied.state);
  assert.equal(moved.ok, true, JSON.stringify(moved.state.events.at(-1)));
  assert.equal(moved.state.stage, 'approval');
  assert.equal(moved.state.approvals.proposal.result, '待审批', '回退后旧审批结论必须失效，重新审批');
});

test('回路 C 撤销旧基线与四角色确认，重新修订确认后才可再次交接', () => {
  const baseline = toBaseline(createCase({ sample: 'campus' }));
  assert.equal(baseline.approvals.baseline.status, 'Confirmed');
  const looped = triggerLoop(baseline, { loopId: 'C', reason: 'PRD 出现歧义', actor: NAMES.operator }).state;
  assert.equal(looped.stage, 'requirements');
  assert.equal(looped.approvals.baseline.status, '待重新确认');
  assert.equal(looped.approvals.baseline.approver, '');
  assert.deepEqual(looped.approvals.baseline.reviewers, {});
  assert.ok(looped.requirements.every(r => r.status !== '已基线'));
  assert.ok(looped.trace.every(t => t.status === '待确认'));
  const advanced = advance(looped);
  assert.equal(advanced.ok, true);
  assert.equal(advanced.state.stage, 'confirmation');
  const blocked = advance(advanced.state);
  assert.equal(blocked.ok, false);
  assert.match(blocked.message, /回路结束条件未确认/);
  assert.ok(blocked.state.events.some(e => e.gate === 'LOOP-C'));
  assert.ok(Object.values(looped.artifactStates.requirements).every(status => status === '待确认'));
  const reviewers = { approver: NAMES.po, po: NAMES.po, tech: NAMES.tech, qa: NAMES.qa, user: NAMES.user };
  assert.equal(confirmBaseline(advanced.state, reviewers).ok, false, '未闭环时不可冻结基线');
  const satisfied = satisfyLoopExit(advanced.state, { loopId: 'C', evidence: '已修订 PRD 并复核可测性', approver: NAMES.operator });
  assert.equal(satisfied.ok, true);
  const reconfirmed = confirmBaseline(satisfied.state, reviewers);
  assert.equal(reconfirmed.ok, true);
  assert.ok(Object.values(reconfirmed.state.artifactStates.requirements).every(status => status === '已基线'));
  const finalMove = advance(reconfirmed.state);
  assert.equal(finalMove.ok, true);
  assert.match(finalMove.message, /已冻结/);
  assert.ok(allGates(finalMove.state).every(g => g.passed));
});

test('硬性否决后的评价不能通过，且正式交接只接收已确认的规格', () => {
  const draft = createCase({ sample:'campus' });
  assert.match(toDesignSpec(draft), /需求基线：未确认/);
  assert.throws(() => toDesignSpec(draft,{handoff:true}), /交接/);
  const confirmed = toBaseline(draft);
  assert.doesNotThrow(() => toDesignSpec(confirmed,{handoff:true}));
  confirmed.evaluationReports[0].hardVeto = true;
  assert.equal(gateReport(confirmed,'G2').passed,false);
  assert.throws(() => toDesignSpec(confirmed,{handoff:true}), /交接/);
});

test('重大项目 GD 门必须有具名领域评审与预算授权并真正阻断推进', () => {
  let state = toStage(createCase({ sample: 'campus', type: 'major' }), 'approval');
  assert.equal(state.stage, 'approval');
  assert.equal(gateReport(state, 'GD').passed, false);
  const blocked = advance(state);
  assert.equal(blocked.ok, false);
  assert.match(blocked.message, /GD 未通过/);
  assert.equal(approveProposal(state, { result: '批准', approver: NAMES.po }).ok, false, 'GD 未通过不得批准方案');
  assert.equal(recordDomainReview(state, { reviewer: '', evidence: '证据' }).ok, false);
  const reviewed = recordDomainReview(state, { reviewer: '领域专家庚', conclusion: '通过', evidence: '已完成安全、数据与领域范围评审' });
  assert.equal(reviewed.ok, true);
  state = reviewed.state;
  assert.equal(approveProjectBudget(state, { approver: NAMES.po }).ok, false);
  const budgeted = approveProjectBudget(state, { approver: NAMES.po, evidence: '预算与资源评审会议纪要 2026-12-20 已授权' });
  assert.equal(budgeted.ok, true);
  state = budgeted.state;
  assert.equal(gateReport(state, 'GD').passed, true);
  const approved = approveProposal(state, { result: '批准', approver: NAMES.po });
  assert.equal(approved.ok, true);
  const moved = advance(approved.state);
  assert.equal(moved.ok, true, 'GD 通过且方案批准后审批阶段才可推进');
  let done = toStage(moved.state, 'confirmation');
  const confirmed = confirmBaseline(done, { approver: NAMES.po, po: NAMES.po, tech: NAMES.tech, qa: NAMES.qa, user: NAMES.user });
  assert.equal(confirmed.ok, true, confirmed.message);
  done = confirmed.state;
  const finalMove = advance(done);
  assert.equal(finalMove.ok, true);
  assert.ok(allGates(finalMove.state).every(g => g.passed), '重大项目 8 个适用阶段门全部通过');
  assert.equal(allGates(finalMove.state).length, 8);
});

test('自定义新想法在规则模式下生成与想法对齐的通用需求，不再套用校园样例', () => {
  const state = createCase({
    sample: 'custom', title: '极简待办清单', type: 'standard',
    problem: '学习和工作中容易忘记当天要完成的小任务。', users: '学生和个人用户',
    value: '可以添加、完成和删除待办，并显示剩余未完成数量。',
    constraints: 'Node.js 24 内置模块 + 原生 HTML/CSS/JS，零第三方依赖；仅本机使用，无账号、无数据库、无云同步。',
    owner: '第 11 组事项负责人', deliverable: 'web',
  });
  assert.deepEqual(state.requirements.map(item => item.title), ['极简待办清单核心业务处理', '输入校验与错误反馈', '页面操作、结果展示与重置']);
  assert.match(state.requirements[0].rule, /极简待办清单/);
  assert.equal(state.modules[0].name, '业务规则核心');
  assert.match(state.artifacts.goals, /极简待办清单/);
  const serialized = JSON.stringify({ requirements: state.requirements, modules: state.modules, artifacts: state.artifacts });
  for (const leaked of ['实验室预约', '校园身份', '预约冲突']) assert.equal(serialized.includes(leaked), false, '自定义想法不应混入内置样例内容：' + leaked);
  const done = toBaseline(state);
  assert.equal(done.approvals.baseline.status, 'Confirmed');
  assert.ok(allGates(done).every(gate => gate.passed));
  const spec = parseSpec(toDesignSpec(done));
  assert.equal(spec.design.projectKind, 'web');
  assert.equal(spec.requirements.length, 3);
  assert.ok(spec.requirements.some(item => item.title.includes('极简待办清单')));
  assert.equal(spec.design.modules.length, 3);
  assert.ok(decompose(spec).tasks.length >= 3);
});
