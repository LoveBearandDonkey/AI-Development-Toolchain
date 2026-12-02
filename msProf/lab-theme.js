(() => {
  'use strict';

  const root = document.documentElement;
  const storageKey = 'msprof-lab-theme';

  try {
    if (localStorage.getItem(storageKey) === 'calc') root.dataset.msTheme = 'calc';
  } catch {
    // Storage can be disabled when the page is opened as a local file.
  }

  document.addEventListener('DOMContentLoaded', () => {
    const picker = document.querySelector('.lab-theme-picker');
    const syncPicker = () => {
      picker.querySelector(`input[value="${root.dataset.msTheme}"]`).checked = true;
    };
    syncPicker();
    window.addEventListener('pageshow', syncPicker);

    picker.addEventListener('change', event => {
      const theme = event.target.value;
      root.dataset.msTheme = theme;
      try {
        localStorage.setItem(storageKey, theme);
      } catch {
        // The current page can still switch themes without storage.
      }
    });
  });
})();
