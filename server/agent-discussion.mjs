import { chatJson } from './model.mjs';

export const DISCUSSION_ROLES = [
  {
    id: 'BIZ', name: 'Product / Business Agent',
    system: '你是产品与业务 Agent。只从用户价值、目标用户、业务范围、优先级和可衡量收益角度分析，不设计技术实现。',
  },
  {
    id: 'ARCH', name: 'Architecture / Technical Agent',
    system: '你是架构与技术 Agent。只分析系统边界、架构、接口、数据、非功能约束和技术风险，不替代 PO 做业务批准。',
  },
  {
    id: 'DEV', name: 'Development Agent',
    system: '你是开发实现 Agent。只分析模块拆分、实现路径、依赖、工作量和维护成本。',
  },
  {
    id: 'UX', name: 'UX Agent',
    system: '你是用户体验 Agent。只分析用户角色、主流程、可用性、可访问性和交互风险。',
  },
  {
    id: 'QA', name: 'Quality Agent',
    system: '你是质量与测试 Agent。只分析验收条件、边界场景、异常处理、可测试性和质量风险。',
  },
];

const specialistSchema = [
  '只返回严格 JSON，不要 Markdown，字段固定为：',
  '{"stance":"support|conditional|oppose|escalate","roundSummary":string,"resolvedIssueIds":string[],"remainingIssueIds":string[],',
  '"findings":string[],"proposals":string[],"concerns":string[],"objections":string[],"openQuestions":string[],',
  '"requirementsChanges":string[],"acceptanceChanges":string[]}',
].join('\n');

const moderatorSchema = [
  '你是 Moderator Agent。必须综合本轮所有专家意见，结合上一轮候选方案，形成可交由人类审批的更新候选。',
  '只返回严格 JSON，不要 Markdown。不要声称已经获得人工批准；这里的共识只能是“候选共识”。',
  'requirements 必须给出 3 到 6 条，modules 必须给出 2 到 5 个；deps 与 requirementIndexes 使用从 1 开始的序号。',
  '每条需求必须有可观察、可验证的 acceptance 字符串。每个模块必须承接至少一条需求。',
  'issues 必须显式标记本轮各议题状态，未解决项不得伪装为 Resolved。',
  '字段固定为：',
  '{"facts":string[],"assumptions":string[],"risks":string[],',
  '"issues":[{"id":string,"title":string,"owner":string,"status":"Open|Discussing|Resolved|Escalated|Blocked","blocker":string,"decisionOwner":string,"requirementIndex":number}],',
  '"proposal":{"summary":string,"scope":string[],"outOfScope":string[],"estimate":string,"assumptions":string[],"recommendation":string,"keyDecisions":string[]},',
  '"requirements":[{"title":string,"role":string,"rule":string,"data":string,"api":string,"priority":"Must|Should|Could","deps":number[],"acceptance":string[]}],',
  '"modules":[{"name":string,"type":string,"duty":string,"files":string,"inputs":string,"outputs":string,"deps":number[],"requirementIndexes":number[]}],',
  '"interfaces":string,"dataModel":string,"exceptions":string,"goals":string,"roles":string,"tech":string,"openAssumptions":string,',
  '"rejected":[{"opinion":string,"reason":string}],"openQuestions":[{"text":string,"owner":string}],',
  '"decision":{"outcome":string,"conditions":string[],"objection":string},',
  '"convergence":{"status":"converged|continue|escalate","rationale":string,"resolvedIssueIds":string[],"remainingIssueIds":string[],"nextRoundFocus":string[]}}',
  '如果仍有 Open/Discussing 议题，status 必须是 continue；只有议题全部 Resolved，或争议被明确 Escalated/Blocked 后，才允许 converged；出现必须由人裁决的高风险冲突时可 escalate。',
].join('\n');

function ideaPayload(idea) {
  return {
    title: idea.title,
    projectType: idea.type,
    problem: idea.problem,
    users: idea.users,
    value: idea.value,
    constraints: idea.constraints,
    owner: idea.owner,
    deliverable: idea.deliverable,
  };
}

function normalizeAgentConfig(config = {}) {
  const maxRounds = Math.max(1, Math.min(5, Number(config.maxRounds) || 3));
  const agents = config.agents || {};
  return { maxRounds, agents };
}

function openIssues(moderator) {
  return (Array.isArray(moderator?.issues) ? moderator.issues : []).filter(issue => !['Resolved', 'Escalated', 'Blocked'].includes(issue.status));
}

function previousContext(roundResult) {
  if (!roundResult) return null;
  const moderator = roundResult.moderator || {};
  return {
    proposal: moderator.proposal || {},
    issues: moderator.issues || [],
    rejected: moderator.rejected || [],
    openQuestions: moderator.openQuestions || [],
    convergence: moderator.convergence || {},
    nextRoundFocus: moderator.convergence?.nextRoundFocus || [],
  };
}

export async function runAgentDiscussion(idea, options = {}) {
  const call = options.chatJson || chatJson;
  const config = normalizeAgentConfig(options.agentConfig || {});
  const enabledRoles = DISCUSSION_ROLES.filter(role => config.agents?.[role.id]?.enabled !== false);
  if (enabledRoles.length < 2) {
    const error = new Error('多 Agent 循环至少需要启用 2 个专家 Agent');
    error.statusCode = 422;
    throw error;
  }
  const startedAt = new Date().toISOString();
  const rounds = [];
  let previous = null;
  let stopReason = 'max-rounds';

  for (let roundNumber = 1; roundNumber <= config.maxRounds; roundNumber += 1) {
    const roundStartedAt = new Date().toISOString();
    const roundInstruction = roundNumber === 1
      ? '这是第 1 轮。请从原始想法出发提出独立观点。'
      : `这是第 ${roundNumber} 轮。上一轮尚未完全收敛。请重点复核上一轮未解决议题、未采纳意见和下一轮焦点，提出修订、保留或反对意见。不要重复已经解决的问题。`;
    const specialists = await Promise.all(enabledRoles.map(async role => {
      const model = config.agents?.[role.id]?.model || '';
      const result = await call([
        { role: 'system', content: `${role.system}\n${specialistSchema}\n${roundInstruction}` },
        { role: 'user', content: JSON.stringify({ idea: ideaPayload(idea), previous, round: roundNumber, maxRounds: config.maxRounds }) },
      ], 1200, { model });
      return { id: role.id, name: role.name, model: model || 'default', ...result.data };
    }));

    const moderatorModel = config.agents?.MOD?.model || '';
    const moderator = await call([
      { role: 'system', content: moderatorSchema },
      { role: 'user', content: JSON.stringify({ idea: ideaPayload(idea), round: roundNumber, maxRounds: config.maxRounds, previous, specialists }) },
    ], 6500, { model: moderatorModel });

    const remaining = openIssues(moderator.data);
    const requirements = Array.isArray(moderator.data?.requirements) ? moderator.data.requirements : [];
    const modules = Array.isArray(moderator.data?.modules) ? moderator.data.modules : [];
    const requestedStatus = moderator.data?.convergence?.status || 'continue';
    const canConverge = requirements.length >= 2 && modules.length >= 2 && remaining.length === 0 && requestedStatus === 'converged';
    const status = requestedStatus === 'escalate'
      ? 'escalated'
      : canConverge
        ? 'converged'
        : roundNumber >= config.maxRounds
          ? 'escalated'
          : 'continue';
    const focus = moderator.data?.convergence?.nextRoundFocus || remaining.map(issue => issue.title || issue.blocker || issue.id);
    const roundResult = {
      round: roundNumber,
      startedAt: roundStartedAt,
      completedAt: new Date().toISOString(),
      status,
      reason: status === 'converged'
        ? '本轮议题已收敛，形成候选方案'
        : status === 'escalated'
          ? (requestedStatus === 'escalate' ? 'Moderator 判断需要人工裁决' : '达到最大轮次仍未收敛，升级人工裁决')
          : '仍有开放议题，进入下一轮',
      remainingIssues: remaining,
      nextRoundFocus: focus,
      agents: specialists,
      moderator: moderator.data,
      moderatorRaw: moderator.raw,
    };
    rounds.push(roundResult);
    previous = previousContext(roundResult);
    if (status === 'converged') { stopReason = 'converged'; break; }
    if (status === 'escalated') { stopReason = 'escalated'; break; }
  }

  const finalRound = rounds.at(-1);
  return {
    mode: 'deepseek-multi-round-agent',
    startedAt,
    completedAt: new Date().toISOString(),
    maxRounds: config.maxRounds,
    roundCount: rounds.length,
    stopReason,
    rounds,
    agents: finalRound?.agents || [],
    moderator: finalRound?.moderator || {},
    moderatorRaw: finalRound?.moderatorRaw || '',
    agentConfig: config,
  };
}