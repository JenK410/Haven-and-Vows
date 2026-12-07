const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);

const html = (body, status = 200) => new Response(body, {
  status,
  headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
  }
});

const digestToken = async (token) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
};

export async function onRequestGet({ request, params, env }) {
  const token = String(params.token || '');
  if (!/^[a-f0-9]{64}$/.test(token)) return html('This RSVP link is invalid or expired.', 404);
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return html('RSVP is temporarily unavailable.', 503);
  const result = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/get_guest_invitation`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_token_hash: await digestToken(token) })
  });
  if (!result.ok) return html('RSVP is temporarily unavailable.', 503);
  const invite = await result.json();
  if (!invite) return html('This RSVP link is invalid or expired.', 404);
  const url = new URL(request.url);
  const submitted = url.searchParams.get('submitted') === '1';
  const alreadyReplied = invite.response && invite.response !== 'pending';
  const notice = submitted
    ? '<p class="success" role="status">Thank you. Your response has been recorded.</p>'
    : alreadyReplied
      ? `<p class="note" role="status">Your current response is ${escapeHtml(invite.response)}. You can update it below.</p>`
      : '';
  const heading = `RSVP for ${escapeHtml(invite.couple_names || 'the celebration')}`;
  const weddingDetails = [invite.wedding_date, invite.location].filter(Boolean).map(escapeHtml).join(' · ');
  const meal = escapeHtml(invite.meal_choice || '');

  return html(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${heading} · Haven &amp; Vows</title><style>*{box-sizing:border-box}body{margin:0;background:#f8f6f0;color:#303b39;font:16px/1.6 system-ui,sans-serif}.wrap{max-width:620px;margin:6vh auto;padding:30px 20px}.card{background:#fffefa;border:1px solid #dedbd2;padding:clamp(24px,6vw,48px)}.brand{text-align:center;color:#aa894b;font-size:11px;letter-spacing:2px;text-transform:uppercase}h1,h2{font-family:Georgia,serif;font-weight:400;text-align:center}h1{font-size:clamp(32px,8vw,48px);line-height:1.15}h2{font-size:24px}.details{text-align:center;color:#68736c}.note,.success{padding:13px;background:#edf3ee}.success{border-left:3px solid #738c77}.field{display:grid;gap:5px;margin:14px 0;font-size:13px}.field input,.field select,.field textarea{width:100%;padding:12px;border:1px solid #d7d4ca;background:white;font:inherit}.options{display:flex;gap:14px;flex-wrap:wrap;padding:8px 0}.options label{display:flex;align-items:center;gap:7px}.submit{width:100%;min-height:48px;border:0;background:#465448;color:white;font-weight:600;cursor:pointer}footer{text-align:center;color:#74796f;font-size:12px;padding:22px}</style></head><body><main class="wrap"><section class="card"><p class="brand">Haven &amp; Vows · Guest RSVP</p><h1>${heading}</h1><p class="details">For ${escapeHtml(invite.guest_name || 'you')}${weddingDetails ? ` · ${weddingDetails}` : ''}</p>${notice}<form method="post" action="/api/submit-rsvp"><input type="hidden" name="token" value="${token}"><fieldset class="field"><legend>Will you attend?</legend><div class="options"><label><input type="radio" name="response" value="accepted" required ${invite.response === 'accepted' ? 'checked' : ''}> Joyfully accepts</label><label><input type="radio" name="response" value="declined" required ${invite.response === 'declined' ? 'checked' : ''}> Regretfully declines</label></div></fieldset><label class="field">Meal preference<select name="meal"><option value="">Choose if needed</option><option ${meal === 'standard' ? 'selected' : ''} value="standard">Standard</option><option ${meal === 'vegetarian' ? 'selected' : ''} value="vegetarian">Vegetarian</option><option ${meal === 'vegan' ? 'selected' : ''} value="vegan">Vegan</option><option ${meal === 'other' ? 'selected' : ''} value="other">Other</option></select></label><label class="field">Dietary needs<textarea name="dietary" maxlength="1000" rows="3"></textarea></label><label class="field">Accessibility requests<textarea name="accessibility" maxlength="1000" rows="3"></textarea></label><button class="submit" type="submit">Send my response</button></form></section><footer>Your personal invitation link is private. Haven &amp; Vows will not ask you to create an account.</footer></main></body></html>`);
}
