// Run with node Plan/agent-deck/sync-insightchat.cjs [path-to-InsightChat] [--timeline-only].
// Uses the esbuild version installed by npm ci in InsightChat.
const fs = require('node:fs');
const path = require('node:path');
const {gunzipSync, gzipSync} = require('node:zlib');
const {createHash} = require('node:crypto');
const syncTimeline = require('./sync-insight-timeline.cjs');
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const demo = path.resolve(args.find(arg => !arg.startsWith('--')) || path.join(root, '../../InsightChat'), 'demo');
const read = name => fs.readFileSync(path.join(demo,name),'utf8').replace(/\r\n/g,'\n');
const file = name => path.join(__dirname,'demos','insight-pack-'+name+'.bin');
const unpack = name => JSON.parse(gunzipSync(fs.readFileSync(file(name))));
const uri = (type, data) => 'data:'+type+';base64,'+Buffer.from(data).toString('base64');
const script = text => uri('text/javascript;charset=utf-8',text);
function replaceOnce(text, marker, replacement) {
  if (!text.includes(marker) || text.indexOf(marker)!==text.lastIndexOf(marker))
    throw Error('InsightChat integration point changed: '+marker);
  return text.replace(marker,()=>replacement);
}

const chat = unpack('chat');
// The assessment runs both inside the chat and in the simulated browser.
// Bundle its dependencies here because the offline deck has no vendor directory.
function assessmentPage(scrollbar) {
  const dir='vendor/msmodeling/msModeling/';
  const image = ref => {
    const file=ref.startsWith('assets/') ? path.join(root,'../msModeling',ref)
      : path.resolve(demo,dir,decodeURIComponent(ref));
    return uri(ref.endsWith('.svg')?'image/svg+xml':'image/png',fs.readFileSync(file));
  };
  const icons=Object.fromEntries(['sharpicons_processor','calibration-data','simulation-template']
    .map(name=>[name,image('assets/'+name+'.svg')]));
  let html=read(dir+'部署方案评估.html');
  html=replaceOnce(html,'<style>.flow-header{display:none}</style>',
    '<style>html:not([data-present-browser]) .flow-header{display:none!important}html[data-ms-theme=calc]{color-scheme:light;background:#fff;scrollbar-color:#c8d1df #fff;scrollbar-width:thin}</style>');
  html=replaceOnce(html,"assets/'+icon+'.svg","'+"+JSON.stringify(icons)+"[icon]+'");
  return html.replace(/<link rel="stylesheet" href="([^"]+)">|<script src="([^"]+)"><\/script>/g,(_,css,js)=>{
    let text=read(dir+(css||js).split('?')[0]);
    if (css) return '<style>'+text+'</style>';
    if (js==='simulation-demo.js') text=text.replace(/'(\.\.\/pic\/[^']+|assets\/[^']+\.svg)'/g,
      (_,ref)=>JSON.stringify(image(ref)));
    if (js.endsWith('/inference-webview.js')) text=replaceOnce(text,
      "new URL('webview-scrollbar.js', document.currentScript.src).href",JSON.stringify(scrollbar));
    return '<script>'+text.replace(/<\/script/gi,'<\\/script')+'</script>';
  });
}

function sharedPacks() {
  const agent = unpack('agent');
  const prof = unpack('prof');
  const css = new Map();
  function desktopStyles(name) {
    return read(name).replace(/background-image: url\('([^']+\/wallpaper(?:-(\w+))?\.(png|jpg))'\);/g,(_,ref,color,ext)=>{
      const selector = color ? '#msiDesktop.is-'+color+'-wallpaper' : '#msiDesktop';
      const data = fs.readFileSync(path.resolve(demo,path.dirname(name),ref));
      css.set(selector,uri(ext==='png'?'image/png':'image/jpeg',data));
      return '';
    });
  }
  agent.assets['vendor/desktop.css']='<style>'+desktopStyles('vendor/desktop.css')+'</style>';
  chat.assets['../desktop.css']=uri('text/css;charset=utf-8',desktopStyles('../app/desktop.css'));
  if (!css.has('#msiDesktop.is-purple-wallpaper') || css.size!==3) throw Error('Expected all three desktop wallpapers');
  // A full resolution PNG can exceed the browser's CSS custom property length limit.
  const desktop=[...css].map(([selector,value])=>selector+'{background-image:url("'+value+'")}').join('\n');

  // Data scripts have opaque URLs. Resolve the shortcuts against the published launcher.
  const launcher = script(replaceOnce(read('../app/desktop-launcher.js'),'document.currentScript.src',
    '"https://lovebearanddonkey.github.io/InsightChat/app/desktop-launcher.js"'));
  chat.assets['../desktop-launcher.js']=agent.assets['../app/desktop-launcher.js']=agent.browser.assets['../app/desktop-launcher.js']=launcher;
  chat.assets['../desktop.js']=script(read('../app/desktop.js'));
  agent.browser.app=read('index.html');
  for (const name of ['msprof-demo.js','training-monitor-source.js','training-monitor.js','vendor/msds/slider-input.js']) {
    if (agent.browser.app.includes('src="'+name+'"')) agent.assets[name]=script(read(name));
  }
  // Keep the dashboard and the project brief in sync without changing the standalone demo.
  if (agent.browser.app.includes('src="dynamic-capture.js"')) {
    const deck = fs.readFileSync(path.join(root,'Agent时代的计算工具体验.html'),'utf8');
    const model = deck.match(/<strong data-ms-pilot-model>([\w.-]+)(?:\s+模型)?<\/strong>/)?.[1];
    const source = read('dynamic-capture.js');
    const declaration = source.match(/const model = '[\w.-]+';/)?.[0];
    if (!model || !declaration) throw Error('Missing MindStudio pilot model in deck or dashboard');
    agent.assets['dynamic-capture.js']=script(replaceOnce(source,declaration,"const model = '"+model+"';"));
  }
  for (const name of ['vendor/desktop.js','../app/desktop-window.js','fsdp-strategy-demo.js','fsdp-webview-source.js','webview-theme.js','mindspeed-demo.js','webview-scrollbar.js','inference-demo.js'])
    agent.assets[name]=script(read(name));
  agent.report.model=assessmentPage(agent.assets['webview-scrollbar.js']);
  agent.assets['preset-webviews.js']=script(replaceOnce(read('preset-webviews.js'),
    'document.currentScript.src','document.baseURI'));
  agent.assets['styles.css']='<style>'+replaceOnce(read('styles.css'),'vendor/seti/seti.woff',
    uri('font/woff',fs.readFileSync(path.resolve(demo,'vendor/seti/seti.woff'))))+'</style>';
  agent.assets['agent-conversation.js']=script(replaceOnce(read('agent-conversation.js'),
    'src="assets/insight-chat/${name}"','src="${window.__msIcons[name]||name}"'));
  const svg = ref => uri('image/svg+xml',fs.readFileSync(path.resolve(demo,ref)));
  const favicon = agent.browser.app.match(/<link rel="icon" href="([^"]+\.svg)"[^>]*>/);
  if (favicon) agent.assets[favicon[1]]=favicon[0].replace(favicon[1],svg(favicon[1]));
  agent.assets['agent-client.js']=script(read('agent-client.js').replace(/src="((?:assets|\.\.\/src)\/[^"]+\.svg)"/g,
    (_,ref)=>'src="'+svg(ref)+'"'));
  for (const name of ['agent-client.css','agent-conversation.css','vendor/msds/slider-input.css','vendor/msds/choices.css','dynamic-capture.css','training-monitor.css','agent-themes.css','agent-history.css','../app/code-change.css']) {
    agent.assets[name]='<style>'+read(name).replace(/url\('([^']+\.svg)'\)/g,
      (_,ref)=>'url("'+svg(ref)+'")')+'</style>';
  }
  const pythonIcon='../src/pic/icon/python.png';
  agent.assets['../app/code-change.js']=script(replaceOnce(read('../app/code-change.js'),
    pythonIcon,uri('image/png',fs.readFileSync(path.resolve(demo,pythonIcon)))));
  // The presentation has no snapshots of the other editor tabs.
  agent.assets['app.js']=script(replaceOnce(read('app.js'),'tabs.push(...presetWebviews.keys());',''));

  // Package InsightChat's adapted lab and reuse identical resources from the standalone
  // profiler snapshot. Keep its coverage page and the WebView's panel layout independent.
  const captureAssets = {};
  const captureApp = read('vendor/msprof/性能采集实验台.html').replace(
    /<(link|script|img)\b[^>]*?\b(?:href|src)="([^"]+)"[^>]*>/gi,(tag,kind,ref)=>{
      const file = 'vendor/msprof/'+ref.split('?')[0];
      let value;
      if (kind==='img') value=uri('image/png',fs.readFileSync(path.resolve(demo,file)));
      if (kind==='script') value=script(read(file));
      if (kind==='link') {
        const css=read(file).replace(/@import url\("([^"]+)"\);/g,
          (_,name)=>read(path.join(path.dirname(file),name)));
        value='<style>'+css+'</style>';
      }
      const shared=Object.keys(prof.assets).find(key=>prof.assets[key]===value);
      if (shared) return tag.replace(ref,shared);
      captureAssets[ref]=value;
      return tag;
    });
  if (!captureApp.includes('msprof-webview.js') || !captureApp.includes('msprof-webview.css'))
    throw Error('Missing msProf WebView adapter. Run npm run sync:demo-assets in InsightChat.');
  prof.webview={app:captureApp,assets:captureAssets};
  // The launcher is shared by Insight and the Agent. Read its icons from the
  // same checkout as the launcher script, including when the branding changes.
  const launcherCSS=read('../app/desktop-launcher.css').replace(
    /url\(['"]?(\.\.?\/[^'")]+\.(svg|ico|png))['"]?\)/g,(_,ref,ext)=>{
      const type={svg:'image/svg+xml',ico:'image/x-icon',png:'image/png'}[ext];
      return 'url("'+uri(type,fs.readFileSync(path.resolve(demo,'../app',ref)))+'")';
    });
  chat.assets['../desktop-launcher.css']=uri('text/css;charset=utf-8',launcherCSS);
  agent.assets['../app/desktop-launcher.css']=agent.browser.assets['../app/desktop-launcher.css']='<style>'+launcherCSS+'</style>';
  return {desktop,agent,prof};
}

async function main() {
  const trace=unpack('trace');
  await syncTimeline({source:path.dirname(demo),chat,trace,uri,script,replaceOnce});
  const shared=args.includes('--timeline-only') ? {} : sharedPacks();
  const snapshots=Object.entries({...shared,chat,trace}).map(([name,pack])=>{
    const bytes=gzipSync(JSON.stringify(pack),{level:9});
    const hash=createHash('sha256').update(bytes).digest('hex').slice(0,10);
    return {name,bytes,hash};
  });

  const title='Agent时代的计算工具体验';
  const hosted=path.join(root,title+'.html');
  const offline=path.join(root,title+'-离线版.html');
  let html=fs.readFileSync(hosted,'utf8');
  let local=fs.readFileSync(offline,'utf8');
  for (const {name,bytes,hash} of snapshots) {
    const id='insight-pack-'+name;
    const open='<script id="'+id+'" type="application/octet-stream"';
    const start=html.indexOf(open),inline=local.indexOf(open);
    const end=html.indexOf('</script>',start),inlineEnd=local.indexOf('</script>',inline);
    if ([start,inline,end,inlineEnd].some(i=>i<0)) throw Error('Missing deck snapshot: '+id);
    const asset='agent-deck/demos/'+id+'.bin?v='+hash;
    html=html.slice(0,start)+open+' data-asset="'+asset+'">'+html.slice(end);
    local=local.slice(0,inline)+open+'>'+bytes.toString('base64')+local.slice(inlineEnd);
  }
  for (const {name,bytes,hash} of snapshots) {
    fs.writeFileSync(file(name),bytes);
    console.log('insight-pack-'+name,hash,bytes.length);
  }
  fs.writeFileSync(hosted,html);
  fs.writeFileSync(offline,local);
}
main().catch(error=>{ console.error(error); process.exitCode=1; });
