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
  panel.innerHTML='<div class="haven-book-toolbar"><span>Haven &amp; Vows · Guest wedding book</span><button type="button" data-close>Close book ×</button></div><section class="wb-guest"><p class="wb-kicker">THE WEDDING BOOK · JANUARY 1, 2031</p><h1>Arturo &amp; Jennifer</h1><p class="wb-guest-intro">Follow the celebration from guest arrival through the morning-after breakfast.</p><div class="wb-mobile-navigation"><label for="wb-mobile-chapter">Explore the wedding book</label><select id="wb-mobile-chapter"><option value="-1">Book overview</option></select></div><div class="wb-guest-layout"><aside class="wb-book-sidebar"><button type="button" data-overview>Book overview</button><p class="wb-kicker">CHAPTERS</p><nav aria-label="Book chapters"></nav></aside><article class="wb-guest-chapter"></article></div></section>';
  panel.querySelector('[data-close]').onclick=close;
  const nav=panel.querySelector('nav'),page=panel.querySelector('.wb-guest-chapter'),select=panel.querySelector('#wb-mobile-chapter');
  select.onchange=()=>{const i=Number(select.value);if(i<0)cover();else chapter(i);page.scrollIntoView({behavior:'smooth',block:'start'})};
  function cover(){
   select.value="-1";
   nav.querySelectorAll('button').forEach(b=>b.setAttribute('aria-current','false'));
   panel.querySelector('[data-overview]').setAttribute('aria-current','page');
   page.innerHTML='<p class="wb-kicker">THE WEDDING BOOK</p><h2>Inside the celebration</h2><div class="wb-chapter-cards"></div>';
   const cards=page.querySelector('.wb-chapter-cards');
   data.chapters.forEach((c,i)=>{
    const card=document.createElement('button');card.type='button';card.className='wb-chapter-card';
    card.innerHTML='<span class="wb-card-image"></span><span class="wb-card-copy"><small>CHAPTER '+String(i+1).padStart(2,'0')+'</small><strong>'+esc(c.name)+'</strong><span>'+esc(c.description)+'</span></span>';
    card.onclick=()=>{chapter(i);page.scrollIntoView({behavior:'smooth',block:'start'})};cards.append(card);
    const v=c.visuals[0];if(v){const src='/api/wedding-book/'+v.image;
     if(!blobs.has(src))blobs.set(src,request(src).then(r=>r.blob()).then(b=>URL.createObjectURL(b)));
     blobs.get(src).then(url=>{if(!card.isConnected)return;const img=document.createElement('img');img.src=url;img.alt='';card.querySelector('.wb-card-image').append(img)}).catch(()=>blobs.delete(src));
    }
   });
  }
  function chapter(i){
   select.value=String(i);
   const c=data.chapters[i];if(!c)return;
   panel.querySelector('[data-overview]').setAttribute('aria-current','false');
   nav.querySelectorAll('button').forEach((b,j)=>{b.setAttribute('aria-current',j===i?'page':'false')});
   page.innerHTML='<p class="wb-kicker">CHAPTER '+String(i+1).padStart(2,'0')+'</p><h2>'+esc(c.title)+'</h2><p>'+esc(c.description)+'</p><div class="wb-guest-gallery">'+c.visuals.map(v=>'<figure><img loading="lazy" alt="'+esc(v.title||'Wedding illustration')+'">'+(v.title||v.caption?'<figcaption><strong>'+esc(v.title)+'</strong><br>'+esc(v.caption)+'</figcaption>':'')+'</figure>').join('')+'</div><div class="wb-guest-controls"><button data-prev '+(i===0?'disabled':'')+'>Previous</button><button data-next '+(i===data.chapters.length-1?'disabled':'')+'>Next chapter</button></div>';
   const gallery=page.querySelector('.wb-guest-gallery');
   gallery.insertAdjacentHTML('beforebegin',(c.sections||[]).map(s=>'<section class="wb-guest-section"><h3>'+esc(s.heading)+'</h3><ul>'+s.items.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ul></section>').join(''));
   page.querySelectorAll('img').forEach((img,j)=>{
    const src='/api/wedding-book/'+c.visuals[j].image;
    if(!blobs.has(src))blobs.set(src,request(src).then(r=>r.blob()).then(b=>URL.createObjectURL(b)));
    blobs.get(src).then(url=>{if(img.isConnected)img.src=url}).catch(()=>{img.alt='Image temporarily unavailable';blobs.delete(src)});
   });
   page.querySelectorAll('.wb-guest-gallery figure').forEach(figure=>{
    figure.tabIndex=0;figure.setAttribute('role','button');figure.setAttribute('aria-label','Enlarge '+figure.querySelector('img').alt);
    const enlarge=()=>{const img=figure.querySelector('img');if(!img.src.startsWith('blob:'))return;
     const dialog=document.createElement('dialog');dialog.className='wb-image-dialog';
     dialog.innerHTML='<button type="button" aria-label="Close image">Close ×</button><img src="'+esc(img.src)+'" alt="'+esc(img.alt)+'">';
     panel.append(dialog);dialog.querySelector('button').onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();dialog.showModal();
    };
    figure.onclick=enlarge;figure.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();enlarge()}};
   });
   const go=n=>{chapter(n);page.scrollIntoView({behavior:'smooth',block:'start'})};
   page.querySelector('[data-prev]').onclick=()=>go(i-1);
   page.querySelector('[data-next]').onclick=()=>go(i+1);
  }
  data.chapters.forEach((c,i)=>{const option=document.createElement('option');option.value=String(i);option.textContent=String(i+1).padStart(2,'0')+' · '+c.name;select.append(option);const b=document.createElement('button');b.type='button';b.textContent=String(i+1).padStart(2,'0')+' · '+c.name;b.onclick=()=>{chapter(i);page.scrollIntoView({behavior:'smooth',block:'start'})};nav.append(b)});
  panel.querySelector('[data-overview]').onclick=()=>{cover();page.scrollIntoView({behavior:'smooth',block:'start'})};
  cover();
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
