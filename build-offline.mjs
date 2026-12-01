import './build-workspace.mjs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { Script } from 'node:vm';
const root=new URL('./',import.meta.url);
const read=p=>readFile(new URL(p,root),'utf8');
const files=['requirements','design','engine','importer','api','planner','upstream','workspace-state','app'];
const parts=["(() => { 'use strict'; const __modules = Object.create(null);"];
for(const name of files){
 let source=await read('dist/'+name+'.mjs');
 const names=[...source.matchAll(/^export\s+(?:async\s+)?(?:function|const|class)\s+(\w+)/gm)].map(m=>m[1]);
 source=source.replace(/import\s*{([^}]+)}\s*from\s*['"]([^'"]+)['"];?/g,(_,bindings,path)=>{
   const target=path.split('/').at(-1).replace(/\.mjs$/,'');
   if(!files.includes(target))throw Error('Unknown offline module '+path);
   return 'const {'+bindings.replace(/(\w+)\s+as\s+(\w+)/g,'$1:$2')+'}=__modules['+JSON.stringify(target)+'];';
 }).replace(/^export\s+/gm,'');
 if(/^\s*import\b/m.test(source))throw Error('Unresolved import in '+name);
 parts.push('__modules['+JSON.stringify(name)+']=(()=>{'+source+'\nreturn {'+names.join(',')+'};})();');
}
parts.push('})();');
const script=parts.join('\n');
new Script(script,{filename:'unified-offline.js'});
let html=await read('dist/index.html');
for(const file of ['style.css','workspace.css'])html=html.replace('<link rel="stylesheet" href="./'+file+'">','<style>'+await read('dist/'+file)+'</style>');
html=html.replace('href="./favicon.svg"','href="data:image/svg+xml;base64,'+Buffer.from(await read('dist/favicon.svg')).toString('base64')+'"')
 .replace('<script type="module" src="./app.mjs"></script>','<script>'+script.replace(/<\/script/gi,'<\\/script')+'</script>')
 .replace('<title>序流 · 连续流程工作台 v4.1</title>','<title>序流 · 连续流程工作台 v4.1</title>');
if(/<script[^>]+src=|<link[^>]+stylesheet|type="module"|<!--UPSTREAM-->|<!--PLANNER-->/.test(html))throw Error('Offline dependencies or placeholders remain');
await mkdir(new URL('outputs/',root),{recursive:true});
await writeFile(new URL('offline.html',root),html);
await writeFile(new URL('outputs/序流-一体化离线工作台.html',root),html);
console.log('Unified offline workspace built: one HTML, no network dependencies.');
