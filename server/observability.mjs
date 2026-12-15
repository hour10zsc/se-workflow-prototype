function categoryOf(type) {
  if (type.startsWith('workflow.') || type.startsWith('run.')) return 'lifecycle';
  if (type.startsWith('requirements.')) return 'requirements';
  if (type.startsWith('design.')) return 'design';
  if (type.startsWith('node.')) return 'execution';
  if (type.startsWith('human.')) return 'human';
  if (type.startsWith('gate.')) return 'gate';
  if (type.startsWith('model.')) return 'model';
  if (type.startsWith('tool.')) return 'tool';
  return 'runtime';
}

function durationMs(start, end = new Date().toISOString()) {
  if (!start) return 0;
  return Math.max(0, new Date(end).getTime() - new Date(start).getTime());
}

export class ObservabilityService {
  constructor(store) { this.store = store; }

  record(runId, type, payload = {}, meta = {}) {
    return this.store.recordObservation({
      runId,
      traceId: meta.traceId || runId,
      category: meta.category || categoryOf(type),
      type,
      nodeId: meta.nodeId || payload.nodeId || null,
      actor: meta.actor || payload.actor || 'system',
      payload,
      createdAt: meta.createdAt,
    });
  }

  events(runId, filter = {}) {
    return this.store.listObservations({ runId, ...filter });
  }

  summary(runId) {
    const run = this.store.getRun(runId);
    if (!run) return null;
    const events = this.events(runId, { limit: 5000 });
    const completed = run.nodes.filter(node => ['succeeded','failed'].includes(node.status)).length;
    const succeeded = run.nodes.filter(node => node.status === 'succeeded').length;
    const failed = run.nodes.filter(node => node.status === 'failed').length;
    const nodeDurations = run.nodes.map(node => ({
      nodeId: node.id, name: node.name, kind: node.kind, key:node.key, status: node.status, taskIds: node.taskIds || [], dependsOn:node.dependsOn || [], attemptCount:node.attemptCount||0, maxAttempts:node.maxAttempts||1,
      durationMs: durationMs(node.startedAt, node.finishedAt || new Date().toISOString()),
      exitCode: node.exitCode,
    }));
    const tasks = (run.tasks || []).map(task => ({ ...task }));
    const attempts = this.store.listNodeAttempts(runId);
    const approvals = this.store.listApprovals(runId);
    const artifacts = this.store.listArtifacts(runId);
    const deployments = this.store.listDeployments(runId);
    const verifiedTasks = tasks.filter(task => task.status === 'verified').length;
    const blockedTasks = tasks.filter(task => task.status === 'blocked').length;
    const categories = {};
    for (const event of events) categories[event.category] = (categories[event.category] || 0) + 1;
    return {
      runId,
      status: run.status,
      workflowTemplate: run.workflowTemplate,
      nodeCount: run.nodes.length,
      completed,
      succeeded,
      failed,
      completionRate: run.nodes.length ? Math.round(completed / run.nodes.length * 100) : 0,
      successRate: completed ? Math.round(succeeded / completed * 100) : 0,
      durationMs: durationMs(run.startedAt || run.createdAt, run.finishedAt || new Date().toISOString()),
      eventCount: events.length,
      categories,
      nodes: nodeDurations,
      tasks,
      taskCount: tasks.length,
      verifiedTasks,
      blockedTasks,
      taskCoverage: tasks.length ? Math.round(verifiedTasks / tasks.length * 100) : 0,
      attempts,
      attemptCount: attempts.length,
      approvals,
      artifacts,
      deployments,
      retries: Math.max(0,attempts.length - run.nodes.length),
      humanWaits: approvals.length || events.filter(event => event.type === 'human.waiting').length,
      error: run.error,
    };
  }

  replay(runId) {
    const run = this.store.getRun(runId);
    if (!run) return null;
    const events = this.events(runId, { limit: 5000 });
    const frames = events.map((event, index) => ({
      index, id: event.id, type: event.type, category: event.category,
      nodeId: event.nodeId, actor: event.actor, createdAt: event.createdAt,
      snapshot: event.payload?.run || null,
      payload: event.payload,
    }));
    return { runId, run, summary: this.summary(runId), frames };
  }

  runs(limit = 50) {
    return this.store.listRuns(limit).map(run => ({ ...run, summary: this.summary(run.id) }));
  }

  globalMetrics() {
    const runs = this.runs(100);
    const completed = runs.filter(run => ['succeeded','failed','cancelled','rolled_back'].includes(run.status));
    return {
      totalRuns: runs.length,
      succeeded: runs.filter(run => run.status === 'succeeded').length,
      failed: runs.filter(run => run.status === 'failed').length,
      running: runs.filter(run => ['running','paused'].includes(run.status)).length,
      successRate: completed.length ? Math.round(completed.filter(run => run.status === 'succeeded').length / completed.length * 100) : 0,
      averageDurationMs: completed.length ? Math.round(completed.reduce((sum, run) => sum + run.summary.durationMs, 0) / completed.length) : 0,
      totalEvents: runs.reduce((sum, run) => sum + run.summary.eventCount, 0),
      templates: Object.fromEntries([...new Set(runs.map(run => run.workflowTemplate))].map(id => [id, runs.filter(run => run.workflowTemplate === id).length])),
    };
  }
}
