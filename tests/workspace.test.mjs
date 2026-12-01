import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { createDom } from './support/dom.mjs';
import { workspaceProgress } from '../dist/workspace-state.mjs';
const html=await readFile(new URL('../offline.html',import.meta.url),'utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
function boot(seed){
 const dom=createDom(html);if(seed)for(const [key,value]of seed)dom.storage.set(key,value);
 const context=vm.createContext(dom.sandbox);vm.runInContext(script.replace(/\}\)\(\);\s*$/,'globalThis.app=__modules["app"].workspaceApp;})();'),context,{filename:'manual-workspace-inline.js'});
 return {...dom,app:context.app};
}
function action(ui,name){const el=ui.document.querySelector('[data-flow-action="'+name+'"]');assert.ok(el,'Missing action '+name);el.click();}
function set(ui,id,value){const el=ui.document.querySelector('#'+id);assert.ok(el,'Missing field '+id);el.value=value;el.dispatchEvent({type:'input',target:el});}
function check(ui,id){const el=ui.document.querySelector('#'+id);assert.ok(el,'Missing checkbox '+id);el.checked=true;}
function approval(ui,sample='campus'){
 ui.app.startNew('idea');action(ui,'sample-'+sample);
 assert.equal(ui.app.snapshot().progress.completed,0);
 action(ui,'save-idea');assert.equal(ui.app.snapshot().page,'discussion');
 action(ui,'build-proposal');
 set(ui,'review-tech','技术负责人 A');set(ui,'review-po','产品负责人 B');action(ui,'review-proposal');
 set(ui,'evaluation-reviewer','复核人 C');set(ui,'evaluation-evidence','已逐项核对案例的范围、风险与验收边界');check(ui,'evaluation-checked');action(ui,'review-evaluation');
 assert.equal(ui.app.snapshot().upstreamState.stage,'approval');
}
function design(ui,sample='campus'){
 approval(ui,sample);set(ui,'solution-approver','审批人 D');set(ui,'solution-result','批准');action(ui,'approve-solution');
 assert.equal(ui.app.snapshot().page,'requirements');
 check(ui,'requirements-checked');action(ui,'review-requirements');
 for(const [key,name]of Object.entries({po:'产品负责人 B',tech:'技术负责人 A',qa:'测试负责人 E',user:'用户代表 F'}))set(ui,'baseline-'+key,name);
 check(ui,'baseline-checked');action(ui,'confirm-baseline');
 assert.equal(ui.app.snapshot().page,'design');
}
test('single entry contains valid IDs and labels with no iframe or network dependency',()=>{
 const {document}=createDom(html),ids=document.querySelectorAll('[id]').map(e=>e.id);
 assert.equal(ids.length,new Set(ids).size);
 for(const label of document.querySelectorAll('[for]'))assert.ok(document.querySelector('#'+label.getAttribute('for')));
 assert.equal(document.querySelectorAll('iframe').length,0);assert.doesNotMatch(html,/<script[^>]*src=|<link[^>]*stylesheet|type="module"/);
 assert.equal(document.querySelectorAll('[data-flow-action="auto-demo"]').length,0);
});
test('old completed records are not automatically treated as a new completed workflow',()=>{
 const seed=new Map([['se-workflow-classroom1-v2',JSON.stringify({state:{stage:'confirmation',approvals:{baseline:{status:'Confirmed'}}}})],['se-workflow-prototype-v5',JSON.stringify({generated:true})]]);
 const ui=boot(seed),s=ui.app.snapshot();assert.equal(s.progress.completed,0);assert.equal(s.upstreamState,null);assert.equal(s.planSnapshot.generated,false);
 assert.equal(ui.document.querySelector('#p-spec-editor').value,'');
 assert.equal(ui.app.navigate('plan'),false);assert.equal(ui.app.snapshot().page,'overview');
 for(const [key,value]of seed)assert.equal(ui.storage.get(key),value);
});
test('filling a sample only fills the idea, and future pages cannot advance the workflow',()=>{
 const ui=boot();ui.app.startNew('idea');action(ui,'sample-campus');
 assert.equal(ui.app.snapshot().upstreamState,null);assert.equal(ui.app.snapshot().progress.completed,0);
 assert.equal(ui.app.navigate('discussion'),false);assert.equal(ui.app.navigate('design'),false);
 action(ui,'save-idea');assert.equal(ui.app.snapshot().upstreamState.stage,'discussion');
 assert.equal(ui.app.snapshot().progress.completed,1);
 assert.equal(ui.app.snapshot().upstreamState.approvals.proposal.result,'待审批');
 assert.ok(ui.app.snapshot().upstreamState.evaluationReports.every(r=>r.secondCheckRecord===null));
});
test('candidate review and evaluation require explicit names, evidence and confirmation',()=>{
 const ui=boot();ui.app.startNew('idea');action(ui,'sample-campus');action(ui,'save-idea');action(ui,'build-proposal');
 action(ui,'review-proposal');assert.equal(ui.app.snapshot().upstreamState.stage,'integration');
 assert.match(ui.document.querySelector('#flow-error').textContent,/填写/);
 set(ui,'review-tech','技术 A');set(ui,'review-po','产品 B');action(ui,'review-proposal');
 action(ui,'review-evaluation');assert.equal(ui.app.snapshot().upstreamState.stage,'evaluation');
 assert.equal(ui.app.snapshot().upstreamState.approvals.proposal.result,'待审批');
 assert.equal(ui.app.navigate('requirements'),false);
});
test('rejection remains in approval and does not unlock or silently approve requirements',()=>{
 const ui=boot();approval(ui);set(ui,'solution-approver','审批人');set(ui,'solution-result','退回修改');action(ui,'approve-solution');
 assert.equal(ui.app.snapshot().upstreamState.approvals.proposal.result,'退回修改');
 assert.equal(ui.app.snapshot().page,'discussion');assert.equal(ui.app.snapshot().progress.statuses.discussion,'current');
 assert.equal(ui.app.navigate('requirements'),false);
 assert.equal(ui.app.snapshot().upstreamState.approvals.baseline.status,'待确认');
});
test('manual Web and CLI paths hand off, generate tasks and enter execution without downloads',async()=>{
 for(const sample of ['campus','cli']){
  const ui=boot();design(ui,sample);assert.ok(ui.app.snapshot().linked);assert.equal(ui.document.downloads,0);
  assert.equal(ui.app.planner.snapshot().generated,false);await ui.app.planner.generate();
  assert.equal(ui.app.snapshot().page,'plan');assert.equal(ui.app.planner.snapshot().generated,true);
  if(sample==='cli')assert.equal(ui.app.planner.snapshot().plan.tasks.some(t=>['frontend','backend'].includes(t.kind)),false);
  ui.document.querySelector('#plan-confirm').click();assert.equal(ui.app.snapshot().page,'execution');
  assert.equal(ui.app.snapshot().progress.completed,5);assert.equal(ui.app.snapshot().progress.currentSnapshot,true);
  const snapshot=structuredClone(ui.app.planner.snapshot());snapshot.execution.status='completed';
  const progress=workspaceProgress(ui.app.snapshot().upstreamState,snapshot,ui.app.snapshot().linked);
  assert.equal(progress.simulationComplete,true);assert.equal(progress.stages.execution,false);
 }
});
test('baseline confirmation does not fill missing signers or skip the requirement check',()=>{
 const ui=boot();approval(ui);set(ui,'solution-approver','审批人');set(ui,'solution-result','批准');action(ui,'approve-solution');
 action(ui,'review-requirements');assert.equal(ui.app.snapshot().upstreamState.stage,'requirements');
 check(ui,'requirements-checked');action(ui,'review-requirements');
 action(ui,'confirm-baseline');assert.equal(ui.app.snapshot().page,'requirements');assert.equal(ui.app.snapshot().linked,null);
 assert.equal(ui.app.snapshot().upstreamState.approvals.baseline.status,'待确认');
});
test('modifying the idea invalidates downstream status and requires a new review cycle',async()=>{
 const ui=boot();design(ui);await ui.app.planner.generate();ui.document.querySelector('#plan-confirm').click();
 const oldId=ui.app.snapshot().upstreamState.id;ui.app.navigate('idea');set(ui,'idea-title','新的产品范围');
 assert.equal(ui.app.snapshot().progress.completed,0);
 assert.equal(ui.app.planner.snapshot().dirty,true);
 assert.equal(ui.app.navigate('execution'),false);
 set(ui,'idea-requirementsText','登记物品 | 记录物品名称和编号 | 登记后按编号查到同名物品');
 action(ui,'save-idea');assert.equal(ui.app.snapshot().upstreamState.stage,'discussion');
 assert.notEqual(ui.app.snapshot().upstreamState.id,oldId);
 assert.equal(ui.app.snapshot().upstreamState.approvals.proposal.result,'待审批');
});
test('starting at design labels upstream stages as not traversed instead of completed',()=>{
 const ui=boot();ui.app.startNew('design');const p=ui.app.snapshot().progress;
 for(const key of ['idea','discussion','requirements'])assert.equal(p.statuses[key],'skipped');
 assert.equal(p.completed,0);assert.equal(p.total,3);assert.equal(ui.app.snapshot().page,'design');
 assert.equal(ui.app.navigate('plan'),false);assert.equal(ui.app.planner.snapshot().draft,'');
});
test('saved progress resumes only after a deliberate continue action and font preference persists',async()=>{
 const first=boot();design(first);await first.app.planner.generate();first.document.querySelector('#font-size-button').click();
 const second=boot(first.storage);assert.equal(second.app.snapshot().progress.completed,0);assert.equal(second.app.snapshot().hasResume,true);
 assert.ok(second.document.body.classList.contains('large-text'));assert.equal(second.app.snapshot().upstreamState,null);
 const continueButton=second.document.querySelector('[data-app-action="resume"]');assert.ok(continueButton);continueButton.click();
 assert.equal(second.app.snapshot().page,'plan');assert.ok(second.app.snapshot().linked);assert.equal(second.app.planner.snapshot().generated,true);
});

test('editing a task preserves its ID and dependencies and requires confirmation again',async()=>{
 const ui=boot();ui.app.startNew('design');ui.app.planner.acceptSpec((await import('../dist/engine.mjs')).SAMPLES.campus.text,'预约');await ui.app.planner.generate();
 const before=structuredClone(ui.app.planner.snapshot().plan),task=before.tasks.at(-1);
 ui.document.querySelector('[data-task="'+task.id+'"]').click();
 const form=ui.document.querySelector('#p-task-form');assert.equal(form.dataset.taskId,task.id);
 set(ui,'p-edit-hours',String(task.hours+2));form.dispatchEvent({type:'submit',target:form});
 const after=ui.app.planner.snapshot().plan;assert.equal(after.tasks.find(t=>t.id===task.id).hours,task.hours+2);
 assert.deepEqual(Array.from(after.tasks.find(t=>t.id===task.id).deps),Array.from(task.deps));
 assert.equal(after.designRevision,before.designRevision+1);assert.equal(after.designApproved,false);
});
test('unfinished idea drafts survive reload without advancing or silently approving',()=>{
 const first=boot();first.app.startNew('idea');set(first,'idea-title','图书借阅');set(first,'idea-problem','希望把借书登记和归还情况放到同一个地方');
 const second=boot(first.storage);assert.equal(second.app.snapshot().hasResume,true);second.app.resume();
 assert.equal(second.document.querySelector('#idea-title').value,'图书借阅');assert.equal(second.app.snapshot().upstreamState,null);assert.equal(second.app.snapshot().progress.completed,0);
});
test('unfinished design draft restores its settings and chosen generation mode',()=>{
 const first=boot();first.app.startNew('design');set(first,'p-spec-editor','# 尚未完成的设计');
 const el=first.document.querySelector('#p-concurrency');el.value='6';el.dispatchEvent({type:'change',target:el});
 const mode=first.document.querySelector('#p-pm-mode');mode.value='model';mode.dispatchEvent({type:'change',target:mode});
 const second=boot(first.storage);second.app.resume();assert.equal(second.app.planner.snapshot().generated,false);
 assert.equal(second.document.querySelector('#p-concurrency').value,'6');assert.equal(second.document.querySelector('#p-pm-mode').value,'model');assert.equal(second.app.planner.snapshot().draft,'# 尚未完成的设计');
});
test('reviewer drafts are preserved while switching pages and restoring the session',()=>{
 const first=boot();first.app.startNew('idea');action(first,'sample-campus');action(first,'save-idea');action(first,'build-proposal');set(first,'review-tech','正在填写的技术负责人');
 first.app.navigate('evidence');first.app.navigate('discussion');assert.equal(first.document.querySelector('#review-tech').value,'正在填写的技术负责人');
 const second=boot(first.storage);second.app.resume();assert.equal(second.document.querySelector('#review-tech').value,'正在填写的技术负责人');assert.equal(second.app.snapshot().upstreamState.stage,'integration');
});
test('model settings can open from the overview without changing the workflow',async()=>{
 const ui=boot();ui.document.querySelector('#workspace-settings').click();await Promise.resolve();
 assert.equal(ui.document.querySelector('#p-model-dialog').open,true);assert.equal(ui.app.snapshot().page,'overview');assert.equal(ui.app.snapshot().progress.completed,0);
 assert.equal(ui.document.querySelector('#planner-root').hidden,false);assert.match(ui.document.querySelector('#p-model-status').textContent,/离线/);
});
test('new plans cannot inherit a previous execution even with identical text and revision',async()=>{
 const ui=boot();design(ui);await ui.app.planner.generate();ui.document.querySelector('#plan-confirm').click();const old=ui.app.planner.snapshot().plan.generationId;
 ui.app.navigate('design');await ui.app.planner.generate();assert.notEqual(ui.app.planner.snapshot().plan.generationId,old);
 ui.app.planner.approveDesign();assert.equal(ui.app.snapshot().progress.currentSnapshot,false);
});
test('late PM replies cannot populate a newly created workflow',async()=>{
 const ui=boot();ui.sandbox.location.protocol='http:';ui.sandbox.location.hostname='127.0.0.1';ui.app.startNew('design');
 ui.app.planner.acceptSpec((await import('../dist/engine.mjs')).SAMPLES.campus.text,'预约');
 const mode=ui.document.querySelector('#p-pm-mode');mode.value='model';mode.dispatchEvent({type:'change',target:mode});
 let finish;ui.sandbox.fetch=()=>new Promise(resolve=>finish=resolve);const pending=ui.app.planner.generate();
 ui.app.startNew('idea');finish({ok:true,text:async()=>JSON.stringify({plan:{},planning:{}})});await pending;
 assert.equal(ui.app.snapshot().page,'idea');assert.equal(ui.app.planner.snapshot().generated,false);assert.equal(ui.app.planner.snapshot().busy,false);
});
test('verification only completes the matching version and never a historical run',async()=>{
 const ui=boot();design(ui);await ui.app.planner.generate();ui.document.querySelector('#plan-confirm').click();
 const base=ui.app.snapshot(),p=structuredClone(ui.app.planner.snapshot());p.realRun={status:'succeeded'};p.realRunCurrent=false;
 assert.equal(workspaceProgress(base.upstreamState,p,base.linked).stages.execution,false);
 p.realRunCurrent=true;assert.equal(workspaceProgress(base.upstreamState,p,base.linked).stages.execution,true);
 p.execution.plan.generationId='old-generation';assert.equal(workspaceProgress(base.upstreamState,p,base.linked).stages.execution,false);
});
test('custom products require explicit scope and do not acquire sample business rules',()=>{
 const ui=boot();ui.app.startNew('idea');
 for(const [key,val]of Object.entries({title:'图书借阅',owner:'项目负责人',problem:'借书登记分散在多张表中，归还情况无法统一核对',users:'图书管理员',value:'统一核对借还记录',requirementsText:'登记借出 | 同一本书不能重复借出 | 重复借出时报冲突且不增加记录'}))set(ui,'idea-'+key,val);
 action(ui,'save-idea');const s=ui.app.snapshot().upstreamState;assert.ok(s);assert.equal(s.requirements.length,1);assert.equal(s.requirements[0].title,'登记借出');assert.doesNotMatch(JSON.stringify(s),/校园身份|实验室|CSV/);
});

test('invalid historical state reports a recoverable error without breaking navigation',()=>{
 const ui=boot(new Map([['se-workflow-workspace-v41',JSON.stringify({schemaVersion:41,active:true,upstream:{state:{invalid:true}},planner:{}})]]));
 assert.doesNotThrow(()=>ui.app.resume());assert.equal(ui.app.snapshot().page,'overview');ui.app.startNew('idea');assert.equal(ui.app.snapshot().page,'idea');
});
test('incomplete custom designs remain in design with actionable diagnostics',async()=>{
 const ui=boot();ui.app.startNew('design');ui.app.planner.acceptSpec('# 未完成设计\n## 产品目标\n处理数据\n## 功能需求\nR01 读取：读取文件','草稿');await ui.app.planner.generate();
 assert.equal(ui.app.snapshot().page,'design');assert.equal(ui.app.planner.snapshot().generated,false);assert.match(ui.document.querySelector('#p-input-error').textContent,/尚未补齐/);
});

test('a custom product passes explicit approvals and hands off its own draft design',async()=>{
 const ui=boot();ui.app.startNew('idea');
 for(const [key,val]of Object.entries({title:'图书借阅',owner:'负责人',problem:'借阅记录分散且归还状态不能及时核对，影响库存准确性',users:'图书管理员',value:'统一登记和核对借还记录',requirementsText:'登记借出 | 同一本书不能重复借出 | 重复借出报冲突且不增加记录'}))set(ui,'idea-'+key,val);
 action(ui,'save-idea');action(ui,'build-proposal');set(ui,'review-tech','技术');set(ui,'review-po','产品');action(ui,'review-proposal');
 set(ui,'evaluation-reviewer','复核');set(ui,'evaluation-evidence','已核对当前借阅规则与可观察的验收条件');check(ui,'evaluation-checked');action(ui,'review-evaluation');
 set(ui,'solution-approver','审批');set(ui,'solution-result','批准');action(ui,'approve-solution');
 check(ui,'requirements-checked');action(ui,'review-requirements');for(const role of ['po','tech','qa','user'])set(ui,'baseline-'+role,role+'确认人');check(ui,'baseline-checked');action(ui,'confirm-baseline');
 assert.equal(ui.app.snapshot().page,'design');assert.match(ui.app.planner.snapshot().draft,/登记借出/);assert.doesNotMatch(ui.app.planner.snapshot().draft,/实验室|CSV/);
 await ui.app.planner.generate();assert.equal(ui.app.snapshot().page,'design');assert.equal(ui.app.planner.snapshot().generated,false);assert.match(ui.document.querySelector('#p-input-error').textContent,/待补充/);
});
test('restored verification references refresh the server result and keep version binding',async()=>{
 const first=boot();design(first);await first.app.planner.generate();first.document.querySelector('#plan-confirm').click();
 const stored=JSON.parse(first.storage.get('se-workflow-workspace-v41'));
 stored.planner.realRunBinding={id:'fixture-run',designId:'fixture-design',workspaceId:'fixture-workspace',key:JSON.stringify([stored.planner.baseline,stored.planner.plan.generationId,stored.planner.plan.designRevision,stored.planner.execution.id])};
 const ui=boot(new Map([['se-workflow-workspace-v41',JSON.stringify(stored)]]));ui.sandbox.location.protocol='http:';
 ui.sandbox.fetch=async()=>({ok:true,text:async()=>JSON.stringify({id:'fixture-run',designId:'fixture-design',status:'succeeded',nodes:[]})});
 ui.app.resume();for(let i=0;i<8;i++)await Promise.resolve();
 assert.equal(ui.app.planner.snapshot().realRunCurrent,true);assert.equal(ui.app.snapshot().progress.stages.execution,true);
 assert.equal(ui.app.snapshot().page,'execution');
});

test('clicking idea fields and their labels never recreates the form',()=>{
 const ui=boot();ui.app.startNew('idea');
 assert.equal(ui.document.body.getAttribute('data-page'),'idea');
 for(const id of ['idea-owner','idea-title','idea-problem','idea-users','idea-value','idea-constraints','idea-requirementsText']){
  const input=ui.document.querySelector('#'+id);input.focus();input.click();
  assert.ok(ui.document.querySelector('#'+id)===input,id+' must keep its DOM node after click');
  const label=ui.document.querySelector('[for="'+id+'"]');label.click();
  assert.ok(ui.document.querySelector('#'+id)===input,id+' must survive a label click');
  assert.equal(ui.app.snapshot().page,'idea');
 }
});
test('delivery dropdown remains attached while opening and selecting an option',()=>{
 const ui=boot();ui.app.startNew('idea');const select=ui.document.querySelector('#idea-deliverable');
 select.click();assert.ok(ui.document.querySelector('#idea-deliverable')===select);
 select.value='cli';select.dispatchEvent({type:'change',target:select});select.click();
 assert.ok(ui.document.querySelector('#idea-deliverable')===select);assert.equal(select.value,'cli');
 assert.equal(ui.app.upstream.snapshot().draft.deliverable,'cli');
});
test('actual navigation buttons still switch stages after editing a field',()=>{
 const ui=boot();ui.app.startNew('idea');set(ui,'idea-owner','负责人');
 ui.document.querySelector('[data-page="overview"]').click();assert.equal(ui.app.snapshot().page,'overview');
 ui.document.querySelector('[data-page="idea"]').click();assert.equal(ui.app.snapshot().page,'idea');
 assert.equal(ui.document.querySelector('#idea-owner').value,'负责人');
});
