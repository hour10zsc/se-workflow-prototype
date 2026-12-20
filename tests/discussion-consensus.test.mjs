import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {runAgentDiscussion,evaluateConsensus,proposeModeratorRuling} from '../server/agent-discussion.mjs';
import {Classroom1OnlineService} from '../server/classroom1-online.mjs';
import {OrchestratorStore} from '../server/db.mjs';
import {getDiscussionView,renderDiscussionView,discussionRunMinutes} from '../dist/discussion-view.mjs';
const idea={title:'计算器',problem:'需要计算器',users:'用户',value:'快速计算',constraints:'仅本地',type:'standard',deliverable:'web'};
const candidate=()=>({facts:['原始需求','本地应用'],assumptions:['单用户'],risks:['需测试异常'],issues:[],openQuestions:[],rejected:[],proposal:{summary:'本地计算器',scope:['四则运算'],outOfScope:['云同步'],keyDecisions:['本地运行'],recommendation:'采用本地应用'},requirements:[{title:'加法',rule:'计算两个数的和',priority:'Must',acceptance:['1+1=2'],deps:[]},{title:'除法',rule:'除零提示',priority:'Must',acceptance:['除零返回错误'],deps:[1]}],modules:[{name:'计算',duty:'运算',requirementIndexes:[1]},{name:'界面',duty:'输入输出',requirementIndexes:[2]}],convergence:{status:'converged',rationale:'无未解决议题',nextRoundFocus:[]},decision:{conditions:[]}});
function fixture(voteFor,opts={}){
 const calls=[],contexts=[];
 const chatJson=async messages=>{
  const system=messages[0].content,p=JSON.parse(messages[1].content);let stage;
  if(system.includes('INDEPENDENT_PROPOSAL')){stage='proposal';contexts.push(p);calls.push({round:p.round,stage});return {data:{roundSummary:'独立建议',stance:'support',proposals:['使用本地应用']}};}
  if(system.includes('CROSS_CRITIQUE')){stage='critique';assert.equal(p.peerProposals.length,2);calls.push({round:p.round,stage});return {data:{summary:'质疑完成',critiques:opts.humanCritique?[{targetRole:p.peerProposals[0].id,issue:'需选业务边界',evidence:'原始需求不足',suggestion:'请负责人裁决',blocking:true,needsHuman:true}]:[]}};}
  if(system.includes('CANDIDATE_REVISION')){stage='revision';assert.ok(p.blocking.length);calls.push({round:p.round,stage});return {data:candidate()};}
  if(system.includes('MODERATOR_SYNTHESIS')){stage='moderator';assert.equal(p.specialists.length,3);assert.equal(p.critiques.length,3);calls.push({round:p.round,stage});return {data:candidate()};}
  if(system.includes('CONSENSUS_VOTE')){stage='vote';calls.push({round:p.round,stage});return {data:{candidateVersion:p.candidateVersion,votes:p.candidate.requirements.map(r=>({...voteFor(p.round,r),requirementId:r.id}))}};}
  throw Error('Unexpected prompt');
 };
 return {chatJson,calls,contexts};
}
const agree=()=>({decision:'agree',reason:'明确可验收',blocking:false,needsHuman:false});
const oppose=()=>({decision:'oppose',reason:'规则不足',blocking:true,needsHuman:false});
test('four real stages, all votes independent, PRD generated only after accepted consensus',async()=>{
 const {chatJson,calls}=fixture(agree);
 const r=await runAgentDiscussion(idea,{chatJson,agentConfig:{maxRounds:1}});
 assert.equal(r.maxRounds,5);assert.equal(r.roundCount,1);assert.equal(r.stopReason,'converged');assert.match(r.prd,/产品需求文档/);
 assert.deepEqual(calls.map(c=>c.stage),['proposal','proposal','proposal','critique','critique','critique','moderator','vote','vote','vote']);
 assert.equal(r.rounds[0].votes.length,6);
});
test('opposition triggers separate revision; next cycle receives revised candidate and objections',async()=>{
 const {chatJson,calls,contexts}=fixture(round=>round===1?oppose():agree());
 const r=await runAgentDiscussion(idea,{chatJson});
 assert.equal(r.roundCount,2);assert.equal(r.stopReason,'converged');assert.equal(r.rounds[0].status,'continue');assert.ok(r.rounds[0].revision);
 assert.ok(contexts.filter(p=>p.round===2).every(p=>p.previous?.revision?.candidate&&p.previous.blocking.length));
 assert.equal(calls.filter(c=>c.stage==='revision').length,1);assert.ok(r.prd);
});
test('constant five rounds; no accepted PRD; missing vote and wrong version block consensus',async()=>{
 const {chatJson,calls}=fixture(oppose);
 const r=await runAgentDiscussion(idea,{chatJson,agentConfig:{maxRounds:2}});
 assert.equal(r.roundCount,5);assert.equal(r.stopReason,'escalated');assert.equal(r.prd,null);assert.equal(calls.filter(c=>c.stage==='revision').length,4);
 const result=evaluateConsensus(candidate(),[{id:'BIZ',data:{candidateVersion:'wrong',votes:[{requirementId:'R01',...agree()}]}}],['BIZ','ARCH'],'PRD-R01');
 assert.equal(result.converged,false);assert.ok(result.votes.every(v=>v.decision==='missing'));
});
test('human business conflict stops without wasting remaining rounds',async()=>{
 const {chatJson}=fixture(agree,{humanCritique:true});
 const r=await runAgentDiscussion(idea,{chatJson});
 assert.equal(r.stopReason,'escalated');assert.equal(r.roundCount,1);assert.equal(r.prd,null);
});
test('pending manual ruling blocks advance, auto and specification export; explicit ruling keeps vote trace and creates PRD',async()=>{
 const {chatJson}=fixture(oppose);
 const store=new OrchestratorStore(mkdtempSync(path.join(tmpdir(),'c1-consensus-')));
 try{
 const service=new Classroom1OnlineService(store), c=service.create({...idea,sample:'custom'});
 const r=await runAgentDiscussion(c.idea,{chatJson});const saved=service.applyAgentDiscussion(c.id,r).state;
 assert.equal(saved.summary.discussionBlocked,true);
 assert.equal(service.act(c.id,'advance').ok,false);
 assert.equal(service.auto(c.id).ok,false);
 assert.throws(()=>service.designSpec(c.id),/尚未通过/);
 const v=getDiscussionView(saved,{roundIndex:4});assert.match(renderDiscussionView(v),/提交人工裁决/);assert.doesNotMatch(renderDiscussionView(v),/下载 PRD/);
 assert.doesNotMatch(renderDiscussionView(v),/dv-ruling-decider/);
 assert.match(renderDiscussionView(v),/裁决结论（选填）/);
 assert.match(renderDiscussionView(v),/裁决依据（选填）/);
 assert.equal(service.act(c.id,'discussion-ruling',{decision:'invalid'}).ok,false);
 assert.equal(service.act(c.id,'discussion-ruling',{decision:'accept'}).ok,false,'未署名的人工裁决不得生效');
 const accepted=service.act(c.id,'discussion-ruling',{decision:'accept',decider:'产品负责人甲'});
 assert.equal(accepted.ok,true);assert.equal(accepted.state.summary.discussionBlocked,false);assert.match(accepted.state.agentRun.prd,/人工裁决通过/);assert.equal(accepted.state.agentRun.stopReason,'escalated');assert.equal(accepted.state.agentRun.rounds[4].votes[0].decision,'oppose');
 assert.equal(accepted.state.agentRun.ruling.conclusion,'');assert.equal(accepted.state.agentRun.ruling.basis,'');
 assert.equal(accepted.state.agentRun.ruling.decider,'产品负责人甲');
 assert.match(accepted.state.agentRun.prd,/人工批准当前候选/);
 assert.match(discussionRunMinutes(accepted.state),/人工裁决/);
 const other=service.create({...idea,sample:'custom'});
 service.applyAgentDiscussion(other.id,r);
 const revised=service.act(other.id,'discussion-ruling',{decision:'revise',decider:'产品负责人甲'});
 assert.equal(revised.ok,true);assert.equal(revised.state.agentRun.ruling.decision,'revise');
 assert.equal(revised.state.agentRun.prd,null);
 assert.equal(revised.state.summary.discussionBlocked,true);
 }finally{store.close();}
});
test('ruling revision progress and cancellation before critique',async()=>{
 const control=new AbortController(), events=[],mock=fixture(agree);
 await assert.rejects(runAgentDiscussion(idea,{previous:{humanRuling:{decision:'revise'}},signal:control.signal,chatJson:mock.chatJson,onProgress:p=>{events.push(p);if(p.done===3)control.abort();}}));
 assert.equal(mock.calls.length,3);assert.equal(events.at(-1).stage,'独立提案');
 assert.equal(mock.contexts[0].previous.humanRuling.decision,'revise');
 const phases=new Set();
 await runAgentDiscussion(idea,{chatJson:fixture(agree).chatJson,onProgress:p=>phases.add(p.stage)});
  assert.deepEqual([...phases],['独立提案','交叉质疑','主持人整合','独立投票']);
});

test('主持人裁决建议不是人工批准：记录为非绑定 AI 建议，并作为下一轮讨论的边界上下文',async()=>{
 const {chatJson}=fixture(agree,{humanCritique:true});
 const store=new OrchestratorStore(mkdtempSync(path.join(tmpdir(),'c1-moderator-ruling-')));
 try{
  const service=new Classroom1OnlineService(store),c=service.create({...idea,sample:'custom'});
  const first=await runAgentDiscussion(c.idea,{chatJson,agentConfig:{maxRounds:1}});
  assert.equal(first.stopReason,'escalated');
  assert.ok(first.blocking.some(item=>item.needsHuman));
  const saved=service.applyAgentDiscussion(c.id,first).state;
  assert.equal(saved.agentRun.ruling,undefined);
  let capturedMessages=null;
  const rulingChat=async messages=>{capturedMessages=messages;return {data:{summary:'主持人建议按原始约束收敛',rulings:[{topic:'需选业务边界',question:'业务边界由谁决定',decision:'首版仅做本地加法，不做云端协作',reason:'原始约束明确仅本地、零依赖',impact:'范围收窄为单机加法',needsHuman:false}],nextRoundFocus:['按建议边界重新确认验收'],instructionsToSpecialists:['遵守主持人裁决建议']}};};
  const proposed=await proposeModeratorRuling(c.idea,saved.agentRun,{chatJson:rulingChat,agentConfig:{agents:{MOD:{provider:'fixture',model:'fixture-mod'}}}});
  assert.ok(capturedMessages[0].content.includes('主持人裁决建议'));
  assert.equal(proposed.protocol,'moderator-ruling-v1');
  assert.equal(proposed.binding,false);
  assert.equal(proposed.source,'moderator-agent');
  assert.equal(proposed.rulings.length,1);
  assert.equal(proposed.rulings[0].needsHuman,false);
  assert.equal(proposed.model,'fixture-mod');
  const recorded=service.recordModeratorRuling(c.id,proposed);
  assert.equal(recorded.ruling.binding,false);
  assert.equal(recorded.ruling.id,'MODR-01');
  assert.equal(recorded.state.agentRun.ruling,undefined,'主持人裁决建议不得写入人工 ruling');
  assert.equal(recorded.state.moderatorRounds,1);
  assert.equal(recorded.state.summary.discussionBlocked,true,'仅有主持人建议时仍需继续讨论，不直接解除阻断');
  let firstSystem='',seenPayload=null;
  const secondChat=async messages=>{
   const system=messages[0].content,p=JSON.parse(messages[1].content);
   if(!firstSystem)firstSystem=system;
   if(system.includes('INDEPENDENT_PROPOSAL')){if(!seenPayload)seenPayload=p;return {data:{roundSummary:'按主持人建议修正边界',stance:'support',proposals:['首版本地加法']}};}
   if(system.includes('CROSS_CRITIQUE'))return {data:{summary:'无新增阻塞',critiques:[]}};
   if(system.includes('MODERATOR_SYNTHESIS'))return {data:candidate()};
   if(system.includes('CONSENSUS_VOTE'))return {data:{candidateVersion:p.candidateVersion,votes:p.candidate.requirements.map(r=>({requirementId:r.id,...agree()}))}};
   throw Error('Unexpected prompt');
  };
  const second=await runAgentDiscussion(c.idea,{chatJson:secondChat,previous:{candidate:saved.agentRun.synthesis,blocking:saved.agentRun.blocking,moderatorRuling:recorded.ruling}});
  assert.match(firstSystem,/moderatorRuling/,'下一轮提示词必须告知专业席遵守主持人裁决建议');
  assert.equal(seenPayload.previous.moderatorRuling.id,'MODR-01');
  assert.equal(seenPayload.previous.moderatorRuling.binding,false);
  assert.equal(second.stopReason,'converged');
  assert.equal(second.moderatorRuling.id,'MODR-01');
  const applied=service.applyAgentDiscussion(c.id,second,{provider:'fixture',model:'fixture-mod'});
  assert.equal(applied.state.agentRun.moderatorRuling.id,'MODR-01');
  assert.equal(applied.state.agentRun.moderatorRulingUsed,true);
  assert.equal(applied.state.agentRun.ruling,undefined,'即使第二轮收敛也没有人工批准记录');
  assert.equal(applied.state.agentRunHistory.length,1);
  assert.equal(applied.state.agentRunHistory[0].moderatorRuling.id,'MODR-01');
  assert.equal(applied.state.summary.discussionBlocked,false,'第二轮独立投票收敛后才解除讨论阻断');
  assert.equal(applied.state.agentRun.prd.startsWith('# 产品需求文档（PRD）'),true);
  assert.equal(applied.state.agentRun.prd.includes('人工裁决通过'),false,'AI 主持人建议不得被写成人工裁决通过');
 }finally{store.close();}
});

test('角色返回结构不合法的交叉质疑时自动格式重试一次，不让整轮讨论直接失败',async()=>{
 let malformed=0,feedbackSeen=false;
 const baseFixture=fixture(agree);
 const chatJson=async messages=>{
  const system=messages[0].content,p=JSON.parse(messages[1].content);
  if(system.includes('CROSS_CRITIQUE')&&system.includes('产品与业务 Agent')){
   if(p.validationFeedback===undefined){malformed+=1;return {data:{summary:'格式遗漏',critiques:[{issue:'只写了问题，没有目标角色/依据/建议/阻塞标记'}]}};}
   feedbackSeen=String(p.validationFeedback).includes('缺少目标、依据或阻塞标记');
  }
  return baseFixture.chatJson(messages);
 };
 const r=await runAgentDiscussion(idea,{chatJson});
 assert.equal(malformed,1,'第一次格式错误只触发一次格式重试');
 assert.equal(feedbackSeen,true,'重试请求必须把结构校验反馈交给模型');
 assert.equal(r.stopReason,'converged');
 assert.equal(r.roundCount,1);
 assert.equal(r.rounds[0].critiques.length,3);
});

test('同一角色连续两次结构不合法时降级保留关切并留痕，不中止整轮讨论',async()=>{
 let malformed=0;
 const baseFixture=fixture(agree);
 const chatJson=async messages=>{
  const system=messages[0].content;
  if(system.includes('CROSS_CRITIQUE')&&system.includes('产品与业务 Agent')){
   malformed+=1;
   // 两次都故意只给一个问题文本，缺目标/依据/建议/布尔标记。
   return {data:{summary:'格式仍不完整',critiques:[{issue:'需要明确首版是否支持云端同步'}]}};
  }
  return baseFixture.chatJson(messages);
 };
 const r=await runAgentDiscussion(idea,{chatJson});
 assert.equal(malformed,2,'严格尝试一次 + 带反馈重试一次');
 assert.equal(r.stopReason,'converged','格式降级不应让整轮讨论作废');
 const round=r.rounds[0];
 assert.equal(round.degraded,true);
 assert.ok(round.schemaWarnings.length>=1);
 const biz=round.critiques.find(item=>item.id==='BIZ');
 assert.equal(biz.critiques.length,1);
 assert.equal(biz.critiques[0].degraded,true);
 assert.equal(biz.critiques[0].issue,'需要明确首版是否支持云端同步');
 assert.ok(biz.critiques[0].targetRole,'缺失目标角色时按同侪降级补齐');
 assert.equal(typeof biz.critiques[0].blocking,'boolean');
 assert.equal(typeof biz.critiques[0].needsHuman,'boolean');
});

test('主持人裁决建议结构不合法时先重试，两次仍不合法则从总述降级提取并标记 degraded',async()=>{
 const store=new OrchestratorStore(mkdtempSync(path.join(tmpdir(),'c1-moderator-degraded-')));
 try{
  const service=new Classroom1OnlineService(store),c=service.create({...idea,sample:'custom'});
  const {chatJson}=fixture(agree,{humanCritique:true});
  const first=await runAgentDiscussion(c.idea,{chatJson,agentConfig:{maxRounds:1}});
  const saved=service.applyAgentDiscussion(c.id,first).state;
  let calls=0,feedbackSeen=false;
  const looseChat=async messages=>{
   calls+=1;
   if(calls>1&&String(messages[0].content).includes('上一次输出未通过结构校验'))feedbackSeen=true;
   return {data:{summary:'主持人建议首版仅本地使用，不做云端同步；保存采用显式保存按钮。'}};
  };
  const ruling=await proposeModeratorRuling(c.idea,saved.agentRun,{chatJson:looseChat,agentConfig:{agents:{MOD:{provider:'fixture',model:'fixture-mod'}}}});
  assert.equal(calls,2);
  assert.equal(feedbackSeen,true);
  assert.equal(ruling.degraded,true);
  assert.equal(ruling.binding,false);
  assert.equal(ruling.rulings.length,1);
  assert.match(ruling.rulings[0].decision,/首版仅本地使用/);
  const recorded=service.recordModeratorRuling(c.id,ruling);
  assert.equal(recorded.state.agentRun.ruling,undefined);
  assert.equal(recorded.state.agentRun.moderatorRuling.degraded,true);
 }finally{store.close();}
});
