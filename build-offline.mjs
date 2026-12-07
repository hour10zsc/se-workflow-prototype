import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';

const root = new URL('./', import.meta.url);
const read = name => readFile(new URL(name, root), 'utf8');
const [index, css, design, engine, importer, app, favicon] = await Promise.all([
  read('dist/index.html'), read('dist/style.css'), read('dist/design.mjs'), read('dist/engine.mjs'),
  read('dist/importer.mjs'), read('dist/app.mjs'), read('dist/favicon.svg')
]);
const inline = [design, engine, importer, app]
  .map(source => source.replace(/^import .+;[\r\n]*/gm, '').replace(/^export\s+/gm, ''))
  .join('\n\n');
const script = "(() => {\n'use strict';\n" + inline + '\n})();';
new Script(script, { filename: 'offline-inline.js' });
const safeScript = script.replace(/<\/script/gi, '<\\/script');
const html = index
  .replace('<title>序流 · 开发任务编排</title>', '<title>序流 · 离线原型</title>')
  .replace('href="./favicon.svg"', 'href="data:image/svg+xml;base64,' + Buffer.from(favicon).toString('base64') + '"')
  .replace('<link rel="stylesheet" href="./style.css">', '<style>\n' + css + '\n</style>')
  .replace('<script type="module" src="./app.mjs"></script>', '<script>\n' + safeScript + '\n</script>')
  .replace('规则引擎 · 原型模式', '规则引擎 · 离线模式');
if (/<script[^>]+src=|<link[^>]+stylesheet|type="module"/.test(html)) throw new Error('Offline page still has external module or style dependencies.');
if (!html.includes('function decompose(') || !html.includes('function generate(')) throw new Error('Offline application code is missing.');
await mkdir(new URL('../outputs/', root), { recursive: true });
for (const target of [new URL('offline.html', root), new URL('../outputs/序流-离线原型.html', root)]) {
  await writeFile(target, html, 'utf8');
  console.log(fileURLToPath(target));
}
console.log('Offline build validated: one HTML file, no external scripts or styles.');