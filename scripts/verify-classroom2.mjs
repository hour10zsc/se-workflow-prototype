import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {parseSpec,decompose,schedule} from '../dist/engine.mjs';
const root=new URL('../',import.meta.url),out=new URL('../.orchestrator/classroom2-demo/',import.meta.url);
await mkdir(out,{recursive:true});
const summaries=[];
for(const [name,file] of [['web','examples/校园预约系统.md'],['cli','examples/CSV去重命令行工具.md']]){
  const spec=parseSpec(await readFile(new URL(file,root),'utf8'));
  const plan=decompose(spec),planning=schedule(plan.tasks,plan.config.concurrency);
  if(spec.quality.score<80)throw Error(name+' design is incomplete');
  if(name==='cli'&&plan.tasks.some(t=>['frontend','backend'].includes(t.kind)))throw Error('CLI boundary violated');
  if(name==='web'&&planning.peak<2)throw Error('Web fixture should demonstrate parallel API and UI work');
  const slots=new Map(planning.slots.map(s=>[s.id,s]));
  for(const task of plan.tasks)for(const dep of task.deps)if(slots.get(task.id).start<slots.get(dep).end)throw Error('Dependency violated');
  const mermaid=['flowchart LR',...plan.tasks.map(t=>'  '+t.id+'["'+t.title.replace(/"/g,"'")+'"]'),...plan.tasks.flatMap(t=>t.deps.map(dep=>'  '+dep+' --> '+t.id))].join('\n');
  await writeFile(new URL(name+'-plan.json',out),JSON.stringify({plan,planning},null,2));
  await writeFile(new URL(name+'-graph.mmd',out),mermaid);
  summaries.push({name,mode:plan.generation.mode,projectKind:spec.design.projectKind,readiness:spec.quality.score,modules:spec.design.modules.length,tasks:plan.tasks.length,makespan:planning.makespan,peak:planning.peak});
}
await writeFile(new URL('summary.json',out),JSON.stringify(summaries,null,2));
console.log(JSON.stringify(summaries,null,2));
console.log('Artifacts: '+fileURLToPath(out));
