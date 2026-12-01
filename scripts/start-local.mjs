import {spawn,spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
if(Number(process.versions.node.split('.')[0])<24){console.error('请安装 Node.js 24 或更新版本，当前版本：'+process.version);process.exit(1);}
for(const file of ['server.mjs','dist/index.html','dist/app.mjs','dist/planner.mjs','dist/upstream.mjs']){
  if(!existsSync(new URL('../'+file,import.meta.url))){console.error('项目文件缺失：'+file+'。请完整解压项目后启动。');process.exit(1);}
}
const git=spawnSync('git',['--version'],{encoding:'utf8',windowsHide:true});
if(git.status!==0)console.warn('未检测到 Git：需求、设计和模型功能可用；验证实际代码前请安装 Git。');
if(process.argv.includes('--check')){console.log('启动检查通过 · '+process.version+' · '+(git.status===0?git.stdout.trim():'Git 未安装'));process.exit(0);}
const args=[...(existsSync(new URL('../.env',import.meta.url))?['--env-file=.env']:[]),'server.mjs'];
const child=spawn(process.execPath,args,{cwd:root,stdio:['inherit','pipe','pipe'],windowsHide:true});
let opened=false,pending='';
const timeout=setTimeout(()=>{console.error('服务启动超过 20 秒，请查看上面的报错信息。');child.kill();process.exitCode=1;},20000);
child.stdout.on('data',async chunk=>{
  process.stdout.write(chunk);pending=(pending+chunk).slice(-8000);
  const url=pending.match(/Local: (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
  if(!url||opened)return;opened=true;clearTimeout(timeout);
  try{
    const health=await fetch(url+'/api/health',{signal:AbortSignal.timeout(5000)}).then(r=>r.json());
    if(!health.ok||health.application!=='se-workflow-prototype')throw Error('服务健康检查失败');
    console.log('序流 '+health.version+' 已就绪。关闭本窗口或按 Ctrl+C 停止服务。');
    if(!process.argv.includes('--no-open')&&process.platform==='win32'){
      const browser=spawn(process.env.ComSpec||'cmd.exe',['/d','/s','/c','start "" '+url],{stdio:'ignore',windowsHide:true});
      browser.on('error',()=>console.error('请手动打开 '+url));
    }
  }catch(error){console.error(error.message+'，请重新启动服务。');child.kill();process.exitCode=1;}
});
child.stderr.pipe(process.stderr);
child.on('error',error=>{clearTimeout(timeout);console.error('启动失败：'+error.message);process.exitCode=1;});
child.on('exit',(code,signal)=>{clearTimeout(timeout);process.exitCode=signal?1:(code||process.exitCode||0);});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{clearTimeout(timeout);child.kill(signal);});
