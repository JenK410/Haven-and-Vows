const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const uuid = value => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);
const base = env => env.SUPABASE_URL.replace(/\/$/, '');
const call = (env, path, options = {}) => fetch(`${base(env)}${path}`, { ...options, headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`, ...(options.headers || {}) } });

export async function onRequestPost({ request, env }) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY || !env.SUPABASE_PUBLISHABLE_KEY || !env.STRIPE_SECRET_KEY) return json({ error: 'Refund processing is not configured.' }, 503);
  if (request.headers.get('Origin') !== new URL(request.url).origin) return json({ error: 'Request origin is not allowed.' }, 403);
  const authorization = request.headers.get('Authorization') || '';
  if (!authorization.startsWith('Bearer ')) return json({ error: 'Sign in with an administrator account.' }, 401);
  const user = await fetch(`${base(env)}/auth/v1/user`, { headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: authorization } });
  if (!user.ok) return json({ error: 'Your sign-in has expired.' }, 401);
  const admin = await fetch(`${base(env)}/rest/v1/rpc/is_current_user_admin`, { method: 'POST', headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: authorization, 'Content-Type': 'application/json' }, body: '{}' });
  if (!admin.ok || await admin.json().catch(() => false) !== true) return json({ error: 'This account is not authorized to issue refunds.' }, 403);
  let input; try { input = await request.json(); } catch { return json({ error: 'Invalid refund request.' }, 400); }
  const kind = input?.targetType, id = input?.targetId;
  if (!['order', 'proposal'].includes(kind) || !uuid(id)) return json({ error: 'Select a valid paid purchase.' }, 400);
  const table = kind === 'order' ? 'orders' : 'service_proposals';
  const query = kind === 'order'
    ? `id=eq.${id}&select=id,status,amount,provider_payment_intent_id,product_name`
    : `id=eq.${id}&select=id,status,total_amount,stripe_payment_intent_id,proposal_number`;
  const response = await call(env, `/rest/v1/${table}?${query}`);
  const purchases = response.ok ? await response.json() : [];
  const purchase = purchases[0];
  const statusOk = kind === 'order' ? purchase?.status === 'paid' : purchase?.status === 'paid';
  const intent = kind === 'order' ? purchase?.provider_payment_intent_id : purchase?.stripe_payment_intent_id;
  const total = Number(kind === 'order' ? purchase?.amount : purchase?.total_amount);
  if (!purchase || !statusOk || !intent || !Number.isFinite(total)) return json({ error: 'Only confirmed paid purchases with a recorded Stripe payment can be refunded here.' }, 409);
  const targetField = kind === 'order' ? 'order_id' : 'service_proposal_id';
  const existingResponse = await call(env, `/rest/v1/payment_refunds?${targetField}=eq.${id}&status=in.(pending,succeeded)&select=amount`);
  if (!existingResponse.ok) return json({ error: 'Could not verify previous refunds.' }, 502);
  const prior = await existingResponse.json();
  const alreadyRefunded = prior.reduce((sum, entry) => sum + Number(entry.amount), 0);
  const remaining = Math.max(0, total - alreadyRefunded);
  const requested = input.amount === '' || input.amount === undefined || input.amount === null ? remaining : Number(input.amount);
  const cents = Math.round(requested * 100);
  if (!Number.isSafeInteger(cents) || cents < 1 || cents > Math.round(remaining * 100)) return json({ error: `Refund amount must be between $0.01 and ${new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(remaining)}.` }, 400);
  const reason = ['requested_by_customer', 'duplicate', 'fraudulent'].includes(input.reason) ? input.reason : 'requested_by_customer';
  const params = new URLSearchParams({ payment_intent: intent, amount: String(cents), reason });
  if (kind === 'order') params.set('metadata[order_id]', id); else params.set('metadata[service_proposal_id]', id);
  const cumulativePriorCents = Math.round(alreadyRefunded * 100);
  const stripe = await fetch('https://api.stripe.com/v1/refunds', { method: 'POST', headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': `haven-refund-${id}-${cumulativePriorCents}-${cents}-${reason}` }, body: params });
  const refund = await stripe.json().catch(() => ({}));
  if (!stripe.ok || !refund.id || !refund.status) return json({ error: 'Stripe could not process this refund. Check the Stripe Dashboard for details.' }, 502);
  const saved = await call(env, '/rest/v1/payment_refunds', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify({ order_id: kind === 'order' ? id : null, service_proposal_id: kind === 'proposal' ? id : null, provider_refund_id: refund.id, amount: Number(refund.amount) / 100, status: refund.status === 'succeeded' ? 'succeeded' : refund.status === 'failed' ? 'failed' : refund.status === 'canceled' ? 'cancelled' : 'pending', reason }) });
  if (!saved.ok) {
    const duplicate = await call(env, `/rest/v1/payment_refunds?provider_refund_id=eq.${encodeURIComponent(refund.id)}&select=id`);
    if (!duplicate.ok || !(await duplicate.json()).length) return json({ error: 'Stripe created the refund, but Haven & Vows could not save its record. Review Stripe before retrying.' }, 502);
  }
  const eventId = `admin-refund-${refund.id}`;
  await call(env, '/rest/v1/rpc/record_service_refund', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p_event_id: eventId, p_event_type: 'admin.refund.created', p_refund_id: refund.id, p_payment_intent_id: intent, p_amount_total: refund.amount, p_refund_status: refund.status, p_order_id: kind === 'order' ? id : null, p_proposal_id: kind === 'proposal' ? id : null }) }).catch(() => {});
  return json({ ok: true, refundId: refund.id, status: refund.status, amount: Number(refund.amount) / 100 });
}
