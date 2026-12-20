const reqStages=[
 ['intake','想法输入','G0 · Idea Brief','发起人 / PO','产品想法和边界'],
 ['discussion','多 Agent 讨论','G1 · 讨论纪要','多角色 Agent','讨论过程、分歧与候选方案'],
 ['integration','全局整合','GI · 共识方案','Moderator','整合方案和未解决议题'],
 ['evaluation','独立评价','G2 · 评价报告','评价 Agent','价值、可行性及风险评价'],
 ['approval','人工审批','G3 · 审批记录','PO / 人工','审批结论及修改意见'],
 ['requirements','需求结构化','G4 · PRD','需求 Agent','结构化需求及验收条件'],
 ['confirmation','需求确认','EX · 需求基线','四角色确认','冻结需求基线与设计规格']
];
const runtimeStages=[
 ['task-development','分任务增量开发','逐任务编码、自测与累计回归','DEV','每项任务的可验证版本',4,'development'],
 ['coding','编码 Agent','生成源码与开发测试','DEV','产品源码及开发测试',2,'development'],
 ['agent-test','开发自动测试','失败 → 修复 → 回归','DEV / QA','开发测试报告；最多 3 次修复',4,'development'],
 ['code-review','独立代码审查','审查并生成补充测试','审查 Agent','审查结论及补充测试',2,'acceptance'],
 ['review-test','审查自动测试','回归与审查质量门','QA','开发与审查测试报告',3,'acceptance'],
 ['http-acceptance','HTTP 接口验收','真实业务 API','QA','HTTP 专项验收证据',3,'acceptance'],
 ['browser-acceptance','浏览器自动验收','真实浏览器交互','QA','浏览器断言及验收证据',3,'acceptance'],
 ['agent-package','封装源码交付包','ZIP + 验收证据','交付节点','可下载的源码 ZIP',1,'delivery']
];
const reqIndex=id=>reqStages.findIndex(row=>row[0]===id);
const stateNames={succeeded:'已完成',pending:'待执行',ready:'待开始',running:'进行中',retrying:'重试中',failed:'失败',blocked:'受阻',paused:'已暂停',cancelled:'已取消',waiting_human:'等待审批',rolled_back:'已回滚',available:'可复盘',unknown:'未关联',outdated:'待重新生成'};
const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export function buildWorkflowMap({plan,dirty=false,requirement=null,requirementError='',run=null,hasHistoricalRun=false}={}){
 const groups=[
  {id:'requirements',title:'想法与需求',subtitle:'确定做什么'},
  {id:'planning',title:'设计与编排',subtitle:'确定怎么做'},
  {id:'development',title:'自动研发',subtitle:'编码与多轮修复'},
  {id:'acceptance',title:'质量验收',subtitle:'独立审查与真实测试'},
  {id:'delivery',title:'交付与复盘',subtitle:'产物和证据'}
 ];
 const nodes=[],edges=[];
 const add=(node,deps=[],dashed=false)=>{nodes.push(node);for(const from of deps)edges.push({from,to:node.id,dashed});};
 const source=plan?.requirementsSource;
 const linked=Boolean(source?.caseId&&requirement?.id===source.caseId);
 const confirmed=requirement?.approvals?.baseline?.status==='Confirmed';
 const stage=reqIndex(requirement?.stage);
 reqStages.forEach(([id,title,detail,owner,output],i)=>{
  let status='unknown';
  if(requirement)status=confirmed||i<stage?'succeeded':i===stage?(id==='approval'||id==='confirmation'?'waiting_human':'running'):'pending';
  const gate=requirement?.gates?.find(item=>item.id===detail.split(' · ')[0]);
  add({id:'req-'+id,group:'requirements',title,detail,owner,output,status,workspace:'requirements',
   evidence:requirement?[(requirement.title||''),gate?(gate.passed?'阶段门通过':'阶段门未通过'):'',id==='discussion'?(requirement.agentCompletedAt?'真实模型讨论已记录':'当前需求阶段可能为规则演示；不是模型执行凭证'):'',id==='confirmation'&&confirmed?'基线 '+requirement.baseline:''].filter(Boolean).join(' · '):requirementError||'未找到当前案例；进入需求工作台选择或新建案例。'},i?['req-'+reqStages[i-1][0]]:[]);
 });
 const ready=Boolean(plan&&!dirty);
 const quality=plan?.spec?.quality?.score??0;
 const specOk=ready&&quality>=80;
 const approved=specOk&&Boolean(plan?.designApproved);
 add({id:'spec',group:'planning',title:'设计规格',detail:'G1 · 结构检查',owner:'架构 / 设计 Agent',output:'设计规格与需求映射',status:dirty?'outdated':specOk?'succeeded':plan?'blocked':'pending',workspace:'planning',evidence:plan?'结构检查 '+quality+'%'+(linked?' · 来自需求基线 '+source.baseline:' · 当前规格未与需求案例建立交接关系'):'尚未生成规格'},['req-confirmation'],!linked);
 add({id:'plan',group:'planning',title:'任务编排',detail:'依赖 DAG',owner:'PM Agent',output:'任务清单、依赖和执行计划',status:ready?'succeeded':dirty?'outdated':'pending',workspace:'planning',view:'graph',evidence:plan?(plan.tasks?.length??0)+' 项任务 · '+(plan.generation?.mode==='model'?'真实 PM':'规则生成'):'尚未生成任务'},['spec']);
 add({id:'design-gate',group:'planning',title:'设计确认',detail:'G2 · 人工质量门',owner:'人工负责人',output:'已确认的设计版本',status:approved?'succeeded':specOk?'waiting_human':'pending',workspace:'planning',view:'gates',evidence:approved?'已确认设计 D'+plan.designRevision:'需要通过规格检查并确认设计'},['plan']);
 add({id:'freeze',group:'planning',title:'冻结执行计划',detail:'G3 · 运行快照',owner:'执行引擎',output:'不可变设计与运行记录',status:run?'succeeded':approved?'ready':'pending',workspace:'execute',evidence:run?'实际运行 '+run.id.slice(0,8):hasHistoricalRun?'存在其他设计的历史运行，不计入当前图':'开始真实运行时冻结设计'},['design-gate']);
 if(run?.nodes?.length){
  const ids=new Set(run.nodes.map(n=>n.id));
  const agentic=run.workflowTemplate==='agentic';
  run.nodes.forEach(actual=>{
   const meta=runtimeStages.find(row=>row[0]===actual.kind);
   const deps=(actual.dependsOn||[]).filter(id=>ids.has(id)).map(id=>'run-'+id);
   add({id:'run-'+actual.id,group:agentic?(meta?.[6]||'acceptance'):'development',title:actual.kind==='task-development'?actual.name:meta?.[1]||actual.name,detail:meta?.[2]||actual.command||'真实运行节点',owner:meta?.[3]||'执行引擎',output:meta?.[4]||'执行记录和验证证据',status:actual.status,workspace:'execute',actual,attemptCount:actual.attemptCount??0,maxAttempts:actual.maxAttempts,evidence:actual.exitCode!=null?'退出码 '+actual.exitCode:'实际运行节点'},deps.length?deps:['freeze']);
  });
 }else{
  const preview=runtimeStages.filter(row=>row[0]!=='task-development');
  preview.forEach(([id,title,detail,owner,output,maxAttempts,group],i)=>add({id:'preview-'+id,group,title:id==='coding'?'分任务增量开发':title,detail:id==='coding'?'依赖顺序 · 独立自测与累计回归':detail,owner,output,status:'pending',workspace:'execute',maxAttempts,evidence:'流程预览，尚未创建真实运行'},[i?'preview-'+preview[i-1][0]:'freeze']));
 }
 const runtime=nodes.filter(n=>n.id.startsWith('run-')||n.id.startsWith('preview-'));
 const sinks=runtime.filter(n=>!edges.some(e=>e.from===n.id&&runtime.some(r=>r.id===e.to))).map(n=>n.id);
 const finished=run&&['succeeded','failed','cancelled','rolled_back'].includes(run.status);
 add({id:'retro',group:'delivery',title:'观测与复盘',detail:'事件回放 · 验收证据',owner:'观测引擎 / 人工',output:'运行日志、指标、追踪证据与复盘',status:finished?'available':run?'running':'pending',workspace:'observability',evidence:run?'运行状态：'+(stateNames[run.status]||run.status):'开始运行后可观测与回放'},sinks);
 return {groups:groups.filter(g=>nodes.some(n=>n.group===g.id)),nodes,edges,linked,run,requirement,hasHistoricalRun};
}
export function mountWorkflowMap(host,{navigate,refresh}){
 let data=null,selected='',observer=null,scale=1;
 host.innerHTML='<div class="wf-summary" id="wf-summary"></div><div class="wf-layout"><div class="wf-board"><div class="wf-board-toolbar"><div class="wf-legend"><span><i class="wf-dot succeeded"></i>已完成</span><span><i class="wf-dot running"></i>进行中</span><span><i class="wf-dot waiting_human"></i>待确认</span><span><i class="wf-dot failed"></i>失败/受阻</span><span><i class="wf-dot pending"></i>未执行</span></div><div class="wf-tools"><div class="wf-zoom" role="group" aria-label="画布缩放"><button type="button" title="缩小" aria-label="缩小" data-wf-zoom="out">−</button><span data-wf-scale>100%</span><button type="button" title="放大" aria-label="放大" data-wf-zoom="in">+</button><button type="button" data-wf-zoom="fit">适应屏幕</button><button type="button" data-wf-zoom="reset">重置</button></div><button class="wf-refresh" type="button" data-wf-refresh>刷新 ↻</button></div></div><div class="wf-scroll"><div class="wf-canvas"><svg class="wf-edges" aria-hidden="true"></svg><div class="wf-lanes"></div></div></div><div class="wf-board-foot">虚线表示独立规格入口，未建立需求交接关系。点击任意节点查看详情。</div></div><aside class="wf-inspector" aria-label="节点详情"></aside></div>';
 const summary=host.querySelector('.wf-summary'),lanes=host.querySelector('.wf-lanes'),canvas=host.querySelector('.wf-canvas'),svg=host.querySelector('.wf-edges'),inspector=host.querySelector('.wf-inspector');
 function draw(){
  if(!data||!canvas.clientWidth)return;
  const base=canvas.getBoundingClientRect(),w=canvas.clientWidth,h=canvas.clientHeight;
  const ratio=base.width/canvas.offsetWidth||1;
  svg.setAttribute('viewBox','0 0 '+w+' '+h);
  const rects=new Map([...lanes.querySelectorAll('[data-wf-node]')].map(el=>{const r=el.getBoundingClientRect();return [el.dataset.wfNode,{x:(r.left-base.left)/ratio,y:(r.top-base.top)/ratio,w:r.width/ratio,h:r.height/ratio}]}));
  const byId=new Map(data.nodes.map(n=>[n.id,n]));
  const paths=data.edges.map(e=>{
   const a=rects.get(e.from),b=rects.get(e.to);if(!a||!b)return '';
   const color=byId.get(e.from)?.status==='succeeded'?'#51a898':'#a4b7b9';
   let d;
   if(Math.abs(a.y-b.y)<4){const forward=b.x>a.x;const x1=a.x+(forward?a.w:0),x2=b.x+(forward?0:b.w),y=a.y+a.h/2;d='M '+x1+' '+y+' H '+x2;}
   else {const x1=a.x+a.w/2,x2=b.x+b.w/2,y1=a.y+a.h,y2=b.y,gap=y2-y1;
    const mid=y1+Math.max(8,gap/2);d='M '+x1+' '+y1+' V '+mid+' H '+x2+' V '+y2;}
   return '<path d="'+d+'" fill="none" stroke="'+color+'" stroke-width="1.7" '+(e.dashed?'stroke-dasharray="5 5"':'')+' marker-end="url(#wf-arrow)"/>';
  }).join('');
  svg.innerHTML='<defs><marker id="wf-arrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6 Z" fill="#819b9d"/></marker></defs>'+paths;
 }
 function setScale(value){
  const scroll=host.querySelector('.wf-scroll');
  scale=Math.max(.5,Math.min(1.5,value));
  canvas.style.width=Math.max(700,scroll.clientWidth)+'px';canvas.style.zoom=String(scale);
  host.querySelector('[data-wf-scale]').textContent=Math.round(scale*100)+'%';
  draw();requestAnimationFrame(draw);
 }
 function detail(){
  const n=data?.nodes.find(node=>node.id===selected);if(!n){inspector.innerHTML='';return;}
  const deps=data.edges.filter(e=>e.to===n.id).map(e=>data.nodes.find(item=>item.id===e.from)?.title).filter(Boolean);
  const log=n.actual?[n.actual.stdout,n.actual.stderr].filter(Boolean).join('\n').slice(-6000):'';
  inspector.innerHTML='<div class="wf-inspector-top"><span>节点详情</span><span class="wf-state '+esc(n.status)+'">'+esc(stateNames[n.status]||n.status)+'</span></div><h3>'+esc(n.title)+'</h3><p class="wf-description">'+esc(n.detail)+'</p><dl><dt>负责角色</dt><dd>'+esc(n.owner)+'</dd><dt>前置依赖</dt><dd>'+esc(deps.join('、')||'无（流程起点）')+'</dd><dt>预期产出</dt><dd>'+esc(n.output)+'</dd><dt>当前证据</dt><dd>'+esc(n.evidence||'暂无')+'</dd>'+(n.maxAttempts?'<dt>尝试次数</dt><dd>'+esc(n.attemptCount==null?'最多 '+n.maxAttempts+' 次':n.attemptCount+' / '+n.maxAttempts+' 次')+'</dd>':'')+'</dl>'+(log?'<details class="wf-node-log"><summary>节点运行日志</summary><pre>'+esc(log)+'</pre></details>':'')+'<button type="button" class="button primary wf-open" data-wf-open>进入'+({requirements:'需求工作台',planning:'设计与编排',execute:'执行与测试',observability:'观测与复盘'}[n.workspace])+' →</button>';
 }
 function render(next){
  data=next;
  const prev=host.querySelector('.wf-scroll').scrollLeft;
  if(!data.nodes.some(n=>n.id===selected))selected=(data.nodes.find(n=>['running','waiting_human','failed','retrying'].includes(n.status))||data.nodes[0])?.id;
  const live=data.run,actuals=data.nodes.filter(n=>n.actual),passed=actuals.filter(n=>n.status==='succeeded').length;
  summary.innerHTML='<div><h2>'+esc(next.planTitle||'当前项目')+'</h2><p>'+esc(data.requirement?(data.linked?'需求已交接：':'参考需求案例：')+data.requirement.title:'未关联需求案例')+'</p></div><div class="wf-summary-right"><span class="wf-live '+(live?'has-run':'')+'">'+(live?esc(stateNames[live.status]||live.status)+' · '+passed+'/'+actuals.length+' 真实节点通过':'流程预览 · 尚无当前设计运行')+'</span><button type="button" class="button secondary" data-wf-execute>执行与测试 →</button></div>';
  lanes.innerHTML=data.groups.map(group=>{
   const items=data.nodes.filter(n=>n.group===group.id),done=items.filter(n=>n.status==='succeeded').length;
   return '<section class="wf-lane"><header><h3>'+esc(group.title)+'</h3><p>'+esc(group.subtitle)+'</p><span>'+done+'/'+items.length+' 完成</span></header><div class="wf-node-grid">'+items.map((n,i)=>{
    const row=Math.floor(i/4),col=row%2?4-i%4:i%4+1;
    return '<button type="button" class="wf-node '+esc(n.status)+(n.id===selected?' selected':'')+'" data-wf-node="'+esc(n.id)+'" aria-pressed="'+(n.id===selected)+'" style="grid-column:'+col+';grid-row:'+(row+1)+'"><span class="wf-node-state"><i></i>'+esc(stateNames[n.status]||n.status)+'</span><strong>'+esc(n.title)+'</strong><small>'+esc(n.detail)+'</small></button>';
   }).join('')+'</div></section>';
  }).join('');
  host.querySelector('.wf-scroll').scrollLeft=prev;
  detail();setScale(scale);
 }
 host.addEventListener('click',event=>{
  const item=event.target.closest('[data-wf-node]');
  if(item){selected=item.dataset.wfNode;for(const el of lanes.querySelectorAll('[data-wf-node]')){const active=el.dataset.wfNode===selected;el.classList.toggle('selected',active);el.setAttribute('aria-pressed',String(active));}detail();return;}
  const zoom=event.target.closest('[data-wf-zoom]');
  if(zoom){const action=zoom.dataset.wfZoom;
   if(action==='fit'){const scroll=host.querySelector('.wf-scroll');const available=Math.max(280,window.innerHeight-Math.max(200,scroll.getBoundingClientRect().top)-52);setScale(Math.min(1,scroll.clientWidth/Math.max(700,scroll.clientWidth),available/canvas.offsetHeight));}
   else setScale(action==='reset'?1:scale+(action==='in'?.1:-.1));return;}
  if(event.target.closest('[data-wf-refresh]')){refresh();return;}
  if(event.target.closest('[data-wf-execute]')){navigate('execute');return;}
  if(event.target.closest('[data-wf-open]')){const n=data?.nodes.find(node=>node.id===selected);if(n)navigate(n.workspace,n.view);}
 });
 if(typeof ResizeObserver!=='undefined'){observer=new ResizeObserver(draw);observer.observe(canvas);window.addEventListener('resize',()=>{if(host.clientWidth)setScale(scale);});}
 return {render};
}
