import {execFileSync} from 'node:child_process';
import path from 'node:path';
const parser = "const vm=require('node:vm');try{const m=new vm.SourceTextModule(require('node:fs').readFileSync(0,'utf8'));console.log(JSON.stringify({refs:m.moduleRequests.map(x=>x.specifier)}))}catch(e){console.log(JSON.stringify({error:e.message}))}";
function parse(code){
 return JSON.parse(execFileSync(process.execPath,['--experimental-vm-modules','--no-warnings','-e',parser],{input:code,encoding:'utf8',timeout:5000,windowsHide:true}));
}
export function prepareTest(code,files,log=()=>{}){
 let info=parse(code);
 if(info.error){
  // Only complete a truncated closing delimiter. Never replace test bodies.
  const suffixes=[')', '}', '})', '))', ']', '])', '});'];
  if(/Unexpected end of input|missing \) after argument list/i.test(info.error)){
   for(const suffix of suffixes){
    const next=code+'\n'+suffix, checked=parse(next);
    if(!checked.error){code=next;info=checked;log('测试语法修复：补全末尾 '+suffix);break;}
   }
  }
  if(info.error)throw Error('测试代码语法错误，无法安全修复：'+info.error);
 }
 const paths=files.map(f=>f.path);
 for(const ref of new Set(info.refs)){
  if(!/^\.{1,2}\/[\w./-]+$/.test(ref))continue;
  const resolved=path.posix.join('tests',ref);
  if(paths.includes(resolved))continue;
  const matches=paths.filter(p=>p.startsWith('src/')&&path.posix.basename(p)===path.posix.basename(ref));
  if(matches.length!==1){
   if(resolved.startsWith('tests/')||matches.length>1)throw Error('测试代码引用错误，无法唯一定位源码：'+ref);
   continue;
  }
  const target='../'+matches[0];
  const hits=[...code.matchAll(/\b(?:from\s*|import\s*)(['"])([^'"\r\n]+)\1/g)].filter(m=>m[2]===ref);
  if(hits.length!==1)throw Error('测试代码引用错误，无法安全修复：'+ref);
  const hit=hits[0], at=hit.index+hit[0].length-ref.length-1;
  const next=code.slice(0,at)+target+code.slice(at+ref.length);
  const checked=parse(next);
  if(checked.error||checked.refs.includes(ref)||!checked.refs.includes(target))throw Error('测试模块校验失败：'+ref);
  log('测试引用修复：'+ref+' → '+target);code=next;
 }
 return code;
}
export function diagnose(r){
 if(!r.exitCode||r.cancelled||r.timedOut)return r;
 const msg=[r.stdout,r.stderr].join('\n');
 const origin=msg.match(/imported from ([^\r\n"']+)/)?.[1]||'';
 const label=/ERR_MODULE_NOT_FOUND/.test(msg)?(/[/\\]tests[/\\]/.test(origin)?'测试代码引用错误':/[/\\]src[/\\]/.test(origin)?'业务源码引用错误':'模块加载错误'):
 /ERR_ASSERTION|AssertionError/.test(msg)?'业务验收断言失败，保留原断言':
 /SyntaxError/.test(msg)?'模块语法错误':'测试执行失败，需检查日志';
 const detail=msg.split('\n').find(s=>/Cannot find module|SyntaxError|Expected values/.test(s))||'';
 return {...r,stderr:label+' '+detail.trim()+'\n'+(r.stderr||'')};
}
