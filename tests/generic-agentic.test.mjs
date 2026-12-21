import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { executeAgenticNode } from '../server/agentic.mjs';
import { executeHttpAcceptance } from '../server/web-acceptance.mjs';

const devTest = [
  "import test from 'node:test';",
  "import assert from 'node:assert/strict';",
  "import { countCharacters, createApp } from '../src/index.mjs';",
  "test('按字符计数且保留首尾空格', () => assert.equal(countCharacters(' 待办 '), 4));",
  "test('缺少文本返回 INVALID_INPUT', async () => { const r = await createApp().handle({ method:'POST', path:'/api/count', body:{} }); assert.equal(r.status, 400); assert.equal(r.body.error.code, 'INVALID_INPUT'); });",
].join('\n');
const reviewTest = [
  "import test from 'node:test';",
  "import assert from 'node:assert/strict';",
  "import { countCharacters } from '../src/index.mjs';",
  "test('统计包含空格与标点的文本长度', () => assert.equal(countCharacters('a b!'), 4));",
  "test('空文本为零', () => assert.equal(countCharacters(''), 0));",
].join('\n');

const source = correct => `export function countCharacters(text) {
  if (typeof text !== 'string') return 0;
  return ${correct ? "[...text].length" : "text.trim().length"};
}
export function createApp() {
  return {
    async handle({ method, path, body }) {
      if (method === 'POST' && path === '/api/count') {
        if (!body || typeof body.text !== 'string') return { status: 400, body: { ok: false, error: { code: 'INVALID_INPUT', message: '请输入文本' } } };
        return { status: 200, body: { ok: true, characters: countCharacters(body.text) } };
      }
      return { status: 404, body: { ok: false, error: { code: 'NOT_FOUND', message: 'not found' } } };
    },
  };
}
`;
const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>字符统计</title><link rel="stylesheet" href="/style.css"></head><body><h1>字符统计</h1><input id="text" aria-label="文本"><button id="count">统计</button><output id="total"></output><script src="/app.js"></script></body></html>';
const browserScript = "const input=document.querySelector('#text'),output=document.querySelector('#total');document.querySelector('#count').addEventListener('click',async()=>{const response=await fetch('/api/count',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:input.value})});const data=await response.json();output.textContent=data.ok?String(data.characters):data.error.message;});";
const first = {
  summary: '生成了字符统计页面与接口；先保留一个有缺陷的计数实现用于验证修复。',
  files: [
    { path: 'src/index.mjs', content: source(false) },
    { path: 'public/index.html', content: html },
    { path: 'public/app.js', content: browserScript },
    { path: 'public/style.css', content: 'body{font-family:sans-serif;padding:24px}output{font-weight:700;margin-left:8px}' },
    { path: 'README.md', content: '# 字符统计\n\n统计输入文本的字符数量。' },
  ],
  tests: devTest,
};
// 修复只返回真正变化的那个源码文件：没有 tests 字段、没有其他完整文件。
const repair = { summary: '修复计数实现：不再 trim，按 Unicode 码点计数。', files: [{ path: 'src/index.mjs', content: source(true) }] };
const webPlan = {
  httpCases: [
    { name: '统计中文字符数', method: 'POST', path: '/api/count', body: { text: '待办事3' }, expect: { status: 200, jsonPath: ['characters'], equals: 4 } },
    { name: '缺少文本返回业务错误', method: 'POST', path: '/api/count', body: {}, expect: { status: 400, jsonPath: ['error', 'code'], equals: 'INVALID_INPUT' } },
  ],
  browserCases: [
    { name: '浏览器点击统计并看到结果', path: '/', steps: [{ action: 'fill', selector: '#text', value: 'abc' }, { action: 'click', selector: '#count' }, { action: 'assertText', selector: '#total', value: '3' }] },
  ],
};
const review = { summary: '独立审查字符统计产品，未发现阻断问题。', findings: [], tests: reviewTest, ...webPlan };

test('通用性：不是计算器的全新产品也能走完首次生成→部分文件修复→独立审查→真实HTTP→封装', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'orch-generic-product-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 4 }));
  const outputs = [first, repair, review];
  const calls = [];
  const call = async messages => { calls.push(messages); assert.ok(outputs.length, 'unexpected model call'); return { data: outputs.shift() }; };
  const browserRunner = async (product, plan) => plan.browserCases.map(item => ({ name: item.name, passed: true, steps: item.steps.length }));
  const run = (kind, previousResult) => executeAgenticNode({
    kind, root, design: { spec: { original: '# 字符统计\n交付形态：web\n统计输入文本的字符数量。' }, plan: { tasks: [] } },
    webAcceptance: true, call, previousResult, httpRunner: executeHttpAcceptance, browserRunner,
  });
  const ok = value => assert.equal(value.exitCode, 0, value.stdout + '\n' + value.stderr);

  ok(await run('coding'));
  const failed = await run('agent-test');
  assert.notEqual(failed.exitCode, 0, '首个错误计数实现应被开发测试发现');
  const repaired = await run('agent-test', failed);
  ok(repaired);
  assert.equal(calls.length, 2, '编码 + 一次仅含变更文件的修复');
  assert.ok(calls[1][1].content.includes('previousFiles'));
  const manifest = JSON.parse(await readFile(path.join(root, 'current.json'), 'utf8'));
  const currentDir = path.join(root, manifest.version);
  const readme = await readFile(path.join(currentDir, 'README.md'), 'utf8');
  assert.match(readme, /启动与访问/);
  assert.match(readme, /未拆分任务级测试/);
  assert.doesNotMatch(readme, /calc\.test\.js/);
  assert.equal(await readFile(path.join(currentDir, 'src/index.mjs'), 'utf8'), source(true));
  assert.equal(await readFile(path.join(currentDir, 'tests/developer.test.mjs'), 'utf8'), devTest, '原开发测试被冻结保留');

  ok(await run('code-review'));
  ok(await run('review-test'));
  ok(await run('http-acceptance'));
  ok(await run('browser-acceptance'));
  const packed = await run('agent-package');
  ok(packed);
  assert.match(packed.stdout, /sequence-product-[0-9a-f-]+\.zip/);
  const quality = JSON.parse(await readFile(path.join(root, 'quality.json'), 'utf8'));
  assert.equal(quality.dev.passed, true);
  assert.equal(quality.review.passed, true);
  assert.equal(quality.http.passed, true);
  assert.equal(quality.http.cases.some(item => item.name === '统计中文字符数' && item.passed), true);
  assert.equal(quality.browser.passed, true);
  assert.equal(outputs.length, 0);
});
