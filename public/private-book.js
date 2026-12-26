(() => {
 const logo=document.querySelector('.header-inner .brand');if(!logo)return;
 const path='/Arturo&Jennifer',header=document.querySelector('.site-header');
 const panel=document.createElement('main');panel.id='integrated-wedding-book';panel.hidden=true;header.after(panel);
 const siblings=[...header.parentElement.children].filter(el=>el!==header&&el!==panel&&!['SCRIPT','STYLE','LINK'].includes(el.tagName));
 const atBook=()=>{try{return decodeURIComponent(location.pathname).replace(/\/$/,'')===path}catch{return false}};
 let token='',unmount=null,style=null,observer=null,active=0;const blobs=new Map();
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 async function request(url,options={}){
  const r=await fetch(url,{...options,headers:{...options.headers,Authorization:'Bearer '+token},cache:'no-store'});
  if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||'Unable to open the book.');
  return r;
 }
 window.havenBookFetch=request;
 function cleanup(){active++;observer?.disconnect();observer=null;unmount?.();unmount=null;style?.remove();style=null;blobs.forEach(URL.revokeObjectURL);blobs.clear();token=''}
 function close(){if(atBook())history.pushState({},'','/');show(false)}
 function show(open){
  panel.hidden=!open;document.body.classList.toggle('haven-book-open',open);
  siblings.forEach(el=>{if(open){el.dataset.wbDisplay=el.style.display;el.style.display='none'}else if('wbDisplay'in el){el.style.display=el.dataset.wbDisplay;delete el.dataset.wbDisplay}});
  logo.setAttribute('aria-expanded',String(open));
  if(open){window.scrollTo(0,0);gate()}else{cleanup();panel.replaceChildren();logo.focus()}
 }
 function gate(message=''){
  panel.innerHTML='<section class="wb-gate"><div class="wb-emblem">H &amp; V</div><p class="wb-kicker">PRIVATE WEDDING COLLECTION</p><h1>Arturo &amp; Jennifer</h1><p>Unlock the private wedding book with your authorized Haven &amp; Vows administrator account.</p><form><label>Email<input name="email" type="email" autocomplete="username" required></label><label>Password<input name="password" type="password" autocomplete="current-password" required></label><p role="alert">'+esc(message)+'</p><button>Unlock the book</button></form><button type="button" data-close>Return to Haven &amp; Vows</button></section>';
  panel.querySelector('[data-close]').onclick=close;
  panel.querySelector('form').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget);panel.querySelector('button').disabled=true;const run=++active;
   try{const cfg=window.HAVEN_PORTAL_CONFIG;if(!cfg||!window.supabase)throw Error('Account access is unavailable.');
    const client=window.supabase.createClient(cfg.supabaseUrl,cfg.publishableKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    const {data,error}=await client.auth.signInWithPassword({email:f.get('email'),password:f.get('password')});
    if(error)throw Error('Check your email and password.');if(run!==active)return;
    token=data.session.access_token;await mount(run);
   }catch(err){if(run===active){token='';gate(err.message)}}
  };
 }
 async function mount(run){
  const [css,mod]=await Promise.all([request('/api/wedding-book/planner-css'),request('/api/wedding-book/planner-module')]);
  const [stylesheet,code]=await Promise.all([css.text(),mod.text()]);if(run!==active)return;
  style=document.createElement('style');style.textContent=stylesheet;document.head.append(style);
  const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
  let module;try{module=await import(url)}finally{URL.revokeObjectURL(url)}
  if(run!==active)return;
  panel.innerHTML='<div class="haven-book-toolbar"><span>Haven &amp; Vows · Private wedding book</span><button type="button">Close book ×</button></div><div id="haven-book-root"></div>';
  panel.querySelector('button').onclick=close;
  async function hydrate(){
   for(const img of panel.querySelectorAll('img[src^="/api/wedding-book/image-"]')){
    const src=img.getAttribute('src');if(img.dataset.bookLoading)continue;img.dataset.bookLoading='true';
    try{if(!blobs.has(src))blobs.set(src,request(src).then(r=>r.blob()).then(b=>URL.createObjectURL(b)));const objectUrl=await blobs.get(src);if(img.isConnected)img.src=objectUrl;else if(run!==active)URL.revokeObjectURL(objectUrl)}
    catch{blobs.delete(src);delete img.dataset.bookLoading}
   }
  }
  observer=new MutationObserver(()=>void hydrate());observer.observe(panel,{childList:true,subtree:true,attributes:true,attributeFilter:['src']});
  unmount=module.mount(panel.querySelector('#haven-book-root'));void hydrate();
 }
 logo.setAttribute('aria-controls',panel.id);
 logo.addEventListener('click',e=>{if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();if(!atBook())history.pushState({},'',path);if(panel.hidden)show(true)});
 window.addEventListener('popstate',()=>show(atBook()));
 if(atBook())show(true);
})();
