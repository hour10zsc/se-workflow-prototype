import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseSpec,decompose,planFromCandidate,schedule,SAMPLES} from '../dist/engine.mjs';
import {configureModel,generateModelPlan} from '../server/model.mjs';
const campus=readFileSync(new URL('../examples/校园预约系统.md',import.meta.url),'utf8');
const cli=readFileSync(new URL('../examples/CSV去重命令行工具.md',import.meta.url),'utf8');
const candidate=text=>({tasks:decompose(parseSpec(text)).tasks});

test('complete Web and CLI design fixtures pass structural readiness and preserve contracts',()=>{
  for(const text of [campus,cli]){
    const spec=parseSpec(text);
    assert.equal(spec.quality.score,100);
    assert.equal(spec.design.modules.length,3);
    assert.ok(spec.design.modules.every(m=>m.files.length&&m.inputs&&m.outputs&&m.requirementIds.length));
    assert.ok(spec.requirements.every(r=>spec.design.acceptance.some(a=>a.requirementIds.includes(r.id))));
  }
});
test('CLI plan respects delivery boundary and includes real module and AC descriptions',()=>{
  const spec=parseSpec(cli),plan=decompose(spec,{granularity:'fine'});
  assert.equal(spec.design.projectKind,'cli');
  assert.ok(!plan.tasks.some(t=>t.kind==='frontend'||t.kind==='backend'||/初始化.*[客服][户务]端/.test(t.title)));
  assert.ok(plan.tasks.some(t=>t.title.includes('CSV 读取')));
  assert.ok(plan.tasks.some(t=>t.acceptance.includes('AC-05')));
  const impl=plan.tasks.filter(t=>t.kind==='feature');
  assert.ok(impl.every(t=>t.fileScope.length&&t.moduleIds.length));
  assert.ok(schedule(plan.tasks,2).peak<=2);
});
test('unseen library product is not forced into a Web template',()=>{
  const text=cli.replaceAll('CSV 去重命令行工具','CSV 处理库').replace('交付形态：cli','交付形态：library');
  const plan=decompose(parseSpec(text));
  assert.ok(!plan.tasks.some(t=>['frontend','backend'].includes(t.kind)));
});
test('functional lists cannot masquerade as complete design specifications',()=>{
  const text='# 简单预约系统\n## 产品目标\n为学生提供实验室预约。\n## 功能需求\nR01 预约功能：提交预约并返回状态。';
  const spec=parseSpec(text);
  assert.ok(spec.quality.score<80);
  assert.ok(spec.quality.missing.includes('模块目标文件'));
  assert.ok(decompose(spec).generation.mode==='rule');
});
test('candidate validation rejects nonexistent references, omitted coverage and CLI frontend tasks',()=>{
  const spec=parseSpec(cli),valid=candidate(cli);
  for(const mutate of [
    c=>{c.tasks[1].requirementIds=['R99'];},
    c=>{c.tasks[1].moduleIds=['M99'];},
    c=>{c.tasks=c.tasks.filter(t=>!t.moduleIds.includes('M01'));},
    c=>{c.tasks[1].kind='frontend';},
    c=>{c.tasks[1].kind='backend';},
    c=>{c.tasks[1].requirementIds=['R02'];},
    c=>{c.tasks[1].acceptance='';},
  ]){
    const c=structuredClone(valid);mutate(c);assert.throws(()=>planFromCandidate(spec,c),/校验失败/);
  }
});
test('candidate validation rejects cycles, duplicate task IDs and invalid estimates',()=>{
  const spec=parseSpec(cli),original=candidate(cli);
  for(const mutate of [
    c=>{c.tasks[0].deps=[c.tasks.at(-1).id];},
    c=>{c.tasks[1].id=c.tasks[0].id;},
    c=>{c.tasks[1].hours=0;},
  ]){const c=structuredClone(original);mutate(c);assert.throws(()=>planFromCandidate(spec,c),/校验失败/);}
});
test('a valid model proposal retains provenance and produces a dependency-respecting schedule',()=>{
  const spec=parseSpec(cli),plan=planFromCandidate(spec,candidate(cli),{}, {model:'fixture-pm',provider:'protocol-fixture'});
  assert.equal(plan.generation.mode,'model');assert.equal(plan.generation.model,'fixture-pm');
  const slots=new Map(schedule(plan.tasks,2).slots.map(s=>[s.id,s]));
  for(const t of plan.tasks)for(const dep of t.deps)assert.ok(slots.get(t.id).start>=slots.get(dep).end);
});
test('PM service repairs invalid model output once and rejects unrepaired output without fallback',async()=>{
  configureModel({provider:'fixture',baseUrl:'https://fixture.invalid/v1',model:'fixture-pm',apiKey:'fixture-not-a-real-key'});
  const previous=globalThis.fetch;let calls=0;const valid=candidate(cli);
  try{
    globalThis.fetch=async(url,options)=>{
      assert.equal(String(url),'https://fixture.invalid/v1/chat/completions');
      const body=JSON.parse(options.body);
      assert.ok(body.messages[1].content.includes('CSV 读取与字段校验'));
      calls++;const value=calls===1?{tasks:[]}:valid;
      return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(value)}}]}),{status:200});
    };
    const result=await generateModelPlan(cli);
    assert.equal(calls,2);assert.equal(result.plan.generation.attempts,2);assert.equal(result.plan.generation.mode,'model');
    calls=0;globalThis.fetch=async()=>{calls++;return new Response(JSON.stringify({choices:[{message:{content:'{"tasks":[]}'}}]}),{status:200});};
    await assert.rejects(()=>generateModelPlan(cli),error=>error.statusCode===422&&error.issues.length>0);
    assert.equal(calls,2);
  }finally{globalThis.fetch=previous;}
});
test('PM service blocks incomplete inputs before making a model request',async()=>{
  const previous=globalThis.fetch;let called=false;globalThis.fetch=async()=>{called=true;throw Error('should not be called');};
  try{await assert.rejects(()=>generateModelPlan('# 简单工具\n## 产品目标\n本地处理输入并输出。\n## 功能需求\nR01 处理文件：读取文件后返回结果。'),error=>error.statusCode===422);assert.equal(called,false);}
  finally{globalThis.fetch=previous;}
});
test('old built-in products still generate valid but distinct module plans',()=>{
  const a=decompose(parseSpec(SAMPLES.social.text)),b=decompose(parseSpec(SAMPLES.notes.text));
  assert.ok(a.tasks.some(t=>t.title.includes('单人聊天')));
  assert.ok(b.tasks.some(t=>t.title.includes('图文发布')));
  assert.ok(a.spec.quality.score>=80&&b.spec.quality.score>=80);
});

test('cyclic design module dependencies are rejected before planning',()=>{
  assert.throws(()=>parseSpec(cli.replace('- 输出：带原始列顺序的记录迭代器或结构化错误','- 输出：带原始列顺序的记录迭代器或结构化错误\n- 依赖模块：M03')),/模块存在循环依赖/);
});
test('provider failures do not silently produce rule plans',async()=>{
  const previous=globalThis.fetch;let calls=0;
  configureModel({apiKey:'fixture-only-key'});
  globalThis.fetch=async()=>{calls++;throw Error('provider unavailable');};
  try{await assert.rejects(()=>generateModelPlan(cli),/provider unavailable/);assert.equal(calls,1);}
  finally{globalThis.fetch=previous;}
});
