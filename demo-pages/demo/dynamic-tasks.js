// The simulated desktop owns the task views. Closing a view never stops its job.
window.MS_CAPTURE_TASKS = function({onStop,onResult}) {
  const demo=window.MS_DYNAMIC_CAPTURE;
  const desktop=document.getElementById('msiDesktop');
  const bar=desktop.querySelector('.msi-taskbar-spacer');
  const jobs=new Map();
  const create=(tag,id,html)=>{
    const element=document.createElement(tag);
    element.id=id;
    element.hidden=true;
    element.innerHTML=html;
    desktop.append(element);
    return element;
  };
  const launcher=create('button','dcLauncher','');
  bar.before(launcher);
  const windowFrame=create('section','dcWindow',`
    <header><span class="codicon codicon-pulse"></span><b>MindStudio Agent　·　后台任务</b>
      <button data-op="hide" aria-label="最小化">─</button><button data-op="size" aria-label="最大化或还原">□</button>
      <button data-op="hide" aria-label="关闭任务窗口">×</button></header>
    <div class="dc-body"><aside><b>动态采集</b><div id="dcList"></div></aside>
    <main><nav><button data-view="2">实时监控</button><button data-view="3">采集记录</button>
      <button data-view="1">任务配置</button><button data-op="result">回到对话</button></nav>
      <div id="dcPane"></div></main></div>`);
  const toast=create('section','dcToast','');
  toast.setAttribute('role','status');
  const pane=windowFrame.querySelector('#dcPane');
  const list=windowFrame.querySelector('#dcList');
  let wm,selected,noticeTimer;
  const done=t=>t.index===demo.phases.length-1;
  const status=t=>t.stopped?'已停止':done(t)?'已完成':demo.phases[t.index].state;
  function renderList(){
    const all=[...jobs.values()].reverse();
    const running=all.filter(t=>!t.stopped&&!done(t)).length;
    const unread=all.filter(t=>t.unread).length;
    launcher.hidden=!all.length;
    launcher.innerHTML='<span class="codicon codicon-pulse"></span> 后台任务　'+(running?running+' 运行中':all.length)+(unread?'<em>'+unread+' 未读</em>':'');
    list.innerHTML=all.map(t=>'<button data-job="'+t.id+'" aria-pressed="'+(selected===t)+'"><b>MoE 通信异常排查</b><small>'+t.id+'</small><span>方案 '+t.choice+' · '+status(t)+(t.unread?' · 未读':'')+'</span></button>').join('');
  }
  function view(version){
    const task=selected;
    for(const b of windowFrame.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',Number(b.dataset.view)===version);
    for(const f of pane.children)f.hidden=Number(f.dataset.view)!==version;
    if(pane.querySelector('[data-view="'+version+'"]'))return;
    const f=document.createElement('iframe');
    f.dataset.view=version;
    f.title=demo.pages[version-1];
    f.onload=()=>{
      if(!f.isConnected)return;
      demo.bind(f.contentDocument,version,task,()=>onStop(task));
    };
    f.srcdoc=demo.report({version,choice:task.choice,locked:true});
    pane.append(f);
  }
  function open(task,version){
    if(!task)return;
    if(selected!==task){pane.replaceChildren();selected=task;}
    wm??=window.MS_FLOATING_WINDOW({
      desktop,frame:windowFrame,header:windowFrame.querySelector('header'),
      initialRect:()=>({x:(desktop.clientWidth-1050)/2,y:42,w:1050,h:Math.min(850,desktop.clientHeight-105)}),
      onVisibility:(visible,max)=>{launcher.classList.toggle('dc-open',visible);windowFrame.querySelector('[data-op=size]').textContent=max?'❐':'□';}
    });
    renderList();
    view(version||((done(task)||task.stopped)?3:2));
    wm.open();
  }
  function returnTo(task){
    if(!task)return;
    wm?.hide();
    toast.hidden=true;
    onResult(task);
  }
  launcher.onclick=()=>wm?.visible?wm.hide():open([...jobs.values()].reverse().find(t=>t.unread)||selected||[...jobs.values()].at(-1));
  document.getElementById('showDesktop').addEventListener('click',()=>wm?.hide());
  windowFrame.onclick=event=>{
    const button=event.target.closest('button');
    if(!button)return;
    const {job,op,view:tab}=button.dataset;
    if(job)open(jobs.get(job));
    if(tab)view(Number(tab));
    if(op==='size')wm.maximize();
    if(op==='hide')wm.hide();
    if(op==='result')returnTo(selected);
  };
  function update(task){
    jobs.set(task.id,task);
    renderList();
    if(task!==selected)return;
    for(const f of pane.children)demo.update(f.contentDocument,Number(f.dataset.view),task);
  }
  function notify(task){
    clearTimeout(noticeTimer);
    toast.innerHTML='<button aria-label="关闭通知">×</button><small>MindStudio Agent　·　'+task.id+'</small>'+
      '<b>动态采集任务已完成</b><p>第 6,532 步捕获异常。EP 5 第 16 层出现负载不均，随后 6 步吞吐已恢复。</p>'+
      '<button data-result>查看结果 →</button>';
    toast.hidden=false;
    toast.onclick=e=>{if(e.target.closest('[data-result]'))returnTo(task);else if(e.target.closest('button'))toast.hidden=true;};
    noticeTimer=setTimeout(()=>toast.hidden=true,12000);
  }
  return {update,notify,open:id=>open(jobs.get(id)),get:id=>jobs.get(id),
    get visible(){return Boolean(wm?.visible);},
    read(id){const t=jobs.get(id);if(t?.unread){t.unread=false;renderList();if(toast.textContent.includes(id))toast.hidden=true;}}
  };
};
