import { MODEL_CATALOG,catalogEntry,modelSuggestions } from './model-catalog.mjs';

const roles=[['BIZ','产品负责人'],['ARCH','技术负责人'],['QA','质量与审查'],['MOD','讨论主持'],['DEV','开发编码（执行阶段）']];
const discussionRoles=new Set(['BIZ','ARCH','QA']);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function request(url,body){
  const response=await fetch(url,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await response.json();if(!response.ok)throw new Error(data.error||`HTTP ${response.status}`);return data;
}

export function mountModelSettings(dialog,{review=null}={}){
  const $=selector=>dialog.querySelector(selector);
  dialog.innerHTML=`<header class="ms-heading"><div><h2>多 Agent 配置</h2><p>为需求讨论、任务编排和自动研发分配模型连接。</p></div><button type="button" class="ms-close" aria-label="关闭模型配置">×</button></header>
    <div class="ms-content">
      <section class="ms-section ms-default"><label>默认服务商（PM / 未指定角色）<select id="ms-default-provider"></select></label><div class="ms-hint">讨论自动迭代；未收敛最多 5 轮，必要时人工裁决。</div></section>
      <section class="ms-section ms-connection"><div class="ms-section-heading"><h3>服务商连接</h3><span id="ms-connection-state" class="ms-chip">未连接</span></div>
        <div class="ms-connection-grid"><label class="ms-wide">选择要配置的服务商<select id="ms-edit-provider"></select></label>
        <label class="ms-wide">API Base URL<input id="model-base-url" spellcheck="false" autocomplete="off"></label>
        <label>默认模型 ID<input id="model-name" list="ms-model-list" spellcheck="false" autocomplete="off"><datalist id="ms-model-list"></datalist></label>
        <label>API Key<input id="model-api-key" type="password" autocomplete="new-password" spellcheck="false" placeholder="留空沿用该连接的密钥"></label></div>
        <p class="ms-hint" id="ms-connection-hint"></p>
      </section>
      <section class="ms-section"><div class="ms-section-heading"><h3>Agent 模型分配</h3><span class="ms-hint">留空使用所选连接的默认模型</span></div>
      <div class="ms-role-head"><span>讨论角色</span><span>服务商</span><span>指定模型（可选）</span></div>
      <div class="ms-roles">${roles.map(([id,name])=>`<div class="ms-role"><label class="ms-role-name"><input type="checkbox" id="agent-enabled-${id}" checked ${!discussionRoles.has(id)?'disabled':''}> <span>${name}<small>${id==='MOD'?'固定启用':id==='DEV'?'仅执行阶段':id}</small></span></label><select id="agent-provider-${id}" aria-label="${name}服务商"></select><div class="ms-role-model"><input id="agent-model-${id}" list="ms-list-${id}" aria-label="${name}模型" placeholder="沿用默认模型" spellcheck="false" autocomplete="off"><datalist id="ms-list-${id}"></datalist></div></div>`).join('')}</div>
      <p class="ms-hint">产品负责人兼顾用户体验，技术负责人兼顾实现可行性；勾选控制需求讨论的三个专业席，执行阶段使用 DEV 编码、QA 审查。模型 ID 可手动输入，以账户实际支持的模型为准。</p></section>
      ${review?'<div id="model-review-output" class="model-review-output" hidden></div>':''}
    </div>
    <footer class="ms-footer"><p class="ms-save-note">模型与角色配置保存在本机，重启后恢复。界面填写的 API Key 保存在本机数据目录的独立密钥文件 model-secrets.json（不写入案例、运行证据或导出的 ZIP），也可用环境变量提供。</p><div id="model-status" class="ms-status" role="status" aria-live="polite">正在读取配置…</div><div class="ms-actions">${review?'<button type="button" class="ms-secondary" id="review-spec-model">审查当前规格</button>':''}<button type="button" class="ms-secondary" id="test-model-config">保存并测试所选连接</button><button type="button" class="ms-primary" id="save-model-config">保存配置</button></div></footer>`;
  let state=null,drafts=new Map(),edited=new Set(),editProvider='',busy=false;
  function say(message,kind=''){const el=$('#model-status');el.textContent=message;el.className='ms-status '+kind;}
  function toggleBusy(value){busy=value;for(const id of ['save-model-config','test-model-config','review-spec-model'])if($('#'+id))$('#'+id).disabled=value;for(const el of dialog.querySelectorAll('.ms-content input,.ms-content select'))if(!['agent-enabled-MOD','agent-enabled-DEV'].includes(el.id))el.disabled=value;}
  function optionList(withDefault=false){
    const ids=[...new Set([...Object.keys(MODEL_CATALOG),...drafts.keys()])];
    return (withDefault?'<option value="">使用默认服务商</option>':'')+ids.map(id=>`<option value="${esc(id)}">${esc(catalogEntry(id).label)}${drafts.get(id)?.configured?' · 已配置':''}</option>`).join('');
  }
  function captureEditor(){
    if(!editProvider)return;
    const old=drafts.get(editProvider),next={...old,provider:editProvider,baseUrl:$('#model-base-url').value.trim(),model:$('#model-name').value.trim(),apiKey:$('#model-api-key').value.trim()};
    if(next.baseUrl!==old.baseUrl||next.model!==old.model||next.apiKey!==old.apiKey){edited.add(editProvider);drafts.set(editProvider,next);}
  }
  function populateOptions(list,provider,model){list.innerHTML=modelSuggestions(provider,model).map(id=>`<option value="${esc(id)}"></option>`).join('');}
  function showEditor(provider){
    editProvider=provider;const p=drafts.get(provider),entry=catalogEntry(provider);
    $('#ms-edit-provider').value=provider;$('#model-base-url').value=p.baseUrl;$('#model-base-url').placeholder=entry.urlHint||entry.baseUrl||'https://your-api.example/v1';
    $('#model-name').value=p.model;$('#model-api-key').value=p.apiKey||'';
    populateOptions($('#ms-model-list'),provider,p.model);
    const chip=$('#ms-connection-state');chip.textContent=p.configured?'已配置密钥':'待配置';chip.classList.toggle('ready',Boolean(p.configured));
    $('#ms-connection-hint').textContent=(p.keyHint?`当前密钥：${p.keyHint}；更改接口地址需重新填写密钥。`:'填写此服务商自己的 API Key。')+(entry.env?.length?` 环境变量：${entry.env[0]}。`:'')+(entry.urlHint&&provider==='qwen'?' 请从百炼控制台复制工作空间对应的 URL。':'');
  }
  function refreshRoleModels(){for(const [id] of roles){const provider=$(`#agent-provider-${id}`).value||$('#ms-default-provider').value;const input=$(`#agent-model-${id}`),p=drafts.get(provider);populateOptions($(`#ms-list-${id}`),provider,p?.model||'');input.placeholder=p?.model?`默认：${p.model}`:'填写模型 ID';}}
  function fill(status,preferred){
    state=status;drafts=new Map(Object.entries(MODEL_CATALOG).map(([id,entry])=>[id,{provider:id,baseUrl:entry.baseUrl,model:entry.models[0]||'',apiKey:'',configured:false}]));
    for(const p of status.profiles||[status])drafts.set(p.provider,{...p,apiKey:''});
    edited=new Set();const defaultId=status.provider||'deepseek';
    $('#ms-default-provider').innerHTML=optionList();$('#ms-edit-provider').innerHTML=optionList();$('#ms-default-provider').value=defaultId;
    for(const [id] of roles){const r=status.agentConfig?.agents?.[id]||{};$(`#agent-enabled-${id}`).checked=!discussionRoles.has(id)||r.enabled!==false;const provider=$(`#agent-provider-${id}`);provider.innerHTML=optionList(true);provider.value=r.provider||'';$(`#agent-model-${id}`).value=r.model||'';}
    showEditor(drafts.has(preferred)?preferred:defaultId);refreshRoleModels();
    say(status.persistenceError|| (status.savedAt?`已保存 · ${new Date(status.savedAt).toLocaleString()}`:'尚未保存配置'),status.savedAt?'ok':'');
  }
  function readAgentConfig(){return {agents:Object.fromEntries(roles.map(([id])=>[id,{enabled:!discussionRoles.has(id)||$(`#agent-enabled-${id}`).checked,provider:$(`#agent-provider-${id}`).value,model:$(`#agent-model-${id}`).value.trim()}]))};}
  async function save(test=false){
    if(busy||!state)return;
    captureEditor();const selected=editProvider,agentConfig=readAgentConfig();
    if(Object.entries(agentConfig.agents).filter(([id,value])=>discussionRoles.has(id)&&value.enabled).length<2){say('至少启用 2 个专家 Agent','error');return;}
    toggleBusy(true);say('正在保存配置…');
    try{
      const edits=[...edited].map(id=>{const {provider,baseUrl,model,apiKey}=drafts.get(id);return {provider,baseUrl,model,...(apiKey?{apiKey}:{})};});
      const result=await request('/api/model/config',{defaultProvider:$('#ms-default-provider').value,profiles:edits,agentConfig});
      fill(result,selected);say(result.persisted?'配置已保存，重启后自动恢复（密钥除外）。':'配置已更新，但当前服务未启用持久保存。',result.persisted?'ok':'error');
      if(test){say('配置已保存，正在测试所选连接…');try{const tested=await request('/api/model/test',{provider:selected});fill(tested.status,selected);say('配置已保存，所选连接测试成功。','ok');}catch(error){say('配置已保存，但连接测试失败：'+error.message,'error');}}
    }catch(error){say('保存失败：'+error.message,'error');}finally{toggleBusy(false);}
  }
  $('#ms-edit-provider').addEventListener('change',event=>{captureEditor();showEditor(event.target.value);refreshRoleModels();});
  $('#ms-default-provider').addEventListener('change',()=>{captureEditor();refreshRoleModels();});
  for(const [id] of roles)$(`#agent-provider-${id}`).addEventListener('change',refreshRoleModels);
  $('#save-model-config').addEventListener('click',()=>save(false));$('#test-model-config').addEventListener('click',()=>save(true));
  if(review)$('#review-spec-model').addEventListener('click',review);
  $('.ms-close').addEventListener('click',()=>{if(!busy)dialog.close();});dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  dialog.addEventListener('close',()=>{drafts.clear();edited.clear();editProvider='';state=null;$('#model-api-key').value='';});
  return {async open(){if(dialog.open)return;dialog.showModal();toggleBusy(true);say('正在读取配置…');try{fill(await request('/api/model/status'));}catch(error){state=null;say('无法读取配置：'+error.message,'error');}finally{toggleBusy(false);if(!state){$('#save-model-config').disabled=true;$('#test-model-config').disabled=true;}}}};
}
