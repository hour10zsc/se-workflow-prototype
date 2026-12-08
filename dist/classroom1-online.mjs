const $ = selector => document.querySelector(selector);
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
const AGENT_CONFIG_IDS=['BIZ','ARCH','DEV','UX','QA','MOD'];
const AGENT_CONFIG_LABELS={BIZ:'Product',ARCH:'Architecture',DEV:'Development',UX:'UX',QA:'Quality',MOD:'Moderator'};
function fillAgentConfig(config={}) {
  $('#agent-max-rounds').value=String(config.maxRounds||3);
  for(const id of AGENT_CONFIG_IDS){
    const item=config.agents?.[id]||{};
    const enabled=$(`#agent-enabled-${id}`);
    if(enabled) enabled.checked=item.enabled!==false;
    $(`#agent-model-${id}`).value=item.model||'';
  }
}
function readAgentConfig() {
  const agents={};
  for(const id of AGENT_CONFIG_IDS){
    const enabled=$(`#agent-enabled-${id}`);
    agents[id]={enabled:id==='MOD'?true:enabled?enabled.checked:true,model:$(`#agent-model-${id}`).value.trim()};
  }
  return {maxRounds:Number($('#agent-max-rounds').value)||3,agents};
}const allowedInitialTabs=new Set(['overview','gates','discussion','evaluation','approval','requirements','events']);
const requestedTab=new URLSearchParams(location.search).get('tab');
let cases=[], current=null, tab=allowedInitialTabs.has(requestedTab)?requestedTab:'overview', toastTimer=null, busy=false, discussionRoundIndex=0, modelStatusCache=null;

async function requestJson(url, options={}) {
  const response = await fetch(url, { headers:{'Content-Type':'application/json',...(options.headers||{})}, ...options });
  const text = await response.text();
  let data; try { data=text?JSON.parse(text):{}; } catch { data={error:text}; }
  if(!response.ok) throw new Error(data.error||response.statusText);
  return data;
}
function paintModelStatus(status) {
  modelStatusCache=status;
  const el=$('#model-config-status');
  if(!el) return;
  if(status?.configured) {
    const agents=status.agentConfig?.agents||{};
    const enabled=AGENT_CONFIG_IDS.filter(id=>id!=='MOD'&&agents[id]?.enabled!==false).length+1;
    el.className='wide c1-model-status configured';
    el.innerHTML=`<b>已配置</b><span>${esc(status.provider||'deepseek')} · ${esc(status.model||'deepseek-chat')} · ${enabled} 个 Agent · 最多 ${status.agentConfig?.maxRounds||3} 轮 · ${esc(status.keyHint||'Key 已保存')}</span>`;
  } else {
    el.className='wide c1-model-status missing';
    el.innerHTML='<b>未配置 API Key</b><span>规则演示仍可使用；运行真实 Agent 讨论前请填写 DeepSeek API Key。</span>';
  }
}
async function loadModelStatus() {
  try { paintModelStatus(await requestJson('/api/model/status')); }
  catch (error) { if($('#model-config-status')) $('#model-config-status').textContent='无法读取模型配置：'+error.message; }
}
async function saveModelConfig(show=true) {
  const apiKey=$('#model-api-key').value.trim();
  const agentConfig=readAgentConfig();
  if(AGENT_CONFIG_IDS.filter(id=>id!=='MOD'&&agentConfig.agents[id].enabled).length<2) throw new Error('至少启用 2 个专家 Agent');
  const payload={provider:'deepseek',baseUrl:$('#model-base-url').value.trim(),model:$('#model-name').value.trim(),agentConfig};
  if(apiKey) payload.apiKey=apiKey;
  const status=await requestJson('/api/model/config',{method:'POST',body:JSON.stringify(payload)});
  paintModelStatus(status);
  fillAgentConfig(status.agentConfig||agentConfig);
  $('#model-api-key').value='';
  if(show) showToast('多 Agent 配置已保存','ok');
  return status;
}
function showToast(message,type='') {
  const el=$('#toast'); el.textContent=message; el.className='c1-toast '+type; el.hidden=false;
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>{el.hidden=true;},4200);
}
function stageIndex(id){ return Math.max(0,STAGES.findIndex(stage=>stage.id===id)); }
function badge(ok,labelOk='通过',labelNo='待完成'){ return `<span class="c1-badge ${ok?'ok':'warn'}">${ok?labelOk:labelNo}</span>`; }

async function loadCases(selectId) {
  cases = await requestJson('/api/classroom1/cases?limit=100');
  if(!cases.length) {
    const created = await requestJson('/api/classroom1/cases',{method:'POST',body:JSON.stringify({sample:'campus',title:'在线校园实验室预约需求案例'})});
    cases=[created.summary];
    selectId=created.id;
  }
  const saved = selectId || localStorage.getItem('c1-online-selected') || cases[0].id;
  const target = cases.some(item=>item.id===saved) ? saved : cases[0].id;
  await loadCase(target);
}
async function loadCase(id) {
  current = await requestJson(`/api/classroom1/cases/${id}`);
  localStorage.setItem('c1-online-selected',id);
  render();
}
async function refreshCases() {
  cases = await requestJson('/api/classroom1/cases?limit=100');
  renderCaseList();
}
function renderCaseList() {
  $('#case-list').innerHTML = cases.map(item=>`<button class="c1-case-item ${item.id===current?.id?'selected':''}" data-case="${esc(item.id)}"><strong>${esc(item.title)}</strong><small>${esc(item.stageInfo?.name||item.stage)} · ${item.gatePassed}/${item.gateTotal} 门</small></button>`).join('');
}
function renderStageNav() {
  const idx=stageIndex(current.stage);
  const baselineDone=current.approvals?.baseline?.status==='Confirmed';
  return `<nav class="c1-stage-nav">${STAGES.map((stage,i)=>{
    const done=baselineDone||i<idx; const cur=i===idx&&!baselineDone;
    return `<article class="c1-stage-card ${done?'done':''} ${cur?'current':''}"><span>${String(i+1).padStart(2,'0')}</span><b>${stage.name}</b><small>${stage.gate}</small><i>${done?'已完成':cur?'当前':'待进入'}</i></article>`;
  }).join('')}</nav>`;
}
function renderMetrics() {
  const s=current.summary;
  return `<section class="c1-metrics"><div class="c1-metric dark"><span>当前阶段</span><strong>${esc(s.stageInfo?.name||s.stage)}</strong></div><div class="c1-metric"><span>阶段门</span><strong>${s.gatePassed}/${s.gateTotal}</strong></div><div class="c1-metric"><span>需求 / 模块</span><strong>${s.requirements} / ${s.modules}</strong></div><div class="c1-metric"><span>观测事件</span><strong>${s.events}</strong></div><div class="c1-metric"><span>设计版本</span><strong>${esc(s.designVersion)}</strong></div></section>`;
}
function renderActions() {
  const stage=current.stage;
  const approvalButtons=stage==='approval'?`<select id="approval-result"><option>批准</option><option>退回修改</option><option>否决</option></select><button class="c1-btn primary" data-action="approve">提交方案审批</button>`:'';
  const reviewButton=stage==='integration'?`<button class="c1-btn primary" data-action="review">技术 / PO 共识校对</button>`:'';
  const confirmButton=stage==='confirmation'&&current.approvals?.baseline?.status!=='Confirmed'?`<button class="c1-btn primary" data-action="confirm">四角色确认需求基线</button>`:'';
  const pending=current.pendingLoops?.[0];
  const loopButton=pending?`<button class="c1-btn secondary" data-action="loop-satisfy">完成 ${esc(pending.loopId)} 回路</button>`:`<button class="c1-btn secondary" data-action="loop">触发评价纠偏回路 B</button>`;
  const canAdvance=!(stage==='confirmation'&&current.approvals?.baseline?.status==='Confirmed');
  const agentButton=`<button class="c1-btn secondary" data-action="agent-discussion">${current.agentRun?'重新运行多轮 Agent':'运行多轮 Agent 讨论'}</button>`;
  return `<section class="c1-action-panel"><div class="c1-action-head"><strong>当前可执行操作</strong><span>${current.agentRun?"多轮 Agent 已完成 · 状态持久化到 SQLite":"规则引擎在线运行 · 可配置多轮 Agent"}</span></div><div class="c1-actions">${agentButton}${reviewButton}${approvalButtons}${confirmButton}${canAdvance?'<button class="c1-btn secondary" data-action="advance">推进下一阶段</button>':''}${loopButton}<button class="c1-btn secondary" data-action="auto">一键完成</button></div></section>`;
}
function renderTabs() {
  const tabs=[['overview','概览'],['gates','阶段门'],['discussion','讨论'],['evaluation','评价'],['approval','审批'],['requirements','需求'],['events','事件']];
  return `<nav class="c1-tabs">${tabs.map(([id,label])=>`<button class="c1-tab ${tab===id?'selected':''}" data-tab="${id}">${label}</button>`).join('')}</nav>`;
}
function renderOverview() {
  const idea=current.idea, s=current.summary;
  return `<div class="c1-grid"><section class="c1-card"><div class="c1-kicker">IDEA BRIEF</div><h3>${esc(idea.title)}</h3><p><b>问题：</b>${esc(idea.problem)}</p><p><b>用户：</b>${esc(idea.users)}</p><p><b>价值：</b>${esc(idea.value)}</p><p><b>约束：</b>${esc(idea.constraints)}</p></section><section class="c1-card"><div class="c1-kicker">PROPOSAL</div><h3>${esc(current.proposal.version)} · ${esc(current.proposal.consensus?'已共识':'候选方案')}</h3><p>${esc(current.proposal.recommendation)}</p><p><b>估算：</b>${esc(current.proposal.estimate)}</p><p><b>风险：</b>${esc((current.proposal.risks||[]).join('、'))}</p></section><section class="c1-card"><div class="c1-kicker">APPROVAL</div><h3>${esc(current.approvals.proposal.result||'待审批')}</h3><p><b>审批人：</b>${esc(current.approvals.proposal.approver||'未指定')}</p><p><b>方案版本：</b>${esc(current.approvals.proposal.version||'-')}</p><p><b>基线：</b>${esc(current.approvals.baseline.status)} · ${esc(current.baseline)}</p></section><section class="c1-card dark"><div class="c1-kicker">QUALITY</div><h3>质量与追踪</h3><p>正向覆盖 ${s.traceCoverage.forwardPercent}% · 反向覆盖 ${s.traceCoverage.backwardPercent}%</p><div class="c1-list">${(s.quality||[]).slice(0,4).map(([k,v])=>`<div class="c1-list-row"><div><strong>${esc(k)}</strong></div><span>${esc(v)}</span></div>`).join('')}</div></section></div>`;
}
function renderGates() {
  return `<div class="c1-gates">${current.summary.gates.map(gate=>`<section class="c1-gate"><div class="c1-gate-head"><h4>${esc(gate.name)}</h4>${badge(gate.passed,`${gate.passedItems}/${gate.total}`,'未通过')}</div><ul>${gate.items.map(item=>`<li><span class="c1-check ${item.ok?'':'no'}">${item.ok?'✓':'○'}</span> ${esc(item.label)}<br><small>证据：${esc(item.evidence)}</small></li>`).join('')}</ul></section>`).join('')}</div>`;
}
const DISCUSSION_AGENTS=[
  {id:'MOD',name:'Moderator',role:'议题与轮次',x:380,y:52,layer:'coord'},
  {id:'BIZ',name:'Product',role:'业务价值',x:112,y:118,layer:'discuss'},
  {id:'ARCH',name:'Architecture',role:'架构约束',x:648,y:118,layer:'discuss'},
  {id:'DEV',name:'Development',role:'实现复杂度',x:112,y:302,layer:'discuss'},
  {id:'UX',name:'UX',role:'交互体验',x:648,y:302,layer:'discuss'},
  {id:'QA',name:'Quality',role:'异常与可测性',x:380,y:368,layer:'discuss'},
];
function agentHighlights(agent) {
  const add = [];
  for (const key of ['proposals','findings','recommendations','concerns','risks','acceptanceCriteria','acceptanceChanges','requirementsChanges','primaryFlows','implementationPlan','modules','openQuestions']) {
    if (Array.isArray(agent?.[key])) add.push(...agent[key]);
  }
  for (const key of ['roundSummary','architecture','estimate','dataModel']) if (agent?.[key]) add.push(agent[key]);
  return [...new Set(add.map(item=>String(item)).filter(Boolean))].slice(0,3);
}
function renderAgentRun() {
  const run=current.agentRun;
  if(!run) return `<section class="c1-agent-run-panel empty"><div><div class="c1-kicker">REAL MULTI-ROUND AGENT</div><h3>多轮 Agent 讨论尚未运行</h3><p>当前页面显示规则引擎记录。配置模型后，专家 Agent 会在每轮重新审视未决议题，Moderator 每轮判断继续、收敛或升级人工。</p></div><button class="c1-btn primary" data-action="agent-discussion">运行多轮 Agent 讨论</button></section>`;
  const roundCards=(run.rounds||[]).map((item,index)=>{
    const statusLabel={converged:'已收敛',continue:'进入下一轮',escalated:'升级人工'}[item.status]||item.status;
    const focus=(item.nextRoundFocus||[]).slice(0,2).map(text=>`<li>${esc(text)}</li>`).join('');
    return `<article class="c1-agent-round-card ${item.status||''}"><div class="c1-agent-round-head"><span>R${String(item.round||index+1).padStart(2,'0')}</span><div><b>第 ${item.round||index+1} 轮</b><small>${esc(item.reason||'')}</small></div><em>${esc(statusLabel)}</em></div>${focus?`<ul>${focus}</ul>`:'<p>本轮没有新增下一轮焦点。</p>'}<small>${esc((item.remainingIssues||[]).length)} 个剩余议题</small></article>`;
  }).join('');
  const cards=(run.agents||[]).map(agent=>{
    const points=agentHighlights(agent).map(item=>`<li>${esc(item)}</li>`).join('')||'<li>已提交角色意见</li>';
    return `<article class="c1-agent-output-card"><div class="c1-agent-output-head"><span>${esc(agent.id)}</span><div><b>${esc(agent.name)}</b><small>最终轮 · ${esc(agent.model||'默认模型')}</small></div></div><ul>${points}</ul></article>`;
  }).join('');
  const synthesis=run.synthesis||{},proposal=synthesis.proposal||{},convergence=synthesis.convergence||{};
  const stopLabel={converged:'已收敛',escalated:'已升级人工', 'max-rounds':'达到轮次上限'}[run.stopReason]||'已结束';
  return `<section class="c1-agent-run-panel"><div class="c1-agent-run-head"><div><div class="c1-kicker">MULTI-ROUND AGENT TRACE</div><h3>真实多轮 Agent 讨论记录</h3><p>${esc(run.provider||'deepseek')} · ${esc(run.model||'deepseek-chat')} · ${esc(run.agentCount||6)} 个角色 · ${esc(run.roundCount||run.rounds?.length||1)} / ${esc(run.maxRounds||3)} 轮 · ${stopLabel}</p></div><button class="c1-btn secondary" data-action="agent-discussion">重新运行多轮讨论</button></div><div class="c1-agent-round-grid">${roundCards}</div><div class="c1-agent-output-grid">${cards}</div><article class="c1-moderation-card"><div class="c1-kicker">MODERATOR SYNTHESIS</div><h3>最终轮综合结论</h3><p>${esc(proposal.summary||proposal.recommendation||'已形成候选方案')}</p><div class="c1-moderation-grid"><div><span>收敛状态</span><b>${esc(convergence.status||run.stopReason||'待人工复核')}</b></div><div><span>需求 / 模块</span><b>${current.requirements.length} / ${current.modules.length}</b></div><div><span>下一轮/人工焦点</span><b>${esc((convergence.nextRoundFocus||[]).join('；')||(proposal.outOfScope||[]).join('；')||'无')}</b></div></div></article></section>`;
}const DISCUSSION_LOOP_DEFS=[
  {id:'A',name:'讨论收敛',trigger:'方案不足或依赖冲突',back:'讨论',path:'整合/评价 → 讨论 → 重新整合'},
  {id:'B',name:'评价纠偏',trigger:'价值、风险或可行性不达标',back:'讨论',path:'评价 → 讨论 → 重新评价'},
  {id:'C',name:'需求确认',trigger:'PRD 歧义或不可测',back:'需求',path:'需求 → 修订复核 / 方案级回讨论'},
];
function renderDiscussionLoop(rounds,round) {
  const maxRounds=current.summary.maxRounds||({fast:1,poc:2,standard:3,major:5}[current.type])||3;
  const g1=(current.summary.gates||[]).find(gate=>gate.id==='G1');
  const openIssues=(current.issues||[]).filter(issue=>!['Resolved','Closed'].includes(issue.status)).length;
  const phases=['方案提出','交叉质疑','协同优化','局部共识'];
  const phaseNodes=phases.map((phase,index)=>`<article class="c1-loop-phase ${index===phases.length-1?'final':''}"><span>${String(index+1).padStart(2,'0')}</span><b>${phase}</b><small>${index===0?'独立候选与假设':index===1?'证据、依赖与反对理由':index===2?'Moderator 合并取舍':g1?.passed?'G1 已通过':'等待门检'}</small></article>`).join('<i class="c1-loop-arrow">→</i>');
  const loopCards=DISCUSSION_LOOP_DEFS.map(def=>{
    const records=(current.loops||[]).filter(item=>item.loop===def.id);
    const pending=(current.pendingLoops||[]).find(item=>item.loopId===def.id&&!item.satisfied);
    const record=records.at(-1);
    const status=pending?'pending':record?'closed':'idle';
    const label=pending?'待闭环':record?'已闭环':'未触发';
    return `<article class="c1-feedback-loop ${status}"><div class="c1-feedback-loop-head"><span>${def.id}</span><div><b>${def.name}</b><small>${def.trigger}</small></div><em>${label}</em></div><p>${def.path}</p>${record?`<small class="c1-loop-reason">最近触发：${esc(record.reason||'')}</small>`:''}${pending?`<small class="c1-loop-reason">退出条件：${esc(pending.end||'待确认')}</small>`:''}</article>`;
  }).join('');
  const roundRail=Array.from({length:Math.max(maxRounds,rounds.length)},(_,index)=>{
    const item=rounds[index];
    if(!item) return `<div class="c1-loop-round pending"><span>${String(index+1).padStart(2,'0')}</span><b>待进入</b><small>未使用轮次</small></div>`;
    const rejected=(item.rejected||[]).length;
    return `<button class="c1-loop-round ${index===discussionRoundIndex?'selected':''} ${item.escalation?'escalated':''}" data-discussion-round="${index}"><span>${String(item.round).padStart(2,'0')}</span><b>Round ${item.round}</b><small>${item.phases.length} 阶段 · 未采纳 ${rejected}${item.escalation?' · 已升级':''}</small></button>`;
  }).join('');
  return `<section class="c1-loop-panel"><div class="c1-loop-head"><div><div class="c1-kicker">DISCUSSION CONVERGENCE LOOP</div><h3>讨论循环与收敛路径</h3><p>每轮完成四阶段；G1 通过后进入全局整合，未通过则带着议题进入下一轮，超过上限升级人工裁决。</p></div><div class="c1-loop-counters"><div><span>当前轮次</span><b>${round.round} / ${maxRounds}</b></div><div><span>开放议题</span><b>${openIssues}</b></div><div><span>G1 状态</span><b class="${g1?.passed?'pass':'wait'}">${g1?.passed?'通过':'待通过'}</b></div><div><span>待闭环回路</span><b>${(current.pendingLoops||[]).filter(item=>!item.satisfied).length}</b></div></div></div><div class="c1-loop-flow">${phaseNodes}<i class="c1-loop-arrow">→</i><div class="c1-loop-decision ${g1?.passed?'pass':''}"><span>G1</span><b>${g1?.passed?'可整合':'继续循环？'}</b><small>${g1?.passed?'进入全局整合':openIssues?'仍有开放议题':'检查门检证据'}</small></div><div class="c1-loop-branches"><div class="yes"><b>通过</b><span>全局整合 → GI</span></div><div class="no"><b>未通过</b><span>${round.round<maxRounds?'下一轮':'升级 PO / 专家'}</span></div></div></div><div class="c1-loop-round-rail">${roundRail}</div><div class="c1-feedback-loops">${loopCards}</div></section>`;
}
function renderDiscussion() {
  const rounds=current.discussionRounds||[];
  if(!rounds.length) return '<div class="c1-empty-view">暂无讨论记录</div>';
  discussionRoundIndex=Math.min(discussionRoundIndex,rounds.length-1);
  const round=rounds[discussionRoundIndex];
  const activeIds=new Set(round.phases.flatMap(phase=>phase.agents.split('/').map(id=>id.trim())));
  const agentNodes=DISCUSSION_AGENTS.map(agent=>`<article class="c1-agent-node c1-agent-${agent.layer} c1-agent-${agent.id.toLowerCase()} ${activeIds.has(agent.id)?'active':''}" style="left:${agent.x/7.6}%;top:${agent.y/4.2}%"><span class="c1-agent-avatar">${esc(agent.id)}</span><div><b>${esc(agent.name)}</b><small>${esc(agent.role)}</small></div>${activeIds.has(agent.id)?'<i class="c1-live-dot">参与</i>':''}</article>`).join('');
  const lines=DISCUSSION_AGENTS.map((agent,index)=>`<line class="c1-agent-line ${activeIds.has(agent.id)?'active':''}" x1="380" y1="210" x2="${agent.x}" y2="${agent.y}" style="animation-delay:-${index*.18}s" />`).join('');
  const phaseCards=round.phases.map((phase,index)=>`<article class="c1-phase-card ${index===round.phases.length-1?'last':''}"><div class="c1-phase-index">${String(index+1).padStart(2,'0')}</div><div><div class="c1-phase-agents">${phase.agents}</div><h4>${esc(phase.phase)}</h4><p>${esc(phase.claim)}</p><small>证据：${esc(phase.evidence)}</small><em>${esc(phase.result)}</em></div></article>`).join('');
  const roundTabs=rounds.map((item,index)=>`<button class="c1-round-tab ${index===discussionRoundIndex?'selected':''}" data-discussion-round="${index}"><b>ROUND ${item.round}</b><small>${item.phases.map(p=>p.phase).join(' · ')}</small></button>`).join('');
  const issues=(current.issues||[]).map(issue=>`<div class="c1-issue-row"><div><strong>${esc(issue.id)} ${esc(issue.title)}</strong><small>${esc(issue.owner)}${issue.blocker?' · 阻塞：'+esc(issue.blocker):''}</small></div><span class="c1-badge ${issue.status==='Resolved'?'ok':issue.status==='Discussing'?'warn':''}">${esc(issue.status)}</span></div>`).join('');
  const rejected=(round.rejected||[]).map(item=>`<div class="c1-rejected-item"><b>${esc(item.opinion)}</b><span>未采纳原因：${esc(item.reason)}</span></div>`).join('')||'<p class="c1-small-note">本轮没有未采纳意见。</p>';
  const escalation=round.escalation?`<div class="c1-escalation"><span>人工升级</span><b>${esc(round.escalation.to)}</b><p>${esc(round.escalation.issue)}</p><small>${esc(round.escalation.reason)}</small></div>`:'<div class="c1-escalation resolved"><span>本轮状态</span><b>未触发升级</b><p>讨论在当前轮次内完成局部收敛。</p></div>';
  const openIssues=(current.issues||[]).filter(issue=>issue.status!=='Resolved').length;
  const escalationCount=rounds.filter(item=>item.escalation).length;
  const discussionStatus=current.proposal.consensus?'共识已形成':'讨论进行中';
  const summaryBar=`<section class="c1-discussion-summary"><div class="c1-discussion-status ${current.proposal.consensus?'consensus':''}"><span>${current.proposal.consensus?'CONSENSUS':'DISCUSSION'}</span><b>${discussionStatus}</b><small>Round ${round.round} · ${round.phases.length} 个讨论阶段</small></div><div><span>参与 Agent</span><b>${activeIds.size}</b><small>讨论 / 编排角色</small></div><div><span>开放议题</span><b>${openIssues}</b><small>仍需处理</small></div><div><span>人工升级</span><b>${escalationCount}</b><small>已登记升级</small></div></section>`;
  return `${renderAgentRun()}${summaryBar}${renderDiscussionLoop(rounds,round)}<div class="c1-discussion-visual"><section class="c1-card c1-arena-card"><div class="c1-action-head"><div><div class="c1-kicker">MULTI-AGENT DISCUSSION ROOM</div><h3>多 Agent 协作讨论</h3></div><span>${activeIds.size} 个 Agent 参与 · Round ${round.round}</span></div><div class="c1-agent-arena"><svg class="c1-agent-lines" viewBox="0 0 760 420" preserveAspectRatio="none">${lines}</svg><div class="c1-topic-node ${current.proposal.consensus?'consensus':''}" style="left:50%;top:50%"><i class="c1-topic-orbit"></i><span>${current.proposal.consensus?'CONSENSUS':'DISCUSSION'}</span><b>${esc(current.idea.title)}</b><small>${current.proposal.consensus?'共识候选方案 '+esc(current.proposal.version):'当前议题：明确范围、依赖与风险'}</small></div>${agentNodes}</div></section><section class="c1-card c1-round-flow"><div class="c1-action-head"><div><div class="c1-kicker">DISCUSSION PROTOCOL</div><h3>四轮讨论进程</h3></div><span>Round ${round.round}</span></div><div class="c1-phase-list">${phaseCards}</div></section></div><div class="c1-round-tabs">${roundTabs}</div><div class="c1-discussion-bottom"><section class="c1-card"><div class="c1-kicker">ISSUE BOARD</div><h3>议题状态</h3><div class="c1-issue-list">${issues}</div></section><section class="c1-card"><div class="c1-kicker">DISSENT & ESCALATION</div><h3>未采纳与升级</h3>${rejected}${escalation}</section></div>`;
}
function renderEvaluation() {
  const reports=current.evaluationReports||[];
  return `<div class="c1-grid">${reports.map(report=>`<section class="c1-card"><div class="c1-kicker">${esc(report.dimension)}</div><h3>${esc(report.agent)} · ${esc(report.verdict)}</h3><p><b>证据：</b>${esc(report.evidence)}</p><p><b>独立性：</b>${esc(report.independence)}</p><p><b>不确定性：</b>${esc(report.uncertainty||'无')}</p></section>`).join('')}</div>`;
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
  if(tab==='gates') return renderGates();
  if(tab==='discussion') return renderDiscussion();
  if(tab==='evaluation') return renderEvaluation();
  if(tab==='approval') return renderApproval();
  if(tab==='requirements') return renderRequirements();
  if(tab==='events') return renderEvents();
  return renderOverview();
}
function render() {
  if(!current) { $('#app').innerHTML='<div class="c1-empty">尚未选择案例</div>'; return; }
  document.title='序流 · '+current.title;
  $('#header-title').textContent=current.title;
  renderCaseList();
  $('#download-spec').href=`/api/classroom1/cases/${current.id}/design-spec`;
  $('#download-evidence').href=`/api/classroom1/cases/${current.id}/evidence?format=md`;
  $('#app').innerHTML=`<div class="c1-title-row"><div><div class="c1-kicker">HUMAN–AI MULTI-AGENT ALIGNMENT LOOP</div><h1>${esc(current.title)}</h1><p>${esc(current.summary.typeLabel)} · ${esc(current.idea.deliverable)} · ${esc(current.summary.stageInfo?.question||'')}</p></div><div>${badge(current.approvals?.baseline?.status==='Confirmed','基线已冻结','基线未冻结')}</div></div>${renderStageNav()}${renderMetrics()}${renderActions()}${renderTabs()}<section class="c1-view">${renderView()}</section>`;
}
async function executeAction(action,payload={}) {
  if(busy||!current) return;
  busy=true;
  try {
    if(action==='agent-discussion'){
      tab='discussion';
      showToast('正在执行多 Agent 循环：每轮由专家复审、Moderator 汇总，可能需要 1–3 分钟…');
      render();
    }
    const url=`/api/classroom1/cases/${current.id}/${action}`;
    const result=await requestJson(url,{method:'POST',body:JSON.stringify(payload)});
    if(result.state) current=result.state;
    if(action==='agent-discussion'){ tab='discussion'; discussionRoundIndex=Math.max(0,(current.discussionRounds||[]).length-1); }
    await refreshCases();
    render();
    showToast(result.message|| (action==='auto'?'作业 1 已完成':action==='agent-discussion'?'Agent 讨论完成':'操作成功'), result.ok===false?'error':'ok');
  } catch(error) { showToast(error.message,'error'); }
  finally { busy=false; }
}
const IDEA_PRESETS={
  campus:{title:'校园实验室预约',type:'standard',problem:'学生查不到实验室可用时段，线下登记常发生时间冲突，管理员无法统计占用。',users:'学生、实验室管理员',value:'减少预约冲突与排队，管理员可审批并统计使用情况。',constraints:'复用校园身份；首版不接支付与门禁硬件；Node.js 24 + SQLite + 原生前端。',deliverable:'web'},
  cli:{title:'CSV 去重命令行工具',type:'fast',problem:'同学手动合并实验数据 CSV 时重复行难以发现，也没有可复现的提交流程。',users:'课程助教、需要清洗数据的学生',value:'一条命令输出去重结果与统计，便于复现与审查。',constraints:'本地 CLI，无服务端；只处理 UTF-8 CSV；给出明确退出码。',deliverable:'cli'},
  custom:{title:'',type:'standard',problem:'',users:'',value:'',constraints:'',deliverable:'web'}
};
function applyIdeaPreset(name){
  const preset=IDEA_PRESETS[name]||IDEA_PRESETS.campus;
  $('#idea-title').value=preset.title; $('#idea-type').value=preset.type; $('#idea-problem').value=preset.problem;
  $('#idea-users').value=preset.users; $('#idea-value').value=preset.value; $('#idea-constraints').value=preset.constraints;
  $('#idea-deliverable').value=preset.deliverable;
}
$('#new-case').addEventListener('click',()=>{applyIdeaPreset($('#idea-sample').value);$('#new-case-dialog').showModal();});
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
$('#auto-demo').addEventListener('click',()=>executeAction('auto',{approver:'在线演示审批人',tech:'在线技术负责人',po:'在线产品负责人',qa:'在线测试负责人',user:'在线用户代表'}));
$('#model-config').addEventListener('click',async()=>{
  await loadModelStatus();
  if(modelStatusCache){ $('#model-base-url').value=modelStatusCache.baseUrl||'https://api.deepseek.com'; $('#model-name').value=modelStatusCache.model||'deepseek-chat'; }
  fillAgentConfig(modelStatusCache?.agentConfig||{});
  $('#model-dialog').showModal();
});
$('#close-model-dialog').addEventListener('click',()=>$('#model-dialog').close());
$('#save-model-config').addEventListener('click',async()=>{try{await saveModelConfig(true);}catch(error){showToast(error.message,'error');}});
$('#test-model-config').addEventListener('click',async()=>{
  try{
    await saveModelConfig(false);
    showToast('正在测试默认模型连接…');
    const result=await requestJson('/api/model/test',{method:'POST',body:'{}'});
    paintModelStatus(result.status);
    showToast('模型连接成功：'+result.reply,'ok');
  }catch(error){showToast('连接失败：'+error.message,'error');}
});
document.addEventListener('click',event=>{
  const roundButton=event.target.closest('[data-discussion-round]'); if(roundButton){discussionRoundIndex=Number(roundButton.dataset.discussionRound);render();return;}
  const caseButton=event.target.closest('[data-case]'); if(caseButton){loadCase(caseButton.dataset.case);return;}
  const tabButton=event.target.closest('[data-tab]'); if(tabButton){tab=tabButton.dataset.tab;render();return;}
  const actionButton=event.target.closest('[data-action]'); if(actionButton){
    const action=actionButton.dataset.action;
    if(action==='approve') executeAction('approve',{result:$('#approval-result').value,approver:'在线审批人'});
    else if(action==='loop') executeAction('loop',{loopId:'B',reason:'评价发现风险不可接受，需要回到讨论纠偏',actor:'在线演示操作员'});
    else if(action==='loop-satisfy'){const pending=current.pendingLoops?.[0];if(pending) executeAction('loop-satisfy',{loopId:pending.loopId,evidence:'已补充测试与风险处理证据',approver:'在线操作员'});}
    else if(action==='confirm') executeAction('confirm',{approver:'PO',po:'PO',tech:'技术负责人',qa:'测试负责人',user:'用户代表'});
    else if(action==='review') executeAction('review',{tech:'技术负责人',po:'产品负责人',note:'在线共识校对完成'});
    else executeAction(action,{});
    return;
  }
});
const openConfigOnLoad=new URLSearchParams(location.search).get('config')==='1';
if(openConfigOnLoad) $('#model-config').click(); else loadModelStatus();
loadCases().catch(error=>{ $('#app').innerHTML=`<div class="c1-empty"><div><h3>在线服务不可用</h3><p>${esc(error.message)}</p><p>请通过 npm start 打开本机服务。</p></div></div>`; });
