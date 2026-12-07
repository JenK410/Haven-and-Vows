const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const hex = bytes => [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, '0')).join('');
const digest = async value => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
const supabaseCall = (env, fn, body) => fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
async function stripeRequest(env, path, body, key) {
  return fetch(`https://api.stripe.com/v1${path}`, { method: 'POST', headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': key }, body });
}

export async function onRequestGet({ request, env }) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) return json({ error: 'Proposal review is temporarily unavailable.' }, 503);
  const token = new URL(request.url).searchParams.get('token') || '';
  if (!/^[a-f0-9]{64}$/.test(token)) return json({ error: 'This proposal link is invalid or expired.' }, 404);
  const result = await supabaseCall(env, 'get_public_service_proposal', { p_token_hash: await digest(token) });
  const proposal = result.ok ? await result.json().catch(() => null) : null;
  if (!proposal) return json({ error: 'This proposal link is invalid or expired.' }, 404);
  return json({ proposal });
}

export async function onRequestPost({ request, env }) {
  const siteOrigin = new URL(request.url).origin;
  const allowed = new Set(['https://havenandvows.com', 'https://www.havenandvows.com', 'https://haven-and-vows.pages.dev', 'http://localhost:4173']);
  if (request.headers.get('Origin') !== siteOrigin || !allowed.has(siteOrigin)) return json({ error: 'Request origin is not allowed.' }, 403);
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY || !env.STRIPE_SECRET_KEY) return json({ error: 'Secure proposal payment is not configured.' }, 503);
  let body; try { body = await request.json(); } catch { return json({ error: 'Review the agreement and try again.' }, 400); }
  const token = typeof body?.token === 'string' ? body.token : '';
  const signedName = typeof body?.signedName === 'string' ? body.signedName.trim().slice(0, 120) : '';
  if (!/^[a-f0-9]{64}$/.test(token) || signedName.length < 2 || body?.accepted !== true) return json({ error: 'Enter your name and accept the proposal agreement to continue.' }, 400);
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const ipDigest = await digest(`${env.INQUIRY_RATE_SALT || env.SUPABASE_URL}:${ip}`);
  const accepted = await supabaseCall(env, 'accept_public_service_proposal', { p_token_hash: await digest(token), p_signed_name: signedName, p_ip_digest: ipDigest });
  const proposal = accepted.ok ? await accepted.json().catch(() => null) : null;
  if (!proposal?.id) return json({ error: 'This proposal may have expired or already been accepted. Contact Haven & Vows for help.' }, 409);
  const base = env.SUPABASE_URL.replace(/\/$/, '');
  const stored = await fetch(`${base}/rest/v1/service_proposals?id=eq.${proposal.id}&select=proposal_number,total_amount,currency_code,stripe_checkout_session_id`, { headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}` } });
  const saved = stored.ok ? (await stored.json())[0] : null;
  if (saved?.stripe_checkout_session_id) {
    const existing = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(saved.stripe_checkout_session_id)}`, { headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` } });
    const session = existing.ok ? await existing.json() : null;
    if (session?.status === 'open' && session.url) return json({ url: session.url });
  }
  const amount = Number(saved?.total_amount ?? proposal.amount), cents = Math.round(amount * 100), currency = String(saved?.currency_code ?? proposal.currency).toLowerCase();
  if (!Number.isSafeInteger(cents) || cents < 50 || cents > 99999999 || !/^[a-z]{3}$/.test(currency)) return json({ error: 'The proposal amount is not configured correctly.' }, 503);
  const checkout = new URLSearchParams();
  checkout.set('mode', 'payment');
  if (proposal.email) checkout.set('customer_email', proposal.email);
  checkout.set('client_reference_id', proposal.id);
  checkout.set('line_items[0][price_data][currency]', currency);
  checkout.set('line_items[0][price_data][unit_amount]', String(cents));
  checkout.set('line_items[0][price_data][product_data][name]', `Haven & Vows proposal ${saved?.proposal_number || proposal.proposal_number}`);
  checkout.set('line_items[0][price_data][product_data][description]', 'Professional planning services · one-time payment');
  checkout.set('line_items[0][quantity]', '1');
  checkout.set('metadata[service_proposal_id]', proposal.id);
  checkout.set('payment_intent_data[metadata][service_proposal_id]', proposal.id);
  checkout.set('success_url', `${siteOrigin}/proposal/success/`);
  checkout.set('cancel_url', `${siteOrigin}/proposal/?token=${token}`);
  const stripeResponse = await stripeRequest(env, '/checkout/sessions', checkout, `haven-service-proposal-${proposal.id}-${crypto.randomUUID()}`);
  const stripeSession = await stripeResponse.json().catch(() => ({}));
  if (!stripeResponse.ok || !stripeSession.url || !stripeSession.id) return json({ error: 'Secure payment could not be started. Please try again.' }, 502);
  const update = await fetch(`${base}/rest/v1/service_proposals?id=eq.${proposal.id}`, { method: 'PATCH', headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify({ stripe_checkout_session_id: stripeSession.id }) });
  if (!update.ok) return json({ error: 'Payment was prepared but could not be linked to the proposal. Please contact Haven & Vows before retrying.' }, 502);
  return json({ url: stripeSession.url });
}
