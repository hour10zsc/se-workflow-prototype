import { parseSpec, planFromCandidate } from './dist/engine.mjs';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { OrchestratorStore } from './server/db.mjs';
import { validateCommand, runCommand, createIsolatedWorktree } from './server/runner.mjs';
import { configureModel, modelStatus, reviewSpec, testModel, generateModelPlan } from './server/model.mjs';
import { ObservabilityService } from './server/observability.mjs';
import { WORKFLOW_TEMPLATES, executionNodesFor } from './server/workflows.mjs';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const staticRoot = path.join(projectRoot, 'dist');
const classroom1Root = path.join(projectRoot, 'classroom1');
const dataDir = process.env.ORCH_DATA_DIR || path.join(projectRoot, '.orchestrator');
const store = new OrchestratorStore(dataDir);
const observability = new ObservabilityService(store);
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

function broadcast(runId, payload) {
  if (payload?.type) observability.record(runId, payload.type, payload);
  const set = clients.get(runId);
  if (!set) return;
  const message = `event: run\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of set) res.write(message);
}

async function executeNode(runId, node, worktreePath) {
  store.setNodeStatus(runId,node.id,'running',{startedAt:new Date().toISOString(),stderr:'',stdout:''});
  broadcast(runId,{type:'node.updated',run:store.getRun(runId),nodeId:node.id});
  const result=await runCommand(node.command,worktreePath,600000);
  const status=result.exitCode===0&&!result.timedOut?'succeeded':'failed';
  store.setNodeStatus(runId,node.id,status,{
    exitCode:result.exitCode,stdout:result.stdout,stderr:result.stderr,finishedAt:new Date().toISOString(),
  });
  broadcast(runId,{type:'node.updated',run:store.getRun(runId),nodeId:node.id,result});
  return status;
}

async function executeRun(runId) {
  if (controls.get(runId)?.active) return;
  const existing=store.getRun(runId);
  if(!existing) throw new Error('运行不存在');
  const control=controls.get(runId)||{paused:false,resume:null};
  control.active=true;
  controls.set(runId,control);
  store.setRunStatus(runId,'running',{startedAt:existing.startedAt||new Date().toISOString()});
  broadcast(runId,{type:'run.updated',run:store.getRun(runId)});
  const inFlight=new Map();
  try {
    while(true){
      if(control.paused){
        const pausedRun=store.getRun(runId);
        if(pausedRun.status!=='paused'){
          store.setRunStatus(runId,'paused');
          broadcast(runId,{type:'run.paused',run:store.getRun(runId)});
        }
        await new Promise(resolve=>{control.resume=resolve;});
        control.resume=null;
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
          const task=executeNode(runId,node,existing.worktreePath)
            .catch(async error=>{
              store.setNodeStatus(runId,node.id,'failed',{exitCode:-1,stderr:error.message,finishedAt:new Date().toISOString()});
              broadcast(runId,{type:'node.updated',run:store.getRun(runId),nodeId:node.id});
              return 'failed';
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
  } catch(error) {
    store.setRunStatus(runId,'failed',{error:error.message,finishedAt:new Date().toISOString()});
    broadcast(runId,{type:'run.failed',run:store.getRun(runId)});
  } finally {
    control.active=false;
  }
}

async function handleApi(req, res, pathname, url) {
  if (pathname === '/api/health') { json(res, 200, { ok:true, version:'3.10.0', database:path.join(dataDir,'orchestrator.sqlite'), recoveredRuns:recoveredRuns.length }); return true; }
  if (pathname === '/api/model/status' && req.method === 'GET') { json(res, 200, modelStatus()); return true; }
  if (pathname === '/api/model/config' && req.method === 'POST') { json(res, 200, configureModel(await readJson(req))); return true; }
  if (pathname === '/api/model/test' && req.method === 'POST') { json(res, 200, await testModel()); return true; }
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

  if (pathname === '/api/workflow-templates' && req.method === 'GET') { json(res,200,WORKFLOW_TEMPLATES); return true; }
  if (pathname === '/api/workspaces' && req.method === 'GET') { json(res, 200, store.listWorkspaces()); return true; }
  if (pathname === '/api/workspaces' && req.method === 'POST') { json(res, 201, store.createWorkspace(await readJson(req))); return true; }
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
    const maxParallel = Math.max(1,Math.min(8,Number(body.maxParallel || workspace.maxParallel) || 2));
    const worktreePath = path.join(dataDir, 'worktrees', runId);
    const planTasks = Array.isArray(design.plan?.tasks) ? design.plan.tasks : [];
    const commands = executionNodesFor(workspace, workflowTemplate, planTasks).map(node => ({ ...node, command:validateCommand(node.command) }));
    const isolated = await createIsolatedWorktree({ rootPath:workspace.rootPath, baseRef:workspace.baseRef, worktreePath });
    const run = store.createRun({ id:runId, designId:design.id, workspaceId:workspace.id, baseCommit:isolated.baseCommit, worktreePath, workflowTemplate, maxParallel, nodes:commands, tasks:planTasks });
    observability.record(runId,'workflow.created',{run,workflowTemplate},{actor:'system'});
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
    if (pathname === '/classroom1' || pathname === '/classroom1/') {
      root = classroom1Root;
      requestPath = '/offline.html';
    } else if (pathname.startsWith('/classroom1/')) {
      root = classroom1Root;
      requestPath = pathname.slice('/classroom1'.length);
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

export { server, store };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 4173;
  server.listen(port, '127.0.0.1', () => {
    console.log(`Local: http://127.0.0.1:${server.address().port}`);
    console.log(`Data: ${path.join(dataDir,'orchestrator.sqlite')}`);
  });
}

