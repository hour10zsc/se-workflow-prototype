import { readFile, writeFile, mkdir } from 'node:fs/promises';
const root=new URL('./',import.meta.url);
const read=p=>readFile(new URL(p,root),'utf8');
await mkdir(new URL('dist/',root),{recursive:true});
const [template,engine,planner]=await Promise.all([read('ui/workspace.template.html'),read('classroom1/engine.mjs'),read('ui/planner-panel.html')]);
await writeFile(new URL('dist/requirements.mjs',root),engine,'utf8');
const plannerMarkup=planner.replace(/(^|\s)id="/g,'$1id="p-').replaceAll('for="','for="p-');
await writeFile(new URL('dist/index.html',root),template.replace('<!--UPSTREAM-->','').replace('<!--PLANNER-->',plannerMarkup),'utf8');
console.log('Manual workflow workspace built; no automatic approvals or upstream demo controls.');
