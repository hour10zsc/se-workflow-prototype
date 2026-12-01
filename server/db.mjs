import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

const now = () => new Date().toISOString();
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
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS designs (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL, status TEXT NOT NULL,
        spec_json TEXT NOT NULL, plan_json TEXT NOT NULL, schedule_json TEXT NOT NULL,
        created_at TEXT NOT NULL, approved_at TEXT
      );
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY, design_id TEXT NOT NULL, workspace_id TEXT NOT NULL, status TEXT NOT NULL,
        base_commit TEXT, worktree_path TEXT, error TEXT, created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT,
        FOREIGN KEY(design_id) REFERENCES designs(id), FOREIGN KEY(workspace_id) REFERENCES workspaces(id)
      );
      CREATE TABLE IF NOT EXISTS run_nodes (
        id TEXT PRIMARY KEY, run_id TEXT NOT NULL, seq INTEGER NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL,
        command TEXT NOT NULL, status TEXT NOT NULL, exit_code INTEGER, stdout TEXT NOT NULL DEFAULT '', stderr TEXT NOT NULL DEFAULT '',
        started_at TEXT, finished_at TEXT,
        FOREIGN KEY(run_id) REFERENCES runs(id)
      );
      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY, run_id TEXT, action TEXT NOT NULL, detail_json TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_runs_design ON runs(design_id);
      CREATE INDEX IF NOT EXISTS idx_run_nodes_run ON run_nodes(run_id, seq);
      CREATE INDEX IF NOT EXISTS idx_audit_run ON audit_logs(run_id, created_at);
    `);
    const interrupted = this.db.prepare("SELECT id FROM runs WHERE status IN ('running','paused')").all();
    for (const run of interrupted) {
      this.db.prepare("UPDATE run_nodes SET status='pending', started_at=NULL WHERE run_id=? AND status='running'").run(run.id);
      this.db.prepare("UPDATE runs SET status='paused', error='服务已重启，检查日志后点击继续可重新执行未完成的验证命令' WHERE id=?").run(run.id);
      this.audit(run.id,'run.recovered',{status:'paused'});
    }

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
      buildCommand: String(input.buildCommand || '').trim(), createdAt: now(),
    };
    this.db.prepare(`INSERT INTO workspaces(id,name,root_path,base_ref,test_command,lint_command,build_command,created_at)
      VALUES (?,?,?,?,?,?,?,?)`).run(item.id,item.name,item.rootPath,item.baseRef,item.testCommand,item.lintCommand,item.buildCommand,item.createdAt);
    return item;
  }

  listWorkspaces() {
    return this.db.prepare('SELECT * FROM workspaces ORDER BY created_at DESC').all().map(row => ({
      id: row.id, name: row.name, rootPath: row.root_path, baseRef: row.base_ref,
      testCommand: row.test_command, lintCommand: row.lint_command, buildCommand: row.build_command, createdAt: row.created_at,
    }));
  }

  getWorkspace(id) {
    const row = this.db.prepare('SELECT * FROM workspaces WHERE id=?').get(id);
    if (!row) return null;
    return { id: row.id, name: row.name, rootPath: row.root_path, baseRef: row.base_ref,
      testCommand: row.test_command, lintCommand: row.lint_command, buildCommand: row.build_command, createdAt: row.created_at };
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

  createRun({ id = randomUUID(), designId, workspaceId, baseCommit, worktreePath, nodes }) {
    const createdAt = now();
    this.db.prepare(`INSERT INTO runs(id,design_id,workspace_id,status,base_commit,worktree_path,created_at)
      VALUES (?,?,?,?,?,?,?)`).run(id,designId,workspaceId,'ready',baseCommit,worktreePath,createdAt);
    const insertNode = this.db.prepare(`INSERT INTO run_nodes(id,run_id,seq,name,kind,command,status)
      VALUES (?,?,?,?,?,?,'pending')`);
    for (let i=0;i<nodes.length;i++) insertNode.run(randomUUID(),id,i,nodes[i].name,nodes[i].kind,nodes[i].command);
    this.audit(id,'run.created',{ designId, workspaceId, baseCommit, worktreePath });
    return this.getRun(id);
  }

  getRun(id) {
    const run = this.db.prepare(`SELECT r.*,d.title AS design_title,w.name AS workspace_name
      FROM runs r JOIN designs d ON d.id=r.design_id JOIN workspaces w ON w.id=r.workspace_id WHERE r.id=?`).get(id);
    if (!run) return null;
    const nodes = this.db.prepare('SELECT * FROM run_nodes WHERE run_id=? ORDER BY seq').all(id).map(row => ({
      id:row.id, runId:row.run_id, seq:row.seq, name:row.name, kind:row.kind, command:row.command,
      status:row.status, exitCode:row.exit_code, stdout:row.stdout, stderr:row.stderr, startedAt:row.started_at, finishedAt:row.finished_at,
    }));
    return { id:run.id, designId:run.design_id, workspaceId:run.workspace_id, workspaceName:run.workspace_name,
      designTitle:run.design_title, status:run.status, baseCommit:run.base_commit, worktreePath:run.worktree_path,
      error:run.error, createdAt:run.created_at, startedAt:run.started_at, finishedAt:run.finished_at, nodes };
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
    this.db.prepare('UPDATE run_nodes SET status=?,exit_code=?,stdout=?,stderr=?,started_at=?,finished_at=? WHERE id=?')
      .run(status,exitCode,stdout,stderr,startedAt,finishedAt,nodeId);
    this.audit(runId,'node.status',{ nodeId, name:node.name, status, exitCode });
    return this.getRun(runId);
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
}


