import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';

const root = new URL('./', import.meta.url);
const read = name => readFile(new URL(name, root), 'utf8');
const [template, css, engine, favicon] = await Promise.all([
  read('classroom1/index.template.html'), read('dist/style.css'),
  read('classroom1/engine.mjs'), read('dist/favicon.svg')
]);
const js = engine.replace(/^import .+;[\r\n]*/gm, '').replace(/^export\s+/gm, '').trim();
new Script(js, { filename: 'classroom1-engine-inline.js' });
new Script((template.match(/<script>([\s\S]*?)<\/script>/) || [,''])[1].replace('/*__ENGINE__*/', js), { filename: 'classroom1-app-inline.js' });
const safeJs = js.replace(/<\/script/gi, '<\\/script');
const html = template
  .replace('/*__STYLE__*/', css)
  .replace('/*__ENGINE__*/', safeJs)
  .replace('href="../dist/favicon.svg"', 'href="data:image/svg+xml;base64,' + Buffer.from(favicon).toString('base64') + '"')
  .replace('<title>序流 · 想法到需求</title>', '<title>序流 · 想法到需求 · 离线原型</title>');
if (/<script[^>]+src=|<link[^>]+stylesheet|type="module"|__ENGINE__|__STYLE__/.test(html)) {
  throw new Error('Offline page still has external dependencies or unresolved placeholders.');
}
if (!html.includes('function createCase(') || !html.includes('function toDesignSpec(')) {
  throw new Error('Classroom 1 engine is missing from the offline page.');
}
await mkdir(new URL('outputs/', root), { recursive: true });
for (const target of [new URL('classroom1/offline.html', root), new URL('outputs/序流-想法到需求-离线原型.html', root)]) {
  await writeFile(target, html, 'utf8');
  console.log(fileURLToPath(target));
}
console.log('Classroom 1 offline build validated: one HTML file, no external scripts or styles.');
