(() => {
  const select = document.querySelector('#inquiry-form select[name="service"]');
  if (!select) return;
  const requestedService = new URLSearchParams(location.search).get('service');
  const requestedPackage = new URLSearchParams(location.search).get('package');
  fetch('/api/public-pricing', { cache: 'no-store' }).then(response => response.ok ? response.json() : null).then(data => {
    const rows = (data?.services || []).filter(item => ![...select.options].some(option => option.value === item.title));
    if (rows.length) {
      const group = document.createElement('optgroup'); group.label = 'Current service listings';
      rows.forEach(item => { const option = document.createElement('option'); option.value = item.title; option.textContent = item.title; group.append(option); });
      select.append(group);
    }
    if (requestedService) {
      const option = [...select.options].find(item => item.value.toLowerCase() === requestedService.toLowerCase() || item.textContent.toLowerCase() === requestedService.toLowerCase());
      if (option) select.value = option.value;
    }
    if (requestedPackage) {
      const field = document.querySelector('#inquiry-form select[name="package"]');
      if (field) {
        const option = [...field.options].find(item => item.value.toLowerCase() === requestedPackage.toLowerCase() || item.textContent.toLowerCase() === requestedPackage.toLowerCase());
        if (option) field.value = option.value;
      }
    }
  }).catch(() => {});
})();
