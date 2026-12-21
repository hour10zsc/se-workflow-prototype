'use strict';
// 仅在 Windows 的生成测试进程中启用：模拟 POSIX 目录写权限位，让"把测试临时目录
// chmod 为只读 → 预期写盘失败"这类跨平台测试在 Windows 上也有确定语义。
// 只影响测试进程内对测试临时目录的写操作，不改变产品源码、系统 ACL 或运行时权限。
if (process.platform === 'win32') {
  const fs = require('node:fs');
  const fsp = require('node:fs/promises');
  const path = require('node:path');
  const { syncBuiltinESMExports } = require('node:module');
  const restricted = new Map();
  const normalize = value => {
    let resolved = path.resolve(String(value));
    if (process.platform === 'win32') resolved = resolved.toLowerCase();
    return resolved;
  };
  const canWrite = mode => (Number(mode) & 0o222) !== 0;
  const denied = target => {
    if (target === undefined || target === null) return false;
    let current = normalize(target);
    for (;;) {
      if (restricted.has(current) && !canWrite(restricted.get(current))) return true;
      const parent = path.dirname(current);
      if (parent === current) return false;
      current = parent;
    }
  };
  const deny = (operation, target) => {
    const error = new Error(`EACCES: permission denied, ${operation} '${target}'`);
    error.code = 'EACCES';
    error.errno = -13;
    error.syscall = operation;
    error.path = String(target);
    throw error;
  };
  const targets = new Set([fs.promises, fsp]);
  const originalChmod = fsp.chmod.bind(fsp);
  const chmod = async (target, mode) => {
    const normalized = normalize(target);
    const numeric = Number(mode);
    let directory = false;
    try { directory = (await fsp.stat(target)).isDirectory(); } catch { /* native chmod reports missing targets */ }
    if (directory) {
      // Windows 的 chmod 不会真正限制目录写入；这里只记录测试进程内的模拟权限位。
      if (canWrite(numeric)) restricted.delete(normalized);
      else restricted.set(normalized, numeric);
      return;
    }
    const result = await originalChmod(target, mode);
    if (canWrite(numeric)) restricted.delete(normalized);
    else restricted.set(normalized, numeric);
    return result;
  };
  for (const target of targets) target.chmod = chmod;
  const wrap = (name, decide) => {
    for (const target of targets) {
      const original = typeof target[name] === 'function' ? target[name].bind(target) : null;
      if (!original) continue;
      target[name] = async (...args) => {
        const blocked = decide(...args);
        if (blocked !== false && blocked !== undefined) deny(name, blocked);
        return original(...args);
      };
    }
  };
  const direct = path => denied(path) ? path : false;
  const pair = (first, second) => (denied(first) ? first : denied(second) ? second : false);
  for (const name of ['writeFile', 'appendFile', 'unlink', 'rm', 'rmdir', 'truncate', 'copyFile', 'cp']) wrap(name, name === 'copyFile' || name === 'cp' ? (_source, destination) => direct(destination) : direct);
  wrap('rename', pair);
  wrap('mkdtemp', direct);
  wrap('mkdir', (target, ...rest) => {
    if (!denied(target)) return false;
    try { if (fs.statSync(target).isDirectory()) return false; } catch { /* target does not exist */ }
    return target;
  });
  wrap('open', (target, flags) => {
    if (!denied(target)) return false;
    if (typeof flags === 'number') return (flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_APPEND | fs.constants.O_TRUNC)) ? target : false;
    return /[wa+]/i.test(String(flags || 'r')) ? target : false;
  });
  syncBuiltinESMExports();
}
