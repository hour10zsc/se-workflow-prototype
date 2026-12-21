import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('作业3端到端验证：失败时必须非零退出，且不污染正式数据库', () => {
  const officialDb = path.join(root, '.orchestrator', 'orchestrator.sqlite');
  const before = existsSync(officialDb) ? statSync(officialDb).mtimeMs : null;
  const env = { ...process.env, SEQUENCE_VERIFY_HOMEWORK3_FAIL: '1' };
  env.Path = path.dirname(process.execPath) + path.delimiter + (env.Path || env.PATH || '');
  const run = spawnSync(process.execPath, [path.join(root, 'scripts', 'verify-homework3.mjs')], { cwd: root, env, encoding: 'utf8', timeout: 90000, windowsHide: true });
  assert.notEqual(run.status, 0, '注入失败断言后验证脚本不应以 0 退出。stdout: ' + run.stdout + '\nstderr: ' + run.stderr);
  assert.match(run.stderr, /作业3端到端验收失败/);
  const summary = JSON.parse(run.stdout.slice(run.stdout.indexOf('{'), run.stdout.lastIndexOf('}') + 1));
  assert.equal(summary.status, 'failed');
  assert.ok(existsSync(path.join(root, '.orchestrator', 'homework3-demo', 'data', 'orchestrator.sqlite')), '演示数据应保存在独立的演示数据库');
  const after = existsSync(officialDb) ? statSync(officialDb).mtimeMs : null;
  assert.equal(after, before, '验证脚本不应改动正式 .orchestrator/orchestrator.sqlite');
});
