import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createCase, allGates, advance, toDesignSpec, reviewConsensus, approveProposal, confirmBaseline, APPROVAL_RESULTS } from '../classroom1/engine.mjs';
import { parseSpec, decompose, schedule } from '../dist/engine.mjs';

const out = new URL('../.orchestrator/classroom1-demo/', import.meta.url);
await mkdir(out, { recursive: true });
const summaries = [];

for (const sample of ['campus', 'cli']) {
  let state = createCase({ sample });
  const opened = allGates(state);
  if (opened.length < 3) throw new Error(sample + ' 阶段门数量不足');

  let steps = 0;
  while (steps < 14) {
    if (state.stage === 'integration' && !state.proposal.techReviewed) state = reviewConsensus(state).state;
    if (state.stage === 'approval' && !APPROVAL_RESULTS.slice(0, 2).includes(state.approvals.proposal.result)) state = approveProposal(state).state;
    if (state.stage === 'confirmation' && state.approvals.baseline.status !== 'Confirmed') state = confirmBaseline(state).state;
    const result = advance(state);
    state = result.state;
    steps++;
    if (state.trace.every(t => t.status === '已基线')) break;
  }
  if (!state.trace.every(t => t.status === '已基线')) throw new Error(sample + ' 未形成需求基线');
  const finalGates = allGates(state);
  if (!finalGates.every(g => g.passed)) throw new Error(sample + ' 阶段门未通过：' + finalGates.filter(g => !g.passed).map(g => g.id).join(','));

  const specText = toDesignSpec(state, { handoff: true });
  if (!specText.includes('设计版本') || !specText.includes('需求基线')) throw new Error(sample + ' 规格缺少版本或基线');

  // 真正的交接验证：作业 1 的产出必须能被作业 2 的解析器消费。
  const spec = parseSpec(specText);
  if (spec.quality.score < 80) throw new Error(sample + ' 交接规格结构检查不足 80 分');
  if (spec.requirements.length !== state.requirements.length) throw new Error(sample + ' 需求数量在交接中丢失');
  if (spec.design.modules.length !== state.artifacts.modules.length) throw new Error(sample + ' 模块数量在交接中丢失');
  if (sample === 'cli' && spec.design.projectKind !== 'cli') throw new Error('CLI 样例交接后交付形态错误');
  if (sample === 'campus' && spec.tasks) throw new Error('规格阶段不应出现任务');

  const plan = decompose(spec);
  const planning = schedule(plan.tasks, plan.config.concurrency);
  const slots = new Map(planning.slots.map(s => [s.id, s]));
  for (const task of plan.tasks) {
    for (const dep of task.deps) {
      if (slots.get(task.id).start < slots.get(dep).end) throw new Error(task.id + ' 违反依赖约束');
    }
  }
  if (sample === 'cli' && plan.tasks.some(t => ['frontend', 'backend'].includes(t.kind))) throw new Error('CLI 交接后出现 Web 任务');

  const mermaid = ['flowchart LR',
    ...plan.tasks.map(t => '  ' + t.id + '["' + t.title.replace(/"/g, "'") + '"]'),
    ...plan.tasks.flatMap(t => t.deps.map(d => '  ' + d + ' --> ' + t.id))
  ].join('\n');

  await writeFile(new URL(sample + '-idea.json', out), JSON.stringify(state, null, 2));
  await writeFile(new URL(sample + '-events.json', out), JSON.stringify(state.events, null, 2));
  await writeFile(new URL(sample + '-design-spec.md', out), specText);
  await writeFile(new URL(sample + '-plan.json', out), JSON.stringify({ plan, planning }, null, 2));
  await writeFile(new URL(sample + '-graph.mmd', out), mermaid);

  summaries.push({
    sample, mode: plan.generation.mode, projectKind: spec.design.projectKind,
    gates: finalGates.length, gatePassed: finalGates.filter(g => g.passed).length,
    readiness: spec.quality.score, requirements: spec.requirements.length,
    modules: spec.design.modules.length, tasks: plan.tasks.length,
    baseline: state.baseline, events: state.events.length, makespan: planning.makespan
  });
}

await writeFile(new URL('summary.json', out), JSON.stringify(summaries, null, 2));
console.log(JSON.stringify(summaries, null, 2));
console.log('Artifacts: ' + fileURLToPath(out));
