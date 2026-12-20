import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 主前端是手工维护的单文件浏览器应用，未引入 DOM 测试依赖；这里锁定本次修复的关键契约，
// 防止后续压缩/重写时把失败原因展示、防误触付费、断线补偿和具名人工关口又改回旧行为。
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(path.join(root, 'dist/app.mjs'), 'utf8');
const classroom = readFileSync(path.join(root, 'dist/classroom1-online.mjs'), 'utf8');

test('执行页直接展示运行级失败原因，并用阶段名生成续跑按钮', () => {
  assert.match(app, /function shortRunError/);
  assert.match(app, /'失败原因':'说明'[^\n]*shortRunError\(realRun\.error\)/);
  assert.match(app, /agenticStages\.find\(item=>item\.kind===failed\.kind\)\?\.name/);
  assert.equal(app.includes("retry.textContent='从「'+(failed.taskIds?.[0]||failed.name)"), false, '不能再直接显示 T05 之类的原始任务编号');
});

test('恢复默认示例固定走规则演示，弹窗内快捷键不会误触发生成', () => {
  const resetStart = app.indexOf("$('#reset-button').addEventListener");
  const resetBlock = app.slice(resetStart, app.indexOf("$('#drawer-backdrop').addEventListener", resetStart));
  assert.match(resetBlock, /\$\('#pm-mode'\)\.value='rule';/);
  assert.match(resetBlock, /generate\(\);/);
  assert.match(app, /if\(event\.target\.closest\?\.\('dialog\[open\]'\)\)return;/);
  assert.match(app, /当前为真实 PM 模型模式，将调用付费模型生成任务。是否继续？/);
});

test('执行与观测事件流具备断线补偿、首次订阅、日志隔离与回放保持', () => {
  assert.match(app, /async function refreshRealRunSnapshot/);
  assert.match(app, /source\.addEventListener\('open',\(\)=>\{if\(realRunSource===source/);
  assert.match(app, /loadObservabilityRun\(selected, true\)/);
  assert.match(app, /obsSelectedRunId = runId;obsLiveLogs = \{\};obsCompareData = null;obsCompareRunId = ''/);
  assert.match(app, /const wasAtLatest = subscribe \|\| previousCount === 0 \|\| previousIndex >= previousCount - 1;/);
  assert.match(app, /epoch !== obsLoadEpoch \|\| obsSelectedRunId !== runId/);
});

test('课堂在线界面不再硬编码假身份，并提供二次核查与重大项目门操作', () => {
  for (const hardCoded of ['在线审批人', '在线产品负责人', '在线技术负责人', '在线测试负责人', '在线用户代表', '在线操作员']) {
    assert.equal(classroom.includes(hardCoded), false, '不应保留硬编码身份：' + hardCoded);
  }
  assert.match(classroom, /data-actor-field="\$\{key\}"/);
  assert.match(classroom, /field\('operator'/);
  assert.match(classroom, /field\('tech'/);
  assert.match(classroom, /field\('po'/);
  assert.match(classroom, /data-action="second-check"/);
  assert.match(classroom, /data-action="domain-review"/);
  assert.match(classroom, /data-action="budget-approve"/);
  assert.match(classroom, /data-action="release-condition"/);
  assert.match(classroom, /放行条件：/);
  assert.match(classroom, /data-action="moderator-continue"/);
  assert.match(classroom, /请主持人裁决建议并续议（AI建议，非人工批准）/);
  assert.match(classroom, /const discussionAction=action==='agent-discussion'\|\|action==='moderator-continue'/);
  assert.match(classroom, /requestJson\('\/api\/classroom1\/cases\/'\+id\+'\/'\+action,\{method:'POST',body:'\{"background":true\}'/, '主持人续议按钮必须向 moderator-continue 路由提交，而不能复用 agent-discussion 路由');
  assert.match(classroom, /需求基线确认后才能导出正式设计规格/);
});
