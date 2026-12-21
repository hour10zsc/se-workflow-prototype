// 轻量个人记事本：内置规则演示样例，适合快速体验完整的人工关口与需求交接。
export const NOTEPAD_SAMPLE_ID = 'simple-notepad';

export const NOTEPAD_IDEA = Object.freeze({
  id: 'I-05',
  title: '个人记事本',
  type: 'standard',
  deliverable: 'web',
  problem: '零散想法和待办事项需要随手记下，希望打开网页就能记录，刷新页面或重启服务后仍能找回。',
  users: '个人用户（本机单用户）',
  value: '可以新建、查看、编辑和删除纯文本记事，按关键词查找标题或正文，记事保存在本机。',
  constraints: 'Node.js 24 内置模块 + 原生 HTML/CSS/JS，零第三方依赖；数据只保存在本机产品数据目录；不做登录、云同步、富文本、附件或分享。',
  owner: '第 11 组事项负责人',
});

export function notepadArtifacts() {
  const role = '个人用户';
  const reqs = ['R01', 'R02', 'R03'];
  return {
    facts: [
      '零散想法和待办容易忘记，需要一个打开即用的本地记事工具',
      '首版只需要纯文本记事的增删改查、关键词搜索与本地保存',
    ],
    assumptions: [
      '使用者在本机浏览器单独使用，不需要多人协作',
      '使用 Node.js 24 内置模块即可完成服务与 JSON 文件持久化，无需第三方依赖',
    ],
    options: [
      { name: 'A 云端协作笔记', summary: '包含账号、同步、分享、富文本和附件，明显超出首版范围' },
      { name: 'B 轻量个人记事本', summary: '标题与正文本地记录、编辑删除、关键词搜索、重启后仍可读回' },
      { name: '不做', summary: '继续依赖零散文本或记忆' },
    ],
    openQuestions: [
      { text: '首版是否只支持纯文本标题和正文，不做标签、富文本与附件', owner: '事项负责人' },
    ],
    objections: [
      { text: '只保存在浏览器内存里，刷新或重启后会丢失记事', reason: '数据需要写入本机持久化文件并在重启后读回' },
      { text: '直接把用户输入当作 HTML 插入页面可能执行脚本', reason: '页面必须以纯文本方式渲染标题和正文' },
    ],
    conclusion: '选择 B：先交付纯文本个人记事本的最小可用闭环。',
    estimate: '约 2–4 人天（记事模型与存储、业务 API、页面交互与验收；仅为示例估算）',
    risks: ['空白或超长标题、正文导致脏数据', '搜索大小写与空关键词处理不一致', '用户输入被当作 HTML 执行'],
    proposalAssumptions: ['首版为单用户本地使用，只支持纯文本标题和正文'],
    recommendation: '选择 B：实现可持久化的轻量个人记事本，账号、云同步、富文本和分享列入范围外。',
    hardGates: [{ name: '安全与数据', ok: true }, { name: '技术可行性', ok: true }],
    dimensions: [
      { name: '价值', verdict: '通过', note: '核心痛点是随手记录、快速找回和本地可保存' },
      { name: '工作量', verdict: '通过', note: '三条需求、三个模块，无第三方依赖' },
      { name: '风险', verdict: '通过', note: '输入校验、纯文本渲染和重启读回可以验证' },
      { name: '时机', verdict: '通过', note: '适合短周期课堂演示和端到端人工关口测试' },
    ],
    decision: { outcome: 'Go', owner: '产品负责人（唯一决策人）', due: '首版设计确认前', conditions: [], objection: '须确认重启后仍可读取已保存记事' },
    technicalUncertainty: '需要实际启动服务并重启读回已保存记事，确认持久化文件位于产品数据目录。',
    requirements: [
      {
        id: 'R01', title: '新建与查看记事', role,
        rule: '标题必填，去除首尾空白后为 1–50 字；正文可为空，最多 5000 字；新建成功返回唯一 id、创建时间与更新时间；列表按更新时间倒序显示。',
        data: '记事 id、标题、正文、创建与更新时间',
        api: 'POST /api/notes；GET /api/notes',
        acceptance: ['AC-01', 'AC-02'], priority: 'Must',
      },
      {
        id: 'R02', title: '编辑与删除记事', role,
        rule: '编辑保留原 id 与创建时间并刷新更新时间；删除前页面二次确认；编辑或删除不存在的记事返回 404；取消编辑不改变内容。',
        data: '记事内容、更新时间、删除结果',
        api: 'PUT /api/notes/{id}；DELETE /api/notes/{id}',
        acceptance: ['AC-03', 'AC-04'], deps: ['R01'], priority: 'Must',
      },
      {
        id: 'R03', title: '搜索与本地保存', role,
        rule: '关键词对标题和正文做不区分大小写的字面包含匹配，空关键词返回全部；没有匹配时显示空状态；记事保存到产品数据目录并在重启后仍可读回。',
        data: '关键词、命中记事列表、本机记事数据文件',
        api: 'GET /api/notes?q=关键词',
        acceptance: ['AC-05', 'AC-06'], deps: ['R01'], priority: 'Must',
      },
    ],
    acceptanceTexts: {
      'AC-01': '新建有效记事成功后，列表与详情显示同一 id、标题、正文，列表按更新时间倒序。',
      'AC-02': '空标题、超长标题或超长正文返回 400 并显示明确中文提示，不写入数据且页面保留已输入内容。',
      'AC-03': '编辑标题或正文保存后，列表与详情同步更新，id 和创建时间不变；取消编辑不修改原记事。',
      'AC-04': '删除前页面要求确认；确认后记事从列表消失，读取或修改不存在的 id 返回 404。',
      'AC-05': '按标题或正文关键词搜索时不区分大小写，只返回命中的记事；无匹配显示空状态，清空关键词恢复全部。',
      'AC-06': '正常启动保存记事，关闭并重新启动后仍能读回；标题和正文中的 HTML 字符按普通文本显示而不执行。',
    },
    modules: [
      {
        id: 'M01', name: '记事模型与本地存储', type: 'data',
        duty: '实现记事字段校验、纯文本字面搜索以及 JSON 文件持久化；数据只写入传入的 dataDir。',
        files: 'src/notes.mjs、src/store.mjs',
        inputs: '标题、正文、关键词、记事 id、持久化目录',
        outputs: '规范化记事、搜索结果、持久化记录或业务错误',
        deps: [], reqs: [...reqs],
      },
      {
        id: 'M02', name: '记事业务 API', type: 'backend',
        duty: '提供新建、列表搜索、编辑与删除记事的本机 HTTP JSON 接口，返回正确状态码和统一错误信息。',
        files: 'src/index.mjs',
        inputs: 'HTTP 方法、路径、查询参数与 JSON 请求体',
        outputs: '结构化 JSON 数据、HTTP 状态码与中文错误信息',
        deps: ['M01'], reqs: [...reqs],
      },
      {
        id: 'M03', name: '记事本页面', type: 'frontend',
        duty: '提供记事列表、编辑表单、搜索框、删除确认和空状态；纯文本安全渲染，提交中防止重复点击，出错时保留输入。',
        files: 'public/index.html、public/app.js、public/style.css',
        inputs: '用户输入、关键词、API JSON 响应',
        outputs: '可操作、可验证的本地记事本网页',
        deps: ['M02'], reqs: [...reqs],
      },
    ],
    interfaces: 'POST /api/notes 输入 {title,content} 成功返回 201 和完整 Note；GET /api/notes?q= 返回 200 {notes:[Note]}；PUT /api/notes/{id} 与 POST 同字段，成功返回 200 Note；DELETE /api/notes/{id} 返回 200 {id,deleted:true}。错误统一 {code,message}：参数无效 400，记事不存在 404，存储失败 500。',
    dataModel: 'Note: id（唯一字符串）、title、content、createdAt、updatedAt。标题 1–50 字、正文 0–5000 字；createdAt 创建后不可修改；updatedAt 为最近一次新建或编辑时间；删除后记录不再存在。数据以 UTF-8 JSON 保存在 dataDir 下的记事文件中。',
    exceptions: '无效 JSON、空标题、超长标题或超长正文返回 400；目标 id 不存在返回 404；存储读写失败返回 500。页面显示可理解的中文错误并保留未提交输入；用户标题和正文只作为文本渲染，不作为 HTML 插入；不访问外部网络。',
    goals: '为个人用户提供打开即用的本机纯文本记事本，实现新建、查看、编辑、删除、关键词搜索和重启后可读的本地保存。不涉及登录、云同步、标签、富文本、附件与多人协作。',
    roles: role,
    tech: 'Node.js 24 ESM 内置 node:http、node:fs/promises、node:path 与原生 HTML/CSS/JS，零第三方依赖。平台启动器负责 127.0.0.1 监听与静态资源，应用入口 src/index.mjs 导出 createApp({dataDir})；业务与存储函数可单独用 node:test 测试。',
    openAssumptions: '范围外：注册登录、云同步、分享协作、标签分类、富文本、图片附件、回收站与外部网络。本案例为待实现的设计样例；设计文档不等于已实现，测试未实际运行不得标为通过。确认前使用临时数据夹具。',
  };
}
