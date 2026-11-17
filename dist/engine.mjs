// Pure planning engine: replace decompose() with a server-side PM Agent adapter.
export const DEFAULT_CONFIG = { granularity: 'standard', template: 'parallel', concurrency: 3, quality: 'standard' };
export const SAMPLES = {
  social: { title: '轻聊 · 即时通讯产品', text: `# 轻聊 即时通讯产品设计规格

## 产品目标
为小型团队提供即时沟通与联系人管理。

## 功能需求
R01 用户注册与登录：支持手机号注册、验证码登录和退出，登录失败时显示原因。
R02 联系人管理：支持搜索用户、发送好友申请、同意申请与删除联系人。依赖 R01。
R03 单人聊天：好友之间发送文字消息，支持历史记录和未读提示。依赖 R01、R02。
R04 群组会话：支持创建群组、邀请联系人、发送群消息和退出群组。依赖 R02。

## 非功能约束
保护用户隐私；服务端校验访问权限；聊天记录持久化。

## 范围
首版不包含音视频通话、支付和朋友圈。` },
  notes: { title: '拾光 · 内容分享社区', text: `# 拾光 内容分享社区设计规格

## 产品目标
让用户记录生活、分享图文并发现感兴趣的内容。

## 功能需求
R01 账号与个人主页：支持邮箱注册、登录和个人资料修改。
R02 图文发布：支持编辑标题、正文和图片，发布或删除自己的笔记。依赖 R01。
R03 内容发现：支持笔记列表、关键词搜索和标签筛选。依赖 R02。
R04 社区互动：支持点赞、收藏和评论，防止重复点赞。依赖 R01、R02。

## 非功能约束
图片限制大小和格式；内容访问需要权限校验；个人信息持久化。

## 范围
首版不包含直播、电商交易和推荐算法训练。` }
};

export function parseSpec(text, fallbackTitle = '未命名产品') {
  if (typeof text !== 'string' || text.trim().length < 25) throw new Error('请补充设计规格：至少写明产品目标与一项具体功能。');
  const lines = text.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const title = (lines.find(x => /^#\s+/.test(x)) || '').replace(/^#+\s*/, '').replace(/设计规格.*$/, '').trim() || fallbackTitle;
  let section = '', entries = [], constraints = [];
  const hasFunctionalSection = lines.some(x => /^(?:#{1,6}\s*|[一二三四五六七八九十\d]+[.、．\s]+)?(?:功能需求|功能设计|核心功能|功能列表|功能规格|功能说明|需求列表|功能模块|用户故事)\s*[:：]?$/.test(x));
  for (let raw of lines) {
    if (/^#{1,6}\s+/.test(raw) || /^(?:功能需求|功能设计|核心功能|功能列表|非功能约束|非功能需求|技术约束|产品目标|范围)[:：]?$/.test(raw)) {
      section = raw.replace(/^#+\s*/, ''); continue;
    }
    if (/约束|非功能|技术栈|范围|目标|背景/.test(section)) { if (/约束|非功能/.test(section)) constraints.push(raw); continue; }
    if (hasFunctionalSection && !/功能需求|功能设计|核心功能|功能列表|功能规格|功能说明|需求列表|功能模块|用户故事/.test(section)) continue;
    if (/^(?:产品名称|项目名称|版本|日期|作者|技术栈)\s*[:：]/.test(raw)) continue;
    raw = raw.replace(/^[-*•]\s*/, '').replace(/^\d+[.、]\s*/, '');
    if (raw.length < 6) continue;
    const explicit = raw.match(/^\[?(R\d+)\]?\s*[：:、.\s]?\s*/i);
    const id = explicit ? explicit[1].toUpperCase() : `R${String(entries.length + 1).padStart(2, '0')}`;
    const content = explicit ? raw.slice(explicit[0].length) : raw;
    const [name] = content.split(/[：:]/);
    const dependencies = (content.match(/依赖\s*([^。；;]+)/)?.[1].match(/R\d+/gi) || []).map(x => x.toUpperCase());
    entries.push({ id, title: name.slice(0, 36), text: content, dependencies, source: raw });
  }
  if (!entries.length) throw new Error('未识别到功能需求。请添加“## 功能需求”，每行写一项功能，例如“R01 用户登录：支持邮箱登录”。');
  if (entries.length > 20) throw new Error('当前原型单次支持 20 项功能需求，请拆分规格后重试。');
  if (new Set(entries.map(x => x.id)).size !== entries.length) throw new Error('需求编号重复，请为每项需求设置唯一编号。');
  const ids = new Set(entries.map(x => x.id));
  for (const r of entries) for (const d of r.dependencies) if (!ids.has(d)) throw new Error(`${r.id} 引用了不存在的需求 ${d}。`);
  // Reuse DAG validation for source-level cycles before creating tasks.
  validateTasks(entries.map(r => ({ id: r.id, deps: r.dependencies, hours: 1 })));
  return { title, requirements: entries, constraints, original: text };
}

export function decompose(spec, inputConfig = {}) {
  const config = { ...DEFAULT_CONFIG, ...inputConfig };
  const tasks = [];
  const add = (title, role, kind, deps, hours, requirementIds, description, deliverable, acceptance) => {
    const id = `T${String(tasks.length + 1).padStart(2, '0')}`;
    tasks.push({ id, title, role, kind, deps: [...deps], hours, requirementIds, description, deliverable, acceptance, status: 'pending' });
    return id;
  };
  const all = spec.requirements.map(r => r.id);
  const architecture = add('确认架构与数据模型', '架构师', 'design', [], 4, all, `梳理「${spec.title}」的模块边界、核心实体与接口约定。`, '架构说明、实体关系与 API 约定', '每项需求均有对应模块，核心实体关系明确，无未处理的接口冲突。');
  const backend = add('初始化服务端工程', '后端开发', 'backend', [architecture], 3, all, '建立项目结构、数据持久层、统一错误处理与配置入口。', '可启动的服务端工程', '服务健康检查通过，数据连接可用，配置与业务代码分离。');
  const frontend = add('初始化客户端工程', '前端开发', 'frontend', [architecture], 3, all, '搭建页面路由、基础布局、请求层与通用交互组件。', '可启动的客户端工程', '基础页面可访问，请求错误有明确反馈。');
  const modules = new Map();
  for (const r of spec.requirements) {
    const ids = [];
    if (config.granularity === 'coarse') {
      ids.push(add(`实现${r.title}`, '全栈开发', 'feature', [backend, frontend], 10, [r.id], r.text, `${r.title}的页面、接口与数据持久化`, `依据 ${r.id} 验证主要操作、异常输入和权限边界。`));
    } else {
      let design = null;
      if (config.granularity === 'fine') design = add(`${r.title} · 接口设计`, '架构师', 'design', [architecture], 2, [r.id], `为需求 ${r.id} 定义请求、响应和错误分支。${r.text}`, '接口契约与示例数据', '字段、状态码、权限和错误分支明确。');
      const be = add(`${r.title} · 服务端`, '后端开发', 'backend', [backend, ...(design ? [design] : [])], 5, [r.id], r.text, `${r.title}的 API、数据模型与服务逻辑`, `覆盖 ${r.id} 的业务规则、权限校验和数据持久化。`);
      const fe = add(`${r.title} · 客户端`, '前端开发', 'frontend', [frontend, be], 4, [r.id], r.text, `${r.title}的页面与 API 对接`, `依据 ${r.id} 完成操作；提供加载、空数据和失败反馈。`);
      ids.push(be, fe);
      if (config.granularity === 'fine') ids.push(add(`${r.title} · 功能测试`, '测试工程师', 'qa', [be, fe], 2, [r.id], `针对需求 ${r.id} 验证正常流程、边界与异常。`, '测试用例与功能测试报告', `需求 ${r.id} 的正常与异常路径全部通过。`));
    }
    modules.set(r.id, ids);
  }
  // Translate source requirements' dependencies into task dependencies.
  for (const r of spec.requirements) {
    const entry = tasks.find(t => t.id === modules.get(r.id)[0]);
    for (const dep of r.dependencies) entry.deps.push(modules.get(dep).at(-1));
  }
  const ends = [...modules.values()].map(x => x.at(-1));
  const integration = add('集成测试与需求验收', '测试工程师', 'qa', ends, 4, all, '按需求逐项验证端到端流程，检查跨模块数据与交互。', '集成测试报告与需求验收清单', '所有需求均有验收证据，无阻断问题。');
  let finalDependency = integration;
  if (config.quality === 'strict') finalDependency = add('安全与质量复核', '质量审查', 'review', [integration], 3, all, `审查权限、异常处理和数据安全。规格约束：${spec.constraints.join('；') || '依照需求进行基础权限与输入校验。'}`, '质量复核记录与问题清单', '高风险问题已关闭，规格约束均有验证记录。');
  add('整理交付与运行说明', '项目经理', 'release', [finalDependency], 2, all, '整理运行步骤、配置说明、已知限制与验收产物。', '可交付版本、README 与演示说明', '按说明可启动，全部需求具备对应实现与验收记录。');
  if (config.template === 'serial') {
    const ordered = topological(tasks);
    ordered.forEach((id, i) => { if (i) { const t = tasks.find(t => t.id === id); t.deps = [...new Set([...t.deps, ordered[i - 1]])]; } });
  }
  validateTasks(tasks);
  return { version: 1, title: spec.title, engine: 'rule-based-prototype', config, spec, tasks, createdAt: new Date().toISOString() };
}

export function validateTasks(tasks) {
  if (!Array.isArray(tasks) || !tasks.length) throw new Error('开发任务列表不能为空。');
  const ids = new Set();
  for (const t of tasks) {
    if (!t.id || ids.has(t.id)) throw new Error(`任务编号重复或为空：${t.id || '空编号'}`);
    ids.add(t.id);
    if (!Number.isFinite(t.hours) || t.hours <= 0) throw new Error(`${t.id} 的预估工时必须大于 0。`);
  }
  for (const t of tasks) for (const dep of t.deps) {
    if (!ids.has(dep)) throw new Error(`${t.id} 依赖的 ${dep} 不存在。`);
    if (dep === t.id) throw new Error(`${t.id} 不能依赖自己。`);
  }
  topological(tasks);
  return true;
}

export function topological(tasks) {
  const order = [], visited = new Set();
  while (order.length < tasks.length) {
    const ready = tasks.filter(t => !visited.has(t.id) && t.deps.every(d => visited.has(d)));
    if (!ready.length) throw new Error('检测到循环依赖，请调整任务或需求的前置关系。');
    for (const t of ready) { visited.add(t.id); order.push(t.id); }
  }
  return order;
}

export function schedule(tasks, concurrency = 3) {
  validateTasks(tasks);
  const capacity = Math.max(1, Math.min(8, Number(concurrency) || 1));
  const order = topological(tasks), map = new Map(tasks.map(t => [t.id, t]));
  const depth = {}, earliestFinish = {}, predecessor = {};
  for (const id of order) {
    const t = map.get(id);
    depth[id] = t.deps.length ? Math.max(...t.deps.map(d => depth[d])) + 1 : 0;
    const longest = [...t.deps].sort((a,b) => earliestFinish[b] - earliestFinish[a])[0];
    predecessor[id] = longest;
    earliestFinish[id] = (longest ? earliestFinish[longest] : 0) + t.hours;
  }
  const criticalEnd = [...order].sort((a,b) => earliestFinish[b] - earliestFinish[a])[0];
  const critical = []; let cursor = criticalEnd;
  while (cursor) { critical.unshift(cursor); cursor = predecessor[cursor]; }
  const remaining = new Set(order), done = new Set(), running = [], slots = [];
  let time = 0, peak = 0;
  while (remaining.size || running.length) {
    for (const id of order) {
      const t = map.get(id);
      if (running.length >= capacity) break;
      if (remaining.has(id) && t.deps.every(d => done.has(d))) {
        const slot = { id, start: time, end: time + t.hours };
        slots.push(slot); running.push(slot); remaining.delete(id);
      }
    }
    peak = Math.max(peak, running.length);
    if (!running.length) throw new Error('编排无法继续，请检查任务依赖。');
    time = Math.min(...running.map(x => x.end));
    for (let i = running.length - 1; i >= 0; i--) if (running[i].end === time) { done.add(running[i].id); running.splice(i, 1); }
  }
  return { slots, makespan: time, critical, criticalHours: earliestFinish[criticalEnd] || 0, depth, peak, totalHours: tasks.reduce((s,t) => s+t.hours,0) };
}
