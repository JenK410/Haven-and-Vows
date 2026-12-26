import {guestChapters} from '../../../src/guest-book.js';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const json=(value,status=200)=>Response.json(value,{status,headers});
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const enc=new TextEncoder();
const b64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const un64=s=>decode(s.replaceAll('-','+').replaceAll('_','/'));
async function signingKey(env){
 if(!env.WEDDING_BOOK_KEY)throw Error('Book access is not configured');
 return crypto.subtle.importKey('raw',decode(env.WEDDING_BOOK_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
async function issue(env,role){
 const payload=b64(enc.encode(JSON.stringify({role,exp:Math.floor(Date.now()/1000)+3600})));
 const sig=await crypto.subtle.sign('HMAC',await signingKey(env),enc.encode(payload));
 return payload+'.'+b64(sig);
}
async function roleFor(request,env){
 try{
  const token=request.headers.get('Authorization')?.match(/^Bearer ([\w-]+)\.([\w-]+)$/);
  if(!token||!await crypto.subtle.verify('HMAC',await signingKey(env),un64(token[2]),enc.encode(token[1])))return null;
  const {role,exp}=JSON.parse(new TextDecoder().decode(un64(token[1])));
  return exp> Date.now()/1000&&['full','guest'].includes(role)?role:null;
 }catch{return null}
}
async function equalPassword(a,b){
 if(typeof a!=='string'||typeof b!=='string'||!b||a.length>128)return false;
 const [x,y]=await Promise.all([a,b].map(v=>crypto.subtle.digest('SHA-256',enc.encode(v))));
 const u=new Uint8Array(x),v=new Uint8Array(y);let diff=0;
 for(let i=0;i<u.length;i++)diff|=u[i]^v[i];
 return diff===0;
}
async function unseal(env,name){
 if(!env.WEDDING_BOOK_KEY||!env.ASSETS)throw Error('Book storage is not configured');
 const response=await env.ASSETS.fetch(new Request('https://assets.local/book-sealed/'+name+'.bin'));
 if(!response.ok)throw Error('Book asset unavailable');
 const bytes=new Uint8Array(await response.arrayBuffer());
 const key=await crypto.subtle.importKey('raw',decode(env.WEDDING_BOOK_KEY),'AES-GCM',false,['decrypt']);
 const ciphertext=new Uint8Array(bytes.length-12);
 ciphertext.set(bytes.slice(28));ciphertext.set(bytes.slice(12,28),bytes.length-28);
 return crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12)},key,ciphertext);
}
async function store(env,path,options={}){
 if(!env.SUPABASE_SECRET_KEY)throw Error('Book storage is not configured');
 return fetch(env.SUPABASE_URL.replace(/\/$/,'')+'/rest/v1/private_wedding_book_records'+path,{...options,headers:{apikey:env.SUPABASE_SECRET_KEY,Authorization:'Bearer '+env.SUPABASE_SECRET_KEY,'Content-Type':'application/json',Prefer:'return=representation',...options.headers}});
}
export async function onRequest({request,env,params}){
 try{
  const name=params.item;
  if(name==='unlock'){
   if(request.method!=='POST')return json({error:'Method not allowed.'},405);
   if(request.headers.get('Origin')!==new URL(request.url).origin)return json({error:'Invalid origin.'},403);
   const {password}=await request.json();
   const role=await equalPassword(password,'Guest')?'guest':await equalPassword(password,env.WEDDING_BOOK_PASSWORD)?'full':null;
   if(!role)return json({error:'Incorrect password.'},403);
   return json({token:await issue(env,role),role});
  }
  const role=await roleFor(request,env);
  if(!role)return json({error:'Enter your wedding book password.'},403);
  if(role==='guest'){
   if(request.method!=='GET')return json({error:'Full book access required.'},403);
   const seed=JSON.parse(new TextDecoder().decode(await unseal(env,'contents')));
   if(name==='overview'){
    const publicSections={
     'Vision':['The foundation'],
     'Estate':['Property relationships','Weather-ready pavilion','Hosted Estate Day amenities'],
     'Overnight Accommodations':['January 2 · The Morning After'],
     'Timeline':['Morning & afternoon','Ceremony to midnight','Welcome & gentle day guide'],
     'Breakfast':['Glass pavilion · Healthy, high-protein luxury','French toast & waffle toppings','Aries Alchemy cold brew bar','Fresh juice bar','Arrival + breakfast window'],
     'Lunch':['Estate Day lunch · Casual, no formal seating','Toppings','Drinks','Estate Day lunch service'],
     'Snacks':['Three stations'],
     'Ceremony':['Everyone comes together','Entrances, vows & the kiss','Exact seating geometry','Weather backup · same couch ceremony'],
     'Intermission':['Approximately one hour'],
     'Reception':['The reveal & rhythm','Layout','Decor','Frosted bouquet lockbox','Music anchors','Guest thank-you gifts · separate from Memory Suite'],
     'Dinner':['Proteins','Sides & bread'],
     'Cake':['Modern romantic storytelling','Seamless tier separation'],
     'Drinks':['Completely alcohol-free','Signature reception drinks · zero proof'],
     'Children':['Approximately ages 0–12','Open-air pavilion boundaries'],
     'Teens':['Approximately ages 13–17'],
     'Invitations':['Arrival stationery']
    };
    // Keep internal instructions and personal family details out of guest-facing content.
    const privateText=/Jennifer|Grandma|groom|private|confessional|booking|booked|vendor|budget|cost|payment|password|key|safety decisions/i;
    const order=['Invitations','Breakfast','Estate','Children','Teens','Lunch','Snacks','Drinks','Wedding Attire','Ceremony','Intermission','Reception','Dinner','Cake','Overnight Accommodations','Morning After'];
    const images={
     'Invitations':[34,28,41], 'Breakfast':[13], 'Estate':[5,3,6,7,33,38,0],
     'Children':[22,23], 'Teens':[24], 'Lunch':[14], 'Snacks':[15],
     'Drinks':[20,37], 'Ceremony':[8,9],
     'Intermission':[16], 'Reception':[4,32,29,39,40],
     'Dinner':[17], 'Cake':[12,18], 'Overnight Accommodations':[21,30,36], 'Morning After':[35]
    };
    const extraVisuals={
     'Invitations':[42],'Breakfast':[43],'Dinner':[44],'Ceremony':[45],
     'Reception':[46],'Lunch':[47],'Drinks':[48],
     'Children':[50],'Teens':[51],'Overnight Accommodations':[52],'Morning After':[53]
    };
    const chapters=guestChapters.map(([name,title,description])=>{
     const source=seed.chapters.find(c=>c.name===name);
     const sections=(source?.details||[]).filter(s=>publicSections[name]?.includes(s.heading)).map(s=>({heading:s.heading,items:s.items.filter(item=>typeof item==='string'&&!privateText.test(item))})).filter(s=>s.items.length);
     if(name==='Dinner'){
      const proteins=sections.find(s=>s.heading==='Proteins');
      if(proteins&&!proteins.items.some(t=>/lamb chops/i.test(t)))proteins.items.splice(1,0,'Rosemary-garlic lamb chops.');
     }
     return {name,title,description,sections,visuals:[...(images[name]||[]),...(extraVisuals[name]||[])].flatMap(n=>{
      const v=seed.visuals.find(v=>v.image==='image-'+n);return v?[{title:v.image==='image-41'?'':v.title,caption:v.image==='image-41'?'':v.caption,image:v.image}]:[];
     })};
    });
    const attire=['image-25','image-1','image-54','image-2'].flatMap(id=>{
     const v=seed.visuals.find(v=>v.image===id);return v?[{title:v.title,caption:v.caption,image:v.image}]:[];
    });
    chapters.push({name:'Wedding Attire',title:'Ceremony & reception looks',description:'Explore the illustrated wedding portraits and coordinated ceremony and reception outfits.',sections:[],visuals:attire});
    const arrival=chapters.find(c=>c.name==='Invitations');
    const timeline=chapters.find(c=>c.name==='Timeline');
    const vision=chapters.find(c=>c.name==='Vision');
    arrival.name='Guest Arrival';arrival.title='Guest arrival · January 1';
    arrival.description='Guests arrive gradually from 8–11 AM, with parking assistance and a welcome guide for the day.';
    arrival.sections=[...vision.sections,...timeline.sections.filter(s=>s.heading==='Welcome & gentle day guide').map(s=>({...s,items:s.items.filter(t=>!t.includes('January 2'))})) ,...arrival.sections];
    const night=chapters.find(c=>c.name==='Overnight Accommodations');
    const morning=night.sections.filter(s=>s.heading==='January 2 · The Morning After');
    night.sections=night.sections.filter(s=>s.heading!=='January 2 · The Morning After');
    night.description='Overnight family can settle in after the celebration for relaxed late-night time.';
    chapters.push({name:'Morning After',title:'January 2 · The Morning After',description:'A relaxed tableside recovery breakfast is planned from 9 AM to noon.',sections:morning,visuals:seed.visuals.filter(v=>['image-35','image-53'].includes(v.image)).map(({title,caption,image})=>({title,caption,image}))});
    return json({chapters:order.map(name=>name==='Invitations'?arrival:chapters.find(c=>c.name===name)).filter(Boolean)});
   }
   const visual=seed.visuals.find(v=>v.image===name&&!['image-19','image-31'].includes(v.image));
   if(visual)return new Response(await unseal(env,name),{headers:{...headers,'Content-Type':visual.mime}});
   return json({error:'Full book access required.'},403);
  }
  if(name==='lock')return json({ok:true});
  if(name==='plan'){
   const seed=JSON.parse(new TextDecoder().decode(await unseal(env,'contents')));
   const defaults=Object.fromEntries(seed.chapters.map((c,i)=>{const {name,visuals,...data}=c;return ['chapter-'+i,{data,revision:0}]}));
   defaults.households={data:seed.households,revision:0};
   if(request.method==='GET'){
    const r=await store(env,'?select=key,data,revision');if(!r.ok)return json({error:'Book storage is not configured.'},503);
    for(const row of await r.json())if(row.key in defaults)defaults[row.key]={data:row.data,revision:row.revision};
    return json({plan:defaults});
   }
   if(request.method==='PATCH'){
    if(request.headers.get('Origin')!==new URL(request.url).origin)return json({error:'Invalid origin.'},403);
    const {key,data,revision}=await request.json();
    if(!(key in defaults)||!Number.isInteger(revision)||revision<0||JSON.stringify(data).length>200000)return json({error:'Invalid record.'},400);
    if(revision===0){
     const r=await store('',{method:'POST',headers:{Prefer:'return=representation,resolution=ignore-duplicates'},body:JSON.stringify({key,data,revision:1})});
     if(!r.ok)return json({error:'Unable to save.'},503);
     if(!(await r.json()).length)return json({error:'This chapter changed elsewhere. Reload before saving.'},409);
    }else{
     const r=await store('?key=eq.'+encodeURIComponent(key)+'&revision=eq.'+revision,{method:'PATCH',body:JSON.stringify({data,revision:revision+1})});
     if(!r.ok)return json({error:'Unable to save.'},503);
     if(!(await r.json()).length)return json({error:'This chapter changed elsewhere. Reload before saving.'},409);
    }
    return json({data,revision:revision+1});
   }
   return json({error:'Method not allowed.'},405);
  }
  if(request.method!=='GET')return json({error:'Method not allowed.'},405);
  if(['planner-module','planner-css'].includes(name)){
   return new Response(await unseal(env,name),{headers:{...headers,'Content-Type':name==='planner-module'?'text/javascript':'text/css'}});
  }
  if(name==='contents')return json(JSON.parse(new TextDecoder().decode(await unseal(env,'contents'))));
  if(!/^image-\d{1,3}$/.test(name))return json({error:'Not found.'},404);
  const data=JSON.parse(new TextDecoder().decode(await unseal(env,'contents')));
  const visual=data.visuals.find(v=>v.image===name);
  if(!visual)return json({error:'Not found.'},404);
  return new Response(await unseal(env,name),{headers:{...headers,'Content-Type':visual.mime}});
 }catch{return json({error:'The private book is temporarily unavailable. Check deployment configuration.'},503)}
}

