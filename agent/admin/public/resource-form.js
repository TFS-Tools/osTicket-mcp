(function () {
  function syncKindFields() {
    const select = document.getElementById('resource-kind');
    if (!(select instanceof HTMLSelectElement)) {
      return;
    }
    const kind = select.value;
    document.querySelectorAll('[data-kinds]').forEach((node) => {
      if (!(node instanceof HTMLElement)) {
        return;
      }
      const kinds = (node.getAttribute('data-kinds') || '').split(/\s+/).filter(Boolean);
      const show = kinds.length === 0 || kinds.includes(kind);
      node.hidden = !show;
      node.querySelectorAll('input, textarea, select').forEach((field) => {
        if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) {
          field.disabled = !show;
        }
      });
    });
  }
  document.getElementById('resource-kind')?.addEventListener('change', syncKindFields);
  syncKindFields();
})();
