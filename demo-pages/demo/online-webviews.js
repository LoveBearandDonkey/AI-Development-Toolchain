/* Load the published documents while retaining the chat adapters and local fallbacks. */
(() => {
  const base = new URL('https://lovebearanddonkey.github.io/AI-Development-Toolchain/');
  const strategy = new URL(encodeURI('FSDP Turbo/01-策略地图.html'), base);
  const assessment = new URL(encodeURI('msModeling/部署方案评估.html'), base);
  const hardware = new URL(encodeURI('msModeling/硬件画像.html'), base);
  const adapter = name => new URL(name, document.baseURI).href;
  const script = name => '<script src="'+adapter(name)+'"></script>';
  const hostOrigin = JSON.stringify(location.origin === 'null' ? '*' : location.origin);
  const bootstrap = `<script>
    addEventListener('message', function loadPage(event) {
      if (event.source !== parent || typeof event.data !== 'string') return;
      removeEventListener('message', loadPage);
      document.open();
      document.write(event.data);
      document.close();
    });
  </script>`;
  let onlineDocumentId = 0;
  const modelingPages = [assessment, hardware];
  const modelingSnapshot = url => 'vendor/msmodeling/'+url.pathname.split('/').slice(-2).join('/');
  const knownModelingPage = url => url.origin === base.origin &&
    modelingPages.some(page => page.pathname === url.pathname);

  async function read(kind, route, signal) {
    const url = new URL(route);
    const allowed = kind === 'fsdp'
      ? url.origin === base.origin && url.pathname === strategy.pathname
      : knownModelingPage(url);
    if (!allowed) return null;
    try {
      const timeout = AbortSignal.timeout(5000);
      const response = await fetch(url.origin+url.pathname, {
        cache:'no-cache', credentials:'omit', redirect:'error',
        signal:signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (!response.ok) return null;
      let html = (await response.text()).replace(/\r\n/g, '\n');
      if (!html.includes('<head>') || !html.includes('</body>')) return null;
      const version = Date.parse(response.headers.get('Last-Modified'));
      if (Number.isFinite(version)) {
        html = html.replace(/(<(?:script|link)\b[^>]*?\b(?:src|href)=")([^"]+)"/g, (original, prefix, reference) => {
          const asset = new URL(reference,url);
          if (asset.origin!==base.origin || !asset.pathname.startsWith(base.pathname)) return original;
          asset.searchParams.set('v',version);
          return prefix+asset.href+'"';
        });
      }
      if (kind === 'fsdp') {
        html = window.adaptFsdpWebview(html, adapter('webview-scrollbar.js'));
      } else {
        if (!html.includes('<header class="flow-header"')) return null;
        const isAssessment = url.pathname === assessment.pathname;
        if (isAssessment && (!html.includes('id="download-plan"') || !html.includes('function plan('))) return null;
        html = html.replace('</head>', '<style>.flow-header{display:none}</style></head>');
        // Keep the upstream assessment/hardware round trip inside the adapted frame.
        html = html.replace(/window\.location\.href=('(?:硬件画像|部署方案评估)\.html#assessment='[^;]*);/g,
          (_, destination) => `window.parent.postMessage({type:'insightchat:inference-navigate',route:${destination}},${hostOrigin});`);
        html = html.replace('</body>', (isAssessment ? script('inference-webview.js') : script('webview-scrollbar.js') +
          `<script>window.parent.postMessage({type:'insightchat:inference-ready'},${hostOrigin})</script>`) + '</body>');
      }
      html=html.replace('</body>',window.MS_WEBVIEW_THEME.script(kind)+'</body>');
      return {html:html.replace('<head>', '<head><base href="'+new URL('.',url).href+'">'), hash:url.hash};
    } catch {
      return null;
    }
  }

  function mount(frame, page, fallback, sandbox) {
    frame.dataset.source = page ? 'online' : 'local';
    frame.setAttribute('sandbox', sandbox);
    frame.onload = null;
    if (!page) { frame.src=fallback; return; }
    // A data document is already opaque. It avoids the isolated blob frame that
    // Chrome DevTools misroutes pointer input to at reduced emulation scales.
    frame.onload = () => {
      frame.onload = null;
      frame.contentWindow.postMessage(page.html, '*');
    };
    // Change the document URL as well as the hash when remounting for navigation.
    frame.src = 'data:text/html;charset=utf-8,' + encodeURIComponent(bootstrap + `<!--${++onlineDocumentId}-->`) + page.hash;
  }

  function modelingRoute(relative) {
    if (!URL.canParse(relative, assessment)) return null;
    const url=new URL(relative, assessment);
    const page=modelingPages.find(page=>{
      const snapshot=new URL(modelingSnapshot(page), document.baseURI);
      return url.origin===page.origin && url.pathname===page.pathname ||
        url.origin===snapshot.origin && url.pathname===snapshot.pathname;
    });
    if (!page) return null;
    const suffix=url.search+url.hash;
    return {url:page.href+suffix,fallback:modelingSnapshot(page)+suffix};
  }

  window.MS_ONLINE_WEBVIEWS={read,mount,modelingRoute};
})();
