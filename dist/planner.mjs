import { DEFAULT_CONFIG, SAMPLES, parseSpec, decompose, schedule } from './engine.mjs';
import { readSpecFile } from './importer.mjs';
import { requestJson } from './api.mjs';
export function mountPlanner(root,{onChange,onDetach,onGenerated,onPersist,onNotice,restore=false}={}){
const $ = s => root.querySelector(s.replace(/#([\w-]+)/g, "#p-$1"));
const esc = s => String(s ?? '').replace(/[&<>"']/g, x => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[x]));
const paths = {
  workflow:'<rect x="3" y="3" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><path d="M6 8v8m0-5h12v5"/>',
  list:'<path d="M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1"/>',
  timeline:'<path d="M3 3v18h18M6 6h7M10 11h9M15 16h6"/>',
  link:'<path d="m10 13 4-4m-6 6-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 3 1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0" transform="translate(1 1)"/>',
  agent:'<circle cx="8" cy="8" r="3"/><circle cx="17" cy="7" r="2.5"/><circle cx="16" cy="17" r="3"/><path d="M10.5 9.5 14.5 15M10 8h4.5M15.5 9.5 16 14"/>',
  shield:'<path d="M12 3 20 6v5c0 5-3.4 8.7-8 10-4.6-1.3-8-5-8-10V6Z"/><path d="m9 12 2 2 4-4"/>',
  settings:'<path d="M4 7h16M4 17h16"/><circle cx="8" cy="7" r="3" fill="currentColor" stroke="none"/><circle cx="16" cy="17" r="3" fill="currentColor" stroke="none"/>',
  document:'<path d="M14 2H5a1 1 0 0 0-1 1v18a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V8ZM14 2v6h6M8 13h8M8 17h6"/>',
  upload:'<path d="M12 16V3m-4 4 4-4 4 4M4 16v5h16v-5"/>',
  download:'<path d="M12 3v13m-4-4 4 4 4-4M4 16v5h16v-5"/>',
  play:'<path d="m8 4 13 8-13 8Z"/>', pause:'<path d="M8 5v14M16 5v14"/>',
  sparkles:'<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5ZM20 1v5m-2.5-2.5h5"/>',
  help:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3h.01"/>',
  reset:'<path d="M3 11a9 9 0 1 1 2 7M3 4v7h7"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  layers:'<path d="m12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',
  fit:'<path d="M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.document}</svg>`;
root.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); });
const STORE = 'se-workflow-planner-v41';
let persistEnabled=false;
let upstreamStale=false,generated=false;
const isDirty=()=>upstreamStale || fingerprint()!==baseline;
let plan, planning, execution = null;
let mode = 'design', view = 'gates', zoom = 1, timer = null, toastTimer, lastFocus;
let search = '', roleFilter = '';
let selectedTaskId = '', selectedRequirementId = '', selectedAgentId = '';
let draftTitle = SAMPLES.campus.title, baseline = '', restored = false;
const kindColors = { design:['#f0ecf7','#a08eb6'], backend:['#edf5ef','#7ba28b'], frontend:['#edf2f9','#8b9fba'], qa:['#faf3e5','#b6a06b'], review:['#faf3e5','#b6a06b'], release:['#eff5e8','#91a576'], feature:['#edf5ef','#7ba28b'] };
const getConfig = () => Object.fromEntries(Object.keys(DEFAULT_CONFIG).map(key => [key, key === 'concurrency' ? Number($('#'+key).value) : $('#'+key).value]));
const fingerprint = () => JSON.stringify([$('#spec-editor').value, getConfig(), $('#pm-mode').value]);
const applyConfig = config => { for (const key of Object.keys(DEFAULT_CONFIG)) $('#'+key).value = config[key] ?? DEFAULT_CONFIG[key]; };
const currentPlan = () => mode === 'execution' && execution ? execution.plan : plan;
const currentSchedule = () => mode === 'execution' && execution ? execution.planning : planning;
const taskAgent = (task, source = currentPlan()) => source?.agents?.find(agent => agent.id === task.ownerAgentId) || null;
const runtimeState = id => execution?.taskStates?.[id]?.status || 'pending';
const statusLabel = status => ({ pending:'待执行', ready:'就绪', running:'执行中', paused:'已暂停', done:'已完成', completed:'已完成', planned:'已建模', modeled:'已建模' }[status] || status || '待执行');
const gateLabel = status => ({ passed:'已通过', conditional:'有条件通过', blocked:'存在阻断', pending:'待完成' }[status] || status);
function gateState(source = currentPlan(), run = execution) {
  const quality = source.spec.quality?.score ?? 0;
  const evidenceReady = source.tasks.filter(task => (task.evidence || []).length > 0).length;
  const acceptedEvidence = source.tasks.filter(task => task.evidenceStatus === 'verified').length;
  return [
    { id:'G1', name:'规格门', status: quality >= 80 ? 'passed' : 'blocked', detail:`设计结构检查 ${quality}% · ${source.spec.requirements.length} 项需求` },
    { id:'G2', name:'设计确认', status: source.designApproved ? 'passed' : quality >= 80 ? 'pending' : 'blocked', detail:source.designApproved ? `已由人类确认 · ${new Date(source.designApprovedAt).toLocaleString()}` : '需要人类负责人确认设计范围与任务计划' },
    { id:'G3', name:'执行冻结', status: run ? 'passed' : 'pending', detail: run ? `${run.id} 使用设计修订 D${run.designRevision}` : '发布执行时生成只读快照' },
    { id:'G4', name:'验收证据', status: run?.status === 'completed' ? (acceptedEvidence === source.tasks.length ? 'passed' : 'conditional') : 'pending', detail:`已验证证据 ${acceptedEvidence}/${source.tasks.length} · 已提交证据 ${evidenceReady}/${source.tasks.length}` },
  ];
}
function pushDesignHistory(source, entry) {
  source.designHistory = Array.isArray(source.designHistory) ? source.designHistory : [];
  source.designHistory.push({ revision: source.designRevision, at: new Date().toISOString(), ...entry });
  source.designHistory = source.designHistory.slice(-20);
}
function ensurePlanV3(source) {
  source.designApproved = Boolean(source.designApproved);
  source.designApprovedAt = source.designApprovedAt || null;
  source.designHistory = Array.isArray(source.designHistory) ? source.designHistory : [];
  source.lastImpact = source.lastImpact || null;
  for (const task of source.tasks) {
    task.evidence = Array.isArray(task.evidence) ? task.evidence : [];
    task.evidenceStatus = task.evidenceStatus || 'missing';
  }
  return source;
}
function modelPrefs() { try { return JSON.parse(localStorage.getItem('se-workflow-model-prefs-v1') || '{}'); } catch { return {}; } }
function saveModelPrefs(value) { try{localStorage.setItem('se-workflow-model-prefs-v1', JSON.stringify(value));}catch{} }
function downstreamTaskIds(taskId, tasks) {
  const children = new Map();
  for (const task of tasks) for (const dep of task.deps) children.set(dep, [...(children.get(dep) || []), task.id]);
  const result = new Set(), queue = [...(children.get(taskId) || [])];
  while (queue.length) { const id = queue.shift(); if (result.has(id)) continue; result.add(id); queue.push(...(children.get(id) || [])); }
  return [...result];
}

function syncAgents(target = plan) {
  if (!target?.agents) return;
  target.agents = target.agents.map(agent => {
    const owned = target.tasks.filter(task => task.ownerAgentId === agent.id);
    return { ...agent, taskIds: owned.map(task => task.id), totalHours: owned.reduce((sum, task) => sum + task.hours, 0), reviewTaskIds: target.tasks.filter(task => (task.reviewAgentIds || []).includes(agent.id)).map(task => task.id) };
  });
}
function resetTaskStates(run) {
  run.taskStates = Object.fromEntries(run.plan.tasks.map(task => [task.id, { status:'pending', start:null, end:null }]));
}


function notify(message) { if(onNotice){onNotice(message);return;} clearTimeout(toastTimer); $('#toast').textContent = message; $('#toast').hidden = false; toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 3500); }
function updateDirty() {
  $('#char-count').textContent = `${$('#spec-editor').value.length} 字`;
  $('#dirty-badge').hidden = !isDirty();
  if (mode === 'design' && plan) renderContextBar();
  save();
  onChange?.(snapshot());
}
function save() {
  try {
    const saved=record();onPersist?.(saved);if(persistEnabled)localStorage.setItem(STORE,JSON.stringify(saved));
    $('#save-label').textContent = mode === 'design' ? '设计已保存到本机浏览器' : '执行快照已保存到本机浏览器';
  } catch { $('#save-label').textContent = '浏览器存储不可用，请导出计划保存'; }
}
function stopSimulation(reset = true) {
  clearInterval(timer); timer = null;
  if (!execution) return;
  execution.status = execution.time >= execution.planning.makespan ? 'completed' : 'paused';
  if (reset) { execution.time = 0; execution.status = 'ready'; resetTaskStates(execution); }
}
let pmBusy=false,generationEpoch=0,modelController=null;
const uniqueId=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
function cancelGeneration(){generationEpoch++;modelController?.abort();modelController=null;pmBusy=false;$('#generate-button').disabled=false;$('#generate-button').removeAttribute('aria-busy');}
async function generate() {
  if(pmBusy)return;
  if(upstreamStale){notify('上游需求已变化，请在需求确认页重新交接，或载入独立设计规格');return;}
  const button=$('#generate-button'),submitted=fingerprint(),text=$('#spec-editor').value,config=getConfig(),pmMode=$('#pm-mode').value;
  const epoch=++generationEpoch;modelController=new AbortController();
  $('#input-error').hidden=true;pmBusy=true;button.disabled=true;button.setAttribute('aria-busy','true');
  let succeeded=false;
  try{
    let nextPlan,nextSchedule;
    if(pmMode==='model'){
      if(location.protocol==='file:'||location.hostname.endsWith('.chatgpt.site'))throw new Error('真实 PM 需要本机服务：请运行 npm start 后打开本机网址；当前页面可使用规则生成。');
      const response=await requestJson('/api/plans/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({specText:text,config}),signal:AbortSignal.any([modelController.signal,AbortSignal.timeout(130000)])});
      nextPlan=response.plan;nextSchedule=response.planning;
    }else{
      const spec=parseSpec(text,draftTitle);if(spec.quality.score<80)throw new Error('设计规格尚未补齐：'+[...spec.quality.missing,...spec.quality.warnings].join('；'));nextPlan=decompose(spec,config);nextSchedule=schedule(nextPlan.tasks,nextPlan.config.concurrency);
    }
    if(epoch!==generationEpoch)return;
    closeTask();stopSimulation(true);ensurePlanV3(nextPlan);
    nextPlan.generationId=uniqueId();
    realRunSource?.close();realRunSource=null;realRun=null;realRunBinding=null;
    nextPlan.designApproved=false;nextPlan.designApprovedAt=null;
    nextPlan.designHistory=[{revision:1,at:new Date().toISOString(),type:'generate',title:'生成初始计划',detail:nextPlan.tasks.length+' 项任务 · '+nextSchedule.makespan+' 工时',taskCount:nextPlan.tasks.length,makespan:nextSchedule.makespan}];
    succeeded=true;generated=true;plan=nextPlan;planning=nextSchedule;baseline=submitted;zoom=1;mode='design';view='gates';
    search='';roleFilter='';selectedTaskId='';selectedRequirementId='';selectedAgentId='';
    renderResult();updateDirty();save();
    notify((pmMode==='model'?'真实 PM 生成并通过程序校验':'规则生成')+'：'+plan.tasks.length+' 项任务'+(fingerprint()!==submitted?'；输入已变化，请重新生成':''));
  }catch(error){
    if(epoch!==generationEpoch)return;
    $('#input-error').textContent=error.message;$('#input-error').hidden=false;
    button.scrollIntoView({block:'nearest'});
  }finally{if(epoch===generationEpoch){pmBusy=false;modelController=null;button.disabled=false;button.removeAttribute('aria-busy');onChange?.(snapshot());if(succeeded&&!isDirty())onGenerated?.(snapshot());}}
}
function designSummary() {
  const source=currentPlan(),design=source.spec.design||{},generation=source.generation||{mode:'rule'},mods=design.modules||[],quality=source.spec.quality||{};
  const origin=generation.mode==='model'?'真实 PM · '+(generation.model||'已配置模型'):'规则生成 · 未调用模型';
  const checks=(quality.checks||[]).map(c=>'<li class="'+(c.passed?'passed':'missing')+'">'+(c.passed?'✓ ':'待补充：')+esc(c.name)+'</li>').join('');
  const cards=mods.map(m=>'<article><strong>'+esc(m.id+' '+m.name)+'</strong><small>'+esc(m.type+' · '+m.requirementIds.join('、'))+'</small><p>'+esc(m.description)+'</p><code>'+esc(m.files.join('，'))+'</code><div>'+source.tasks.filter(t=>(t.moduleIds||[]).includes(m.id)).map(t=>'<button class="impact-chip" data-task="'+esc(t.id)+'">'+esc(t.id)+'</button>').join('')+'</div></article>').join('');
  return '<section class="design-contract-card"><div class="section-kicker">DESIGN  TASK PLAN</div><h3>'+esc(origin)+'</h3><p>交付形态：'+esc(design.projectKind||'未声明')+' · 设计版本：'+esc(design.version||'待补充')+' · 模块 '+mods.length+' 个。结构检查只验证字段、引用和图，不保证业务设计正确；请在 G2 人工复核。</p><details><summary>设计结构检查 '+quality.score+'% · '+(quality.missing||[]).length+' 项待补充</summary><ul class="design-checks">'+checks+'</ul></details><details class="design-module-details"><summary>查看模块与任务映射</summary><div class="design-module-grid">'+(cards||'<p>尚未定义模块、文件范围和输入输出；当前仅供规则预览。</p>')+'</div></details></section>';
}
function metric(label, value, unit, name) { return `<div class="metric"><div class="metric-top">${icon(name)}${label}</div><div class="metric-value">${value}<small>${unit}</small></div></div>`; }
function renderContextBar() {
  if (mode === 'execution') {
    if (!execution) {
      $('#context-bar').innerHTML = `<div class="context-item execution-context"><span>执行态</span><strong>暂无执行快照</strong><small>返回设计态并点击“发布执行”</small></div>`;
      return;
    }
    const finished = execution.plan.tasks.filter(task => runtimeState(task.id) === 'done').length;
    const stale = execution.designRevision !== plan.designRevision || execution.sourceFingerprint !== baseline;
    $('#context-bar').innerHTML = `<div class="context-item execution-context"><span>执行快照</span><strong>${esc(execution.id)}</strong><small>冻结自设计修订 D${execution.designRevision} · ${finished}/${execution.plan.tasks.length} 完成${stale ? ' · 设计态已有新版本' : ''}</small></div>`;
    return;
  }
  const quality = plan.spec.quality || { score:0, missing:[] };
  const channels = [['角色',plan.spec.product.actors.length],['业务规则',plan.spec.businessRules.length],['数据对象',plan.spec.dataObjects.length],['接口',plan.spec.interfaces.length],['约束',plan.spec.constraints.length],['验收',plan.spec.acceptanceCriteria.length]];
  const gates = gateState(plan,null);
  const impact = plan.lastImpact ? `<div class="context-item impact-context"><span>最近变更影响</span><strong>${plan.lastImpact.downstreamCount} 个下游任务</strong><small>计划时长 ${plan.lastImpact.makespanDelta>=0?'+':''}${plan.lastImpact.makespanDelta}h${plan.lastImpact.criticalChanged?' · 关键路径变化':''}</small></div>` : '';
  const selection = selectedTaskId ? `<div class="context-item selection-context"><span>当前选中</span><strong>${esc(selectedTaskId)}</strong><small>${esc(plan.tasks.find(task=>task.id===selectedTaskId)?.title||'')}</small></div>` : '';
  $('#context-bar').innerHTML = `<div class="context-item spec-context"><span>设计结构检查</span><strong>${quality.score}%</strong><small>${quality.missing.length ? `待补充：${quality.missing.join('、')}` : '结构化要点完整'}</small></div>${channels.map(([name,value]) => `<div class="context-chip ${value ? 'filled' : ''}">${name}<b>${value}</b></div>`).join('')}<div class="context-item gate-context"><span>阶段门</span><strong>G1 ${gateLabel(gates[0].status)}</strong><small>G2 ${gateLabel(gates[1].status)} · G3 ${gateLabel(gates[2].status)}</small></div><div class="context-item agent-context"><span>Agent 模型</span><strong>${plan.agents.length}</strong><small>显式负责人 · 输入输出 · 证据链</small></div>${impact}${selection}`;
}
function renderResult() {
  const sourcePlan = currentPlan();
  $('#project-title').textContent = sourcePlan.title;
  root.querySelectorAll('[data-mode]').forEach(button => button.classList.toggle('selected', button.dataset.mode === mode));
  if (mode === 'design') {
    const dirty = isDirty();
    $('#plan-status').textContent = dirty ? '设计输入已变更 · 待重新生成' : plan.designApproved ? '设计已确认 · 未发布执行' : '设计已就绪 · 待确认';
    $('#dirty-badge').hidden = !dirty; $('#run-version').hidden = true;
    $('#simulate-label').textContent = '发布执行'; $('#simulate-button [data-icon]').innerHTML = icon('play');
    $('#metrics').innerHTML = metric('开发任务',plan.tasks.length,'项','list') + metric('分工角色',plan.agents.length,'个','agent') + metric('依赖关系',plan.tasks.reduce((sum,task)=>sum+task.deps.length,0),'条','link') + metric('计划时长',planning.makespan,'工时','clock');
    $('#validation-label').textContent = (plan.generation?.mode==='model'?'真实 PM · 程序结构校验通过':'规则生成 · 未调用 PM 模型') + ' · '+plan.spec.requirements.length+' 项需求';
    $('.result-tabs [data-view="timeline"]').hidden = true;
    if (!['gates','agents','graph','list','trace'].includes(view)) view = 'gates';
  } else if (!execution) {
    $('#plan-status').textContent = '执行态 · 暂无快照'; $('#dirty-badge').hidden = true; $('#run-version').hidden = true;
    $('#simulate-label').textContent = '发布执行'; $('#metrics').innerHTML = '';
    $('#validation-label').textContent = '设计态与执行态已隔离';
    $('.result-tabs [data-view="timeline"]').hidden = false; view = 'timeline';
  } else {
    const tasks = execution.plan.tasks;
    const done = tasks.filter(task => runtimeState(task.id) === 'done').length;
    const running = tasks.filter(task => runtimeState(task.id) === 'running').length;
    $('#plan-status').textContent = execution.status === 'completed' ? '执行快照已完成 · 未运行真实代码' : execution.status === 'paused' ? '执行快照已暂停' : execution.status === 'running' ? '执行快照运行中' : '执行快照已发布';
    $('#dirty-badge').hidden = true; $('#run-version').hidden = false; $('#run-version').textContent = `${execution.id} · D${execution.designRevision}`;
    $('#simulate-label').textContent = timer ? '暂停模拟' : execution.status === 'completed' ? '重新模拟' : execution.status === 'paused' ? '继续模拟' : '开始模拟';
    $('#simulate-button [data-icon]').innerHTML = icon(timer ? 'pause' : 'play');
    $('#metrics').innerHTML = metric('执行任务',tasks.length,'项','list') + metric('已完成',done,'项','fit') + metric('执行中',running,'项','play') + metric('快照时间',Math.min(execution.planning.makespan,Math.round(execution.time*10)/10),'工时','clock');
    $('#validation-label').textContent = `冻结执行快照 · Agent ${execution.plan.agents.length} 个 · 设计修订 D${execution.designRevision}`;
    $('.result-tabs [data-view="timeline"]').hidden = false;
    if (!['gates','agents','graph','list','timeline','trace'].includes(view)) view = 'timeline';
  }
  root.querySelectorAll('[data-view]').forEach(button => { button.classList.toggle('selected', button.dataset.view === view); button.setAttribute('aria-selected', button.dataset.view === view); });
  root.querySelectorAll('[data-nav]').forEach(button => button.classList.toggle('active', button.dataset.nav === view));
  $('#nav-task-count').textContent = sourcePlan.tasks.length;
  $('#tab-count').textContent = `${sourcePlan.spec.requirements.length} 项需求 · ${sourcePlan.tasks.length} 个任务`;
  renderContextBar(); renderView();
  if(!generated){$('#project-title').textContent='尚未生成开发任务';$('#plan-status').textContent='等待设计输入';$('#metrics').innerHTML='';$('#context-bar').innerHTML='';}
  onChange?.(snapshot());
}
function renderView() {
  if(!generated){$('#view-content').innerHTML='<div class="empty-execution"><h3>尚未生成开发任务</h3><p>先完善本页设计规格，再点击“生成开发任务”。生成完成后会自动进入任务编排。</p></div>';return;}
  if (mode === 'execution' && !execution) {
    $('#view-content').innerHTML = `<div class="empty-execution"><div class="empty-kicker">EXECUTION SNAPSHOT</div><h3>执行态尚无运行快照</h3><p>执行态只读取冻结后的设计计划，不会修改任务、依赖或 Agent 分工。请先回到设计态完成校验，再点击“发布执行”。</p><button class="button primary" data-mode="design">返回设计态</button></div>`;
    return;
  }
  const renderers = { gates:renderGates, agents:renderAgents, graph:renderGraph, list:renderList, timeline:renderTimeline, trace:renderTrace };
  $('#view-content').innerHTML = (view==='gates'?designSummary():'') + (renderers[view] || renderGates)();
}
function renderGates() {
  const source=currentPlan(),gates=gateState(source,mode==='execution'?execution:null);
  const evidenceTasks=source.tasks.map(task=>({task,count:(task.evidence||[]).length,status:task.evidenceStatus||'missing'}));
  const evidenceReady=evidenceTasks.filter(item=>item.count>0).length,evidenceVerified=evidenceTasks.filter(item=>item.status==='verified').length;
  const impact=source.lastImpact?`<section class="impact-card"><div class="section-kicker">CHANGE IMPACT</div><h3>最近变更：${esc(source.lastImpact.taskTitle)}</h3><p>影响 ${source.lastImpact.downstreamCount} 个下游任务，计划时长 ${source.lastImpact.makespanDelta>=0?'+':''}${source.lastImpact.makespanDelta}h${source.lastImpact.criticalChanged?'，关键路径发生变化':''}。</p><div class="impact-task-list">${source.lastImpact.downstreamIds.slice(0,12).map(id=>`<button data-task="${id}" class="impact-chip">${id}</button>`).join('')||'<span>无下游任务</span>'}</div></section>`:'<section class="impact-card empty"><div class="section-kicker">CHANGE IMPACT</div><h3>暂无设计变更</h3><p>修改任务工时、依赖或负责 Agent 后，这里会显示下游影响和关键路径变化。</p></section>';
  const history=(source.designHistory||[]).slice().reverse().map(item=>`<div class="history-row"><span class="history-revision">D${item.revision}</span><div><strong>${esc(item.title)}</strong><small>${esc(item.detail||'')}</small></div><time>${new Date(item.at).toLocaleString()}</time></div>`).join('')||'<div class="empty-result">暂无设计历史</div>';
  const evidenceRows=evidenceTasks.sort((a,b)=>a.count-b.count).slice(0,10).map(({task,count,status})=>`<button class="evidence-row" data-task="${task.id}"><span class="mono">${task.id}</span><span>${esc(task.title)}</span><b class="evidence-state evidence-${status}">${count?`${count} 条证据`:'缺少证据'}</b></button>`).join('');
  return `<div class="gates-view"><div class="gate-grid">${gates.map(gate=>`<article class="gate-card gate-${gate.status}"><div><span>${gate.id}</span><strong>${esc(gate.name)}</strong></div><b>${gateLabel(gate.status)}</b><p>${esc(gate.detail)}</p></article>`).join('')}</div><div class="gate-actions"><div><strong>${source.designApproved?'设计已确认':'设计尚未确认'}</strong><span>${source.designApproved?'后续修改会自动撤销确认，并要求重新确认。':'确认后才会允许发布冻结执行快照。'}</span></div>${mode==='design'?`<button class="button ${source.designApproved?'secondary':'primary'}" data-approve-design>${source.designApproved?'重新确认设计':'确认设计 (G2)'}</button>`:`<span class="snapshot-label">${execution?`执行快照 ${execution.id} · D${execution.designRevision}`:'尚未发布执行'}</span>`}</div><div class="gate-layout">${impact}<section class="evidence-summary"><div class="section-kicker">EVIDENCE CHAIN</div><h3>任务证据覆盖</h3><p>已提交 ${evidenceReady}/${source.tasks.length} · 已验证 ${evidenceVerified}/${source.tasks.length}</p><div class="evidence-list">${evidenceRows}</div></section></div><section class="history-card"><div class="section-heading"><div><div class="section-kicker">DESIGN HISTORY</div><h3>设计版本历史</h3></div><span>当前 D${source.designRevision}</span></div><div class="history-list">${history}</div></section></div>`;
}

function renderAgents() {
  const source = currentPlan();
  const quality = source.spec.quality || { score:0, missing:[] };
  const maxHours = Math.max(1,...source.agents.map(agent=>agent.totalHours));
  const cards = source.agents.map(agent => {
    const tasks = agent.taskIds.map(id => source.tasks.find(task=>task.id===id)).filter(Boolean);
    const load = Math.round(agent.totalHours / maxHours * 100);
    const selected = agent.id === selectedAgentId || tasks.some(task => task.id === selectedTaskId);
    return `<article class="agent-card ${selected?'selected':''}" data-agent="${agent.id}" style="--agent-color:${agent.color}"><div class="agent-card-head"><span class="agent-avatar">${esc(agent.shortName)}</span><div><h3>${esc(agent.name)}</h3><p>${esc(agent.role)} · ${tasks.length} 项任务 · ${agent.totalHours}h</p></div></div><p class="agent-responsibility">${esc(agent.responsibility)}</p><div class="agent-capabilities">${agent.capabilities.map(capability=>`<span>${esc(capability)}</span>`).join('')}</div><div class="agent-load"><span style="width:${load}%"></span></div><div class="agent-task-list">${tasks.map(task=>{const state=mode==='execution'?runtimeState(task.id):'modeled';return `<button data-task="${task.id}" class="agent-task ${task.id===selectedTaskId?'selected':''}"><span class="mono">${task.id}</span><span>${esc(task.title)}</span><small class="state-label ${state}">${statusLabel(state)}</small></button>`;}).join('') || '<p class="agent-empty">暂无分配任务</p>'}</div></article>`;
  }).join('');
  const requirements = source.spec.requirements.map(requirement => {
    const requirementTasks = source.tasks.filter(task=>task.requirementIds.includes(requirement.id));
    const owners = [...new Set(source.tasks.filter(task=>task.requirementIds.length===1&&task.requirementIds[0]===requirement.id).map(task=>task.ownerAgentId))].map(id=>source.agents.find(agent=>agent.id===id)?.shortName||id);
    const selected = requirement.id === selectedRequirementId || requirementTasks.some(task => task.id === selectedTaskId);
    return `<article class="spec-req-card ${selected?'selected':''}" data-requirement="${requirement.id}"><div class="spec-req-head"><span class="mono">${esc(requirement.id)}</span><strong>${esc(requirement.title)}</strong><span class="priority">${esc(requirement.priority||'P1')}</span></div><p>${esc(requirement.actor||'未指定角色')} · ${owners.length?`Agent ${owners.join(' / ')}`:'尚未分配'}</p><div class="spec-facts"><span>规则 ${requirement.businessRules.length}</span><span>数据 ${requirement.dataObjects.length}</span><span>接口 ${requirement.interfaces.length}</span><span>验收 ${requirement.acceptanceCriteria.length}</span></div></article>`;
  }).join('');
  return `<div class="agent-view"><div class="agent-overview"><section class="spec-summary"><div class="section-kicker">STRUCTURED DESIGN SPEC</div><div class="score-ring" style="--score:${quality.score}"><strong>${quality.score}%</strong><span>完整度</span></div><div><h3>结构化设计规格</h3><p>${quality.missing.length?`还需要补充：${quality.missing.join('、')}`:'角色、规则、数据、接口和验收信息已形成闭环。'}</p><div class="spec-summary-chips"><span>${source.spec.product.actors.length} 个角色</span><span>${source.spec.businessRules.length} 条规则</span><span>${source.spec.dataObjects.length} 个数据对象</span><span>${source.spec.interfaces.length} 个接口</span></div></div></section><section class="agent-summary"><div class="section-kicker">EXPLICIT AGENT MODEL</div><h3>${source.agents.length} 个分工角色</h3><p>任务拥有明确负责人、输入交付物、输出交付物和评审关系。Agent 不是角色标签，而是计划中的一等对象。</p><div class="agent-summary-stats"><span><b>${source.agents.reduce((sum,agent)=>sum+agent.totalHours,0)}h</b>Agent 负载</span><span><b>${source.tasks.filter(task=>(task.reviewAgentIds||[]).length).length}</b>需评审任务</span></div></section></div><div class="agent-grid">${cards}</div><section class="structured-requirements"><div class="structured-heading"><div><div class="section-kicker">REQUIREMENT MODEL</div><h3>需求结构与 Agent 映射</h3></div><span>${source.spec.requirements.length} 项需求</span></div><div class="spec-requirement-grid">${requirements}</div></section></div>`;
}
function renderGraph() {
  const source=currentPlan(), layout=currentSchedule(), W=256, H=122, colGap=300, rowGap=150;
  const available=Math.max(280,$('.result-panel').clientWidth-44);
  const depths=[...new Set(source.tasks.map(t=>layout.depth[t.id]))].sort((a,b)=>a-b);
  const columns=Math.max(1,Math.min(3,Math.floor(available/colGap)));
  const positions=new Map(), headings=[];let y=0;
  for(let offset=0;offset<depths.length;offset+=columns){
    const band=depths.slice(offset,offset+columns);
    const rows=Math.max(...band.map(d=>source.tasks.filter(t=>layout.depth[t.id]===d).length));
    band.forEach((depth,col)=>{
      const tasks=source.tasks.filter(t=>layout.depth[t.id]===depth);
      headings.push({x:col*colGap+W/2+20,y:y+26,depth});
      tasks.forEach((task,index)=>positions.set(task.id,{x:col*colGap+20,y:y+50+(index+(rows-tasks.length)/2)*rowGap,band:offset}));
    });
    y+=rows*rowGap+65;
  }
  const width=Math.min(columns,depths.length)*colGap+10,height=y+10;
  const criticalEdges=new Set(layout.critical.slice(1).map((id,i)=>layout.critical[i]+':'+id));
  const edges=source.tasks.flatMap(t=>t.deps.map(dep=>{
    const a=positions.get(dep),b=positions.get(t.id);if(!a||!b)return '';
    const same=a.band===b.band,sx=a.x+(same?W:W/2),sy=a.y+(same?H/2:H),ex=b.x+(same?0:W/2),ey=b.y+(same?H/2:0);
    const d=same?'M'+sx+','+sy+' C'+(sx+25)+','+sy+' '+(ex-25)+','+ey+' '+ex+','+ey:'M'+sx+','+sy+' C'+sx+','+(sy+40)+' '+ex+','+(ey-40)+' '+ex+','+ey;
    const critical=criticalEdges.has(dep+':'+t.id);
    return '<path class="edge '+(critical?'critical':'')+'" d="'+d+'" marker-end="url(#'+(critical?'arrow-gold':'arrow')+')"/>';
  })).join('');
  const nodes=source.tasks.map(task=>{
    const p=positions.get(task.id),agent=taskAgent(task,source),state=mode==='execution'?runtimeState(task.id):'modeled',selected=task.id===selectedTaskId,related=task.ownerAgentId===selectedAgentId||task.requirementIds.includes(selectedRequirementId);
    const text=Array.from(task.title),lines=[text.slice(0,14).join(''),text.slice(14,28).join('')].filter(Boolean);
    return '<g class="node state-'+state+' '+(selected?'selected':related?'related':'')+'" transform="translate('+p.x+','+p.y+')" data-task="'+task.id+'" role="button" tabindex="0" aria-label="查看 '+esc(task.title)+'"><rect class="node-bg" width="'+W+'" height="'+H+'" rx="10"/><rect x="0" y="21" width="4" height="26" rx="2" fill="#52856a"/><text x="16" y="25" class="node-id">'+task.id+'</text><rect x="147" y="10" width="92" height="22" rx="5" fill="#edf3e9"/><text x="193" y="25" text-anchor="middle" class="node-tag">'+esc(agent?.shortName||task.role)+'</text><text x="16" y="55" class="node-title">'+lines.map((line,i)=>'<tspan x="16" dy="'+(i?22:0)+'">'+esc(line)+'</tspan>').join('')+'</text><text x="16" y="106" class="node-meta">'+esc(task.role)+' · '+task.hours+'h</text><text x="239" y="106" text-anchor="end" class="node-status">'+statusLabel(state)+'</text></g>';
  }).join('');
  const fit=Math.min(1,available/width),scale=zoom===0?fit:zoom;
  return '<div class="graph-toolbar"><div class="graph-legend"><span class="critical-key">金色连线 · 关键路径</span><span>点击任务查看详情与证据</span></div><div class="graph-actions"><button data-zoom="out" aria-label="缩小">−</button><span>'+Math.round(scale*100)+'%</span><button data-zoom="in" aria-label="放大">+</button><button data-zoom="fit" aria-label="适应画布">'+icon('fit')+'</button></div></div><div class="graph-wrap"><div class="graph-viewport"><svg width="'+Math.max(available,width*scale)+'" height="'+Math.max(470,height*scale)+'" viewBox="0 0 '+Math.max(available/scale,width)+' '+Math.max(470/scale,height)+'" aria-label="开发任务依赖图"><defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 8 4 0 8" fill="#a9bea0"/></marker><marker id="arrow-gold" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 8 4 0 8" fill="#bc924e"/></marker></defs>'+headings.map(h=>'<text x="'+h.x+'" y="'+h.y+'" class="stage-label" text-anchor="middle">依赖层级 '+(h.depth+1)+'</text>').join('')+edges+nodes+'</svg></div><div class="graph-hint">'+(mode==='execution'?'冻结快照 · 状态模拟':'计划设计 · 可人工调整')+' · 依赖关系决定执行顺序</div></div>';
}

function renderList() {
  const source=currentPlan(), roles=[...new Set(source.tasks.map(task=>task.role))];
  const filtered=source.tasks.filter(task=>(!roleFilter||task.role===roleFilter)&&`${task.id} ${task.title} ${task.description}`.toLowerCase().includes(search.toLowerCase()));
  return `<div class="view-toolbar"><input class="search-input" id="p-task-search" placeholder="搜索任务名称、编号或描述…" aria-label="搜索任务" value="${esc(search)}"><select id="p-role-filter" aria-label="按角色筛选"><option value="">全部角色</option>${roles.map(role=>`<option ${role===roleFilter?'selected':''}>${esc(role)}</option>`).join('')}</select></div><div class="view-scroll"><table class="task-table"><thead><tr><th>编号</th><th>开发任务</th><th>负责 Agent</th><th>工时</th><th>前置任务</th><th>状态</th></tr></thead><tbody>${filtered.map(task=>{const agent=taskAgent(task,source),state=mode==='execution'?runtimeState(task.id):'modeled';return `<tr data-task="${task.id}" class="${task.id===selectedTaskId?'selected':''}" tabindex="0" role="button" aria-label="查看 ${esc(task.title)}"><td class="mono">${task.id}</td><td class="task-name">${esc(task.title)}<span class="task-evidence-dot evidence-${task.evidenceStatus||'missing'}">${task.evidence?.length||0} 证据</span></td><td><span class="agent-inline"><i style="background:${agent?.color||'#8ea08f'}"></i>${esc(agent?.name||task.role)}</span></td><td>${task.hours}h</td><td class="mono">${task.deps.join(', ')||'—'}</td><td><span class="state-label ${state}">${statusLabel(state)}</span></td></tr>`;}).join('')}</tbody></table>${!filtered.length?'<div class="empty-result">没有找到匹配的任务</div>':''}</div>`;
}
function renderTimeline() {
  if(!execution) return `<div class="empty-result">执行态尚未发布快照</div>`;
  const scale=execution.planning.makespan,cursor=Math.min(100,execution.time/scale*100);
  return `<div class="timeline-summary">执行快照 ${execution.id} · 总工作量 ${execution.planning.totalHours} 人时 · 冻结计划时长 ${scale} 工时 · 并发上限 ${execution.plan.config.concurrency}</div><div class="view-scroll"><div class="timeline-chart"><div class="time-axis">${Array.from({length:6},(_,index)=>`<span style="left:${index*20}%">${Math.round(scale*index/5)}h</span>`).join('')}</div><div class="time-cursor" style="left:${cursor}%"><span>${Math.round(execution.time*10)/10}h</span></div>${execution.planning.slots.map(slot=>{const task=execution.plan.tasks.find(item=>item.id===slot.id),agent=taskAgent(task,execution.plan),state=runtimeState(task.id);return `<div class="time-row ${task.id===selectedTaskId?'selected':''}" data-task="${task.id}" tabindex="0" role="button" aria-label="${esc(task.title)}，${slot.start} 到 ${slot.end} 工时"><div class="time-title"><span class="mono">${task.id}</span> ${esc(task.title)}<small>${esc(agent?.shortName||task.role)}</small></div><div class="time-track"><span class="time-bar ${task.kind} ${execution.planning.critical.includes(task.id)?'critical':''} status-${state}" style="left:${slot.start/scale*100}%;width:${task.hours/scale*100}%" title="${slot.start}h  ${slot.end}h">${task.hours}h</span></div></div>`;}).join('')}</div></div>`;
}
function renderTrace() {
  const source=currentPlan();
  return `<div class="timeline-summary">${source.spec.requirements.length} 项需求关联任务、Agent、规则和验收标准 · 点击任务查看结构化来源</div><div class="view-scroll"><div class="trace-list">${source.spec.requirements.map(requirement=>{const tasks=source.tasks.filter(task=>task.requirementIds.includes(requirement.id)),agents=[...new Set(tasks.map(task=>task.ownerAgentId))].map(id=>source.agents.find(agent=>agent.id===id)).filter(Boolean);const selected=requirement.id===selectedRequirementId||tasks.some(task=>task.id===selectedTaskId);return `<article class="trace-card ${selected?'selected':''}" data-requirement="${requirement.id}"><h3><span class="mono">${esc(requirement.id)}</span>${esc(requirement.title)}<span class="coverage-tag">结构化</span></h3><p>${esc(requirement.story||requirement.text)}</p><div class="trace-facts"><span>${esc(requirement.actor||'未指定角色')}</span><span>${requirement.businessRules.length} 条规则</span><span>${requirement.acceptanceCriteria.length} 条验收</span><span>${agents.map(agent=>esc(agent.shortName)).join(' / ')||'未分配 Agent'}</span></div><div class="trace-links">${tasks.map(task=>`<button data-task="${task.id}" title="${esc(task.title)}">${task.id} ${esc(task.title)}</button>`).join('')}</div></article>`;}).join('')}</div></div>`;
}
function openTask(id) {
  const source=currentPlan(), task=source.tasks.find(item=>item.id===id); if(!task) return;
  selectedTaskId=id; selectedAgentId=task.ownerAgentId; selectedRequirementId=task.requirementIds[0]||'';
  lastFocus=document.activeElement;
  const agent=taskAgent(task,source),sources=source.spec.requirements.filter(requirement=>task.requirementIds.includes(requirement.id)),state=mode==='execution'?runtimeState(task.id):'modeled';
  const evidence=task.evidence||[], evidenceStatus=task.evidenceStatus||'missing';
  const evidenceMarkup=evidence.length?evidence.map(item=>`<div class="evidence-item"><span class="evidence-type">${esc(item.type)}</span><div><strong>${esc(item.title)}</strong><small>${esc(item.reference||'无引用位置')}</small></div><b class="evidence-state evidence-${item.status}">${item.status}</b></div>`).join(''):'<p class="evidence-empty">尚未提交任务证据。</p>';
  const sourceMarkup=sources.map(requirement=>`<div class="drawer-source"><strong>${esc(requirement.id)} · ${esc(requirement.title)}</strong><br>${esc(requirement.story||requirement.text)}${requirement.businessRules.length?`<br><b>规则：</b>${esc(requirement.businessRules.join('；'))}`:''}${requirement.acceptanceCriteria.length?`<br><b>验收：</b>${esc(requirement.acceptanceCriteria.join('；'))}`:''}</div>`).join('');
  if(mode==='execution'){
    $('#task-drawer').innerHTML=`<div class="drawer-heading"><span>执行任务 / ${task.id}</span><button class="icon-button" data-close-drawer aria-label="关闭任务详情">✕</button></div><h2>${esc(task.title)}</h2><div class="drawer-labels"><span class="role-badge ${task.kind}">${esc(agent?.name||task.role)}</span><span class="mono">${task.id} · ${task.hours}h</span><span class="state-label ${state}">${statusLabel(state)}</span></div><div class="readonly-banner">执行态为只读快照。修改任务、依赖或证据必须返回设计态，并重新发布执行。</div><div class="drawer-section"><h3>任务说明</h3><p>${esc(task.description)}</p></div><div class="drawer-section"><h3>输入与输出</h3><p><b>输入：</b>${esc((task.inputArtifacts||[]).join('；')||'无前置交付物')}</p><p><b>输出：</b>${esc((task.outputArtifacts||[task.deliverable]).join('；'))}</p></div><div class="drawer-section"><h3>验收标准</h3><p>${esc(task.acceptance)}</p></div><div class="drawer-section"><h3>任务证据</h3>${evidenceMarkup}</div><div class="drawer-section"><h3>规格来源</h3>${sourceMarkup}</div><div class="drawer-actions"><button type="button" class="button secondary" data-close-drawer>关闭</button></div>`;
  }else{
    $('#task-drawer').innerHTML=`<div class="drawer-heading"><span>设计任务 / ${task.id}</span><button class="icon-button" data-close-drawer aria-label="关闭任务详情">✕</button></div><h2>${esc(task.title)}</h2><div class="drawer-labels"><span class="role-badge ${task.kind}">${esc(agent?.name||task.role)}</span><span class="mono">${task.id} · ${task.hours}h</span><span class="state-label modeled">设计态</span></div><form id="p-task-form" data-task-id="${task.id}"><label class="field-label" for="p-edit-title">任务名称</label><input id="p-edit-title" value="${esc(task.title)}" required maxlength="80"><label class="field-label" for="p-edit-description">任务说明</label><textarea id="p-edit-description" maxlength="4000">${esc(task.description)}</textarea><label class="field-label" for="p-edit-agent">负责 Agent</label><select id="p-edit-agent">${source.agents.map(item=>`<option value="${item.id}" ${item.id===task.ownerAgentId?'selected':''}>${esc(item.name)} · ${esc(item.role)}</option>`).join('')}</select><label class="field-label" for="p-edit-hours">预估工时</label><input id="p-edit-hours" type="number" min="0.5" max="1000" step="0.5" value="${task.hours}" required><label class="field-label" for="p-edit-deliverable">交付物</label><input id="p-edit-deliverable" value="${esc(task.deliverable)}" required maxlength="300"><label class="field-label" for="p-edit-acceptance">验收标准</label><textarea id="p-edit-acceptance" maxlength="4000">${esc(task.acceptance)}</textarea><div class="drawer-section"><h3>前置依赖</h3><div class="dependency-options">${source.tasks.filter(item=>item.id!==id).map(item=>`<label><input type="checkbox" name="dep" value="${item.id}" ${task.deps.includes(item.id)?'checked':''}><span class="mono">${item.id}</span> ${esc(item.title)}</label>`).join('')}</div></div><div class="drawer-section"><h3>输入与输出</h3><p><b>输入：</b>${esc((task.inputArtifacts||[]).join('；')||'无前置交付物')}</p><p><b>输出：</b>${esc((task.outputArtifacts||[task.deliverable]).join('；'))}</p></div><div class="drawer-section evidence-editor"><h3>任务证据链</h3>${evidenceMarkup}<div class="evidence-form"><select id="p-evidence-type" aria-label="证据类型"><option value="文档">文档</option><option value="测试">测试报告</option><option value="接口">接口记录</option><option value="截图">截图</option><option value="评审">评审记录</option></select><input id="p-evidence-title" placeholder="新增证据标题"><input id="p-evidence-reference" placeholder="证据路径、链接或编号"><select id="p-evidence-status" aria-label="证据状态"><option value="missing" ${evidenceStatus==='missing'?'selected':''}>缺少证据</option><option value="submitted" ${evidenceStatus==='submitted'?'selected':''}>已提交待验证</option><option value="verified" ${evidenceStatus==='verified'?'selected':''}>已验证</option><option value="rejected" ${evidenceStatus==='rejected'?'selected':''}>已驳回</option></select></div></div><div class="drawer-section"><h3>规格来源</h3>${sourceMarkup}</div><div id="p-task-error" class="error-box" role="alert" hidden></div><p class="drawer-warning">保存会增加设计修订号、撤销设计确认，并保留已有执行快照。</p><div class="drawer-actions"><button type="button" class="button secondary" data-close-drawer>取消</button><button type="submit" class="button primary">保存设计修改</button></div></form>`;
  }
  $('#drawer-backdrop').hidden=false;$('#task-drawer').hidden=false;document.body.style.overflow='hidden';$('#task-drawer [data-close-drawer]').focus();renderResult();
}
function closeTask(){ $('#task-drawer').hidden=true;$('#drawer-backdrop').hidden=true;document.body.style.overflow='';if(lastFocus?.isConnected)lastFocus.focus(); }
function saveTask(e){
  e.preventDefault(); if(mode!=='design')return;
  const form=e.target,id=form.dataset.taskId,nextTasks=structuredClone(plan.tasks),task=nextTasks.find(item=>item.id===id),selectedAgent=plan.agents.find(agent=>agent.id===$('#edit-agent').value)||plan.agents[0];
  Object.assign(task,{title:$('#edit-title').value.trim(),description:$('#edit-description').value.trim(),ownerAgentId:selectedAgent.id,role:selectedAgent.role,hours:Number($('#edit-hours').value),deliverable:$('#edit-deliverable').value.trim(),acceptance:$('#edit-acceptance').value.trim(),deps:[...form.querySelectorAll('input[name="dep"]:checked')].map(input=>input.value),outputArtifacts:[$('#edit-deliverable').value.trim()]});
  const evidenceTitle=$('#evidence-title').value.trim();
  if(evidenceTitle){task.evidence=[...(task.evidence||[]),{id:`EV-${task.id}-${Date.now()}`,type:$('#evidence-type').value,title:evidenceTitle,reference:$('#evidence-reference').value.trim(),status:$('#evidence-status').value==='missing'?'submitted':$('#evidence-status').value,addedAt:new Date().toISOString()}];}
  task.evidenceStatus=(task.evidence||[]).length?$('#evidence-status').value:'missing';
  task.inputArtifacts=task.deps.map(dep=>nextTasks.find(item=>item.id===dep)?.deliverable).filter(Boolean);
  try{
    if(!task.title||!task.role||!task.deliverable||!task.acceptance)throw new Error('请填写任务名称、负责 Agent、交付物和验收标准。');
    const nextSchedule=schedule(nextTasks,plan.config.concurrency);stopSimulation(false);
    const previousMakespan=planning.makespan,previousCritical=planning.critical.join('>'),nextCritical=nextSchedule.critical.join('>'),downstreamIds=downstreamTaskIds(id,nextTasks);
    plan.lastImpact={taskId:id,taskTitle:task.title,downstreamCount:downstreamIds.length,downstreamIds,makespanDelta:Math.round((nextSchedule.makespan-previousMakespan)*10)/10,criticalChanged:previousCritical!==nextCritical,at:new Date().toISOString()};
    plan.tasks=nextTasks;plan.designRevision=(plan.designRevision||1)+1;plan.designUpdatedAt=new Date().toISOString();plan.designApproved=false;plan.designApprovedAt=null;syncAgents(plan);planning=nextSchedule;
    pushDesignHistory(plan,{type:'task-edit',title:`修改 ${task.id} ${task.title}`,detail:`影响 ${downstreamIds.length} 个下游任务 · 计划时长 ${plan.lastImpact.makespanDelta>=0?'+':''}${plan.lastImpact.makespanDelta}h`});
    closeTask();renderResult();save();notify(`设计修订 D${plan.designRevision} 已更新；设计确认已撤销，执行快照保持不变`);
  }catch(error){$('#task-error').textContent=error.message;$('#task-error').hidden=false;$('#task-error').scrollIntoView({block:'nearest'});}
}
function applySimulation(){
  if(!execution)return;
  for(const task of execution.plan.tasks){const slot=execution.planning.slots.find(item=>item.id===task.id),done=new Set(execution.plan.tasks.filter(item=>runtimeState(item.id)==='done').map(item=>item.id));let status='pending';if(execution.time>=slot.end)status='done';else if(execution.time>=slot.start)status='running';else if(task.deps.every(dep=>done.has(dep)))status='ready';execution.taskStates[task.id]={status,start:slot.start,end:slot.end};}
}
function approveDesign(){
  if(mode!=='design'||!plan)return;
  if(isDirty()){notify('输入或生成方式已变化，请先重新生成计划');return;}
  if((plan.spec.quality?.score??0)<80){view='gates';renderResult();notify('G1 未通过：请先补全结构化规格');return;}
  plan.designApproved=true;plan.designApprovedAt=new Date().toISOString();
  pushDesignHistory(plan,{type:'approval',title:'人类确认设计',detail:`设计修订 D${plan.designRevision} 已确认，可进入发布执行`});
  renderResult();save();notify('G2 已通过：设计已由人类负责人确认');
}
function publishExecution(){
  if(!plan)return;
  if(isDirty()){notify('输入或配置已修改，请先重新生成设计计划');return;}
  if((plan.spec.quality?.score??0)<80){mode='design';view='gates';renderResult();save();notify('G1 未通过：设计结构检查不足 80%');return;}
  if(!plan.designApproved){mode='design';view='gates';renderResult();save();notify('G2 未通过：请先确认设计');return;}
  closeTask();stopSimulation(true);
  const versionNo=(execution?.versionNo||0)+1;
  execution={id:`RUN-${String(versionNo).padStart(3,'0')}`,versionNo,createdAt:new Date().toISOString(),designRevision:plan.designRevision||1,sourceFingerprint:baseline,plan:structuredClone(plan),planning:structuredClone(planning),taskStates:{},time:0,status:'ready'};
  resetTaskStates(execution);mode='execution';view='timeline';renderResult();save();notify(`${execution.id} 已发布，使用设计修订 D${execution.designRevision} 的冻结快照`);
}
function toggleSimulation(){
  if(!execution){publishExecution();return;}
  if(timer){clearInterval(timer);timer=null;execution.status='paused';renderResult();return;}
  if(execution.time>=execution.planning.makespan){execution.time=0;resetTaskStates(execution);}
  execution.status='running';
  timer=setInterval(()=>{execution.time=Math.min(execution.planning.makespan,execution.time+Math.max(.5,execution.planning.makespan/30));applySimulation();if(execution.time>=execution.planning.makespan){clearInterval(timer);timer=null;execution.status='completed';notify('执行快照模拟完成；未运行真实代码');}renderResult();},450);
  renderResult();
}
function exportPlan(){
  const output={...plan,designSchedule:planning,executionSnapshot:execution?{id:execution.id,createdAt:execution.createdAt,designRevision:execution.designRevision,status:execution.status,time:execution.time,taskStates:execution.taskStates,plan:execution.plan,schedule:execution.planning}:null,stateModel:{designState:'editable',executionState:'frozen-snapshot',snapshotIsolation:true},prototypeNotice:(plan.generation?.mode==='model'?'任务由真实 PM 模型生成并经程序校验。':'任务由模块规则生成生成。')+' 执行快照为状态模拟；真实验证运行需单独选择本机工作区。',draftHasChanges:isDirty()};
  const blob=new Blob([JSON.stringify(output,null,2)],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`${plan.title.replace(/[\\/:*?"<>|]/g,'_')}-任务编排-v2.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);notify('已导出设计计划与独立执行快照');
}
function setModelStatus(message, kind = '') {
  const node = $('#model-status');
  node.textContent = message;
  node.className = `model-status ${kind}`;
}
async function refreshModelStatus() {
  try {
    const data = await requestJson('/api/model/status');
    setModelStatus(data.configured ? `已配置 · ${data.provider} · ${data.model}${data.source === 'environment' ? ' · 环境变量' : ''}` : '未配置 API Key；离线演示仍可使用', data.configured ? 'ok' : 'muted');
    return data;
  } catch {
    setModelStatus('离线 HTML 无本机模型服务；请使用 npm start 启动本地服务后配置 API', 'warn');
    return null;
  }
}
async function openModelDialog() {
  const prefs = modelPrefs();
  $('#model-provider').value = prefs.provider || 'deepseek';
  $('#model-base-url').value = prefs.baseUrl || 'https://api.deepseek.com';
  $('#model-name').value = prefs.model || 'deepseek-chat';
  $('#model-api-key').value = '';
  $('#model-dialog').showModal();
  const status=await refreshModelStatus();
  if(status){$('#model-provider').value=status.provider;$('#model-base-url').value=status.baseUrl;$('#model-name').value=status.model;}
}
async function saveAndTestModel() {
  const button = $('#test-model');
  button.disabled = true;
  setModelStatus('正在保存配置并测试模型连接…', 'muted');
  const config = {
    provider: $('#model-provider').value,
    baseUrl: $('#model-base-url').value.trim(),
    model: $('#model-name').value.trim(),
    apiKey: $('#model-api-key').value.trim(),
  };
  try {
    await requestJson('/api/model/config', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(config) });
    saveModelPrefs({ provider:config.provider, baseUrl:config.baseUrl, model:config.model });
    const result = await requestJson('/api/model/test', { method:'POST', headers:{'Content-Type':'application/json'}, body:'{}' });
    setModelStatus(`连接成功 · ${result.status?.model || config.model} · ${result.reply || '模型已响应'}`, 'ok');
    $('#model-api-key').value = '';
  } catch (error) {
    setModelStatus(`连接失败：${error.message}`, 'error');
  } finally {
    button.disabled = false;
  }
}

async function reviewSpecWithModel() {
  const button=$('#review-spec-model'),output=$('#model-review-output');
  button.disabled=true;output.hidden=false;output.textContent='正在调用模型审查规格…';
  try{
    const data=await requestJson('/api/model/review-spec',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({specText:$('#spec-editor').value})});
    const list=items=>items?.length?`<ul>${items.map(item=>`<li>${esc(item)}</li>`).join('')}</ul>`:'<p>无</p>';
    output.innerHTML=`<div class="review-score">模型准备度 ${data.readiness}%</div><h4>缺失项</h4>${list(data.missing)}<h4>风险</h4>${list(data.risks)}<h4>建议</h4>${list(data.recommendations)}<h4>待确认问题</h4>${list(data.questions)}`;
  }catch(error){output.textContent=`模型审查失败：${error.message}`;}
  finally{button.disabled=false;}
}

let realRun=null,realRunBinding=null,realRunSource=null,workspaceCache=[],runBusy=false;
const currentRunKey=()=>JSON.stringify([baseline,plan.generationId,plan.designRevision,execution?.id]);
const realRunCurrent=()=>Boolean(realRun&&realRunBinding&&realRunBinding.key===currentRunKey()&&realRunBinding.designId===realRun.designId);
function renderRealRun(){
  const status=$('#realrun-status'),log=$('#realrun-log');
  if(!realRun){status.textContent='尚未创建运行。';log.hidden=true;return;}
  status.className=`model-status ${realRun.status==='succeeded'?'ok':realRun.status==='failed'?'error':'muted'}`;
  status.textContent=`真实运行 ${realRun.id} · ${{ready:'待开始',running:'运行中',paused:'已暂停',succeeded:'验证通过',failed:'验证失败'}[realRun.status]||realRun.status}${realRunCurrent()?'':' · 历史计划的结果'} · Worktree ${realRun.worktreePath||''}${realRun.error?' · '+realRun.error:''}`;
  log.hidden=false;
  log.textContent=realRun.nodes.map(node=>`[${node.status}] ${node.name}\n$ ${node.command}\nexit=${node.exitCode ?? '-'}\n${node.stdout||''}${node.stderr?`\nSTDERR:\n${node.stderr}`:''}`).join('\n\n');
  $('#start-realrun').disabled=!['ready','paused'].includes(realRun.status);
  $('#pause-realrun').disabled=realRun.status!=='running';
  $('#resume-realrun').disabled=realRun.status!=='paused';
}
function subscribeRealRun(runId){
  realRunSource?.close();
  if(['succeeded','failed'].includes(realRun?.status))return;
  realRunSource=new EventSource(`/api/runs/${runId}/events`);
  realRunSource.addEventListener('run',event=>{if(realRun?.id!==runId)return;const payload=JSON.parse(event.data);if(payload.run){realRun=payload.run;renderRealRun();onChange?.(snapshot());save();if(['succeeded','failed'].includes(realRun.status)){realRunSource?.close();realRunSource=null;}}});
  realRunSource.addEventListener('open',()=>syncRealRun(runId));
  realRunSource.addEventListener('error',()=>{if(realRun?.id===runId)$('#realrun-status').textContent='实时连接中断，正在重连；已保留运行编号。';});
}
async function syncRealRun(runId){try{const run=await requestJson(`/api/runs/${runId}`);if(realRunBinding?.id!==runId)return;realRun=run;renderRealRun();onChange?.(snapshot());save();}catch(error){$('#realrun-status').textContent='无法刷新运行：'+error.message;}}
async function loadWorkspaces(){
  try{
    workspaceCache=await requestJson('/api/workspaces');
    const select=$('#workspace-select');select.innerHTML='<option value="">选择已有工作区</option>'+workspaceCache.map(item=>`<option value="${item.id}">${esc(item.name)} · ${esc(item.rootPath)}</option>`).join('');
  }catch{workspaceCache=[];}
}
async function openRealRunDialog(){
  $('#workspace-name').value=$('#workspace-name').value||plan.title;
  let prefs={};try{prefs=JSON.parse(localStorage.getItem('se-workflow-realrun-prefs-v1')||'{}')||{};}catch{}
  $('#workspace-path').value=prefs.path||$('#workspace-path').value||'';
  $('#workspace-base-ref').value=prefs.baseRef||'HEAD';
  $('#workspace-test').value=prefs.test||'npm test';
  $('#workspace-lint').value=prefs.lint||'';
  $('#workspace-build').value=prefs.build||'';
  $('#realrun-dialog').showModal();renderRealRun();await loadWorkspaces();
  if(realRunBinding?.workspaceId)$('#workspace-select').value=realRunBinding.workspaceId;
  if(realRunBinding?.id){await syncRealRun(realRunBinding.id);subscribeRealRun(realRunBinding.id);}
}
async function saveWorkspace(){
  const body={name:$('#workspace-name').value.trim(),rootPath:$('#workspace-path').value.trim(),baseRef:$('#workspace-base-ref').value.trim(),testCommand:$('#workspace-test').value.trim(),lintCommand:$('#workspace-lint').value.trim(),buildCommand:$('#workspace-build').value.trim()};
  try{
    const created=await requestJson('/api/workspaces',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    localStorage.setItem('se-workflow-realrun-prefs-v1',JSON.stringify({path:body.rootPath,baseRef:body.baseRef,test:body.testCommand,lint:body.lintCommand,build:body.buildCommand}));
    await loadWorkspaces();$('#workspace-select').value=created.id;$('#realrun-status').textContent=`工作区已保存：${created.name}`;notify('真实执行工作区已保存');
  }catch(error){$('#realrun-status').className='model-status error';$('#realrun-status').textContent=`保存失败：${error.message}`;}
}
async function createRealRun(){
  if(runBusy)return;
  if(isDirty()){notify('输入已变化，请先重新生成并确认计划');return;}
  if(!plan.designApproved){notify('请先在设计态确认 G2');return;}
  const workspaceId=$('#workspace-select').value;if(!workspaceId){notify('请先保存并选择工作区');return;}
  const bindingKey=currentRunKey();runBusy=true;$('#create-realrun').disabled=true;
  try{
    $('#realrun-status').className='model-status muted';$('#realrun-status').textContent='正在保存设计并创建隔离 Worktree…';
    const design=await requestJson('/api/designs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:plan.title,revision:plan.designRevision,spec:plan.spec,plan,schedule:planning})});
    await requestJson(`/api/designs/${design.id}/approve`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
    const created=await requestJson('/api/runs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({designId:design.id,workspaceId})});
    if(bindingKey!==currentRunKey())throw new Error('计划已变化，请重新确认后创建运行');
    realRun=created;realRunBinding={id:realRun.id,designId:design.id,workspaceId,key:bindingKey};
    subscribeRealRun(realRun.id);renderRealRun();notify('真实运行已创建，可以开始执行');
    onChange?.(snapshot());save();
  }catch(error){$('#realrun-status').className='model-status error';$('#realrun-status').textContent=`创建失败：${error.message}`;}
  finally{runBusy=false;$('#create-realrun').disabled=false;}
}
async function realRunAction(action){
  if(!realRun)return;
  try{realRun=await requestJson(`/api/runs/${realRun.id}/${action}`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});renderRealRun();subscribeRealRun(realRun.id);onChange?.(snapshot());save();}catch(error){$('#realrun-status').textContent=`操作失败：${error.message}`;}
}

$('#generate-button').addEventListener('click',generate);
$('#export-button').addEventListener('click',exportPlan);
$('#spec-editor').addEventListener('input',()=>{$('#sample-select').value='custom';updateDirty();});
for(const key of Object.keys(DEFAULT_CONFIG))$('#'+key).addEventListener('change',updateDirty);
$('#sample-select').addEventListener('change',event=>{
  cancelGeneration();
  upstreamStale=false;onDetach?.();
  const sample=SAMPLES[event.target.value];
  if(sample){$('#spec-editor').value=sample.text;draftTitle=sample.title;}else draftTitle='自定义产品';
  updateDirty();if(sample)notify('示例规格已载入，点击“生成任务与编排”更新结果');
});
$('#file-input').addEventListener('change',async event=>{
  const file=event.target.files[0];if(!file)return;
  try{const imported=await readSpecFile(file);cancelGeneration();upstreamStale=false;onDetach?.();$('#spec-editor').value=imported;draftTitle=file.name.replace(/\.[^.]+$/,'');$('#sample-select').value='custom';updateDirty();notify('规格已导入，请检查正文后生成编排');}catch(error){notify(error.message);}finally{event.target.value='';}
});
$('#simulate-button').addEventListener('click',()=>mode==='design'?publishExecution():toggleSimulation());
$('#reset-button').addEventListener('click',()=>{
  upstreamStale=false;onDetach?.();closeTask();stopSimulation(true);execution=null;mode='design';$('#sample-select').value='campus';$('#spec-editor').value=SAMPLES.campus.text;draftTitle=SAMPLES.campus.title;applyConfig(DEFAULT_CONFIG);view='gates';selectedTaskId='';selectedRequirementId='';selectedAgentId='';generate();
});
$('#drawer-backdrop').addEventListener('click',closeTask);
$('#model-button').addEventListener('click',openModelDialog);
$('#review-spec-model').addEventListener('click',reviewSpecWithModel);
$('#realrun-button').addEventListener('click',openRealRunDialog);
$('#close-realrun').addEventListener('click',()=>$('#realrun-dialog').close());
$('#save-workspace').addEventListener('click',saveWorkspace);
$('#create-realrun').addEventListener('click',createRealRun);
$('#start-realrun').addEventListener('click',()=>realRunAction('start'));
$('#pause-realrun').addEventListener('click',()=>realRunAction('pause'));
$('#resume-realrun').addEventListener('click',()=>realRunAction('resume'));
$('#close-model').addEventListener('click',()=>$('#model-dialog').close());
$('#cancel-model').addEventListener('click',()=>$('#model-dialog').close());
$('#test-model').addEventListener('click',saveAndTestModel);
$('#help-button').addEventListener('click',()=>$('#help-dialog').showModal());
$('#close-help').addEventListener('click',()=>$('#help-dialog').close());
$('#start-demo').addEventListener('click',()=>$('#help-dialog').close());
root.addEventListener('click',event=>{
  const modeButton=event.target.closest('[data-mode]');
  if(modeButton){mode=modeButton.dataset.mode;view=mode==='design'?'gates':'timeline';renderResult();save();return;}
  const tab=event.target.closest('[data-view],[data-nav]');
  if(tab){view=tab.dataset.view||tab.dataset.nav;renderResult();save();return;}
  const approve=event.target.closest('[data-approve-design]');if(approve){approveDesign();return;}
  const task=event.target.closest('[data-task]');if(task){openTask(task.dataset.task);return;}
  const agentCard=event.target.closest('[data-agent]');if(agentCard){selectedAgentId=agentCard.dataset.agent;selectedTaskId='';selectedRequirementId='';renderResult();save();return;}
  const requirementCard=event.target.closest('[data-requirement]');if(requirementCard){selectedRequirementId=requirementCard.dataset.requirement;selectedTaskId='';selectedAgentId='';renderResult();save();return;}
  if(event.target.closest('[data-close-drawer]')){closeTask();return;}
  const zoomButton=event.target.closest('[data-zoom]');if(zoomButton){zoom=zoomButton.dataset.zoom==='fit'?0:Math.max(.5,Math.min(3,(zoom||1)+(zoomButton.dataset.zoom==='in'?.25:-.25)));renderView();}
});
root.addEventListener('submit',event=>{if(event.target.id==='p-task-form')saveTask(event);});
root.addEventListener('input',event=>{
  if(event.target.id==='p-task-search'){search=event.target.value;const position=event.target.selectionStart;renderView();$('#task-search').focus();$('#task-search').setSelectionRange(position,position);}
});
root.addEventListener('change',event=>{
  if(event.target.id==='p-role-filter'){roleFilter=event.target.value;renderView();}
  if(event.target.id==='p-workspace-select'){const workspace=workspaceCache.find(item=>item.id===event.target.value);if(workspace){$('#workspace-name').value=workspace.name;$('#workspace-path').value=workspace.rootPath;$('#workspace-base-ref').value=workspace.baseRef;$('#workspace-test').value=workspace.testCommand;$('#workspace-lint').value=workspace.lintCommand;$('#workspace-build').value=workspace.buildCommand;}}
});
root.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!$('#task-drawer').hidden){closeTask();return;}
  if(event.key==='Escape'&&$('#model-dialog').open){$('#model-dialog').close();return;}
  if(event.key==='Escape'&&$('#realrun-dialog').open){$('#realrun-dialog').close();return;}
  if((event.ctrlKey||event.metaKey)&&event.key==='Enter'){event.preventDefault();generate();return;}
  if((event.key==='Enter'||event.key===' ')&&event.target.matches('[data-task]')){event.preventDefault();openTask(event.target.dataset.task);return;}
  if(event.key==='Tab'&&!$('#task-drawer').hidden){const focusable=[...$('#task-drawer').querySelectorAll('button,input,textarea,select')],first=focusable[0],last=focusable.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}
});
let resizeTimer;
window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(view==='graph')renderView();},100);});
try{
  const raw=restore?localStorage.getItem(STORE):null,saved=raw?JSON.parse(raw):null;
  if(saved?.plan?.version===3&&Array.isArray(saved.plan.tasks)&&saved.plan.agents?.length&&saved.plan.spec?.requirements?.length){
    generated=saved.generated??saved.plan.designHistory?.some(h=>h.title!=='生成初始设计');plan=ensurePlanV3(saved.plan);syncAgents(plan);planning=schedule(plan.tasks,plan.config.concurrency);
    execution=saved.execution?.plan?.version===3?saved.execution:null;
    mode=saved.mode==='execution'&&execution?'execution':'design';
    view=mode==='execution'?(['gates','agents','graph','list','timeline','trace'].includes(saved.view)?saved.view:'timeline'):(['gates','agents','graph','list','trace'].includes(saved.view)?saved.view:'gates');
    selectedTaskId=saved.selectedTaskId||'';selectedRequirementId=saved.selectedRequirementId||'';selectedAgentId=saved.selectedAgentId||'';
    $('#spec-editor').value=saved.draft||'';$('#sample-select').value=saved.sample||'custom';$('#pm-mode').value=saved.pmMode||'rule';draftTitle=saved.draftTitle||plan.title;applyConfig(saved.config||plan.config);baseline=saved.baseline||fingerprint();restored=true;
  }
}catch{/* Fall back to the structured default sample. */}
if(!restored){
  $('#spec-editor').value=SAMPLES.campus.text;applyConfig(DEFAULT_CONFIG);plan=decompose(parseSpec(SAMPLES.campus.text),DEFAULT_CONFIG);syncAgents(plan);planning=schedule(plan.tasks,3);ensurePlanV3(plan);
  plan.designHistory=[{revision:1,at:new Date().toISOString(),type:'generate',title:'生成初始设计',detail:`${plan.tasks.length} 项任务 · ${planning.makespan} 工时`,taskCount:plan.tasks.length,makespan:planning.makespan}];
  baseline=fingerprint();
}
renderResult();updateDirty();




$('#pm-mode').addEventListener('change',updateDirty);

function snapshot(){return {plan,planning,execution,realRun,realRunCurrent:realRunCurrent(),baseline,generated,dirty:isDirty(),busy:pmBusy,mode,view,draft:$('#spec-editor').value};}
function record(){return { schemaVersion:4, generated, pmMode:$('#pm-mode').value, plan, planning, execution, realRunBinding, mode, view, selectedTaskId, selectedRequirementId, selectedAgentId, draft:$('#spec-editor').value, config:getConfig(), sample:$('#sample-select').value, draftTitle, baseline };}
return {snapshot,generate,approveDesign,publishExecution,toggleSimulation,exportPlan,openModelDialog,openRealRunDialog,exportState:record,
  restore(saved){
    if(!saved)return false;
    cancelGeneration();stopSimulation(false);realRunSource?.close();realRunSource=null;realRun=null;realRunBinding=saved.realRunBinding||null;
    if(saved.plan&&saved.generated){plan=ensurePlanV3(structuredClone(saved.plan));plan.generationId ||= uniqueId();planning=schedule(plan.tasks,plan.config.concurrency);}
    execution=saved.execution?structuredClone(saved.execution):null;if(execution?.status==='running')execution.status='paused';
    generated=Boolean(saved.generated);upstreamStale=false;mode='design';view='graph';draftTitle=saved.draftTitle||plan.title;
    $('#spec-editor').value=saved.draft||'';$('#sample-select').value=saved.sample||'custom';$('#pm-mode').value=saved.pmMode||'rule';applyConfig(saved.config||plan.config);baseline=saved.baseline||fingerprint();
    renderResult();updateDirty();if(realRunBinding?.id)syncRealRun(realRunBinding.id).then(()=>{if(realRun)subscribeRealRun(realRun.id);});return true;
  },
  clear(){cancelGeneration();closeTask();stopSimulation(false);realRunSource?.close();realRunSource=null;execution=null;realRun=null;realRunBinding=null;generated=false;upstreamStale=false;plan.designApproved=false;$('#spec-editor').value='';$('#sample-select').value='custom';$('#pm-mode').value='rule';applyConfig(DEFAULT_CONFIG);draftTitle='未命名产品';baseline='__no_plan__';mode='design';view='gates';renderResult();updateDirty();},
  show(nextView='graph',nextMode='design'){mode=nextMode;view=nextView;renderResult();},
  acceptSpec(text,title){cancelGeneration();stopSimulation(false);upstreamStale=false;generated=false;plan.designApproved=false;$('#spec-editor').value=text;$('#sample-select').value='custom';draftTitle=title;mode='design';view='gates';updateDirty();renderResult();},
  markUpstreamStale(value){if(upstreamStale===value)return;upstreamStale=value;updateDirty();renderResult();},
  stop(){stopSimulation(false);},
};

}
