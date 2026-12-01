import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {SAMPLES,parseSpec,decompose} from '../dist/engine.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const evidenceRoot=path.join(root,'.orchestrator','runtime-check');await mkdir(evidenceRoot,{recursive:true});
const temp=await mkdtemp(path.join(evidenceRoot,'run-'));
const env={...process.env,GIT_CONFIG_COUNT:'0',GIT_TERMINAL_PROMPT:'0'};
for(const key of Object.keys(env))if(key.startsWith('GIT_CONFIG_')&&key!=='GIT_CONFIG_COUNT'||key==='GIT_DIR'||key==='GIT_WORK_TREE')delete env[key];
const git=(args,cwd)=>execFileSync('git',args,{cwd,env,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}).trim();
const repo=path.join(temp,'target'),project=path.join(repo,'packages','app');await mkdir(project,{recursive:true});
await writeFile(path.join(project,'verification.test.mjs'),"import test from 'node:test'; import assert from 'node:assert/strict'; test('real verification fixture',()=>assert.equal(2+2,4));\n");
git(['init','-b','main'],repo);git(['add','.'],repo);git(['-c','user.name=Runtime Verification','-c','user.email=verification@example.invalid','-c','commit.gpgsign=false','commit','-m','verification fixture'],repo);
const requests=[];
const model=http.createServer(async(req,res)=>{
 let raw='';for await(const part of req)raw+=part;
 const data=JSON.parse(raw);requests.push({path:req.url,model:data.model});
 const system=data.messages[0]?.content||'';
 const content=system.includes('connection test')?'连接成功':system.includes('需求评审专家')?JSON.stringify({readiness:90,missing:[],risks:[],recommendations:[],questions:[]}):JSON.stringify({tasks:decompose(parseSpec(SAMPLES.campus.text)).tasks});
 res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({choices:[{message:{content},finish_reason:'stop'}]}));
});
await new Promise(resolve=>model.listen(0,'127.0.0.1',resolve));
const collision=http.createServer((_q,r)=>r.end('occupied'));await new Promise(resolve=>collision.listen(0,'127.0.0.1',resolve));
process.env.ORCH_DATA_DIR=path.join(temp,'data');
const {server,store,listenLocal}=await import('../server.mjs');
let base;
const api=async(route,body,expected=200)=>{
 const response=await fetch(base+route,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const data=await response.json();assert.equal(response.status,expected,route+': '+JSON.stringify(data));return data;
};
const checks=[];const pass=(name,detail)=>{checks.push({name,passed:true,detail});console.log('PASS '+name);};
try{
 const occupiedPort=collision.address().port;base=await listenLocal(occupiedPort);assert.notEqual(new URL(base).port,String(occupiedPort));pass('启动自动避开占用端口',base);
 const health=await api('/api/health');assert.equal(health.version,'4.2.1');assert.equal(health.application,'se-workflow-prototype');pass('真实 HTTP 健康检查',health.version);
 const home=await fetch(base+'/');assert.equal(home.status,200);const html=await home.text();assert.ok(html.includes('workspace-service'));
 for(const file of ['app.mjs','planner.mjs','api.mjs','upstream.mjs','workspace-state.mjs','requirements.mjs','design.mjs','engine.mjs','importer.mjs','style.css','workspace.css']){const r=await fetch(base+'/'+file);assert.equal(r.status,200,file);}
 pass('服务页面与模块全部可读取','11 个脚本/样式资源，未发现 404');
 const modelBase='http://127.0.0.1:'+model.address().port;
 await api('/api/model/config',{provider:'openai-compatible',baseUrl:modelBase+'/chat/completions',model:'local-protocol-fixture',apiKey:'fixture-only-not-a-real-key'});
 assert.equal((await api('/api/model/test',{})).ok,true);
 const result=await api('/api/plans/generate',{specText:SAMPLES.campus.text,config:{concurrency:2}},201);
 assert.equal(result.plan.generation.mode,'model');assert.ok(result.plan.tasks.length>0);assert.equal(result.planning.peak<=2,true);
 assert.equal((await api('/api/model/review-spec',{specText:SAMPLES.campus.text})).readiness,90);
 assert.ok(requests.every(r=>r.path==='/chat/completions'));pass('模型 HTTP 协议与 PM 计划持久化','本地协议夹具；不是商业模型实测');
 await api('/api/designs/'+result.designId+'/approve',{});
 const noCommand=await api('/api/workspaces',{name:'empty command',rootPath:project},201);
 await api('/api/runs',{designId:result.designId,workspaceId:noCommand.id},422);pass('拒绝无验证命令的假成功','Git diff 不能单独构成代码验证');
 const workspace=await api('/api/workspaces',{name:'nested project',rootPath:project,testCommand:'node --test verification.test.mjs',lintCommand:'node --check verification.test.mjs'},201);
 const run=await api('/api/runs',{designId:result.designId,workspaceId:workspace.id},201);
 assert.ok(run.worktreePath.endsWith(path.join('packages','app')));assert.equal(run.baseCommit,git(['rev-parse','HEAD'],repo));
 const streamController=new AbortController();const stream=await fetch(base+'/api/runs/'+run.id+'/events',{signal:streamController.signal});assert.ok(stream.headers.get('content-type').includes('text/event-stream'));
 await api('/api/runs/'+run.id+'/start',{});
 let current;const deadline=Date.now()+20000;
 do{current=await api('/api/runs/'+run.id);if(['succeeded','failed'].includes(current.status))break;await new Promise(resolve=>setTimeout(resolve,50));}while(Date.now()<deadline);
 streamController.abort();assert.equal(current.status,'succeeded',JSON.stringify(current));assert.equal(current.nodes.length,3);assert.ok(current.nodes.every(n=>n.exitCode===0));assert.ok(current.nodes.some(n=>n.stdout.includes('real verification fixture')));
 pass('Git 子目录隔离运行与 SSE','Git diff、Node 测试、语法检查均实际执行成功');
 const audit=await api('/api/audit?runId='+run.id);assert.ok(audit.length>=3);pass('运行日志与审计可查询',String(audit.length)+' 条审计记录');
 const targetStatus=git(['status','--short'],repo);assert.equal(targetStatus,'');pass('目标工程保持干净','验证命令在隔离 Worktree 中执行');
 const summary={version:'4.2.1',at:new Date().toISOString(),mode:'actual-loopback-http-with-local-model-fixture',checks,run:current,modelRequests:requests,browserVisualQA:'未完成：浏览器控制未获授权',commercialModelQA:'未完成：未提供真实 API 配置'};
 const output=path.join(evidenceRoot,'latest.json');await writeFile(output,JSON.stringify(summary,null,2));console.log('Evidence: '+output);
}finally{
 server.closeAllConnections();await new Promise(resolve=>server.close(resolve));store.close();model.closeAllConnections();await new Promise(resolve=>model.close(resolve));collision.closeAllConnections();await new Promise(resolve=>collision.close(resolve));
}
