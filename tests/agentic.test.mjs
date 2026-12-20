import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { validateCodingOutput, validateReviewOutput, executeAgenticNode, classifyReviewFindings, invalidBrowserFixtureReason } from '../server/agentic.mjs';
import { runGeneratedTests } from '../server/runner.mjs';
import { executionNodesFor } from '../server/workflows.mjs';

const devTest=`import test from 'node:test'; import assert from 'node:assert/strict'; import {add} from '../src/index.mjs'; test('adds values',()=>assert.equal(add(2,3),5));`;
const reviewTest=`import test from 'node:test'; import assert from 'node:assert/strict'; import {add} from '../src/index.mjs'; test('negative input',()=>assert.equal(add(-4,2),-2));`;
const candidate=(source='export const add=(a,b)=>a+b;')=>({files:[{path:'src/index.mjs',content:source}],tests:devTest,summary:'calculator'});
const review=(findings=[],tests=reviewTest)=>({findings,tests,summary:'独立检查'});
const root=()=>mkdtemp(path.join(os.tmpdir(),'orch-agentic-test-'));

test('agentic template requires generation, real tests, independent review, review tests in order',()=>{
  const nodes=executionNodesFor({},'agentic',[{id:'T01',kind:'feature'}]);
  assert.deepEqual(nodes.map(n=>n.kind),['task-development','agent-test','code-review','review-test','http-acceptance','browser-acceptance','agent-package']);
  assert.deepEqual(nodes.map(n=>n.dependsOnKeys),[[],['impl-T01'],['agent-test'],['code-review'],['review-test'],['http-acceptance'],['browser-acceptance']]);
  assert.equal(nodes[1].maxAttempts,4);
  assert.equal(nodes[3].maxAttempts,3);
});

test('generated code output rejects path traversal, windows device names and protected files',()=>{
  for(const invalid of ['../src/index.mjs','src/../other.mjs','C:/src/index.mjs','src/CON.mjs','src\\index.mjs','.env','tests/developer.test.mjs','package.json','src/x.mjs:stream']){
    assert.throws(()=>validateCodingOutput({...candidate(),files:[...candidate().files,{path:invalid,content:'x'}]}),/禁止/);
  }
  assert.throws(()=>validateCodingOutput({...candidate(),tests:''}),/内容为空/);
  assert.throws(()=>validateReviewOutput({findings:[{severity:'ignore',location:'a',message:'b'}],tests:reviewTest}),/级别/);
});

test('real generated tests deny filesystem writes and treat skipped or missing tests as failures',async()=>{
  const dir=await root();await mkdir(path.join(dir,'tests'));
  const file=path.join(dir,'tests','developer.test.mjs');
  for(const code of [
    `import test from 'node:test'; test.skip('skipped',()=>{});`,
    `export const noTests=true;`,
    `import test from 'node:test'; import {writeFileSync} from 'node:fs'; test('blocked write',()=>writeFileSync('forbidden.txt','x'));`,
  ]){
    await writeFile(file,code);
    const result=await runGeneratedTests(dir,['tests/developer.test.mjs']);
    assert.notEqual(result.exitCode,0,result.stdout+result.stderr);
  }
});

test('generated tests can create and write an isolated temp directory for persistence tests',async()=>{
  const dir=await root();await mkdir(path.join(dir,'tests'));
  await writeFile(path.join(dir,'tests','developer.test.mjs'),
    "import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';\n"+
    "test('persistence fixture can use a writable temp directory',async()=>{const d=await mkdtemp(path.join(os.tmpdir(),'seq-persist-'));try{const f=path.join(d,'notes.json');await writeFile(f,'ok','utf8');assert.equal(await readFile(f,'utf8'),'ok');}finally{await rm(d,{recursive:true,force:true});}});");
  const result=await runGeneratedTests(dir,['tests/developer.test.mjs']);
  assert.equal(result.exitCode,0,result.stdout+result.stderr);
  assert.equal(result.summary.pass,1);
});

test('Windows generated tests emulate read-only directory failure for chmod-based persistence tests',{skip:process.platform!=='win32'},async()=>{
  const dir=await root();await mkdir(path.join(dir,'tests'));
  await writeFile(path.join(dir,'tests','developer.test.mjs'),
    "import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,writeFile,chmod,rm} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';\n"+
    "test('read-only temp directory blocks writes and restores',async()=>{const d=await mkdtemp(path.join(os.tmpdir(),'seq-ro-'));try{await writeFile(path.join(d,'a.txt'),'a');await chmod(d,0o500);let denied=false;try{await writeFile(path.join(d,'b.txt'),'b');}catch(error){denied=error.code==='EACCES';}finally{await chmod(d,0o700);}assert.equal(denied,true);await writeFile(path.join(d,'b.txt'),'b');}finally{await rm(d,{recursive:true,force:true});}});");
  const result=await runGeneratedTests(dir,['tests/developer.test.mjs']);
  assert.equal(result.exitCode,0,result.stdout+result.stderr);
  assert.equal(result.summary.pass,1);
});

test('coding produces real source and tests, failed test repairs once, review executes separate tests',async()=>{
  const dir=await root();
  const calls=[];
  // 非任务拆分路径的修复同样只返回变更文件，不应再要求模型重复提交完整测试或全量源码。
  const outputs=[candidate('export const add=(a,b)=>a-b;'),{files:[{path:'src/index.mjs',content:'export const add=(a,b)=>a+b;'}],summary:'只修复变更的源码文件'},review()];
  const call=async(messages)=>{calls.push(messages);return {data:outputs.shift()};};
  const run=(kind,previousResult)=>executeAgenticNode({kind,root:dir,design:{spec:{original:'add two numbers'},plan:{tasks:[]}},previousResult,call});
  assert.equal((await run('coding')).exitCode,0);
  const first=await run('agent-test');assert.notEqual(first.exitCode,0);
  const second=await run('agent-test',first);assert.equal(second.exitCode,0,second.stdout+second.stderr);
  assert.match(calls[1][1].content,/testFailure/);
  const current=JSON.parse(await readFile(path.join(dir,'current.json'),'utf8'));
  assert.equal(await readFile(path.join(dir,current.version,'src/index.mjs'),'utf8'),'export const add=(a,b)=>a+b;');
  assert.equal((await run('code-review')).exitCode,0);
  const verified=await run('review-test');
  assert.equal(verified.exitCode,0,verified.stdout+verified.stderr);
  assert.match(verified.stdout,/adds values/);assert.match(verified.stdout,/negative input/);
  assert.equal(calls.length,3);
  assert.match(calls[1][1].content,/previousFiles/);
});

test('review test failure or blocking review finding prevents quality gate success',async()=>{
  for(const output of [review([{severity:'blocking',location:'src/index.mjs',message:'missing requirement'}],reviewTest.replace(',-2',',-1')),review([],reviewTest.replace(',-2',',-1'))]){
    const dir=await root();const outputs=[candidate(),output];
    const run=kind=>executeAgenticNode({kind,root:dir,design:{},call:async()=>({data:outputs.shift()})});
    await run('coding');await run('code-review');
    const checked=await run('review-test');assert.notEqual(checked.exitCode,0);
    assert.match(checked.stdout,/独立审查测试/);
  }
});

test('独立测试全部通过时，没有被失败断言复现的静态 blocking 降级为 warning 并留痕',async()=>{
  const dir=await root();
  const outputs=[candidate(),review([{severity:'blocking',location:'src/index.mjs',message:'静态推测但测试没有失败'}])];
  const run=kind=>executeAgenticNode({kind,root:dir,design:{},call:async()=>({data:outputs.shift()})});
  await run('coding');await run('code-review');
  const checked=await run('review-test');
  assert.equal(checked.exitCode,0,checked.stdout+'\n'+checked.stderr);
  const saved=JSON.parse(await readFile(path.join(dir,'review.json'),'utf8'));
  assert.equal(saved.findings[0].severity,'warning');
  assert.equal(saved.findings[0].originalSeverity,'blocking');
  assert.equal(saved.findings[0].unverifiedByTest,true);
  assert.match(saved.findings[0].message,/未被失败断言复现/);
});

test('已保存的可执行证据全部通过时，重试审查测试不再调用付费模型修复，只重跑本地测试并归档静态意见',async()=>{
  const dir=await root();
  const outputs=[candidate(),review([{severity:'blocking',location:'src/index.mjs',message:'仅静态推测'}])];
  const run=(kind,extra={})=>executeAgenticNode({kind,root:dir,design:{},...extra,call:async()=>{if(kind==='review-test')throw new Error('重试不应调用模型');return {data:outputs.shift()};}});
  await run('coding');await run('code-review');
  const manifest=JSON.parse(await readFile(path.join(dir,'current.json'),'utf8'));
  const summary=tests=>({tests,pass:tests,fail:0,skipped:0,todo:0,cancelled:0});
  await writeFile(path.join(dir,'quality.json'),JSON.stringify({version:manifest.version,dev:{passed:true,summary:summary(1)},review:{passed:false,summary:summary(1)}}),'utf8');
  const retried=await run('review-test',{webAcceptance:true,previousResult:{exitCode:1,stderr:'阻断：src/index.mjs 仅静态推测'}});
  assert.equal(retried.exitCode,0,retried.stdout+'\n'+retried.stderr);
  const saved=JSON.parse(await readFile(path.join(dir,'review.json'),'utf8'));
  assert.equal(saved.findings[0].severity,'warning');
  assert.equal(saved.findings[0].unverifiedByTest,true);
});
test('allow only root README as extra delivery document',()=>{
 const patch=path=>validateCodingOutput({files:[{path,content:'# Launch'}],tests:devTest},{partial:true});
 assert.equal(patch('README.md').files[0].path,'README.md');
 for(const path of ['../README.md','README.md.js','tests/calc.test.js','server.mjs','package.json'])assert.throws(()=>patch(path),/禁止/);
});
import {incrementalRepair} from '../server/agentic.mjs';
test('review repair separates supplemental cases and never overwrites frozen tests',()=>{
 const prior={manifest:{completedTasks:['T1']},files:candidate().files,tests:'import "./task-T1.test.mjs";',taskTests:[{path:'tests/task-T1.test.mjs',content:devTest}]};
 const files=['tests/developer.test.mjs','tests/review.test.mjs','tests/task-T1.test.mjs'].map(path=>({path,content:'throw Error()'}));
 const next=incrementalRepair({files:[...files,{path:'README.md',content:'# Launch'},{path:'calc.test.js',content:reviewTest}]},prior);
 assert.equal(next.taskTests[0].content,devTest);
 assert.equal(next.taskTests[1].content,reviewTest);
 assert.ok(next.tests.startsWith(prior.tests));
 assert.match(next.tests,/task-Textra1/);
 assert.equal(next.files.find(f=>f.path==='README.md').content,'# Launch');
 assert.throws(()=>incrementalRepair({files},prior),/未提交有效修复/);
 for(const path of ['../calc.test.js','tests/../calc.test.js','package.json','server.mjs'])assert.throws(()=>incrementalRepair({files:[{path,content:devTest}]},prior),/禁止/);
});

test('增量任务开发容忍模型把任务测试放进 files 或夹带运行时数据文件，并正常完成自测',async()=>{
 const dir=await root();
 const specText=await readFile(new URL('../examples/CSV去重命令行工具.md',import.meta.url),'utf8');
 const {parseSpec,decompose}=await import('../dist/engine.mjs');
 const spec=parseSpec(specText),plan=decompose(spec);
 const task=plan.tasks.find(item=>['feature','backend','frontend'].includes(item.kind));
 const testPath=`tests/task-${task.id}.test.mjs`;
 const storeTest="import test from 'node:test';import assert from 'node:assert/strict';import {ok} from '../src/store.mjs';test('storage module works',()=>assert.equal(ok,true));";
 const devData={summary:'实现存储层，并把测试误放进了 files',files:[
   {path:'src/store.mjs',content:'export const ok = true;'},
   {path:testPath,content:storeTest},
   {path:'data/notes.json',content:'[]'},
 ]};
 const calls=[];
 const result=await executeAgenticNode({
   kind:'task-development',root:dir,taskId:task.id,incremental:true,webAcceptance:true,
   design:{spec:{original:specText},plan:{tasks:plan.tasks}},
   call:async(messages)=>{calls.push(messages);return {data:structuredClone(devData)};},
 });
 assert.equal(calls.length,1);
 assert.equal(result.exitCode,0,result.stdout+'\n'+result.stderr);
 const manifest=JSON.parse(await readFile(path.join(dir,'current.json'),'utf8'));
 assert.deepEqual(manifest.paths,['src/store.mjs'],'任务测试与运行时数据文件不得被当作源码合入');
 assert.deepEqual(manifest.taskTestPaths,[testPath]);
 assert.equal(await readFile(path.join(dir,manifest.version,testPath),'utf8'),storeTest);
 assert.equal((await readFile(path.join(dir,manifest.version,'tests/developer.test.mjs'),'utf8')).includes('./task-'+task.id+'.test.mjs'),true);
});

test('独立审查中针对平台托管启动器或冻结测试的 blocking 降级为 warning，不阻断 DEV 可修复的源码问题',()=>{
 const findings=[
  {severity:'blocking',location:'server.mjs（actualLauncher）请求体读取逻辑',message:'128KiB 与设计 1MB 冲突'},
  {severity:'blocking',location:'server.mjs（actualLauncher）启动日志',message:'未输出 listening 日志'},
  {severity:'blocking',location:'tests/task-T1.test.mjs / tests/task-T3.test.mjs 写盘失败',message:'冻结测试用了 chmod'},
  {severity:'blocking',location:'START-HERE.md',message:'平台说明模板问题'},
  {severity:'blocking',location:'public/app.js saveAsNewNote',message:'另存后未清除脏标记'},
  {severity:'blocking',location:'README.md 启动命令',message:'启动命令与实际启动器不一致'},
  {severity:'warning',location:'server.mjs（actualLauncher）',message:'已有的平台提示'},
 ];
 const out=classifyReviewFindings(findings);
 for(const index of [0,1,2,3]){
  assert.equal(out[index].severity,'warning','平台托管/冻结文件不应阻断修复循环：'+findings[index].location);
  assert.equal(out[index].originalSeverity,'blocking');
  assert.equal(out[index].platformBoundary,true);
  assert.match(out[index].message,/平台托管\/冻结文件/);
 }
 assert.equal(out[4].severity,'blocking','可编辑前端问题仍必须阻断');
 assert.equal(out[4].platformBoundary,undefined);
 assert.equal(out[5].severity,'blocking','README 是 DEV 可修改文件，启动错误仍应阻断');
 assert.equal(out[6].severity,'warning','原 warning 保持原样');
 assert.equal(out[6].message,'已有的平台提示');
 assert.equal(classifyReviewFindings([{severity:'blocking',location:'src/server.mjs',message:'业务入口问题'}])[0].severity,'blocking','src/server.mjs 是业务模块，不能被当成平台启动器放行');
});

test('识别浏览器验收中不可满足的夹具错误，同时保留可能由真实产品缺陷导致的失败',()=>{
 const create={name:'新建并保存',steps:[{action:'fill',selector:'#note-title',value:'a'},{action:'click',selector:'#new-note-btn'},{action:'click',selector:'#save-btn'}]};
 const remove={name:'删除需二次确认',steps:[{action:'click',selector:'#new-note-btn'},{action:'fill',selector:'#note-title',value:'待删除'},{action:'click',selector:'#save-btn'},{action:'click',selector:'#delete-btn'},{action:'click',selector:'#confirm-dialog-ok'},{action:'assertText',selector:'#list-status',value:'暂无记事'}]};
 assert.equal(invalidBrowserFixtureReason(remove,'文本断言 #list-status 未满足；预期包含 "暂无记事"，页面实际 "不可见："',[]),null,'没有其他数据时这条删除用例可能成立');
 assert.match(invalidBrowserFixtureReason(remove,'文本断言 #list-status 未满足；预期包含 "暂无记事"，页面实际 "不可见："',[create])||'',/共享数据/);
 const degraded={name:'降级横幅展示备份路径',steps:[{action:'assertVisible',selector:'#degraded-banner'}]};
 assert.match(invalidBrowserFixtureReason(degraded,'可见性断言 #degraded-banner 未满足（false）',[create])||'',/正常空数据下该横幅应隐藏/);
 const realFailure={name:'新建并保存',steps:[{action:'click',selector:'#new-note-btn'},{action:'fill',selector:'#note-title',value:'a'},{action:'click',selector:'#save-btn'},{action:'assertText',selector:'#save-status',value:'已保存'}]};
 assert.equal(invalidBrowserFixtureReason(realFailure,'文本断言 #save-status 未满足；预期包含 "已保存"',[]),null,'真实的保存状态断言失败不能当作夹具错误剔除');
});
