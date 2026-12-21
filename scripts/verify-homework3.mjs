import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  createCase, advance, reviewConsensus, approveProposal, confirmBaseline,
  performSecondCheck, PROJECT_TYPES, allGates, toDesignSpec, evidenceChain,
} from '../classroom1/engine.mjs';
import { parseSpec, decompose, schedule } from '../dist/engine.mjs';
import { OrchestratorStore } from '../server/db.mjs';
import { ObservabilityService } from '../server/observability.mjs';
import { createIsolatedWorktree, runCommand } from '../server/runner.mjs';
import { executionNodesFor, WORKFLOW_TEMPLATES } from '../server/workflows.mjs';

const root = path.resolve(import.meta.dirname, '..');
const demoDir = path.join(root, '.orchestrator', 'homework3-demo');
const allowed = path.join(root, '.orchestrator');
if (!demoDir.startsWith(allowed + path.sep)) throw new Error('Unsafe demo directory');
rmSync(demoDir, { recursive:true, force:true });
mkdirSync(demoDir, { recursive:true });

function gitEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GIT_CONFIG_') || key === 'GIT_DIR' || key === 'GIT_WORK_TREE') delete env[key];
  env.GIT_CONFIG_COUNT = '0';
  return env;
}
function git(args, cwd) {
  return execFileSync('git', args, { cwd, env:gitEnv(), encoding:'utf8', stdio:['ignore','pipe','pipe'] });
}
function toBaseline(state) {
  const actors = { tech: '验证技术负责人甲', po: '验证产品负责人乙', qa: '验证测试负责人丙', user: '验证用户代表丁' };
  for (let i=0;i<16;i++) {
    if (state.stage === 'integration' && !(state.proposal.consensus && state.proposal.techReviewed && state.proposal.poReviewed)) {
      const reviewed = reviewConsensus(state, { tech: actors.tech, po: actors.po, note: '验证脚本使用明确的具名校对人' });
      if (!reviewed.ok) throw new Error(reviewed.message);
      state = reviewed.state;
    }
    if (state.stage === 'evaluation' && PROJECT_TYPES[state.type].secondCheck) {
      for (const report of state.evaluationReports) {
        if (report.secondCheckRecord?.conclusion === '通过') continue;
        const signed = performSecondCheck(state, { reportId: report.id, reviewer: actors.tech, conclusion: '通过', evidence: `验证脚本：已复核 ${report.dimension} 的前提与证据` });
        if (!signed.ok) throw new Error(signed.message);
        state = signed.state;
      }
    }
    if (state.stage === 'approval' && state.approvals.proposal.result === '待审批') {
      const approved = approveProposal(state, { result: '批准', approver: actors.po });
      if (!approved.ok) throw new Error(approved.message);
      state = approved.state;
    }
    if (state.stage === 'confirmation' && state.approvals.baseline.status !== 'Confirmed') {
      const confirmed = confirmBaseline(state, { approver: actors.po, po: actors.po, tech: actors.tech, qa: actors.qa, user: actors.user });
      if (!confirmed.ok) throw new Error(confirmed.message);
      state = confirmed.state;
    }
    const result = advance(state);
    state = result.state;
    if (!result.ok) throw new Error('作业1推进失败：' + result.message);
    if (result.message.includes('已冻结')) break;
  }
  return state;
}

const state = toBaseline(createCase({ sample:'campus' }));
const gates = allGates(state);
if (!gates.every(gate => gate.passed)) throw new Error('作业1交接门未全部通过');
const designSpec = toDesignSpec(state);
const spec = parseSpec(designSpec);
const plan = decompose(spec);
const planning = schedule(plan.tasks, plan.config.concurrency);

writeFileSync(path.join(demoDir,'设计规格.md'), designSpec, 'utf8');
writeFileSync(path.join(demoDir,'作业1证据链.md'), evidenceChain(state,'md'), 'utf8');
writeFileSync(path.join(demoDir,'任务计划.json'), JSON.stringify(plan,null,2), 'utf8');

const sourceDir = path.join(demoDir,'source');
mkdirSync(sourceDir, { recursive:true });
// 仅用于回归验证脚本自身的失败分支：注入一个必然失败的断言，正常验收不会设置该变量。
const injectedFailure=process.env.SEQUENCE_VERIFY_HOMEWORK3_FAIL==='1';
writeFileSync(path.join(sourceDir,'smoke.test.mjs'), `import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('homework3 end-to-end smoke',()=>assert.equal(2+2,${injectedFailure?5:4}));\n`, 'utf8');
git(['init','-b','main'], sourceDir);
git(['config','user.name','Homework3 Verification'], sourceDir);
git(['config','user.email','hw3@example.invalid'], sourceDir);
git(['add','.'], sourceDir);
git(['commit','-m','initial homework3 fixture'], sourceDir);

// 端到端验证使用独立的临时数据目录与 worktree，避免污染正在使用的
// .orchestrator/orchestrator.sqlite，也不在主仓库留下孤儿 worktree。
const store = new OrchestratorStore(path.join(demoDir,'data'));
const observability = new ObservabilityService(store);
const workspace = store.createWorkspace({
  name:'作业3端到端案例', rootPath:sourceDir, baseRef:'HEAD', workflowTemplate:'web', maxParallel:2,
  testCommand:'node --test smoke.test.mjs', lintCommand:'node --check smoke.test.mjs', buildCommand:'node --check smoke.test.mjs',
});
const design = store.createDesign({ title:'作业1到真实执行端到端案例', revision:1, spec, plan, schedule:planning });
store.approveDesign(design.id);
const runId = randomUUID();
const worktreePath = path.join(demoDir,'worktree');
const isolated = await createIsolatedWorktree({ rootPath:sourceDir, baseRef:'HEAD', worktreePath });
const nodes = executionNodesFor(workspace, 'web', plan.tasks);
let run = store.createRun({ id:runId, designId:design.id, workspaceId:workspace.id, baseCommit:isolated.baseCommit, worktreePath, workflowTemplate:'web', maxParallel:2, nodes, tasks:plan.tasks });
observability.record(runId,'requirements.completed',{stage:state.stage,gates:gates.map(g=>({id:g.id,passed:g.passed})),requirements:spec.requirements.length,events:state.events.slice(-20)},{category:'requirements',actor:'classroom1'});
observability.record(runId,'design.generated',{projectKind:spec.design?.projectKind||'web',modules:spec.design?.modules?.length||0,requirements:spec.requirements.length},{category:'design',actor:'classroom1'});
observability.record(runId,'plan.generated',{tasks:plan.tasks.length,makespan:planning.makespan,mode:plan.generation?.mode||'rule'},{category:'design',actor:'classroom2'});
observability.record(runId,'workflow.created',{run,workflowTemplate:'web'},{actor:'verification'});
run = store.setRunStatus(runId,'running',{startedAt:new Date().toISOString()});
observability.record(runId,'workflow.started',{run},{actor:'operator'});

let failedNode = null;
while (!failedNode) {
  const snapshot = store.getRun(runId);
  const byId = new Map(snapshot.nodes.map(node => [node.id,node]));
  const ready = snapshot.nodes.filter(node => node.status === 'pending' && (node.dependsOn || []).every(id => byId.get(id)?.status === 'succeeded'));
  if (!ready.length) break;
  const batch = ready.slice(0,snapshot.maxParallel || 2);
  await Promise.all(batch.map(async node => {
    run = store.setNodeStatus(runId,node.id,'running',{startedAt:new Date().toISOString(),stdout:'',stderr:''});
    observability.record(runId,'node.started',{run,nodeId:node.id,key:node.key},{actor:'worker'});
    const result = await runCommand(node.command, worktreePath, 120000);
    const status = result.exitCode === 0 && !result.timedOut ? 'succeeded' : 'failed';
    run = store.setNodeStatus(runId,node.id,status,{exitCode:result.exitCode,stdout:result.stdout,stderr:result.stderr,finishedAt:new Date().toISOString()});
    observability.record(runId,'node.completed',{run,nodeId:node.id,key:node.key,result},{actor:'worker'});
    if (status === 'failed') failedNode = node;
  }));
}
run = store.getRun(runId);
if (failedNode) {
  run = store.setRunStatus(runId,'failed',{error:failedNode.name+' failed',finishedAt:new Date().toISOString()});
  observability.record(runId,'workflow.failed',{run},{actor:'system'});
}
if (run.status === 'running' && run.nodes.length > 0 && run.nodes.every(node => node.status === 'succeeded')) {
  run = store.setRunStatus(runId,'succeeded',{finishedAt:new Date().toISOString()});
  observability.record(runId,'workflow.succeeded',{run},{actor:'system'});
} else if (run.status === 'running') {
  // 没有失败节点但也没有可执行节点（例如依赖无法满足）同样属于验证失败。
  run = store.setRunStatus(runId,'failed',{error:'存在未完成的验证节点，运行无法继续',finishedAt:new Date().toISOString()});
  observability.record(runId,'workflow.failed',{run},{actor:'system'});
}
const summary = observability.summary(runId);
const templatePreviewWorkspace = { ...workspace, lintCommand:workspace.lintCommand || 'npm run lint', buildCommand:workspace.buildCommand || 'npm run build' };
const templateMatrix = WORKFLOW_TEMPLATES.map(template => ({
  id:template.id, name:template.name, description:template.description,
  nodes:executionNodesFor(templatePreviewWorkspace, template.id).map(node=>({name:node.name,kind:node.kind,command:node.command})),
}));
const report = {
  generatedAt:new Date().toISOString(),
  classroom1:{ stage:state.stage, gatePassed:gates.filter(g=>g.passed).length, gateTotal:gates.length, requirements:spec.requirements.length },
  classroom2:{ tasks:plan.tasks.length, makespan:planning.makespan, criticalPath:planning.critical },
  execution:{ runId, status:run.status, workflowTemplate:'web', maxParallel:run.maxParallel, worktreePath, baseCommit:isolated.baseCommit, nodes:run.nodes, tasks:run.tasks },
  observability:summary,
  templates:templateMatrix,
};
writeFileSync(path.join(demoDir,'观测汇总.json'), JSON.stringify(report,null,2), 'utf8');
const markdown = [
  '# 作业3端到端验收', '',
  `- 作业1阶段：${state.stage}`,
  `- 交接门：${gates.filter(g=>g.passed).length}/${gates.length}`,
  `- 需求：${spec.requirements.length}`,
  `- 任务：${plan.tasks.length}`,
  `- 真实运行：${runId}`,
  `- 运行状态：${run.status}`,
  '- 执行模板：web',
  `- 最大并发：${run.maxParallel}`,
  `- 观测事件：${summary.eventCount}`,
  `- 成功率：${summary.successRate}%`,
  `- 执行耗时：${summary.durationMs}ms`,
  `- 任务验证覆盖：${summary.verifiedTasks}/${summary.taskCount}（${summary.taskCoverage}%）`,
  '', '## 任务验证状态', '',
  ...run.tasks.map(task=>`- [${task.status}] ${task.taskId} ${task.title}`),
  '', '## 观测节点', '',
  ...run.nodes.map(node=>`- [${node.status}] ${node.name}：${node.command}，exit=${node.exitCode}`),
  '', '## 模板配置对比', '',
  '| 模板 | 验证节点 |', '| --- | --- |',
  ...templateMatrix.map(item=>`| ${item.name} | ${item.nodes.map(node=>node.name).join(' → ')} |`),
  '', '## 回放', '', '运行详情和逐事件回放可在“可观测运行”页面查看。',
].join('\n');
writeFileSync(path.join(demoDir,'观测汇总.md'), markdown, 'utf8');
store.close();
console.log(JSON.stringify({demoDir,runId,status:run.status,events:summary.eventCount,goals:{requirements:spec.requirements.length,tasks:plan.tasks.length,gates:`${gates.filter(g=>g.passed).length}/${gates.length}`}},null,2));
if (run.status !== 'succeeded') {
  console.error(`作业3端到端验收失败：运行 ${runId} 的状态为 ${run.status}${run.error ? '（' + run.error + '）' : ''}。证据已保存在 ${demoDir}`);
  process.exitCode = 1;
}
