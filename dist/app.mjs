import { mountModelSettings } from './model-settings.mjs';
import { DEFAULT_CONFIG, SAMPLES, parseSpec, decompose, schedule } from './engine.mjs';
import { DEFAULT_SAMPLE_ID } from './personal-notes-sample.mjs';
import { readSpecFile } from './importer.mjs';
import { buildWorkflowMap, mountWorkflowMap } from './workflow-map.mjs';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, x => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[x]));
const paths = {
  workflow:'<rect x="3" y="3" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><path d="M6 8v8m0-5h12v5"/>',
  list:'<path d="M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1"/>',
  timeline:'<path d="M3 3v18h18M6 6h7M10 11h9M15 16h6"/>',
  link:'<path d="m10 13 4-4m-6 6-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 3 1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0" transform="translate(1 1)"/>',
  agent:'<circle cx="8" cy="8" r="3"/><circle cx="17" cy="7" r="2.5"/><circle cx="16" cy="17" r="3"/><path d="M10.5 9.5 14.5 15M10 8h4.5M15.5 9.5 16 14"/>',
  shield:'<path d="M12 3 20 6v5c0 5-3.4 8.7-8 10-4.6-1.3-8-5-8-10V6Z"/><path d="m9 12 2 2 4-4"/>',
  activity:'<path d="M3 12h4l2-6 4 12 2-6h6"/>',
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
document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); });
const STORE = 'se-workflow-prototype-v5';
let plan, planning, execution = null;
let mode = 'design', view = 'gates', zoom = 1, timer = null, toastTimer, lastFocus;
let search = '', roleFilter = '';
let selectedTaskId = '', selectedRequirementId = '', selectedAgentId = '';
let obsRuns = [], obsMetrics = null, obsReplay = null, obsSelectedRunId = '', obsCategory = '';
let obsReplayIndex = 0, obsPlayTimer = null, obsRefreshTimer = null, obsEventSource = null, obsEventSourceRunId = '', obsError = '';
let obsAttempts = [], obsApprovals = [], obsArtifacts = [], obsDeployments = [], obsLiveLogs = {}, obsCompareData = null, obsCompareRunId = '', obsDagRun = null, obsLoadEpoch = 0;
let draftTitle = SAMPLES[DEFAULT_SAMPLE_ID].title, baseline = '', restored = false;
let workspaceSection='requirements', requirementsMount=null, requirementsApi=null, handoffSource=null;
const SECTION_KEY='se-workflow-active-section';
const initialWorkspaceParams=new URLSearchParams(location.search);
const workspaceLabels={workflow:['全流程图'],requirements:['想法与需求'],planning:['设计与编排'],execute:['执行与测试'],observability:['观测与复盘']};

function syncWorkspaceHeader(){
  const labels=workspaceLabels[workspaceSection]||workspaceLabels.planning;
  $('#workspace-heading').textContent=labels[0];
  $('#workflow-workspace').hidden=workspaceSection!=='workflow';
  $('#requirements-workspace').hidden=workspaceSection!=='requirements';
  $('#planning-workspace').hidden=!['planning','observability'].includes(workspaceSection);
  $('#execution-workspace').hidden=workspaceSection!=='execute';
  $('#planning-workspace').dataset.section=workspaceSection;
  $('#planning-workspace').setAttribute('aria-label',workspaceSection==='observability'?'观测与复盘':'设计与编排');
  $('#export-button').hidden=workspaceSection!=='planning';
  $('#reset-button').hidden=workspaceSection!=='planning';
  
  document.querySelectorAll('[data-workspace-section]').forEach(button=>{
    const active=button.dataset.workspaceSection===workspaceSection;
    button.classList.toggle(button.classList.contains('pipeline-step')?'current':'active',active);
    if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
  });
  document.querySelectorAll('.sidebar [data-nav]').forEach(button=>{
    const active=workspaceSection==='observability'?button.dataset.nav==='observability':workspaceSection==='planning'&&(button.dataset.nav===view||(button.dataset.nav==='gates'&&['gates','graph','agents'].includes(view)));
    button.classList.toggle('active',active);
    if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
  });
}

async function ensureRequirements(){
  if(requirementsApi)return requirementsApi;
  if(requirementsMount)return requirementsMount;
  const host=$('#requirements-host');
  requirementsMount=(async()=>{
    const [response,module]=await Promise.all([fetch('/classroom1-online.html',{cache:'no-store'}),import('./classroom1-online.mjs')]);
    if(!response.ok)throw new Error('需求工作台无法加载');
    const doc=new DOMParser().parseFromString(await response.text(),'text/html');
    const root=host.shadowRoot||host.attachShadow({mode:'open'});
    root.replaceChildren();
    for(const href of ['/classroom1-online.css','/polish.css','/requirements-workspace.css']){
      const link=document.createElement('link');link.rel='stylesheet';link.href=href;root.append(link);
    }
    const shell=document.createElement('div');shell.className='integrated-requirements';
    for(const selector of ['.c1-sidebar','.c1-shell','#new-case-dialog','#model-dialog','#toast']){
      const element=doc.querySelector(selector);
      if(!element)throw new Error('需求界面缺少必要模块');
      shell.append(document.importNode(element,true));
    }
    shell.querySelector('.c1-brand')?.remove();shell.querySelector('.c1-side-bottom')?.remove();
    const toolbar=document.createElement('div');toolbar.className='integrated-toolbar';
    toolbar.append(shell.querySelector('.c1-sidebar'),shell.querySelector('.c1-topbar'));
    shell.prepend(toolbar);
    root.append(shell);
    requirementsApi=module.mountClassroom1(root,{onHandoff:handoffRequirements,initialTab:initialWorkspaceParams.get('tab'),openConfig:initialWorkspaceParams.get('config')==='1'});
    await requirementsApi.ready;
    return requirementsApi;
  })().catch(error=>{
    const target=host.shadowRoot||host;
    target.replaceChildren();const p=document.createElement('p');p.className='workspace-loading';p.textContent=`需求工作台加载失败：${error.message}。请刷新页面重试。`;target.append(p);requirementsMount=null;requirementsApi=null;throw error;
  });
  return requirementsMount;
}

function openWorkspace(section,requestedView){
  if(section==='observability'&&workspaceSection==='execute'&&realRun)obsSelectedRunId=realRun.id;
  workspaceSection=section;
  try{localStorage.setItem(SECTION_KEY,section);const url=new URL(location.href);url.searchParams.set('section',section);url.searchParams.delete('config');history.replaceState(null,'',url);}catch{}
  if(section==='workflow'){
    closeObsLive();stopObsReplay();closeTask();syncWorkspaceHeader();refreshWorkflowMap();
  }else if(section==='requirements'){
    closeObsLive();stopObsReplay();closeTask();
    syncWorkspaceHeader();ensureRequirements().catch(()=>{});
  }else if(section==='execute'){
    closeObsLive();stopObsReplay();closeTask();
    syncWorkspaceHeader();enterExecutionPage();
  }else{
    if(section==='observability')view='observability';
    else if(requestedView)view=requestedView;
    else if(view==='observability')view='gates';
    if(view!=='observability'){closeObsLive();stopObsReplay();}
    syncWorkspaceHeader();renderResult();
    if(view==='observability')loadObservability();
    save();
  }
  window.scrollTo({top:0,behavior:'instant'});
}

function showHandoffSource(){
  const el=$('#handoff-source');
  el.hidden=!handoffSource;
  if(handoffSource)el.textContent=`来自需求案例：${handoffSource.title} · 基线 ${handoffSource.baseline||'已确认'}${$('#spec-editor').value!==handoffSource.original?' · 规格已编辑':''}`;
}

async function handoffRequirements({caseId,title,baseline:caseBaseline}){
  const id=encodeURIComponent(caseId);
  const state=await requestJson(`/api/classroom1/cases/${id}`);
  if(state.approvals?.baseline?.status!=='Confirmed')throw new Error('需求基线尚未确认，不能进入编排');
  const response=await fetch(`/api/classroom1/cases/${id}/design-spec`,{cache:'no-store'});
  if(!response.ok)throw new Error('无法读取需求设计规格');
  const text=await response.text();
  if(!text.trim())throw new Error('已确认的设计规格为空');
  if(fingerprint()!==baseline&&$('#spec-editor').value!==text&&!window.confirm('当前编排编辑器有尚未生成的修改。是否替换为已确认的需求规格？'))return;
  handoffSource={caseId,title:state.title||title,baseline:state.baseline||caseBaseline,original:text,importedAt:new Date().toISOString()};
  $('#spec-editor').value=text;$('#sample-select').value='custom';draftTitle=state.title||title;
  // A new source requires a fresh plan and design confirmation. Do not auto-call a paid model.
  baseline='';mode='design';view='gates';
  selectedTaskId='';selectedRequirementId='';selectedAgentId='';
  openWorkspace('planning','gates');updateDirty();notify('需求规格已导入，请生成任务与编排并完成 G2 确认');
}
const kindColors = { design:['#f0ecf7','#a08eb6'], backend:['#edf5ef','#7ba28b'], frontend:['#edf2f9','#8b9fba'], qa:['#faf3e5','#b6a06b'], review:['#faf3e5','#b6a06b'], release:['#eff5e8','#91a576'], feature:['#edf5ef','#7ba28b'] };
const getConfig = () => Object.fromEntries(Object.keys(DEFAULT_CONFIG).map(key => [key, key === 'concurrency' ? Number($('#'+key).value) : $('#'+key).value]));
const fingerprint = () => JSON.stringify([$('#spec-editor').value, getConfig(), $('#pm-mode').value]);
const applyConfig = config => { for (const key of Object.keys(DEFAULT_CONFIG)) $('#'+key).value = config[key] ?? DEFAULT_CONFIG[key]; };
const currentPlan = () => mode === 'execution' && execution ? execution.plan : plan;
const currentSchedule = () => mode === 'execution' && execution ? execution.planning : planning;
const taskAgent = (task, source = currentPlan()) => source?.agents?.find(agent => agent.id === task.ownerAgentId) || null;
const runtimeState = id => execution?.taskStates?.[id]?.status || 'pending';
const statusLabel = status => ({ pending:'待执行', ready:'待运行', running:'执行中', paused:'已暂停', waiting_human:'等待审批', retrying:'自动重试中', cancelled:'已取消', rolled_back:'已回滚', done:'已完成', completed:'已完成', succeeded:'已成功', failed:'已失败', checking:'验证中', verified:'已验证', blocked:'受阻', planned:'已建模', modeled:'已建模' }[status] || status || '待执行');
const gateLabel = status => ({ passed:'已通过', conditional:'有条件通过', blocked:'存在阻断', pending:'待完成' }[status] || status);
function gateState(source = currentPlan(), run = execution) {
  const quality = source.spec.quality?.score ?? 0;
  const evidenceReady = source.tasks.filter(task => (task.evidence || []).length > 0).length;
  const acceptedEvidence = source.tasks.filter(task => task.evidenceStatus === 'verified').length;
  const live=source===plan&&!run&&realRunMatchesPlan()?realRun:null;
  const verified=live?.tasks?.filter(task=>task.status==='verified').length||0;
  return [
    { id:'G1', name:'规格门', status: quality >= 80 ? 'passed' : 'blocked', detail:`设计结构检查 ${quality}% · ${source.spec.requirements.length} 项需求` },
    { id:'G2', name:'设计确认', status: source.designApproved ? 'passed' : quality >= 80 ? 'pending' : 'blocked', detail:source.designApproved ? `已由人类确认 · ${new Date(source.designApprovedAt).toLocaleString()}` : '需要人类负责人确认设计范围与任务计划' },
    { id:'G3', name:'执行冻结', status: live||run ? 'passed' : 'pending', detail: live ? `真实运行已冻结设计 D${source.designRevision}` : run ? `模拟快照 ${run.id} · D${run.designRevision}` : '启动执行时冻结当前确认设计' },
    { id:'G4', name:'验收证据', status: live ? (live.status==='succeeded'?(verified===source.tasks.length&&acceptedEvidence===source.tasks.length?'passed':'conditional'):live.status==='failed'?'blocked':'pending') : run?.status === 'completed' ? (acceptedEvidence === source.tasks.length ? 'passed' : 'conditional') : 'pending', detail:live ? `真实任务验证 ${verified}/${source.tasks.length} · 人工验收 ${acceptedEvidence}/${source.tasks.length}` : `已验证证据 ${acceptedEvidence}/${source.tasks.length} · 已提交证据 ${evidenceReady}/${source.tasks.length}` },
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


function notify(message) { clearTimeout(toastTimer); $('#toast').textContent = message; $('#toast').hidden = false; toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 3500); }
function updateDirty() {
  $('#char-count').textContent = `${$('#spec-editor').value.length} 字`;
  if(mode==='design'&&plan)$('#plan-status').textContent=fingerprint()!==baseline?'输入已修改 · 待重新生成':plan.designApproved?'设计已确认 · 可进入执行':'设计已就绪 · 待确认';
  showHandoffSource();
  if (mode === 'design' && plan) renderContextBar();
  save();
}
function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify({ schemaVersion:4, pmMode:$('#pm-mode').value, plan, planning, execution, mode, view, selectedTaskId, selectedRequirementId, selectedAgentId, draft:$('#spec-editor').value, config:getConfig(), sample:$('#sample-select').value, draftTitle, baseline, handoffSource }));
    $('#save-label').textContent = mode === 'design' ? '设计已保存到本机浏览器' : '执行快照已保存到本机浏览器';
  } catch { $('#save-label').textContent = '浏览器存储不可用，请导出计划保存'; }
}
function stopSimulation(reset = true) {
  clearInterval(timer); timer = null;
  if (!execution) return;
  execution.status = execution.time >= execution.planning.makespan ? 'completed' : 'paused';
  if (reset) { execution.time = 0; execution.status = 'ready'; resetTaskStates(execution); }
}
let pmBusy=false;
async function generate() {
  if(pmBusy)return;
  const button=$('#generate-button'),submitted=fingerprint(),text=$('#spec-editor').value,config=getConfig(),pmMode=$('#pm-mode').value;
  $('#input-error').hidden=true;pmBusy=true;button.disabled=true;button.setAttribute('aria-busy','true');
  try{
    let nextPlan,nextSchedule;
    if(pmMode==='model'){
      if(location.protocol==='file:'||location.hostname.endsWith('.chatgpt.site'))throw new Error('真实 PM 需要本机服务：请运行 npm start 后打开本机网址；当前页面可使用规则演示。');
      const model=await refreshModelStatus();
      if(!model)throw new Error('无法连接本机服务。请确认已运行 npm start，然后刷新页面。');
      if(!model.configured)throw new Error('尚未配置默认模型。请点击右上角“多 Agent 配置”，填写服务地址、模型和 API Key。');
      const response=await requestJson('/api/plans/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({specText:text,config})});
      nextPlan=response.plan;nextSchedule=response.planning;
    }else{
      nextPlan=decompose(parseSpec(text,draftTitle),config);nextSchedule=schedule(nextPlan.tasks,nextPlan.config.concurrency);
    }
    closeTask();stopSimulation(true);ensurePlanV3(nextPlan);
    if(handoffSource)nextPlan.requirementsSource={caseId:handoffSource.caseId,title:handoffSource.title,baseline:handoffSource.baseline,importedAt:handoffSource.importedAt,modified:text!==handoffSource.original};
    nextPlan.designApproved=false;nextPlan.designApprovedAt=null;
    nextPlan.designHistory=[{revision:1,at:new Date().toISOString(),type:'generate',title:'生成初始计划',detail:nextPlan.tasks.length+' 项任务 · '+nextSchedule.makespan+' 工时',taskCount:nextPlan.tasks.length,makespan:nextSchedule.makespan}];
    plan=nextPlan;planning=nextSchedule;baseline=submitted;zoom=1;mode='design';view='gates';
    search='';roleFilter='';selectedTaskId='';selectedRequirementId='';selectedAgentId='';
    renderResult();updateDirty();save();
    notify((pmMode==='model'?'真实 PM 生成并通过程序校验':'规则演示生成')+'：'+plan.tasks.length+' 项任务'+(fingerprint()!==submitted?'；输入已变化，请重新生成':''));
  }catch(error){
    $('#input-error').textContent=error.message;$('#input-error').hidden=false;
    button.scrollIntoView({block:'nearest'});
  }finally{pmBusy=false;button.disabled=false;button.removeAttribute('aria-busy');}
}
function designSummary() {
  const source=currentPlan(),design=source.spec.design||{},generation=source.generation||{mode:'rule'},mods=design.modules||[],quality=source.spec.quality||{};
  const origin=generation.mode==='model'?'真实 PM · '+(generation.model||'已配置模型'):'规则演示 · 未调用模型';
  const checks=(quality.checks||[]).map(c=>'<li class="'+(c.passed?'passed':'missing')+'">'+(c.passed?'✓ ':'待补充：')+esc(c.name)+'</li>').join('');
  const cards=mods.map(m=>'<article><strong>'+esc(m.id+' '+m.name)+'</strong><small>'+esc(m.type+' · '+m.requirementIds.join('、'))+'</small><p>'+esc(m.description)+'</p><code>'+esc(m.files.join('，'))+'</code><div>'+source.tasks.filter(t=>(t.moduleIds||[]).includes(m.id)).map(t=>'<button class="impact-chip" data-task="'+esc(t.id)+'">'+esc(t.id)+'</button>').join('')+'</div></article>').join('');
  return '<section class="design-contract-card"><div class="section-kicker">DESIGN → TASK PLAN</div><h3>'+esc(origin)+'</h3><p>交付形态：'+esc(design.projectKind||'未声明')+' · 设计版本：'+esc(design.version||'待补充')+' · 模块 '+mods.length+' 个。结构检查只验证字段、引用和图，不保证业务设计正确；请在 G2 人工复核。</p><details><summary>设计结构检查 '+quality.score+'% · '+(quality.missing||[]).length+' 项待补充</summary><ul class="design-checks">'+checks+'</ul></details><div class="design-module-grid">'+(cards||'<p>尚未定义模块、文件范围和输入输出；当前仅供规则预览。</p>')+'</div></section>';
}
function metric(label, value, unit, name) { return `<div class="metric"><div class="metric-top">${icon(name)}${label}</div><div class="metric-value">${value}<small>${unit}</small></div></div>`; }
function renderContextBar() {
  if (mode === 'execution') {
    if (!execution) {
      $('#context-bar').innerHTML = `<div class="context-item execution-context"><span>执行态</span><strong>暂无执行快照</strong><small>点击“创建模拟快照”</small></div>`;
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
  $('#context-bar').innerHTML = `<div class="context-item spec-context"><span>设计结构检查</span><strong>${quality.score}%</strong><small>${quality.missing.length ? `待补充：${quality.missing.join('、')}` : '结构化要点完整'}</small></div><div class="context-channels">${channels.map(([name,value]) => `<div class="context-chip ${value ? 'filled' : ''}">${name}<b>${value}</b></div>`).join('')}</div><div class="context-item gate-context"><span>阶段门</span><strong>G1 ${gateLabel(gates[0].status)}</strong><small>G2 ${gateLabel(gates[1].status)} · G3 ${gateLabel(gates[2].status)}</small></div><div class="context-item agent-context"><span>Agent 模型</span><strong>${plan.agents.length}</strong><small>显式负责人 · 输入输出 · 证据链</small></div>${impact}${selection}`;
}
function renderResult() {
  const sourcePlan = currentPlan();
  $('#project-title').textContent = sourcePlan.title;
  document.querySelectorAll('[data-mode]').forEach(button => button.classList.toggle('selected', button.dataset.mode === mode));
  if (mode === 'design') {
    const dirty = fingerprint() !== baseline;
    $('#plan-status').textContent = dirty ? '设计输入已变更 · 待重新生成' : plan.designApproved ? '设计已确认 · 可进入执行' : '设计已就绪 · 待确认';
    $('#run-version').hidden = true;
    $('#simulate-label').textContent = '进入执行与测试'; $('#simulate-button [data-icon]').innerHTML = icon('play');
    $('#metrics').innerHTML = metric('开发任务',plan.tasks.length,'项','list') + metric('显式 Agent',plan.agents.length,'个','agent') + metric('依赖关系',plan.tasks.reduce((sum,task)=>sum+task.deps.length,0),'条','link') + metric('计划时长',planning.makespan,'工时','clock');
    $('#validation-label').textContent = (plan.generation?.mode==='model'?'真实 PM · 程序结构校验通过':'规则演示 · 未调用 PM 模型') + ' · '+plan.spec.requirements.length+' 项需求';
    $('.result-tabs [data-view="timeline"]').hidden = true;
    if (!['gates','agents','graph','list','trace','observability'].includes(view)) view = 'gates';
  } else if (!execution) {
    $('#plan-status').textContent = '模拟态 · 暂无快照'; $('#run-version').hidden = true;
    $('#simulate-label').textContent = '创建模拟快照'; $('#metrics').innerHTML = '';
    $('#validation-label').textContent = '设计态与执行态已隔离';
    $('.result-tabs [data-view="timeline"]').hidden = false; view = 'timeline';
  } else {
    const tasks = execution.plan.tasks;
    const done = tasks.filter(task => runtimeState(task.id) === 'done').length;
    const running = tasks.filter(task => runtimeState(task.id) === 'running').length;
    $('#plan-status').textContent = execution.status === 'completed' ? '执行快照已完成 · 未运行真实代码' : execution.status === 'paused' ? '执行快照已暂停' : execution.status === 'running' ? '执行快照运行中' : '执行快照已发布';
    $('#run-version').hidden = false; $('#run-version').textContent = `${execution.id} · D${execution.designRevision}`;
    $('#simulate-label').textContent = timer ? '暂停模拟' : execution.status === 'completed' ? '重新模拟' : execution.status === 'paused' ? '继续模拟' : '开始模拟';
    $('#simulate-button [data-icon]').innerHTML = icon(timer ? 'pause' : 'play');
    $('#metrics').innerHTML = metric('执行任务',tasks.length,'项','list') + metric('已完成',done,'项','fit') + metric('执行中',running,'项','play') + metric('快照时间',Math.min(execution.planning.makespan,Math.round(execution.time*10)/10),'工时','clock');
    $('#validation-label').textContent = `冻结执行快照 · Agent ${execution.plan.agents.length} 个 · 设计修订 D${execution.designRevision}`;
    $('.result-tabs [data-view="timeline"]').hidden = false;
    if (!['gates','agents','graph','list','timeline','trace','observability'].includes(view)) view = 'timeline';
  }
  document.querySelectorAll('[data-view]').forEach(button => { button.classList.toggle('selected', button.dataset.view === view); button.setAttribute('aria-selected', button.dataset.view === view); });
  document.querySelectorAll('[data-nav]').forEach(button => button.classList.toggle('active', button.dataset.nav === view));
  $('#tab-count').textContent = `${sourcePlan.spec.requirements.length} 项需求 · ${sourcePlan.tasks.length} 个任务`;
  renderContextBar(); renderView();syncWorkspaceHeader();
}
function formatDuration(ms) {
  if (!ms) return '0s';
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60000)}m ${Math.round(ms % 60000 / 1000)}s`;
}
function closeObsLive() {
  obsEventSource?.close();obsEventSource=null;obsEventSourceRunId='';
  clearTimeout(obsRefreshTimer);obsRefreshTimer=null;
}
async function loadObservability(runId = obsSelectedRunId) {
  obsError = '';
  try {
    const [runs, metrics] = await Promise.all([
      requestJson('/api/observability/runs?limit=100'),
      requestJson('/api/observability/metrics'),
    ]);
    obsRuns = Array.isArray(runs) ? runs : [];
    obsMetrics = metrics;
    const selected = runId || obsSelectedRunId || obsRuns[0]?.id || '';
    // 首次进入观测页也必须订阅当前运行；此前只有再次点击左侧条目才会建立 SSE。
    if (selected && obsRuns.some(run => run.id === selected)) await loadObservabilityRun(selected, true);
    else { obsSelectedRunId = ''; obsReplay = null; obsLiveLogs = {}; obsCompareData = null; obsCompareRunId = ''; closeObsLive(); }
  } catch (error) {
    obsError = `无法加载观测数据：${error.message}。请通过 npm start 打开本地服务。`;
    obsRuns = []; obsMetrics = null; obsReplay = null; closeObsLive();
  }
  renderResult();
}
async function loadObservabilityRun(runId, subscribe = true) {
  if (obsSelectedRunId !== runId) {
    // 切换运行时清理上一个运行的实时日志、对比结果与待执行的刷新定时器。
    obsSelectedRunId = runId;obsLiveLogs = {};obsCompareData = null;obsCompareRunId = '';obsReplay = null;obsReplayIndex = 0;obsCategory = '';
    clearTimeout(obsRefreshTimer);obsRefreshTimer = null;obsEventSource?.close();obsEventSource = null;obsEventSourceRunId = '';
  }
  const epoch = ++obsLoadEpoch;
  const [replay,attempts,approvals,artifacts,deployments] = await Promise.all([
    requestJson(`/api/observability/runs/${runId}/replay`),
    requestJson(`/api/runs/${runId}/attempts`),
    requestJson(`/api/runs/${runId}/approvals`),
    requestJson(`/api/runs/${runId}/artifacts`),
    requestJson(`/api/runs/${runId}/deployments`),
  ]);
  // 忽略已经过期的响应（快速切换运行、或较早的刷新晚到）。
  if (epoch !== obsLoadEpoch || obsSelectedRunId !== runId) return;
  const previousCount = obsReplay?.frames?.length || 0;
  const previousIndex = obsReplayIndex;
  const wasAtLatest = subscribe || previousCount === 0 || previousIndex >= previousCount - 1;
  obsReplay=replay; obsAttempts=attempts||[]; obsApprovals=approvals||[]; obsArtifacts=artifacts||[]; obsDeployments=deployments||[];
  const frameCount = replay.frames?.length || 0;
  // 实时刷新时，如果用户正在回看历史帧，保持当前位置；否则跟随最新帧。
  obsReplayIndex = wasAtLatest ? Math.max(0, frameCount - 1) : Math.min(previousIndex, Math.max(0, frameCount - 1));
  if (!['running','paused','waiting_human','ready'].includes(replay.run?.status)) { obsEventSource?.close();obsEventSource=null;obsEventSourceRunId='';clearTimeout(obsRefreshTimer);obsRefreshTimer=null; }
  if (subscribe) subscribeObsRun(runId);
  renderResult();
}
function scheduleObsRefresh(runId) {
  if (obsSelectedRunId !== runId) return;
  clearTimeout(obsRefreshTimer);
  obsRefreshTimer = setTimeout(async () => {
    if (obsSelectedRunId !== runId) return;
    try {
      await loadObservabilityRun(runId, false);
      const runs = await requestJson('/api/observability/runs?limit=100');
      const metrics = await requestJson('/api/observability/metrics');
      if (obsSelectedRunId !== runId) return;
      obsRuns = Array.isArray(runs) ? runs : obsRuns;
      obsMetrics = metrics;
      renderResult();
    } catch { /* 保留最后一次成功观测到的状态 */ }
  }, 150);
}
function subscribeObsRun(runId) {
  if (obsEventSource && obsEventSourceRunId === runId) return;
  obsEventSource?.close();obsEventSource = null;obsEventSourceRunId = '';
  const run = obsRuns.find(item => item.id === runId);
  if (!run || !['running','paused','waiting_human','ready'].includes(run.status)) return;
  const source = new EventSource(`/api/runs/${runId}/events`);
  obsEventSource = source;obsEventSourceRunId = runId;
  // 断线期间事件不会重放：每次连接/重连建立后主动拉取一次最新快照。
  source.addEventListener('open', () => { if (obsEventSource === source && obsSelectedRunId === runId) scheduleObsRefresh(runId); });
  source.addEventListener('run', event => {
    if (obsEventSource !== source || obsSelectedRunId !== runId) return;
    try {
      const payload=JSON.parse(event.data);
      if(payload.type==='node.log'){
        const key=payload.nodeId+':'+payload.attemptNo;
        obsLiveLogs[key]=(obsLiveLogs[key]||'')+payload.chunk;
        renderResult();
        return;
      }
    } catch { /* ignore malformed stream frames */ }
    scheduleObsRefresh(runId);
  });
}
function filteredObsFrames() {
  const frames = obsReplay?.frames || [];
  return obsCategory ? frames.filter(frame => frame.category === obsCategory) : frames;
}
function stopObsReplay() { clearInterval(obsPlayTimer); obsPlayTimer = null; }
function obsStep(delta) {
  const frames = filteredObsFrames(); if (!frames.length) return;
  obsReplayIndex = Math.max(0, Math.min(frames.length - 1, obsReplayIndex + delta));
  renderResult();
}
function toggleObsReplay() {
  if (obsPlayTimer) { stopObsReplay(); renderResult(); return; }
  const frames = filteredObsFrames(); if (!frames.length) return;
  if (obsReplayIndex >= frames.length - 1) obsReplayIndex = 0;
  obsPlayTimer = setInterval(() => {
    const current = filteredObsFrames();
    if (obsReplayIndex >= current.length - 1) { stopObsReplay(); renderResult(); return; }
    obsReplayIndex += 1; renderResult();
  }, 650);
  renderResult();
}
async function obsRunAction(runId, action) {
  try { await requestJson(`/api/runs/${runId}/${action}`, { method:'POST', headers:{'Content-Type':'application/json'}, body:'{}' }); await loadObservability(runId); }
  catch (error) { obsError = error.message; renderResult(); }
}
async function obsRetry(runId, nodeId) {
  try { await requestJson(`/api/runs/${runId}/nodes/${nodeId}/retry`, { method:'POST', headers:{'Content-Type':'application/json'}, body:'{}' }); await loadObservability(runId); }
  catch (error) { obsError = error.message; renderResult(); }
}
async function obsDecideApproval(runId,approvalId,decision){
  try{await requestJson(`/api/runs/${runId}/approvals/${approvalId}/decide`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({decision,decidedBy:'课堂演示操作员',comment:decision==='approved'?'演示批准':'演示拒绝'})});await loadObservability(runId);}catch(error){obsError=error.message;renderResult();}
}
async function obsRollback(runId){
  try{await requestJson(`/api/runs/${runId}/rollback`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({reason:'课堂演示手动回滚'})});await loadObservability(runId);}catch(error){obsError=error.message;renderResult();}
}
async function loadRunComparison(runId){
  if(!runId){obsCompareRunId='';obsCompareData=null;renderResult();return;}
  try{obsCompareRunId=runId;obsCompareData=await requestJson(`/api/observability/compare?left=${encodeURIComponent(obsSelectedRunId)}&right=${encodeURIComponent(runId)}`);renderResult();}catch(error){obsError=error.message;renderResult();}
}
function openDagEditor(run){
  obsDagRun=run;
  const nodes=run.nodes||[];
  $('#dag-editor').innerHTML=nodes.map(node=>`<div class="dag-edit-row" data-node-id="${node.id}"><div><b>${esc(node.name)}</b><small>${esc(node.key||node.kind)}</small></div><div class="dag-deps">${nodes.filter(other=>other.id!==node.id).map(other=>`<label><input type="checkbox" value="${other.id}" ${node.dependsOn?.includes(other.id)?'checked':''}> ${esc(other.name)}</label>`).join('')}</div></div>`).join('');
  $('#dag-dialog').showModal();
}
async function saveDagEditor(){
  if(!obsDagRun)return;
  const dependencies=[...document.querySelectorAll('#dag-editor .dag-edit-row')].map(row=>({nodeId:row.dataset.nodeId,dependsOn:[...row.querySelectorAll('input:checked')].map(input=>input.value)}));
  try{await requestJson(`/api/runs/${obsDagRun.id}/graph`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({dependencies})});$('#dag-dialog').close();obsDagRun=null;await loadObservabilityRun(obsSelectedRunId,false);}catch(error){notify(error.message);}
}
function observationStageCards(frames, run, summary) {
  const first = type => frames.find(frame => frame.type === type) || null;
  const requirements = first('requirements.completed');
  const design = first('design.generated');
  const planEvent = first('plan.generated');
  const frozen = first('workflow.created');
  const terminal = first('workflow.succeeded') || first('workflow.failed');
  const nodeEvents = frames.filter(frame => frame.type.startsWith('node.'));
  const gates = requirements?.payload?.gates || [];
  const gatesPassed = gates.filter(gate => gate.passed).length;
  const requirementsDetail = requirements
    ? `${requirements.payload?.requirements || 0} 项需求 · ${gatesPassed}/${gates.length} 交接门`
    : '等待课堂作业 1 完成需求确认';
  const designDetail = design
    ? `${design.payload?.modules || 0} 个模块 · ${design.payload?.requirements || requirements?.payload?.requirements || 0} 项需求映射`
    : '等待设计规格生成';
  const planDetail = planEvent
    ? `${planEvent.payload?.tasks || 0} 个任务 · ${planEvent.payload?.makespan || 0} 工时`
    : '等待课堂作业 2 完成任务编排';
  const freezeDetail = frozen
    ? `${frozen.payload?.workflowTemplate || run.workflowTemplate || 'web'} 模板 · ${frozen.payload?.run?.nodes?.length || summary?.nodeCount || 0} 个验证节点 · 并发 ${run.maxParallel || 2}`
    : '尚未冻结执行计划';
  const executionDetail = summary?.taskCount
    ? `${summary.verifiedTasks}/${summary.taskCount} 任务已验证 · ${summary.completed}/${summary.nodeCount} 节点完成`
    : summary?.nodeCount
      ? `${summary.completed}/${summary.nodeCount} 节点完成 · ${summary.successRate || 0}% 成功`
      : '尚未进入真实执行';
  const acceptanceDetail = terminal
    ? terminal.type === 'workflow.succeeded'
      ? `运行通过 · ${summary?.verifiedTasks || 0}/${summary?.taskCount || 0} 任务已验证 · ${summary?.eventCount || frames.length} 条事件可追溯`
      : `运行失败 · 保留证据与回放用于复盘`
    : '等待执行结果与复盘结论';
  const executionDone = Boolean(summary?.nodeCount) && summary.completed === summary.nodeCount;
  const stages = [
    { no:'01', kicker:'CLASSROOM 1', title:'需求工程', detail:requirementsDetail, trace:requirements?.type, done:Boolean(requirements), active:!requirements },
    { no:'02', kicker:'HANDOFF', title:'设计规格', detail:designDetail, trace:design?.type, done:Boolean(design), active:Boolean(requirements) && !design },
    { no:'03', kicker:'CLASSROOM 2', title:'任务编排', detail:planDetail, trace:planEvent?.type, done:Boolean(planEvent), active:Boolean(design) && !planEvent },
    { no:'04', kicker:'FREEZE', title:'执行冻结', detail:freezeDetail, trace:frozen?.type, done:Boolean(frozen), active:Boolean(planEvent) && !frozen },
    { no:'05', kicker:'RUNTIME', title:'真实执行', detail:executionDetail, trace:nodeEvents.at(-1)?.type, done:executionDone, active:Boolean(frozen) && ['running','paused'].includes(run.status) && !executionDone },
    { no:'06', kicker:'RETROSPECTIVE', title:'验收复盘', detail:acceptanceDetail, trace:terminal?.type, done:Boolean(terminal), active:executionDone && !terminal },
  ];
  return stages.map(stage => {
    const state = stage.done ? 'complete' : stage.active ? 'active' : 'pending';
    const stateLabel = stage.done ? '已完成' : stage.active ? (run.status === 'paused' ? '已暂停' : '进行中') : '待进入';
    return `<article class="obs-stage-card obs-stage-${state}"><div class="obs-stage-top"><span>${stage.no}</span><b>${stage.title}</b><i>${stateLabel}</i></div><p>${esc(stage.detail)}</p><small>${stage.kicker}${stage.trace ? ` · ${esc(stage.trace)}` : ' · 等待事件'}</small></article>`;
  }).join('');
}
function renderObservability() {
  if (obsError) return `<div class="obs-empty"><h3>观测中心不可用</h3><p>${esc(obsError)}</p><button class="button secondary" data-obs-refresh>重新加载</button></div>`;
  if (!obsRuns.length) return `<div class="obs-empty"><h3>尚无真实运行</h3><p>开始一次研发或验证运行后，即可查看任务进度、测试结果和日志。</p><div class="obs-empty-actions"><button class="button primary" data-workspace-section="execute">进入执行与测试</button><button class="button secondary" data-obs-refresh>刷新列表</button></div></div>`;
  const selected = obsReplay?.run || obsRuns.find(run => run.id === obsSelectedRunId) || obsRuns[0];
  const summary = obsReplay?.summary || selected.summary;
  const allFrames = obsReplay?.frames || [];
  const frames = filteredObsFrames();
  obsReplayIndex = Math.min(obsReplayIndex, Math.max(0, frames.length - 1));
  const currentFrame = frames[obsReplayIndex] || null;
  const stageCards = observationStageCards(allFrames, selected, summary);
  const eventCategories = ['all','requirements','design','lifecycle','execution','human','gate','model','tool','runtime'];
  const runList = obsRuns.map(run => `<button class="obs-run-item ${run.id===selected.id?'selected':''}" data-obs-run="${run.id}"><div><strong>${esc(run.designTitle)}</strong><small>${esc(run.workspaceName)} · ${esc(run.workflowTemplate||'web')}</small></div><span class="obs-status obs-${run.status}">${statusLabel(run.status)}</span><b>${run.eventCount||0} events</b></button>`).join('');
  const maxNodeDuration = Math.max(1,...(summary?.nodes||[]).map(node=>node.durationMs));
  const nodeRows = (summary?.nodes||[]).map(node => `<div class="obs-node-row"><div><span class="mono">${node.kind}</span><strong>${esc(node.name)}</strong><small>${statusLabel(node.status)} · ${formatDuration(node.durationMs)} · 尝试 ${node.attemptCount||0}/${node.maxAttempts||1}${node.taskIds?.length?` · 关联 ${node.taskIds.join(' / ')}`:''}${node.dependsOn?.length?` · 前置 ${node.dependsOn.length}`:''}</small></div><div class="obs-node-track"><i class="obs-node-duration obs-${node.status}" style="width:${Math.max(3,node.durationMs/maxNodeDuration*100)}%"></i></div>${node.status==='failed'?`<button data-obs-retry="${node.nodeId}" class="button secondary">重试</button>`:''}</div>`).join('');
  const taskRows = (summary?.tasks||[]).map(task => `<div class="obs-task-row obs-task-${task.status}"><span class="mono">${task.taskId}</span><div><strong>${esc(task.title)}</strong><small>${esc(task.kind)} · ${esc(task.role||'未指定角色')} · ${task.requirementIds?.length||0} 项需求</small></div><b>${statusLabel(task.status)}</b></div>`).join('');
  const approvalRows = (obsApprovals||[]).map(item => `<div class="obs-delivery-row"><div><b>发布审批 · ${statusLabel(item.status)}</b><small>${esc(item.requestedBy||'system')} → ${esc(item.decidedBy||'等待处理')} ${item.comment?`· ${esc(item.comment)}`:''}</small></div>${item.status==='pending'?`<div class="obs-inline-actions"><button class="button primary" data-obs-approval="${item.id}" data-decision="approved">批准</button><button class="button secondary" data-obs-approval="${item.id}" data-decision="rejected">拒绝</button></div>`:`<span class="obs-status">${statusLabel(item.status)}</span>`}</div>`).join('');
  const deploymentRows = (obsDeployments||[]).map(item => `<div class="obs-delivery-row"><div><b>${esc(item.environment)} · ${esc(item.status)}</b><small>${esc(item.version||'unknown')} · ${esc(item.commitSha?.slice(0,8)||'no commit')}${item.rollbackOf?' · 回滚记录':''}</small></div><span class="obs-status">${esc(item.environment)}</span></div>`).join('');
  const artifactRows = (obsArtifacts||[]).map(item => `<div class="obs-delivery-row"><div><b>${esc(item.name)}</b><small>${esc(item.kind)} · ${item.sizeBytes||0} bytes · ${esc(item.sha256?.slice(0,12)||'no hash')}</small></div><a class="button secondary" href="file:///${esc(item.path.replace(/\\/g,'/'))}" target="_blank" rel="noopener">查看路径</a></div>`).join('');
  const liveLogText = Object.entries(obsLiveLogs).map(([key,value]) => `[${key}]\n${value}`).join('\n\n');
  const compareOptions = obsRuns.filter(run=>run.id!==selected.id).map(run=>`<option value="${run.id}" ${run.id===obsCompareRunId?'selected':''}>${esc(run.designTitle)} · ${statusLabel(run.status)}</option>`).join('');
  const comparePanel = obsCompareData ? `<section class="obs-panel obs-compare-panel"><div class="section-heading"><div><div class="section-kicker">RUN COMPARISON</div><h3>运行对比</h3></div><span>${formatDuration(obsCompareData.left.durationMs)} vs ${formatDuration(obsCompareData.right.durationMs)}</span></div><div class="obs-compare-grid"><article><b>当前运行</b><strong>${obsCompareData.left.successRate}%</strong><small>${obsCompareData.left.verifiedTasks}/${obsCompareData.left.taskCount} 任务 · ${obsCompareData.left.eventCount} 事件</small></article><article><b>对比运行</b><strong>${obsCompareData.right.successRate}%</strong><small>${obsCompareData.right.verifiedTasks}/${obsCompareData.right.taskCount} 任务 · ${obsCompareData.right.eventCount} 事件</small></article></div></section>` : '';
  const terminal = selected.status==='succeeded'||selected.status==='failed'||selected.status==='cancelled'||selected.status==='rolled_back';
  const production = (obsDeployments||[]).some(item=>item.environment==='production'&&item.status==='succeeded');
  const actions = `<div class="obs-actions"><button class="button secondary" data-obs-action="start" data-run-id="${selected.id}" ${!['ready','paused'].includes(selected.status)?'disabled':''}>开始/继续</button><button class="button secondary" data-obs-action="pause" data-run-id="${selected.id}" ${selected.status!=='running'?'disabled':''}>暂停</button><button class="button secondary" data-obs-action="cancel" data-run-id="${selected.id}" ${terminal?'disabled':''}>取消</button>${selected.status==='ready'?`<button class="button secondary" data-obs-dag-edit>编辑 DAG</button>`:''}${production&&selected.status==='succeeded'?`<button class="button secondary" data-obs-rollback>回滚生产</button>`:''}<button class="button secondary" data-obs-refresh>刷新</button><select class="obs-compare-select" data-obs-compare-select><option value="">选择运行对比</option>${compareOptions}</select></div>`;
  const filters = eventCategories.map(category => `<button class="obs-filter ${((category==='all'&&!obsCategory)||category===obsCategory)?'selected':''}" data-obs-category="${category==='all'?'':category}">${category==='all'?'全部':category}</button>`).join('');
  const eventRows = frames.map((frame,index) => `<button class="obs-event-row ${index===obsReplayIndex?'selected':''}" data-obs-frame="${index}"><time>${new Date(frame.createdAt).toLocaleTimeString()}</time><b>${esc(frame.type)}</b><span>${esc(frame.category)}</span><small>${esc(frame.actor)}</small></button>`).join('') || '<div class="empty-result">暂无匹配事件</div>';
  const replay = currentFrame ? `<div class="obs-replay-frame"><span class="mono">${currentFrame.type}</span><strong>#${currentFrame.index+1} · ${new Date(currentFrame.createdAt).toLocaleString()}</strong><small>${esc(currentFrame.actor)}${currentFrame.nodeId?` · ${esc(currentFrame.nodeId)}`:''}</small></div><pre class="obs-payload">${esc(JSON.stringify(currentFrame.payload,null,2).slice(0,16000))}</pre>` : '<div class="empty-result">暂无回放帧</div>';
  return `<div class="observability-view"><aside class="obs-sidebar"><div class="obs-sidebar-head"><div><div class="section-kicker">RUN EXPLORER</div><h3>工作流运行</h3></div><button data-obs-refresh class="icon-button" title="刷新">↻</button></div>${runList}</aside><section class="obs-content"><div class="obs-stage-heading"><div><div class="section-kicker">END-TO-END WORKFLOW</div><h3>统一工作流阶段视图</h3><p>作业 1 需求确认 → 作业 2 任务编排 → 执行冻结 → 真实执行 → 复盘</p></div><button class="button secondary" data-workspace-section="requirements">查看需求工作台</button></div><div class="obs-stage-map">${stageCards}</div><div class="obs-metrics">${metric('总运行',obsMetrics?.totalRuns||0,'次','workflow')}${metric('成功率',obsMetrics?.successRate||0,'%','shield')}${metric('平均耗时',formatDuration(obsMetrics?.averageDurationMs||0),'','clock')}${metric('观测事件',obsMetrics?.totalEvents||0,'条','activity')}</div>${comparePanel}<div class="obs-run-header"><div><div class="section-kicker">TRACE ${selected.id}</div><h3>${esc(selected.designTitle)}</h3><p>${esc(selected.workspaceName)} · ${esc(selected.workflowTemplate||'web')} · 并发 ${selected.maxParallel||2} · ${statusLabel(selected.status)}</p></div>${actions}</div><div class="obs-summary-grid"><div><span>节点完成</span><strong>${summary?.completed||0}/${summary?.nodeCount||0}</strong></div><div><span>节点成功率</span><strong>${summary?.successRate||0}%</strong></div><div><span>执行耗时</span><strong>${formatDuration(summary?.durationMs||0)}</strong></div><div><span>尝试次数</span><strong>${summary?.attemptCount||0}</strong></div><div><span>审批</span><strong>${obsApprovals.length}</strong></div><div><span>部署/产物</span><strong>${obsDeployments.length}/${obsArtifacts.length}</strong></div></div>${taskRows?`<section class="obs-panel obs-task-panel"><div class="section-heading"><div><div class="section-kicker">TASK EXECUTION COVERAGE</div><h3>任务执行覆盖</h3></div><span>${summary?.verifiedTasks||0}/${summary?.taskCount||0} verified</span></div><div class="obs-task-grid">${taskRows}</div></section>`:''}${(approvalRows||deploymentRows||artifactRows)?`<section class="obs-panel obs-delivery-panel"><div class="section-heading"><div><div class="section-kicker">DELIVERY RECORDS</div><h3>审批、部署与产物</h3></div><span>${obsApprovals.length} approvals · ${obsDeployments.length} deployments</span></div><div class="obs-delivery-list">${approvalRows}${deploymentRows}${artifactRows}</div></section>`:''}<div class="obs-columns"><section class="obs-panel"><div class="section-heading"><div><div class="section-kicker">EXECUTION TIMELINE</div><h3>节点观测</h3></div><span>${summary?.eventCount||0} events</span></div><div class="obs-node-list">${nodeRows||'<div class="empty-result">暂无节点</div>'}</div></section><section class="obs-panel"><div class="section-heading"><div><div class="section-kicker">REPLAY</div><h3>事件回放</h3></div><span>${obsReplayIndex+1}/${frames.length}</span></div><div class="obs-replay-controls"><button class="button secondary" data-obs-step="-1">上一步</button><button class="button primary" data-obs-play>${obsPlayTimer?'暂停':'播放'}</button><button class="button secondary" data-obs-step="1">下一步</button></div>${replay}</section></div><section class="obs-panel obs-live-panel"><div class="section-heading"><div><div class="section-kicker">LIVE NODE OUTPUT</div><h3>实时节点日志</h3></div><span>stream</span></div><pre class="obs-live-log">${esc(liveLogText||'运行中的节点日志将在这里实时出现。')}</pre></section><section class="obs-panel obs-events"><div class="section-heading"><div><div class="section-kicker">EVENT STREAM</div><h3>观测事件</h3></div><div class="obs-filters">${filters}</div></div><div class="obs-event-list">${eventRows}</div></section></section></div>`;
}

function renderView() {
  if (mode === 'execution' && !execution) {
    $('#view-content').innerHTML = `<div class="empty-execution"><h3>尚无模拟快照</h3><p>模拟仅用于查看计划进度，不运行真实代码。设计确认后，点击“创建模拟快照”。</p><button class="button primary" data-mode="design">返回设计态</button></div>`;
    return;
  }
  if (view === 'observability') { $('#view-content').innerHTML = renderObservability(); return; }
  const renderers = { gates:renderGates, agents:renderAgents, graph:renderGraph, list:renderList, timeline:renderTimeline, trace:renderTrace };
  const openFolds=new Set([...$('#view-content').querySelectorAll('details[data-fold][open]')].map(el=>el.dataset.fold));
  $('#view-content').innerHTML = (renderers[view] || renderGates)() + (view==='gates'?`<details class="detail-fold" data-fold="contract"><summary>设计结构与模块详情</summary>${designSummary()}</details>`:'');
  $('#view-content').querySelectorAll('details[data-fold]').forEach(el=>{el.open=openFolds.has(el.dataset.fold);});
}
function renderGates() {
  const source=currentPlan(),gates=gateState(source,mode==='execution'?execution:null);
  const evidenceTasks=source.tasks.map(task=>({task,count:(task.evidence||[]).length,status:task.evidenceStatus||'missing'}));
  const evidenceReady=evidenceTasks.filter(item=>item.count>0).length,evidenceVerified=evidenceTasks.filter(item=>item.status==='verified').length;
  const impact=source.lastImpact?`<section class="impact-card"><div class="section-kicker">CHANGE IMPACT</div><h3>最近变更：${esc(source.lastImpact.taskTitle)}</h3><p>影响 ${source.lastImpact.downstreamCount} 个下游任务，计划时长 ${source.lastImpact.makespanDelta>=0?'+':''}${source.lastImpact.makespanDelta}h${source.lastImpact.criticalChanged?'，关键路径发生变化':''}。</p><div class="impact-task-list">${source.lastImpact.downstreamIds.slice(0,12).map(id=>`<button data-task="${id}" class="impact-chip">${id}</button>`).join('')||'<span>无下游任务</span>'}</div></section>`:'<section class="impact-card empty"><div class="section-kicker">CHANGE IMPACT</div><h3>暂无设计变更</h3><p>修改任务工时、依赖或负责 Agent 后，这里会显示下游影响和关键路径变化。</p></section>';
  const history=(source.designHistory||[]).slice().reverse().map(item=>`<div class="history-row"><span class="history-revision">D${item.revision}</span><div><strong>${esc(item.title)}</strong><small>${esc(item.detail||'')}</small></div><time>${new Date(item.at).toLocaleString()}</time></div>`).join('')||'<div class="empty-result">暂无设计历史</div>';
  const evidenceRows=evidenceTasks.sort((a,b)=>a.count-b.count).slice(0,10).map(({task,count,status})=>`<button class="evidence-row" data-task="${task.id}"><span class="mono">${task.id}</span><span>${esc(task.title)}</span><b class="evidence-state evidence-${status}">${count?`${count} 条证据`:'缺少证据'}</b></button>`).join('');
  return `<div class="gates-view"><div class="gate-grid">${gates.map(gate=>`<article class="gate-card gate-${gate.status}"><div><span>${gate.id}</span><strong>${esc(gate.name)}</strong></div><b>${gateLabel(gate.status)}</b><p>${esc(gate.detail)}</p></article>`).join('')}</div><div class="gate-actions"><div><strong>${source.designApproved?'设计已确认':'设计尚未确认'}</strong><span>${source.designApproved?'后续修改会自动撤销确认，并要求重新确认。':'确认后才能启动执行与测试。'}</span></div>${mode==='design'?`<button class="button ${source.designApproved?'secondary':'primary'}" data-approve-design>${source.designApproved?'重新确认设计':'确认设计 (G2)'}</button>`:`<span class="snapshot-label">${execution?`执行快照 ${execution.id} · D${execution.designRevision}`:'尚未发布执行'}</span>`}</div><details class="detail-fold" data-fold="evidence"><summary>证据与变更记录 · 已验证 ${evidenceVerified}/${source.tasks.length}</summary><div class="gate-layout">${impact}<section class="evidence-summary"><div class="section-kicker">EVIDENCE CHAIN</div><h3>任务证据覆盖</h3><p>已提交 ${evidenceReady}/${source.tasks.length} · 已验证 ${evidenceVerified}/${source.tasks.length}</p><div class="evidence-list">${evidenceRows}</div></section></div><section class="history-card"><div class="section-heading"><div><div class="section-kicker">DESIGN HISTORY</div><h3>设计版本历史</h3></div><span>当前 D${source.designRevision}</span></div><div class="history-list">${history}</div></section></details></div>`;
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
  return `<div class="agent-view"><div class="agent-overview"><section class="spec-summary"><div class="section-kicker">STRUCTURED DESIGN SPEC</div><div class="score-ring" style="--score:${quality.score}"><strong>${quality.score}%</strong><span>完整度</span></div><div><h3>结构化设计规格</h3><p>${quality.missing.length?`还需要补充：${quality.missing.join('、')}`:'角色、规则、数据、接口和验收信息已形成闭环。'}</p><div class="spec-summary-chips"><span>${source.spec.product.actors.length} 个角色</span><span>${source.spec.businessRules.length} 条规则</span><span>${source.spec.dataObjects.length} 个数据对象</span><span>${source.spec.interfaces.length} 个接口</span></div></div></section><section class="agent-summary"><div class="section-kicker">EXPLICIT AGENT MODEL</div><h3>${source.agents.length} 个显式 Agent</h3><p>任务拥有明确负责人、输入交付物、输出交付物和评审关系。Agent 不是角色标签，而是计划中的一等对象。</p><div class="agent-summary-stats"><span><b>${source.agents.reduce((sum,agent)=>sum+agent.totalHours,0)}h</b>Agent 负载</span><span><b>${source.tasks.filter(task=>(task.reviewAgentIds||[]).length).length}</b>需评审任务</span></div></section></div><div class="agent-grid">${cards}</div><section class="structured-requirements"><div class="structured-heading"><div><div class="section-kicker">REQUIREMENT MODEL</div><h3>需求结构与 Agent 映射</h3></div><span>${source.spec.requirements.length} 项需求</span></div><div class="spec-requirement-grid">${requirements}</div></section></div>`;
}
function renderGraph() {
  const source = currentPlan(), sourceSchedule = currentSchedule();
  const levels = new Map();
  for (const task of source.tasks) { const depth = sourceSchedule.depth[task.id]; if (!levels.has(depth)) levels.set(depth, []); levels.get(depth).push(task); }
  const available = Math.max(300, $('.result-panel').clientWidth-20);
  const columns = Math.max(2,Math.min(4,Math.floor(available/190)));
  const bandCount = Math.ceil(levels.size/columns), bands = [], positions = new Map(), stagePositions = [];
  let y = 0;
  for(let band=0;band<bandCount;band++){
    const depths = [...levels.keys()].filter(depth=>Math.floor(depth/columns)===band);
    const maxRows = Math.max(...depths.map(depth=>levels.get(depth).length));
    bands.push({y,rows:maxRows}); y += maxRows*108+52;
  }
  const width = columns*215+20, height = y+10;
  for (const [depth, tasks] of levels) {
    const band=Math.floor(depth/columns), col=depth%columns, info=bands[band];
    stagePositions.push({depth,x:col*215+112,y:info.y+26});
    tasks.forEach((task,index)=>positions.set(task.id,{x:col*215+20,y:info.y+48+(index+(info.rows-tasks.length)/2)*108,band}));
  }
  const criticalEdges = new Set(sourceSchedule.critical.slice(1).map((id,index)=>`${sourceSchedule.critical[index]}:${id}`));
  const edges = source.tasks.flatMap(task => task.deps.map(dep => {
    const from=positions.get(dep), to=positions.get(task.id); if(!from||!to) return '';
    let path;
    if(from.band===to.band){const right=to.x>from.x,sx=from.x+(right?184:0),sy=from.y+43,ex=to.x+(right?0:184),ey=to.y+43,dir=right?1:-1;path=`M${sx},${sy} C${sx+20*dir},${sy} ${ex-20*dir},${ey} ${ex},${ey}`;}
    else{const sx=from.x+92,sy=from.y+87,ex=to.x+92,ey=to.y;path=`M${sx},${sy} C${sx},${sy+24} ${ex},${ey-24} ${ex},${ey}`;}
    return `<path class="edge ${criticalEdges.has(`${dep}:${task.id}`)?'critical':''}" d="${path}" marker-end="url(#${criticalEdges.has(`${dep}:${task.id}`)?'arrow-gold':'arrow'})"/>`;
  })).join('');
  const nodes = source.tasks.map(task => {
    const position=positions.get(task.id), [fill,color]=kindColors[task.kind]||kindColors.feature, agent=taskAgent(task,source), state=mode==='execution'?runtimeState(task.id):'modeled';
    const selected=task.id===selectedTaskId, related=task.ownerAgentId===selectedAgentId||task.requirementIds.includes(selectedRequirementId);
    let text=task.title,chunks=[]; while(text.length){chunks.push(text.slice(0,13));text=text.slice(13);}
    const title=chunks.slice(0,2).map((chunk,index)=>`<tspan x="12" dy="${index?17:0}">${esc(chunk)}</tspan>`).join('');
    return `<g class="node state-${state} ${selected?'selected':related?'related':''}" transform="translate(${position.x},${position.y})" data-task="${task.id}" role="button" tabindex="0" aria-label="查看任务 ${task.id} ${esc(task.title)}"><rect class="node-bg" width="184" height="87" rx="7"/><rect x="0" y="15" width="3" height="19" rx="1" fill="${color}"/><text x="12" y="18" class="node-id">${task.id}</text><rect x="103" y="7" width="69" height="16" rx="3" fill="${fill}"/><text x="137" y="18" text-anchor="middle" class="node-tag" fill="${color}">${esc(agent?.shortName||task.role)}</text><text x="12" y="40" class="node-title">${title}</text><text x="12" y="75" class="node-meta">${esc(agent?.name||task.role)} · ${task.hours}h</text><text x="172" y="75" text-anchor="end" class="node-status">${statusLabel(state)}</text></g>`;
  }).join('');
  const fit=Math.min(1,available/width,407/height), scale=zoom===0?fit:.85*zoom;
  const strip=mode==='execution'&&execution?`<div class="activity-strip"><i></i>执行快照 ${execution.id} · ${Math.round(Math.min(100,execution.time/execution.planning.makespan*100))}% · 冻结设计修订 D${execution.designRevision}</div>`:'';
  return `<div class="graph-toolbar"><div class="graph-legend"><span class="legend-item"><i class="legend-swatch design"></i>设计</span><span class="legend-item"><i class="legend-swatch"></i>服务端</span><span class="legend-item"><i class="legend-swatch frontend"></i>客户端</span><span class="legend-item"><i class="legend-swatch qa"></i>测试验收</span><span class="critical-key">关键路径</span></div><div class="graph-actions"><button data-zoom="out" aria-label="缩小">−</button><span>${Math.round(scale*100)}%</span><button data-zoom="in" aria-label="放大">+</button><button data-zoom="fit" title="适应画布" aria-label="适应画布">${icon('fit')}</button></div></div>${strip}<div class="graph-wrap"><div class="graph-viewport"><svg width="${Math.max(available,width*scale)}" height="${Math.max(417,height*scale)}" viewBox="0 0 ${Math.max(available/scale,width)} ${Math.max(417/scale,height)}" aria-label="开发任务依赖图"><defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 8 4 0 8" fill="#c9d8c2"/></marker><marker id="arrow-gold" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 8 4 0 8" fill="#c5a367"/></marker></defs>${stagePositions.map(position=>`<text x="${position.x}" y="${position.y}" text-anchor="middle" class="stage-label">阶段 ${String(position.depth+1).padStart(2,'0')}</text>`).join('')}${edges}${nodes}</svg></div><div class="graph-hint">${mode==='design'?'设计态展示任务、Agent 和依赖；执行态使用冻结快照':'执行态只读；点击任务查看当前运行状态'} · 金色线为关键路径</div></div>`;
}
function renderList() {
  const source=currentPlan(), roles=[...new Set(source.tasks.map(task=>task.role))];
  const filtered=source.tasks.filter(task=>(!roleFilter||task.role===roleFilter)&&`${task.id} ${task.title} ${task.description}`.toLowerCase().includes(search.toLowerCase()));
  return `<div class="view-toolbar"><input class="search-input" id="task-search" placeholder="搜索任务名称、编号或描述…" aria-label="搜索任务" value="${esc(search)}"><select id="role-filter" aria-label="按角色筛选"><option value="">全部角色</option>${roles.map(role=>`<option ${role===roleFilter?'selected':''}>${esc(role)}</option>`).join('')}</select></div><div class="view-scroll"><table class="task-table"><thead><tr><th>编号</th><th>开发任务</th><th>负责 Agent</th><th>工时</th><th>前置任务</th><th>状态</th></tr></thead><tbody>${filtered.map(task=>{const agent=taskAgent(task,source),state=mode==='execution'?runtimeState(task.id):'modeled';return `<tr data-task="${task.id}" class="${task.id===selectedTaskId?'selected':''}" tabindex="0" role="button" aria-label="查看 ${esc(task.title)}"><td class="mono">${task.id}</td><td class="task-name">${esc(task.title)}<span class="task-evidence-dot evidence-${task.evidenceStatus||'missing'}">${task.evidence?.length||0} 证据</span></td><td><span class="agent-inline"><i style="background:${agent?.color||'#8ea08f'}"></i>${esc(agent?.name||task.role)}</span></td><td>${task.hours}h</td><td class="mono">${task.deps.join(', ')||'—'}</td><td><span class="state-label ${state}">${statusLabel(state)}</span></td></tr>`;}).join('')}</tbody></table>${!filtered.length?'<div class="empty-result">没有找到匹配的任务</div>':''}</div>`;
}
function renderTimeline() {
  if(!execution) return `<div class="empty-result">执行态尚未发布快照</div>`;
  const scale=execution.planning.makespan,cursor=Math.min(100,execution.time/scale*100);
  return `<div class="timeline-summary">执行快照 ${execution.id} · 总工作量 ${execution.planning.totalHours} 人时 · 冻结计划时长 ${scale} 工时 · 并发上限 ${execution.plan.config.concurrency}</div><div class="view-scroll"><div class="timeline-chart"><div class="time-axis">${Array.from({length:6},(_,index)=>`<span style="left:${index*20}%">${Math.round(scale*index/5)}h</span>`).join('')}</div><div class="time-cursor" style="left:${cursor}%"><span>${Math.round(execution.time*10)/10}h</span></div>${execution.planning.slots.map(slot=>{const task=execution.plan.tasks.find(item=>item.id===slot.id),agent=taskAgent(task,execution.plan),state=runtimeState(task.id);return `<div class="time-row ${task.id===selectedTaskId?'selected':''}" data-task="${task.id}" tabindex="0" role="button" aria-label="${esc(task.title)}，${slot.start} 到 ${slot.end} 工时"><div class="time-title"><span class="mono">${task.id}</span> ${esc(task.title)}<small>${esc(agent?.shortName||task.role)}</small></div><div class="time-track"><span class="time-bar ${task.kind} ${execution.planning.critical.includes(task.id)?'critical':''} status-${state}" style="left:${slot.start/scale*100}%;width:${task.hours/scale*100}%" title="${slot.start}h → ${slot.end}h">${task.hours}h</span></div></div>`;}).join('')}</div></div>`;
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
    $('#task-drawer').innerHTML=`<div class="drawer-heading"><span>设计任务 / ${task.id}</span><button class="icon-button" data-close-drawer aria-label="关闭任务详情">✕</button></div><h2>${esc(task.title)}</h2><div class="drawer-labels"><span class="role-badge ${task.kind}">${esc(agent?.name||task.role)}</span><span class="mono">${task.id} · ${task.hours}h</span><span class="state-label modeled">设计态</span></div><form id="task-form" data-task-id="${task.id}"><label class="field-label" for="edit-title">任务名称</label><input id="edit-title" value="${esc(task.title)}" required maxlength="80"><label class="field-label" for="edit-description">任务说明</label><textarea id="edit-description" maxlength="4000">${esc(task.description)}</textarea><label class="field-label" for="edit-agent">负责 Agent</label><select id="edit-agent">${source.agents.map(item=>`<option value="${item.id}" ${item.id===task.ownerAgentId?'selected':''}>${esc(item.name)} · ${esc(item.role)}</option>`).join('')}</select><label class="field-label" for="edit-hours">预估工时</label><input id="edit-hours" type="number" min="0.5" max="1000" step="0.5" value="${task.hours}" required><label class="field-label" for="edit-deliverable">交付物</label><input id="edit-deliverable" value="${esc(task.deliverable)}" required maxlength="300"><label class="field-label" for="edit-acceptance">验收标准</label><textarea id="edit-acceptance" maxlength="4000">${esc(task.acceptance)}</textarea><div class="drawer-section"><h3>前置依赖</h3><div class="dependency-options">${source.tasks.filter(item=>item.id!==id).map(item=>`<label><input type="checkbox" name="dep" value="${item.id}" ${task.deps.includes(item.id)?'checked':''}><span class="mono">${item.id}</span> ${esc(item.title)}</label>`).join('')}</div></div><div class="drawer-section"><h3>输入与输出</h3><p><b>输入：</b>${esc((task.inputArtifacts||[]).join('；')||'无前置交付物')}</p><p><b>输出：</b>${esc((task.outputArtifacts||[task.deliverable]).join('；'))}</p></div><div class="drawer-section evidence-editor"><h3>任务证据链</h3>${evidenceMarkup}<div class="evidence-form"><select id="evidence-type" aria-label="证据类型"><option value="文档">文档</option><option value="测试">测试报告</option><option value="接口">接口记录</option><option value="截图">截图</option><option value="评审">评审记录</option></select><input id="evidence-title" placeholder="新增证据标题"><input id="evidence-reference" placeholder="证据路径、链接或编号"><select id="evidence-status" aria-label="证据状态"><option value="missing" ${evidenceStatus==='missing'?'selected':''}>缺少证据</option><option value="submitted" ${evidenceStatus==='submitted'?'selected':''}>已提交待验证</option><option value="verified" ${evidenceStatus==='verified'?'selected':''}>已验证</option><option value="rejected" ${evidenceStatus==='rejected'?'selected':''}>已驳回</option></select></div></div><div class="drawer-section"><h3>规格来源</h3>${sourceMarkup}</div><div id="task-error" class="error-box" role="alert" hidden></div><p class="drawer-warning">保存会增加设计修订号、撤销设计确认，并保留已有执行快照。</p><div class="drawer-actions"><button type="button" class="button secondary" data-close-drawer>取消</button><button type="submit" class="button primary">保存设计修改</button></div></form>`;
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
  if(fingerprint()!==baseline){notify('输入或生成方式已变化，请先重新生成计划');return;}
  if((plan.spec.quality?.score??0)<80){view='gates';renderResult();notify('G1 未通过：请先补全结构化规格');return;}
  plan.designApproved=true;plan.designApprovedAt=new Date().toISOString();
  pushDesignHistory(plan,{type:'approval',title:'人类确认设计',detail:`设计修订 D${plan.designRevision} 已确认，可进入执行与测试`});
  renderResult();save();notify('G2 已通过：设计已由人类负责人确认');
}
function publishExecution(){
  if(!plan)return;
  if(fingerprint()!==baseline){notify('输入或配置已修改，请先重新生成设计计划');return;}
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
  const output={...plan,designSchedule:planning,executionSnapshot:execution?{id:execution.id,createdAt:execution.createdAt,designRevision:execution.designRevision,status:execution.status,time:execution.time,taskStates:execution.taskStates,plan:execution.plan,schedule:execution.planning}:null,actualRun:realRunMatchesPlan()?{id:realRun.id,designId:realRun.designId,status:realRun.status,workflowTemplate:realRun.workflowTemplate}:null,stateModel:{designState:'editable',executionState:'frozen-snapshot',snapshotIsolation:true},prototypeNotice:(plan.generation?.mode==='model'?'任务由真实 PM 模型生成并经程序校验。':'任务由模块规则演示生成。')+' 模拟快照不运行真实代码；真实研发在执行与测试阶段运行。',draftHasChanges:fingerprint()!==baseline};
  const blob=new Blob([JSON.stringify(output,null,2)],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`${plan.title.replace(/[\\/:*?"<>|]/g,'_')}-任务编排-v2.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);notify('已导出设计计划与独立执行快照');
}
function setModelStatus(message, kind = '') {
  const node = $('#model-status');
  node.textContent = message;
  node.className = `ms-status ${kind}`;
}
async function requestJson(url, options) {
  let response;
  try {
    response = await fetch(url, options);
  } catch {
    const local=['127.0.0.1','localhost','[::1]'].includes(location.hostname);
    throw new Error(local
      ? '无法连接本机服务。请确认 npm start 仍在运行，然后刷新页面重试。'
      : '网络请求失败。真实 PM、SQLite 和 Agent 功能需要在本机服务中运行。');
  }
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text }; }
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}
async function refreshModelStatus() {
  try {
    const data = await requestJson('/api/model/status');
    setModelStatus(data.configured ? `已配置 · ${data.provider} · ${data.model} · ${data.keyHint || 'Key 已保存'}${data.source === 'environment' ? ' · 环境变量' : ''}` : '未配置 API Key；规则演示仍可使用', data.configured ? 'ok' : 'muted');
    return data;
  } catch {
    setModelStatus('无法读取本机模型服务；请使用 npm start 启动本地服务后配置 API', 'warn');
    return null;
  }
}
function openModelDialog(){$('#review-spec-model').hidden=workspaceSection!=='planning';return mainModelSettings.open();}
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

let realRun=null,realRunSource=null,workspaceCache=[],realRunLive='',lastVerifyTemplate='web';
let realRunMeta=null,realRunBusy=false,executionInitialized=false,realRunRestore=null;
const REALRUN_STORE='se-workflow-last-actual-run-v1';
const terminalRunStates=new Set(['succeeded','failed','cancelled','rolled_back']);
const approvedPlanStamp=(source=plan)=>JSON.stringify([source.title,source.designRevision,source.designApprovedAt]);
function realRunMatchesPlan(){return Boolean(realRun&&realRunMeta?.runId===realRun.id&&plan?.designApproved&&fingerprint()===baseline&&realRunMeta.planStamp===approvedPlanStamp());}
function planBlocker(){
  if(fingerprint()!==baseline)return '规格或配置已修改，请重新生成计划';
  if((plan.spec.quality?.score??0)<80)return 'G1 尚未通过，请补全设计规格';
  if(!plan.designApproved)return '请先确认设计（G2）';
  return '';
}
function renderExecutionHeader(){
  const blocker=planBlocker(),state=$('#execution-plan-state');
  $('#execution-plan-name').textContent=plan.title;
  $('#execution-plan-meta').textContent=`设计 D${plan.designRevision} · ${plan.spec.requirements.length} 项需求 · ${plan.tasks.length} 个任务${plan.requirementsSource?.baseline?' · 需求基线 '+plan.requirementsSource.baseline:''}`;
  state.textContent=blocker||'设计已确认，可执行';state.classList.toggle('ready',!blocker);
  const active=Boolean(realRun&&!terminalRunStates.has(realRun.status)),agentic=$('#workspace-template').value==='agentic';
  $('#create-realrun').hidden=active;
  $('#create-realrun').disabled=Boolean(blocker||realRunBusy||(agentic&&!$('#agentic-risk').checked));
  $('#create-realrun').textContent=realRunBusy?'正在准备运行…':(agentic?'开始自动研发':'开始验证');
  let retry=document.getElementById('retry-current-task');
  if(!retry){
    retry=document.createElement('button');retry.id='retry-current-task';retry.className='button primary';
    $('#create-realrun').before(retry);retry.addEventListener('click',continueFailedTask);
  }
  const failed=realRun?.status==='failed'&&realRunMatchesPlan()&&realRun.nodes.find(n=>n.status==='failed');
  const failedAgentic=Boolean(failed&&realRun?.workflowTemplate==='agentic');
  retry.hidden=!failed;retry.disabled=realRunBusy||(failedAgentic&&!$('#agentic-risk').checked);
  if(failed){
    const stage=agenticStages.find(item=>item.kind===failed.kind)?.name;
    retry.textContent=stage?'从「'+stage+(failed.taskIds?.[0]?'（'+failed.taskIds[0]+'）':'')+'」继续':'重试「'+failed.name+'」';
  }
  $('#create-realrun').classList.toggle('primary',!failed);
  $('#create-realrun').classList.toggle('secondary',!!failed);
  if(failed)$('#create-realrun').textContent='从头新建运行';
  for(const button of document.querySelectorAll('[data-run-mode]'))button.disabled=active||realRunBusy;
  for(const field of $('#verify-config').querySelectorAll('input,select'))field.disabled=active||realRunBusy||agentic;
  $('#agentic-risk').disabled=active||realRunBusy;
  for(const [id,visible] of [['start-realrun',realRun?.status==='ready'],['pause-realrun',realRun?.status==='running'],['resume-realrun',realRun?.status==='paused'],['cancel-realrun',active],['execution-observability',Boolean(realRun)]]){
    const el=$('#'+id);el.hidden=!visible;el.disabled=realRunBusy;
  }
  const runSource=$('#execution-run-source');runSource.hidden=!realRun;
  if(realRun)runSource.textContent=`${realRun.designTitle||realRunMeta?.title||'已保存设计'}${realRunMeta?.revision?' · D'+realRunMeta.revision:''}${realRunMatchesPlan()?'':' · 历史设计运行'}`;
  const download=$('#download-realrun');
  const artifact=realRun?.status==='succeeded'&&[...(realRun.artifacts||[])].reverse().find(item=>item.kind==='product-zip');
  download.hidden=!artifact;
  if(artifact)download.href='/api/runs/'+encodeURIComponent(realRun.id)+'/artifacts/'+encodeURIComponent(artifact.id)+'/download';
  else download.removeAttribute('href');
}
let workflowMap=null,workflowRequirement=null,workflowRequirementError='',workflowRefreshEpoch=0;
function renderWorkflowOverview(){
  if(workspaceSection!=='workflow'||!plan)return;
  if(!workflowMap)workflowMap=mountWorkflowMap($('#workflow-workspace'),{
    navigate:(section,nextView)=>{if(section==='planning')mode='design';openWorkspace(section,nextView);},
    refresh:refreshWorkflowMap
  });
  const mapped=buildWorkflowMap({plan,dirty:fingerprint()!==baseline,requirement:workflowRequirement,requirementError:workflowRequirementError,run:realRunMatchesPlan()?realRun:null,hasHistoricalRun:Boolean(realRun&&!realRunMatchesPlan())});
  mapped.planTitle=plan.title;
  workflowMap.render(mapped);
}
async function refreshWorkflowMap(){
  const epoch=++workflowRefreshEpoch;
  workflowRequirement=null;workflowRequirementError='';
  renderWorkflowOverview();
  const reqLoad=(async()=>{
    try{
      const cases=await requestJson('/api/classroom1/cases?limit=100');
      const sourceId=plan.requirementsSource?.caseId;
      let selectedId='';try{selectedId=localStorage.getItem('c1-online-selected')||'';}catch{}
      const selected=sourceId?cases.find(item=>item.id===sourceId):
        cases.find(item=>item.id===selectedId&&item.title===plan.title)||cases.find(item=>item.title===plan.title);
      if(epoch!==workflowRefreshEpoch)return;
      workflowRequirement=selected||null;
      if(sourceId&&!selected)workflowRequirementError='未找到设计关联的需求案例。';
    }catch{
      if(epoch===workflowRefreshEpoch)workflowRequirementError='需求案例读取失败，请刷新状态。';
    }
  })();
  const runLoad=(async()=>{
    await restoreLastRealRun();
    if(realRun&&!realRunBusy){
      const id=realRun.id;
      try{const latest=await requestJson('/api/runs/'+encodeURIComponent(id));if(epoch===workflowRefreshEpoch&&!realRunBusy&&realRun?.id===id){realRun=latest;subscribeRealRun(id);}}catch{}
    }
  })();
  await Promise.all([reqLoad,runLoad]);
  if(epoch===workflowRefreshEpoch)renderWorkflowOverview();
}
const runStateLabels={pending:'待执行',ready:'待开始',running:'执行中',retrying:'重试中',succeeded:'已通过',failed:'失败',cancelled:'已取消',paused:'已暂停',waiting_human:'待审批',rolled_back:'已回滚'};
const agenticStages=[
  {kind:'task-development',name:'分任务增量开发',detail:'按依赖逐项编码、自测与累计回归'},
  {kind:'coding',name:'编码 Agent',detail:'生成目标产品源码和开发测试'},
  {kind:'agent-test',name:'开发自动测试',detail:'真实测试，最多 3 次自动修复'},
  {kind:'code-review',name:'独立代码审查',detail:'审查业务源码并生成补充测试'},
  {kind:'review-test',name:'审查自动测试',detail:'两类回归测试与审查质量门'},
  {kind:'http-acceptance',name:'HTTP 接口验收',detail:'启动本地产品，独立验证真实业务 API'},
  {kind:'browser-acceptance',name:'浏览器自动验收',detail:'真实 Edge/Chromium 操作和 DOM 断言'},
  {kind:'agent-package',name:'源码交付',detail:'门禁通过后自动封装 ZIP 与验收证据'},
];
const verifyStages=[{name:'差异检查',detail:'检查隔离 Worktree 的代码差异'},{name:'验证命令',detail:'执行已配置的 Test / Lint / Build'},{name:'运行结果',detail:'保留执行记录与观测证据'}];
function renderRealRunProgress(){
  const agentic=$('#workspace-template').value==='agentic';
  const nodes=realRun?.nodes||[];
  const actual=Boolean(realRun);
  const stages=actual?nodes:(agentic?agenticStages.filter(s=>s.kind!=='coding'):verifyStages);
  const completed=nodes.filter(node=>node.status==='succeeded').length;
  $('#realrun-count').textContent=actual?`${completed}/${nodes.length} 已通过`:'流程预览';
  $('#realrun-progress').style.width=actual&&nodes.length?`${Math.round(completed/nodes.length*100)}%`:'0%';
  $('#realrun-nodes').innerHTML=stages.map((node,i)=>{
    const status=actual?node.status:'pending';
    const detail=agenticStages.find(stage=>stage.kind===node.kind)?.detail||node.detail||node.command||'执行节点';
    const symbol=status==='succeeded'?'✓':status==='failed'?'!':String(i+1).padStart(2,'0');
    return `<div class="run-node ${esc(status)}"><span class="run-node-symbol">${symbol}</span><div><strong>${esc(node.name)}</strong><small>${esc(detail)}${actual&&node.attemptCount?` · 尝试 ${node.attemptCount}/${node.maxAttempts||1}`:''}</small></div><span class="run-node-status">${actual?esc(runStateLabels[status]||status):'待创建'}</span></div>`;
  }).join('');
  const activeAgentic=actual?realRun.workflowTemplate==='agentic':agentic;
  $('#realrun-node-note').textContent=activeAgentic
    ?(actual&&!nodes.some(node=>node.kind==='agent-package')?'旧版研发记录仅包含开发及审查测试；创建新运行即可使用完整验收与交付。':'当前版本通过全部测试、接口验收、浏览器验收及审查门禁后才可下载交付包。')
    :'仅执行所选模板的验证节点；各节点实际运行结果将显示于此。';
}
let matrixSignature='',matrixEpoch=0;
async function refreshAcceptanceMatrix(){
  const host=$('#acceptance-matrix'),table=$('#matrix-table'),summary=$('#matrix-summary');
  if(!host)return;
  if(!realRun||!realRun.nodes?.some(n=>n.kind==='task-development')){
    const agentic=realRun?.workflowTemplate==='agentic'||(!realRun&&$('#workspace-template')?.value==='agentic');
    host.hidden=!agentic;matrixSignature='';matrixEpoch++;
    if(agentic){summary.textContent=realRun?'此历史运行未建立逐需求验收矩阵。创建新的自动研发运行后，系统将根据冻结需求生成矩阵。':'创建自动研发运行后，根据冻结需求生成矩阵；实际测试前不会显示通过。';table.innerHTML='';}
    return;
  }
  host.hidden=false;
  const signature=realRun.id+'|'+realRun.nodes.map(n=>n.status+':'+n.attemptCount).join('|');
  if(signature===matrixSignature)return;
  matrixSignature=signature;const epoch=++matrixEpoch;
  summary.textContent='正在读取当前版本验收证据…';
  try{
    const m=await requestJson('/api/runs/'+realRun.id+'/acceptance-matrix');
    if(epoch!==matrixEpoch)return;
    const label={passed:'已通过',failed:'失败',pending:'待验证',missing:'缺少用例'};
    summary.textContent=`需求 ${m.passed}/${m.total} 通过 · 验收标准 ${m.criteriaPassed}/${m.criteriaTotal} 通过${m.complete?' · 可进入交付':' · 未通过的需求阻止交付'}`;
    table.innerHTML='<table class="matrix-table"><thead><tr><th>需求 / 验收标准</th><th>关联实现任务</th><th>独立测试证据</th><th>结果</th></tr></thead><tbody>'+m.rows.flatMap(r=>r.criteria.map((c,i)=>`<tr><td>${i===0?`<strong>${esc(r.id+' · '+r.title)}</strong><br>`:''}<small>${esc(c.id)} · ${esc(c.text)}</small></td><td>${esc(r.taskIds.join('、'))}<br><small>${r.taskPassed?'任务自测通过':'待完成'}</small></td><td>${c.cases.length?c.cases.map(t=>`<div class="matrix-case"><span>${esc(({review:'独立测试',http:'HTTP',browser:'浏览器'})[t.channel]||t.channel)} · ${esc(t.name)}</span><small class="matrix-badge ${esc(t.status)}">${label[t.status]}</small></div>`).join(''):'<small>尚无有效映射</small>'}</td><td><span class="matrix-badge ${esc(c.status)}">${label[c.status]}</span></td></tr>`)).join('')+'</tbody></table>';
  }catch(error){if(epoch===matrixEpoch){summary.textContent='无法读取验收矩阵：'+error.message;table.innerHTML='';matrixSignature='';}}
}
function shortRunError(value){
  const text=String(value||'').trim().replace(/\s+/g,' ');
  return text.length>600?text.slice(0,600)+'…':text;
}
function renderRealRun(){
  const status=$('#realrun-status'),log=$('#realrun-log');
  renderRealRunProgress();renderExecutionHeader();renderWorkflowOverview();refreshAcceptanceMatrix();
  if(!realRun){status.className='model-status muted';status.textContent='尚未开始运行。';log.hidden=true;$('#realrun-log-section').hidden=true;return;}
  status.className=`model-status ${realRun.status==='succeeded'?'ok':realRun.status==='failed'?'error':'muted'}`;
  status.textContent=`${runStateLabels[realRun.status]||realRun.status} · 并发 ${realRun.maxParallel||2}\n运行 ${realRun.id.slice(0,8)}\n${realRun.workflowTemplate==='agentic'?'产品目录':'Worktree'}：${realRun.worktreePath||''}${realRun.error?`\n${realRun.status==='failed'?'失败原因':'说明'}：${shortRunError(realRun.error)}`:''}`;
  log.hidden=false;
  $('#realrun-log-section').hidden=false;
  const taskLog=(realRun.tasks||[]).map(task=>`[${task.status}] ${task.taskId} ${task.title}`).join('\n');
  log.textContent=`${taskLog?`任务验证状态:\n${taskLog}\n\n`:''}${realRunLive}${realRun.nodes.map(node=>`[${runStateLabels[node.status]||node.status}] ${node.name}${node.taskIds?.length?` · ${node.taskIds.join('/')}`:''}${node.command?`\n$ ${node.command}`:''}\nexit=${node.exitCode ?? '-'}\n${node.stdout||''}${node.stderr?`\nSTDERR:\n${node.stderr}`:''}`).join('\n\n')}`;
}
async function refreshRealRunSnapshot(runId){
  if(realRun?.id!==runId)return;
  try{
    const latest=await requestJson('/api/runs/'+encodeURIComponent(runId));
    if(realRun?.id!==runId)return;
    realRun=latest;
    if(terminalRunStates.has(realRun.status)){realRunLive='';realRunSource?.close();realRunSource=null;}
    renderRealRun();
    if(workspaceSection==='planning'&&mode==='design')renderResult();
  }catch{/* 服务暂时不可用：SSE 自动重连后会再次补偿拉取。 */}
}
function subscribeRealRun(runId){
  realRunSource?.close();realRunSource=null;
  if(!realRun||terminalRunStates.has(realRun.status))return;
  const source=new EventSource(`/api/runs/${runId}/events`);
  realRunSource=source;
  // 服务端重连时只发 connected，不重放断线期间的 run 事件；重连成功后主动拉取快照，
  // 避免页面永久停在旧状态、运行完成却不出现 ZIP 下载按钮。
  source.addEventListener('open',()=>{if(realRunSource===source&&realRun?.id===runId)void refreshRealRunSnapshot(runId);});
  source.addEventListener('run',event=>{
    if(realRunSource!==source||realRun?.id!==runId)return;
    try{const payload=JSON.parse(event.data);if(payload.type==='node.log'){realRunLive=(realRunLive+payload.chunk).slice(-70000);renderRealRun();return;}
      if(payload.run){realRun=payload.run;if(terminalRunStates.has(realRun.status)){realRunLive='';realRunSource?.close();realRunSource=null;}renderRealRun();if(workspaceSection==='planning'&&mode==='design')renderResult();}
    }catch{/* Ignore malformed server event. */}
  });
}
async function loadWorkspaces(){
  try{
    workspaceCache=await requestJson('/api/workspaces');
    const select=$('#workspace-select'),selected=select.value;select.innerHTML='<option value="">新建配置</option>'+workspaceCache.filter(item=>item.workflowTemplate!=='agentic').map(item=>`<option value="${item.id}">${esc(item.name)} · ${esc(item.rootPath)}</option>`).join('');select.value=selected;
  }catch{workspaceCache=[];}
}
function syncAgenticFields(){
  const agentic=$('#workspace-template').value==='agentic';
  if(!agentic)lastVerifyTemplate=$('#workspace-template').value||'web';
  $('#verify-config').hidden=agentic;$('#agentic-info').hidden=!agentic;
  document.querySelectorAll('[data-run-mode]').forEach(card=>{
    const selected=card.dataset.runMode===(agentic?'agentic':'verify');
    card.classList.toggle('selected',selected);card.setAttribute('aria-pressed',String(selected));
  });
  $('#agentic-consent').hidden=!agentic;
  $('#agentic-risk').checked=false;
  renderRealRun();
}
async function restoreLastRealRun(){
  if(realRunRestore)return realRunRestore;
  realRunRestore=(async()=>{
    try{
      const meta=JSON.parse(localStorage.getItem(REALRUN_STORE)||'null');
      if(!meta?.runId)return;
      const restoredRun=await requestJson(`/api/runs/${encodeURIComponent(meta.runId)}`);
      if(realRun)return;
      realRun=restoredRun;realRunMeta=meta;subscribeRealRun(realRun.id);renderRealRun();
      if(workspaceSection==='planning'&&mode==='design')renderResult();
    }catch{/* Missing or stale runs must not block a new run. */}
  })();return realRunRestore;
}
async function enterExecutionPage(){
  if(!executionInitialized){
    executionInitialized=true;
    let prefs={};try{prefs=JSON.parse(localStorage.getItem('se-workflow-realrun-prefs-v1')||'{}');}catch{}
    $('#workspace-path').value=prefs.path||'';$('#workspace-base-ref').value=prefs.baseRef||'HEAD';
    lastVerifyTemplate=prefs.template&&prefs.template!=='agentic'?prefs.template:'web';
    $('#workspace-template').value='agentic';$('#workspace-parallel').value=String(prefs.maxParallel||2);
    $('#workspace-test').value=prefs.test||'npm test';$('#workspace-lint').value=prefs.lint||'';$('#workspace-build').value=prefs.build||'';
    syncAgenticFields();
  }
  renderRealRun();await Promise.all([restoreLastRealRun(),loadWorkspaces()]);
  if(realRun&&!realRunBusy){
    const id=realRun.id;
    try{const latest=await requestJson(`/api/runs/${encodeURIComponent(id)}`);if(!realRunBusy&&realRun?.id===id){realRun=latest;subscribeRealRun(id);}}catch{/* The previous run remains visible if the server is temporarily unavailable. */}
  }
  if(realRun&&!terminalRunStates.has(realRun.status)){
    $('#workspace-template').value=realRun.workflowTemplate||'agentic';syncAgenticFields();
  }else renderRealRun();
}
async function prepareRunWorkspace(body){
  const available=await requestJson('/api/workspaces');
  const existing=available.find(item=>body.workflowTemplate==='agentic'?(item.workflowTemplate==='agentic'&&item.name===body.name):['rootPath','baseRef','workflowTemplate','testCommand','lintCommand','buildCommand','maxParallel'].every(key=>String(item[key])===String(body[key])));
  if(existing)return existing.id;
  const created=await requestJson('/api/workspaces',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(body.workflowTemplate!=='agentic')try{localStorage.setItem('se-workflow-realrun-prefs-v1',JSON.stringify({path:body.rootPath,baseRef:body.baseRef,template:body.workflowTemplate,maxParallel:body.maxParallel,test:body.testCommand,lint:body.lintCommand,build:body.buildCommand}));}catch{}
  return created.id;
}
async function createRealRun(){
  await restoreLastRealRun();
  if(realRunBusy||(realRun&&!terminalRunStates.has(realRun.status)))return;
  const blocker=planBlocker();if(blocker){notify(blocker);return;}
  const agentic=$('#workspace-template').value==='agentic';
  if(agentic&&!$('#agentic-risk').checked){notify('请先确认生成代码的本机执行风险');return;}
  const source=structuredClone(plan),sourceSchedule=structuredClone(planning),stamp=approvedPlanStamp(source);
  const body={name:source.title,rootPath:$('#workspace-path').value.trim(),baseRef:$('#workspace-base-ref').value.trim()||'HEAD',workflowTemplate:$('#workspace-template').value,maxParallel:agentic?1:Number($('#workspace-parallel').value),testCommand:$('#workspace-test').value.trim(),lintCommand:$('#workspace-lint').value.trim(),buildCommand:$('#workspace-build').value.trim()};
  if(!agentic&&!body.rootPath){notify('请填写已有代码的 Git 仓库路径');return;}
  realRunBusy=true;renderExecutionHeader();
  try{
    $('#realrun-status').className='model-status muted';$('#realrun-status').textContent=agentic?'正在保存设计并创建独立产品目录…':'正在保存设计并创建隔离 Worktree…';
    if(agentic){const model=await requestJson('/api/model/status');if(!(model.agenticConfigured??model.configured))throw new Error('请先点击右上角“多 Agent 配置”，配置 DEV 与 QA 模型连接');}
    const workspaceId=await prepareRunWorkspace(body);
    const design=await requestJson('/api/designs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:source.title,revision:source.designRevision,spec:source.spec,plan:source,schedule:sourceSchedule})});
    await requestJson(`/api/designs/${design.id}/approve`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
    realRun=await requestJson('/api/runs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({designId:design.id,workspaceId,workflowTemplate:body.workflowTemplate,maxParallel:body.maxParallel,acceptGeneratedCodeRisk:agentic})});
    realRunMeta={runId:realRun.id,planStamp:stamp,title:source.title,revision:source.designRevision};try{localStorage.setItem(REALRUN_STORE,JSON.stringify(realRunMeta));}catch{}
    realRunLive='';$('#agentic-risk').checked=false;subscribeRealRun(realRun.id);renderRealRun();
    await realRunAction('start',true);if(workspaceSection==='planning'&&mode==='design')renderResult();
  }catch(error){$('#realrun-status').className='model-status error';$('#realrun-status').textContent=`执行准备失败：${error.message}`;}
  finally{realRunBusy=false;renderExecutionHeader();}
}
async function continueFailedTask(){
  const failed=realRun?.nodes.find(n=>n.status==='failed');
  const agentic=realRun?.workflowTemplate==='agentic';
  if(!failed||realRunBusy||!realRunMatchesPlan()||(agentic&&!$('#agentic-risk').checked))return;
  realRunBusy=true;renderExecutionHeader();
  try{
    realRun=await requestJson('/api/runs/'+realRun.id+'/nodes/'+failed.id+'/retry',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
    realRunLive='';subscribeRealRun(realRun.id);renderRealRun();
    // 还有其它失败节点时运行保持 failed，界面继续提示逐个重试；全部重试完才启动。
    if(realRun.status==='ready')await realRunAction('start',true);
  }catch(error){$('#realrun-status').textContent='续跑失败：'+error.message;}
  finally{realRunBusy=false;renderExecutionHeader();}
}
async function realRunAction(action,fromCreate=false){
  if(!realRun||(realRunBusy&&!fromCreate))return;
  realRunBusy=true;renderExecutionHeader();
  try{realRun=await requestJson(`/api/runs/${realRun.id}/${action}`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});renderRealRun();}catch(error){$('#realrun-status').className='model-status error';$('#realrun-status').textContent=`操作失败：${error.message}`;}
  finally{if(!fromCreate){realRunBusy=false;renderExecutionHeader();}}
}

$('#generate-button').addEventListener('click',generate);
$('#export-button').addEventListener('click',exportPlan);
$('#spec-editor').addEventListener('input',()=>{$('#sample-select').value='custom';updateDirty();});
for(const key of Object.keys(DEFAULT_CONFIG))$('#'+key).addEventListener('change',updateDirty);
$('#sample-select').addEventListener('change',event=>{
  handoffSource=null;
  const sample=SAMPLES[event.target.value];
  if(sample){$('#spec-editor').value=sample.text;draftTitle=sample.title;}else draftTitle='自定义产品';
  updateDirty();if(sample)notify('示例规格已载入，点击“生成任务与编排”更新结果');
});
$('#file-input').addEventListener('change',async event=>{
  const file=event.target.files[0];if(!file)return;
  try{$('#spec-editor').value=await readSpecFile(file);handoffSource=null;draftTitle=file.name.replace(/\.[^.]+$/,'');$('#sample-select').value='custom';updateDirty();notify('规格已导入，请检查正文后生成编排');}catch(error){notify(error.message);}finally{event.target.value='';}
});
$('#simulate-button').addEventListener('click',()=>mode==='design'?openWorkspace('execute'):toggleSimulation());
$('#reset-button').addEventListener('click',()=>{
  closeTask();stopSimulation(true);execution=null;handoffSource=null;mode='design';$('#sample-select').value=DEFAULT_SAMPLE_ID;$('#spec-editor').value=SAMPLES[DEFAULT_SAMPLE_ID].text;draftTitle=SAMPLES[DEFAULT_SAMPLE_ID].title;applyConfig(DEFAULT_CONFIG);
  // “恢复默认示例”只做本地规则演示，绝不能在真实 PM 模式下静默发起付费生成。
  $('#pm-mode').value='rule';
  view='gates';selectedTaskId='';selectedRequirementId='';selectedAgentId='';generate();
});
$('#drawer-backdrop').addEventListener('click',closeTask);
const mainModelSettings=mountModelSettings($('#model-dialog'),{review:reviewSpecWithModel});
$('#model-button').addEventListener('click',openModelDialog);
document.querySelectorAll('[data-run-mode]').forEach(card=>card.addEventListener('click',()=>{
  const next=card.dataset.runMode==='agentic'?'agentic':lastVerifyTemplate;
  if($('#workspace-template').value===next)return;
  $('#workspace-template').value=next;
  $('#workspace-select').value='';
  syncAgenticFields();
}));
$('#agentic-risk').addEventListener('change',renderExecutionHeader);
$('#create-realrun').addEventListener('click',createRealRun);
$('#start-realrun').addEventListener('click',()=>realRunAction('start'));
$('#pause-realrun').addEventListener('click',()=>realRunAction('pause'));
$('#resume-realrun').addEventListener('click',()=>realRunAction('resume'));
$('#cancel-realrun').addEventListener('click',()=>realRunAction('cancel'));
$('#close-dag').addEventListener('click',()=>$('#dag-dialog').close());
$('#cancel-dag').addEventListener('click',()=>$('#dag-dialog').close());
$('#save-dag').addEventListener('click',saveDagEditor);
$('#help-button').addEventListener('click',()=>$('#help-dialog').showModal());
$('#close-help').addEventListener('click',()=>$('#help-dialog').close());
$('#start-demo').addEventListener('click',()=>$('#help-dialog').close());
document.addEventListener('click',event=>{
  const sectionButton=event.target.closest('[data-workspace-section]');
  if(sectionButton){
    const target=sectionButton.dataset.workspaceSection;
    if(target==='planning')mode='design';
    openWorkspace(target,target==='planning'?'gates':undefined);
    return;
  }
  const modeButton=event.target.closest('[data-mode]');
  if(modeButton){mode=modeButton.dataset.mode;view=mode==='design'?'gates':'timeline';renderResult();save();return;}
  const obsRun=event.target.closest('[data-obs-run]');
  if(obsRun){obsCategory='';obsReplayIndex=0;loadObservabilityRun(obsRun.dataset.obsRun).catch(error=>{obsError=error.message;renderResult();});return;}
  const obsCategoryButton=event.target.closest('[data-obs-category]');
  if(obsCategoryButton){obsCategory=obsCategoryButton.dataset.obsCategory;obsReplayIndex=0;renderResult();return;}
  const obsStepButton=event.target.closest('[data-obs-step]');
  if(obsStepButton){obsStep(Number(obsStepButton.dataset.obsStep));return;}
  if(event.target.closest('[data-obs-play]')){toggleObsReplay();return;}
  const obsFrame=event.target.closest('[data-obs-frame]');
  if(obsFrame){obsReplayIndex=Number(obsFrame.dataset.obsFrame);renderResult();return;}
  if(event.target.closest('[data-obs-refresh]')){loadObservability();return;}
  const obsAction=event.target.closest('[data-obs-action]');
  if(obsAction){obsRunAction(obsAction.dataset.runId,obsAction.dataset.obsAction);return;}
  const obsRetryButton=event.target.closest('[data-obs-retry]');
  if(obsRetryButton){obsRetry(obsSelectedRunId,obsRetryButton.dataset.obsRetry);return;}
  const approvalButton=event.target.closest('[data-obs-approval]');
  if(approvalButton){obsDecideApproval(obsSelectedRunId,approvalButton.dataset.obsApproval,approvalButton.dataset.decision);return;}
  if(event.target.closest('[data-obs-rollback]')){obsRollback(obsSelectedRunId);return;}
  if(event.target.closest('[data-obs-dag-edit]')){openDagEditor(obsReplay?.run||obsRuns.find(run=>run.id===obsSelectedRunId));return;}
  const tab=event.target.closest('[data-view],[data-nav]');
  if(tab){const next=tab.dataset.view||tab.dataset.nav;openWorkspace(next==='observability'?'observability':'planning',next);return;}
  const approve=event.target.closest('[data-approve-design]');if(approve){approveDesign();return;}
  const task=event.target.closest('[data-task]');if(task){openTask(task.dataset.task);return;}
  const agentCard=event.target.closest('[data-agent]');if(agentCard){selectedAgentId=agentCard.dataset.agent;selectedTaskId='';selectedRequirementId='';renderResult();save();return;}
  const requirementCard=event.target.closest('[data-requirement]');if(requirementCard){selectedRequirementId=requirementCard.dataset.requirement;selectedTaskId='';selectedAgentId='';renderResult();save();return;}
  if(event.target.closest('[data-close-drawer]')){closeTask();return;}
  const zoomButton=event.target.closest('[data-zoom]');if(zoomButton){zoom=zoomButton.dataset.zoom==='fit'?0:Math.max(.5,Math.min(3,(zoom||1)+(zoomButton.dataset.zoom==='in'?.25:-.25)));renderView();}
});
document.addEventListener('submit',event=>{if(event.target.id==='task-form')saveTask(event);});
document.addEventListener('input',event=>{
  if(event.target.id==='task-search'){search=event.target.value;const position=event.target.selectionStart;renderView();$('#task-search').focus();$('#task-search').setSelectionRange(position,position);}
});
document.addEventListener('change',event=>{
  if(event.target.matches('[data-obs-compare-select]')){loadRunComparison(event.target.value);return;}
  if(event.target.id==='role-filter'){roleFilter=event.target.value;renderView();}
  if(event.target.id==='workspace-template')syncAgenticFields();
  if(event.target.id==='workspace-select'){const workspace=workspaceCache.find(item=>item.id===event.target.value);if(workspace){$('#workspace-path').value=workspace.rootPath;$('#workspace-base-ref').value=workspace.baseRef;$('#workspace-template').value=workspace.workflowTemplate||'web';$('#workspace-parallel').value=String(workspace.maxParallel||2);$('#workspace-test').value=workspace.testCommand;$('#workspace-lint').value=workspace.lintCommand;$('#workspace-build').value=workspace.buildCommand;syncAgenticFields();}}
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!$('#task-drawer').hidden){closeTask();return;}
  if(event.key==='Escape'&&$('#dag-dialog').open){$('#dag-dialog').close();return;}
  if((event.ctrlKey||event.metaKey)&&event.key==='Enter'&&workspaceSection==='planning'){
    // 焦点在模态框（例如模型配置输入框）时不触发生成快捷键。
    if(event.target.closest?.('dialog[open]'))return;
    event.preventDefault();
    if($('#pm-mode').value==='model'&&!window.confirm('当前为真实 PM 模型模式，将调用付费模型生成任务。是否继续？'))return;
    generate();return;
  }
  if((event.key==='Enter'||event.key===' ')&&event.target.matches('[data-task]')){event.preventDefault();openTask(event.target.dataset.task);return;}
  if(event.key==='Tab'&&!$('#task-drawer').hidden){const focusable=[...$('#task-drawer').querySelectorAll('button,input,textarea,select')],first=focusable[0],last=focusable.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}
});
let resizeTimer;
window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(view==='graph')renderView();},100);});
try{
  const raw=localStorage.getItem(STORE),saved=raw?JSON.parse(raw):null;
  // Replace only the untouched former default; never clear a confirmed design, model plan, handoff, or run snapshot.
  const oldDefault=saved?.sample==='campus'&&saved.draft===SAMPLES.campus.text&&!saved.plan?.designApproved&&!saved.execution&&!saved.handoffSource&&saved.plan?.generation?.mode!=='model'&&(saved.plan?.designHistory?.length||0)<=1&&saved.plan?.config?.granularity===DEFAULT_CONFIG.granularity&&saved.plan?.config?.template===DEFAULT_CONFIG.template&&saved.plan?.config?.concurrency===DEFAULT_CONFIG.concurrency&&saved.plan?.config?.quality===DEFAULT_CONFIG.quality;
  if(!oldDefault&&saved?.plan?.version===3&&Array.isArray(saved.plan.tasks)&&saved.plan.agents?.length&&saved.plan.spec?.requirements?.length){
    plan=ensurePlanV3(saved.plan);syncAgents(plan);planning=schedule(plan.tasks,plan.config.concurrency);
    execution=saved.execution?.plan?.version===3?saved.execution:null;
    mode=saved.mode==='execution'&&execution?'execution':'design';
    view=mode==='execution'?(['gates','agents','graph','list','timeline','trace','observability'].includes(saved.view)?saved.view:'timeline'):(['gates','agents','graph','list','trace','observability'].includes(saved.view)?saved.view:'gates');
    selectedTaskId=saved.selectedTaskId||'';selectedRequirementId=saved.selectedRequirementId||'';selectedAgentId=saved.selectedAgentId||'';
    $('#spec-editor').value=saved.draft||'';$('#sample-select').value=saved.sample||'custom';$('#pm-mode').value=saved.pmMode||'rule';draftTitle=saved.draftTitle||plan.title;applyConfig(saved.config||plan.config);baseline=saved.baseline??fingerprint();handoffSource=saved.handoffSource||null;restored=true;
  }
}catch{/* Fall back to the structured default sample. */}
if(!restored){
  $('#sample-select').value=DEFAULT_SAMPLE_ID;$('#spec-editor').value=SAMPLES[DEFAULT_SAMPLE_ID].text;applyConfig(DEFAULT_CONFIG);plan=decompose(parseSpec(SAMPLES[DEFAULT_SAMPLE_ID].text),DEFAULT_CONFIG);syncAgents(plan);planning=schedule(plan.tasks,DEFAULT_CONFIG.concurrency);ensurePlanV3(plan);
  plan.designHistory=[{revision:1,at:new Date().toISOString(),type:'generate',title:'生成初始设计',detail:`${plan.tasks.length} 项任务 · ${planning.makespan} 工时`,taskCount:plan.tasks.length,makespan:planning.makespan}];
  baseline=fingerprint();
}
renderResult();updateDirty();
let firstSection=initialWorkspaceParams.get('section');
if(!firstSection)try{firstSection=localStorage.getItem(SECTION_KEY);}catch{}
if(!Object.hasOwn(workspaceLabels,firstSection))firstSection='workflow';
openWorkspace(firstSection,firstSection==='planning'&&view==='observability'?'gates':undefined);
restoreLastRealRun();




$('#pm-mode').addEventListener('change',updateDirty);
