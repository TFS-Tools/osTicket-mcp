(function () {
  function parseCatalog(node) {
    const raw = node.getAttribute('data-catalog') || '[]';
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function fillSelect(select, options, selected) {
    select.replaceChildren();
    for (const option of options) {
      const el = document.createElement('option');
      el.value = option.value;
      el.textContent = option.label;
      if (option.value === selected) {
        el.selected = true;
      }
      select.append(el);
    }
  }

  function bindPicker(root) {
    const family = root.querySelector('[data-model-family]');
    const effort = root.querySelector('[data-model-effort]');
    const slug = root.querySelector('[data-model-slug]');
    if (
      !(family instanceof HTMLSelectElement) ||
      !(effort instanceof HTMLSelectElement) ||
      !(slug instanceof HTMLInputElement)
    ) {
      return;
    }
    const families = parseCatalog(root);
    const optional = root.getAttribute('data-optional') === 'true';

    function currentFamily() {
      return families.find((item) => item.id === family.value) || null;
    }

    function syncEffort(preferred) {
      const item = currentFamily();
      const options = (item ? item.efforts : []).map((entry) => ({
        value: entry.id,
        label: entry.label
      }));
      const selected =
        options.some((entry) => entry.value === preferred) ? preferred : options[0]?.value || '';
      fillSelect(effort, options, selected);
      effort.disabled = !item || options.length === 0;
      const chosen = item?.efforts.find((entry) => entry.id === effort.value);
      slug.value = chosen?.slug || '';
    }

    family.addEventListener('change', () => {
      syncEffort('');
    });
    effort.addEventListener('change', () => {
      const item = currentFamily();
      const chosen = item?.efforts.find((entry) => entry.id === effort.value);
      slug.value = chosen?.slug || '';
    });

    if (optional && !family.value) {
      effort.disabled = true;
      slug.value = '';
    } else {
      syncEffort(effort.value);
    }
  }

  function bindAllowed(root) {
    const all = root.querySelector('[name="llm_allowed_all"]');
    const boxes = Array.from(root.querySelectorAll('[name="llm_allowed_family"]')).filter(
      (node) => node instanceof HTMLInputElement
    );
    const list = root.querySelector('.model-allow-groups');
    if (!(all instanceof HTMLInputElement)) {
      return;
    }
    function sync() {
      if (list instanceof HTMLElement) {
        list.classList.toggle('is-all', all.checked);
      }
      boxes.forEach((box) => {
        if (box instanceof HTMLInputElement) {
          box.disabled = all.checked || box.hasAttribute('data-allowed-default');
        }
      });
    }
    all.addEventListener('change', sync);
    root.querySelector('[data-allowed-all]')?.addEventListener('click', () => {
      all.checked = false;
      boxes.forEach((box) => {
        if (box instanceof HTMLInputElement) {
          box.checked = true;
        }
      });
      sync();
    });
    root.querySelector('[data-allowed-none]')?.addEventListener('click', () => {
      all.checked = false;
      boxes.forEach((box) => {
        if (box instanceof HTMLInputElement) {
          box.checked = box.hasAttribute('data-allowed-default');
        }
      });
      sync();
    });
    root.querySelectorAll('[data-allowed-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        all.checked = false;
        const ids = new Set(
          (btn.getAttribute('data-ids') || '')
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean)
        );
        boxes.forEach((box) => {
          if (box instanceof HTMLInputElement) {
            box.checked = ids.has(box.value) || box.hasAttribute('data-allowed-default');
          }
        });
        sync();
      });
    });
    sync();
  }

  function init() {
    document.querySelectorAll('[data-model-picker]').forEach((node) => {
      if (node instanceof HTMLElement && !node.dataset.pickerBound) {
        node.dataset.pickerBound = '1';
        bindPicker(node);
      }
    });
    document.querySelectorAll('[data-allowed-models]').forEach((node) => {
      if (node instanceof HTMLElement && !node.dataset.allowedBound) {
        node.dataset.allowedBound = '1';
        bindAllowed(node);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
