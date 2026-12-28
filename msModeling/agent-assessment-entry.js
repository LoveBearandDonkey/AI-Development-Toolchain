(() => {
  'use strict';

  const button = document.getElementById('assessment-agent-toggle');
  const frame = document.getElementById('assessment-agent-frame');
  const tabs = document.querySelector('.flow-tabs');
  const tool = document.querySelector('main.page');
  const views = { 1: 'assessment', 3: 'report', 7: 'comparison' };
  let session = { active: false, view: 'assessment', hasResults: false };

  function post(message) {
    frame.contentWindow?.postMessage(message, '*');
  }

  function syncTheme() {
    post({ type: 'msmodeling-agent-theme', theme: document.documentElement.dataset.msTheme });
  }

  function syncView() {
    const showPreview = !frame.hidden && session.active;
    document.body.toggleAttribute('data-agent-open', !frame.hidden);
    document.body.toggleAttribute('data-agent-preview', showPreview);
    if (tool) tool.inert = showPreview;
    for (const link of tabs.querySelectorAll('[data-flow-step]')) {
      link.toggleAttribute('data-agent-current', showPreview && views[link.dataset.flowStep] === session.view);
    }
  }

  function setOpen(isOpen) {
    if (isOpen && !frame.hasAttribute('src')) frame.src = 'agent-assessment-workspace.html?embedded';
    frame.hidden = !isOpen;
    button.setAttribute('aria-expanded', String(isOpen));
    syncView();
    if (isOpen) syncTheme();
    else button.focus();
  }

  button.addEventListener('click', () => setOpen(frame.hidden));
  frame.addEventListener('load', syncTheme);
  document.addEventListener('modeling:theme-change', syncTheme);
  window.addEventListener('message', event => {
    if (event.source !== frame.contentWindow) return;
    if (event.data?.type === 'msmodeling-agent-close') setOpen(false);
    if (event.data?.type === 'msmodeling-agent-view') {
      session = event.data;
      syncView();
    }
  });

  tabs.addEventListener('click', event => {
    if (frame.hidden || !session.active) return;
    const tab = event.target.closest('[data-flow-step]');
    if (!tab) return;
    const view = views[tab.dataset.flowStep];
    if (!view) {
      setOpen(false);
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (view === 'assessment' || session.hasResults) post({ type: 'msmodeling-agent-navigate', view });
  }, true);
})();
