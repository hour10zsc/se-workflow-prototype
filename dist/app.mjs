import { DEFAULT_CONFIG, SAMPLES, parseSpec, decompose, schedule } from './engine.mjs';
import { readSpecFile } from './importer.mjs';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, x => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[x]));
const paths = {
  workflow:'<rect x="3" y="3" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><path d="M6 8v8m0-5h12v5"/>',
  list:'<path d="M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1"/>',
  timeline:'<path d="M3 3v18h18M6 6h7M10 11h9M15 16h6"/>',
  link:'<path d="m10 13 4-4m-6 6-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 3 1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0" transform="translate(1 1)"/>',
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
const STORE = 'se-workflow-prototype-v1';
let plan, planning, view = 'graph', zoom = 1, timer = null, simTime = null, simPaused = false, toastTimer, lastFocus;
let search = '', roleFilter = '';
let draftTitle = SAMPLES.social.title, baseline = '', restored = false;
const kindColors = { design:['#f0ecf7','#a08eb6'], backend:['#edf5ef','#7ba28b'], frontend:['#edf2f9','#8b9fba'], qa:['#faf3e5','#b6a06b'], review:['#faf3e5','#b6a06b'], release:['#eff5e8','#91a576'], feature:['#edf5ef','#7ba28b'] };

function getConfig() { return Object.fromEntries(Object.keys(DEFAULT_CONFIG).map(k => [k, k === 'concurrency' ? Number($('#'+k).value) : $('#'+k).value])); }
function fingerprint() { return JSON.stringify([$('#spec-editor').value, getConfig()]); }
function applyConfig(c) { for (const key of Object.keys(DEFAULT_CONFIG)) $('#'+key).value = c[key] ?? DEFAULT_CONFIG[key]; }
function notify(message) { clearTimeout(toastTimer); $('#toast').textContent = message; $('#toast').hidden = false; toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 3500); }
function updateDirty() {
  $('#char-count').textContent = `${$('#spec-editor').value.length} 字`;
  $('#dirty-badge').hidden = fingerprint() === baseline;
  save();
}
function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify({ plan, draft: $('#spec-editor').value, config: getConfig(), sample: $('#sample-select').value, draftTitle, baseline, view }));
    $('#save-label').textContent = '已保存到本机浏览器';
  } catch { $('#save-label').textContent = '浏览器存储不可用，请导出计划保存'; }
}
function stopSimulation(reset = true) {
  clearInterval(timer); timer = null; simPaused = false;
  if (reset) { simTime = null; plan?.tasks.forEach(t => { t.status = 'pending'; }); }
}
function generate() {
  const button = $('#generate-button');
  $('#input-error').hidden = true;
  try {
    const spec = parseSpec($('#spec-editor').value, draftTitle);
    const nextPlan = decompose(spec, getConfig());
    const nextSchedule = schedule(nextPlan.tasks, nextPlan.config.concurrency);
    closeTask(); stopSimulation(); plan = nextPlan; planning = nextSchedule; baseline = fingerprint(); zoom = 1;
    $('#char-count').textContent = `${$('#spec-editor').value.length} 字`;
    search = ''; roleFilter = ''; $('#dirty-badge').hidden = true;
    renderResult(); save(); notify(`已生成 ${plan.tasks.length} 项开发任务，依赖校验通过`);
  } catch (e) { $('#input-error').textContent = e.message; $('#input-error').hidden = false; button.scrollIntoView({ block:'nearest' }); }
}
function metric(label, value, unit, name) { return `<div class="metric"><div class="metric-top">${icon(name)}${label}</div><div class="metric-value">${value}<small>${unit}</small></div></div>`; }
function renderResult() {
  $('#project-title').textContent = plan.title;
  const done = plan.tasks.filter(t => t.status === 'done').length;
  const active = simTime !== null && simTime < planning.makespan;
  $('#plan-status').textContent = active ? `${simPaused ? '模拟已暂停' : '正在模拟执行'} · ${done}/${plan.tasks.length} 已完成` : simTime !== null ? '模拟已完成 · 未执行真实代码' : '编排已就绪 · 未执行';
  $('#simulate-label').textContent = timer ? '暂停模拟' : simPaused ? '继续模拟' : simTime !== null ? '重新模拟' : '模拟执行';
  $('#simulate-button [data-icon]').innerHTML = icon(timer ? 'pause' : 'play');
  $('#metrics').innerHTML = metric('开发任务', plan.tasks.length, '项', 'list') + metric('依赖关系', plan.tasks.reduce((s,t) => s+t.deps.length,0), '条', 'link') + metric('计划时长', planning.makespan, '工时', 'clock') + metric('最大并行', planning.peak, '个任务', 'layers');
  $('#nav-task-count').textContent = plan.tasks.length;
  $('#tab-count').textContent = `${plan.spec.requirements.length} 项需求 · ${plan.tasks.length} 个任务`;
  $('#validation-label').textContent = `依赖校验通过 · 需求覆盖 ${plan.spec.requirements.length}/${plan.spec.requirements.length}`;
  document.querySelectorAll('[data-view]').forEach(el => { el.classList.toggle('selected', el.dataset.view === view); el.setAttribute('aria-selected', el.dataset.view === view); });
  document.querySelectorAll('[data-nav]').forEach(el => el.classList.toggle('active', el.dataset.nav === view));
  renderView();
}
function renderView() {
  const html = { graph: renderGraph, list: renderList, timeline: renderTimeline, trace: renderTrace }[view]();
  $('#view-content').innerHTML = html;
}
function renderGraph() {
  const levels = new Map();
  for (const t of plan.tasks) { const d = planning.depth[t.id]; if (!levels.has(d)) levels.set(d, []); levels.get(d).push(t); }
  const available = Math.max(300, $('.result-panel').clientWidth-20);
  const columns = Math.max(2,Math.min(4,Math.floor(available/190)));
  const bandCount = Math.ceil(levels.size/columns), bands = [], positions = new Map(), stagePositions = [];
  let y = 0;
  for(let band=0;band<bandCount;band++){
    const depths = [...levels.keys()].filter(d=>Math.floor(d/columns)===band);
    const maxRows = Math.max(...depths.map(d=>levels.get(d).length));
    bands.push({y,rows:maxRows});y+=maxRows*108+52;
  }
  const width = columns*215+20, height = y+10;
  for (const [depth, ts] of levels) {
    const band=Math.floor(depth/columns), col=band%2 ? columns-1-depth%columns : depth%columns, info=bands[band];
    stagePositions.push({depth,x:col*215+112,y:info.y+26});
    ts.forEach((t,i)=>positions.set(t.id,{x:col*215+20,y:info.y+48+(i+(info.rows-ts.length)/2)*108,band}));
  }
  const criticalEdges = new Set(planning.critical.slice(1).map((id,i)=>`${planning.critical[i]}:${id}`));
  const edges = plan.tasks.flatMap(t => t.deps.map(dep => {
    const a = positions.get(dep), b = positions.get(t.id);
    let d;
    if(a.band===b.band){const right=b.x>a.x,sx=a.x+(right?184:0),sy=a.y+43,ex=b.x+(right?0:184),ey=b.y+43,dir=right?1:-1;d=`M${sx},${sy} C${sx+20*dir},${sy} ${ex-20*dir},${ey} ${ex},${ey}`;}
    else{const sx=a.x+92,sy=a.y+87,ex=b.x+92,ey=b.y;d=`M${sx},${sy} C${sx},${sy+24} ${ex},${ey-24} ${ex},${ey}`;}
    return `<path class="edge ${criticalEdges.has(`${dep}:${t.id}`)?'critical':''}" d="${d}" marker-end="url(#${criticalEdges.has(`${dep}:${t.id}`)?'arrow-gold':'arrow'})"/>`;
  })).join('');
  const nodes = plan.tasks.map(t => {
    const p = positions.get(t.id), [fill,color] = kindColors[t.kind] || kindColors.feature;
    let text = t.title, chunks = [];
    while (text.length) { chunks.push(text.slice(0,13)); text=text.slice(13); }
    const title = chunks.slice(0,2).map((s,i)=>`<tspan x="12" dy="${i?17:0}">${esc(s)}</tspan>`).join('');
    return `<g class="node state-${t.status}" transform="translate(${p.x},${p.y})" data-task="${t.id}" role="button" tabindex="0" aria-label="查看任务 ${t.id} ${esc(t.title)}"><rect class="node-bg" width="184" height="87" rx="7"/><rect x="0" y="15" width="3" height="19" rx="1" fill="${color}"/><text x="12" y="18" class="node-id">${t.id}</text><rect x="103" y="7" width="69" height="16" rx="3" fill="${fill}"/><text x="137" y="18" text-anchor="middle" class="node-tag" fill="${color}">${esc(t.role)}</text><text x="12" y="40" class="node-title">${title}</text><text x="12" y="75" class="node-meta">${t.hours}h · ${t.requirementIds.length === plan.spec.requirements.length ? '全部需求' : esc(t.requirementIds.join(' / '))}</text><text x="172" y="75" text-anchor="end" class="node-status">${t.status === 'done' ? '✓ 已完成' : t.status === 'running' ? '● 模拟中' : '○ 待执行'}</text></g>`;
  }).join('');
  const fit = Math.min(1, available/width, 407/height);
  const scale = zoom === 0 ? fit : .85*zoom;
  const simStrip = simTime !== null ? `<div class="activity-strip"><i></i>模拟进度 ${Math.round(Math.min(100,simTime/planning.makespan*100))}% · 虚拟工时 ${Math.min(planning.makespan,Math.round(simTime*10)/10)} / ${planning.makespan}h · ${simPaused ? '已暂停' : timer ? '仅演示状态流转' : '已完成'}</div>` : '';
  return `<div class="graph-toolbar"><div class="graph-legend"><span class="legend-item"><i class="legend-swatch design"></i>设计</span><span class="legend-item"><i class="legend-swatch"></i>服务端</span><span class="legend-item"><i class="legend-swatch frontend"></i>客户端</span><span class="legend-item"><i class="legend-swatch qa"></i>测试验收</span><span class="critical-key">关键路径</span></div><div class="graph-actions"><button data-zoom="out" aria-label="缩小">−</button><span>${Math.round(scale*100)}%</span><button data-zoom="in" aria-label="放大">+</button><button data-zoom="fit" title="适应画布" aria-label="适应画布">${icon('fit')}</button></div></div>${simStrip}<div class="graph-wrap"><div class="graph-viewport"><svg width="${Math.max(available,width*scale)}" height="${Math.max(417,height*scale)}" viewBox="0 0 ${Math.max(available/scale,width)} ${Math.max(417/scale,height)}" aria-label="开发任务依赖图"><defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 8 4 0 8" fill="#c9d8c2"/></marker><marker id="arrow-gold" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 8 4 0 8" fill="#c5a367"/></marker></defs>${stagePositions.map(p=>`<text x="${p.x}" y="${p.y}" text-anchor="middle" class="stage-label">阶段 ${String(p.depth+1).padStart(2,'0')}</text>`).join('')}${edges}${nodes}</svg></div><div class="graph-hint">按阶段分行排列 · 点击任务查看详情 · 金色线为关键路径</div></div>`;
}
function renderList() {
  const roles = [...new Set(plan.tasks.map(t => t.role))];
  const filtered = plan.tasks.filter(t => (!roleFilter || t.role === roleFilter) && `${t.id} ${t.title} ${t.description}`.toLowerCase().includes(search.toLowerCase()));
  return `<div class="view-toolbar"><input class="search-input" id="task-search" placeholder="搜索任务名称、编号或描述…" aria-label="搜索任务" value="${esc(search)}"><select id="role-filter" aria-label="按角色筛选"><option value="">全部角色</option>${roles.map(r=>`<option ${r===roleFilter?'selected':''}>${esc(r)}</option>`).join('')}</select></div><div class="view-scroll"><table class="task-table"><thead><tr><th>编号</th><th>开发任务</th><th>负责角色</th><th>工时</th><th>前置任务</th><th>状态</th></tr></thead><tbody>${filtered.map(t=>`<tr data-task="${t.id}" tabindex="0" role="button" aria-label="查看 ${esc(t.title)}"><td class="mono">${t.id}</td><td class="task-name">${esc(t.title)}</td><td><span class="role-badge ${t.kind}">${esc(t.role)}</span></td><td>${t.hours}h</td><td class="mono">${t.deps.join(', ') || '—'}</td><td><span class="state-label ${t.status}">${t.status==='done'?'✓ 已完成':t.status==='running'?'● 模拟中':'○ 待执行'}</span></td></tr>`).join('')}</tbody></table>${!filtered.length?'<div class="empty-result">没有找到匹配的任务</div>':''}</div>`;
}
function renderTimeline() {
  const scale = planning.makespan;
  return `<div class="timeline-summary">总工作量 ${planning.totalHours} 人时 · 编排时长 ${scale} 工时 · 并发上限 ${plan.config.concurrency} · 工时为演示估算</div><div class="view-scroll"><div class="timeline-chart"><div class="time-axis">${Array.from({length:6},(_,i)=>`<span style="left:${i*20}%">${Math.round(scale*i/5)}h</span>`).join('')}</div>${planning.slots.map(s=>{const t=plan.tasks.find(t=>t.id===s.id);return `<div class="time-row" data-task="${t.id}" tabindex="0" role="button" aria-label="${esc(t.title)}，${s.start} 到 ${s.end} 工时"><div class="time-title"><span class="mono">${t.id}</span> ${esc(t.title)}</div><div class="time-track"><span class="time-bar ${t.kind} ${planning.critical.includes(t.id)?'critical':''}" style="left:${s.start/scale*100}%;width:${t.hours/scale*100}%" title="${s.start}h → ${s.end}h">${t.hours}h</span></div></div>`;}).join('')}</div></div>`;
}
function renderTrace() {
  return `<div class="timeline-summary">${plan.spec.requirements.length} 项需求均关联开发任务 · 点击任务编号查看来源、交付物和验收标准</div><div class="view-scroll"><div class="trace-list">${plan.spec.requirements.map(r=>{
    const tasks = plan.tasks.filter(t=>t.requirementIds.includes(r.id));
    return `<article class="trace-card"><h3><span class="mono">${esc(r.id)}</span>${esc(r.title)}<span class="coverage-tag">已覆盖</span></h3><p>${esc(r.text)}</p><div class="trace-links">${tasks.map(t=>`<button data-task="${t.id}" title="${esc(t.title)}">${t.id} ${esc(t.title)}</button>`).join('')}</div></article>`;
  }).join('')}</div></div>`;
}
function openTask(id) {
  const t = plan.tasks.find(t=>t.id===id); if (!t) return;
  lastFocus = document.activeElement;
  const sources = plan.spec.requirements.filter(r=>t.requirementIds.includes(r.id));
  $('#task-drawer').innerHTML = `<div class="drawer-heading"><span>任务详情 / ${t.id}</span><button class="icon-button" data-close-drawer aria-label="关闭任务详情">✕</button></div><h2>${esc(t.title)}</h2><div class="drawer-labels"><span class="role-badge ${t.kind}">${esc(t.role)}</span><span class="mono">${t.id} · ${t.hours}h</span><span class="state-label ${t.status}">${t.status==='done'?'模拟完成':t.status==='running'?'模拟中':'待执行'}</span></div><form id="task-form" data-task-id="${t.id}"><label class="field-label" for="edit-title">任务名称</label><input id="edit-title" value="${esc(t.title)}" required maxlength="80"><label class="field-label" for="edit-description">任务说明</label><textarea id="edit-description" maxlength="4000">${esc(t.description)}</textarea><label class="field-label" for="edit-role">负责角色</label><input id="edit-role" value="${esc(t.role)}" required maxlength="30"><label class="field-label" for="edit-hours">预估工时</label><input id="edit-hours" type="number" min="0.5" max="1000" step="0.5" value="${t.hours}" required><label class="field-label" for="edit-deliverable">交付物</label><input id="edit-deliverable" value="${esc(t.deliverable)}" required maxlength="300"><label class="field-label" for="edit-acceptance">验收标准</label><textarea id="edit-acceptance" maxlength="4000">${esc(t.acceptance)}</textarea><div class="drawer-section"><h3>前置依赖</h3><div class="dependency-options">${plan.tasks.filter(x=>x.id!==id).map(x=>`<label><input type="checkbox" name="dep" value="${x.id}" ${t.deps.includes(x.id)?'checked':''}><span class="mono">${x.id}</span> ${esc(x.title)}</label>`).join('')}</div></div><div class="drawer-section"><h3>设计规格来源</h3>${sources.map(r=>`<div class="drawer-source"><strong>${esc(r.id)} · ${esc(r.title)}</strong><br>${esc(r.source)}</div>`).join('')}</div><div id="task-error" class="error-box" role="alert" hidden></div><p class="drawer-warning">保存将重新校验依赖、计算编排，并重置模拟状态。</p><div class="drawer-actions"><button type="button" class="button secondary" data-close-drawer>取消</button><button type="submit" class="button primary">保存并重新编排</button></div></form>`;
  $('#drawer-backdrop').hidden = false; $('#task-drawer').hidden = false;
  document.body.style.overflow='hidden'; $('#task-drawer [data-close-drawer]').focus();
}
function closeTask() { $('#task-drawer').hidden = true; $('#drawer-backdrop').hidden = true; document.body.style.overflow=''; if(lastFocus?.isConnected)lastFocus.focus(); }
function saveTask(e) {
  e.preventDefault(); const form = e.target;
  const id=form.dataset.taskId, nextTasks=structuredClone(plan.tasks), t=nextTasks.find(t=>t.id===id);
  Object.assign(t,{ title:$('#edit-title').value.trim(),description:$('#edit-description').value.trim(),role:$('#edit-role').value.trim(),hours:Number($('#edit-hours').value),deliverable:$('#edit-deliverable').value.trim(),acceptance:$('#edit-acceptance').value.trim(),deps:[...form.querySelectorAll('input[name="dep"]:checked')].map(x=>x.value) });
  try {
    if (!t.title || !t.role || !t.deliverable || !t.acceptance) throw new Error('请填写任务名称、角色、交付物和验收标准。');
    const nextSchedule = schedule(nextTasks,plan.config.concurrency);
    stopSimulation(); plan.tasks=nextTasks.map(t=>({...t,status:'pending'})); planning=nextSchedule;
    closeTask();renderResult();save();notify('任务已更新，依赖校验通过，编排已重新计算');
  } catch(e){$('#task-error').textContent=e.message;$('#task-error').hidden=false;$('#task-error').scrollIntoView({block:'nearest'});}
}
function applySimulation() {
  for(const t of plan.tasks){const s=planning.slots.find(x=>x.id===t.id);t.status=simTime>=s.end?'done':simTime>=s.start?'running':'pending';}
}
function toggleSimulation(){
  if (timer) {clearInterval(timer);timer=null;simPaused=true;renderResult();return;}
  if (!simPaused) {simTime=0;applySimulation();}
  simPaused=false;
  timer=setInterval(()=>{
    simTime=Math.min(planning.makespan,simTime+Math.max(.5,planning.makespan/30));
    applySimulation();
    if(simTime>=planning.makespan){clearInterval(timer);timer=null;notify('模拟执行完成；未运行真实开发代码');}
    renderResult();
  },450);
  renderResult();
}
function exportPlan(){
  const output={...plan,schedule:planning,prototypeNotice:'PM Agent 为规则模拟；工时为演示估算；执行状态来自本地模拟，不代表真实代码执行。',draftHasChanges:fingerprint()!==baseline};
  const blob=new Blob([JSON.stringify(output,null,2)],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=`${plan.title.replace(/[\\/:*?"<>|]/g,'_')}-任务编排.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  notify(fingerprint()!==baseline?'已导出当前编排；尚未生成的输入修改未包含在内':'已导出任务、需求来源、配置与编排结果');
}

$('#generate-button').addEventListener('click',generate);
$('#export-button').addEventListener('click',exportPlan);
$('#spec-editor').addEventListener('input',()=>{$('#sample-select').value='custom';updateDirty();});
for(const key of Object.keys(DEFAULT_CONFIG))$('#'+key).addEventListener('change',updateDirty);
$('#sample-select').addEventListener('change',e=>{const s=SAMPLES[e.target.value];if(s){$('#spec-editor').value=s.text;draftTitle=s.title;}else{draftTitle='自定义产品';}updateDirty();if(s)notify('示例规格已载入，点击“生成任务与编排”更新结果');});
$('#file-input').addEventListener('change',async e=>{
  const file=e.target.files[0];if(!file)return;
  try{$('#spec-editor').value=await readSpecFile(file);draftTitle=file.name.replace(/\.[^.]+$/,'');$('#sample-select').value='custom';updateDirty();notify('规格已导入，请检查正文后生成编排');}catch(e){notify(e.message);}finally{$('#file-input').value='';}
});
$('#simulate-button').addEventListener('click',toggleSimulation);
$('#reset-button').addEventListener('click',()=>{closeTask();stopSimulation();$('#sample-select').value='social';$('#spec-editor').value=SAMPLES.social.text;draftTitle=SAMPLES.social.title;applyConfig(DEFAULT_CONFIG);view='graph';generate();});
$('#drawer-backdrop').addEventListener('click',closeTask);
$('#help-button').addEventListener('click',()=>$('#help-dialog').showModal());
$('#close-help').addEventListener('click',()=>$('#help-dialog').close());
$('#start-demo').addEventListener('click',()=>$('#help-dialog').close());
document.addEventListener('click',e=>{
  const tab=e.target.closest('[data-view],[data-nav]');if(tab){view=tab.dataset.view||tab.dataset.nav;renderResult();save();return;}
  const task=e.target.closest('[data-task]');if(task){openTask(task.dataset.task);return;}
  if(e.target.closest('[data-close-drawer]')){closeTask();return;}
  const z=e.target.closest('[data-zoom]');if(z){zoom=z.dataset.zoom==='fit'?0:Math.max(.5,Math.min(3,(zoom||1)+(z.dataset.zoom==='in'?.25:-.25)));renderView();}
});
document.addEventListener('submit',e=>{if(e.target.id==='task-form')saveTask(e);});
document.addEventListener('input',e=>{
  if(e.target.id==='task-search'){search=e.target.value;const a=e.target.selectionStart;renderView();$('#task-search').focus();$('#task-search').setSelectionRange(a,a);}
});
document.addEventListener('change',e=>{if(e.target.id==='role-filter'){roleFilter=e.target.value;renderView();}});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!$('#task-drawer').hidden){closeTask();return;}
  if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();generate();return;}
  if((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-task]')){e.preventDefault();openTask(e.target.dataset.task);return;}
  if(e.key==='Tab'&&!$('#task-drawer').hidden){const focusable=[...$('#task-drawer').querySelectorAll('button,input,textarea,select')];const first=focusable[0],last=focusable.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}
});
let resizeTimer;
window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(view==='graph')renderView();},100);});
try {
  const raw=localStorage.getItem(STORE);const saved=raw?JSON.parse(raw):null;
  if(saved?.plan?.version===1&&Array.isArray(saved.plan.tasks)&&saved.plan.spec?.requirements?.length){
    plan=saved.plan;planning=schedule(plan.tasks,plan.config.concurrency);plan.tasks.forEach(t=>{t.status='pending';});
    $('#spec-editor').value=saved.draft;$('#sample-select').value=saved.sample||'custom';draftTitle=saved.draftTitle||plan.title;
    applyConfig(saved.config);baseline=saved.baseline;view=['graph','list','timeline','trace'].includes(saved.view)?saved.view:'graph';restored=true;
  }
}catch{/* Invalid or unavailable storage falls back to a valid sample. */}
if(!restored){$('#spec-editor').value=SAMPLES.social.text;applyConfig(DEFAULT_CONFIG);plan=decompose(parseSpec(SAMPLES.social.text),DEFAULT_CONFIG);planning=schedule(plan.tasks,3);baseline=fingerprint();}
renderResult();updateDirty();
