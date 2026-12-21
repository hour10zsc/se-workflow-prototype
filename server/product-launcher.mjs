// Copied into the generated product as a platform-owned launcher.
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile } from 'node:fs/promises';
import { createApp } from './src/index.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const publicRoot = path.join(root, 'public');
const dataDir = process.env.SEQUENCE_PRODUCT_DATA_DIR || path.join(root, '.sequence-data');
await mkdir(dataDir, { recursive: true });
const app = await createApp({ dataDir });
if (typeof app?.handle !== 'function') throw new Error('createApp() must return { handle(request) }');
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const send = (res, status, headers, body) => {
  const object = body != null && typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, { 'Content-Type': object ? 'application/json' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(object ? JSON.stringify(body) : body ?? '');
};
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    const relative = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const local = path.resolve(publicRoot, relative);
    if (req.method === 'GET' && local.startsWith(publicRoot + path.sep) && mime[path.extname(local)]) {
      try { return send(res, 200, { 'Content-Type': mime[path.extname(local)] }, await readFile(local)); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (Buffer.byteLength(raw) > 128 * 1024) return send(res, 413, {}, { error: 'request too large' }); }
    let body = raw;
    if (raw && String(req.headers['content-type']).includes('application/json')) {
      try { body = JSON.parse(raw); } catch { return send(res, 400, {}, { ok:false, error:{code:'INVALID_INPUT',message:'invalid JSON'} }); }
    }
    const result = await app.handle({ method: req.method, path: url.pathname + url.search, headers: req.headers, body });
    if (!Number.isInteger(result?.status) || result.status < 100 || result.status > 599) throw new Error('Invalid handler result');
    send(res, result.status, result.headers || {}, result.body);
  } catch { if (!res.headersSent) send(res, 500, {}, { error: 'application error' }); else res.end(); }
});
const rawPort=process.env.PORT ?? process.env.SEQUENCE_PORT;
const parsedPort=Number(rawPort);
const listenPort=rawPort?.trim()&&Number.isInteger(parsedPort)&&parsedPort>=0&&parsedPort<=65535?parsedPort:3000;
server.once('error',err=>{console.error(err.code==='EADDRINUSE'?'端口 '+listenPort+' 已被占用，请更换 PORT':'服务启动失败：'+err.message);process.exit(1);});
server.listen(listenPort, '127.0.0.1', () => {
  console.log('SEQUENCE_READY:' + (process.env.SEQUENCE_READY_TOKEN || 'manual') + ':' + server.address().port);
  console.log('Open http://127.0.0.1:' + server.address().port + '/');
});
const stop = () => server.close(async () => { await app.close?.(); });
process.once('SIGINT', stop);
process.once('SIGTERM', stop);



