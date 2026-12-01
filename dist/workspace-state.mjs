import { handoffStatus, toDesignSpec } from './requirements.mjs';
export const WORKSPACE_PAGES={
 overview:{title:'流程总览',subtitle:'从当前步骤继续；只有你实际完成的操作才会计入进度。'},
 idea:{title:'想法输入',subtitle:'说明要做什么、为谁解决什么问题，再保存并开始讨论。'},
 discussion:{title:'讨论与方案审批',subtitle:'依次形成方案、确认候选方案、复核评价，最后明确审批结论。'},
 requirements:{title:'需求确认',subtitle:'先检查需求和验收条件，再填写确认人，进入设计阶段。'},
 design:{title:'设计规格',subtitle:'完善当前产品的设计，生成开发任务后自动进入任务编排。'},
 plan:{title:'任务编排',subtitle:'检查任务、依赖和负责人，确认后进入执行。'},
 execution:{title:'执行与验证',subtitle:'进度模拟用于查看排程；实际代码验证会单独记录命令与结果。'},
 evidence:{title:'过程记录',subtitle:'这里只展示本次实际操作形成的记录，不提前生成已完成状态。'}
};
export function workspaceHandoff(state){
 const status=state?handoffStatus(state):{ready:false,reasons:['请先保存想法']};
 if(!status.ready)throw new Error('不能交接：'+status.reasons.join('、'));
 return {flowId:state.id,text:toDesignSpec(state,{handoff:true}),title:state.title,baseline:state.baseline,version:state.designVersion};
}
export function handoffChanged(state,linked){
 if(!linked)return false;
 return !state||!handoffStatus(state).ready||linked.flowId!==state.id||toDesignSpec(state,{handoff:true})!==linked.text;
}
export function workspaceProgress(state,planner,linked,{entry='idea',draftDirty=false}={}){
 const ready=Boolean(state&&!draftDirty&&handoffStatus(state).ready);
 const stale=Boolean(linked&&(draftDirty||handoffChanged(state,linked)));
 const has=action=>Boolean(state?.events?.some(e=>e.action===action));
 const ideaDone=Boolean(state&&!draftDirty&&state.events.some(e=>e.action==='stage.advanced'&&e.from==='intake'));
 const discussionDone=Boolean(ideaDone&&has('human.approval')&&state.approvals.proposal.result==='批准'&&['requirements','confirmation'].includes(state.stage));
 const planReady=Boolean(planner?.generated&&!planner.dirty&&!stale&&(entry==='design'||linked&&ready));
 const approved=Boolean(planReady&&planner.plan.designApproved);
 const currentSnapshot=Boolean(approved&&planner.execution&&planner.execution.sourceFingerprint===planner.baseline&&planner.execution.designRevision===planner.plan.designRevision&&planner.plan.generationId&&planner.execution.plan?.generationId===planner.plan.generationId);
 const verified=Boolean(currentSnapshot&&planner.realRunCurrent&&planner.realRun?.status==='succeeded');
 const stages={idea:entry==='idea'&&ideaDone,discussion:entry==='idea'&&discussionDone,requirements:entry==='idea'&&ready,design:planReady,plan:approved,execution:verified};
 const next=entry==='design'?(!planReady?'design':!approved?'plan':'execution'):!ideaDone?'idea':!discussionDone?'discussion':!ready||!linked||stale?'requirements':!planReady?'design':!approved?'plan':'execution';
 const statuses={};
 for(const key of Object.keys(stages))statuses[key]=entry==='design'&&['idea','discussion','requirements'].includes(key)?'skipped':stages[key]?'done':key===next?'current':'pending';
 const canVisit={overview:true,idea:entry==='idea',discussion:entry==='idea'&&ideaDone,requirements:entry==='idea'&&discussionDone,design:entry==='design'||ready&&Boolean(linked)&&!stale,plan:planReady,execution:approved,evidence:true};
 return {stages,statuses,ready,stale,planReady,currentSnapshot,simulationComplete:currentSnapshot&&planner.execution.status==='completed',next,canVisit,completed:Object.values(stages).filter(Boolean).length,total:entry==='design'?3:6};
}
