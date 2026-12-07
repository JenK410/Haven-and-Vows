const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});

async function supabaseRequest(env, path, { method = 'GET', body, prefer } = {}) {
  const headers = { apikey: env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json' };
  if (prefer) headers.Prefer = prefer;
  return fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
}

async function stripeRequest(env, path, { method = 'GET', body, idempotencyKey } = {}) {
  const headers = { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` };
  if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  return fetch(`https://api.stripe.com/v1${path}`, { method, headers, body });
}

export async function onRequestPost({ request, env }) {
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY || !env.SUPABASE_SECRET_KEY || !env.STRIPE_SECRET_KEY) {
    return json({ error: 'Secure checkout is not configured yet.' }, 503);
  }

  const allowedOrigins = new Set([
    'https://havenandvows.com',
    'https://www.havenandvows.com',
    'https://haven-and-vows.pages.dev',
    'http://localhost:4173'
  ]);
  const requestUrl = new URL(request.url);
  const origin = request.headers.get('Origin');
  if (!allowedOrigins.has(requestUrl.origin) || origin !== requestUrl.origin) {
    return json({ error: 'Request origin is not allowed.' }, 403);
  }

  const bearer = request.headers.get('Authorization') || '';
  if (!bearer.startsWith('Bearer ')) return json({ error: 'Sign in to continue.' }, 401);
  const accessToken = bearer.slice(7);
  const authResponse = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${accessToken}` }
  });
  if (!authResponse.ok) return json({ error: 'Your sign-in has expired. Please sign in again.' }, 401);
  const user = await authResponse.json();
  if (!user?.id || !user.email || !user.email_confirmed_at) return json({ error: 'Verify your email before purchasing.' }, 403);

  let input;
  try { input = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
  if (!input || typeof input.weddingId !== 'string' || !/^[0-9a-f-]{36}$/i.test(input.weddingId)
      || typeof input.requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(input.requestId)
      || input.termsAccepted !== true) {
    return json({ error: 'Select a wedding project and accept the displayed purchase terms.' }, 400);
  }

  const projectResponse = await supabaseRequest(env,
    `/rest/v1/wedding_projects?id=eq.${encodeURIComponent(input.weddingId)}&select=id,owner_id,access_state,wedding_date`);
  if (!projectResponse.ok) return json({ error: 'Could not verify the wedding project.' }, 502);
  const projects = await projectResponse.json();
  const project = projects[0];
  if (!project || project.owner_id !== user.id) return json({ error: 'Only the project owner can purchase its portal license.' }, 403);
  if (project.access_state === 'active') return json({ error: 'This wedding already has an active portal license.' }, 409);
  if (project.access_state !== 'setup') return json({ error: 'This project is not eligible for purchase.' }, 409);

  const productResponse = await supabaseRequest(env,
    '/rest/v1/portal_products?product_key=eq.complete-wedding-planning-portal&product_kind=eq.portal_license&billing_type=eq.one_time&is_published=eq.true&select=id,name,description,price_amount,regular_price_amount,promotional_price_amount,promotion_enabled,promotion_starts_at,promotion_ends_at,currency_code,terms_url,terms_version,included_features');
  if (!productResponse.ok) return json({ error: 'Could not load the portal product.' }, 502);
  const products = await productResponse.json();
  const product = products[0];
  if (!product || !product.terms_url || !product.terms_version) return json({ error: 'Portal purchase is not open yet.' }, 409);
  const now = Date.now();
  const promotionActive = product.promotion_enabled
    && (!product.promotion_starts_at || new Date(product.promotion_starts_at).getTime() <= now)
    && (!product.promotion_ends_at || new Date(product.promotion_ends_at).getTime() >= now);
  const effectivePrice = Number(promotionActive ? product.promotional_price_amount : product.regular_price_amount);
  const cents = Math.round(effectivePrice * 100);
  if (!Number.isSafeInteger(cents) || cents < 50 || cents > 99999999) return json({ error: 'The portal price is not configured correctly.' }, 503);
  if (!Number.isFinite(Number(input.quotedPrice)) || Math.round(Number(input.quotedPrice) * 100) !== cents) {
    return json({ error: 'The package price changed. Review the current price and accept the terms again.' }, 409);
  }

  const idempotencyKey = `${user.id}:${input.requestId}`;
  const existingResponse = await supabaseRequest(env,
    `/rest/v1/orders?request_idempotency_key=eq.${encodeURIComponent(idempotencyKey)}&select=id,buyer_user_id,wedding_id,product_id,product_name,status,amount,currency_code,provider_checkout_id`);
  if (!existingResponse.ok) return json({ error: 'Could not check your previous checkout attempt.' }, 502);
  const existingOrders = await existingResponse.json();
  let order = existingOrders[0];

  if (order && (order.buyer_user_id !== user.id || order.wedding_id !== project.id || order.product_id !== product.id)) {
    return json({ error: 'This checkout key is already in use.' }, 409);
  }
  if (order?.status === 'paid') return json({ error: 'This portal license has already been paid.' }, 409);
  if (order && ['failed', 'cancelled', 'refunded'].includes(order.status)) return json({ error: 'Start a new checkout attempt.' }, 409);

  if (!order) {
    const insertResponse = await supabaseRequest(env, '/rest/v1/orders', {
      method: 'POST',
      prefer: 'return=representation',
      body: [{
        buyer_user_id: user.id,
        wedding_id: project.id,
        product_id: product.id,
        product_name: product.name,
        status: 'pending',
        amount: effectivePrice,
        currency_code: product.currency_code,
        payment_provider: 'stripe',
        request_idempotency_key: idempotencyKey,
        terms_accepted_at: new Date().toISOString(),
        terms_version: product.terms_version,
        terms_url_snapshot: product.terms_url,
        purchase_snapshot: {
          package_name: product.name,
          price: effectivePrice,
          currency: product.currency_code,
          included_features: Array.isArray(product.included_features) ? product.included_features : [],
          purchase_date: new Date().toISOString(),
          license_terms: {
            url: product.terms_url,
            version: product.terms_version,
            interactive_access_days_after_event: 90,
            read_only_archive_after_interactive_access: true,
            data_deleted_at_expiry: false
          },
          applicable_add_ons: []
        }
      }]
    });
    if (insertResponse.ok) {
      const inserted = await insertResponse.json();
      order = inserted[0];
    } else if (insertResponse.status === 409) {
      const retryResponse = await supabaseRequest(env,
        `/rest/v1/orders?request_idempotency_key=eq.${encodeURIComponent(idempotencyKey)}&select=id,buyer_user_id,wedding_id,product_id,product_name,status,amount,currency_code,provider_checkout_id`);
      const retryOrders = retryResponse.ok ? await retryResponse.json() : [];
      order = retryOrders[0];
    } else {
      return json({ error: 'Could not create the order. Please try again.' }, 502);
    }
  }
  if (!order) return json({ error: 'Could not resume checkout. Start a new attempt.' }, 502);

  if (order.provider_checkout_id) {
    const previousSession = await stripeRequest(env, `/checkout/sessions/${encodeURIComponent(order.provider_checkout_id)}`);
    if (previousSession.ok) {
      const data = await previousSession.json();
      if (data.status === 'open' && data.url) return json({ url: data.url });
      if (data.payment_status === 'paid') return json({ error: 'Payment is being confirmed. Refresh your portal shortly.' }, 409);
      return json({ error: 'That checkout session has ended. Start a new attempt.' }, 409);
    }
    return json({ error: 'Could not resume your Stripe checkout.' }, 502);
  }

  const orderCents = Math.round(Number(order.amount) * 100);
  const currency = String(order.currency_code).toLowerCase();
  if (!Number.isSafeInteger(orderCents) || orderCents !== cents || !/^[a-z]{3}$/.test(currency)) {
    return json({ error: 'The saved order does not match the current product price. Start a new checkout.' }, 409);
  }

  const checkout = new URLSearchParams();
  checkout.set('mode', 'payment');
  checkout.set('customer_email', user.email);
  checkout.set('client_reference_id', order.id);
  checkout.set('line_items[0][price_data][currency]', currency);
  checkout.set('line_items[0][price_data][unit_amount]', String(orderCents));
  checkout.set('line_items[0][price_data][product_data][name]', order.product_name);
  checkout.set('line_items[0][price_data][product_data][description]', 'One-time purchase · no recurring billing');
  checkout.set('line_items[0][quantity]', '1');
  checkout.set('metadata[order_id]', order.id);
  checkout.set('payment_intent_data[metadata][order_id]', order.id);
  checkout.set('success_url', `${requestUrl.origin}/portal?checkout=success`);
  checkout.set('cancel_url', `${requestUrl.origin}/portal?checkout=cancelled`);

  const stripeResponse = await stripeRequest(env, '/checkout/sessions', {
    method: 'POST', body: checkout, idempotencyKey: `haven-vows-order-${order.id}`
  });
  const stripeData = await stripeResponse.json();
  if (!stripeResponse.ok || !stripeData.url || !stripeData.id) {
    return json({ error: 'Stripe could not start checkout. Please try again later.' }, 502);
  }

  const updateResponse = await supabaseRequest(env, `/rest/v1/orders?id=eq.${encodeURIComponent(order.id)}`, {
    method: 'PATCH',
    body: { provider_checkout_id: stripeData.id }
  });
  if (!updateResponse.ok) return json({ error: 'Checkout started but could not be linked to the order. Please contact support before retrying.' }, 502);
  return json({ url: stripeData.url });
}
