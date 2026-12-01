(() => {
  const root = document.documentElement;
  const storageKey = 'msmodeling.theme';
  const defaultTheme = root.dataset.msTheme === 'chase' ? 'chase' : 'calc';
  const normalizeTheme = value => value === 'calc' || value === 'chase' ? value : defaultTheme;
  let choices = [];

  function applyTheme(value) {
    const theme = normalizeTheme(value);
    const changed = root.dataset.msTheme !== theme;
    root.dataset.msTheme = theme;
    for (const choice of choices) choice.checked = choice.value === theme;
    if (changed) document.dispatchEvent(new Event('modeling:theme-change'));
  }

  try {
    applyTheme(localStorage.getItem(storageKey));
  } catch {
    applyTheme(root.dataset.msTheme);
  }

  document.addEventListener('DOMContentLoaded', () => {
    const picker = document.querySelector('.modeling-theme-picker');
    choices = picker.querySelectorAll('input');
    applyTheme(root.dataset.msTheme);
    picker.addEventListener('change', event => {
      applyTheme(event.target.value);
      try {
        localStorage.setItem(storageKey, root.dataset.msTheme);
      } catch {
        // The current page still supports switching when browser storage is unavailable.
      }
    });
  });

  window.addEventListener('storage', event => {
    if (event.key === storageKey || event.key === null) applyTheme(event.newValue);
  });
})();
