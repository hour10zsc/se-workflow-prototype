import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { OrchestratorStore } from '../server/db.mjs';
import { Classroom1OnlineService } from '../server/classroom1-online.mjs';
import { runAgentDiscussion } from '../server/agent-discussion.mjs';
import { getDiscussionView, renderDiscussionView, discussionRunMinutes } from '../dist/discussion-view.mjs';

test('rule discussion previews are explicitly labelled and export the candidate notes specification',()=>{
  const store=new OrchestratorStore(mkdtempSync(path.join(tmpdir(),'c1-discussion-view-')));
  try{
    const state=new Classroom1OnlineService(store).create();
    const v=getDiscussionView(state,{roundIndex:0});
    assert.equal(v.real,false);
    assert.equal(v.phases.length,4);
    assert.equal(v.agents.length,0);
    assert.equal(v.requirements.length,4);
    assert.equal(v.modules.length,3);
    assert.match(renderDiscussionView(v),/暂无实际讨论记录/);
    assert.match(renderDiscussionView(v),/最多 5 轮/);
    assert.doesNotMatch(renderDiscussionView(v),/第 3 轮|DEV \/ UX|下载纪要/);
    assert.match(renderDiscussionView(v),/讨论产出/);
    const md=discussionRunMinutes(state);
    assert.match(md,/规则演示（非真实模型讨论）/);
    assert.match(md,/关键词搜索/);
    assert.match(md,/验收标准/);
    assert.match(md,/第 3 轮/);
  }finally{store.close();}
});

test('new online case defaults to personal notes without changing stored campus cases',()=>{
  const store=new OrchestratorStore(mkdtempSync(path.join(tmpdir(),'c1-notes-sample-')));
  try{
    const service=new Classroom1OnlineService(store);
    const campus=service.create({sample:'campus'});
    const notes=service.create();
    assert.equal(notes.title,'个人笔记记录系统');
    assert.equal(notes.requirements.length,4);
    assert.equal(notes.modules.length,3);
    assert.equal(service.get(campus.id).title,'校园实验室预约');
    assert.equal(service.list().length,2);
  }finally{store.close();}
});

test('mini calculator preset creates a separate Web case with arithmetic requirements and modules',()=>{
  const store=new OrchestratorStore(mkdtempSync(path.join(tmpdir(),'c1-calculator-sample-')));
  try{
    const service=new Classroom1OnlineService(store);
    const notes=service.create();
    const calc=service.create({sample:'mini-calculator'});
    assert.equal(calc.title,'迷你计算器');
    assert.equal(calc.idea.deliverable,'web');
    assert.match(calc.idea.constraints,/零第三方依赖/);
    assert.deepEqual(calc.requirements.map(r=>r.title),['四则运算','输入校验与错误反馈','网页计算与清空']);
    assert.deepEqual(calc.modules.map(m=>m.id),['M01','M02','M03']);
    assert.equal(calc.modules[2].deps[0],'M02');
    assert.equal(service.get(notes.id).title,'个人笔记记录系统');
  }finally{store.close();}
});

test('个人记事本已加入快速填充：独立案例可完成全流程并交接为有效设计规格',async()=>{
  const store=new OrchestratorStore(mkdtempSync(path.join(tmpdir(),'c1-notepad-sample-')));
  try{
    const service=new Classroom1OnlineService(store);
    const pad=service.create({sample:'simple-notepad'});
    assert.equal(pad.title,'个人记事本');
    assert.equal(pad.idea.type,'standard');
    assert.equal(pad.idea.deliverable,'web');
    assert.match(pad.idea.problem,/零散想法和待办/);
    assert.deepEqual(pad.requirements.map(item=>item.title),['新建与查看记事','编辑与删除记事','搜索与本地保存']);
    assert.deepEqual(pad.modules.map(item=>item.id),['M01','M02','M03']);
    assert.equal(pad.modules[0].name,'记事模型与本地存储');
    assert.match(pad.requirements[2].rule,/不区分大小写/);
    assert.match(pad.requirements[2].rule,/重启后仍可读回/);
    const result=service.auto(pad.id,{approver:'产品负责人乙',po:'产品负责人乙',tech:'技术负责人甲',qa:'测试负责人丙',user:'用户代表丁'});
    assert.equal(result.state.approvals.baseline.status,'Confirmed');
    assert.equal(result.state.summary.gatePassed,7);
    const spec=service.designSpec(pad.id);
    assert.match(spec,/个人记事本设计规格/);
    assert.match(spec,/R03 搜索与本地保存/);
    assert.doesNotMatch(spec,/实验室预约|校园身份|个人笔记记录系统/);
    const {parseSpec,decompose}=await import('../dist/engine.mjs');
    const parsed=parseSpec(spec);
    assert.equal(parsed.quality.score,100);
    assert.equal(parsed.requirements.length,3);
    assert.equal(parsed.design.modules.length,3);
    assert.ok(decompose(parsed).tasks.length>=3);
  }finally{store.close();}
});

test('online classroom1 creates persistent cases and summaries', () => {
  const dir=mkdtempSync(path.join(tmpdir(),'c1-online-test-'));
  const store=new OrchestratorStore(dir);
  const service=new Classroom1OnlineService(store);
  const created=service.create({sample:'campus',title:'在线校园预约案例'});
  assert.match(created.id,/^C1-/);
  assert.equal(created.summary.stage,'intake');
  assert.equal(created.summary.gateTotal,7);
  assert.equal(created.summary.requirements,4);
  assert.equal(service.list().length,1);
  store.close();
  const reopened=new OrchestratorStore(dir);
  const saved=new Classroom1OnlineService(reopened).get(created.id);
  assert.equal(saved.title,'在线校园预约案例');
  reopened.close();
});

test('online classroom1 auto run reaches confirmed baseline and exports artifacts', () => {
  const store=new OrchestratorStore(mkdtempSync(path.join(tmpdir(),'c1-online-auto-')));
  const service=new Classroom1OnlineService(store);
  const created=service.create({sample:'campus',title:'在线自动案例'});
  const result=service.auto(created.id,{approver:'PO',po:'PO',tech:'技术负责人',qa:'测试负责人',user:'用户代表'});
  assert.equal(result.state.stage,'confirmation');
  assert.equal(result.state.approvals.baseline.status,'Confirmed');
  assert.equal(result.state.summary.gatePassed,7);
  assert.ok(result.logs.some(item=>item.includes('需求基线')));
  const spec=service.designSpec(created.id);
  assert.match(spec,/在线自动案例设计规格/);
  assert.match(spec,/R01/);
  const evidence=service.evidence(created.id,'md');
  assert.match(evidence,/全过程证据链/);
  assert.match(evidence,/7\/7/);
  store.close();
});

test('online classroom1 supports review approval and confirmation actions separately', () => {
  const store=new OrchestratorStore(mkdtempSync(path.join(tmpdir(),'c1-online-step-')));
  const service=new Classroom1OnlineService(store);
  const id=service.create({sample:'campus',title:'分步案例'}).id;
  let current=service.get(id);
  const act=(action,payload={})=>{const r=service.act(id,action,payload);assert.equal(r.ok,true,`${action}: ${r.message}`);return (current=r.state);};
  current=act('advance',{});
  current=act('advance',{});
  assert.equal(current.stage,'integration');
  assert.equal(service.act(id,'review',{}).ok,false,'无具名校对人不得到达共识');
  current=act('review',{tech:'技术负责人甲',po:'产品负责人乙'});
  assert.equal(current.proposal.consensus,true);
  assert.equal(current.proposal.techReviewed,'技术负责人甲');
  current=act('advance',{});
  assert.equal(current.stage,'evaluation');
  assert.equal(current.evaluationReports.length,4);
  assert.ok(current.evaluationReports.every(report=>report.secondCheckRecord===null),'报告不得预置通过签署');
  assert.equal(current.summary.gates.find(g=>g.id==='G2').passed,false);
  assert.equal(service.act(id,'second-check',{reportId:'EV-01',reviewer:'技术负责人甲',conclusion:'通过',evidence:''}).ok,false,'无证据不能签字');
  for(const report of current.evaluationReports){
    current=act('second-check',{reportId:report.id,reviewer:'技术负责人甲',conclusion:'通过',evidence:`已复核 ${report.dimension} 的证据与边界`});
  }
  assert.equal(current.summary.gates.find(g=>g.id==='G2').passed,true);
  current=act('advance',{});
  assert.equal(current.stage,'approval');
  assert.equal(service.act(id,'approve',{result:'批准',approver:''}).ok,false,'默认审批人已移除');
  current=act('approve',{result:'批准',approver:'产品负责人乙'});
  assert.equal(current.approvals.proposal.result,'批准');
  current=act('advance',{});
  current=act('advance',{});
  assert.equal(current.stage,'confirmation');
  assert.equal(service.act(id,'confirm',{approver:'产品负责人乙'}).ok,false,'四角色必须分别具名确认');
  current=act('confirm',{approver:'产品负责人乙',po:'产品负责人乙',tech:'技术负责人甲',qa:'测试负责人丙',user:'用户代表丁'});
  assert.equal(current.approvals.baseline.status,'Confirmed');
  assert.match(service.designSpec(id),/R01/);
  store.close();
});

test('附条件批准必须逐条放行后才能进入需求结构化，在线服务提供对应动作', () => {
  const id = 'online-conditional';
  const store=new OrchestratorStore(mkdtempSync(path.join(tmpdir(),'c1-online-conditions-')));
  try{
    const service=new Classroom1OnlineService(store);
    const caseId=service.create({sample:'campus',title:'附条件批准测试'}).id;
    const act=(action,payload={})=>service.act(caseId,action,payload);
    assert.equal(act('advance').ok,true);
    assert.equal(act('advance').ok,true);
    assert.equal(act('review',{tech:'技术负责人甲',po:'产品负责人乙'}).ok,true);
    assert.equal(act('advance').ok,true);
    for(const report of service.get(caseId).evaluationReports){
      assert.equal(act('second-check',{reportId:report.id,reviewer:'技术负责人甲',conclusion:'通过',evidence:'已复核该维度证据与边界'}).ok,true);
    }
    assert.equal(act('advance').ok,true);
    assert.equal(service.get(caseId).stage,'approval');
    const conditions=['并发冲突 POC 通过后再进入开发','完成安全复核'];
    const approved=act('approve',{result:'附条件批准',approver:'产品负责人乙',conditions});
    assert.equal(approved.ok,true,approved.message);
    assert.deepEqual(approved.state.approvals.proposal.conditions,conditions);
    const blocked=act('advance');
    assert.equal(blocked.ok,false);
    assert.match(blocked.message,/条件未放行/);
    assert.equal(act('release-condition',{condition:conditions[0],approver:'技术负责人甲'}).ok,false,'缺验证证据不能放行');
    const first=act('release-condition',{condition:conditions[0],approver:'技术负责人甲',evidence:'POC 报告确认并发预约冲突已消除'});
    assert.equal(first.ok,true,first.message);
    assert.equal(first.state.conditionReleases.length,1);
    assert.equal(act('advance').ok,false,'仍有一条条件未放行不得进入 PRD');
    const second=act('release-condition',{condition:conditions[1],approver:'产品负责人乙',evidence:'安全复核记录已归档并通过'});
    assert.equal(second.ok,true,second.message);
    assert.equal(second.state.conditionReleases.length,2);
    const moved=act('advance');
    assert.equal(moved.ok,true,moved.message);
    assert.equal(moved.state.stage,'requirements');
  }finally{store.close();}
});

test('online classroom1 preserves fully custom idea input', () => {
  const store=new OrchestratorStore(mkdtempSync(path.join(tmpdir(),'c1-online-custom-')));
  const service=new Classroom1OnlineService(store);
  const input={
    sample:'custom',
    title:'自定义设备巡检助手',
    type:'standard',
    problem:'巡检记录分散，异常设备难以及时追踪。',
    users:'运维人员',
    value:'统一记录并快速定位待处理问题。',
    constraints:'首版不接入生产控制指令。',
    owner:'第11组',
    deliverable:'web',
  };
  const created=service.create(input);
  assert.equal(created.title,input.title);
  assert.equal(created.idea.problem,input.problem);
  assert.equal(created.idea.users,input.users);
  assert.equal(created.idea.value,input.value);
  assert.equal(created.idea.constraints,input.constraints);
  assert.equal(created.idea.deliverable,input.deliverable);
  const saved=service.get(created.id);
  assert.equal(saved.idea.problem,input.problem);
  store.close();
});
test('real agent discussion produces case-specific requirements and an auditable agent trace', async () => {
  const store=new OrchestratorStore(mkdtempSync(path.join(tmpdir(),'c1-online-agent-')));
  const service=new Classroom1OnlineService(store);
  const created=service.create({
    sample:'custom', title:'设备巡检助手', type:'standard',
    problem:'巡检记录分散，异常设备难以及时追踪。', users:'运维人员',
    value:'统一记录并快速定位待处理问题。', constraints:'首版只读，不接入生产控制指令。',
    owner:'第11组', deliverable:'web',
  });
  const fakeChat=async messages => {
    const system=String(messages[0]?.content||'');
    if(system.includes('CROSS_CRITIQUE'))return {data:{summary:'评审完成',critiques:[]}};
    if(system.includes('CONSENSUS_VOTE')){const p=JSON.parse(messages[1].content);return {data:{candidateVersion:p.candidateVersion,votes:p.candidate.requirements.map(r=>({requirementId:r.id,decision:'agree',reason:'已核对',blocking:false,needsHuman:false}))}};}
    if(system.includes('Moderator Agent')) return {data:{
      facts:['巡检记录目前分散','异常设备需要人工追踪'],
      assumptions:['首版只读取现有巡检数据'],
      risks:['设备状态数据可能存在延迟'],
      issues:[
        {title:'巡检记录统一录入',owner:'BIZ',status:'Resolved',blocker:'',decisionOwner:'PO',requirementIndex:1},
        {title:'异常设备追踪',owner:'QA',status:'Resolved',blocker:'',decisionOwner:'PO',requirementIndex:2},
      ],
      proposal:{summary:'先交付巡检录入与异常追踪闭环。',scope:['巡检录入','异常追踪'],outOfScope:['暂不控生产设备'],estimate:'8 人天',assumptions:['沿用现有身份体系'],recommendation:'采用最小可验证闭环。',keyDecisions:['不做设备远程控制']},
      requirements:[
        {title:'提交巡检记录',role:'运维人员',rule:'记录必须关联设备与检查时间。',data:'设备、巡检项、结果',api:'POST /api/inspections',priority:'Must',deps:[],acceptance:['提交成功后可按设备查询到记录']},
        {title:'查看异常设备',role:'运维人员',rule:'异常状态未关闭前持续显示。',data:'异常单与处理记录',api:'GET /api/anomalies',priority:'Must',deps:[1],acceptance:['异常关闭后从待处理列表移除']},
        {title:'关闭异常',role:'运维人员',rule:'关闭必须填写处理说明。',data:'异常单、处理说明',api:'PATCH /api/anomalies/{id}',priority:'Should',deps:[2],acceptance:['缺少说明时返回 400']},
      ],
      modules:[
        {name:'巡检记录',type:'service',duty:'保存和查询巡检记录',files:'src/inspection/**',inputs:'巡检提交',outputs:'巡检记录',deps:[],requirementIndexes:[1]},
        {name:'异常追踪',type:'service',duty:'维护异常状态',files:'src/anomaly/**',inputs:'异常查询与关闭',outputs:'异常列表',deps:[1],requirementIndexes:[2,3]},
      ],
      interfaces:'REST API',dataModel:'设备、巡检记录、异常单',exceptions:'输入校验失败返回 400',
      goals:'统一巡检记录并追踪异常',roles:'运维人员',tech:'Node.js + SQLite',
      openAssumptions:'首版只读，不接入生产控制。',
      rejected:[{opinion:'直接控制生产设备',reason:'超出首版安全边界'}],
      openQuestions:[],
      decision:{outcome:'Go with conditions',conditions:['设备台账接口先确认'],objection:'暂无'},
      convergence:{status:'converged',rationale:'本轮议题已解决',resolvedIssueIds:['ISS-01','ISS-02'],remainingIssueIds:[],nextRoundFocus:[]},
    }};
    return {data:{recommendations:['按角色拆分主流程'],architecture:'单体服务 + SQLite',acceptanceCriteria:['异常可追踪'],estimate:'8 人天'}};
  };
  const result=await runAgentDiscussion(created.idea,{chatJson:fakeChat});
  assert.equal(result.agents.length,3);
  assert.equal(result.roundCount,1);
  assert.equal(result.stopReason,'converged');
  const updated=service.applyAgentDiscussion(created.id,result,{provider:'deepseek',model:'deepseek-chat'});
  assert.equal(updated.state.agentRun.agentCount,4);
  assert.equal(updated.state.requirements.length,3);
  assert.equal(updated.state.requirements[0].title,'提交巡检记录');
  assert.equal(updated.state.modules.length,2);
  assert.equal(updated.state.discussionRounds[0].phases.length,4);
  assert.ok(updated.state.trace.every(item=>item.idea&&item.issue&&item.proposal&&item.acceptance));
  assert.equal(updated.state.summary.agentMode,'deepseek-multi-round-agent');
  assert.equal(updated.state.summary.agentRoundCount,1);
  assert.equal(updated.state.agentRun.stopReason,'converged');
  assert.equal(updated.state.evaluationReports.length,0,'真实 Agent 候选不得沿用旧样例评价报告');
  assert.equal(updated.state.secondChecks.length,0);
  assert.equal(updated.state.evaluation.hardGates.length,0);
  assert.ok(updated.state.artifacts.dimensions.every(item=>!String(item.note).includes('预约成功率')),'评价维度必须来自新候选');
  assert.throws(()=>service.designSpec(created.id),/需求基线尚未确认/,'未完成基线不得导出正式设计规格');
  let current=service.get(created.id);
  const act=(action,payload={})=>{const r=service.act(created.id,action,payload);assert.equal(r.ok,true,`${action}: ${r.message}`);current=r.state;return current;};
  act('advance',{});act('advance',{});
  assert.equal(current.stage,'integration');
  act('review',{tech:'技术负责人甲',po:'产品负责人乙',note:'已核对巡检助手范围'});
  act('advance',{});
  assert.equal(current.stage,'evaluation');
  assert.equal(current.evaluationReports.length,4);
  assert.ok(current.evaluationReports.every(report=>report.secondCheckRecord===null));
  assert.ok(current.artifacts.dimensions.some(item=>String(item.note).includes('统一记录并快速定位待处理问题')),'新的评价必须针对巡检助手候选');
  for(const report of current.evaluationReports){
    act('second-check',{reportId:report.id,reviewer:'技术负责人甲',conclusion:'通过',evidence:'已核对提交巡检记录与异常关闭的验收条件'});
  }
  act('advance',{});
  assert.equal(current.stage,'approval');
  act('approve',{result:'批准',approver:'产品负责人乙'});
  act('advance',{});act('advance',{});
  assert.equal(current.stage,'confirmation');
  act('confirm',{approver:'产品负责人乙',po:'产品负责人乙',tech:'技术负责人甲',qa:'测试负责人丙',user:'用户代表丁'});
  assert.equal(current.approvals.baseline.status,'Confirmed');
  assert.match(service.designSpec(created.id),/提交巡检记录/);
  store.close();
});
test('multi-round agent loop continues while issues remain and stops after convergence', async () => {
  const store=new OrchestratorStore(mkdtempSync(path.join(tmpdir(),'c1-online-agent-loop-')));
  const service=new Classroom1OnlineService(store);
  const created=service.create({
    sample:'custom', title:'多轮讨论验证', type:'standard',
    problem:'需求讨论容易停留在第一轮。', users:'项目组',
    value:'通过多轮复审收敛争议。', constraints:'最多三轮。',
    owner:'第11组', deliverable:'web',
  });
  let moderatorCalls=0;
  const fakeChat=async messages => {
    const system=String(messages[0]?.content||'');
    if(system.includes('CROSS_CRITIQUE'))return {data:{summary:'评审完成',critiques:[]}};
    if(system.includes('CONSENSUS_VOTE')){const p=JSON.parse(messages[1].content);return {data:{candidateVersion:p.candidateVersion,votes:p.candidate.requirements.map(r=>({requirementId:r.id,decision:'agree',reason:'已核对',blocking:false,needsHuman:false}))}};}
    if(!system.includes('Moderator Agent')){
      return {data:{stance:'conditional',roundSummary:'已完成本轮复核',resolvedIssueIds:[],remainingIssueIds:[],findings:['存在未决接口'],proposals:['先锁定接口边界'],concerns:['异常场景不足'],objections:['缺少验收证据'],openQuestions:['接口由谁确认'],requirementsChanges:[],acceptanceChanges:['补充异常验收']}};
    }
    if(!system.includes('CANDIDATE_REVISION'))moderatorCalls+=1;
    const converged=moderatorCalls>=2;
    return {data:{
      facts:['第一轮存在未决议题','第二轮完成复审'],
      assumptions:['接口边界在第二轮确认'],
      risks:converged?['剩余风险可接受']:['接口尚未确认'],
      issues:[
        {id:'ISS-01',title:'接口边界',owner:'ARCH',status:converged?'Resolved':'Open',blocker:converged?'':'接口未确认',decisionOwner:'PO',requirementIndex:1},
        {id:'ISS-02',title:'异常验收',owner:'QA',status:converged?'Resolved':'Discussing',blocker:converged?'':'缺少异常证据',decisionOwner:'QA',requirementIndex:2},
      ],
      proposal:{summary:converged?'第二轮形成稳定候选。':'第一轮候选仍待修订。',scope:['核心流程'],outOfScope:['暂不扩展'],estimate:'6 人天',assumptions:['接口边界已确认'],recommendation:'采用最小闭环。',keyDecisions:['先锁定接口']},
      requirements:[
        {title:'核心流程',role:'项目组',rule:'主流程必须可执行。',data:'核心数据',api:'POST /api/core',priority:'Must',deps:[],acceptance:['主流程成功']},
        {title:'异常处理',role:'项目组',rule:'异常必须可追踪。',data:'异常记录',api:'GET /api/errors',priority:'Must',deps:[1],acceptance:['异常可查询']},
        {title:'结果确认',role:'项目组',rule:'结果必须可确认。',data:'确认记录',api:'PATCH /api/result',priority:'Should',deps:[2],acceptance:['确认后状态更新']},
      ],
      modules:[
        {name:'核心服务',type:'service',duty:'执行主流程',files:'src/core/**',inputs:'请求',outputs:'结果',deps:[],requirementIndexes:[1]},
        {name:'异常追踪',type:'service',duty:'记录异常',files:'src/error/**',inputs:'异常',outputs:'异常记录',deps:[1],requirementIndexes:[2,3]},
      ],
      interfaces:'REST API',dataModel:'核心数据与异常记录',exceptions:'统一错误格式',goals:'验证多轮收敛',roles:'项目组',tech:'Node.js',openAssumptions:'不扩展首版范围。',
      rejected:[{opinion:'跳过复审直接通过',reason:'仍有未决议题'}],
      openQuestions:converged?[]:[{text:'接口由谁确认',owner:'PO'}],
      decision:{outcome:converged?'Go':'Pending',conditions:[],objection:'暂无'},
      convergence:converged
        ? {status:'converged',rationale:'第二轮已解决全部议题',resolvedIssueIds:['ISS-01','ISS-02'],remainingIssueIds:[],nextRoundFocus:[]}
        : {status:'continue',rationale:'仍有开放议题',resolvedIssueIds:[],remainingIssueIds:['ISS-01','ISS-02'],nextRoundFocus:['确认接口边界','补异常验收证据']},
    }};
  };
  const result=await runAgentDiscussion(created.idea,{chatJson:fakeChat,agentConfig:{maxRounds:3,agents:{BIZ:{enabled:true},ARCH:{enabled:true},DEV:{enabled:true},UX:{enabled:true},QA:{enabled:true},MOD:{enabled:true}}}});
  assert.equal(result.roundCount,2);
  assert.equal(result.stopReason,'converged');
  assert.equal(result.rounds[0].status,'continue');
  assert.equal(result.rounds[1].status,'converged');
  const updated=service.applyAgentDiscussion(created.id,result,{provider:'deepseek',model:'deepseek-chat'});
  assert.equal(updated.state.discussionRounds.length,2);
  assert.equal(updated.state.summary.agentRoundCount,2);
  assert.equal(updated.state.summary.agentStopReason,'converged');
  assert.equal(updated.state.agentRun.rounds[0].status,'continue');
  assert.ok(updated.state.agentRun.rounds[0].completedAt);
  const first=getDiscussionView(updated.state,{roundIndex:0}),final=getDiscussionView(updated.state,{roundIndex:1});
  assert.equal(first.summary,'第一轮候选仍待修订。');
  assert.equal(final.summary,'第二轮形成稳定候选。');
  assert.equal(first.unresolved.length,2);
  assert.equal(final.unresolved.length,0);
  assert.equal(first.agents.length,3);
  assert.match(renderDiscussionView(first),/完整意见/);
  assert.match(renderDiscussionView(first),/第一轮候选仍待修订/);
  assert.doesNotMatch(renderDiscussionView(first),/第二轮形成稳定候选/);
  const minutes=discussionRunMinutes(updated.state);
  assert.match(minutes,/第一轮候选仍待修订/);
  assert.match(minutes,/第二轮形成稳定候选/);
  assert.match(minutes,/缺少验收证据/);
  assert.match(minutes,/交叉质疑/);
  assert.match(minutes,/独立投票/);
  assert.equal(updated.state.agentRun.rounds[0].voteRows.length,3);
  assert.ok(updated.state.agentRun.prd.includes('产品需求文档'));
  const next=structuredClone(result);
  next.moderator.proposal.summary='重新讨论的新候选';
  next.rounds.at(-1).moderator.proposal.summary='重新讨论的新候选';
  service.applyAgentDiscussion(created.id,next,{provider:'deepseek',model:'deepseek-chat'});
  const reloaded=service.get(created.id);
  assert.equal(reloaded.agentRunHistory.length,1);
  assert.equal(getDiscussionView(reloaded,{runIndex:0,roundIndex:1}).summary,'重新讨论的新候选');
  assert.equal(getDiscussionView(reloaded,{runIndex:1,roundIndex:1}).summary,'第二轮形成稳定候选。');
  assert.match(discussionRunMinutes(reloaded,1),/第二轮形成稳定候选/);
  assert.doesNotMatch(discussionRunMinutes(reloaded,1),/重新讨论的新候选/);
  store.close();
});
