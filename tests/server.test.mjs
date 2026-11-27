import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { OrchestratorStore } from '../server/db.mjs';
import { validateCommand, createIsolatedWorktree } from '../server/runner.mjs';

function gitEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GIT_CONFIG_') || key === 'GIT_DIR' || key === 'GIT_WORK_TREE') delete env[key];
  env.GIT_CONFIG_COUNT = '0';
  return env;
}
function git(args, cwd) {
  return execFileSync('git', args, { cwd, env:gitEnv(), encoding:'utf8', stdio:['ignore','pipe','pipe'] });
}

test('SQLite store persists workspace, approved design, run nodes and audits', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'orch-store-test-'));
  const store = new OrchestratorStore(dir);
  const workspace = store.createWorkspace({ name:'demo', rootPath:dir, baseRef:'HEAD', testCommand:'npm test', lintCommand:'', buildCommand:'' });
  const design = store.createDesign({ title:'demo design', revision:1, spec:{ requirements:[] }, plan:{ tasks:[] }, schedule:{} });
  assert.equal(store.getDesign(design.id).status, 'draft');
  store.approveDesign(design.id);
  const run = store.createRun({ designId:design.id, workspaceId:workspace.id, baseCommit:'abc', worktreePath:path.join(dir,'wt'), nodes:[{name:'Test',kind:'tool',command:'npm test'}] });
  assert.equal(store.listWorkspaces().length, 1);
  assert.equal(store.getDesign(design.id).status, 'approved');
  assert.equal(run.nodes.length, 1);
  assert.ok(store.listAudit(run.id).length >= 1);
  assert.equal(store.listAudit(run.id)[0].action, 'run.created');
  store.close();
});

test('command allowlist accepts verification commands and rejects arbitrary shell', () => {
  assert.equal(validateCommand('npm test'), 'npm test');
  assert.equal(validateCommand('git diff --check'), 'git diff --check');
  assert.equal(validateCommand('node --test tests/engine.test.mjs'), 'node --test tests/engine.test.mjs');
  assert.throws(() => validateCommand('rm -rf /'), /允许列表/);
  assert.throws(() => validateCommand('npm test && echo hacked'), /控制字符/);
});

test('isolated Git worktree is created from committed base revision', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'orch-git-test-'));
  git(['init','-b','main'], root);
  git(['config','user.name','Orchestrator Test'], root);
  git(['config','user.email','test@example.com'], root);
  writeFileSync(path.join(root,'README.md'),'base\n','utf8');
  git(['add','.'], root);
  git(['commit','-m','base'], root);
  const worktreePath = path.join(path.dirname(root), `${path.basename(root)}-worktree`);
  const result = await createIsolatedWorktree({ rootPath:root, baseRef:'HEAD', worktreePath });
  assert.equal(result.baseCommit.length, 40);
  assert.ok(existsSync(path.join(worktreePath,'README.md')));
  assert.equal(readFileSync(path.join(worktreePath,'README.md'),'utf8').trim(),'base');
});
