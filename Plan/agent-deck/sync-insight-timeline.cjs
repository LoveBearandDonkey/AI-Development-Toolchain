// The deck loads the chat as an opaque data: page. The kit and its native
// Timeline must remain same-origin srcdoc children of that page for DOM access.
const fs = require('node:fs');
const path = require('node:path');

module.exports = async function syncTimeline({source,chat,trace,uri,script,replaceOnce}) {
  const {build} = require(require.resolve('esbuild', {paths:[source]}));
  const read = file => fs.readFileSync(path.resolve(source,file),'utf8').replace(/\r\n/g,'\n');
  const types = {'.png':'image/png','.svg':'image/svg+xml','.ico':'image/x-icon','.gif':'image/gif'};
  const image = file => uri(types[path.extname(file)],fs.readFileSync(path.resolve(source,file)));
  const css = file => read(file).replace(/url\(['"](\.\.?\/[^'"]+)['"]\)/g,
    (_,ref) => 'url("'+image(path.join(path.dirname(file),ref))+'")');
  const cssUrl = file => uri('text/css;charset=utf-8',css(file));
  const inlineIcons = text => text.replace(/\.\.\/\.\.\/src\/pic\/icon\/[\w.-]+\.(?:svg|png)/g,
    ref => image(path.join('app/pages',ref)));

  // Keep the actual published selection handlers, including level2-selection.
  // Only the transport and asset URLs differ inside the presentation.
  chat.chat = read('app/pages/chat.html');
  for (const name of ['timeline-foot','timeline-swim','chat','code-change','desktop-launcher']) {
    chat.assets['../'+name+'.css'] = cssUrl('app/'+name+'.css');
  }
  for (const name of ['timeline-foot','timeline-colors','desktop-window']) {
    chat.assets['../'+name+'.js'] = script(read('app/'+name+'.js'));
  }
  chat.assets['../code-change.js'] = script(replaceOnce(read('app/code-change.js'),
    '../src/pic/icon/python.png',image('src/pic/icon/python.png')));

  let workbench = inlineIcons(read('app/workbench.js'));
  workbench = replaceOnce(workbench,'let timelineKitUrl;', 'let timelineKitUrl = new URL("about:srcdoc");');
  workbench = replaceOnce(workbench,"!frame.hasAttribute('src')", "!frame.hasAttribute('srcdoc') && !frame.dataset.loading");
  workbench = replaceOnce(workbench,'}, timelineKitUrl.origin);','}, "*");');
  workbench = replaceOnce(workbench,'frame.src = timelineKitUrl.href;',[
    "frame.dataset.loading = '1';",
    '        window.__requestKit().then(data => { frame.srcdoc = data.kit; delete frame.dataset.loading; });',
  ].join('\n'));
  // about:srcdoc has the opaque origin "null". Keep the upstream source and
  // origin checks on incoming messages; never accept inserts from other frames.
  chat.assets['../workbench.js'] = script(workbench);

  const icons = {};
  let assistant = inlineIcons(read('app/assistant.js'));
  for (const [,name] of assistant.matchAll(/\bicon:\s*'([\w.-]+\.(?:png|svg))'/g)) {
    icons[name] = image('src/pic/icon/'+name);
  }
  assistant = assistant.replace(/\.\.\/\.\.\/src\/pic\/icon\/' \+ (\w+\.icon) \+ '/g,
    (_,key) => "' + inlineChatIcons["+key+"] + '");
  assistant = replaceOnce(assistant,"'../../src/pic/icon/' + cur.icon",'inlineChatIcons[cur.icon]');
  assistant = replaceOnce(assistant,'{ thinkSteps: KNOWLEDGE_THINK_SCRIPT }',
    '{ thinkSteps: KNOWLEDGE_THINK_SCRIPT, thinkOptions: { showPlan: false } }');
  chat.assets['../assistant.js'] = script('const inlineChatIcons='+JSON.stringify(icons)+';\n'+assistant);

  const views = {};
  for (const name of ['overview','timeline','内存','通信','通信热力','算子']) {
    views[name+'.png'] = image(path.resolve(__dirname,'../../pic',name+'.png'));
  }
  let topology = replaceOnce(read('app/vendor/profiler-topology.html'),
    'new URLSearchParams(location.search)','new URLSearchParams(__TOPOLOGY_OPTIONS__)');
  topology = replaceOnce(topology,'const captureViews = {','const viewImages = '+JSON.stringify(views)+';\n    const captureViews = {');
  chat.topology = topology.replaceAll('"https://lovebearanddonkey.github.io/AI-Development-Toolchain/pic/" + file','viewImages[file]');

  // The native plugin is a prebundled, unchanged webpack build. Fail explicitly
  // if its entry changes instead of mixing a new kit with an old plugin.
  const entry = read('timeline-kit/original/index.html').match(/<script[^>]* src="([^"]+)"/)?.[1];
  if (!entry || !trace.native.includes(uri('text/javascript',read('timeline-kit/original/'+entry)))) {
    throw Error('Rebuild the native Timeline snapshot for the changed original plugin.');
  }
  for (const name of ['capture','replay','details']) {
    trace[name] = JSON.parse(read('timeline-kit/sample/'+name+'.json'));
  }

  function mainModule(text) {
    text = replaceOnce(text,'new URLSearchParams(location.search)',
      "new URLSearchParams({embed:'1',theme:parent.document.documentElement.dataset.themeId || 'calc'})");
    text = replaceOnce(text,"fetch(staticPreview ? './sample/capture.json' : './api/diagnosis')","sample('capture')");
    text = replaceOnce(text,'fetch(`./sample/${file}.json`)','sample(file)');
    // Navigation belongs to the parent slide. The srcdoc has no writable URL.
    text = text.replace(/^ +if \([^\n]+\) history\.pushState\([^\n]+$/gm,'');
    return 'const sample=name=>Promise.resolve({ok:true,json:async()=>structuredClone(parent.__isDemo[name])});\n'+text;
  }

  function renderModule(text) {
    text = replaceOnce(text,"frame.src = new URL(replay ? '../original/index.html' : '../vendor/Timeline/index.html', import.meta.url).href;",
      'frame.srcdoc = parent.__isDemo.native;');
    text = replaceOnce(text,'JSON.stringify({ event, body, ...extra }), location.origin)',
      'JSON.stringify({ event, body, ...extra }), "*")');
    // Chart bounds are in the native frame's CSS pixels. The sweep is drawn
    // outside that zoomed frame, so project both axes into the kit viewport.
    return replaceOnce(text,'const edges = [rect.top, viewport.width - rect.right, viewport.height - rect.bottom, rect.left];',
      'const sx = viewport.width / frame.contentWindow.innerWidth;\n'+
      '            const sy = viewport.height / frame.contentWindow.innerHeight;\n'+
      '            const edges = [rect.top * sy, viewport.width - rect.right * sx, viewport.height - rect.bottom * sy, rect.left * sx];');
  }

  function footerModule(text) {
    text = text.replace(/'(\.\.?\/[\w./-]+\.css)'/g,(_,ref)=>JSON.stringify(cssUrl(path.join('app',ref))));
    text = replaceOnce(text,'new URL(href, import.meta.url)','href');
    return replaceOnce(text,"? '*' : location.origin;", "? '*' : (location.origin === 'null' ? '*' : location.origin);");
  }

  // Bundle the real module graph, including dynamic imports for the replay
  // backend, flow lanes and footer, without fetching scripts while presenting.
  const adapters = new Map([
    ['timeline-kit/src/main.js',mainModule],
    ['timeline-kit/src/render.js',renderModule],
    ['app/level2-foot.js',footerModule],
  ].map(([file,adapt])=>[path.resolve(source,file),adapt]));
  const result = await build({
    absWorkingDir:source,entryPoints:['timeline-kit/src/main.js'],bundle:true,write:false,
    // Both bare imports in level2-foot install browser globals. The source
    // package's sideEffects list is for a different entry point.
    ignoreAnnotations:true,format:'esm',target:'es2022',charset:'utf8',legalComments:'inline',
    plugins:[{name:'deck-timeline',setup(builder){
      builder.onLoad({filter:/\.js$/},({path:file})=>{
        const adapt = adapters.get(file);
        if (!adapt) return;
        adapters.delete(file);
        return {contents:adapt(read(file)),loader:'js'};
      });
    }}],
  });
  if (adapters.size) throw Error('Missing Timeline modules: '+[...adapters.keys()].join(', '));
  const bundle = result.outputFiles[0].text;
  if (!bundle.includes('window.MsiTimelineFoot =') || !bundle.includes('window.MsiTraceColors =') ||
      !bundle.includes('msi-timeline-kit-insert') || !workbench.includes('msi-timeline-kit-insert')) {
    throw Error('Level 2 detail panel or chat insertion bridge is missing.');
  }
  let kit = read('timeline-kit/index.html').replace(/<link rel="stylesheet" href="([^"]+)">/g,
    (_,ref)=>'<style>'+css('timeline-kit/'+ref)+'</style>');
  kit = inlineIcons(kit);
  trace.kit = replaceOnce(kit,'<script type="module" src="./src/main.js"></script>',
    '<script type="module">'+bundle.replace(/<\/script/gi,'<\\/script')+'</script>');
};
