import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const html = await readFile(new URL('classroom1/offline.html', root), 'utf8');
const appJs = (html.match(/<script>([\s\S]*?)<\/script>/) || [, ''])[1];
assert.ok(appJs.includes('function renderClarify('), '离线页缺少待澄清清单视图');
assert.ok(html.includes('id="anomaly-demo-button"'), '离线页缺少异常闭环演练按钮');
assert.ok(appJs.includes('const TOUR = ['), '离线页缺少导览配置');
assert.ok(html.includes('id="tour-start"'), '离线页缺少导览入口');

function makeElement() {
  return {
    value: '', textContent: '', innerHTML: '', hidden: false, disabled: false,
    style: {}, dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    onclick: null, oninput: null, onchange: null,
    click() {}, focus() {}, setAttribute() {}, getAttribute() { return null; },
    addEventListener() {}, removeEventListener() {}
  };
}

// 用最小 DOM 桩在 Node 里执行离线页内联脚本，验证新增交互可运行、函数引用没有断链。
function boot() {
  const els = new Map();
  const seed = (sel, value) => { const el = makeElement(); el.value = value; els.set(sel, el); };
  seed('#sample-select', 'campus');
  seed('#project-type', 'standard');
  seed('#idea-title', '校园实验室预约');
  seed('#idea-problem', '学生查不到实验室可用时段，线下登记常发生时间冲突，管理员无法统计占用。');
  seed('#idea-users', '学生、实验室管理员');
  seed('#idea-constraints', '复用校园身份；首版不接支付与门禁硬件；Node.js 24 + SQLite + 原生前端。');
  const buttonGroups = new Map();
  let downloads = 0;
  const document = {
    querySelector(sel) { if (!els.has(sel)) els.set(sel, makeElement()); return els.get(sel); },
    querySelectorAll(sel) { return buttonGroups.get(sel) || []; },
    createElement() { const el = makeElement(); el.click = () => { downloads++; }; return el; },
    body: makeElement()
  };
  const storage = new Map();
  const sandbox = {
    document, console,
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    navigator: { clipboard: { writeText: async () => {} } },
    Blob: class {}, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}
  };
  const ctx = vm.createContext(sandbox);
  const expose = `;globalThis.__ui = {
    generate, render, renderClarify, renderEvents, renderTrace, refreshEventsOnly,
    renderOverview, renderGates, renderHandoffs, renderReplay, renderTimeline,
    renderRoles, renderDiscussion, renderEvaluation, renderGovernance, renderControl,
    renderConfig, renderSpec,
    traceCoverage, metricGate, handoffReport, metricTrend, gateEvidence, gateReport,
    replayFrames, replayTrackSummary, replayTrack, currentFrames, evidenceChain,
    TOUR, gotoView, renderTour, tourStep,
    startTour: () => { tourIndex = 0; gotoView(TOUR[0].view); },
    getView: () => view, getTourIndex: () => tourIndex, getState: () => state,
    logAnomaly, assignAnomaly, resolveAnomaly, closeAnomaly,
    approveProposal, triggerLoop, bindView, exportSpec,
    setState: s => { state = s; render(); },
    step: () => { ensureHumanGates(); const r = advance(state); state = r.state; return r; }
  };`;
  vm.runInContext(appJs + expose, ctx, { filename: 'classroom1-offline-inline.js' });
  const ui = ctx.__ui;
  ui.element = sel => document.querySelector(sel);
  ui.buttons = (sel, buttons) => buttonGroups.set(sel, buttons);
  ui.downloads = () => downloads;
  return ui;
}

test('离线页内联脚本可执行并出现新增交互', () => {
  const ui = boot();
  assert.equal(typeof ui.generate, 'function');
  ui.generate(false);
  assert.ok(ui.renderClarify().includes('待澄清清单'));
  const events = ui.renderEvents();
  assert.ok(events.includes('id="event-query"'));
  assert.ok(events.includes('id="event-type"'));
  assert.ok(ui.renderTrace().includes('双向覆盖与指标硬门槛'));
  assert.doesNotThrow(() => ui.refreshEventsOnly());
});

test('页面上下文可执行异常闭环演练的四个动作', () => {
  const ui = boot();
  ui.generate(false);
  let r = ui.logAnomaly(ui.getState(), { type: 'X6', detail: '验收标准不可观察' });
  assert.equal(r.ok, true);
  const id = r.state.anomalies.at(-1).id;
  r = ui.assignAnomaly(r.state, { id, owner: '测试负责人' });
  assert.equal(r.ok, true);
  r = ui.resolveAnomaly(r.state, { id, action: '改写为可观测行为', evidence: 'AC-02 / AC-03' });
  assert.equal(r.ok, true);
  r = ui.closeAnomaly(r.state, { id, verifier: '测试负责人', verification: '已按 AC-02 / AC-03 复核' });
  assert.equal(r.ok, true);
  assert.equal(r.state.anomalies.at(-1).status, '已关闭');
});

test('页面可走完流程，交接门与指标硬门槛全部达标', () => {
  const ui = boot();
  ui.generate(false);
  for (let i = 0; i < 14; i++) {
    const r = ui.step();
    if (!r.ok) throw new Error('推进失败：' + r.message);
    if (r.message.includes('已冻结')) break;
  }
  const state = ui.getState();
  assert.equal(ui.metricGate(state).passed, true);
  assert.equal(ui.traceCoverage(state).passed, true);
  assert.equal(ui.handoffReport(state).every(h => h.passed), true);
});

function finished(ui) {
  ui.generate(false);
  for (let i = 0; i < 14; i++) {
    const r = ui.step();
    if (!r.ok) throw new Error('推进失败：' + r.message);
    if (r.message.includes('已冻结')) break;
  }
  return ui.getState();
}

test('15 个视图在完整流程后均可渲染', () => {
  const ui = boot();
  finished(ui);
  const names = ['renderOverview', 'renderGates', 'renderHandoffs', 'renderReplay', 'renderTimeline',
    'renderClarify', 'renderRoles', 'renderDiscussion', 'renderEvaluation', 'renderGovernance',
    'renderControl', 'renderTrace', 'renderEvents', 'renderConfig', 'renderSpec'];
  names.forEach(name => {
    assert.doesNotThrow(() => ui[name](), name + ' 渲染抛异常');
    const out = ui[name]();
    assert.ok(typeof out === 'string' && out.length > 20, name + ' 输出为空');
  });
  assert.ok(ui.renderOverview().includes('指标趋势（按阶段节点累计）'));
  assert.ok(ui.renderGates().includes('证据：'));
  assert.ok(ui.renderReplay().includes('data-track='));
});

test('离线页暴露指标趋势、证据指针与回放分轨', () => {
  const ui = boot();
  const state = finished(ui);
  const mt = ui.metricTrend(state);
  assert.ok(mt.snapshots.length >= 5, '指标趋势缺少阶段节点');
  assert.equal(mt.snapshots.length, mt.deltas.length);
  assert.ok(mt.summary.humanActions >= 3);
  assert.equal(ui.gateEvidence('G2', '二次核查已真实签署'), 'state.secondChecks / evaluationReports[].secondCheckRecord');
  assert.ok(ui.gateReport(state, 'G3').items.every(i => i.evidence && i.evidence.length > 4));
  const frames = ui.replayFrames(state);
  assert.ok(frames.length > 0 && frames.every(f => f.track), '回放帧缺轨道');
  assert.equal(ui.currentFrames().length, frames.length);
  assert.ok(ui.replayTrackSummary(state).some(t => t.track === '人门与裁决' && t.count > 0));
  assert.ok(ui.evidenceChain(state, 'md').includes('指标趋势（按阶段节点累计）'));
});

test('导览按讲解顺序切换视图并可退出', () => {
  const ui = boot();
  ui.generate(false);
  assert.equal(ui.TOUR.length, 15);
  ui.gotoView('spec');
  assert.equal(ui.getView(), 'spec');
  ui.startTour();
  assert.equal(ui.getView(), 'overview');
  assert.equal(ui.getTourIndex(), 0);
  ui.tourStep(1);
  assert.equal(ui.getView(), 'gates');
  assert.equal(ui.getTourIndex(), 1);
  ui.tourStep(1);
  assert.equal(ui.getView(), 'handoffs');
  ui.tourStep(-1);
  assert.equal(ui.getView(), 'gates');
  assert.doesNotThrow(() => ui.renderTour());
});

test('未确认和返工规格无法通过页面按钮交接', () => {
  const ui = boot();
  ui.generate(false);
  ui.element('#handoff-button').onclick();
  assert.equal(ui.downloads(), 0);
  assert.match(ui.element('#toast').textContent, /不能交接/);
  ui.gotoView('spec');
  ui.element('#download-spec').onclick();
  assert.equal(ui.downloads(), 0);
  const state = finished(ui);
  ui.element('#handoff-button').onclick();
  assert.equal(ui.downloads(), 1);
  ui.setState(ui.triggerLoop(state, { loopId: 'C' }).state);
  ui.element('#export-spec').onclick();
  assert.equal(ui.downloads(), 1);
  assert.match(ui.element('#toast').textContent, /不能交接/);
});

test('已存在的示例复核仍可由用户重新签署', () => {
  const ui = boot();
  ui.generate(false);
  const out = ui.renderEvaluation();
  for (const report of ui.getState().evaluationReports) {
    assert.ok(out.includes('data-secondcheck="' + report.id + '"'));
    assert.ok(out.includes('id="sc-rev-' + report.id + '"'));
  }
});

test('多个审批条件分别读取各自的批准人和证据', () => {
  const ui = boot();
  const state = ui.approveProposal(finished(ui), {
    result: '附条件批准', approver: 'PO', conditions: ['并发验证通过', '权限验证通过']
  }).state;
  ui.setState(state);
  const out = ui.renderGovernance();
  assert.ok(out.includes('id="cr-by-0"') && out.includes('id="cr-by-1"'));
  assert.ok(out.includes('id="cr-ev-0"') && out.includes('id="cr-ev-1"'));
  ui.element('#cr-by-0').value = '并发复核人';
  ui.element('#cr-ev-0').value = '并发报告';
  ui.element('#cr-by-1').value = '权限复核人';
  ui.element('#cr-ev-1').value = '权限报告';
  const buttons = state.approvals.proposal.conditions.map((condition, i) => ({
    dataset: { condition, conditionIndex: String(i) }
  }));
  ui.buttons('[data-condition]', buttons);
  ui.bindView();
  buttons[1].onclick();
  const releases = ui.getState().conditionReleases;
  assert.equal(releases.length, 1);
  assert.equal(releases[0].condition, '权限验证通过');
  assert.equal(releases[0].approver, '权限复核人');
  assert.equal(releases[0].evidence, '权限报告');
});
