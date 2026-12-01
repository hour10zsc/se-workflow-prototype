import { createCase, advance, reviewConsensus, approveProposal, confirmBaseline, performSecondCheck, handoffStatus, SAMPLE_IDEAS, evidenceChain } from './requirements.mjs';
const escapeText=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const emptyIdea=()=>({sample:'campus',deliverable:'web',title:'',problem:'',users:'',value:'',constraints:'',owner:'',requirementsText:''});
export function mountUpstream(root,{onChange,onHandoff,onNavigate}={}){
 let state=null,draft=emptyIdea(),dirty=false,page='idea',error='',history=[],formDraft={};
 const $=s=>root.querySelector(s);
 const esc=escapeText;
 function emit(){onChange?.(state,{draftDirty:dirty,session:exportState()});}
 function readForm(){for(const el of root.querySelectorAll('input,textarea,select'))if(el.id&&!el.id.startsWith('idea-'))formDraft[el.id]={value:el.value,checked:Boolean(el.checked)};}
 function exportState(){readForm();return {state,draft,dirty,history,formDraft};}
 function commit(next,old=state){
  const at=new Date().toISOString();
  for(const key of ['events','stateChanges','secondChecks'])for(const item of next[key]?.slice(old?.[key]?.length||0)||[])if(key==='events')item.ts=at;else item.at=at;
  if(next.approvals.proposal.at!==old?.approvals?.proposal?.at&&next.approvals.proposal.at)next.approvals.proposal.at=at;
  if(next.approvals.baseline.at!==old?.approvals?.baseline?.at&&next.approvals.baseline.at)next.approvals.baseline.at=at;
  state=next;dirty=false;error='';formDraft={};render(false);emit();
 }
 function result(r){if(!r.ok){error=r.message;render();return false;}commit(r.state);return true;}
 const field=(id,label,value='',type='text')=>'<label class="flow-field" for="'+id+'"><span>'+label+'</span><input id="'+id+'" type="'+type+'" value="'+esc(value)+'" autocomplete="off"></label>';
 const check=(id,label)=>'<label class="flow-check"><input id="'+id+'" type="checkbox"><span>'+label+'</span></label>';
 const button=(action,label,primary=true)=>'<button type="button" class="button '+(primary?'primary':'secondary')+'" data-flow-action="'+action+'">'+label+'</button>';
 const note=text=>'<div class="flow-note">'+text+'</div>';
 const step=(input,action,output)=>'<div class="flow-io"><div><span>本步输入</span><strong>'+input+'</strong></div><div><span>需要做什么</span><strong>'+action+'</strong></div><div><span>本步产出</span><strong>'+output+'</strong></div></div>';
 function fillSample(sample){const sampleIdea=SAMPLE_IDEAS[sample];if(!sampleIdea)return;draft={...sampleIdea,sample};dirty=Boolean(state);error='';render();emit();}
 function readIdea(){for(const key of ['title','problem','users','value','constraints','owner','deliverable','requirementsText']){const el=$('#idea-'+key);if(el)draft[key]=el.value.trim();}return {...draft};}
 function start(input){
  if(input)draft={...emptyIdea(),...input};else readIdea();
  const required=['title','problem','users','value','owner'];
  if(required.some(k=>!String(draft[k]||'').trim())){error='请填写产品名称、问题、目标用户、预期价值和事项负责人。';render();return false;}
  if(draft.problem.trim().length<10){error='请把要解决的问题写具体一些，至少 10 个字。';render();return false;}
  let next;try{next=createCase({...draft,id:'FLOW-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7),type:'standard'},{at:new Date().toISOString()});}catch(e){return fail(e.message);}
  for(const report of next.evaluationReports){report.secondCheckRecord=null;report.secondCheck='待人工复核';}
  const moved=advance(next);if(!moved.ok){error=moved.message;render();return false;}
  if(state)history=[...history,{title:state.title,baseline:state.baseline,state}].slice(-3);
  commit(moved.state,null);onNavigate?.('discussion');return true;
 }
 const value=(data,key,id)=>String(data?.[key]??$(id)?.value??'').trim();
 const acknowledged=(data,key,id)=>data?.[key]??Boolean($(id)?.checked);
 function act(action,data={}){
  if(action==='save-idea')return start(data.idea);
  if(action==='sample-campus'||action==='sample-cli'){fillSample(action.slice(7));return true;}
  if(action==='edit-idea'){onNavigate?.('idea');return true;}
  if(action==='go-requirements'){onNavigate?.('requirements');return true;}
  if(action==='handoff'){if(!state||dirty||!handoffStatus(state).ready)return fail('请先完成当前需求的确认。');onHandoff?.();return true;}
  if(!state)return fail('先保存产品想法，再进行后续步骤。');
  if(dirty)return fail('想法输入已修改，请回到想法页保存并重新开始。');
  if(action==='build-proposal'&&state.stage==='discussion')return result(advance(state));
  if(action==='review-proposal'&&state.stage==='integration'){
   const tech=value(data,'tech','#review-tech'),po=value(data,'po','#review-po');
   if(!tech||!po)return fail('请填写技术复核人和产品负责人，确认候选方案。');
   const reviewed=reviewConsensus(state,{tech,po,note:'人工确认候选方案范围与技术前提'});
   return result(advance(reviewed.state));
  }
  if(action==='review-evaluation'&&state.stage==='evaluation'){
   const reviewer=value(data,'reviewer','#evaluation-reviewer'),evidence=value(data,'evidence','#evaluation-evidence');
   if(!reviewer||!evidence||!acknowledged(data,'checked','#evaluation-checked'))return fail('请填写复核人、复核依据，并勾选已检查评价报告。');
   let next=state;for(const report of state.evaluationReports){const r=performSecondCheck(next,{reportId:report.id,reviewer,evidence,conclusion:'通过'});if(!r.ok)return fail(r.message);next=r.state;}
   return result(advance(next));
  }
  if(action==='approve-solution'&&state.stage==='approval'){
   const approver=value(data,'approver','#solution-approver'),choice=value(data,'result','#solution-result');
   if(!approver||!['批准','退回修改','否决'].includes(choice))return fail('请填写审批人，并明确选择审批结论。');
   const approved=approveProposal(state,{result:choice,approver,conditions:[]});
   if(!approved.ok)return fail(approved.message);
   if(choice!=='批准'){commit(approved.state);return true;}
   if(result(advance(approved.state))){onNavigate?.('requirements');return true;}return false;
  }
  if(action==='review-requirements'&&state.stage==='requirements'){
   if(!acknowledged(data,'checked','#requirements-checked'))return fail('请先核对需求和验收条件，再勾选确认。');
   return result(advance(state));
  }
  if(action==='confirm-baseline'&&state.stage==='confirmation'){
   const names={};for(const role of ['po','tech','qa','user'])names[role]=value(data,role,'#baseline-'+role);
   if(Object.values(names).some(n=>!n)||!acknowledged(data,'checked','#baseline-checked'))return fail('请填写四个确认角色，并明确勾选本次确认。');
   const confirmed=confirmBaseline(state,names);if(!confirmed.ok)return fail(confirmed.message);
   const completed=advance(confirmed.state);if(!result(completed))return false;
   onHandoff?.();return true;
  }
  return fail('这项操作不适用于当前步骤，请按页面上的主操作继续。');
 }
 function fail(message){error=message;const box=$('#flow-error');if(box){box.textContent=error;box.hidden=false;}return false;}
 function ideaPage(){
  return step('产品想法','说明问题、用户和首版范围','可用于方案讨论的想法卡')+
   '<div class="flow-card"><div class="flow-card-title"><h2>先把产品想法写清楚</h2><span class="flow-source">从未开始的流程进入</span></div><p class="flow-description">填写下面的内容后，点击“保存想法并开始讨论”。示例按钮只填写表单，不会完成任何阶段。</p>'+
   '<div class="sample-actions">'+button('sample-campus','填入预约系统示例',false)+button('sample-cli','填入 CSV 工具示例',false)+'</div>'+
   '<div class="flow-form">'+field('idea-title','产品名称',draft.title)+field('idea-owner','事项负责人',draft.owner)+
   '<label class="flow-field wide" for="idea-problem"><span>要解决什么问题</span><textarea id="idea-problem">'+esc(draft.problem)+'</textarea></label>'+
   field('idea-users','谁会使用',draft.users)+field('idea-value','希望带来什么价值',draft.value)+
   '<label class="flow-field wide" for="idea-constraints"><span>首版范围与约束</span><textarea id="idea-constraints">'+esc(draft.constraints)+'</textarea></label>'+
   '<label class="flow-field wide" for="idea-requirementsText"><span>自定义产品的首版需求（每行：功能 | 业务规则 | 验收条件）</span><textarea id="idea-requirementsText" placeholder="登记借书 | 同一本书不能重复借出 | 重复借出时显示冲突且不增加借阅记录">'+esc(draft.requirementsText)+'</textarea><small>自定义想法须填写；内置示例留空时使用对应示例需求。需求交接后需在设计页补齐工程契约。</small></label>'+
   '<label class="flow-field" for="idea-deliverable"><span>交付形态</span><select id="idea-deliverable"><option value="web" '+(draft.deliverable==='web'?'selected':'')+'>Web 应用</option><option value="cli" '+(draft.deliverable==='cli'?'selected':'')+'>命令行工具</option></select></label></div>'+
   (state?note('重新保存想法会重新开始讨论和人审；原有开发快照保留供回看。'):'')+
   '<div class="flow-actions">'+button('save-idea',state?'保存修改并重新开始':'保存想法并开始讨论')+'</div></div>';
 }
 function proposalContent(){
  const options=state.proposal.options.map(o=>'<article><h3>'+esc(o.name)+'</h3><p>'+esc(o.summary)+'</p></article>').join('');
  const rounds=state.discussionRounds.map(r=>'<details><summary>第 '+r.round+' 轮讨论记录</summary>'+r.phases.map(p=>'<p><b>'+esc(p.phase)+'</b> '+esc(p.claim)+'<br><span>依据：'+esc(p.evidence)+'</span><br><span>本轮结果：'+esc(p.result)+'</span>'+'</p>').join('')+'</details>').join('');
  return '<div class="flow-card"><h2>候选方案</h2><div class="proposal-options">'+options+'</div><p><b>建议：</b>'+esc(state.proposal.recommendation)+'</p><p><b>待确认风险：</b>'+esc(state.proposal.risks.join('；'))+'</p><details><summary>查看角色讨论依据</summary>'+rounds+'</details></div>';
 }
 function discussionPage(){
  if(!state)return locked('先填写并保存想法，才能开始讨论。','idea');
  const sub=['discussion','integration','evaluation','approval'],idx=sub.indexOf(state.stage);
  let body=step('已保存的想法卡','形成方案、复核评价并记录审批','经负责人批准的建设方案')+
   '<div class="flow-substeps">'+['形成方案','确认候选方案','复核评价','审批方案'].map((t,i)=>'<span class="'+(i===idx?'current':i<idx||idx<0?'done':'')+'">'+t+'</span>').join('')+'</div>'+
   '<div class="flow-input-summary"><strong>'+esc(state.title)+'</strong><span>'+esc(state.idea.problem)+'</span></div>';
  if(idx<0)return body+note('建设方案已经获批，可以继续核对需求和验收条件。')+proposalContent()+'<div class="flow-actions">'+button('go-requirements','前往需求确认')+'</div>';
  if(state.stage==='discussion')return body+'<div class="flow-card"><h2>准备形成讨论方案</h2><p>系统将按已保存的想法整理候选方案、不同角色的意见和风险。此步骤使用规则样例内容，不调用模型。</p><div class="flow-actions">'+button('build-proposal','生成讨论方案')+'</div></div>';
  body+=proposalContent();
  if(state.stage==='integration')return body+'<div class="flow-card"><h2>确认这个方案可以进入评价</h2><p>检查上面的范围和技术前提，填写确认人后继续。</p><div class="flow-form">'+field('review-tech','技术复核人')+field('review-po','产品负责人')+'</div><div class="flow-actions">'+button('review-proposal','确认候选方案并开始评价')+'</div></div>';
  if(state.stage==='evaluation')return body+'<div class="flow-card"><h2>复核独立评价</h2><div class="evaluation-grid">'+state.evaluationReports.map(r=>'<article><span>'+esc(r.dimension)+'</span><h3>'+esc(r.verdict)+'</h3><p>'+esc(r.evidence)+'</p><p>不确定性：'+esc(r.uncertainty)+'</p></article>').join('')+'</div><div class="flow-form">'+field('evaluation-reviewer','评价复核人')+field('evaluation-evidence','本次复核依据')+'</div>'+check('evaluation-checked','我已检查四份评价及其风险，确认可以提交审批')+'<div class="flow-actions">'+button('review-evaluation','确认评价并进入审批')+button('edit-idea','返回修改想法',false)+'</div></div>';
  const rejected=['退回修改','否决'].includes(state.approvals.proposal.result);
  return body+'<div class="flow-card"><h2>记录方案审批结论</h2>'+(rejected?note('当前结论：'+esc(state.approvals.proposal.result)+'。流程停留在此，尚未进入需求确认。'):'<p>系统不会代填审批或默认批准。请选择结论并填写审批人。</p>')+'<div class="flow-form">'+field('solution-approver','方案审批人')+'<label class="flow-field" for="solution-result"><span>审批结论</span><select id="solution-result"><option value="">请选择结论</option><option value="批准">批准</option><option value="退回修改">退回修改</option><option value="否决">否决</option></select></label></div><div class="flow-actions">'+button('approve-solution','记录审批结论')+button('edit-idea','返回修改想法',false)+'</div></div>';
 }
 function requirementsPage(){
  if(!state||!['requirements','confirmation'].includes(state.stage))return locked('建设方案尚未批准，请先完成讨论与审批。','discussion');
  const table='<div class="flow-card"><h2>需求与验收条件</h2><div class="flow-table-scroll"><table class="flow-table"><thead><tr><th>需求</th><th>业务规则</th><th>验收条件</th></tr></thead><tbody>'+state.requirements.map(r=>'<tr><td><b>'+esc(r.id+' '+r.title)+'</b><small>'+esc(r.role)+'</small></td><td>'+esc(r.rule)+'</td><td>'+(r.acceptance||[]).map(ac=>'<p><b>'+esc(ac)+'</b> '+esc(state.acceptanceTexts[ac])+'</p>').join('')+'</td></tr>').join('')+'</tbody></table></div></div>';
  const intro=step('已批准的建设方案','核对需求与验收，并由四角色确认','可直接进入设计的需求基线');
  if(handoffStatus(state).ready)return intro+note('需求已确认。基线 '+esc(state.baseline)+' 已冻结，可继续设计。')+table+'<div class="flow-actions">'+button('handoff','进入设计规格')+'</div>';
  if(state.stage==='requirements')return intro+table+'<div class="flow-card"><h2>先核对需求内容</h2>'+check('requirements-checked','我已核对每条需求及其可观察的验收条件')+'<div class="flow-actions">'+button('review-requirements','确认需求内容并进入签署')+'</div></div>';
  return intro+table+'<div class="flow-card"><h2>明确确认本次需求</h2><p>需求基线是这次确认后固定的需求版本。请填写四个角色的确认人；后续修改需重新确认。页面操作会形成原型中的确认记录。</p><div class="flow-form">'+field('baseline-po','产品负责人：范围与版本')+field('baseline-tech','技术负责人：实现边界')+field('baseline-qa','测试负责人：验收条件')+field('baseline-user','用户代表：使用场景')+'</div>'+check('baseline-checked','以上确认人已核对本次需求，允许将此版本交给设计阶段')+'<div class="flow-actions">'+button('confirm-baseline','确认需求并进入设计')+'</div></div>';
 }
 function locked(text,target){return '<div class="flow-card empty-flow"><h2>这一步还没有输入</h2><p>'+text+'</p><button type="button" class="button primary" data-flow-go="'+target+'">前往'+(target==='idea'?'想法输入':'讨论与评审')+'</button></div>';}
 function evidencePage(){
  if(!state)return '<div class="flow-card"><h2>暂无过程记录</h2><p>保存想法后，每次生成、确认和审批都会在这里记录。</p></div>';
  const labels={'workflow.created':'创建想法流程','stage.advanced':'进入下一步骤','consensus.reviewed':'确认候选方案','evaluation.secondcheck':'复核评价报告','human.approval':'记录方案审批','human.confirmation':'确认需求基线','handoff.ready':'需求可以交接设计','requirement.baseline':'冻结需求版本','gate.check':'通过步骤检查'};
  return '<div class="flow-card"><h2>当前流程的过程记录</h2><p>'+esc(state.title)+' · 每条记录对应一次实际操作或检查。</p>'+state.events.slice().reverse().map(e=>'<div class="flow-record"><strong>'+esc(labels[e.action]||e.action)+'</strong><span>'+esc(e.approver||e.reviewer||e.actor||'流程检查')+'</span><time>'+esc(new Date(e.ts).toLocaleString())+'</time></div>').join('')+'<details><summary>查看需求与设计的完整证据</summary><pre class="flow-evidence">'+esc(evidenceChain(state))+'</pre></details></div>';
 }
 function render(preserve=true){if(preserve)readForm();root.innerHTML=(page==='idea'?ideaPage():page==='discussion'?discussionPage():page==='requirements'?requirementsPage():evidencePage())+'<div class="error-box" id="flow-error" role="alert" '+(error?'':'hidden')+'>'+esc(error)+'</div>';for(const [id,v]of Object.entries(formDraft)){const el=$('#'+id);if(el){el.value=v.value;el.checked=v.checked;}}}
 root.addEventListener('click',e=>{const action=e.target.closest('[data-flow-action]');if(action){act(action.dataset.flowAction);return;}const go=e.target.closest('[data-flow-go]');if(go)onNavigate?.(go.dataset.flowGo);});
 root.addEventListener('input',e=>{if(e.target.id?.startsWith('idea-')){readIdea();dirty=Boolean(state);}else readForm();emit();});
 root.addEventListener('change',e=>{if(e.target.id==='idea-deliverable'){readIdea();dirty=Boolean(state);emit();}});
 render();
 return {getState:()=>state,show(next){page=next;error='';render();},snapshot:()=>({state,draft,dirty,history}),exportState,fillSample,start,act,
  restore(saved){if(!saved)return false;state=saved.state?structuredClone(saved.state):null;draft={...emptyIdea(),...saved.draft};dirty=Boolean(saved.dirty);history=saved.history||[];formDraft=saved.formDraft||{};error='';render(false);emit();return true;},
  clear(){state=null;draft=emptyIdea();dirty=false;history=[];formDraft={};error='';render(false);emit();}};
}
