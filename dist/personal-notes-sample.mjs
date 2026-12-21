// Shared, bounded Web product example for idea intake and design planning.
export const DEFAULT_SAMPLE_ID = 'personal-notes';
export const PERSONAL_NOTES_IDEA = Object.freeze({
  id:'I-03', title:'个人笔记记录系统', type:'standard', deliverable:'web',
  problem:'学习与生活笔记散落在多个文本文件中，查找和整理不方便，需要一个本地网页工具统一记录。',
  users:'个人用户（单用户）',
  value:'能够快速新建、编辑、删除笔记，按标签分类和关键词查找；关闭后再次启动仍可读取记录。',
  constraints:'Node.js 24 内置模块 + SQLite 持久化 + 原生 HTML/CSS/JS；仅本机单用户，不做登录、云同步、附件或协作。',
  owner:'第 11 组事项负责人',
});

export function personalNotesArtifacts(){
  const role='个人用户';
  const reqs=['R01','R02','R03','R04'];
  return {
    facts:['笔记分散在文本文件，查找与整理费时','首版仅需单人本地记录和检索'],
    assumptions:['使用者在本机单独运行应用','使用 Node.js 24 自带 SQLite，无需第三方依赖'],
    options:[
      {name:'A 云端协作笔记',summary:'含账号、同步、分享及附件，超出首版范围'},
      {name:'B 本地个人笔记',summary:'笔记增删改查、标签、关键词搜索和 SQLite 保存'},
      {name:'不做',summary:'继续使用分散的文件进行记录'}
    ],
    openQuestions:[{text:'是否将账号、同步和协作明确列为首版范围外',owner:'事项负责人'}],
    objections:[{text:'只有内存存储不能保存关闭前的笔记',reason:'重新启动后记录必须仍可读取'}],
    conclusion:'选择 B，使用本地数据持久化，先完成笔记整理与检索闭环。',
    estimate:'约 3–5 人天（数据与业务、网页交互、测试与审查；仅为示例估算）',
    risks:['无效输入导致数据无法保存','搜索与标签组合筛选不一致','笔记正文被当成 HTML 执行'],
    proposalAssumptions:['首版只支持纯文本标题、正文和标签，无账号及外部网络依赖'],
    recommendation:'选择 B：实现可持久化的单用户笔记系统，云同步与协作列入范围外。',
    hardGates:[{name:'安全与数据',ok:true},{name:'技术可行性',ok:true}],
    dimensions:[
      {name:'价值',verdict:'通过',note:'核心痛点为日常记录、分类、查找'},
      {name:'工作量',verdict:'通过',note:'单用户、三个模块，首版范围明确'},
      {name:'风险',verdict:'通过',note:'用输入验证、纯文本渲染和存储测试降低风险'},
      {name:'时机',verdict:'通过',note:'适合短周期课程演示'}
    ],
    decision:{outcome:'Go',owner:'产品负责人（唯一决策人）',due:'首版设计确认前',conditions:[],objection:'须确认重启后仍可读取已保存笔记'},
    technicalUncertainty:'需要用正常启动后的持久化检查验证重启读回；单元测试使用内存数据库。',
    requirements:[
      {id:'R01',title:'新建与查看笔记',role,rule:'标题必填（去除首尾空白，1–100 字）；正文最多 10000 字，可为空；列表按更新时间倒序，时间相同按 id 排序。',data:'笔记 id、标题、正文、标签、创建与更新时间',api:'POST /api/notes；GET /api/notes；GET /api/notes/{id}',acceptance:['AC-01','AC-02'],priority:'Must'},
      {id:'R02',title:'编辑与删除笔记',role,rule:'编辑已有笔记时保留 id 和创建时间；删除需在页面二次确认；不存在的 id 返回 404；写入成功后持久保存。',data:'笔记内容、删除结果、更新时间',api:'PUT /api/notes/{id}；DELETE /api/notes/{id}',acceptance:['AC-03','AC-04','AC-05'],deps:['R01'],priority:'Must'},
      {id:'R03',title:'标签分类与筛选',role,rule:'每条笔记最多 5 个非空标签，每个最多 20 字；去除首尾空白并去重；选择标签仅显示含该标签的笔记。',data:'笔记标签列表、标签筛选条件',api:'GET /api/notes?tag=学习；POST /api/notes；PUT /api/notes/{id}',acceptance:['AC-06'],deps:['R01'],priority:'Must'},
      {id:'R04',title:'关键词搜索',role,rule:'标题和正文执行不区分大小写的字面包含匹配；关键词去除首尾空白，空词表示全部；关键词与标签同时筛选时取交集。',data:'关键词、标签、匹配记录',api:'GET /api/notes?q=复习&tag=学习',acceptance:['AC-07','AC-08'],deps:['R01','R03'],priority:'Must'}
    ],
    acceptanceTexts:{
      'AC-01':'新建有效笔记成功后，列表及详情显示同一 id、标题、正文、标签。',
      'AC-02':'空标题、超长标题或正文返回 400；页面显示错误且不丢失输入。',
      'AC-03':'编辑标题或正文后，列表与详情更新，id 和创建时间不变。',
      'AC-04':'删除前页面要求确认；确认后笔记不再出现在查询结果，访问不存在的 id 返回 404。',
      'AC-05':'正常启动保存笔记，关闭并重新打开同一数据库，笔记仍存在；自动测试使用 :memory: 独立数据库，不写产品文件。',
      'AC-06':'创建含重复空白标签的笔记时规范化去重；按标签过滤正确；超过限制返回 400。',
      'AC-07':'搜索标题或正文命中目标笔记，不区分大小写；无匹配显示空状态。',
      'AC-08':'同时输入关键词和标签时只返回同时满足两项条件的笔记；清空后恢复完整列表；HTML 字符以普通文本显示。'
    },
    modules:[
      {id:'M01',name:'笔记数据与持久化',type:'data',duty:'以 SQLite 保存与查询笔记；校验字段、规范化标签、实现文本和标签交集过滤；数据库可注入 :memory: 供测试。',files:'src/store.mjs、tests/developer.test.mjs',inputs:'笔记内容、id、搜索词、标签、数据库连接',outputs:'持久化笔记列表、单条记录和业务错误',deps:[],reqs:[...reqs]},
      {id:'M02',name:'笔记业务 API',type:'backend',duty:'实现本机 HTTP 服务和笔记增删改查、列表检索接口；提供单独可测试的业务函数。',files:'src/index.mjs、src/api.mjs',inputs:'HTTP 方法、路径、查询参数、JSON 请求体',outputs:'统一 JSON 数据、HTTP 状态码与错误信息',deps:['M01'],reqs:[...reqs]},
      {id:'M03',name:'个人笔记页面',type:'frontend',duty:'提供列表、编辑表单、标签筛选和搜索；展示空状态、确认删除、错误反馈；纯文本安全渲染，依据接口契约开发。',files:'public/index.html、public/app.js、public/style.css',inputs:'用户输入、标签选择、API JSON 响应',outputs:'可用的本地网页与明确操作反馈',deps:['M02'],reqs:[...reqs]}
    ],
    interfaces:'POST /api/notes 输入 {title,content,tags:[string]}，成功返回 201 和完整 Note；GET /api/notes?q=&tag= 返回 200 {notes:[Note]}；GET /api/notes/{id} 和 PUT /api/notes/{id}（同创建字段）返回 200 Note；DELETE /api/notes/{id} 返回 200 {id,deleted:true}。错误统一 {code,message}，不存在 404，参数无效 400，存储失败 500。',
    dataModel:'Note: id（主键）、title、content、tags（JSON 字符串数组）、createdAt、updatedAt。标题和标签按规则校验；标签唯一；createdAt 不可修改；删除后不存在该记录。数据库默认保存在产品目录中的独立文件，测试使用 :memory:，不修改生产数据。',
    exceptions:'无效 JSON、标题或标签返回 400；目标不存在返回 404；存储失败返回 500，页面展示可理解的错误并保留未提交输入。用户文字不得作为 HTML 插入，不访问外部服务。',
    goals:'为个人学习与生活提供单用户本地 Web 笔记工具，实现增删改查、标签分类、关键词搜索和本地持久化。不涉及登录、共享、附件、富文本和云同步。',
    roles:role,
    tech:'Node.js 24 ESM 内置 node:http、node:sqlite、原生 HTML/CSS/JS，零第三方依赖。入口 src/index.mjs，仅监听 127.0.0.1；浏览器与 API 同源。应用的生产数据库由本机正常启动创建；测试使用 node:test、node:assert/strict 和 :memory: 数据库，不进行外部网络请求或写入产品文件。支持 node src/index.mjs 直接启动。',
    openAssumptions:'范围外：用户注册登录、云同步、附件、富文本和多人协作。本案例为真实待实现规格；自动测试覆盖可直接调用的业务与存储逻辑，数据库重启读回和网页操作需实际启动验证，未运行不能标为通过。'
  };
}

export function personalNotesDesign(){
  const a=personalNotesArtifacts();
  const requirements=a.requirements.map(r=>[
    `${r.id} ${r.title}：${r.rule}${r.deps?.length?' 依赖 '+r.deps.join('、')+'。':''}`,
    '- 角色：'+r.role, '- 规则：'+r.rule, '- 数据：'+r.data,
    '- 接口：'+r.api, '- 验收：'+r.acceptance.join('、'),
  ].join('\n')).join('\n\n');
  const modules=a.modules.map(m=>[
    `### ${m.id} ${m.name}`, '- 类型：'+m.type, '- 职责：'+m.duty,
    '- 文件范围：'+m.files, '- 输入：'+m.inputs, '- 输出：'+m.outputs,
    ...(m.deps.length?['- 依赖模块：'+m.deps.join('、')]:[]), '- 关联需求：'+m.reqs.join('、')
  ].join('\n')).join('\n\n');
  const checks=a.requirements.flatMap(r=>r.acceptance.map(id=>`- ${id} ${r.id}：${a.acceptanceTexts[id]}`)).join('\n');
  return [
    '# 个人笔记记录系统设计规格','设计版本：D1','需求基线：personal-notes-v1','交付形态：web','',
    '## 产品目标',a.goals,'','## 用户角色',a.roles,'','## 功能需求',requirements,'',
    '## 技术方案与约束',a.tech,'','## 模块设计',modules,'','## 接口契约',a.interfaces,'',
    '## 数据模型与不变量',a.dataModel,'','## 异常与失败处理',a.exceptions,'',
    '## 验收标准',checks,'','## 开放假设',a.openAssumptions
  ].join('\n');
}
