/* Use each embedded page's native theme controls without altering its saved preference. */
(() => {
  'use strict';
  const updateMessage = 'insightchat:webview-theme';
  const readyMessage = 'insightchat:webview-theme-ready';
  const themes = ['calc', 'infinite', 'chase'];
  const adapters = {
    precision: {key:'theme', toggle:'#themeBtn'},
    timeline: {key:'theme', toggle:'#theme', nested:'#model-graph'},
    monitoring: {key:'theme', toggle:'#themeToggle'},
    mindspeed: {key:'theme', toggle:'#themeToggle', event:'cro:theme'},
    constraint: {key:'theme', event:'constraint-lens-theme'},
    fsdp: {key:'msTheme', choices:'input[name="strategy-theme"]', nativeThemes:true},
    inference: {key:'msTheme', choices:'.modeling-theme-picker input', event:'modeling:theme-change'},
  };
  const defaults = new WeakMap();
  function syncTimelineGraph(frame, theme) {
    const root = frame?.contentDocument?.documentElement;
    if (root) root.dataset.theme = theme;
    frame?.contentWindow?.postMessage({type:'pto-preview-theme', theme}, '*');
  }

  function apply(doc, kind, themeId) {
    const adapter = adapters[kind];
    const root = doc.documentElement;
    const current = root?.dataset[adapter.key];
    if (!current) return;
    if (!defaults.has(doc) || !themeId && !defaults.get(doc).overridden) {
      defaults.set(doc, {theme:current, overridden:false});
    }
    const original = defaults.get(doc);
    const mode = themeId === 'chase' ? 'dark' : 'light';
    const adaptedTheme = adapter.key === 'theme' ? mode : mode === 'dark' ? 'chase' : 'calc';
    const theme = themeId ? (adapter.nativeThemes ? themeId : adaptedTheme) : original.theme;
    original.overridden = Boolean(themeId);
    if (current === theme) return;

    // The native handlers also update canvas, nested graphs and workbench widgets.
    const toggle = adapter.toggle && doc.querySelector(adapter.toggle);
    if (toggle) {
      toggle.click();
      if (root.dataset[adapter.key] === theme) return;
    }
    root.dataset[adapter.key] = theme;
    if(kind === 'mindspeed') doc.body.dataset.theme = theme;
    if(adapter.nested) syncTimelineGraph(doc.querySelector(adapter.nested), theme);
    if (adapter.choices) {
      for (const choice of doc.querySelectorAll(adapter.choices)) choice.checked = choice.value === theme;
    }
    if (kind === 'constraint') {
      for (const choice of doc.querySelectorAll('[data-theme-choice]')) {
        choice.setAttribute('aria-pressed', String(choice.dataset.themeChoice === theme));
      }
    }
    if (adapter.event) doc.dispatchEvent(new CustomEvent(adapter.event, {detail:{theme}}));
  }

  // Published pages adapted into data documents have an opaque origin. Install
  // the receiver in those documents and in the local cross-origin MCP bridge.
  const embeddedKind = document.currentScript?.dataset.webviewTheme;
  if (embeddedKind && Object.hasOwn(adapters, embeddedKind) && window.parent !== window) {
    if (embeddedKind === 'timeline') {
      const graph = document.querySelector(adapters.timeline.nested);
      const syncGraph = () => syncTimelineGraph(graph, document.documentElement.dataset.theme);
      graph?.addEventListener('load', syncGraph);
      window.addEventListener('message', event => {
        if (event.source === graph?.contentWindow && event.data?.type === 'csa-operator-ready') syncGraph();
      });
    }
    window.addEventListener('message', event => {
      if (event.source !== window.parent || event.data?.type !== updateMessage) return;
      const {themeId} = event.data;
      if (themeId === null || themes.includes(themeId)) apply(document, embeddedKind, themeId);
    });
    window.parent.postMessage({type:readyMessage}, '*');
    return;
  }

  let clientTheme = null;
  const registered = new WeakMap();
  const embeddedScript = document.currentScript.src;
  function sync(frame) {
    const kind = registered.get(frame);
    if (!kind || !frame.isConnected) return;
    const ideTheme = document.documentElement.dataset.theme === 'dark' ? 'chase' : 'calc';
    const themeId = clientTheme ?? (kind === 'fsdp' ? ideTheme : null);
    try {
      const doc = frame.contentDocument;
      if (doc && doc.URL !== 'about:blank' && doc.readyState !== 'loading') {
        apply(doc, kind, themeId);
        return;
      }
    } catch (_) {
      // An opaque or cross-origin iframe uses the installed receiver.
    }
    if (frame.getAttribute('src')?.startsWith('data:')) {
      frame.contentWindow?.postMessage({type:updateMessage, themeId}, '*');
    } else if (kind === 'mindspeed') {
      const src = new URL(frame.src, document.baseURI);
      if (src.origin !== location.origin && src.pathname === '/demo/mindspeed/workbench.html') {
        frame.contentWindow?.postMessage({type:updateMessage, themeId}, src.origin);
      }
    }
  }
  window.addEventListener('message', event => {
    if (event.data?.type !== readyMessage) return;
    const frame = [...document.querySelectorAll('iframe')].find(item=>registered.has(item) && item.contentWindow===event.source);
    if (frame) sync(frame);
  });

  function syncRegisteredFrames() {
    for (const frame of document.querySelectorAll('iframe')) sync(frame);
  }
  new MutationObserver(syncRegisteredFrames).observe(document.documentElement, {attributeFilter:['data-theme']});

  window.MS_WEBVIEW_THEME = Object.freeze({
    register(frame,kind) {
      if (registered.has(frame)) return sync(frame);
      registered.set(frame,kind);
      frame.addEventListener('load',()=>sync(frame));
      sync(frame);
    },
    set(value) {
      clientTheme = themes.includes(value) ? value : null;
      syncRegisteredFrames();
    },
    script(kind) {
      return `<script src="${embeddedScript}" data-webview-theme="${kind}"></script>`;
    },
  });
})();
