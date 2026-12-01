import { existsSync, mkdirSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ALLOWED_COMMANDS = [
  /^git (diff --check|status --short)$/,
  /^npm (test|run (test|lint|build|build:offline|typecheck))$/,
  /^node --test(?: [A-Za-z0-9_.:/\\-]+)*$/,
  /^node --check(?: [A-Za-z0-9_.:/\\-]+)+$/,
  /^npx (eslint|vitest|jest)(?: [A-Za-z0-9_.:@/\\-]+)*$/,
  /^python -m pytest(?: [A-Za-z0-9_.:/\\-]+)*$/,
  /^pytest(?: [A-Za-z0-9_.:/\\-]+)*$/,
  /^mvn test(?: [A-Za-z0-9_.:/\\-]+)*$/,
  /^(?:\.\/)?gradlew test(?: [A-Za-z0-9_.:/\\-]+)*$/,
];
const BLOCKED_CHARS = /[;&|<>`\r\n]/;

export function validateCommand(command) {
  const value = String(command || '').trim();
  if (!value) throw new Error('命令不能为空');
  if (value.length > 300) throw new Error('命令过长');
  if (BLOCKED_CHARS.test(value)) throw new Error('命令包含禁止的 shell 控制字符');
  if (!ALLOWED_COMMANDS.some(pattern => pattern.test(value))) throw new Error(`命令不在允许列表中：${value}`);
  return value;
}

function cleanEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('GIT_CONFIG_') || key === 'GIT_DIR' || key === 'GIT_WORK_TREE' || key === 'NODE_TEST_CONTEXT') delete env[key];
  }
  env.GIT_CONFIG_COUNT = '0';
  env.GIT_TERMINAL_PROMPT = '0';
  env.CI = env.CI || '1';
  const existingPath = env.Path || env.PATH || env.path || '';
  delete env.Path; delete env.PATH; delete env.path;
  env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${existingPath}`;
  return env;
}

function runSpawn(executable, args, options = {}) {
  return new Promise(resolve => {
    const started = Date.now();
    const child = spawn(executable, args, {
      cwd: options.cwd,
      env: cleanEnv(),
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '', timedOut = false;
    const max = options.maxOutput || 1024 * 1024;
    const append = (current, chunk) => {
      const next = current + chunk.toString();
      return next.length > max ? next.slice(-max) : next;
    };
    child.stdout.on('data', chunk => { stdout = append(stdout, chunk); });
    child.stderr.on('data', chunk => { stderr = append(stderr, chunk); });
    let timer = null;
    if (options.timeoutMs) {
      timer = setTimeout(() => {
        timedOut = true;
        if (process.platform === 'win32') spawn('taskkill', ['/T','/F','/PID',String(child.pid)], { windowsHide:true, stdio:'ignore' });
        else child.kill('SIGKILL');
      }, options.timeoutMs);
    }
    child.on('error', error => {
      if (timer) clearTimeout(timer);
      resolve({ exitCode:-1, signal:null, stdout, stderr:stderr + '\n' + error.message, durationMs:Date.now()-started, timedOut });
    });
    child.on('close', (exitCode, signal) => {
      if (timer) clearTimeout(timer);
      resolve({ exitCode:exitCode ?? -1, signal, stdout, stderr, durationMs:Date.now()-started, timedOut });
    });
  });
}

export async function runCommand(command, cwd, timeoutMs = 600000) {
  const safe = validateCommand(command);
  const [executable, ...args] = safe.split(/\s+/);
  const result = process.platform === 'win32'
    ? await runSpawn(process.env.ComSpec || 'cmd.exe', ['/d','/s','/c',safe], { cwd, timeoutMs })
    : await runSpawn(executable, args, { cwd, timeoutMs });
  return { command:safe, cwd, ...result };
}

async function git(args, cwd) {
  const result = await runSpawn('git', args, { cwd, timeoutMs:30000 });
  if (result.exitCode !== 0) throw new Error(`Git 命令失败：git ${args.join(' ')}\n${result.stderr || result.stdout}`);
  return result.stdout.trim();
}

export async function createIsolatedWorktree({ rootPath, baseRef = 'HEAD', worktreePath }) {
  if (typeof baseRef !== 'string' || !baseRef.trim() || baseRef.startsWith('-')) throw new Error('基础引用必须是有效提交、分支或 HEAD');
  const info = await stat(rootPath).catch(() => null);
  if (!info?.isDirectory()) throw new Error('工作区路径不存在或不是目录');
  const repoRoot = await git(['rev-parse','--show-toplevel'], rootPath);
  const subpath = path.relative(repoRoot, rootPath);
  const baseCommit = await git(['rev-parse','--verify',`${baseRef}^{commit}`], repoRoot);
  mkdirSync(path.dirname(worktreePath), { recursive: true });
  await git(['worktree','add','--detach',worktreePath,baseCommit], repoRoot);
  const sourceModules = path.join(repoRoot, 'node_modules');
  const targetModules = path.join(worktreePath, 'node_modules');
  if (existsSync(sourceModules) && !existsSync(targetModules)) {
    try { await import('node:fs/promises').then(fs => fs.symlink(sourceModules, targetModules, 'junction')); } catch { /* Optional dependency reuse. */ }
  }
  const executionPath = path.join(worktreePath, subpath);
  if (!(await stat(executionPath).catch(() => null))?.isDirectory()) throw new Error('指定提交中没有当前工程目录，请先提交工程文件');
  return { repoRoot, baseCommit, worktreePath, executionPath };
}

