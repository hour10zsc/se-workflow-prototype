import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

const now = () => new Date().toISOString();
export const RECOVERY_MESSAGE = '服务重启：在途节点已标记失败，运行已暂停，可从界面继续或重试。';
const parseJson = (value, fallback = null) => {
  try { return value ? JSON.parse(value) : fallback; } catch { return fallback; }
};

export class OrchestratorStore {
  constructor(dataDir) {
    mkdirSync(dataDir, { recursive: true });
    this.dataDir = dataDir;
    this.db = new DatabaseSync(path.join(dataDir, 'orchestrator.sqlite'));
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, root_path TEXT NOT NULL, base_ref TEXT NOT NULL,
        test_command TEXT NOT NULL DEFAULT '', lint_command TEXT NOT NULL DEFAULT '', build_command TEXT NOT NULL DEFAULT '',
        workflow_template TEXT NOT NULL DEFAULT 'web', max_parallel INTEGER NOT NULL DEFAULT 2, created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS designs (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL, status TEXT NOT NULL,
        spec_json TEXT NOT NULL, plan_json TEXT NOT NULL, schedule_json TEXT NOT NULL,
        created_at TEXT NOT NULL, approved_at TEXT
      );
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY, design_id TEXT NOT NULL, workspace_id TEXT NOT NULL, status TEXT NOT NULL,
        base_commit TEXT, worktree_path TEXT, workflow_template TEXT NOT NULL DEFAULT 'web', max_parallel INTEGER NOT NULL DEFAULT 2, error TEXT, created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT,
        FOREIGN KEY(design_id) REFERENCES designs(id), FOREIGN KEY(workspace_id) REFERENCES workspaces(id)
      );
      CREATE TABLE IF NOT EXISTS run_nodes (
        id TEXT PRIMARY KEY, run_id TEXT NOT NULL, seq INTEGER NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL,
        command TEXT NOT NULL, status TEXT NOT NULL, task_ids_json TEXT NOT NULL DEFAULT '[]', node_key TEXT NOT NULL DEFAULT '', depends_on_json TEXT NOT NULL DEFAULT '[]',
        attempt_count INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 2, timeout_ms INTEGER NOT NULL DEFAULT 600000, retry_policy_json TEXT NOT NULL DEFAULT '{}', environment TEXT,
        exit_code INTEGER, stdout TEXT NOT NULL DEFAULT '', stderr TEXT NOT NULL DEFAULT '', started_at TEXT, finished_at TEXT,
        FOREIGN KEY(run_id) REFERENCES runs(id)
      );
      CREATE TABLE IF NOT EXISTS run_tasks (
        run_id TEXT NOT NULL, task_id TEXT NOT NULL, title TEXT NOT NULL, kind TEXT NOT NULL, role TEXT,
        owner_agent_id TEXT, deps_json TEXT NOT NULL, requirement_ids_json TEXT NOT NULL,
        status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        PRIMARY KEY(run_id, task_id),
        FOREIGN KEY(run_id) REFERENCES runs(id)
      );
      CREATE TABLE IF NOT EXISTS run_node_attempts (
        id TEXT PRIMARY KEY, run_id TEXT NOT NULL, node_id TEXT NOT NULL, attempt_no INTEGER NOT NULL,
        status TEXT NOT NULL, exit_code INTEGER, stdout TEXT NOT NULL DEFAULT '', stderr TEXT NOT NULL DEFAULT '',
        started_at TEXT NOT NULL, finished_at TEXT,
        FOREIGN KEY(run_id) REFERENCES runs(id), FOREIGN KEY(node_id) REFERENCES run_nodes(id)
      );
      CREATE TABLE IF NOT EXISTS approvals (
        id TEXT PRIMARY KEY, run_id TEXT NOT NULL, node_id TEXT NOT NULL, status TEXT NOT NULL,
        requested_by TEXT, decided_by TEXT, decision TEXT, comment TEXT, created_at TEXT NOT NULL, decided_at TEXT,
        FOREIGN KEY(run_id) REFERENCES runs(id), FOREIGN KEY(node_id) REFERENCES run_nodes(id)
      );
      CREATE TABLE IF NOT EXISTS artifacts (
        id TEXT PRIMARY KEY, run_id TEXT NOT NULL, node_id TEXT, name TEXT NOT NULL, kind TEXT NOT NULL,
        path TEXT NOT NULL, size_bytes INTEGER NOT NULL DEFAULT 0, sha256 TEXT, metadata_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL,
        FOREIGN KEY(run_id) REFERENCES runs(id)
      );
      CREATE TABLE IF NOT EXISTS deployments (
        id TEXT PRIMARY KEY, run_id TEXT NOT NULL, environment TEXT NOT NULL, status TEXT NOT NULL,
        version TEXT, artifact_id TEXT, commit_sha TEXT, rollback_of TEXT, metadata_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, finished_at TEXT,
        FOREIGN KEY(run_id) REFERENCES runs(id)
      );
      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY, run_id TEXT, action TEXT NOT NULL, detail_json TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS classroom1_cases (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, type TEXT NOT NULL, stage TEXT NOT NULL,
        state_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS observability_events (
        id TEXT PRIMARY KEY, run_id TEXT NOT NULL, trace_id TEXT NOT NULL, category TEXT NOT NULL, type TEXT NOT NULL,
        node_id TEXT, actor TEXT, payload_json TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_runs_design ON runs(design_id);
      CREATE INDEX IF NOT EXISTS idx_run_nodes_run ON run_nodes(run_id, seq);
      CREATE INDEX IF NOT EXISTS idx_run_tasks_run ON run_tasks(run_id, status);
      CREATE INDEX IF NOT EXISTS idx_attempts_node ON run_node_attempts(node_id, attempt_no);
      CREATE INDEX IF NOT EXISTS idx_approvals_run ON approvals(run_id, status);
      CREATE INDEX IF NOT EXISTS idx_artifacts_run ON artifacts(run_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_deployments_run ON deployments(run_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_audit_run ON audit_logs(run_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_classroom1_cases_updated ON classroom1_cases(updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_observability_run ON observability_events(run_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_observability_type ON observability_events(category, type);
    `);
    const workspaceColumns = this.db.prepare('PRAGMA table_info(workspaces)').all().map(row => row.name);
    if (!workspaceColumns.includes('workflow_template')) this.db.exec("ALTER TABLE workspaces ADD COLUMN workflow_template TEXT NOT NULL DEFAULT 'web'");
    if (!workspaceColumns.includes('max_parallel')) this.db.exec("ALTER TABLE workspaces ADD COLUMN max_parallel INTEGER NOT NULL DEFAULT 2");
    const runColumns = this.db.prepare('PRAGMA table_info(runs)').all().map(row => row.name);
    if (!runColumns.includes('workflow_template')) this.db.exec("ALTER TABLE runs ADD COLUMN workflow_template TEXT NOT NULL DEFAULT 'web'");
    if (!runColumns.includes('max_parallel')) this.db.exec("ALTER TABLE runs ADD COLUMN max_parallel INTEGER NOT NULL DEFAULT 2");
    const nodeColumns = this.db.prepare('PRAGMA table_info(run_nodes)').all().map(row => row.name);
    if (!nodeColumns.includes('task_ids_json')) this.db.exec("ALTER TABLE run_nodes ADD COLUMN task_ids_json TEXT NOT NULL DEFAULT '[]'");
    if (!nodeColumns.includes('node_key')) this.db.exec("ALTER TABLE run_nodes ADD COLUMN node_key TEXT NOT NULL DEFAULT ''");
    if (!nodeColumns.includes('depends_on_json')) this.db.exec("ALTER TABLE run_nodes ADD COLUMN depends_on_json TEXT NOT NULL DEFAULT '[]'");
    if (!nodeColumns.includes('attempt_count')) this.db.exec("ALTER TABLE run_nodes ADD COLUMN attempt_count INTEGER NOT NULL DEFAULT 0");
    if (!nodeColumns.includes('max_attempts')) this.db.exec("ALTER TABLE run_nodes ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 2");
    if (!nodeColumns.includes('timeout_ms')) this.db.exec("ALTER TABLE run_nodes ADD COLUMN timeout_ms INTEGER NOT NULL DEFAULT 600000");
    if (!nodeColumns.includes('retry_policy_json')) this.db.exec("ALTER TABLE run_nodes ADD COLUMN retry_policy_json TEXT NOT NULL DEFAULT '{}'");
    if (!nodeColumns.includes('environment')) this.db.exec('ALTER TABLE run_nodes ADD COLUMN environment TEXT');
  }

  close() { this.db.close(); }

  createWorkspace(input) {
    const name = String(input.name || '').trim();
    const rootInput = String(input.rootPath || '').trim();
    if (!name || !rootInput) throw new Error('工作区名称和路径不能为空');
    const item = {
      id: randomUUID(), name, rootPath: path.resolve(rootInput),
      baseRef: String(input.baseRef || 'HEAD').trim() || 'HEAD',
      testCommand: String(input.testCommand || '').trim(), lintCommand: String(input.lintCommand || '').trim(),
      buildCommand: String(input.buildCommand || '').trim(), workflowTemplate: String(input.workflowTemplate || 'web').trim(),
      maxParallel: Math.max(1,Math.min(8,Number(input.maxParallel)||2)), createdAt: now(),
    };
    this.db.prepare(`INSERT INTO workspaces(id,name,root_path,base_ref,test_command,lint_command,build_command,workflow_template,max_parallel,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(item.id,item.name,item.rootPath,item.baseRef,item.testCommand,item.lintCommand,item.buildCommand,item.workflowTemplate,item.maxParallel,item.createdAt);
    return item;
  }

  listWorkspaces() {
    return this.db.prepare('SELECT * FROM workspaces ORDER BY created_at DESC').all().map(row => ({
      id: row.id, name: row.name, rootPath: row.root_path, baseRef: row.base_ref,
      testCommand: row.test_command, lintCommand: row.lint_command, buildCommand: row.build_command, workflowTemplate: row.workflow_template, maxParallel: row.max_parallel, createdAt: row.created_at,
    }));
  }

  getWorkspace(id) {
    const row = this.db.prepare('SELECT * FROM workspaces WHERE id=?').get(id);
    if (!row) return null;
    return { id: row.id, name: row.name, rootPath: row.root_path, baseRef: row.base_ref,
      testCommand: row.test_command, lintCommand: row.lint_command, buildCommand: row.build_command, workflowTemplate: row.workflow_template, maxParallel: row.max_parallel, createdAt: row.created_at };
  }

  createDesign(input) {
    const item = {
      id: randomUUID(), title: String(input.title || '未命名设计'), revision: Number(input.revision) || 1,
      status: 'draft', spec: input.spec || {}, plan: input.plan || {}, schedule: input.schedule || {}, createdAt: now(), approvedAt: null,
    };
    this.db.prepare(`INSERT INTO designs(id,title,revision,status,spec_json,plan_json,schedule_json,created_at,approved_at)
      VALUES (?,?,?,?,?,?,?,?,NULL)`).run(item.id,item.title,item.revision,item.status,JSON.stringify(item.spec),JSON.stringify(item.plan),JSON.stringify(item.schedule),item.createdAt);
    this.audit(null, 'design.created', { designId:item.id, title:item.title, revision:item.revision });
    return item;
  }

  getDesign(id) {
    const row = this.db.prepare('SELECT * FROM designs WHERE id=?').get(id);
    if (!row) return null;
    return { id:row.id, title:row.title, revision:row.revision, status:row.status,
      spec:parseJson(row.spec_json,{}), plan:parseJson(row.plan_json,{}), schedule:parseJson(row.schedule_json,{}),
      createdAt:row.created_at, approvedAt:row.approved_at };
  }

  approveDesign(id) {
    const design = this.getDesign(id);
    if (!design) throw new Error('设计不存在');
    const approvedAt = now();
    this.db.prepare("UPDATE designs SET status='approved',approved_at=? WHERE id=?").run(approvedAt,id);
    this.audit(null,'design.approved',{designId:id,revision:design.revision});
    return { ...design, status:'approved', approvedAt };
  }

  createRun({ id = randomUUID(), designId, workspaceId, baseCommit, worktreePath, workflowTemplate = 'web', maxParallel = 2, nodes, tasks = [] }) {
    const createdAt = now();
    const uniqueTasks = [...new Map((Array.isArray(tasks) ? tasks : []).filter(task => task?.id).map(task => [task.id, task])).values()];
    const safeNodes = Array.isArray(nodes) ? nodes : [];
    const parallel = Math.max(1,Math.min(8,Number(maxParallel)||2));
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare(`INSERT INTO runs(id,design_id,workspace_id,status,base_commit,worktree_path,workflow_template,max_parallel,created_at)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(id,designId,workspaceId,'ready',baseCommit,worktreePath,workflowTemplate,parallel,createdAt);
      const insertNode = this.db.prepare(`INSERT INTO run_nodes(id,run_id,seq,name,kind,command,status,task_ids_json,node_key,depends_on_json,max_attempts,timeout_ms,retry_policy_json,environment)
        VALUES (?,?,?,?,?,?,'pending',?,?,?,?,?,?,?)`);
      const nodeIds = new Map();
      const orderedNodeIds = [];
      for (let i=0;i<safeNodes.length;i++) {
        const nodeId=randomUUID(), key=String(safeNodes[i].key || safeNodes[i].kind || `node-${i}`);
        nodeIds.set(key,nodeId);
        orderedNodeIds.push(nodeId);
        insertNode.run(nodeId,id,i,safeNodes[i].name,safeNodes[i].kind,safeNodes[i].command || '',JSON.stringify(safeNodes[i].taskIds || []),key,'[]',
          Math.max(1,Math.min(5,Number(safeNodes[i].maxAttempts)||2)),Math.max(1000,Number(safeNodes[i].timeoutMs)||600000),JSON.stringify(safeNodes[i].retryPolicy||{}),safeNodes[i].environment||null);
      }
      const updateDependencies=this.db.prepare('UPDATE run_nodes SET depends_on_json=? WHERE id=?');
      for (let i=0;i<safeNodes.length;i++) {
        const nodeId=orderedNodeIds[i];
        const dependencyIds=(safeNodes[i].dependsOnKeys || []).map(key=>nodeIds.get(key)).filter(Boolean);
        updateDependencies.run(JSON.stringify(dependencyIds),nodeId);
      }
      const insertTask = this.db.prepare(`INSERT INTO run_tasks(run_id,task_id,title,kind,role,owner_agent_id,deps_json,requirement_ids_json,status,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,'pending',?,?)`);
      for (const task of uniqueTasks) {
        insertTask.run(id,String(task.id),String(task.title || task.id),String(task.kind || 'task'),String(task.role || ''),
          task.ownerAgentId || null,JSON.stringify(task.deps || []),JSON.stringify(task.requirementIds || []),createdAt,createdAt);
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    this.audit(id,'run.created',{ designId, workspaceId, baseCommit, worktreePath, taskCount:uniqueTasks.length, maxParallel:parallel });
    return this.getRun(id);
  }

  getRun(id) {
    const run = this.db.prepare(`SELECT r.*,d.title AS design_title,w.name AS workspace_name
      FROM runs r JOIN designs d ON d.id=r.design_id JOIN workspaces w ON w.id=r.workspace_id WHERE r.id=?`).get(id);
    if (!run) return null;
    const nodes = this.db.prepare('SELECT * FROM run_nodes WHERE run_id=? ORDER BY seq').all(id).map(row => ({
      id:row.id, runId:row.run_id, seq:row.seq, name:row.name, kind:row.kind, command:row.command,
      status:row.status, taskIds:parseJson(row.task_ids_json,[]), key:row.node_key, dependsOn:parseJson(row.depends_on_json,[]),
      attemptCount:row.attempt_count, maxAttempts:row.max_attempts, timeoutMs:row.timeout_ms, retryPolicy:parseJson(row.retry_policy_json,{}), environment:row.environment,
      exitCode:row.exit_code, stdout:row.stdout, stderr:row.stderr,
      startedAt:row.started_at, finishedAt:row.finished_at,
    }));
    const tasks = this.db.prepare('SELECT * FROM run_tasks WHERE run_id=? ORDER BY task_id').all(id).map(row => ({
      runId:row.run_id, taskId:row.task_id, title:row.title, kind:row.kind, role:row.role,
      ownerAgentId:row.owner_agent_id, deps:parseJson(row.deps_json,[]), requirementIds:parseJson(row.requirement_ids_json,[]),
      status:row.status, createdAt:row.created_at, updatedAt:row.updated_at,
    }));
    return { id:run.id, designId:run.design_id, workspaceId:run.workspace_id, workspaceName:run.workspace_name,
      designTitle:run.design_title, status:run.status, baseCommit:run.base_commit, worktreePath:run.worktree_path, workflowTemplate:run.workflow_template,
      maxParallel:run.max_parallel, error:run.error, createdAt:run.created_at, startedAt:run.started_at, finishedAt:run.finished_at, nodes, tasks, artifacts:this.listArtifacts(id) };
  }

  setRunStatus(id, status, patch = {}) {
    const run = this.getRun(id);
    if (!run) throw new Error('运行不存在');
    const startedAt = patch.startedAt ?? run.startedAt;
    const finishedAt = patch.finishedAt ?? run.finishedAt;
    const error = patch.error ?? run.error;
    this.db.prepare('UPDATE runs SET status=?,started_at=?,finished_at=?,error=? WHERE id=?').run(status,startedAt,finishedAt,error,id);
    this.audit(id,'run.status',{ status, error });
    return this.getRun(id);
  }

  setNodeStatus(runId,nodeId,status,patch={}) {
    const node = this.db.prepare('SELECT * FROM run_nodes WHERE id=? AND run_id=?').get(nodeId,runId);
    if (!node) throw new Error('节点不存在');
    const exitCode = patch.exitCode ?? node.exit_code;
    const stdout = patch.stdout ?? node.stdout;
    const stderr = patch.stderr ?? node.stderr;
    const startedAt = patch.startedAt ?? node.started_at;
    const finishedAt = patch.finishedAt ?? node.finished_at;
    const attemptCount = patch.attemptCount ?? node.attempt_count;
    this.db.prepare('UPDATE run_nodes SET status=?,exit_code=?,stdout=?,stderr=?,started_at=?,finished_at=?,attempt_count=? WHERE id=?')
      .run(status,exitCode,stdout,stderr,startedAt,finishedAt,attemptCount,nodeId);
    this.refreshTaskStatuses(runId);
    this.audit(runId,'node.status',{ nodeId, name:node.name, status, exitCode });
    return this.getRun(runId);
  }

  createNodeAttempt(runId,nodeId,attemptNo,status='running') {
    const id=randomUUID(), startedAt=now();
    this.db.prepare("INSERT INTO run_node_attempts(id,run_id,node_id,attempt_no,status,started_at) VALUES (?,?,?,?,?,?)")
      .run(id,runId,nodeId,attemptNo,status,startedAt);
    this.db.prepare('UPDATE run_nodes SET attempt_count=? WHERE id=?').run(attemptNo,nodeId);
    return { id,runId,nodeId,attemptNo,status,startedAt };
  }

  finishNodeAttempt(attemptId,patch={}) {
    const finishedAt=patch.finishedAt||now();
    this.db.prepare('UPDATE run_node_attempts SET status=?,exit_code=?,stdout=?,stderr=?,finished_at=? WHERE id=?')
      .run(patch.status||'finished',patch.exitCode??null,patch.stdout||'',patch.stderr||'',finishedAt,attemptId);
    return this.db.prepare('SELECT * FROM run_node_attempts WHERE id=?').get(attemptId);
  }

  listNodeAttempts(runId,nodeId=null) {
    const rows=nodeId
      ? this.db.prepare('SELECT * FROM run_node_attempts WHERE run_id=? AND node_id=? ORDER BY attempt_no').all(runId,nodeId)
      : this.db.prepare('SELECT * FROM run_node_attempts WHERE run_id=? ORDER BY started_at,attempt_no').all(runId);
    return rows.map(row=>({id:row.id,runId:row.run_id,nodeId:row.node_id,attemptNo:row.attempt_no,status:row.status,exitCode:row.exit_code,stdout:row.stdout,stderr:row.stderr,startedAt:row.started_at,finishedAt:row.finished_at}));
  }

  createApproval({runId,nodeId,requestedBy='system'}) {
    const id=randomUUID(), createdAt=now();
    this.db.prepare("INSERT INTO approvals(id,run_id,node_id,status,requested_by,created_at) VALUES (?,?,?,'pending',?,?)").run(id,runId,nodeId,requestedBy,createdAt);
    return this.listApprovals(runId).find(item=>item.id===id);
  }

  decideApproval(runId,approvalId,{decision,decidedBy,comment=''}) {
    if(!['approved','rejected'].includes(decision)) throw new Error('审批决定必须是 approved 或 rejected');
    const approval=this.db.prepare('SELECT * FROM approvals WHERE id=? AND run_id=?').get(approvalId,runId);
    if(!approval) throw new Error('审批记录不存在');
    if(approval.status!=='pending') throw new Error('审批已处理');
    const decidedAt=now();
    this.db.prepare('UPDATE approvals SET status=?,decided_by=?,decision=?,comment=?,decided_at=? WHERE id=?')
      .run(decision,String(decidedBy||'operator'),decision,String(comment||''),decidedAt,approvalId);
    this.audit(runId,'approval.decided',{approvalId,nodeId:approval.node_id,decision,decidedBy:decidedBy||'operator',comment});
    return this.listApprovals(runId).find(item=>item.id===approvalId);
  }

  listApprovals(runId) {
    return this.db.prepare('SELECT * FROM approvals WHERE run_id=? ORDER BY created_at DESC').all(runId).map(row=>({
      id:row.id,runId:row.run_id,nodeId:row.node_id,status:row.status,requestedBy:row.requested_by,decidedBy:row.decided_by,
      decision:row.decision,comment:row.comment,createdAt:row.created_at,decidedAt:row.decided_at,
    }));
  }

  createArtifact(input) {
    const id=randomUUID(), createdAt=now();
    this.db.prepare('INSERT INTO artifacts(id,run_id,node_id,name,kind,path,size_bytes,sha256,metadata_json,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(id,input.runId,input.nodeId||null,input.name,input.kind||'file',input.path,input.sizeBytes||0,input.sha256||null,JSON.stringify(input.metadata||{}),createdAt);
    return this.listArtifacts(input.runId).find(item=>item.id===id);
  }

  listArtifacts(runId) {
    return this.db.prepare('SELECT * FROM artifacts WHERE run_id=? ORDER BY created_at').all(runId).map(row=>({
      id:row.id,runId:row.run_id,nodeId:row.node_id,name:row.name,kind:row.kind,path:row.path,sizeBytes:row.size_bytes,
      sha256:row.sha256,metadata:parseJson(row.metadata_json,{}),createdAt:row.created_at,
    }));
  }

  createDeployment(input) {
    const id=randomUUID(), createdAt=now();
    this.db.prepare('INSERT INTO deployments(id,run_id,environment,status,version,artifact_id,commit_sha,rollback_of,metadata_json,created_at,finished_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(id,input.runId,input.environment,input.status||'succeeded',input.version||null,input.artifactId||null,input.commitSha||null,input.rollbackOf||null,JSON.stringify(input.metadata||{}),createdAt,input.finishedAt||createdAt);
    return this.listDeployments(input.runId).find(item=>item.id===id);
  }

  listDeployments(runId) {
    return this.db.prepare('SELECT * FROM deployments WHERE run_id=? ORDER BY created_at DESC').all(runId).map(row=>({
      id:row.id,runId:row.run_id,environment:row.environment,status:row.status,version:row.version,artifactId:row.artifact_id,
      commitSha:row.commit_sha,rollbackOf:row.rollback_of,metadata:parseJson(row.metadata_json,{}),createdAt:row.created_at,finishedAt:row.finished_at,
    }));
  }

  updateRunGraph(runId, dependencies) {
    const run=this.getRun(runId);
    if(!run) throw new Error('运行不存在');
    if(run.status!=='ready') throw new Error('只有未开始的运行可以编辑 DAG');
    if(run.workflowTemplate==='agentic') throw new Error('Agent 自动研发的顺序固定，不允许跳过测试和审查质量门');
    const ids=new Set(run.nodes.map(node=>node.id));
    const graph=new Map();
    for(const item of dependencies||[]){
      if(!ids.has(item.nodeId)) throw new Error('节点不存在');
      const deps=[...new Set(item.dependsOn||[])];
      if(deps.some(id=>!ids.has(id))) throw new Error('依赖节点不存在');
      if(deps.includes(item.nodeId)) throw new Error('节点不能依赖自身');
      graph.set(item.nodeId,deps);
    }
    for(const node of run.nodes) if(!graph.has(node.id)) graph.set(node.id,node.dependsOn||[]);
    const visiting=new Set(), visited=new Set();
    const visit=id=>{
      if(visiting.has(id)) throw new Error('DAG 存在环');
      if(visited.has(id)) return;
      visiting.add(id);
      for(const dep of graph.get(id)||[]) visit(dep);
      visiting.delete(id);visited.add(id);
    };
    for(const id of ids) visit(id);
    const update=this.db.prepare('UPDATE run_nodes SET depends_on_json=? WHERE id=? AND run_id=?');
    for(const [id,deps] of graph) update.run(JSON.stringify(deps),id,runId);
    this.audit(runId,'run.graph.updated',{nodes:run.nodes.length});
    return this.getRun(runId);
  }

  retryNode(runId, nodeId) {
    const run = this.getRun(runId);
    if (!run) throw new Error('运行不存在');
    if (run.status !== 'failed') throw new Error('只有失败运行可以重试');
    const node = run.nodes.find(item => item.id === nodeId);
    if (!node) throw new Error('节点不存在');
    if (node.status !== 'failed') throw new Error('只有失败节点可以重试');
    this.db.prepare(`UPDATE run_nodes SET status='pending', exit_code=NULL, stdout='', stderr='', started_at=NULL, finished_at=NULL WHERE id=?`).run(nodeId);
    // 一次运行可能有多个并行节点失败。只重置当前节点；仍有其他失败节点时
    // 保持 failed 状态，让用户逐个重试，全部重试后再由 start 继续派发。
    const remainingFailed = this.getRun(runId).nodes.filter(node => node.status === 'failed');
    if (!remainingFailed.length) {
      this.db.prepare(`UPDATE runs SET status='ready', error=NULL, finished_at=NULL WHERE id=?`).run(runId);
    } else {
      this.db.prepare(`UPDATE runs SET error=? WHERE id=?`).run(`仍有 ${remainingFailed.length} 个失败节点待重试：${remainingFailed.map(node => node.name).join('、')}`, runId);
    }
    this.refreshTaskStatuses(runId);
    this.audit(runId,'node.retry',{ nodeId, name:node.name });
    return this.getRun(runId);
  }

  /**
   * 服务重启时被中断的节点会被标成 failed（用于让用户看到中断位置）。
   * 当用户对已恢复的运行点击“继续”时，把这些中断节点重新排队执行。
   */
  requeueInterruptedNodes(runId) {
    const run = this.getRun(runId);
    if (!run) throw new Error('运行不存在');
    if (run.status !== 'paused') return run;
    const interrupted = run.nodes.filter(node => node.status === 'failed' && String(node.stderr || '').includes(RECOVERY_MESSAGE));
    if (!interrupted.length) return run;
    const updateNode = this.db.prepare(`UPDATE run_nodes SET status='pending', exit_code=NULL, stdout='', stderr='', started_at=NULL, finished_at=NULL WHERE id=? AND run_id=?`);
    for (const node of interrupted) updateNode.run(node.id, runId);
    this.db.prepare(`UPDATE runs SET status='ready', error=NULL, finished_at=NULL WHERE id=?`).run(runId);
    this.refreshTaskStatuses(runId);
    this.audit(runId,'run.recovery.requeued',{ nodeIds:interrupted.map(node => node.id), names:interrupted.map(node => node.name) });
    return this.getRun(runId);
  }

  refreshTaskStatuses(runId) {
    const run = this.getRun(runId);
    if (!run?.tasks?.length) return;
    const update = this.db.prepare('UPDATE run_tasks SET status=?,updated_at=? WHERE run_id=? AND task_id=?');
    for (const task of run.tasks) {
      const linked = run.nodes.filter(node => node.taskIds.includes(task.taskId));
      let status = 'pending';
      if (linked.some(node => node.status === 'failed')) status = 'blocked';
      else if (linked.length && linked.every(node => node.status === 'succeeded')) status = 'verified';
      else if (linked.some(node => node.status === 'running')) status = 'running';
      else if (linked.some(node => node.status === 'succeeded')) status = 'checking';
      if (status !== task.status) update.run(status,now(),runId,task.taskId);
    }
  }

  recoverInterruptedRuns() {
    // running 的运行会丢失在途执行；waiting_human 的运行同样丢失了内存里的
    // 审批等待器。审批记录保留以便重启后仍可裁决，但遗留的 running 节点和
    // 尝试记录必须收尾，否则数据库里会永远显示“在运行”。
    const rows = this.db.prepare("SELECT id,status FROM runs WHERE status IN ('running','waiting_human') ORDER BY created_at").all();
    const recovered = [];
    for (const row of rows) {
      const stamp = now();
      const message = RECOVERY_MESSAGE;
      this.db.prepare("UPDATE run_node_attempts SET status='interrupted',stderr=CASE WHEN stderr='' THEN ? ELSE stderr || CHAR(10) || ? END,finished_at=? WHERE run_id=? AND status='running'")
        .run(message,message,stamp,row.id);
      this.db.prepare("UPDATE run_nodes SET status='failed',exit_code=-1,stderr=CASE WHEN stderr='' THEN ? ELSE stderr || CHAR(10) || ? END,finished_at=? WHERE run_id=? AND status='running'")
        .run(message,message,stamp,row.id);
      if (row.status === 'running') {
        this.db.prepare("UPDATE runs SET status='paused',error=?,finished_at=NULL WHERE id=?").run(message,row.id);
      }
      this.refreshTaskStatuses(row.id);
      this.audit(row.id,'run.recovered',{ message });
      recovered.push({ id:row.id, status: row.status === 'running' ? 'paused' : 'waiting_human' });
    }
    return recovered;
  }

  saveClassroom1Case(state) {
    const createdAt=state.createdAt||now();
    const updatedAt=now();
    this.db.prepare(`INSERT INTO classroom1_cases(id,title,type,stage,state_json,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET title=excluded.title,type=excluded.type,stage=excluded.stage,
      state_json=excluded.state_json,updated_at=excluded.updated_at`)
      .run(state.id,state.title,state.type,state.stage,JSON.stringify(state),createdAt,updatedAt);
    return { ...state, updatedAt };
  }

  getClassroom1Case(id) {
    const row=this.db.prepare('SELECT * FROM classroom1_cases WHERE id=?').get(id);
    if(!row) return null;
    return { ...parseJson(row.state_json,{}), createdAt:row.created_at, updatedAt:row.updated_at };
  }

  listClassroom1Cases(limit=100) {
    return this.db.prepare('SELECT id,title,type,stage,created_at,updated_at FROM classroom1_cases ORDER BY updated_at DESC LIMIT ?')
      .all(Math.max(1,Math.min(200,Number(limit)||100))).map(row=>({
        id:row.id,title:row.title,type:row.type,stage:row.stage,createdAt:row.created_at,updatedAt:row.updated_at,
      }));
  }

  audit(runId, action, detail) {
    const id = randomUUID(), createdAt = now();
    this.db.prepare('INSERT INTO audit_logs(id,run_id,action,detail_json,created_at) VALUES (?,?,?,?,?)')
      .run(id,runId,action,JSON.stringify(detail || {}),createdAt);
    return { id, runId, action, detail, createdAt };
  }

  listAudit(runId = null) {
    const rows = runId
      ? this.db.prepare('SELECT * FROM audit_logs WHERE run_id=? ORDER BY created_at').all(runId)
      : this.db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100').all();
    return rows.map(row => ({ id:row.id, runId:row.run_id, action:row.action, detail:parseJson(row.detail_json,{}), createdAt:row.created_at }));
  }

  recordObservation(input) {
    const item = {
      id: randomUUID(), runId: input.runId, traceId: input.traceId || input.runId,
      category: input.category || 'runtime', type: input.type,
      nodeId: input.nodeId || null, actor: input.actor || 'system',
      payload: input.payload || {}, createdAt: input.createdAt || now(),
    };
    this.db.prepare(`INSERT INTO observability_events(id,run_id,trace_id,category,type,node_id,actor,payload_json,created_at)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(item.id,item.runId,item.traceId,item.category,item.type,item.nodeId,item.actor,JSON.stringify(item.payload),item.createdAt);
    return item;
  }

  listObservations({ runId = null, category = '', type = '', limit = 500 } = {}) {
    const where = [], params = [];
    if (runId) { where.push('run_id=?'); params.push(runId); }
    if (category) { where.push('category=?'); params.push(category); }
    if (type) { where.push('type=?'); params.push(type); }
    const sql = `SELECT * FROM observability_events ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at ASC LIMIT ?`;
    params.push(Math.max(1, Math.min(5000, Number(limit) || 500)));
    return this.db.prepare(sql).all(...params).map(row => ({
      id: row.id, runId: row.run_id, traceId: row.trace_id, category: row.category, type: row.type,
      nodeId: row.node_id, actor: row.actor, payload: parseJson(row.payload_json,{}), createdAt: row.created_at,
    }));
  }

  listRuns(limit = 50) {
    return this.db.prepare(`SELECT r.*, d.title AS design_title, w.name AS workspace_name,
      (SELECT COUNT(*) FROM observability_events e WHERE e.run_id=r.id) AS event_count
      FROM runs r JOIN designs d ON d.id=r.design_id JOIN workspaces w ON w.id=r.workspace_id
      ORDER BY r.created_at DESC LIMIT ?`).all(Math.max(1, Math.min(200, Number(limit) || 50))).map(row => ({
        id:row.id, designId:row.design_id, workspaceId:row.workspace_id, workspaceName:row.workspace_name,
        designTitle:row.design_title, status:row.status, workflowTemplate:row.workflow_template,
        createdAt:row.created_at, startedAt:row.started_at, finishedAt:row.finished_at,
        error:row.error, eventCount:row.event_count,
      }));
  }
}
