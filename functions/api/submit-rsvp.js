const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});

const allowedOrigins = new Set([
  'https://havenandvows.com',
  'https://www.havenandvows.com',
  'https://haven-and-vows.pages.dev',
  'http://localhost:4173'
]);

const digestToken = async (token) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
};

export async function onRequestPost({ request, env }) {
  const url = new URL(request.url);
  if (!allowedOrigins.has(url.origin) || request.headers.get('Origin') !== url.origin) return json({ error: 'Request origin is not allowed.' }, 403);
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) return json({ error: 'RSVP submission is not configured yet.' }, 503);
  const contentType = request.headers.get('Content-Type') || '';
  if (!contentType.toLowerCase().startsWith('application/x-www-form-urlencoded')) return json({ error: 'Invalid RSVP form.' }, 415);
  const raw = await request.text();
  if (raw.length > 8192) return json({ error: 'RSVP form is too large.' }, 413);
  const form = new URLSearchParams(raw);
  const token = form.get('token') || '';
  const response = form.get('response') || '';
  const meal = form.get('meal') || '';
  const dietary = (form.get('dietary') || '').trim();
  const accessibility = (form.get('accessibility') || '').trim();
  if (!/^[a-f0-9]{64}$/.test(token) || !['accepted', 'declined'].includes(response)
      || !['', 'standard', 'vegetarian', 'vegan', 'other'].includes(meal)
      || dietary.length > 1000 || accessibility.length > 1000) {
    return json({ error: 'Please check your RSVP details and try again.' }, 400);
  }

  const submission = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/submit_guest_rsvp`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_SECRET_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      p_token_hash: await digestToken(token),
      p_response: response,
      p_meal_choice: meal,
      p_dietary_notes: dietary,
      p_accessibility_notes: accessibility
    })
  });
  if (!submission.ok) return json({ error: 'That invitation link may have expired. Please contact the couple if you need help.' }, 400);
  return new Response(null, { status: 303, headers: { Location: `/rsvp/${token}?submitted=1`, 'Cache-Control': 'no-store' } });
}
