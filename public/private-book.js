(() => {
  const logo = document.querySelector('.header-inner .brand');
  if (!logo) return;
  const panel = document.createElement('section');
  panel.id = 'private-wedding-book';
  panel.className = 'private-book-panel';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Private wedding book');
  const bar = document.createElement('div');
  bar.className = 'private-book-bar';
  const label = document.createElement('span');
  label.textContent = 'Private wedding book';
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'Close book';
  bar.append(label, close);
  const frame = document.createElement('iframe');
  frame.title = 'Password protected wedding book';
  frame.referrerPolicy = 'no-referrer';
  panel.append(bar, frame);
  const header = document.querySelector('.site-header');
  header.insertAdjacentElement('afterend', panel);
  logo.setAttribute('aria-controls', panel.id);
  logo.setAttribute('aria-expanded', 'false');
  const bookPath = '/Arturo&Jennifer';
  const atBookPath = () => {
    try { return decodeURIComponent(location.pathname).replace(/\/$/, '').toLowerCase() === bookPath.toLowerCase(); }
    catch { return false; }
  };
  const toggle = (open) => {
    panel.hidden = !open;
    logo.setAttribute('aria-expanded', String(open));
    if (open) {
      if (!frame.hasAttribute('src')) frame.src = 'https://jennifer-wedding-planner-2031.jenniferkolar410.chatgpt.site/';
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      close.focus({ preventScroll: true });
    } else {
      logo.focus({ preventScroll: true });
    }
  };
  logo.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const open = panel.hidden;
    if (open && !atBookPath()) history.pushState({ privateBook: true }, '', bookPath);
    else if (!open && atBookPath()) history.pushState({}, '', '/');
    toggle(open);
  });
  close.addEventListener('click', () => {
    if (atBookPath()) history.pushState({}, '', '/');
    toggle(false);
  });
  window.addEventListener('popstate', () => toggle(atBookPath()));
  if (atBookPath()) toggle(true);
})();
