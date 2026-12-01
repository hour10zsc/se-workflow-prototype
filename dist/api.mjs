export async function requestJson(url, options = {}) {
  if (location.protocol === 'file:') throw new Error('当前是离线页面。请双击“启动本机服务.cmd”，再在本机网址使用模型和代码验证。');
  try {
    const response = await fetch(url, { ...options, signal: options.signal || AbortSignal.timeout(url === '/api/plans/generate' ? 130000 : 70000) });
    const type = response.headers?.get('content-type') || '';
    const text = await response.text();
    let data;
    try { data = text ? JSON.parse(text) : {}; } catch { throw new Error('当前网址没有可用的序流 API。请通过“启动本机服务.cmd”打开工作台。'); }
    if (type && !type.includes('application/json')) throw new Error('服务响应类型不正确，请确认打开的是序流本机服务');
    if (!response.ok) throw new Error(data.error || `请求失败 HTTP ${response.status}`);
    return data;
  } catch (error) {
    if (error.name === 'TimeoutError') throw new Error('请求超时，请检查服务或模型连接后重试');
    if (error.name === 'TypeError') throw new Error('本机服务连接中断，请重新启动服务后重试');
    throw error;
  }
}
