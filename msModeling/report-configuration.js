(() => {
  function openConfiguration(){
    const snapshot=window.taskHistory.reportSnapshot;
    const drawer=document.createElement('dialog');drawer.className='report-config-drawer';drawer.setAttribute('aria-labelledby','report-config-title');
    drawer.innerHTML='<header><h2 id="report-config-title">配置参数</h2><button type="button" data-drawer-close aria-label="关闭配置参数">×</button></header><div class="report-config-body"><div class="report-config-content"></div></div><footer><form class="report-template-form" hidden><label for="report-template-name">模板名称</label><input id="report-template-name" type="text" maxlength="60" required autocomplete="off"><div><button type="submit" class="primary">保存</button><button type="button" data-template-cancel>取消</button></div></form><p class="report-config-feedback" role="status"></p><div class="report-config-actions"><button type="button" class="primary" data-config-load>载入仿真评估</button><button type="button" data-config-save>保存为模板</button></div></footer>';
    const live=state;
    try{state=clone(snapshot);window.prototypeFlow.syncTask(drawer.querySelector('.report-config-content'),{source:snapshot.templateSource?'模板配置':'自定义配置'});}finally{state=live;}
    document.body.append(drawer);
    drawer.addEventListener('close',()=>drawer.remove());
    drawer.querySelector('[data-drawer-close]').onclick=()=>drawer.close();
    drawer.addEventListener('click',e=>{if(e.target===drawer&&e.clientX<drawer.getBoundingClientRect().left)drawer.close();});
    drawer.querySelector('[data-config-load]').onclick=()=>{drawer.close();window.taskHistory.loadReportConfiguration(snapshot);notify('配置已载入，可调整后开始仿真。');};
    const form=drawer.querySelector('form'),feedback=drawer.querySelector('[role="status"]'),name=form.querySelector('input');
    drawer.querySelector('[data-config-save]').onclick=()=>{form.hidden=false;feedback.textContent='';name.focus();};
    drawer.querySelector('[data-template-cancel]').onclick=()=>{form.hidden=true;};
    form.onsubmit=e=>{e.preventDefault();const title=name.value.trim();if(!title){name.setCustomValidity('请输入模板名称');name.reportValidity();return;}try{assetLibrary.saveTemplate(title,snapshot);form.hidden=true;feedback.textContent='已保存至资产库的推理仿真模板。';name.value='';}catch(error){feedback.textContent='保存失败，请重试。';}};
    name.oninput=()=>name.setCustomValidity('');
    drawer.showModal();
  }
  function button(){const b=document.createElement('button');b.type='button';b.className='secondary report-config-trigger';b.textContent='查看配置参数';b.onclick=openConfiguration;return b;}
  const report=document.querySelector('#view-2'),back=report.querySelector('.report-back'),bar=document.createElement('div');bar.className='report-result-toolbar';back.before(bar);bar.append(back,button());
  function historyToolbar(){const bar=document.querySelector('#view-8 .history-report-back');if(bar&&!bar.querySelector('.report-config-trigger'))bar.append(button());}
  new MutationObserver(historyToolbar).observe(document.querySelector('#view-8'),{childList:true,subtree:true});historyToolbar();
})();
