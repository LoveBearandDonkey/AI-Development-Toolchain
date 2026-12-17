(() => {
  const root=document.querySelector('#view-1 .task-sections'),task=document.querySelector('#config-task');
  let source=document.querySelector('[name="config-source"]:checked').value,customDraft=clone(state),templateDraft=null;
  const scope=document.createElement('fieldset');scope.className='task-options configuration-fields';scope.innerHTML='<legend>配置字段</legend><label><input type="radio" name="configuration-fields" value="benchmark" checked><span>benchmark ·14字段</span></label><label><input type="radio" name="configuration-fields" value="full"><span>全量·50字段</span></label>';
  task.querySelector('[aria-label="配置来源"]').after(scope);
  const tools=document.createElement('div');tools.className='configuration-tools';tools.innerHTML='<label><input type="checkbox" role="switch" id="configuration-filter"><span class="configuration-switch" aria-hidden="true"></span>只看必填项与修改项</label><button type="button" id="configuration-reset">重置参数</button>';tools.setAttribute('role','group');tools.setAttribute('aria-label','整份配置操作');document.querySelector('.model-task-footer').append(tools);
  const groups=[
    ['请求调度',[['调度策略','select',['默认','先到先服务','公平调度']],['动态批处理','select',['开启','关闭']],['最大批次请求数','number',64],['批次 Token 上限','number',8192],['等待窗口（ms）','number',10],['请求超时（s）','number',120],['排队容量','number',1024],['抢占策略','select',['默认','重计算','交换']],['流式输出','select',['开启','关闭']]]],
    ['缓存与内存',[['KV Cache 块大小','number',16],['设备内存利用率（%）','number',90],['预留内存（GiB）','number',2],['CPU 交换空间（GiB）','number',4],['缓存回收策略','select',['默认','LRU']],['缓存共享','select',['关闭','开启']],['预分配缓存','select',['关闭','开启']],['激活重计算','select',['关闭','开启']],['内存碎片余量（%）','number',5]]],
    ['执行与通信',[['计算精度','select',['BF16','FP16']],['算子融合','select',['开启','关闭']],['执行模式','select',['默认','静态图','动态图']],['通信重叠','select',['开启','关闭']],['集合通信算法','select',['自动','Ring','Tree']],['通信缓冲区（MiB）','number',256],['流水微批次数','number',1],['CPU 工作线程数','number',8],['数据预取深度','number',2]]],
    ['测量与采样',[['预热请求数','number',10],['测量请求数','number',100],['测量持续时间（s）','number',60],['随机种子','number',42],['采样间隔（ms）','number',100],['重复次数','number',3],['时延统计口径','select',['平均值','P95','P99']],['异常值处理','select',['保留','排除']],['结果明细','select',['汇总','逐请求']]]]
  ];
  const advanced=document.createElement('section');advanced.className='configuration-advanced';advanced.innerHTML='<h3>高级运行参数</h3><p class="configuration-provisional">以下为暂定字段，用于配置交互预览，正式字段清单待补充。</p>';
  let index=0;const defaults={};
  for(const [title,items] of groups){const group=document.createElement('fieldset');group.className='configuration-extra-group';group.innerHTML='<legend>'+title+'</legend><div class="task-input-grid"></div>';for(const [label,type,value] of items){const key='extra'+index++;defaults[key]=type==='select'?value[0]:String(value);const field=document.createElement('div');field.className='field';field.dataset.extraContainer=key;field.innerHTML='<label for="'+key+'">'+label+'</label>'+(type==='select'?'<select id="'+key+'" data-extra-field="'+key+'">'+value.map(v=>'<option>'+v+'</option>').join('')+'</select>':'<input id="'+key+'" data-extra-field="'+key+'" type="number" min="0" value="'+value+'">');group.lastChild.append(field);}advanced.append(group);}document.querySelector('#config-model').append(advanced);
  const baseline=new Map([...root.querySelectorAll('[data-setting]')].map(el=>[el.dataset.setting,el.type==='checkbox'?el.checked:el.value]));
  function refresh(){
    const custom=source==='custom',throughput=state.scenario==='throughput';
    scope.hidden=!(custom&&throughput);
    const full=custom&&throughput&&state.configurationFields==='full';
    advanced.hidden=!full;
    scope.querySelectorAll('input').forEach(el=>el.checked=el.value===(state.configurationFields||'benchmark'));
    for(const el of advanced.querySelectorAll('[data-extra-field]')){const v=state.extraParameters?.[el.dataset.extraField]??defaults[el.dataset.extraField];if(el.value!==String(v))el.value=v;}
    const filter=document.querySelector('#configuration-filter').checked;
    for(const field of root.querySelectorAll('.field')){
      if(field.classList.contains('template-choice'))continue;
      const controls=[...field.querySelectorAll('[data-extra-field],[data-setting]')];if(!controls.length)continue;
      const required=controls.some(el=>['inputLength','outputLength','queryLength','numQueries','contextLength','modelId','batchSize','width','height','frames'].includes(el.dataset.setting));
      const modified=controls.some(el=>el.dataset.extraField?el.value!==defaults[el.dataset.extraField]:(el.type==='checkbox'?el.checked:el.value)!==baseline.get(el.dataset.setting));
      field.classList.toggle('configuration-filtered',filter&&!required&&!modified);
    }
    for(const group of advanced.querySelectorAll('fieldset'))group.hidden=[...group.querySelectorAll('.field')].every(el=>el.classList.contains('configuration-filtered'));
    window.prototypeFlow.syncTask();
  }
  window.configurationControls={loadCustom(snapshot){cancelSearch();state=clone(snapshot);delete state.historyReportTaskId;delete state.templateSource;delete state.copyOrigin;state.step=1;state.comparedRevision=0;source='custom';customDraft=clone(state);templateDraft=null;document.querySelector('[name="config-source"][value="custom"]').checked=true;document.querySelector('.template-choice').hidden=true;go(1);refresh();},beforeTemplate(){if(source==='custom')customDraft=clone(state);source='template';},refresh};
  root.addEventListener('change',event=>{
    const el=event.target;
    if(el.name==='config-source'){
      if(el.value===source)return;
      cancelSearch();
      if(el.value==='template'){customDraft=clone(state);if(templateDraft)state=clone(templateDraft);}
      else{templateDraft=clone(state);state=clone(customDraft);}
      source=el.value;go(1);refresh();
    }else if(el.name==='configuration-fields'){state.configurationFields=el.value;refresh();}
    else if(el.dataset.extraField){state.extraParameters??={};state.extraParameters[el.dataset.extraField]=el.value;markChanged();refresh();}
    else if(el.id==='configuration-filter')refresh();
  },true);
  document.querySelector('#configuration-reset').onclick=()=>{
    const modal=document.createElement('dialog');modal.className='dialog configuration-reset-dialog';modal.innerHTML='<div class="dialog-head"><h2>重置参数配置</h2><button type="button" aria-label="关闭">×</button></div><div class="dialog-body">将切换到自定义配置，并把当前场景参数恢复为默认值。配置字段范围保留。</div><footer><button type="button" class="primary" data-reset-confirm>重置</button><button type="button" data-reset-cancel>取消</button></footer>';document.body.append(modal);modal.onclose=()=>modal.remove();modal.querySelector('.dialog-head button').onclick=modal.querySelector('[data-reset-cancel]').onclick=()=>modal.close();modal.querySelector('[data-reset-confirm]').onclick=()=>{cancelSearch();const scene=state.scenario,configurationFields=state.configurationFields;state={...freshState(),scenario:scene,configurationFields};document.querySelector('[name="config-source"][value="custom"]').checked=true;source='custom';templateDraft=null;customDraft=clone(state);document.querySelector('.template-choice').hidden=true;modal.close();go(1);refresh();};modal.showModal();
  };
  let queued=false;new MutationObserver(()=>{if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;refresh();});}}).observe(root,{childList:true,subtree:true});
  document.querySelector('#configuration-filter').addEventListener('change',refresh);
  root.addEventListener('input',event=>{if(event.target.dataset.extraField){state.extraParameters??={};state.extraParameters[event.target.dataset.extraField]=event.target.value;}requestAnimationFrame(refresh);});
  refresh();
})();
