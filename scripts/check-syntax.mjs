// 语法健康检查：遍历仓库内全部 JavaScript 模块，避免手工清单随改动漂移。
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ignored = new Set(['.git', '.orchestrator', 'node_modules', 'outputs']);
const extensions = new Set(['.mjs', '.js']);
const files = [];

function walk(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!ignored.has(entry.name)) walk(path.join(directory, entry.name));
    } else if (entry.isFile() && extensions.has(path.extname(entry.name))) {
      files.push(path.join(directory, entry.name));
    }
  }
}

walk(root);
files.sort();
const failures = [];
for (const file of files) {
  const checked = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8', windowsHide: true });
  if (checked.status !== 0) failures.push({ file: path.relative(root, file), output: (checked.stderr || checked.stdout || '').trim() });
}

if (failures.length) {
  for (const failure of failures) console.error(`语法检查失败：${failure.file}\n${failure.output}`);
  process.exitCode = 1;
} else {
  console.log(`语法检查通过：${files.length} 个 JavaScript 模块。`);
}
