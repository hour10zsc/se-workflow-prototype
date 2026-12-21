import { parseSpec, planFromCandidate, schedule } from '../dist/engine.mjs';
import { MODEL_CATALOG, catalogEntry } from '../dist/model-catalog.mjs';
import { readFileSync, writeFileSync, renameSync, mkdirSync, chmodSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
export const sanitizeApiKey = value => String(value || '').replace(/[\s\u200B-\u200D\uFEFF]/g, '');
export const AGENT_IDS = ['BIZ', 'ARCH', 'DEV', 'UX', 'QA', 'MOD'];
const AGENT_DEFAULTS = {
  BIZ:  { enabled:true, model:'' },
  ARCH: { enabled:true, model:'' },
  DEV:  { enabled:true, model:'' },
  UX:   { enabled:true, model:'' },
  QA:   { enabled:true, model:'' },
  MOD:  { enabled:true, model:'' },
};
export const MAX_DISCUSSION_ROUNDS = 5;
const providerId=value=>{const id=String(value||'').trim();if(!/^[a-zA-Z0-9_-]{1,60}$/.test(id))throw new Error('无效的模型服务商');return id;};
const environmentProvider = providerId(process.env.MODEL_PROVIDER || 'deepseek');
const makeProfile=(provider)=>{
  const entry=catalogEntry(provider),isDefault=provider===environmentProvider;
  const baseUrl=(isDefault?process.env.MODEL_BASE_URL:'')||(entry.baseEnv&&process.env[entry.baseEnv])||entry.baseUrl||'';
  const key=sanitizeApiKey((isDefault?process.env.MODEL_API_KEY:'')||entry.env.map(name=>process.env[name]).find(Boolean)||'');
  return {provider,baseUrl:baseUrl?normalizeBaseUrl(baseUrl):'',model:(isDefault?process.env.MODEL_NAME:'')||entry.models[0]||'',apiKey:key,source:key?'environment':'unconfigured'};
};
let profiles = new Map([...new Set([...Object.keys(MODEL_CATALOG),environmentProvider])].map(id=>[id,makeProfile(id)]));
let configFile='',secretsFile='',savedAt='',persistenceError='';
const runtimeModel = {
  provider: environmentProvider,
  agentConfig: {
    maxRounds: MAX_DISCUSSION_ROUNDS,
    agents: Object.fromEntries(AGENT_IDS.map(id => [id, { ...AGENT_DEFAULTS[id] }])),
  },
};

function normalizeAgentConfig(input = {}, base = runtimeModel.agentConfig) {
  const source = input.agentConfig || input;
  const agents = {};
  for (const id of AGENT_IDS) {
    const previous = base?.agents?.[id] || AGENT_DEFAULTS[id];
    const next = source?.agents?.[id] || {};
    agents[id] = {
      enabled: id === 'MOD' ? true : (next.enabled === undefined ? previous.enabled !== false : Boolean(next.enabled)),
      model: String(next.model ?? previous.model ?? '').trim(),
      provider: next.provider === '' ? '' : next.provider == null ? previous.provider||'' : providerId(next.provider),
    };
  }
  return {
    maxRounds: MAX_DISCUSSION_ROUNDS,
    agents,
  };
}

export function getAgentConfig() {
  return JSON.parse(JSON.stringify(runtimeModel.agentConfig));
}

const profileStatus=p=>({provider:p.provider,baseUrl:p.baseUrl,model:p.model,configured:Boolean(p.apiKey&&p.baseUrl&&p.model),source:p.source,keyHint:p.apiKey?(p.apiKey.length<9?`**** · ${p.apiKey.length} 位`:`${p.apiKey.slice(0,3)}****${p.apiKey.slice(-4)} · ${p.apiKey.length} 位`):''});
function selectedConnection(options={}){
  const provider=options.provider||runtimeModel.provider,p=profiles.get(provider);
  return p?{...p,model:String(options.model||p.model||'').trim()}:null;
}
export function getRoleModelOptions(role){const entry=runtimeModel.agentConfig.agents[role]||{};return {provider:entry.provider||runtimeModel.provider,model:entry.model||''};}
export function assertRoleModels(roles){
  const missing=roles.filter(role=>{const p=selectedConnection(getRoleModelOptions(role));return !p?.apiKey||!p.baseUrl||!p.model;});
  if(missing.length){const error=new Error(`以下 Agent 尚未完成模型连接配置：${missing.join('、')}。请补充对应服务商地址、模型和 API Key。`);error.statusCode=409;throw error;}
}

export function modelStatus() {
  const p=profiles.get(runtimeModel.provider)||makeProfile(runtimeModel.provider);
  const roles=Object.fromEntries(AGENT_IDS.map(role=>{const connection=selectedConnection(getRoleModelOptions(role));return [role,{provider:connection?.provider||getRoleModelOptions(role).provider,model:connection?.model||'',configured:Boolean(connection?.apiKey&&connection.baseUrl&&connection.model)}];}));
  return {
    ...profileStatus(p),
    profiles:[...profiles.values()].map(profileStatus),
    roles,
    agenticConfigured:roles.DEV.configured&&roles.QA.configured,
    savedAt,
    persisted:Boolean(savedAt),
    persistenceError,
    agentConfig: getAgentConfig(),
  };
}

export function normalizeBaseUrl(value) {
  const url = new URL(String(value || '').trim());
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('API Base URL 必须使用 http 或 https');
  if(url.username||url.password||url.search||url.hash)throw new Error('API Base URL 不应包含凭据、查询参数或片段');
  return url.toString().replace(/\/$/, '').replace(/\/chat\/completions$/,'');
}

function updateProfile(previous,input={}){
  const baseUrl=input.baseUrl===undefined?previous.baseUrl:String(input.baseUrl).trim()?normalizeBaseUrl(input.baseUrl):'';
  const freshKey=sanitizeApiKey(input.apiKey),sameEndpoint=previous.baseUrl===baseUrl;
  const apiKey=input.clearKey?'':freshKey||(sameEndpoint?previous.apiKey:'');
  return {...previous,baseUrl,model:String(input.model??previous.model??'').trim(),apiKey,source:apiKey?(freshKey?'runtime':previous.source):'unconfigured'};
}
function storedSettings(nextProfiles,provider,agentConfig,at){
  return {version:1,defaultProvider:provider,savedAt:at,profiles:[...nextProfiles.values()].map(({provider,baseUrl,model})=>({provider,baseUrl,model})),agentConfig};
}
function persistSettings(nextProfiles,provider,agentConfig,at){
  if(!configFile)return;
  const temp=`${configFile}.${randomUUID()}.tmp`;
  mkdirSync(path.dirname(configFile),{recursive:true});
  writeFileSync(temp,JSON.stringify(storedSettings(nextProfiles,provider,agentConfig,at),null,2),{encoding:'utf8',flag:'wx'});
  renameSync(temp,configFile);
}
// 界面填写的 API Key 只保存在本机数据目录下的独立密钥文件（.orchestrator 已被 gitignore，
// 不进入案例、运行证据、导出或 ZIP）。它不会写入 model-config.json，也不会出现在日志与状态中。
function persistSecrets(nextProfiles,at){
  if(!configFile||!secretsFile)return;
  const keys={};
  for(const [id,profile] of nextProfiles){
    if(profile.apiKey&&profile.source==='runtime')keys[id]=profile.apiKey;
  }
  const temp=`${secretsFile}.${randomUUID()}.tmp`;
  mkdirSync(path.dirname(secretsFile),{recursive:true});
  writeFileSync(temp,JSON.stringify({version:1,savedAt:at,keys},null,2),{encoding:'utf8',flag:'wx',mode:0o600});
  renameSync(temp,secretsFile);
  try{chmodSync(secretsFile,0o600);}catch{/* Windows 使用目录 ACL；POSIX 上已尽量收紧为仅本人可读写。 */}
}
export function initializeModelConfig(dataDir){
  configFile=path.join(dataDir,'model-config.json');
  secretsFile=path.join(dataDir,'model-secrets.json');
  let storedSecrets={};
  try{
    const parsedSecrets=JSON.parse(readFileSync(secretsFile,'utf8'));
    if(parsedSecrets?.version===1&&parsedSecrets.keys&&typeof parsedSecrets.keys==='object')storedSecrets=parsedSecrets.keys;
    else persistenceError='本地模型密钥文件格式无效，请重新填写 API Key。';
  }catch(error){if(error.code!=='ENOENT')persistenceError='本地模型密钥文件读取失败，请重新填写 API Key。';}
  try{
    const stored=JSON.parse(readFileSync(configFile,'utf8'));
    if(stored.version!==1||!Array.isArray(stored.profiles))throw new Error('invalid settings');
    const next=new Map(profiles);
    for(const item of stored.profiles){
      const id=providerId(item.provider),restoredKey=typeof storedSecrets[id]==='string'?sanitizeApiKey(storedSecrets[id]):'';
      next.set(id,updateProfile(next.get(id)||makeProfile(id),{baseUrl:item.baseUrl,model:item.model,...(restoredKey?{apiKey:restoredKey}:{})}));
    }
    const provider=providerId(stored.defaultProvider);if(!next.has(provider))throw new Error('invalid default provider');
    const agents=normalizeAgentConfig(stored.agentConfig||{});
    profiles=next;runtimeModel.provider=provider;runtimeModel.agentConfig=agents;savedAt=String(stored.savedAt||'');
  }catch(error){if(error.code!=='ENOENT')persistenceError='本地模型配置读取失败，当前使用环境变量和默认设置。';}
}

export function configureModel(input={}) {
  const nextProfiles=new Map(profiles);
  const provider=providerId(input.defaultProvider||input.provider||runtimeModel.provider);
  const edits=Array.isArray(input.profiles)?input.profiles:[];
  for(const item of edits){const id=providerId(item.provider);nextProfiles.set(id,updateProfile(nextProfiles.get(id)||makeProfile(id),item));}
  if(input.baseUrl!==undefined||input.model!==undefined||input.apiKey!==undefined||input.clearKey){
    nextProfiles.set(provider,updateProfile(nextProfiles.get(provider)||makeProfile(provider),input));
  }
  if(!nextProfiles.has(provider))nextProfiles.set(provider,makeProfile(provider));
  const agentConfig=input.agentConfig||input.agents||input.maxRounds!==undefined?normalizeAgentConfig(input,runtimeModel.agentConfig):getAgentConfig();
  for(const item of Object.values(agentConfig.agents))if(item.provider&&!nextProfiles.has(item.provider))throw new Error(`不存在的 Agent 服务商：${item.provider}`);
  const at=new Date().toISOString();
  persistSettings(nextProfiles,provider,agentConfig,at);
  persistSecrets(nextProfiles,at);
  profiles=nextProfiles;runtimeModel.provider=provider;runtimeModel.agentConfig=agentConfig;
  if(configFile)savedAt=at;persistenceError='';
  return modelStatus();
}
async function chat(messages, maxTokens = 700, options = {}) {
  const connection=selectedConnection(options);
  if (!connection?.apiKey||!connection.baseUrl||!connection.model) { const error=new Error(`模型连接未完整配置（${options.provider||runtimeModel.provider}），请填写服务地址、模型和 API Key`); error.statusCode=409; throw error; }
  const endpoint = `${connection.baseUrl.replace(/\/$/, '')}/chat/completions`;
  const nativeDeepSeek = connection.provider === 'deepseek' && new URL(connection.baseUrl).hostname === 'api.deepseek.com';
  const body = { model:connection.model, messages, temperature:Number.isFinite(options.temperature)?options.temperature:0.1, max_tokens:maxTokens };
  if (options.structured && nativeDeepSeek) {
    body.response_format = { type:'json_object' };
    if (['deepseek-flash','deepseek-v4-pro'].includes(connection.model)) body.thinking = { type:'disabled' };
  }
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type':'application/json', Authorization:`Bearer ${connection.apiKey}` },
    body: JSON.stringify(body),
    redirect:'error',
    signal: options.signal ? AbortSignal.any([options.signal,AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000),
  });
  const text = await response.text();
  if (!response.ok) {
    let apiMessage = '';
    try { apiMessage = String(JSON.parse(text)?.error?.message || ''); } catch {}
    const friendly = response.status === 401
      ? `${connection.provider} API Key 无效或已失效（HTTP 401），请确认对应服务商的密钥。`
      : response.status === 402
        ? `${connection.provider} 账户余额不足（HTTP 402），请检查账户额度。`
        : `模型接口返回 HTTP ${response.status}${apiMessage ? '：' + apiMessage : ''}`;
    const error = new Error(friendly);
    error.statusCode = response.status;
    throw error;
  }
  let data;
  try { data = JSON.parse(text); } catch { throw modelOutputError('模型接口响应不是有效 JSON，请检查 API Base URL 和接口兼容性',false); }
  const choice=data.choices?.[0];
  return {content:choice?.message?.content ?? choice?.text ?? '',finishReason:choice?.finish_reason,hasReasoning:Boolean(choice?.message?.reasoning_content)};
}

export async function testModel(options={}) {
  const {data}=await chatJson([
    { role:'system', content:'连接测试：只返回严格 JSON 对象，例如 {"ok":true}。' },
    { role:'user', content:'请返回 {"ok":true}，不要其他文字。' },
  ], 1024, {...options,retries:0});
  if (data.ok!==true) throw modelOutputError('模型已返回 JSON，但连接测试字段不符合预期',false);
  return { ok:true, reply:'连接成功，JSON 格式验证通过', status:modelStatus() };
}

function modelOutputError(message, retryable=true) {
  const error=new Error(message); error.statusCode=502; error.retryableOutput=retryable; return error;
}
function extractJson(text) {
  const cleaned = String(text || '').trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1').trim();
  let parsed;
  try { parsed=JSON.parse(cleaned); }
  catch {
    const start=cleaned.indexOf('{'),end=cleaned.lastIndexOf('}');
    if (start<0 || end<start || cleaned.startsWith('[')) throw modelOutputError('模型没有返回完整 JSON 对象');
    try { parsed=JSON.parse(cleaned.slice(start,end+1)); }
    catch { throw modelOutputError('模型返回的 JSON 格式不合法或不完整'); }
  }
  if (!parsed || typeof parsed!=='object' || Array.isArray(parsed)) throw modelOutputError('模型返回的 JSON 顶层不是对象');
  return parsed;
}

export async function chatJson(messages, maxTokens = 1400, options = {}) {
  const attempts=options.retries===0?1:2;
  let lastError;
  for(let attempt=0;attempt<attempts;attempt++) {
    const budget=attempt?Math.max(maxTokens,Math.min(maxTokens*2,16000)):maxTokens;
    const requestMessages=attempt?[...messages,{role:'user',content:'上次返回的 JSON 不完整或不可解析。请保留原任务和字段要求，只返回一个完整、合法的 JSON 对象，不要 Markdown 或额外文字。'}]:messages;
    try {
      const result=await chat(requestMessages,budget,{...options,structured:true});
      if (result.finishReason==='length') throw modelOutputError(`模型输出达到 Token 上限（${budget}），JSON 可能被截断`);
      if (result.finishReason==='content_filter') throw modelOutputError('模型输出因内容过滤而中止',false);
      if (!String(result.content).trim()) throw modelOutputError(result.hasReasoning?'模型仅返回推理内容，未返回 JSON 正文':'模型返回空白正文，未生成 JSON');
      return {data:extractJson(result.content),raw:String(result.content)};
    } catch(error) {
      if (!error.retryableOutput || options.signal?.aborted) throw error;
      lastError=error;
    }
  }
  if (attempts>1) lastError.message+= '（已自动重试一次）';
  throw lastError;
}

export async function reviewSpec(specText) {
  const {data,raw:content} = await chatJson([
    { role:'system', content:'你是软件需求评审专家。只返回严格 JSON，不要 Markdown。字段必须是 readiness(number 0-100), missing(string[]), risks(string[]), recommendations(string[]), questions(string[])。' },
    { role:'user', content:`请审查以下设计规格，重点检查角色、业务规则、数据对象、接口、非功能约束和验收标准是否存在缺口：\n\n${String(specText).slice(0,50000)}` },
  ], 2400);
  const strings = value => Array.isArray(value) ? value.map(item => String(item)).slice(0,20) : [];
  const readiness = Math.max(0, Math.min(100, Number(data.readiness) || 0));
  return {
    readiness,
    missing: strings(data.missing),
    risks: strings(data.risks),
    recommendations: strings(data.recommendations),
    questions: strings(data.questions),
    raw: String(content).slice(0,10000),
    status: modelStatus(),
  };
}

export async function generateModelPlan(specText, config = {}) {
  const spec = parseSpec(specText);
  if(spec.quality.score<80){
    const error=new Error('设计规格尚未达到生成门槛：'+spec.quality.missing.join('、'));
    error.statusCode=422;error.issues=spec.quality.missing;throw error;
  }
  if(!modelStatus().configured){const error=new Error('未配置 PM 模型，请先设置模型 API；也可明确选择规则演示模式');error.statusCode=409;throw error;}
  const state=modelStatus();
  const messages=[
    {role:'system',content:'你是通用软件开发 PM。依据本次设计提出任务，不增加未要求的前端、服务或数据库。仅返回 JSON 对象 {"tasks":[任务]}。每项任务必须含 id(T+数字)、title、description(写清具体动作)、kind(design/backend/frontend/feature/qa/review/release)、deps(任务编号数组)、hours(正数)、requirementIds(输入中的 R 编号数组)、moduleIds(输入中的 M 编号数组)、deliverable、acceptance(可验证标准字符串或数组)、rationale。每个需求和模块必须由 feature/backend/frontend 实现任务覆盖；QA、设计和交付任务不能代替实现。任务之间是 DAG。CLI 没有 frontend 任务。不要计算时间排程，由程序校验与调度。'},
    {role:'user',content:JSON.stringify({design:spec.original,projectKind:spec.design.projectKind,modules:spec.design.modules,requirements:spec.requirements.map(r=>({id:r.id,title:r.title,dependencies:r.dependencies})),config})}
  ];
  let raw='',candidate=null,issues=[];
  for(let attempt=1;attempt<=2;attempt++){
    raw='';
    try{
      const result=await chatJson(messages,attempt===1?6000:12000,{retries:0});
      raw=result.raw;candidate=result.data;
      const plan=planFromCandidate(spec,candidate,config,{provider:state.provider,model:state.model,attempts:attempt,generatedAt:new Date().toISOString()});
      return {plan,planning:schedule(plan.tasks,plan.config.concurrency)};
    }catch(error){
      if(!error.retryableOutput&&!error.issues)throw error;
      issues=error.issues||[error.message];
      if(attempt===2){const failed=new Error('PM 输出未通过校验：'+issues.join('；'));failed.statusCode=422;failed.issues=issues;failed.candidate=candidate;throw failed;}
      if(raw)messages.push({role:'assistant',content:raw});
      messages.push({role:'user',content:'程序校验失败：'+JSON.stringify(issues)+'。保持原设计边界，只返回修正后的完整任务 JSON。'});
    }
  }
}
