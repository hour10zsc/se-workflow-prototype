// Deliberately small DOM harness: real selectors, containment and event bubbling.
// It verifies application wiring; it does not claim browser layout coverage.
const voidTags=new Set(['input','img','br','hr','meta','link','area','source','wbr']);
const decode=s=>String(s).replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
export function createDom(html){
 const document={activeElement:null,downloads:0};
 class Element{
  constructor(tag='div',attrs={}){
   this.tagName=tag.toUpperCase();this.attrs=attrs;this.children=[];this.parentElement=null;this._text='';this._html='';this.listeners={};this.style={};this.hidden='hidden'in attrs;this.disabled='disabled'in attrs;this.open=false;this.checked='checked'in attrs;this.clientWidth=1100;this.isConnected=true;
   this.dataset=new Proxy({}, {set:(target,key,value)=>{target[key]=String(value);this.attrs['data-'+key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())]=String(value);return true;}});
   for(const [k,v]of Object.entries(attrs))if(k.startsWith('data-'))this.dataset[k.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=v;
   this.classList={contains:c=>this.classes().includes(c),add:(...cs)=>this.attrs.class=[...new Set([...this.classes(),...cs])].join(' '),remove:c=>this.attrs.class=this.classes().filter(x=>x!==c).join(' '),toggle:(c,force)=>{const add=force??!this.classes().includes(c);if(add)this.classList.add(c);else this.classList.remove(c);return add;}};
  }
  classes(){return(this.attrs.class||'').split(/\s+/).filter(Boolean);}
  get id(){return this.attrs.id||'';}set id(v){this.attrs.id=v;}
  get textContent(){return this._text+this.children.map(c=>c.textContent).join('');}set textContent(v){this._text=String(v);this.children=[];}
  get innerHTML(){return this._html;}set innerHTML(v){this._html=String(v);this.children=[];this._text='';parse(this._html,this);}
  get value(){if(this._value!==undefined)return this._value;if(this.tagName==='SELECT'){const opts=this.querySelectorAll('option');const o=opts.find(x=>'selected'in x.attrs)||opts[0];return o?(o.attrs.value??o.textContent):'';}return this.attrs.value??(this.tagName==='TEXTAREA'?this.textContent:'');}set value(v){this._value=String(v);}
  get options(){return this.querySelectorAll('option');}
  matches(selector){return selector.split(',').some(s=>match(this,s.trim()));}
  closest(selector){let p=this;while(p){if(p.matches?.(selector))return p;p=p.parentElement;}return null;}
  querySelectorAll(selector){
   const result=[];const visit=p=>{for(const c of p.children){if(c.matches(selector))result.push(c);visit(c);}};visit(this);return result;
  }
  querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
  setAttribute(k,v){this.attrs[k]=String(v);if(k==='class')return;if(k==='disabled')this.disabled=true;}
  getAttribute(k){return this.attrs[k]??null;}
  removeAttribute(k){delete this.attrs[k];if(k==='disabled')this.disabled=false;}
  addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}
  removeEventListener(){}
  dispatchEvent(event){event.target??=this;event.preventDefault??=()=>{};let p=this;while(p){event.currentTarget=p;for(const f of p.listeners[event.type]||[])f(event);p=p.parentElement;}for(const f of document.listeners[event.type]||[])f(event);return true;}
  click(){if(this.disabled)return;if(this.tagName==='A'){document.downloads++;return;}this.onclick?.({target:this,preventDefault(){}});this.dispatchEvent({type:'click',target:this});}
  focus(){document.activeElement=this;}
  scrollIntoView(){}
  setSelectionRange(){}
  showModal(){this.open=true;}
  close(){this.open=false;}
  getBoundingClientRect(){return {width:this.clientWidth,height:600,x:0,y:0};}
 }
 function match(el,selector){
  const parts=selector.split(/\s+/);if(parts.length>1){const last=parts.pop();if(!match(el,last))return false;let p=el.parentElement;while(p){if(match(p,parts.join(' ')))return true;p=p.parentElement;}return false;}
  if(selector.includes(':checked')&&!el.checked)return false;
  const tag=selector.match(/^[a-z][\w-]*/i)?.[0];if(tag&&el.tagName!==tag.toUpperCase())return false;
  const id=selector.match(/#([\w-]+)/)?.[1];if(id&&el.id!==id)return false;
  for(const c of selector.matchAll(/\.([\w-]+)/g))if(!el.classes().includes(c[1]))return false;
  for(const a of selector.matchAll(/\[([\w-]+)(?:=["']?([^"'\]]+)["']?)?\]/g)){if(!(a[1]in el.attrs))return false;if(a[2]!==undefined&&el.attrs[a[1]]!==a[2])return false;}
  return Boolean(tag||id||selector.includes('.')||selector.includes('[')||selector==='*');
 }
 function parse(text,parent){
  const stack=[parent];let cursor=0;
  const re=/<\/?([a-z][\w-]*)([^<>]*?)>/gi;let m;
  while((m=re.exec(text))){
   const before=text.slice(cursor,m.index);if(before)stack.at(-1)._text+=decode(before);
   cursor=re.lastIndex;const tag=m[1].toLowerCase();
   if(m[0].startsWith('</')){let i=stack.length-1;while(i>0&&stack[i].tagName!==tag.toUpperCase())i--;if(i>0)stack.length=i;continue;}
   const attrs={};for(const a of m[2].matchAll(/([:\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g))attrs[a[1]]=decode(a[2]??a[3]??a[4]??'');
   const el=new Element(tag,attrs);el.parentElement=stack.at(-1);el.parentElement.children.push(el);if(!voidTags.has(tag)&&!m[0].endsWith('/>'))stack.push(el);
  }
  if(cursor<text.length)stack.at(-1)._text+=decode(text.slice(cursor));
 }
 const root=new Element('document');parse(html.replace(/<script[\s\S]*?<\/script>/gi,'').replace(/<style[\s\S]*?<\/style>/gi,''),root);
 document.querySelector=s=>root.querySelector(s);document.querySelectorAll=s=>root.querySelectorAll(s);document.createElement=tag=>new Element(tag);document.body=document.querySelector('body');document.listeners={};
 document.addEventListener=(type,fn)=>(document.listeners[type]??=[]).push(fn);
 const storage=new Map();
 const location={protocol:'file:',hostname:'',hash:''};
 const window={addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}})};
 const sandbox={document,window,location,history:{replaceState(_a,_b,url){location.hash=url;}},navigator:{clipboard:{writeText:async()=>{}}},localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},console,structuredClone,URL,Blob,Date,AbortController,AbortSignal,setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){},fetch:async()=>{throw Error('External API is not used by UI wiring tests');},EventSource:class{addEventListener(){}close(){}}};
 return {document,sandbox,storage};
}
