import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { OrchestratorStore } from '../server/db.mjs';
import { ObservabilityService } from '../server/observability.mjs';
import { executionNodesFor, WORKFLOW_TEMPLATES } from '../server/workflows.mjs';

const sampleTasks = [
  {id:'T01',title:'设计契约',kind:'design',role:'架构师',deps:[],requirementIds:['R01']},
  {id:'T02',title:'实现功能',kind:'feature',role:'开发',deps:['T01'],requirementIds:['R01']},
  {id:'T05',title:'集成验证',kind:'qa',role:'测试',deps:['T02'],requirementIds:['R01']},
  {id:'T06',title:'交付说明',kind:'release',role:'项目经理',deps:['T05'],requirementIds:['R01']},
];

function runFixture() {
  const store=new OrchestratorStore(mkdtempSync(path.join(tmpdir(),'orch-obs-test-')));
  const ws=store.createWorkspace({name:'obs',rootPath:process.cwd(),testCommand:'node --test tests/engine.test.mjs',lintCommand:'',buildCommand:''});
  const design=store.createDesign({title:'obs design',spec:{},plan:{tasks:[]},schedule:{}});
  store.approveDesign(design.id);
  const run=store.createRun({designId:design.id,workspaceId:ws.id,baseCommit:'abc',worktreePath:process.cwd(),workflowTemplate:'cli',nodes:[{name:'Test',kind:'test',command:'node --test tests/engine.test.mjs'}]});
  return {store,run};
}

test('observability records events, summary metrics and replay frames',()=>{
  const {store,run}=runFixture();
  const service=new ObservabilityService(store);
  store.setRunStatus(run.id,'running',{startedAt:new Date().toISOString()});
  store.setNodeStatus(run.id,run.nodes[0].id,'succeeded',{exitCode:0,stdout:'ok',finishedAt:new Date().toISOString()});
  store.setRunStatus(run.id,'succeeded',{finishedAt:new Date().toISOString()});
  service.record(run.id,'workflow.created',{run:store.getRun(run.id)});
  service.record(run.id,'node.completed',{run:store.getRun(run.id),nodeId:run.nodes[0].id});
  const summary=service.summary(run.id);
  assert.equal(service.events(run.id).length,2);
  assert.equal(summary.succeeded,1);
  assert.equal(summary.successRate,100);
  assert.equal(service.replay(run.id).frames.length,2);
  assert.equal(service.globalMetrics().totalRuns,1);
  store.close();
});

test('failed verification node can be reset for retry and audited',()=>{
  const {store,run}=runFixture();
  const node=run.nodes[0];
  store.setNodeStatus(run.id,node.id,'failed',{exitCode:1,stderr:'failed'});
  store.setRunStatus(run.id,'failed',{error:'failed'});
  const retried=store.retryNode(run.id,node.id);
  assert.equal(retried.status,'ready');
  assert.equal(retried.error,null);
  assert.equal(retried.nodes[0].status,'pending');
  assert.ok(store.listAudit(run.id).some(item=>item.action==='node.retry'));
  store.close();
});

test('project workflow templates select different verification nodes and map tasks',()=>{
  const workspace={testCommand:'npm test',lintCommand:'npm run lint',buildCommand:'npm run build'};
  const web=executionNodesFor(workspace,'web',sampleTasks);
  const data=executionNodesFor(workspace,'data',sampleTasks);
  assert.deepEqual(web.map(node=>node.kind),['diff','test','lint','build']);
  assert.deepEqual(data.map(node=>node.kind),['diff','test']);
  assert.deepEqual(web[0].taskIds,['T01','T02']);
  assert.deepEqual(web.map(node=>node.dependsOnKeys),[[],['diff'],['diff'],['test','lint']]);
  assert.deepEqual(data.map(node=>node.dependsOnKeys),[[],['diff']]);
  assert.deepEqual(web[1].taskIds,['T02','T05']);
  assert.deepEqual(web[2].taskIds,['T01','T05','T06']);
  assert.deepEqual(web[3].taskIds,['T02','T05','T06']);
  assert.ok(WORKFLOW_TEMPLATES.some(item=>item.id==='bugfix'));
});

test('run task status follows linked verification nodes',()=>{
  const store=new OrchestratorStore(mkdtempSync(path.join(tmpdir(),'orch-task-obs-')));
  const ws=store.createWorkspace({name:'task-obs',rootPath:process.cwd(),testCommand:'node --test tests/engine.test.mjs'});
  const design=store.createDesign({title:'task design',spec:{},plan:{tasks:sampleTasks},schedule:{}});
  store.approveDesign(design.id);
  const nodes=executionNodesFor(ws,'data',sampleTasks);
  const run=store.createRun({designId:design.id,workspaceId:ws.id,baseCommit:'abc',worktreePath:process.cwd(),workflowTemplate:'data',nodes,tasks:sampleTasks});
  assert.equal(run.tasks.length,4);
  store.setNodeStatus(run.id,run.nodes[0].id,'running',{startedAt:new Date().toISOString()});
  assert.equal(store.getRun(run.id).tasks.find(task=>task.taskId==='T01').status,'running');
  store.setNodeStatus(run.id,run.nodes[0].id,'succeeded',{exitCode:0,finishedAt:new Date().toISOString()});
  assert.equal(store.getRun(run.id).tasks.find(task=>task.taskId==='T01').status,'verified');
  assert.equal(store.getRun(run.id).tasks.find(task=>task.taskId==='T05').status,'pending');
  store.setNodeStatus(run.id,run.nodes[1].id,'failed',{exitCode:1,stderr:'failed',finishedAt:new Date().toISOString()});
  assert.equal(store.getRun(run.id).tasks.find(task=>task.taskId==='T05').status,'blocked');
  store.close();
});

test('interrupted runs recover to paused and expose failed in-flight nodes',()=>{
  const store=new OrchestratorStore(mkdtempSync(path.join(tmpdir(),'orch-recovery-')));
  const ws=store.createWorkspace({name:'recovery',rootPath:process.cwd(),testCommand:'npm test'});
  const design=store.createDesign({title:'recovery design',spec:{},plan:{tasks:sampleTasks},schedule:{}});
  store.approveDesign(design.id);
  const nodes=executionNodesFor(ws,'data',sampleTasks);
  const run=store.createRun({designId:design.id,workspaceId:ws.id,baseCommit:'abc',worktreePath:process.cwd(),workflowTemplate:'data',nodes,tasks:sampleTasks});
  store.setRunStatus(run.id,'running',{startedAt:new Date().toISOString()});
  store.setNodeStatus(run.id,run.nodes[0].id,'running',{startedAt:new Date().toISOString()});
  const recovered=store.recoverInterruptedRuns();
  assert.equal(recovered.length,1);
  const restored=store.getRun(run.id);
  assert.equal(restored.status,'paused');
  assert.equal(restored.nodes[0].status,'failed');
  assert.match(restored.error,/服务重启/);
  assert.equal(restored.tasks.find(task=>task.taskId==='T01').status,'blocked');
  assert.ok(store.listAudit(run.id).some(item=>item.action==='run.recovered'));
  store.close();
});
