// Rule-based planning engine, version 2: structured specs + explicit agent roster.
export const AGENT_DEFINITIONS = [
  {
    id: 'agent-pm', name: '项目经理 Agent', role: '项目经理', shortName: 'PM', color: '#6b7f58',
    responsibility: '维护交付范围、里程碑、依赖关系和最终交付说明。',
    capabilities: ['计划拆解', '范围管理', '交付整理'],
  },
  {
    id: 'agent-arch', name: '架构 Agent', role: '架构师', shortName: 'AR', color: '#8975a4',
    responsibility: '定义模块边界、数据模型、接口契约与关键技术决策。',
    capabilities: ['架构设计', '数据建模', '接口契约'],
  },
  {
    id: 'agent-be', name: '后端 Agent', role: '后端开发', shortName: 'BE', color: '#5f9675',
    responsibility: '实现业务规则、服务端接口、数据持久化和权限校验。',
    capabilities: ['服务端', '数据持久化', '业务规则'],
  },
  {
    id: 'agent-fe', name: '前端 Agent', role: '前端开发', shortName: 'FE', color: '#6f8fb9',
    responsibility: '实现用户流程、页面状态、交互反馈和 API 对接。',
    capabilities: ['客户端', '交互状态', '接口联调'],
  },
  {
    id: 'agent-qa', name: '测试 Agent', role: '测试工程师', shortName: 'QA', color: '#b1985f',
    responsibility: '验证功能、异常、边界、非功能约束和需求覆盖。',
    capabilities: ['测试设计', '验收验证', '缺陷分析'],
  },
  {
    id: 'agent-review', name: '审查 Agent', role: '质量审查', shortName: 'RV', color: '#927d63',
    responsibility: '独立检查质量门槛、风险项、证据完整性和返工条件。',
    capabilities: ['质量复核', '风险评估', '证据审计'],
  },
];

export const DEFAULT_CONFIG = { granularity: 'standard', template: 'parallel', concurrency: 3, quality: 'standard' };

export const SAMPLES = {
  social: { title: '轻聊 · 即时通讯产品', text: `# 轻聊 即时通讯产品设计规格

## 产品目标
为小型团队提供即时沟通与联系人管理。

## 用户角色
普通用户、群组管理员、平台运营人员。

## 功能需求
R01 用户注册与登录：支持手机号注册、验证码登录和退出。
- 角色：普通用户
- 规则：手机号唯一，验证码只能使用一次，登录失败不得暴露账号是否存在。
- 数据：用户账号、登录会话
- 接口：POST /auth/register、POST /auth/login、POST /auth/logout
- 验收：有效账号可以登录；错误验证码被拒绝；用户可以看到失败原因。

R02 联系人管理：支持搜索用户、发送好友申请、同意申请与删除联系人。
- 依赖：R01
- 角色：普通用户
- 规则：不能添加自己为好友；重复申请应被合并或拒绝。
- 数据：联系人关系、好友申请
- 接口：GET /users/search、POST /friend-requests、PATCH /friend-requests/{id}
- 验收：好友申请可以发送和处理；删除后不再出现在联系人列表。

R03 单人聊天：好友之间发送文字消息，支持历史记录和未读提示。
- 依赖：R01、R02
- 角色：普通用户
- 规则：只有好友可以发送消息；消息按时间排序；未读数在打开会话后清零。
- 数据：会话、消息、未读状态
- 接口：GET /messages、POST /messages、PATCH /conversations/{id}/read
- 验收：双方可以收发文字消息；断线重连后历史记录仍可读取；未读数正确更新。

R04 群组会话：支持创建群组、邀请联系人、发送群消息和退出群组。
- 依赖：R02
- 角色：普通用户、群组管理员
- 规则：只有群成员可以发消息；管理员可以移除成员；退出后不再接收新消息。
- 数据：群组、群成员、群消息
- 接口：POST /groups、POST /groups/{id}/members、POST /groups/{id}/messages
- 验收：群组创建和邀请成功；退出后权限立即失效；群消息只对当前成员可见。

## 非功能约束
保护用户隐私；服务端校验访问权限；聊天记录持久化；关键接口响应时间小于 500ms。

## 验收标准
登录、联系人、单聊和群聊的主流程均可完成。
权限、异常输入和断线恢复均有可验证结果。` },
  notes: { title: '拾光 · 内容分享社区', text: `# 拾光 内容分享社区设计规格

## 产品目标
让用户记录生活、分享图文并发现感兴趣的内容。

## 用户角色
内容创作者、普通浏览者、内容审核员。

## 功能需求
R01 账号与个人主页：支持邮箱注册、登录和个人资料修改。
- 角色：内容创作者、普通浏览者
- 规则：邮箱唯一；用户只能修改自己的资料。
- 数据：用户账号、个人资料
- 接口：POST /accounts、POST /sessions、PATCH /profiles/{id}
- 验收：注册登录成功；越权修改被拒绝；资料修改后立即生效。

R02 图文发布：支持编辑标题、正文和图片，发布或删除自己的笔记。
- 依赖：R01
- 角色：内容创作者
- 规则：只能删除自己的笔记；图片大小和格式必须符合约束。
- 数据：笔记、图片资源
- 接口：POST /notes、DELETE /notes/{id}
- 验收：可以发布图文笔记；非法图片被拒绝；删除后列表不再显示。

R03 内容发现：支持笔记列表、关键词搜索和标签筛选。
- 依赖：R02
- 角色：普通浏览者
- 规则：搜索结果只包含已发布内容；分页结果稳定。
- 数据：笔记索引、标签
- 接口：GET /notes、GET /search
- 验收：列表、搜索和标签筛选结果正确；空结果有明确反馈。

R04 社区互动：支持点赞、收藏和评论，防止重复点赞。
- 依赖：R01、R02
- 角色：普通浏览者
- 规则：同一用户对同一笔记只能点赞一次；评论不能为空。
- 数据：点赞、收藏、评论
- 接口：POST /notes/{id}/likes、POST /notes/{id}/comments
- 验收：互动状态持久化；重复点赞不会重复计数；非法评论被拒绝。

## 非功能约束
图片限制大小和格式；内容访问需要权限校验；个人信息持久化。

## 验收标准
创作、发现和互动主流程均可完成；权限和异常输入均有验证证据。` }
};

const FUNCTIONAL_SECTION = /功能需求|功能设计|核心功能|功能列表|功能规格|功能说明|需求列表|功能模块|用户故事/;
const SECTION_HEADING = /^(用户角色|角色|干系人|用户群体|产品目标|项目目标|背景|目标|风险|业务规则|规则|数据对象|数据模型|数据结构|数据设计|接口需求|接口设计|接口|API|验收标准|验收条件|测试标准|非功能约束|非功能需求|技术约束|质量属性|约束|范围外|非目标|不包含|范围)[:：]?$/i;
const SECTION_RULES = [
  ['outOfScope', /范围外|非目标|不包含|不做/],
  ['actors', /用户角色|角色|干系人|用户群体/],
  ['goals', /产品目标|项目目标|背景|目标/],
  ['risks', /风险/],
  ['businessRules', /业务规则|规则/],
  ['dataObjects', /数据对象|数据模型|数据结构|数据设计/],
  ['interfaces', /接口需求|接口设计|接口|API/i],
  ['acceptanceCriteria', /验收标准|验收条件|测试标准/],
  ['constraints', /非功能|技术约束|质量属性|约束/],
  ['scope', /范围/],
];

function splitList(value) {
  return String(value || '').split(/[、,，;；]/).map(x => x.trim().replace(/[。；;]+$/, '')).filter(Boolean);
}

function stripListMarker(value) {
  return String(value || '').replace(/^[-*•]\s+/, '').replace(/^\d+[.、．]\s+/, '').trim();
}

function sectionKey(name) {
  const normalized = String(name || '').replace(/^#+\s*/, '').replace(/[:：]\s*$/, '').trim();
  for (const [key, pattern] of SECTION_RULES) if (pattern.test(normalized)) return key;
  return '';
}

function extractDependencies(text) {
  const match = String(text || '').match(/(?:依赖(?:于)?|前置需求|前置任务)\s*[:：]?\s*([^。；;\n]+)/i);
  return match ? [...new Set((match[1].match(/R\d+/gi) || []).map(x => x.toUpperCase()))] : [];
}

function requirementFromLine(raw) {
  const match = raw.match(/^(?:#{1,6}\s*)?\[?(R\d+)\]?\s*(?:[：:、.\-—]\s*)?(.+)$/i);
  if (!match) return null;
  const content = match[2].trim();
  if (!content) return null;
  return {
    id: match[1].toUpperCase(),
    content,
    title: content.split(/[：:]/)[0].trim().slice(0, 40),
  };
}

export function parseSpec(text, fallbackTitle = '未命名产品') {
  if (typeof text !== 'string' || text.trim().length < 25) throw new Error('请补充设计规格：至少写明产品目标与一项具体功能。');
  const lines = text.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const title = (lines.find(x => /^#\s+/.test(x)) || '').replace(/^#+\s*/, '').replace(/设计规格.*$/, '').trim() || fallbackTitle;
  const entries = [];
  const constraints = [];
  const goals = [];
  const actors = [];
  const businessRules = [];
  const dataObjects = [];
  const interfaces = [];
  const acceptanceCriteria = [];
  const risks = [];
  const scope = [];
  const outOfScope = [];
  let section = '';
  let current = null;

  const appendUnique = (target, values) => {
    for (const value of values) {
      const item = String(value || '').trim();
      if (item && !target.includes(item)) target.push(item);
    }
  };

  const attachDetail = (requirement, key, value) => {
    const item = String(value || '').trim();
    if (!item) return;
    if (key === 'actor') requirement.actor = item;
    else if (key === 'priority') requirement.priority = /P[0-2]/i.test(item) ? item.toUpperCase().match(/P[0-2]/)[0] : item;
    else if (key === 'businessRules') appendUnique(requirement.businessRules, splitList(item));
    else if (key === 'dataObjects') appendUnique(requirement.dataObjects, splitList(item));
    else if (key === 'interfaces') appendUnique(requirement.interfaces, splitList(item));
    else if (key === 'acceptanceCriteria') appendUnique(requirement.acceptanceCriteria, splitList(item));
    else if (key === 'risks') appendUnique(requirement.risks, splitList(item));
    else if (key === 'dependencies') appendUnique(requirement.dependencies, extractDependencies(`依赖：${item}`));
    else requirement.details.push(item);
    appendUnique(requirement.dependencies, extractDependencies(item));
  };

  const addRequirement = (id, content, source) => {
    const requirement = {
      id: id.toUpperCase(),
      title: content.split(/[：:]/)[0].trim().slice(0, 40),
      text: content.trim(),
      story: content.trim(),
      actor: '',
      priority: 'P1',
      dependencies: extractDependencies(content),
      businessRules: [],
      dataObjects: [],
      interfaces: [],
      acceptanceCriteria: [],
      risks: [],
      details: [],
      source: source.trim(),
    };
    entries.push(requirement);
    current = requirement;
    return requirement;
  };

  const attachGlobal = (key, value) => {
    const values = splitList(value);
    if (key === 'actors') appendUnique(actors, values);
    else if (key === 'goals') appendUnique(goals, values);
    else if (key === 'businessRules') appendUnique(businessRules, values);
    else if (key === 'dataObjects') appendUnique(dataObjects, values);
    else if (key === 'interfaces') appendUnique(interfaces, values);
    else if (key === 'acceptanceCriteria') appendUnique(acceptanceCriteria, values);
    else if (key === 'constraints') appendUnique(constraints, values);
    else if (key === 'risks') appendUnique(risks, values);
    else if (key === 'scope') appendUnique(scope, values);
    else if (key === 'outOfScope') appendUnique(outOfScope, values);
  };

  for (const raw of lines) {
    const req = requirementFromLine(raw);
    if (req) {
      addRequirement(req.id, req.content, raw);
      section = '功能需求';
      continue;
    }

    if (/^#{1,6}\s+/.test(raw)) {
      const heading = raw.replace(/^#+\s*/, '').trim();
      section = heading;
      if (!FUNCTIONAL_SECTION.test(heading)) current = null;
      continue;
    }

    const plainHeading = raw.replace(/[:：]\s*$/, '').trim();
    if (!/^[-*•]/.test(raw) && (FUNCTIONAL_SECTION.test(plainHeading) || SECTION_HEADING.test(plainHeading))) {
      section = plainHeading;
      if (!FUNCTIONAL_SECTION.test(plainHeading)) current = null;
      continue;
    }

    const value = stripListMarker(raw);
    if (!value) continue;

    const typed = value.match(/^(角色|用户角色|规则|业务规则|数据|数据对象|接口|API|验收|验收标准|风险|优先级|依赖)\s*[:：]\s*(.+)$/i);
    if (current && typed) {
      const label = typed[1].toLowerCase();
      const key = ['角色', '用户角色'].includes(label) ? 'actor'
        : ['规则', '业务规则'].includes(label) ? 'businessRules'
          : ['数据', '数据对象'].includes(label) ? 'dataObjects'
            : ['接口', 'api'].includes(label) ? 'interfaces'
              : '验收'.includes(label) || label === '验收标准' ? 'acceptanceCriteria'
                : label === '风险' ? 'risks'
                  : label === '优先级' ? 'priority' : 'dependencies';
      attachDetail(current, key, typed[2]);
      continue;
    }

    if (current && /^依赖\s*/.test(value)) {
      attachDetail(current, 'dependencies', value.replace(/^依赖\s*[:：]?\s*/, ''));
      continue;
    }

    if (current) {
      attachDetail(current, 'details', value);
      continue;
    }

    if (FUNCTIONAL_SECTION.test(section)) {
      if (value.length >= 6) {
        const autoId = `R${String(entries.length + 1).padStart(2, '0')}`;
        addRequirement(autoId, value, raw);
      }
      continue;
    }

    const key = sectionKey(section);
    if (key) attachGlobal(key, value);
  }

  if (!entries.length) throw new Error('未识别到功能需求。请添加“## 功能需求”，并写“R01 功能名称：需求说明”，可在下方用“- 规则：”“- 验收：”补充细节。');
  if (entries.length > 20) throw new Error('当前原型单次支持 20 项功能需求，请拆分规格后重试。');
  if (new Set(entries.map(x => x.id)).size !== entries.length) throw new Error('需求编号重复，请为每项需求设置唯一编号。');

  const ids = new Set(entries.map(x => x.id));
  for (const requirement of entries) {
    for (const dependency of requirement.dependencies) {
      if (!ids.has(dependency)) throw new Error(`${requirement.id} 引用了不存在的需求 ${dependency}。`);
    }
    if (!requirement.actor && actors.length) requirement.actor = actors[0];
    if (!requirement.acceptanceCriteria.length && acceptanceCriteria.length) {
      requirement.acceptanceCriteria = [...acceptanceCriteria];
    }
  }

  validateTasks(entries.map(r => ({ id: r.id, deps: r.dependencies, hours: 1 })));
  for (const requirement of entries) {
    appendUnique(businessRules, requirement.businessRules);
    appendUnique(dataObjects, requirement.dataObjects);
    appendUnique(interfaces, requirement.interfaces);
    appendUnique(risks, requirement.risks);
  }

  const detailSlots = entries.length * 5;
  const detailFilled = entries.reduce((sum, r) => sum
    + (r.actor ? 1 : 0)
    + (r.businessRules.length ? 1 : 0)
    + (r.dataObjects.length ? 1 : 0)
    + (r.interfaces.length ? 1 : 0)
    + (r.acceptanceCriteria.length ? 1 : 0), 0);
  const globalSlots = [
    ['用户角色', actors.length], ['业务规则', businessRules.length], ['数据对象', dataObjects.length],
    ['接口需求', interfaces.length], ['非功能约束', constraints.length], ['验收标准', acceptanceCriteria.length],
  ];
  const globalFilled = globalSlots.filter(([, count]) => count > 0).length;
  const score = Math.round(((globalFilled / globalSlots.length) * 0.4 + (detailFilled / Math.max(1, detailSlots)) * 0.6) * 100);
  const missing = globalSlots.filter(([, count]) => !count).map(([name]) => name);

  return {
    schemaVersion: 2,
    title,
    product: { goals, actors, scope, outOfScope },
    requirements: entries,
    constraints,
    businessRules,
    dataObjects,
    interfaces,
    acceptanceCriteria,
    risks,
    original: text,
    quality: { score, missing },
  };
}

export function decompose(spec, inputConfig = {}) {
  const config = { ...DEFAULT_CONFIG, ...inputConfig };
  const tasks = [];
  const agentByRole = new Map(AGENT_DEFINITIONS.map(agent => [agent.role, agent]));
  const ownerForRole = role => (agentByRole.get(role) || agentByRole.get('后端开发')).id;
  const add = (title, role, kind, deps, hours, requirementIds, description, deliverable, acceptance, rationale = '') => {
    const id = `T${String(tasks.length + 1).padStart(2, '0')}`;
    const ownerAgentId = ownerForRole(role);
    const inputArtifacts = deps.map(dep => tasks.find(task => task.id === dep)?.deliverable).filter(Boolean);
    tasks.push({
      id, title, role, kind, deps: [...deps], hours,
      requirementIds: [...new Set(requirementIds)], description,
      deliverable, acceptance, ownerAgentId, inputArtifacts,
      outputArtifacts: [deliverable],
      reviewAgentIds: kind === 'qa' || kind === 'review' ? ['agent-review'] : [],
      rationale: rationale || `基于 ${requirementIds.join('、') || '项目范围'} 生成 ${kind} 任务。`,
      evidence: [],
      evidenceStatus: 'missing',
      designState: 'modeled',
    });
    return id;
  };

  const all = spec.requirements.map(r => r.id);
  const structuredFacts = [
    ...spec.businessRules.map(x => `规则：${x}`),
    ...spec.dataObjects.map(x => `数据：${x}`),
    ...spec.interfaces.map(x => `接口：${x}`),
  ].join('；');
  const architecture = add(
    '确认架构与数据模型', '架构师', 'design', [], 4, all,
    `梳理「${spec.title}」的模块边界、核心实体与接口约定。${structuredFacts ? ` 规格事实：${structuredFacts}` : ''}`,
    '架构说明、实体关系与 API 约定',
    '每项需求均有对应模块，核心实体关系明确，无未处理的接口冲突。',
    '先建立共享契约，避免后续并行任务产生数据模型和接口冲突。',
  );
  const backend = add('初始化服务端工程', '后端开发', 'backend', [architecture], 3, all, '建立项目结构、数据持久层、统一错误处理与配置入口。', '可启动的服务端工程', '服务健康检查通过，数据连接可用，配置与业务代码分离。', '为需求实现提供统一服务端基础。');
  const frontend = add('初始化客户端工程', '前端开发', 'frontend', [architecture], 3, all, '搭建页面路由、基础布局、请求层与通用交互组件。', '可启动的客户端工程', '基础页面可访问，请求错误有明确反馈。', '为需求实现提供统一客户端基础。');

  const requirementDetail = r => [
    r.story || r.text,
    r.businessRules.length ? `业务规则：${r.businessRules.join('；')}` : '',
    r.dataObjects.length ? `数据对象：${r.dataObjects.join('、')}` : '',
    r.interfaces.length ? `接口：${r.interfaces.join('、')}` : '',
  ].filter(Boolean).join('；');
  const requirementAcceptance = r => r.acceptanceCriteria.length
    ? r.acceptanceCriteria.join('；')
    : `依据 ${r.id} 验证主要操作、异常输入和权限边界。`;

  const modules = new Map();
  for (const requirement of spec.requirements) {
    const ids = [];
    if (config.granularity === 'coarse') {
      ids.push(add(`实现${requirement.title}`, '全栈开发', 'feature', [backend, frontend], 10, [requirement.id], requirementDetail(requirement), `${requirement.title}的页面、接口与数据持久化`, requirementAcceptance(requirement), `将 ${requirement.id} 合并为一个可独立验收的全栈切片。`));
    } else {
      let design = null;
      if (config.granularity === 'fine') {
        design = add(`${requirement.title} · 接口设计`, '架构师', 'design', [architecture], 2, [requirement.id], `为需求 ${requirement.id} 定义请求、响应和错误分支。${requirementDetail(requirement)}`, '接口契约与示例数据', '字段、状态码、权限和错误分支明确。', `在编码前固定 ${requirement.id} 的接口与数据契约。`);
      }
      const be = add(`${requirement.title} · 服务端`, '后端开发', 'backend', [backend, ...(design ? [design] : [])], 5, [requirement.id], requirementDetail(requirement), `${requirement.title}的 API、数据模型与服务逻辑`, requirementAcceptance(requirement), `落实 ${requirement.id} 的业务规则、数据对象和接口。`);
      const fe = add(`${requirement.title} · 客户端`, '前端开发', 'frontend', [frontend, be], 4, [requirement.id], `实现 ${requirement.id} 的用户流程、页面状态和异常反馈。${requirement.acceptanceCriteria.length ? ` 验收重点：${requirement.acceptanceCriteria.join('；')}` : ''}`, `${requirement.title}的页面与 API 对接`, `依据 ${requirement.id} 完成操作；提供加载、空数据、失败和权限反馈。`, `消费 ${requirement.id} 的服务端契约并完成用户流程。`);
      ids.push(be, fe);
      if (config.granularity === 'fine') {
        ids.push(add(`${requirement.title} · 功能测试`, '测试工程师', 'qa', [be, fe], 2, [requirement.id], `针对需求 ${requirement.id} 验证正常流程、异常和边界。验收：${requirementAcceptance(requirement)}`, '测试用例与功能测试报告', `需求 ${requirement.id} 的正常与异常路径全部通过。`, `独立验证 ${requirement.id} 的验收条件。`));
      }
    }
    modules.set(requirement.id, ids);
  }

  for (const requirement of spec.requirements) {
    const entry = tasks.find(task => task.id === modules.get(requirement.id)[0]);
    for (const dependency of requirement.dependencies) entry.deps.push(modules.get(dependency).at(-1));
    entry.deps = [...new Set(entry.deps)];
    entry.inputArtifacts = entry.deps.map(dep => tasks.find(task => task.id === dep)?.deliverable).filter(Boolean);
  }

  const ends = [...modules.values()].map(x => x.at(-1));
  let qualityConstraint = null;
  if (spec.constraints.length) {
    qualityConstraint = add(
      '验证非功能与质量约束', '测试工程师', 'qa', ends,
      Math.max(2, Math.min(6, spec.constraints.length)), all,
      `逐项验证规格中的非功能约束：${spec.constraints.join('；')}`,
      '非功能约束验证记录',
      '每项非功能约束均有验证方法、结果和问题处置记录。',
      '将非功能约束从说明文字转化为可验证任务。',
    );
  }
  const integrationDeps = [...ends, ...(qualityConstraint ? [qualityConstraint] : [])];
  const integration = add('集成测试与需求验收', '测试工程师', 'qa', integrationDeps, 4, all, '按需求逐项验证端到端流程，检查跨模块数据与交互。', '集成测试报告与需求验收清单', '所有需求均有验收证据，无阻断问题。', '在独立任务验证之后检查跨模块链路。');
  let finalDependency = integration;
  if (config.quality === 'strict') {
    finalDependency = add('安全与质量复核', '质量审查', 'review', [integration], 3, all, `审查权限、异常处理和数据安全。规格约束：${spec.constraints.join('；') || '依照需求进行基础权限与输入校验。'}`, '质量复核记录与问题清单', '高风险问题已关闭，规格约束均有验证记录。', '在标准验收之上增加独立质量门槛。');
  }
  add('整理交付与运行说明', '项目经理', 'release', [finalDependency], 2, all, '整理运行步骤、配置说明、已知限制与验收产物。', '可交付版本、README 与演示说明', '按说明可启动，全部需求具备对应实现与验收记录。', '收口交付物和运行说明。');

  if (config.template === 'serial') {
    const ordered = topological(tasks);
    ordered.forEach((id, index) => {
      if (index) {
        const task = tasks.find(item => item.id === id);
        task.deps = [...new Set([...task.deps, ordered[index - 1]])];
      }
    });
  }

  validateTasks(tasks);
  const agents = AGENT_DEFINITIONS.map(agent => {
    const owned = tasks.filter(task => task.ownerAgentId === agent.id);
    return {
      ...agent,
      taskIds: owned.map(task => task.id),
      totalHours: owned.reduce((sum, task) => sum + task.hours, 0),
      reviewTaskIds: tasks.filter(task => task.reviewAgentIds.includes(agent.id)).map(task => task.id),
      status: 'ready',
    };
  });

  return {
    version: 3,
    schemaVersion: 3,
    title: spec.title,
    engine: 'rule-based-prototype-v3',
    config,
    spec,
    agents,
    tasks,
    designRevision: 1,
    designApproved: false,
    designApprovedAt: null,
    designHistory: [],
    lastImpact: null,
    designState: 'validated',
    designUpdatedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };
}

export function validateTasks(tasks) {
  if (!Array.isArray(tasks) || !tasks.length) throw new Error('开发任务列表不能为空。');
  const ids = new Set();
  for (const task of tasks) {
    if (!task.id || ids.has(task.id)) throw new Error(`任务编号重复或为空：${task.id || '空编号'}`);
    ids.add(task.id);
    if (!Number.isFinite(task.hours) || task.hours <= 0) throw new Error(`${task.id} 的预估工时必须大于 0。`);
  }
  for (const task of tasks) {
    for (const dependency of task.deps) {
      if (!ids.has(dependency)) throw new Error(`${task.id} 依赖的 ${dependency} 不存在。`);
      if (dependency === task.id) throw new Error(`${task.id} 不能依赖自己。`);
    }
  }
  topological(tasks);
  return true;
}

export function topological(tasks) {
  const order = [], visited = new Set();
  while (order.length < tasks.length) {
    const ready = tasks.filter(task => !visited.has(task.id) && task.deps.every(dep => visited.has(dep)));
    if (!ready.length) throw new Error('检测到循环依赖，请调整任务或需求的前置关系。');
    for (const task of ready) {
      visited.add(task.id);
      order.push(task.id);
    }
  }
  return order;
}

export function schedule(tasks, concurrency = 3) {
  validateTasks(tasks);
  const capacity = Math.max(1, Math.min(8, Number(concurrency) || 1));
  const order = topological(tasks), map = new Map(tasks.map(task => [task.id, task]));
  const depth = {}, earliestFinish = {}, predecessor = {};
  for (const id of order) {
    const task = map.get(id);
    depth[id] = task.deps.length ? Math.max(...task.deps.map(dep => depth[dep])) + 1 : 0;
    const longest = [...task.deps].sort((a, b) => earliestFinish[b] - earliestFinish[a])[0];
    predecessor[id] = longest;
    earliestFinish[id] = (longest ? earliestFinish[longest] : 0) + task.hours;
  }
  const criticalEnd = [...order].sort((a, b) => earliestFinish[b] - earliestFinish[a])[0];
  const critical = [];
  let cursor = criticalEnd;
  while (cursor) {
    critical.unshift(cursor);
    cursor = predecessor[cursor];
  }
  const remaining = new Set(order), done = new Set(), running = [], slots = [];
  let time = 0, peak = 0;
  while (remaining.size || running.length) {
    for (const id of order) {
      const task = map.get(id);
      if (running.length >= capacity) break;
      if (remaining.has(id) && task.deps.every(dep => done.has(dep))) {
        const slot = { id, start: time, end: time + task.hours };
        slots.push(slot);
        running.push(slot);
        remaining.delete(id);
      }
    }
    peak = Math.max(peak, running.length);
    if (!running.length) throw new Error('编排无法继续，请检查任务依赖。');
    time = Math.min(...running.map(item => item.end));
    for (let index = running.length - 1; index >= 0; index -= 1) {
      if (running[index].end === time) {
        done.add(running[index].id);
        running.splice(index, 1);
      }
    }
  }
  return { slots, makespan: time, critical, criticalHours: earliestFinish[criticalEnd] || 0, depth, peak, totalHours: tasks.reduce((sum, task) => sum + task.hours, 0) };
}
