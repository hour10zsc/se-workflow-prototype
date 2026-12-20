import { chatJson, MAX_DISCUSSION_ROUNDS } from './model.mjs';

export const DISCUSSION_ROLES = [
  {
    id: 'BIZ', name: 'Product / Business Agent',
    system: '你是产品与业务 Agent。从用户价值、目标用户、业务范围、优先级、交互流程、使用体验和可衡量收益角度分析，不设计技术实现。',
  },
  {
    id: 'ARCH', name: 'Architecture / Technical Agent',
    system: '你是架构与技术 Agent。分析系统边界、架构、接口、数据、非功能约束、开发可行性、工作量和技术风险，不替代 PO 做业务批准。',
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
  '未解决问题必须写为 Open/Discussing/Escalated；openQuestions 只填写真正还待澄清的问题，已解决后应移除。如果仍有 Open/Discussing 议题，status 必须是 continue；只有议题全部 Resolved/Closed 后，才允许 converged；出现必须由人裁决的高风险冲突时可 escalate。',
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

const critiqueSchema = [
  '阶段：CROSS_CRITIQUE。阅读本轮其他专业席的独立提案，逐一指出冲突、遗漏、不合理假设或可验证性问题。不能虚构其他席位的观点。',
  '只返回 JSON：{"critiques":[{"targetRole":string,"issue":string,"evidence":string,"suggestion":string,"blocking":boolean,"needsHuman":boolean}],"summary":string}。',
  '没有问题可以返回空 critiques；必须依据提供的原始需求和提案。不要自行裁决必须由人决定的取舍。'
].join('\n');
const voteSchema = [
 '阶段：CONSENSUS_VOTE。阅读同一轮已经冻结的完整候选方案、全部独立提案和质疑记录。对候选中的每一条需求分别投票。',
 '只返回 JSON：{"candidateVersion":string,"votes":[{"requirementId":string,"decision":"agree|reserve|oppose","reason":string,"blocking":boolean,"needsHuman":boolean}]}。',
 '必须逐条覆盖给定需求编号，不得漏投、重复投票或修改候选内容。reserve 只有明确不阻塞时才允许通过；oppose 必须明确原因。无法根据用户原始约束进行判断的高风险业务决策标记 needsHuman=true。'
].join('\n');
const list=value=>Array.isArray(value)?value:[];
const text=value=>typeof value==='string'?value.trim():'';
const firstText=(object,keys)=>{for(const key of keys){const value=text(object?.[key]);if(value)return value;}return '';};
const asBool=(value,fallback=false)=>{if(typeof value==='boolean')return value;if(typeof value==='number')return value!==0;if(typeof value==='string'){const normalized=value.trim().toLowerCase();if(['true','1','yes','是','需要'].includes(normalized))return true;if(['false','0','no','否','不需要',''].includes(normalized))return false;}return fallback;};
const textArray=value=>Array.isArray(value)?value.map(text).filter(Boolean):(text(value)?[text(value)]:[]);
const issueOpen=i=>!['Resolved','Closed'].includes(i.status);
const candidateRequirements=moderator=>list(moderator?.requirements).map((r,i)=>({...r,id:'R'+String(i+1).padStart(2,'0')}));
function previousContext(round){
 if(!round)return null;
 return {candidate:round.revision?.candidate||round.moderator,previousCandidate:round.moderator,critique:round.critiques,votes:round.votes,blocking:round.blocking,nextRoundFocus:round.nextRoundFocus,revision:round.revision};
}
function normalizeCritique(data,role,peers){
 if(!Array.isArray(data?.critiques))throw new Error(role.id+' 未返回有效交叉质疑列表');
 return {id:role.id,name:role.name,summary:text(data.summary),critiques:data.critiques.map(c=>{
  if(!peers.includes(c?.targetRole)||!text(c.issue)||!text(c.evidence)||!text(c.suggestion)||typeof c.blocking!=='boolean'||typeof c.needsHuman!=='boolean')throw new Error(role.id+' 的交叉质疑缺少目标、依据或阻塞标记');
  return {targetRole:c.targetRole,issue:text(c.issue),evidence:text(c.evidence),suggestion:text(c.suggestion),blocking:c.blocking,needsHuman:c.needsHuman};
 })};
}
// 仅作为严格结构重试仍失败后的降级恢复：保留模型确实提出的关切，缺失字段明确标注，
// 绝不让一次格式缺失导致整轮付费讨论作废；降级会产生 schemaWarnings 留痕。
function normalizeCritiqueLenient(data,role,peers){
 const raw=Array.isArray(data)?data:Array.isArray(data?.critiques)?data.critiques:[];
 const warnings=[],critiques=[];
 if(!Array.isArray(data?.critiques))warnings.push(role.id+' 未返回标准 critiques 数组，已按可解析内容降级处理');
 for(const item of raw){
  if(item==null)continue;
  if(typeof item==='string'){
   const issue=text(item);if(!issue)continue;
   critiques.push({targetRole:peers[0]||role.id,issue,evidence:'模型以纯文本提出质疑，未附结构化依据',suggestion:'请相关席位在下一轮澄清该关切',blocking:true,needsHuman:false,degraded:true});
   warnings.push(role.id+' 以纯文本返回质疑，已按阻塞关切保留');
   continue;
  }
  if(typeof item!=='object'){warnings.push(role.id+' 有一条质疑不是对象，已忽略该条');continue;}
  const issue=firstText(item,['issue','problem','concern','message','title','description','question']);
  const evidence=firstText(item,['evidence','basis','reason','rationale','example','support']);
  const suggestion=firstText(item,['suggestion','recommendation','advice','fix','action','proposal']);
  if(!issue&&!evidence&&!suggestion){warnings.push(role.id+' 有一条质疑缺少问题、依据和建议，已忽略该条');continue;}
  let target=firstText(item,['targetRole','target','againstRole','to','role']);
  if(!peers.includes(target)){
   const labels={BIZ:['业务','产品'],ARCH:['技术','架构'],QA:['质量','测试'],DEV:['开发'],UX:['体验','交互']};
   const guessed=peers.find(peer=>target.toUpperCase()===peer||(labels[peer]||[]).some(word=>target.includes(word)));
   target=guessed||peers[0]||role.id;
  }
  const needsHuman=asBool(item.needsHuman??item.needs_human??item.human,false);
  const blocking=asBool(item.blocking??item.isBlocking??item.blocker,false)||needsHuman;
  critiques.push({targetRole:target,issue:issue||evidence||suggestion,evidence:evidence||issue||'模型未提供明确依据（已降级保留）',suggestion:suggestion||'请责任席位在下一轮澄清',blocking,needsHuman,degraded:true});
  warnings.push(role.id+' 的质疑缺少部分字段，已自动补齐目标、依据或建议并保留其阻塞语义');
 }
 return {id:role.id,name:role.name,summary:text(data?.summary)||'模型交叉质疑格式不完整，已自动规范化',critiques,warnings:[...new Set(warnings)]};
}
export function evaluateConsensus(candidate,roleVotes,expectedRoles,version){
 const reqs=candidateRequirements(candidate), ids=reqs.map(r=>r.id), known=new Set(ids);
 const blocking=[],votes=[];
 for(const role of expectedRoles){
  const envelope=roleVotes.find(v=>v.id===role);
  for(const req of reqs){
   const matching=list(envelope?.data?.votes).filter(v=>v?.requirementId===req.id);
   const v=matching[0];
   const valid=envelope?.data?.candidateVersion===version&&matching.length===1&&['agree','reserve','oppose'].includes(v?.decision)&&Boolean(text(v.reason))&&typeof v.blocking==='boolean'&&typeof v.needsHuman==='boolean';
   const entry=valid?{role,requirementId:req.id,decision:v.decision,reason:text(v.reason),blocking:v.blocking||v.decision==='oppose'||v.needsHuman,needsHuman:v.needsHuman}:{role,requirementId:req.id,decision:'missing',reason:'投票缺失、重复、版本不一致或格式不完整',blocking:true,needsHuman:false};
   votes.push(entry);if(entry.blocking)blocking.push({id:role+'-'+req.id,title:req.title,reason:entry.reason,role,requirementId:req.id,needsHuman:entry.needsHuman});
  }
  if(list(envelope?.data?.votes).some(v=>!known.has(v?.requirementId)))blocking.push({id:role+'-unknown',title:'投票覆盖异常',reason:'存在未冻结的需求编号',role,needsHuman:false});
 }
 const issues=list(candidate?.issues).filter(issueOpen);
 if(!Array.isArray(candidate?.issues))blocking.push({id:'issue-format',title:'议题记录不完整',reason:'主持人未提供有效议题列表',needsHuman:false});
 for(const q of list(candidate?.openQuestions))if(text(q?.text))blocking.push({id:'question-'+blocking.length,title:text(q.text),reason:'仍待澄清',needsHuman:false});
 for(const i of issues)blocking.push({id:text(i.id)||'ISSUE-'+blocking.length,title:text(i.title)||'未解决议题',reason:text(i.blocker)||'仍未解决',needsHuman:i.status==='Escalated'});
 if(reqs.length<2||reqs.length>8||list(candidate?.modules).length<2||reqs.some(r=>!text(r.title)||!text(r.rule)||!list(r.acceptance).some(x=>text(x))))blocking.push({id:'candidate-format',title:'候选规格不完整',reason:'需求、模块或可验证验收标准不足',needsHuman:false});
 if(candidate?.convergence?.status!=='converged')blocking.push({id:'moderator-status',title:'主持人未确认收敛',reason:text(candidate?.convergence?.rationale)||'仍需复审',needsHuman:candidate?.convergence?.status==='escalate'});
 const rows=reqs.map(r=>{const entries=votes.filter(v=>v.requirementId===r.id);return {id:r.id,title:r.title,status:entries.some(v=>v.blocking)?'blocked':entries.some(v=>v.decision==='reserve')?'reserved':'agreed',votes:entries};});
 return {version,votes,rows,blocking,converged:blocking.length===0,needsHuman:blocking.some(b=>b.needsHuman)};
}
export function discussionPrd(candidate,{version='',human=false,decision='',basis=''}={}){
 const p=candidate?.proposal||{},reqs=candidateRequirements(candidate);
 const lines=['# 产品需求文档（PRD）','','- 版本：'+version,'- 状态：'+(human?'人工裁决通过（不是全员投票共识）':'专业席投票达成共识，待后续人工审批'),'','## 产品目标',text(candidate.goals)||text(p.summary),'','## 范围',...list(p.scope).map(x=>'- '+x),'','## 范围外',...list(p.outOfScope).map(x=>'- '+x),'','## 功能需求'];
 for(const r of reqs)lines.push('', '### '+r.id+' '+r.title,'- 优先级：'+(r.priority||''),'- 用户：'+(r.role||''),'- 业务规则：'+r.rule,'- 接口：'+(r.api||''),'- 数据：'+(r.data||''),'- 依赖：'+list(r.deps).join('、'),'- 验收标准：',...list(r.acceptance).map(x=>'  - '+x));
 lines.push('','## 模块',...list(candidate.modules).map(m=>'- '+m.name+'：'+m.duty),'','## 技术与约束',text(candidate.tech),text(candidate.interfaces),text(candidate.dataModel),text(candidate.exceptions),'','## 风险',...list(candidate.risks).map(x=>'- '+x));
 if(human)lines.push('','## 人工裁决',decision,basis);
  return lines.join('\n')+'\n';
}
const rulingSchema=[
 '你是本次需求讨论的 Moderator Agent，现在执行「主持人裁决建议」阶段。',
 '职责边界：你只能对上一轮升级的分歧给出有理由的、供下一轮重新讨论使用的裁决建议；这些建议是 AI 主持人意见，不是人工批准，不得写“已获人工批准/最终批准”，最终方案仍需后续人工审批与基线确认。',
 '裁决原则：以最小可验证闭环、原始想法卡的约束和已批准范围为准，优先消除口径不一致，避免擅自扩大范围。',
 '对每个分歧给出一个明确、可执行、可验收的默认口径（例如二选一、具体上限、单一数据目录、明确保存方式）；普通产品取舍由你基于原始约束作出建议，不要重复标为必须人工裁决；只有涉及法律、伦理、重大资金、不可逆高风险承诺时才可在 needsHuman 标 true。',
 '必须逐条回应输入 escalation 中的未决议题和阻塞项，不得遗漏或用“另行确认”代替具体建议。',
 '只返回严格 JSON，不要 Markdown：{"summary":"本轮裁决建议总述","rulings":[{"topic":"对应的分歧主题","question":"你解决的争议问题","decision":"明确可执行的裁决口径","reason":"依据原始想法/约束/最小闭环的理由","impact":"对需求、验收或范围的影响","needsHuman":false}],"nextRoundFocus":["下一轮需复核的事项"],"instructionsToSpecialists":["要求下一轮专业席遵守的边界"]}。rulings 至少 1 条。'
].join('\n');

/**
 * 让 Moderator 对升级的分歧逐项给出可执行裁决建议（非人工裁决）。
 * 返回结构会随下一轮 Agent 讨论的 previous 上下文传入，供专业席重新提案、质疑与投票。
 */
export async function proposeModeratorRuling(idea, agentRun, options={}){
 const call=options.chatJson||chatJson;
 const connection={model:options.agentConfig?.agents?.MOD?.model||options.model||'',provider:options.agentConfig?.agents?.MOD?.provider||options.provider||'',signal:options.signal};
 const round=list(agentRun?.rounds).at(-1)||{};
 const grouped=new Map();
 for(const item of list(agentRun?.blocking)){
  const title=text(item?.title)||'未命名分歧';
  const previousGroup=grouped.get(title)||{topic:title,needsHuman:false,roles:[],reasons:[]};
  if(item?.needsHuman)previousGroup.needsHuman=true;
  if(item?.role&&!previousGroup.roles.includes(item.role))previousGroup.roles.push(item.role);
  const reason=text(item?.reason);
  if(reason&&!previousGroup.reasons.includes(reason))previousGroup.reasons.push(reason);
  grouped.set(title,previousGroup);
 }
 const escalation={
  blockers:[...grouped.values()].slice(0,40).map(item=>({...item,reasons:item.reasons.slice(0,3)})),
  remainingIssues:list(round.remainingIssues).slice(0,40),
  nextRoundFocus:list(round.nextRoundFocus).slice(0,40),
  openCritiques:list(round.critiques).flatMap(entry=>list(entry?.critiques).filter(c=>c?.needsHuman||c?.blocking).map(c=>({from:entry.id,targetRole:c.targetRole,issue:c.issue,evidence:c.evidence,suggestion:c.suggestion,blocking:c.blocking,needsHuman:c.needsHuman}))).slice(0,40)
 };
 const candidate=agentRun?.synthesis||agentRun?.moderator||round.synthesis||{};
 const payload={idea:ideaPayload(idea),round:round.round||agentRun?.roundCount||1,escalation,previousCandidate:{proposal:candidate.proposal,requirements:candidate.requirements,issues:candidate.issues,convergence:candidate.convergence,decision:candidate.decision}};
 options.signal?.throwIfAborted();
 const normalize=(data,lenient=false)=>{
  const source=Array.isArray(data?.rulings)?data.rulings:Array.isArray(data?.decisions)?data.decisions:Array.isArray(data?.recommendations)?data.recommendations:Array.isArray(data)?data:[];
  const rulings=[];
  for(const item of source.slice(0,50)){
   if(typeof item==='string'){
    const decision=text(item);if(decision&&lenient)rulings.push({topic:'主持人对分歧的整体建议',question:'',decision,reason:'主持人基于原始想法与约束给出建议（降级解析）',impact:'',needsHuman:false,degraded:true});
    continue;
   }
   if(!item||typeof item!=='object')continue;
   const decision=firstText(item,['decision','ruling','suggestion','recommendation','answer','conclusion','advice']);
   let reason=firstText(item,['reason','rationale','basis','why','evidence']);
   const topic=firstText(item,['topic','question','title','issue'])||'未命名分歧';
   if(!decision)continue;
   if(!reason){if(!lenient)continue;reason='主持人基于原始想法与约束给出建议（模型未单列理由，降级解析）';}
   rulings.push({topic,question:firstText(item,['question','issue'])||topic,decision,reason,impact:firstText(item,['impact','effect','influence']),needsHuman:asBool(item.needsHuman??item.needs_human??item.human,false),...(lenient?{degraded:true}:{})});
  }
  if(!rulings.length&&lenient){
   const summary=text(data?.summary)||text(data?.recommendation)||text(data?.answer)||text(typeof data==='string'?data:'');
   if(summary)rulings.push({topic:'主持人对本轮分歧的整体建议',question:'',decision:summary,reason:'模型未按 rulings 数组返回，已从总述降级提取',impact:'',needsHuman:false,degraded:true});
  }
  if(!rulings.length)throw Object.assign(new Error(lenient?'Moderator 的裁决建议缺少可解析的明确决定':'Moderator 未返回有效的裁决建议 JSON'),{statusCode:502});
  return {summary:text(data?.summary)||'主持人依据原始想法与约束给出分歧处理建议',rulings,nextRoundFocus:textArray(data?.nextRoundFocus),instructionsToSpecialists:textArray(data?.instructionsToSpecialists)};
 };
 const finish=(normalized,degraded,raw)=>({protocol:'moderator-ruling-v1',...normalized,provider:connection.provider||'',model:connection.model||'',at:new Date().toISOString(),binding:false,source:'moderator-agent',degraded,raw:String(raw||'').slice(0,20000)});
 let result=null,lastError=null;
 for(let attempt=1;attempt<=2;attempt++){
  const retryNote=attempt>1?`\n上一次输出未通过结构校验：${lastError?.message||'格式无效'}。请保留原有裁决内容，严格返回一个 JSON 对象及非空 rulings 数组；每条必须包含 topic、question、decision、reason、impact、needsHuman 布尔值。`:'';
  result=await call([{role:'system',content:rulingSchema+retryNote},{role:'user',content:JSON.stringify(payload)}],5000,connection);
  options.signal?.throwIfAborted();
  try{return finish(normalize(result?.data,false),false,result?.raw);}catch(error){lastError=error;}
 }
 let normalized;
 try{normalized=normalize(result?.data,true);}catch{throw lastError||Object.assign(new Error('Moderator 未返回有效的裁决建议 JSON'),{statusCode:502});}
 return finish(normalized,true,result?.raw);
}
export async function runAgentDiscussion(idea, options = {}) {
 const call=options.chatJson||chatJson, config={maxRounds:MAX_DISCUSSION_ROUNDS,agents:options.agentConfig?.agents||{}};
 const enabledRoles=DISCUSSION_ROLES.filter(role=>config.agents?.[role.id]?.enabled!==false);
 if(enabledRoles.length<2)throw Object.assign(new Error('多 Agent 循环至少需要启用 2 个专家 Agent'),{statusCode:422});
 const startedAt=new Date().toISOString(),rounds=[];
 let previous=options.previous||null,stopReason='escalated';
 const moderatorRuling=options.previous?.moderatorRuling||null;
 const moderatorBoundary=moderatorRuling?'上一轮分歧已由主持人给出裁决建议（moderatorRuling）。这些是 AI 主持人的建议口径，不是人工批准；请在此边界内重新提案、质疑和整合，针对同一事项给出符合该口径的明确设计，不要因同一问题重复要求人工裁决，除非发现新的重大风险事实。':'';
 let phase=null,roles={};
 const publish=()=>options.onProgress?.({...phase,roles:{...roles},done:Object.values(roles).filter(s=>s==='done').length,total:Object.keys(roles).length,maxRounds:MAX_DISCUSSION_ROUNDS});
 const begin=(round,stage,ids)=>{
  options.signal?.throwIfAborted();
  phase={round,stage,phaseStartedAt:new Date().toISOString()};roles=Object.fromEntries(ids.map(id=>[id,'waiting']));publish();
 };
 const callRole=async(role,round,stage,system,payload,maxTokens)=>{
  const connection={model:config.agents?.[role]?.model||'',provider:config.agents?.[role]?.provider||'',signal:options.signal};
  options.signal?.throwIfAborted();roles[role]='running';publish();
  try{const result=await call([{role:'system',content:system},{role:'user',content:JSON.stringify(payload)}],maxTokens,connection);options.signal?.throwIfAborted();roles[role]='done';publish();return result;}
  catch(error){roles[role]='failed';publish();throw Object.assign(new Error('第 '+round+' 轮 · '+stage+' · '+role+'（'+(connection.provider||'默认服务商')+' / '+(connection.model||'默认模型')+'）：'+error.message,{cause:error}),{statusCode:error.statusCode||502});}
 };
 const specialistBatch=async task=>{
  const all=await Promise.allSettled(enabledRoles.map(task)),failure=all.find(r=>r.status==='rejected');
  if(failure)throw failure.reason;
  return all.map(r=>r.value);
 };
 for(let round=1;round<=MAX_DISCUSSION_ROUNDS;round++){
  const roundStartedAt=new Date().toISOString(),base={idea:ideaPayload(idea),round,maxRounds:MAX_DISCUSSION_ROUNDS,previous,...(moderatorRuling?{moderatorRuling}:{})};
  begin(round,'独立提案',enabledRoles.map(r=>r.id));
  const agents=await specialistBatch(async role=>{
   let lastError=null;
   for(let attempt=1;attempt<=2;attempt++){
    const retryNote=attempt>1?`\n上一次输出未通过结构校验：${lastError.message}。请保留原有实质分析，补全全部固定字段，只返回一个严格 JSON 对象。`:'';
    const result=await callRole(role.id,round,attempt>1?'独立提案（格式重试）':'独立提案',role.system+'\n阶段：INDEPENDENT_PROPOSAL。'+(previous?'围绕上一轮修订草案、投票反对理由及未解决项提出修订，不要重复已解决议题。':'从原始想法出发独立提出建议。')+(moderatorBoundary?'\n'+moderatorBoundary:'')+retryNote+'\n'+specialistSchema,attempt>1?{...base,validationFeedback:lastError.message}:base,2400);
    if(result.data&&typeof result.data==='object'&&!Array.isArray(result.data))return {...result.data,id:role.id,name:role.name,model:config.agents?.[role.id]?.model||'default',provider:config.agents?.[role.id]?.provider||'default'};
    lastError=new Error(role.id+' 未返回有效提案');
   }
   throw lastError;
  });
  begin(round,'交叉质疑',enabledRoles.map(r=>r.id));
  const critiques=await specialistBatch(async role=>{
   const peerProposals=agents.filter(a=>a.id!==role.id);
   let lastError=null,lastResult=null;
   for(let attempt=1;attempt<=2;attempt++){
    const retryNote=attempt>1?`\n上一次输出未通过结构校验：${lastError.message}。每个 critique 必须包含 targetRole、issue、evidence、suggestion、blocking（布尔值）、needsHuman（布尔值），不得缺字段或改写为字符串；没有问题可返回空 critiques 数组。只返回严格 JSON。`:'';
    lastResult=await callRole(role.id,round,attempt>1?'交叉质疑（格式重试）':'交叉质疑',role.system+'\n'+critiqueSchema+(moderatorBoundary?'\n'+moderatorBoundary:'')+retryNote,attempt>1?{...base,validationFeedback:lastError.message,ownProposal:agents.find(a=>a.id===role.id),peerProposals}:{...base,ownProposal:agents.find(a=>a.id===role.id),peerProposals},2600);
    try{return normalizeCritique(lastResult.data,role,peerProposals.map(p=>p.id));}
    catch(error){lastError=error;}
   }
   // 两次严格结构校验仍未通过时不再让整轮付费讨论作废：按可解析内容降级保留关切并留痕。
   return normalizeCritiqueLenient(lastResult?.data,role,peerProposals.map(p=>p.id));
  });
  const critiqueWarnings=critiques.flatMap(entry=>Array.isArray(entry.warnings)?entry.warnings:[]);
  begin(round,'主持人整合',['MOD']);
  let synthesis=null,moderator=null,lastSynthesisError=null;
  for(let attempt=1;attempt<=2;attempt++){
   const retryNote=attempt>1?`\n上一次输出未通过结构校验：${lastSynthesisError.message}。请保留原候选内容，严格按固定字段返回完整 JSON，requirements 必须为 2–8 条。`:'';
   synthesis=await callRole('MOD',round,attempt>1?'主持人整合（格式重试）':'主持人整合',moderatorSchema+'\n阶段：MODERATOR_SYNTHESIS。必须逐条处理交叉质疑中的阻塞意见，保留明确未解决的问题；如上一轮存在修订草案、人工裁决或主持人裁决建议（moderatorRuling），必须复核并落实；对 moderatorRuling 已给出建议口径的争议，逐项写入候选并标记 Resolved，不得继续遗留为待人工项。不得自行宣布投票通过。'+retryNote,attempt>1?{...base,validationFeedback:lastSynthesisError.message,specialists:agents,critiques}:{...base,specialists:agents,critiques},6500);
   const candidate=synthesis.data;
   if(candidate&&typeof candidate==='object'&&Array.isArray(candidate.requirements)&&candidate.requirements.length>=2&&candidate.requirements.length<=8){moderator=candidate;break;}
   lastSynthesisError=new Error('Moderator 候选方案缺少 2–8 条可投票需求');
  }
  if(!moderator)throw lastSynthesisError;
  // Freeze the exact version read by each voter; identifiers are assigned by the controller.
  moderator.requirements=candidateRequirements(moderator);
  const version='PRD-R'+String(round).padStart(2,'0');
  begin(round,'独立投票',enabledRoles.map(r=>r.id));
  const roleVotes=await specialistBatch(async role=>{
   const result=await callRole(role.id,round,'独立投票',role.system+'\n'+voteSchema+(moderatorBoundary?'\n'+moderatorBoundary:''),{idea:base.idea,round,candidateVersion:version,candidate:moderator,specialists:agents,critiques,...(moderatorRuling?{moderatorRuling}:{})},3000);
   return {id:role.id,data:result.data};
  });
  const verdict=evaluateConsensus(moderator,roleVotes,enabledRoles.map(r=>r.id),version);
  // Explicit requests for human decision in critique must never be silently closed by a model vote.
  for(const entry of critiques)for(const c of entry.critiques)if(c.needsHuman){verdict.blocking.push({id:entry.id+'-human',title:c.issue,reason:c.suggestion,role:entry.id,needsHuman:true});verdict.needsHuman=true;verdict.converged=false;}
  const status=verdict.needsHuman?'escalated':verdict.converged?'converged':round===MAX_DISCUSSION_ROUNDS?'escalated':'continue';
  const remainingIssues=list(moderator.issues).filter(issueOpen);
  const nextRoundFocus=[...new Set([...list(moderator.convergence?.nextRoundFocus),...verdict.blocking.map(b=>b.title+'：'+b.reason)])];
  const current={round,startedAt:roundStartedAt,completedAt:new Date().toISOString(),status,reason:status==='converged'?'全部需求投票齐全，无阻塞性反对或未决议题':status==='escalated'?(verdict.needsHuman?'存在必须由人工裁决的议题':'达到 5 轮上限仍未形成共识'):'存在未通过的需求投票或未解决议题，修订候选方案',remainingIssues,nextRoundFocus,agents,critiques,moderator,moderatorRaw:synthesis.raw,version,votes:verdict.votes,voteRows:verdict.rows,blocking:verdict.blocking,protocol:'proposal-critique-synthesis-vote-v1',schemaWarnings:critiqueWarnings,degraded:critiqueWarnings.length>0};
  if(status==='continue'){
   begin(round,'方案修订',['MOD']);
   const revised=await callRole('MOD',round,'方案修订',moderatorSchema+'\n阶段：CANDIDATE_REVISION。逐条响应未通过投票、质疑和未解决议题，修订完整候选方案。输出仅为下一轮重新讨论的草案，尚未通过投票。'+(moderatorBoundary?'\n'+moderatorBoundary:''),{idea:base.idea,round,previousCandidate:moderator,critiques,votes:verdict.votes,blocking:verdict.blocking,nextRoundFocus,...(moderatorRuling?{moderatorRuling}:{})},6500);
   const candidate=revised.data;
   if(!candidate||!Array.isArray(candidate.requirements)||candidate.requirements.length<2||candidate.requirements.length>8)throw new Error('修订方案没有有效需求');
   current.revision={version:version+'-draft',candidate,at:new Date().toISOString()};
   current.completedAt=current.revision.at;
  }
  rounds.push(current);previous=previousContext(current);
  if(status!=='continue'){stopReason=status;break;}
 }
 const finalRound=rounds.at(-1);
 return {mode:'deepseek-multi-round-agent',protocol:'proposal-critique-synthesis-vote-v1',startedAt,completedAt:new Date().toISOString(),maxRounds:MAX_DISCUSSION_ROUNDS,roundCount:rounds.length,stopReason,rounds,agents:finalRound.agents,moderator:finalRound.moderator,moderatorRaw:finalRound.moderatorRaw,agentConfig:config,moderatorRuling:moderatorRuling||null,prd:stopReason==='converged'?discussionPrd(finalRound.moderator,{version:finalRound.version}):null,blocking:finalRound.blocking};
}
