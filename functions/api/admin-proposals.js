const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const uuid = value => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);
const hash = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(v => v.toString(16).padStart(2, '0')).join('');

export async function onRequestPost({ request, env }) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY || !env.SUPABASE_PUBLISHABLE_KEY) return json({ error: 'Proposal tools are not configured.' }, 503);
  const origin = request.headers.get('Origin');
  if (origin !== new URL(request.url).origin) return json({ error: 'Request origin is not allowed.' }, 403);
  const bearer = request.headers.get('Authorization') || '';
  if (!bearer.startsWith('Bearer ')) return json({ error: 'Sign in with an administrator account.' }, 401);
  const userResponse = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1/user`, { headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: bearer } });
  if (!userResponse.ok) return json({ error: 'Your sign-in has expired.' }, 401);
  const adminResponse = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/is_current_user_admin`, { method: 'POST', headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: bearer, 'Content-Type': 'application/json' }, body: '{}' });
  if (!adminResponse.ok || await adminResponse.json().catch(() => false) !== true) return json({ error: 'This account is not authorized to prepare proposals.' }, 403);

  let body; try { body = await request.json(); } catch { return json({ error: 'Invalid proposal details.' }, 400); }
  const amount = Number(body?.amount), agreement = typeof body?.agreementText === 'string' ? body.agreementText.trim() : '';
  if (!uuid(body?.inquiryId) || !Number.isFinite(amount) || amount < 1 || amount > 1000000 || agreement.length < 100 || agreement.length > 30000 || !body?.agreementVersion) return json({ error: 'Add the inquiry, final quote, agreement text, and agreement version.' }, 400);
  const scope = body.scope && typeof body.scope === 'object' && !Array.isArray(body.scope) ? body.scope : {};
  scope.package_name = String(body.packageName || '').slice(0, 120);
  const scopeFields = ['services_included','services_excluded','consultation_count','planning_period','event_count','guest_count_range','coordination_hours','travel_radius','additional_staffing','overtime_charges','travel_and_accommodation','payment_schedule','cancellation','rescheduling','refund_terms','vendor_payment_responsibilities','liability'];
  if (scopeFields.some(field => typeof scope[field] !== 'string' || !scope[field].trim())) return json({ error: 'Complete every proposal scope field. Enter “Not applicable” where a term does not apply.' }, 400);
  const rawToken = [...crypto.getRandomValues(new Uint8Array(32))].map(v => v.toString(16).padStart(2, '0')).join('');
  const tokenHash = await hash(rawToken);
  const proposalNumber = `HV-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  const base = env.SUPABASE_URL.replace(/\/$/, ''), adminKey = env.SUPABASE_SECRET_KEY;
  const headers = { apikey: adminKey, Authorization: `Bearer ${adminKey}`, 'Content-Type': 'application/json', Prefer: 'return=representation' };
  const inquiryResponse = await fetch(`${base}/rest/v1/service_inquiries?id=eq.${body.inquiryId}&select=id,email,customer_name`, { headers });
  const inquiries = inquiryResponse.ok ? await inquiryResponse.json() : [];
  if (!inquiries[0]) return json({ error: 'That inquiry could not be found.' }, 404);
  const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
  if (expiresAt && (!Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date())) return json({ error: 'Choose a future proposal expiry date.' }, 400);
  const response = await fetch(`${base}/rest/v1/service_proposals`, { method: 'POST', headers, body: JSON.stringify([{
    inquiry_id: body.inquiryId, proposal_number: proposalNumber, scope, total_amount: amount, currency_code: 'USD', status: 'sent',
    agreement_text: agreement, agreement_version: String(body.agreementVersion).slice(0, 80), expires_at: expiresAt?.toISOString() || null, public_token_hash: tokenHash
  }]) });
  if (!response.ok) return json({ error: 'The proposal could not be saved.' }, 502);
  const rows = await response.json();
  await fetch(`${base}/rest/v1/service_inquiries?id=eq.${body.inquiryId}`, { method: 'PATCH', headers: { ...headers, Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'proposal_sent' }) });
  const proposalUrl = `${new URL(request.url).origin}/proposal/?token=${rawToken}`;
  let emailSent = false;
  if (env.BREVO_API_KEY && env.BREVO_SENDER_EMAIL && inquiries[0].email) {
    const sent = await fetch('https://api.brevo.com/v3/smtp/email', { method: 'POST', headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({
      sender: { email: env.BREVO_SENDER_EMAIL, name: 'Haven & Vows' }, to: [{ email: inquiries[0].email, name: inquiries[0].customer_name }],
      subject: `Your Haven & Vows proposal ${proposalNumber}`,
      textContent: `Hello ${inquiries[0].customer_name},\n\nYour proposal is ready. Review the scope and agreement, then accept and pay securely here: ${proposalUrl}\n\nThis link is private. Proposal ${proposalNumber}.`
    }) });
    emailSent = sent.ok;
  }
  return json({ ok: true, proposalNumber, proposalUrl, emailSent, id: rows[0]?.id });
}
