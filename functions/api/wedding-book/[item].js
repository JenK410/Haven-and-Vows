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
    const chapters=guestChapters.map(([name,title,description,titles])=>({name,title,description,visuals:titles.flatMap(t=>{
     const v=seed.visuals.find(v=>v.title===t);return v?[{title:v.title,caption:v.caption,image:v.image}]:[];
    })}));
    return json({chapters});
   }
   const allowed=new Set(guestChapters.flatMap(c=>c[3]));
   const visual=seed.visuals.find(v=>v.image===name&&allowed.has(v.title));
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

