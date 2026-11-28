import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
if(Number(process.versions.node.split('.')[0])<24)throw Error('Node.js 24 or newer is required.');
if(process.argv.includes('--check')){console.log('Local service launcher is ready.');process.exit(0);}
const child=spawn(process.execPath,['--env-file-if-exists=.env','server.mjs'],{cwd:root,stdio:['inherit','pipe','pipe'],windowsHide:true});
let opened=false,pending='';
child.stdout.on('data',chunk=>{
  process.stdout.write(chunk);pending+=chunk;
  const url=pending.match(/Local: (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
  if(url&&!opened){
    opened=true;
    if(process.platform==='win32')spawn(process.env.ComSpec||'cmd.exe',['/d','/s','/c','start "" '+url],{stdio:'ignore',windowsHide:true});
    else console.log('Open '+url+' in your browser.');
  }
});
child.stderr.pipe(process.stderr);
child.on('error',error=>{console.error(error.message);process.exitCode=1;});
child.on('exit',code=>{process.exitCode=code||0;});
process.on('SIGINT',()=>child.kill('SIGINT'));
