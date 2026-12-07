const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});

const clean = (value, max = 1000) => typeof value === 'string' ? value.trim().slice(0, max) : '';

export async function onRequestPost({ request, env }) {
  const siteOrigin = new URL(request.url).origin;
  const origin = request.headers.get('Origin');
  const allowed = new Set(['https://havenandvows.com', 'https://www.havenandvows.com', 'https://haven-and-vows.pages.dev', 'http://localhost:4173']);
  if (origin !== siteOrigin || !allowed.has(siteOrigin)) return json({ error: 'This request could not be accepted.' }, 403);
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) return json({ error: 'Inquiry submission is temporarily unavailable. Please email hello@havenandvows.com.' }, 503);
  const length = Number(request.headers.get('Content-Length') || 0);
  if (length > 12000) return json({ error: 'Please shorten your message and try again.' }, 413);

  let input;
  try { input = await request.json(); } catch { return json({ error: 'Please review the form and try again.' }, 400); }
  if (!input || typeof input !== 'object' || clean(input.website, 200)) return json({ ok: true });
  const inquiry = {
    name: clean(input.name, 120), email: clean(input.email, 254).toLowerCase(), phone: clean(input.phone, 40),
    eventType: clean(input.eventType, 100), eventDate: clean(input.eventDate, 10), location: clean(input.location, 200),
    guestCount: clean(input.guestCount, 40), budget: clean(input.budget, 60), services: clean(input.services, 240),
    planningStage: clean(input.planningStage, 100), details: clean(input.details, 3000), packageInterest: clean(input.packageInterest, 100)
  };
  if (inquiry.name.length < 1 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inquiry.email) || inquiry.eventType.length < 1 || inquiry.services.length < 1) {
    return json({ error: 'Please add your name, a valid email address, event type, and requested service.' }, 400);
  }
  if (inquiry.eventDate && !/^\d{4}-\d{2}-\d{2}$/.test(inquiry.eventDate)) return json({ error: 'Please enter a valid event date.' }, 400);

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${env.INQUIRY_RATE_SALT || env.SUPABASE_URL}:${ip}`));
  const ipDigest = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  const response = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/submit_service_inquiry`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_inquiry: inquiry, p_ip_digest: ipDigest })
  });
  if (!response.ok) {
    const failure = await response.json().catch(() => ({}));
    if (failure.code === '54000') return json({ error: 'We received several inquiries from this connection recently. Please try again later.' }, 429);
    return json({ error: 'We could not save your inquiry just now. Please email hello@havenandvows.com.' }, 502);
  }
  const inquiryId = await response.json().catch(() => null);

  if (env.BREVO_API_KEY && env.BREVO_SENDER_EMAIL && env.INQUIRY_NOTIFICATION_EMAIL) {
    await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sender: { email: env.BREVO_SENDER_EMAIL, name: 'Haven & Vows' },
        to: [{ email: env.INQUIRY_NOTIFICATION_EMAIL }],
        subject: 'New Haven & Vows service inquiry',
        textContent: `A new inquiry was received (${inquiryId || 'recorded'}). Review it in the secure administrator area.`
      })
    }).catch(() => {});
  }
  return json({ ok: true, inquiryId });
}
