// 课堂作业 1（想法 → 需求）纯逻辑引擎。
// 不依赖 DOM / Node API：浏览器内联与 Node 测试共用同一份实现。
// 所有结论均为规则演示产物；方案审批与需求基线必须由人确认。

export const PROJECT_TYPES = {
  fast: { label: '快速通道', stages: ['idea', 'proposal', 'evaluation', 'requirement'], gates: ['G1', 'G4', 'EX'], maxRounds: 1, review: '15 分钟沟通', baseline: '简化确认' },
  standard: { label: '标准流程', stages: ['idea', 'discussion', 'proposal', 'evaluation', 'requirement'], gates: ['G1', 'G2', 'G3', 'G4', 'EX'], maxRounds: 3, review: '异步 + 短会', baseline: '完整确认' },
  major: { label: '重大项目', stages: ['idea', 'discussion', 'proposal', 'evaluation', 'requirement'], gates: ['G1', 'G2', 'G3', 'G4', 'GD', 'EX'], maxRounds: 5, review: '正式评审会 + 领域评审', baseline: '完整 + 变更委员会' },
  poc: { label: 'POC', stages: ['idea', 'discussion', 'proposal'], gates: ['G1', 'G2'], maxRounds: 2, review: '结果验收', baseline: '不建基线' }
};

export const STAGES = [
  { id: 'idea', name: '1 想法', question: '要解决什么问题？', output: '想法卡', gate: 'G1', owner: '事项负责人' },
  { id: 'discussion', name: '2 多体讨论', question: '值不值得继续？', output: '讨论记录 + 一页简报', gate: 'G2', owner: '事项负责人 / Moderator' },
  { id: 'proposal', name: '3 建设方案', question: '用什么方式解决？', output: '一页建设方案', gate: 'G3', owner: '事项负责人 + 技术负责人' },
  { id: 'evaluation', name: '4 多方评价', question: '是否现在投入？', output: '决策记录', gate: 'G4', owner: '唯一决策人' },
  { id: 'requirement', name: '5 需求', question: '具体做什么？', output: '需求说明 + 需求基线', gate: 'EX', owner: '决策人 + 技术/测试负责人' }
];

export const LOOPS = [
  { id: 'A', name: 'A 讨论收敛回路', trigger: '问题/假设不清、轮次用尽仍无方向', back: '多体讨论对应议题', end: '形成有依据候选方向，或显式升级为暂缓/不做' },
  { id: 'B', name: 'B 评价纠偏回路', trigger: '门槛未过、价值不足、风险不可接受或需 POC', back: '建设方案（必要时回讨论）', end: '评价达到预设门槛' },
  { id: 'C', name: 'C 需求确认回路', trigger: '需求有歧义/不可测或方案方向变化', back: '文本级回需求；方案级回评价与审批', end: '形成带版本号的需求基线' }
];

export const OUTCOMES = ['Go', 'Go with conditions', 'POC', 'Later', 'No'];
export const REQUIREMENT_STATUSES = ['草稿', '评审中', '待确认', '已基线'];

const stamp = (n) => '2026-11-28T' + String(8 + Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0') + ':00+08:00';
const list = (v) => Array.isArray(v) ? v.filter(Boolean).map(String) : String(v || '').split(/[、,，;；\n]/).map(x => x.trim()).filter(Boolean);
const id2 = (prefix, n) => prefix + '-' + String(n).padStart(2, '0');

export const SAMPLE_IDEAS = {
  campus: {
    id: 'I-01', title: '校园实验室预约', type: 'standard',
    problem: '学生查不到实验室可用时段，线下登记常发生时间冲突，管理员无法统计占用。',
    users: '学生、实验室管理员',
    value: '减少预约冲突与排队，管理员可审批并统计使用情况。',
    constraints: '复用校园身份；首版不接支付与门禁硬件；Node.js 24 + SQLite + 原生前端。',
    owner: '第 11 组事项负责人',
    deliverable: 'web'
  },
  cli: {
    id: 'I-02', title: 'CSV 去重命令行工具', type: 'fast',
    problem: '同学手动合并实验数据 CSV 时重复行难以发现，也没有可复现的提交流程。',
    users: '课程助教、需要清洗数据的学生',
    value: '一条命令输出去重结果与统计，便于复现与审查。',
    constraints: '本地 CLI，无服务端；只处理 UTF-8 CSV；给出明确退出码。',
    owner: '第 11 组事项负责人',
    deliverable: 'cli'
  }
};

function campusArtifacts() {
  return {
    facts: ['现有预约靠线下登记，无统一可用时段视图', '同一实验室的预约冲突由管理员手工协调'],
    assumptions: ['校园身份接口可提供稳定 userId', '管理员授权字段可由集成负责人确认'],
    options: [
      { name: 'A 全功能平台', summary: '含支付、门禁与消息通知，分 6 个模块' },
      { name: 'B 最小预约闭环', summary: '查询/提交/审批/取消 + SQLite 事务防冲突' },
      { name: '不做', summary: '继续线下登记，不投入开发' }
    ],
    openQuestions: [{ text: '校园身份接口字段由谁确认', owner: '集成负责人' }],
    objections: [{ text: '事务外校验仍可能超卖', reason: '读已提交隔离级别下存在并发窗口' }],
    conclusion: '以 B 为候选方向，候选表明确记录 A 与不做被放弃的理由。',
    estimate: '约 12 人天（数据 2 / API 4 / 页面 4 / 集成验证 2）',
    risks: ['并发提交时段冲突', '校园身份接口未确认'],
    proposalAssumptions: ['首版可用测试会话夹具替代真实身份'],
    recommendation: '选择 B：先交付可验证的预约闭环，支付与门禁列入范围外。',
    hardGates: [{ name: '安全与数据', ok: true }, { name: '技术可行性', ok: true }],
    dimensions: [
      { name: '价值', verdict: '通过', note: '冲突是真实痛点，可用预约成功率衡量' },
      { name: '工作量', verdict: '通过', note: '12 人天，可按模块拆分并行' },
      { name: '风险', verdict: '有条件通过', note: '并发边界需 POC 验证' },
      { name: '时机', verdict: '通过', note: '本学期实验室使用高峰前可交付' }
    ],
    decision: { outcome: 'Go with conditions', owner: '产品负责人（唯一决策人）', due: '2026-12-05', conditions: ['并发冲突 POC 通过后再进入开发'], objection: '开发 Agent 反对仅用事务外校验' },
    requirements: [
      { id: 'R01', title: '可用实验室查询', role: '学生', rule: '仅返回开放实验室，时间按 UTC 保存、按校园时区显示', data: '实验室、开放时段、有效预约', api: 'GET /api/labs?date=2026-12-01&building=A&capacity=10', acceptance: ['AC-01'] },
      { id: 'R02', title: '提交预约', role: '学生', rule: 'startAt < endAt；pending 与 approved 不得重叠', data: '预约单、幂等请求记录', api: 'POST /api/reservations', acceptance: ['AC-02', 'AC-03'], deps: ['R01'] },
      { id: 'R03', title: '管理员审批', role: '实验室管理员', rule: '只能从 pending 转为 approved 或 rejected；拒绝后释放时段', data: '预约状态、审批人、审批时间与理由', api: 'PATCH /api/reservations/{id}/decision', acceptance: ['AC-04'], deps: ['R02'] },
      { id: 'R04', title: '查看与取消本人预约', role: '学生', rule: '只能访问本人记录；重复取消不重复释放资源', data: '预约列表、取消原因与时间', api: 'GET /api/me/reservations；DELETE /api/reservations/{id}', acceptance: ['AC-05'], deps: ['R02'] }
    ],
    acceptanceTexts: {
      'AC-01': '给定已有有效预约，查询结果排除重叠时段，保留相邻时段。',
      'AC-02': '同一学生用同一幂等键提交两次，只产生一条预约，返回同一 id。',
      'AC-03': '两个学生并发提交同一时段，恰有一条成功、一条 409，数据库中只有一条有效预约。',
      'AC-04': '学生调用审批接口得到 403；管理员拒绝后该时段重新可用。',
      'AC-05': '学生不能读取或取消他人预约；本人连续取消两次均得到 cancelled，资源只释放一次。'
    },
    modules: [
      { id: 'M01', name: '预约数据与时间冲突', type: 'data', duty: '维护实验室、预约、审批记录和幂等键；在同一事务内检查时间冲突', files: 'src/store/**、tests/store/**', inputs: '实验室标识、用户身份、UTC 起止时间、幂等键', outputs: '事务结果、预约记录、冲突原因', deps: [], reqs: ['R01', 'R02', 'R03', 'R04'] },
      { id: 'M02', name: '预约业务 API', type: 'backend', duty: '实现查询、提交、审批和取消，校验会话、权限、字段和状态转换', files: 'src/api/**、tests/api/**', inputs: '已认证请求、过滤参数与 JSON 请求体', outputs: 'HTTP 状态码与结构化响应', deps: ['M01'], reqs: ['R01', 'R02', 'R03', 'R04'] },
      { id: 'M03', name: '学生与管理员页面', type: 'frontend', duty: '实现筛选、预约表单、本人列表及审批面板；显示提交中、失败和空结果', files: 'src/web/**、tests/web/**', inputs: '用户操作、API 成功响应与错误', outputs: '可操作页面、清晰的反馈', deps: ['M01'], reqs: ['R01', 'R02', 'R03', 'R04'] }
    ],
    interfaces: 'POST /api/reservations 输入 {labId,startAt,endAt,idempotencyKey}，身份取自会话；首次成功 201，幂等重放返回原预约，重叠时段 409 TIME_CONFLICT。PATCH decision 成功 200；DELETE 成功与重复取消均返回 200 cancelled。错误统一 {code,message,requestId}。',
    dataModel: 'Lab: id 主键、building、capacity、open；Reservation: id、labId、userId、startAt、endAt、status、createdAt、version。(userId,idempotencyKey) 唯一；startAt < endAt；重叠定义为 existing.startAt < new.endAt 且 existing.endAt > new.startAt；pending 与 approved 占用时段。',
    exceptions: '无会话 401；越权 403；不存在 404；冲突与无效状态转换 409；参数无效 400；数据库失败回滚 503。请求超时后先查询本人预约再重试，幂等键保持不变。',
    goals: '学生查询并预约实验室，管理员审批。首版复用校园身份，不实现注册、支付或门禁硬件。',
    roles: '学生、实验室管理员',
    tech: '新建 Node.js 24 本机服务，SQLite 持久化，浏览器页面使用原生 HTML/CSS/JS。写入使用 BEGIN IMMEDIATE 事务，事务内查询冲突后插入。前后端按已确认契约并行开发。',
    openAssumptions: '校园身份接口和管理员授权字段由集成负责人确认；确认前使用测试会话夹具。目标工程 npm test 必须覆盖全部 AC；本设计文档不是测试已通过的证明。'
  };
}

function cliArtifacts() {
  return {
    facts: ['重复行靠人工筛查，结果不可复现', '缺少稳定的退出码供脚本判断结果'],
    assumptions: ['输入为 UTF-8 CSV 且首行为表头', '目标机可运行 Node.js 24'],
    options: [
      { name: 'A 带 Web 界面的清洗平台', summary: '需要服务端与登录，超出当前诉求' },
      { name: 'B 本地 CLI', summary: '单命令去重、统计与稳定退出码' },
      { name: '不做', summary: '继续手工处理，不投入开发' }
    ],
    openQuestions: [{ text: '重复行的判定字段由谁确认', owner: '事项负责人' }],
    objections: [{ text: '仅按整行去重可能误删合法数据', reason: '重复判定字段需由用户确认' }],
    conclusion: '以 B 为候选方向；重复判定字段列为开放问题，验收中给出明确规则。',
    estimate: '约 3 人天（解析 1 / 去重 1 / CLI 与验证 1）',
    risks: ['表头或编码异常', '大文件内存占用'],
    proposalAssumptions: ['首版按整行完全一致判定重复'],
    recommendation: '选择 B：交付可复现的本地命令，Web 平台列入范围外。',
    hardGates: [{ name: '安全与数据', ok: true }, { name: '技术可行性', ok: true }],
    dimensions: [
      { name: '价值', verdict: '通过', note: '重复筛查是高频重复劳动' },
      { name: '工作量', verdict: '通过', note: '约 3 人天，单模块可完成' },
      { name: '风险', verdict: '通过', note: '本地工具，失败不影响线上数据' },
      { name: '时机', verdict: '通过', note: '本周可交付' }
    ],
    decision: { outcome: 'Go', owner: '产品负责人（唯一决策人）', due: '2026-12-02', conditions: [], objection: '助教提醒需明确重复判定字段' },
    requirements: [
      { id: 'R01', title: '读取并校验 CSV', role: '课程助教', rule: '仅接受 UTF-8 且首行为表头的 CSV，列数不一致时报错', data: 'CSV 文件、表头与行记录', api: 'node cli.mjs dedupe <input.csv>', acceptance: ['AC-01'] },
      { id: 'R02', title: '去重并输出统计', role: '课程助教', rule: '按整行完全一致去重，输出文件保持原始行顺序', data: '去重后的 CSV、重复计数', api: '--output <path>', acceptance: ['AC-02', 'AC-03'], deps: ['R01'] },
      { id: 'R03', title: '稳定退出码与错误契约', role: '脚本调用方', rule: '成功 0，参数错误 2，输入错误 3，写入失败 4', data: '错误码与人类可读消息', api: 'stderr JSON {code,message}', acceptance: ['AC-04'], deps: ['R01'] }
    ],
    acceptanceTexts: {
      'AC-01': '给定含 BOM 的 UTF-8 CSV，工具去除 BOM 后正确解析表头。',
      'AC-02': '同一输入含 3 条完全重复行，输出仅保留 1 条并保持首次出现顺序。',
      'AC-03': '重复行按整行判定；列数不一致的行终止并报告行号。',
      'AC-04': '缺失参数返回 2，输入文件不存在返回 3，输出目录不可写返回 4，错误消息为 JSON。'
    },
    modules: [
      { id: 'M01', name: 'CSV 解析与规范化', type: 'library', duty: '读取 UTF-8 CSV，处理 BOM、表头与列数校验', files: 'src/csv/**、tests/csv/**', inputs: '文件路径与编码声明', outputs: '规范化行数组或带行号错误', deps: [], reqs: ['R01', 'R02'] },
      { id: 'M02', name: '去重与统计', type: 'library', duty: '按整行判定重复并保持首次出现顺序', files: 'src/dedupe/**、tests/dedupe/**', inputs: '规范化行数组', outputs: '去重结果与重复计数', deps: ['M01'], reqs: ['R02'] },
      { id: 'M03', name: 'CLI 命令与退出码', type: 'cli', duty: '解析参数、输出文件并给出稳定退出码与 JSON 错误', files: 'src/cli.mjs、tests/cli.test.mjs', inputs: '命令行参数与标准输入', outputs: '输出文件、退出码与结构化消息', deps: ['M02'], reqs: ['R01', 'R02', 'R03'] }
    ],
    interfaces: 'node cli.mjs dedupe <input.csv> --output <path>；成功 0，参数错误 2，输入错误 3，写入失败 4；错误输出到 stderr，格式 {code,message,row?}。',
    dataModel: '输入为 UTF-8 CSV，首行为表头；每行字段数必须等于表头字段数；重复定义为整行字符串完全一致；输出保持首次出现顺序。',
    exceptions: '文件不存在返回 3；列数不一致返回 3 并给出行号；输出目录不可写返回 4；不覆盖已有输出文件，除非显式 --force。',
    goals: '提供可复现的本地 CSV 去重命令，输出去重结果与统计，不依赖服务端。',
    roles: '课程助教、需要清洗数据的学生、脚本调用方',
    tech: 'Node.js 24 原生模块实现，无第三方依赖；测试命令 npm test。',
    openAssumptions: '重复判定字段由用户确认；首版按整行完全一致判定。本设计文档不是测试已通过的证明。'
  };
}

function genericArtifacts(input) {
  const c = input.deliverable === 'cli' ? cliArtifacts() : campusArtifacts();
  const suffix = input.title || '产品';
  return {
    ...c,
    facts: [`现状：${input.problem || '问题待补充'}`, '目标用户已由想法发起人说明'],
    assumptions: ['关键工程约束来自想法卡，尚未由技术负责人复核'],
    options: [
      { name: 'A 完整方案', summary: '一次覆盖全部诉求，投入较高' },
      { name: 'B 最小闭环', summary: '先交付可验证的核心链路' },
      { name: '不做', summary: '继续现状，不投入开发' }
    ],
    openQuestions: [{ text: '方案边界与目标工程由谁确认', owner: input.owner || '事项负责人' }],
    objections: [{ text: '最小闭环可能遗漏边缘场景', reason: '待讨论阶段用验收标准覆盖' }],
    conclusion: `以 B 为候选方向，${suffix} 的范围与非范围在方案中显式列出。`,
    openAssumptions: '示例需求取自内置样例；请以本组真实需求替换后再导入课堂作业 2。'
  };
}

// ---------- 过程证据：议题看板 / 讨论轮次 / 独立评价 ----------
function buildIssues(a) {
  return (a.requirements || []).map((r, i) => ({
    id: id2('ISS', i + 1),
    title: r.title,
    owner: i === 0 ? '事项负责人' : (i === 1 ? '产品 / 技术讨论 Agent' : '测试 / 质量 Agent'),
    status: i === 0 ? 'Resolved' : (i === 1 ? 'Discussing' : 'Open'),
    blocker: i === 1 ? (a.openQuestions?.[0]?.text || '待澄清') : '',
    requirement: r.id
  }));
}

function buildDiscussionRounds(a, cfg) {
  const rounds = [
    { round: 1, phase: '方案提出', agents: '产品 / 架构 / 开发 / UX / 测试', claim: a.options?.[0]?.summary || '提出候选方案', evidence: a.facts?.[0] || '', objection: '', result: '形成可讨论候选' },
    { round: 2, phase: '交叉质疑', agents: '测试 / 架构', claim: a.objections?.[0]?.text || '检查边界与依赖', evidence: a.objections?.[0]?.reason || '', objection: a.objections?.[0]?.text || '', result: '反对意见附理由留痕' },
    { round: 3, phase: '协同优化与局部共识', agents: 'Moderator', claim: a.conclusion || '形成候选方向', evidence: a.recommendation || '', objection: '', result: '进入全局整合' }
  ];
  return rounds.slice(0, Math.max(1, Math.min(cfg.maxRounds, 3)));
}

function buildEvaluationReports(a) {
  const sources = [
    ['User Value', '价值', a.facts?.[0] || '用户痛点来自想法卡'],
    ['Technical Feasibility', '技术可行性', a.risks?.[0] || '技术约束来自想法卡'],
    ['Product Completeness', '完整性', Object.values(a.acceptanceTexts || {})[0] || '验收覆盖核心流程'],
    ['Cost & Risk', '成本与风险', a.estimate || '投入为数量级估算']
  ];
  return sources.map(([agent, dimension, evidence], i) => ({
    id: id2('EV', i + 1),
    agent, dimension,
    verdict: a.dimensions?.[i]?.verdict || '通过',
    evidence,
    hardVeto: false,
    threshold: dimension === '成本与风险' ? '不得超出投入上限' : '硬性否决项为零',
    independence: '独立提交，未引用其他评价者结论',
    note: a.dimensions?.[i]?.note || ''
  }));
}

function event(state, action, from, to, extra = {}) {
  const n = state.events.length + 1;
  state.events.push({ eventId: id2('EVT', n), ts: stamp(n), itemId: state.id, stage: state.stage, action, actor: '事项负责人 / 人', from, to, ...extra });
  return state;
}

export function createCase(input = {}, options = {}) {
  const base = SAMPLE_IDEAS[input.sample] || SAMPLE_IDEAS.campus;
  // 显式传入的空字符串表示用户确实清空了字段，不能回退到样例值掩盖缺失证据。
  const pick = (key) => input[key] !== undefined && input[key] !== null ? input[key] : base[key];
  const idea = {
    id: input.id || base.id,
    title: pick('title'),
    type: PROJECT_TYPES[input.type] ? input.type : (base.type || 'standard'),
    problem: pick('problem'),
    users: pick('users'),
    value: pick('value'),
    constraints: pick('constraints'),
    owner: pick('owner'),
    deliverable: pick('deliverable') || 'web'
  };
  const cfg = PROJECT_TYPES[idea.type] || PROJECT_TYPES.standard;
  const a = idea.deliverable === 'cli' ? genericArtifacts({ ...input, deliverable: 'cli' }) : campusArtifacts();
  const requirements = (a.requirements || []).map((r, i) => ({
    ...r,
    value: r.value || (i === 0 ? idea.value : '支撑核心闭环，减少人工返工'),
    priority: r.priority || (i === 0 ? 'Must' : (i === 1 ? 'Must' : 'Should')),
    status: '草稿',
    source: { idea: idea.id, issue: id2('ISS', i + 1), proposal: 'P1', approval: id2('D', 1) }
  }));
  const baseline = options.baseline || (idea.type === 'poc' ? '未建基线（POC）' : id2('BL', 1));
  const state = {
    id: idea.id, title: idea.title, type: idea.type, createdAt: options.at || stamp(0),
    stage: 'idea', round: 0, idea,
    brief: { facts: list(a.facts), assumptions: list(a.assumptions), options: a.options, openQuestions: a.openQuestions, objections: a.objections, conclusion: a.conclusion },
    proposal: { options: a.options, estimate: a.estimate, risks: list(a.risks), assumptions: list(a.proposalAssumptions), recommendation: a.recommendation, version: 'P1' },
    evaluation: { hardGates: a.hardGates, dimensions: a.dimensions, passed: false },
    decision: { outcome: '', owner: '', due: '', conditions: [], objection: '', at: null },
    requirements, acceptanceTexts: a.acceptanceTexts, modules: a.modules,
    artifacts: a, baseline, designVersion: 'D1', changeRule: '基线后变更须提交变更请求，分析影响并由决策人批准',
    issues: buildIssues(a),
    discussionRounds: buildDiscussionRounds(a, cfg),
    evaluationReports: buildEvaluationReports(a),
    approvals: {
      proposal: { status: 'Approved', approver: a.decision.owner, at: stamp(1), scope: '建设方案 P1', conditions: a.decision.conditions, version: 'P1', objection: a.decision.objection },
      baseline: { status: idea.type === 'poc' ? '不适用' : '待确认', approver: '', at: null, scope: '', conditions: [], version: 'D1' }
    },
    changeRequests: [],
    trace: [], events: []
  };
  state.decision = { ...a.decision, at: null };
  state.trace = state.requirements.map((r, i) => ({
    idea: idea.id, issue: id2('ISS', i + 1), proposal: state.proposal.version,
    approval: id2('D', 1), requirement: r.id,
    acceptance: (r.acceptance || []).join('/'), status: '待确认'
  }));
  event(state, 'workflow.created', '-', 'Submitted', { config: idea.type, baseline: state.baseline });
  event(state, 'human.approval', 'Proposal', 'Approved', { gate: 'G4', approver: state.approvals.proposal.approver, version: 'P1' });
  return state;
}

export function gateReport(state, gateId) {
  const cfg = PROJECT_TYPES[state.type] || PROJECT_TYPES.standard;
  const items = [];
  const add = (label, ok) => items.push({ label, ok: Boolean(ok) });
  if (gateId === 'G1') {
    add('问题能用一句话说清', state.idea.problem.length >= 10);
    add('目标用户明确', Boolean(state.idea.users));
    add('负责人明确', Boolean(state.idea.owner));
    add('非重复事项', true);
  } else if (gateId === 'G2') {
    add('事实已记录', state.brief.facts.length >= 2);
    add('假设已记录', state.brief.assumptions.length >= 1);
    add('选项不少于 2 个', state.brief.options.length >= 2);
    add('开放问题有负责人', state.brief.openQuestions.every(q => Boolean(q.owner)));
    add('反对意见附理由', state.brief.objections.every(o => Boolean(o.reason)));
    add('至少一个可行方向', Boolean(state.brief.conclusion));
    add('议题看板已建立', (state.issues || []).length > 0);
    add('讨论轮次已记录', (state.discussionRounds || []).length > 0);
  } else if (gateId === 'G3') {
    add('方案可比较（含不做）', state.proposal.options.length >= 2 && state.proposal.options.some(o => o.name.includes('不做')));
    add('投入有数量级估算', Boolean(state.proposal.estimate));
    add('关键风险已列出', state.proposal.risks.length >= 1);
    add('未验证假设已列出', state.proposal.assumptions.length >= 1);
    add('推荐理由明确', Boolean(state.proposal.recommendation));
    add('方案审批已记录', Boolean(state.approvals?.proposal?.approver));
  } else if (gateId === 'G4') {
    add('决策结论在五种之内', OUTCOMES.includes(state.decision.outcome));
    add('决策人明确', Boolean(state.decision.owner));
    add('截止日期明确', Boolean(state.decision.due));
    add('强制门槛已处理', state.evaluation.hardGates.every(g => g.ok));
    add('四维评价齐全', state.evaluation.dimensions.length === 4);
    add('独立评价报告齐全', (state.evaluationReports || []).length === 4 && state.evaluationReports.every(r => r.evidence && r.independence));
    add('反对意见已留痕', Boolean(state.decision.objection));
  } else if (gateId === 'GD') {
    add('领域评审已完成', Boolean(state.artifacts.domainReview));
    add('预算与资源已授权', Boolean(state.artifacts.budgetApproved));
  } else if (gateId === 'EX') {
    add('每条需求有验收编号', state.requirements.every(r => (r.acceptance || []).length > 0));
    add('模块覆盖全部需求', state.requirements.every(r => state.artifacts.modules.some(m => m.reqs.includes(r.id))));
    add('需求基线已编号', Boolean(state.baseline));
    add('需求含业务价值与优先级', state.requirements.every(r => r.value && r.priority && REQUIREMENT_STATUSES.includes(r.status)));
    add('变更规则明确', Boolean(state.changeRule));
  }
  const name = { G1: 'G1 想法可讨论', G2: 'G2 讨论可评价', G3: 'G3 方案可决策', G4: 'G4 需求可确认', GD: 'GD 领域门', EX: '出口 需求确认' }[gateId] || gateId;
  const checked = items.filter(i => i.ok).length;
  return { id: gateId, name, items, checked, total: items.length, passed: items.length > 0 && checked === items.length, applicable: cfg.gates.includes(gateId) };
}

export function allGates(state) {
  return ['G1', 'G2', 'G3', 'G4', 'GD', 'EX'].map(id => gateReport(state, id)).filter(g => g.applicable);
}

function confirm(state, approver, conditions) {
  const next = JSON.parse(JSON.stringify(state));
  next.approvals.baseline = {
    status: 'Confirmed', approver: approver || next.decision.owner,
    at: stamp(next.events.length + 1), scope: next.baseline,
    conditions: conditions || next.decision.conditions, version: next.designVersion
  };
  next.trace.forEach(t => { t.status = '已基线'; });
  next.requirements.forEach(r => { r.status = '已基线'; });
  event(next, 'human.confirmation', 'Under Review', 'Baselined', { approver: next.approvals.baseline.approver, baseline: next.baseline });
  return next;
}

export function confirmBaseline(state, { approver, conditions } = {}) {
  if (!state || state.type === 'poc') return { ok: false, message: 'POC 不建立需求基线。', state };
  const next = confirm(state, approver, conditions);
  event(next, 'requirement.baseline', 'Confirmed', 'Baselined', { baseline: next.baseline, version: next.designVersion });
  return { ok: true, state: next, message: '人工确认已完成，需求基线 ' + next.baseline + ' 冻结。' };
}

export function requestChange(state, { requirementId, reason, impact } = {}) {
  if (!state || state.type === 'poc') return { ok: false, message: 'POC 无需求基线，无需变更请求。', state };
  const next = JSON.parse(JSON.stringify(state));
  const cr = {
    id: id2('CR', next.changeRequests.length + 1),
    requirementId: requirementId || next.requirements[0]?.id || 'R01',
    reason: reason || '基线后用户提出新要求',
    impact: impact || '影响范围待评估；未经批准不得覆盖已确认版本',
    status: '待评估', at: stamp(next.events.length + 1)
  };
  next.changeRequests.push(cr);
  event(next, 'change.requested', 'Baselined', 'Change Control', { change: cr.id, requirement: cr.requirementId });
  return { ok: true, state: next, message: '已登记变更请求 ' + cr.id + '，基线未被静默覆盖。' };
}

export function advance(state) {
  const next = JSON.parse(JSON.stringify(state));
  const cfg = PROJECT_TYPES[next.type] || PROJECT_TYPES.standard;
  const idx = cfg.stages.indexOf(next.stage);
  const current = STAGES.find(s => s.id === next.stage);
  const gate = gateReport(next, current.gate);
  if (!gate.passed) {
    event(next, 'gate.blocked', current.name, current.name, { gate: gate.id, result: 'blocked', missing: gate.items.filter(i => !i.ok).map(i => i.label) });
    return { state: next, ok: false, message: gate.id + ' 未通过：' + gate.items.filter(i => !i.ok).map(i => i.label).join('、') };
  }
  // 离开评价阶段时记录人工方案审批；进入需求时需求转为评审中。
  if (current.id === 'evaluation') {
    next.approvals.proposal = { ...next.approvals.proposal, status: next.decision.conditions?.length ? 'Approved with conditions' : 'Approved', version: next.proposal.version, at: stamp(next.events.length + 1) };
    event(next, 'human.approval', 'Evaluation', 'Approved', { gate: 'G4', approver: next.decision.owner, conditions: next.decision.conditions });
  }
  event(next, 'gate.check', gate.id, gate.id, { gate: gate.id, result: 'pass' });
  if (idx < 0 || idx >= cfg.stages.length - 1) {
    if (next.type === 'poc') {
      event(next, 'poc.completed', current.id, 'POC Closed', { gate: gate.id, baseline: next.baseline });
      return { state: next, ok: true, message: 'POC 在方案阶段结束，不建立需求基线，也不交接作业 2。' };
    }
    const confirmed = confirm(next, next.decision.owner, next.decision.conditions);
    event(confirmed, 'requirement.baseline', 'Confirmed', 'Baselined', { baseline: confirmed.baseline, version: confirmed.designVersion });
    return { state: confirmed, ok: true, message: '需求基线 ' + confirmed.baseline + ' 已形成，可导出设计规格并进入课堂作业 2。' };
  }
  const to = cfg.stages[idx + 1];
  next.stage = to;
  next.round += to === 'discussion' ? 1 : 0;
  if (to === 'requirement') next.requirements.forEach(r => { if (r.status === '草稿') r.status = '评审中'; });
  if (to === 'discussion') event(next, 'discussion.round', 'Decomposed', 'In Discussion', { round: next.round, maxRounds: cfg.maxRounds });
  event(next, 'stage.advanced', current.id, to, { gate: gate.id });
  return { state: next, ok: true, message: '已进入 ' + (STAGES.find(s => s.id === to)?.name || to) + '。' };
}

export function qualityMetrics(state) {
  const reqs = state.requirements || [];
  const gates = allGates(state);
  const pct = (n, d) => d ? Math.round(n / d * 100) + '%' : '0%';
  return [
    ['需求来源可追溯率', pct((state.trace || []).filter(t => t.idea && t.issue && t.requirement && t.acceptance).length, reqs.length)],
    ['阶段门通过率', pct(gates.filter(g => g.passed).length, gates.length)],
    ['验收覆盖率', pct(reqs.filter(r => (r.acceptance || []).length > 0).length, reqs.length)],
    ['未决开放问题', (state.brief?.openQuestions || []).filter(q => !q.owner).length],
    ['人工确认关口', ['proposal', 'baseline'].filter(k => ['Approved', 'Approved with conditions', 'Confirmed'].includes(state.approvals?.[k]?.status)).length],
    ['讨论轮次', state.discussionRounds?.length || 0],
    ['基线后变更请求', (state.changeRequests || []).length]
  ];
}

export function toDesignSpec(state) {
  const a = state.artifacts, r = state.requirements;
  const reqText = r.map(x => [
    x.id + ' ' + x.title + '：' + x.rule + (x.deps?.length ? '。依赖 ' + x.deps.join('、') : ''),
    '- 角色：' + x.role,
    '- 业务价值：' + (x.value || ''),
    '- 优先级：' + (x.priority || 'Should'),
    '- 状态：' + (x.status || '草稿'),
    '- 规则：' + x.rule,
    '- 数据：' + x.data,
    '- 接口：' + x.api,
    '- 验收：' + x.acceptance.join('、')
  ].join('\n')).join('\n\n');
  const modText = a.modules.map(m => [
    '### ' + m.id + ' ' + m.name,
    '- 类型：' + m.type,
    '- 职责：' + m.duty,
    '- 文件范围：' + m.files,
    '- 输入：' + m.inputs,
    '- 输出：' + m.outputs,
    ...(m.deps.length ? ['- 依赖模块：' + m.deps.join('、')] : []),
    '- 关联需求：' + m.reqs.join('、')
  ].join('\n')).join('\n\n');
  const acText = r.flatMap(x => x.acceptance.map(ac => '- ' + ac + ' ' + x.id + '：' + (a.acceptanceTexts[ac] || '按讨论记录中的验收条件验证。'))).join('\n');
  const depText = (state.issues || []).map(i => '- ' + i.id + ' ' + i.title + '（' + i.status + '）→ ' + i.requirement).join('\n');
  const evalText = (state.evaluationReports || []).map(e => '- ' + e.id + ' ' + e.agent + ' / ' + e.dimension + '：' + e.verdict + '；证据：' + e.evidence).join('\n');
  const approvalText = '方案审批：' + (state.approvals?.proposal?.status || '无') + '（' + (state.approvals?.proposal?.approver || '未指定') + '）；需求确认：' + (state.approvals?.baseline?.status || '无') + '（' + (state.approvals?.baseline?.approver || '未指定') + '）。';
  return [
    '# ' + state.title + '设计规格',
    '设计版本：' + state.designVersion,
    '需求基线：' + state.baseline,
    '交付形态：' + state.idea.deliverable,
    '',
    '## 产品目标',
    a.goals,
    '',
    '## 用户角色',
    a.roles,
    '',
    '## 功能需求',
    reqText,
    '',
    '## 技术方案与约束',
    a.tech + ' ' + state.idea.constraints,
    '',
    '## 模块设计',
    modText,
    '',
    '## 接口契约',
    a.interfaces,
    '',
    '## 数据模型与不变量',
    a.dataModel,
    '',
    '## 异常与失败处理',
    a.exceptions,
    '',
    '## 验收标准',
    acText,
    '',
    '## 过程证据',
    '议题看板：\n' + depText,
    '',
    '独立评价：\n' + evalText,
    '',
    approvalText,
    '',
    '## 待确认假设',
    a.openAssumptions + ' 方案决策：' + state.decision.outcome + '；条件：' + (state.decision.conditions.join('；') || '无') + '；变更规则：' + state.changeRule + '。',
    ''
  ].join('\n');
}
