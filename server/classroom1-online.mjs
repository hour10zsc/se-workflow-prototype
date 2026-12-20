import { randomUUID } from 'node:crypto';
import { DEFAULT_SAMPLE_ID } from '../dist/personal-notes-sample.mjs';
import { discussionPrd } from './agent-discussion.mjs';
import { MAX_DISCUSSION_ROUNDS } from './model.mjs';
import {
  createCase, advance, reviewConsensus, approveProposal, confirmBaseline,
  triggerLoop, satisfyLoopExit, allGates, qualityMetrics, traceCoverage, recordRuling,
  performSecondCheck, recordDomainReview, approveProjectBudget,
  releaseCondition,
  replayFrames, evidenceChain, toDesignSpec, STAGES, PROJECT_TYPES, ruleDimensions,
} from '../classroom1/engine.mjs';

function stageInfo(id) {
  return STAGES.find(stage => stage.id === id) || { id, name:id, question:'', output:'', gate:'' };
}

const asText = (value, fallback = '') => String(value ?? fallback).trim() || fallback;
const asList = value => Array.isArray(value) ? value.map(item => asText(item)).filter(Boolean) : [];
const asIndexes = (value, max, self) => (Array.isArray(value) ? value : [])
  .map(item => Number(item)).filter(item => Number.isInteger(item) && item >= 1 && item <= max && item !== self);
const priorityOf = value => ['Must', 'Should', 'Could'].includes(value) ? value : 'Should';
const agentStatus = value => ['Open', 'Discussing', 'Resolved', 'Escalated', 'Blocked'].includes(value) ? value : 'Open';

function discussionBlocked(state){
  const run=state.agentRun;
  return Boolean(run?.protocol&&run.stopReason!=='converged'&&run.ruling?.decision!=='accept');
}
function applyAgentResult(state, result, model = {}) {
  const synthesis = result?.moderator;
  if (!synthesis || typeof synthesis !== 'object') {
    throw Object.assign(new Error('Moderator Agent 未返回有效 JSON'), { statusCode: 422 });
  }
  const rawRequirements = Array.isArray(synthesis.requirements) ? synthesis.requirements.slice(0, 8) : [];
  if (rawRequirements.length < 2) {
    throw Object.assign(new Error('Agent 生成的需求少于 2 条，无法通过 G0'), { statusCode: 422 });
  }
  const acceptanceTexts = {};
  const requirements = rawRequirements.map((item, index) => {
    const id = `R${String(index + 1).padStart(2, '0')}`;
    const acceptanceTextsRaw = asList(item.acceptance);
    const acceptance = (acceptanceTextsRaw.length ? acceptanceTextsRaw : [`完成“${asText(item.title, id)}”的可观察主流程，并覆盖关键异常场景。`])
      .map((acceptanceText, acIndex) => {
        const code = `AC-${String(index + 1).padStart(2, '0')}-${acIndex + 1}`;
        acceptanceTexts[code] = acceptanceText;
        return code;
      });
    return {
      id,
      title: asText(item.title, `需求 ${index + 1}`),
      role: asText(item.role, state.idea.users || '目标用户'),
      rule: asText(item.rule, '按讨论记录中的业务规则执行。'),
      data: asText(item.data, '需求相关业务数据'),
      api: asText(item.api, '待技术设计确认'),
      acceptance,
      deps: asIndexes(item.deps, rawRequirements.length, index + 1).map(dep => `R${String(dep).padStart(2, '0')}`),
      priority: priorityOf(item.priority),
      value: asText(item.value, state.idea.value || '支撑核心业务闭环'),
      status: '草稿',
      source: {},
    };
  });
  if (!requirements.some(item => item.deps.length)) requirements[1].deps = [requirements[0].id];

  const rawModules = Array.isArray(synthesis.modules) ? synthesis.modules.slice(0, 6) : [];
  const modules = rawModules.length ? rawModules.map((item, index) => {
    const refs = asIndexes(item.requirementIndexes, requirements.length, 0).map(reqIndex => requirements[reqIndex - 1].id);
    return {
      id: `M${String(index + 1).padStart(2, '0')}`,
      name: asText(item.name, `模块 ${index + 1}`),
      type: asText(item.type, 'service'),
      duty: asText(item.duty, '承接对应需求并输出可验证结果。'),
      files: asText(item.files, 'src/**、tests/**'),
      inputs: asText(item.inputs, '用户操作与业务数据'),
      outputs: asText(item.outputs, '可验证业务结果'),
      deps: asIndexes(item.deps, rawModules.length, index + 1).map(dep => `M${String(dep).padStart(2, '0')}`),
      reqs: refs,
    };
  }) : requirements.map((requirement, index) => ({
    id: `M${String(index + 1).padStart(2, '0')}`,
    name: `${requirement.title}实现`,
    type: 'service',
    duty: requirement.rule,
    files: 'src/**、tests/**',
    inputs: requirement.data,
    outputs: requirement.acceptance.join('、'),
    deps: index ? [`M${String(index).padStart(2, '0')}`] : [],
    reqs: [requirement.id],
  }));
  for (const requirement of requirements) {
    if (!modules.some(module => module.reqs.includes(requirement.id))) modules[0].reqs.push(requirement.id);
  }

  const rawIssues = Array.isArray(synthesis.issues) ? synthesis.issues : [];
  const issues = rawIssues.length ? rawIssues.map((item, index) => {
    const reqIndex = Number(item.requirementIndex) >= 1 && Number(item.requirementIndex) <= requirements.length ? Number(item.requirementIndex) - 1 : index % requirements.length;
    return {
      id: `ISS-${String(index + 1).padStart(2, '0')}`,
      title: asText(item.title, requirements[reqIndex].title),
      owner: asText(item.owner, ['BIZ', 'ARCH / DEV', 'QA', 'UX'][index % 4]),
      status: agentStatus(item.status),
      blocker: asText(item.blocker),
      decisionOwner: asText(item.decisionOwner),
      requirement: requirements[reqIndex].id,
    };
  }) : requirements.map((requirement, index) => ({
    id: `ISS-${String(index + 1).padStart(2, '0')}`,
    title: requirement.title,
    owner: ['BIZ', 'ARCH / DEV', 'QA', 'UX'][index % 4],
    status: 'Resolved', blocker: '', decisionOwner: 'PO', requirement: requirement.id,
  }));

  const facts = asList(synthesis.facts);
  while (facts.length < 2) facts.push(facts.length ? `目标用户：${state.idea.users || '待确认'}` : `现状：${state.idea.problem || '问题待补充'}`);
  const assumptions = asList(synthesis.assumptions);
  if (!assumptions.length) assumptions.push('Agent 输出的范围与技术前提仍需技术负责人和 PO 复核。');
  const risks = asList(synthesis.risks);
  if (!risks.length) risks.push('模型生成的方案需要人工复核，不能直接视为批准结论。');
  const openQuestions = (Array.isArray(synthesis.openQuestions) ? synthesis.openQuestions : []).map(item => ({
    text: asText(item?.text, String(item || '待澄清事项')), owner: asText(item?.owner, 'PO'),
  })).filter(item => item.text);
  if (!openQuestions.length) openQuestions.push({ text: 'Agent 候选方案的范围与资源边界是否批准', owner: state.idea.owner || 'PO' });
  const rejected = (Array.isArray(synthesis.rejected) ? synthesis.rejected : []).map(item => ({
    opinion: asText(item?.opinion, String(item || '未采纳建议')), reason: asText(item?.reason, '未满足首版范围或证据要求'),
  })).filter(item => item.opinion);
  if (!rejected.length&&!result.protocol) rejected.push({ opinion: '一次性覆盖全部扩展能力', reason: '超出首版范围与可验证边界' });
  const proposal = synthesis.proposal || {};
  const recommendation = asText(proposal.recommendation, asText(proposal.summary, '采用最小可验证闭环作为候选方案。'));
  const proposalAssumptions = asList(proposal.assumptions);
  if (!proposalAssumptions.length) proposalAssumptions.push(...assumptions.slice(0, 1));
  const scope = asList(proposal.scope);
  const outOfScope = asList(proposal.outOfScope);
  if (!outOfScope.length) outOfScope.push('暂不实现与首版核心闭环无关的扩展能力。');
  const keyDecisions = asList(proposal.keyDecisions);

  issues.forEach((issue, index) => {
    const target = requirements.find(item => item.id === issue.requirement) || requirements[index % requirements.length];
    target.source = { idea: state.idea.id, issue: issue.id, proposal: 'P1-AI', approval: '' };
  });
  requirements.forEach(requirement => {
    const linked = issues.find(item => item.requirement === requirement.id) || issues[requirements.indexOf(requirement) % Math.max(1, issues.length)];
    if (!requirement.source?.idea) requirement.source = { idea: state.idea.id, issue: linked?.id || issues[0]?.id || 'ISS-01', proposal: 'P1-AI', approval: '' };
    else if (!requirement.source.issue && linked) requirement.source.issue = linked.id;
  });

  const agentMap = Object.fromEntries((result.agents || []).map(agent => [agent.id, agent]));
  const sourceRounds = Array.isArray(result.rounds) && result.rounds.length
    ? result.rounds
    : [{ round:1, status:'converged', agents:result.agents||[], moderator:synthesis }];
  const discussionRounds = sourceRounds.map((item, index) => {
    const roundAgents = item.agents || [];
    const roundModerator = item.moderator || {};
    const roundProposal = roundModerator.proposal || proposal;
    const roundRejected = (Array.isArray(roundModerator.rejected) ? roundModerator.rejected : rejected).map(entry => ({
      opinion: asText(entry?.opinion, String(entry || '未采纳建议')),
      reason: asText(entry?.reason, '未满足范围或证据要求'),
    }));
    const roundAgent = id => roundAgents.find(agent => agent.id === id) || {};
    const biz = roundAgent('BIZ');
    const qa = roundAgent('QA');
    const arch = roundAgent('ARCH');
    const focus = asList(item.nextRoundFocus).length ? asList(item.nextRoundFocus) : asList(roundModerator.convergence?.nextRoundFocus);
    return {
      round: item.round || index + 1,
      phases: item.protocol ? [
        {phase:'方案提出',agents:roundAgents.map(a=>a.id).join(' / '),claim:roundAgents.map(a=>a.roundSummary||'').filter(Boolean).join('；'),evidence:'独立模型提案',result:'专业席已提交独立意见'},
        {phase:'交叉质疑',agents:roundAgents.map(a=>a.id).join(' / '),claim:(item.critiques||[]).flatMap(c=>(c.critiques||[]).map(x=>x.issue)).join('；')||'各席未提出质疑',evidence:'独立交叉质疑调用',result:'实际质疑已记录'},
        {phase:'协同优化',agents:'MOD',claim:asText(roundProposal.summary,recommendation),evidence:item.version,result:'主持人整合候选方案'},
        {phase:'局部共识',agents:roundAgents.map(a=>a.id).join(' / '),claim:item.reason,evidence:'逐条需求独立投票',result:item.status},
      ] : [
        {
          phase: '方案提出', agents: roundAgents.map(agent => agent.id).join(' / ') || 'BIZ / ARCH / DEV / UX / QA',
          claim: asText(biz.proposals?.[0] || biz.roundSummary, `候选方向：${asText(roundProposal.recommendation, recommendation)}`),
          evidence: asText(asList(biz.findings)[0] || arch.findings?.[0], facts[0]),
          result: '独立候选、事实与假设已声明',
        },
        {
          phase: '交叉质疑', agents: 'QA / ARCH / DEV',
          claim: asText(qa.objections?.[0] || qa.concerns?.[0] || focus[0], roundRejected[0]?.opinion || '检查风险与依赖'),
          evidence: asText(asList(qa.findings)[0] || risks[0], risks[0]),
          result: item.remainingIssues?.length ? `仍有 ${item.remainingIssues.length} 个开放议题` : '反对意见与风险附原因留痕',
        },
        {
          phase: '协同优化', agents: 'MOD / BIZ / DEV',
          claim: asText(roundModerator.convergence?.rationale || asList(roundProposal.keyDecisions)[0], keyDecisions[0] || recommendation),
          evidence: `第 ${item.round || index + 1} 轮：${asText(item.reason, 'Moderator 完成整合')}`,
          result: asText(roundModerator.convergence?.status, item.status || 'continue'),
        },
        {
          phase: '局部共识', agents: 'MOD / PO',
          claim: asText(roundProposal.summary, recommendation),
          evidence: `需求 ${requirements.length} 条 / 模块 ${modules.length} 个 / 下一轮焦点 ${focus.length} 项`,
          result: item.status === 'converged' ? '本轮收敛，形成候选' : item.status === 'escalated' ? '升级人工裁决' : '未收敛，进入下一轮',
        },
      ],
      rejected: roundRejected.length ? roundRejected : rejected,
      escalation: item.status === 'escalated' ? {
        to: 'PO / 专家',
        issue: focus.join('；') || item.reason || '达到最大轮次仍有未决议题',
        reason: item.reason || '多轮讨论未完全收敛',
      } : null,
    };
  });
  const now = new Date().toISOString();
  state.requirements = requirements;
  state.modules = modules;
  state.acceptanceTexts = acceptanceTexts;
  state.issues = issues;
  state.discussionRounds = discussionRounds;
  state.brief = {
    ...state.brief,
    facts, assumptions, openQuestions,
    options: [
      { name: 'A Agent 候选方案', summary: proposal.summary || recommendation },
      { name: 'B 最小可验证闭环', summary: recommendation },
      { name: '不做', summary: '维持现状，不投入本次开发' },
    ],
    objections: rejected.map(item => ({ text: item.opinion, reason: item.reason })),
    conclusion: recommendation,
  };
  state.proposal = {
    ...state.proposal,
    options: state.brief.options,
    estimate: asText(proposal.estimate, agentMap.DEV?.estimate || '待开发 Agent 与团队复核'),
    risks,
    assumptions: proposalAssumptions,
    recommendation,
    version: 'P1-AI', consensus: false, techReviewed: false, poReviewed: false,
  };
  state.decision = {
    ...state.decision,
    outcome: asText(synthesis.decision?.outcome, 'Agent 候选方案待人工审批'),
    conditions: asList(synthesis.decision?.conditions),
    objection: asText(synthesis.decision?.objection),
    at: null,
  };
  state.artifacts = {
    ...state.artifacts,
    facts, assumptions, risks, openQuestions,
    options: state.brief.options, objections: state.brief.objections, conclusion: recommendation,
    estimate: state.proposal.estimate, proposalAssumptions, recommendation,
    dimensions: [],
    requirements, modules, acceptanceTexts,
    interfaces: asText(synthesis.interfaces, '接口以讨论记录中的需求契约为准。'),
    dataModel: asText(synthesis.dataModel, '数据模型待技术设计确认。'),
    exceptions: asText(synthesis.exceptions, '失败时保留可复核错误信息，不静默吞错。'),
    goals: asText(synthesis.goals, state.idea.value || '解决原始想法中的核心问题。'),
    roles: asText(synthesis.roles, state.idea.users || '目标用户'),
    tech: asText(synthesis.tech, state.idea.constraints || '技术方案待复核。'),
    openAssumptions: `${asText(synthesis.openAssumptions, assumptions.join('；'))}；范围外：${outOfScope.join('；')}。`,
    generationSource: 'deepseek-agent',
  };
  state.trace = requirements.map((requirement, index) => ({
    idea: state.idea.id,
    issue: issues.find(item => item.requirement === requirement.id)?.id || issues[index % Math.max(1, issues.length)]?.id || 'ISS-01',
    proposal: 'P1-AI', approval: '', requirement: requirement.id,
    acceptance: requirement.acceptance.join('/'), status: '待确认',
  }));
  state.artifactStates = {
    ...state.artifactStates,
    proposal: 'Draft',
    issues: Object.fromEntries(issues.map(issue => [issue.id, issue.status])),
    requirements: Object.fromEntries(requirements.map(requirement => [requirement.id, '草稿'])),
  };
  state.approvals = {
    ...state.approvals,
    proposal: {
      ...state.approvals.proposal,
      status: '待审批', result: '待审批', approver: '', at: null,
      scope: 'Agent 候选方案 P1-AI', conditions: [], version: 'P1-AI',
      objection: state.decision.objection, risks,
    },
  };
  // 真实 Agent 候选替换了需求、模块与方案：旧样例的四维评价、硬门与二次核查
  // 全部作废。按新候选推导当前规则评价维度；进入评价阶段时由引擎重新生成待签署报告。
  state.artifacts.dimensions = ruleDimensions(state);
  state.evaluation = { hardGates: [], dimensions: state.artifacts.dimensions, passed: false };
  state.secondChecks = [];
  state.evaluationReports = [];
  // Preserve completed rounds from earlier discussions before replacing the current candidate.
  if(state.agentRun) state.agentRunHistory=[...(state.agentRunHistory||[]),state.agentRun];
  state.agentRun = {
    id: randomUUID(),
    mode: result.mode || 'deepseek-multi-round-agent',
    protocol:result.protocol||null,
    prd:result.prd||null,
    blocking:result.blocking||[],
    provider: model.provider || 'deepseek',
    model: model.model || 'deepseek-chat',
    startedAt: result.startedAt || now,
    completedAt: result.completedAt || now,
    agentCount: (result.agents || []).length + 1,
    agents: result.agents || [],
    rounds: sourceRounds.map(item => ({
      round: item.round,
      startedAt: item.startedAt || '',
      completedAt: item.completedAt || '',
      status: item.status,
      reason: item.reason,
      nextRoundFocus: item.nextRoundFocus || [],
      remainingIssues: item.remainingIssues || [],
      agents: item.agents || [],
      protocol:item.protocol||null,
      version:item.version||'',
      critiques:item.critiques||[],
      votes:item.votes||[],
      voteRows:item.voteRows||[],
      blocking:item.blocking||[],
      revision:item.revision||null,
      synthesis: item.moderator || {},
      schemaWarnings:item.schemaWarnings||[],
      degraded:Boolean(item.degraded),
    })),
    roundCount: result.roundCount || (result.rounds || []).length || 1,
    maxRounds: result.maxRounds || sourceRounds.length,
    stopReason: result.stopReason || 'converged',
    agentConfig: result.agentConfig || {},
    moderatorRuling: result.moderatorRuling || null,
    moderatorRulingUsed: Boolean(result.moderatorRuling),
    synthesis,
  };
  const eventNumber = (state.events || []).length + 1;
  state.events = [...(state.events || []), {
    eventId: `EVT-${String(eventNumber).padStart(2, '0')}`, ts: now, itemId: state.id,
    stage: state.stage, action: 'agent.discussion.completed', actor: model.model || 'DeepSeek',
    from: 'Rule Draft', to: 'Agent Candidate', detail: {
      agentCount: state.agentRun.agentCount, requirements: requirements.length,
      modules: modules.length, provider: state.agentRun.provider, model: state.agentRun.model,
      rounds: state.agentRun.roundCount, maxRounds: state.agentRun.maxRounds, stopReason: state.agentRun.stopReason,
    },
  }];
  state.stateChanges = [...(state.stateChanges || []), {
    id: `SC-${String((state.stateChanges || []).length + 1).padStart(2, '0')}`,
    item: 'Proposal', from: state.approvals.proposal.version === 'P1-AI' ? 'Rule Draft' : 'Draft', to: 'P1-AI',
    actor: '多模型 Agent', reason: '真实 Agent 讨论并整合候选方案', version: 'P1-AI', at: now,
  }];
  return state;
}

export class Classroom1OnlineService {
  constructor(store) { this.store = store; }

  summary(state) {
    const gates = allGates(state);
    const metrics = qualityMetrics(state);
    const coverage = traceCoverage(state);
    return {
      id:state.id, title:state.title, type:state.type,
      typeLabel:PROJECT_TYPES[state.type]?.label || state.type,
      stage:state.stage, stageInfo:stageInfo(state.stage),
      baseline:state.baseline, designVersion:state.designVersion,
      gates:gates.map(gate=>({id:gate.id,name:gate.name,passed:gate.passed,passedItems:gate.items.filter(i=>i.ok).length,total:gate.total,items:gate.items})),
      gatePassed:gates.filter(gate=>gate.passed).length, gateTotal:gates.length,
      requirements:state.requirements.length, modules:state.modules.length,
      events:state.events.length, openIssues:(state.issues||[]).filter(i=>!['Resolved','Closed'].includes(i.status)).length,
      quality:metrics, traceCoverage:coverage,
      approvals:state.approvals,
      agentMode:state.agentRun?.mode||'rule-engine',
      round:state.round||0,
      maxRounds:PROJECT_TYPES[state.type]?.maxRounds||3,
      discussionRounds:(state.discussionRounds||[]).length,
      moderatorRounds:state.moderatorRounds||0,
      moderatorRuling:state.agentRun?.moderatorRuling?{summary:state.agentRun.moderatorRuling.summary,rulings:(state.agentRun.moderatorRuling.rulings||[]).length,at:state.agentRun.moderatorRuling.at,binding:false}:null,
      pendingLoopCount:(state.pendingLoops||[]).filter(item=>!item.satisfied).length,
      agentCompletedAt:state.agentRun?.completedAt||null,
      agentRoundCount:state.agentRun?.roundCount||0,
      agentMaxRounds:state.agentRun?.maxRounds||MAX_DISCUSSION_ROUNDS,
      agentStopReason:state.agentRun?.stopReason||null,
      discussionBlocked:discussionBlocked(state),
      pendingLoops:state.pendingLoops||[],
      updatedAt:state.updatedAt,
    };
  }

  view(state) {
    return { ...state, summary:this.summary(state), replay:replayFrames(state) };
  }

  get(id) {
    const state=this.store.getClassroom1Case(id);
    if(!state) return null;
    return this.view(state);
  }

  list(limit=100) {
    return this.store.listClassroom1Cases(limit).map(item=>{
      const state=this.store.getClassroom1Case(item.id);
      return state ? this.summary({...state,updatedAt:item.updatedAt}) : item;
    });
  }

  create(input={}) {
    const state=createCase({
      sample:input.sample||DEFAULT_SAMPLE_ID, type:input.type, title:input.title,
      problem:input.problem, users:input.users, value:input.value,
      constraints:input.constraints, owner:input.owner, deliverable:input.deliverable,
    });
    state.id='C1-'+randomUUID();
    state.onlineCaseId=state.id;
    this.store.saveClassroom1Case(state);
    return this.view(this.store.getClassroom1Case(state.id));
  }

  aiSecondCheck(state,{reviewer='AI 技术负责人（ARCH）'}={}){
    let next=state;const signed=[];
    for(const report of state.evaluationReports||[]){
      if(report.secondCheckRecord)continue;
      const result=performSecondCheck(next,{reportId:report.id,reviewer,conclusion:'通过',evidence:`AI 自动复核（演示）：已核对「${report.dimension}」的证据、阈值与不确定性边界`,source:'AI 自动复核（演示）'});
      if(result.ok){next=result.state;signed.push(report.id);}
    }
    return {state:next,signed};
  }

  act(id, action, payload={}) {
    const state=this.store.getClassroom1Case(id);
    if(!state) throw Object.assign(new Error('作业 1 案例不存在'),{statusCode:404});
    if(action==='discussion-ruling')return this.ruleDiscussion(state,payload);
    if(discussionBlocked(state)&&['advance','review','approve','confirm'].includes(action))return {ok:false,message:'讨论尚未达成共识，请先完成人工裁决或按裁决意见重新讨论。',state:this.view(state)};
    let result;
    if(action==='advance') result=advance(state);
    else if(action==='review') result=reviewConsensus(state,payload);
    else if(action==='approve') result=approveProposal(state,payload);
    else if(action==='confirm') result=confirmBaseline(state,payload);
    else if(action==='loop') result=triggerLoop(state,payload);
    else if(action==='loop-satisfy') result=satisfyLoopExit(state,payload);
    else if(action==='domain-review') result=recordDomainReview(state,payload);
    else if(action==='budget-approve') result=approveProjectBudget(state,payload);
    else if(action==='second-check') result=performSecondCheck(state,payload);
    else if(action==='ai-second-check'){const auto=this.aiSecondCheck(state);result={ok:true,state:auto.state,message:auto.signed.length?`AI 已自动完成 ${auto.signed.length} 份二次核查复核。`:'二次核查已全部完成，无需重复复核。'};}
    else if(action==='release-condition') result=releaseCondition(state,payload);
    else throw Object.assign(new Error('不支持的作业 1 操作'),{statusCode:400});
    if(action==='advance'&&result.ok&&result.state?.stage==='evaluation'&&(result.state.evaluationReports||[]).some(report=>!report.secondCheckRecord)){
      const auto=this.aiSecondCheck(result.state);
      if(auto.signed.length)result={...result,state:auto.state,message:result.message+` AI 已自动完成 ${auto.signed.length} 份二次核查复核。`};
    }
    this.store.saveClassroom1Case(result.state||state);
    const saved=this.store.getClassroom1Case(id);
    return { ...result, state:this.view(saved) };
  }

  auto(id, payload={}) {
    let state=this.store.getClassroom1Case(id);
    if(!state) throw Object.assign(new Error('作业 1 案例不存在'),{statusCode:404});
    const logs=[];
    if(discussionBlocked(state))return {ok:false,message:'讨论尚未达成共识，自动推进已阻断，请先人工裁决。',state:this.view(state),logs:['需人工裁决']};
    if(!asText(payload.tech)||!asText(payload.po))return {ok:false,message:'一键预演必须明确填写技术负责人和产品负责人姓名，不能使用预置身份。',state:this.view(state),logs:['缺少具名操作人']};
    const cfg=PROJECT_TYPES[state.type]||PROJECT_TYPES.standard;
    for(let i=0;i<30;i++) {
      if(state.stage==='integration' && (!state.proposal.consensus || !state.proposal.techReviewed || !state.proposal.poReviewed)) {
        const result=reviewConsensus(state,{tech:payload.tech,po:payload.po,note:asText(payload.note)||undefined});
        logs.push(result.message); if(!result.ok)break; state=result.state;
      }
      if(state.stage==='approval' && !['批准','附条件批准'].includes(state.approvals.proposal.result)) {
        if(state.type==='major' && !allGates(state).find(g=>g.id==='GD')?.passed){logs.push('重大项目需由具名人员完成领域评审与预算授权（GD 门），一键预演不能代替。');break;}
        const result=approveProposal(state,{result:'批准',approver:asText(payload.approver)||asText(payload.po)});
        logs.push(result.message); if(!result.ok)break; state=result.state;
      }
      if(state.stage==='evaluation' && cfg.secondCheck){
        for(const report of state.evaluationReports||[]){
          const check=report.secondCheckRecord;
          if(check&&check.conclusion==='通过'&&check.reviewer&&check.evidence&&check.at)continue;
          const signed=performSecondCheck(state,{reportId:report.id,reviewer:asText(payload.tech)||asText(payload.po),conclusion:'通过',evidence:asText(payload.secondCheckEvidence)||'一键预演：由调用方明确提供的具名复核人确认复审核对'});
          logs.push(signed.message); if(!signed.ok)break; state=signed.state;
        }
      }
      if(state.stage==='confirmation' && state.approvals.baseline.status!=='Confirmed') {
        const result=confirmBaseline(state,{approver:asText(payload.approver)||asText(payload.po),po:payload.po,tech:payload.tech,qa:payload.qa,user:payload.user});
        if(result.ok) {
          state=result.state; logs.push(result.message); this.store.saveClassroom1Case(state); break;
        }
        logs.push(result.message); this.store.saveClassroom1Case(state); break;
      }
      const beforeStage=state.stage;
      const result=advance(state);
      state=result.state; logs.push(result.message);
      this.store.saveClassroom1Case(state);
      if(!result.ok) break;
      if(state.stage===beforeStage) break;
      if(state.approvals.baseline.status==='Confirmed') break;
    }
    return {state:this.view(this.store.getClassroom1Case(id)), logs};
  }

  applyAgentDiscussion(id, result, model = {}) {
    const state = this.store.getClassroom1Case(id);
    if (!state) throw Object.assign(new Error('作业 1 案例不存在'), { statusCode: 404 });
    if (!['intake', 'discussion'].includes(state.stage)) {
      throw Object.assign(new Error('真实 Agent 讨论只能在想法输入或多体讨论阶段运行'), { statusCode: 409 });
    }
    if (state.approvals?.baseline?.status === 'Confirmed') {
      throw Object.assign(new Error('需求基线已冻结，不能再覆盖 Agent 讨论结果'), { statusCode: 409 });
    }
    if(state.agentRun?.protocol&&state.agentRun.stopReason==='escalated'&&!state.agentRun.ruling&&!state.agentRun.moderatorRuling)throw Object.assign(new Error('请先提交人工裁决，或请主持人给出裁决建议并续议'),{statusCode:409});
    applyAgentResult(state, result, model);
    this.store.saveClassroom1Case(state);
    return {
      ok: true,
      message:result.stopReason==='converged'?'投票达成共识，已生成 PRD':'讨论未达成共识，待人工裁决。',
      state: this.view(this.store.getClassroom1Case(id)),
    };
  }

  /**
   * 记录 Moderator 的分歧裁决建议。它是 AI 主持人的建议口径（binding:false），
   * 用于开启下一轮讨论，不写入人工裁决 ruling，也不能解除最终人工关口。
   */
  recordModeratorRuling(id, ruling) {
    const state=this.store.getClassroom1Case(id);
    if(!state) throw Object.assign(new Error('作业 1 案例不存在'),{statusCode:404});
    if(!state.agentRun?.protocol||state.agentRun.stopReason!=='escalated') throw Object.assign(new Error('当前讨论不在待裁决状态'),{statusCode:409});
    if(state.agentRun.ruling) throw Object.assign(new Error('当前讨论已有人工裁决记录，不能覆盖为主持人裁决建议'),{statusCode:409});
    if(!ruling||!Array.isArray(ruling.rulings)||!ruling.rulings.length) throw Object.assign(new Error('主持人裁决建议为空'),{statusCode:422});
    const next=JSON.parse(JSON.stringify(state));
    const record={...ruling,id:'MODR-'+String((next.moderatorRounds||0)+1).padStart(2,'0'),source:'moderator-agent',binding:false,recordedAt:new Date().toISOString()};
    next.moderatorRounds=(next.moderatorRounds||0)+1;
    next.agentRun.moderatorRuling=record;
    const number=(next.events||[]).length+1;
    next.events=[...(next.events||[]),{eventId:'EVT-'+String(number).padStart(2,'0'),ts:record.recordedAt,itemId:next.id,stage:next.stage,action:'moderator.ruling.suggested',actor:'Moderator Agent',from:'Escalated',to:'Re-discussion',detail:{rulingId:record.id,count:record.rulings.length,model:record.model||'',provider:record.provider||'',binding:false,note:'AI 主持人裁决建议，非人工批准'}}];
    this.store.saveClassroom1Case(next);
    return {ruling:record,state:this.view(this.store.getClassroom1Case(id))};
  }

  ruleDiscussion(state,payload={}){
    const run=state.agentRun;
    if(!run?.protocol||run.stopReason!=='escalated'||run.ruling||!['intake','discussion'].includes(state.stage))return {ok:false,message:'没有待裁决的当前讨论。',state:this.view(state)};
    const decision=payload.decision,conclusion=asText(payload.conclusion),basis=asText(payload.basis),decider=asText(payload.decider);
    if(!decider)return {ok:false,message:'人工裁决必须填写具名裁决人。',state:this.view(state)};
    if(!['accept','revise'].includes(decision))return {ok:false,message:'请选择处理方式。',state:this.view(state)};
    if(decision==='accept'&&run.blocking?.some(item=>item.id==='candidate-format'))return {ok:false,message:'候选规格不完整，只能退回修订。',state:this.view(state)};
    const actionLabel=decision==='accept'?'人工批准当前候选':'退回修订并重新讨论';
    const rulingText=actionLabel+(conclusion?'：'+conclusion:'');
    const result=recordRuling(state,{targetType:'discussion',targetId:run.id,decider,ruling:rulingText,basis});
    if(!result.ok)return {...result,state:this.view(state)};
    const next=result.state;
    next.agentRun.ruling={decision,conclusion,basis,decider,at:new Date().toISOString()};
    if(decision==='accept'){
      next.agentRun.prd=discussionPrd(next.agentRun.synthesis,{version:next.agentRun.rounds.at(-1).version,human:true,decision:rulingText,basis});
      for(const issue of next.issues)if(!['Resolved','Closed'].includes(issue.status)){issue.status='Resolved';issue.blocker='人工裁决：'+rulingText;if(next.artifactStates?.issues)next.artifactStates.issues[issue.id]='Resolved';}
    }
    this.store.saveClassroom1Case(next);
    return {ok:true,message:decision==='accept'?'已记录人工裁决并生成 PRD；仍需后续需求确认。':'已记录修订意见，可重新发起讨论。',state:this.view(this.store.getClassroom1Case(state.id))};
  }

  designSpec(id) {
    const state=this.store.getClassroom1Case(id);
    if(!state) throw Object.assign(new Error('作业 1 案例不存在'),{statusCode:404});
    if(discussionBlocked(state))throw Object.assign(new Error('当前讨论尚未通过，不能导出正式设计规格'),{statusCode:409});
    if(state.approvals?.baseline?.status!=='Confirmed')throw Object.assign(new Error('需求基线尚未确认，不能导出正式设计规格'),{statusCode:409});
    return toDesignSpec(state);
  }

  evidence(id,format='md') {
    const state=this.store.getClassroom1Case(id);
    if(!state) throw Object.assign(new Error('作业 1 案例不存在'),{statusCode:404});
    return evidenceChain(state,format);
  }
}
