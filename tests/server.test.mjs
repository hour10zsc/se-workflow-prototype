import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import { OrchestratorStore } from '../server/db.mjs';
import { validateCommand, createIsolatedWorktree, runCommand } from '../server/runner.mjs';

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

async function apiFixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'orch-api-test-'));
  const workspacePath = path.join(root, 'workspace');
  mkdirSync(workspacePath);
  writeFileSync(path.join(workspacePath, 'slow.test.mjs'), "import test from 'node:test';\ntest('verification fixture', async () => { await new Promise(resolve => setTimeout(resolve, 600)); });\n");
  const previousDataDir = process.env.ORCH_DATA_DIR;
  let service;
  try {
    process.env.ORCH_DATA_DIR = path.join(root,'data');
    service = await import('../server.mjs?fixture=' + randomUUID());
  } finally {
    if (previousDataDir === undefined) delete process.env.ORCH_DATA_DIR;
    else process.env.ORCH_DATA_DIR = previousDataDir;
  }
  const {server,store} = service;
  const workspace = store.createWorkspace({name:'API fixture',rootPath:workspacePath});
  const design = store.createDesign({title:'API fixture',plan:{tasks:[]}});
  store.approveDesign(design.id);
  const makeRun = () => store.createRun({
    designId:design.id,workspaceId:workspace.id,baseCommit:'fixture',worktreePath:workspacePath,maxParallel:1,
    nodes:[{name:'Slow test',kind:'tool',command:'node --test slow.test.mjs'},{name:'Syntax check',kind:'tool',command:'node --check slow.test.mjs'}],
  });
  const run=makeRun(),readyRun=makeRun();
  const requestRaw = (route,body,headers={}) => new Promise((resolve,reject) => {
    const req=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);
    req.url=route;req.method=body===undefined?'GET':'POST';
    req.headers={host:'127.0.0.1:4173',...(body===undefined?{}:{'content-type':'application/json'})};
    for(const [key,value] of Object.entries(headers)) req.headers[key.toLowerCase()]=value;
    const chunks=[];
    const res=new Writable({write(chunk,encoding,callback){chunks.push(Buffer.from(chunk));callback();}});
    res.statusCode=200;
    res.writeHead=(status,responseHeaders)=>{res.statusCode=status;res.headers=responseHeaders;return res;};
    res.on('error',reject);
    res.on('finish',()=>resolve({status:res.statusCode,headers:res.headers,text:Buffer.concat(chunks).toString()}));
    server.emit('request',req,res);
  });
  const request = async (route,body,headers={}) => {
    const result=await requestRaw(route,body,headers);
    return {status:result.status,headers:result.headers,data:JSON.parse(result.text)};
  };
  const wait = async predicate => {
    const deadline=Date.now()+5000;
    do{if(await predicate())return;await new Promise(resolve=>setTimeout(resolve,30));}while(Date.now()<deadline);
    throw new Error('Run did not reach the expected state');
  };
  t.after(async()=>{
    if(store.getRun(run.id).status==='paused')await request('/api/runs/'+run.id+'/resume',{});
    await wait(()=>!['running','paused'].includes(store.getRun(run.id).status));
    store.close();
  });
  return {request,requestRaw,wait,run,readyRun,workspace,design,store};
}

test('API rejects cross-origin writes, simple-form writes and foreign Host headers', async t => {
  const {request}=await apiFixture(t);
  const initial=await request('/api/model/status');
  assert.equal((await request('/api/model/config',{provider:'untrusted-origin'},{Origin:'https://untrusted.invalid'})).status,403);
  assert.equal((await request('/api/model/status')).data.provider,initial.data.provider);
  assert.equal((await request('/api/model/config',{provider:'simple-form'},{'Content-Type':'text/plain'})).status,415);
  assert.equal((await request('/api/health',undefined,{Host:'untrusted.invalid'})).status,403);
  assert.equal((await request('/api/model/config',{model:'fixture-model'})).status,200);
});

test('API restarts paused runs and rejects invalid lifecycle transitions', async t => {
  const {request,wait,run,readyRun}=await apiFixture(t);
  const route='/api/runs/'+run.id;
  assert.equal((await request(route+'/start',{})).status,200);
  await wait(async()=>(await request(route)).data.nodes[0].status==='running');
  assert.equal((await request(route+'/pause',{})).status,200);
  await wait(async()=>{
    const state=(await request(route)).data;
    return state.status==='paused'&&state.nodes[0].status==='succeeded'&&state.nodes[1].status==='pending';
  });
  assert.equal((await request(route+'/start',{})).status,200);
  await wait(async()=>(await request(route)).data.status==='succeeded');
  const completed=(await request(route)).data;
  assert.ok(completed.nodes.every(node=>node.status==='succeeded'&&node.exitCode===0));
  assert.match(completed.nodes[0].stdout,/verification fixture/);
  for(const action of ['start','pause','resume'])assert.equal((await request(route+'/'+action,{})).status,409);
  for(const action of ['pause','resume'])assert.equal((await request('/api/runs/'+readyRun.id+'/'+action,{})).status,409);
});


test('classroom2 API persists validated PM plans and refuses invalid proposals',async t=>{
  const {request}=await apiFixture(t);
  const {parseSpec,decompose}=await import('../dist/engine.mjs');
  const specText=readFileSync(new URL('../examples/CSV去重命令行工具.md',import.meta.url),'utf8');
  const valid={tasks:decompose(parseSpec(specText)).tasks};
  const previous=globalThis.fetch;
  await request('/api/model/config',{provider:'fixture',model:'fixture-pm',baseUrl:'https://fixture.invalid/v1',apiKey:'test-only-key'});
  try{
    globalThis.fetch=async()=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(valid)}}]}),{status:200});
    const generated=await request('/api/plans/generate',{specText,config:{concurrency:2}});
    assert.equal(generated.status,201);
    assert.equal(generated.data.plan.generation.mode,'model');
    assert.equal(generated.data.plan.spec.design.projectKind,'cli');
    const saved=await request('/api/designs/'+generated.data.designId);
    assert.equal(saved.data.status,'draft');
    assert.equal(saved.data.plan.generation.model,'fixture-pm');
    assert.equal((await request('/api/designs/'+generated.data.designId+'/approve',{})).status,200);
    const invalidDesign=await request('/api/designs',{title:'Invalid plan',spec:parseSpec(specText),plan:{tasks:[]}});
    assert.equal((await request('/api/designs/'+invalidDesign.data.id+'/approve',{})).status,422);
    assert.equal((await request('/api/designs/'+invalidDesign.data.id)).data.status,'draft');
    const before=(await request('/api/audit')).data.filter(e=>e.action==='plan.generated').length;
    globalThis.fetch=async()=>new Response(JSON.stringify({choices:[{message:{content:'{"tasks":[]}'}}]}),{status:200});
    const rejected=await request('/api/plans/generate',{specText});
    assert.equal(rejected.status,422);
    assert.ok(rejected.data.issues.length);
    assert.equal((await request('/api/audit')).data.filter(e=>e.action==='plan.generated').length,before);
  }finally{globalThis.fetch=previous;}
});


test('homework 3 API exposes templates, event replay, metrics and classroom1 entry', async t => {
  const {request,requestRaw,run}=await apiFixture(t);
  const templates=await request('/api/workflow-templates');
  assert.equal(templates.status,200);
  assert.deepEqual(templates.data.map(item=>item.id),['web','cli','data','bugfix','custom']);

  const ingested=await request('/api/observability/ingest',{runId:run.id,events:[
    {type:'requirements.completed',category:'requirements',actor:'classroom1',payload:{requirements:4,gates:[{id:'G1',passed:true},{id:'G2',passed:true}]}},
    {type:'workflow.created',actor:'system',payload:{workflowTemplate:'cli',run}},
  ]});
  assert.equal(ingested.status,201);
  assert.equal(ingested.data.recorded.length,2);

  const replay=await request('/api/observability/runs/'+run.id+'/replay');
  assert.equal(replay.status,200);
  assert.equal(replay.data.frames.length,2);
  assert.equal(replay.data.frames[0].type,'requirements.completed');

  const metrics=await request('/api/observability/metrics');
  assert.equal(metrics.status,200);
  assert.ok(metrics.data.totalEvents>=2);

  const page=await requestRaw('/classroom1/offline.html');
  assert.equal(page.status,200);
  assert.match(page.text,/课堂作业/);
  assert.equal((await requestRaw('/classroom1/%2e%2e%2fserver.mjs')).status,403);
});


test('verification subprocess receives a safe environment allowlist', async () => {
  const root=mkdtempSync(path.join(tmpdir(),'orch-env-test-'));
  writeFileSync(path.join(root,'env.test.mjs'), "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('secret environment is removed',()=>{assert.equal(process.env.HOMEWORK3_SECRET,undefined);assert.equal(process.env.OPENAI_API_KEY,undefined);assert.ok(process.env.PATH);});\n");
  process.env.HOMEWORK3_SECRET='must-not-leak';
  process.env.OPENAI_API_KEY='must-not-leak';
  try {
    const result=await runCommand('node --test env.test.mjs',root,30000);
    assert.equal(result.exitCode,0,result.stderr||result.stdout);
  } finally {
    delete process.env.HOMEWORK3_SECRET;
    delete process.env.OPENAI_API_KEY;
  }
});


test('API run creation maps design tasks to verification nodes', async t => {
  const {request,store}=await apiFixture(t);
  const root=mkdtempSync(path.join(tmpdir(),'orch-task-run-'));
  git(['init','-b','main'],root);
  git(['config','user.name','Task Fixture'],root);
  git(['config','user.email','task@example.invalid'],root);
  writeFileSync(path.join(root,'package.json'),'{"name":"task-fixture","private":true}\n','utf8');
  git(['add','.'],root);
  git(['commit','-m','base'],root);
  const workspace=store.createWorkspace({name:'Task-linked workspace',rootPath:root,workflowTemplate:'cli',testCommand:'node --check package.json',buildCommand:'node --check package.json'});
  const tasks=[
    {id:'T01',title:'设计契约',kind:'design',role:'架构师',deps:[],requirementIds:['R01']},
    {id:'T05',title:'集成验证',kind:'qa',role:'测试',deps:['T01'],requirementIds:['R01']},
    {id:'T06',title:'交付说明',kind:'release',role:'项目经理',deps:['T05'],requirementIds:['R01']},
  ];
  const design=store.createDesign({title:'Task-linked design',spec:{},plan:{tasks},schedule:{}});
  store.approveDesign(design.id);
  const created=await request('/api/runs',{designId:design.id,workspaceId:workspace.id,workflowTemplate:'cli'});
  assert.equal(created.status,201);
  assert.equal(created.data.tasks.length,3);
  assert.deepEqual(created.data.nodes.map(node=>node.kind),['diff','test','build']);
  assert.ok(created.data.nodes.every(node=>node.taskIds.length>0));
  assert.equal(created.data.tasks.every(task=>task.status==='pending'),true);
});


test('DAG executor starts independent ready nodes concurrently and waits for dependencies', async t => {
  const {request,store,wait}=await apiFixture(t);
  const root=mkdtempSync(path.join(tmpdir(),'orch-dag-'));
  writeFileSync(path.join(root,'a.test.mjs'), "import test from 'node:test';\ntest('a',async()=>{await new Promise(r=>setTimeout(r,450));});\n");
  writeFileSync(path.join(root,'b.test.mjs'), "import test from 'node:test';\ntest('b',async()=>{await new Promise(r=>setTimeout(r,450));});\n");
  writeFileSync(path.join(root,'c.test.mjs'), "import test from 'node:test';\ntest('c',async()=>{});\n");
  const workspace=store.createWorkspace({name:'DAG workspace',rootPath:root,maxParallel:2});
  const design=store.createDesign({title:'DAG design',spec:{},plan:{tasks:[]},schedule:{}});
  store.approveDesign(design.id);
  const run=store.createRun({
    designId:design.id,workspaceId:workspace.id,baseCommit:'fixture',worktreePath:root,maxParallel:2,
    nodes:[
      {key:'a',name:'A',kind:'test',command:'node --test a.test.mjs'},
      {key:'b',name:'B',kind:'test',command:'node --test b.test.mjs'},
      {key:'c',name:'C',kind:'test',command:'node --test c.test.mjs',dependsOnKeys:['a','b']},
    ],
  });
  assert.equal(run.maxParallel,2);
  assert.deepEqual(run.nodes[2].dependsOn,[run.nodes[0].id,run.nodes[1].id]);
  assert.equal((await request('/api/runs/'+run.id+'/start',{})).status,200);
  await wait(()=>store.getRun(run.id).status==='succeeded');
  const rows=store.db.prepare("SELECT detail_json FROM audit_logs WHERE run_id=? AND action='node.status' ORDER BY rowid").all(run.id);
  const events=rows.map(row=>JSON.parse(row.detail_json));
  assert.equal(events[0].status,'running');
  assert.equal(events[1].status,'running');
  assert.notEqual(events[0].nodeId,events[1].nodeId);
  const completed=store.getRun(run.id);
  assert.ok(completed.nodes.every(node=>node.status==='succeeded'));
});
