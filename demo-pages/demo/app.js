/* Local presentation shell. MindSpeed checks use the demo's real MCP bridge; no training runs. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const agentChat=window.MS_AGENT_CHAT;
  const key = 'mindstudio-2027-demo-workspace-s1-scale-down-v2';
  const fresh = () => ({project: DEMO.project, files: {...DEMO.files}, webviewUrl:''});
  let workspace = fresh();
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved && validFiles(saved.files) && typeof saved.project === 'string' && validUrl(saved.webviewUrl || '')) {
      const legacyFolders=new Set(Object.keys(DEMO.trainingFiles || {}).map(path=>path.split('/')[1]));
      const files={...DEMO.trainingFiles};
      for(const [path,value] of Object.entries(saved.files)) {
        const target=legacyFolders.has(path.split('/')[0])?'ConfigTest/'+path:path;
        if(target===path||!Object.hasOwn(saved.files,target)) files[target]=value;
      }
      workspace=saved;
      if(validFiles(files)) workspace={...saved,files};
    }
  } catch (_) {}
  const initialFile=Object.keys(DEMO.trainingFiles || {})[0] || 'configs/model.yaml';
  let story = DEMO.stories[0], stage = 0, active = initialFile, tabs = [active];
  let collapsed = new Set(Object.keys(DEMO.trainingFiles || {}).map(path=>path.split('/').slice(0,-1).join('/')).filter(folder=>!active.startsWith(folder+'/'))), dirty = new Set(), messages = [], focusLine = 0, timer = null, busy = false, panel = 'terminal', context = active;
  let applied = false, exported = false, candidate = 'A', validationPlan = null;
  let chatMode='Agent';
  const frame = document.querySelector('.ide');
  const mindspeedViews = new Map();
  const localWebviewSandbox='allow-scripts allow-same-origin allow-forms allow-downloads';
  const fsdp = window.MS_FSDP_DEMO;
  const capture = window.MS_CAPTURE_DEMO;
  const dynamicCapture = window.MS_DYNAMIC_CAPTURE;
  const captureDemo = plan => plan?.dynamic ? dynamicCapture : capture;
  let reportPlan = {version:1};
  const inference = window.MS_INFERENCE_DEMO;
  const codeReview = window.MSI_CODE_CHANGE;
  const repairReviewTab = '@repair';
  const presetWebviews = window.MS_PRESET_WEBVIEWS;
  const webviews = $('editorWebviews');
  const ideWebviewHost = webviews.parentElement;
  const webviewTheme = window.MS_WEBVIEW_THEME;
  let renderedTab, lastWebview, agentHost=false, agentThemeId=null;
  const dynamicTabs=['@dynamic-config','@dynamic-monitor','@dynamic-records','@dynamic-analysis'];
  const isWebview = tab => dynamicTabs.includes(tab) || presetWebviews.has(tab) || ['@task','@fsdp','@capture','@inference',repairReviewTab,'@s1'].includes(tab) || tab.startsWith('@mindspeed/');
  const visibleWebview = () => isWebview(active) ? active : agentHost ? lastWebview : '';
  const mindspeedRepairText = '请按 MindSpeed 工作台的方案修复演示代码，更新相关配置，并展示本次修改的 Diff。';
  const repairReply = '<p>已按方案修复演示代码。<br>本次文件改动已汇总，可打开卡片查看逐行差异。<br>目标环境复验待执行。</p>';
  let repairDraft;
  const online = window.MS_ONLINE_WEBVIEWS;
  const localStrategyMap = 'vendor/fsdp-strategy-map/index.html';
  const constraintHistory = window.MS_CONSTRAINT_HISTORY;
  const capacityRound = constraintHistory?.rounds.find(round=>round.id==='capacity');
  const capacitySuggestion = {action:'constraint-capacity', glyph:'dashboard', label:'训练配置容量预估'};
  const chatSuggestions = [
    {action:'start', glyph:'checklist', label:'检查当前训练配置'},
    {action:'fsdp-optimize', glyph:'code', label:'训练加速与显存寻优'},
    {action:'inference-start', glyph:'graph', label:'推理性能仿真'},
    ...(capacityRound?[capacitySuggestion]:[]),
    {action:'capture-start',glyph:'pulse',label:capture.label},
    {action:'dynamic-capture-start',glyph:'pulse',label:dynamicCapture.label},
  ];
  let pendingReply, fsdpView, nextFsdpPage, nextInferencePage;
  const terminalLines = ['<span class="dim">S1 · 64 → 32 卡 · 本轮不占卡 · 无 MCP / 训练作业</span>'];
  const navigation={back:[],forward:[]};
  const icon = name => `<span class="codicon codicon-${name}" aria-hidden="true"></span>`;
  function validFiles(files) { return files && !Array.isArray(files) && typeof files === 'object' && Object.keys(files).length > 0 && Object.keys(files).length < 150 && Object.entries(files).every(([p,v]) => p.length < 180 && !p.startsWith('/') && !p.includes('..') && !p.includes('\\') && p.split('/').every(part=>part&&!['__proto__','constructor','prototype'].includes(part)) && typeof v === 'string' && v.length < 200000); }
  function validUrl(value) { if (!value) return true; try { return ['http:','https:'].includes(new URL(value).protocol); } catch (_) { return false; } }
  function notify(text) { $('toast').textContent = text; $('toast').classList.add('visible'); clearTimeout(notify.timer); notify.timer = setTimeout(() => $('toast').classList.remove('visible'), 3300); }
  function persist() { if(savedProject) return notify("演示工程仅在本次会话内保留，请下载脚本"); try { localStorage.setItem(key,JSON.stringify(workspace)); dirty.clear(); renderTabs(); notify('工程内容已保存到本机浏览器'); } catch (_) { notify('浏览器存储不可用，请导出文件保存'); } }
  function fileIcon(path) {
    const theme=window.SETI_THEME;if(!theme)return icon('file');
    const name=path.split('/').pop().toLowerCase(),ext=name.split('.').pop();
    const language=({py:'python',yaml:'yaml',yml:'yaml',sh:'shellscript',md:'markdown',json:'json',log:'log'})[ext];
    const definition=theme.iconDefinitions[theme.fileNames[name]||theme.fileExtensions[ext]||theme.languageIds[language]||theme.file];
    const code=parseInt((definition.fontCharacter||'\\E023').replace('\\',''),16);
    return `<span class="seti-icon" aria-hidden="true" style="color:${definition.fontColor}">${String.fromCodePoint(code)}</span>`;
  }
  function renderTree() {
    const root = {};
    Object.keys(workspace.files).forEach(path => { const parts=path.split('/'); let node=root; parts.forEach((part,i)=>{ if(i===parts.length-1) node[part]={file:path}; else node=node[part] ||= {children:{}} , node=node.children; }); });
    function branch(node,depth=0,prefix='') {
      return Object.entries(node).sort(([a,av],[b,bv]) => Number(!!bv.children)-Number(!!av.children)||a.localeCompare(b)).map(([name,entry])=>{
        const path=prefix+name;
        const guides=`<span class="monaco-tl-indent" aria-hidden="true">${'<span class="indent-guide"></span>'.repeat(depth)}</span>`;
        if(entry.children) return `<button class="tree-row monaco-tl-row folder" role="treeitem" aria-level="${depth+1}" data-folder="${esc(path)}" aria-expanded="${!collapsed.has(path)}" style="padding-left:${8+depth*8}px">${guides}<span class="monaco-tl-twistie codicon codicon-chevron-down ${collapsed.has(path)?'collapsed':''}" aria-hidden="true"></span><span class="monaco-tl-contents"><span class="file-name">${esc(name)}</span></span></button>${collapsed.has(path)?'':branch(entry.children,depth+1,path+'/')}`;
        return `<button class="tree-row monaco-tl-row ${active===path?'active':''}" role="treeitem" aria-level="${depth+1}" aria-selected="${active===path}" data-file="${esc(path)}" style="padding-left:${8+depth*8}px" title="${esc(path)}">${guides}<span class="tree-empty-twistie"></span><span class="monaco-tl-contents">${fileIcon(path)}<span class="file-name">${esc(name)}</span>${path==='scripts/run_profile.sh' && workspace.project==='llm-70b-pretrain'?'<span class="tree-decoration" style="color:#63c898" title="Agent 新增">A</span>':path==='configs/model.yaml'||dirty.has(path)?'<span class="tree-decoration">M</span>':''}</span></button>`;
      }).join('');
    }
    document.querySelector('.terminal-path').textContent='~/'+workspace.project;
    $('fileTree').innerHTML=branch(root); $('projectLabel').textContent=workspace.project.toUpperCase();$('commandProject').textContent=workspace.project+' [SSH: npu-dev-01]';
  }
  function label(path) {
    if(dynamicTabs.includes(path))return dynamicCapture.pages[dynamicTabs.indexOf(path)];
    if(presetWebviews.has(path))return presetWebviews.get(path).title;
    return path===repairReviewTab?'代码变更':path.startsWith('@mindspeed/')?'MindSpeed · 配置校验':path==='@fsdp'?fsdp.title:path==='@capture'?captureDemo(reportPlan).title:path==='@inference'?inference.title:path==='@task'?'MindStudio · 配置任务':path==='@s1'?'64 → 32 卡 · 配置证据':path==='@diff'?'model.yaml (缩卡候选)':path==='@settings'?'设置':path==='@story'?story.id+' · '+story.short:path.split('/').pop();
  }
  function renderTabs() {
    for (const view of [...$('editorWebviews').children]) {
      if (!tabs.includes(view.dataset.demoView)) view.remove();
    }
    $('editorTabs').innerHTML=tabs.map(path=>`<div role="tab" tabindex="${path===active?0:-1}" aria-selected="${path===active}" class="editor-tab" data-tab="${esc(path)}">${path.startsWith('@')?icon(dynamicTabs.includes(path)||presetWebviews.has(path)||['@task','@fsdp','@capture','@inference'].includes(path)?'browser':path==='@settings'?'settings-gear':'diff'):fileIcon(path)}<span>${esc(label(path))}</span>${dirty.has(path)?'<span class="tab-dirty">●</span>':''}<button class="tab-close" data-close="${esc(path)}" aria-label="关闭 ${esc(label(path))}" title="关闭 (${navigator.platform.includes('Mac')?'⌘':'Ctrl'}+W)">${icon('close')}</button></div>`).join('');
    if (!tabs.includes(lastWebview)) lastWebview=tabs.find(isWebview);
    if(dynamicTabs.includes(active))$('editorTabs').querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function closeTab(tab) {
    tabs=tabs.filter(path=>path!==tab);
    if(active===tab) active=(agentHost?tabs.filter(isWebview).at(-1):null)||tabs.at(-1)||'';
    renderTabs();renderTree();renderEditor();
  }
  function openFile(path,line=0,record=true) {
    if (!path.startsWith('@') && !Object.hasOwn(workspace.files,path)) return notify('工程中没有该文件：'+path);
    if(record&&active!==path){navigation.back.push(active);navigation.forward=[];}
    active=path;focusLine=line;if(!tabs.includes(path)) tabs.push(path);
    if(!path.startsWith('@')) context=path;
    renderTabs();renderTree();renderEditor();renderContext();
  }
  function highlight(text) {
    if (/^\s*#|^\s*\/\//.test(text)) return `<span class="tok-comment">${esc(text)}</span>`;
    return esc(text).replace(/^([\s\w.-]+)(:)/,'<span class="tok-key">$1</span>$2').replace(/(&quot;.*?&quot;|&#39;.*?&#39;)/g,'<span class="tok-string">$1</span>').replace(/\b(true|false|\d+(?:\.\d+)?)\b/g,'<span class="tok-value">$1</span>');
  }
  function edited(path,value){workspace.files[path]=value;dirty.add(path);focusLine=0;renderTabs();if((stage>0||busy)&&fixturePaths.includes(path)){cancelResponse();stage=0;applied=false;exported=false;validationPlan=null;messages=[];say('<p>配置来源已变更，之前的检查结果已失效。固定故事不会继续生成自定义配置结论；可在演示设置中恢复初始工程。</p>');updateGuide();}}
  function webviewAddress(source) {
    if (!source) return {address:'',displayAddress:''};
    const {href:address,hostname,port,pathname,search}=new URL(source, document.baseURI);
    const hostParts=hostname.split('.');
    const pathOnly=hostParts.length===1 || hostParts.at(-1)==='localhost' || /^\d+(?:\.\d+){3}$/.test(hostname);
    const displayHost=hostParts.slice(hostParts.length>2 ? 1 : 0).join('.');
    const displayPort=port ? ':'+port : '';
    let displayAddress=(pathOnly ? pathname.replace(/^\//,'') : displayHost+displayPort+pathname)+search;
    try { displayAddress=decodeURI(displayAddress); } catch {}
    return {address,displayAddress};
  }
  const webviewHistory = new WeakMap();
  function findWebview(tab) {
    return [...webviews.children].find(pane=>pane.dataset.demoView===tab);
  }
  function renderWebviewAddress(bar, tab, view=findWebview(tab)) {
    if (!tab) return;
    if (!bar.querySelector('.webview-address-text')) {
      bar.innerHTML=`<div class="webview-address-actions" role="group" aria-label="网页导航">
        <button type="button" class="webview-address-button" data-webview-nav="back" aria-label="后退" title="后退">${icon('arrow-left')}</button>
        <button type="button" class="webview-address-button" data-webview-nav="forward" aria-label="前进" title="前进">${icon('arrow-right')}</button>
        <button type="button" class="webview-address-button webview-reload" data-webview-nav="reload"${bar===$('breadcrumbs')?' id="reloadWebview"':''} aria-label="刷新" title="刷新">${icon('refresh')}</button>
      </div><span class="webview-address-text"></span>`;
    }
    const {displayAddress}=webviewAddress(view?.dataset.pageUrl);
    const text=bar.querySelector('.webview-address-text');
    text.textContent=displayAddress||label(tab);
    text.title=text.textContent;
    const [back,forward,reload]=bar.querySelectorAll('[data-webview-nav]');
    const focused=bar.contains(document.activeElement) ? document.activeElement : null;
    const history=webviewHistory.get(view);
    back.disabled=!history || history.index===0;
    forward.disabled=!history || history.index===history.entries.length-1;
    if (focused?.disabled) [back,forward,reload].find(button=>!button.disabled).focus({preventScroll:true});
    bar.onclick=event=>{
      const action=event.target.closest('[data-webview-nav]')?.dataset.webviewNav;
      if (action==='reload') reloadWebview(tab);
      else if (action) moveWebviewHistory(view,action);
    };
  }
  function setInteractiveWebviewAddress(view, source, entry) {
    let history=webviewHistory.get(view);
    if (entry && !history) webviewHistory.set(view,history={entries:[],index:-1});
    const added=entry && history.entries[history.index]!==entry;
    if (added) {
      history.entries.splice(++history.index,Infinity,entry);
    }
    if (view.dataset.pageUrl===source && !added) return;
    view.dataset.pageUrl=source;
    if (visibleWebview()===view.dataset.demoView) updateWebviewChrome();
  }
  function trackWebviewLocation(frame, view) {
    frame.addEventListener('load',()=>{
      const doc=frame.contentDocument;
      if (!doc || !/^(https?|file):/.test(doc.URL)) return;
      const read=()=>{
        if (!frame.isConnected || frame.contentDocument!==doc) return;
        const route=view.dataset.demoView==='@inference' && online.modelingRoute(doc.URL);
        setInteractiveWebviewAddress(view,doc.URL,route?.url||doc.URL);
      };
      const win=doc.defaultView;
      if (!win) return;
      if (win.navigation) win.navigation.addEventListener('currententrychange',read);
      else win.addEventListener('hashchange',read);
      read();
    });
  }
  function moveWebviewHistory(view, direction) {
    const history=webviewHistory.get(view);
    if (!history) return;
    const index=history.index+(direction==='back'?-1:1);
    const entry=history.entries[index];
    if (!entry) return;
    history.index=index;
    const iframe=view.querySelector('iframe');
    const route=view.dataset.demoView==='@inference' && online.modelingRoute(entry);
    if (route && iframe.dataset.source==='online') mountInference(iframe,route);
    else iframe.src=route ? route.fallback : entry;
    updateWebviewChrome();
  }
  function updateWebviewChrome() {
    const tab=visibleWebview();
    const view=findWebview(tab);
    if (!agentHost && tab) renderWebviewAddress($('breadcrumbs'),tab,view);
    document.dispatchEvent(new Event('msdemo:webviews-changed'));
  }
  function renderWebviews() {
    const tab=visibleWebview();
    webviews.hidden=!tab;
    if (tab) renderInteractiveWebview(tab);
    updateWebviewChrome();
  }
  function reloadWebview(tab) {
    const view=findWebview(tab);
    if (tab==='@inference' && view?.dataset.pageUrl) {
      const iframe=view.querySelector('iframe');
      const history=webviewHistory.get(view);
      const source=history?.entries[history.index]||view.dataset.pageUrl;
      const route=online.modelingRoute(source);
      if (route && iframe.dataset.source!=='local') return mountInference(iframe,route);
      if (iframe.dataset.source==='local') {
        const current=iframe.contentDocument?.URL;
        if (current && source===(online.modelingRoute(current)?.url||current)) {
          iframe.contentWindow.location.reload();
        } else {
          iframe.src=route ? route.fallback : source;
        }
        return;
      }
    }
    const iframe=view?.querySelector('iframe');
    if (webviewHistory.has(view) && iframe?.contentDocument) return iframe.contentWindow.location.reload();
    view?.remove();
    renderWebviews();
  }
  function renderEditor() {
    if (active !== renderedTab && presetWebviews.has(active)) expandEditorArea();
    renderedTab = active;
    $('editorContent').scrollTop=0;
    window.MS_EDITOR?.dispose();$('editorContent').classList.remove('has-monaco');
    $('breadcrumbs').innerHTML=active.startsWith('@')?'':active.split('/').map((part,i,parts)=>(i?icon('chevron-right'):'')+(i===parts.length-1?fileIcon(active):'')+`<button data-breadcrumb="${esc(parts.slice(0,i+1).join('/'))}">${esc(part)}</button>`).join('');
    document.title=(active?label(active)+' - ':'')+workspace.project+' [SSH: npu-dev-01] - Visual Studio Code';
    $('languageStatus').textContent=active.startsWith('@')?'MindStudio':({yaml:'YAML',sh:'Shell Script',py:'Python',json:'JSON',md:'Markdown',log:'Log'})[active.split('.').pop()]||'Plain Text';
    const content=$('editorContent');
    const showWebview=isWebview(active);
    if (showWebview) lastWebview=active;
    content.hidden=showWebview;
    renderWebviews();
    if(showWebview)return;
    if(active==='@diff') return renderDiff();
    if(active==='@story') return renderStoryPreview();
    if(active==='@settings') return renderNativeSettings();
    const text=workspace.files[active];
    if(text===undefined){content.innerHTML='<div class="empty-editor">'+icon('code')+'<span>显示所有命令　Ctrl+Shift+P</span><span>转到文件　Ctrl+P</span><span>切换终端　Ctrl+J</span></div>';return;}
    if(window.MS_EDITOR?.ready){content.classList.add('has-monaco');content.innerHTML='<div id="monacoEditor" class="monaco-host"></div>';window.MS_EDITOR.mount($('monacoEditor'),active,text,value=>edited(active,value),focusLine);return;}
    content.innerHTML='<div class="code-view"><div id="lineNumbers" class="line-numbers"></div><div class="code-surface"><pre id="codeHighlight" class="code-highlight" aria-hidden="true"></pre><textarea id="codeInput" class="code-input" aria-label="编辑 '+esc(active)+'" wrap="off" spellcheck="false"></textarea></div><div id="minimap" class="minimap" aria-hidden="true"></div></div>';
    $('codeInput').value=text;
    function updateCode(){ const lines=$('codeInput').value.split('\n'); $('lineNumbers').textContent=lines.map((_,i)=>i+1).join('\n'); $('codeHighlight').innerHTML=lines.map((line,i)=>`<span class="code-line ${i+1===focusLine?'focus-line':''}">${highlight(line)||' '}</span>`).join(''); $('minimap').innerHTML=lines.slice(0,65).map(line=>`<i style="width:${Math.max(5,Math.min(100,line.length*2))}%"></i>`).join(''); }
    updateCode();
    const input=$('codeInput');
    input.addEventListener('input',()=>{edited(active,input.value);updateCode();});
    input.addEventListener('keydown',event=>{if(event.key==='Tab'){event.preventDefault();const start=input.selectionStart;input.setRangeText('  ',start,input.selectionEnd,'end');input.dispatchEvent(new Event('input'));}});
    function cursor(){const before=input.value.slice(0,input.selectionStart).split('\n');$('cursorStatus').textContent=`行 ${before.length}，列 ${before.at(-1).length+1}`;}
    input.addEventListener('click',cursor);input.addEventListener('keyup',cursor);
    if(focusLine) requestAnimationFrame(()=>{const line=content.querySelector('.focus-line');if(line)content.scrollTop=Math.max(0,line.offsetTop-120);});
  }
  function renderContext(){
    $('contextChip').hidden=!context;
    if(context) $('contextChip').innerHTML=fileIcon(context)+'<span class="context-name">'+esc(context.split('/').pop())+'</span><button id="contextRemove" class="icon-btn" title="移除文件上下文" aria-label="移除文件上下文">'+icon('close')+'</button>';
    document.dispatchEvent(new Event('msdemo:composer-changed'));
  }
  function setContext(path){context=path;renderContext();}
  function renderTaskWebview(view){
    const url=workspace.webviewUrl||'task.html';
    setInteractiveWebviewAddress(view,url);
    view.innerHTML=`<div class="webview-wrap"><iframe id="taskFrame" title="MindStudio 配置任务 Webview" sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" src="${esc(url)}"></iframe></div>`;
    view.querySelector('iframe').addEventListener('load',syncTask);
  }
  function storyState(){return {s1ScaleDown:true,stage:story.id==='S1'?stage:0,story:story.id,applied,candidate,exported,validationPlan,project:workspace.project,taskId:story.id==='S1'&&stage>0?'cfg-demo-027':null,owner:'IDE Agent'};}
  function syncTask(){ if(!workspace.webviewUrl) $('taskFrame')?.contentWindow.postMessage({type:'ms-demo-state',...storyState(),themeId:agentHost?agentThemeId:null},'*'); }
  function syncWebviewTheme(){
    webviewTheme.set(agentHost?agentThemeId:null);
    syncTask();
  }
  function renderDiff(){
    const original=DEMO.files['configs/model.yaml'], revised=S1.config(S1.pick({candidate}));
    const column=(text,other,kind)=>text.split('\n').map((line,i)=>`<span class="${line!==other.split('\n')[i]?kind:''}">${esc(line)||' '}</span>`).join('');
    $('editorContent').innerHTML=`<div class="diff-page s1-diff-page"><div class="diff-toolbar"><div class="s1-diff-candidates"><span>方案 ${candidate} · model.yaml</span><button data-s1-candidate="A" class="${candidate==='A'?'selected':''}" ${applied?'disabled':''}>方案 A</button><button data-s1-candidate="B" class="${candidate==='B'?'selected':''}" ${applied?'disabled':''}>方案 B</button></div><button id="rejectDiff" class="secondary-btn">返回比较</button><button id="applyDiff" class="primary-btn" ${applied?'disabled':''}>${applied?'已保留':'保留方案 '+candidate}</button></div><div class="s1-diff-locks">GBS=128 · 16K · 模型 / Top-K / 数值策略不变 · 不重置 checkpoint 与数据进度</div>${window.MS_EDITOR?.ready?'<div id="monacoDiff" class="monaco-diff-host"></div>':`<div class="diff-grid"><div><h3>32 卡新草稿</h3><pre>${column(original,revised,'removed')}</pre></div><div><h3>候选 ${candidate}</h3><pre>${column(revised,original,'added')}</pre></div></div>`}</div>`;
    if(window.MS_EDITOR?.ready)window.MS_EDITOR.mountDiff($('monacoDiff'),original,revised,'yaml');
    $('rejectDiff').onclick=()=>goStage(5);$('applyDiff').onclick=applyChange;
  }
  function renderStoryPreview(){ $('editorContent').innerHTML=`<article class="story-preview"><small>${esc(story.id)} / SCENARIO PREVIEW</small><h1>${esc(story.title)}</h1><p>${esc(story.role)}</p><p>${esc(story.description)}</p><div class="route">${esc(story.handoff)}</div><p class="scope">此故事已预留入口，尚未制作完整操作脚本。当前仅展示目标流程，不产生检查结果或通过状态。</p><button class="primary-btn" id="backToS1">返回 S1 完整演示</button></article>`; $('backToS1').onclick=()=>selectStory('S1'); }
  function welcome(){
    const cards=chatSuggestions.map(({action,glyph,label})=>`<button type="button" class="suggestion" data-action="${action}">${icon(glyph)}<span>${label}</span>${icon('arrow-right')}</button>`).join('');
    return `<div class="welcome ide-chat-only"><div class="welcome-mark">${icon('copilot-large')}</div><h2>使用 Agent 构建</h2><p>从代码到运行，描述你要完成的任务。Agent 可以使用工作区中的文件和工具。</p><div class="chat-suggestions">${cards}</div><p class="shortcut-note">添加文件上下文 <kbd>Ctrl</kbd> + <kbd>#</kbd></p></div>`+agentChat.welcome(chatSuggestions);
  }
  function chatTopic(){
    if(chatTitles.has(chatSessionId))return chatTitles.get(chatSessionId);
    if(messages[0]?.historyTitle)return messages[0].historyTitle;
    const question=messages.find(m=>m.role==='user');
    if(!question)return '聊天';
    const content=document.createElement('div');content.innerHTML=question.html;
    const text=content.textContent.replace(/\s+/g,' ').trim();
    return text.length>24?text.slice(0,24)+'…':text||'聊天';
  }
  const chatMessages=$('chatMessages');
  const ideChatHost=chatMessages.parentElement;
  const composer=ideChatHost.querySelector('.interactive-input-part');
  const quickActions=$('chatQuickActions');
  function answerActions(index){
    const actions=[
      ['copy',index,'复制回答','copy','Copy.svg'],
      ['feedback','up','有帮助','thumbsup','Like.svg'],
      ['feedback','down','没有帮助','thumbsdown','Dislike.svg'],
      ['retry',index,'重试回答','refresh','retry.svg'],
    ];
    return `<div class="chat-footer-toolbar wzh-chat-answer-actions">${actions.map(([action,value,label,glyph,image])=>
      `<button type="button" class="icon-btn wzh-chat-answer-action" data-${action}="${value}" title="${label}" aria-label="${label}"${action==='feedback'?' aria-pressed="false"':''}><span class="ide-chat-only">${icon(glyph)}</span><span class="agent-chat-only">${agentChat.img(image)}</span></button>`
    ).join('')}</div>`;
  }
  let lastFollowedScrollTop=0;
  function chatBottomGap(){
    return chatMessages.scrollHeight-chatMessages.clientHeight-chatMessages.scrollTop;
  }
  function scrollChatToBottom(){
    chatMessages.scrollTop=chatMessages.scrollHeight;
    lastFollowedScrollTop=chatMessages.scrollTop;
  }
  const replyResizeObserver=new ResizeObserver(()=>{
    if (!chatMessages.clientHeight) return;
    // Follow late layout changes, including inline cards, while the reader is at the end.
    if (chatMessages.scrollTop>=lastFollowedScrollTop-1 || chatBottomGap()<=1) scrollChatToBottom();
  });
  function renderChat({followReply=false,fromStart=false}={}){
    replyResizeObserver.disconnect();
    $('chatTitle').textContent=chatTopic();
    $('chatTitle').title=chatTopic();
    const draft = busy && pendingReply?.thread === messages ? pendingReply : null;
    const lastQuestion=messages.findLastIndex(m=>m.role==='user');
    const articles=messages.map((m,i)=>{
      if(m.role==='user'){
        const attachment=m.context?`<div class="request-attachments wzh-chat-qcard-anchor"><button class="wzh-chat-qcard-context-item" data-source="${esc(m.context)}">${fileIcon(m.context)}<span>${esc(m.context.split('/').pop())}</span></button></div>`:'';
        return `<article class="interactive-item-container interactive-request wzh-chat-qcard${m.context?' has-context':''}${i===lastQuestion?' is-pinned':''}">${agentChat.questionToggle()}<div class="value">${attachment}<div class="wzh-chat-qcard-text">${m.html}</div></div></article>`;
      }
      if(m.monitorPlan||m.dynamicUpdate)return `<article class="interactive-item-container interactive-response wzh-chat-message ai wzh-chat-body-content"><div class="value wzh-chat-answer">${m.html}</div></article>`;
      return `<article class="interactive-item-container interactive-response wzh-chat-message ai wzh-chat-body-content"><div class="header"><span class="thinking-complete">思考完成${icon('chevron-right')}</span></div><div class="value wzh-chat-answer">${m.html}</div>${answerActions(i)}</article>`;
    }).join('');
    const pending = draft ? `<article id="demoPendingReply" class="interactive-item-container interactive-response wzh-chat-message ai wzh-chat-body-content" aria-busy="true"><div class="header"><span class="thinking-complete" role="status">${draft.thinking ? `${icon('loading codicon-modifier-spin')}正在思考` : '思考完成' + icon('chevron-right')}</span></div>${draft.toolLoading||''}<div class="value wzh-chat-answer" inert>${draft.html}</div></article>` : '';
    chatMessages.innerHTML=articles+pending||welcome();
    quickActions.hidden=!messages.length;
    if (fromStart) chatMessages.scrollTop=lastFollowedScrollTop=0;
    else scrollChatToBottom();
    if (draft || followReply) {
      replyResizeObserver.observe(chatMessages);
      for (const article of chatMessages.children) replyResizeObserver.observe(article);
    }
    document.dispatchEvent(new Event('msdemo:chat-changed'));
  }
  function say(html,role='assistant'){messages.push({role,html,context:role==='user'?context:null});renderChat();}
  function setChatDraft(text){
    const input=$('chatInput');
    input.value=text;
    input.dispatchEvent(new Event('input'));
  }
  function fillChat(text, start = text.length) {
    if(savedProject && [mindspeedDemo.question,fsdp.question,inference.question,capacityRound?.question].includes(text)){
      $('newChat').click();
    }
    setChatDraft(text);
    const input=$(agentHost && !$('agentGui').hidden?'agentChatInput':'chatInput');
    input.focus();
    input.setSelectionRange(start, start);
    if (!start) input.scrollTop = 0;
  }
  function fillRepairDraft(text) {
    repairDraft={text:text.trim(),thread:messages};
    frame.classList.remove('chat-hidden');
    fillChat(text,0);
  }
  function replyToRepair(question) {
    const card=codeReview.createCodeChangeAnswerCard();
    card.dataset.action='repair-review';
    typeDemoReply(question,()=>({html:repairReply,trailingHtml:card.outerHTML}));
  }
  function expandEditorArea() {
    frame.classList.add('sidebar-hidden', 'terminal-hidden');
    frame.classList.remove('terminal-maximized');
    if (frame.classList.contains('chat-maximized')) $('chatMaximize').click();
  }
  function openDemoWebview(tab) {
    if (agentHost) document.dispatchEvent(new Event('msdemo:reveal-webview'));
    else if(tab==='@capture'||dynamicTabs.includes(tab)){
      frame.classList.remove('sidebar-hidden','terminal-maximized');
      frame.classList.add('terminal-hidden');
      if(frame.classList.contains('chat-maximized')) $('chatMaximize').click();
    }else expandEditorArea();
    openFile(tab);
  }
  function renderInteractiveWebview(tab) {
    const container=$('editorWebviews');
    let view;
    for (const pane of container.children) {
      pane.hidden=pane.dataset.demoView!==tab;
      if(!pane.hidden)view=pane;
    }
    if(view){
      if(tab==='@s1') view.innerHTML=S1.render(storyState());
      return;
    }
    view=document.createElement('div');
    view.dataset.demoView=tab;
    container.append(view);
    if (tab==='@capture' || dynamicTabs.includes(tab)) {
      const report=document.createElement('iframe');
      const version=dynamicTabs.indexOf(tab)+1;
      report.id=version?tab.slice(1):'captureFrame';
      report.title=label(tab);
      report.className='mindspeed-webview';
      if(version){
        const task=currentCapture();
        report.addEventListener('load',()=>{if(report.isConnected)dynamicCapture.bind(report.contentDocument,version,task);});
        report.srcdoc=dynamicCapture.report({version,choice:task?.choice});
      }else report.srcdoc=capture.report(reportPlan);
      view.append(report);
      return;
    }
    if (tab==='@task') return renderTaskWebview(view);
    if (tab==='@s1') {view.innerHTML=S1.render(storyState());return;}
    if (tab.startsWith('@mindspeed/')) {
      const id=tab.slice('@mindspeed/'.length);
      const url=mindspeedViews.get(id)||'/demo/mindspeed/workbench.html#handoff='+encodeURIComponent(id);
      setInteractiveWebviewAddress(view,url);
      view.innerHTML=`<iframe class="mindspeed-webview" title="MindSpeed 配置工作台" src="${esc(url)}" sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-popups allow-popups-to-escape-sandbox"></iframe>`;
      const embedded=view.querySelector('iframe');
      webviewTheme.register(embedded,'mindspeed');
      trackWebviewLocation(embedded,view);
      document.dispatchEvent(new CustomEvent('msi:mindspeed-frame',{detail:{id,frame:embedded}}));
      return;
    }
    if(tab===repairReviewTab){view.append(codeReview.createCodeChangeView());return;}
    const preset=presetWebviews.get(tab);
    if(preset){
      setInteractiveWebviewAddress(view,preset.url);
      preset.render(view);
      return;
    }
    setInteractiveWebviewAddress(view,tab==='@fsdp'?fsdp.url:inference.url);
    if(tab==='@fsdp') {
      const prepared=nextFsdpPage;
      nextFsdpPage=undefined;
      renderFsdpWebview(view,prepared);
    }
    else {
      view.innerHTML=`<iframe id="inferenceFrame" class="mindspeed-webview" title="${inference.title}"></iframe>`;
      const iframe=$('inferenceFrame');
      webviewTheme.register(iframe,'inference');
      trackWebviewLocation(iframe,view);
      const prepared=nextInferencePage;
      nextInferencePage=undefined;
      mountInference(iframe,{url:inference.url,fallback:inference.frameUrl},prepared);
    }
  }
  async function renderFsdpWebview(content, prepared) {
    clearTimeout(fsdpView?.timer);
    content.innerHTML=`<div id="fsdpViewStatus" class="webview-status" role="status">${icon('loading codicon-modifier-spin')}正在加载策略地图</div><iframe id="fsdpStrategyFrame" class="mindspeed-webview is-loading" title="${fsdp.title}" aria-hidden="true"></iframe>`;
    const view = {frame:$('fsdpStrategyFrame'), status:$('fsdpViewStatus'), start:performance.now()};
    webviewTheme.register(view.frame,'fsdp');
    fsdpView = view;
    const page=prepared===undefined ? await online.read('fsdp',fsdp.url) : prepared;
    if (!view.frame.isConnected) return;
    function mount(source) {
      online.mount(view.frame,source,localStrategyMap,localWebviewSandbox);
      setInteractiveWebviewAddress(content,source?fsdp.url:localStrategyMap);
      if (!source && visibleWebview()==='@fsdp') notify('线上策略地图不可用，已打开随附快照');
      view.timer=setTimeout(()=>{
        if (!view.frame.isConnected) return;
        if (source) { mount(null); return; }
        view.status.innerHTML='策略地图加载超时 <button class="secondary-btn" type="button">重新加载</button>';
        view.status.querySelector('button').onclick=()=>renderFsdpWebview(content);
      },8000);
    }
    mount(page);
  }
  const inferenceLoads = new WeakMap();
  async function mountInference(iframe, route, prepared) {
    const load={};
    clearTimeout(inferenceLoads.get(iframe)?.timer);
    inferenceLoads.set(iframe,load);
    const page=prepared===undefined ? await online.read('inference',route.url) : prepared;
    if (!iframe.isConnected || inferenceLoads.get(iframe)!==load) return;
    function mount(source) {
      online.mount(iframe,source,route.fallback,localWebviewSandbox);
      setInteractiveWebviewAddress(iframe.parentElement,source?route.url:new URL(route.fallback,document.baseURI).href,route.url);
      if (!source && visibleWebview()==='@inference') notify('线上部署评估不可用，已打开随附快照');
    }
    mount(page);
    if (page) load.timer=setTimeout(()=>{
      if (iframe.isConnected && inferenceLoads.get(iframe)===load) mount(null);
    },8000);
  }
  function cancelResponse() {
    cancelPreflight();
    clearTimeout(timer);
    pendingReply?.controller.abort();
    pendingReply=null;
    busy=false;
  }
  function questionHtml(question) {
    return `<p>${esc(question).replace(/\n/g, '<br>')}</p>`;
  }
  async function typeDemoReply(question, answer, {attachContext=false}={}) {
    if (busy) return;
    messages.push({role:'user',html:questionHtml(question),context:attachContext?context:null});
    const input=$('chatInput');
    input.value='';
    input.dispatchEvent(new Event('input'));
    const draft = {thread:messages, controller:new AbortController(), thinking:true, html:''};
    pendingReply=draft;
    busy=true;
    updateGuide();
    renderChat();
    const current=()=>busy && pendingReply===draft && draft.thread===messages;
    const result=Promise.resolve().then(()=>answer(draft.controller.signal)).catch(error=>({html:`<p>本次处理未完成。${esc(error.message)}</p>`}));
    const [response]=await Promise.all([result,new Promise(resolve=>setTimeout(resolve,1000))]);
    if (!current()) return;
    const {onComplete, toolLoading, trailingHtml, ...message}=response;
    function finish() {
      if (!current()) return;
      pendingReply=null;
      busy=false;
      messages.push({role:'assistant',...message,html:message.html+(trailingHtml||'')+captureReportLink(message.reportPlan)});
      updateGuide();
      renderChat({followReply:true});
      onComplete?.();
    }
    draft.thinking=false;
    draft.toolLoading=toolLoading;
    renderChat();
    if (toolLoading) {
      timer=setTimeout(finish,1000);
      return;
    }
    streamReply(response.html,$('demoPendingReply').querySelector('.value'),current,finish);
  }
  function streamReply(html,target,current,finish) {
    const tokens = html.match(/<[^>]+>|&[\w#]+;|[^]/gu);
    let partial='';
    let cursor=0;
    function type() {
      if (!current()) return;
      // Append complete HTML tags and entities so links and table cells stay intact.
      let visible=0;
      while (cursor < tokens.length && visible < 6) {
        const token=tokens[cursor++];
        partial+=token;
        if (!token.startsWith('<')) visible++;
      }
      if (cursor < tokens.length) {
        const pinned=chatBottomGap()<24;
        target.innerHTML=partial;
        if (pinned) scrollChatToBottom();
        timer=setTimeout(type,26);
        return;
      }
      finish();
    }
    type();
  }
  async function readWebviewData(kind, url, fallback, extract, signal) {
    const published=await online.read(kind,url,signal);
    if (signal.aborted) return {data:null,page:null};
    return new Promise(resolve=>{
      const evaluator=document.createElement('iframe');
      evaluator.hidden=true;
      let page=published, timeout;
      const abort=()=>finish(null);
      function evaluate() {
        online.mount(evaluator,page,fallback,'allow-scripts');
        timeout=setTimeout(()=>{
          if (!page) { finish(null); return; }
          page=null;
          evaluate();
        },8000);
      }
      function finish(data) {
        clearTimeout(timeout);
        evaluator.remove();
        window.removeEventListener('message',receive);
        signal.removeEventListener('abort',abort);
        resolve({data,page:signal.aborted?null:page});
      }
      function receive(event) {
        if (event.source!==evaluator.contentWindow || event.origin!=='null') return;
        const data=extract(event.data);
        if (data) finish(data);
      }
      window.addEventListener('message',receive);
      signal.addEventListener('abort',abort,{once:true});
      evaluate();
      document.body.append(evaluator);
    });
  }
  function openReplyView(tab,id) {
    $(id)?.closest('[data-demo-view]').remove();
    openDemoWebview(tab);
  }
  function captureReportLink(plan) {
    if (!plan) return '';
    return '<p><a href="#capture" data-action="capture-view" data-plan="'+esc(JSON.stringify(plan))+'">'+
      icon('link')+' '+(plan.dynamic ? dynamicCapture.reportLabels[plan.version-1] : '查看采集报告 · v'+plan.version)+'</a></p>';
  }
  // Only preflight and the scripted user turn belong to the current chat.
  // Each confirmed task keeps its own clock and originating message list.
  let preflight=null, runningCapture=null,taskNumber=0;
  const tasks=window.MS_CAPTURE_TASKS({
    onStop:task=>finishCapture(task,true),
    onResult:task=>{
      document.dispatchEvent(new Event(agentHost?'msagent:open':'msi:window-open'));
      selectChatHistory(task.session,true);
    }
  });
  function openCapture(plan) {
    if(plan.dynamic)return openDemoWebview(dynamicTabs[plan.version-1]);
    reportPlan=plan;
    openReplyView('@capture','captureFrame');
  }
  function currentCapture(){
    return messages.find(m=>m.monitorPlan)?.monitorPlan;
  }
  function clearDynamicTabs(){
    tabs=tabs.filter(t=>!dynamicTabs.includes(t));
    if(dynamicTabs.includes(active))active=tabs.at(-1)||'';
    renderTabs();
    renderEditor();
  }
  function planMessage(task){
    const phase=dynamicCapture.phases[task.index];
    return dynamicCapture.intro(phase,task.stopped)+
      (phase.configured?captureReportLink(dynamicCapture.plan(1)):'');
  }
  function taskMessage(task){
    return '<p>已创建后台任务。可以关闭监控窗口，结果会发回这里。</p>'+
      '<div data-dc-card="'+task.id+'">'+dynamicCapture.taskCard(task)+'</div>';
  }
  function resultMessage(task){
    const phase=dynamicCapture.phases[task.index];
    return {role:'assistant',dynamicUpdate:true,html:'<div class="dc-delivery">任务完成　·　'+task.id+'　·　'+task.completedAt+'</div>'+
      dynamicCapture.findings(phase,esc,task.choice)+captureReportLink(dynamicCapture.plan(4))};
  }
  function dynamicTranscript(question,history=false){
    const task={index:history?dynamicCapture.phases.length-1:0,session:history?'dynamic-capture':chatSessionId};
    const prompt=questionHtml(question).replace(/@([\w.-]+)/,'<a href="#" data-action="capture-file" data-path="runtime/job_status.json">@$1</a>');
    const thread=[{role:'user',html:prompt,historyTitle:dynamicCapture.label},
      {role:'assistant',capturePlan:dynamicCapture.plan(1),monitorPlan:task,html:planMessage(task)}];
    if(history){
      Object.assign(task,{id:'DC-000',choice:'A',completedAt:'历史演示'});
      thread.push({role:'user',html:questionHtml(dynamicCapture.approval)},
        {role:'assistant',dynamicUpdate:true,html:taskMessage(task)},resultMessage(task));
    }
    return thread;
  }
  function startDynamicRun(question=dynamicCapture.question,scripted=true){
    if(runningCapture)return selectChatHistory(runningCapture.session,true);
    rememberChat();
    cancelResponse();
    captureWorkspace(dynamicCapture);
    clearDynamicTabs();
    openFile('runtime/alerts.json');
    const thread=dynamicTranscript(question);
    showChatSession('current-'+ ++chatSequence,thread);
    const task=currentCapture();
    task.session=chatSessionId;
    preflight=task;
    busy=true;
    updateGuide();
    let completed=0;
    function check(){
      if(preflight!==task)return;
      completed++;
      task.index=Math.floor(completed/2);
      const phase=dynamicCapture.phases[task.index];
      if(!phase.configured){
        thread[1].html=dynamicCapture.intro(phase,false,completed);
        const pinned=chatBottomGap()<24;
        chatMessages.querySelector('.dc-checks').outerHTML=thread[1].html;
        if(pinned)scrollChatToBottom();
        timer=setTimeout(check,dynamicCapture.dwell(phase)/2);
        return;
      }
      const answer=dynamicCapture.intro(phase);
      const split=answer.indexOf('</details>')+'</details>'.length;
      thread[1].html=answer.slice(0,split)+'<div class="dc-response"></div>';
      renderChat();
      streamReply(answer.slice(split),chatMessages.querySelector('.dc-response'),()=>preflight===task,finishPlan);
    }
    function finishPlan(){
      const phase=dynamicCapture.phases[task.index];
      thread[1].html=planMessage(task);
      busy=false;
      updateGuide();
      openCapture(thread[1].capturePlan);
      if(scripted){
        timer=setTimeout(()=>{
          if(preflight!==task||messages!==thread)return;
          if($('chatInput').value.trim() || $('agentChatInput')?.value.trim()){
            cancelPreflight();renderChat();return;
          }
          confirmCapture(task,'A',dynamicCapture.approval);
        },dynamicCapture.dwell(phase));
      }
      renderChat();
    }
    timer=setTimeout(check,dynamicCapture.dwell(dynamicCapture.phases[0])/2);
  }
  function cancelPreflight(){
    if(!preflight)return;
    clearTimeout(timer);
    const task=preflight;
    preflight=null;
    if(!dynamicCapture.phases[task.index].configured)task.stopped=true;
    const message=messages.find(m=>m.monitorPlan===task);
    if(message)message.html=planMessage(task);
  }
  function confirmCapture(task,choice,value){
    if(runningCapture || task.id || task.stopped)return;
    cancelPreflight();
    const thread=messages;
    const id='DC-'+String(++taskNumber).padStart(3,'0');
    Object.assign(task,{choice,id,index:dynamicCapture.phases.findIndex(p=>p.executing)});
    const card={role:'assistant',dynamicUpdate:true,html:taskMessage(task)};
    thread.push({role:'user',html:questionHtml(value)},card);
    runningCapture=task;
    tasks.update(task);
    rememberChat();
    renderChat();
    function advance(){
      if(task!==runningCapture)return;
      task.index++;
      if(task.index===dynamicCapture.phases.length-1)return finishCapture(task,false);
      card.html=taskMessage(task);
      const host=chatMessages.querySelector('[data-dc-card="'+task.id+'"]');
      if(host)host.innerHTML=dynamicCapture.taskCard(task);
      tasks.update(task);
      task.timer=setTimeout(advance,dynamicCapture.dwell(dynamicCapture.phases[task.index]));
    }
    task.timer=setTimeout(advance,dynamicCapture.dwell(dynamicCapture.phases[task.index]));
  }
  function finishCapture(task,stopped){
    if(task!==runningCapture)return;
    clearTimeout(task.timer);
    runningCapture=null;
    task.stopped=stopped;
    const thread=chatSessions.get(task.session)?.messages;
    if(!thread)return;
    const card=thread.find(m=>m.html.includes('data-dc-card="'+task.id+'"'));
    if(card)card.html=taskMessage(task);
    const activeChat=thread===messages;
    const inView=activeChat && chatMessages.getClientRects().length && !tasks.visible &&
      !document.hidden && chatBottomGap()<48;
    if(!stopped){
      task.completedAt=new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
      task.unread=!inView;
      thread.push(resultMessage(task));
    }
    tasks.update(task);
    if(activeChat){
      const y=chatMessages.scrollTop;
      renderChat();
      if(!inView)chatMessages.scrollTop=y;
    }else document.dispatchEvent(new Event('msdemo:chat-changed'));
    if(task.unread)tasks.notify(task);
  }
  function captureFollowup(task,value){
    const phase=dynamicCapture.phases[task.index];
    if(!phase.configured){
      if(task.stopped && /重新检查|重新开始|继续检查/.test(value))return startDynamicRun(dynamicCapture.question,false);
      messages.push({role:'user',html:questionHtml(value)});
      return say('<p>上次检查已中止，尚未连接训练进程。回复“重新检查”可重新查看日志和采集方案。</p>');
    }
    const match=value.match(/^(?:先|就|请|我|用|选|选择|按|执行|采用|跑|确认|方案|\s)*([AB])(?:方案|[\s，,。.!！]|$)/i);
    if(!task.id){
      cancelPreflight();
      const limits={分钟:12,秒:15,次:2};
      const numbers={十二:12,十五:15,两:2,二:2};
      const changed=[...value.matchAll(/(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*(分钟|秒|次)/g)]
        .some(([,n,unit])=>(numbers[n]??Number(n))!==limits[unit]);
      if(match && !changed && !/取消|不要|先别|暂不|改为|改成|[?？]/.test(value)){
        if(!runningCapture)return confirmCapture(task,match[1].toUpperCase(),value);
        say('<p>这个训练任务已有采集会话，结束后才能再创建。</p>');return;
      }
    }
    messages.push({role:'user',html:questionHtml(value)});
    if(!task.id){
      return say('<p>当前没有创建采集任务。A 只查 EP 5，B 加采 EP 4、6。两套方案均观察 12 分钟，最多两个 15 秒窗口。确认时请说明选 A 还是 B。</p>');
    }
    if(task.stopped)return say('<p>任务已提前结束，未生成完整分析。</p>');
    if(task.index===dynamicCapture.phases.length-1)return say('<p>本次采集已结束，建议继续训练，先检查专家 36 的路由分布。</p>'+captureReportLink(dynamicCapture.plan(4)));
    if(/^(停止采集|结束采集|取消任务)[。！]?$/.test(value)){
      finishCapture(task,true);
      return say('<p>已结束采集并断开连接，训练仍在运行。</p>');
    }
    const reply=/开销|预算|数据量/.test(value)?'方案 '+task.choice+' 最多两个 15 秒窗口，共 '+(task.choice==='A'?'960':'2,880')+' 进程秒。训练耗时增幅需要实测。':
      /为什么|告警|通信域/.test(value)?'不同成员都报过慢。只有对齐整个通信组的开始和完成时间，才能判断报慢的卡是否在等其他成员。':dynamicCapture.taskSummary(phase,task.choice);
    say('<p>'+reply+'</p>');
  }
  function openInference() { openReplyView('@inference','inferenceFrame'); }
  composer.addEventListener('submit', event => {
    if (event.target !== $('chatForm') || busy || $('chatSend').hidden) return;
    const input = $('chatInput');
    const value = input.value.trim();
    if (repairDraft?.thread===messages && repairDraft.text===value) {
      event.preventDefault();
      event.stopPropagation();
      repairDraft=null;
      replyToRepair(value);
      return;
    }
    if (value===capacityRound?.question) {
      event.preventDefault();
      event.stopPropagation();
      typeDemoReply(value,()=>({
        ...constraintReply(capacityRound),
        toolLoading:`<div class="constraint-tool-status" role="status" aria-label="正在调用 MindSpeed Config">${icon('loading codicon-modifier-spin')}${icon('tools')}${constraintToolLabel(capacityRound)}</div>`,
      }));
      return;
    }
    const previous=messages.at(-1)?.capturePlan;
    if(!currentCapture() && dynamicCapture.matches(value)){
      event.preventDefault();
      event.stopPropagation();
      input.value='';
      input.dispatchEvent(new Event('input'));
      return startDynamicRun(value,false);
    }
    const task=currentCapture();
    if(task && (!value.startsWith('@')||dynamicCapture.matches(value))){
      event.preventDefault();
      event.stopPropagation();
      setChatDraft('');
      return captureFollowup(task,value);
    }
    const captureReply=capture.reply(value,previous?.dynamic ? null : previous,esc);
    if (captureReply) {
      captureWorkspace(captureDemo(captureReply.capturePlan));
      event.preventDefault();
      event.stopPropagation();
      typeDemoReply(value,()=>({
        ...captureReply,
        onComplete:captureReply.reportPlan ? ()=>openCapture(captureReply.reportPlan) : undefined,
      }));
      return;
    }
    const inferencePlan = inference.isPlan(value);
    const inferenceQuestion = inference.isQuestion(value);
    const isPlan = fsdp.isPlan(value);
    if (!inferencePlan && !inferenceQuestion && !isPlan && !fsdp.isQuestion(value)) return;
    event.preventDefault();
    event.stopPropagation();
    if (inferencePlan) {
      replyToRepair(value);
      return;
    }
    if (inferenceQuestion) {
      typeDemoReply(value,async signal=>{
        const {data,page}=await readWebviewData('inference',inference.url,inference.frameUrl,
          result=>result?.type==='insightchat:inference-results' && result.hash===inference.hash &&
            Array.isArray(result.candidates) ? result.candidates : null,signal);
        return {...inference.answer(data,esc),onComplete:()=>{
          nextInferencePage=page;
          openInference();
        }};
      });
      return;
    }
    if (isPlan) {
      typeDemoReply(value,()=>({html:'<p>复验计划已整理。按选中的模块范围生成独立候选配置，保留全保留基线。两组使用相同负载短跑，逐 Rank 记录设备峰值、主机内存和整步耗时，再核对 loss。超出预算、步时未达到目标或 loss 不一致时，回退到基线配置。</p><p>当前为策略地图演示，复验尚未运行。</p>'}));
      return;
    }
    typeDemoReply(value,async signal=>{
      const {data,page}=await readWebviewData('fsdp',fsdp.url,localStrategyMap,
        result=>result?.type==='insightchat:fsdp-ready' ? result.summary : null,signal);
      return {...fsdp.answer(esc,data),onComplete:()=>{
        nextFsdpPage=page;
        openReplyView('@fsdp','fsdpStrategyFrame');
      }};
    });
  }, true);
  window.addEventListener('message', event => {
    if (event.data?.type!=='insightchat:mindspeed-apply' || !visibleWebview()?.startsWith('@mindspeed/')) return;
    const workbench=webviews.querySelector('[data-demo-view]:not([hidden]) .mindspeed-webview');
    if (!workbench || event.source!==workbench.contentWindow || event.origin!==new URL(workbench.src).origin) return;
    fillRepairDraft(mindspeedRepairText);
  });
  window.addEventListener('message', event => {
    const embedded = $('fsdpStrategyFrame');
    const plan = event.data;
    if (!embedded || event.source !== embedded.contentWindow || event.origin !== (embedded.dataset.source==='online'?'null':location.origin)) return;
    if (plan?.type === 'insightchat:fsdp-ready') {
      const view=fsdpView;
      if (!view?.status.isConnected) return;
      clearTimeout(view.timer);
      view.timer=setTimeout(()=>{
        view.status.remove();
        view.frame.classList.remove('is-loading');
        view.frame.removeAttribute('aria-hidden');
      }, Math.max(0,500-(performance.now()-view.start)));
      return;
    }
    if (visibleWebview()!=='@fsdp' || plan?.type !== 'insightchat:fsdp-plan') return;
    fillRepairDraft(fsdp.formatPlan(plan));
    notify('方案已填入聊天框');
  });
  window.addEventListener('message', event => {
    const embedded = $('inferenceFrame');
    if (!embedded || event.source !== embedded.contentWindow || event.origin !== (embedded.dataset.source==='online'?'null':location.origin)) return;
    const message = event.data;
    if (message?.type==='insightchat:inference-ready') {
      clearTimeout(inferenceLoads.get(embedded)?.timer);
      return;
    }
    if (visibleWebview()!=='@inference') return;
    if (message?.type==='insightchat:inference-navigate' && embedded.dataset.source==='online' && typeof message.route==='string') {
      const route=online.modelingRoute(message.route);
      if (route) mountInference(embedded,route);
      return;
    }
    if (message?.type === 'insightchat:inference-plan') {
      const draft = inference.formatPlan(message.plan,{apply:message.apply===true});
      if (!draft) return;
      fillRepairDraft(draft);
      notify('实验计划已填入聊天框');
    }
  });
  function log(text,style=''){terminalLines.push(`<span class="${style}">${esc(text)}</span>`);renderPanel();}
  function renderPanel(){
    $('panelNav').querySelectorAll('button').forEach(b=>b.classList.toggle('selected',b.dataset.panel===panel));
    if(panel==='problems') $('terminalOutput').innerHTML=story.id==='S1'&&stage>0&&stage<3?'<button class="problem-row" data-file="configs/model.yaml" data-line="'+S1.line('expert_model_parallel_size')+'">'+icon('warning')+' model.yaml　DP=4 不能组成 EP=8（page-rule，演示）</button>':'当前没有已报告的静态阻断；运行仍未验证。';
    else if(panel==='output') $('terminalOutput').innerHTML=terminalLines.slice(1).join('<br>');
    else if(panel==='debug') $('terminalOutput').textContent='';
    else if(panel==='ports') $('terminalOutput').innerHTML='<span class="dim">没有转发的端口。转发端口以从本地访问远程服务。</span>';
    else $('terminalOutput').innerHTML=terminalLines.join('<br>');
    $('terminalForm').hidden=panel!=='terminal';$('terminalOutput').scrollTop=$('terminalOutput').scrollHeight;
  }
  const fixturePaths=['configs/baseline-64.yaml','configs/model.yaml','configs/runtime.yaml','scripts/train_npu.sh','data/dataset_manifest.json'];
  function updateGuide(){
    const isS1=story.id==='S1', step=S1.beats[Math.min(stage,9)];
    $('stepIndex').textContent=isS1?String(stage+1).padStart(2,'0')+' / 10':story.id+' / 预览';
    $('stepTitle').textContent=isS1?step[0]:story.short+' · 故事入口';
    $('stepDescription').textContent=isS1?step[1]:'此场景主入口：'+story.handoff.split(' → ')[0];
    $('nextStep').innerHTML=esc(isS1?(stage===6?'审阅方案 '+candidate+' Diff':stage===7?'保留方案 '+candidate:step[2]):'查看场景说明')+icon('arrow-right');
    $('nextStep').disabled=busy;$('prevStep').disabled=!isS1||stage===0||busy;
    $('s1Progress').style.width=(isS1?(stage+1)/10*100:0)+'%';
    $('problemCount').textContent=isS1&&stage>0&&stage<3?'1':'0';$('statusWarnings').textContent=isS1&&stage>0&&stage<3?'1':'0';$('changesBadge').hidden=!applied;
    $('chatSend').hidden=busy;$('chatStop').hidden=!busy;$('chatSend').disabled=busy||!$('chatInput').value.trim();
    syncTask();document.dispatchEvent(new CustomEvent('msdemo:state-changed'));
  }
  function fixtureValid(){return fixturePaths.every(path=>workspace.files[path]===(path==='configs/model.yaml'&&applied?S1.config(S1.pick({candidate})):DEMO.files[path]));}
  function renderTranscript(){
    if (currentCapture() || builtInHistory.some(entry=>entry.id===chatSessionId)) beginChatSession();
    if(!stage){messages=[];renderChat();return;}
    messages=[{role:'user',html:'<p>'+esc(story.prompt)+'</p>',context:'configs/model.yaml'}];
    for(let i=1;i<=stage;i++){
      if(i===3)messages.push({role:'user',html:'<p>EP 改成 4，是不是就可以了？</p>'});
      if(i===6)messages.push({role:'user',html:'<p>这两个方案哪个更值得上机？</p>'});
      messages.push({role:'assistant',html:'<div class="s1-beat-message"><small>'+String(i).padStart(2,'0')+' / '+esc(S1.beats[i][0])+'</small>'+S1.dialogue[i]+(i===stage?'<button class="s1-chat-action" data-action="evidence">展开当前证据 ↗</button>':'')+'</div>'});
    }
    renderChat();
  }
  function goStage(value){
    if(story.id!=='S1'||busy)return;
    if(!fixtureValid())return notify('来源已偏离固定样例；请在演示设置恢复初始工程后重演。');
    value=Math.max(0,Math.min(9,value));
    if(value>=8&&!applied)return;
    if(applied&&value<8){workspace.files['configs/model.yaml']=DEMO.files['configs/model.yaml'];applied=false;dirty.delete('configs/model.yaml');}
    stage=value;exported=stage===9&&exported;
    frame.classList.remove('chat-hidden');
    if (stage===7 && agentHost) document.dispatchEvent(new CustomEvent('msi:window-open'));
    renderTranscript();openFile(stage===0?'configs/model.yaml':stage===7?'@diff':'@s1');updateGuide();renderPanel();
  }
  function startCheck(prompt){
    if(savedProject){beginChatSession();messages=[];}
    if(story.id!=='S1')return showStoryInfo();if(busy)return;
    if(stage>0)return openFile('@s1');
    if(!fixtureValid()){say('<p>当前文件已偏离故事 1 的固定样例。可编辑和展示自定义文件；不会为其套用预置检查结论。请在演示设置中恢复初始工程，再开始故事。</p>');return;}
    if (builtInHistory.some(entry=>entry.id===chatSessionId)) {
      beginChatSession();
      messages=[];
    }
    say('<p>'+esc(prompt||story.prompt)+'</p>','user');busy=true;updateGuide();
    say('<p>读取基线、新草稿与声明资源，核对模型结构和锁定目标。</p><div class="s1-inline-note">本地故事回放 · 不是实时 MCP 调用</div>');
    timer=setTimeout(()=>{busy=false;goStage(1);log('[DEMO] cfg-demo-027 / 64 → 32 ranks / 42 mapped fields / no NPU','dim');},500);
  }
  function reviewDiff(){
    if(story.id!=='S1')return showStoryInfo();
    if(stage<6)return notify('先沿故事完成分组、容量和仿真依据检查，再审阅候选。');
    if(applied){if(agentHost)document.dispatchEvent(new CustomEvent('msi:window-open'));openFile('@diff');return;}
    goStage(7);
  }
  function applyChange(){
    if(story.id!=='S1'||stage<7||busy)return false;
    if(applied)return true;
    if(!fixtureValid()){notify('来源已变更，不能应用固定演示补丁');return false;}
    workspace.files['configs/model.yaml']=S1.config(S1.pick({candidate}));dirty.add('configs/model.yaml');applied=true;stage=8;
    renderTranscript();openFile('@s1');updateGuide();renderTree();renderPanel();
    log('[DEMO] candidate '+candidate+' retained / static passed / theoretical only / runtime unverified','good');return true;
  }
  function chooseCandidate(value){
    if(story.id!=='S1'||!['A','B'].includes(value)||stage<5||busy)return;
    if(applied)return notify('已保留方案；可先点“上一步”返回 Diff 后重新选择。');
    candidate=value;exported=false;validationPlan=null;renderEditor();updateGuide();
  }
  function shortTest(){
    if(!applied)return notify('先保留候选，再按需记录真机验证计划。');
    $('budgetDialog').showModal();
  }
  function runShortTest(){
    const host=$('testHost').value.trim(), deadline=$('testDeadline').value;
    if(!host||!deadline)return notify('请填写目标主机与截止时间。');
    const budget={host,deadline,queue:$('testQueue').value,devices:Number($('testDevices').value),minutes:Number($('testMinutes').value),status:'planned-not-submitted',scope:['真实峰值与通信初始化','特性执行','checkpoint 与数据进度恢复']};
    if(budget.devices!==32||![3,5,10].includes(budget.minutes))return;
    validationPlan=budget;exported=false;if(stage===9)stage=8;
    $('budgetDialog').close();openFile('@s1');updateGuide();notify('已记录计划；未提交真实作业，重新导出可带上此计划。');
  }
  function exportPackage(){
    if(story.id!=='S1'||!applied||stage<8)return notify('请先审阅并保留候选；导出不需要真机短测。');
    if(!fixtureValid())return notify('来源已变更，不能导出旧结论。');
    const selected=S1.pick({candidate});
    const report={demo:true,notice:'本地故事回放；未调用 MCP / Tinker / NPU；理论值未校准',task:'cfg-demo-027',project:workspace.project,scenario:'S1-scale-down-64-to-32',candidate,source:S1_EVIDENCE.source,sourceVersion:S1.get(selected).sourceVersions,locked:{totalRanks:32,globalBatch:128,sequenceLength:16384,model:'S1-synthetic-MoE',topK:2,computeDtype:'bf16',parameterDtype:'fp32'},originalChanges:[{field:'total_ranks',before:64,after:32},{field:'dp',before:8,after:4},{field:'micro_batch_size',before:1,after:2},{field:'shard_mode',before:'zero1',after:'none'}],reading:{mappedFields:S1_EVIDENCE.mappedFields,paths:fixturePaths,kind:'fixed normalized demo inputs'},evidence:S1_EVIDENCE,selectedConfig:S1.get(selected).input,diff:{path:'configs/model.yaml',before:DEMO.files['configs/model.yaml'],after:workspace.files['configs/model.yaml']},validation:{static:'passed in recorded local fixture',capacity:'theoretical-uncalibrated',simulation:'not-executed; matching measurement package missing; compatibility unverified',runtime:'not-executed',devicesUsed:0},validationPlan,uncovered:['实际设备拓扑与通信初始化','特性执行及真实峰值','checkpoint 元数据、分片加载与转换支持','已消耗样本 / token / 学习率 / 采样恢复','Tinker 匹配测量包、兼容性与性能比较','长序列完整负载、长程收敛及业务性能'],runReferences:[],files:{...workspace.files}};
    download('cfg-demo-027-scale-down-'+candidate+'.json',JSON.stringify(report,null,2),'application/json');
    exported=true;stage=9;renderTranscript();openFile('@s1');updateGuide();notify('已导出方案 '+candidate+'：配置、依据与待验项；本轮 0 NPU。');
  }
  function download(name,text,type){const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
  function showStoryInfo(){openFile('@story');}
  function next(){
    if(story.id!=='S1')return showStoryInfo();
    if(!agentHost)document.dispatchEvent(new CustomEvent('msi:window-open'));if(busy)return;
    if(stage===0)return startCheck();if(stage<7)return goStage(stage+1);if(stage===7)return applyChange();if(stage===8)return exportPackage();resetState();
  }
  function resetState(){
    cancelResponse();
    if (currentCapture() || builtInHistory.some(entry=>entry.id===chatSessionId)) beginChatSession();
    if(applied&&workspace.files['configs/model.yaml']===S1.config(S1.pick({candidate}))){workspace.files['configs/model.yaml']=DEMO.files['configs/model.yaml'];dirty.delete('configs/model.yaml');}
    stage=0;applied=false;exported=false;candidate='A';validationPlan=null;messages=[];terminalLines.length=0;terminalLines.push('<span class="dim">S1 · 本轮不占卡 · 无 MCP / 训练作业</span>');
    tabs=tabs.filter(p=>presetWebviews.has(p)||(!p.startsWith('@')&&Object.hasOwn(workspace.files,p)));active=Object.hasOwn(workspace.files,story.file)?story.file:Object.keys(workspace.files)[0];if(!tabs.includes(active))tabs.unshift(active);context=active;renderAll();renderPanel();
  }
  function selectStory(id){story=DEMO.stories.find(s=>s.id===id)||DEMO.stories[0];resetState();}
  function renderAll(){ $('storyNav').innerHTML=DEMO.stories.map(s=>`<button class="story-pill ${s.id===story.id?'active':''}" data-story="${s.id}" title="${s.id==='S1'?'完整交互演示':'故事入口 · 待扩展'}"><span>${s.id}</span>${s.short}</button>`).join('');renderTree();renderTabs();renderEditor();renderChat();renderContext();updateGuide(); }
  function openTask(){if(!agentHost)document.dispatchEvent(new CustomEvent('msi:window-open'));if(story.id!=='S1')return showStoryInfo();openDemoWebview('@task');}
  function revealSource(path,line=0){document.dispatchEvent(new CustomEvent('msi:window-open'));openFile(path,line);}
  function openSettings(){ $('projectName').value=workspace.project;$('webviewUrl').value=workspace.webviewUrl||'';$('fileConfig').value=JSON.stringify(workspace.files,null,2);$('settingsError').textContent='';$('settingsDialog').showModal(); }
  function renderNativeSettings(){ $('editorContent').innerHTML='<div class="settings-view"><h2>设置</h2><input id="settingsSearch" placeholder="搜索设置" aria-label="搜索设置"><div class="settings-group"><label for="editorFontSize">Editor: Font Size</label><p>控制以像素为单位的字体大小。</p><input id="editorFontSize" type="number" min="10" max="24" value="'+(window.MS_EDITOR?.preferences?.fontSize||14)+'"><label><input id="editorMinimap" type="checkbox" '+(window.MS_EDITOR?.preferences?.minimap?.enabled===false?'':'checked')+'> Editor › Minimap: Enabled</label><p>控制是否显示缩略图。</p></div><div class="settings-group"><label>Workbench › Color Theme</label><p>Dark Modern</p></div></div>';$('editorFontSize').onchange=()=>{const size=Math.min(24,Math.max(10,Number($('editorFontSize').value)||14));window.MS_EDITOR?.options({fontSize:size});};$('editorMinimap').onchange=()=>window.MS_EDITOR?.options({minimap:{enabled:$('editorMinimap').checked}});$('settingsSearch').oninput=()=>{const q=$('settingsSearch').value.toLowerCase();document.querySelectorAll('.settings-group').forEach(g=>g.hidden=!g.textContent.toLowerCase().includes(q));}; }
  function commandList(){const query=$('commandInput').value.toLowerCase().replace(/^>/,'').trim();const commands=[...Object.keys(workspace.files).map(p=>({name:p,kind:'文件',run:()=>openFile(p)})),...Array.from(presetWebviews,([tab,{title}])=>({name:'查看: 打开'+title,kind:'命令',run:()=>openFile(tab)})),{name:'查看: 切换终端',kind:'命令',run:()=>frame.classList.toggle('terminal-hidden')},{name:'查看: 切换主侧栏',kind:'命令',run:()=>frame.classList.toggle('sidebar-hidden')},{name:'聊天: 新建聊天',kind:'命令',run:()=>$('newChat').click()},{name:'首选项: 打开设置 (UI)',kind:'命令',run:()=>openFile('@settings')},{name:'文件: 保存',kind:'命令',run:persist}].filter(c=>c.name.toLowerCase().includes(query));commandList.items=commands;commandList.index=0;renderCommands();}
  function renderCommands(){$('commandResults').innerHTML=commandList.items.map((c,i)=>`<button class="command-item ${i===commandList.index?'selected':''}" data-command-index="${i}">${c.kind==='文件'?fileIcon(c.name):icon('terminal')}<span>${esc(c.name)}</span><small>${c.kind}</small></button>`).join('')||'<p style="padding:10px">没有匹配项</p>';}
  function openCommands(query=''){$('commandInput').value=typeof query==='string'?query:'';$('commandDialog').showModal();commandList();$('commandInput').focus();}
  function runCommand(index){const item=commandList.items[index];if(item){$('commandDialog').close();item.run();}}
  function showMenu(anchor,items,{focusFirst=true,above=false}={}){
    const menu=$('nativeMenu');
    const rect=anchor.getBoundingClientRect();
    const agentComposer=anchor.closest('#agentComposer');
    menu.classList.toggle('agent-composer-menu',Boolean(agentComposer));
    if(agentComposer){
      const theme=getComputedStyle(agentComposer);
      for(const token of ['--surface-1','--foreground','--divider-strong','--state-hover','--brand-blue','--font-sans']){
        menu.style.setProperty(token,theme.getPropertyValue(token));
      }
    }
    menu.innerHTML=items.map((item,i)=>item===null?'<hr>':`<button role="menuitem" data-menu-index="${i}"><span>${item.label}</span><span class="shortcut">${item.key||''}</span></button>`).join('');
    menu.style.maxHeight=above?Math.max(0,rect.top-8)+'px':'';
    menu.style.overflowY=above?'auto':'';
    menu.hidden=false;
    menu.style.left=Math.max(4,Math.min(innerWidth-menu.offsetWidth-5,rect.left))+'px';
    const top=above?rect.top-menu.offsetHeight-4:Math.min(innerHeight-menu.offsetHeight-5,rect.bottom+3);
    menu.style.top=Math.max(4,top)+'px';
    menu.onclick=e=>{const b=e.target.closest('[data-menu-index]');if(!b)return;menu.hidden=true;items[Number(b.dataset.menuIndex)]?.run?.();};
    if(focusFirst)menu.querySelector('button')?.focus();else{menu.tabIndex=-1;menu.focus();}
  }
  function newFile(){frame.classList.remove('sidebar-hidden');$('fileTree').hidden=false;renderTree();const form=document.createElement('form');form.className='tree-new-file';form.innerHTML='<span class="codicon codicon-file"></span><input aria-label="新文件路径" placeholder="输入文件名或相对路径">';$('fileTree').prepend(form);const input=form.querySelector('input');input.focus();form.onsubmit=e=>{e.preventDefault();const path=input.value.trim();if(!validFiles({[path]:''})||Object.hasOwn(workspace.files,path))return notify('请输入有效且尚未存在的相对文件路径');workspace.files[path]='';dirty.add(path);path.split('/').slice(0,-1).reduce((prefix,n)=>{const p=prefix?prefix+'/'+n:n;collapsed.delete(p);return p;},'');openFile(path);window.MS_EDITOR?.focus();$('codeInput')?.focus();};input.onkeydown=e=>{if(e.key==='Escape'){form.remove();$('fileTree').querySelector('button')?.focus();}};}
  function historyMove(direction){const from=navigation[direction],to=navigation[direction==='back'?'forward':'back'];const path=from.pop();if(!path)return;to.push(active);openFile(path,0,false);}
  function explainFile(){if(!context)return openCommands();say('<p>解释当前文件。</p>','user');const path=context;say('<p><button class="source-link" data-source="'+esc(path)+'">'+esc(path)+'</button> '+(path.endsWith('model.yaml')?'定义了 MoE 模型结构、训练 batch、并行拓扑与重计算策略。当前重计算粒度为 <code>selective</code>。启动时还需结合 shell 参数和实际运行日志核对最终采用值。':path.endsWith('train_npu.sh')?'是 NPU 训练启动脚本：设置设备可见性，通过 torchrun 启动训练，并传入 batch、序列长度、数值精度与重计算参数。':'是当前训练工程的一部分，可作为后续任务的文件上下文。')+'</p>');}
  function stopResponse(){cancelResponse();messages=messages.filter(m=>!m.html.includes('正在调用'));say('<p>响应已停止。</p>');updateGuide();}
  function resizePanel(id,variable,startValue,direction,min,max){
    $(id).addEventListener('pointerdown',event=>{if(event.button!==0)return;event.preventDefault();const start=event.clientX,sy=event.clientY;const initial=startValue();document.body.classList.add('resizing');function move(e){const delta=direction==='vertical'?sy-e.clientY:(e.clientX-start)*(direction==='left'?-1:1);document.documentElement.style.setProperty(variable,Math.min(max(),Math.max(min,initial+delta))+'px');}function end(){document.body.classList.remove('resizing');window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',end);window.removeEventListener('pointercancel',end);}window.addEventListener('pointermove',move);window.addEventListener('pointerup',end);window.addEventListener('pointercancel',end);});
    $(id).addEventListener('keydown',e=>{if(!e.key.startsWith('Arrow'))return;e.preventDefault();document.documentElement.style.setProperty(variable,Math.min(max(),Math.max(min,startValue()+(['ArrowRight','ArrowUp'].includes(e.key)?20:-20)))+'px');});
  }
  $('fileTree').onclick=e=>{const file=e.target.closest('[data-file]');if(file){const path=file.dataset.file;openFile(path);Array.from($('fileTree').querySelectorAll('[data-file]')).find(b=>b.dataset.file===path)?.focus();}const folder=e.target.closest('[data-folder]');if(folder){const path=folder.dataset.folder;collapsed.has(path)?collapsed.delete(path):collapsed.add(path);renderTree();Array.from($('fileTree').querySelectorAll('[data-folder]')).find(b=>b.dataset.folder===path)?.focus();}};
  $('fileTree').onkeydown=e=>{const row=e.target.closest('.tree-row');if(!row)return;const rows=Array.from($('fileTree').querySelectorAll('.tree-row'));let index=rows.indexOf(row);if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();index=e.key==='Home'?0:e.key==='End'?rows.length-1:Math.max(0,Math.min(rows.length-1,index+(e.key==='ArrowDown'?1:-1)));rows[index]?.focus();}else if(e.key==='ArrowRight'){e.preventDefault();if(row.dataset.folder&&collapsed.has(row.dataset.folder))row.click();else rows[index+1]?.focus();}else if(e.key==='ArrowLeft'){e.preventDefault();if(row.dataset.folder&&!collapsed.has(row.dataset.folder))row.click();else{const path=row.dataset.folder||row.dataset.file;const parent=path.split('/').slice(0,-1).join('/');rows.find(r=>r.dataset.folder===parent)?.focus();}}};
  $('editorTabs').onclick=e=>{const close=e.target.closest('[data-close]');if(close)return closeTab(close.dataset.close);const tab=e.target.closest('[data-tab]');if(tab)openFile(tab.dataset.tab);};
  $('editorTabs').onkeydown=e=>{const tab=e.target.closest('[data-tab]');if(!tab)return;if(['Enter',' '].includes(e.key)){e.preventDefault();openFile(tab.dataset.tab);}if(['ArrowRight','ArrowLeft'].includes(e.key)){e.preventDefault();const index=(tabs.indexOf(tab.dataset.tab)+(e.key==='ArrowRight'?1:tabs.length-1))%tabs.length;openFile(tabs[index]);$('editorTabs').querySelector('[aria-selected=true]').focus();}};
  $('storyNav').onclick=e=>{const b=e.target.closest('[data-story]');if(b)selectStory(b.dataset.story);};
  function handleChatClick(e){
    const action=e.target.closest('[data-action]')?.dataset.action;
    if(['capture-expand','capture-save','capture-copy'].includes(action)) return capture.cardAction(e.target.closest('[data-action]'),action);
    if(action==='capture-file'){
      e.preventDefault();
      const path=e.target.closest('[data-path]').dataset.path;
      return revealSource(path==='logs/'?'logs/run_1214.log':path);
    }
    if(action==='capture-start') return selectChatHistory('capture-plan');
    if(action==='dynamic-capture-start') return startDynamicRun();
    if(action==='dynamic-task'){
      e.preventDefault();
      const task=currentCapture();
      if(task?.id){tasks.update(task);tasks.open(task.id);}
      return;
    }
    if(action==='capture-view'){
      e.preventDefault();
      return openCapture(JSON.parse(e.target.closest('[data-plan]').dataset.plan));
    }
    if(action==='repair-review'){openDemoWebview(repairReviewTab);return;}
    if(action==='fsdp-map'||action==='inference-view')e.preventDefault();
    if(action)({'fsdp-optimize':()=>fillChat(fsdp.question),'fsdp-map':()=>openDemoWebview('@fsdp'),'inference-start':()=>fillChat(inference.question),'inference-view':()=>openDemoWebview('@inference'),'constraint-capacity':()=>fillChat(capacityRound.question),start:()=>startCheck(),task:openTask,evidence:()=>openDemoWebview('@s1'),test:shortTest,export:exportPackage,explain:explainFile,files:()=>openCommands()})[action]?.();
    const source=e.target.closest('[data-source]');if(source)revealSource(source.dataset.source,Number(source.dataset.line)||0);
    const copy=e.target.closest('[data-copy]');
    if(copy){
      const text=messages[Number(copy.dataset.copy)]?.copyText??copy.closest('article').querySelector('.value').textContent;
      if(navigator.clipboard)navigator.clipboard.writeText(text).then(()=>{
        const ideIcon=copy.querySelector('.ide-chat-only'),agentIcon=copy.querySelector('.agent-chat-only');
        ideIcon.innerHTML=agentIcon.innerHTML=icon('check');
        copy.classList.add('is-copied');
        setTimeout(()=>{copy.classList.remove('is-copied');ideIcon.innerHTML=icon('copy');agentIcon.innerHTML=agentChat.img('Copy.svg');},1200);
      }).catch(()=>notify('浏览器未允许复制'));
    }
    const feedback=e.target.closest('[data-feedback]');
    if(feedback){
      const selected=feedback.getAttribute('aria-pressed')!=='true';
      for(const button of feedback.parentElement.querySelectorAll('[data-feedback]')){
        const pressed=selected&&button===feedback;
        const glyph=button.dataset.feedback==='up'?'thumbsup':'thumbsdown';
        button.querySelector('.ide-chat-only').innerHTML=icon(pressed?glyph+'-filled':glyph);
        button.setAttribute('aria-pressed',String(pressed));
        button.classList.toggle('is-active',pressed);
      }
    }
    const retry=e.target.closest('[data-retry]');if(retry){const m=messages[Number(retry.dataset.retry)];if(m&&!busy){messages.splice(Number(retry.dataset.retry),1);messages.push(m);renderChat();}}
  }
  chatMessages.addEventListener('click',handleChatClick);
  $('chatQuickActions').addEventListener('click',handleChatClick);
  $('chatForm').onsubmit=e=>{e.preventDefault();const value=$('chatInput').value.trim();if(!value||busy)return;$('chatInput').value='';updateGuide();if(story.id!=='S1'){say('<p>'+esc(value)+'</p>','user');notify(story.id+' 暂为场景入口，完整操作脚本待扩展。');}else if(stage===0)startCheck(value);else if(/下一步|继续/.test(value))next();else if(/EP|分组|容量|显存|方案|仿真/i.test(value))next();else{say('<p>'+esc(value)+'</p>','user');if(/来源|任务|记录/.test(value))openTask();else if(/修改|diff|修复/i.test(value))reviewDiff();else if(/短测|验证/.test(value))shortTest();else if(/保存|导出/.test(value))exportPackage();else if(/解释/.test(value))explainFile();else say('<p>当前为固定故事回放。可点击下方“下一步”继续讲述，或打开当前证据。</p>');}};
  $('chatInput').oninput=({currentTarget:input})=>{
    $('chatSend').disabled=busy||!input.value.trim();
    input.style.height='auto';
    const height=input.scrollHeight;
    if (height) input.style.height=height+'px';
    document.dispatchEvent(new Event('msdemo:composer-changed'));
  };
  $('chatInput').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('chatForm').requestSubmit();}};
  $('contextChip').onclick=e=>{if(e.target.closest('button'))setContext('');};
  $('hostMode').onchange=()=>{if($('hostMode').value==='msagent')document.dispatchEvent(new CustomEvent('msagent:open'));else document.dispatchEvent(new CustomEvent('msi:window-open'));};
  $('nextStep').onclick=next;$('prevStep').onclick=()=>goStage(stage-1);$('runShortTest').onclick=runShortTest;$('resetDemo').onclick=()=>{resetState();notify('当前故事已重置');};$('newChat').onclick=()=>{cancelResponse();messages=[];renderChat();updateGuide();};$('chatStop').onclick=stopResponse;
  function s1Action(action){({next,export:exportPackage,plan:shortTest,diff:reviewDiff,evidence:()=>openFile('@s1')})[action]?.();}
  function handleEvidenceClick(e){
    const c=e.target.closest('[data-s1-candidate]');if(c)chooseCandidate(c.dataset.s1Candidate);
    const source=e.target.closest('[data-s1-source]');if(source)revealSource(source.dataset.s1Source,Number(source.dataset.line)||0);
    const action=e.target.closest('[data-s1-action]');if(action)s1Action(action.dataset.s1Action);
  }
  $('editorContent').addEventListener('click',handleEvidenceClick);
  webviews.addEventListener('click',handleEvidenceClick);
  $('sidebarToggle').onclick=()=>frame.classList.toggle('sidebar-hidden');$('chatToggle').onclick=()=>frame.classList.toggle('chat-hidden');$('panelToggle').onclick=()=>frame.classList.toggle('terminal-hidden');$('terminalClose').onclick=()=>frame.classList.add('terminal-hidden');
  $('treeCollapse').onclick=()=>{if(collapsed.size)collapsed.clear();else Object.keys(workspace.files).forEach(p=>p.split('/').slice(0,-1).reduce((prefix,n)=>{const path=prefix?prefix+'/'+n:n;collapsed.add(path);return path;},''));renderTree();};
  $('projectHeading').onclick=()=>{const hidden=$('fileTree').hidden;$('fileTree').hidden=!hidden;$('projectHeading').setAttribute('aria-expanded',String(hidden));$('projectHeading').querySelector('.codicon').className='codicon codicon-chevron-'+(hidden?'down':'right');};
  document.querySelector('.activitybar').onclick=e=>{const a=e.target.closest('[data-activity]');if(!a)return;document.querySelectorAll('.activity').forEach(b=>b.classList.toggle('active',b===a));({explorer:()=>frame.classList.toggle('sidebar-hidden'),search:()=>openCommands(),diff:()=>stage>=1?reviewDiff():openFile('scripts/train_npu.sh'),run:()=>{frame.classList.remove('terminal-hidden');openFile('scripts/train_npu.sh');},settings:()=>showMenu(a,[{label:'命令面板…',key:'Ctrl+Shift+P',run:()=>openCommands('>')},null,{label:'设置',key:'Ctrl+,',run:()=>openFile('@settings')},{label:'键盘快捷方式',key:'Ctrl+K Ctrl+S',run:()=>openCommands('>查看')},null,{label:'关于',run:()=>$('aboutDialog').showModal()}]),extensions:()=>showMenu(a,[{label:'GitHub Copilot Chat',run:()=>{frame.classList.remove('chat-hidden');}},{label:'Python',run:()=>openFile('src/train.py')},{label:'Remote - SSH',run:()=>frame.classList.remove('terminal-hidden')}])})[a.dataset.activity]?.();};
  $('panelNav').onclick=e=>{const p=e.target.closest('[data-panel]');if(p){panel=p.dataset.panel;renderPanel();}};
  $('terminalOutput').onclick=e=>{const f=e.target.closest('[data-file]');if(f)openFile(f.dataset.file,Number(f.dataset.line));};
  $('problemsStatus').onclick=()=>{panel='problems';frame.classList.remove('terminal-hidden');renderPanel();};
  $('terminalForm').onsubmit=e=>{e.preventDefault();const cmd=$('terminalInput').value.trim();$('terminalInput').value='';log('linlan@npu-dev-01:~/'+workspace.project+'$ '+cmd);if(cmd==='help')log('bash: ls, pwd, cat <file>, clear, git status','dim');else if(cmd==='ls')log([...new Set(Object.keys(workspace.files).map(p=>p.split('/')[0]))].join('  '));else if(cmd==='pwd')log('/home/linlan/'+workspace.project);else if(cmd.startsWith('cat ')){const path=cmd.slice(4).trim();log(Object.hasOwn(workspace.files,path)?workspace.files[path]:'cat: '+path+': No such file or directory');}else if(cmd==='git status'||cmd==='git status --short')log(' M scripts/train_npu.sh');else if(cmd==='clear'){terminalLines.length=0;renderPanel();}else if(cmd)log('bash: '+cmd.split(' ')[0]+': command not found','warn');};
  $('settingsOpen').onclick=openSettings;$('saveSettings').onclick=()=>{try{const files=JSON.parse($('fileConfig').value);if(!validFiles(files))throw new Error('请提供非空的“相对文件路径 → 文本内容”JSON 对象。');const url=$('webviewUrl').value.trim();if(!validUrl(url))throw new Error('Webview 地址仅支持完整的 http / https URL。');const project=$('projectName').value.trim();if(!project||project.length>80)throw new Error('工程名请使用 1–80 个字符。');cancelResponse();workspace={files,project,webviewUrl:url};stage=0;applied=false;exported=false;candidate='A';validationPlan=null;messages=[];tabs=Object.keys(files).slice(0,2);active=tabs[0];context=active;collapsed.clear();dirty.clear();persist();$('settingsDialog').close();renderAll();}catch(err){$('settingsError').textContent=err.message;}};
  $('restoreWorkspace').onclick=()=>{workspace=fresh();story=DEMO.stories[0];tabs=['configs/model.yaml','scripts/train_npu.sh'];resetState();persist();$('settingsDialog').close();};
  $('commandOpen').onclick=openCommands;$('taskbarSearch').onclick=openCommands;$('commandInput').oninput=commandList;
  $('commandResults').onclick=e=>{const b=e.target.closest('[data-command-index]');if(b)runCommand(Number(b.dataset.commandIndex));};
  $('commandInput').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();runCommand(commandList.index);}if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();commandList.index=Math.max(0,Math.min(commandList.items.length-1,commandList.index+(e.key==='ArrowDown'?1:-1)));renderCommands();}};
  document.querySelector('.menubar').onclick=e=>{const button=e.target.closest('[data-command]');if(!button)return;const menus={files:[{label:'新建文本文件',key:'Ctrl+N',run:newFile},{label:'转到文件…',key:'Ctrl+P',run:()=>openCommands()},null,{label:'保存',key:'Ctrl+S',run:persist},{label:'关闭编辑器',key:'Ctrl+W',run:()=>document.querySelector('.editor-tab[aria-selected=true] .tab-close')?.click()}],edit:[{label:'撤销',key:'Ctrl+Z',run:()=>window.MS_EDITOR?.instance?.trigger('menu','undo')},{label:'重做',key:'Ctrl+Y',run:()=>window.MS_EDITOR?.instance?.trigger('menu','redo')},null,{label:'查找',key:'Ctrl+F',run:()=>window.MS_EDITOR?.action('actions.find')}],selection:[{label:'全选',key:'Ctrl+A',run:()=>{window.MS_EDITOR?.action('editor.action.selectAll');$('codeInput')?.select();}},{label:'展开选择',key:'Shift+Alt+→',run:()=>window.MS_EDITOR?.action('editor.action.smartSelect.expand')}],view:[{label:'命令面板…',key:'Ctrl+Shift+P',run:()=>openCommands('>')},null,{label:'主侧栏',key:'Ctrl+B',run:()=>frame.classList.toggle('sidebar-hidden')},{label:'辅助侧栏',run:()=>frame.classList.toggle('chat-hidden')},{label:'终端',key:'Ctrl+J',run:()=>frame.classList.toggle('terminal-hidden')}],go:[{label:'转到文件…',key:'Ctrl+P',run:()=>openCommands()},{label:'后退',key:'Alt+←',run:()=>historyMove('back')},{label:'前进',key:'Alt+→',run:()=>historyMove('forward')}],run:[{label:'运行和调试',key:'Ctrl+Shift+D',run:()=>{frame.classList.remove('terminal-hidden');openFile('scripts/train_npu.sh');}}],terminal:[{label:'新建终端',key:'Ctrl+Shift+`',run:()=>{frame.classList.remove('terminal-hidden');panel='terminal';renderPanel();$('terminalInput').focus();}},{label:'清除终端',run:()=>{terminalLines.length=0;renderPanel();}},{label:'切换终端',key:'Ctrl+J',run:()=>frame.classList.toggle('terminal-hidden')}],help:[{label:'显示所有命令',key:'Ctrl+Shift+P',run:()=>openCommands('>')},null,{label:'关于',run:()=>$('aboutDialog').showModal()}]};showMenu(button,menus[button.dataset.command]);};
  $('openTask').onclick=openTask;$('showDesktop').onclick=()=>$('msiWindowMinimize').click();$('remoteStatus').onclick=()=>notify('SSH 主机为演示标签，当前没有建立远程连接');
  document.addEventListener('keydown',e=>{if($('msiDesktop').dataset.activeWindow==='agent')return;if(e.ctrlKey&&e.key.toLowerCase()==='p'){e.preventDefault();openCommands(e.shiftKey?'>':'');}else if(e.ctrlKey&&e.key.toLowerCase()==='b'){e.preventDefault();frame.classList.toggle('sidebar-hidden');}else if(e.ctrlKey&&e.key.toLowerCase()==='j'){e.preventDefault();frame.classList.toggle('terminal-hidden');}else if(e.ctrlKey&&e.key.toLowerCase()==='s'){e.preventDefault();persist();}else if(e.key==='Escape')$('nativeMenu').hidden=true;});
  $('presenterToggle').onclick=()=>{document.body.classList.toggle('presenter-collapsed');const collapsed=document.body.classList.contains('presenter-collapsed');$('presenterToggle').title=collapsed?'展开演示控制台':'收起演示控制台';$('presenterToggle').setAttribute('aria-label',$('presenterToggle').title);$('presenterToggle').setAttribute('aria-expanded',String(!collapsed));window.dispatchEvent(new Event('resize'));};
  $('helpOpen').onclick=()=>$('helpDialog').showModal();$('navigateBack').onclick=()=>historyMove('back');$('navigateForward').onclick=()=>historyMove('forward');
  $('newFileButton').onclick=newFile;$('treeRefresh').onclick=renderTree;$('explorerMore').onclick=e=>showMenu(e.currentTarget,[{label:'新建文件',run:newFile},{label:'刷新',run:renderTree},{label:'折叠文件夹',run:()=>$('treeCollapse').click()}]);
  $('outlineToggle').onclick=e=>{e.currentTarget.querySelector('.codicon').classList.toggle('codicon-chevron-down');};$('timelineToggle').onclick=e=>{e.currentTarget.querySelector('.codicon').classList.toggle('codicon-chevron-down');};
  $('terminalNew').onclick=()=>{panel='terminal';renderPanel();$('terminalInput').focus();};$('terminalClear').onclick=()=>{terminalLines.length=0;renderPanel();};$('terminalExpand').onclick=()=>frame.classList.toggle('terminal-maximized');
  function chooseContext(anchor){
    showMenu(anchor,Object.keys(workspace.files).map(path=>({label:esc(path),run:()=>setContext(path)})),{above:true});
  }
  function chooseChatMode(anchor){
    showMenu(anchor,['Agent','Ask','Edit'].map(mode=>({label:mode===chatMode?'✓ '+mode:mode,run:()=>{
      chatMode=mode;
      $('agentMode').innerHTML=mode+icon('chevron-down');
      document.dispatchEvent(new Event('msdemo:composer-changed'));
    }})),{above:agentHost});
  }
  $('attachContext').onclick=e=>chooseContext(e.currentTarget);
  $('agentMode').onclick=e=>chooseChatMode(e.currentTarget);
  $('modelMode').onclick=e=>showMenu(e.currentTarget,[{label:'Auto',run:()=>{$('modelMode').innerHTML='Auto'+icon('chevron-down');}}]);
  $('chatTools').onclick=e=>showMenu(e.currentTarget,[{label:'✓  mindstudio-config',run:()=>{}},{label:'✓  工作区文件',run:()=>{}},{label:'配置工具…',run:()=>openFile('.mcp.json')}]);
  $('chatMaximize').onclick=()=>{
    const maximized=frame.classList.toggle('chat-maximized');
    const button=$('chatMaximize');
    button.title=maximized?'还原聊天大小':'最大化聊天';
    button.setAttribute('aria-label',button.title);
    button.setAttribute('aria-pressed',String(maximized));
    button.querySelector('.codicon').className='codicon codicon-screen-'+(maximized?'normal':'full');
    window.dispatchEvent(new Event('resize'));
  };
  const chatSessions=new Map();
  const mindspeedDemo=window.MS_MINDSPEED_DEMO;
  const demoHistories=[
    {id:'training-config-check',title:'检查当前训练配置',question:mindspeedDemo.question,answer:()=>mindspeedDemo.history(DEMO.files)},
    {id:'fsdp-training-optimization',title:'训练加速与显存寻优',question:fsdp.question,answer:()=>fsdp.answer(esc)},
    {id:'inference-assessment',title:'推理性能仿真',question:inference.question,answer:()=>inference.history(esc)},
    ...(capacityRound?[{id:capacitySuggestion.action,title:capacitySuggestion.label,question:capacityRound.question,answer:()=>constraintReply(capacityRound)}]:[]),
  ];
  let chatSessionId='current', chatSequence=0;
  const chatTitles=new Map();
  function rememberChat(){
    if(messages.length)chatSessions.set(chatSessionId,{title:chatTopic(),messages});
  }
  function showChatSession(id, transcript, fromStart=false){
    cancelResponse();
    chatSessionId=id;
    messages=transcript;
    frame.classList.remove('chat-hidden');
    renderChat({fromStart});
    updateGuide();
  }
  function constraintToolLabel(round) {
    const tools={
      'worldsize-v2':['validate_parallel_config','suggest_config_fixes'],
      heads:['validate_parallel_config'],
      layers:['validate_parallel_config'],
      compatibility:['validate_parallel_config','suggest_config_fixes'],
      capacity:['validate_parallel_config','estimate_training_capacity'],
    }[round.id]||[];
    return `<span class="constraint-tool-name">${tools.map(esc).join(' · ')}</span><span class="constraint-tool-server">MindSpeed Config</span>`;
  }
  function constraintReply(round) {
    const query='theme=dark&case='+encodeURIComponent(round.id);
    const standalone=esc(constraintHistory.url+'?'+query);
    const embedded=esc(constraintHistory.url+'?embed=inline&'+query);
    const label=esc(round.label);
    return {html:`<details class="constraint-tool-call" open><summary>${icon('chevron-right')}${icon('tools')}${constraintToolLabel(round)}</summary><section class="constraint-inline-card" data-theme="dark" aria-label="${label} MCP 卡片"><header class="constraint-inline-heading"><span>${label}</span><a href="${standalone}" target="_blank" rel="noopener">独立打开 ↗</a></header><iframe data-constraint-case="${esc(round.id)}" title="${label}交互卡片" src="${embedded}"></iframe></section></details><p class="constraint-answer" data-constraint-answer="${esc(round.id)}" hidden></p>`};
  }
  const builtInHistory=[
    ...demoHistories.map(({id,title,question,answer})=>({id,title,transcript:()=>[
      {role:'user',html:questionHtml(question),historyTitle:title},
      {role:'assistant',...answer()},
    ]})),
    {id:'dynamic-capture',title:dynamicCapture.label,transcript:()=>dynamicTranscript(dynamicCapture.question,true)},
    ...[[ 'capture-plan',capture ]].map(([id,demo])=>({
      id,title:demo.label,transcript:()=>demo.completedRounds(esc).flatMap(([question,response],index)=>{
        const {html,trailingHtml,...metadata}=response;
        const prompt=questionHtml(question).replace(/@([\w./-]+)/g,(_,path)=>{
          const file=demo===dynamicCapture?'runtime/job_status.json':path;
          return '<a href="#" data-action="capture-file" data-path="'+file+'">@'+path+'</a>';
        });
        return [
          {role:'user',html:prompt,historyTitle:index===0?demo.label:undefined},
          {role:'assistant',...metadata,html:html+(trailingHtml||'')+captureReportLink(metadata.reportPlan)},
        ];
      })
    })),
    ...(constraintHistory?[{id:constraintHistory.id,title:constraintHistory.title,transcript:()=>constraintHistory.rounds.flatMap((round,index)=>[
      {role:'user',html:questionHtml(round.question),historyTitle:index===0?constraintHistory.title:undefined},
      {role:'assistant',...constraintReply(round)},
    ])}]:[]),
  ];
  function chatHistoryEntries(){
    rememberChat();
    const builtInIds=new Set(builtInHistory.map(({id})=>id));
    return [
      ...builtInHistory,
      ...[...chatSessions].filter(([id])=>!builtInIds.has(id)).map(([id,session])=>({id,title:session.title})),
    ].map(({id,title})=>({id,title:chatTitles.get(id)||title,unread:chatSessions.get(id)?.messages.some(m=>m.monitorPlan?.unread),messageCount:chatSessions.get(id)?.messages.length}));
  }
  let savedProject, activeCaptureDemo=null;
  function captureWorkspace(demo){
    if(demo===activeCaptureDemo)return;
    activeCaptureDemo=demo;
    if(demo){
      savedProject ??= {workspace,active,tabs,collapsed,dirty,context,focusLine,stage,panel,
        navigation:{...navigation},lines:terminalLines.slice(),sidebar:frame.classList.contains('sidebar-hidden'),
        terminal:frame.classList.contains('terminal-hidden'),maximized:frame.classList.contains('terminal-maximized')};
      workspace={project:demo.project || 'llm-70b-pretrain',files:{...demo.files}};
      active=context=demo===dynamicCapture?'runtime/alerts.json':'scripts/run_pretrain.sh';
      tabs=[active];collapsed=new Set();dirty=new Set();focusLine=stage=0;panel='terminal';
      Object.assign(navigation,{back:[],forward:[]});
      terminalLines.splice(0,terminalLines.length,workspace.project+' · SSH · Linux · msProf CLI · 演示数据');
      frame.classList.remove('sidebar-hidden');
    }else{
      ({workspace,active,tabs,collapsed,dirty,context,focusLine,stage,panel}=savedProject);
      Object.assign(navigation,savedProject.navigation);
      terminalLines.splice(0,terminalLines.length,...savedProject.lines);
      frame.classList.toggle('sidebar-hidden',savedProject.sidebar);
      frame.classList.toggle('terminal-hidden',savedProject.terminal);
      frame.classList.toggle('terminal-maximized',savedProject.maximized);
      savedProject=null;
    }
    renderTree();renderTabs();renderEditor();renderContext();renderPanel();
  }
  function selectChatHistory(id,fromTask=false){
    rememberChat();
    const entry=builtInHistory.find(item=>item.id===id);
    const transcript=chatSessions.get(id)?.messages || entry?.transcript();
    if (!transcript) return;
    const plan=transcript.find(m=>m.capturePlan)?.capturePlan;
    if(plan?.dynamic){cancelResponse();clearDynamicTabs();}
    captureWorkspace(plan ? captureDemo(plan) : null);
    showChatSession(id,transcript,Boolean(entry));
    if(plan?.dynamic){
      const task=currentCapture();
      const unread=task.unread;
      tasks.read(task.id);
      if(unread||fromTask){scrollChatToBottom();document.dispatchEvent(new Event('msdemo:chat-changed'));}
      else if(dynamicCapture.phases[task.index].configured)openCapture(dynamicCapture.plan(1));
    }
    if(id==='capture-plan'){
      const firstReport=transcript.find(message=>message.reportPlan)?.reportPlan;
      if(firstReport)openCapture(firstReport);
    }
  }
  function beginChatSession(){
    rememberChat();
    cancelPreflight();
    captureWorkspace(null);
    chatSessionId='current-'+ ++chatSequence;
  }
  $('newChat').addEventListener('click',beginChatSession,true);
  $('chatHistory').onclick=e=>{
    showMenu(e.currentTarget,chatHistoryEntries().map(({id,title,unread})=>({label:(unread?'● ':'')+esc(title),run:()=>selectChatHistory(id)})),{focusFirst:false});
  };
  $('chatMore').onclick=e=>showMenu(e.currentTarget,[{label:'新建聊天',run:()=>$('newChat').click()},{label:'将当前文件添加到聊天',run:()=>{context=active.startsWith('@')?'':active;renderContext();}},{label:'隐藏聊天',run:()=>frame.classList.add('chat-hidden')}]);
  $('chatViewMenu').onclick=e=>showMenu(e.currentTarget,[{label:'聊天',run:()=>{}},{label:'聊天历史记录',run:()=>$('chatHistory').click()}]);
  $('editorMore').onclick=e=>showMenu(e.currentTarget,[{label:'关闭',run:()=>document.querySelector('.editor-tab[aria-selected=true] .tab-close')?.click()},{label:'关闭其他',run:()=>{tabs=[active];renderTabs();}},{label:'关闭全部',run:()=>{tabs=[];active='';renderTabs();renderEditor();renderTree();}}]);
  $('splitEditor').onclick=e=>showMenu(e.currentTarget,[{label:'并排比较当前文件',run:()=>stage>=1?reviewDiff():openFile('scripts/train_npu.sh')}]);
  $('accountButton').onclick=e=>showMenu(e.currentTarget,[{label:'GitHub Copilot',run:()=>frame.classList.remove('chat-hidden')},{label:'管理账户',run:()=>openFile('@settings')}]);
  $('remoteExplorer').onclick=e=>showMenu(e.currentTarget,[{label:'SSH: npu-dev-01',run:()=>frame.classList.remove('terminal-hidden')}]);$('copilotStatus').onclick=()=>frame.classList.toggle('chat-hidden');$('notifications').onclick=e=>showMenu(e.currentTarget,[{label:'没有新通知',run:()=>{}}]);$('branchStatus').onclick=e=>showMenu(e.currentTarget,[{label:'✓ main',run:()=>{}}]);$('syncStatus').onclick=()=>{const el=$('syncStatus').querySelector('.codicon');el.classList.add('codicon-modifier-spin');setTimeout(()=>el.classList.remove('codicon-modifier-spin'),650);};
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('#nativeMenu'))$('nativeMenu').hidden=true;});
  $('nativeMenu').onkeydown=e=>{const buttons=Array.from($('nativeMenu').querySelectorAll('button'));const index=buttons.indexOf(document.activeElement);if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();buttons[index<0?(e.key==='ArrowDown'?0:buttons.length-1):(index+(e.key==='ArrowDown'?1:buttons.length-1))%buttons.length]?.focus();}};
  window.addEventListener('ms:editor-ready',()=>{if(!active.startsWith('@')||active==='@diff')renderEditor();});
  window.addEventListener('message',e=>{if(e.source!==$('taskFrame')?.contentWindow||workspace.webviewUrl)return;const msg=e.data;if(!msg||typeof msg!=='object')return;if(msg.type==='ms-demo-ready')syncTask();if(msg.type==='ms-demo-action'&&visibleWebview()==='@task'){if(msg.action==='candidate')return chooseCandidate(msg.candidate);if(msg.action==='source'&&fixturePaths.includes(msg.path))return revealSource(msg.path,Number(msg.line)||0);({diff:reviewDiff,test:shortTest,plan:shortTest,export:exportPackage,start:()=>startCheck(),next,evidence:()=>openDemoWebview('@s1')})[msg.action]?.();}});
  resizePanel('explorerResize','--explorer-width',()=>$('explorer').offsetWidth,'right',145,()=>Math.max(145,frame.clientWidth*.3));resizePanel('chatResize','--chat-width',()=>$('chatPanel').offsetWidth,'left',250,()=>Math.max(250,frame.clientWidth*.48));resizePanel('terminalResize','--terminal-height',()=>$('terminal').offsetHeight,'vertical',80,()=>Math.max(80,frame.clientHeight*.55));
  if(!Object.hasOwn(workspace.files,active)){active=Object.keys(workspace.files)[0];tabs=Object.keys(workspace.files).slice(0,2);context=active;}
  tabs.push(...presetWebviews.keys());
  function moveSurface(surface,host,before=null) {
    if (surface.parentElement===host) return true;
    // Keep iframe browsing contexts alive while switching between windows.
    if (host.moveBefore) {
      host.moveBefore(surface,before);
      return true;
    }
    host.insertBefore(surface,before);
    return false;
  }
  function setAgentHost(enabled){
    if (agentHost===enabled) return;
    agentHost=enabled;
    const scrollTop=chatMessages.scrollTop;
    moveSurface(quickActions,enabled?$('agentQuickActions'):composer,enabled?null:composer.firstChild);
    const movedChat=moveSurface(chatMessages,enabled?$('agentMessages'):ideChatHost,enabled?null:composer);
    const movedWebviews=moveSurface(webviews,enabled?$('agentPreviewContent'):ideWebviewHost);
    if (!movedChat && chatMessages.querySelector('iframe')) renderChat();
    chatMessages.scrollTop=scrollTop;
    if (!movedWebviews) webviews.replaceChildren();
    syncWebviewTheme();
    if (!enabled && !isWebview(active)) renderEditor();
    else renderWebviews();
  }
  function webviewState(){
    const selected=isWebview(active)?active:lastWebview;
    const view=findWebview(selected);
    return {tabs:tabs.filter(isWebview).map(id=>({id,title:label(id)})),selected,...webviewAddress(view?.dataset.pageUrl)};
  }
  window.MS_DEMO=Object.freeze({
    getSnapshot:()=>({...storyState(),active,context,files:{...workspace.files},webviewUrl:workspace.webviewUrl||''}),
    appendMessage:say,typeReply:typeDemoReply,fillChat,fillRepairDraft,logMindspeed:log,
    openMindspeed:(id,url)=>{if(url)mindspeedViews.set(id,url);openDemoWebview('@mindspeed/'+id);},
    revealSource,reviewDiff:()=>{document.dispatchEvent(new CustomEvent('msi:window-open'));reviewDiff();},
    start:()=>{selectStory('S1');startCheck();},next,exportPackage,chooseCandidate,openEvidence:()=>openDemoWebview('@s1'),
    setAgentHost,webviewState,renderWebviewAddress,openWebview:openDemoWebview,closeWebview:closeTab,reloadWebview,
    setAgentTheme:value=>{agentThemeId=value;syncWebviewTheme();},
    chatHistory:chatHistoryEntries,selectChatHistory,
    chatState:()=>({id:chatSessionId,title:chatTopic(),messages,busy,context,taskId:storyState().taskId}),
    composerState:()=>({draft:$('chatInput').value,busy,context,mode:chatMode}),
    setChatDraft,setContext,chooseContext,chooseChatMode,
    renameChat:title=>{chatTitles.set(chatSessionId,title);$('chatTitle').textContent=title;$('chatTitle').title=title;document.dispatchEvent(new Event('msdemo:chat-changed'));},
    newChat:()=>$('newChat').click(),stopChat:stopResponse,
    submitChat:text=>{if(!busy){$('chatInput').value=text;$('chatForm').requestSubmit();}},
  });
  quickActions.innerHTML=chatSuggestions.map(({action,label})=>`<button type="button" class="chat-quick-action" data-action="${action}">${label}</button>`).join('');
  const syncQuickActionsFade=()=>quickActions.classList.toggle('has-overflow-right',quickActions.scrollWidth-quickActions.clientWidth-quickActions.scrollLeft>1);
  new ResizeObserver(syncQuickActionsFade).observe(quickActions);
  quickActions.addEventListener('scroll',syncQuickActionsFade,{passive:true});
  quickActions.addEventListener('focusin',({target})=>{
    if (!target.matches(':focus-visible')) return;
    const row=quickActions.getBoundingClientRect();
    const button=target.getBoundingClientRect();
    if (button.left<row.left) quickActions.scrollLeft+=button.left-row.left;
    else if (button.right>row.right) quickActions.scrollLeft+=button.right-row.right;
  });
  renderAll();renderPanel();
})();
