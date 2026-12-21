import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, readdir, rm, mkdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { executeAgenticNode } from '../server/agentic.mjs';
import { validateWebPlan } from '../server/web-acceptance.mjs';
import { buildZip } from '../server/product-package.mjs';

const devTest='import test from "node:test";import assert from "node:assert/strict";import {add} from "../src/index.mjs";test("normal",()=>assert.equal(add(2,3),5));';
const reviewTest='import test from "node:test";import assert from "node:assert/strict";import {add} from "../src/index.mjs";test("negative",()=>assert.equal(add(-4,2),-2));';
function candidate(operator='+',apiWrong=false,uiWrong=false) {
  return {summary:'calculator',tests:devTest,files:[
    {path:'src/index.mjs',content:'export const add=(a,b)=>a'+operator+'b;export function createApp(){return {async handle({method,path,body}){if(method==="POST"&&path==="/api/calculate")return {status:200,body:{value:'+ (apiWrong?'0':'add(body.a,body.b)') +'}};return {status:404,body:{error:"not found"}}}}}'},
    {path:'public/index.html',content:'<!doctype html><html><head><title>Calculator</title></head><body><input id="a"><input id="b"><button id="go">Add</button><output id="result"></output><script src="/app.js"></script></body></html>'},
    {path:'public/app.js',content:'document.querySelector("#go").onclick=async()=>{const response=await fetch("/api/calculate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({a:Number(document.querySelector("#a").value),b:Number(document.querySelector("#b").value)})});const data=await response.json();document.querySelector("#result").textContent='+ (uiWrong?'"wrong"':'String(data.value)') +';};'},
  ]};
}
const plan={
  httpCases:[{name:'business add',method:'POST',path:'/api/calculate',body:{a:7,b:8},expect:{status:200,jsonPath:['value'],equals:15}}],
  browserCases:[{name:'real click and result',path:'/',steps:[{action:'fill',selector:'#a',value:'4'},{action:'fill',selector:'#b',value:'6'},{action:'click',selector:'#go'},{action:'assertText',selector:'#result',value:'10'}]}],
};
const review=()=>({summary:'independent',findings:[],tests:reviewTest,...plan});
function entries(buffer){
  const out=new Map();let offset=0;
  while(buffer.readUInt32LE(offset)===0x04034b50){
    const size=buffer.readUInt32LE(offset+18),length=buffer.readUInt16LE(offset+26),extra=buffer.readUInt16LE(offset+28);
    const name=buffer.toString('utf8',offset+30,offset+30+length);
    const start=offset+30+length+extra;out.set(name,buffer.subarray(start,start+size));offset=start+size;
  }
  assert.equal(buffer.readUInt32LE(offset),0x02014b50);
  return out;
}

test('web plan refuses external destinations, unasserted checks, health-only and arbitrary script actions',()=>{
  assert.deepEqual(validateWebPlan(plan),plan);
  assert.throws(()=>validateWebPlan({...plan,httpCases:[{...plan.httpCases[0],path:'//example.com/api/calculate'}]}),/本地/);
  assert.throws(()=>validateWebPlan({...plan,httpCases:[{...plan.httpCases[0],expect:{status:200}}]}),/响应体/);
  assert.throws(()=>validateWebPlan({...plan,httpCases:[{...plan.httpCases[0],path:'/'}]}),/业务 API/);
  assert.throws(()=>validateWebPlan({...plan,httpCases:[{...plan.httpCases[0],path:'/api/health'}]}),/业务 API/);
  assert.throws(()=>validateWebPlan({...plan,browserCases:[{...plan.browserCases[0],steps:[{action:'evaluate',selector:'#go',value:'evil'}]}]}),/无效/);
  assert.throws(()=>buildZip([{path:'../leak',content:'x'}]),/路径/);
});

test('download API exposes only the completed, version-bound ZIP and rejects tampered archives',async t=>{
  const data=await mkdtemp(path.join(os.tmpdir(),'sequence-download-test-')),oldData=process.env.ORCH_DATA_DIR;
  process.env.ORCH_DATA_DIR=data;
  const {server,store}=await import('../server.mjs');
  if(oldData===undefined)delete process.env.ORCH_DATA_DIR;else process.env.ORCH_DATA_DIR=oldData;
  t.after(async()=>{server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));store.close();await rm(data,{recursive:true,force:true});});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const id=randomUUID(),version='product-'+randomUUID(),root=path.join(data,'agentic-products',id);
  await mkdir(root,{recursive:true});await writeFile(path.join(root,'current.json'),JSON.stringify({version}));
  const design=store.createDesign({title:'test'});store.approveDesign(design.id);
  const workspace=store.createWorkspace({name:'test',rootPath:root,workflowTemplate:'agentic'});
  const run=store.createRun({id,designId:design.id,workspaceId:workspace.id,worktreePath:root,baseCommit:null,workflowTemplate:'agentic',nodes:[{key:'agent-package',kind:'agent-package',name:'ZIP'}]});
  const zip=buildZip([{path:'src/index.mjs',content:'export const add=(a,b)=>a+b;'}]),file=path.join(root,'sequence-'+version+'.zip');
  await writeFile(file,zip);
  const artifact=store.createArtifact({runId:id,nodeId:run.nodes[0].id,name:path.basename(file),kind:'product-zip',path:file,sizeBytes:zip.length,sha256:createHash('sha256').update(zip).digest('hex'),metadata:{version}});
  const url=base+'/api/runs/'+id+'/artifacts/'+artifact.id+'/download';
  assert.equal((await fetch(url)).status,404);
  store.setNodeStatus(id,run.nodes[0].id,'succeeded',{exitCode:0});store.setRunStatus(id,'succeeded');
  const response=await fetch(url);assert.equal(response.status,200);assert.match(response.headers.get('content-disposition'),/attachment/);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),zip);
  const detail=await (await fetch(base+'/api/runs/'+id)).json();assert.equal(detail.artifacts[0].id,artifact.id);
  const tampered=Buffer.from(zip);tampered[50]^=1;await writeFile(file,tampered);
  assert.equal((await fetch(url)).status,409);
});

test('web chain preserves frozen tests, repairs across rounds, runs actual HTTP and real Edge, packages only the verified latest version',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'sequence-upgrade-integration-'));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:4}));
  const outputs=[candidate('-',true,true),candidate('*',true,true),candidate('+',true,true),review(),
    candidate('+',false,true),review(),candidate('+',false,false),review()];
  const call=async()=>{assert.ok(outputs.length,'unexpected model call');return {data:outputs.shift()};};
  const run=(kind,previousResult)=>executeAgenticNode({kind,root,design:{spec:{original:'Calculator Web'}},webAcceptance:true,call,previousResult});
  const ok=value=>assert.equal(value.exitCode,0,value.stdout+'\n'+value.stderr);
  ok(await run('coding'));
  const first=await run('agent-test');assert.notEqual(first.exitCode,0);
  const second=await run('agent-test',first);assert.notEqual(second.exitCode,0);
  ok(await run('agent-test',second));
  ok(await run('code-review'));ok(await run('review-test'));
  await assert.rejects(()=>run('agent-package'),/交付阻断/);
  const badHttp=await run('http-acceptance');assert.equal(badHttp.exitCode,1,badHttp.stdout);
  ok(await run('http-acceptance',badHttp));
  const badBrowser=await run('browser-acceptance');assert.equal(badBrowser.exitCode,1,badBrowser.stdout);
  ok(await run('browser-acceptance',badBrowser));
  const packed=await run('agent-package');ok(packed);
  assert.equal(outputs.length,0);
  assert.equal((await readdir(root)).filter(item=>item.startsWith('product-')).length,5);
  const zip=await readFile(packed.artifact.path);
  assert.equal(createHash('sha256').update(zip).digest('hex'),packed.artifact.sha256);
  const files=entries(zip);assert.ok(files.has('src/index.mjs')&&files.has('public/index.html')&&files.has('server.mjs')&&files.has('delivery/quality.json'));
  assert.equal(files.get('tests/developer.test.mjs').toString(),devTest);
  assert.equal(files.get('tests/review.test.mjs').toString(),reviewTest);
  const evidence=JSON.parse(files.get('delivery/quality.json'));
  assert.ok(['dev','review','http','browser'].every(key=>evidence[key].passed===true));
  const manifest=JSON.parse(files.get('delivery/manifest.json'));
  assert.equal(manifest.version,evidence.version);
  const current=JSON.parse(await readFile(path.join(root,'current.json'),'utf8'));
  await writeFile(path.join(root,current.version,'src/index.mjs'),'export const tampered=true;');
  await assert.rejects(()=>run('agent-package'),/交付阻断/);
});
