import { parseSpec, planFromCandidate, schedule } from '../dist/engine.mjs';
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
const clampRounds = value => Math.max(1, Math.min(5, Number(value) || 3));
const runtimeModel = {
  provider: process.env.MODEL_PROVIDER || 'deepseek',
  baseUrl: process.env.MODEL_BASE_URL || 'https://api.deepseek.com',
  model: process.env.MODEL_NAME || 'deepseek-chat',
  apiKey: sanitizeApiKey(process.env.DEEPSEEK_API_KEY || process.env.MODEL_API_KEY || ''),
  source: 'environment',
  agentConfig: {
    maxRounds: clampRounds(process.env.AGENT_MAX_ROUNDS || 3),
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
    };
  }
  return {
    maxRounds: clampRounds(source.maxRounds ?? base?.maxRounds ?? 3),
    agents,
  };
}

export function getAgentConfig() {
  return JSON.parse(JSON.stringify(runtimeModel.agentConfig));
}

export function modelStatus() {
  const key = runtimeModel.apiKey || '';
  return {
    configured: Boolean(key),
    source: runtimeModel.source,
    provider: runtimeModel.provider,
    baseUrl: runtimeModel.baseUrl,
    model: runtimeModel.model,
    keyHint: key ? `${key.slice(0, 3)}****${key.slice(-4)} · ${key.length} 位` : '',
    agentConfig: getAgentConfig(),
  };
}

export function normalizeBaseUrl(value) {
  const url = new URL(String(value || '').trim());
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('API Base URL 必须使用 http 或 https');
  return url.toString().replace(/\/$/, '');
}

export function configureModel(input) {
  runtimeModel.provider = String(input.provider || runtimeModel.provider).trim();
  runtimeModel.baseUrl = normalizeBaseUrl(input.baseUrl || runtimeModel.baseUrl);
  runtimeModel.model = String(input.model || runtimeModel.model).trim();
  if (input.apiKey && sanitizeApiKey(input.apiKey)) runtimeModel.apiKey = sanitizeApiKey(input.apiKey);
  if (input.agentConfig || input.agents || input.maxRounds !== undefined) {
    runtimeModel.agentConfig = normalizeAgentConfig(input, runtimeModel.agentConfig);
  }
  runtimeModel.source = input.apiKey ? 'runtime' : runtimeModel.source;
  return modelStatus();
}
async function chat(messages, maxTokens = 700, options = {}) {
  if (!runtimeModel.apiKey) { const error=new Error('未配置 API Key，请点击“多Agent配置”填写后再运行 Agent'); error.statusCode=409; throw error; }
  const endpoint = `${runtimeModel.baseUrl.replace(/\/$/, '')}/chat/completions`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type':'application/json', Authorization:`Bearer ${runtimeModel.apiKey}` },
    body: JSON.stringify({ model:String(options.model||runtimeModel.model).trim(), messages, temperature:Number.isFinite(options.temperature)?options.temperature:0.1, max_tokens:maxTokens }),
    signal: AbortSignal.timeout(60000),
  });
  const text = await response.text();
  if (!response.ok) {
    let apiMessage = '';
    try { apiMessage = String(JSON.parse(text)?.error?.message || ''); } catch {}
    const friendly = response.status === 401
      ? 'DeepSeek API Key 无效或已失效（HTTP 401）。请确认使用的是 DeepSeek 官方 Key，并重新复制或生成 Key。'
      : response.status === 402
        ? 'DeepSeek 账户余额不足（HTTP 402），请充值后重试。'
        : `模型接口返回 HTTP ${response.status}${apiMessage ? '：' + apiMessage : ''}`;
    const error = new Error(friendly);
    error.statusCode = response.status;
    throw error;
  }
  const data = JSON.parse(text);
  return data.choices?.[0]?.message?.content || data.choices?.[0]?.text || '';
}

export async function testModel() {
  const reply = await chat([
    { role:'system', content:'You are a connection test. Reply briefly.' },
    { role:'user', content:'只回复：连接成功' },
  ], 32);
  return { ok:true, reply:String(reply).slice(0,500), status:modelStatus() };
}

function extractJson(text) {
  const cleaned = String(text || '').replace(/```json/gi, '```').replace(/```/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('模型没有返回 JSON 对象');
  return JSON.parse(cleaned.slice(start, end + 1));
}

export async function chatJson(messages, maxTokens = 1400, options = {}) {
  const content = await chat(messages, maxTokens, options);
  return { data: extractJson(content), raw: String(content) };
}

export async function reviewSpec(specText) {
  const content = await chat([
    { role:'system', content:'你是软件需求评审专家。只返回严格 JSON，不要 Markdown。字段必须是 readiness(number 0-100), missing(string[]), risks(string[]), recommendations(string[]), questions(string[])。' },
    { role:'user', content:`请审查以下设计规格，重点检查角色、业务规则、数据对象、接口、非功能约束和验收标准是否存在缺口：\n\n${String(specText).slice(0,50000)}` },
  ], 1200);
  const data = extractJson(content);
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
  if(!runtimeModel.apiKey){const error=new Error('未配置 PM 模型，请先设置模型 API；也可明确选择规则演示模式');error.statusCode=409;throw error;}
  const state=modelStatus();
  const messages=[
    {role:'system',content:'你是通用软件开发 PM。依据本次设计提出任务，不增加未要求的前端、服务或数据库。仅返回 JSON 对象 {"tasks":[任务]}。每项任务必须含 id(T+数字)、title、description(写清具体动作)、kind(design/backend/frontend/feature/qa/review/release)、deps(任务编号数组)、hours(正数)、requirementIds(输入中的 R 编号数组)、moduleIds(输入中的 M 编号数组)、deliverable、acceptance(可验证标准字符串或数组)、rationale。每个需求和模块必须由 feature/backend/frontend 实现任务覆盖；QA、设计和交付任务不能代替实现。任务之间是 DAG。CLI 没有 frontend 任务。不要计算时间排程，由程序校验与调度。'},
    {role:'user',content:JSON.stringify({design:spec.original,projectKind:spec.design.projectKind,modules:spec.design.modules,requirements:spec.requirements.map(r=>({id:r.id,title:r.title,dependencies:r.dependencies})),config})}
  ];
  let raw='',candidate=null,issues=[];
  for(let attempt=1;attempt<=2;attempt++){
    raw=await chat(messages,6000);
    try{
      candidate=extractJson(raw);
      const plan=planFromCandidate(spec,candidate,config,{provider:state.provider,model:state.model,attempts:attempt,generatedAt:new Date().toISOString()});
      return {plan,planning:schedule(plan.tasks,plan.config.concurrency)};
    }catch(error){
      issues=error.issues||[error.message];
      if(attempt===2){const failed=new Error('PM 输出未通过校验：'+issues.join('；'));failed.statusCode=422;failed.issues=issues;failed.candidate=candidate;throw failed;}
      messages.push({role:'assistant',content:raw},{role:'user',content:'程序校验失败：'+JSON.stringify(issues)+'。保持原设计边界，只返回修正后的完整任务 JSON。'});
    }
  }
}
