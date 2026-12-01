import { requestJson } from './api.mjs';
import { mountPlanner } from './planner.mjs';
import { mountUpstream } from './upstream.mjs';
import { WORKSPACE_PAGES, workspaceHandoff, handoffChanged, workspaceProgress } from './workspace-state.mjs';
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const STORE='se-workflow-workspace-v41',PREFS='se-workflow-workspace-v41-prefs';
let page='overview',entry='idea',linked=null,active=false,large=false,upstreamState=null,upstreamDraftDirty=false,upstream,planner,planSnapshot,booting=true,resumeCandidate=null,toastTimer;
try{const saved=JSON.parse(localStorage.getItem(STORE)||'null');if(saved?.schemaVersion===41&&saved.active)resumeCandidate=saved;large=Boolean(JSON.parse(localStorage.getItem(PREFS)||'null')?.large);}catch{}
const sections=[['idea','想法输入','保存问题、用户和范围'],['discussion','讨论与方案审批','形成方案，复核并明确审批'],['requirements','需求确认','核对验收条件，签署确认'],['design','设计规格','完善设计并生成任务'],['plan','任务编排','检查任务、依赖和负责人'],['execution','执行与验证','查看进度，验证实际代码']];
const statusLabels={pending:'未开始',current:'当前步骤',done:'已完成',skipped:'未经过'};
function toast(text){clearTimeout(toastTimer);$('#workspace-toast').textContent=text;$('#workspace-toast').hidden=false;toastTimer=setTimeout(()=>{$('#workspace-toast').hidden=true;},4500);}
function progress(){return workspaceProgress(upstreamState,planSnapshot,linked,{entry,draftDirty:upstreamDraftDirty});}
function title(){return entry==='design'?(planSnapshot?.draft?.match(/^#\s+(.+)/m)?.[1]||'从设计规格开始'):upstreamState?.title||upstream?.snapshot().draft.title||'未开始的新流程';}
function persist(){
 if(booting||!active)return;
 try{localStorage.setItem(STORE,JSON.stringify({schemaVersion:41,active,entry,linked,upstream:upstream?.exportState(),planner:planner?.exportState(),updatedAt:new Date().toISOString(),title:title()}));}catch{toast('浏览器存储不可用，请导出当前计划。');}
}
function archivePrevious(){
 try{const old=JSON.parse(localStorage.getItem(STORE)||'null');if(old?.active){const history=JSON.parse(localStorage.getItem(STORE+'-history')||'[]');history.push(old);localStorage.setItem(STORE+'-history',JSON.stringify(history.slice(-3)));}}catch{}
}
function startNew(kind='idea'){
 archivePrevious();booting=true;entry=kind;linked=null;active=true;upstream.clear();upstreamState=null;upstreamDraftDirty=false;planner.clear();planSnapshot=planner.snapshot();resumeCandidate=null;booting=false;persist();navigate(kind==='design'?'design':'idea');
}
function resume(){
 if(!resumeCandidate)return;
 const saved=resumeCandidate;try{booting=true;active=true;entry=saved.entry==='design'?'design':'idea';linked=saved.linked||null;
 if(saved.upstream){upstream.restore(saved.upstream);upstreamState=upstream.getState();upstreamDraftDirty=Boolean(saved.upstream.dirty);}
 if(saved.planner)planner.restore(saved.planner);
 planSnapshot=planner.snapshot();resumeCandidate=null;booting=false;navigate(progress().next);persist();toast('已由你选择继续历史流程。');}catch(error){booting=true;active=false;linked=null;entry='idea';resumeCandidate=null;upstream.clear();planner.clear();upstreamState=null;planSnapshot=planner.snapshot();booting=false;navigate('overview');toast('历史流程格式不完整，请新建流程；原始存储记录仍保留。');}
}
function refresh(){
 if(booting)return;
 let p=progress();planner.markUpstreamStale(Boolean(linked&&(upstreamDraftDirty||handoffChanged(upstreamState,linked))));p=progress();
 $('#environment-label').textContent=['idea','discussion','requirements'].includes(page)?'内容来源：规则样例':['design','plan','execution'].includes(page)?planSnapshot?.generated?(planSnapshot.plan.generation?.mode==='model'?'任务来源：真实 PM':'任务来源：规则生成'):'等待设计输入':'由你逐步确认';
 $('#workspace-project-name').textContent=title();$('#rail-project-name').textContent=title();
 for(const [name]of sections){const nav=document.querySelector('[data-page="'+name+'"]');const status=p.statuses[name];nav.disabled=!p.canVisit[name];nav.setAttribute('aria-disabled',String(!p.canVisit[name]));nav.title=status==='skipped'?'本流程从设计规格开始，此阶段未经过':!p.canVisit[name]?'先完成前面的步骤':WORKSPACE_PAGES[name].title;const badge=$('#step-'+name);badge.textContent=statusLabels[status];badge.classList.toggle('done',status==='done');}
 $('#workspace-next').hidden=page==='overview'||page===p.next;
 $('#workspace-next').textContent='返回当前步骤：'+WORKSPACE_PAGES[p.next].title;
 const note=$('#upstream-link-status');note.hidden=!linked||!['design','plan','execution'].includes(page);
 if(linked){note.classList.toggle('warning',p.stale);note.textContent=p.stale?'上游内容已修改。请先回到当前步骤，重新确认需求。':'本步输入：已确认的需求基线 '+linked.baseline+'，已直接承接需求与验收条件。';}
 $('#plan-confirm').hidden=page!=='plan';$('#plan-confirm').disabled=!p.planReady;$('#plan-confirm').textContent=p.stages.plan?'查看当前执行':'确认任务并进入执行';
 $('#execution-controls').hidden=page!=='execution';
 const run=planSnapshot?.execution;
 $('#execution-simulate').textContent=run?.status==='running'?'暂停进度模拟':run?.status==='paused'?'继续进度模拟':run?.status==='completed'?'重新运行进度模拟':'开始进度模拟';
 $('#execution-status').textContent=planSnapshot?.realRunCurrent?'当前计划的代码验证：'+({succeeded:'已通过',failed:'失败，请查看日志',running:'运行中',paused:'已暂停',ready:'待开始'}[planSnapshot.realRun.status]||planSnapshot.realRun.status):p.simulationComplete?'进度模拟已结束，实际代码验证另行执行。':run?.status==='running'?'正在按冻结计划模拟进度，不会编写或运行产品代码。':'已保存当前计划的执行快照。可以模拟排程，也可以验证实际代码。';
 if(page==='overview')renderOverview();if(page==='evidence')renderEvidence();persist();
}
function renderOverview(){
 const p=progress(),next=WORKSPACE_PAGES[p.next];
 const fresh=!active;
 const resumeCard=resumeCandidate?'<div class="resume-card"><div><strong>有一条上次保存的流程</strong><p>'+esc(resumeCandidate.title)+'。它不会自动作为本次已完成内容。</p></div><button class="button secondary" data-app-action="resume">继续上次流程</button></div>':'';
 $('#workspace-overview').innerHTML=resumeCard+
 '<div class="overview-hero"><div class="hero-main"><span class="status-pill">'+(fresh?'尚未开始':'当前步骤 · '+esc(next.title))+'</span><h2>'+(fresh?'从一个新的产品想法开始':esc(next.title))+'</h2><p>'+(fresh?'先说明问题、用户和范围。完成本步后，系统才会进入下一步，不会自动替你审批或确认。':esc(next.subtitle))+'</p><div class="hero-actions"><button class="button primary" data-app-action="'+(fresh?'new-idea':'continue')+'">'+(fresh?'新建完整流程':'继续当前步骤')+'</button><button class="button secondary" data-app-action="new-design">已有设计规格，从设计开始</button></div></div><div class="hero-progress"><span class="progress-number">'+p.completed+'<small>/ '+p.total+'</small></span><strong>实际完成的阶段</strong><p>示例填充不计入完成<br>进度模拟不等于代码验证</p></div></div>'+
 (entry==='design'?'<div class="connection-note">本流程从设计规格开始，前三个阶段显示“未经过”，不会显示为“已完成”。</div>':'')+
 '<div class="section-title"><h2>本次流程</h2><span>完成当前步骤后，下一步才会解锁</span></div><div class="journey-grid">'+sections.map(([key,label,description])=>'<button class="journey-card '+(p.statuses[key]==='done'?'complete':key===p.next?'current':'')+'" data-go="'+key+'" '+(p.canVisit[key]?'':'disabled')+'><div><span class="journey-state">'+statusLabels[p.statuses[key]]+'</span></div><h3>'+label+'</h3><p>'+description+'</p></button>').join('')+'</div>'+
 '<div class="flow-explanation"><h2>接下来怎么走</h2><ol><li><b>保存想法</b>后进入讨论，不会一次生成整个流程的完成状态。</li><li><b>讨论、评价、审批分开进行</b>，每步都有明确产出和主操作。</li><li><b>明确确认需求</b>后自动带入设计；生成任务后自动进入编排。</li></ol><p>讨论和评价目前使用规则样例内容。实际代码验证是独立操作，执行进度模拟不会代替它。</p></div>';
}
function navigate(next){
 if(!WORKSPACE_PAGES[next])next='overview';
 const p=progress();if(!p.canVisit[next]){toast('这一步尚未开始，请先完成“'+WORKSPACE_PAGES[p.next].title+'”。');return false;}
 page=next;const info=WORKSPACE_PAGES[next];$('#workspace-title').textContent=info.title;$('#workspace-subtitle').textContent=info.subtitle;$('#workspace-eyebrow').textContent=next==='overview'?'流程总览':'当前工作区';
 document.body.dataset.page=page;document.querySelectorAll('[data-page]').forEach(b=>{const selected=b.dataset.page===page;b.classList.toggle('selected',selected);b.setAttribute('aria-current',selected?'step':'false');});
 const isUpstream=['idea','discussion','requirements','evidence'].includes(page);
 $('#workspace-overview').hidden=page!=='overview';$('#upstream-root').hidden=!isUpstream;$('#planner-root').hidden=false;$('#planner-root').classList.toggle('planner-inactive',isUpstream||page==='overview');
 if(isUpstream)upstream.show(page);
 else if(page!=='overview')planner.show(page==='design'?'gates':page==='plan'?'graph':'timeline',page==='execution'?'execution':'design');
 if(location.hash!=='#'+page)history.replaceState(null,'','#'+page);
 refresh();return true;
}
planner=mountPlanner($('#planner-root'),{
 restore:false,
 onChange:s=>{planSnapshot=s;refresh();},
 onPersist:()=>persist(),
 onNotice:toast,
 onDetach:()=>{linked=null;entry='design';active=true;persist();},
 onGenerated:()=>{if(page==='design'){navigate('plan');toast('开发任务已生成，请检查任务与依赖，再确认进入执行。');}}
});
planSnapshot=planner.snapshot();
upstream=mountUpstream($('#upstream-root'),{
 onChange:(s,meta={})=>{upstreamState=s;upstreamDraftDirty=Boolean(meta.draftDirty);if(s||['title','problem','users','value','constraints','owner','requirementsText'].some(key=>meta.session?.draft?.[key]?.trim()))active=true;refresh();},
 onNavigate:navigate,
 onHandoff:()=>{try{if(upstreamDraftDirty)throw Error('请先保存修改后的想法并重新确认。');linked=workspaceHandoff(upstream.getState());entry='idea';active=true;planner.acceptSpec(linked.text,linked.title);navigate('design');toast('需求已确认并带入设计。完善规格后生成开发任务。');}catch(e){toast(e.message);}}
});
planner.clear();planSnapshot=planner.snapshot();booting=false;
document.body.classList.toggle('large-text',large);$('#font-size-button').textContent=large?'标准字号':'大字模式';$('#font-size-button').setAttribute('aria-pressed',String(large));
$('#font-size-button').onclick=()=>{large=!large;document.body.classList.toggle('large-text',large);$('#font-size-button').textContent=large?'标准字号':'大字模式';$('#font-size-button').setAttribute('aria-pressed',String(large));try{localStorage.setItem(PREFS,JSON.stringify({large}));}catch{}};
$('#workspace-settings').onclick=()=>planner.openModelDialog();
$('#workspace-next').onclick=()=>navigate(progress().next);
$('#plan-confirm').onclick=()=>{if(progress().currentSnapshot){navigate('execution');return;}planner.approveDesign();const s=planner.snapshot();if(!s.plan.designApproved||s.dirty)return;planner.publishExecution();if(planner.snapshot().execution)navigate('execution');};
$('#execution-simulate').onclick=()=>planner.toggleSimulation();
$('#execution-verify').onclick=()=>planner.openRealRunDialog();
document.addEventListener('click',e=>{
 const action=e.target.closest('[data-app-action]');if(action){const a=action.dataset.appAction;if(a==='new-idea')startNew('idea');else if(a==='new-design')startNew('design');else if(a==='resume')resume();else navigate(progress().next);return;}
 // The body also has data-page for styling. Only navigation buttons may change pages.
 const nav=e.target.closest('button[data-page],button[data-go]');if(nav){navigate(nav.dataset.page||nav.dataset.go);return;}
});
window.addEventListener('hashchange',()=>navigate(location.hash.slice(1)));

async function checkService(){
 const el=$('#workspace-service');if(!el)return;
 if(location.protocol==='file:'){el.textContent='离线模式';el.title='规则流程可用；模型和代码验证需要本机服务';return;}
 el.textContent='检查连接…';
 try{const health=await requestJson('/api/health');if(health.application!=='se-workflow-prototype')throw Error('服务不匹配');el.textContent='本机服务已连接 · '+health.version;el.title='模型和代码验证可连接本机服务';}
 catch(error){el.textContent='本机服务未连接';el.title=error.message;}
}
function renderEvidence(){
 upstream.show('evidence');
 const s=planSnapshot;if(!s?.generated)return;
 const run=s.realRun;
 $('#upstream-root').innerHTML+='<div class="flow-card"><h2>设计与执行记录</h2><p>任务来源：'+esc(s.plan.generation?.mode==='model'?'真实 PM 模型':'规则生成')+' · 设计修订 D'+esc(s.plan.designRevision)+' · '+s.plan.tasks.length+' 项任务</p>'+s.plan.designHistory.map(h=>'<div class="flow-record"><strong>'+esc(h.title)+'</strong><span>'+esc(h.detail)+'</span><time>'+esc(new Date(h.at).toLocaleString())+'</time></div>').join('')+(run?'<h3>实际代码验证</h3><p>'+esc(run.status)+' · '+esc(run.baseCommit)+' · '+(s.realRunCurrent?'当前计划':'历史计划')+'</p><pre class="flow-evidence">'+esc(run.nodes.map(n=>'['+n.status+'] '+n.command+'\n'+(n.stdout||'')+'\n'+(n.stderr||'')).join('\n\n'))+'</pre>':'<p>当前没有已关联的代码验证结果。</p>')+'</div>';
}
function exportWorkspace(){
 const payload={application:'se-workflow-prototype',version:'4.2.1',exportedAt:new Date().toISOString(),title:title(),entry,linked,upstream:upstream.exportState(),planner:planner.exportState(),realRun:planSnapshot.realRun};
 const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download=title().replace(/[\\/:*?"<>|]/g,'_')+'-流程序流.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('已导出需求、计划、审批记录和验证结果。');
}
$('#workspace-service').onclick=checkService;
$('#workspace-export').onclick=exportWorkspace;

checkService();navigate('overview');
export const workspaceApp={navigate,startNew,resume,upstream,planner,snapshot:()=>({page,entry,active,linked,upstreamState,upstreamDraftDirty,planSnapshot,progress:progress(),hasResume:Boolean(resumeCandidate)})};
