const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const json=(value,status=200)=>Response.json(value,{status,headers});
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function authorized(request,env){
 const token=request.headers.get('Authorization');
 if(!token?.startsWith('Bearer ')||!env.SUPABASE_URL||!env.SUPABASE_PUBLISHABLE_KEY)return false;
 const base=env.SUPABASE_URL.replace(/\/$/,'');
 const h={apikey:env.SUPABASE_PUBLISHABLE_KEY,Authorization:token};
 const user=await fetch(base+'/auth/v1/user',{headers:h});
 if(!user.ok)return false;
 const admin=await fetch(base+'/rest/v1/rpc/is_current_user_admin',{method:'POST',headers:{...h,'Content-Type':'application/json'},body:'{}'});
 return admin.ok&&(await admin.json())===true;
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
  if(!await authorized(request,env))return json({error:'Sign in with an authorized administrator account.'},403);
  const name=params.item;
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

