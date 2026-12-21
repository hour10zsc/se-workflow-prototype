// A shared view model for the on-screen discussion record and its downloadable minutes.
// Real model output and rule-generated examples are deliberately kept separate.
const arr=value=>Array.isArray(value)?value:[];
const text=value=>value==null?'':typeof value==='object'?JSON.stringify(value):String(value);
const esc=value=>text(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={BIZ:'产品负责人',ARCH:'技术负责人',DEV:'开发实现',UX:'用户体验',QA:'质量负责人',MOD:'Moderator 主持人',PO:'产品负责人'};
const voteLabels={agree:'同意',reserve:'保留',oppose:'反对',missing:'未有效投票'};
const stances={support:'支持',conditional:'有条件支持',oppose:'反对',escalate:'建议人工裁决'};
const issueStatus={Open:'开放',Discussing:'讨论中',Resolved:'已解决',Escalated:'已升级',Blocked:'受阻',Closed:'已关闭'};
const statusLabels={converged:'已形成候选共识',continue:'待下一轮',escalated:'需人工裁决',escalate:'需人工裁决','max-rounds':'需人工裁决'};
const fields=[['findings','分析与依据'],['proposals','建议方案'],['recommendations','建议'],['concerns','关注事项'],['risks','风险'],['objections','反对意见'],['openQuestions','待澄清问题'],['requirementsChanges','需求修订'],['acceptanceChanges','验收建议'],['acceptanceCriteria','验收条件'],['primaryFlows','主流程'],['implementationPlan','实现建议'],['modules','模块'],['resolvedIssueIds','已解决议题'],['remainingIssueIds','待处理议题'],['architecture','架构方案'],['estimate','估算'],['dataModel','数据设计']];
const items=value=>Array.isArray(value)?value.map(text).filter(Boolean):value==null||value===''?[]:[text(value)];
const clamp=(n,length)=>Math.max(0,Math.min(Number(n)||0,Math.max(0,length-1)));
const stamp=value=>{if(!value)return '';const d=new Date(value);return Number.isNaN(+d)?text(value):d.toLocaleString('zh-CN',{hour12:false});};
const unique=value=>[...new Set(items(value))];
const issueLine=i=>[i?.id,i?.title,issueStatus[i?.status]||i?.status,i?.blocker,i?.owner&&'责任：'+i.owner].filter(Boolean).join(' · ');
const questionLine=q=>typeof q==='object'?[q?.text,q?.owner&&'责任：'+q.owner].filter(Boolean).join(' · '):text(q);
const rejectedLine=q=>typeof q==='object'?[q?.opinion||q?.text,q?.reason&&'原因：'+q.reason].filter(Boolean).join(' — '):text(q);
function reqsFor(itemsList,acceptanceTexts=null){
  return arr(itemsList).map((r,i)=>({id:r.id||'R'+String(i+1).padStart(2,'0'),title:text(r.title),role:text(r.role),rule:text(r.rule),api:text(r.api),priority:text(r.priority),data:text(r.data),deps:items(r.deps),acceptance:arr(r.acceptance).map(a=>acceptanceTexts?.[a]?a+'：'+acceptanceTexts[a]:text(a))}));
}
function modsFor(itemsList){
  return arr(itemsList).map((m,i)=>({id:m.id||'M'+String(i+1).padStart(2,'0'),name:text(m.name),duty:text(m.duty),type:text(m.type),files:text(m.files),inputs:text(m.inputs),outputs:text(m.outputs),reqs:items(m.reqs||m.requirementIndexes),deps:items(m.deps)}));
}

export function getDiscussionView(state,{runIndex=0,roundIndex=0}={}){
  const runs=[state.agentRun,...arr(state.agentRunHistory).slice().reverse()].filter(Boolean);
  const selectedRun=clamp(runIndex,runs.length),run=runs[selectedRun],real=Boolean(run);
  const rounds=real?(arr(run.rounds).length?run.rounds:[{round:1,agents:arr(run.agents),synthesis:run.synthesis||run.moderator||{},status:run.stopReason||'completed',completedAt:run.completedAt}]) : arr(state.discussionRounds);
  const selectedRound=clamp(roundIndex,rounds.length),round=rounds[selectedRound]||{};
  const roundNumber=round.round||selectedRound+1;
  const s=real?(round.synthesis||round.moderator||{}):state.artifacts||{};
  const p=real?s.proposal||{}:state.proposal||{};
  const isFinal=selectedRound===rounds.length-1;
  const summary=real?text(p.summary||p.recommendation||s.convergence?.rationale):text(p.recommendation||s.recommendation||state.brief?.conclusion);
  const agents=real?arr(round.agents).map(a=>({id:text(a.id),name:labels[a.id]||text(a.name||a.id),model:[a.provider&&a.provider!=='default'?a.provider:'',a.model].filter(Boolean).join(' · '),stance:stances[a.stance]||text(a.stance),summary:text(a.roundSummary),groups:fields.map(([key,label])=>({label,values:items(a[key])})).filter(g=>g.values.length)})):[];
  const phases=real?[]:arr(round.phases).map(p=>({phase:text(p.phase),agents:text(p.agents),claim:text(p.claim),evidence:text(p.evidence),result:text(p.result)}));
  const requirements=real?reqsFor(s.requirements):reqsFor(state.requirements,state.acceptanceTexts||s.acceptanceTexts);
  const modules=real?modsFor(s.modules):modsFor(state.modules);
  const issues=real?arr(s.issues):arr(state.issues);
  const unresolved=issues.filter(i=>!['Resolved','Closed'].includes(i.status)).map(issueLine);
  const focus=real?unique(round.nextRoundFocus||s.convergence?.nextRoundFocus):round.escalation?[text(round.escalation.issue)]:[];
  const questions=arr(real?s.openQuestions:state.brief?.openQuestions).map(questionLine).filter(Boolean);
  const rejected=arr(real?s.rejected:round.rejected).map(rejectedLine).filter(Boolean);
  const protocol=Boolean(run?.protocol&&round.protocol);
  const ruling=isFinal?run?.ruling:null;
  const moderatorRuling=run?.moderatorRuling||null;
  const status=ruling?.decision==='accept'?'人工裁决通过':ruling?.decision==='revise'?'人工退回修订':real?(round.status==='escalated'&&moderatorRuling?'主持人已给出裁决建议（AI，非人工批准）':statusLabels[round.status]||statusLabels[s.convergence?.status]||'已记录'):'规则演示';
  return {title:state.title||state.idea?.title||'需求讨论',real,run,runs,selectedRun,rounds,selectedRound,roundNumber,isFinal,status,protocol,ruling,moderatorRuling,schemaWarnings:real?arr(round.schemaWarnings):[],critiques:arr(round.critiques),votes:arr(round.votes),voteRows:arr(round.voteRows),blocking:arr(round.blocking),revision:round.revision,prd:isFinal?run?.prd:null,canRule:Boolean(protocol&&selectedRun===0&&isFinal&&round.status==='escalated'&&!ruling),
    agents,phases,summary,rationale:text(real?s.convergence?.rationale:state.brief?.conclusion),
    reason:text(round.reason||round.escalation?.reason),completedAt:round.completedAt||((real&&isFinal)?run.completedAt:''),
    moderatorModel:real?[run.agentConfig?.agents?.MOD?.provider||run.provider,run.agentConfig?.agents?.MOD?.model||run.model].filter(Boolean).join(' · '):'',
    scope:real?items(p.scope):requirements.map(r=>r.title),
    outOfScope:real?items(p.outOfScope):items(s.openAssumptions),
    decisions:real?items(p.keyDecisions):items(s.conclusion),recommendation:text(p.recommendation||s.recommendation),
    facts:items(s.facts),assumptions:items(real?p.assumptions||s.assumptions:s.assumptions),estimate:text(p.estimate||s.estimate),
    risks:items(real?s.risks:p.risks||s.risks),issues:issues.map(issueLine),unresolved,questions,rejected,focus,requirements,modules,
    conditions:items(real?s.decision?.conditions:state.decision?.conditions),
    interfaces:text(s.interfaces),dataModel:text(s.dataModel),tech:text(s.tech),exceptions:text(s.exceptions),
    note:protocol?(run.prd&&isFinal?'已生成讨论 PRD，仍需后续需求确认。':round.status==='escalated'?(moderatorRuling?'尚未生成通过的 PRD；主持人仅给出了 AI 裁决建议，仍需重新讨论与后续人工审批。':'尚未生成通过的 PRD，请人工裁决。'):'候选草案，未通过投票前不可作为正式 PRD。'):real?'历史讨论：候选产出，仍需技术、PO 校对及人工审批。': '规则引擎预置的演示记录和候选草案，不是模型执行结果；各轮共享示例方案。',
  };
}
const list=values=>values.length?`<ul class="dv-list">${values.map(v=>`<li>${esc(v)}</li>`).join('')}</ul>`:'<p class="dv-muted">暂无记录</p>';
const section=(title,values)=>`<section class="dv-out-section"><h4>${esc(title)}</h4>${list(values)}</section>`;
const roleBadge=id=>`<span class="dv-avatar dv-role-${esc(id.toLowerCase().replace(/[^a-z0-9_-]/g,''))}">${esc(id||'—')}</span>`;
function flow(v){
 const roles=v.real?v.agents.map(a=>a.id):['BIZ','ARCH','QA'];
 const chips=roles.map(id=>'<span class="dv-flow-role">'+esc(id)+'</span>').join('');
 const end=v.status==='待下一轮'?'修订 → 下一轮':v.status==='需人工裁决'?'提交人工裁决':v.prd?'PRD 已生成':v.status==='人工退回修订'?'按裁决修订':'候选方案';
 if(v.real&&!v.protocol)return '<section class="dv-flow dv-legacy-flow" aria-label="历史讨论流程"><div class="dv-flow-node"><b>独立提案</b><div>'+chips+'</div></div><i>→</i><div class="dv-flow-node dv-flow-moderator"><b>主持人整合</b></div><i>→</i><div class="dv-flow-node dv-flow-result"><b>'+esc(end)+'</b><small>历史协议，无独立投票记录</small></div></section>';
 return '<section class="dv-flow dv-vote-flow" aria-label="讨论流程图"><div class="dv-flow-node"><b>独立提案</b><div>'+chips+'</div></div><i aria-hidden="true">→</i><div class="dv-flow-node"><b>交叉质疑</b><small>读取其他席意见</small></div><i aria-hidden="true">→</i><div class="dv-flow-node dv-flow-moderator"><b>主持人整合</b><small>冻结候选版本</small></div><i aria-hidden="true">→</i><div class="dv-flow-node"><b>独立投票</b><small>逐条需求核验</small></div><i aria-hidden="true">→</i><div class="dv-flow-node dv-flow-result"><b>'+esc(v.real?end:'共识 / 修订')+'</b><small>'+esc('最多 5 轮')+'</small></div></section>';
}
function expertRecord(a,index){
  const hasSummary=Boolean(a.summary);
  return `<article class="dv-message"><div class="dv-message-marker">${roleBadge(a.id)}</div><div class="dv-message-body"><div class="dv-message-head"><div><b>${esc(a.name)}</b><small>${esc(a.model||'模型未记录')}</small></div>${a.stance?`<span class="dv-pill">${esc(a.stance)}</span>`:''}</div>${hasSummary?`<p class="dv-message-summary">${esc(a.summary)}</p>`:''}${a.groups.length?`<details class="dv-details" ${!hasSummary||index===0?'open':''}><summary>完整意见 · ${a.groups.reduce((n,g)=>n+g.values.length,0)} 项</summary><div class="dv-detail-content">${a.groups.map(g=>`<div><h5>${esc(g.label)}</h5>${list(g.values)}</div>`).join('')}</div></details>`:(!hasSummary?'<p class="dv-muted">本轮未记录具体意见</p>':'')}</div></article>`;
}
function phaseRecord(p,index){
  return `<article class="dv-message"><div class="dv-message-marker"><span class="dv-avatar dv-phase">${String(index+1).padStart(2,'0')}</span></div><div class="dv-message-body"><div class="dv-message-head"><div><b>${esc(p.phase)}</b><small>${esc(p.agents)}</small></div></div><p class="dv-message-summary">${esc(p.claim)}</p>${p.evidence?`<div class="dv-evidence"><b>依据</b><span>${esc(p.evidence)}</span></div>`:''}${p.result?`<div class="dv-evidence"><b>步骤结果</b><span>${esc(p.result)}</span></div>`:''}</div></article>`;
}
function reqCard(r){
  return `<details class="dv-requirement"><summary><span class="dv-code">${esc(r.id)}</span><b>${esc(r.title||'未命名需求')}</b>${r.priority?`<span class="dv-priority">${esc(r.priority)}</span>`:''}</summary><div class="dv-req-details">${r.role?`<p><b>角色：</b>${esc(r.role)}</p>`:''}${r.rule?`<p><b>规则：</b>${esc(r.rule)}</p>`:''}${r.api?`<p><b>接口：</b>${esc(r.api)}</p>`:''}${r.data?`<p><b>数据：</b>${esc(r.data)}</p>`:''}${r.deps.length?`<p><b>依赖：</b>${esc(r.deps.join('、'))}</p>`:''}<h5>验收标准</h5>${list(r.acceptance)}</div></details>`;
}
function moduleCard(m){
  return `<details class="dv-requirement"><summary><span class="dv-code">${esc(m.id)}</span><b>${esc(m.name||'未命名模块')}</b><span class="dv-priority">${esc(m.type)}</span></summary><div class="dv-req-details"><p>${esc(m.duty)}</p>${m.files?`<p><b>文件：</b>${esc(m.files)}</p>`:''}${m.inputs?`<p><b>输入：</b>${esc(m.inputs)}</p>`:''}${m.outputs?`<p><b>输出：</b>${esc(m.outputs)}</p>`:''}${m.reqs.length?`<p><b>需求关联：</b>${esc(m.reqs.join('、'))}</p>`:''}${m.deps.length?`<p><b>模块依赖：</b>${esc(m.deps.join('、'))}</p>`:''}</div></details>`;
}
function critiqueRecord(v){
 if(!v.protocol)return '';
 const rows=v.critiques.map(c=>'<div class="dv-critique"><b>'+esc(labels[c.id]||c.id)+'</b><small>'+esc(c.summary)+'</small>'+ (c.critiques.length?c.critiques.map(x=>'<p><strong>针对 '+esc(labels[x.targetRole]||x.targetRole)+' · '+esc(x.issue)+'</strong><br>依据：'+esc(x.evidence)+'<br>建议：'+esc(x.suggestion)+(x.needsHuman?' · 需人工裁决':x.blocking?' · 阻塞意见':'')+'</p>').join(''):'<p class="dv-muted">未提出质疑</p>')+'</div>').join('');
 return '<details class="dv-stage-details" open><summary>交叉质疑 · '+v.critiques.reduce((n,c)=>n+c.critiques.length,0)+' 条</summary>'+rows+'</details>';
}
function voteRecord(v){
 if(!v.protocol)return '';
 const rows=v.voteRows.map(row=>'<details class="dv-vote-row"><summary><span>'+esc(row.id+' '+row.title)+'</span><span class="dv-pill '+(row.status==='blocked'?'dv-blocked':'ready')+'">'+({agreed:'通过',reserved:'保留通过',blocked:'未通过'}[row.status]||'待核验')+'</span></summary><div>'+row.votes.map(x=>'<p><b>'+esc(labels[x.role]||x.role)+'：</b><span class="dv-vote-label '+esc(x.decision)+'">'+esc(voteLabels[x.decision]||x.decision)+'</span> '+esc(x.reason)+(x.needsHuman?'（人工裁决）':'')+'</p>').join('')+'</div></details>').join('');
 const revision=v.revision?'<details class="dv-stage-details"><summary>修订记录 · '+esc(v.revision.version)+'</summary><p>'+esc(v.revision.candidate?.proposal?.summary||v.revision.candidate?.proposal?.recommendation||'下一轮草案已生成')+'</p>'+list(arr(v.revision.candidate?.requirements).map(r=>r.title))+'<small>修订草案不代表已通过，下一轮重新提案、质疑与投票。</small></details>':'';
 return '<section class="dv-voting"><h4>独立投票 · '+esc(v.voteRows.length)+' 项需求</h4>'+rows+'<p class="dv-vote-result">'+esc(v.reason)+'</p></section>'+revision;
}
function rulingPanel(v,busy){
 const mr=v.moderatorRuling;
 const moderatorHtml=mr?'<section class="dv-out-section"><h4>主持人裁决建议（AI 建议，非人工批准）</h4><p>'+esc(mr.summary||'主持人对本轮分歧给出以下裁决建议')+'</p><ul class="dv-list">'+arr(mr.rulings).map(item=>'<li><b>'+esc(item.topic||'分歧')+'：</b>'+esc(item.decision||'')+'<br><small>理由：'+esc(item.reason||'')+(item.impact?'；影响：'+esc(item.impact):'')+'</small></li>').join('')+'</ul><small>这些建议将由下一轮专业席重新讨论与投票；不构成人工批准，也不直接生成通过的 PRD。</small></section>':'';
 if(v.ruling)return moderatorHtml+'<section class="dv-out-section"><h4>人工裁决记录</h4><p>'+esc(v.ruling.decision==='accept'?'人工批准当前候选':'退回修订并重新讨论')+'</p>'+(v.ruling.conclusion?'<p>补充结论：'+esc(v.ruling.conclusion)+'</p>':'')+(v.ruling.basis?'<p>依据：'+esc(v.ruling.basis)+'</p>':'')+'</section>';
 if(!v.canRule)return moderatorHtml;
 return moderatorHtml+'<section class="dv-out-section dv-ruling"><h4>需要人工裁决</h4>'+list(v.blocking.map(b=>b.title+'：'+b.reason))+'<label>处理方式<select id="dv-ruling-decision"><option value="revise">退回修订并重新讨论</option><option value="accept">人工批准当前候选（接受上述意见）</option></select></label><label>裁决结论（选填）<textarea id="dv-ruling-conclusion" placeholder="可补充如何处理争议，修改需求请选退回修订"></textarea></label><label>裁决依据（选填）<textarea id="dv-ruling-basis" placeholder="可补充原始需求、技术约束或实际证据"></textarea></label><button type="button" class="c1-btn primary" data-action="discussion-ruling" '+(busy?'disabled':'')+'>提交人工裁决</button></section>';
}
export function renderDiscussionView(v,{busy=false,canRun=true,error='' }={}){
  if(!v.real)return `<div class="dv-workspace"><section class="dv-top"><div class="dv-top-head"><div><h3>多 Agent 讨论</h3><p>最多 5 轮，投票未通过自动修订；仍有阻塞或需要人工决定时提交裁决。</p></div><div class="dv-head-actions"><span class="dv-source">未运行</span>${canRun?`<button class="c1-btn primary" data-action="agent-discussion" ${busy?'disabled':''}>${busy?'讨论执行中…':'运行 Agent 讨论'}</button>`:''}</div></div>${error?`<div class="dv-error" role="alert"><b>本次讨论未完成</b><p>${esc(error)}</p><small>检查模型配置后重试。</small></div>`:''}${flow(v)}</section><div class="dv-columns"><section class="dv-panel dv-record"><header class="dv-panel-head"><div><h3>讨论过程记录</h3><p>运行后按实际轮次记录独立提案、交叉质疑、主持人整合和投票。</p></div></header><div class="dv-messages"><p class="dv-muted">${busy?'正在执行，完成后保存全部轮次。':'暂无实际讨论记录。'}</p></div></section><section class="dv-panel dv-output"><header class="dv-panel-head"><div><h3>讨论产出</h3><p>达成共识或人工批准后生成 PRD。</p></div></header><div class="dv-conclusion"><span class="dv-muted">尚未生成讨论结果。</span></div></section></div></div>`;
  const options=v.runs.map((r,i)=>`<option value="${i}" ${i===v.selectedRun?'selected':''}>${i===0?'最近一次':'历史 '+(v.runs.length-i)} · ${esc(stamp(r.completedAt)||'执行时间未记录')}</option>`).join('');
  const roundButtons=v.rounds.map((round,i)=>`<button type="button" class="dv-round ${i===v.selectedRound?'selected':''}" aria-pressed="${i===v.selectedRound}" data-discussion-round="${i}">第 ${esc(round.round||i+1)} 轮${v.real&&round.status?`<small>${esc(statusLabels[round.status]||'已记录')}</small>`:''}</button>`).join('');
  const messages=v.real?v.agents.map(expertRecord).join(''):v.phases.map(phaseRecord).join('');
  const moderator=v.real?`<article class="dv-message dv-moderator"><div class="dv-message-marker">${roleBadge('MOD')}</div><div class="dv-message-body"><div class="dv-message-head"><div><b>Moderator 汇总</b><small>${esc(v.moderatorModel||'模型未记录')}</small></div><span class="dv-pill ${v.status==='已形成候选共识'?'ready':''}">${esc(v.status)}</span></div><p class="dv-message-summary">${esc(v.summary||'本轮未记录候选结论')}</p>${v.rationale?`<div class="dv-evidence"><b>收敛依据</b><span>${esc(v.rationale)}</span></div>`:''}${v.reason?`<div class="dv-evidence"><b>流程判定</b><span>${esc(v.reason)}</span></div>`:''}</div></article>`:'';
  return `<div class="dv-workspace"><section class="dv-top"><div class="dv-top-head"><div><h3>多 Agent 讨论</h3><p>${v.real?`${v.agents.length} 个专家角色 + Moderator · ${v.rounds.length} 轮记录${v.completedAt?' · '+esc(stamp(v.completedAt)):''}`:'尚未执行真实模型讨论，以下为规则演示。'}</p></div><div class="dv-head-actions"><span class="dv-source ${v.real?'real':''}">${v.real?'真实讨论记录':'规则示例'}</span>${canRun?`<button class="c1-btn primary" data-action="agent-discussion" ${busy?'disabled':''}>${busy?'讨论执行中…':v.real?'重新讨论':'运行 Agent 讨论'}</button>`:''}</div></div>${error?`<div class="dv-error" role="alert"><b>本次讨论未完成</b><p>${esc(error)}</p><small>未覆盖已有讨论记录，可以检查模型配置后重试。</small></div>`:''}${flow(v)}<div class="dv-navigation"><div class="dv-round-list" aria-label="讨论轮次">${roundButtons||'<span class="dv-muted">暂无轮次</span>'}</div>${v.runs.length>1?`<label class="dv-history">讨论历史<select data-discussion-run aria-label="讨论历史">${options}</select></label>`:''}</div></section>
  <div class="dv-columns"><section class="dv-panel dv-record"><header class="dv-panel-head"><div><h3>讨论过程记录</h3><p>${v.real?'本轮提案、质疑、整合与投票按实际执行记录展示；历史协议不补造投票。':'四阶段规则演示，未产生真实角色发言。'}</p></div><span class="dv-pill">第 ${esc(v.roundNumber)} 轮</span></header><div class="dv-messages">${messages||'<p class="dv-muted">暂无本轮记录。</p>'}${v.schemaWarnings.length?`<div class="dv-error" role="status"><b>格式降级提示（已保留并规范化模型输出）</b><ul class="dv-list">${v.schemaWarnings.map(w=>`<li>${esc(w)}</li>`).join('')}</ul></div>`:''}${critiqueRecord(v)}${moderator}${voteRecord(v)}</div>${busy?'<div class="dv-in-progress" role="status">正在执行四阶段讨论；未通过会自动修订并继续，最多五轮。完成后保存全部轮次。</div>':''}</section>
  <section class="dv-panel dv-output"><header class="dv-panel-head"><div><h3>讨论产出</h3><p>${v.real?'第 '+esc(v.roundNumber)+' 轮'+(v.prd?' · PRD 已生成':'候选方案'):'规则示例草案'}</p></div><div class="dv-export-actions"><button class="c1-btn secondary dv-export" data-discussion-export>下载纪要</button>${v.prd?'<button class="c1-btn primary" data-discussion-prd>下载 PRD</button>':''}</div></header>
    <div class="dv-conclusion"><div class="dv-conclusion-label"><span>核心结论</span><span class="dv-pill ${v.status==='已形成候选共识'?'ready':''}">${esc(v.status)}</span></div><p>${esc(v.summary||'本轮暂无候选结论')}</p><small>${esc(v.note)}</small></div>
    <div class="dv-counts"><div><b>${v.requirements.length}</b><span>候选需求</span></div><div><b>${v.modules.length}</b><span>开发模块</span></div><div><b>${v.unresolved.length}</b><span>未解决议题</span></div></div>
    ${rulingPanel(v,busy)}
    ${section('关键决策',v.decisions)}
    <section class="dv-out-section"><h4>候选需求 <small>${v.requirements.length} 项</small></h4><div class="dv-reqs">${v.requirements.length?v.requirements.map(reqCard).join(''):'<p class="dv-muted">本轮未返回需求</p>'}</div></section>
    <section class="dv-out-section"><h4>模块与交付 <small>${v.modules.length} 项</small></h4><div class="dv-reqs">${v.modules.length?v.modules.map(moduleCard).join(''):'<p class="dv-muted">本轮未返回模块</p>'}</div></section>
    ${section('风险与待决事项',unique([...v.risks,...v.unresolved,...v.questions,...v.focus,...v.conditions]))}
    <details class="dv-output-more"><summary>查看范围、未采纳意见与技术依据</summary><div>${section('范围内',v.scope)}${section('范围外 / 约束',v.outOfScope)}${section('未采纳意见',v.rejected)}${section('议题状态',v.issues)}${section('事实与假设',[...v.facts,...v.assumptions])}${section('技术与接口',[v.tech,v.interfaces,v.dataModel,v.exceptions].filter(Boolean))}${section('工作量估算',items(v.estimate))}</div></details>
  </section></div></div>`;
}
export function discussionMinutes(v){
  const lines=[`# ${v.title} · 讨论纪要`,'',`- 来源：${v.real?'真实 Agent 讨论':'规则演示（非模型发言）'}`,`- 轮次：第 ${v.roundNumber} 轮`,`- 状态：${v.status}`,...(v.completedAt?['- 完成时间：'+v.completedAt]:[]),`- 说明：${v.note}`,'','## 讨论过程'];
  const add=(title,values)=>{lines.push('',title,...(values.length?values.map(value=>'- '+value):['- 暂无记录']));};
  if(v.real){for(const a of v.agents){lines.push('',`### ${a.name}（${a.id}）`,`- 模型：${a.model||'未记录'}`,`- 立场：${a.stance||'未记录'}`,a.summary||'');for(const group of a.groups)add('**'+group.label+'**',group.values);}for(const c of v.critiques){lines.push('','### 交叉质疑 · '+(labels[c.id]||c.id));for(const x of c.critiques)lines.push('- 针对 '+x.targetRole+'：'+x.issue+'；依据：'+x.evidence+'；建议：'+x.suggestion);}
  lines.push('','### Moderator 汇总',`- 模型：${v.moderatorModel||'未记录'}`,v.summary,v.rationale,v.reason);}
  else for(const p of v.phases)lines.push('',`### ${p.phase}`,`- 参与角色：${p.agents}`,`- 观点：${p.claim}`,`- 依据：${p.evidence}`,`- 结果：${p.result}`);
  if(v.protocol){lines.push('','### 独立投票');for(const r of v.voteRows){lines.push('- '+r.id+' '+r.title+'：'+r.status);for(const x of r.votes)lines.push('  - '+x.role+'：'+(voteLabels[x.decision]||x.decision)+'，'+x.reason);}if(v.revision)lines.push('','### 修订草案',text(v.revision.candidate?.proposal?.summary));if(v.moderatorRuling){lines.push('','### 主持人裁决建议（AI 建议，非人工批准）',v.moderatorRuling.summary||'',...arr(v.moderatorRuling.rulings).map(item=>'- '+(item.topic||'分歧')+'：'+item.decision+'（理由：'+item.reason+'）'));}if(v.ruling)lines.push('','### 人工裁决',v.ruling.decider,v.ruling.conclusion,v.ruling.basis);}
  lines.push('','## 讨论产出','',v.summary||'暂无结论',v.note);
  add('### 关键决策',v.decisions);add('### 范围',v.scope);add('### 范围外 / 约束',v.outOfScope);
  lines.push('','### 候选需求');for(const r of v.requirements){lines.push('',`#### ${r.id} ${r.title}`,`- 角色：${r.role}`,`- 优先级：${r.priority}`,`- 规则：${r.rule}`,`- 接口：${r.api}`,`- 数据：${r.data}`,`- 依赖：${r.deps.join('、')}`);add('验收标准',r.acceptance);}
  lines.push('','### 模块');for(const m of v.modules)lines.push('',`#### ${m.id} ${m.name}`,`- 职责：${m.duty}`,`- 类型：${m.type}`,`- 文件：${m.files}`,`- 输入：${m.inputs}`,`- 输出：${m.outputs}`,`- 关联需求：${m.reqs.join('、')}`,`- 依赖：${m.deps.join('、')}`);
  add('### 风险',v.risks);add('### 未解决议题',v.unresolved);add('### 待澄清与下一轮焦点',unique([...v.questions,...v.focus,...v.conditions]));add('### 未采纳意见',v.rejected);add('### 议题状态',v.issues);add('### 事实与假设',[...v.facts,...v.assumptions]);add('### 技术方案与接口',[v.tech,v.interfaces,v.dataModel,v.exceptions].filter(Boolean));add('### 工作量估算',items(v.estimate));
  return lines.join('\n')+'\n';
}

export function discussionRunMinutes(state,runIndex=0){
  const first=getDiscussionView(state,{runIndex});
  const final=getDiscussionView(state,{runIndex,roundIndex:first.rounds.length-1});
  const heading=[`# ${first.title} · 完整讨论纪要`,'',`来源：${first.real?'真实 Agent 讨论':'规则演示（非真实模型讨论）'}`,`共 ${first.rounds.length} 轮；最后一轮状态：${final.status}`,'',`最终候选：${final.summary||'暂无候选'}`,final.note,''].join('\n');
  return heading+first.rounds.map((_,roundIndex)=>discussionMinutes(getDiscussionView(state,{runIndex,roundIndex})).replace(/^# /,'## ')).join('\n---\n\n');
}
