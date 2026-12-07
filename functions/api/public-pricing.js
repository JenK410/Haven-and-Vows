const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'public, max-age=60, s-maxage=60'}});
export async function onRequestGet({env}){
  if(!env.SUPABASE_URL||!env.SUPABASE_SECRET_KEY)return json({error:'Pricing is temporarily unavailable.'},503);
  const base=env.SUPABASE_URL.replace(/\/$/,'');
  const headers={apikey:env.SUPABASE_SECRET_KEY,Authorization:`Bearer ${env.SUPABASE_SECRET_KEY}`};
  const [productsResponse,servicesResponse]=await Promise.all([
    fetch(`${base}/rest/v1/portal_products?product_key=in.(complete-wedding-planning-portal,concierge-wedding-planning)&select=product_key,name,description,price_amount,regular_price_amount,promotional_price_amount,promotion_enabled,promotion_starts_at,promotion_ends_at,included_features,is_published`,{headers}),
    fetch(`${base}/rest/v1/service_catalog?is_published=eq.true&select=service_key,title,summary,description,pricing_mode,price_amount&order=sort_order.asc`,{headers})
  ]);
  if(!productsResponse.ok||!servicesResponse.ok)return json({error:'Pricing is temporarily unavailable.'},502);
  const products=await productsResponse.json(),services=await servicesResponse.json(),now=Date.now();
  const catalog=products.map(p=>{const active=p.promotion_enabled&&(!p.promotion_starts_at||new Date(p.promotion_starts_at).getTime()<=now)&&(!p.promotion_ends_at||new Date(p.promotion_ends_at).getTime()>=now);const price=active?p.promotional_price_amount:p.regular_price_amount;return {key:p.product_key,name:p.name,description:p.description,price:Number(price),regularPrice:Number(p.regular_price_amount),promotionalPrice:Number(p.promotional_price_amount),promotionActive:!!active,promotionStartsAt:p.promotion_starts_at,promotionEndsAt:p.promotion_ends_at,features:Array.isArray(p.included_features)?p.included_features:[],available:!!p.is_published}});
  return json({products:catalog,services:services.map(s=>({key:s.service_key,title:s.title,summary:s.summary,description:s.description,mode:s.pricing_mode,price:s.price_amount===null?null:Number(s.price_amount)}))});
}
