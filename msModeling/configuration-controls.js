(() => {
  const root=document.querySelector('#view-1 .task-sections'),task=document.querySelector('#config-task');
  let source=document.querySelector('[name="config-source"]:checked').value,customDraft=clone(state),templateDraft=null;
  const scope=document.createElement('fieldset');scope.className='task-options configuration-fields';scope.innerHTML='<legend>配置字段</legend><label><input type="radio" name="configuration-fields" value="benchmark" checked><span>benchmark ·14字段</span></label><label><input type="radio" name="configuration-fields" value="full"><span>全量·50字段</span></label>';
  task.querySelector('.template-choice').after(scope);
  const tools=document.createElement('div');tools.className='configuration-tools';tools.innerHTML='<label><input type="checkbox" role="switch" id="configuration-filter"><span class="configuration-switch" aria-hidden="true"></span>只看必填项与修改项</label><button type="button" id="configuration-reset">重置参数</button>';tools.setAttribute('role','group');tools.setAttribute('aria-label','整份配置操作');document.querySelector('.model-task-footer').append(tools);
  // Keep the order stable so stored extra0–extra35 values retain their meaning.
  const groups = [
    ['请求调度', [
      ['调度与批处理', [
        ['调度策略', 'radio', ['默认','先到先服务','公平调度']],
        ['动态批处理', 'switch', '开启'],
        ['最大批次请求数', 'number', 64, [1,8,16,32,64,128,256,512]],
        ['批次 Token 上限', 'number', 8192, [512,1024,2048,4096,8192,16384,32768]],
        ['等待窗口（ms）', 'number', 10, [0,1,5,10,20,50,100]],
      ]],
      ['请求处理', [
        ['请求超时（s）', 'number', 120, [15,30,60,120,180,300,600]],
        ['排队容量', 'number', 1024, [64,128,256,512,1024,2048,4096]],
        ['抢占策略', 'radio', ['默认','重计算','交换']],
        ['流式输出', 'switch', '开启']
      ]]
    ]],
    ['缓存与内存', [
      ['容量与回收', [
        ['KV Cache 块大小', 'number', 16, [4,8,16,32,64,128]],
        ['设备内存利用率（%）', 'number', 90, [50,60,70,80,85,90,95,100]],
        ['预留内存（GiB）', 'number', 2, [0,1,2,4,8,16,32]],
        ['CPU 交换空间（GiB）', 'number', 4, [0,1,2,4,8,16,32,64]],
        ['缓存回收策略', 'radio', ['默认','LRU']],
      ]],
      ['缓存行为与余量', [
        ['缓存共享', 'switch', '关闭'],
        ['预分配缓存', 'switch', '关闭'],
        ['激活重计算', 'switch', '关闭'],
        ['内存碎片余量（%）', 'number', 5, [0,2,5,10,15,20,30]]
      ]]
    ]],
    ['执行与通信', [
      ['计算与通信策略', [
        ['计算精度', 'radio', ['BF16','FP16']],
        ['算子融合', 'switch', '开启'],
        ['执行模式', 'radio', ['默认','静态图','动态图']],
        ['通信重叠', 'switch', '开启'],
        ['集合通信算法', 'radio', ['自动','Ring','Tree']],
        ['通信缓冲区（MiB）', 'number', 256, [16,32,64,128,256,512,1024]],
      ]],
      ['并行与预取', [
        ['流水微批次数', 'number', 1, [1,2,4,8,16,32]],
        ['CPU 工作线程数', 'number', 8, [1,2,4,8,16,32,64]],
        ['数据预取深度', 'number', 2, [0,1,2,4,8,16,32]]
      ]]
    ]],
    ['测量与采样', [
      ['测量设置', [
        ['预热请求数', 'number', 10, [0,5,10,20,50,100,200]],
        ['测量请求数', 'number', 100, [10,50,100,200,500,1000,2000]],
        ['测量持续时间（s）', 'number', 60, [10,30,60,120,180,300,600]],
        ['随机种子', 'number', 42],
        ['采样间隔（ms）', 'number', 100, [10,25,50,100,200,500,1000]],
        ['重复次数', 'number', 3, [1,2,3,5,10,20]],
      ]],
      ['统计与结果', [
        ['时延统计口径', 'radio', ['平均值','P95','P99']],
        ['异常值处理', 'radio', ['保留','排除']],
        ['结果明细', 'radio', ['汇总','逐请求']]
      ]]
    ]]
  ];
  const advanced = document.createElement('section');
  advanced.id = 'config-advanced';
  advanced.className = 'config-module configuration-advanced';
  advanced.setAttribute('aria-labelledby', 'config-advanced-title');
  advanced.innerHTML = '<h2 id="config-advanced-title" tabindex="-1">高级配置</h2><p class="configuration-provisional">以下为暂定字段，用于配置交互预览，正式字段清单待补充。</p>';
  let index = 0;
  const defaults = {};
  for (const [title, subgroups] of groups) {
    const group = document.createElement('fieldset');
    group.className = 'configuration-extra-group';
    group.innerHTML = `<legend>${title}</legend>`;
    for (const [subtitle, items] of subgroups) {
      const subgroup = document.createElement('section');
      const headingId = `advanced-group-${index}`;
      subgroup.className = 'configuration-subgroup';
      subgroup.setAttribute('aria-labelledby', headingId);
      subgroup.innerHTML = `<h4 id="${headingId}">${subtitle}</h4><div class="configuration-advanced-fields"></div>`;
      for (const [label, type, value, presets] of items) {
        const key = 'extra' + index++;
        const field = document.createElement('div');
        field.className = presets ? 'field configuration-slider-field' : 'field';
        field.dataset.extraContainer = key;
        defaults[key] = type === 'radio' ? value[0] : String(value);
        if (type === 'switch') {
          field.innerHTML = `<label class="configuration-toggle" for="${key}"><span>${label}</span>
            <input id="${key}" type="checkbox" role="switch" data-extra-field="${key}">
            <span class="configuration-switch" aria-hidden="true"></span></label>`;
        } else if (type === 'radio') {
          const options = value.map(option => `<label><input type="radio" name="${key}" data-extra-field="${key}" value="${option}"><span>${option}</span></label>`).join('');
          field.innerHTML = `<div id="${key}-label" class="configuration-option-label">${label}</div>
            <div class="task-inline-options configuration-radio-options" role="radiogroup" aria-labelledby="${key}-label">${options}</div>`;
        } else {
          const slider = presets ? `data-slider-presets="${presets.join(',')}"` : '';
          field.innerHTML = `<label for="${key}">${label}</label>
            <input id="${key}" data-extra-field="${key}" type="number" min="0" value="${value}" ${slider}>`;
        }
        subgroup.lastChild.append(field);
      }
      group.append(subgroup);
    }
    advanced.append(group);
  }
  root.append(advanced);
  sim.bindNumberSliders(advanced);
  const baseline=new Map([...root.querySelectorAll('[data-setting]')].map(el=>[el.dataset.setting,el.type==='checkbox'?el.checked:el.value]));
  function refresh(){
    const custom=source==='custom',throughput=state.scenario==='throughput';
    scope.hidden=!(custom&&throughput);
    const full=custom&&throughput&&state.configurationFields==='full';
    scope.querySelectorAll('input').forEach(el=>el.checked=el.value===(state.configurationFields||'benchmark'));
    for (const el of advanced.querySelectorAll('[data-extra-field]')) {
      const value = state.extraParameters?.[el.dataset.extraField] ?? defaults[el.dataset.extraField];
      if (el.type === 'checkbox') el.checked = value === '开启';
      else if (el.type === 'radio') el.checked = el.value === value;
      else if (el.value !== String(value)) el.value = value;
    }
    sim.syncNumberSliders();
    const filter=document.querySelector('#configuration-filter').checked;
    for(const field of root.querySelectorAll('.field')){
      if(field.classList.contains('template-choice'))continue;
      const controls=[...field.querySelectorAll('[data-extra-field],[data-setting]')];if(!controls.length)continue;
      const required=controls.some(el=>['inputLength','outputLength','queryLength','numQueries','contextLength','modelId','batchSize','width','height','frames'].includes(el.dataset.setting));
      const extraKey = field.dataset.extraContainer;
      const modified = extraKey ? (state.extraParameters?.[extraKey] ?? defaults[extraKey]) !== defaults[extraKey] :
        controls.some(el => (el.type === 'checkbox' ? el.checked : el.value) !== baseline.get(el.dataset.setting));
      field.classList.toggle('configuration-filtered',filter&&!required&&!modified);
    }
    const advancedGroups = [...advanced.querySelectorAll('fieldset')];
    for (const group of advancedGroups) {
      const subgroups = [...group.querySelectorAll('.configuration-subgroup')];
      for (const subgroup of subgroups) {
        subgroup.hidden = [...subgroup.querySelectorAll('.field')].every(el => el.classList.contains('configuration-filtered'));
      }
      group.hidden = subgroups.every(subgroup => subgroup.hidden);
    }
    advanced.hidden = !full || advancedGroups.every(group => group.hidden);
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
    else if(el.id==='configuration-filter')refresh();
  },true);
  document.querySelector('#configuration-reset').onclick = () => {
    const modal = document.createElement('dialog');
    modal.className = 'dialog configuration-reset-dialog';
    modal.setAttribute('aria-labelledby', 'configuration-reset-title');
    modal.setAttribute('aria-describedby', 'configuration-reset-description');
    const templateNote = source === 'template' ? '<p>当前使用模板，确定后会切换为自定义配置。</p>' : '';
    modal.innerHTML = `<div class="dialog-head">
      <h2 id="configuration-reset-title">重置参数</h2>
      <button type="button" class="dialog-close-icon" aria-label="关闭">×</button>
    </div><div class="dialog-body" id="configuration-reset-description">
      <p>将本次评估的模型、负载、硬件环境和验收目标等参数恢复为默认值。已填写或修改的参数将被覆盖。</p>
      ${templateNote}
    </div><footer>
      <button type="button" data-reset-cancel autofocus>取消</button>
      <button type="button" class="primary" data-reset-confirm>确定</button>
    </footer>`;
    document.body.append(modal);
    modal.onclose = () => modal.remove();
    modal.querySelector('.dialog-close-icon').onclick = modal.querySelector('[data-reset-cancel]').onclick = () => modal.close();
    modal.querySelector('[data-reset-confirm]').onclick = () => {
      cancelSearch();
      const {scenario, configurationFields} = state;
      state = {...freshState(), scenario, configurationFields};
      document.querySelector('[name="config-source"][value="custom"]').checked = true;
      source = 'custom';
      templateDraft = null;
      customDraft = clone(state);
      document.querySelector('.template-choice').hidden = true;
      modal.close();
      go(1);
      refresh();
    };
    modal.showModal();
  };
  let queued=false;new MutationObserver(()=>{if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;refresh();});}}).observe(root,{childList:true,subtree:true});
  document.querySelector('#configuration-filter').addEventListener('change',refresh);
  advanced.addEventListener('input', event => {
    const field = event.target;
    const key = field.dataset.extraField;
    if (!key || (field.type === 'radio' && !field.checked)) return;
    state.extraParameters ??= {};
    state.extraParameters[key] = field.type === 'checkbox' ? (field.checked ? '开启' : '关闭') : field.value;
    markChanged();
    refresh();
  });
  root.addEventListener('input', event => {
    if (!event.target.dataset.extraField) requestAnimationFrame(refresh);
  });
  refresh();
})();
