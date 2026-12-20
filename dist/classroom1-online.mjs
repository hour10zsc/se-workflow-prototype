import { mountModelSettings } from './model-settings.mjs';
import { getDiscussionView, renderDiscussionView, discussionRunMinutes } from './discussion-view.mjs';
import { DEFAULT_SAMPLE_ID, PERSONAL_NOTES_IDEA } from './personal-notes-sample.mjs';
import { CALCULATOR_SAMPLE_ID, CALCULATOR_IDEA } from './calculator-sample.mjs';
import { NOTEPAD_SAMPLE_ID, NOTEPAD_IDEA } from './notepad-sample.mjs';
// Mount the requirements workspace into an isolated component in the unified shell.
export function mountClassroom1(root, {onHandoff=async()=>{},onState=()=>{},initialTab,openConfig=false}={}) {
const $ = selector => root.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const STAGES = [
  {id:'intake',name:'想法输入',gate:'G0'},
  {id:'discussion',name:'多体讨论',gate:'G1'},
  {id:'integration',name:'全局整合',gate:'GI'},
  {id:'evaluation',name:'独立评价',gate:'G2'},
  {id:'approval',name:'人工审批',gate:'G3'},
  {id:'requirements',name:'需求结构化',gate:'G4'},
  {id:'confirmation',name:'需求确认',gate:'EX'},
];
const allowedInitialTabs=new Set(['overview','discussion','evaluation','approval','requirements','events']);
const requestedTab=initialTab||new URLSearchParams(location.search).get('tab');
let cases=[], current=null, tab=allowedInitialTabs.has(requestedTab)?requestedTab:'overview', toastTimer=null, busy=false, discussionRoundIndex=0, discussionRunIndex=0;
let discussionError='';
let live=null, timer, generation=0;
const ACTOR_KEY='c1-online-actor-identities-v1';
const actors={operator:'',tech:'',po:'',qa:'',user:''};
try{const storedActors=JSON.parse(localStorage.getItem(ACTOR_KEY)||'{}');for(const key of Object.keys(actors))if(typeof storedActors[key]==='string')actors[key]=storedActors[key].slice(0,80);}catch{}
function saveActors(){try{localStorage.setItem(ACTOR_KEY,JSON.stringify(actors));}catch{}}
const actorValue=key=>String(actors[key]||'').trim();
function actorFieldsMarkup(){
  const field=(key,label,placeholder)=>`<label style="display:flex;flex-direction:column;gap:3px;font-size:12px">${label}<input data-actor-field="${key}" value="${esc(actors[key]||'')}" placeholder="${placeholder}" autocomplete="off" spellcheck="false" style="font:inherit;padding:4px 6px;min-width:130px"></label>`;
  return `<details class="c1-actor-box" style="margin-bottom:8px" ${Object.values(actors).some(Boolean)?'':'open'}><summary style="cursor:pointer;font-weight:600">人工操作身份（必须由操作人本人填写，不预填默认姓名）</summary><div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:6px">${field('operator','操作人（回路/裁决）','姓名')}${field('tech','技术负责人','姓名')}${field('po','产品负责人 / 方案审批人','姓名')}${field('qa','测试负责人','姓名')}${field('user','用户代表','姓名')}</div></details>`;
}
function progressText(){
  if(!live)return '';
  if(live.offline)return '连接中断，正在重新获取进度，请勿重复提交';
  if(live.state==='cancelling')return '正在取消讨论…';
  const seconds=Math.max(0,Math.floor((Date.now()-Date.parse(live.startedAt))/1000));
  const pending=Object.keys(live.roles||{}).filter(k=>live.roles[k]==='running');
  return `第 ${live.round}/${live.maxRounds} 轮 · ${live.stage} ${live.done}/${live.total} · 已用 ${seconds} 秒`+(pending.length?' · 等待 '+pending.join('、'):'');
}
async function follow(id,token){
  if(token!==generation)return;
  try{
    const status=await requestJson('/api/classroom1/cases/'+id+'/discussion-status',{cache:'no-store',signal:AbortSignal.timeout(6000)});
    if(token!==generation)return;
    if(!['running','cancelling'].includes(status.state)){
      const saved=await requestJson('/api/classroom1/cases/'+id,{signal:AbortSignal.timeout(6000)});
      if(token!==generation)return;
      current=saved;live=null;busy=false;discussionRunIndex=0;discussionRoundIndex=Math.max(0,(saved.agentRun?.rounds?.length||1)-1);
      discussionError=status.state==='failed'?status.error:status.state==='idle'?'后台任务已中断，已恢复最近保存的记录。':'';
      render();refreshCases().catch(()=>{});
      showToast(discussionError||status.error||(saved.summary.discussionBlocked?'讨论结束，请查看裁决事项':'讨论完成'),discussionError?'error':'ok');return;
    }
    live=status;
  }catch{
    if(token!==generation)return;
    live={...live,offline:true};
  }
  const label=$('#dv-progress');if(label)label.textContent=progressText();
  timer=setTimeout(()=>follow(id,token),2000);
}

async function requestJson(url, options={}) {
  const response = await fetch(url, { headers:{'Content-Type':'application/json',...(options.headers||{})}, ...options });
  const text = await response.text();
  let data; try { data=text?JSON.parse(text):{}; } catch { data={error:text}; }
  if(!response.ok) throw new Error(data.error||response.statusText);
  return data;
}
function showToast(message,type='') {
  const el=$('#toast'); el.textContent=message; el.className='c1-toast '+type; el.hidden=false;
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>{el.hidden=true;},4200);
}
function stageIndex(id){ return Math.max(0,STAGES.findIndex(stage=>stage.id===id)); }
function badge(ok,labelOk='通过',labelNo='待完成'){ return `<span class="c1-badge ${ok?'ok':'warn'}">${ok?labelOk:labelNo}</span>`; }

async function loadCases(selectId) {
  cases = await requestJson('/api/classroom1/cases?limit=100');
  let sampleCase=cases.find(item=>item.title===PERSONAL_NOTES_IDEA.title);
  if(!sampleCase) {
    const created = await requestJson('/api/classroom1/cases',{method:'POST',body:JSON.stringify({sample:DEFAULT_SAMPLE_ID})});
    sampleCase=created.summary;
    cases=[sampleCase,...cases];
  }
  const previous=localStorage.getItem('c1-online-selected');
  const savedCase=cases.find(item=>item.id===previous);
  const firstNewDefault=localStorage.getItem('c1-default-sample')!==DEFAULT_SAMPLE_ID;
  // Keep old cases and any explicitly selected custom work, but switch the old seeded sample on upgrade.
  const saved = selectId || (!savedCase||(firstNewDefault&&savedCase.title==='在线校园实验室预约需求案例')?sampleCase.id:previous);
  localStorage.setItem('c1-default-sample',DEFAULT_SAMPLE_ID);
  const target = cases.some(item=>item.id===saved) ? saved : cases[0].id;
  await loadCase(target);
}
async function loadCase(id) {
  const token=++generation;clearTimeout(timer);
  const status=await requestJson('/api/classroom1/cases/'+id+'/discussion-status',{cache:'no-store',signal:AbortSignal.timeout(6000)}).catch(()=>null);
  const saved=await requestJson('/api/classroom1/cases/'+id);
  if(token!==generation)return;
  live=['running','cancelling'].includes(status?.state)?status:null;
  busy=!!live;
  if(live){tab='discussion';timer=setTimeout(()=>follow(id,token),1000);}
  discussionError='';
  current = saved;
  if(status?.state==='failed')discussionError=status.error;
  discussionRunIndex=0;discussionRoundIndex=Math.max(0,(current.agentRun?.rounds||[]).length-1);
  localStorage.setItem('c1-online-selected',id);
  render();
}
async function refreshCases() {
  cases = await requestJson('/api/classroom1/cases?limit=100');
  renderCaseList();
}
function renderCaseList() {
  $('#case-list').innerHTML = cases.map(item=>`<option value="${esc(item.id)}" ${item.id===current?.id?'selected':''}>${esc(item.title)}</option>`).join('');
}
function renderStageNav() {
  const idx=stageIndex(current.stage);
  const baselineDone=current.approvals?.baseline?.status==='Confirmed';
  return `<nav class="c1-stage-nav">${STAGES.map((stage,i)=>{
    const done=baselineDone||i<idx; const cur=i===idx&&!baselineDone;
    return `<article class="c1-stage-card ${done?'done':''} ${cur?'current':''}" ${cur?'aria-current="step"':''} title="${done?'已完成':cur?'当前阶段':'待进入'}"><span aria-hidden="true">${done?'✓':i+1}</span><b>${stage.name}</b><small class="stage-status">${done?'已完成':cur?'当前阶段':'待进入'}</small></article>`;
  }).join('')}</nav>`;
}
function renderMetrics() {
  const s=current.summary;
  return `<div class="c1-summary-strip"><span>需求 / 模块 <b>${s.requirements} / ${s.modules}</b></span><span>设计版本 <b>${esc(s.designVersion)}</b></span><span>观测事件 <b>${s.events}</b></span></div>`;
}
function renderActions() {
  if(live)return `<section class="c1-action-panel dv-in-progress"><span id="dv-progress" role="status">${esc(progressText())}</span><button class="c1-btn secondary" data-action="discussion-cancel">取消本次讨论</button></section>`;
  const stage=current.stage;
  const approvalButtons=stage==='approval'?`<select id="approval-result"><option>批准</option><option>附条件批准</option><option>退回修改</option><option>否决</option></select><input id="approval-conditions" placeholder="附条件（用；分隔，仅附条件批准需要）" style="min-width:220px"><button class="c1-btn primary" data-action="approve">提交方案审批</button>`:'';
  const reviewButton=stage==='integration'?`<button class="c1-btn primary" data-action="review">技术 / PO 共识校对</button>`:'';
  const confirmButton=stage==='confirmation'&&current.approvals?.baseline?.status!=='Confirmed'?`<button class="c1-btn primary" data-action="confirm">四角色确认需求基线</button>`:'';
  const pending=current.pendingLoops?.[0];
  const loopButton=pending?`<button class="c1-btn secondary" data-action="loop-satisfy">完成 ${esc(pending.loopId)} 回路</button>`:`<button class="c1-btn secondary" data-action="loop">触发评价纠偏回路 B</button>`;
  const major=current.type==='major';
  const gdReview=current.artifacts?.domainReview,budget=current.artifacts?.budgetApproved;
  const gdButtons=major&&['evaluation','approval'].includes(stage)?`${gdReview?.conclusion==='通过'?`<span class="c1-badge ok">领域评审已由 ${esc(gdReview.reviewer)} 签署</span>`:`<button class="c1-btn secondary" data-action="domain-review">记录领域评审通过</button>`}${budget?.approver?`<span class="c1-badge ok">预算已由 ${esc(budget.approver)} 授权</span>`:`<button class="c1-btn secondary" data-action="budget-approve">记录预算与资源授权</button>`}`:'';
  const proposalConditions=current.approvals?.proposal?.conditions||[];
  const pendingConditions=proposalConditions.filter(condition=>!(current.conditionReleases||[]).some(record=>record.condition===condition&&record.status==='已放行'));
  const conditionButtons=current.approvals?.proposal?.result==='附条件批准'&&pendingConditions.length?pendingConditions.map(condition=>`<button class="c1-btn secondary" data-action="release-condition" data-condition-index="${proposalConditions.indexOf(condition)}">放行条件：${esc(condition)}</button>`).join(''):'';
  const blocked=current.summary?.discussionBlocked;
  const pendingRuling=current.agentRun?.protocol&&current.agentRun.stopReason==='escalated'&&!current.agentRun.ruling;
  const canAdvance=!blocked&&!(stage==='confirmation'&&current.approvals?.baseline?.status==='Confirmed');
  const agentButton=!pendingRuling&&tab!=='discussion'&&['intake','discussion'].includes(stage)?`<button class="c1-btn secondary" data-action="agent-discussion">${current.agentRun?'重新运行多轮 Agent':'运行多轮 Agent 讨论'}</button>`:'';
  const moderatorButton=pendingRuling&&['intake','discussion'].includes(stage)&&(current.moderatorRounds||0)<2?`<button class="c1-btn secondary" data-action="moderator-continue">${current.agentRun.moderatorRuling&&!current.agentRun.moderatorRulingUsed?'继续讨论（沿用主持人裁决建议）':'请主持人裁决建议并续议（AI建议，非人工批准）'}</button>`:'';
  const hasPrimary=Boolean(reviewButton||approvalButtons||confirmButton);
  return `<section class="c1-action-panel">${actorFieldsMarkup()}<div class="c1-actions">${agentButton}${moderatorButton}${reviewButton}${approvalButtons}${confirmButton}${gdButtons}${conditionButtons}${canAdvance?`<button class="c1-btn ${hasPrimary?'secondary':'primary'}" data-action="advance">推进下一阶段</button>`:''}${pending?loopButton:`<details class="c1-more c1-action-more"><summary>纠偏操作</summary><div class="c1-menu">${loopButton}</div></details>`}</div><span class="c1-action-status">${blocked?(pendingRuling?(current.agentRun?.moderatorRuling?'主持人已给出 AI 裁决建议：可继续由主持人续议，或由人工裁决后再讨论':'需处理讨论裁决后继续'):'已退回修订，请重新讨论'):current.agentRun?'已完成真实 Agent 讨论':'当前为规则演示；人工关口需在身份栏填写具名人员'}</span></section>`;
}
function renderTabs() {
  const tabs=[['overview','概览'],['discussion','讨论'],['evaluation','评价'],['approval','审批'],['requirements','需求'],['events','事件']];
  return `<nav class="c1-tabs">${tabs.map(([id,label])=>`<button class="c1-tab ${tab===id?'selected':''}" data-tab="${id}">${label}</button>`).join('')}</nav>`;
}
function renderOverview() {
  const idea=current.idea, s=current.summary;
  return `<div class="c1-grid"><section class="c1-card"><h3>产品想法</h3><p><b>问题：</b>${esc(idea.problem)}</p><p><b>用户：</b>${esc(idea.users)}</p><p><b>价值：</b>${esc(idea.value)}</p><p><b>约束：</b>${esc(idea.constraints)}</p></section><section class="c1-card"><h3>方案 ${esc(current.proposal.version)} · ${esc(current.proposal.consensus?'已共识':'待共识')}</h3><p>${esc(current.proposal.recommendation)}</p><p><b>估算：</b>${esc(current.proposal.estimate)}</p><p><b>风险：</b>${esc((current.proposal.risks||[]).join('、'))}</p></section><section class="c1-card"><h3>方案审批 · ${esc(current.approvals.proposal.result||'待审批')}</h3><p><b>审批人：</b>${esc(current.approvals.proposal.approver||'未指定')}</p><p><b>方案版本：</b>${esc(current.approvals.proposal.version||'-')}</p><p><b>基线：</b>${esc(current.approvals.baseline.status)} · ${esc(current.baseline)}</p></section><section class="c1-card dark"><h3>质量与追踪</h3><p>正向覆盖 ${esc(String(s.traceCoverage.forwardPercent).replace(/%+$/,'')+'%')} · 反向覆盖 ${esc(String(s.traceCoverage.backwardPercent).replace(/%+$/,'')+'%')}</p><div class="c1-list">${(s.quality||[]).slice(0,4).map(([k,v])=>`<div class="c1-list-row"><div><strong>${esc(k)}</strong></div><span>${esc(v)}</span></div>`).join('')}</div></section></div>`;
}
function renderDiscussion(){
  const view=getDiscussionView(current,{runIndex:discussionRunIndex,roundIndex:discussionRoundIndex});
  discussionRunIndex=view.selectedRun;discussionRoundIndex=view.selectedRound;
  return renderDiscussionView(view,{busy,error:discussionError,canRun:['intake','discussion'].includes(current.stage)&&current.approvals?.baseline?.status!=='Confirmed'&&!(current.agentRun?.protocol&&current.agentRun.stopReason==='escalated'&&!current.agentRun.ruling)});
}
function exportDiscussion(){
  if(!current)return;
  const view=getDiscussionView(current,{runIndex:discussionRunIndex,roundIndex:discussionRoundIndex});
  const blob=new Blob([discussionRunMinutes(current,discussionRunIndex)],{type:'text/markdown;charset=utf-8'});
  const url=URL.createObjectURL(blob),anchor=document.createElement('a');
  anchor.href=url;anchor.download=`${String(view.title).replace(/[\\/:*?"<>|]/g,'_')}-讨论纪要.md`;
  document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  showToast('已导出完整讨论纪要及各轮候选产出','ok');
}
function renderEvaluation() {
  const reports=current.evaluationReports||[];
  if(!reports.length)return '<div class="c1-card"><h3>尚未生成评价报告</h3><p>流程进入独立评价阶段后，规则引擎会基于当前候选生成四维评价报告，并由人工逐份完成二次核查签署。</p></div>';
  const evidenceInput=`<div class="c1-card" style="margin-bottom:10px"><label style="display:flex;flex-direction:column;gap:4px"><b>二次核查证据（复核人取自上方身份栏“技术负责人”，留空则使用操作人）</b><input id="second-check-evidence" placeholder="写明复核了哪些前提、证据与边界" autocomplete="off" style="font:inherit;padding:6px"></label></div>`;
  return `${evidenceInput}<div class="c1-grid">${reports.map(report=>{
    const check=report.secondCheckRecord;
    const status=check?`${esc(check.reviewer)} · ${esc(check.conclusion)}${check.evidence?` · ${esc(check.evidence)}`:''}`:'未签署';
    const actions=check?.conclusion==='通过'?'':`<div style="display:flex;gap:6px;margin-top:8px"><button class="c1-btn secondary" data-action="second-check" data-report="${esc(report.id)}" data-conclusion="通过">复核通过</button><button class="c1-btn secondary" data-action="second-check" data-report="${esc(report.id)}" data-conclusion="退回">退回</button></div>`;
    return `<section class="c1-card"><div class="c1-kicker">${esc(report.dimension)}</div><h3>${esc(report.agent)} · ${esc(report.verdict)}</h3><p><b>证据：</b>${esc(report.evidence)}</p><p><b>独立性：</b>${esc(report.independence)}</p><p><b>不确定性：</b>${esc(report.uncertainty||'无')}</p><p><b>二次核查：</b>${status}</p>${actions}</section>`;
  }).join('')}</div>`;
}
function renderApproval() {
  const a=current.approvals, loops=current.loops||[], anomalies=current.anomalies||[];
  return `<div class="c1-grid"><section class="c1-card"><div class="c1-kicker">PROPOSAL APPROVAL</div><h3>${esc(a.proposal.result)}</h3><p><b>审批人：</b>${esc(a.proposal.approver||'未指定')}</p><p><b>条件：</b>${esc((a.proposal.conditions||[]).join('；')||'无')}</p><p><b>时间：</b>${esc(a.proposal.at||'-')}</p></section><section class="c1-card"><div class="c1-kicker">BASELINE CONFIRMATION</div><h3>${esc(a.baseline.status)}</h3><p><b>基线版本：</b>${esc(current.baseline)}</p><p><b>确认人：</b>${esc(a.baseline.approver||'未指定')}</p><p><b>变更规则：</b>${esc(current.changeRule)}</p></section><section class="c1-card"><div class="c1-kicker">LOOPS & ANOMALIES</div><h3>${loops.length} 条回路 · ${anomalies.length} 条异常</h3><div class="c1-list">${loops.map(loop=>`<div class="c1-list-row"><div><strong>${esc(loop.loop)} ${esc(loop.name)}</strong><small>${esc(loop.reason)}</small></div><span class="c1-badge warn">${esc(loop.back)}</span></div>`).join('')||'<p>暂无回路记录</p>'}</div></section></div>`;
}
function renderRequirements() {
  return `<section class="c1-card"><table class="c1-table"><thead><tr><th>编号</th><th>需求</th><th>角色</th><th>规则</th><th>接口</th><th>验收</th><th>状态</th></tr></thead><tbody>${current.requirements.map(req=>`<tr><td>${esc(req.id)}</td><td>${esc(req.title)}</td><td>${esc(req.role)}</td><td>${esc(req.rule)}</td><td>${esc(req.api)}</td><td>${esc((req.acceptance||[]).join(', '))}</td><td>${esc(req.status)}</td></tr>`).join('')}</tbody></table></section>`;
}
function renderEvents() {
  return `<section class="c1-card"><div class="c1-action-head"><strong>观测事件</strong><a class="c1-btn secondary" href="/api/classroom1/cases/${current.id}/evidence?format=json" target="_blank">导出 JSON</a></div><div>${(current.events||[]).slice().reverse().slice(0,120).map(event=>`<div class="c1-event"><time>${esc(event.at||event.timestamp||'')}</time><b>${esc(event.action||event.type)}</b><span>${esc(event.actor||'system')}</span><small>${esc(JSON.stringify(event.detail||{}))}</small></div>`).join('')}</div></section>`;
}
function renderView() {
  if(tab==='overview') return renderOverview();
  if(tab==='discussion') return renderDiscussion();
  if(tab==='evaluation') return renderEvaluation();
  if(tab==='approval') return renderApproval();
  if(tab==='requirements') return renderRequirements();
  if(tab==='events') return renderEvents();
  return renderOverview();
}
function render() {
  if(!current) { $('#app').innerHTML='<div class="c1-empty">尚未选择案例</div>'; return; }
  $('#header-title').textContent=current.title;
  renderCaseList();
  const confirmed=current.approvals?.baseline?.status==='Confirmed';
  const specLink=$('#download-spec');
  if(confirmed){specLink.href=`/api/classroom1/cases/${current.id}/design-spec`;specLink.removeAttribute('aria-disabled');specLink.title='下载已确认的设计规格';}
  else{specLink.removeAttribute('href');specLink.setAttribute('aria-disabled','true');specLink.title='需求基线确认后才能导出正式设计规格';}
  $('#download-evidence').href=`/api/classroom1/cases/${current.id}/evidence?format=md`;
  $('#handoff-plan').disabled=!confirmed;
  $('#handoff-plan').title=confirmed?'导入已确认的需求规格':'请先完成需求基线确认';
  onState({id:current.id,title:current.title,baseline:current.baseline,confirmed});
  $('#app').innerHTML=`<div class="c1-title-row"><div><div class="c1-kicker">HUMAN–AI MULTI-AGENT ALIGNMENT LOOP</div><h1>${esc(current.title)}</h1><p>${esc(current.summary.typeLabel)} · ${esc(current.idea.deliverable)} · ${esc(current.summary.stageInfo?.question||'')}</p></div><div>${badge(current.approvals?.baseline?.status==='Confirmed','基线已冻结','基线未冻结')}</div></div>${renderStageNav()}${renderMetrics()}${renderActions()}${renderTabs()}<section class="c1-view">${renderView()}</section>`;
}
async function executeAction(action,payload={}) {
  if(busy||!current) return;
  const discussionAction=action==='agent-discussion'||action==='moderator-continue';
  if(discussionAction){
    const id=current.id,token=++generation;
    busy=true;tab='discussion';discussionError='';render();
    try{
      const status=await requestJson('/api/classroom1/cases/'+id+'/agent-discussion',{method:'POST',body:'{"background":true}',signal:AbortSignal.timeout(10000)});
      if(token!==generation)return;
      live=status;render();follow(id,token);
    }catch(error){
      if(token!==generation)return;
      busy=false;discussionError=error.message;render();
      const status=await requestJson('/api/classroom1/cases/'+id+'/discussion-status',{signal:AbortSignal.timeout(6000)}).catch(()=>null);
      if(token===generation&&['running','cancelling'].includes(status?.state)){busy=true;live=status;discussionError='';render();follow(id,token);}
    }
    return;
  }
  busy=true;
  try {
    const url=`/api/classroom1/cases/${current.id}/${action}`;
    const result=await requestJson(url,{method:'POST',body:JSON.stringify(payload)});
    if(result.state) current=result.state;
    if(discussionAction){ tab='discussion'; discussionRunIndex=0; discussionRoundIndex=Math.max(0,(current.agentRun?.rounds||[]).length-1); }
    await refreshCases();
    render();
    showToast(result.message|| (action==='auto'?'作业 1 已完成':discussionAction?'Agent 讨论完成':'操作成功'), result.ok===false?'error':'ok');
  } catch(error) { if(discussionAction)discussionError=error.message; showToast(error.message,'error'); }
  finally { busy=false; if(discussionAction)render(); }
}
const IDEA_PRESETS={
  [DEFAULT_SAMPLE_ID]:PERSONAL_NOTES_IDEA,
  [CALCULATOR_SAMPLE_ID]:CALCULATOR_IDEA,
  [NOTEPAD_SAMPLE_ID]:NOTEPAD_IDEA,
  campus:{title:'校园实验室预约',type:'standard',problem:'学生查不到实验室可用时段，线下登记常发生时间冲突，管理员无法统计占用。',users:'学生、实验室管理员',value:'减少预约冲突与排队，管理员可审批并统计使用情况。',constraints:'复用校园身份；首版不接支付与门禁硬件；Node.js 24 + SQLite + 原生前端。',deliverable:'web'},
  cli:{title:'CSV 去重命令行工具',type:'fast',problem:'同学手动合并实验数据 CSV 时重复行难以发现，也没有可复现的提交流程。',users:'课程助教、需要清洗数据的学生',value:'一条命令输出去重结果与统计，便于复现与审查。',constraints:'本地 CLI，无服务端；只处理 UTF-8 CSV；给出明确退出码。',deliverable:'cli'},
  custom:{title:'',type:'standard',problem:'',users:'',value:'',constraints:'',deliverable:'web'}
};
function applyIdeaPreset(name){
  const preset=IDEA_PRESETS[name]||IDEA_PRESETS[DEFAULT_SAMPLE_ID];
  $('#idea-title').value=preset.title; $('#idea-type').value=preset.type; $('#idea-problem').value=preset.problem;
  $('#idea-users').value=preset.users; $('#idea-value').value=preset.value; $('#idea-constraints').value=preset.constraints;
  $('#idea-deliverable').value=preset.deliverable;
}
$('#new-case').addEventListener('click',()=>{applyIdeaPreset($('#idea-sample').value);$('#new-case-dialog').showModal();});
$('#case-list').addEventListener('change',async event=>{try{await loadCase(event.target.value);}catch(error){showToast(error.message,'error');renderCaseList();}});
$('#idea-sample').addEventListener('change',event=>applyIdeaPreset(event.target.value));
$('#close-case-dialog').addEventListener('click',()=>$('#new-case-dialog').close());
$('#cancel-case').addEventListener('click',()=>$('#new-case-dialog').close());
$('#create-case').addEventListener('click',async()=>{
  try{
    const payload={
      sample:$('#idea-sample').value,title:$('#idea-title').value.trim(),type:$('#idea-type').value,
      problem:$('#idea-problem').value.trim(),users:$('#idea-users').value.trim(),value:$('#idea-value').value.trim(),
      constraints:$('#idea-constraints').value.trim(),owner:$('#idea-owner').value.trim(),deliverable:$('#idea-deliverable').value,
    };
    const created=await requestJson('/api/classroom1/cases',{method:'POST',body:JSON.stringify(payload)});
    $('#new-case-dialog').close();
    await loadCases(created.id);
    showToast('已根据输入生成在线需求案例','ok');
  }catch(error){showToast(error.message,'error');}
});
$('#auto-demo').addEventListener('click',()=>{
  const tech=actorValue('tech'),po=actorValue('po');
  if(!tech||!po){showToast('一键预演也必须先在身份栏填写技术负责人和产品负责人姓名','error');return;}
  executeAction('auto',{approver:actorValue('po'),tech,po,qa:actorValue('qa'),user:actorValue('user'),secondCheckEvidence:'一键预演：使用页面上填写的具名角色进行演示签署'});
});
const modelSettings=mountModelSettings($("#model-dialog"));
function openModelConfig(){return modelSettings.open();}
$("#model-config").addEventListener('click',openModelConfig);
$('#handoff-plan').addEventListener('click',async()=>{
  if(busy||!current||current.approvals?.baseline?.status!=='Confirmed')return;
  busy=true;$('#handoff-plan').disabled=true;
  try{await onHandoff({caseId:current.id,title:current.title,baseline:current.baseline});}
  catch(error){showToast(error.message,'error');}
  finally{busy=false;$('#handoff-plan').disabled=current.approvals?.baseline?.status!=='Confirmed';}
});
root.addEventListener('click',event=>{
  root.querySelectorAll('.c1-more[open]').forEach(menu=>{if(!menu.contains(event.target)||event.target.closest('.c1-menu a,.c1-menu button'))menu.open=false;});
  const roundButton=event.target.closest('[data-discussion-round]'); if(roundButton){discussionRoundIndex=Number(roundButton.dataset.discussionRound);render();return;}
  if(event.target.closest('[data-discussion-export]')){exportDiscussion();return;}
  if(event.target.closest('[data-discussion-prd]')){const v=getDiscussionView(current,{runIndex:discussionRunIndex,roundIndex:discussionRoundIndex});if(!v.prd)return;const url=URL.createObjectURL(new Blob([v.prd],{type:'text/markdown;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download='PRD.md';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;}
  const caseButton=event.target.closest('[data-case]'); if(caseButton){loadCase(caseButton.dataset.case);return;}
  const tabButton=event.target.closest('[data-tab]'); if(tabButton){tab=tabButton.dataset.tab;render();return;}
  const actionButton=event.target.closest('[data-action]'); if(actionButton){
    const action=actionButton.dataset.action;
    if(action==='discussion-cancel'){
      actionButton.disabled=true;
      requestJson('/api/classroom1/cases/'+current.id+'/discussion-cancel',{method:'POST',body:'{}',signal:AbortSignal.timeout(6000)}).catch(error=>{actionButton.disabled=false;showToast(error.message,'error');});
      return;
    }
    if(action==='discussion-ruling'){const decider=actorValue('operator');if(!decider){showToast('请先填写操作人姓名','error');return;}const decision=$('#dv-ruling-decision').value,conclusion=$('#dv-ruling-conclusion').value.trim(),basis=$('#dv-ruling-basis').value.trim();executeAction(action,{decision,conclusion,basis,decider});}
    else if(action==='approve'){
      const approver=actorValue('po');if(!approver){showToast('请先在身份栏填写产品负责人 / 方案审批人姓名','error');return;}
      const conditions=String($('#approval-conditions')?.value||'').split(/[;；\n]/).map(x=>x.trim()).filter(Boolean);
      executeAction('approve',{result:$('#approval-result').value,approver,conditions});
    }
    else if(action==='loop'){const actor=actorValue('operator');if(!actor){showToast('请先填写操作人姓名','error');return;}executeAction('loop',{loopId:'B',reason:'评价发现风险不可接受，需要回到讨论纠偏',actor});}
    else if(action==='loop-satisfy'){
      const pending=current.pendingLoops?.[0],approver=actorValue('operator');
      if(!pending)return; if(!approver){showToast('请先填写操作人姓名','error');return;}
      const evidence=pending.loopId==='C'?'已修订 PRD 并复核可测性':pending.loopId==='B'?'已基于当前候选重新评价并完成二次核查签署':'已重新整合并完成技术/PO 共识校对';
      executeAction('loop-satisfy',{loopId:pending.loopId,evidence,approver});
    }
    else if(action==='confirm'){
      const po=actorValue('po'),tech=actorValue('tech'),qa=actorValue('qa'),user=actorValue('user');
      if(!po||!tech||!qa||!user){showToast('四角色确认需分别填写 PO、技术负责人、测试负责人、用户代表姓名','error');return;}
      executeAction('confirm',{approver:po,po,tech,qa,user});
    }
    else if(action==='review'){
      const tech=actorValue('tech'),po=actorValue('po');
      if(!tech||!po||tech===po){showToast('共识校对需分别填写技术负责人和产品负责人姓名（不能同一人）','error');return;}
      executeAction('review',{tech,po,note:'在线共识校对完成'});
    }
    else if(action==='domain-review'){
      const reviewer=actorValue('tech')||actorValue('operator');if(!reviewer){showToast('请先填写技术负责人或操作人姓名','error');return;}
      const evidence=window.prompt('请输入领域评审通过的具体证据（必填）');if(!evidence?.trim())return;
      executeAction(action,{reviewer,conclusion:'通过',evidence:evidence.trim()});
    }
    else if(action==='budget-approve'){
      const approver=actorValue('po')||actorValue('operator');if(!approver){showToast('请先填写产品负责人或操作人姓名','error');return;}
      const evidence=window.prompt('请输入预算与资源授权的具体依据（必填）');if(!evidence?.trim())return;
      executeAction(action,{approver,evidence:evidence.trim()});
    }
    else if(action==='second-check'){
      const reportId=actionButton.dataset.report,conclusion=actionButton.dataset.conclusion;
      const reviewer=actorValue('tech')||actorValue('operator');const evidence=String($('#second-check-evidence')?.value||'').trim();
      if(!reviewer){showToast('请先填写技术负责人或操作人姓名','error');return;}
      if(!evidence){showToast('二次核查必须填写复核证据','error');return;}
      executeAction('second-check',{reportId,reviewer,conclusion,evidence});
    }
    else if(action==='release-condition'){
      const condition=(current.approvals?.proposal?.conditions||[])[Number(actionButton.dataset.conditionIndex)];
      const approver=actorValue('po')||actorValue('operator');
      if(!condition){showToast('附加条件不存在','error');return;}
      if(!approver){showToast('请先填写产品负责人或操作人姓名','error');return;}
      const evidence=window.prompt('请输入该附加条件的放行验证证据（必填）');if(!evidence?.trim())return;
      executeAction(action,{condition,approver,evidence:evidence.trim()});
    }
    else executeAction(action,{});
    return;
  }
});
root.addEventListener('input',event=>{
  if(event.target.matches('[data-actor-field]')){actors[event.target.dataset.actorField]=event.target.value;saveActors();}
});
root.addEventListener('change',event=>{
  if(event.target.matches('[data-discussion-run]')){
    discussionRunIndex=Number(event.target.value);
    const selected=getDiscussionView(current,{runIndex:discussionRunIndex});
    discussionRoundIndex=Math.max(0,selected.rounds.length-1);
    render();
  }
});
if(openConfig) openModelConfig();
const ready=loadCases().catch(error=>{ $('#app').innerHTML=`<div class="c1-empty"><div><h3>在线服务不可用</h3><p>${esc(error.message)}</p><p>请通过 npm start 打开本机服务。</p></div></div>`; });
return {ready,openModelConfig};
}

// Preserve old bookmarks without maintaining a second independent interface.
if(document.querySelector('body > .c1-sidebar')){
  const params=new URLSearchParams(location.search);
  params.set('section','requirements');
  location.replace('/?'+params.toString());
}
