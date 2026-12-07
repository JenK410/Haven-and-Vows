(() => {
  const money = value => value == null ? 'Custom quote' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(Number(value));
  const productMap = new Map();
  const renderProduct = product => {
    const card = document.querySelector(`[data-product-key="${CSS.escape(product.key)}"]`);
    if (!card) return;
    productMap.set(product.key, product);
    card.querySelector('h3').textContent = product.name;
    const productDescription = card.querySelector('[data-product-description]'); if (productDescription && product.description) productDescription.textContent = product.description;
    const price = card.querySelector('.tier-price');
    if (product.key === 'complete-wedding-planning-portal') {
      price.innerHTML = `${money(product.price)} <small>USD</small>`;
      const lastDay = product.promotionEndsAt ? new Date(product.promotionEndsAt).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' }) : '';
      card.querySelector('.tier-term').textContent = product.promotionActive ? `Introductory through ${lastDay} · ${money(product.regularPrice)} standard · one time` : `Standard price · ${money(product.regularPrice)} · one time`;
    } else {
      price.innerHTML = `${money(product.price)} <small>USD</small>`;
      card.querySelector('.tier-term').textContent = 'One-time package · subject to written service terms and availability';
    }
    if (Array.isArray(product.features) && product.features.length) {
      const list = card.querySelector('ul'); list.replaceChildren(...product.features.map(feature => { const li = document.createElement('li'); li.textContent = feature; return li; }));
    }
    if (product.key === 'complete-wedding-planning-portal') {
      const action = card.querySelector('.button');
      if (product.available) { action.href = '/client-portal/'; action.innerHTML = 'Continue to the client portal <span aria-hidden="true">↗</span>'; }
      else { action.href = '/?package=The%20Complete#contact'; action.innerHTML = 'Ask about The Complete <span aria-hidden="true">↗</span>'; }
      const note = document.querySelector('[data-checkout-status]');
      if (note) note.textContent = product.available
        ? 'The Complete is available for one-time purchase through the client portal. Review the linked terms and feature availability before checkout.'
        : 'Some tools are still being completed. We will confirm the available features and show purchase terms before accepting payment; online checkout is not open yet.';
    }
  };
  const renderService = service => {
    let matches = document.querySelectorAll(`[data-service-key="${CSS.escape(service.key)}"]`);
    if (!matches.length) { const isAddon = service.key.startsWith('addon-'); const container = document.querySelector(isAddon ? '#add-ons .rate-grid .rate-panel:last-child' : '#occasions .rate-grid .rate-panel'); if (container) { const row = document.createElement('div'); row.className='rate-row'; row.dataset.serviceKey=service.key; const titleNode=document.createElement('span'); titleNode.dataset.serviceTitle=''; const priceNode=document.createElement('strong'); priceNode.dataset.servicePrice=''; row.append(titleNode,priceNode); container.append(row); matches=[row]; } }
    matches.forEach(element => {
      const title = element.querySelector('[data-service-title]'); if (title) title.textContent = service.title;
      const summary = element.querySelector('[data-service-summary]'); if (summary) summary.textContent = service.summary;
      const price = element.querySelector('[data-service-price]');
      if (price) price.textContent = service.mode === 'quote' ? 'Custom quote' : service.mode === 'starting_at' ? `${money(service.price)}+` : money(service.price);
    });
  };
  fetch('/api/public-pricing', { cache: 'no-store' }).then(response => response.ok ? response.json() : null).then(data => {
    data?.products?.forEach(renderProduct);
    if (data?.services) {
      const published = new Set(data.services.map(item => item.key));
      document.querySelectorAll('[data-service-key]').forEach(element => { if (!published.has(element.dataset.serviceKey)) element.hidden = true; });
      data.services.forEach(renderService);
    }
  }).catch(() => {});
})();
