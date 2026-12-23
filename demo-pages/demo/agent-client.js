/* Standalone msAgent shell for the shared Demo conversation and Webviews. */
(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const icon=name=>`<span class="codicon codicon-${name}" aria-hidden="true"></span>`;
  const svgIcon=name=>`<span class="agent-svg-icon agent-svg-icon-${name}" aria-hidden="true"></span>`;
  // SVG geometry matches app/pages/chat.html window and sidebar controls.
  const windowIcons={
    minimize:`<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10"></path></svg>`,
    maximize:`<svg class="agent-window-max-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="3" width="10" height="10" rx=".5"></rect></svg>`,
    restore:`<svg class="agent-window-restore-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 5V2.5h8.5V11H11M2.5 5H11v8.5H2.5z"></path></svg>`,
    close:`<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 3.5 9 9m0-9-9 9"></path></svg>`
  };
  const windowIcon=name=>windowIcons[name];
  const CHAT=window.MS_AGENT_CHAT;
  const userName=DEMO.user?.name||'LinLan_AscendLab',userInitial=Array.from(userName.trim())[0]?.toUpperCase()||'L';
  const desktop=$('msiDesktop'),ide=document.querySelector('.ide');
  const snapshot=()=>window.MS_DEMO?.getSnapshot()||{project:DEMO.project,files:{...DEMO.files},stage:0};
  const host=window.MS_DEMO;
  let mode='gui',previewOpen=false,noticeTimer=null;
  let activeTopicPage=null;
  let filter='',externalClient='vscode',mcpTab='provider',providerEnabled=true;
  let activeDialog=null,dialogReturnFocus=null,titleEditId=null;
  const current=()=>host.chatState();
  const toolCatalog=window.MS_AGENT_TOOL_CATALOG;
  const capabilities=[
    {id:'task',name:'任务与产物',enabled:true,description:'共享任务、运行记录与产物引用'},
    {id:'training',name:'训练配置',enabled:true,description:'配置来源、交叉约束与受限验证'},
    {id:'precision',name:'精度对齐',enabled:false,description:'可比性、语义映射与精度取证'},
    {id:'memory',name:'显存与 OOM',enabled:false,description:'内存现场、容量分析与实验'},
    {id:'performance',name:'性能分析',enabled:true,description:'Profiling 分析、对比与实验'},
    {id:'operator',name:'算子工程',enabled:false,description:'算子剖析、生成与正确性检查'},
    {id:'modeling',name:'建模与仿真',enabled:false,description:'服务仿真、候选排序与校准'}
  ].map(group=>{const items=toolCatalog.tools.filter(tool=>tool.group===group.id);return{...group,items,tools:items.length};});
  const expandedToolGroups=new Set(['task']);
  const mcpEndpoint='http://127.0.0.1:20270/mcp';
  const themes=[{id:'chase',label:'追光',mode:'dark',brand:''},{id:'calc',label:'计算',mode:'light',brand:'calc'},{id:'infinite',label:'新无限',mode:'light',brand:''}];
  const themeKey='msagent-demo-theme-v1';let themeId=themes[0].id;
  try{const saved=localStorage.getItem(themeKey);if(themes.some(t=>t.id===saved))themeId=saved;}catch(_){}
  const requestedTheme=new URLSearchParams(location.search).get('agentTheme');if(themes.some(t=>t.id===requestedTheme))themeId=requestedTheme;
  function themeIcon(mode){const path=mode==='dark'?'M12 3a6.5 6.5 0 0 0 7.8 8.8A8 8 0 1 1 12 3z':'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4';return '<svg class="agent-theme-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"></path></svg>';}

  const frame=document.createElement('section');frame.id='agentClient';frame.className='agent-client';frame.hidden=true;frame.setAttribute('aria-label','MindStudio Agent 独立客户端');
  frame.innerHTML=`
    <header class="agent-titlebar" id="agentTitlebar">
      <div class="agent-title-left"><button id="agentSidebarToggle" type="button" title="收起对话侧栏" aria-label="收起对话侧栏" aria-controls="agentTopics" aria-expanded="true"><span class="agent-sidebar-menu-icon" aria-hidden="true"></span></button><div class="agent-brand-lockup"><img class="agent-brand-logo" src="assets/agent-brand-logo.svg" width="24" height="24" alt="" draggable="false"><span class="agent-brand" title="MindStudio Agent">MS Agent</span></div><div class="agent-mode-switch" role="tablist" aria-label="客户端形态"><button id="agentGuiMode" role="tab" aria-selected="true" title="GUI · 图形界面" aria-label="GUI · 图形界面">${svgIcon('gui')}</button><button id="agentTuiMode" role="tab" aria-selected="false" title="TUI · 终端界面" aria-label="TUI · 终端界面">${svgIcon('terminal')}</button></div><span id="agentTuiContext" class="agent-tui-context"></span></div>
      <div class="agent-title-right"><button id="agentThemeToggle" class="agent-theme-toggle" type="button" aria-label="切换客户端主题"></button><button id="agentPreviewToggle" class="preview-toggle" type="button" aria-controls="agentPreview" aria-expanded="false" aria-label="???????" title="???????"><span class="preview-toggle-icon" aria-hidden="true"></span></button><button id="agentMinimize" class="agent-window-button" title="最小化" aria-label="最小化 msAgent">${windowIcon('minimize')}</button><button id="agentMaximize" aria-pressed="false" class="agent-window-button" title="最大化" aria-label="最大化 msAgent">${windowIcon('maximize')}</button><button id="agentClose" class="agent-window-button agent-window-close" title="关闭" aria-label="关闭 msAgent">${windowIcon('close')}</button></div>
    </header>
    <div id="agentGui" class="agent-gui">
      <aside id="agentTopics" class="agent-topics">
        <div class="agent-topic-actions" role="group" aria-label="快捷入口">
          <button id="agentNewTopic" type="button"><img class="agent-newchat-icon" src="assets/insight-chat/newchat.svg" alt=""><span>新对话</span></button>
          <button type="button" data-agent-page aria-controls="agentTopicPage">${icon('library')}<span>案例&amp;资产库</span></button>
          <button type="button" data-agent-page aria-controls="agentTopicPage">${icon('type-hierarchy')}<span>自动工作流</span></button>
          <button id="agentModeling" type="button" data-agent-page aria-controls="agentTopicPage">${icon('tools')}<span>工具集</span></button>
          <button id="agentMonitoring" type="button" data-agent-page aria-controls="agentTopicPage">${icon('dashboard')}<span>监控大盘</span></button>
          <button type="button" data-agent-page aria-controls="agentTopicPage">${icon('account')}<span>我与昇腾</span></button>
        </div>
        <section class="agent-project-group" aria-labelledby="agentProjectGroup">
          <div id="agentProjectGroup" class="agent-topic-group">
            <span>项目</span>
            <span class="agent-topic-group-icon agent-project-add" aria-hidden="true">${icon('add')}</span>
          </div>
          <div class="agent-project-row">${icon('folder')}<span>Level2</span></div>
        </section>
        <div id="agentTopicGroup" class="agent-topic-group">
          <span id="agentTopicGroupLabel">对话历史</span>
          <button id="agentSearchToggle" class="agent-topic-group-icon" type="button" aria-label="搜索对话历史" title="搜索对话历史" aria-controls="agentTopicSearch" aria-expanded="false">${icon('search')}</button>
        </div>
        <input id="agentTopicSearch" class="agent-topic-search" type="search" aria-label="搜索对话历史" placeholder="搜索对话…" hidden>
        <nav id="agentTopicList" aria-labelledby="agentTopicGroupLabel"></nav>
        <div class="agent-topic-bottom"><button id="agentMcpStatus" class="agent-mcp-status" type="button" title="打开 MCP 配置"><i aria-hidden="true"></i><span>MCP已就绪</span></button><button id="agentSettings" type="button">${icon('settings-gear')}<span>设置</span></button><div id="agentWorkspace" class="agent-user-profile" aria-label="当前用户：${esc(userName)}"><span class="agent-user-avatar" aria-hidden="true">${esc(userInitial)}</span><span class="agent-user-name">${esc(userName)}</span></div></div>
      </aside>
      <section id="agentTopicPage" class="agent-topic-page" aria-labelledby="agentTopicPageTitle" hidden>
        <h1 id="agentTopicPageTitle" tabindex="-1"></h1>
        <div id="agentMonitoringContent" class="agent-topic-webview" hidden></div>
      </section>
      ${CHAT.template}
      <div id="agentPreviewResize" class="agent-preview-resize" role="separator" aria-label="调整对话与预览宽度" aria-orientation="vertical" tabindex="0" hidden></div><section id="agentPreview" class="agent-preview" aria-label="预览区" hidden><header><div id="agentPreviewTabs" role="tablist" aria-label="Webview 页签"></div><button id="agentPreviewClose" title="收起拓展窗口" aria-label="收起拓展窗口">${icon('close')}</button></header><div class="agent-preview-address" id="agentPreviewAddress" role="group" aria-label="Webview 地址栏" hidden></div><div id="agentPreviewContent" class="agent-preview-content" role="tabpanel"></div></section>
    </div>
    <section id="agentTui" class="agent-tui" aria-label="msAgent TUI" hidden><div id="agentTuiLog" class="agent-tui-log"></div><form id="agentTuiForm"><label for="agentTuiInput">❯</label><input id="agentTuiInput" autocomplete="off" spellcheck="false" aria-label="TUI 输入" placeholder="描述任务，或输入 /help"><button type="button" id="agentTuiStop" hidden>停止</button></form><footer><span><b>/help</b> 命令　<b>/gui</b> 图形界面　<b>/preview</b> 预览证据</span><span>Enter 发送 · ↑↓ 历史</span></footer></section>
    <div id="agentNotice" class="agent-notice" role="status" hidden></div>`;
  desktop.append(frame);
  const topicTooltip=document.createElement('div');topicTooltip.id='agentTopicTooltip';topicTooltip.className='agent-topic-tooltip';topicTooltip.setAttribute('role','tooltip');topicTooltip.hidden=true;frame.append(topicTooltip);
  const taskbarButton=document.createElement('button');taskbarButton.id='taskbarAgent';taskbarButton.className='msi-taskbar-app';taskbarButton.title='MindStudio Agent';taskbarButton.setAttribute('aria-label','打开或最小化 MindStudio Agent');taskbarButton.innerHTML='<img src="../src/pic/icon/MindStudio.svg" alt="">';$('msiTaskbarApp').after(taskbarButton);
  $('hostMode').querySelector('[value="msagent"]').textContent='msAgent 独立客户端';

  const dialogLayer=document.createElement('div');dialogLayer.id='agentDialogLayer';dialogLayer.className='agent-modal-layer';dialogLayer.hidden=true;frame.append(dialogLayer);
  const modal=document.createElement('dialog');modal.id='agentMcpDialog';modal.className='agent-settings-dialog wzh-settings-dialog';modal.setAttribute('aria-modal','true');modal.setAttribute('aria-labelledby','trainChatSettingsTitle');dialogLayer.append(modal);
  const settingsView=window.MS_AGENT_SETTINGS.mount(modal,{renderMcp});
  function dialogControls(dialog){return [...dialog.querySelectorAll('button,input,select,textarea,summary,a[href],[tabindex]')].filter(el=>el.tabIndex>=0&&!el.disabled&&!el.closest('[hidden],[inert]'));}
  function openDialog(dialog){if(activeDialog===dialog)return;if(activeDialog)closeDialog(false);dialogReturnFocus=document.activeElement;activeDialog=dialog;dialog.open=true;dialogLayer.hidden=false;frame.classList.add('has-dialog');for(const child of frame.children){if(child!==dialogLayer&&child.id!=='agentNotice')child.setAttribute('inert','');}dialogControls(dialog)[0]?.focus();}
  function closeDialog(restoreFocus=true){if(!activeDialog)return;activeDialog.open=false;activeDialog=null;dialogLayer.hidden=true;frame.classList.remove('has-dialog');for(const child of frame.children)child.removeAttribute('inert');const target=dialogReturnFocus;dialogReturnFocus=null;if(restoreFocus&&desktop.dataset.activeWindow==='agent'&&target?.isConnected&&!frame.hidden)target.focus();}

  function applyTheme(id,persist=false){const t=themes.find(t=>t.id===id)||themes[0];themeId=t.id;const next=themes[(themes.indexOf(t)+1)%themes.length];for(const element of [frame,modal]){element.dataset.msTheme=t.id;element.dataset.themeId=t.id;element.dataset.theme=t.mode;if(t.brand)element.dataset.brand=t.brand;else delete element.dataset.brand;}$('agentThemeToggle').innerHTML=themeIcon(t.mode);$('agentThemeToggle').title='当前主题：'+t.label+'（点击切换到'+next.label+'）';$('agentThemeToggle').setAttribute('aria-label',$('agentThemeToggle').title);$('agentThemeToggle').setAttribute('aria-pressed',String(t.mode==='light'));if(persist)try{localStorage.setItem(themeKey,t.id);}catch(_){}host.setAgentTheme(t.id);}
  function notify(text){$('agentNotice').textContent=text;$('agentNotice').hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('agentNotice').hidden=true,3400);}
  function activate(which='agent'){
    const agentActive=which==='agent';
    const changed=frame.classList.contains('is-active')!==agentActive;
    desktop.dataset.activeWindow=which;
    host.setAgentHost(agentActive);
    frame.classList.toggle('is-active',agentActive);
    $('hostMode').value=agentActive?'msagent':'ide';
    if(changed){
      $('nativeMenu').hidden=true;
      syncConversationPresentation();
    }
  }
  const wm=window.MS_FLOATING_WINDOW({desktop,frame,header:$('agentTitlebar'),initialRect:()=>{const available=desktop.clientWidth||innerWidth,w=Math.min(1800,available-48);return{x:Math.max(8,(available-w)/2),y:ide.offsetTop,w,h:ide.offsetHeight};},onActivate:()=>activate(),onVisibility:(visible,maximized)=>{taskbarButton.classList.toggle('is-active',visible);$('agentMaximize').innerHTML=windowIcon(maximized?'restore':'maximize');$('agentMaximize').setAttribute('aria-pressed',String(maximized));$('agentMaximize').title=maximized?'还原':'最大化';if(!visible&&desktop.dataset.activeWindow==='agent')activate('main');}});
  function open(){wm.open();render();if(activeDialog)dialogControls(activeDialog)[0]?.focus();}
  function setMode(next){mode=next;$('agentGui').hidden=mode!=='gui';$('agentTui').hidden=mode!=='tui';$('agentGuiMode').setAttribute('aria-selected',String(mode==='gui'));$('agentTuiMode').setAttribute('aria-selected',String(mode==='tui'));frame.classList.toggle('is-tui',mode==='tui');updatePreviewVisibility();render();}
  function hideTopicTooltip(){topicTooltip.hidden=true;$('agentTopicList').querySelectorAll('[aria-describedby]').forEach(b=>b.removeAttribute('aria-describedby'));}
  function showTopicTooltip(button){
    const entry=host.chatHistory().find(item=>item.id===button?.dataset.topic);
    if(!entry)return;
    hideTopicTooltip();topicTooltip.textContent=entry.title;topicTooltip.hidden=false;
    button.setAttribute('aria-describedby',topicTooltip.id);
    const bounds=frame.getBoundingClientRect(),rect=button.getBoundingClientRect();
    topicTooltip.style.left=Math.max(8,Math.min(rect.right-bounds.left+8,frame.clientWidth-topicTooltip.offsetWidth-8))+'px';
    topicTooltip.style.top=Math.max(8,Math.min(rect.top-bounds.top,frame.clientHeight-topicTooltip.offsetHeight-8))+'px';
  }
  function renderTopics(){
    const {id,title}=current(),list=host.chatHistory().filter(entry=>entry.title.toLowerCase().includes(filter.toLowerCase()));
    const selectedId=activeTopicPage?null:id;
    hideTopicTooltip();
    const markup=list.map(entry=>'<button data-topic="'+esc(entry.id)+'" class="'+(entry.id===selectedId?'selected':'')+'" aria-current="'+(entry.id===selectedId?'page':'false')+'"><span class="agent-topic-copy">'+(entry.unread?'● ':'')+esc(entry.title)+'</span></button>').join('');
    if ($('agentTopicList').dataset.markup!==markup) {
      $('agentTopicList').dataset.markup=markup;
      $('agentTopicList').innerHTML=markup||'<p class="agent-no-topics">没有匹配的对话</p>';
    }
    $('agentTopicTitleButton').title=title+'（点击重命名）';
  }
  function setTopicSearchOpen(open) {
    const input=$('agentTopicSearch'),toggle=$('agentSearchToggle');
    input.hidden=!open;
    toggle.setAttribute('aria-expanded',String(open));
    if(open) {
      input.focus();
      return;
    }
    input.value=filter='';
    renderTopics();
    toggle.focus();
  }
  function setSidebarCollapsed(collapsed){
    const button=$('agentSidebarToggle'),sidebar=$('agentTopics');
    const focusToggle=collapsed&&sidebar.contains(document.activeElement);
    clearTimeout(drawerTimer);
    frame.classList.toggle('is-sidebar-collapsed',collapsed);
    frame.classList.remove('is-sidebar-drawer-open');
    sidebar.inert=collapsed;
    button.setAttribute('aria-expanded',String(!collapsed));
    button.title=collapsed?'展开对话侧栏':'收起对话侧栏';
    button.setAttribute('aria-label',button.title);
    hideTopicTooltip();
    if(focusToggle)button.focus({preventScroll:true});
  }
  let drawerTimer;
  function setSidebarDrawer(open){
    if(!frame.classList.contains('is-sidebar-collapsed'))return;
    clearTimeout(drawerTimer);
    const button=$('agentSidebarToggle');
    if(!open&&$('agentTopics').contains(document.activeElement))button.focus({preventScroll:true});
    frame.classList.toggle('is-sidebar-drawer-open',open);
    $('agentTopics').inert=!open;
    button.setAttribute('aria-expanded',String(open));
    button.title=open?'固定对话侧栏':'展开对话侧栏';
    button.setAttribute('aria-label',button.title);
  }
  function scheduleDrawerClose(){
    clearTimeout(drawerTimer);
    drawerTimer=setTimeout(()=>{
      if(!$('agentSidebarToggle').matches(':hover')&&!$('agentTopics').matches(':hover'))setSidebarDrawer(false);
    },160);
  }
  function beginTopicTitleEdit(){if(!$('agentTopicTitleInput').hidden)return;titleEditId=current().id;$('agentTopicTitleInput').value=current().title;$('agentTopicTitleButton').hidden=true;$('agentTopicTitleInput').hidden=false;$('agentTopicTitleInput').focus();$('agentTopicTitleInput').select();}
  function endTopicTitleEdit(commit){const input=$('agentTopicTitleInput');if(input.hidden)return;const id=titleEditId,next=input.value.trim();input.hidden=true;$('agentTopicTitleButton').hidden=false;titleEditId=null;if(commit&&next&&id===current().id)host.renameChat(next);}
  const transcript=$('chatMessages');
  const chatInput=$('agentChatInput'),chatForm=$('agentChatForm');
  let welcomeHero,stopWelcome;
  function syncChatScroll(){
    const remaining=transcript.scrollHeight-transcript.scrollTop-transcript.clientHeight;
    $('agentChatJump').classList.toggle('is-visible',remaining>64);
    const pinned=transcript.querySelector('.wzh-chat-qcard.is-pinned');
    const top=transcript.scrollTop;
    transcript.classList.toggle('is-fade-top',top>8&&!pinned);
    transcript.classList.toggle('is-fade-bottom',remaining>8);
    if(pinned){
      const gap=pinned.getBoundingClientRect().top-transcript.getBoundingClientRect().top;
      pinned.classList.toggle('is-stuck',top>8&&gap<=8);
    }
  }
  function syncConversationPresentation(){
    const visible=mode==='gui'&&!activeTopicPage&&!frame.hidden&&desktop.dataset.activeWindow==='agent';
    const hero=visible?transcript.querySelector('.wzh-chat-welcome-hero'):null;
    if(hero!==welcomeHero){
      stopWelcome?.();
      welcomeHero=hero;
      stopWelcome=hero?CHAT.playWelcome(hero):null;
    }
    if(visible){
      CHAT.resizeQuestions(transcript);
      syncChatScroll();
    }
  }
  function syncComposer(){
    const state=host.composerState();
    if(chatInput.value!==state.draft)chatInput.value=state.draft;
    CHAT.updateInput(chatInput,$('agentChatHighlight'));
    $('agentChatSend').hidden=state.busy;
    $('agentChatSend').disabled=state.busy||!state.draft.trim();
    $('agentChatStop').hidden=!state.busy;
    $('agentChatJump').classList.toggle('is-thinking',state.busy);
    $('agentChatClean').hidden=$('agentChatCleanDivider').hidden=!state.draft;
    chatForm.classList.toggle('is-flowing',state.busy&&!state.draft);
    $('agentComposeMode').querySelector('span').textContent=state.mode;
    const path=state.context||'';
    $('agentContext').hidden=!path;
    $('agentContextFile').title=path;
    $('agentContextName').textContent=path.split('/').pop();
  }
  // Real text cells, so the banner remains selectable and maps to ANSI output.
  const tuiWordmark=[
    '███╗   ███╗███████╗ █████╗  ██████╗ ███████╗███╗   ██╗████████╗',
    '████╗ ████║██╔════╝██╔══██╗██╔════╝ ██╔════╝████╗  ██║╚══██╔══╝',
    '██╔████╔██║███████╗███████║██║  ███╗█████╗  ██╔██╗ ██║   ██║   ',
    '██║╚██╔╝██║╚════██║██╔══██║██║   ██║██╔══╝  ██║╚██╗██║   ██║   ',
    '██║ ╚═╝ ██║███████║██║  ██║╚██████╔╝███████╗██║ ╚████║   ██║   ',
    '╚═╝     ╚═╝╚══════╝╚═╝  ╚═╝ ╚═════╝ ╚══════╝╚═╝  ╚═══╝   ╚═╝   '
  ].join('\n');
  const tuiSkills=['ascend_pytorch_profiler_db_explorer','cluster-fast-slow-rank-detector','github-raw-fetch','mindstudio_profiler_data_check','op-mfu-calculator'];
  const tuiWelcomed=new Set();
  function tuiWelcome(){return `<section class="agent-tui-welcome" aria-label="欢迎使用 msAgent">
    <div class="agent-tui-banner-title"><span>✦ Welcome to <b>msAgent</b></span><small>交互演示</small></div>
    <div class="agent-tui-banner-body">
      <div class="agent-tui-wordmark" role="img" aria-label="MSAGENT"><pre aria-hidden="true">${tuiWordmark}</pre></div>
      <p class="agent-tui-tagline"><strong>msAgent</strong> 是 MindStudio 一站式调试调优 Agent。<br><span>支持性能、精度、算子等场景问题定位。</span></p>
      <div class="agent-tui-config">
        <dl class="agent-tui-runtime"><div><dt>Agent</dt><dd>MindStudio Agent</dd></div><div><dt>Model</dt><dd>自动选择 <small>演示</small></dd></div><div class="agent-tui-mcp-row"><dt>MCP <span id="agentTuiMcpCount"></span></dt><dd><ul id="agentTuiServices"></ul></dd></div></dl>
        <div class="agent-tui-skills"><h3>Skills <span>(5)</span> <small>截图示例</small></h3><ul>${tuiSkills.map(s=>'<li>'+esc(s)+'</li>').join('')}</ul></div>
      </div>
      <div class="agent-tui-welcome-bottom"><span>从一个问题开始，逐步找到答案。</span><button type="button" data-tui-command="/replay" aria-label="重播欢迎动画">↻ 重播动画</button></div>
    </div></section><div class="agent-tui-start"><span>试试</span><button type="button" data-tui-suggest>检查 64 → 32 卡的训练配置</button><span>↵</span></div><div class="agent-tui-quick-commands" aria-label="终端快捷命令"><button type="button" data-tui-command="/help">/help <span>命令</span></button><button type="button" data-tui-command="/mcp">/mcp <span>服务</span></button><button type="button" data-tui-command="/new">/new <span>新对话</span></button></div>`;}
  function playTuiWelcome(){const welcome=$('agentTuiLog').querySelector('.agent-tui-welcome');if(!welcome)return;welcome.classList.remove('is-entering');void welcome.offsetWidth;welcome.classList.add('is-entering');tuiWelcomed.add(current().id);}
  function updateTuiServices(){const list=$('agentTuiServices');if(!list)return;const enabled=capabilities.filter(s=>s.enabled);$('agentTuiMcpCount').textContent=providerEnabled?'(1)':'(0)';list.innerHTML=providerEnabled?'<li>mindstudio · '+enabled.length+' 个能力分组 · '+enabled.reduce((n,s)=>n+s.tools,0)+' tools</li>':'<li class="is-disabled">MindStudio MCP 未开启 · /mcp 配置</li>';}
  function renderTui(){
    const thread=current(),log=$('agentTuiLog');
    $('agentTuiContext').textContent=thread.title;$('agentTuiContext').title='~/'+snapshot().project+' · '+thread.title+(thread.taskId?' · '+thread.taskId:'');
    if(log.dataset.topic!==thread.id){log.dataset.topic=thread.id;log.innerHTML='<div class="agent-tui-launch" aria-label="启动命令示例"><span id="agentTuiProject"></span><span class="agent-tui-shell-prompt" aria-hidden="true">❯</span><code>uv run msagent</code></div>'+tuiWelcome()+'<div class="agent-tui-transcript" role="log" aria-live="polite" aria-label="终端对话"></div>';}
    $('agentTuiProject').textContent='~/'+snapshot().project;
    log.querySelector('.agent-tui-transcript').innerHTML=thread.messages.map(m=>m.role==='user'?'<div class="agent-tui-request">❯ '+esc(plain(m.html))+'</div>':'<div class="agent-tui-response">'+esc(m.plain||plain(m.html))+'</div>').join('');
    log.querySelector('.agent-tui-start').hidden=thread.messages.length>0;log.querySelector('[data-tui-suggest]').textContent=(DEMO.stories.find(s=>s.id===thread.story)||DEMO.stories[0]).prompt;
    updateTuiServices();if(mode==='tui'&&!frame.hidden&&!tuiWelcomed.has(thread.id))playTuiWelcome();
    if(thread.messages.length)log.scrollTop=log.scrollHeight;else log.scrollTop=0;$('agentTuiStop').hidden=!thread.busy;
  }
  function plain(html){const el=document.createElement('div');el.innerHTML=html;el.querySelectorAll('p,pre,summary,button,small').forEach(n=>n.append(document.createTextNode('\n')));return el.textContent.trim();}
  function render(){
    const thread=current();
    $('agentTopicTitle').textContent=thread.title;
    $('agentTaskLabel').textContent=thread.taskId||'';
    renderTopics();renderTui();updateMcpStatus();syncComposer();syncConversationPresentation();
  }
  function setTopicPage(button){
    if(button===activeTopicPage)return;
    activeTopicPage?.removeAttribute('aria-current');
    activeTopicPage=button;
    const open=Boolean(button);
    const title=$('agentTopicPageTitle');
    const monitoring=$('agentMonitoringContent');
    frame.classList.toggle('has-topic-page',open);
    $('agentTopicPage').hidden=!open;
    monitoring.hidden=button!==$('agentMonitoring');
    if(!monitoring.hidden&&!monitoring.firstElementChild)window.MS_TRAINING_MONITORING.render(monitoring);
    frame.querySelector('.agent-conversation').hidden=open;
    updatePreviewVisibility();
    if(open){
      button.setAttribute('aria-current','page');
      title.textContent=button.textContent.trim();
      title.focus({preventScroll:true});
    }
    renderTopics();
    syncConversationPresentation();
  }
  function selectTopic(id){
    endTopicTitleEdit(true);
    setTopicPage(null);
    host.selectChatHistory(id);
    [...$('agentTopicList').querySelectorAll('[data-topic]')].find(button=>button.dataset.topic===id)?.focus({preventScroll:true});
  }
  function newTopic(){setTopicPage(null);host.newChat();$(mode==='gui'?'agentChatInput':'agentTuiInput').focus();}
  function updatePreviewVisibility(){
    const visible=mode==='gui'&&previewOpen&&!activeTopicPage;
    frame.classList.toggle('has-preview',visible);
    $('agentPreview').hidden=!visible;$('agentPreviewResize').hidden=!visible;
    const toggle=$('agentPreviewToggle');
    toggle.title=visible?'收起右侧拓展栏':'展开右侧拓展栏';
    toggle.setAttribute('aria-expanded',String(visible));
    toggle.setAttribute('aria-label',toggle.title);
  }
  function showPreview(open){
    previewOpen=open;
    updatePreviewVisibility();
    if(open)renderPreview();
  }
  function openPreview(){
    if(mode==='tui')setMode('gui');
    setTopicPage(null);
    showPreview(true);
    const {selected}=host.webviewState();
    if(!selected)host.openWebview('@task');
  }
  function renderPreview(){
    const {tabs,selected}=host.webviewState();
    const tablist=$('agentPreviewTabs'),bar=$('agentPreviewAddress'),panel=$('agentPreviewContent');
    const markup=tabs.map(({id,title},index)=>{
      const active=id===selected;
      return '<div class="agent-preview-tab'+(active?' is-selected':'')+'"><button id="agent-webview-tab-'+index+'" role="tab" type="button" aria-controls="agentPreviewContent" aria-selected="'+active+'" tabindex="'+(active?'0':'-1')+'" data-preview-tab="'+esc(id)+'" title="'+esc(title)+'">'+esc(title)+'</button><button type="button" tabindex="-1" data-preview-close="'+esc(id)+'" title="关闭 '+esc(title)+'" aria-label="关闭 '+esc(title)+'">'+icon('close')+'</button></div>';
    }).join('');
    if(tablist.dataset.markup!==markup){tablist.dataset.markup=markup;tablist.innerHTML=markup;}
    const active=tablist.querySelector('[aria-selected="true"]');
    if(active)panel.setAttribute('aria-labelledby',active.id);else panel.removeAttribute('aria-labelledby');
    bar.hidden=!active;
    if(active)host.renderWebviewAddress(bar,selected);
  }
  function updateMcpStatus(){const status=$('agentMcpStatus');status.innerHTML='<i aria-hidden="true"></i><span>'+(providerEnabled?'MCP已就绪':'MCP未开启')+'</span>';status.classList.toggle('is-disconnected',!providerEnabled);status.title=(providerEnabled?'MindStudio MCP 服务已就绪，等待客户端接入':'MindStudio MCP 服务未开启')+'（演示状态）';settingsView.ready(providerEnabled);updateTuiServices();}
  function openSettings(section='general',tab='provider'){mcpTab=tab;settingsView.show(section);settingsView.ready(providerEnabled);openDialog(modal);settingsView.center();modal.querySelector('[data-settings-section="'+section+'"]')?.focus();}
  function openMcp(tab='provider'){openSettings('msagent-mcp',tab);}
  function clientConfig(){
    if(externalClient==='codex')return '[mcp_servers.mindstudio]\nurl = '+JSON.stringify(mcpEndpoint);
    if(externalClient==='other')return mcpEndpoint;
    const entry=externalClient==='gemini'?{httpUrl:mcpEndpoint}:externalClient==='cursor'?{url:mcpEndpoint}:{type:'http',url:mcpEndpoint};
    return JSON.stringify(externalClient==='vscode'?{servers:{mindstudio:entry}}:{mcpServers:{mindstudio:entry}},null,2);
  }
  function renderCapability(group){return '<article class="wzh-skills-item" role="listitem"><div class="wzh-skills-row"><span class="msagent-mcp-tool-icon" aria-hidden="true">'+svgIcon('tools')+'</span><div class="wzh-skills-copy"><strong class="wzh-skills-name">'+esc(group.name)+'</strong><span class="wzh-skills-description">'+esc(group.description)+'</span></div><button class="wzh-skills-switch" type="button" role="switch" aria-checked="'+group.enabled+'" data-capability="'+group.id+'" aria-label="'+(group.enabled?'停用':'启用')+group.name+'能力"></button></div><details class="msagent-tool-group" data-tool-group="'+group.id+'"'+(expandedToolGroups.has(group.id)?' open':'')+'><summary>'+icon('chevron-right')+group.tools+' tools</summary><ul class="msagent-tool-list">'+group.items.map(tool=>'<li data-tool-name="'+esc(tool.name)+'"><code>'+esc(tool.name)+'</code><p>'+esc(tool.description)+'</p></li>').join('')+'</ul></details></article>';}
  function renderMcp(){
    modal.querySelectorAll('[data-mcp-tab]').forEach(b=>{const selected=b.dataset.mcpTab===mcpTab;b.classList.toggle('selected',selected);b.classList.toggle('is-active',selected);b.setAttribute('aria-selected',String(selected));b.tabIndex=selected?0:-1;});
    const host=$('agentMcpBody'),scrollTop=host.scrollTop,enabled=capabilities.filter(s=>s.enabled),toolCount=enabled.reduce((n,s)=>n+s.tools,0),totalTools=capabilities.reduce((n,s)=>n+s.tools,0);
    host.setAttribute('aria-labelledby',mcpTab==='services'?'agentMcpServicesTab':'agentMcpProviderTab');
    if(mcpTab==='services'){
      host.innerHTML='<section class="msagent-mcp-service" aria-label="MindStudio MCP 服务"><header><div><strong>MindStudio MCP</strong><span class="msagent-mcp-badge '+(providerEnabled?'':'is-paused')+'">'+(providerEnabled?'已就绪':'未开启')+'</span></div><button id="agentProviderToggle" class="wzh-skills-switch" type="button" role="switch" aria-checked="'+providerEnabled+'" aria-label="启用 MindStudio MCP 服务"></button></header><div class="msagent-mcp-address"><code>'+mcpEndpoint+'</code><button type="button" data-copy-config="endpoint">复制地址</button></div></section><div class="msagent-mcp-tools-heading">Tools <span class="wzh-skills-group-count">'+toolCount+' / '+totalTools+'</span></div><div class="wzh-skills-list msagent-mcp-tools-list" role="list" aria-label="MindStudio MCP 工具分组">'+capabilities.map(renderCapability).join('')+'</div><p class="msagent-mcp-note">演示配置，连接与工具开关仅在当前页面生效。</p>';
      host.querySelector('.msagent-mcp-note').insertAdjacentHTML('afterbegin','<a href="'+esc(encodeURI(toolCatalog.source.path))+'" target="_blank" rel="noopener noreferrer">示例工具清单</a> · ');
      host.scrollTop=scrollTop;return;
    }
    const clients=[['vscode','VS Code',icon('vscode')],['cursor','Cursor',svgIcon('cursor')],['codex','Codex',svgIcon('codex')],['claudecode','Claude Code','<img class="agent-external-icon" src="../src/pic/icon/claudecode.svg" alt="" aria-hidden="true">'],['gemini','Gemini','<img class="agent-external-icon" src="../src/pic/icon/google-gemini.svg" alt="" aria-hidden="true">'],['other','其他宿主',icon('ellipsis')]];
    const instructions=externalClient==='vscode'?'<p>1. 在 VS Code 打开工作区的 <code>.vscode/mcp.json</code>。</p><p>2. 合并下面的 MindStudio MCP 配置，再通过宿主连接。</p>':externalClient==='cursor'?'<p>1. 在 Cursor 的 MCP 配置中添加 HTTP 服务。</p><p>2. 合并下面的 MindStudio MCP 配置，不覆盖已有服务。</p>':externalClient==='codex'?'<p>1. 打开 Codex 的 <code>~/.codex/config.toml</code>。</p><p>2. 合并下面的 TOML 配置，再检查 MindStudio MCP 连接状态。</p>':externalClient==='claudecode'?'<p>1. 打开项目根目录的 <code>.mcp.json</code>，合并下面的服务配置。</p><p>2. 在 Claude Code 中按提示批准项目服务，再输入 <code>/mcp</code> 检查连接。</p>':externalClient==='gemini'?'<p>1. 打开 Gemini CLI 的 <code>~/.gemini/settings.json</code>。</p><p>2. 合并下面的 HTTP MCP 配置，重启后输入 <code>/mcp</code> 检查连接。</p>':'<p>在支持 HTTP MCP 的同机 Agent 中添加下面的统一服务地址。</p>';
    host.innerHTML='<div class="msagent-mcp-external"><nav class="msagent-mcp-clients" aria-label="外部宿主">'+clients.map(([id,name,clientIcon])=>'<button type="button" class="'+(id===externalClient?'selected':'')+'" data-external-client="'+id+'" aria-pressed="'+(id===externalClient)+'">'+clientIcon+'<span>'+name+'</span></button>').join('')+'</nav><section class="msagent-mcp-manual"><h4>手动配置</h4><div class="msagent-mcp-route">外部 Agent → MindStudio MCP → 已启用领域 tools</div>'+instructions+(!providerEnabled?'<p>MCP 服务未开启；请在“MCP 设置”中开启后接入。</p>':'')+'<div class="msagent-mcp-config"><button type="button" data-copy-config="snippet" title="复制配置" aria-label="复制配置">'+icon('copy')+'</button><pre>'+esc(clientConfig())+'</pre></div><p class="msagent-mcp-note">演示配置 · 127.0.0.1 仅用于同机接入。</p></section></div>';
    host.scrollTop=scrollTop;
  }
  async function copy(text,button){try{if(!navigator.clipboard)throw Error();await navigator.clipboard.writeText(text);if(button){const original=button.innerHTML;button.innerHTML=icon('check');setTimeout(()=>button.innerHTML=original,1200);}else notify('已复制');}catch(_){notify('当前浏览器未允许复制，可选择配置文本手动复制。');}}

  $('desktopAgent').onclick=open;taskbarButton.onclick=()=>{if(!wm.visible||desktop.dataset.activeWindow!=='agent')open();else wm.hide();};document.addEventListener('msagent:open',open);document.addEventListener('msi:window-activated',()=>activate('main'));ide.addEventListener('pointerdown',()=>activate('main'),{capture:true});$('showDesktop').addEventListener('click',()=>wm.hide());
  $('agentMinimize').onclick=()=>wm.hide();$('agentClose').onclick=()=>wm.hide();$('agentMaximize').onclick=()=>wm.maximize();$('agentGuiMode').onclick=()=>setMode('gui');$('agentTuiMode').onclick=()=>setMode('tui');$('agentSidebarToggle').onclick=()=>setSidebarCollapsed(!frame.classList.contains('is-sidebar-collapsed'));$('agentNewTopic').onclick=newTopic;
  $('agentTopicTitleButton').onclick=beginTopicTitleEdit;$('agentTopicTitleInput').onblur=()=>endTopicTitleEdit(true);$('agentTopicTitleInput').onkeydown=e=>{if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();e.stopPropagation();endTopicTitleEdit(e.key==='Enter');$('agentTopicTitleButton').focus();}};
  $('agentThemeToggle').onclick=()=>applyTheme(themes[(themes.findIndex(t=>t.id===themeId)+1)%themes.length].id,true);
  $('agentSidebarToggle').addEventListener('pointerenter',()=>setSidebarDrawer(true));
  $('agentSidebarToggle').addEventListener('pointerleave',scheduleDrawerClose);
  $('agentTopics').addEventListener('pointerenter',()=>clearTimeout(drawerTimer));
  $('agentTopics').addEventListener('pointerleave',scheduleDrawerClose);
  $('agentSidebarToggle').addEventListener('keydown',e=>{
    if(e.key!=='ArrowDown'||!frame.classList.contains('is-sidebar-collapsed'))return;
    e.preventDefault();
    setSidebarDrawer(true);
    $('agentNewTopic').focus();
  });
  frame.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&frame.classList.contains('is-sidebar-drawer-open')){
      e.stopPropagation();
      setSidebarDrawer(false);
    }
  });
  $('agentTopicList').onclick=e=>{const button=e.target.closest('[data-topic]');if(button)selectTopic(button.dataset.topic);};
  $('agentSearchToggle').onclick=()=>setTopicSearchOpen($('agentTopicSearch').hidden);
  $('agentTopicSearch').oninput=e=>{filter=e.target.value;renderTopics();};
  $('agentTopicSearch').onkeydown=e=>{
    if(e.key!=='Escape'||e.isComposing)return;
    e.preventDefault();
    e.stopPropagation();
    setTopicSearchOpen(false);
  };
  frame.querySelectorAll('[data-agent-page]').forEach(button=>{
    button.onclick=()=>setTopicPage(button);
  });
  $('agentTopics').addEventListener('scroll',hideTopicTooltip,{passive:true});
  $('agentTopicList').addEventListener('pointerover',e=>{const button=e.target.closest('[data-topic]');if(button&&!button.contains(e.relatedTarget))showTopicTooltip(button);});$('agentTopicList').addEventListener('pointerout',e=>{const button=e.target.closest('[data-topic]');if(button&&!button.contains(e.relatedTarget))hideTopicTooltip();});$('agentTopicList').addEventListener('focusin',e=>{const button=e.target.closest('[data-topic]');if(button)showTopicTooltip(button);});$('agentTopicList').addEventListener('focusout',hideTopicTooltip);$('agentTopicList').addEventListener('scroll',hideTopicTooltip,{passive:true});window.addEventListener('resize',hideTopicTooltip);
  $('agentTuiStop').onclick=host.stopChat;
  $('agentChatStop').onclick=host.stopChat;
  $('agentConversationNew').onclick=newTopic;
  $('agentChatClean').onclick=()=>{host.setChatDraft('');chatInput.focus();};
  $('agentContextRemove').onclick=()=>{host.setContext('');chatInput.focus();};
  $('agentAttachContext').onclick=e=>host.chooseContext(e.currentTarget);
  $('agentComposeMode').onclick=e=>host.chooseChatMode(e.currentTarget);
  chatInput.oninput=()=>host.setChatDraft(chatInput.value);
  chatInput.onscroll=()=>$('agentChatHighlight').scrollTop=chatInput.scrollTop;
  chatInput.onkeydown=e=>{
    if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!$('agentChatSend').disabled)chatForm.requestSubmit();}
  };
  chatForm.onsubmit=e=>{
    e.preventDefault();
    if(!$('agentChatSend').disabled)host.submitChat(chatInput.value);
  };
  $('agentChatJump').onclick=()=>{transcript.scrollTop=transcript.scrollHeight;syncChatScroll();};
  transcript.addEventListener('scroll',syncChatScroll,{passive:true});
  transcript.addEventListener('click',e=>{
    if(!frame.contains(transcript))return;
    const card=e.target.closest('.wzh-chat-qcard.is-clampable');
    if(!card||e.target.closest('[data-source],a'))return;
    const selection=window.getSelection();
    if(selection&&!selection.isCollapsed&&card.contains(selection.anchorNode))return;
    CHAT.updateQuestionToggle(card,!card.classList.contains('is-collapsed'));
  });
  new ResizeObserver(syncConversationPresentation).observe(transcript);
  const commands=[];
  let commandIndex=0;
  $('agentTuiForm').onsubmit=e=>{
    e.preventDefault();
    const text=$('agentTuiInput').value.trim();
    if(!text)return;
    $('agentTuiInput').value='';commands.push(text);commandIndex=commands.length;
    if(text==='/replay'){playTuiWelcome();$('agentTuiLog').scrollTop=0;return;}
    if(text==='/gui')return setMode('gui');
    if(text==='/preview')return openPreview();
    if(text==='/mcp')return openMcp();
    if(text==='/new'||text==='/clear')return newTopic();
    if(text==='/stop')return host.stopChat();
    if(text==='/help')return notify('/gui 图形界面 · /preview 预览 · /mcp 设置 · /new 新对话 · /stop 停止');
    if(text==='/status')return notify(current().taskId||'当前对话尚无任务');
    if(text.startsWith('/'))return notify('未知命令，输入 /help 查看可用命令。');
    host.submitChat(text);
  };
  $('agentTuiLog').onclick=e=>{
    const command=e.target.closest('[data-tui-command]');
    if(command){$('agentTuiInput').value=command.dataset.tuiCommand;$('agentTuiForm').requestSubmit();if(mode==='tui'&&!activeDialog)$('agentTuiInput').focus();return;}
    if(e.target.closest('[data-tui-suggest]')){host.submitChat(DEMO.stories[0].prompt);$('agentTuiInput').focus();}
  };
  $('agentTuiInput').onkeydown=e=>{if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();commandIndex=Math.max(0,Math.min(commands.length,commandIndex+(e.key==='ArrowUp'?-1:1)));$('agentTuiInput').value=commands[commandIndex]||'';}};
  function closePreviewTab(id){
    host.closeWebview(id);
    if(!host.webviewState().tabs.length)showPreview(false);
    focusPreviewTab();
  }
  function focusPreviewTab(){
    ($('agentPreviewTabs').querySelector('[aria-selected="true"]')||$('agentPreviewToggle')).focus();
  }
  $('agentPreviewToggle').onclick=()=>$('agentPreview').hidden?openPreview():showPreview(false);
  $('agentPreviewClose').onclick=()=>{showPreview(false);$('agentPreviewToggle').focus();};
  $('agentPreviewTabs').onclick=e=>{
    const close=e.target.closest('[data-preview-close]'),tab=e.target.closest('[data-preview-tab]');
    if(close)return closePreviewTab(close.dataset.previewClose);
    if(tab){host.openWebview(tab.dataset.previewTab);focusPreviewTab();}
  };
  $('agentPreviewTabs').addEventListener('keydown',e=>{
    if(!e.target.matches('[role="tab"]'))return;
    const buttons=[...$('agentPreviewTabs').querySelectorAll('[role="tab"]')];
    if(e.key==='Delete'){e.preventDefault();closePreviewTab(e.target.dataset.previewTab);return;}
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();
    const index=e.key==='Home'?0:e.key==='End'?buttons.length-1:(buttons.indexOf(e.target)+(e.key==='ArrowRight'?1:buttons.length-1))%buttons.length;
    buttons[index].click();
  });
  $('agentTopicMenu').onclick=()=>{
    if(frame.classList.contains('is-sidebar-collapsed'))setSidebarCollapsed(false);
    setTopicSearchOpen(true);
  };
  $('agentSettings').onclick=()=>openSettings('general');$('agentMcpStatus').onclick=()=>openMcp('provider');$('agentMcpClose').onclick=()=>closeDialog();$('agentMcpDone').onclick=()=>closeDialog();$('agentSettingsCancel').onclick=()=>closeDialog();
  modal.addEventListener('toggle',e=>{const group=e.target.dataset?.toolGroup;if(!group)return;if(e.target.open)expandedToolGroups.add(group);else expandedToolGroups.delete(group);},true);
  modal.addEventListener('click',e=>{
    const tab=e.target.closest('[data-mcp-tab]');if(tab){mcpTab=tab.dataset.mcpTab;renderMcp();$('agentMcpBody').scrollTop=0;return;}
    const capability=e.target.closest('[data-capability]');if(capability){const id=capability.dataset.capability,s=capabilities.find(s=>s.id===id);s.enabled=!s.enabled;updateMcpStatus();renderMcp();modal.querySelector('[data-capability="'+id+'"]').focus();return;}
    if(e.target.closest('#agentProviderToggle')){providerEnabled=!providerEnabled;updateMcpStatus();renderMcp();$('agentProviderToggle').focus();return;}
    if(e.target.closest('[data-manage-capabilities]')){$('agentMcpServicesTab').click();$('agentMcpServicesTab').focus();return;}
    const client=e.target.closest('[data-external-client]');if(client){externalClient=client.dataset.externalClient;renderMcp();$('agentMcpBody').scrollTop=0;modal.querySelector('[data-external-client="'+externalClient+'"]').focus();return;}
    const b=e.target.closest('[data-copy-config]');if(b)copy(b.dataset.copyConfig==='endpoint'?mcpEndpoint:clientConfig(),b);
  });
  dialogLayer.addEventListener('click',e=>{if(e.target===dialogLayer)closeDialog();});
  modal.addEventListener('cancel',e=>{e.preventDefault();closeDialog();});
  modal.addEventListener('close',()=>{if(activeDialog===modal)closeDialog();});
  modal.querySelector('[data-msagent-mcp-tabs]').addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const buttons=[...modal.querySelectorAll('[data-mcp-tab]')];let index=buttons.indexOf(e.target);index=e.key==='Home'?0:e.key==='End'?buttons.length-1:(index+(e.key==='ArrowRight'?1:buttons.length-1))%buttons.length;buttons[index].click();buttons[index].focus();});
  document.addEventListener('keydown',e=>{if(!activeDialog||desktop.dataset.activeWindow!=='agent'||!frame.contains(e.target))return;if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();closeDialog();return;}if(e.key!=='Tab')return;const controls=dialogControls(activeDialog),first=controls[0],last=controls.at(-1);if(!controls.length)return;if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}},true);
  document.addEventListener('msdemo:state-changed',render);
  document.addEventListener('msdemo:chat-changed',render);
  document.addEventListener('msdemo:composer-changed',syncComposer);
  document.addEventListener('msdemo:webviews-changed',renderPreview);
  document.addEventListener('msdemo:reveal-webview',()=>{if(mode==='tui')setMode('gui');setTopicPage(null);showPreview(true);});
  function setPreviewWidth(requested){const conversation=frame.querySelector('.agent-conversation'),available=conversation.getBoundingClientRect().width+$('agentPreview').getBoundingClientRect().width;if(!available)return;const max=Math.max(0,available-380),min=Math.min(available/2,max),width=Math.min(max,Math.max(min,requested));frame.style.setProperty('--agent-preview-track',(width/(available-width))+'fr');$('agentPreviewResize').setAttribute('aria-valuemin',String(Math.round(min/available*100)));$('agentPreviewResize').setAttribute('aria-valuemax',String(Math.round(max/available*100)));$('agentPreviewResize').setAttribute('aria-valuenow',String(Math.round(width/available*100)));}
  $('agentPreviewResize').addEventListener('pointerdown',event=>{if(event.button!==0)return;event.preventDefault();const start=event.clientX,width=$('agentPreview').getBoundingClientRect().width;document.body.classList.add('is-agent-dragging');const move=e=>setPreviewWidth(width+start-e.clientX);const end=()=>{document.body.classList.remove('is-agent-dragging');window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',end);window.removeEventListener('pointercancel',end);};window.addEventListener('pointermove',move);window.addEventListener('pointerup',end);window.addEventListener('pointercancel',end);});$('agentPreviewResize').addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();setPreviewWidth($('agentPreview').getBoundingClientRect().width+(e.key==='ArrowLeft'?20:-20));});
  document.addEventListener('keydown',e=>{if(desktop.dataset.activeWindow!=='agent'||activeDialog)return;if(e.ctrlKey&&e.key.toLowerCase()==='n'){e.preventDefault();newTopic();}if(e.ctrlKey&&e.key.toLowerCase()==='b'){e.preventDefault();setSidebarCollapsed(!frame.classList.contains('is-sidebar-collapsed'));}if(e.key==='Escape'){hideTopicTooltip();if(current().busy)host.stopChat();}});
  window.MS_AGENT=Object.freeze({open,getState:()=>({mode,themeId,activeId:current().id,previewType:$('agentPreview').hidden?null:host.webviewState().selected,visible:wm.visible,topics:host.chatHistory(),mcpReady:providerEnabled,endpoint:mcpEndpoint,capabilities:capabilities.map(s=>({id:s.id,enabled:s.enabled,tools:s.tools})),exposedTools:capabilities.filter(s=>s.enabled).reduce((n,s)=>n+s.tools,0)})});
  setSidebarCollapsed(false);applyTheme(themeId);render();updatePreviewVisibility();activate('main');
})();
