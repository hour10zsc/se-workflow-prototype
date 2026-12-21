import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeApiKey, configureModel, modelStatus, initializeModelConfig, getRoleModelOptions, chatJson, assertRoleModels, testModel } from '../server/model.mjs';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('DeepSeek API key sanitizer preserves the sk- prefix and removes hidden whitespace', () => {
  const input = '  sk-abc123DEF456\u200B\n';
  assert.equal(sanitizeApiKey(input), 'sk-abc123DEF456');
});

test('configured model status keeps a safe key fingerprint with sk- prefix', () => {
  configureModel({ provider:'deepseek', baseUrl:'https://api.deepseek.com', model:'deepseek-chat', apiKey:' sk-abc123DEF456 ' });
  const status = modelStatus();
  assert.equal(status.configured, true);
  assert.match(status.keyHint, /^sk-\*\*\*\*F456 · 15 位$/);
});
test('agent configuration supports per-role enable flags, model overrides and round limit', () => {
  const status = configureModel({
    provider:'deepseek', baseUrl:'https://api.deepseek.com', model:'deepseek-chat',
    agentConfig:{maxRounds:4,agents:{BIZ:{enabled:true,model:'deepseek-chat'},ARCH:{enabled:false,model:'deepseek-reasoner'},QA:{enabled:true,model:''},MOD:{enabled:false,model:'deepseek-chat'}}},
  });
  assert.equal(status.agentConfig.maxRounds,5);
  assert.equal(status.agentConfig.agents.BIZ.model,'deepseek-chat');
  assert.equal(status.agentConfig.agents.ARCH.enabled,false);
  assert.equal(status.agentConfig.agents.QA.enabled,true);
  assert.equal(status.agentConfig.agents.MOD.enabled,true);
});

test('native DeepSeek structured output disables default thinking and repairs a truncated result once', async () => {
  configureModel({provider:'deepseek',baseUrl:'https://api.deepseek.com',model:'deepseek-flash',apiKey:'fixture-not-a-real-key'});
  const original=globalThis.fetch,calls=[];
  try {
    globalThis.fetch=async (_url,options)=>{
      calls.push(JSON.parse(options.body));
      return new Response(JSON.stringify({choices:[calls.length===1?{finish_reason:'length',message:{content:'',reasoning_content:'private fixture'}}:{finish_reason:'stop',message:{content:'{"ok":true}'}}]}));
    };
    const result=await chatJson([{role:'user',content:'Return JSON {"ok":true}'}],1200);
    assert.deepEqual(result.data,{ok:true}); assert.equal(result.raw,'{"ok":true}');
    assert.equal(calls.length,2); assert.deepEqual(calls[0].response_format,{type:'json_object'});
    assert.deepEqual(calls[0].thinking,{type:'disabled'}); assert.equal(calls[1].max_tokens,2400);
    assert.ok(!JSON.stringify(calls[1]).includes('private fixture'));
    calls.length=0;
    globalThis.fetch=async (_url,options)=>{calls.push(options);return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'   '}}]}));};
    await assert.rejects(chatJson([{role:'user',content:'JSON'}],100),e=>e.statusCode===502&&/空白正文.*重试一次/.test(e.message));assert.equal(calls.length,2);
    calls.length=0;globalThis.fetch=async()=>{calls.push(1);return new Response('{"error":{"message":"bad key"}}',{status:401});};
    await assert.rejects(chatJson([{role:'user',content:'JSON'}],100),e=>e.statusCode===401);assert.equal(calls.length,1);
    globalThis.fetch=async()=>new Response(JSON.stringify({choices:[{message:{content:'```json\n{"ok":true}\n```'}}]}));
    assert.equal((await testModel()).ok,true);
    globalThis.fetch=async()=>new Response(JSON.stringify({choices:[{message:{content:'[{"ok":true}]'}}]}));
    await assert.rejects(chatJson([{role:'user',content:'JSON'}],100,{retries:0}),/顶层不是对象/);
  } finally {globalThis.fetch=original;}
});

test('multi-provider configuration persists roles and routes credentials only to their own endpoint', async t => {
  const dir=mkdtempSync(path.join(tmpdir(),'orch-model-settings-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  initializeModelConfig(dir);
  const status=configureModel({
    defaultProvider:'fixture-a',
    profiles:[
      {provider:'fixture-a',baseUrl:'https://a.fixture.invalid/v1',model:'default-a',apiKey:'fixture-key-a'},
      {provider:'fixture-b',baseUrl:'https://b.fixture.invalid/v1',model:'default-b',apiKey:'fixture-key-b'},
    ],
    agentConfig:{maxRounds:2,agents:{DEV:{provider:'fixture-a',model:'coding-a'},QA:{provider:'fixture-b',model:'review-b'}}}
  });
  assert.equal(status.persisted,true);
  assert.equal(status.roles.DEV.model,'coding-a');
  assert.equal(status.roles.QA.provider,'fixture-b');
  assert.equal(status.agenticConfigured,true);
  assert.doesNotThrow(()=>assertRoleModels(['DEV','QA']));
  const serialized=readFileSync(path.join(dir,'model-config.json'),'utf8');
  assert.ok(!serialized.includes('fixture-key-'));
  assert.ok(!serialized.includes('apiKey'));
  assert.ok(!serialized.includes('keyHint'));
  const fetchBefore=globalThis.fetch,calls=[];
  try{
    globalThis.fetch=async (url,options)=>{
      calls.push({url,auth:options.headers.Authorization,model:JSON.parse(options.body).model,redirect:options.redirect});
      return new Response(JSON.stringify({choices:[{message:{content:'{"ok":true}'}}]}));
    };
    for(const role of ['DEV','QA'])assert.equal((await chatJson([{role:'user',content:'fixture'}],100,getRoleModelOptions(role))).data.ok,true);
    assert.deepEqual(calls,[
      {url:'https://a.fixture.invalid/v1/chat/completions',auth:'Bearer fixture-key-a',model:'coding-a',redirect:'error'},
      {url:'https://b.fixture.invalid/v1/chat/completions',auth:'Bearer fixture-key-b',model:'review-b',redirect:'error'},
    ]);
    const restarted=await import('../server/model.mjs?restarted='+Date.now());
    restarted.initializeModelConfig(dir);
    assert.equal(restarted.modelStatus().persisted,true);
    assert.equal(restarted.modelStatus().roles.QA.model,'review-b');
    assert.equal(restarted.modelStatus().roles.QA.configured,true,'重启后应从本机独立密钥文件恢复已保存的 API Key');
    assert.equal(restarted.modelStatus().roles.DEV.configured,true);
    assert.equal(restarted.modelStatus().keyHint.includes('fixture-key'),false,'状态只能暴露脱敏指纹');
    assert.ok(!readFileSync(path.join(dir,'model-config.json'),'utf8').includes('fixture-key-'),'普通配置文件不得包含密钥');
    const secretFile=JSON.parse(readFileSync(path.join(dir,'model-secrets.json'),'utf8'));
    assert.equal(secretFile.keys['fixture-a'],'fixture-key-a');
    assert.equal(secretFile.keys['fixture-b'],'fixture-key-b');
    assert.equal((await restarted.chatJson([{role:'user',content:'fixture'}],100,restarted.getRoleModelOptions('QA'))).data.ok,true);
    assert.equal(calls.at(-1).auth,'Bearer fixture-key-b');
    configureModel({profiles:[{provider:'fixture-b',baseUrl:'https://new.fixture.invalid/v1'}]});
    assert.equal(modelStatus().roles.QA.configured,false);
    assert.throws(()=>assertRoleModels(['QA']),/QA/);
    assert.equal(JSON.parse(readFileSync(path.join(dir,'model-secrets.json'),'utf8')).keys['fixture-b'],undefined,'更改接口地址后应清除旧端点的密钥');
    const afterEndpointChange=await import('../server/model.mjs?restarted-after-change='+Date.now());
    afterEndpointChange.initializeModelConfig(dir);
    assert.equal(afterEndpointChange.modelStatus().roles.QA.configured,false);
    await assert.rejects(chatJson([{role:'user',content:'fixture'}],100,getRoleModelOptions('QA')),/未完整配置/);
    assert.equal(calls.length,3);
  }finally{globalThis.fetch=fetchBefore;}
});
