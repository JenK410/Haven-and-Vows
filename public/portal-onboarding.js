(() => {
  const money = (amount, currency = 'USD') => new Intl.NumberFormat(undefined, {
    style: 'currency', currency, maximumFractionDigits: 0
  }).format(Number(amount || 0));
  const text = (tag, value, className) => {
    const node = document.createElement(tag);
    node.textContent = value || '';
    if (className) node.className = className;
    return node;
  };
  const makeCard = (container, { name, price, description, features = [], badge, action, featured = false }) => {
    const card = document.createElement('article');
    card.className = 'onboarding-card' + (featured ? ' onboarding-card-featured' : '');
    if (badge) card.append(text('p', badge, 'onboarding-badge'));
    card.append(text('h4', name, 'onboarding-card-title'));
    card.append(text('p', price, 'onboarding-card-price'));
    if (description) card.append(text('p', description, 'onboarding-card-description'));
    if (features.length) {
      const list = document.createElement('ul');
      features.forEach((feature) => list.append(text('li', feature)));
      card.append(list);
    }
    if (action) card.append(action);
    container.append(card);
  };
  const inquiryLink = (label, value) => {
    const link = text('a', label, 'button onboarding-card-button');
    link.href = '/?service=' + encodeURIComponent(value) + '#contact';
    link.target = '_blank';
    link.rel = 'noopener';
    return link;
  };
  const displayRate = (item) => {
    if (item.mode === 'quote' || item.price == null) return 'Custom quote';
    const amount = money(item.price);
    return item.mode === 'starting_at' ? 'From ' + amount : amount;
  };
  const rateLine = (item, kind) => {
    const row = document.createElement('article');
    row.className = 'onboarding-rate';
    const copy = document.createElement('div');
    copy.append(text('h4', item.title, 'onboarding-rate-title'));
    if (item.summary || item.description) copy.append(text('p', item.summary || item.description));
    const price = text('p', displayRate(item), 'onboarding-rate-price');
    row.append(copy, price, inquiryLink(kind === 'addon' ? 'Request add-on' : 'Ask about this service', item.title));
    return row;
  };
  const render = async (isReturning = false) => {
    const status = document.getElementById('onboarding-pricing-status');
    const title = document.getElementById('onboarding-heading');
    const intro = document.querySelector('.onboarding-heading > p');
    title.textContent = isReturning ? 'Explore packages and additional options.' : 'Review every option before you begin.';
    intro.textContent = isReturning
      ? 'Compare planning tiers, professional services, special occasions, and add-ons at any time. Any service purchase is confirmed separately through written scope and secure checkout.'
      : 'Your wedding details are saved. Compare the free planner, one-time portal licenses, professional services, special occasions, and add-ons now. Nothing is purchased automatically.';
    const digital = document.getElementById('onboarding-digital');
    const professional = document.getElementById('onboarding-professional');
    const occasions = document.getElementById('onboarding-occasions');
    const addons = document.getElementById('onboarding-addons');
    digital.replaceChildren(); professional.replaceChildren(); occasions.replaceChildren(); addons.replaceChildren();
    const freeAction = document.createElement('button');
    freeAction.type = 'button';
    freeAction.className = 'button onboarding-card-button';
    freeAction.textContent = isReturning ? 'Back to your planning space' : 'Choose The Beginning · Free';
    freeAction.addEventListener('click', () => document.getElementById('onboarding-start-free').click());
    makeCard(digital, {
      name: 'The Beginning', price: 'Free',
      description: 'A calm place to start planning at your own pace.',
      features: ['Wedding basics and checklist', 'Starter budget', 'Guest list'],
      badge: 'NO PAYMENT REQUIRED',
      action: freeAction,
      featured: true
    });
    try {
      const response = await fetch('/api/public-pricing', { cache: 'no-store' });
      if (!response.ok) throw new Error('Pricing is temporarily unavailable.');
      const catalog = await response.json();
      const complete = (catalog.products || []).find((item) => item.key === 'complete-wedding-planning-portal');
      const concierge = (catalog.products || []).find((item) => item.key === 'concierge-wedding-planning');
      if (complete) {
        const price = complete.promotionActive && complete.promotionalPrice != null
          ? money(complete.promotionalPrice) + ' introductory (normally ' + money(complete.regularPrice) + ')'
          : money(complete.price ?? complete.regularPrice) + ' one-time';
        const action = complete.available
          ? (() => { const b = text('button', 'Choose Complete', 'button onboarding-card-button'); b.type = 'button'; b.addEventListener('click', () => document.getElementById('onboarding-pricing').dispatchEvent(new Event('pricing-onboarding:purchase'))); return b; })()
          : inquiryLink('Ask about Complete', 'Complete wedding planning portal');
        makeCard(digital, {
          name: complete.name, price, description: complete.description,
          features: complete.features || [],
          badge: complete.available ? 'ONE-TIME LICENSE' : 'COMING SOON · FREE START AVAILABLE',
          action
        });
      }
      if (concierge) makeCard(digital, {
        name: concierge.name,
        price: money(concierge.price ?? concierge.regularPrice) + ' starting price',
        description: concierge.description, features: concierge.features || [],
        badge: concierge.available ? 'CONSULTATION REQUIRED' : 'REQUEST DETAILS',
        action: inquiryLink('Request a consultation', 'Concierge planning')
      });
      const services = catalog.services || [];
      const professionalKeys = ['wedding-management', 'signature-planning', 'estate-planning'];
      services.filter((item) => professionalKeys.includes(item.key)).forEach((item) => {
        makeCard(professional, {
          name: item.title, price: item.price || 'Custom quote',
          description: item.summary || item.description, badge: 'PROFESSIONAL SERVICE',
          action: inquiryLink('Ask about this package', item.title)
        });
      });
      services.filter((item) => item.key.startsWith('addon-')).forEach((item) => addons.append(rateLine(item, 'addon')));
      services.filter((item) => !professionalKeys.includes(item.key) && !item.key.startsWith('addon-')).forEach((item) => occasions.append(rateLine(item, 'service')));
      status.textContent = 'Current published catalog · prices shown in ' + (catalog.currency || 'USD') + '. Professional services are confirmed by written proposal; no service is booked or charged from this screen.';
    } catch {
      status.textContent = 'Live pricing could not be loaded. The free option is ready; review the complete catalog in a new tab.';
      const link = text('a', 'View packages and services ↗', 'onboarding-fallback-link');
      link.href = '/packages/'; link.target = '_blank'; link.rel = 'noopener';
      status.append(' ', link);
    }
  };
  window.renderPortalOnboardingPricing = render;
})();
