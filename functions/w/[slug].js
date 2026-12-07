const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);

const response = (body, status = 200) => new Response(body, {
  status,
  headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    'Cache-Control': status === 200 ? 'public, max-age=60, s-maxage=300' : 'no-store'
  }
});

export async function onRequestGet({ params, env }) {
  const slug = String(params.slug || '').toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return response('Wedding page not found.', 404);
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return response('Wedding websites are temporarily unavailable.', 503);

  const query = new URLSearchParams({ select: 'slug,content,published_at', slug: `eq.${slug}`, is_current: 'eq.true', limit: '1' });
  const result = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/wedding_site_publications?${query}`, {
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Accept: 'application/json' }
  });
  if (!result.ok) return response('Wedding websites are temporarily unavailable.', 503);
  const [publication] = await result.json();
  if (!publication) return response('Wedding page not found.', 404);

  const content = publication.content || {};
  const names = escapeHtml(content.coupleNames || 'The happy couple');
  const heading = escapeHtml(content.headline || names);
  const date = escapeHtml(content.weddingDate || '');
  const location = escapeHtml(content.location || '');
  const story = escapeHtml(content.story || '');
  const dressCode = escapeHtml(content.dressCode || '');
  const schedule = Array.isArray(content.schedule) ? content.schedule : [];
  const faqs = Array.isArray(content.faqs) ? content.faqs : [];
  const accents = { ivory: '#fbf8f0', sky: '#e8f4f7', gold: '#b9914a' };
  const theme = accents[content.theme] ? content.theme : 'ivory';
  const scheduleHtml = schedule.length ? `<section><h2>The celebration</h2><div class="details">${schedule.map((item) => `<article><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.when)}</p><p>${escapeHtml(item.where)}</p></article>`).join('')}</div></section>` : '';
  const faqHtml = faqs.length ? `<section><h2>Good to know</h2>${faqs.map((item) => `<details><summary>${escapeHtml(item.question)}</summary><p>${escapeHtml(item.answer)}</p></details>`).join('')}</section>` : '';
  const storyHtml = story ? `<section><h2>A note from us</h2><p class="story">${story.replace(/\r?\n/g, '<br>')}</p></section>` : '';

  return response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="Wedding details for ${names}"><meta property="og:title" content="${heading}"><title>${heading} · Haven &amp; Vows</title><style>:root{color-scheme:light;--paper:${accents[theme]};--sky:#e7f2f5;--gold:${accents.gold};--ink:#263b3d;--muted:#687476}*{box-sizing:border-box}body{margin:0;background:#fff;color:var(--ink);font:16px/1.65 ui-sans-serif,system-ui,sans-serif}.hero{min-height:70vh;padding:5rem 1.5rem;display:grid;place-content:center;text-align:center;background:linear-gradient(180deg,var(--paper),white)}.brand{letter-spacing:.22em;text-transform:uppercase;font-size:.75rem;color:var(--gold)}h1,h2,h3{font-family:Georgia,'Times New Roman',serif;font-weight:400}h1{font-size:clamp(3rem,9vw,6.5rem);line-height:1.05;margin:1rem auto;max-width:950px}h2{font-size:2.2rem;text-align:center}p{color:var(--muted)}.meta{font-size:1.08rem}.pill{display:inline-block;margin:1.5rem auto 0;padding:.65rem 1.4rem;border:1px solid var(--gold);border-radius:99px;color:var(--ink)}main{max-width:900px;margin:auto;padding:1rem 1.5rem 5rem}section{padding:3rem 0;border-bottom:1px solid #e8e5dd}.story{max-width:680px;margin:auto;white-space:normal;text-align:center;font-size:1.08rem}.details{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:1rem}.details article{padding:1.4rem;background:var(--sky);border-radius:14px}details{padding:1rem;border-bottom:1px solid #e7e5df}summary{cursor:pointer}footer{text-align:center;padding:2rem;color:var(--muted);font-size:.8rem}</style></head><body><header class="hero"><p class="brand">Haven &amp; Vows</p><h1>${heading}</h1><p class="meta">${[date, location].filter(Boolean).join(' · ')}</p>${dressCode ? `<span class="pill">Attire · ${dressCode}</span>` : ''}</header><main>${storyHtml}${scheduleHtml}${faqHtml}</main><footer>Wedding details shared by ${names}<br>Made with Haven &amp; Vows</footer></body></html>`);
}
