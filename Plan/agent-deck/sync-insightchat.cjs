// Run with node Plan/agent-deck/sync-insightchat.cjs [path-to-InsightChat].
// Refresh the shared desktop, guided conversations and embedded collection workspace.
// Keep unrelated scenes, their adapters and their captured data intact.
const fs = require('node:fs');
const path = require('node:path');
const {gunzipSync, gzipSync} = require('node:zlib');
const {createHash} = require('node:crypto');
const root = path.resolve(__dirname, '..');
const demo = path.resolve(process.argv[2] || path.join(root, '../../InsightChat'), 'demo');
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

const agent = unpack('agent');
const chat = unpack('chat');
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
for (const name of ['msprof-demo.js','dynamic-capture.js']) {
  if (agent.browser.app.includes('src="'+name+'"')) agent.assets[name]=script(read(name));
}
for (const name of ['vendor/desktop.js','../app/desktop-window.js','fsdp-strategy-demo.js','fsdp-webview-source.js','webview-theme.js'])
  agent.assets[name]=script(read(name));
agent.assets['agent-conversation.js']=script(replaceOnce(read('agent-conversation.js'),
  'src="assets/insight-chat/${name}"','src="${window.__msIcons[name]||name}"'));
const svg = ref => uri('image/svg+xml',fs.readFileSync(path.resolve(demo,ref)));
agent.assets['agent-client.js']=script(read('agent-client.js').replace(/src="((?:assets|\.\.\/src)\/[^"]+\.svg)"/g,
  (_,ref)=>'src="'+svg(ref)+'"'));
for (const name of ['agent-client.css','agent-conversation.css','dynamic-capture.css']) {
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

const title='Agent时代的计算工具体验';
const hosted=path.join(root,title+'.html');
const offline=path.join(root,title+'-离线版.html');
let html=fs.readFileSync(hosted,'utf8');
let local=fs.readFileSync(offline,'utf8');
for (const [name,pack] of Object.entries({desktop,agent,chat,prof})) {
  const bytes=gzipSync(JSON.stringify(pack),{level:9});
  const hash=createHash('sha256').update(bytes).digest('hex').slice(0,10);
  const id='insight-pack-'+name;
  const open='<script id="'+id+'" type="application/octet-stream"';
  const start=html.indexOf(open), inline=local.indexOf(open);
  if (start<0 || inline<0) throw Error('Missing deck snapshot: '+id);
  const asset='agent-deck/demos/'+id+'.bin?v='+hash;
  html=html.slice(0,start)+open+' data-asset="'+asset+'">'+html.slice(html.indexOf('</script>',start));
  local=local.slice(0,inline)+open+'>'+bytes.toString('base64')+local.slice(local.indexOf('</script>',inline));
  fs.writeFileSync(file(name),bytes);
  console.log(id,hash,bytes.length);
}
fs.writeFileSync(hosted,html);
fs.writeFileSync(offline,local);
