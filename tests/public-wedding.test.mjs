import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';

const source = await readFile(resolve('functions/w/[slug].js'), 'utf8');
const route = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const rsvpPageSource = await readFile(resolve('functions/rsvp/[token].js'), 'utf8');
const rsvpPage = await import(`data:text/javascript;base64,${Buffer.from(rsvpPageSource).toString('base64')}`);
const submitSource = await readFile(resolve('functions/api/submit-rsvp.js'), 'utf8');
const submitRsvp = await import(`data:text/javascript;base64,${Buffer.from(submitSource).toString('base64')}`);
const stripeWebhookSource = await readFile(resolve('functions/api/stripe-webhook.js'), 'utf8');
const stripeWebhook = await import(`data:text/javascript;base64,${Buffer.from(stripeWebhookSource).toString('base64')}`);

test('rejects malformed slugs before querying the database', async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('fetch should not be called'); };
  try {
    const result = await route.onRequestGet({ params: { slug: '../private' }, env: {} });
    assert.equal(result.status, 404);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('returns not found when a wedding page is unpublished or missing', async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json([]);
  try {
    const result = await route.onRequestGet({
      params: { slug: 'not-published' },
      env: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'public-key' }
    });
    assert.equal(result.status, 404);
    assert.match(await result.text(), /not found/i);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('renders the published snapshot with escaped visitor content', async () => {
  const previousFetch = globalThis.fetch;
  let requestUrl;
  globalThis.fetch = async (url, init) => {
    requestUrl = new URL(url);
    assert.equal(init.headers.apikey, 'public-key');
    return Response.json([{
      slug: 'alex-and-jordan',
      published_at: '2026-12-06T00:00:00Z',
      content: {
        headline: '<img src=x onerror=alert(1)>',
        coupleNames: 'Alex & Jordan',
        weddingDate: '2027-06-12',
        story: '<script>alert(1)</script>',
        location: 'Lake House',
        schedule: [{ title: 'Ceremony', when: '4 PM', where: 'Garden' }],
        faqs: [{ question: 'Parking?', answer: 'Use the north lot.' }],
        theme: 'sky'
      }
    }]);
  };
  try {
    const result = await route.onRequestGet({
      params: { slug: 'alex-and-jordan' },
      env: { SUPABASE_URL: 'https://example.supabase.co/', SUPABASE_PUBLISHABLE_KEY: 'public-key' }
    });
    const html = await result.text();
    assert.equal(result.status, 200);
    assert.equal(requestUrl.pathname, '/rest/v1/wedding_site_publications');
    assert.equal(requestUrl.searchParams.get('select'), 'slug,content,published_at');
    assert.equal(requestUrl.searchParams.get('is_current'), 'eq.true');
    assert.match(html, /Alex &amp; Jordan/);
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.doesNotMatch(html, /<script>|<img src=x/);
    assert.match(result.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('renders an RSVP form for only the invited guest and safely encodes the link', async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    assert.match(body.p_token_hash, /^[a-f0-9]{64}$/);
    return Response.json({
      guest_name: '<img src=x>',
      couple_names: 'Alex & Jordan',
      wedding_date: '2027-06-12',
      location: 'Garden',
      response: 'pending'
    });
  };
  try {
    const result = await rsvpPage.onRequestGet({
      request: new Request(`https://havenandvows.com/rsvp/${'a'.repeat(64)}`),
      params: { token: 'a'.repeat(64) },
      env: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'public-key' }
    });
    const html = await result.text();
    assert.equal(result.status, 200);
    assert.match(html, /&lt;img src=x&gt;/);
    assert.match(html, /name="response" value="accepted"/);
    assert.doesNotMatch(html, /guest email|@example\.com/);
    assert.match(result.headers.get('referrer-policy'), /no-referrer/);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('accepts a valid RSVP through the server function and sends only its hash to Supabase', async () => {
  const previousFetch = globalThis.fetch;
  let rpcBody;
  let apiKey;
  let authorization;
  globalThis.fetch = async (_url, init) => {
    rpcBody = JSON.parse(init.body);
    apiKey = init.headers.apikey;
    authorization = init.headers.Authorization;
    return new Response(null, { status: 204 });
  };
  const token = 'b'.repeat(64);
  const form = new URLSearchParams({ token, response: 'accepted', meal: 'vegan', dietary: 'No nuts', accessibility: '' });
  const request = new Request('https://havenandvows.com/api/submit-rsvp', {
    method: 'POST',
    headers: { Origin: 'https://havenandvows.com', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString()
  });
  try {
    const result = await submitRsvp.onRequestPost({
      request,
      env: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SECRET_KEY: 'server-secret' }
    });
    assert.equal(result.status, 303);
    assert.match(result.headers.get('location'), /\?submitted=1$/);
    assert.equal(apiKey, 'server-secret');
    assert.equal(authorization, undefined);
    assert.notEqual(rpcBody.p_token_hash, token);
    assert.match(rpcBody.p_token_hash, /^[a-f0-9]{64}$/);
    assert.equal(rpcBody.p_response, 'accepted');
    assert.equal(rpcBody.p_meal_choice, 'vegan');
    assert.equal(rpcBody.p_dietary_notes, 'No nuts');
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('rejects cross-origin RSVP submissions before reaching Supabase', async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('Supabase should not be called'); };
  try {
    const request = new Request('https://havenandvows.com/api/submit-rsvp', {
      method: 'POST', headers: { Origin: 'https://attacker.example', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: 'c'.repeat(64), response: 'accepted' })
    });
    const result = await submitRsvp.onRequestPost({ request, env: {} });
    assert.equal(result.status, 403);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('Stripe webhook verifies its signature and calls Supabase with the secret API key correctly', async () => {
  const previousFetch = globalThis.fetch;
  const secret = 'whsec_test_only';
  const timestamp = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({
    id: 'evt_test',
    type: 'checkout.session.completed',
    data: { object: {
      id: 'cs_test', payment_status: 'paid', mode: 'payment', amount_total: 9900, currency: 'usd',
      metadata: { order_id: 'f0000000-0000-4000-8000-000000000001' }, payment_intent: 'pi_test'
    } }
  });
  const signingKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signatureBytes = await crypto.subtle.sign('HMAC', signingKey, new TextEncoder().encode(`${timestamp}.${payload}`));
  const signature = Array.from(new Uint8Array(signatureBytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
  let rpcBody;
  let headers;
  globalThis.fetch = async (_url, init) => {
    rpcBody = JSON.parse(init.body);
    headers = init.headers;
    return Response.json(true);
  };
  try {
    const request = new Request('https://havenandvows.com/api/stripe-webhook', {
      method: 'POST', headers: { 'Stripe-Signature': `t=${timestamp},v1=${signature}` }, body: payload
    });
    const result = await stripeWebhook.onRequestPost({
      request,
      env: { STRIPE_WEBHOOK_SECRET: secret, SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SECRET_KEY: 'server-secret' }
    });
    assert.equal(result.status, 200);
    assert.equal(headers.apikey, 'server-secret');
    assert.equal(headers.Authorization, undefined);
    assert.equal(rpcBody.p_event_id, 'evt_test');
    assert.equal(rpcBody.p_amount_total, 9900);
  } finally {
    globalThis.fetch = previousFetch;
  }
});
