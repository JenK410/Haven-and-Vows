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
  panel.innerHTML='<section class="wb-gate"><div class="wb-emblem">H &amp; V</div><p class="wb-kicker">PRIVATE WEDDING COLLECTION</p><h1>Arturo &amp; Jennifer</h1><p>Enter the wedding book password for full planning access, or the guest password for a celebration overview.</p><form><label>Wedding book password<input name="password" type="password" autocomplete="current-password" required></label><p role="alert">'+esc(message)+'</p><button>Open the book</button></form><button type="button" data-close>Return to Haven &amp; Vows</button></section>';
  panel.querySelector('[data-close]').onclick=close;
  panel.querySelector('form').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget);panel.querySelector('button').disabled=true;const run=++active;
   try{const response=await fetch('/api/wedding-book/unlock',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:f.get('password')}),cache:'no-store'});
    const data=await response.json();if(!response.ok)throw Error(data.error||'Unable to open the book.');if(run!==active)return;
    token=data.token;if(data.role==='guest'){await overview(run);return}await mount(run);
   }catch(err){if(run===active){token='';gate(err.message)}}
  };
 }
 async function overview(run){
  const data=await (await request('/api/wedding-book/overview')).json();if(run!==active)return;
  panel.innerHTML='<section class="wb-gate"><div class="wb-emblem">H &amp; V</div><p class="wb-kicker">GUEST OVERVIEW</p><h1>Arturo &amp; Jennifer</h1><p>A look at the celebration plan.</p><div>'+data.chapters.map(c=>'<article><h2>'+esc(c.name)+'</h2><p>'+esc(c.description)+'</p></article>').join('')+'</div><button type="button" data-close>Return to Haven &amp; Vows</button></section>';
  panel.querySelector('[data-close]').onclick=close;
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
