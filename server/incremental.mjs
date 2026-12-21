import { parseSpec } from '../dist/engine.mjs';
export const implementationKinds=new Set(['feature','backend','frontend']);
export function orderedImplementationTasks(tasks){
  const map=new Map(tasks.map(t=>[t.id,t])), result=[], seen=new Set(), visiting=new Set();
  if(map.size!==tasks.length)throw new Error('任务编号重复');
  function visit(id){
    if(seen.has(id))return;
    if(visiting.has(id))throw new Error('任务依赖存在循环');
    const t=map.get(id);if(!t)throw new Error('找不到前置任务 '+id);
    visiting.add(id);for(const dep of t.deps||[])visit(dep);visiting.delete(id);seen.add(id);
    if(implementationKinds.has(t.kind))result.push(t);
  }
  for(const t of tasks)visit(t.id);
  return result;
}
export function acceptanceBaseline(design){
  const original=design?.spec?.original||design?.plan?.spec?.original;
  if(!original)throw new Error('缺少已批准的设计规格');
  const spec=parseSpec(original);
  const tasks=design?.plan?.tasks||[];
  const rows=spec.requirements.map(req=>{
    const declared=spec.design?.acceptance||[];
    const criteria=[...new Set([...(req.acceptanceCriteria||[]).flatMap(text=>{
      const ac=String(text).trim(),linked=declared.find(a=>a.id===ac.toUpperCase());
      return linked?[linked.text]:[ac];
    }),...declared.filter(a=>a.requirementIds?.includes(req.id)).map(a=>a.text)].map(String).map(a=>a.trim()).filter(Boolean))];
    return {id:req.id,title:req.title||req.text||req.id,taskIds:tasks.filter(t=>implementationKinds.has(t.kind)&&t.requirementIds?.includes(req.id)).map(t=>t.id),criteria:criteria.map((text,i)=>({id:req.id+'-AC'+String(i+1).padStart(2,'0'),text}))};
  });
  if(!rows.length||rows.some(r=>!r.criteria.length||!r.taskIds.length))throw new Error('需求基线缺少验收标准或实现任务');
  return rows;
}
export function validateTracePlan(raw,webPlan,baseline){
  const allowed=new Set(baseline.flatMap(r=>r.criteria.map(c=>c.id)));
  const seen=new Set();
  const cases=[];
  for(const [channel,items] of [['http',webPlan.httpCases],['browser',webPlan.browserCases],['review',raw.reviewCases||[]]]){
    if(!Array.isArray(items)||items.length>80)throw new Error('验收用例声明无效');
    for(const item of items){
      const name=String(item.name||'').trim();
      if(!name||name.length>180||seen.has(channel+'|'+name))throw new Error('验收用例名称为空或重复');
      seen.add(channel+'|'+name);
      const declared=channel==='review'?item:(raw[channel+'Cases']||[]).find(c=>c.name===name);
      const ids=declared?.criterionIds;
      if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!allowed.has(id)))throw new Error('验收用例 '+name+' 缺少有效的验收标准编号');
      cases.push({channel,name,criterionIds:[...ids]});
    }
  }
  const covered=new Set(cases.flatMap(c=>c.criterionIds));
  const missing=[...allowed].filter(id=>!covered.has(id));
  if(missing.length)throw new Error('缺少独立验收用例：'+missing.join('、'));
  return cases;
}
export function buildAcceptanceMatrix(baseline,trace=[],evidence={},completedTasks=[]){
  const names=new Set(evidence.review?.passed?evidence.review.testNames||[]:[]);
  const completed=new Set(completedTasks);
  const cases=trace.map(c=>{
    const channel=evidence[c.channel];
    const matched=c.channel==='review'?names.has(c.name):channel?.cases?.some(x=>x.name===c.name&&x.passed===true);
    const executed=c.channel==='review'?Boolean(channel):channel?.cases?.some(x=>x.name===c.name);
    return {...c,status:matched?'passed':executed?'failed':'pending'};
  });
  const rows=baseline.map(r=>{
    const criteria=r.criteria.map(c=>{
      const matches=cases.filter(x=>x.criterionIds.includes(c.id));
      const status=matches.length&&matches.every(x=>x.status==='passed')?'passed':matches.some(x=>x.status==='failed')?'failed':matches.length?'pending':'missing';
      return {...c,status,cases:matches};
    });
    const taskPassed=r.taskIds.length>0&&r.taskIds.every(id=>completed.has(id));
    return {...r,criteria,taskPassed,status:criteria.some(c=>c.status==='failed')?'failed':!taskPassed?'pending':criteria.every(c=>c.status==='passed')?'passed':criteria.some(c=>c.status==='missing')?'missing':'pending'};
  });
  const all=rows.flatMap(r=>r.criteria);
  return {rows,total:rows.length,passed:rows.filter(r=>r.status==='passed').length,criteriaTotal:all.length,criteriaPassed:all.filter(c=>c.status==='passed').length,complete:rows.length>0&&rows.every(r=>r.status==='passed')};
}
