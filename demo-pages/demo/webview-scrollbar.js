/* MS Tools overlay scrollbar geometry for existing document and shadow-DOM scrollers. */
(() => {
  const root = document.scrollingElement;
  const lab = document.querySelector('strategy-lab');
  const scriptUrl = document.currentScript?.src;
  const preset = document.currentScript?.dataset.scrollbars;
  const agentFrame = preset === 'agent' ? document.getElementById('agentClient') : null;
  const agentTask = preset === 'agent-task';
  const hoverOnly = Boolean(agentFrame || agentTask);
  const panels = {
    agent: '#agentTopics,#agentTopicList,#chatMessages,#editorWebviews,.wzh-code-review .pto-ide-frame__pane-body,.wzh-code-diff-body',
    'agent-task': '',
    training: '#timeline-viewport,.event-popover',
    precision: [
      '.term-body', '.codeblock', '.drill-right', '.fmt-scroll', '.vtabs', '.gridwrap',
      '.modal-b', '.mcli', '.gsearch-menu', '.op-scroll', '.op-tabbody',
      '.mb-body', '.mp-wrap', '.mx-wrap', '.cm-b', '.bc-body', '.rp-body', '.opd-b',
      '.rl-view', '.rl-ev-b', '.rl-scroll', '.mig-scroll', '.drill-scroll',
      '.mig-arch-insp-b', '.algo-drawer-b', '#launcher', '.cfg-body', '[style*="overflow-x:auto"]',
    ].join(','),
    'precision-graph': '.detail-body,.legend,.nav-pill-menu,.nav-timeline-wrap,.cf-columns,.flow-viewport,.pto-model-graphviz-code-surface,.opv-code,.opv-node-popover-body pre,.opv-node-popover-body code',
  }[preset] ?? '#croBoard,.crop-left__body,.crop-right__body,.cro-import__body,.cro-import__report,.mcp-missing-pane,#draft-task';
  const axes = preset ? ['vertical', 'horizontal'] : ['vertical'];
  const viewportStyle = `
    [data-webview-scroller] { scrollbar-width:none !important; scrollbar-gutter:auto !important }
    [data-webview-scroller]::-webkit-scrollbar { display:none !important; width:0; height:0 }
  `;
  if (!root || (preset === 'agent' && !agentFrame) || document.head.querySelector('[data-webview-scroll-style]')) return;

  function style(container, css) {
    const element = document.createElement('style');
    element.dataset.webviewScrollStyle = '';
    element.textContent = css;
    container.append(element);
  }
  style(document.head, viewportStyle + `
    .webview-scroll-track { position:fixed; z-index:20; opacity:0; pointer-events:none }
    .agent-client > .webview-scroll-track { position:absolute }
    .webview-scroll-track.is-visible { opacity:1 }
    .webview-scroll-track[data-axis="vertical"] { width:8px }
    .webview-scroll-track[data-axis="horizontal"] { height:8px }
    .webview-scroll-track[data-axis="vertical"] .webview-scroll-thumb { left:1px; width:6px }
    .webview-scroll-track[data-axis="horizontal"] .webview-scroll-thumb { top:1px; height:6px }
    .webview-scroll-thumb { position:absolute; border-radius:6px;
      background:color-mix(in srgb,var(--divider-strong,var(--border-strong,currentColor)) 72%,transparent) }
    .webview-scroll-thumb[data-draggable] { background:var(--divider-strong,var(--border-strong,currentColor)) }
    .webview-scroll-track.is-visible .webview-scroll-thumb[data-draggable] { pointer-events:auto; touch-action:none }
    .webview-scroll-thumb[data-draggable]:hover,
    .webview-scroll-thumb[data-draggable]:active { background:var(--foreground-muted,currentColor) }
    @media(prefers-reduced-motion:no-preference) { .webview-scroll-track { transition:opacity 160ms ease-out } }
  `);

  if (preset === 'precision') {
    function installInGraph(frame) {
      const graph = frame.contentDocument;
      if (graph?.URL !== 'about:srcdoc' || graph.head.querySelector('[data-scrollbars="precision-graph"]')) return;
      const script = graph.createElement('script');
      script.src = scriptUrl;
      script.dataset.scrollbars = 'precision-graph';
      graph.head.append(script);
    }
    document.addEventListener('load', ({target}) => {
      if (target.matches?.('iframe[srcdoc]')) installInGraph(target);
    }, true);
    document.querySelectorAll('iframe[srcdoc]').forEach(installInGraph);
  }

  const bars = new Map();
  let frame = 0;
  function schedule() {
    if (!frame) frame = requestAnimationFrame(refresh);
  }
  const resize = new ResizeObserver(schedule);
  const scope = agentFrame || document.body;
  resize.observe(scope);
  const changes = new MutationObserver(schedule);
  changes.observe(scope, {childList:true, subtree:true, attributeFilter:agentFrame ? ['inert'] : undefined});
  if (agentTask) changes.observe(root, {attributeFilter:['data-agent-theme']});
  let shadow;

  function attach(viewport) {
    const events = new AbortController();
    const portal = agentFrame || viewport.closest('.cro-import,dialog,.event-popover,.modal') || document.body;
    viewport.dataset.webviewScroller = '';
    resize.observe(viewport);
    const extent = preset && viewport !== root ? viewport.firstElementChild : null;
    if (extent) resize.observe(extent);

    let timer, hovering = false, dragging = false;
    const {signal} = events;
    const tracks = axes.map(axis => {
      const track = document.createElement('div');
      const thumb = document.createElement('div');
      track.className = 'webview-scroll-track';
      track.dataset.axis = axis;
      track.hidden = true;
      track.setAttribute('aria-hidden', 'true');
      thumb.className = 'webview-scroll-thumb';
      track.append(thumb);
      portal.append(track);
      if (preset) {
        thumb.dataset.draggable = '';
        let drag;
        const vertical = axis === 'vertical';
        const offset = vertical ? 'scrollTop' : 'scrollLeft';
        const coordinate = vertical ? 'clientY' : 'clientX';
        thumb.addEventListener('pointerdown', event => {
          if (event.button !== 0) return;
          event.preventDefault();
          const travel = vertical ? track.clientHeight - thumb.offsetHeight : track.clientWidth - thumb.offsetWidth;
          const range = vertical ? viewport.scrollHeight - viewport.clientHeight : viewport.scrollWidth - viewport.clientWidth;
          if (travel <= 0 || range <= 0) return;
          drag = {id:event.pointerId, start:event[coordinate], scroll:viewport[offset], ratio:range/travel};
          dragging = true;
          thumb.setPointerCapture(event.pointerId);
          reveal();
        }, {signal});
        thumb.addEventListener('pointermove', event => {
          if (drag?.id === event.pointerId) viewport[offset] = drag.scroll + (event[coordinate] - drag.start) * drag.ratio;
        }, {signal});
        thumb.addEventListener('lostpointercapture', () => {
          drag = null;
          dragging = false;
          if (hoverOnly && !hovering && !thumb.matches(':hover')) setVisible(false);
          else reveal();
        }, {signal});
        thumb.addEventListener('pointerenter', reveal, {signal});
      }
      return {axis, track, thumb};
    });
    function setVisible(visible) {
      for (const {track} of tracks) track.classList.toggle('is-visible', visible);
    }
    function reveal() {
      setVisible(true);
      schedule();
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!hovering && !dragging && !tracks.some(({thumb}) => thumb.matches(':hover'))) setVisible(false);
      }, 800);
    }
    (viewport === root ? window : viewport).addEventListener('scroll', () => {
      if (!hoverOnly || hovering || dragging || viewport.matches(':focus-within') || !matchMedia('(hover: hover)').matches) reveal();
      else schedule();
    }, {signal, passive:true});
    viewport.addEventListener('pointerenter', () => { hovering = true; reveal(); }, {signal});
    viewport.addEventListener('pointerleave', ({relatedTarget}) => {
      hovering = false;
      if (hoverOnly) {
        if (!dragging && !tracks.some(({thumb}) => thumb === relatedTarget)) setVisible(false);
      } else if (preset) reveal();
      else setVisible(false);
    }, {signal});
    for (const {thumb} of tracks) {
      if (preset) thumb.addEventListener('pointerleave', () => {
        if (hoverOnly && !hovering && !dragging) setVisible(false);
        else reveal();
      }, {signal});
    }
    bars.set(viewport, {tracks, dispose:() => {
      events.abort();
      clearTimeout(timer);
      resize.unobserve(viewport);
      if (extent) resize.unobserve(extent);
      for (const {track} of tracks) track.remove();
      delete viewport.dataset.webviewScroller;
    }});
  }

  function refresh() {
    frame = 0;
    if (lab?.shadowRoot && !shadow) {
      shadow = lab.shadowRoot;
      changes.observe(shadow, {childList:true, subtree:true});
    }
    if (shadow && !shadow.querySelector('[data-webview-scroll-style]')) style(shadow, viewportStyle);
    const viewports = new Set();
    if (!agentFrame && (!agentTask || root.hasAttribute('data-agent-theme'))) viewports.add(root);
    if (panels) {
      const container = agentFrame || document;
      for (const viewport of container.querySelectorAll(panels)) viewports.add(viewport);
    }
    for (const viewport of shadow?.querySelectorAll('.live-capacity-panel .live-capacity-scroll') || []) viewports.add(viewport);
    const agentBounds = agentFrame?.getBoundingClientRect();
    const originX = agentBounds ? agentBounds.left + agentFrame.clientLeft : 0;
    const originY = agentBounds ? agentBounds.top + agentFrame.clientTop : 0;
    for (const [viewport, bar] of bars) {
      if (!viewports.has(viewport) || bar.tracks.some(({track}) => !track.isConnected)) {
        bar.dispose();
        bars.delete(viewport);
      }
    }
    for (const viewport of viewports) {
      if (!bars.has(viewport)) attach(viewport);
      const {tracks} = bars.get(viewport);
      const isRoot = viewport === root;
      const overflow = getComputedStyle(isRoot ? document.body : viewport);
      const rect = viewport.getBoundingClientRect();
      const x = isRoot ? 0 : rect.left + viewport.clientLeft;
      const y = isRoot ? 0 : rect.top + viewport.clientTop;
      // The history list scrolls inside the sidebar when the drawer itself also overflows.
      const clip = agentFrame && viewport.id === 'agentTopicList' ? viewport.parentElement.getBoundingClientRect() : agentBounds;
      const left = Math.max(0, x, clip?.left ?? 0), top = Math.max(0, y, clip?.top ?? 0);
      const right = Math.min(root.clientWidth, x + viewport.clientWidth, clip?.right ?? Infinity);
      const bottom = Math.min(root.clientHeight, y + viewport.clientHeight, clip?.bottom ?? Infinity);
      const inactive = agentFrame && (Boolean(viewport.closest('[inert]')) || overflow.visibility === 'hidden');
      for (const {axis, track, thumb} of tracks) {
        const vertical = axis === 'vertical';
        const client = vertical ? viewport.clientHeight : viewport.clientWidth;
        const total = vertical ? viewport.scrollHeight : viewport.scrollWidth;
        const range = total - client;
        const overflowMode = vertical ? overflow.overflowY : overflow.overflowX;
        const scrollable = isRoot ? overflowMode !== 'hidden' && overflowMode !== 'clip' : /auto|scroll|overlay/.test(overflowMode);
        const length = vertical ? bottom - top : right - left;
        track.hidden = inactive || !scrollable || right - left <= 1 || bottom - top <= 1 || range <= 1;
        if (track.hidden) continue;

        const size = Math.min(length, Math.max(28, length * client / total));
        const offset = vertical ? viewport.scrollTop : viewport.scrollLeft;
        const progress = Math.min(1, Math.max(0, offset / range));
        const dimension = vertical ? 'height' : 'width';
        track.style.top = `${(vertical ? top : bottom - 8) - originY}px`;
        track.style.left = `${(vertical ? right - 8 : left) - originX}px`;
        track.style[dimension] = `${length}px`;
        thumb.style[dimension] = `${size}px`;
        thumb.style[vertical ? 'top' : 'left'] = `${(length - size) * progress}px`;
      }
    }
  }
  window.addEventListener('resize', schedule);
  window.addEventListener('scroll', schedule, {capture:true, passive:true});
  refresh();
})();
