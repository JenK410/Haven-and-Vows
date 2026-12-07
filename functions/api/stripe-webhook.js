const response = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});

const hex = (bytes) => [...new Uint8Array(bytes)].map((value) => value.toString(16).padStart(2, '0')).join('');
const fromHex = (value) => new Uint8Array(value.match(/.{2}/g).map((part) => parseInt(part, 16)));

async function validSignature(rawBody, header, secret) {
  const parts = header.split(',').map((part) => part.split('=', 2));
  const timestamp = parts.find(([key]) => key === 't')?.[1];
  const signatures = parts.filter(([key]) => key === 'v1').map(([, value]) => value);
  if (!timestamp || !/^\d+$/.test(timestamp) || !signatures.length || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${rawBody}`)));
  return signatures.some((signature) => {
    if (!/^[0-9a-f]{64}$/i.test(signature)) return false;
    const a = fromHex(digest.toLowerCase());
    const b = fromHex(signature.toLowerCase());
    let mismatch = 0;
    for (let i = 0; i < a.length; i += 1) mismatch |= a[i] ^ b[i];
    return mismatch === 0;
  });
}

export async function onRequestPost({ request, env }) {
  if (!env.STRIPE_WEBHOOK_SECRET || !env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) return response({ error: 'Webhook is not configured.' }, 503);
  const rawBody = await request.text();
  const signature = request.headers.get('Stripe-Signature') || '';
  if (!(await validSignature(rawBody, signature, env.STRIPE_WEBHOOK_SECRET))) return response({ error: 'Invalid Stripe signature.' }, 400);
  let event;
  try { event = JSON.parse(rawBody); } catch { return response({ error: 'Invalid event body.' }, 400); }
  const session = event?.data?.object;
  if (!event?.id || !event?.type || !session?.id) return response({ error: 'Incomplete Stripe event.' }, 400);

  let rpc;
  if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) {
    if (session.payment_status !== 'paid') return response({ received: true, pending: true });
    const proposalId = session.metadata?.service_proposal_id;
    if (proposalId) {
      if (session.mode !== 'payment' || !Number.isSafeInteger(session.amount_total) || !session.currency) return response({ error: 'Invalid paid proposal checkout data.' }, 400);
      return await callRpc(env, 'record_service_proposal_payment', {
        p_event_id: event.id, p_event_type: event.type, p_proposal_id: proposalId, p_session_id: session.id,
        p_amount_total: session.amount_total, p_currency: session.currency,
        p_payment_intent_id: typeof session.payment_intent === 'string' ? session.payment_intent : null
      });
    }
    const orderId = session.metadata?.order_id;
    if (!orderId || session.mode !== 'payment' || !Number.isSafeInteger(session.amount_total) || !session.currency) return response({ error: 'Invalid paid checkout data.' }, 400);
    rpc = 'activate_portal_order';
    const rpcBody = {
      p_event_id: event.id, p_event_type: event.type, p_session_id: session.id,
      p_order_id: orderId, p_amount_total: session.amount_total, p_currency: session.currency,
      p_payment_intent_id: typeof session.payment_intent === 'string' ? session.payment_intent : null
    };
    return await callRpc(env, rpc, rpcBody);
  }
  if (event.type === 'checkout.session.expired' || event.type === 'checkout.session.async_payment_failed') {
    const proposalId = session.metadata?.service_proposal_id;
    if (proposalId) {
      return await callRpc(env, 'clear_service_proposal_checkout', { p_proposal_id: proposalId, p_session_id: session.id });
    }
    const orderId = session.metadata?.order_id;
    if (!orderId) return response({ error: 'Checkout order is missing.' }, 400);
    return await callRpc(env, 'close_portal_checkout', {
      p_event_id: event.id, p_event_type: event.type, p_session_id: session.id,
      p_order_id: orderId, p_new_status: event.type === 'checkout.session.expired' ? 'cancelled' : 'failed'
    });
  }
  if (event.type === 'refund.updated') {
    const refund = session;
    const orderId = refund.metadata?.order_id || null;
    const proposalId = refund.metadata?.service_proposal_id || null;
    if (!refund.payment_intent || !Number.isSafeInteger(refund.amount) || !refund.status || (!orderId && !proposalId)) return response({ error: 'Refund event is missing its purchase reference.' }, 400);
    return await callRpc(env, 'record_service_refund', {
      p_event_id: event.id, p_event_type: event.type, p_refund_id: refund.id,
      p_payment_intent_id: refund.payment_intent, p_amount_total: refund.amount,
      p_refund_status: refund.status, p_order_id: orderId, p_proposal_id: proposalId
    });
  }
  return response({ received: true, ignored: true });
}

async function callRpc(env, functionName, body) {
  const result = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/${functionName}`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!result.ok) return response({ error: 'Payment event could not be applied.' }, 500);
  return response({ received: true });
}
