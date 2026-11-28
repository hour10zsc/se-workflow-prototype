import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const html = await readFile(new URL('classroom1/offline.html', root), 'utf8');
const appJs = (html.match(/<script>([\s\S]*?)<\/script>/) || [, ''])[1];
assert.ok(appJs.includes('function renderClarify('), '离线页缺少待澄清清单视图');
assert.ok(html.includes('id="anomaly-demo-button"'), '离线页缺少异常闭环演练按钮');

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
  const document = {
    querySelector(sel) { if (!els.has(sel)) els.set(sel, makeElement()); return els.get(sel); },
    querySelectorAll() { return []; },
    createElement() { return makeElement(); },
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
    traceCoverage, metricGate, handoffReport, getState: () => state,
    logAnomaly, assignAnomaly, resolveAnomaly, closeAnomaly,
    step: () => { ensureHumanGates(); const r = advance(state); state = r.state; return r; }
  };`;
  vm.runInContext(appJs + expose, ctx, { filename: 'classroom1-offline-inline.js' });
  return ctx.__ui;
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
