import { existsSync, mkdirSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import os from 'node:os';

const ALLOWED_COMMANDS = [
  /^git (diff --check|status --short)$/,
  /^npm (test|run (test|lint|build|typecheck))$/,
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

const SAFE_ENV_KEYS = new Set([
  'path','pathext','comspec','systemroot','windir','temp','tmp','home','userprofile','homedrive','homepath',
  'appdata','localappdata','programdata','programfiles','programfiles(x86)','commonprogramfiles','commonprogramfiles(x86)',
  'number_of_processors','processor_architecture','os','username','userdomain','lang','lc_all',
]);

export function cleanEnv() {
  const env = {};
  for (const [key,value] of Object.entries(process.env)) {
    if (SAFE_ENV_KEYS.has(key.toLowerCase())) env[key] = value;
  }
  for (const key of Object.keys(env)) {
    if (['path','pathext'].includes(key.toLowerCase())) delete env[key];
  }
  const existingPath = process.env.Path || process.env.PATH || process.env.path || '';
  env.PATH = `${path.dirname(process.execPath)}${process.platform==='win32'?';':':'}${existingPath}`;
  env.PATHEXT = process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD';
  env.GIT_CONFIG_COUNT = '0';
  env.GIT_TERMINAL_PROMPT = '0';
  env.CI = '1';
  env.NO_COLOR = '1';
  return env;
}

function runSpawn(executable, args, options = {}) {
  return new Promise(resolve => {
    const started = Date.now();
    const child = spawn(executable, args, {
      cwd: options.cwd,
      env: options.env || cleanEnv(),
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '', timedOut = false, cancelled = false;
    const max = options.maxOutput || 1024 * 1024;
    const append = (current, chunk) => {
      const next = current + chunk.toString();
      return next.length > max ? next.slice(-max) : next;
    };
    const emit = (stream, chunk) => {
      try { options.onOutput?.({ stream, chunk: chunk.toString() }); } catch { /* stream callbacks must not break execution */ }
    };
    child.stdout.on('data', chunk => { stdout = append(stdout, chunk); emit('stdout',chunk); });
    child.stderr.on('data', chunk => { stderr = append(stderr, chunk); emit('stderr',chunk); });
    const terminate = () => {
      if (process.platform === 'win32') spawn('taskkill', ['/T','/F','/PID',String(child.pid)], { windowsHide:true, stdio:'ignore' });
      else child.kill('SIGKILL');
    };
    let timer = null;
    if (options.timeoutMs) {
      timer = setTimeout(() => { timedOut = true; terminate(); }, options.timeoutMs);
    }
    const onAbort = () => { cancelled = true; terminate(); };
    if (options.signal) {
      if (options.signal.aborted) onAbort();
      else options.signal.addEventListener('abort',onAbort,{once:true});
    }
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      options.signal?.removeEventListener('abort',onAbort);
    };
    child.on('error', error => {
      cleanup();
      resolve({ exitCode:-1, signal:null, stdout, stderr:stderr + '\n' + error.message, durationMs:Date.now()-started, timedOut, cancelled });
    });
    child.on('close', (exitCode, signal) => {
      cleanup();
      resolve({ exitCode:exitCode ?? -1, signal, stdout, stderr, durationMs:Date.now()-started, timedOut, cancelled });
    });
  });
}

export async function runCommand(command, cwd, timeoutMs = 600000, options = {}) {
  if (timeoutMs && typeof timeoutMs === 'object') { options = timeoutMs; timeoutMs = options.timeoutMs || 600000; }
  const safe = validateCommand(command);
  const executable=process.platform==='win32'?(process.env.ComSpec||'cmd.exe'):'/bin/sh';
  const args=process.platform==='win32'?['/d','/s','/c',safe]:['-c',safe];
  const result = await runSpawn(executable,args, { cwd, timeoutMs, signal:options.signal, onOutput:options.onOutput });
  return { command:safe, cwd, ...result };
}

// Generated code is not trusted. Limit local filesystem access and process creation;
// Node's permission model is not an OS sandbox and does not isolate networking.
export async function runGeneratedTests(cwd, files, options = {}) {
  if (!Array.isArray(files) || !files.length || files.some(file => !/^tests\/(developer|review|task-T[A-Za-z0-9_-]+)\.test\.mjs$/.test(file))) {
    throw new Error('无效的自动测试文件');
  }
  const root = path.resolve(cwd);
  // 生成的产品测试只允许写平台分配的临时目录（用于持久化/损坏备份/写失败等测试），
  // 产品源码目录保持只读。临时目录通过 TEMP/TMP/TMPDIR 暴露给 os.tmpdir()。
  const testTempRoot = await mkdtemp(path.join(os.tmpdir(), 'sequence-generated-tests-'));
  const preloadPath = path.join(testTempRoot, 'permission-preload.cjs');
  try {
  await writeFile(preloadPath, await readFile(new URL('./test-permission-preload.cjs', import.meta.url), 'utf8'), 'utf8');
  const env = { CI:'1', NO_COLOR:'1', TEMP:testTempRoot, TMP:testTempRoot, TMPDIR:testTempRoot };
  for (const [key,value] of Object.entries(process.env)) {
    if (['systemroot','windir'].includes(key.toLowerCase())) env[key] = value;
  }
  const args = ['--permission', `--allow-fs-read=${root}${path.sep}*`, `--allow-fs-read=${testTempRoot}${path.sep}*`, `--allow-fs-write=${testTempRoot}${path.sep}*`, '--require', preloadPath, '--test-isolation=none', '--test-reporter=tap', '--test', ...files];
  const result = await runSpawn(process.execPath,args,{cwd:root,env,timeoutMs:options.timeoutMs||30000,signal:options.signal,onOutput:options.onOutput,maxOutput:256*1024});
  const count = name => Number(result.stdout.match(new RegExp(`^# ${name} (\\d+)\\r?$`,'m'))?.[1] || 0);
  const summary = {tests:count('tests'),pass:count('pass'),fail:count('fail'),skipped:count('skipped'),todo:count('todo'),cancelled:count('cancelled')};
  // A command exiting zero with no executed tests is not a verification pass.
  // Node can report a test file with no test() registrations as one passing file.
  // Require a named subtest beyond that synthetic file-load result.
  const namedTests=[...result.stdout.matchAll(/^\s*# Subtest: (.+)$/gm)].map(match=>match[1].trim().replace(/\\+/g,'/'));
  const hasRealTest=namedTests.some(name=>!files.some(file=>name===file||name.endsWith('/'+file)||name===path.basename(file)));
  const verified = result.exitCode===0 && !result.timedOut && !result.cancelled && hasRealTest && summary.tests>0 && summary.pass===summary.tests && !summary.fail && !summary.skipped && !summary.todo && !summary.cancelled;
  return {...result,exitCode:verified?0:(result.exitCode||1),stderr:verified?result.stderr:(result.stderr+'\n自动测试未全部实际通过（含零测试、跳过或取消）').trim(),summary,testNames:verified?namedTests:[]};
  } finally {
    await rm(testTempRoot, { recursive:true, force:true, maxRetries:6, retryDelay:100 }).catch(()=>{});
  }
}

async function git(args, cwd) {
  const result = await runSpawn('git', args, { cwd, timeoutMs:30000 });
  if (result.exitCode !== 0) throw new Error(`Git 命令失败：git ${args.join(' ')}\n${result.stderr || result.stdout}`);
  return result.stdout.trim();
}

export async function createIsolatedWorktree({ rootPath, baseRef = 'HEAD', worktreePath }) {
  const info = await stat(rootPath).catch(() => null);
  if (!info?.isDirectory()) throw new Error('工作区路径不存在或不是目录');
  const repoRoot = await git(['rev-parse','--show-toplevel'], rootPath);
  const baseCommit = await git(['rev-parse','--verify',`${baseRef}^{commit}`], repoRoot);
  mkdirSync(path.dirname(worktreePath), { recursive: true });
  await git(['worktree','add','--detach',worktreePath,baseCommit], repoRoot);
  const sourceModules = path.join(repoRoot, 'node_modules');
  const targetModules = path.join(worktreePath, 'node_modules');
  if (existsSync(sourceModules) && !existsSync(targetModules)) {
    try { await import('node:fs/promises').then(fs => fs.symlink(sourceModules, targetModules, 'junction')); } catch { /* Optional dependency reuse. */ }
  }
  return { repoRoot, baseCommit, worktreePath };
}
