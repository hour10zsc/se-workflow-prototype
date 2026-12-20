export function deliveryGuide(files,taskTests=[]){
 const doc=files.find(f=>f.path==='README.md');
 if(!doc)return false;
 const block=[
 '## 启动与访问','',
 '在解压后的产品根目录使用 Node.js 24，根目录 package.json 包含 start 和 test 脚本，无需安装第三方依赖。运行 npm start 或 node server.mjs。实际监听入口是根目录 server.mjs，业务模块不负责监听。',
 '手工启动默认访问 http://127.0.0.1:3000/ 。端口优先级为 PORT 优先于 SEQUENCE_PORT，均未设置时使用 3000。自动验收不设置 PORT，显式传入 SEQUENCE_PORT=0，由系统分配空闲端口。以终端打印的 Open 地址为准。按 Ctrl+C 停止。',
 'Windows PowerShell 指定端口并启动：','```powershell',"$env:PORT='3001'; node server.mjs",'```',
 '此时访问 http://127.0.0.1:3001/ 。端口占用时启动器输出中文错误和端口号并以非零状态退出。','',
 '## 测试','',
 '开发回归：node --test tests/developer.test.mjs 。独立审查：node --test tests/review.test.mjs 。',
 '任务测试由 tests/developer.test.mjs 汇总，具体文件如下：',
 ...taskTests.map(t=>'- node --test '+t.path),
 ...(files.some(f=>f.path==='src/calc.mjs')&&taskTests.some(t=>t.content.includes('calc.mjs'))?['设计中的 calc.test.js 对应以下实际计算模块测试，无需额外创建同名文件：'+taskTests.filter(t=>t.content.includes('calc.mjs')).map(t=>t.path).join('、')]:[]),
 ''].join('\n');
 const marker='<!-- sequence-runtime -->';
 const old=doc.content;
 const clean=old.replace(/<!-- sequence-runtime -->[\s\S]*?<!-- end-sequence-runtime -->\s*/g,'');
 const body=clean.replace(/^##[ \t]+(?:启动与访问|测试)[ \t]*\r?\n[\s\S]*?(?=^#{1,2}[ \t]|(?![\s\S]))/gm,'');
 const at=body.search(/^## /m);
 const intro=at<0?body:body.slice(0,at),rest=at<0?'':body.slice(at);
 doc.content=intro.trimEnd()+'\n\n'+marker+'\n'+block+'\n<!-- end-sequence-runtime -->\n\n'+rest.trimStart();
 return old!==doc.content;
}


