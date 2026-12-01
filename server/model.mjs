import { parseSpec, planFromCandidate, schedule } from '../dist/engine.mjs';
const runtimeModel = {
  provider: process.env.MODEL_PROVIDER || 'deepseek',
  baseUrl: process.env.MODEL_BASE_URL || 'https://api.deepseek.com',
  model: process.env.MODEL_NAME || 'deepseek-chat',
  apiKey: process.env.DEEPSEEK_API_KEY || process.env.MODEL_API_KEY || '',
  source: 'environment',
};

export function modelStatus() {
  return {
    configured: Boolean(runtimeModel.apiKey),
    source: runtimeModel.source,
    provider: runtimeModel.provider,
    baseUrl: runtimeModel.baseUrl,
    model: runtimeModel.model,
  };
}

export function normalizeBaseUrl(value) {
  const url = new URL(String(value || '').trim());
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('API Base URL 必须使用 http 或 https');
  if (url.username || url.password || url.search || url.hash) throw new Error('API 地址请只填写基础路径，密钥请单独填写');
  url.pathname = url.pathname.replace(/\/chat\/completions\/?$/, '').replace(/\/+$/, '');
  return url.toString().replace(/\/$/, '');
}

export function configureModel(input) {
  const next = {
    ...runtimeModel,
    provider: String(input.provider || runtimeModel.provider).trim(),
    baseUrl: normalizeBaseUrl(input.baseUrl ?? runtimeModel.baseUrl),
    model: String(input.model ?? runtimeModel.model).trim(),
  };
  if (!next.model) throw new Error('模型 ID 不能为空');
  if (String(input.apiKey || '').trim()) {
    next.apiKey = String(input.apiKey).trim();
    next.source = 'runtime';
  }
  Object.assign(runtimeModel, next);
  return modelStatus();
}

async function chat(messages, maxTokens = 700, config = { ...runtimeModel }) {
  if (!config.apiKey) throw new Error('未配置 API Key');
  const endpoint = `${normalizeBaseUrl(config.baseUrl)}/chat/completions`;
  let response;
  try { response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type':'application/json', Authorization:`Bearer ${config.apiKey}` },
    body: JSON.stringify({ model:config.model, messages, temperature:0.1, max_tokens:maxTokens }),
    signal: AbortSignal.timeout(60000),
  }); } catch (error) {
    throw new Error(error.name === 'TimeoutError' ? '模型请求超过 60 秒，请稍后重试' : '无法连接模型服务，请检查 API 地址和网络连接');
  }
  const text = await response.text();
  if (!response.ok) {
    const hints = {401:'API Key 无效或已过期',403:'当前密钥没有此模型的访问权限',404:'API 地址或模型 ID 不存在',429:'请求频率或账户额度受限'};
    throw new Error(`模型接口 HTTP ${response.status}：${hints[response.status] || '服务暂时不可用，请稍后重试'}`);
  }
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('模型接口返回了非 JSON 内容，请检查 API Base URL'); }
  const content = data.choices?.[0]?.message?.content || data.choices?.[0]?.text;
  if (typeof content !== 'string' || !content.trim()) throw new Error('模型未返回有效正文，请检查模型是否支持 Chat Completions');
  if (data.choices?.[0]?.finish_reason === 'length') throw new Error('模型输出达到长度上限，请精简规格或减少任务粒度后重试');
  return content;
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
  const modelConfig = { ...runtimeModel };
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
    raw=await chat(messages,6000,modelConfig);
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
