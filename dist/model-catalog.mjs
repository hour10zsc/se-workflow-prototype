// OpenAI-compatible connections. Model IDs can always be overridden by the user.
export const MODEL_CATALOG=Object.freeze({
  deepseek:{label:'DeepSeek',baseUrl:'https://api.deepseek.com',models:['deepseek-flash','deepseek-v4-pro'],env:['DEEPSEEK_API_KEY']},
  openai:{label:'OpenAI / GPT',baseUrl:'https://api.openai.com/v1',models:['gpt-4.1-mini','gpt-4.1','gpt-4.1-nano','gpt-4o-mini'],env:['OPENAI_API_KEY']},
  qwen:{label:'通义千问 / Qwen（阿里云百炼）',baseUrl:'',urlHint:'https://<WorkspaceId>.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',models:['qwen3.7-plus','qwen4-max','qwen3.8-flash','kimi-k3.1-pro','glm-5.4','MiniMax/MiniMax-M4'],env:['DASHSCOPE_API_KEY'],baseEnv:'QWEN_BASE_URL'},
  kimi:{label:'Kimi / Moonshot',baseUrl:'https://api.moonshot.cn/v1',models:['kimi-k3.1-pro','kimi-k3.1-pro-highspeed'],env:['MOONSHOT_API_KEY']},
  glm:{label:'智谱 GLM',baseUrl:'https://open.bigmodel.cn/api/paas/v4',models:['glm-5.4','glm-5.3','glm-5.3-flash'],env:['ZHIPU_API_KEY','ZHIPUAI_API_KEY']},
  gemini:{label:'Google Gemini',baseUrl:'https://generativelanguage.googleapis.com/v1beta/openai',models:['gemini-4-hydrogen'],env:['GEMINI_API_KEY','GOOGLE_API_KEY']},
  siliconflow:{label:'硅基流动 / SiliconFlow',baseUrl:'https://api.siliconflow.cn/v1',models:['deepseek-ai/DeepSeek-V4-Flash','Pro/zai-org/GLM-5.1'],env:['SILICONFLOW_API_KEY']},
  'openai-compatible':{label:'自定义兼容接口',baseUrl:'',urlHint:'https://your-api.example/v1',models:[],env:[]},
});
export function catalogEntry(provider){return Object.hasOwn(MODEL_CATALOG,provider)?MODEL_CATALOG[provider]:{label:provider,baseUrl:'',models:[],env:[]};}
export function modelSuggestions(provider,current=''){return [...new Set([...(catalogEntry(provider).models||[]),...(current?[current]:[])])];}
