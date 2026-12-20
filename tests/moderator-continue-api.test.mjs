import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { runAgentDiscussion } from '../server/agent-discussion.mjs';
import { Classroom1OnlineService } from '../server/classroom1-online.mjs';

const agree=()=>({decision:'agree',reason:'按主持人建议可复核',blocking:false,needsHuman:false});
const candidate=()=>({
  facts:['原始需求','本地工具'],assumptions:['单用户'],risks:['需覆盖异常输入'],issues:[],openQuestions:[],rejected:[],
  proposal:{summary:'按主持人裁决建议形成的候选',scope:['核心闭环'],outOfScope:['云同步'],keyDecisions:['仅本地'],recommendation:'采用最小闭环'},
  requirements:[
    {title:'核心计算',role:'用户',rule:'完成基本计算并可验证',priority:'Must',acceptance:['有效输入得到结果'],deps:[]},
    {title:'错误提示',role:'用户',rule:'异常输入返回明确错误',priority:'Must',acceptance:['空输入显示提示'],deps:[1]},
  ],
  modules:[
    {name:'核心逻辑',type:'service',duty:'实现业务规则',files:'src/core/**',inputs:'输入',outputs:'结果',deps:[],requirementIndexes:[1]},
    {name:'交互界面',type:'service',duty:'展示输入输出',files:'src/ui/**',inputs:'用户操作',outputs:'反馈',deps:[1],requirementIndexes:[2]},
  ],
  interfaces:'本地 REST 接口',dataModel:'临时数据',exceptions:'返回明确错误',goals:'验证主持人裁决建议续议',roles:'用户',tech:'Node.js',openAssumptions:'仅本地使用',
  rejected:[{opinion:'云同步',reason:'超出首版'}],openQuestions:[],decision:{outcome:'Go',conditions:[],objection:'无'},
  convergence:{status:'converged',rationale:'按主持人建议已对齐',resolvedIssueIds:[],remainingIssueIds:[],nextRoundFocus:[]},
});

test('API：主持人裁决建议→自动续议；记录为非人工、可取消、完成后重新投票收敛', async t => {
  const dir=mkdtempSync(path.join(tmpdir(),'c1-moderator-api-'));
  const previousDir=process.env.ORCH_DATA_DIR;
  process.env.ORCH_DATA_DIR=dir;
  let serviceModule;
  try{serviceModule=await import('../server.mjs?moderator-api='+randomUUID());}
  finally{if(previousDir===undefined)delete process.env.ORCH_DATA_DIR;else process.env.ORCH_DATA_DIR=previousDir;}
  const {server,store}=serviceModule;
  const realFetch=globalThis.fetch;
  let moderatorRulingCalls=0,discussionModelCalls=0,seenBoundary=null;
  globalThis.fetch=async (url,options={})=>{
    if(String(url).startsWith('https://fixture.invalid/')){
      const request=JSON.parse(options.body);
      const system=request.messages[0].content,payload=JSON.parse(request.messages[1].content);
      const reply=data=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(data)},finish_reason:'stop'}]}),{status:200,headers:{'content-type':'application/json'}});
      if(system.includes('rulings 至少 1 条')){
        moderatorRulingCalls+=1;
        assert.ok(payload.escalation.blockers.length>0,'主持人裁决建议必须收到分歧上下文');
        return reply({summary:'主持人建议先交付本地最小闭环',rulings:[{topic:'业务边界',question:'是否需要云端协作',decision:'首版仅本地使用，不做云端协作',reason:'原始约束要求零依赖且单用户',impact:'范围外明确排除云同步',needsHuman:false}],nextRoundFocus:['按建议边界重新核对验收'],instructionsToSpecialists:['遵守主持人裁决建议']});
      }
      discussionModelCalls+=1;
      if(payload.moderatorRuling&&payload.moderatorRuling.id&&!seenBoundary)seenBoundary=payload.moderatorRuling;
      if(system.includes('INDEPENDENT_PROPOSAL'))return reply({roundSummary:'按建议重提',stance:'support',proposals:['本地最小闭环']});
      if(system.includes('CROSS_CRITIQUE'))return reply({summary:'按裁决建议无新增阻塞',critiques:[]});
      if(system.includes('MODERATOR_SYNTHESIS'))return reply(candidate());
      if(system.includes('CONSENSUS_VOTE'))return reply({candidateVersion:payload.candidateVersion,votes:payload.candidate.requirements.map(item=>({requirementId:item.id,...agree()}))});
      throw new Error('Unexpected model request: '+system.slice(0,80));
    }
    return realFetch(url,options);
  };
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const request=async(route,body,method=body===undefined?'GET':'POST')=>{
    const response=await realFetch(base+route,{method,...(body===undefined?{}:{headers:{'content-type':'application/json'},body:JSON.stringify(body)})});
    const text=await response.text();let data;try{data=text?JSON.parse(text):null;}catch{data=text;}return{status:response.status,data};
  };
  const wait=async(predicate,label)=>{const end=Date.now()+8000;do{if(await predicate())return;await new Promise(r=>setTimeout(r,40));}while(Date.now()<end);throw new Error('等待超时：'+label);};
  t.after(async()=>{
    globalThis.fetch=realFetch;
    server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));store.close();
    rmSync(dir,{recursive:true,force:true,maxRetries:5});
  });
  // 先配置一个仅指向本机桩的模型服务商，所有调用仍由内存 fetch 桩应答，不访问网络。
  assert.equal((await request('/api/model/config',{provider:'fixture',defaultProvider:'fixture',baseUrl:'https://fixture.invalid/v1',model:'fixture-mod',apiKey:'test-only-key'})).status,200);
  const service=new Classroom1OnlineService(store);
  const idea={title:'主持人裁决测试',type:'standard',deliverable:'web',problem:'希望验证主持人裁决建议后自动重新讨论',users:'项目组',value:'分歧可通过 AI 建议续议但最终仍人工审批',constraints:'仅本地',owner:'第11组',sample:'custom'};
  const created=service.create(idea);
  // 用本地模拟对话构造一个真实结构的“首轮 escalated 且 needsHuman”状态，不消耗付费额度。
  const firstChat=async messages=>{
    const system=messages[0].content,p=JSON.parse(messages[1].content);
    if(system.includes('INDEPENDENT_PROPOSAL'))return{data:{roundSummary:'提案',stance:'conditional',proposals:['待定边界']}};
    if(system.includes('CROSS_CRITIQUE'))return{data:{summary:'存在需要人工决定的产品取舍',critiques:[{targetRole:p.peerProposals[0].id,issue:'业务边界尚未确认',evidence:'原始约束未明确是否云同步',suggestion:'需要负责人裁决边界',blocking:true,needsHuman:true}]}};
    if(system.includes('MODERATOR_SYNTHESIS'))return{data:candidate()};
    if(system.includes('CONSENSUS_VOTE'))return{data:{candidateVersion:p.candidateVersion,votes:p.candidate.requirements.map(item=>({requirementId:item.id,...agree()}))}};
    throw new Error('unexpected first-round prompt');
  };
  const first=await runAgentDiscussion(created.idea,{chatJson:firstChat});
  assert.equal(first.stopReason,'escalated');
  const saved=service.applyAgentDiscussion(created.id,first).state;
  assert.equal(saved.summary.discussionBlocked,true);
  const denied=await request('/api/classroom1/cases/'+created.id+'/advance',{});
  assert.equal(denied.status,200);
  assert.equal(denied.data.ok,false,'主持人裁决前仍然阻断流程推进');
  // 主持人裁决建议 + 自动续议（后台任务）
  const started=await request('/api/classroom1/cases/'+created.id+'/moderator-continue',{background:true});
  assert.equal(started.status,202,JSON.stringify(started.data));
  assert.equal(started.data.state,'running');
  assert.equal(started.data.moderatorRound,1);
  await wait(async()=>{
    const status=await request('/api/classroom1/cases/'+created.id+'/discussion-status');
    if(status.data.state==='failed')throw new Error('续议失败：'+status.data.error);
    return status.data.state==='completed';
  },'主持人裁决建议及新一轮讨论完成');
  assert.equal(moderatorRulingCalls,1,'只调用一次 Moderator 裁决建议');
  assert.ok(discussionModelCalls>=10,'自动开启新一轮多角色讨论');
  assert.equal(seenBoundary?.id,'MODR-01');
  assert.equal(seenBoundary?.binding,false);
  const latest=(await request('/api/classroom1/cases/'+created.id)).data;
  assert.equal(latest.agentRun.stopReason,'converged');
  assert.equal(latest.agentRun.ruling,undefined,'不得伪造人工裁决记录');
  assert.equal(latest.agentRun.moderatorRuling.id,'MODR-01');
  assert.equal(latest.agentRun.moderatorRuling.binding,false);
  assert.equal(latest.agentRun.moderatorRuling.source,'moderator-agent');
  assert.equal(latest.agentRun.moderatorRulingUsed,true);
  assert.equal(latest.agentRunHistory.length,1);
  assert.equal(latest.agentRunHistory[0].moderatorRuling.id,'MODR-01');
  assert.equal(latest.moderatorRounds,1);
  assert.equal(latest.summary.discussionBlocked,false);
  assert.equal(latest.summary.moderatorRuling.binding,false);
  assert.match(latest.agentRun.prd,/产品需求文档（PRD）/);
  assert.doesNotMatch(latest.agentRun.prd,/人工裁决通过/);
  assert.ok(latest.events.some(event=>event.action==='moderator.ruling.suggested'&&event.actor==='Moderator Agent'&&event.detail?.binding===false));
});
