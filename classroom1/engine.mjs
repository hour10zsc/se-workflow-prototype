// 课堂作业 1（想法 → 需求）纯逻辑引擎。
// HAMA-Loop 人机协同需求工程闭环：7 阶段、角色权限、四轮讨论协议、独立评价、
// 三道人工关口、制品状态机、三条反馈回路、异常与交接质量门。
// 不依赖 DOM / Node API：浏览器内联与 Node 测试共用同一份实现。
// 所有结论均为规则演示产物；方案审批与需求基线必须由人确认。

import { DEFAULT_SAMPLE_ID, PERSONAL_NOTES_IDEA, personalNotesArtifacts } from '../dist/personal-notes-sample.mjs';
import { CALCULATOR_SAMPLE_ID, CALCULATOR_IDEA, calculatorArtifacts } from '../dist/calculator-sample.mjs';
import { NOTEPAD_SAMPLE_ID, NOTEPAD_IDEA, notepadArtifacts } from '../dist/notepad-sample.mjs';

export const PROJECT_TYPES = {
  standard: { label: 'HAMA 完整 7 阶段', stages: ['intake', 'discussion', 'integration', 'evaluation', 'approval', 'requirements', 'confirmation'], gates: ['G0', 'G1', 'GI', 'G2', 'G3', 'G4', 'EX'], maxRounds: 3, review: '四维独立评价 + 人工方案审批', baseline: '完整需求确认', secondCheck: true },
  fast: { label: '快速通道', stages: ['intake', 'discussion', 'integration', 'evaluation', 'approval', 'requirements', 'confirmation'], gates: ['G0', 'G1', 'GI', 'G2', 'G3', 'G4', 'EX'], maxRounds: 1, review: '异步短评 + 人工方案审批', baseline: '简化确认', secondCheck: false },
  major: { label: '重大项目', stages: ['intake', 'discussion', 'integration', 'evaluation', 'approval', 'requirements', 'confirmation'], gates: ['G0', 'G1', 'GI', 'G2', 'G3', 'GD', 'G4', 'EX'], maxRounds: 5, review: '正式评审会 + 领域评审', baseline: '完整 + 变更委员会', secondCheck: true },
  poc: { label: 'POC', stages: ['intake', 'discussion', 'integration', 'evaluation', 'approval'], gates: ['G0', 'G1', 'GI', 'G2', 'G3'], maxRounds: 2, review: '结果验收', baseline: '不建基线', secondCheck: false }
};

export const STAGES = [
  { id: 'intake', name: '1 想法输入', question: '问题、目标、约束是什么？', output: 'Idea Brief + 基础需求 + 依赖冲突初图', gate: 'G0', owner: '发起人 / 用户代表 / PO' },
  { id: 'discussion', name: '2 多体讨论', question: '各需求单元有什么候选方案？', output: 'Issue Board + Discussion Log + Proposal Drafts + Dependency Map', gate: 'G1', owner: 'Moderator Agent' },
  { id: 'integration', name: '3 全局整合', question: '整体一致、边界与依赖清楚吗？', output: '带版本号的共识候选方案（唯一受控输入）', gate: 'GI', owner: 'Consensus Agent + 技术负责人 / PO' },
  { id: 'evaluation', name: '4 独立评价', question: '四维硬性门槛是否达到？', output: '独立评价报告 + 剩余风险', gate: 'G2', owner: '四维独立评价 Agent' },
  { id: 'approval', name: '5 人工方案审批', question: '方向、范围、资源是否获批？', output: '审批记录（批准 / 附条件 / 退回 / 否决）', gate: 'G3', owner: 'PO / 业务方' },
  { id: 'requirements', name: '6 需求结构化', question: 'PRD 与追踪矩阵是否完整？', output: 'PRD 草案 + 需求追踪矩阵', gate: 'G4', owner: 'Requirements Agent / PO' },
  { id: 'confirmation', name: '7 需求确认', question: '范围、优先级、验收是否确认？', output: '需求基线 + 变更规则', gate: 'EX', owner: 'PO / 技术 / 测试 / 用户代表' }
];

export const GATE_NAMES = {
  G0: 'G0 想法可讨论', G1: 'G1 讨论可整合', GI: 'GI 共识方案受控', G2: 'G2 评价达门槛',
  G3: 'G3 方案已人工审批', GD: 'GD 领域与资源门', G4: 'G4 PRD 可确认', EX: 'EX 需求基线冻结'
};

// 三条反馈回路：可执行，不只是一段说明文字。
export const LOOPS = [
  { id: 'A', name: 'A 讨论收敛回路', trigger: '基础需求没有可用方案，或依赖冲突未处理', back: 'discussion', end: '候选方案可整合，争议被裁决或显式记录' },
  { id: 'B', name: 'B 评价纠偏回路', trigger: '独立评价不通过、价值不足、风险不可接受', back: 'discussion', end: '回到讨论并重新整合、评价，达到预设门槛' },
  { id: 'C', name: 'C 需求确认回路', trigger: 'PRD 有歧义/不可测，或方案方向变化', back: 'requirements', end: '小问题回需求工程；方案级回讨论—评价—审批' }
];

// 角色分层：讨论与评价分离，人只做职权内的批准。
export const AGENTS = [
  { id: 'MOD', name: 'Moderator Agent', layer: '协同编排层', duty: '议题调度、轮次与超时控制、冲突处理、进度跟踪、请求人工裁决', authority: '可触发流程动作，不能自行批准商业或高风险决策' },
  { id: 'BIZ', name: 'Product / Business Agent', layer: '讨论与方案层', duty: '业务目标、用户价值、功能范围与优先级建议', authority: '可提出建议与候选共识，无最终业务批准权' },
  { id: 'ARCH', name: 'Architecture / Technical Agent', layer: '讨论与方案层', duty: '架构、集成、技术约束与非功能要求', authority: '可提出建议与候选共识，无最终业务批准权' },
  { id: 'DEV', name: 'Development Agent', layer: '讨论与方案层', duty: '实现复杂度、模块拆分、开发依赖与维护性', authority: '可提出建议与候选共识，无最终业务批准权' },
  { id: 'UX', name: 'UX / Design Agent', layer: '讨论与方案层', duty: '用户流程、交互成本、可用性与体验一致性', authority: '可提出建议与候选共识，无最终业务批准权' },
  { id: 'QA', name: 'Testing / Quality Agent', layer: '讨论与方案层', duty: '异常路径、边界条件、可验证性与测试风险', authority: '可提出建议与候选共识，无最终业务批准权' },
  { id: 'UV', name: 'User Value Agent', layer: '独立评价层', duty: '用户场景覆盖、收益假设、使用成本与价值证据', authority: '独立出具评价意见，不代替人审批' },
  { id: 'TF', name: 'Technical Feasibility Agent', layer: '独立评价层', duty: '技术依赖、架构冲突、实现难度、性能与安全约束', authority: '独立出具评价意见，不代替人审批' },
  { id: 'PC', name: 'Product Completeness Agent', layer: '独立评价层', duty: '功能覆盖、异常路径、依赖遗漏与边界条件', authority: '独立出具评价意见，不代替人审批' },
  { id: 'CR', name: 'Cost & Risk Agent', layer: '独立评价层', duty: '人力/周期估算、第三方依赖、运维、合规与交付风险', authority: '独立出具评价意见，不代替人审批' },
  { id: 'REQ', name: 'Requirements Agent', layer: '需求工程层', duty: '方案 → 用户故事 → 功能需求 → 验收标准，并做一致性检查', authority: '不得未经授权修改已确认范围' },
  { id: 'CHK', name: '需求检查辅助 Agent', layer: '需求工程层', duty: '发现冲突、重复、含糊表述、遗漏与不可测条款', authority: '检查结果供人类评议，不直接改需求' }
];

export const AUTHORITY = [
  { item: 'Idea 拆解与关系识别', ai: '自动建议及标注', human: 'PO / 领域专家复核关键假设' },
  { item: '候选方案生成与整合', ai: '可自动生成', human: '技术负责人 / PO 校核关键前提' },
  { item: '方案评价', ai: '独立评价并给出建议', human: '被授权的人类审批者' },
  { item: '商业范围、资源与重大风险接受', ai: '不得自行批准', human: 'PO / 项目负责人或相应授权人' },
  { item: 'PRD 草拟', ai: '可自动生成与检查', human: 'PO 负责范围，技术 / 测试分别核验' },
  { item: '需求基线确认', ai: '只能辅助核查', human: '被授权的业务 / 产品负责人' },
  { item: '基线后实质性需求变更', ai: '可评估影响、提出变更方案', human: '正式变更审批人' }
];

export const DISCUSSION_PROTOCOL = [
  { phase: '方案提出', rule: '各讨论 Agent 基于同一基础需求提出候选设计，并声明关键假设' },
  { phase: '交叉质疑', rule: '对可行性、遗漏、依赖、体验与矛盾检查；反对意见必须附原因' },
  { phase: '协同优化', rule: '整合有证据支持的建议，保留未采纳意见及原因' },
  { phase: '局部共识', rule: '形成当前最优候选；无法达成共识时保留争议并请求人工裁决' }
];

export const HANDOFFS = [
  { from: '想法 → 讨论', artifacts: 'Idea Brief、基础需求、依赖冲突初图', quality: '问题有来源；关键未知项可见', next: 'Moderator Agent' },
  { from: '讨论 → 整合', artifacts: 'Issue Board、Discussion Log、Proposal Drafts、Dependency Map', quality: '各议题有结果或显式升级；证据与分歧留痕', next: 'Global Integration / Consensus Agent' },
  { from: '整合 → 评价', artifacts: '统一候选方案与版本号', quality: '整体一致；范围、假设与风险可识别', next: '独立评价 Agent 组' },
  { from: '评价 → 人工审批', artifacts: '评价报告、未通过项、剩余风险', quality: '硬性否决项已处理；结论可追溯', next: 'PO / 业务及技术责任人' },
  { from: '人工审批 → PRD', artifacts: '已批准方案及审批记录', quality: '授权明确；批准范围与附加条件清晰', next: 'Requirements Agent' },
  { from: 'PRD → 需求确认', artifacts: 'PRD 草案、追踪矩阵、验收标准', quality: '无关键无来源要求；冲突与不可测项已标识', next: '人类需求评审组' },
  { from: '需求确认 → 开发', artifacts: '需求基线、批准记录、未决项处理方案', quality: '范围获授权确认，版本冻结，变更规则明确', next: '项目规划 / 开发团队' }
];

export const ANOMALIES = [
  { id: 'X1', name: 'Agent 事实相互矛盾', handling: '检查来源和证据，不靠投票决定事实；待核实项升级为问题' },
  { id: 'X2', name: '依赖成环或需求冲突', handling: '更新 Dependency Map，识别可拆分、重排或需要人类取舍' },
  { id: 'X3', name: '讨论迟迟不收敛', handling: 'Moderator 限定轮次后汇总选项及代价，交 PO / 专家裁决' },
  { id: 'X4', name: '评价通过但业务方不认可', handling: '人工审批拒绝，说明原因后返回讨论；不能跳过人工环节' },
  { id: 'X5', name: 'PRD 出现未批准新功能', handling: '标记需求来源缺失，退回 PO；影响范围时重新评审方案' },
  { id: 'X6', name: '验收标准无法验证', handling: 'Requirements Agent 重写可观测行为，测试负责人复核' },
  { id: 'X7', name: '基线后用户提出新要求', handling: '登记变更请求，分析影响并走授权审批；不能静默覆盖' },
  { id: 'X8', name: '输出涉及隐私 / 保密 / 安全', handling: '最小化访问、脱敏和人工安全审查' }
];

export const ARTIFACT_STATES = {
  Idea: ['Submitted', 'Clarifying', 'Decomposed', 'In Discussion'],
  Issue: ['Open', 'Discussing', 'Resolved', 'Escalated', 'Blocked'],
  Proposal: ['Draft', 'Integrated', 'Under Evaluation', 'Approved', 'Revision Required', 'Rejected'],
  Requirement: ['草稿', '评审中', '待澄清', '待确认', '已确认', '已变更', '返工', '已基线']
};

export const OUTCOMES = ['Go', 'Go with conditions', 'POC', 'Later', 'No'];
export const APPROVAL_RESULTS = ['批准', '附条件批准', '退回修改', '否决'];
export const REQUIREMENT_STATUSES = ARTIFACT_STATES.Requirement;

const stamp = (n) => '2026-11-28T' + String(8 + Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0') + ':00+08:00';
const list = (v) => Array.isArray(v) ? v.filter(Boolean).map(String) : String(v || '').split(/[、,，;；\n]/).map(x => x.trim()).filter(Boolean);
const id2 = (prefix, n) => prefix + '-' + String(n).padStart(2, '0');

export const SAMPLE_IDEAS = {
  [DEFAULT_SAMPLE_ID]: PERSONAL_NOTES_IDEA,
  [CALCULATOR_SAMPLE_ID]: CALCULATOR_IDEA,
  [NOTEPAD_SAMPLE_ID]: NOTEPAD_IDEA,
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
    openAssumptions: '校园身份接口和管理员授权字段由集成负责人确认；确认前使用测试会话夹具。目标工程 npm test 必须覆盖全部 AC；本设计文档不是测试已通过的证明。',
    earsByReq: {
      R01: '当学生按日期、楼栋与容量筛选可用实验室时，系统必须仅返回 open=true 且未被 pending/approved 预约占用的实验室，时间按 UTC 存储、按校园时区显示，查询响应 p95 ≤ 500ms。',
      R02: '当学生提交预约且 startAt < endAt 时，系统必须在同一 BEGIN IMMEDIATE 事务内检查冲突后插入，保证 pending 与 approved 预约不重叠；同一 (userId,idempotencyKey) 重复提交必须返回原预约而非新建。',
      R03: '当管理员对 pending 预约作出决策时，系统必须只允许转换到 approved 或 rejected；学生调用审批接口必须被拒绝；rejected 后该时段必须立即可被重新预约。',
      R04: '当学生查看或取消预约时，系统必须只允许访问本人记录；重复取消必须返回同样的 cancelled 结果且只释放资源一次。'
    },
    scenariosByReq: {
      R01: [
        ['实验室 L1 已有一笔 14:00–15:00 的 approved 预约', '学生查询 14:30 的可用实验室', 'L1 不在结果中，相邻的 15:00–16:00 时段仍可见'],
        ['指定楼栋当日所有实验室均为 open=false', '学生提交筛选', '返回空列表与“当日无可用实验室”提示，而非报错或超时']
      ],
      R02: [
        ['学生已用幂等键 k1 成功提交一笔预约', '用同一 k1 再次提交', '返回原预约 id，数据库中预约总数不变'],
        ['某时段仅余 1 个名额，两名不同学生并发提交', '两个请求同时进入事务', '恰有一条成功 201，另一条 409 TIME_CONFLICT，库中仅一条有效预约']
      ],
      R03: [
        ['一笔 pending 预约占用 14:00–15:00', '管理员将其决策为 rejected', '状态变为 rejected，且另一学生可成功预约该时段'],
        ['普通学生持有合法会话', '调用 PATCH /api/reservations/{id}/decision', '返回 403，预约状态不变']
      ],
      R04: [
        ['学生已取消一笔预约', '再次对同一预约取消', '返回 200 cancelled，时段只释放一次，余量正确'],
        ['学生 A 持有合法会话', '尝试读取学生 B 的预约详情', '返回 403，不泄露 B 的任何预约字段']
      ]
    }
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
    openAssumptions: '重复判定字段由用户确认；首版按整行完全一致判定。本设计文档不是测试已通过的证明。',
    earsByReq: {
      R01: '当工具读取 CSV 时，必须仅接受 UTF-8 编码且首行为表头的文件，去除 BOM 后解析；任一行列数与表头不一致时必须终止并报告行号。',
      R02: '当工具对已校验行去重时，必须按整行字符串完全一致判定重复，输出保持首次出现顺序，并给出重复计数。',
      R03: '当工具结束运行时，必须返回稳定退出码：成功 0、参数错误 2、输入错误 3、写入失败 4，并把错误以 JSON 写入 stderr。'
    },
    scenariosByReq: {
      R01: [
        ['输入为含 BOM 的 UTF-8 CSV', '工具解析文件', '去除 BOM 后正确识别表头，不把 BOM 计入首字段名'],
        ['第 5 行字段数少于表头', '工具逐行校验', '终止并以退出码 3 报告行号 5，不产生输出文件']
      ],
      R02: [
        ['输入含 3 条完全重复行', '执行去重', '输出仅保留 1 条且位于首次出现位置，重复计数为 2'],
        ['目标输出文件已存在', '未显式指定 --force 就执行', '不覆盖原文件，返回退出码 4 与提示']
      ],
      R03: [
        ['输入文件不存在', '脚本调用该命令', '退出码为 3，stderr 为 {code,message}，调用方可据此分支处理']
      ]
    }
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

// 自定义 Web 想法的规则演示产物：全部内容都从想法卡字段推导，绝不套用校园预约等内置样例。
function genericWebArtifacts(input) {
  const title = String(input.title || '自定义产品').trim() || '自定义产品';
  const problem = String(input.problem || '').trim() || `${title}的业务问题待补充`;
  const users = String(input.users || '').trim() || '目标用户待确认';
  const value = String(input.value || '').trim() || `提供${title}的核心业务闭环`;
  const constraints = String(input.constraints || '').trim() || 'Node.js 24 + 原生前端，零第三方依赖';
  return {
    facts: [`现状：${problem}`, `目标用户：${users}；期望价值：${value}`],
    assumptions: [`首版范围以想法卡为边界：${constraints}`, '规则演示只生成通用需求结构，具体业务细节仍需在后续阶段由人确认'],
    options: [
      { name: 'A 完整平台', summary: '覆盖全部扩展场景，投入和范围较大' },
      { name: 'B 最小可验证闭环', summary: `先交付${title}的核心操作、校验、展示与重置` },
      { name: '不做', summary: '维持现状，不投入开发' }
    ],
    openQuestions: [{ text: `${title}首版的具体字段和边界由谁确认`, owner: String(input.owner || '事项负责人') }],
    objections: [{ text: '通用规则模板可能遗漏业务细节', reason: '规则演示只搭建可验证闭环，需在真实需求评审中补充' }],
    conclusion: `选择 B：以“${title}”的核心业务闭环作为候选方向。`,
    estimate: '约 2–4 人天（规则演示估算）',
    risks: ['业务规则或输入边界未澄清', '页面状态与核心逻辑不一致', '异常输入缺少明确反馈'],
    proposalAssumptions: ['首版只做单用户本地基本闭环'],
    recommendation: `选择 B：先实现${title}可操作、可验证、可清空的最小版本，不扩展账号、云同步或第三方服务。`,
    hardGates: [{ name: '安全与数据', ok: true }, { name: '技术可行性', ok: true }],
    dimensions: [
      { name: '价值', verdict: '通过', note: `围绕${users}的核心诉求：${value}` },
      { name: '工作量', verdict: '通过', note: '三个小模块，无第三方依赖' },
      { name: '风险', verdict: '通过', note: '首版约束简单明确，风险可控' },
      { name: '时机', verdict: '通过', note: '适合作为人工关口的端到端验证案例' }
    ],
    decision: { outcome: 'Go', owner: '产品负责人（唯一决策人）', due: '首版设计确认前', conditions: [], objection: '需由人确认具体业务规则' },
    technicalUncertainty: '关键技术边界由后续设计规格与实现任务确认。',
    requirements: [
      { id: 'R01', title: `${title}核心业务处理`, role: users, rule: `实现${title}的核心业务：${value}`, data: '业务输入、处理结果与基础状态', api: 'POST /api/core', acceptance: ['AC-01'], priority: 'Must' },
      { id: 'R02', title: '输入校验与错误反馈', role: users, rule: '对缺失、空白或格式不合法的输入给出明确中文错误，不产生错误结果。', data: '输入参数、校验结果与错误信息', api: 'POST /api/core', acceptance: ['AC-02'], deps: ['R01'], priority: 'Must' },
      { id: 'R03', title: '页面操作、结果展示与重置', role: users, rule: `提供与${title}匹配的输入、提交、结果/列表展示和清空复位；提交成功后显示正确结果，异常时显示明确错误。`, data: '页面输入、业务结果、错误提示与初始状态', api: '调用本地业务接口', acceptance: ['AC-03', 'AC-04'], deps: ['R01', 'R02'], priority: 'Must' }
    ],
    acceptanceTexts: {
      'AC-01': `使用有效输入完成${title}的核心业务，并得到正确结果。`,
      'AC-02': '缺失、空白或格式不合法的输入被拒绝并显示明确中文提示，不产生错误结果。',
      'AC-03': `用户在页面填写输入并提交后，页面显示${title}的结果；异常输入显示错误提示。`,
      'AC-04': '点击清空或重置后，页面输入、结果与错误提示恢复初始状态。'
    },
    modules: [
      { id: 'M01', name: '业务规则核心', type: 'library', duty: `实现${title}的核心业务规则与输入校验。`, files: 'src/core.mjs', inputs: '结构化业务输入', outputs: '业务结果或明确错误', deps: [], reqs: ['R01', 'R02'] },
      { id: 'M02', name: '本地业务接口', type: 'backend', duty: '将核心规则接入本机 HTTP 路由并返回一致的 JSON 响应。', files: 'src/index.mjs', inputs: '页面提交的请求数据', outputs: '业务结果或错误响应', deps: ['M01'], reqs: ['R01', 'R02'] },
      { id: 'M03', name: '交互页面', type: 'frontend', duty: '实现输入、提交、结果展示、错误提示与清空复位。', files: 'public/index.html、public/app.js、public/style.css', inputs: '用户操作与接口响应', outputs: '可操作、可验证的 Web 页面', deps: ['M02'], reqs: ['R03'] }
    ],
    interfaces: '本机 HTTP JSON 接口；页面与接口同源，成功返回结构化结果，非法输入返回错误信息。',
    dataModel: `围绕${title}的主题数据：业务输入、处理结果与页面临时状态；首版不引入账号、数据库或外部持久化。`,
    exceptions: '无效 JSON、空值、非法格式或业务规则不满足时返回明确错误；页面显示可理解的中文提示。',
    goals: `为${users}提供${title}的本地网页工具：${value}`,
    roles: users,
    tech: `Node.js 24 ESM + 原生 HTML/CSS/JS，零第三方依赖。${constraints}`,
    openAssumptions: `范围外：账号体系、云同步、支付、历史持久化与外部网络。测试未实际执行不得视为通过。确认前使用测试夹具。`
  };
}

// ---------- 过程产物 ----------
function buildIssues(a) {
  const owners = ['BIZ', 'ARCH / DEV', 'QA', 'UX'];
  return (a.requirements || []).map((r, i) => ({
    id: id2('ISS', i + 1), title: r.title, owner: owners[i % owners.length],
    status: i === 0 ? 'Resolved' : (i === 1 ? 'Discussing' : 'Open'),
    blocker: i === 1 ? (a.openQuestions?.[0]?.text || '待澄清') : '',
    decisionOwner: i === 1 ? 'PO' : '', requirement: r.id
  }));
}

// 每个议题按四轮协议展开；未采纳意见与升级条件单独留痕。
function buildDiscussionRounds(a, cfg) {
  const rounds = [];
  const count = Math.max(1, Math.min(cfg.maxRounds, 5));
  for (let n = 1; n <= count; n++) {
    rounds.push({
      round: n,
      phases: DISCUSSION_PROTOCOL.map((p, i) => ({
        phase: p.phase,
        agents: [['BIZ', 'ARCH', 'DEV', 'UX', 'QA'], ['QA', 'ARCH', 'DEV'], ['MOD', 'BIZ', 'DEV'], ['MOD', 'PO']][i].join(' / '),
        claim: [a.options?.[0]?.summary || '提出候选方案', a.objections?.[0]?.text || '检查边界、依赖与矛盾', a.recommendation || '整合有证据的建议', a.conclusion || '形成当前最优候选'][i],
        evidence: [a.facts?.[0] || '', a.objections?.[0]?.reason || '', a.estimate || '', a.conclusion || ''][i],
        result: ['候选方案与假设已声明', '反对意见附原因留痕', '修订候选并保留取舍理由', '局部共识 / 显式争议'][i]
      })),
      rejected: n === 1 ? [{ opinion: a.options?.[0]?.name || 'A 完整方案', reason: '超出首版范围与投入上限' }] : [],
      escalation: n === count && (a.openQuestions || []).length > 0 ? { to: 'PO', issue: a.openQuestions[0].text, reason: '已达轮次上限，未决项升级裁决' } : null
    });
  }
  return rounds;
}

// 规则演示用的评价维度：只从当前候选内容推导，明确标注为规则演示而非独立模型评价。
export function ruleDimensions(state) {
  const a = state.artifacts || {}, risks = a.risks || state.proposal?.risks || [];
  const open = (state.brief?.openQuestions || []).map(q => q.text).filter(Boolean);
  return [
    { name: '价值', verdict: state.idea.value || state.idea.problem ? '通过' : '待确认', note: `目标用户：${state.idea.users || '未指定'}；${state.idea.value || state.idea.problem || '价值待确认'}` },
    { name: '工作量', verdict: a.estimate || state.proposal?.estimate ? '通过' : '待确认', note: `估算：${a.estimate || state.proposal?.estimate || '待评估'}` },
    { name: '风险', verdict: risks.length ? '有条件通过' : '通过', note: risks.join('；') || '未声明风险' },
    { name: '时机', verdict: open.length ? '待确认' : '通过', note: open.length ? `待澄清：${open.join('；')}` : (state.proposal?.recommendation || '范围已明确') }
  ];
}

// 硬性门槛由当前需求、验收文本和阻断议题实时计算，不再沿用样例里的常量 true。
export function deriveHardGates(state) {
  const reqs = state.requirements || [], a = state.artifacts || {};
  const acceptanceComplete = reqs.length >= 2 && reqs.every(r => r.title && (r.acceptance || []).length > 0 && r.acceptance.every(ac => Boolean(state.acceptanceTexts?.[ac])));
  const boundariesClear = Boolean(String(a.dataModel || '').trim() && String(a.exceptions || '').trim());
  const blockingIssues = (state.issues || []).filter(i => ['Escalated', 'Blocked'].includes(i.status));
  return [
    { name: '需求与验收完整', ok: acceptanceComplete },
    { name: '数据与异常边界明确', ok: boundariesClear },
    { name: '无升级阻断议题', ok: blockingIssues.length === 0 }
  ];
}

// 独立评价（规则演示）：每次评价都基于当前候选重新生成报告，二次核查记录为空白，
// 必须由后续显式签署动作填写；真实 Agent 候选同样走这里，不沿用样例评价。
function buildEvaluationReports(state) {
  const a = state.artifacts || {}, cfg = PROJECT_TYPES[state.type] || PROJECT_TYPES.standard;
  const dims = a.dimensions || state.evaluation?.dimensions || [];
  const sources = [
    ['UV', 'User Value', '价值', a.facts?.[0] || state.idea.problem || '用户痛点来自想法卡'],
    ['TF', 'Technical Feasibility', '技术可行性', a.risks?.[0] || state.proposal?.risks?.[0] || '技术约束来自想法卡'],
    ['PC', 'Product Completeness', '完整性', Object.values(state.acceptanceTexts || {})[0] || '验收覆盖核心流程'],
    ['CR', 'Cost & Risk', '成本与风险', a.estimate || state.proposal?.estimate || '投入为数量级估算']
  ];
  return sources.map(([id, agent, dimension, evidence], i) => ({
    id: id2('EV', i + 1), agentId: id, agent, dimension,
    verdict: dims[i]?.verdict || '待评价',
    evidence,
    hardVeto: false,
    threshold: dimension === '成本与风险' ? '不得超出投入上限' : '硬性否决项为零',
    independence: '未引用其他评价者结论；由规则评价引擎按当前候选生成（演示，非独立模型评价）',
    uncertainty: dimension === '技术可行性' ? (a.technicalUncertainty || '关键技术边界需在 POC 中验证') : '无',
    secondCheck: cfg.secondCheck ? '待技术负责人 / PO 复核签署' : '不适用',
    secondCheckRecord: null,
    note: dims[i]?.note || ''
  }));
}

export function evaluateCandidate(state) {
  const next = JSON.parse(JSON.stringify(state));
  const dims = ruleDimensions(next);
  next.artifacts = { ...next.artifacts, dimensions: dims };
  const hardGates = deriveHardGates(next);
  next.evaluation = { hardGates, dimensions: dims, passed: false };
  next.evaluationReports = buildEvaluationReports(next);
  next.secondChecks = [];
  event(next, 'evaluation.completed', next.stage, next.stage, { reports: next.evaluationReports.length, hardGates: hardGates.length });
  return { ok: true, state: next, message: '已基于当前候选生成 ' + next.evaluationReports.length + ' 份规则演示评价，待履行二次核查签署。' };
}

function change(state, item, from, to, actor, reason, version) {
  state.stateChanges.push({ id: id2('SC', state.stateChanges.length + 1), item, from, to, actor, reason, version: version || state.proposal.version, at: stamp(state.events.length + 1) });
}

function event(state, action, from, to, extra = {}) {
  const n = state.events.length + 1;
  state.events.push({ eventId: id2('EVT', n), ts: stamp(n), itemId: state.id, stage: state.stage, action, actor: extra.actor || '事项负责人 / 人', from, to, ...extra });
  return state;
}

export function createCase(input = {}, options = {}) {
  const sample = input.sample||DEFAULT_SAMPLE_ID;
  const base = SAMPLE_IDEAS[sample] || SAMPLE_IDEAS.campus;
  // 显式空字符串表示用户确实清空了字段，不能回退到样例值掩盖缺失证据。
  const pick = (key) => input[key] !== undefined && input[key] !== null ? input[key] : base[key];
  const idea = {
    id: input.id || base.id,
    title: pick('title'),
    type: PROJECT_TYPES[input.type] ? input.type : (base.type || 'standard'),
    problem: pick('problem'), users: pick('users'), value: pick('value'),
    constraints: pick('constraints'), owner: pick('owner'),
    deliverable: pick('deliverable') || 'web'
  };
  const cfg = PROJECT_TYPES[idea.type] || PROJECT_TYPES.standard;
  const knownSample = Object.hasOwn(SAMPLE_IDEAS, sample);
  const a = idea.deliverable === 'cli' ? genericArtifacts({ ...input, deliverable: 'cli' }) : !knownSample ? genericWebArtifacts(idea) : sample===DEFAULT_SAMPLE_ID ? personalNotesArtifacts() : sample===CALCULATOR_SAMPLE_ID ? calculatorArtifacts() : sample===NOTEPAD_SAMPLE_ID ? notepadArtifacts() : campusArtifacts();
  const requirements = (a.requirements || []).map((r, i) => ({
    ...r,
    value: r.value || (i === 0 ? idea.value : '支撑核心闭环，减少人工返工'),
    priority: r.priority || (i === 0 ? 'Must' : (i === 1 ? 'Must' : 'Should')),
    status: '草稿',
    source: { idea: idea.id, issue: id2('ISS', i + 1), proposal: 'P1', approval: '' }
  }));
  const baseline = options.baseline || (idea.type === 'poc' ? '未建基线（POC）' : id2('BL', 1));
  const state = {
    id: idea.id, title: idea.title, type: idea.type, createdAt: options.at || stamp(0),
    stage: 'intake', round: 0, idea,
    brief: { facts: list(a.facts), assumptions: list(a.assumptions), options: a.options, openQuestions: a.openQuestions, objections: a.objections, conclusion: a.conclusion },
    proposal: { options: a.options, estimate: a.estimate, risks: list(a.risks), assumptions: list(a.proposalAssumptions), recommendation: a.recommendation, version: 'P1', consensus: false, techReviewed: false, poReviewed: false },
    evaluation: { hardGates: [], dimensions: a.dimensions || [], passed: false },
    decision: { ...a.decision, at: null, result: a.decision.conditions?.length ? '附条件批准' : '批准' },
    requirements, acceptanceTexts: a.acceptanceTexts, modules: a.modules,
    artifacts: a, baseline, designVersion: 'D1',
    changeRule: '基线后变更须登记变更请求，分析影响并由正式变更审批人批准；方案级变化回讨论—评价—审批',
    issues: buildIssues(a),
    discussionRounds: buildDiscussionRounds(a, cfg),
    evaluationReports: [],
    approvals: {
      proposal: { status: '待审批', result: '待审批', approver: '', at: null, scope: '建设方案 P1', conditions: [], version: 'P1', objection: a.decision.objection, risks: [] },
      baseline: { status: '待确认', approver: '', at: null, scope: '', conditions: [], version: 'D1', reviewers: {} }
    },
    changeRequests: [], anomalies: [], loops: [], stateChanges: [],
    decisions: [], secondChecks: [], pendingLoops: [], conditionReleases: [],
    artifactStates: { idea: 'Submitted', proposal: 'Draft', issues: {}, requirements: {} },
    trace: [], events: []
  };
  state.issues.forEach(i => { state.artifactStates.issues[i.id] = i.status; });
  state.requirements.forEach(r => { state.artifactStates.requirements[r.id] = '草稿'; });
  state.trace = state.requirements.map((r, i) => ({
    idea: idea.id, issue: id2('ISS', i + 1), proposal: state.proposal.version,
    approval: '', requirement: r.id,
    acceptance: (r.acceptance || []).join('/'), status: '待确认'
  }));
  event(state, 'workflow.created', '-', 'Submitted', { config: idea.type, stages: cfg.stages.length });
  change(state, 'Idea', '-', 'Submitted', '想法发起人', '想法输入');
  return state;
}

// 门检证据指针：每个检查项都指向具体的事件动作或制品字段，避免只有 ✓/○ 却无法复核。
const GATE_DEFAULT_SOURCE = {
  G0: 'Idea Brief（state.idea）· workflow.created 事件',
  G1: 'Issue Board / Discussion Log / Proposal Drafts / Dependency Map（state.issues、state.discussionRounds）',
  GI: 'Consensus Proposal（state.proposal，带 version）· consensus.reviewed 事件',
  G2: 'Evaluation Reports（state.evaluationReports）· evaluation.secondcheck 事件',
  G3: 'Approval Record（state.approvals.proposal）· human.approval / condition.released 事件',
  GD: 'state.artifacts（domainReview / budgetApproved）',
  G4: 'PRD 草案与追踪矩阵（state.trace、state.acceptanceTexts）· prd.drafted 事件',
  EX: 'Requirements Baseline（state.baseline、state.approvals.baseline）· human.confirmation 事件'
};
const GATE_SPECIFIC_SOURCE = [
  [/依赖与冲突初图|依赖与冲突/, 'state.issues[].blocker / state.requirements[].deps'],
  [/关键未知项已标记/, 'state.brief.openQuestions'],
  [/依赖无环/, 'hasCycle(state.requirements) 实时校验结果'],
  [/技术负责人复核|PO 校对业务/, 'consensus.reviewed 事件（techReviewed / poReviewed）'],
  [/二次核查已真实签署/, 'state.secondChecks / evaluationReports[].secondCheckRecord'],
  [/硬性否决项已处理/, 'state.evaluation.hardGates'],
  [/附条件已逐条放行/, 'state.conditionReleases / condition.released 事件'],
  [/退回 \/ 否决未进入 PRD/, 'state.approvals.proposal.result'],
  [/验收标准可观察/, 'state.acceptanceTexts / state.trace[].acceptance'],
  [/追踪矩阵覆盖/, 'state.trace[]'],
  [/冲突与不可测项已标识/, 'state.anomalies（X2 / X6）'],
  [/需求基线已编号|变更规则明确/, 'state.baseline / state.changeRule'],
  [/PO 已确认范围|技术负责人已复核边界|测试负责人已核验验收|用户代表已核实场景/, 'human.confirmation 事件 / state.approvals.baseline.reviewers'],
  [/人工干预|循环轮次|未解决冲突/, 'state.events 人门与回路事件计数']
];
export function gateEvidence(gateId, label) {
  for (const [re, src] of GATE_SPECIFIC_SOURCE) if (re.test(label)) return src;
  return GATE_DEFAULT_SOURCE[gateId] || 'state.events 观测事件';
}

export function gateReport(state, gateId) {
  const cfg = PROJECT_TYPES[state.type] || PROJECT_TYPES.standard;
  const items = [];
  const add = (label, ok) => items.push({ label, ok: Boolean(ok), evidence: gateEvidence(gateId, label) });
  if (gateId === 'G0') {
    add('问题能用一句话说清', state.idea.problem.length >= 10);
    add('目标用户明确', Boolean(state.idea.users));
    add('负责人明确', Boolean(state.idea.owner));
    add('基础需求单元不少于 2 个', state.requirements.length >= 2);
    add('依赖与冲突初图已识别', state.issues.some(i => i.blocker) || state.requirements.some(r => (r.deps || []).length > 0));
    add('关键未知项已标记为待澄清', (state.brief.openQuestions || []).length > 0);
  } else if (gateId === 'G1') {
    add('事实与假设分开记录', state.brief.facts.length >= 2 && state.brief.assumptions.length >= 1);
    add('Issue Board 已建立', state.issues.length > 0);
    add('Discussion Log 按四轮协议留痕', state.discussionRounds.some(r => r.phases.length === 4));
    add('Proposal Drafts 含未采纳意见及原因', state.agentRun?.protocol ? state.agentRun.rounds.every(r=>Array.isArray(r.critiques)) : state.discussionRounds.some(r => r.rejected.length > 0 && r.rejected.every(x => x.reason)));
    add('Dependency Map 有编号关联', state.requirements.some(r => (r.deps || []).length > 0));
    add('议题有结果或显式升级', state.issues.every(i => ['Resolved', 'Escalated', 'Blocked'].includes(i.status)) || state.discussionRounds.some(r => Boolean(r.escalation)));
    add('轮次未超上限', state.discussionRounds.length <= (state.agentRun?.protocol ? 5 : cfg.maxRounds));
    if(state.agentRun?.protocol)add('独立投票共识或人工裁决通过',state.agentRun.stopReason==='converged'||state.agentRun.ruling?.decision==='accept');
  } else if (gateId === 'GI') {
    add('候选方案有唯一版本号', Boolean(state.proposal.version));
    add('已形成共识候选（全局整合）', Boolean(state.proposal.consensus));
    add('范围 / 假设 / 风险可识别', state.proposal.risks.length >= 1 && state.proposal.assumptions.length >= 1);
    add('依赖无环', !hasCycle(state.requirements));
    add('技术负责人复核关键前提', Boolean(state.proposal.techReviewed));
    add('PO 校对业务方向', Boolean(state.proposal.poReviewed));
  } else if (gateId === 'G2') {
    add('四维评价齐全', state.evaluationReports.length === 4);
    add('评价者独立提交', state.evaluationReports.every(r => r.independence.includes('未引用')));
    add('每维有证据与阈值', state.evaluationReports.every(r => r.evidence && r.threshold));
    add('不确定性已标记', state.evaluationReports.every(r => Boolean(r.uncertainty)));
    add('硬性否决项已处理', Array.isArray(state.evaluation.hardGates) && state.evaluation.hardGates.length > 0 && state.evaluation.hardGates.every(g => g.ok));
    add('无否决或退回复核', state.evaluationReports.every(r => !r.hardVeto && !/不通过|否决|退回/.test(r.verdict || '') && r.secondCheckRecord?.conclusion !== '退回'));
    add('评价结论可追溯', state.evaluationReports.every(r => r.id && r.verdict));
    add('二次核查已真实签署', !cfg.secondCheck || state.evaluationReports.every(r => {
      const c = r.secondCheckRecord;
      return Boolean(c && c.reviewer && c.conclusion === '通过' && c.evidence && c.at);
    }));
  } else if (gateId === 'G3') {
    add('审批结果在四种之内', APPROVAL_RESULTS.includes(state.approvals.proposal.result));
    add('批准人明确', Boolean(state.approvals.proposal.approver));
    add('审批范围明确', Boolean(state.approvals.proposal.scope));
    add('审批版本明确', Boolean(state.approvals.proposal.version));
    add('附加条件与剩余风险可见', Array.isArray(state.approvals.proposal.conditions));
    add('附条件已逐条放行', !state.approvals.proposal.conditions?.length || state.approvals.proposal.conditions.every(c => {
      const rel = (state.conditionReleases || []).find(x => x.condition === c && x.status === '已放行');
      return Boolean(rel && rel.approver && rel.evidence);
    }));
    add('退回 / 否决未进入 PRD', !['退回修改', '否决'].includes(state.approvals.proposal.result));
  } else if (gateId === 'GD') {
    const review = state.artifacts?.domainReview, budget = state.artifacts?.budgetApproved;
    add('领域评审已完成', Boolean(review && review.reviewer && review.evidence && review.at && review.conclusion === '通过'));
    add('预算与资源已授权', Boolean(budget && budget.approver && budget.evidence && budget.at));
  } else if (gateId === 'G4') {
    add('每条需求有稳定编号', state.requirements.every(r => /^R\d+$/.test(r.id)));
    add('每条需求有来源与业务价值', state.requirements.every(r => r.source?.idea && r.value));
    add('优先级经 PO 审定', state.requirements.every(r => ['Must', 'Should', 'Could'].includes(r.priority)));
    add('追踪矩阵覆盖 Idea→AC', state.trace.every(t => t.idea && t.issue && t.proposal && t.approval && t.requirement && t.acceptance));
    add('验收标准可观察可验证', state.requirements.every(r => (r.acceptance || []).length > 0 && r.acceptance.every(ac => Boolean(state.acceptanceTexts[ac]))));
    add('冲突与不可测项已标识', (state.anomalies || []).some(x => ['X2', 'X6'].includes(x.type)) || state.brief.openQuestions.length > 0);
    add('范围外事项已写明', /范围外|不实现|不接|不依赖|超出|暂不/.test(state.artifacts.openAssumptions + state.artifacts.goals));
  } else if (gateId === 'EX') {
    add('需求基线已编号', Boolean(state.baseline));
    add('PO 已确认范围与版本', Boolean(state.approvals.baseline.approver));
    add('技术负责人已复核边界', Boolean(state.approvals.baseline.reviewers?.tech));
    add('测试负责人已核验验收', Boolean(state.approvals.baseline.reviewers?.qa));
    add('用户代表已核实场景', Boolean(state.approvals.baseline.reviewers?.user));
    add('变更规则明确', Boolean(state.changeRule));
  }
  const checked = items.filter(i => i.ok).length;
  return { id: gateId, name: GATE_NAMES[gateId] || gateId, items, checked, total: items.length, passed: items.length > 0 && checked === items.length, applicable: cfg.gates.includes(gateId) };
}

function hasCycle(reqs) {
  const seen = new Set();
  const visit = (id, path) => {
    if (path.includes(id)) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    const r = reqs.find(x => x.id === id);
    return (r?.deps || []).some(d => visit(d, [...path, id]));
  };
  return reqs.some(r => visit(r.id, []));
}

export function allGates(state) {
  return ['G0', 'G1', 'GI', 'G2', 'G3', 'GD', 'G4', 'EX'].map(id => gateReport(state, id)).filter(g => g.applicable);
}

const explicitName = value => typeof value === 'string' ? value.trim() : '';

// 阶段 3：共识候选方案由技术负责人与 PO 分别署名校对，不能由 Agent 自行生效，
// 也不再为缺省调用自动填入角色姓名。
export function reviewConsensus(state, { tech, po, note } = {}) {
  const techName = explicitName(tech), poName = explicitName(po);
  if (state.stage !== 'integration') return { ok: false, state, message: '只有在全局整合阶段才能进行技术与 PO 共识校对。' };
  if (!techName || !poName) return { ok: false, state, message: '共识校对必须分别填写技术负责人和产品负责人姓名，不能使用预置姓名。' };
  if (techName === poName) return { ok: false, state, message: '共识校对必须由技术负责人和产品负责人分别署名，不能是同一人。' };
  if (state.proposal.consensus && state.proposal.techReviewed && state.proposal.poReviewed) return { ok: false, state, message: '当前候选已完成共识校对，不能重复覆盖署名。' };
  const next = JSON.parse(JSON.stringify(state));
  next.proposal.techReviewed = techName;
  next.proposal.poReviewed = poName;
  next.proposal.consensus = true;
  change(next, 'Proposal', 'Integrated', 'Integrated', techName + ' / ' + poName, note || '关键技术假设与业务范围已校对');
  event(next, 'consensus.reviewed', 'Integrated', 'Under Evaluation', { tech: techName, po: poName, actor: techName + ' / ' + poName });
  return { ok: true, state: next, message: '共识候选方案 ' + next.proposal.version + ' 已由 ' + techName + ' 与 ' + poName + ' 校对。' };
}

// 阶段 5：人工方案审批（批准 / 附条件批准 / 退回修改 / 否决）。
// 必须处于审批阶段、给出具名审批人与明确结论；既有结论不可被后续调用覆盖。
export function approveProposal(state, { result, approver, conditions, risks } = {}) {
  if (state.stage !== 'approval') return { ok: false, state, message: '只有进入人工方案审批阶段后才能提交审批结论。' };
  if (!APPROVAL_RESULTS.includes(result)) return { ok: false, state, message: '审批结果必须是：' + APPROVAL_RESULTS.join(' / ') };
  const approverName = explicitName(approver);
  if (!approverName) return { ok: false, state, message: '人工方案审批必须填写具名审批人，不能使用默认审批人。' };
  if (state.approvals.proposal.result !== '待审批') return { ok: false, state, message: '当前方案版本已有审批结论（' + state.approvals.proposal.result + '），不得覆盖；如需改变结论请先触发回路返回讨论并重新整合。' };
  if ((PROJECT_TYPES[state.type] || PROJECT_TYPES.standard).gates.includes('GD') && !gateReport(state, 'GD').passed) return { ok: false, state, message: '重大项目必须先完成领域评审与预算/资源授权（GD 门），才能提交方案审批。' };
  const conditionList = Array.isArray(conditions) ? conditions.map(explicitName).filter(Boolean) : [];
  if (result === '附条件批准' && !conditionList.length) return { ok: false, state, message: '附条件批准必须逐条写明附加条件。' };
  const next = JSON.parse(JSON.stringify(state));
  invalidateBaseline(next, approverName, '方案重新审批使旧需求确认失效');
  const at = stamp(next.events.length + 1);
  const decisionId = id2('D', 1);
  const approved = ['批准', '附条件批准'].includes(result);
  next.approvals.proposal = {
    status: result, result, approver: approverName, at,
    scope: next.artifacts.goals, conditions: conditionList, version: next.proposal.version,
    decisionId: approved ? decisionId : null, objection: next.decision.objection, risks: risks || next.proposal.risks
  };
  next.decision = { ...next.decision, result, owner: approverName, conditions: conditionList, at };
  if (approved) {
    next.conditionReleases = [];
    next.requirements.forEach(r => { r.source = { ...(r.source || {}), approval: decisionId }; });
    next.trace.forEach(t => { t.approval = decisionId; });
  }
  change(next, 'Proposal', 'Under Evaluation', result === '退回修改' ? 'Revision Required' : (result === '否决' ? 'Rejected' : 'Approved'), approverName, '人工方案审批 ' + result);
  event(next, 'human.approval', 'Under Evaluation', result, { approver: approverName, result, version: next.proposal.version });
  return { ok: true, state: next, message: '方案审批已由 ' + approverName + ' 记录：' + result + '。' };
}

// 阶段 7：需求确认。必须处于确认阶段、方案已获批准且附条件已放行，
// 四角色分别给出具名确认才形成基线；AI 生成 PRD 不自动生效。
export function confirmBaseline(state, { approver, po, tech, qa, user, conditions } = {}) {
  if (!state || state.type === 'poc') return { ok: false, message: 'POC 不建立需求基线。', state };
  if (state.stage !== 'confirmation') return { ok: false, state, message: '只有在需求确认阶段才能冻结需求基线。' };
  if ((state.pendingLoops || []).some(p => !p.satisfied)) return { ok: false, state, message: '回路结束条件未确认，不得冻结需求基线。' };
  if (!['批准', '附条件批准'].includes(state.approvals.proposal.result)) return { ok: false, state, message: '方案尚未获得人工批准，不能确认需求基线。' };
  const g3 = gateReport(state, 'G3');
  if (!g3.passed) return { ok: false, state, message: 'G3 尚未满足（含附加条件未逐条放行），不能确认需求基线：' + g3.items.filter(i => !i.ok).map(i => i.label).join('、') };
  const failed = allGates(state).filter(g => !['EX','G3'].includes(g.id) && !g.passed);
  if (failed.length) return { ok: false, state, message: '确认前门禁未通过：' + failed.map(g => g.id).join('、') };
  const approverName = explicitName(approver);
  const reviewers = { po: explicitName(po), tech: explicitName(tech), qa: explicitName(qa), user: explicitName(user) };
  if (!approverName) return { ok: false, state, message: '需求基线确认必须填写具名批准人。' };
  if (Object.values(reviewers).some(name => !name)) return { ok: false, state, message: '需求基线确认必须分别填写 PO、技术负责人、测试负责人和用户代表姓名，不能使用默认姓名。' };
  if (new Set(Object.values(reviewers)).size !== 4) return { ok: false, state, message: 'PO、技术、测试、用户代表四个角色必须由四名不同的人分别确认。' };
  const next = JSON.parse(JSON.stringify(state));
  next.approvals.baseline = {
    status: 'Confirmed', approver: approverName,
    at: stamp(next.events.length + 1), scope: next.baseline,
    conditions: conditions || next.decision.conditions, version: next.designVersion, reviewers
  };
  next.trace.forEach(t => { t.status = '已基线'; });
  next.requirements.forEach(r => { r.status = '已基线'; next.artifactStates.requirements[r.id] = '已基线'; change(next, 'Requirement:' + r.id, '待确认', '已基线', approverName, '需求基线确认', next.designVersion); });
  change(next, 'Proposal', 'Approved', 'Approved', approverName, '需求基线 ' + next.baseline + ' 冻结', next.designVersion);
  event(next, 'human.confirmation', 'Under Review', 'Baselined', { approver: approverName, baseline: next.baseline, reviewers });
  event(next, 'requirement.baseline', 'Confirmed', 'Baselined', { baseline: next.baseline, version: next.designVersion });
  const quality = handoffReport(next).find(h => h.id === 'H6');
  if (!quality.passed) return { ok: false, state, message: '确认前交接门禁未通过：' + quality.items.filter(i => !i.ok).map(i => i.label).join('、') };
  return { ok: true, state: next, message: '四角色确认完成，需求基线 ' + next.baseline + ' 冻结。' };
}

export function requestChange(state, { requirementId, reason, impact } = {}) {
  if (!state || state.type === 'poc') return { ok: false, message: 'POC 无需求基线，无需变更请求。', state };
  const next = JSON.parse(JSON.stringify(state));
  const cr = {
    id: id2('CR', next.changeRequests.length + 1),
    requirementId: requirementId || next.requirements[0]?.id || 'R01',
    reason: reason || '基线后用户提出新要求',
    impact: impact || '影响范围待评估；未经批准不得覆盖已确认版本',
    route: (impact || '').includes('方案') ? '回讨论—评价—审批' : '回需求工程并重确认',
    status: '待评估', at: stamp(next.events.length + 1)
  };
  next.changeRequests.push(cr);
  change(next, 'Requirement:' + cr.requirementId, '已基线', '已变更', '变更申请人', cr.reason, next.designVersion);
  event(next, 'change.requested', 'Baselined', 'Change Control', { change: cr.id, requirement: cr.requirementId, route: cr.route });
  return { ok: true, state: next, message: '已登记 ' + cr.id + '（' + cr.route + '），基线未被静默覆盖。' };
}

// 二次核查：从"字符串标记"改为复核人 + 结论 + 证据 + 时间的真实签署动作。
export function performSecondCheck(state, { reportId, reviewer, conclusion = '通过', evidence, source = '人工复核' } = {}) {
  const report = (state.evaluationReports || []).find(r => r.id === reportId || r.agentId === reportId);
  if (!report) return { ok: false, state, message: '评价报告编号不存在。' };
  if (!reviewer || !evidence) return { ok: false, state, message: '二次核查必须给出复核人和复核证据，不能只写一句结论。' };
  if (!['通过', '退回'].includes(conclusion)) return { ok: false, state, message: '复核结论只能是"通过"或"退回"。' };
  const next = JSON.parse(JSON.stringify(state));
  const target = next.evaluationReports.find(r => r.id === report.id);
  const at = stamp(next.events.length + 1);
  const rec = { reportId: target.id, agent: target.agent, reviewer, conclusion, evidence, at, source: explicitName(source) || '人工复核' };
  target.secondCheckRecord = { ...rec };
  target.secondCheck = reviewer + ' 复核：' + conclusion;
  next.secondChecks.push(rec);
  // 出现“退回”结论后，当前评价不再视为通过；必须重新复核为“通过”才可继续。
  next.evaluation.passed = false;
  event(next, 'evaluation.secondcheck', next.stage, next.stage, { report: target.id, reviewer, conclusion, evidence });
  return { ok: true, state: next, message: target.id + ' 二次核查已由 ' + reviewer + ' 签署（' + conclusion + '）。' };
}

// 人工裁决：对事实矛盾 / 讨论不收敛等升级项，由有权限的人给出裁决并记录依据。
export function recordRuling(state, { targetType = 'anomaly', targetId, decider, ruling, basis } = {}) {
  if (!ruling || (targetType !== 'discussion' && !basis)) return { ok: false, state, message: '人工裁决必须写明裁决结论和依据。' };
  const deciderName = explicitName(decider);
  if (!deciderName) return { ok: false, state, message: '人工裁决必须填写具名裁决人。' };
  const next = JSON.parse(JSON.stringify(state));
  const by = deciderName;
  const rec = { id: id2('RUL', next.decisions.length + 1), targetType, targetId: targetId || '全局', decider: by, ruling, basis: basis || '', at: stamp(next.events.length + 1) };
  next.decisions.push(rec);
  const a = next.anomalies.find(x => x.id === targetId);
  if (a) { a.ruling = ruling; a.ruledBy = by; }
  const issue = next.issues.find(i => i.id === targetId);
  if (issue && issue.status === 'Escalated') { issue.status = 'Resolved'; next.artifactStates.issues[issue.id] = 'Resolved'; }
  change(next, targetType + ':' + (targetId || '全局'), '待裁决', '已裁决', by, ruling);
  event(next, 'human.ruling', next.stage, next.stage, { targetId: rec.targetId, decider: by, ruling, basis });
  return { ok: true, state: next, message: '裁决 ' + rec.id + ' 已记录：' + ruling + '。' };
}

// 附条件批准：每条条件都要由批准人给出放行证据，未放行不得进入 PRD。
export function releaseCondition(state, { condition, approver, evidence, action: releaseAction = '放行' } = {}) {
  const conds = state.approvals.proposal.conditions || [];
  if (!conds.length) return { ok: false, state, message: '当前审批没有附加条件。' };
  const matched = conds.find(c => c === condition) || (conds.length === 1 ? conds[0] : null);
  if (!matched) return { ok: false, state, message: '条件不在审批清单内。' };
  if (!approver || !evidence) return { ok: false, state, message: '条件放行必须写明批准人和验证证据。' };
  const next = JSON.parse(JSON.stringify(state));
  const rec = { condition: matched, approver, evidence, action: releaseAction, status: '已放行', at: stamp(next.events.length + 1) };
  next.conditionReleases.push(rec);
  event(next, 'condition.released', next.stage, next.stage, { condition: matched, approver, evidence, releaseAction });
  return { ok: true, state: next, message: '条件已由 ' + approver + ' ' + releaseAction + '：' + matched + '。' };
}

// 回路结束条件确认：回退后必须显式确认"结束条件已达成"才能继续推进。
export function satisfyLoopExit(state, { loopId, evidence, approver } = {}) {
  const pending = (state.pendingLoops || []).find(p => p.loopId === loopId && !p.satisfied);
  if (!pending) return { ok: false, state, message: '没有待确认的 ' + loopId + ' 回路。' };
  if (!evidence || !approver) return { ok: false, state, message: '确认回路结束必须写明证据和确认人。' };
  let met = false, why = '';
  if (loopId === 'A') {
    // A 回路必须真正重新整合：候选重新获得技术/PO 署名共识，且没有升级或阻断议题；
    // 或者已有具名人工裁决记录。不能因为初始数据里没有 Escalated 就自动满足。
    const reIntegrated = Boolean(state.proposal?.consensus && state.proposal?.techReviewed && state.proposal?.poReviewed)
      && (state.issues || []).every(i => !['Escalated', 'Blocked'].includes(i.status));
    met = (state.decisions || []).length > 0 || reIntegrated;
    why = '争议需被具名裁决，或候选重新整合并完成技术/PO 共识校对';
  } else if (loopId === 'B') {
    // 回退时旧评价已全部作废；必须在重新整合后基于当前候选生成新的四维报告，
    // 完成必要的二次核查签署并通过 G2 才算达标。
    met = (state.evaluationReports || []).length === 4 && gateReport(state, 'G2').passed;
    why = '旧评价已作废，需基于当前候选重新评价、签署并通过 G2';
  } else if (loopId === 'C') {
    const baselineState = state.approvals?.baseline?.status;
    met = (state.requirements || []).length > 0 && /修订|复核|确认|可测|重审/.test(evidence)
      && (baselineState === '待重新确认' || (baselineState === 'Confirmed' && Boolean(state.approvals?.baseline?.at && state.approvals?.baseline?.reviewers?.po)));
    why = 'PRD 需修订并复核可测性，并重新完成四角色需求确认';
  }
  if (!met) return { ok: false, state, message: '结束条件未达成：' + pending.end + '（' + why + '）。' };
  const next = JSON.parse(JSON.stringify(state));
  const target = next.pendingLoops.find(p => p === pending || p.loopId === loopId && !p.satisfied);
  target.satisfied = true; target.satisfiedAt = stamp(next.events.length + 1); target.evidence = evidence; target.approver = approver;
  event(next, 'loop.satisfied', next.stage, next.stage, { loop: loopId, evidence, approver, end: target.end });
  const loopRec = next.loops.find(l => l.loop === loopId && !l.satisfiedAt);
  if (loopRec) { loopRec.satisfiedAt = target.satisfiedAt; loopRec.satisfactionEvidence = evidence; }
  return { ok: true, state: next, message: loopId + ' 回路结束条件已确认：' + target.end + '。' };
}

function invalidateBaseline(state, actor, reason) {
  if (state.approvals.baseline.status !== 'Confirmed') return;
  state.approvals.baseline = { ...state.approvals.baseline, status: '待重新确认', approver: '', at: null, reviewers: {} };
  state.requirements.forEach(r => { r.status = '待确认'; state.artifactStates.requirements[r.id] = '待确认'; });
  state.trace.forEach(t => { t.status = '待确认'; });
  change(state, 'Requirement', '已基线', '待确认', actor, reason);
}

// 三条回路真的把阶段退回并使失效的审批/评价/基线作废，而不是只在界面上写一段说明。
export function triggerLoop(state, { loopId, reason, actor } = {}) {
  const loop = LOOPS.find(l => l.id === loopId);
  if (!loop) return { ok: false, state, message: '回路必须是 A / B / C。' };
  const cfg = PROJECT_TYPES[state.type] || PROJECT_TYPES.standard;
  if (!cfg.stages.includes(loop.back)) return { ok: false, state, message: '当前流程裁剪后不含该回路的返回阶段。' };
  const stageIndex = id => cfg.stages.indexOf(id);
  if (stageIndex(state.stage) <= stageIndex(loop.back)) return { ok: false, state, message: '当前阶段不晚于回退目标阶段，无需触发该反馈回路。' };
  const loopActor = explicitName(actor);
  if (!loopActor) return { ok: false, state, message: '触发反馈回路必须填写具名操作人。' };
  const next = JSON.parse(JSON.stringify(state));
  const fromStage = next.stage;
  const record = { id: id2('LP', next.loops.length + 1), loop: loopId, name: loop.name, reason: reason || loop.trigger, back: loop.back, from: fromStage, actor: loopActor, at: stamp(next.events.length + 1) };
  next.loops.push(record);
  next.pendingLoops.push({ loopId, name: loop.name, end: loop.end, reason: record.reason, back: loop.back, from: fromStage, triggeredAt: record.at, satisfied: false });
  next.stage = loop.back;
  invalidateBaseline(next, record.actor, '回路 ' + loopId + ' 使原基线失效');
  if (loop.back === 'discussion') {
    next.proposal.consensus = false;
    next.proposal.techReviewed = false;
    next.proposal.poReviewed = false;
    // 回退后旧评价、二次核查、审批与条件放行全部失效；重新整合后必须重新评价、重新签署。
    next.evaluation = { hardGates: [], dimensions: next.artifacts?.dimensions || [], passed: false };
    next.evaluationReports = [];
    next.secondChecks = [];
    next.approvals.proposal = { ...next.approvals.proposal, status: '待审批', result: '待审批', approver: '', at: null, conditions: [], decisionId: null };
    next.conditionReleases = [];
    next.requirements.forEach(r => { r.source = { ...(r.source || {}), approval: '' }; });
    next.trace.forEach(t => { t.approval = ''; t.status = '待确认'; });
    next.issues.forEach(i => { if (i.status === 'Resolved') { i.status = 'Discussing'; next.artifactStates.issues[i.id] = 'Discussing'; } });
    change(next, 'Proposal', 'Integrated', 'Revision Required', record.actor, record.reason);

  } else {
    // 回路 C 回到需求工程：PRD 需修订并重新确认，旧基线及四角色确认一律撤销。
    const hadBaseline = state.approvals.baseline.status === 'Confirmed';
    next.requirements.forEach(r => { if (['已基线', '评审中', '待确认'].includes(r.status)) { r.status = '待确认'; next.artifactStates.requirements[r.id] = '待确认'; } });
    next.trace.forEach(t => { t.status = '待确认'; });
    next.approvals.baseline = { ...next.approvals.baseline, status: '待重新确认', approver: '', at: null, reviewers: {} };
    change(next, 'Requirement', hadBaseline ? '已基线' : '评审中', '返工', record.actor, record.reason);
  }
  event(next, 'loop.triggered', record.from, loop.back, { loop: loopId, reason: record.reason, actor: record.actor, end: loop.end });
  return { ok: true, state: next, message: loop.name + '已触发，返回' + (STAGES.find(s => s.id === loop.back)?.name || loop.back) + '。' };
}

export function logAnomaly(state, { type, detail, owner } = {}) {
  const def = ANOMALIES.find(x => x.id === type);
  if (!def) return { ok: false, state, message: '异常类型必须是 X1–X8。' };
  const next = JSON.parse(JSON.stringify(state));
  const rec = { id: id2('AN', next.anomalies.length + 1), type, name: def.name, detail: detail || def.name, handling: def.handling, owner: owner || 'Moderator Agent', status: '处理中', at: stamp(next.events.length + 1) };
  next.anomalies.push(rec);
  event(next, 'anomaly.logged', next.stage, next.stage, { anomaly: rec.id, type, detail: rec.detail });
  return { ok: true, state: next, message: '已登记异常 ' + rec.id + '：' + def.name + '。' };
}

export function advance(state) {
  let next = JSON.parse(JSON.stringify(state));
  const cfg = PROJECT_TYPES[next.type] || PROJECT_TYPES.standard;
  const idx = cfg.stages.indexOf(next.stage);
  const current = STAGES.find(s => s.id === next.stage);
  // 回路回退后，结束条件未确认前不得继续推进，防止"回退了但没真正解决就流过"。
  // 回退后允许在触发点之前继续重新讨论、整合和评价；到达原触发阶段后必须先确认结束条件。
  const pending = (next.pendingLoops || []).find(p => {
    if (p.satisfied) return false;
    const fromIndex = cfg.stages.indexOf(p.from);
    return fromIndex < 0 || idx >= fromIndex;
  });
  if (pending) {
    event(next, 'gate.blocked', current.name, current.name, { gate: 'LOOP-' + pending.loopId, missing: [pending.end] });
    return { state: next, ok: false, message: pending.loopId + ' 回路结束条件未确认：' + pending.end + '；请先确认回路结束。' };
  }
  // 附条件批准：条件未逐条放行前不得进入 PRD。
  if (current.id === 'approval' && (next.approvals.proposal.conditions || []).length) {
    const blocked = next.approvals.proposal.conditions.filter(c => !(next.conditionReleases || []).some(x => x.condition === c && x.status === '已放行'));
    if (blocked.length) {
      event(next, 'gate.blocked', 'Approved', '待条件放行', { gate: 'G3', missing: blocked });
      return { state: next, ok: false, message: '方案为附条件批准，条件未放行不得进入 PRD：' + blocked.join('、') };
    }
  }
  // 重大项目专属门：领域评审与预算授权必须有真实记录，并且真正参与推进判断。
  if (current.id === 'approval' && cfg.gates.includes('GD')) {
    const gd = gateReport(next, 'GD');
    if (!gd.passed) {
      event(next, 'gate.blocked', 'Approved', '待领域与资源门', { gate: 'GD', result: 'blocked', missing: gd.items.filter(i => !i.ok).map(i => i.label) });
      return { state: next, ok: false, message: 'GD 未通过：' + gd.items.filter(i => !i.ok).map(i => i.label).join('、') };
    }
  }
  if (current.id === 'confirmation' && next.approvals.baseline.status !== 'Confirmed' && next.type !== 'poc') {
    event(next, 'gate.blocked', 'Under Review', '待人工确认', { gate: 'EX', missing: ['四角色需求确认尚未完成'] });
    return { state: next, ok: false, message: 'PRD 已生成但未确认：请由 PO / 技术 / 测试 / 用户代表完成需求确认，AI 生成不等于基线生效。' };
  }
  if (current.id === 'confirmation' && next.approvals.baseline.status === 'Confirmed') {
    const handoff = handoffStatus(next);
    if (!handoff.ready) {
      event(next, 'gate.blocked', current.name, current.name, { gate: 'HANDOFF', missing: handoff.reasons });
      return { ok: false, state: next, message: '交接门禁未通过：' + handoff.reasons.join('、') };
    }
  }
  const gate = gateReport(next, current.gate);
  if (!gate.passed) {
    event(next, 'gate.blocked', current.name, current.name, { gate: gate.id, result: 'blocked', missing: gate.items.filter(i => !i.ok).map(i => i.label) });
    return { state: next, ok: false, message: gate.id + ' 未通过：' + gate.items.filter(i => !i.ok).map(i => i.label).join('、') };
  }
  event(next, 'gate.check', gate.id, gate.id, { gate: gate.id, result: 'pass' });
  if (idx < 0 || idx >= cfg.stages.length - 1) {
    if (next.type === 'poc') {
      if (!next.events.some(e => e.action === 'poc.completed')) event(next, 'poc.completed', current.id, 'POC Closed', { gate: gate.id, baseline: next.baseline });
      return { state: next, ok: true, message: 'POC 在人工审批后结束，不建立需求基线，也不交接作业 2。' };
    }
    if (next.approvals.baseline.status !== 'Confirmed') {
      event(next, 'gate.blocked', 'Confirmed', '待人工确认', { gate: 'EX', missing: ['四角色需求确认尚未完成'] });
      return { state: next, ok: false, message: 'PRD 已生成但未确认：请由 PO / 技术 / 测试 / 用户代表完成需求确认，AI 生成不等于基线生效。' };
    }
    event(next, 'handoff.ready', 'Baselined', 'Classroom 2', { baseline: next.baseline, version: next.designVersion });
    return { state: next, ok: true, message: '需求基线 ' + next.baseline + ' 已冻结，可导出设计规格并进入课堂作业 2。' };
  }
  const to = cfg.stages[idx + 1];
  // 离场动作：阶段产物状态机按最小状态集推进。
  if (current.id === 'intake') {
    next.artifactStates.idea = 'Decomposed';
    change(next, 'Idea', 'Submitted', 'Decomposed', 'PO / 领域专家', '想法拆解完成');
  } else if (current.id === 'discussion') {
    next.issues.forEach(i => { if (i.status === 'Discussing') { i.status = 'Resolved'; next.artifactStates.issues[i.id] = 'Resolved'; } });
    change(next, 'Proposal', 'Draft', 'Integrated', 'Consensus Agent', '跨议题全局整合');
  } else if (current.id === 'integration') {
    change(next, 'Proposal', 'Integrated', 'Under Evaluation', 'Consensus Agent', '共识候选方案 P1 进入独立评价');
  } else if (current.id === 'evaluation') {
    next.evaluation.passed = true;
    change(next, 'Proposal', 'Under Evaluation', 'Approved', '独立评价 Agent 组', '四维评价达到门槛');
  } else if (current.id === 'approval') {
    next.requirements.forEach(r => { r.status = '评审中'; next.artifactStates.requirements[r.id] = '评审中'; });
  }
  next.stage = to;
  next.round += to === 'discussion' ? 1 : 0;
  if (to === 'discussion') {
    next.artifactStates.idea = 'In Discussion';
    event(next, 'discussion.round', 'Decomposed', 'In Discussion', { round: next.round, maxRounds: cfg.maxRounds, actor: 'Moderator Agent' });
  }
  if (to === 'requirements') event(next, 'prd.drafted', 'Approved', 'Draft', { actor: 'Requirements Agent', matrix: next.trace.length });
  // 进入独立评价阶段时基于当前候选重新生成评价报告；旧报告与旧签署已在回退时作废。
  if (to === 'evaluation') next = evaluateCandidate(next).state;
  event(next, 'stage.advanced', current.id, to, { gate: gate.id });
  return { state: next, ok: true, message: '已进入 ' + (STAGES.find(s => s.id === to)?.name || to) + '。' };
}

// 重大项目专属门 GD：领域评审与预算/资源授权都需要具名人类填写结论与证据。
export function recordDomainReview(state, { reviewer, conclusion = '通过', evidence } = {}) {
  const cfg = PROJECT_TYPES[state?.type] || PROJECT_TYPES.standard;
  if (!cfg.gates.includes('GD')) return { ok: false, state, message: '只有重大项目需要领域评审门。' };
  if (!['evaluation', 'approval'].includes(state.stage)) return { ok: false, state, message: '领域评审只能在独立评价或人工审批阶段提交。' };
  const reviewerName = explicitName(reviewer), proof = explicitName(evidence);
  if (!reviewerName || !proof) return { ok: false, state, message: '领域评审必须填写具名评审人和评审证据。' };
  if (!['通过', '退回'].includes(conclusion)) return { ok: false, state, message: '领域评审结论只能是“通过”或“退回”。' };
  if (state.artifacts?.domainReview?.conclusion === '通过') return { ok: false, state, message: '领域评审已通过并签署，不能重复覆盖。' };
  const next = JSON.parse(JSON.stringify(state));
  next.artifacts = { ...next.artifacts, domainReview: { reviewer: reviewerName, conclusion, evidence: proof, at: stamp(next.events.length + 1), source: '人工签署' } };
  event(next, 'domain.reviewed', next.stage, next.stage, { reviewer: reviewerName, conclusion, evidence: proof });
  return { ok: true, state: next, message: '领域评审已由 ' + reviewerName + ' 签署：' + conclusion + '。' };
}

export function approveProjectBudget(state, { approver, evidence } = {}) {
  const cfg = PROJECT_TYPES[state?.type] || PROJECT_TYPES.standard;
  if (!cfg.gates.includes('GD')) return { ok: false, state, message: '只有重大项目需要预算与资源授权门。' };
  if (!['evaluation', 'approval'].includes(state.stage)) return { ok: false, state, message: '预算授权只能在独立评价或人工审批阶段提交。' };
  const approverName = explicitName(approver), proof = explicitName(evidence);
  if (!approverName || !proof) return { ok: false, state, message: '预算与资源授权必须填写具名批准人和授权依据。' };
  if (state.artifacts?.budgetApproved?.approver) return { ok: false, state, message: '预算与资源授权已签署，不能重复覆盖。' };
  const next = JSON.parse(JSON.stringify(state));
  next.artifacts = { ...next.artifacts, budgetApproved: { approver: approverName, evidence: proof, at: stamp(next.events.length + 1), source: '人工签署' } };
  event(next, 'budget.approved', next.stage, next.stage, { approver: approverName, evidence: proof });
  return { ok: true, state: next, message: '预算与资源已由 ' + approverName + ' 授权。' };
}

// 指标按建议口径，不把 AI 自评当作需求有效性证明。
export function qualityMetrics(state) {
  const reqs = state.requirements || [];
  const pct = (n, d) => d ? Math.round(n / d * 100) + '%' : '0%';
  const unresolved = (state.issues || []).filter(i => ['Escalated', 'Blocked'].includes(i.status)).length
    + (state.brief?.openQuestions || []).filter(q => !q.owner).length
    + (state.anomalies || []).filter(a => a.status !== '已关闭').length;
  const defects = (state.evaluationReports || []).filter(r => r.verdict !== '通过').length + (state.anomalies || []).length;
  const humanActions = (state.events || []).filter(e => ['consensus.reviewed', 'human.approval', 'human.confirmation', 'loop.triggered'].includes(e.action)).length;
  const rework = reqs.filter(r => ['返工', '待澄清'].includes(r.status)).length;
  return [
    ['需求来源可追溯率', pct((state.trace || []).filter(t => t.idea && t.issue && t.proposal && t.approval && t.requirement && t.acceptance).length, reqs.length)],
    ['评审缺陷发现率', pct(defects, reqs.length + (state.evaluationReports || []).length)],
    ['未解决冲突数', String(unresolved)],
    ['需求确认后变更率', pct((state.changeRequests || []).length, reqs.length)],
    ['人工干预次数', String(humanActions)],
    ['方案循环轮次', String((state.loops || []).length + Math.max(0, Number(state.round) || 0) + (state.agentRun?.protocol ? Number(state.agentRun.roundCount) || 0 : 0))],
    ['需求返工率', pct(rework, reqs.length)]
  ];
}

// 双向追踪覆盖：正向看每条需求能否回溯到想法/审批/验收，反向看设计规格里的需求与模块能否回溯到原始需求。
export function traceCoverage(state) {
  const reqs = state.requirements || [], mods = state.modules || [], trace = state.trace || [];
  const acTexts = state.acceptanceTexts || {}, items = [];
  const add = (direction, label, ok) => items.push({ direction, label, ok: Boolean(ok) });
  reqs.forEach(r => {
    const t = trace.find(x => x.requirement === r.id);
    add('正向', r.id + ' 有完整来源链', Boolean(t && t.idea && t.issue && t.proposal && t.approval && t.requirement));
    const acs = r.acceptance || [];
    add('正向', r.id + ' 验收标准可观察且进入追踪链', acs.length > 0 && acs.every(ac => acTexts[ac] && String(t?.acceptance || '').includes(ac)));
  });
  reqs.forEach(r => add('反向', r.id + ' 被至少一个模块承接', mods.some(m => (m.reqs || []).includes(r.id))));
  mods.forEach(m => add('反向', m.id + ' 关联需求均存在', (m.reqs || []).length > 0 && m.reqs.every(id => reqs.some(r => r.id === id))));
  const pct = arr => arr.length ? Math.round(arr.filter(x => x.ok).length / arr.length * 100) + '%' : '0%';
  const forward = items.filter(i => i.direction === '正向'), backward = items.filter(i => i.direction === '反向');
  return {
    items, covered: items.filter(i => i.ok).length, total: items.length,
    percent: pct(items), forwardPercent: pct(forward), backwardPercent: pct(backward),
    gaps: items.filter(i => !i.ok).map(i => i.direction + '：' + i.label),
    passed: items.length > 0 && items.every(i => i.ok)
  };
}

// 七项指标的硬阈值：指标不再只是展示，不达标会拉低交接质量门并写入证据链。
export const METRIC_THRESHOLDS = {
  '需求来源可追溯率': { rule: '= 100%', hard: true, test: v => v === '100%' },
  '评审缺陷发现率': { rule: '观察项，不阻断', hard: false, test: () => true },
  '未解决冲突数': { rule: '= 0', hard: true, test: v => Number(v) === 0 },
  '需求确认后变更率': { rule: '≤ 20%', hard: true, test: v => parseFloat(v) <= 20 },
  '人工干预次数': { rule: '≥ 3', hard: true, test: v => Number(v) >= 3 },
  '方案循环轮次': { rule: '≤ 类型上限 + 2', hard: true, test: (v, cfg) => Number(v) <= cfg.maxRounds + 2 },
  '需求返工率': { rule: '≤ 20%', hard: true, test: v => parseFloat(v) <= 20 }
};

export function metricGate(state) {
  const cfg = PROJECT_TYPES[state.type] || PROJECT_TYPES.standard;
  const items = qualityMetrics(state).map(([name, value]) => {
    const rule = METRIC_THRESHOLDS[name];
    const effective=state.agentRun?.protocol?{...cfg,maxRounds:5}:cfg;
    return { name, value, rule: rule?.rule || '无阈值', hard: Boolean(rule?.hard), ok: rule ? Boolean(rule.test(value, effective)) : true };
  });
  const failures = items.filter(i => i.hard && !i.ok).map(i => i.name + ' ' + i.value + '（要求 ' + i.rule + '）');
  return { items, failures, passed: failures.length === 0 };
}

// 指标趋势：按阶段推进节点给出累计快照与相邻变化，回答「哪一阶段开始失控」。
// 只统计能从观测事件真实累积的量，不对历史状态做事后猜测。
export const METRIC_TREND_KEYS = ['humanActions', 'loops', 'anomaliesOpened', 'anomaliesClosed', 'gatesPassed', 'blocked', 'changes'];
const HUMAN_EVENT_ACTIONS = new Set([
  'consensus.reviewed', 'human.approval', 'human.confirmation', 'evaluation.secondcheck',
  'human.ruling', 'condition.released', 'loop.triggered', 'loop.satisfied'
]);
export function metricTrend(state) {
  const events = state.events || [];
  let human = 0, loops = 0, opened = 0, closed = 0, passed = 0, blocked = 0, changes = 0;
  const snapshots = [];
  const zero = { humanActions: 0, loops: 0, anomaliesOpened: 0, anomaliesClosed: 0, gatesPassed: 0, blocked: 0, changes: 0 };
  events.forEach((e, i) => {
    const a = e.action || '';
    if (HUMAN_EVENT_ACTIONS.has(a)) human++;
    if (a.startsWith('loop.')) loops++;
    if (a === 'anomaly.logged') opened++;
    if (a === 'anomaly.closed') closed++;
    if (a === 'gate.check' && e.result === 'pass') passed++;
    if (a === 'gate.blocked') blocked++;
    if (['requirement.baseline', 'change.requested', 'prd.drafted'].includes(a)) changes++;
    const isStageNode = ['stage.advanced', 'handoff.ready', 'poc.completed'].includes(a) || i === events.length - 1;
    if (isStageNode) snapshots.push({
      index: snapshots.length + 1, eventId: e.eventId, ts: e.ts,
      stage: e.to || e.stage || state.stage, trigger: a,
      humanActions: human, loops, anomaliesOpened: opened, anomaliesClosed: closed,
      gatesPassed: passed, blocked, changes
    });
  });
  const deltas = snapshots.map((s, i) => {
    const prev = i ? snapshots[i - 1] : zero;
    const d = { index: s.index, ts: s.ts, stage: s.stage };
    METRIC_TREND_KEYS.forEach(k => { d[k] = s[k] - prev[k]; });
    return d;
  });
  const first = snapshots[0], last = snapshots[snapshots.length - 1];
  const peak = deltas.reduce((best, d) => (!best || d.blocked > best.blocked) ? d : best, null);
  return {
    snapshots, deltas, current: qualityMetrics(state),
    summary: {
      nodes: snapshots.length,
      humanActions: last?.humanActions || 0, loops: last?.loops || 0,
      anomaliesOpen: (last?.anomaliesOpened || 0) - (last?.anomaliesClosed || 0),
      anomaliesClosed: last?.anomaliesClosed || 0,
      gatesPassed: last?.gatesPassed || 0, blocked: last?.blocked || 0,
      firstAt: first?.ts || '', lastAt: last?.ts || '',
      peakBlockedStage: peak && peak.blocked > 0 ? peak.stage : ''
    }
  };
}

// ---------- 第二层：异常闭环、交接质量门、版本时间轴 ----------

// 异常登记后必须走完「指派 → 处理 → 验证 → 关闭」，不能只登记不处理。
export function assignAnomaly(state, { id, owner } = {}) {
  const rec = (state.anomalies || []).find(a => a.id === id);
  if (!rec) return { ok: false, state, message: '异常编号不存在。' };
  if (rec.status === '已关闭') return { ok: false, state, message: '已关闭的异常不能重复指派。' };
  if (!owner) return { ok: false, state, message: '必须指定处理责任人。' };
  const next = JSON.parse(JSON.stringify(state));
  const target = next.anomalies.find(a => a.id === id);
  target.owner = owner; target.assignee = owner; target.status = '处理中'; target.assignedAt = stamp(next.events.length + 1);
  event(next, 'anomaly.assigned', next.stage, next.stage, { anomaly: id, owner });
  return { ok: true, state: next, message: id + ' 已指派给 ' + owner + '。' };
}

export function resolveAnomaly(state, { id, action, evidence } = {}) {
  const rec = (state.anomalies || []).find(a => a.id === id);
  if (!rec) return { ok: false, state, message: '异常编号不存在。' };
  if (rec.status === '已关闭') return { ok: false, state, message: '异常已关闭，不能再处理。' };
  if (!action) return { ok: false, state, message: '必须写明处理措施。' };
  const next = JSON.parse(JSON.stringify(state));
  const target = next.anomalies.find(a => a.id === id);
  target.action = action; target.evidence = evidence || '待补验证证据';
  target.status = '待验证'; target.resolvedAt = stamp(next.events.length + 1);
  change(next, 'Anomaly:' + id, '处理中', '待验证', target.assignee || target.owner, action);
  event(next, 'anomaly.resolved', next.stage, next.stage, { anomaly: id, action, evidence: target.evidence });
  return { ok: true, state: next, message: id + ' 已记录处理措施，待验证。' };
}

// 按异常类型做专属验证：不仅要"写了验证证据"，还要证明该类异常的根因真的消除了。
function anomalyCloseChecks(state, rec, verification) {
  const gaps = [];
  const text = String(verification || '');
  const evidence = String(rec.evidence || '');
  const action = String(rec.action || '');
  if (rec.type === 'X1') {
    if (!(state.decisions || []).some(d => d.targetId === rec.id) && !/裁决|来源|核对|证据/.test(text + evidence + action))
      gaps.push('X1 需人工裁决记录或来源核对证据');
  } else if (rec.type === 'X2') {
    if (hasCycle(state.requirements)) gaps.push('X2 依赖仍成环，未拆环不得关闭');
    if (!/重排|拆分|取舍|排序|无环/.test(text + evidence + action)) gaps.push('X2 需写明拆环/重排措施');
  } else if (rec.type === 'X3') {
    const cfg = PROJECT_TYPES[state.type] || PROJECT_TYPES.standard;
    if (state.round > cfg.maxRounds && !(state.decisions || []).length) gaps.push('X3 超出讨论轮次上限且无人裁决');
    if (!/轮次|裁决|收敛|升级/.test(text + evidence + action)) gaps.push('X3 需写明收敛或升级裁决');
  } else if (rec.type === 'X4') {
    if (!['否决', '退回修改'].includes(state.approvals.proposal?.result) && !(state.decisions || []).some(d => /否决|退回/.test(d.ruling)))
      gaps.push('X4 需有业务方否决/退回的真实审批记录');
  } else if (rec.type === 'X5') {
    const orphan = (state.requirements || []).filter(r => !r.source?.approval || !r.source?.proposal);
    if (orphan.length) gaps.push('X5 仍有无来源需求：' + orphan.map(r => r.id).join('、'));
    if (!/来源|退回|批准/.test(text + evidence + action)) gaps.push('X5 需写明来源核验措施');
  } else if (rec.type === 'X6') {
    const unobservable = (state.requirements || []).filter(r => (r.acceptance || []).some(ac => !state.acceptanceTexts?.[ac]));
    if (unobservable.length) gaps.push('X6 验收文本仍缺失：' + unobservable.map(r => r.id).join('、'));
    if (!/可观测|可验证|复核|AC-/.test(text + evidence + action)) gaps.push('X6 需写明可观测行为与复核证据');
  } else if (rec.type === 'X7') {
    if (!(state.changeRequests || []).length) gaps.push('X7 未登记变更请求');
    if (!/变更|CR-|授权|审批/.test(text + evidence + action)) gaps.push('X7 需写明变更授权路径');
  } else if (rec.type === 'X8') {
    if (!/脱敏|最小化|权限|安全审查/.test(text + evidence + action)) gaps.push('X8 需写明脱敏 / 最小化访问 / 安全审查');
  }
  return gaps;
}

export function closeAnomaly(state, { id, verifier, verification } = {}) {
  const rec = (state.anomalies || []).find(a => a.id === id);
  if (!rec) return { ok: false, state, message: '异常编号不存在。' };
  if (rec.status !== '待验证') return { ok: false, state, message: '只有处于「待验证」的异常才能关闭。' };
  if (!verification) return { ok: false, state, message: '关闭异常必须给出验证证据，不能仅凭声明。' };
  const gaps = anomalyCloseChecks(state, rec, verification);
  if (gaps.length) {
    const next = JSON.parse(JSON.stringify(state));
    const target = next.anomalies.find(a => a.id === id);
    target.closeBlockedBy = gaps;
    event(next, 'anomaly.closeblocked', next.stage, next.stage, { anomaly: id, type: rec.type, gaps });
    return { ok: false, state: next, message: rec.type + ' 专属校验未通过：' + gaps.join('；') };
  }
  const next = JSON.parse(JSON.stringify(state));
  const target = next.anomalies.find(a => a.id === id);
  target.verifier = verifier || '技术负责人'; target.verification = verification;
  target.status = '已关闭'; target.closedAt = stamp(next.events.length + 1);
  target.closeChecks = '通过';
  change(next, 'Anomaly:' + id, '待验证', '已关闭', target.verifier, '验证通过：' + verification);
  event(next, 'anomaly.closed', next.stage, next.stage, { anomaly: id, verifier: target.verifier, verification, type: rec.type });
  return { ok: true, state: next, message: id + ' 已通过 ' + rec.type + ' 专属校验并关闭。' };
}

// 7 个阶段交接质量门：检查实际状态是否满足 HANDOFFS 的最低质量要求。
export function handoffReport(state) {
  const cfg = PROJECT_TYPES[state.type] || PROJECT_TYPES.standard;
  const items = [];
  const add = (label, ok) => items.push({ label, ok: Boolean(ok) });
  add('想法卡字段完整', Boolean(state.idea.problem && state.idea.users && state.idea.value));
  add('基础需求已编号', state.requirements.every(r => /^R\d+$/.test(r.id)) && state.requirements.length >= 2);
  add('关键未知项可见', (state.brief.openQuestions || []).length > 0);
  const h1 = items.splice(0);

  add('议题看板有状态', state.issues.length > 0 && state.issues.every(i => i.status));
  add('讨论记录含四轮协议', state.discussionRounds.some(r => r.phases.length === 4));
  add('分歧与依赖留痕', state.discussionRounds.some(r => r.rejected.length > 0) && state.requirements.some(r => (r.deps || []).length > 0));
  const h2 = items.splice(0);

  add('候选方案唯一受控版本', Boolean(state.proposal.version));
  add('范围 / 假设 / 风险可识别', state.proposal.risks.length > 0 && state.proposal.assumptions.length > 0);
  add('技术负责人与 PO 已校对', Boolean(state.proposal.techReviewed && state.proposal.poReviewed));
  const h3 = items.splice(0);

  add('四维评价齐全', state.evaluationReports.length === 4);
  add('硬性否决项已处理', state.evaluation.hardGates.every(g => g.ok));
  add('评价结论可追溯', state.evaluationReports.every(r => r.id && r.verdict && r.evidence));
  const h4 = items.splice(0);

  add('审批结果合法且人明确', APPROVAL_RESULTS.includes(state.approvals.proposal.result) && Boolean(state.approvals.proposal.approver));
  add('批准版本与范围明确', Boolean(state.approvals.proposal.version && state.approvals.proposal.scope));
  const h5 = items.splice(0);

  add('追踪矩阵覆盖 Idea→AC', state.trace.every(t => t.idea && t.issue && t.proposal && t.approval && t.requirement && t.acceptance));
  add('验收标准可观察', state.requirements.every(r => (r.acceptance || []).every(ac => Boolean(state.acceptanceTexts[ac]))));
  add('无未关闭的高风险异常', state.anomalies.every(a => a.status === '已关闭'));
  add('双向追踪覆盖率 100%（含反向模块回溯）', traceCoverage(state).passed);
  add('质量指标硬门槛达标', metricGate(state).passed);
  const h6 = items.splice(0);

  add('需求基线已冻结', Boolean(state.approvals.baseline.status === 'Confirmed' && state.approvals.baseline.version === state.designVersion && state.approvals.baseline.approver && state.baseline && !/POC/.test(state.baseline)));
  add('未决项处理方案可见', state.changeRequests.every(c => c.route) && (state.brief.openQuestions || []).every(q => q.owner));
  add('变更规则明确', Boolean(state.changeRule));
  const h7 = items.splice(0);

  const buckets = [h1, h2, h3, h4, h5, h6, h7];
  return HANDOFFS.map((h, i) => {
    const list = buckets[i];
    const checked = list.filter(x => x.ok).length;
    return {
      id: 'H' + (i + 1), from: h.from, artifacts: h.artifacts, quality: h.quality, next: h.next,
      items: list, checked, total: list.length,
      passed: list.length > 0 && checked === list.length,
      // 前 6 个交接点对所有类型适用；最后一个「需求确认 → 开发」在 POC（不建基线）时不适用。
      applicable: i < 6 || cfg.stages.includes('confirmation')
    };
  });
}

// 四条制品状态链的演变时间轴：按时间排序，含版本号、操作者、原因。
export function versionTimeline(state) {
  return (state.stateChanges || []).map(c => ({
    id: c.id, item: c.item, from: c.from, to: c.to,
    actor: c.actor, reason: c.reason, version: c.version, at: c.at
  })).sort((a, b) => a.at.localeCompare(b.at));
}

// 回放分轨：把阶段推进、门检、人门、回路、异常、制品变更分开，复盘时可直接定位。
export const REPLAY_TRACKS = ['阶段推进', '门检', '人门与裁决', '回路', '异常', '制品与变更', '其他'];
export function replayTrack(action) {
  const a = String(action || '');
  if (['workflow.created', 'stage.advanced', 'discussion.round', 'poc.completed', 'handoff.ready'].includes(a)) return '阶段推进';
  if (a.startsWith('gate.')) return '门检';
  if (['consensus.reviewed', 'human.approval', 'human.confirmation', 'evaluation.secondcheck', 'human.ruling', 'condition.released'].includes(a)) return '人门与裁决';
  if (a.startsWith('loop.')) return '回路';
  if (a.startsWith('anomaly.')) return '异常';
  if (['requirement.baseline', 'change.requested', 'prd.drafted'].includes(a) || a.startsWith('state.') || a.startsWith('artifact.')) return '制品与变更';
  return '其他';
}
export function replayTrackSummary(state) {
  const frames = replayFrames(state);
  return REPLAY_TRACKS.map(track => ({ track, count: frames.filter(f => f.track === track).length }));
}

// 第一层：从观测事件生成回放帧，供「事后追溯复盘」逐帧查看当时的门检与人审状态。
export function replayFrames(state) {
  const gates = allGates(state);
  const total = gates.length;
  return (state.events || []).map((e, i) => {
    const upto = state.events.slice(0, i + 1);
    const checks = upto.filter(x => x.action === 'gate.check' && x.result === 'pass');
    const blocked = upto.filter(x => x.action === 'gate.blocked');
    const detail = [
      e.reason ? '原因：' + e.reason : '', e.gate ? '门：' + e.gate + (e.result ? ' ' + e.result : '') : '',
      e.loop ? '回路：' + e.loop : '', e.change ? '变更：' + e.change : '',
      e.anomaly ? '异常：' + e.anomaly : '', e.baseline ? '基线：' + e.baseline : '',
      e.approver ? '批准人：' + e.approver : '',
      (e.missing || []).length ? '缺项：' + e.missing.join('、') : ''
    ].filter(Boolean).join('；');
    return {
      index: i + 1, eventId: e.eventId, ts: e.ts, action: e.action, track: replayTrack(e.action),
      stage: e.stage, from: e.from, to: e.to, actor: e.actor, detail,
      gatesPassed: new Set(checks.map(x => x.gate)).size, gatesTotal: total,
      blockedCount: blocked.length,
      humanCount: upto.filter(x => ['consensus.reviewed', 'human.approval', 'human.confirmation', 'loop.triggered'].includes(x.action)).length
    };
  });
}

// 第一层：一键导出完整证据链（Markdown 或 JSON），交作业无需拼截图。
export function evidenceChain(state, format = 'md') {
  if (format === 'json') {
    return JSON.stringify({
      title: state.title, type: state.type, stage: state.stage, baseline: state.baseline,
      designVersion: state.designVersion, createdAt: state.createdAt,
      metrics: qualityMetrics(state), metricGate: metricGate(state), traceCoverage: traceCoverage(state),
      metricTrend: metricTrend(state), replayTracks: replayTrackSummary(state),
      gates: allGates(state), handoffs: handoffReport(state),
      timeline: versionTimeline(state), replay: replayFrames(state),
      requirements: state.requirements, trace: state.trace, issues: state.issues,
      discussionRounds: state.discussionRounds, evaluationReports: state.evaluationReports,
      approvals: state.approvals, loops: state.loops, anomalies: state.anomalies,
      decisions: state.decisions, secondChecks: state.secondChecks,
      conditionReleases: state.conditionReleases, pendingLoops: state.pendingLoops,
      changeRequests: state.changeRequests, events: state.events
    }, null, 2);
  }
  const gates = allGates(state), handoffs = handoffReport(state), tc = traceCoverage(state), mg = metricGate(state), mt = metricTrend(state);
  const line = (s) => String(s ?? '').replace(/\n/g, ' ');
  return [
    '# ' + state.title + ' · 作业 1 全过程证据链',
    '生成时间：' + state.createdAt + '｜项目类型：' + (PROJECT_TYPES[state.type] || {}).label + '｜当前阶段：' + stageNameOf(state.stage) + '｜设计版本：' + state.designVersion,
    '',
    '## 一、质量指标',
    '| 指标 | 值 |', '| --- | --- |', ...qualityMetrics(state).map(([k, v]) => '| ' + k + ' | ' + v + ' |'),
    '指标阈值判定：' + (mg.passed ? '全部硬门槛达标' : '未达标 → ' + mg.failures.join('；')),
    '双向追踪覆盖率：正向 ' + tc.forwardPercent + '｜反向 ' + tc.backwardPercent + '｜合计 ' + tc.percent + '；缺口 ' + (tc.gaps.join('、') || '无'),
    '指标趋势（按阶段节点累计）：' + (mt.snapshots.length ? mt.snapshots.map(s => s.stage + '（人工 ' + s.humanActions + '｜回路 ' + s.loops + '｜门通过 ' + s.gatesPassed + '｜阻断 ' + s.blocked + '）').join(' → ') : '暂无阶段节点'),
    '回放轨道分布：' + replayTrackSummary(state).map(t => t.track + ' ' + t.count + ' 帧').join('｜'),
    '',
    '## 二、阶段门（' + gates.filter(g => g.passed).length + '/' + gates.length + ' 通过）',
    ...gates.map(g => '- [' + (g.passed ? 'x' : ' ') + '] ' + g.name + '：' + g.items.filter(i => i.ok).length + '/' + g.total + '；缺项 ' + (g.items.filter(i => !i.ok).map(i => i.label).join('、') || '无')),
    '',
    '## 三、阶段交接质量门',
    ...handoffs.map(h => '- [' + (h.passed ? 'x' : ' ') + '] ' + h.id + ' ' + h.from + '：' + h.checked + '/' + h.total + '；' + h.quality + '；下一责任方 ' + h.next),
    '',
    '## 四、讨论过程',
    ...(state.discussionRounds || []).map(r => '- 第 ' + r.round + ' 轮：' + r.phases.map(p => p.phase).join(' → ') + '；未采纳 ' + (r.rejected.map(x => x.opinion + '（' + x.reason + '）').join('、') || '无') + (r.escalation ? '；升级 ' + r.escalation.reason + ' → ' + r.escalation.to : '')),
    '',
    '## 五、独立评价',
    ...(state.evaluationReports || []).map(e => '- ' + e.id + ' ' + e.agent + ' / ' + e.dimension + '：' + e.verdict + '；证据 ' + line(e.evidence) + '；独立性 ' + line(e.independence)),
    '',
    '## 六、人门与批准',
    '- 方案审批：' + state.approvals.proposal.result + '｜批准人 ' + (state.approvals.proposal.approver || '待指定') + '｜版本 ' + state.approvals.proposal.version,
    '- 附加条件放行：' + ((state.approvals.proposal.conditions || []).length ? (state.conditionReleases || []).map(r => r.condition + ' → ' + r.status + '（' + r.approver + '｜' + line(r.evidence) + '）').join('；') : '无附加条件'),
    '- 二次核查签署：' + ((state.secondChecks || []).length ? state.secondChecks.map(c => c.reportId + ' ' + c.reviewer + ' ' + c.conclusion + '（' + line(c.evidence) + '）').join('；') : '当前类型不要求 / 待签署'),
    '- 人工裁决：' + ((state.decisions || []).length ? state.decisions.map(d => d.id + ' ' + d.targetId + '：' + line(d.ruling) + '（' + d.decider + '｜依据 ' + line(d.basis) + '）').join('；') : '无升级裁决'),
    '- 需求确认：' + state.approvals.baseline.status + '｜批准人 ' + (state.approvals.baseline.approver || '待指定') + '｜基线 ' + state.baseline,
    '',
    '## 七、回路与异常闭环',
    ...(state.loops || []).map(l => '- ' + l.id + ' ' + l.name + '：' + line(l.reason) + ' → 返回 ' + l.back + (l.satisfiedAt ? '｜结束条件已确认 ' + line(l.satisfactionEvidence) : '｜结束条件待确认')),
    ...(state.pendingLoops || []).filter(p => !p.satisfied).map(p => '- [ ] ' + p.loopId + ' 回路未闭环：' + line(p.end)),
    ...(state.anomalies || []).map(a => '- ' + a.id + ' ' + a.type + ' ' + a.name + '：' + a.status + '｜责任 ' + a.owner + '｜处理 ' + line(a.action || '待处理') + '｜验证 ' + line(a.verification || '待验证') + (a.status === '已关闭' ? '｜' + a.type + ' 专属校验通过' : '') + (a.closeBlockedBy?.length ? '｜关闭受阻 ' + a.closeBlockedBy.join('、') : '')),
    '',
    '## 八、制品版本演变时间轴',
    ...versionTimeline(state).map(c => '- ' + c.at + '｜' + c.id + ' ' + c.item + '：' + c.from + ' → ' + c.to + '｜版本 ' + c.version + '｜操作者 ' + c.actor + '｜' + line(c.reason)),
    '',
    '## 九、观测事件（' + state.events.length + ' 条，可逐帧回放）',
    ...replayFrames(state).map(f => '- ' + f.index + '. ' + f.ts + '｜轨道 ' + f.track + '｜' + f.action + '｜' + f.from + ' → ' + f.to + '｜门 ' + f.gatesPassed + '/' + f.gatesTotal + '｜' + f.detail),
    '',
    '## 十、需求追踪与基线后变更',
    ...state.trace.map(t => '- ' + t.idea + ' → ' + t.issue + ' → ' + t.proposal + ' → ' + t.approval + ' → ' + t.requirement + ' → ' + t.acceptance + '：' + t.status),
    ...(state.changeRequests || []).map(c => '- ' + c.id + ' ' + c.requirementId + '：' + line(c.reason) + '｜路由 ' + c.route + '｜状态 ' + c.status),
    ''
  ].join('\n');
}

function stageNameOf(id) {
  const s = STAGES.find(x => x.id === id);
  return s ? s.name : (id || '-');
}

export function handoffStatus(state) {
  const reasons = [];
  if (state.type === 'poc') reasons.push('POC 不建立需求基线');
  if (state.stage !== 'confirmation') reasons.push('尚未到需求确认阶段');
  if (state.approvals.baseline.status !== 'Confirmed') reasons.push('需求基线未确认');
  if (state.approvals.baseline.version !== state.designVersion) reasons.push('确认版本已失效');
  if (state.trace.some(t => t.status !== '已基线') || state.requirements.some(r => r.status !== '已基线')) reasons.push('需求追踪未冻结');
  if ((state.pendingLoops || []).some(p => !p.satisfied)) reasons.push('回路结束条件待确认');
  reasons.push(...allGates(state).filter(g => !g.passed).map(g => g.id + ' 未通过'));
  reasons.push(...handoffReport(state).filter(h => h.applicable && !h.passed).map(h => h.id + ' 未通过'));
  return { ready: reasons.length === 0, reasons };
}

export function toDesignSpec(state, { handoff = false } = {}) {
  const status = handoffStatus(state);
  if (handoff && !status.ready) throw new Error('不能交接作业 2：' + status.reasons.join('、'));
  const a = state.artifacts, r = state.requirements;
  const reqText = r.map(x => {
    const ears = a.earsByReq?.[x.id] || '';
    const scenarios = a.scenariosByReq?.[x.id] || [];
    const scenarioLines = scenarios.flatMap((sc, i) => [
      '- 场景' + (i + 1) + ' GIVEN：' + sc[0],
      '- 场景' + (i + 1) + ' WHEN：' + sc[1],
      '- 场景' + (i + 1) + ' THEN：' + sc[2]
    ]);
    return [
      x.id + ' ' + x.title + '：' + x.rule + (x.deps?.length ? '。依赖 ' + x.deps.join('、') : ''),
      '- 角色：' + x.role,
      '- 业务价值：' + (x.value || ''),
      '- 优先级：' + (x.priority || 'Should'),
      '- 状态：' + (x.status || '草稿'),
      '- 规则：' + x.rule,
      '- 数据：' + x.data,
      '- 接口：' + x.api,
      '- 验收：' + x.acceptance.join('、'),
      ...(ears ? ['- EARS：' + ears] : []),
      ...scenarioLines
    ].join('\n');
  }).join('\n\n');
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
  const depText = (state.issues || []).map(i => '- ' + i.id + ' ' + i.title + '（' + i.status + '，责任 ' + i.owner + '）→ ' + i.requirement).join('\n');
  const evalText = (state.evaluationReports || []).map(e => '- ' + e.id + ' ' + e.agent + ' / ' + e.dimension + '：' + e.verdict + '；证据：' + e.evidence + '；独立性：' + e.independence).join('\n');
  const protocolText = (state.discussionRounds || []).map(rd => '- 第 ' + rd.round + ' 轮：' + rd.phases.map(p => p.phase).join(' → ') + '；未采纳：' + (rd.rejected.map(x => x.opinion + '（' + x.reason + '）').join('、') || '无')).join('\n');
  const approvalText = '方案审批：' + (state.approvals?.proposal?.result || '待审批') + '（' + (state.approvals?.proposal?.approver || '未指定') + '，版本 ' + (state.approvals?.proposal?.version || '-') + '）；需求确认：' + (state.approvals?.baseline?.status || '待确认') + '（' + (state.approvals?.baseline?.approver || '未指定') + '）。';
  const changeText = (state.changeRequests || []).map(c => '- ' + c.id + ' ' + c.requirementId + '：' + c.reason + '；影响：' + c.impact + '；路由：' + c.route + '；状态：' + c.status).join('\n') || '- 无基线后变更请求。';
  const loopText = (state.loops || []).map(l => '- ' + l.id + ' ' + l.name + '：' + l.reason + ' → 返回 ' + l.back).join('\n') || '- 未触发反馈回路。';
  return [
    '# ' + state.title + '设计规格',
    '设计版本：' + state.designVersion,
    '需求基线：' + (status.ready ? state.baseline : '未确认（草稿）'),
    '交接状态：' + (status.ready ? '门禁通过（规则演示）' : '草稿，仅供评审；' + status.reasons.join('、')),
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
    '讨论协议：\n' + protocolText,
    '',
    '独立评价：\n' + evalText,
    '',
    approvalText,
    '',
    '反馈回路：\n' + loopText,
    '',
    '基线后变更：\n' + changeText,
    '',
    '## 待确认假设',
    a.openAssumptions + ' 方案决策：' + state.decision.outcome + '；条件：' + (state.decision.conditions.join('；') || '无') + '；变更规则：' + state.changeRule + '。',
    '',
    '## PRD 草案（按建议目录）',
    '（以下为目录索引，非新增需求；条目内容见上文对应章节。）',
    '- 1 产品背景与目标：' + a.goals,
    '- 2 用户与场景：' + a.roles + '；' + (state.brief.facts[0] || ''),
    '- 3 范围内与范围外：范围内为 ' + (state.proposal.recommendation || '') + '；范围外为 ' + a.openAssumptions,
    '- 4 整体方案摘要：' + (state.proposal.consensus ? '共识候选方案 ' + state.proposal.version : '候选方案 ' + state.proposal.version) + '；投入 ' + a.estimate,
    '- 5 功能条目索引：' + r.map(x => x.id + ' ' + x.title).join('、'),
    '- 6 非功能约束：' + (state.idea.constraints || '') + '；风险 ' + state.proposal.risks.join('、'),
    '- 7 业务规则：' + r.map(x => x.rule).join('；'),
    '- 8 外部依赖：' + a.openAssumptions,
    '- 9 风险与假设：' + state.proposal.risks.join('、') + '；' + state.brief.assumptions.join('、'),
    '- 10 验收原则：每条需求须有可观察验收条件，见上文验收标准章节。',
    '- 11 版本与变更记录：' + state.designVersion + '；' + state.baseline + '；' + changeText.replace(/\n/g, ' '),
    ''
  ].join('\n');
}
