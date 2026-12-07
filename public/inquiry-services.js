(() => {
  const select = document.querySelector('#inquiry-form select[name="service"]');
  if (!select) return;
  fetch('/api/public-pricing', { cache: 'no-store' }).then(response => response.ok ? response.json() : null).then(data => {
    const rows = (data?.services || []).filter(item => ![...select.options].some(option => option.value === item.title));
    if (!rows.length) return;
    const group = document.createElement('optgroup'); group.label = 'Current service listings';
    rows.forEach(item => { const option = document.createElement('option'); option.value = item.title; option.textContent = item.title; group.append(option); });
    select.append(group);
  }).catch(() => {});
})();
