import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, access } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const check = (value, message) => { if (!value) throw new Error(message); };
const str = (value, max = 400) => typeof value === 'string' && value.trim() && value.length <= max;
function localPath(value) {
  check(str(value, 500) && value.startsWith('/') && !value.startsWith('//') && !value.includes('\\')
    && !/[\u0000-\u001f]/u.test(value), '验收路径必须是本地相对 URL');
  check(new URL(value, 'http://127.0.0.1').origin === 'http://127.0.0.1', '拒绝外部验收地址');
  return value;
}
const shortName = value => { check(str(value, 180), '验收用例缺少名称'); return value; };

export function validateWebPlan(raw) {
  check(Array.isArray(raw?.httpCases) && raw.httpCases.length > 0 && raw.httpCases.length <= 16, '需要 1–16 个独立 HTTP 用例，实际收到 '+(Array.isArray(raw?.httpCases)?raw.httpCases.length:'非数组'));
  check(Array.isArray(raw?.browserCases) && raw.browserCases.length > 0 && raw.browserCases.length <= 10, '需要 1–10 个独立浏览器用例');
  const httpCases = raw.httpCases.map((item,index) => {
    const method = String(item?.method || 'GET').toUpperCase();
    check(['GET','POST','PUT','PATCH','DELETE'].includes(method), '不支持的 HTTP 方法');
    const expect = {...item.expect};
    // Only normalize simple unambiguous property paths, never infer a value.
    if(typeof expect.jsonPath==='string' && /^(?:\$\.)?[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/.test(expect.jsonPath)){
      expect.jsonPath=expect.jsonPath.replace(/^\$\./,'').split('.');
    }
    check(Number.isInteger(expect?.status) && expect.status >= 200 && expect.status <= 499, 'HTTP 用例必须指定预期状态码');
    const hasContains = str(expect.contains, 2000);
    const hasJson = Array.isArray(expect.jsonPath) && expect.jsonPath.length > 0 && expect.jsonPath.length <= 12
      && expect.jsonPath.every(key => (typeof key === 'string' && key.length < 100 && !['__proto__','constructor','prototype'].includes(key)) || (Number.isInteger(key) && key >= 0))
      && Object.hasOwn(expect,'equals');
    const hint='HTTP 用例必须包含响应体断言（204 除外） · 第 '+(index+1)+' 条 '+String(item.name||'').slice(0,90)+' · expect 字段 '+Object.keys(expect).join(',').slice(0,120)+'。使用非空 contains 字符串或 jsonPath 数组和 equals。';
    check(hasContains || hasJson || expect.status === 204,hint);
    if(Object.hasOwn(expect,'jsonPath')||Object.hasOwn(expect,'equals'))check(hasJson,hint);
    if(Object.hasOwn(expect,'contains'))check(hasContains,hint);
    check(item.body === undefined || (method !== 'GET' && JSON.stringify(item.body).length <= 8000), '无效 HTTP 请求体');
    return { name: shortName(item.name), method, path: localPath(item.path), ...(item.body === undefined ? {} : {body:item.body}),
      expect: { status: expect.status, ...(hasContains ? {contains:expect.contains} : {}), ...(hasJson ? {jsonPath:expect.jsonPath,equals:expect.equals} : {}) } };
  });
  check(httpCases.some(item => item.path.startsWith('/api/') && !/^\/api\/(?:healthz?|ping|ready|readiness)(?:[/?#]|$)/i.test(item.path)
    && (item.expect.contains || item.expect.jsonPath)), '必须验收至少一个真实业务 API，而非仅检查首页或健康状态');
  const browserCases = raw.browserCases.map(item => {
    check(Array.isArray(item?.steps) && item.steps.length > 0 && item.steps.length <= 20, '浏览器用例需要 1–20 个操作或断言');
    const steps = item.steps.map(step => {
      check(['click','fill','select','press','assertText','assertValue','assertVisible'].includes(step.action), '无效浏览器操作');
      check(str(step.selector, 300), '浏览器操作需要实际 CSS 选择器');
      if (['fill','select','assertText','assertValue'].includes(step.action)) check(typeof step.value === 'string' && step.value.length <= 2000 && (step.action!=='assertText'||step.value.trim()), '浏览器操作或断言缺少 value');
      if (step.action === 'press') check(['Enter','Tab','Escape','Backspace'].includes(step.value), '不支持的按键');
      return { action:step.action,selector:step.selector,...(step.value === undefined?{}:{value:step.value}) };
    });
    check(steps.some(step=>step.action.startsWith('assert')), '每个浏览器用例至少需要一个真实 DOM 断言');
    return { name:shortName(item.name),path:localPath(item.path||'/'),steps };
  });
  check(browserCases.some(item=>item.steps.some(step=>['click','fill','select','press'].includes(step.action))), '至少需要一个真实浏览器交互用例');
  for(const cases of [httpCases,browserCases]) check(new Set(cases.map(item=>item.name)).size===cases.length,'验收用例名称重复');
  return {httpCases,browserCases};
}

function mergedSignal(signal, ms) {
  const timeout = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

async function stopProcess(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exit = new Promise(resolve=>child.once('exit',resolve));
  child.kill();
  await Promise.race([exit,delay(3000)]);
  if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await Promise.race([exit,delay(1500)]); }
  check(child.exitCode !== null || child.signalCode !== null,'验收进程未能确认停止');
}

async function withProduct(product, signal, operation) {
  signal?.throwIfAborted();
  const dataDir = await mkdtemp(path.join(os.tmpdir(),'sequence-web-data-'));
  const token=randomUUID();
  const env = { SEQUENCE_PRODUCT_DATA_DIR:dataDir,SEQUENCE_PORT:'0',SEQUENCE_READY_TOKEN:token,NO_COLOR:'1' };
  for (const [key,value] of Object.entries(process.env)) if (['systemroot','windir'].includes(key.toLowerCase())) env[key]=value;
  const args = ['--permission','--allow-fs-read='+product+path.sep+'*','--allow-fs-read='+dataDir,
    '--allow-fs-read='+dataDir+path.sep+'*','--allow-fs-write='+dataDir,'--allow-fs-write='+dataDir+path.sep+'*','server.mjs'];
  let child;
  try {
    child = spawn(process.execPath,args,{cwd:product,env,stdio:['ignore','pipe','pipe'],windowsHide:true});
    let output = '', errors = '', failed=null;
    child.stdout.on('data',chunk=>{ output=(output+chunk.toString()).slice(-16000); });
    child.stderr.on('data',chunk=>{ errors=(errors+chunk.toString()).slice(-8000); });
    child.once('error',error=>{failed=error;});
    const readiness=mergedSignal(signal,15000);
    let port;
    while (!port) {
      readiness.throwIfAborted();
      if (failed) throw failed;
      check(child.exitCode===null,'产品服务启动失败：'+errors);
      const match=output.match(new RegExp('(?:^|\\n)SEQUENCE_READY:'+token+':(\\d+)\\r?(?:\\n|$)','u'));
      if(match) port=Number(match[1]);
      else await delay(80);
    }
    check(Number.isInteger(port)&&port>0&&port<65536,'错误的本地服务端口');
    return await operation('http://127.0.0.1:'+port);
  } finally { await stopProcess(child); await rm(dataDir,{recursive:true,force:true}); }
}

const equal=isDeepStrictEqual;
async function requestCase(origin,item,signal) {
  // Preserve the original JSON-string check and exercise malformed wire data too.
  const result=await sendCase(origin,item,signal,JSON.stringify(item.body));
  if(typeof item.body==='string' && /非法\s*JSON|无效\s*JSON|invalid\s*json|malformed\s*json/i.test(item.name)){
    let malformed=false;
    try{JSON.parse(item.body);}catch{malformed=true;}
    if(malformed)await sendCase(origin,item,signal,item.body);
  }
  return result;
}
async function sendCase(origin,item,signal,wireBody) {
  const response=await fetch(origin+item.path,{method:item.method,redirect:'manual',signal:mergedSignal(signal,8000),
    ...(item.body===undefined?{}:{headers:{'content-type':'application/json'},body:wireBody})});
  const buffer=await boundedBody(response);
  const text=buffer.toString('utf8');
  check(response.status===item.expect.status,'预期 '+item.expect.status+'，实际 '+response.status);
  if (item.expect.contains) check(text.includes(item.expect.contains),'响应内容缺失：'+item.expect.contains);
  if (item.expect.jsonPath) {
    let actual=JSON.parse(text);
    for(const key of item.expect.jsonPath) actual=actual?.[key];
    check(equal(actual,item.expect.equals),'JSON 字段 '+item.expect.jsonPath.join('.')+' 不符合预期，实测：'+JSON.stringify(actual));
  }
  return {status:response.status,bytes:buffer.length};
}
async function boundedBody(response){
  const chunks=[];let size=0;
  for await(const chunk of response.body||[]){size+=chunk.length;check(size<=256*1024,'响应体超出验收限制');chunks.push(chunk);}
  return Buffer.concat(chunks);
}

export async function executeHttpAcceptance(product, plan, {signal,onOutput}={}) {
  signal=mergedSignal(signal,180000);
  return withProduct(product,signal,async origin=>{
    const cases=[];
    try {
      const response=await fetch(origin+'/',{signal:mergedSignal(signal,8000),redirect:'manual'});
      check(response.status===200 && /text\/html/i.test(response.headers.get('content-type')||''),'首页必须返回真实 HTML/200');
      check((await boundedBody(response)).length>0,'首页响应为空');
      cases.push({name:'本地 Web 首页',passed:true,status:200});
    }catch(error){cases.push({name:'本地 Web 首页',passed:false,error:error.message});}
    for(const item of plan.httpCases) {
      signal?.throwIfAborted();
      try { cases.push({name:item.name,passed:true,...await requestCase(origin,item,signal)}); }
      catch(error){cases.push({name:item.name,passed:false,error:error.message});}
      onOutput?.({stream:'stdout',chunk:'HTTP '+item.name+' '+(cases.at(-1).passed?'通过':'失败')+'\n'});
    }
    return cases;
  });
}

export async function findBrowserExecutable(env=process.env) {
  const choices=[env.SEQUENCE_BROWSER_EXE,
    env['ProgramFiles(x86)'] && path.join(env['ProgramFiles(x86)'],'Microsoft','Edge','Application','msedge.exe'),
    env.ProgramFiles && path.join(env.ProgramFiles,'Microsoft','Edge','Application','msedge.exe'),
    env.ProgramFiles && path.join(env.ProgramFiles,'Google','Chrome','Application','chrome.exe'),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA,'Microsoft','Edge','Application','msedge.exe'),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA,'Google','Chrome','Application','chrome.exe'),
    '/usr/bin/microsoft-edge','/usr/bin/microsoft-edge-stable','/usr/bin/chromium','/usr/bin/chromium-browser',
    '/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/opt/google/chrome/google-chrome','/snap/bin/chromium'].filter(Boolean);
  for (const item of choices) if(path.isAbsolute(item)) {try{await access(item);return item;}catch{}}
  throw new Error('未找到 Edge/Chromium；请设置 SEQUENCE_BROWSER_EXE 为浏览器绝对路径');
}

async function openCdp(url, signal) {
  const socket=new WebSocket(url);
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{socket.close();reject(new Error('浏览器调试连接超时'));},8000);
    socket.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});
    socket.addEventListener('error',()=>{clearTimeout(timer);reject(new Error('浏览器调试连接失败'));},{once:true});
  });
  const pending=new Map(), listeners=new Map();
  let id=0;
  socket.addEventListener('close',()=>{for(const job of pending.values()){clearTimeout(job.timer);job.reject(new Error('CDP closed'));}pending.clear();});
  socket.addEventListener('message',event=>{
    let message;try{message=JSON.parse(event.data);}catch{return;}
    if(message.id){const job=pending.get(message.id);if(job){pending.delete(message.id);clearTimeout(job.timer);message.error?job.reject(new Error(message.error.message)):job.resolve(message.result);}}
    else for(const listener of listeners.get(message.method)||[]) listener(message.params||{});
  });
  const command=(method,params={})=>new Promise((resolve,reject)=>{
    if(signal?.aborted){reject(signal.reason);return;}
    const key=++id,timer=setTimeout(()=>{pending.delete(key);reject(new Error('CDP timeout: '+method));},8000);
    pending.set(key,{resolve,reject,timer});
    try{socket.send(JSON.stringify({id:key,method,params}));}catch(error){pending.delete(key);clearTimeout(timer);reject(error);}
  });
  return {command,on(method,listener){const list=listeners.get(method)||[];list.push(listener);listeners.set(method,list);},close(){for(const job of pending.values()){clearTimeout(job.timer);job.reject(new Error('CDP closed'));}pending.clear();socket.close();}};
}

async function evalPage(cdp, expression) {
  const response=await cdp.command('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(response.exceptionDetails) throw new Error(response.exceptionDetails.text||'页面脚本异常');
  return response.result.value;
}
async function waitValue(cdp, expression, signal, label) {
  const started=Date.now();
  let last;
  while(Date.now()-started<6000){
    signal?.throwIfAborted();
    try{last=await evalPage(cdp,expression);if(last) return last;}catch{}
    await delay(100);
  }
  throw new Error(label+' 未满足（'+JSON.stringify(last)+'）');
}
async function browserStep(cdp,step,signal) {
  const q=JSON.stringify(step.selector),value=JSON.stringify(step.value);
  const el='document.querySelector('+q+')';
  const visible='e=>Boolean(e&&e.getClientRects().length&&getComputedStyle(e).visibility!=="hidden")';
  if(step.action==='assertText'){
    try{return await waitValue(cdp,'(()=>{const e='+el+';return ('+visible+')(e)&&e.textContent.includes('+value+')})()',signal,'文本断言 '+step.selector);}
    catch(error){
      signal?.throwIfAborted();
      const actual=await evalPage(cdp,'(()=>{const e='+el+';return !e?"元素不存在":(!('+visible+')(e)?"不可见：":"")+e.textContent.slice(0,160)})()').catch(()=>null);
      throw new Error(error.message+'；预期包含 '+value+'，页面实际 '+JSON.stringify(actual));
    }
  }
  if(step.action==='assertValue') return waitValue(cdp,'(()=>{const e='+el+';return ('+visible+')(e)&&e.value==='+value+'})()',signal,'值断言 '+step.selector);
  if(step.action==='assertVisible') return waitValue(cdp,'('+visible+')('+el+')',signal,'可见性断言 '+step.selector);
  const point=await waitValue(cdp,'(()=>{const e='+el+';if(!('+visible+')(e)||e.disabled)return false;e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()',signal,'控件 '+step.selector);
  if(step.action==='click'){
    await cdp.command('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
    await cdp.command('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
  }else if(step.action==='fill'||step.action==='select'){
    await evalPage(cdp,'(()=>{const e='+el+';e.focus();e.value='+value+';e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
  }else if(step.action==='press'){
    await evalPage(cdp,'('+el+').focus()');
    const codes={Enter:13,Tab:9,Escape:27,Backspace:8};
    await cdp.command('Input.dispatchKeyEvent',{type:'keyDown',key:step.value,windowsVirtualKeyCode:codes[step.value]});
    await cdp.command('Input.dispatchKeyEvent',{type:'keyUp',key:step.value,windowsVirtualKeyCode:codes[step.value]});
  }
}

export async function executeBrowserAcceptance(product,plan,{signal,onOutput,browserExecutable}={}) {
  signal=mergedSignal(signal,240000);
  const executable=browserExecutable||await findBrowserExecutable();
  return withProduct(product,signal,async origin=>{
    const profile=await mkdtemp(path.join(os.tmpdir(),'sequence-edge-'));
    let child,cdp;
    try {
      child=spawn(executable,['--headless=new','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--user-data-dir='+profile,
        '--no-first-run','--disable-background-networking','--disable-component-update','--disable-extensions','--disable-sync',
        '--edge-skip-compat-layer-relaunch','--do-not-de-elevate','--disable-breakpad','about:blank'],{windowsHide:true,stdio:'ignore'});
      let spawnError;child.once('error',error=>{spawnError=error;});
      const startup=mergedSignal(signal,15000);let port;
      while(!port){
        startup.throwIfAborted();if(spawnError)throw spawnError;check(child.exitCode===null,'浏览器提前退出');
        try{port=Number((await readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/u)[0]);}catch{}
        if(!port)await delay(100);
      }
      const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list',{signal:startup})).json();
      const page=pages.find(p=>p.type==='page');check(page?.webSocketDebuggerUrl,'未找到真实浏览器页面');
      const endpoint=new URL(page.webSocketDebuggerUrl);check(endpoint.hostname==='127.0.0.1'||endpoint.hostname==='localhost','拒绝非本机浏览器调试地址');
      cdp=await openCdp(endpoint.href,signal);
      let exceptions=[],external=[];
      cdp.on('Runtime.exceptionThrown',event=>exceptions.push(event.exceptionDetails?.exception?.description||event.exceptionDetails?.text||'页面脚本异常'));
      cdp.on('Fetch.requestPaused',event=>{
        let allow=false;try{allow=new URL(event.request.url).origin===origin;}catch{}
        if(!allow)external.push(event.request.url.slice(0,300));
        void cdp.command(allow?'Fetch.continueRequest':'Fetch.failRequest',allow?{requestId:event.requestId}:{requestId:event.requestId,errorReason:'BlockedByClient'}).catch(()=>{});
      });
      await cdp.command('Page.enable');await cdp.command('Runtime.enable');
      await cdp.command('Fetch.enable',{patterns:[{urlPattern:'*'}]});
      const cases=[];
      for(const item of plan.browserCases) {
        signal?.throwIfAborted();exceptions=[];external=[];
        try{
          const navigation=await cdp.command('Page.navigate',{url:origin+item.path});
          check(!navigation.errorText,'页面导航失败：'+navigation.errorText);
          await waitValue(cdp,'location.href==='+JSON.stringify(new URL(item.path,origin).href)+'&&document.readyState==="complete"',signal,'页面加载');
          for(const step of item.steps) await browserStep(cdp,step,signal);
          check(!exceptions.length,'浏览器脚本错误：'+exceptions.join('; '));check(!external.length,'页面请求外部资源：'+external.join('; '));
          cases.push({name:item.name,passed:true,steps:item.steps.length});
        }catch(error){cases.push({name:item.name,passed:false,error:error.message});}
        onOutput?.({stream:'stdout',chunk:'浏览器 '+item.name+' '+(cases.at(-1).passed?'通过':'失败')+'\n'});
      }
      return cases;
    }finally{if(cdp){try{await cdp.command('Browser.close');}catch{}cdp.close();}await stopProcess(child);await rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:200});}
  });
}



