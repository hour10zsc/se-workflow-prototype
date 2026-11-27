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
  return url.toString().replace(/\/$/, '');
}

export function configureModel(input) {
  runtimeModel.provider = String(input.provider || runtimeModel.provider).trim();
  runtimeModel.baseUrl = normalizeBaseUrl(input.baseUrl || runtimeModel.baseUrl);
  runtimeModel.model = String(input.model || runtimeModel.model).trim();
  if (input.apiKey && String(input.apiKey).trim()) runtimeModel.apiKey = String(input.apiKey).trim();
  runtimeModel.source = input.apiKey ? 'runtime' : runtimeModel.source;
  return modelStatus();
}

async function chat(messages, maxTokens = 700) {
  if (!runtimeModel.apiKey) throw new Error('未配置 API Key');
  const endpoint = `${runtimeModel.baseUrl.replace(/\/$/, '')}/chat/completions`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type':'application/json', Authorization:`Bearer ${runtimeModel.apiKey}` },
    body: JSON.stringify({ model:runtimeModel.model, messages, temperature:0.1, max_tokens:maxTokens }),
    signal: AbortSignal.timeout(60000),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`模型接口返回 HTTP ${response.status}: ${text.slice(0,500)}`);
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
