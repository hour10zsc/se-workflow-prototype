import { parseSpec, planFromCandidate } from './dist/engine.mjs';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { OrchestratorStore } from './server/db.mjs';
import { validateCommand, runCommand, createIsolatedWorktree } from './server/runner.mjs';
import { configureModel, modelStatus, reviewSpec, testModel, generateModelPlan } from './server/model.mjs';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const staticRoot = path.join(projectRoot, 'dist');
const dataDir = process.env.ORCH_DATA_DIR || path.join(projectRoot, '.orchestrator');
const appVersion = JSON.parse(await readFile(path.join(projectRoot, 'package.json'), 'utf8')).version;
const store = new OrchestratorStore(dataDir);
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
  const set = clients.get(runId);
  if (!set) return;
  const message = `event: run\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of set) res.write(message);
}

async function executeRun(runId) {
  if (controls.get(runId)?.active) return;
  const existing = store.getRun(runId);
  if (!existing) throw new Error('运行不存在');
  const control = controls.get(runId) || { paused:false, resume:null };
  control.active = true;
  controls.set(runId, control);
  store.setRunStatus(runId, 'running', { startedAt: existing.startedAt || new Date().toISOString() });
  broadcast(runId, { type:'run.updated', run:store.getRun(runId) });

  try {
    for (const original of existing.nodes) {
      if (original.status === 'succeeded') continue;
      if (control.paused) {
        store.setRunStatus(runId, 'paused');
        broadcast(runId, { type:'run.paused', run:store.getRun(runId) });
        await new Promise(resolve => { control.resume = resolve; });
        store.setRunStatus(runId, 'running');
        broadcast(runId, { type:'run.resumed', run:store.getRun(runId) });
      }
      const node = store.getRun(runId).nodes.find(item => item.id === original.id);
      store.setNodeStatus(runId, node.id, 'running', { startedAt:new Date().toISOString(), stderr:'', stdout:'' });
      broadcast(runId, { type:'node.updated', run:store.getRun(runId), nodeId:node.id });
      const result = await runCommand(node.command, existing.worktreePath, 600000);
      const status = result.exitCode === 0 && !result.timedOut ? 'succeeded' : 'failed';
      store.setNodeStatus(runId, node.id, status, {
        exitCode:result.exitCode, stdout:result.stdout, stderr:result.stderr,
        finishedAt:new Date().toISOString(),
      });
      broadcast(runId, { type:'node.updated', run:store.getRun(runId), nodeId:node.id, result });
      if (status === 'failed') {
        store.setRunStatus(runId, 'failed', { error:result.timedOut ? '命令执行超时' : `命令失败：${node.command}`, finishedAt:new Date().toISOString() });
        broadcast(runId, { type:'run.failed', run:store.getRun(runId) });
        return;
      }
    }
    store.setRunStatus(runId, 'succeeded', { finishedAt:new Date().toISOString() });
    broadcast(runId, { type:'run.succeeded', run:store.getRun(runId) });
  } catch (error) {
    store.setRunStatus(runId, 'failed', { error:error.message, finishedAt:new Date().toISOString() });
    broadcast(runId, { type:'run.failed', run:store.getRun(runId) });
  } finally {
    control.active = false;
  }
}

async function handleApi(req, res, pathname, url) {
  if (pathname === '/api/health' && req.method === 'GET') { json(res, 200, { ok:true, application:'se-workflow-prototype', version:appVersion, database:path.join(dataDir,'orchestrator.sqlite') }); return true; }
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

  if (pathname === '/api/workspaces' && req.method === 'GET') { json(res, 200, store.listWorkspaces()); return true; }
  if (pathname === '/api/workspaces' && req.method === 'POST') {
    const body = await readJson(req);
    for (const key of ['testCommand','lintCommand','buildCommand']) if (body[key]) validateCommand(body[key]);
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
    if (![workspace.testCommand, workspace.lintCommand, workspace.buildCommand].some(Boolean)) {
      json(res,422,{error:'至少填写一项测试、Lint 或构建命令，Git 状态检查不能代替代码验证'}); return true;
    }
    const runId = randomUUID();
    const worktreePath = path.join(dataDir, 'worktrees', runId);
    const commands = [
      { name:'Git diff check', kind:'tool', command:validateCommand('git diff --check') },
      ...(workspace.testCommand ? [{ name:'Test', kind:'tool', command:validateCommand(workspace.testCommand) }] : []),
      ...(workspace.lintCommand ? [{ name:'Lint', kind:'tool', command:validateCommand(workspace.lintCommand) }] : []),
      ...(workspace.buildCommand ? [{ name:'Build', kind:'tool', command:validateCommand(workspace.buildCommand) }] : []),
    ];
    const isolated = await createIsolatedWorktree({ rootPath:workspace.rootPath, baseRef:workspace.baseRef, worktreePath });
    const run = store.createRun({ id:runId, designId:design.id, workspaceId:workspace.id, baseCommit:isolated.baseCommit, worktreePath:isolated.executionPath, nodes:commands });
    json(res, 201, run);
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
    const candidate = path.resolve(staticRoot, '.' + (pathname === '/' ? '/index.html' : pathname));
    const relative = path.relative(staticRoot, candidate);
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

export async function listenLocal(preferredPort = 4173, maxAttempts = 10) {
  if (!Number.isInteger(preferredPort) || preferredPort < 0 || preferredPort > 65535) throw new Error('PORT 必须是 0–65535 的整数');
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const port = preferredPort === 0 ? 0 : preferredPort + attempt;
    if (port > 65535) break;
    try {
      await new Promise((resolve, reject) => {
        const onError = error => { server.off('listening', onListening); reject(error); };
        const onListening = () => { server.off('error', onError); resolve(); };
        server.once('error', onError); server.once('listening', onListening);
        server.listen(port, '127.0.0.1');
      });
      return `http://127.0.0.1:${server.address().port}`;
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw error;
      console.error(`端口 ${port} 已占用，正在尝试下一个端口。`);
    }
  }
  throw new Error('可用端口不足，请在 .env 中修改 PORT 后重试');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const url = await listenLocal(process.env.PORT ? Number(process.env.PORT) : 4173);
    console.log(`Local: ${url}`);
    console.log(`Data: ${path.join(dataDir,'orchestrator.sqlite')}`);
  } catch (error) { console.error(`启动失败：${error.message}`); store.close(); process.exitCode = 1; }
}

