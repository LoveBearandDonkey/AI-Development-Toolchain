/* InsightChat presentation for the shared Demo conversation. */
(() => {
  'use strict';
  const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const img=(name,cls='')=>`<img src="assets/insight-chat/${name}"${cls?` class="${cls}"`:''} alt="">`;
  const chevron='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"></path></svg>';
  const template=`
    <main class="agent-conversation wzh-chat-panel is-open" aria-label="msAgent 对话">
      <header class="wzh-chat-head">
        <div class="wzh-chat-head-brand agent-chat-heading">
          <div class="agent-topic-title-editor"><button id="agentTopicTitleButton" class="wzh-chat-session-btn" type="button" title="重命名会话主题"><span id="agentTopicTitle" class="wzh-chat-session-text">聊天</span>${img('edit.svg','wzh-chat-session-pen')}</button><input id="agentTopicTitleInput" class="wzh-chat-session-input" type="text" maxlength="40" aria-label="会话主题" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" hidden></div>
          <small id="agentTaskLabel"></small>
        </div>
        <div class="wzh-chat-head-actions">
          <button id="agentConversationNew" class="wzh-chat-head-btn" type="button" title="新建对话" aria-label="新建对话">${img('newchat.svg')}</button>
          <button id="agentTopicMenu" class="wzh-chat-head-btn" type="button" title="搜索对话历史" aria-label="搜索对话历史">${img('history.svg')}</button>
        </div>
      </header>
      <div class="wzh-chat-body">
        <div id="agentMessages" class="agent-transcript-slot"></div>
        <div class="wzh-chat-jump-wrap">
          <button id="agentChatJump" class="wzh-chat-jump-btn" type="button" title="回到底部" aria-label="回到底部">
            <svg class="wzh-chat-jump-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M19 12l-7 7-7-7"></path></svg>
            <span class="wzh-chat-jump-dots" aria-hidden="true"><i></i><i></i><i></i></span>
          </button>
        </div>
        <div id="agentQuickActions"></div>
        <div id="agentComposer" class="wzh-chat-context-chips">
          <form id="agentChatForm" class="wzh-chat-input-bar">
            <svg class="wzh-chat-input-glow" aria-hidden="true" focusable="false">
              <rect class="wzh-chat-input-glow-halo" width="100%" height="100%" rx="23.5" pathLength="100"></rect>
              <rect class="wzh-chat-input-glow-core" width="100%" height="100%" rx="23.5" pathLength="100"></rect>
            </svg>
            <div class="wzh-chat-input-wrap">
              <textarea id="agentChatInput" class="wzh-chat-input" rows="2" autocomplete="off" aria-label="聊天输入" placeholder="描述接下来要构建的内容"></textarea>
              <div id="agentChatHighlight" class="wzh-chat-input-hl" aria-hidden="true"></div>
            </div>
            <div class="wzh-chat-composer-toolbar">
              <button id="agentAttachContext" class="wzh-chat-icon-btn" type="button" aria-label="添加文件上下文" title="添加文件上下文" aria-haspopup="menu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M4 12h16"></path></svg></button>
              <button id="agentComposeMode" class="wzh-chat-tool" type="button" title="选择聊天模式" aria-haspopup="menu">${img('Agent.svg')}<span>Agent</span></button>
              <span class="wzh-chat-tool agent-compose-model" title="模型自动选择">${img('model.svg')}<span>Auto</span></span>
              <div class="wzh-chat-composer-actions">
                <button id="agentChatClean" class="wzh-chat-clean-btn" type="button" title="清空输入" aria-label="清空输入" hidden><span class="wzh-chat-clean-icon" aria-hidden="true"></span></button>
                <span id="agentChatCleanDivider" class="wzh-chat-clean-divider" aria-hidden="true" hidden></span>
                <button class="wzh-chat-icon-btn wzh-chat-mic-btn" type="button" title="语音输入" aria-label="语音输入" disabled>${img('voice.svg')}</button>
                <button id="agentChatStop" class="wzh-chat-send-btn is-stop" type="button" title="停止响应" aria-label="停止响应" hidden>${img('stop.svg')}</button>
                <button id="agentChatSend" class="wzh-chat-send-btn" type="submit" title="发送消息" aria-label="发送消息" disabled>${img('sent.svg')}</button>
              </div>
            </div>
          </form>
          <div id="agentContext" class="wzh-chat-anchor-chip" hidden>
            <div id="agentContextFile" class="wzh-chat-context-item">
              ${img('localfile.svg')}
              <span id="agentContextName"></span>
              <button id="agentContextRemove" class="wzh-chat-anchor-close" type="button" aria-label="移除文件上下文" title="移除文件上下文">${img('close.svg')}</button>
            </div>
          </div>
        </div>
      </div>
    </main>`;
  function welcome(suggestions){
    const guidance={
      start:{art:1,tag:'配置校验',description:'联合检查训练脚本和模型配置'},
      'fsdp-optimize':{art:2,tag:'FSDP Turbo',description:'比较显存开销与重计算策略'},
      'capture-start':{art:3,tag:'msProf',description:'配置万卡训练的计算与通信采集，控制存储开销'},
      'dynamic-capture-start':{art:3,tag:'msProf',description:'在线排查万卡 MoE 训练的吞吐波动'},
      'inference-start':{art:3,tag:'msModeling',description:'对比候选部署方案的推理表现'},
      'constraint-capacity':{art:1,tag:'容量预估',description:'查看各流水线阶段的显存余量'},
    };
    return `<div class="agent-chat-only wzh-chat-welcome">
      <div class="wzh-chat-welcome-hero">
        <canvas class="wzh-chat-welcome-dots" aria-hidden="true"></canvas>
        ${img('msinsightbotAvatar.png','wzh-chat-welcome-logo')}
        <div class="wzh-chat-welcome-text">MS Agent 与你一起开发和调优</div>
      </div>
      <div class="wzh-chat-guide-list">${suggestions.map(({action,label})=>{
        const {art,tag,description}=guidance[action];
        return `<button class="wzh-chat-guide-card" type="button" data-action="${esc(action)}">${img('guidecard'+art+'.png','wzh-chat-guide-icon')}
          <span class="wzh-chat-guide-text">
            <span class="wzh-chat-guide-title">${esc(label)}</span>
            <span class="wzh-chat-guide-sub"><span class="wzh-chat-guide-tag">${img('quote.svg')}${tag}</span><span class="wzh-chat-guide-desc">${description}</span></span>
          </span>
        </button>`;
      }).join('')}</div>
    </div>`;
  }
  function playWelcome(hero){
    const dots=window.MS_INSIGHT_CHAT_DOTS.create(hero.querySelector('.wzh-chat-welcome-dots'));
    dots?.ripple();

    const title=hero.querySelector('.wzh-chat-welcome-text');
    const greeting=title.textContent;
    let timer;
    if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
      const cursor=document.createElement('span');
      cursor.className='wzh-chat-typewriter-cursor';
      cursor.setAttribute('aria-hidden','true');
      const typed=document.createTextNode('');
      title.replaceChildren(typed,cursor);
      let index=0;
      function typeNext(){
        typed.appendData(greeting[index++]);
        if(index<greeting.length)timer=setTimeout(typeNext,32);
        else timer=setTimeout(()=>cursor.remove(),1200);
      }
      typeNext();
    }
    return ()=>{
      dots?.destroy();
      clearTimeout(timer);
      title.textContent=greeting;
    };
  }
  function questionToggle(){
    return `<button type="button" class="agent-chat-only wzh-chat-qcard-toggle" aria-expanded="true" aria-label="收起提问" title="收起提问">${chevron}</button>`;
  }
  function updateQuestionToggle(card,collapsed){
    const toggle=card.querySelector('.wzh-chat-qcard-toggle');
    card.classList.toggle('is-collapsed',collapsed);
    toggle.setAttribute('aria-expanded',String(!collapsed));
    toggle.title=collapsed?'展开提问':'收起提问';
    toggle.setAttribute('aria-label',toggle.title);
  }
  function resizeQuestions(transcript){
    for(const card of transcript.querySelectorAll('.wzh-chat-qcard')){
      const text=card.querySelector('.wzh-chat-qcard-text');
      const long=text.scrollHeight>3*parseFloat(getComputedStyle(text).lineHeight)+1;
      const wasLong=card.classList.contains('is-clampable');
      card.classList.toggle('is-clampable',long);
      if(long!==wasLong)updateQuestionToggle(card,long);
    }
  }
  function updateInput(input,highlight){
    highlight.innerHTML=esc(input.value).replace(/(^|\s)([#@/][^\s]+)/g,'$1<span class="wzh-chat-input-chip">$2</span>')+(input.value.endsWith('\n')?'\n':'');
    input.style.height='auto';
    input.style.height=Math.min(126,Math.max(44,input.scrollHeight))+'px';
    highlight.scrollTop=input.scrollTop;
  }
  window.MS_AGENT_CHAT=Object.freeze({template,img,welcome,playWelcome,questionToggle,updateQuestionToggle,resizeQuestions,updateInput});
})();
