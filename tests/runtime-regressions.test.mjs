import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {configureModel,normalizeBaseUrl,modelStatus,testModel,generateModelPlan} from '../server/model.mjs';
import {OrchestratorStore} from '../server/db.mjs';
import {createCase,toDesignSpec} from '../classroom1/engine.mjs';
import {parseSpec,SAMPLES,decompose} from '../dist/engine.mjs';

test('API endpoints normalize pasted full URLs and invalid configuration is atomic',()=>{
 assert.equal(normalizeBaseUrl('https://example.com/v1/chat/completions/'),'https://example.com/v1');
 configureModel({baseUrl:'https://example.com/v1',model:'fixture',apiKey:'fixture-key'});const before=modelStatus();
 assert.throws(()=>configureModel({provider:'changed',baseUrl:'ftp://example.com',model:'changed'}));assert.deepEqual(modelStatus(),before);
 assert.throws(()=>configureModel({model:' '}),/模型 ID/);assert.throws(()=>normalizeBaseUrl('https://user:key@example.com/v1'));
});
test('provider errors and invalid output are readable and do not expose response secrets',async t=>{
 const previous=globalThis.fetch;t.after(()=>globalThis.fetch=previous);
 configureModel({baseUrl:'https://example.com/v1',model:'fixture',apiKey:'fixture-key'});
 globalThis.fetch=async()=>({ok:false,status:401,text:async()=>'sensitive fixture-key'});
 await assert.rejects(testModel(),e=>/API Key/.test(e.message)&&!e.message.includes('fixture-key'));
 globalThis.fetch=async()=>({ok:true,text:async()=>'<html>wrong endpoint</html>'});await assert.rejects(testModel(),/非 JSON/);
 globalThis.fetch=async()=>({ok:true,text:async()=>JSON.stringify({choices:[]})});await assert.rejects(testModel(),/有效正文/);
});
test('an in-flight PM generation and its repair keep one model configuration',async t=>{
 const previous=globalThis.fetch;t.after(()=>globalThis.fetch=previous);const requests=[];
 configureModel({baseUrl:'https://first.example/v1',model:'first',apiKey:'first-key'});
 const tasks=decompose(parseSpec(SAMPLES.campus.text)).tasks;
 globalThis.fetch=async(url,options)=>{
  requests.push({url,body:JSON.parse(options.body),auth:options.headers.Authorization});
  if(requests.length===1)configureModel({baseUrl:'https://second.example/v1',model:'second',apiKey:'second-key'});
  return {ok:true,text:async()=>JSON.stringify({choices:[{message:{content:JSON.stringify(requests.length===1?{tasks:[]}:{tasks})}}]})};
 };
 const result=await generateModelPlan(SAMPLES.campus.text);assert.equal(result.plan.generation.attempts,2);
 assert.equal(requests[1].url,requests[0].url);assert.equal(requests[1].body.model,'first');assert.equal(requests[1].auth,'Bearer first-key');
});
test('restarting storage turns interrupted commands into explicit resumable work',()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'se-restart-'));let store=new OrchestratorStore(dir);
 const workspace=store.createWorkspace({name:'fixture',rootPath:dir}),design=store.createDesign({title:'fixture'});
 const run=store.createRun({designId:design.id,workspaceId:workspace.id,baseCommit:'fixture',worktreePath:dir,nodes:[{name:'test',command:'node --test',kind:'tool'}]});
 store.setRunStatus(run.id,'running');store.setNodeStatus(run.id,run.nodes[0].id,'running');store.close();
 store=new OrchestratorStore(dir);try{const restored=store.getRun(run.id);assert.equal(restored.status,'paused');assert.equal(restored.nodes[0].status,'pending');assert.match(restored.error,/服务已重启/);assert.ok(store.listAudit(run.id).some(e=>e.action==='run.recovered'));}finally{store.close();}
});
test('custom requirement handoff is a design draft until engineering contracts are supplied',()=>{
 const state=createCase({title:'图书借阅',problem:'借阅记录无法及时核对，影响图书库存信息',users:'管理员',value:'统一登记借还',owner:'负责人',constraints:'本地使用',requirementsText:'登记借出 | 同书不能重复借出 | 重复借出时报错且不增加记录'});
 const spec=parseSpec(toDesignSpec(state));assert.ok(spec.quality.score<80);assert.match(spec.quality.warnings.join(' '),/待补充/);assert.equal(spec.requirements[0].title.includes('登记借出'),true);
});
