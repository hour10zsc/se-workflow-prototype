import { parseSpec, planFromCandidate } from './dist/engine.mjs';
import http from 'node:http';
import { readFile, writeFile, mkdir, stat, lstat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';
import { OrchestratorStore } from './server/db.mjs';
import { validateCommand, runCommand, createIsolatedWorktree } from './server/runner.mjs';
import { configureModel, modelStatus, reviewSpec, testModel, generateModelPlan, getAgentConfig, initializeModelConfig, assertRoleModels } from './server/model.mjs';
import { ObservabilityService } from './server/observability.mjs';
import { WORKFLOW_TEMPLATES, executionNodesFor } from './server/workflows.mjs';
import { Classroom1OnlineService } from './server/classroom1-online.mjs';
import { runAgentDiscussion, proposeModeratorRuling, DISCUSSION_ROLES } from './server/agent-discussion.mjs';
import { executeAgenticNode, readAcceptanceMatrix } from './server/agentic.mjs';
import { acceptanceBaseline } from './server/incremental.mjs';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const staticRoot = path.join(projectRoot, 'dist');
const dataDir = process.env.ORCH_DATA_DIR || path.join(projectRoot, '.orchestrator');
const store = new OrchestratorStore(dataDir);
initializeModelConfig(dataDir);
const observability = new ObservabilityService(store);
const classroom1Online = new Classroom1OnlineService(store);
const discussionInFlight = new Map();
const discussionStatuses = new Map();
const MAX_MODERATOR_CONTINUATIONS = 2;
function updateDiscussion(id,patch){
  const status={...discussionStatuses.get(id),...patch,updatedAt:new Date().toISOString()};
  discussionStatuses.set(id,status);
  if(discussionStatuses.size>100)for(const key of discussionStatuses.keys())if(key!==id&&!discussionInFlight.has(key)){discussionStatuses.delete(key);break;}
  return status;
}
const recoveredRuns = store.recoverInterruptedRuns();
for (const item of recoveredRuns) {
  const recoveredRun = store.getRun(item.id);
  observability.record(item.id,'workflow.recovered',{run:recoveredRun,message:recoveredRun?.error},{category:'lifecycle',actor:'system'});
}
const clients = new Map();
const controls = new Map();
const types = { '.html':'text/html; charset=utf-8', '.css':'text/css', '.mjs':'text/javascript; charset=utf-8', '.svg':'image/svg+xml' };

function json(res, status, payload) {
  res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store' });
  res.end(JSON.stringify(payload));
}

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 2 * 1024 * 1024) throw new Error('请求体过大');
  }
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw new Error('JSON 格式无效'); }
}

function broadcast(runId, payload, options={}) {
  if (payload?.type && options.record !== false) observability.record(runId, payload.type, payload);
  const set = clients.get(runId);
  if (!set) return;
  const message = `event: run\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of set) res.write(message);
}

function delay(ms){return new Promise(resolve=>setTimeout(resolve,ms));}

async function createReleaseArtifact(run,node){
  const artifactDir=path.join(dataDir,'artifacts');
  await mkdir(artifactDir,{recursive:true});
  const manifest={
    runId:run.id,workflowTemplate:run.workflowTemplate,commitSha:run.baseCommit,
    generatedAt:new Date().toISOString(),tasks:run.tasks.map(task=>({id:task.taskId,status:task.status,title:task.title})),
    nodes:run.nodes.map(item=>({key:item.key,kind:item.kind,status:item.status})),
  };
  const body=JSON.stringify(manifest,null,2);
  const artifactPath=path.join(artifactDir,run.id+'-'+node.key+'.json');
  await writeFile(artifactPath,body,'utf8');
  const info=await stat(artifactPath);
  return store.createArtifact({
    runId:run.id,nodeId:node.id,name:run.workflowTemplate+' release manifest',kind:'manifest',path:artifactPath,
    sizeBytes:info.size,sha256:createHash('sha256').update(body).digest('hex'),metadata:{commitSha:run.baseCommit,taskCount:run.tasks.length},
  });
}

async function performSpecialNode(runId,node,control){
  const run=store.getRun(runId);
  if(node.kind==='artifact'){
    store.setNodeStatus(runId,node.id,'running',{startedAt:new Date().toISOString(),stdout:'',stderr:''});
    broadcast(runId,{type:'node.updated',run:store.getRun(runId),nodeId:node.id});
    const artifact=await createReleaseArtifact(store.getRun(runId),node);
    store.setNodeStatus(runId,node.id,'succeeded',{exitCode:0,stdout:'artifact '+artifact.id,finishedAt:new Date().toISOString()});
    observability.record(runId,'artifact.created',{run:store.getRun(runId),nodeId:node.id,artifact},{actor:'system'});
    broadcast(runId,{type:'node.updated',run:store.getRun(runId),nodeId:node.id,artifact});
    return 'succeeded';
  }
  if(node.kind==='deploy'){
    store.setNodeStatus(runId,node.id,'running',{startedAt:new Date().toISOString(),stdout:'',stderr:''});
    broadcast(runId,{type:'node.updated',run:store.getRun(runId),nodeId:node.id});
    const artifact=store.listArtifacts(runId)[0]||null;
    const deployment=store.createDeployment({
      runId,environment:node.environment||'staging',status:'succeeded',version:run.baseCommit?.slice(0,8),
      artifactId:artifact?.id,commitSha:run.baseCommit,metadata:{nodeId:node.id,workflowTemplate:run.workflowTemplate},
    });
    store.setNodeStatus(runId,node.id,'succeeded',{exitCode:0,stdout:'deployment '+deployment.id,finishedAt:new Date().toISOString()});
    observability.record(runId,'deployment.succeeded',{run:store.getRun(runId),nodeId:node.id,deployment},{actor:'system'});
    broadcast(runId,{type:'node.updated',run:store.getRun(runId),nodeId:node.id,deployment});
    return 'succeeded';
  }
  if(node.kind==='approval'){
    store.setNodeStatus(runId,node.id,'waiting_human',{startedAt:new Date().toISOString(),stdout:'',stderr:''});
    store.setRunStatus(runId,'waiting_human');
    const approval=store.createApproval({runId,nodeId:node.id,requestedBy:'system'});
    observability.record(runId,'human.waiting',{run:store.getRun(runId),nodeId:node.id,approval},{category:'human',actor:'system'});
    broadcast(runId,{type:'approval.requested',run:store.getRun(runId),nodeId:node.id,approval});
    const decision=await new Promise(resolve=>{control.approvalWaiters.set(node.id,resolve);});
    control.approvalWaiters.delete(node.id);
    if(control.cancelled||decision.decision==='cancelled'){
      store.setNodeStatus(runId,node.id,'cancelled',{stderr:'运行已取消',finishedAt:new Date().toISOString()});
      return 'cancelled';
    }
    if(decision.decision==='approved'){
      store.setNodeStatus(runId,node.id,'succeeded',{exitCode:0,stdout:'approved by '+(decision.decidedBy||'operator'),finishedAt:new Date().toISOString()});
      store.setRunStatus(runId,'running');
      observability.record(runId,'approval.approved',{run:store.getRun(runId),nodeId:node.id,approval:decision},{category:'human',actor:decision.decidedBy||'operator'});
      broadcast(runId,{type:'approval.approved',run:store.getRun(runId),nodeId:node.id,approval:decision});
      return 'succeeded';
    }
    store.setNodeStatus(runId,node.id,'failed',{exitCode:1,stderr:decision.comment||'审批拒绝',finishedAt:new Date().toISOString()});
    observability.record(runId,'approval.rejected',{run:store.getRun(runId),nodeId:node.id,approval:decision},{category:'human',actor:decision.decidedBy||'operator'});
    broadcast(runId,{type:'approval.rejected',run:store.getRun(runId),nodeId:node.id,approval:decision});
    return 'failed';
  }
  return null;
}

async function executeCommandNode(runId,node,worktreePath,control){
  const maxAttempts=Math.max(1,node.maxAttempts||1);
  const priorAttempts=node.attemptCount?store.listNodeAttempts(runId,node.id):[];
  // interrupted 表示上次进程被重启打断，并不是模型/命令的真实失败；
  // 不能据此触发 Agent 的“修复”分支，只把它当作没有历史结果重新执行。
  let previousResult=priorAttempts.filter(a=>!['running','interrupted'].includes(a.status)).at(-1)||null;
  for(let attempt=1;attempt<=maxAttempts;attempt++){
    if(control.cancelled) return 'cancelled';
    const startedAt=new Date().toISOString();
    const attemptRecord=store.createNodeAttempt(runId,node.id,priorAttempts.length+attempt,'running');
    store.setNodeStatus(runId,node.id,'running',{startedAt,stderr:'',stdout:'',attemptCount:attempt});
    broadcast(runId,{type:'node.attempt.started',run:store.getRun(runId),nodeId:node.id,attempt:attemptRecord});
    const abortController=new AbortController();
    control.aborts.set(node.id,abortController);
    const executionOptions={
      signal:abortController.signal,
      onOutput({stream,chunk}){
        broadcast(runId,{type:'node.log',runId,nodeId:node.id,attemptNo:attempt,stream,chunk,at:new Date().toISOString()},{record:false});
      },
    };
    let result;
    try{
      const run=store.getRun(runId);
      result=run.workflowTemplate==='agentic'
        ? await executeAgenticNode({kind:node.kind,taskId:node.taskIds?.[0],incremental:run.nodes.some(item=>item.kind==="task-development"),root:worktreePath,design:store.getDesign(run.designId),previousResult,webAcceptance:run.nodes.some(item=>item.kind==='http-acceptance'),...executionOptions})
        : await runCommand(node.command,worktreePath,node.timeoutMs||600000,executionOptions);
      if(result.artifact&&result.exitCode===0&&!result.cancelled&&!result.timedOut){
        const artifact=store.createArtifact({runId,nodeId:node.id,...result.artifact});
        observability.record(runId,'artifact.created',{run:store.getRun(runId),nodeId:node.id,artifact},{actor:'system'});
      }
    }catch(error){
      result={exitCode:-1,stdout:'',stderr:error.message,timedOut:false,cancelled:abortController.signal.aborted};
    }
    previousResult=result;
    control.aborts.delete(node.id);
    const status=result.cancelled?'cancelled':result.exitCode===0&&!result.timedOut?'succeeded':'failed';
    store.finishNodeAttempt(attemptRecord.id,{status,exitCode:result.exitCode,stdout:result.stdout,stderr:result.stderr,finishedAt:new Date().toISOString()});
    store.setNodeStatus(runId,node.id,status,{exitCode:result.exitCode,stdout:result.stdout,stderr:result.stderr,finishedAt:new Date().toISOString(),attemptCount:attempt});
    broadcast(runId,{type:'node.attempt.finished',run:store.getRun(runId),nodeId:node.id,attemptNo:attempt,result});
    if(status==='succeeded'||status==='cancelled') return status;
    if(attempt<maxAttempts){
      store.setNodeStatus(runId,node.id,'retrying',{stderr:result.stderr,stdout:result.stdout,attemptCount:attempt});
      broadcast(runId,{type:'node.retry',run:store.getRun(runId),nodeId:node.id,attemptNo:attempt,nextAttempt:attempt+1});
      await delay(Number(node.retryPolicy?.backoffMs)||300*attempt);
    }else{
      return 'failed';
    }
  }
  return 'failed';
}

async function executeNode(runId,node,worktreePath,control){
  const special=await performSpecialNode(runId,node,control);
  if(special) return special;
  return executeCommandNode(runId,node,worktreePath,control);
}

async function executeRun(runId){
  if(controls.get(runId)?.active) return;
  const existing=store.getRun(runId);
  if(!existing) throw new Error('运行不存在');
  const control=controls.get(runId)||{paused:false,resume:null,cancelled:false,aborts:new Map(),approvalWaiters:new Map()};
  control.active=true;control.cancelled=false;control.aborts=control.aborts||new Map();control.approvalWaiters=control.approvalWaiters||new Map();
  controls.set(runId,control);
  store.setRunStatus(runId,'running',{startedAt:existing.startedAt||new Date().toISOString()});
  broadcast(runId,{type:'run.updated',run:store.getRun(runId)});
  const inFlight=new Map();
  try{
    while(true){
      if(control.cancelled){
        const current=store.getRun(runId);
        for(const node of current.nodes.filter(item=>!['succeeded','failed','cancelled'].includes(item.status))) store.setNodeStatus(runId,node.id,'cancelled',{finishedAt:new Date().toISOString()});
        store.setRunStatus(runId,'cancelled',{finishedAt:new Date().toISOString(),error:'运行已取消'});
        broadcast(runId,{type:'run.cancelled',run:store.getRun(runId)});
        return;
      }
      if(control.paused){
        const pausedRun=store.getRun(runId);
        if(pausedRun.status!=='paused'){
          store.setRunStatus(runId,'paused');
          broadcast(runId,{type:'run.paused',run:store.getRun(runId)});
        }
        await new Promise(resolve=>{control.resume=resolve;});
        control.resume=null;
        // 暂停期间被取消：交给循环顶部的取消分支收尾，不能把状态改回 running。
        if(control.cancelled) continue;
        store.setRunStatus(runId,'running');
        broadcast(runId,{type:'run.resumed',run:store.getRun(runId)});
      }
      const run=store.getRun(runId);
      const incomplete=run.nodes.filter(node=>node.status!=='succeeded');
      const failed=run.nodes.find(node=>node.status==='failed');
      if(!incomplete.length){
        store.setRunStatus(runId,'succeeded',{finishedAt:new Date().toISOString()});
        broadcast(runId,{type:'run.succeeded',run:store.getRun(runId)});
        return;
      }
      if(failed&&!inFlight.size){
        const message=failed.stderr||('命令失败：'+failed.command);
        store.setRunStatus(runId,'failed',{error:message,finishedAt:new Date().toISOString()});
        broadcast(runId,{type:'run.failed',run:store.getRun(runId)});
        return;
      }
      if(!failed){
        const byId=new Map(run.nodes.map(node=>[node.id,node]));
        const ready=incomplete.filter(node=>node.status==='pending'&&(node.dependsOn||[]).every(id=>byId.get(id)?.status==='succeeded'));
        while(ready.length&&inFlight.size<Math.max(1,run.maxParallel||2)){
          const node=ready.shift();
          const task=executeNode(runId,node,existing.worktreePath,control)
            .catch(async error=>{
              const status=control.cancelled?'cancelled':'failed';
              store.setNodeStatus(runId,node.id,status,{exitCode:-1,stderr:error.message,finishedAt:new Date().toISOString()});
              broadcast(runId,{type:'node.updated',run:store.getRun(runId),nodeId:node.id});
              return status;
            })
            .finally(()=>inFlight.delete(node.id));
          inFlight.set(node.id,task);
        }
        if(!inFlight.size&&ready.length===0){
          const waiting=incomplete.filter(node=>node.status==='pending').map(node=>node.key||node.name);
          store.setRunStatus(runId,'failed',{error:'DAG 无法继续：'+(waiting.join('、')||'存在未满足依赖'),finishedAt:new Date().toISOString()});
          broadcast(runId,{type:'run.failed',run:store.getRun(runId)});
          return;
        }
      }
      if(inFlight.size) await Promise.race(inFlight.values());
    }
  }catch(error){
    store.setRunStatus(runId,control.cancelled?'cancelled':'failed',{error:error.message,finishedAt:new Date().toISOString()});
    broadcast(runId,{type:control.cancelled?'run.cancelled':'run.failed',run:store.getRun(runId)});
  }finally{
    control.active=false;
  }
}

async function handleApi(req, res, pathname, url) {
  if (pathname === '/api/health') { json(res, 200, { ok:true, version:'3.15.0', database:path.join(dataDir,'orchestrator.sqlite'), recoveredRuns:recoveredRuns.length }); return true; }
  if (pathname === '/api/model/status' && req.method === 'GET') { json(res, 200, modelStatus()); return true; }
  if (pathname === '/api/model/config' && req.method === 'POST') { json(res, 200, configureModel(await readJson(req))); return true; }
  if (pathname === '/api/model/test' && req.method === 'POST') { const body=await readJson(req);json(res, 200, await testModel({provider:body.provider,model:body.model})); return true; }
  if (pathname === '/api/plans/generate' && req.method === 'POST') {
    const body=await readJson(req);
    const result=await generateModelPlan(body.specText||'',body.config||{});
    const design=store.createDesign({title:result.plan.title,revision:1,spec:result.plan.spec,plan:result.plan,schedule:result.planning});
    store.audit(null,'plan.generated',{designId:design.id,mode:'model',model:result.plan.generation.model});
    json(res,201,{...result,designId:design.id});return true;
  }
  if (pathname === '/api/model/review-spec' && req.method === 'POST') {
    const body = await readJson(req);
    json(res, 200, await reviewSpec(body.specText || ''));
    return true;
  }

  if (pathname === '/api/classroom1/cases' && req.method === 'GET') {
    json(res,200,classroom1Online.list(Number(url.searchParams.get('limit'))||100));return true;
  }
  if (pathname === '/api/classroom1/cases' && req.method === 'POST') {
    try{json(res,201,classroom1Online.create(await readJson(req)));}catch(error){json(res,error.statusCode||422,{error:error.message});}
    return true;
  }
  const classroom1CaseMatch=pathname.match(/^\/api\/classroom1\/cases\/([^/]+)$/);
  if(classroom1CaseMatch && req.method==='GET'){
    const item=classroom1Online.get(classroom1CaseMatch[1]);
    item?json(res,200,item):json(res,404,{error:'作业 1 案例不存在'});return true;
  }
  const discussionStatusMatch=pathname.match(/^\/api\/classroom1\/cases\/([^/]+)\/(discussion-status|discussion-cancel)$/);
  if(discussionStatusMatch){
    const [,id,action]=discussionStatusMatch;
    if(!classroom1Online.get(id)){json(res,404,{error:'作业 1 案例不存在'});return true;}
    if(action==='discussion-status'&&req.method==='GET'){
      json(res,200,discussionStatuses.get(id)||{state:'idle'});return true;
    }
    if(action==='discussion-cancel'&&req.method==='POST'){
      const controller=discussionInFlight.get(id);
      if(!controller){json(res,200,discussionStatuses.get(id)||{state:'idle'});return true;}
      const status=updateDiscussion(id,{state:'cancelling'});
      controller.abort(new Error('用户取消本次讨论'));
      json(res,200,status);return true;
    }
  }
  const classroom1ActionMatch=pathname.match(/^\/api\/classroom1\/cases\/([^/]+)\/(advance|review|approve|confirm|loop|loop-satisfy|auto|agent-discussion|moderator-continue|discussion-ruling|domain-review|budget-approve|second-check|ai-second-check|release-condition)$/);
  if(classroom1ActionMatch && req.method==='POST'){
    try{
      const [,id,action]=classroom1ActionMatch;
      const body=await readJson(req);
      if(discussionInFlight.has(id))throw Object.assign(new Error('当前案例正在执行讨论，请等待本轮完成'),{statusCode:409});
      if(action==='moderator-continue'){
        const current=classroom1Online.get(id);
        if(!current) throw Object.assign(new Error('作业 1 案例不存在'),{statusCode:404});
        if(!['intake','discussion'].includes(current.stage)||current.approvals?.baseline?.status==='Confirmed')throw Object.assign(new Error('仅在想法输入或多体讨论阶段可由主持人裁决建议并续议'),{statusCode:409});
        const runInfo=current.agentRun;
        if(!runInfo?.protocol||runInfo.stopReason!=='escalated')throw Object.assign(new Error('只有讨论因分歧升级或达到轮次上限时，才需要主持人裁决建议并续议'),{statusCode:409});
        if(runInfo.ruling)throw Object.assign(new Error('当前讨论已有人工裁决记录，请按人工裁决结果继续'),{statusCode:409});
        if((runInfo.blocking||[]).some(item=>item.id==='candidate-format'))throw Object.assign(new Error('候选规格不完整，需重新讨论或人工裁决，不能由主持人直接裁决放行'),{statusCode:409});
        if((current.moderatorRounds||0)>=MAX_MODERATOR_CONTINUATIONS)throw Object.assign(new Error(`主持人裁决建议续议最多 ${MAX_MODERATOR_CONTINUATIONS} 次；仍有分歧请提交人工裁决`),{statusCode:409});
        const config=getAgentConfig();assertRoleModels([...DISCUSSION_ROLES.filter(role=>config.agents[role.id]?.enabled!==false).map(role=>role.id),'MOD']);
        const effective=modelStatus().roles;
        for(const [role,agent] of Object.entries(config.agents))Object.assign(agent,{provider:effective[role].provider,model:effective[role].model});
        const controller=new AbortController();
        discussionInFlight.set(id,controller);
        discussionStatuses.delete(id);
        const startedAt=new Date().toISOString();
        const initial=updateDiscussion(id,{state:'running',startedAt,round:runInfo.roundCount||1,maxRounds:5,stage:'主持人裁决建议',roles:{MOD:'running'},done:0,total:1,moderatorRound:(current.moderatorRounds||0)+1});
        const run=async()=>{
          try{
            let moderatorRuling=runInfo.moderatorRuling&&!runInfo.moderatorRulingUsed?runInfo.moderatorRuling:null;
            if(moderatorRuling){
              updateDiscussion(id,{stage:'沿用主持人裁决建议，准备重新讨论',roles:{MOD:'done'},done:1,total:1});
            }else{
              updateDiscussion(id,{stage:'主持人裁决建议',roles:{MOD:'running'},done:0,total:1});
              const proposed=await proposeModeratorRuling(current.idea,runInfo,{agentConfig:config,signal:controller.signal});
              controller.signal.throwIfAborted();
              moderatorRuling=classroom1Online.recordModeratorRuling(id,proposed).ruling;
              updateDiscussion(id,{stage:'主持人裁决建议已完成，开始重新讨论',roles:{MOD:'done'},done:1,total:1});
            }
            const previous={candidate:runInfo.synthesis,blocking:runInfo.blocking,moderatorRuling};
            const result=await runAgentDiscussion(current.idea,{agentConfig:config,previous,signal:controller.signal,onProgress:progress=>updateDiscussion(id,progress)});
            controller.signal.throwIfAborted();
            const saved=classroom1Online.applyAgentDiscussion(id,result,modelStatus());
            updateDiscussion(id,{state:'completed',stopReason:result.stopReason,moderatorRulingId:moderatorRuling.id});
            return saved;
          }catch(error){
            updateDiscussion(id,{state:controller.signal.aborted?'cancelled':'failed',error:controller.signal.aborted?'本次讨论已取消，之前保存的记录及其它建议不受影响。':error.message});
            throw error;
          }finally{discussionInFlight.delete(id);}
        };
        if(body.background===true){json(res,202,initial);void run().catch(()=>{});}
        else json(res,200,await run());
      }else if(action==='agent-discussion'){
        const current=classroom1Online.get(id);
        if(!current) throw Object.assign(new Error('作业 1 案例不存在'),{statusCode:404});
        if(!['intake','discussion'].includes(current.stage)||current.approvals?.baseline?.status==='Confirmed')throw Object.assign(new Error('仅在想法输入或多体讨论阶段可运行讨论'),{statusCode:409});
        if(current.agentRun?.protocol&&current.agentRun.stopReason==='escalated'&&!current.agentRun.ruling&&!current.agentRun.moderatorRuling)throw Object.assign(new Error('请先处理待人工裁决事项，或请主持人给出裁决建议并续议'),{statusCode:409});
        const config=getAgentConfig();assertRoleModels([...DISCUSSION_ROLES.filter(role=>config.agents[role.id]?.enabled!==false).map(role=>role.id),'MOD']);
        const effective=modelStatus().roles;
        for(const [role,agent] of Object.entries(config.agents))Object.assign(agent,{provider:effective[role].provider,model:effective[role].model});
        const prior=current.agentRun?.ruling?.decision==='revise'?{candidate:current.agentRun.synthesis,blocking:current.agentRun.blocking,humanRuling:current.agentRun.ruling}:current.agentRun?.moderatorRuling?{candidate:current.agentRun.synthesis,blocking:current.agentRun.blocking,moderatorRuling:current.agentRun.moderatorRuling}:null;
        const controller=new AbortController();
        discussionInFlight.set(id,controller);
        discussionStatuses.delete(id);
        const initial=updateDiscussion(id,{state:'running',startedAt:new Date().toISOString(),round:1,maxRounds:5,stage:'准备讨论',roles:{},done:0,total:0});
        const run=async()=>{
          try{
            const result=await runAgentDiscussion(current.idea,{agentConfig:config,previous:prior,signal:controller.signal,onProgress:progress=>updateDiscussion(id,progress)});
            controller.signal.throwIfAborted();
            const saved=classroom1Online.applyAgentDiscussion(id,result,modelStatus());
            updateDiscussion(id,{state:'completed',stopReason:result.stopReason});
            return saved;
          }catch(error){
            updateDiscussion(id,{state:controller.signal.aborted?'cancelled':'failed',error:controller.signal.aborted?'本次讨论已取消，之前保存的记录不受影响。':error.message});
            throw error;
          }finally{discussionInFlight.delete(id);}
        };
        if(body.background===true){json(res,202,initial);void run().catch(()=>{});}
        else json(res,200,await run());
      }else{
        json(res,200,action==='auto'?classroom1Online.auto(id,body):classroom1Online.act(id,action,body));
      }
    }catch(error){json(res,error.statusCode||422,{error:error.message});}
    return true;
  }  const classroom1ExportMatch=pathname.match(/^\/api\/classroom1\/cases\/([^/]+)\/(design-spec|evidence)$/);
  if(classroom1ExportMatch && req.method==='GET'){
    try{
      const [,id,kind]=classroom1ExportMatch;
      if(kind==='design-spec'){
        const spec=classroom1Online.designSpec(id);
        res.writeHead(200,{'Content-Type':'text/markdown; charset=utf-8','Content-Disposition':'attachment; filename="classroom1-design-spec.md"','Cache-Control':'no-store'});res.end(spec);
      }else{
        const format=url.searchParams.get('format')==='json'?'json':'md';
        const evidence=classroom1Online.evidence(id,format);
        res.writeHead(200,{'Content-Type':format==='json'?'application/json; charset=utf-8':'text/markdown; charset=utf-8','Content-Disposition':'attachment; filename="classroom1-evidence.'+format+'"','Cache-Control':'no-store'});res.end(evidence);
      }
    }catch(error){json(res,error.statusCode||422,{error:error.message});}
    return true;
  }
    if (pathname === '/api/workflow-templates' && req.method === 'GET') { json(res,200,WORKFLOW_TEMPLATES); return true; }
  if (pathname === '/api/workspaces' && req.method === 'GET') { json(res, 200, store.listWorkspaces()); return true; }
  if (pathname === '/api/workspaces' && req.method === 'POST') {
    const body=await readJson(req);
    // The agentic template always creates a fresh product in the service data directory.
    if(body.workflowTemplate==='agentic') Object.assign(body,{rootPath:path.join(dataDir,'agentic-products'),baseRef:'HEAD',testCommand:'',lintCommand:'',buildCommand:'',maxParallel:1});
    json(res, 201, store.createWorkspace(body)); return true;
  }
  const workspaceMatch = pathname.match(/^\/api\/workspaces\/([^/]+)$/);
  if (workspaceMatch && req.method === 'GET') {
    const item = store.getWorkspace(workspaceMatch[1]);
    item ? json(res,200,item) : json(res,404,{ error:'工作区不存在' });
    return true;
  }

  if (pathname === '/api/designs' && req.method === 'POST') { json(res, 201, store.createDesign(await readJson(req))); return true; }
  const approveMatch = pathname.match(/^\/api\/designs\/([^/]+)\/approve$/);
  if (approveMatch && req.method === 'POST') {
    const design=store.getDesign(approveMatch[1]);
    if(!design){json(res,404,{error:'设计不存在'});return true;}
    try{
      const spec=parseSpec(design.spec?.original||design.plan?.spec?.original||'');
      if(spec.quality.score<80)throw new Error('设计结构尚未就绪：'+spec.quality.missing.join('、'));
      planFromCandidate(spec,{tasks:design.plan?.tasks},design.plan?.config||{});
    }catch(error){error.statusCode=422;throw error;}
    json(res,200,store.approveDesign(approveMatch[1]));return true;
  }
  const designMatch = pathname.match(/^\/api\/designs\/([^/]+)$/);
  if (designMatch && req.method === 'GET') {
    const item = store.getDesign(designMatch[1]);
    item ? json(res,200,item) : json(res,404,{ error:'设计不存在' });
    return true;
  }

  if (pathname === '/api/runs' && req.method === 'POST') {
    const body = await readJson(req);
    const design = store.getDesign(body.designId);
    const workspace = store.getWorkspace(body.workspaceId);
    if (!design) { json(res,404,{ error:'设计不存在' }); return true; }
    if (!workspace) { json(res,404,{ error:'工作区不存在' }); return true; }
    if (design.status !== 'approved') { json(res,409,{ error:'设计尚未批准，不能执行' }); return true; }
    const runId = randomUUID();
    const workflowTemplate = String(body.workflowTemplate || workspace.workflowTemplate || 'web');
    const agentic=workflowTemplate==='agentic';
    if(agentic)assertRoleModels(['DEV','QA']);
    if(agentic&&body.acceptGeneratedCodeRisk!==true){json(res,422,{error:'请确认允许执行生成的代码：Node 权限限制不是操作系统沙盒，仍可能访问网络'});return true;}
    if(agentic){try{acceptanceBaseline(design);}catch(error){json(res,422,{error:'自动研发需完整的已确认需求和实现任务：'+error.message});return true;}}
    const maxParallel = agentic?1:Math.max(1,Math.min(8,Number(body.maxParallel || workspace.maxParallel) || 2));
    const worktreePath = path.resolve(dataDir, agentic?'agentic-products':'worktrees', runId);
    const planTasks = Array.isArray(design.plan?.tasks) ? design.plan.tasks : [];
    const commands = executionNodesFor(workspace, workflowTemplate, planTasks).map(node => ({ ...node, command:node.command?validateCommand(node.command):'' }));
    const isolated = agentic ? (await mkdir(worktreePath,{recursive:true}),{baseCommit:null}) : await createIsolatedWorktree({ rootPath:workspace.rootPath, baseRef:workspace.baseRef, worktreePath });
    const run = store.createRun({ id:runId, designId:design.id, workspaceId:workspace.id, baseCommit:isolated.baseCommit, worktreePath, workflowTemplate, maxParallel, nodes:commands, tasks:planTasks });
    observability.record(runId,'workflow.created',{run,workflowTemplate},{actor:'system'});
    if(agentic) store.audit(runId,'agentic.execution.accepted',{scope:'Node.js permission restrictions; not OS sandbox; network not isolated'});
    json(res, 201, run);
    return true;
  }

  const retryMatch = pathname.match(/^\/api\/runs\/([^/]+)\/nodes\/([^/]+)\/retry$/);
  if (retryMatch && req.method === 'POST') {
    const [,runId,nodeId] = retryMatch;
    try {
      const run=store.retryNode(runId,nodeId);
      observability.record(runId,'node.retry',{run,nodeId},{actor:'operator'});
      broadcast(runId,{type:'node.retry',run,nodeId});
      json(res,200,run);
    } catch(error) { json(res,409,{error:error.message}); }
    return true;
  }

  if (pathname === '/api/observability/compare' && req.method === 'GET') {
    const left=store.getRun(url.searchParams.get('left'));
    const right=store.getRun(url.searchParams.get('right'));
    if(!left||!right){json(res,404,{error:'用于比较的运行不存在'});return true;}
    json(res,200,{left:observability.summary(left.id),right:observability.summary(right.id)});return true;
  }

  const matrixMatch=pathname.match(/^\/api\/runs\/([^/]+)\/acceptance-matrix$/);
  if(matrixMatch&&req.method==='GET'){
    const run=store.getRun(matrixMatch[1]);
    if(!run){json(res,404,{error:'运行不存在'});return true;}
    if(!run.nodes.some(n=>n.kind==='task-development')){json(res,200,{legacy:true});return true;}
    try{json(res,200,await readAcceptanceMatrix(run.worktreePath,store.getDesign(run.designId)));}
    catch(error){json(res,422,{error:error.message});}
    return true;
  }

  const attemptMatch = pathname.match(/^\/api\/runs\/([^/]+)\/attempts$/);
  if (attemptMatch && req.method === 'GET') {
    json(res,200,store.listNodeAttempts(attemptMatch[1],url.searchParams.get('nodeId')||null));return true;
  }
  const artifactsMatch = pathname.match(/^\/api\/runs\/([^/]+)\/artifacts$/);
  if (artifactsMatch && req.method === 'GET') {
    json(res,200,store.listArtifacts(artifactsMatch[1]));return true;
  }
  const downloadMatch=pathname.match(/^\/api\/runs\/([^/]+)\/artifacts\/([^/]+)\/download$/);
  if(downloadMatch&&req.method==='GET'){
    const [,runId,artifactId]=downloadMatch;
    const run=store.getRun(runId);
    const artifact=run?.artifacts?.find(item=>item.id===artifactId&&item.kind==='product-zip');
    if(!run||run.status!=='succeeded'||!artifact||!run.nodes.some(node=>node.id===artifact.nodeId&&node.kind==='agent-package'&&node.status==='succeeded')){json(res,404,{error:'尚无已通过门禁的交付包'});return true;}
    const version=artifact.metadata?.version;
    if(!/^product-[0-9a-f-]{36}$/.test(version||'')){json(res,404,{error:'交付包版本异常'});return true;}
    const expected=path.resolve(dataDir,'agentic-products',runId,'sequence-'+version+'.zip');
    if(path.resolve(artifact.path)!==expected){json(res,403,{error:'交付包路径异常'});return true;}
    const current=JSON.parse(await readFile(path.join(run.worktreePath,'current.json'),'utf8'));
    const info=await lstat(expected);
    if(current.version!==version||!info.isFile()||info.isSymbolicLink()||info.size>4*1024*1024||info.size!==artifact.sizeBytes){json(res,409,{error:'交付包版本或文件不一致'});return true;}
    const bytes=await readFile(expected);
    if(createHash('sha256').update(bytes).digest('hex')!==artifact.sha256){json(res,409,{error:'交付包完整性校验失败'});return true;}
    res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="sequence-'+version+'.zip"','Content-Length':bytes.length,'Cache-Control':'no-store'});
    res.end(bytes);return true;
  }
  const deploymentsMatch = pathname.match(/^\/api\/runs\/([^/]+)\/deployments$/);
  if (deploymentsMatch && req.method === 'GET') {
    json(res,200,store.listDeployments(deploymentsMatch[1]));return true;
  }
  const approvalsMatch = pathname.match(/^\/api\/runs\/([^/]+)\/approvals$/);
  if (approvalsMatch && req.method === 'GET') {
    json(res,200,store.listApprovals(approvalsMatch[1]));return true;
  }
  const decideApprovalMatch = pathname.match(/^\/api\/runs\/([^/]+)\/approvals\/([^/]+)\/decide$/);
  if (decideApprovalMatch && req.method === 'POST') {
    const [,runId,approvalId]=decideApprovalMatch;
    try{
      const body=await readJson(req);
      const approval=store.decideApproval(runId,approvalId,{decision:body.decision,decidedBy:body.decidedBy||'operator',comment:body.comment||''});
      const control=controls.get(runId);
      const waiter=control?.approvalWaiters?.get(approval.nodeId);
      if(waiter){control.approvalWaiters.delete(approval.nodeId);waiter(approval);}
      else{
        // 服务重启后等待器只存在于旧进程内存中。此时根据已持久化的审批结果
        // 直接推进/拒绝该节点，并让运行继续，而不是把运行永远留在 waiting_human。
        const waiting=store.getRun(runId);
        const node=waiting?.nodes.find(item=>item.id===approval.nodeId);
        if(waiting?.status==='waiting_human'&&node?.status==='waiting_human'){
          const stamp=new Date().toISOString();
          if(approval.decision==='approved'){
            store.setNodeStatus(runId,node.id,'succeeded',{exitCode:0,stdout:'approved by '+(approval.decidedBy||'operator'),finishedAt:stamp});
            observability.record(runId,'approval.approved',{run:store.getRun(runId),nodeId:node.id,approval},{category:'human',actor:approval.decidedBy||'operator'});
            broadcast(runId,{type:'approval.approved',run:store.getRun(runId),nodeId:node.id,approval});
            executeRun(runId).catch(error=>{
              try{store.setRunStatus(runId,'failed',{error:error.message,finishedAt:new Date().toISOString()});broadcast(runId,{type:'run.failed',run:store.getRun(runId)});}catch{}
            });
          }else{
            const message=approval.comment||'审批拒绝';
            store.setNodeStatus(runId,node.id,'failed',{exitCode:1,stderr:message,finishedAt:stamp});
            store.setRunStatus(runId,'failed',{error:message,finishedAt:stamp});
            observability.record(runId,'approval.rejected',{run:store.getRun(runId),nodeId:node.id,approval},{category:'human',actor:approval.decidedBy||'operator'});
            broadcast(runId,{type:'approval.rejected',run:store.getRun(runId),nodeId:node.id,approval});
          }
        }
      }
      json(res,200,approval);
    }catch(error){json(res,409,{error:error.message});}
    return true;
  }
  const cancelMatch = pathname.match(/^\/api\/runs\/([^/]+)\/cancel$/);
  if (cancelMatch && req.method === 'POST') {
    const runId=cancelMatch[1],run=store.getRun(runId);
    if(!run){json(res,404,{error:'运行不存在'});return true;}
    if(['succeeded','failed','cancelled','rolled_back'].includes(run.status)){json(res,409,{error:'运行已结束，不能取消'});return true;}
    const control=controls.get(runId)||{paused:false,cancelled:false,aborts:new Map(),approvalWaiters:new Map()};
    control.cancelled=true;control.paused=false;controls.set(runId,control);
    for(const abort of control.aborts?.values?.()||[]) abort.abort();
    for(const [nodeId,resolve] of control.approvalWaiters||[]) resolve({decision:'cancelled',decidedBy:'operator',comment:'运行已取消',nodeId});
    // 若 executeRun 正停在“暂停”等待点，必须唤醒它，否则协程和 control.active 永不释放。
    if(control.resume){const resume=control.resume;control.resume=null;resume();}
    for(const node of run.nodes.filter(item=>!['succeeded','failed','cancelled'].includes(item.status))) store.setNodeStatus(runId,node.id,'cancelled',{finishedAt:new Date().toISOString(),stderr:'运行已取消'});
    store.setRunStatus(runId,'cancelled',{error:'运行已取消',finishedAt:new Date().toISOString()});
    observability.record(runId,'run.cancelled',{run:store.getRun(runId)},{actor:'operator'});
    broadcast(runId,{type:'run.cancelled',run:store.getRun(runId)});
    json(res,200,store.getRun(runId));return true;
  }
  const rollbackMatch = pathname.match(/^\/api\/runs\/([^/]+)\/rollback$/);
  if (rollbackMatch && req.method === 'POST') {
    const runId=rollbackMatch[1],run=store.getRun(runId);
    if(!run){json(res,404,{error:'运行不存在'});return true;}
    const deployments=store.listDeployments(runId);
    const production=deployments.find(item=>item.environment==='production'&&item.status==='succeeded');
    if(!production){json(res,409,{error:'没有可回滚的 Production 部署'});return true;}
    const body=await readJson(req);
    const rollback=store.createDeployment({runId,environment:'production',status:'rolled_back',version:'rollback-'+(production.version||'unknown'),commitSha:run.baseCommit,rollbackOf:production.id,metadata:{reason:body.reason||'manual rollback'}});
    store.setRunStatus(runId,'rolled_back',{finishedAt:new Date().toISOString()});
    observability.record(runId,'deployment.rollback',{run:store.getRun(runId),rollback,deploymentId:production.id},{actor:'operator'});
    broadcast(runId,{type:'deployment.rollback',run:store.getRun(runId),rollback});
    json(res,200,rollback);return true;
  }
  const graphMatch = pathname.match(/^\/api\/runs\/([^/]+)\/graph$/);
  if (graphMatch && req.method === 'PUT') {
    try{const body=await readJson(req);json(res,200,store.updateRunGraph(graphMatch[1],body.dependencies||[]));}
    catch(error){json(res,409,{error:error.message});}
    return true;
  }

  const runMatch = pathname.match(/^\/api\/runs\/([^/]+)$/);
  if (runMatch && req.method === 'GET') {
    const run = store.getRun(runMatch[1]);
    run ? json(res,200,run) : json(res,404,{ error:'运行不存在' });
    return true;
  }
  const actionMatch = pathname.match(/^\/api\/runs\/([^/]+)\/(start|pause|resume)$/);
  if (actionMatch && req.method === 'POST') {
    const [,runId,action] = actionMatch;
    const run = store.getRun(runId);
    if (!run) { json(res,404,{ error:'运行不存在' }); return true; }
    if (action === 'start' || action === 'resume') {
      const allowed = action === 'start' ? ['ready','paused'] : ['paused'];
      if (!allowed.includes(run.status)) { json(res,409,{ error:`当前状态不能${action === 'start' ? '启动' : '继续'}：${run.status}` }); return true; }
      if (run.status === 'paused') store.requeueInterruptedNodes(runId);
      const control = controls.get(runId);
      if (control?.active) {
        control.paused = false;
        store.setRunStatus(runId,'running');
        broadcast(runId,{ type:'run.resumed', run:store.getRun(runId) });
        if (control.resume) { const resume = control.resume; control.resume = null; resume(); }
      } else {
        if (control) { control.paused = false; control.resume = null; }
        executeRun(runId).catch(() => {});
      }
    } else {
      if (run.status !== 'running') { json(res,409,{ error:`当前状态不能暂停：${run.status}` }); return true; }
      const control = controls.get(runId) || { paused:false };
      control.paused = true;
      controls.set(runId, control);
      store.setRunStatus(runId,'paused');
      broadcast(runId,{ type:'run.paused', run:store.getRun(runId) });
    }
    json(res,200,store.getRun(runId));
    return true;
  }

  const eventsMatch = pathname.match(/^\/api\/runs\/([^/]+)\/events$/);
  if (eventsMatch && req.method === 'GET') {
    const runId = eventsMatch[1];
    if (!store.getRun(runId)) { json(res,404,{ error:'运行不存在' }); return true; }
    res.writeHead(200, { 'Content-Type':'text/event-stream', 'Cache-Control':'no-cache', Connection:'keep-alive' });
    res.write(`event: connected\ndata: ${JSON.stringify({ runId })}\n\n`);
    if (!clients.has(runId)) clients.set(runId,new Set());
    clients.get(runId).add(res);
    const timer = setInterval(() => res.write(': keepalive\n\n'), 15000);
    req.on('close', () => { clearInterval(timer); clients.get(runId)?.delete(res); });
    return true;
  }

  if (pathname === '/api/observability/ingest' && req.method === 'POST') {
    const body=await readJson(req);
    if(!store.getRun(body.runId)){json(res,404,{error:'运行不存在'});return true;}
    const events=Array.isArray(body.events)?body.events:[];
    const recorded=events.map(event=>observability.record(body.runId,event.type,event.payload||{},{category:event.category,actor:event.actor,nodeId:event.nodeId,traceId:event.traceId,createdAt:event.createdAt}));
    json(res,201,{recorded});
    return true;
  }
  if (pathname === '/api/observability/runs' && req.method === 'GET') {
    json(res,200,observability.runs(Number(url.searchParams.get('limit'))||50));return true;
  }
  if (pathname === '/api/observability/metrics' && req.method === 'GET') {
    json(res,200,observability.globalMetrics());return true;
  }
  const obsMatch = pathname.match(/^\/api\/observability\/runs\/([^/]+)\/(summary|events|replay)$/);
  if (obsMatch && req.method === 'GET') {
    const [,runId,kind]=obsMatch;
    if (kind==='summary') json(res,200,observability.summary(runId));
    else if (kind==='events') json(res,200,observability.events(runId,{category:url.searchParams.get('category')||'',type:url.searchParams.get('type')||'',limit:Number(url.searchParams.get('limit'))||500}));
    else json(res,200,observability.replay(runId));
    return true;
  }
  if (pathname === '/api/audit' && req.method === 'GET') {
    json(res,200,store.listAudit(url.searchParams.get('runId')));
    return true;
  }
  return false;
}

const server = http.createServer(async (req, res) => {
  try {
    const requestUrl = new URL(req.url, 'http://localhost');
    const pathname = decodeURIComponent(requestUrl.pathname);
    if (pathname.startsWith('/api/')) {
      const origin = new URL('http://' + (req.headers.host || 'invalid'));
      if (!['127.0.0.1','localhost','[::1]'].includes(origin.hostname)) {
        json(res,403,{error:'仅允许本机地址访问 API'}); return;
      }
      if (req.headers.origin && req.headers.origin !== origin.origin) {
        json(res,403,{error:'禁止跨站访问本机 API'}); return;
      }
      if (req.method === 'POST' && (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase() !== 'application/json') {
        json(res,415,{error:'API 请求必须使用 application/json'}); return;
      }
      const handled = await handleApi(req, res, pathname, requestUrl);
      if (handled) return;
      json(res,404,{ error:'API 不存在' });
      return;
    }
    let root = staticRoot;
    let requestPath = pathname === '/' ? '/index.html' : pathname;
    if (pathname === '/classroom1' || pathname === '/classroom1/' || pathname === '/classroom1/offline.html') {
      res.writeHead(302, { Location:'/classroom1-online.html', 'Cache-Control':'no-store' }).end();
      return;
    }
    const candidate = path.resolve(root, '.' + requestPath);
    const relative = path.relative(root, candidate);
    if (relative.startsWith('..') || path.isAbsolute(relative)) { res.writeHead(403).end(); return; }
    const data = await readFile(candidate);
    res.writeHead(200, { 'Content-Type':types[path.extname(candidate)] || 'application/octet-stream', 'Cache-Control':'no-store' });
    res.end(data);
  } catch (error) {
    if (req.url?.startsWith('/api/')) json(res,error.statusCode||400,{ error:error.message, ...(error.issues?{issues:error.issues}:{}) });
    else res.writeHead(404).end('Not found');
  }
});

export { server, store, controls };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 4173;
  server.listen(port, '127.0.0.1', () => {
    console.log(`Local: http://127.0.0.1:${server.address().port}`);
    console.log(`Data: ${path.join(dataDir,'orchestrator.sqlite')}`);
  });
}
