import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { OrchestratorStore, RECOVERY_MESSAGE } from '../server/db.mjs';

const waitFor = async (predicate, label, timeout = 6000) => {
  const deadline = Date.now() + timeout;
  do {
    if (await predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  } while (Date.now() < deadline);
  throw new Error('等待超时：' + label);
};

async function freshServer(dataDir) {
  const previous = process.env.ORCH_DATA_DIR;
  process.env.ORCH_DATA_DIR = dataDir;
  let service;
  try { service = await import('../server.mjs?lifecycle=' + randomUUID()); }
  finally { if (previous === undefined) delete process.env.ORCH_DATA_DIR; else process.env.ORCH_DATA_DIR = previous; }
  await new Promise(resolve => service.server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + service.server.address().port;
  const request = async (route, body, method = body === undefined ? 'GET' : 'POST') => {
    const response = await fetch(base + route, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: response.status, data };
  };
  const close = async () => {
    service.server.closeAllConnections?.();
    await new Promise(resolve => service.server.close(resolve));
    service.store.close();
  };
  return { ...service, request, close };
}

test('多节点失败可以逐个重试，最后一个重试后才允许启动', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'orch-multi-retry-'));
  const store = new OrchestratorStore(dir);
  const workspace = store.createWorkspace({ name: 'retry', rootPath: dir });
  const design = store.createDesign({ title: 'retry', plan: { tasks: [] } });
  store.approveDesign(design.id);
  const run = store.createRun({
    designId: design.id, workspaceId: workspace.id, baseCommit: null, worktreePath: dir, maxParallel: 2,
    nodes: [{ key: 'a', name: 'Check A', kind: 'tool', command: 'node --check a.mjs' }, { key: 'b', name: 'Check B', kind: 'tool', command: 'node --check b.mjs' }],
  });
  store.setRunStatus(run.id, 'running', { startedAt: new Date().toISOString() });
  for (const node of run.nodes) {
    const attempt = store.createNodeAttempt(run.id, node.id, 1, 'running');
    store.finishNodeAttempt(attempt.id, { status: 'failed', exitCode: 1, stderr: 'synthetic failure' });
    store.setNodeStatus(run.id, node.id, 'failed', { exitCode: 1, stderr: 'synthetic failure', finishedAt: new Date().toISOString() });
  }
  store.setRunStatus(run.id, 'failed', { error: 'two nodes failed', finishedAt: new Date().toISOString() });

  const afterFirst = store.retryNode(run.id, run.nodes[0].id);
  assert.equal(afterFirst.status, 'failed');
  assert.equal(afterFirst.nodes[0].status, 'pending');
  assert.equal(afterFirst.nodes[1].status, 'failed');
  assert.match(afterFirst.error, /仍有 1 个失败节点待重试/);
  assert.throws(() => store.retryNode(run.id, run.nodes[1].id + '-missing'), /节点不存在/);

  const afterSecond = store.retryNode(run.id, run.nodes[1].id);
  assert.equal(afterSecond.status, 'ready');
  assert.equal(afterSecond.error, null);
  assert.ok(afterSecond.nodes.every(node => node.status === 'pending'));
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

test('服务重启恢复：中断节点在继续时重新排队，审批中的运行重启后仍可裁决并继续', async t => {
  const root = mkdtempSync(path.join(tmpdir(), 'orch-restart-'));
  const dataDir = path.join(root, 'data'), workDir = path.join(root, 'work');
  const pre = new OrchestratorStore(dataDir);
  const { mkdirSync } = await import('node:fs');
  mkdirSync(workDir, { recursive: true });
  writeFileSync(path.join(workDir, 'ok.mjs'), 'export const ok = true;\n');
  writeFileSync(path.join(workDir, 'slow.test.mjs'), "import test from 'node:test';\ntest('slow fixture', async () => { await new Promise(resolve => setTimeout(resolve, 350)); });\n");
  const workspace = pre.createWorkspace({ name: 'restart fixture', rootPath: workDir });
  const design = pre.createDesign({ title: 'restart fixture', plan: { tasks: [] } });
  pre.approveDesign(design.id);

  // 1) 模拟服务在验证命令执行期间崩溃：运行 running、节点与 attempt 均 running。
  const running = pre.createRun({
    id: randomUUID(), designId: design.id, workspaceId: workspace.id, baseCommit: null, worktreePath: workDir, maxParallel: 1,
    nodes: [{ key: 'check', name: '中断的检查', kind: 'tool', command: 'node --check ok.mjs', maxAttempts: 1 }],
  });
  pre.setRunStatus(running.id, 'running', { startedAt: new Date().toISOString() });
  const interruptedAttempt = pre.createNodeAttempt(running.id, running.nodes[0].id, 1, 'running');
  assert.ok(interruptedAttempt.id);
  pre.setNodeStatus(running.id, running.nodes[0].id, 'running', { startedAt: new Date().toISOString() });

  // 2) 模拟服务在等待人工审批时崩溃：审批待处理，审批节点 waiting_human。
  const makeApprovalRun = () => {
    const run = pre.createRun({
      id: randomUUID(), designId: design.id, workspaceId: workspace.id, baseCommit: null, worktreePath: workDir, maxParallel: 1,
      nodes: [
        { key: 'approval', name: '发布审批', kind: 'approval', command: '', maxAttempts: 1 },
        { key: 'after', name: '审批后检查', kind: 'tool', command: 'node --check ok.mjs', dependsOnKeys: ['approval'], maxAttempts: 1 },
      ],
    });
    pre.setNodeStatus(run.id, run.nodes[0].id, 'waiting_human', { startedAt: new Date().toISOString() });
    const approval = pre.createApproval({ runId: run.id, nodeId: run.nodes[0].id });
    pre.setRunStatus(run.id, 'waiting_human');
    return { run, approval };
  };
  const approvedWait = makeApprovalRun(), rejectedWait = makeApprovalRun();
  pre.close();

  const api = await freshServer(dataDir);
  t.after(async () => {
    await api.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 4 });
  });

  const recovered = api.store.getRun(running.id);
  assert.equal(recovered.status, 'paused');
  assert.equal(recovered.nodes[0].status, 'failed');
  assert.match(recovered.nodes[0].stderr, /服务重启/);
  assert.equal(recovered.nodes[0].stderr, RECOVERY_MESSAGE);
  const attempts = api.store.listNodeAttempts(running.id, recovered.nodes[0].id);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].status, 'interrupted');
  assert.equal(attempts[0].finishedAt !== null, true);

  // 点击“继续”应当重新执行被中断的节点，而不是立刻再次失败。
  const resumed = await api.request(`/api/runs/${running.id}/resume`, {});
  assert.equal(resumed.status, 200, JSON.stringify(resumed.data));
  await waitFor(() => api.store.getRun(running.id).status === 'succeeded', '恢复后的运行成功');
  const finished = api.store.getRun(running.id);
  assert.equal(finished.nodes[0].status, 'succeeded');
  assert.ok(api.store.listNodeAttempts(running.id, finished.nodes[0].id).some(item => item.status === 'succeeded'));

  // 重启后审批仍可批准，节点状态被补齐，后续节点自动继续。
  const decided = await api.request(`/api/runs/${approvedWait.run.id}/approvals/${approvedWait.approval.id}/decide`, { decision: 'approved', decidedBy: 'restart-tester', comment: 'ok after restart' });
  assert.equal(decided.status, 200, JSON.stringify(decided.data));
  await waitFor(() => api.store.getRun(approvedWait.run.id).status === 'succeeded', '重启后批准的运行成功');
  const approvedRun = api.store.getRun(approvedWait.run.id);
  assert.equal(approvedRun.nodes[0].status, 'succeeded');
  assert.equal(approvedRun.nodes[1].status, 'succeeded');

  // 重启后拒绝审批则节点与运行均失败，不会静默成功。
  const rejected = await api.request(`/api/runs/${rejectedWait.run.id}/approvals/${rejectedWait.approval.id}/decide`, { decision: 'rejected', decidedBy: 'restart-tester', comment: 'not allowed' });
  assert.equal(rejected.status, 200, JSON.stringify(rejected.data));
  const rejectedRun = api.store.getRun(rejectedWait.run.id);
  assert.equal(rejectedRun.status, 'failed');
  assert.equal(rejectedRun.nodes[0].status, 'failed');
  assert.match(rejectedRun.error, /not allowed/);

  // 3) 暂停停在等待点后取消：必须唤醒执行协程并释放 active 标志。
  const slow = api.store.createRun({
    id: randomUUID(), designId: design.id, workspaceId: workspace.id, baseCommit: null, worktreePath: workDir, maxParallel: 1,
    nodes: [{ key: 'slow', name: '慢检查', kind: 'tool', command: 'node --test slow.test.mjs', maxAttempts: 1 }],
  });
  assert.equal((await api.request(`/api/runs/${slow.id}/start`, {})).status, 200);
  await waitFor(() => api.store.getRun(slow.id).nodes[0].status === 'running', '慢检查开始');
  assert.equal((await api.request(`/api/runs/${slow.id}/pause`, {})).status, 200);
  await waitFor(() => api.store.getRun(slow.id).nodes[0].status === 'succeeded', '在途检查完成');
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.equal(api.store.getRun(slow.id).status, 'paused');
  assert.equal(api.controls.get(slow.id)?.active, true);
  const cancelled = await api.request(`/api/runs/${slow.id}/cancel`, {});
  assert.equal(cancelled.status, 200);
  assert.equal(api.store.getRun(slow.id).status, 'cancelled');
  await waitFor(() => api.controls.get(slow.id)?.active === false, '取消后执行协程释放');
});
