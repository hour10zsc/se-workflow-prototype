// Product design contracts shared by the browser planner and the PM service.
const list = value => String(value || '').split(/[、,，;；]/).map(x => x.replace(/\x60/g, '').trim()).filter(Boolean);
const ref = value => String(value).toUpperCase().replace(/FR-0*(\d+)/g, (_, n) => 'R' + String(Number(n)).padStart(2, '0'));
const refs = value => [...new Set((ref(value).match(/\bR\d+\b/g) || []))];
const unique = values => [...new Set(values.filter(Boolean))];
const section = (text, pattern) => {
  const blocks = String(text).split(/(?=^#{1,6}\s)/m);
  return blocks.filter(b => pattern.test(b.split('\n')[0])).map(b => b.split('\n').slice(1).join('\n')).join('\n').trim();
};
const safePath = value => {
  const p = String(value || '').replace(/\x60/g, '').trim().replace(/\\/g, '/');
  if (!p || p.startsWith('/') || /^[A-Za-z]:/.test(p) || p.split('/').includes('..')) throw new Error('目标文件必须是仓库内相对路径：' + p);
  return p;
};
const typeOf = value => {
  const v = String(value || '').toLowerCase();
  if (/frontend|前端|页面|移动界面/.test(v)) return 'frontend';
  if (/backend|服务端|后端|api/.test(v)) return 'backend';
  if (/cli|命令行/.test(v)) return 'cli';
  if (/data|持久化|数据库/.test(v)) return 'data';
  return 'library';
};

export function enrichDesign(spec, original) {
  const text = String(original);
  const declared = text.match(/(?:交付形态|项目类型|产品形态)\s*[:：]\s*([^\n]+)/)?.[1] || '';
  const kindText = declared || (/(?:本地|纯|仅|单个).*?(?:CLI|命令行)/i.test(text) ? 'cli' : '');
  const projectKind = /cli|命令行/i.test(kindText) ? 'cli' : /library|库|sdk/i.test(kindText) ? 'library' : /web|网页/i.test(kindText) ? 'web' : /service|服务/i.test(kindText) ? 'service' : 'unknown';
  const modules = [];
  let active = null, inModules = false;
  const newModule = (id, name, description = '') => {
    active = {id, name:name.trim(), description, type:typeOf(name), requirementIds:[], deps:[], files:[], inputs:'', outputs:'', acceptance:[]};
    modules.push(active);
  };
  for (const line of text.split(/\r?\n/)) {
    const heading = line.match(/^#{1,6}\s+(.+)$/);
    if (heading) {
      const h = heading[1].trim();
      const m = h.match(/^(M\d+)\s*[:：.、-]?\s+(.+)$/i);
      if (m) { newModule(m[1].toUpperCase(), m[2]); inModules = true; continue; }
      inModules = /模块|modules/i.test(h);
      active = null;
      continue;
    }
    if (!inModules) continue;
    const value = line.replace(/^\s*[-*]\s*/, '').trim();
    if (!value) continue;
    const field = value.match(/^(职责|说明|类型|文件范围|目标文件|文件|输入|输出|依赖模块|关联需求|覆盖需求|验收)\s*[:：]\s*(.+)$/);
    if (active && field) {
      const [, key, v] = field;
      if (key === '职责' || key === '说明') active.description = v;
      else if (key === '类型') active.type = typeOf(v);
      else if (['文件范围','目标文件','文件'].includes(key)) active.files = list(v).map(safePath);
      else if (key === '输入') active.inputs = v;
      else if (key === '输出') active.outputs = v;
      else if (key === '依赖模块') active.deps = unique(v.match(/M\d+/gi)?.map(x => x.toUpperCase()) || []);
      else if (key === '关联需求' || key === '覆盖需求') active.requirementIds = refs(v);
      else active.acceptance.push(v);
      continue;
    }
    if (!active) {
      const bullet = value.match(/^([^:：]{2,40})[:：]\s*(.+)$/);
      if (bullet) {
        newModule('M' + String(modules.length + 1).padStart(2, '0'), bullet[1], bullet[2]);
        active.requirementIds = refs(bullet[2]);
        active.files = [...bullet[2].matchAll(/\x60([^\x60]+)\x60/g)].map(m => safePath(m[1]));
      }
    }
  }
  const knownR = new Set(spec.requirements.map(r => r.id));
  const knownM = new Set(modules.map(m => m.id));
  if (knownM.size !== modules.length) throw new Error('模块编号重复');
  for (const m of modules) {
    for (const r of m.requirementIds) if (!knownR.has(r)) throw new Error(m.id + ' 引用了不存在的需求 ' + r);
    for (const dep of m.deps) if (!knownM.has(dep) || dep === m.id) throw new Error(m.id + ' 的模块依赖无效：' + dep);
  }
  const remaining=new Set(modules.map(m=>m.id)),done=new Set();
  while(remaining.size){const ready=modules.filter(m=>remaining.has(m.id)&&m.deps.every(d=>done.has(d)));if(!ready.length)throw new Error('模块存在循环依赖');for(const m of ready){remaining.delete(m.id);done.add(m.id);}}
  const acceptanceText = section(text, /验收|acceptance/i);
  const acceptance = acceptanceText.split(/\r?\n/).map(x => x.replace(/^\s*[-*]\s*/, '').trim()).filter(Boolean).map((s,i) => ({
    id:s.match(/^AC[- ]?\d+/i)?.[0].replace(/ /g,'-').toUpperCase() || 'AC-' + String(i+1).padStart(2,'0'),
    text:s, requirementIds:refs(s)
  }));
  const checks = [
    ['目标与功能需求', Boolean(spec.product.goals.length && spec.requirements.length)],
    ['明确的交付形态', projectKind !== 'unknown'],
    ['模块职责与需求映射', modules.length > 0 && modules.every(m => m.description && m.requirementIds.length)],
    ['模块目标文件', modules.length > 0 && modules.every(m => m.files.length)],
    ['模块输入与输出', modules.length > 0 && modules.every(m => m.inputs && m.outputs)],
    ['接口或命令契约', Boolean(section(text, /接口|命令契约|contracts/i) || spec.interfaces.length)],
    ['数据格式与不变量', Boolean(section(text, /数据模型|数据设计|数据格式|不变量/i))],
    ['异常与失败处理', Boolean(section(text, /异常|错误|失败/i))],
    ['逐需求的可观察验收', spec.requirements.every(r => r.acceptanceCriteria.length || acceptance.some(a => a.requirementIds.includes(r.id)))],
    ['技术方案与约束', Boolean(section(text, /技术方案|技术约束|技术选型/i))],
  ];
  const missing = checks.filter(([,ok]) => !ok).map(([name]) => name);
  const warnings = [];
  const unfinished = value => /待补充|由设计阶段确认|\b(?:TODO|TBD)\b/i.test(String(value));
  if (modules.some(m => [...m.files,m.inputs,m.outputs].some(unfinished))) warnings.push('设计草案仍有待补充项：请填写真实模块文件、输入与输出后生成任务');
  for (const r of spec.requirements) if (!modules.some(m => m.requirementIds.includes(r.id))) warnings.push(r.id + ' 尚未分配负责模块');
  if (projectKind === 'cli' && modules.some(m => ['frontend','backend'].includes(m.type))) throw new Error('CLI 规格声明了 Web 前后端模块，请确认产品边界');
  const rawScore = Math.round(checks.filter(([,ok]) => ok).length * 100 / checks.length);
  const score = [1,2,3,8].some(i => !checks[i][1]) || warnings.length ? Math.min(79,rawScore) : rawScore;
  spec.original = original;
  spec.design = {projectKind, modules, acceptance, warnings, version:text.match(/设计版本\s*[:：]\s*(.+)/)?.[1]?.trim() || 'D1',
    baselineId:text.match(/需求基线\s*[:：]\s*(.+)/)?.[1]?.trim() || null};
  spec.quality = {score, missing, checks:checks.map(([name,passed]) => ({name,passed})), warnings, scope:'structure-only'};
  return spec;
}

export function buildRuleTasks(spec, config) {
  const tasks = [], allR = spec.requirements.map(r => r.id), entries = new Map(), ends = new Map();
  const declared = spec.design?.modules || [];
  const modules = declared.length ? declared : spec.requirements.map((r,i) => ({
    id:'M'+String(i+1).padStart(2,'0'),name:r.title,description:r.story || r.text,
    type:spec.design?.projectKind === 'cli' ? 'cli' : 'library',requirementIds:[r.id],deps:[],files:[],
    inputs:'依据需求 ' + r.id,outputs:r.title + ' 的实现与验证结果',acceptance:r.acceptanceCriteria
  }));
  const add = (title,kind,role,deps,hours,rs,ms,description,deliverable,acceptance,fileScope=[]) => {
    const id = 'T'+String(tasks.length+1).padStart(2,'0');
    tasks.push({id,title,kind,role,deps:unique(deps),hours,requirementIds:unique(rs),moduleIds:ms,
      description,deliverable,acceptance,fileScope,rationale:'来自设计模块 ' + (ms.join('、') || '项目验收') + '，保留需求与文件范围。'});
    return id;
  };
  const baseline = add('校验设计契约与工程边界','design','架构师',[],2,allR,[],
    '核对交付形态、模块输入输出、接口和验收映射；未决项需要人工确认。','设计契约核对记录','设计约束和模块边界已核对');
  for (const m of modules) {
    const rs = m.requirementIds;
    const acs = unique([...(m.acceptance || []),...(spec.design?.acceptance || []).filter(a => a.requirementIds.some(r => rs.includes(r))).map(a => a.text),
      ...spec.requirements.filter(r => rs.includes(r.id)).flatMap(r => r.acceptanceCriteria)]);
    const acceptance = acs.join('；') || '根据 ' + rs.join('、') + ' 补充并人工确认验收步骤';
    const role = m.type==='frontend' ? '前端开发' : m.type==='backend' ? '后端开发' : '开发工程师';
    const kind = m.type==='frontend' ? 'frontend' : m.type==='backend' ? 'backend' : 'feature';
    let start = baseline;
    if (config.granularity==='fine') start = add('细化'+m.name+'的契约','design','架构师',[baseline],1,rs,[m.id],
      m.description + '；输入：'+m.inputs+'；输出：'+m.outputs,'模块契约与边界用例','契约覆盖关联需求',m.files);
    const impl = add('实现'+m.name,kind,role,[start],config.granularity==='coarse'?8:4,rs,[m.id],
      m.description + '；输入：'+m.inputs+'；输出：'+m.outputs, m.outputs || m.name+'实现',acceptance,m.files);
    entries.set(m.id,start===baseline?impl:start);
    ends.set(m.id,impl);
    if (config.granularity==='fine') ends.set(m.id,add('验证'+m.name,'qa','测试工程师',[impl],2,rs,[m.id],
      '按关联验收验证正常、异常和边界行为。','模块验证记录',acceptance,m.files));
  }
  for (const m of modules) {
    const entry = tasks.find(t => t.id===entries.get(m.id));
    const deps = [...m.deps];
    if (!declared.length) for (const r of spec.requirements.filter(r => m.requirementIds.includes(r.id)))
      for (const depR of r.dependencies) for (const other of modules)
        if (other.id!==m.id && other.requirementIds.includes(depR)) deps.push(other.id);
    entry.deps = unique([...entry.deps,...unique(deps).map(id => ends.get(id)).filter(Boolean)]);
  }
  let last = add('集成验证与需求验收','qa','测试工程师',[...ends.values()],3,allR,[],
    '逐项执行设计中的 AC，检查模块接口与异常分支；保存实际证据。','验收清单与验证记录',
    (spec.design?.acceptance || []).map(a=>a.text).join('；') || '所有需求具备可复现验证步骤');
  if(config.quality==='strict') last=add('独立复核设计覆盖与证据','review','质量审查',[last],2,allR,[],
    '核对需求、模块、任务和验收之间的关系；不把缺少证据视作通过。','评审问题清单','阻塞问题已处理或转人工决定');
  add('整理交付与运行说明','release','项目经理',[last],1,allR,[],'整理入口、配置、运行方式和未解决事项。','README 与交付记录','可按说明复现验证');
  return tasks;
}

export function normalizeCandidate(spec, candidate) {
  const issues = [], raw = candidate?.tasks;
  if (!Array.isArray(raw) || raw.length<1 || raw.length>120) return {tasks:[],issues:['任务数量必须为 1–120'],coverage:{requirements:[],modules:[]}};
  const reqs=new Set(spec.requirements.map(r=>r.id)), mods=new Map((spec.design?.modules||[]).map(m=>[m.id,m]));
  const kinds=new Set(['design','backend','frontend','feature','qa','review','release']);
  const roles={design:'架构师',backend:'后端开发',frontend:'前端开发',feature:'开发工程师',qa:'测试工程师',review:'质量审查',release:'项目经理'};
  const tasks=raw.map((t,i)=>{
    t=t&&typeof t==='object'?t:{};
    const id=String(t.id||t.uid||'').trim(),kind=String(t.kind||'').trim();
    const rs=Array.isArray(t.requirementIds)?unique(t.requirementIds.map(ref)):[];
    const ms=Array.isArray(t.moduleIds)?unique(t.moduleIds.map(x=>String(x).toUpperCase())):[];
    const acceptance=Array.isArray(t.acceptance)?t.acceptance.map(String).filter(Boolean).join('；'):String(t.acceptance||'').trim();
    if(!/^T[A-Za-z0-9_-]+$/.test(id))issues.push('第'+(i+1)+'项任务编号无效');
    if(!String(t.title||'').trim()||String(t.description||'').trim().length<10)issues.push(id+' 缺少任务名称或具体说明');
    if(!kinds.has(kind))issues.push(id+' 的任务类型无效');
    if(!Array.isArray(t.deps))issues.push(id+' 的 deps 必须是数组');
    if(!rs.length)issues.push(id+' 未关联需求');
    for(const r of rs)if(!reqs.has(r))issues.push(id+' 引用了不存在的需求 '+r);
    for(const m of ms)if(!mods.has(m))issues.push(id+' 引用了不存在的模块 '+m);
    if(['feature','backend','frontend'].includes(kind)&&!ms.length)issues.push(id+' 的实现任务必须关联模块');
    if(['feature','backend','frontend'].includes(kind)&&ms.length)for(const r of rs)if(!ms.some(m=>mods.get(m)?.requirementIds.includes(r)))issues.push(id+' 的需求 '+r+' 与负责模块不匹配');
    if(spec.design?.projectKind==='cli'&&['frontend','backend'].includes(kind))issues.push(id+' 与 CLI 无 Web 前后端约束冲突');
    if(!acceptance)issues.push(id+' 缺少验收标准');
    if(!String(t.deliverable||'').trim())issues.push(id+' 缺少交付物');
    const files=unique(ms.flatMap(m=>mods.get(m)?.files||[]));
    return {id,title:String(t.title||''),description:String(t.description||''),kind,role:roles[kind]||'开发工程师',
      deps:Array.isArray(t.deps)?t.deps.map(String):[],hours:Number(t.hours),requirementIds:rs,moduleIds:ms,
      acceptance,deliverable:String(t.deliverable||''),fileScope:files,rationale:String(t.rationale||'依据设计规格生成')};
  });
  const impl=tasks.filter(t=>['feature','backend','frontend'].includes(t.kind));
  const coveredR=new Set(impl.flatMap(t=>t.requirementIds)),coveredM=new Set(impl.flatMap(t=>t.moduleIds));
  for(const r of reqs)if(!coveredR.has(r))issues.push('需求 '+r+' 缺少实现任务');
  for(const m of mods.keys())if(!coveredM.has(m))issues.push('模块 '+m+' 缺少实现任务');
  return {tasks,issues:unique(issues),coverage:{requirements:[...coveredR],modules:[...coveredM]}};
}
