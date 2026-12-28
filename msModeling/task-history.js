'use strict';
const taskHistory = (() => {
  const prefix = 'msmodeling.run.v1.';
  const records = new Map(), pending = new Map(), selected = new Set();
  const statusNames = {running:'运行中', completed:'已完成', failed:'失败', interrupted:'已中断', queued:'等待中', cancelled:'已取消'};
  const metrics = {qps:['QPS','req/s'], ttft:['平均 TTFT','ms'], tpot:['平均 TPOT','ms/token'], memory:['单元内存峰值','GiB'], duration:['生成耗时','s']};
  const dialog = $('task-detail'), body = $('task-detail-body');
  let detailId, compareItems = [];
  const id = () => crypto.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
  const date = t => new Date(t).toLocaleString('zh-CN',{hour12:false,timeZone:'Asia/Shanghai'});
  const day = t => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(t);
  const dayLabel = t => day(t).slice(0,4)===day(Date.now()).slice(0,4)?day(t).slice(5).replace('-','月')+'日':day(t).replace('-','年').replace('-','月')+'日';
  const time = t => new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hour12:false}).format(t);
  const warn = () => { $('task-storage-warning').hidden = false; };

  function save(task) {
    records.set(task.id,task);
    try { localStorage.setItem(prefix + task.id, JSON.stringify(task)); } catch { warn(); }
  }
  function read(raw) {
    const task = JSON.parse(raw);
    if (task?.snapshot && Object.hasOwn(statusNames,task.status) && Array.isArray(task.results)) records.set(task.id,task);
  }
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(prefix)) {
        try { read(localStorage.getItem(key)); } catch { warn(); }
      }
    }
  } catch { warn(); }
  window.addEventListener('storage',event => {
    if (!event.key || !event.key.startsWith(prefix)) return;
    if (event.newValue) read(event.newValue);
    else records.delete(event.key.slice(prefix.length));
    refresh();
  });

  function captureResults() {
    return rows().map(row => ({
      report:clone(row), id:row.id, label:environmentName(row.slot) + ' · ' + sim.candidateLabel(row),
      partition:row.partition, devices:count(row.slot),
      values:row.video ? {duration:row.video.duration,memory:row.video.memory} :
        Object.fromEntries(sim.activeMetrics().map(key => [key,row.values[key]])),
      limits:row.limits || {}, feasible:row.feasible, failed:row.failed || {},
      phaseMetrics:row.phaseMetrics,
      phases:row.video?.phases, source:row.source || '仿真结果'
    }));
  }
  function createTaskRecord(taskId,started) {
    const labels = sim.summaryLabels();
    const snapshot = clone(state);
    delete snapshot.copyOrigin;
    return {
      id:taskId, name:labels[0] + ' · ' + modelName(), started, status:'running',
      model:modelName(), labels, snapshot, workload:sim.workloadLabel(),
      hardware:activeSlots().map(slot => environmentName(slot) + ' × ' + count(slot) + (grain(slot)==='die'?' die':' 单元')),
      targets:Object.fromEntries(sim.activeMetrics().filter(k => sim.targetFor(k)!=null).map(k => [k,sim.targetFor(k)])),
      loopDemo:sim.isLoopModel(), primary:sim.isVideo()?'duration':sim.rankingMetric(), parameters:sim.parameterLabels(), results:[]
    };
  }

  function addExampleTasks() {
    const live=state;
    const now=Date.now();
    try {
      for (const [status,scenario,minutes] of [['running','throughput',2],['failed','text',10],['queued','video',20],['cancelled','text',30],['interrupted','video',40]]) {
        const taskId='demo-example-'+status;
        if (records.has(taskId)) {const old=records.get(taskId);old.started=now-minutes*60000;save(old);continue;}
        state=freshState();
        state.scenario=scenario;
        const task=createTaskRecord(taskId,now-minutes*60000);
        task.name=''+task.name;
        task.status=status;
        if (status==='failed') {
          task.ended=task.started+15000;
          task.error='模拟失败：读取模型配置时超时。';
        }
        save(task);
      }
    } finally { state=live; }
  }
  addExampleTasks();

  function addCompleteComparisonExamples() {
    const live = state;
    const now = Date.now();
    const examples = [
      {name:'基础配置', devices:8, prefill:4, decode:4, linear:'DISABLED', attention:'DISABLED', qps:8.4, ttft:1180, tpot:48, memory:54},
      {name:'增加 Decode 资源', devices:12, prefill:4, decode:8, linear:'DISABLED', attention:'DISABLED', qps:12.6, ttft:1160, tpot:41, memory:54},
      {name:'线性量化', devices:8, prefill:4, decode:4, linear:'W8A8', attention:'DISABLED', qps:10.1, ttft:1030, tpot:43, memory:43},
      {name:'KV 与线性量化', devices:8, prefill:4, decode:4, linear:'W8A8', attention:'INT8', qps:11.4, ttft:970, tpot:39, memory:36},
      {name:'偏向 Prefill 配比', devices:12, prefill:8, decode:4, linear:'DISABLED', attention:'DISABLED', qps:9.2, ttft:740, tpot:47, memory:54},
      {name:'低资源配置', devices:6, prefill:2, decode:4, linear:'DISABLED', attention:'DISABLED', qps:5.8, ttft:1680, tpot:58, memory:59}
    ];
    try {
      examples.forEach((example,index) => {
        const taskId = 'demo-pd-comparison-v1-' + (index + 1);
        if (records.has(taskId)) {const old=records.get(taskId);old.started=now-(index?86400000+index*1000:30000);save(old);return;}
        state = freshState();
        state.activeEnvironments = ['A'];
        state.environments.A.deployment.num_devices = example.devices;
        Object.assign(state.simulations.throughput, {
          mode:'pd', prefillDevices:example.prefill, decodeDevices:example.decode,
          linear:example.linear, attention:example.attention,
          tp:[1,2,4].filter(tp=>example.prefill%tp===0 && example.decode%tp===0), pp:[1]
        });
        const task = createTaskRecord(taskId,now-(index?86400000+index*1000:30000));
        task.name = 'PD 分离 ' + String(index + 1).padStart(2,'0') + ' · ' + example.name;
        task.status = 'completed';
        task.ended = task.started + 15000;
        task.demo = true;
        task.results = state.simulations.throughput.tp.map((tp,candidate) => {
          const factor = [1,.93,.82][candidate];
          const qps = Number((example.qps * factor).toFixed(2));
          const ttft = Math.round(example.ttft / factor);
          const tpot = Number((example.tpot / factor).toFixed(1));
          const memory = Number((example.memory * [1,.72,.58][candidate]).toFixed(1));
          const pQps = Number((qps * 1.18).toFixed(2));
          const phase = (requests,tokens,devices,latency,key) => ({
            qps:requests, throughput:Number((requests * tokens).toFixed(2)),
            perDeviceThroughput:Number((requests * tokens / devices).toFixed(2)), [key]:latency
          });
          const failed = {qps:qps<task.targets.qps, ttft:ttft>task.targets.ttft,
            tpot:tpot>task.targets.tpot, memory:memory>task.targets.memory};
          return {
            id:'PD'+(index+1)+'-TP'+tp,
            label:environmentName('A')+' · TP='+tp+' | PP=1 | P DP='+(example.prefill/tp)+' | D DP='+(example.decode/tp),
            devices:example.devices, partition:[], values:{qps,ttft,tpot,memory},
            phaseMetrics:{
              prefill:phase(pQps,2048,example.prefill,ttft,'ttft'),
              decode:phase(qps,256,example.decode,tpot,'tpot')
            },
            limits:{...task.targets}, failed, feasible:!Object.values(failed).some(Boolean),
            source:'构造的完整 PD 数据'
          };
        });
        save(task);
      });
    } finally {
      state = live;
    }
  }
  addCompleteComparisonExamples();
  // Preview fixtures: identical deployment and workload, different SLO operating points.
  for(const [suffix,ttft,tpot,factor] of [['a',1200,50,1],['b',1600,65,1.24],['c',1800,70,1.35]]){
    const source=records.get('demo-pd-comparison-v1-1');if(!source)continue;
    const task=clone(source);task.id='demo-slo-preview-'+suffix;
    task.name=''+(suffix==='a'?'严格 SLO':suffix==='b'?'宽松 SLO':'高吞吐 SLO');task.started=Date.now()-(suffix==='a'?1000:2000);
    task.targets={...task.targets,ttft,tpot};task.snapshot.targets={...task.targets};
    task.parameters=task.parameters.map(([key,n])=>[key,key==='ttft-limit'?ttft:key==='tpot-limit'?tpot:n]);
    task.results=task.results.map(r=>{r.values.qps=Number((r.values.qps*factor).toFixed(2));
      const scales=suffix==='a'?[1,1,1]:suffix==='b'?[.873,1.083,.926]:[1.144,.896,1.111];
      r.values.ttft=Math.round(r.values.ttft*scales[0]);r.values.tpot=Number((r.values.tpot*scales[1]).toFixed(1));r.values.memory=Number((r.values.memory*scales[2]).toFixed(1));
      if(r.phaseMetrics){r.phaseMetrics.prefill.ttft=r.values.ttft;r.phaseMetrics.decode.tpot=r.values.tpot;}
      r.limits={...task.targets};
      r.failed=Object.fromEntries(Object.entries(r.values).map(([k,n])=>[k,k==='qps'?n<task.targets[k]:n>task.targets[k]]));r.feasible=!Object.values(r.failed).some(Boolean);
      if(r.phaseMetrics){for(const phase of Object.values(r.phaseMetrics)){for(const k of ['qps','throughput','perDeviceThroughput'])if(Number.isFinite(phase[k]))phase[k]=Number((phase[k]*factor).toFixed(2));}}
      r.source='同配置、不同SLO运行点的构造数据';return r;});save(task);
  }



  function submit(onFinish) {
    const task=createTaskRecord(id(),Date.now());
    const snapshot=task.snapshot;
    save(task);
    function finish() {
      // Existing simulation helpers read the active state synchronously. Evaluate this submission in isolation.
      const live = state;
      try {
        state = snapshot;
        task.results = captureResults();
        task.status = 'completed';
      } catch (error) {
        task.status = 'failed';
        task.error = String(error.message || error);
      } finally { state = live; }
      settle();
      onFinish(task);
    }
    function settle() {
      clearTimeout(pending.get(task.id)?.timer);
      pending.delete(task.id);
      task.ended = Date.now();
      save(task);
      refresh();
    }
    pending.set(task.id,{timer:setTimeout(finish,500),finish,interrupt() {
      task.status = 'interrupted';
      settle();
      onFinish(task);
    }});
    refresh();
  }
  window.addEventListener('pagehide',() => { for (const job of pending.values()) job.interrupt(); });
  function finishPending() { for (const job of pending.values()) job.finish(); }

  function value(key,n) { return fmt(n,key==='qps'?2:1) + ' ' + metrics[key][1]; }
  function summary(task) {
    if (task.status==='running') return '正在评估候选方案';
    if (task.status!=='completed') return task.error || '运行未完成';
    if (!task.results.length) return '无候选结果';
    if (Object.keys(task.targets).length) return task.results.filter(r=>r.feasible).length + ' / ' + task.results.length + ' 套候选达标';
    const best = task.results[0];
    return best.id + ' · ' + metrics[task.primary][0] + ' ' + value(task.primary,best.values[task.primary]);
  }
  function action(key,label,kind='secondary') {
    return '<button type="button" class="'+kind+'" data-task-action="'+key+'">'+esc(label)+'</button>';
  }
  const scenarioIcons = new Map(
    Array.from(document.querySelectorAll('.demo-scenes button[data-scenario]'), button =>
      [button.dataset.scenario, button.querySelector('svg').outerHTML])
  );
  function taskNameButton(task) {
    const icon = (scenarioIcons.get(task.snapshot.scenario) || '').replace('<svg','<svg class="scene-'+task.snapshot.scenario+'"');
    const target = task.results.length ? 'results' : 'detail';
    return '<button type="button" class="text-action task-name-link" data-task-action="'+target+'">'+
      icon+'<span>'+esc(task.name)+'</span></button>';
  }
  let sceneFilter='';
  $('task-scenes').addEventListener('click',event=>{
    const button=event.target.closest('[data-task-scene]');
    if (!button) return;
    sceneFilter=button.dataset.taskScene;
    render();
  });
  function clearFilters() {
    sceneFilter='';
    for (const key of ['query','model','status']) $('task-'+key).value='';
    render();
  }
  function selectionHint(task,first) {
    if (!task || task.status!=='completed' || !task.results.length) return '暂无可对比的结果';
    if (selected.size>=10 && !selected.has(task.id)) return '最多选择 10 个任务';
    if (first && first.snapshot.scenario!==task.snapshot.scenario)
      return '已勾选“'+first.labels[0]+'”任务，仅支持与同类型任务对比。如需选择本类型任务，请先清除已选任务。';
    return '';
  }
  function syncSelection() {
    for (const id of selected) if (selectionHint(records.get(id))) selected.delete(id);
    const first=records.get(selected.values().next().value);
    $('task-compare').disabled=selected.size<2;
    $('task-selection-info').hidden=!selected.size;
    $('task-compare-control').tabIndex=selected.size<2?0:-1;
    $('task-selection-note').textContent=first?'已选 '+selected.size+' 个任务':'';
    for(const input of $('task-list').querySelectorAll('input[type=checkbox]')){
      const id=input.closest('[data-run]').dataset.run;
      const hint=selectionHint(records.get(id),first);
      input.disabled=Boolean(hint);
      input.checked=selected.has(id);
      const wrapper=input.parentElement;
      if(hint){
        wrapper.dataset.tooltip=hint;
        wrapper.tabIndex=0;
        wrapper.setAttribute('aria-label',hint);
      }else{
        delete wrapper.dataset.tooltip;
        wrapper.removeAttribute('tabindex');
        wrapper.removeAttribute('aria-label');
      }
    }
  }
  function taskFacts(t) {
    const cfg=t.snapshot.simulations?.[t.snapshot.scenario]||{};
    const live=state;let cardLabel;
    try {state=t.snapshot;const cards=activeSlots().map(physicalCards);cardLabel=cards.every(Number.isFinite)?cards.reduce((a,b)=>a+b,0)+' 张':'折算待确认';} finally {state=live;}
    const scale=t.snapshot.scenario==='video'?' · 生成规模 '+[cfg.batchSize+' 段',cfg.width+'×'+cfg.height,cfg.frames+' 帧'].join(' / '):'';
    return esc(t.workload+scale)+'<small>'+esc(t.hardware.join('、'))+'</small><small>卡数 '+cardLabel+' · 线性量化 '+esc(cfg.linear||'DISABLED')+'</small><small>任务 ID：'+esc(t.id)+'</small>';
  }
  function render() {
    for(const t of records.values()){t.name=t.name.replace(/(?:演示|示例)\s*[·：:]?\s*/g,'');}
    const all = [...records.values()].sort((a,b)=>b.started-a.started);
    const model = $('task-model').value;
    $('task-model').innerHTML='<option value="">全部模型</option>'+[...new Set(all.map(t=>t.model))].sort().map(m=>'<option>'+esc(m)+'</option>').join('');
    $('task-model').value=model;
    const query=$('task-query').value.trim().toLowerCase(), status=$('task-status').value;
    for(const button of $('task-scenes').children) button.setAttribute('aria-pressed',String(button.dataset.taskScene===sceneFilter));
    const list=all.filter(t=>(!model||t.model===model)&&(!status||t.status===status)&&(!sceneFilter||t.snapshot.scenario===sceneFilter)&&(t.name+' '+t.model).toLowerCase().includes(query));
    $('task-list').innerHTML=list.length?'<div class="table-wrap"><table class="task-table"><thead><tr><th>对比</th><th>任务名称</th><th>负载与硬件</th><th>运行状态</th><th>结果摘要</th><th title="按北京时间（UTC+8）分组">提交时间</th><th>操作</th></tr></thead><tbody>'+list.map((t,index)=>
      (index===0 || day(t.started)!==day(list[index-1].started)?'<tr class="task-date-group"><th colspan="7">'+dayLabel(t.started)+' · '+list.filter(r=>day(r.started)===day(t.started)).length+' 个任务</th></tr>':'')+
      '<tr class="run-'+t.status+'" data-run="'+esc(t.id)+'"><td><span class="task-check"><input type="checkbox" aria-label="选择 '+esc(t.name)+' 参与对比" '+(selected.has(t.id)?'checked ':'')+(t.results.length?'':'disabled')+'></span></td><td>'+taskNameButton(t)+'</td><td>'+taskFacts(t)+'</td><td><span class="task-status '+t.status+'">'+statusNames[t.status]+'</span></td><td>'+esc(summary(t))+'</td><td>'+esc(time(t.started))+'</td><td><div class="task-row-actions">'+action(t.results.length?'results':'detail',t.results.length?'查看结果':'查看详情','text-action')+action('command',t.loopDemo?'复制配置':'复制命令','text-action')+'</div></td></tr>').join('')+'</tbody></table></div>':
      '<div class="task-empty"><p>'+(all.length?'没有符合筛选条件的任务':'还没有仿真任务')+'</p>'+action(all.length?'clear':'workbench',all.length?'清除筛选':'去配置推理仿真')+'</div>';
    syncSelection();
    syncFrozenRegions();
    renderComparison(all.filter(task=>task.status==='completed' && task.results.length));
  }

  const draftPair=[null,null];
  compareItems=['demo-slo-preview-a','demo-slo-preview-b','demo-slo-preview-c'].map(id=>records.get(id)).filter(Boolean).map(t=>({taskId:t.id,candidateId:t.results[0].id}));
  function recommendedCandidate(task){
    const metric=task.primary||'qps';
    const candidates=task.results.filter(r=>r.feasible!==false && Number.isFinite(r.values[metric]));
    return candidates.sort((a,b)=>metric==='qps'?b.values[metric]-a.values[metric]:a.values[metric]-b.values[metric])[0];
  }
  function defaultCandidate(task){
    return recommendedCandidate(task)||task.results[0];
  }
  function recommendation(task,candidateId){
    return recommendedCandidate(task)?.id===candidateId?'<span class="cmp-plain-recommend">（推荐）</span>':'';
  }
  function candidateOptions(task,candidateId){
    const best=recommendedCandidate(task);
    return task.results.map(r=>'<option value="'+esc(r.id)+'" '+(r.id===candidateId?'selected':'')+'>'+esc(caseCode({task,row:r})+' · '+r.id+' · '+r.label)+(r.id===best?.id?' · 推荐':'')+'</option>').join('');
  }

  function bestLabel(entries,key,n){
    const values=entries.map(e=>e.row.values[key]);
    if(entries.some(e=>e.task.model!==entries[0].task.model))return '';
    if(!values.every(Number.isFinite)||new Set(values).size<2||n!==bestValue(entries,key))return '';
    return values.filter(v=>v===n).length>1?'并列最优':'最优';
  }
  function bestValue(entries,key){
    const values=entries.map(e=>e.row.values[key]).filter(Number.isFinite);
    if(!values.length)return null;
    return key==='qps'?Math.max(...values):Math.min(...values);
  }
  function targetLabel(key,n){
    return (key==='qps'?'≥ ':'≤ ')+value(key,n);
  }
  function comparisonSummary(kind,headline,leftTitle,leftText,rightTitle,rightText){
    const icon=kind==='normal'?'<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="m7.5 12 3 3 6-6" stroke="white" stroke-width="2"/>':'<path d="M10.3 3.6a2 2 0 0 1 3.4 0l9 15.4a2 2 0 0 1-1.7 3H3a2 2 0 0 1-1.7-3Z" fill="currentColor" stroke="none"/><path d="M12 9v5m0 3.5v.1" stroke="white" stroke-width="2.2"/>';
    return '<section class="cmp-summary cmp-readable cmp-summary-'+(kind==='normal'?'normal':'conditional')+'"><h2 class="cmp-read-headline"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+icon+'</svg><span>'+esc(headline)+'</span></h2><div class="cmp-read-footer"><div><h3>'+esc(leftTitle)+'</h3><p>'+esc(leftText)+'</p></div><div><h3>'+esc(rightTitle)+'</h3><p>'+esc(rightText)+'</p></div></div></section>';
  }
  function compareConclusion(entries,keys){
    const first=entries[0], key=first.task.primary;
    const differences=[];
    if(entries.some(e=>e.task.model!==first.task.model))differences.push('模型');
    if(entries.some(e=>e.task.workload!==first.task.workload))differences.push('负载');
    if(entries.some(e=>e.task.primary!==key))differences.push('主要指标');
    if(entries.some(e=>keys.some(k=>e.task.targets[k]!==first.task.targets[k])))differences.push('验收目标');
    if(differences.length===1&&differences[0]==='验收目标'){
      const a=entries[0],b=entries[1],base=a.row.values.qps,n=b.row.values.qps;
      return ['吞吐存在差异，但任务采用了不同的时延约束',Number.isFinite(base)&&base>0&&Number.isFinite(n)?b.task.name+'的吞吐为 '+value('qps',n)+'，较基线'+(n>=base?'提高':'降低')+' '+fmt(Math.abs(n-base)/base*100,1)+'%；该差异不能直接归因于部署方案更优。':'各任务分别按自己的目标判断达标，不据此评整体优胜。'];
    }
    const eligible=entries.filter(e=>e.row.feasible!==false);
    const constrained=entries.some(e=>Object.keys(e.task.targets).length);
    if(!eligible.length){
      const missed=keys.filter(k=>entries.some(e=>e.row.failed?.[k])).map(k=>metrics[k][0]);
      return ['没有配置满足全部约束','未通过的指标：'+missed.join('、')+(differences.length?'。任务间存在差异：'+differences.join('、'):'')];
    }
    if(differences.length){
      return ['对比条件有差异：'+differences.join('、'),keys.map(k=>{
        const best=bestValue(entries,k);
        return metrics[k][0]+'最优：'+entries.filter(e=>e.row.values[k]===best).map(e=>e.tag).join('、')+'（'+value(k,best)+'）';
      }).join('；')];
    }
    const best=bestValue(eligible,key);
    const winners=eligible.filter(e=>e.row.values[key]===best);
    const label=winners.map(e=>e.tag+'（'+e.row.id+'）').join('、');
    const title=label+(constrained?' 满足目标，':' ')+(winners.length>1?'并列':'')+metrics[key][0]+(key==='qps'?'最高':'最低');
    const details=[metrics[key][0]+' '+value(key,best)];
    const baseline=first.row.values[key];
    if(baseline>0 && baseline!==best){
      details.push('较参照'+(best>baseline?'提高':'降低')+' '+fmt(Math.abs(best-baseline)/baseline*100,1)+'%');
    }
    if(winners.length===1 && winners[0]!==first){
      const trade=keys.find(k=>k!==key && Number.isFinite(first.row.values[k]) && Number.isFinite(winners[0].row.values[k]) &&
        (k==='qps'?winners[0].row.values[k]<first.row.values[k]:winners[0].row.values[k]>first.row.values[k]));
      if(trade)details.push(metrics[trade][0]+'较参照'+(trade==='qps'?'减少':'增加')+' '+value(trade,Math.abs(winners[0].row.values[trade]-first.row.values[trade])));
    }
    return [title,details.join(' · ')];
  }
  function badge(entry,key,best){
    return Number.isFinite(best) && entry.row.values[key]===best?'<span class="cmp-best">最优</span>':'';
  }
  function metricChart(entries,key){
    const best=bestValue(entries,key);
    const targets=entries.map(e=>e.task.targets[key]);
    const shared=Number.isFinite(targets[0]) && targets.every(n=>n===targets[0]);
    const max=Math.max(1,...entries.map(e=>e.row.values[key]||0),...targets.filter(Number.isFinite))*1.08;
    const pos=n=>100*n/max+'%';
    const rows=entries.map((e,i)=>{
      const n=e.row.values[key], target=targets[i];
      return '<div class="cmp-bar-row"><span>'+e.tag+'</span><div class="cmp-track">'+
        (Number.isFinite(n)?'<i style="width:'+pos(n)+'"></i>':'')+
        (!shared && Number.isFinite(target)?'<b class="cmp-line" style="left:'+pos(target)+'"></b>':'')+
        '</div><span>'+ (Number.isFinite(n)?value(key,n):'—')+badge(e,key,best)+
        (!shared && Number.isFinite(target)?'<small>目标 '+targetLabel(key,target)+'</small>':'')+'</span></div>';
    }).join('');
    return '<section class="cmp-chart"><h3>'+metrics[key][0]+'</h3><p>'+(key==='qps'?'越高越好':'越低越好')+
      (shared?' · 目标 '+targetLabel(key,targets[0]):'')+'</p><div class="cmp-bars">'+rows+
      (shared?'<div class="cmp-overlay" aria-hidden="true"><b class="cmp-line" style="left:'+pos(targets[0])+'"></b></div>':'')+'</div></section>';
  }
  function metricCards(entries,keys){
    return '<div class="cmp-scroll"><table class="cmp-cards"><thead><tr><th scope="col">指标</th>'+
      entries.map(e=>'<th scope="col">'+e.tag+' · '+esc(e.task.name)+'<small>'+esc(e.row.id+' · '+e.row.label)+'</small></th>').join('')+'</tr></thead><tbody>'+
      keys.map(k=>{
        const best=bestValue(entries,k);
        return '<tr tabindex="0"><th scope="row">'+metrics[k][0]+'</th>'+entries.map(e=>{
          const n=e.row.values[k], target=e.task.targets[k];
          return '<td>'+(Number.isFinite(n)?value(k,n):'—')+badge(e,k,best)+
            (Number.isFinite(target)?'<small>目标 '+targetLabel(k,target)+'</small>':'')+'</td>';
        }).join('')+'</tr>';
      }).join('')+'</tbody></table></div>';
  }

  let differencesOnly=false;
  let baselineTaskId=null, setupRows=null;
  function compareEntries(){
    return compareItems.flatMap(item=>{
      const task=records.get(item.taskId),row=task?.results.find(r=>r.id===item.candidateId);
      return row?[{task,row}]:[];
    });
  }
  function parameterRows(entries){
    const labels={'input-length':'输入长度','output-length':'输出长度','query-length':'输入长度','context-length':'上下文长度',
      'num-queries':'请求数','max-concurrency':'最大并发','quantize-attention-action':'KV 量化','quantize-linear-action':'线性量化',
      'batch-size':'Batch 大小','seq-len':'序列长度','height':'图像高度','width':'图像宽度','frame-num':'帧数','sample-step':'采样步数','dtype':'数据类型'};
    const fixed=[['case','方案编号',e=>caseCode(e)],['original-case','并行配置编号',e=>e.row.id],['model','模型',e=>e.task.model],
      ['hardware','硬件',e=>e.row.label?.split(' · ')[0]||e.task.hardware?.join('、')],['devices','计算单元数',e=>e.row.devices],
      ['ttft-limit','TTFT 约束',e=>Number.isFinite(e.task.targets?.ttft)?targetLabel('ttft',e.task.targets.ttft):'未设置'],
      ['tpot-limit','TPOT 约束',e=>Number.isFinite(e.task.targets?.tpot)?targetLabel('tpot',e.task.targets.tpot):'未设置']];
    const keys=[...new Set(entries.flatMap(e=>(e.task.parameters||[]).map(([k])=>k)))].filter(k=>!['model-id','tp-size','pp-size','tp-sizes','pp-sizes','ttft-limit','tpot-limit'].includes(k));
    return [...fixed,...keys.map(k=>[k,labels[k]||k,e=>new Map(e.task.parameters||[]).get(k)])];
  }
  function setupValid(){
    if(!setupRows || setupRows.length<2 || setupRows.some(row=>!row.confirmed))return false;
    const tasks=setupRows.map(row=>records.get(row.taskId));
    return tasks.every(task=>task?.status==='completed' && task.snapshot.scenario===tasks[0].snapshot.scenario) &&
      new Set(tasks.map(task=>task.id)).size===tasks.length &&
      setupRows.every((row,i)=>tasks[i].results.some(candidate=>candidate.id===row.candidateId));
  }
  function setupAction(action,label,index,disabled=false){
    return '<button type="button" class="'+(action==='confirm'?'primary':'secondary')+'" data-setup-action="'+action+'" data-index="'+index+'" '+(disabled?'disabled':'')+'>'+label+'</button>';
  }
  function renderSetup(available){
    const selectedIds=setupRows.map(row=>row.taskId).filter(Boolean);
    const reference=records.get(selectedIds[0]);
    const sections=setupRows.map((row,index)=>{
      const task=records.get(row.taskId),candidate=task?.results.find(r=>r.id===row.candidateId);
      const options=available.filter(t=>(!reference || t.snapshot.scenario===reference.snapshot.scenario) &&
        (!selectedIds.includes(t.id)||t.id===row.taskId));
      if(row.confirmed && candidate){
        return '<section class="cmp-selected-row"><div><h3>任务 '+(index+1)+' · '+esc(task.name)+'</h3><small>'+esc(date(task.started))+'</small><p>'+esc(candidate.id+' · '+candidate.label)+recommendation(task,candidate.id)+'</p></div><div class="asset-row-actions">'+setupAction('edit','修改',index)+setupAction('remove','移除',index)+'</div></section>';
      }
      return '<section class="cmp-picker" data-setup-row="'+index+'"><h3>选择对比任务 '+(index+1)+'</h3><label>历史任务<select data-setup-task="'+index+'"><option value="">请选择同类型任务</option>'+
        options.map(t=>'<option value="'+esc(t.id)+'" '+(t.id===task?.id?'selected':'')+'>'+esc(t.name+' · '+date(t.started))+'</option>').join('')+'</select></label>'+
        '<label>并行方案<div class="cmp-candidate-control"><select data-setup-candidate="'+index+'" '+(!task?'disabled':'')+'>'+
        (task?candidateOptions(task,row.candidateId).replaceAll(' · 推荐',''):'<option>先选择任务</option>')+'</select>'+
        (task?recommendation(task,row.candidateId):'')+'</div></label>'+
        setupAction('confirm','确认选择',index,!candidate)+setupAction('remove','取消',index)+
        (!options.length?'<p>暂无其他同类型的已完成任务。</p>'+(reference?'<div data-run="'+esc(reference.id)+'">'+action('copy','复制并调整')+'</div>':action('workbench','去推理仿真')):'')+'</section>';
    }).join('');
    return '<div class="cmp-setup">'+sections+'</div><button type="button" class="cmp-add cmp-setup-add" data-setup-action="add" '+(setupRows.length>=10?'disabled':'')+'>＋ 添加对比任务</button>'+
      '<div class="cmp-setup-footer"><button type="button" class="primary" data-setup-action="run" '+(!setupValid()?'disabled':'')+'>对比</button>'+
      (compareItems.length>=2?'<button type="button" data-setup-action="cancel">取消修改</button>':'')+'</div>';
  }

  let comparisonView='parameters';
  function phaseMetric(entry,phase,key){
    const cfg=entry.task.snapshot.simulations?.[entry.task.snapshot.scenario];
    const mode=cfg?.mode;
    if(entry.task.snapshot.scenario==='video')return {reason:'视频生成任务不使用 Prefill / Decode 指标。'};
    if((mode==='prefill'&&phase==='decode')||(mode==='decode'&&phase==='prefill'))
      return {reason:'该任务仅仿真 '+(mode==='prefill'?'Prefill':'Decode')+' 阶段。'};
    const explicit=entry.row.phaseMetrics?.[phase]?.[key];
    if(Number.isFinite(explicit))return {value:explicit};
    if((mode==='pd'||mode===phase)&&key===(phase==='prefill'?'ttft':'tpot')){
      const n=entry.row.values[key];
      if(Number.isFinite(n))return {value:n};
    }
    return {reason:mode==='pd'?'当前仿真结果未输出该阶段指标。':'该历史结果未记录此阶段指标。'};
  }
  function caseCode(entry){
    const source=entry.task.id+'/'+entry.row.id;
    let hash=2166136261;
    for(let i=0;i<source.length;i++)hash=Math.imul(hash^source.charCodeAt(i),16777619);
    return 'case-'+(hash>>>0).toString(16).padStart(8,'0');
  }
  function seriesColor(index){
    return ['#317af7','#8056c9','#239879','#dc8c35','#c45689','#397f96','#6c872f','#a26e52','#6674bb','#9c558f'][index%10];
  }
  function verticalChart(entries,title,unit,higher,read,targetKey){
    const data=entries.map(e=>({entry:e,...read(e)}));
    const values=data.map(d=>d.value).filter(Number.isFinite);
    if(differencesOnly&&values.length===entries.length&&new Set(values).size===1)return '';
    const targets=entries.map(e=>e.task.targets?.[targetKey]).filter(Number.isFinite);
    const max=Math.max(1,...values,...targets)*1.14;
    const best=higher?Math.max(...values):Math.min(...values);
    const base=data.find(d=>d.entry.task.id===baselineTaskId)?.value;
    return '<section class="cmp-phase-chart"><h3>'+esc(title)+'（'+esc(unit)+'）</h3><div class="cmp-chart-scroll"><div class="cmp-thin-columns" style="--series-count:'+entries.length+'">'+
      data.map(({entry:e,value:n,reason},i)=>{
        const isBase=e.task.id===baselineTaskId,target=e.task.targets?.[targetKey];
        const delta=Number.isFinite(n)&&Number.isFinite(base)&&base!==0&&!isBase?'较基线 '+(n>=base?'+':'')+fmt((n-base)/Math.abs(base)*100,1)+'%':'';
        const tooltip=e.task.name+' · '+date(e.task.started)+' · '+e.row.id+' · '+e.row.label;
        return '<div class="cmp-thin-column" style="--case-color:'+seriesColor(compareItems.findIndex(item=>item.taskId===e.task.id))+'"><div class="cmp-column-value">'+(Number.isFinite(n)?fmt(n,2):'—')+
          (entries.every(e=>e.task.model===entries[0].task.model)&&values.length===entries.length&&new Set(values).size>1&&n===best?'<span class="cmp-crown" role="img" aria-label="最优" title="'+(values.filter(v=>v===n).length>1?'并列最优':'最优')+'"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M3 6l5 5 4-8 4 8 5-5-2 13H5z"/></svg></span>':'')+'</div><div class="cmp-column-plot">'+
          (Number.isFinite(n)?'<i style="height:'+Math.max(0,100*n/max)+'%"></i>':'<span class="cmp-column-empty" title="'+esc(reason||'未记录')+'">无数据</span>')+
          (Number.isFinite(target)?'<b class="cmp-thin-target" style="bottom:'+100*target/max+'%" title="'+esc(metrics[targetKey][0]+' '+targetLabel(targetKey,target))+'"></b>':'')+
          '</div><span class="cmp-case-label" data-tooltip="'+esc(tooltip)+'" tabindex="0">'+caseCode(e)+'</span>'+
          '<div class="cmp-column-caption">'+(isBase?'<span class="cmp-baseline">基线</span>':delta?'<span class="'+(n===base?'':(higher?n>base:n<base)?'cmp-improved':'cmp-regressed')+'">'+(n>base?'↑ ':n<base?'↓ ':'持平 ')+esc(delta)+'</span>':'')+'</div>'+
          (Number.isFinite(target)?'<small>目标 '+targetLabel(targetKey,target)+'</small>':'')+'</div>';
      }).join('')+'</div></div></section>';
  }
  function comparisonCharts(entries){
    if(entries[0].task.snapshot.scenario==='video'){
      return '<div class="cmp-chart-grid">'+['duration','memory'].map(k=>verticalChart(entries,metrics[k][0],metrics[k][1],false,e=>({value:e.row.values[k]}),k)).join('')+'</div>';
    }
    const definitions=[
      ['throughput','输入吞吐','输出吞吐','token/s',true],
      ['perDeviceThroughput','单卡输入吞吐','单卡输出吞吐','token/s/卡',true],
      ['latency','TTFT','TPOT','',false],
      ['qps','QPS','QPS','req/s',true]
    ];
    return '<div class="cmp-chart-grid">'+definitions.flatMap(([key,pLabel,dLabel,unit,higher])=>
      ['prefill','decode'].map((phase,index)=>{
        const metric=key==='latency'?(index?'tpot':'ttft'):key;
        return verticalChart(entries,(index?'D · ':'P · ')+(index?dLabel:pLabel),unit||(index?'ms/token':'ms'),higher,e=>phaseMetric(e,phase,metric),key==='latency'?metric:null);
      })).join('')+'</div>';
  }

  function renderComparison(available){
    const host=$('task-handoff'),entries=compareEntries();
    compareItems=entries.map(e=>({taskId:e.task.id,candidateId:e.row.id}));
    if(setupRows!==null || entries.length<2){
      if(setupRows===null)setupRows=entries.map(e=>({taskId:e.task.id,candidateId:e.row.id,confirmed:true}));
      host.innerHTML=renderSetup(available);
      return;
    }
    if(!entries.some(e=>e.task.id===baselineTaskId))baselineTaskId=entries[0]?.task.id;
    const keys=Object.keys(metrics).filter(k=>entries.some(e=>Number.isFinite(e.row.values[k])));
    entries.forEach((e,i)=>{e.tag='任务 '+(i+1)});
    const baseline=entries.find(e=>e.task.id===baselineTaskId);
    const ordered=baseline?[baseline,...entries.filter(e=>e!==baseline)]:[];
    const conclusion=entries.length>=2?compareConclusion(ordered,keys):['已选择 '+entries[0].task.name,'再选择一条同场景任务，即可查看对比结果。'];
    const parameters=parameterRows(entries).filter(([, ,read])=>!differencesOnly||new Set(entries.map(e=>JSON.stringify(read(e)))).size>1);
    const rowHtml=(key,label,read)=>'<div class="cmp-field" tabindex="0" data-field="'+esc(key)+'"><span>'+(/ (并列最优|最优)$/.test(label)?esc(label.replace(/ (并列最优|最优)$/,''))+' <em class="cmp-best-label">'+(label.endsWith('并列最优')?'并列最优':'最优')+'</em>':esc(label))+'</span><strong>'+esc(read??'—')+'</strong></div>';
    const comparableConfig=t=>JSON.stringify([t.hardware,(t.parameters||[]).filter(([key])=>!['ttft-limit','tpot-limit'].includes(key))]);
    const conditional=entries.length>=2&&entries.every(e=>comparableConfig(e.task)===comparableConfig(entries[0].task))&&entries.every(e=>e.task.model===entries[0].task.model&&e.task.workload===entries[0].task.workload&&e.task.primary===entries[0].task.primary)&&entries.some(e=>keys.some(k=>e.task.targets[k]!==entries[0].task.targets[k]));
    const sameBasis=entries.every(e=>e.task.model===entries[0].task.model&&e.task.workload===entries[0].task.workload&&e.task.primary===entries[0].task.primary&&keys.every(k=>e.task.targets[k]===entries[0].task.targets[k]));
    const normal=sameBasis&&entries.every(e=>Number.isFinite(e.row.values[e.task.primary]));
    let summaryHtml;
    if(normal){
      const key=entries[0].task.primary;
      const passed=entries.filter(e=>Object.entries(e.task.targets).every(([k,n])=>!Number.isFinite(n)||(Number.isFinite(e.row.values[k])&&(k==='qps'?e.row.values[k]>=n:e.row.values[k]<=n))));
      const optimum=bestValue(passed,key);
      const leaders=passed.filter(e=>e.row.values[key]===optimum);
      const names=list=>list.map(e=>'「'+e.task.name+'」').join('、');
      const winner=leaders[0];
      const lowerResources=winner?entries.filter(e=>Number.isFinite(e.row.devices)&&e.row.devices<winner.row.devices):[];
      const memoryBest=bestValue(passed,'memory');
      const memoryLeaders=passed.filter(e=>Number.isFinite(e.row.values.memory)&&e.row.values.memory===memoryBest);
      const allSameMemory=passed.length>0&&passed.every(e=>e.row.values.memory===memoryBest);
      const headline=winner?names(leaders)+'满足验收目标，'+metrics[key][0]+(leaders.length>1?'并列':'')+(key==='qps'?'最高':'最低')+'（'+value(key,optimum)+'）。':'当前没有方案满足全部验收目标，暂不推荐部署。';
      const trade=(lowerResources.length?names(lowerResources)+'使用更少的设备单元。':'')+(!allSameMemory&&memoryLeaders.length?names(memoryLeaders)+'的单元内存占用最低，可作为显存受限时的候选。':'');
      const advice=winner?'优先'+(key==='qps'?'吞吐':'降低'+metrics[key][0])+'时选择'+names(leaders)+'。'+trade:'先检查未达标指标，调整配置后再比较。';
      summaryHtml=comparisonSummary(winner?'normal':'warning',headline,'比较依据',entries.length+' 项任务的模型、负载和验收目标一致，'+passed.length+' 项满足全部目标。','选择建议',advice);
    }else if(conditional){
      const baseQps=baseline?.row.values.qps;
      const findings=entries.filter(e=>e!==baseline).map(e=>{
        const n=e.row.values.qps;
        if(!Number.isFinite(n)||!Number.isFinite(baseQps)||baseQps<=0)return '「'+e.task.name+'」吞吐数据不足';
        const percent=(n/baseQps-1)*100;
        return '「'+e.task.name+'」'+(Math.abs(percent)<0.05?'吞吐持平':'吞吐'+(percent>0?'高 ':'低 ')+fmt(Math.abs(percent),1)+'%');
      });
      const finding='以「'+baseline.task.name+'」为基线，'+findings.join('，')+'。当前仅能描述吞吐差异，统一 SLO 后才能判断方案优劣。';
      summaryHtml=comparisonSummary('warning','SLO 不一致，'+finding,'适用限制','各任务按自身目标判断是否达标，达标结果不能直接横向比较。','下一步','统一 SLO 后复测，再判断方案优劣。');
    }else{
      const differences=[];
      if(entries.some(e=>e.task.model!==entries[0].task.model))differences.push('模型');
      if(entries.some(e=>e.task.workload!==entries[0].task.workload))differences.push('负载');
      if(entries.some(e=>e.task.primary!==entries[0].task.primary))differences.push('主要指标');
      if(entries.some(e=>keys.some(k=>e.task.targets[k]!==entries[0].task.targets[k])))differences.push('验收目标');
      const missing=entries.some(e=>!Number.isFinite(e.row.values[e.task.primary]));
      const headline=missing?'结果数据不完整，暂不判断方案优劣。':differences.join('、')+'不一致，本次仅作探索性比较，暂不判断方案优劣。';
      summaryHtml=comparisonSummary('warning',headline,'适用限制',missing?'部分任务缺少主要指标结果，当前结论依据不足。':'不同条件会影响指标表现，当前差距不能直接归因于部署方案。','下一步',missing?'补齐任务结果后重新比较。':'统一模型、负载和验收目标后复测，再选择部署方案。');
    }
    host.innerHTML=summaryHtml+
      '<div class="cmp-view-toolbar"><div class="cmp-views" role="group" aria-label="对比视图">'+
      [['parameters','参数对比'],['charts','图表对比']].map(([view,label])=>
        '<button type="button" data-compare-view="'+view+'" aria-pressed="'+(comparisonView===view)+'">'+label+'</button>').join('')+'</div>'+
      '<div class="cmp-toolbar-actions"><label class="cmp-diff"><input type="checkbox" role="switch" id="cmp-difference" '+(differencesOnly?'checked':'')+'><span class="cmp-switch" aria-hidden="true"></span><span>只看差异</span></label><button data-cmp-action="add" '+(entries.length>=10?'disabled':'')+'>添加任务</button></div>'+'</div>'+
      (comparisonView==='charts'?'<div class="cmp-task-strip">'+entries.map((e,i)=>'<div class="cmp-task-chip"><i class="cmp-legend-dot" style="background:'+seriesColor(i)+'"></i><strong title="'+esc(e.task.name)+'">'+caseCode(e)+' · '+esc(e.task.name)+(e.task.id===baselineTaskId?'<span class="cmp-baseline">基线</span>':'')+'</strong>'+
        (e.task.id===baselineTaskId?'':'<button type="button" data-cmp-action="baseline" data-index="'+i+'">设为基线</button>')+
        '<button type="button" data-cmp-action="switch" data-index="'+i+'">切换</button><button type="button" data-cmp-action="remove" data-index="'+i+'" aria-label="移除 '+esc(e.task.name)+'">×</button></div>').join('')+
      '</div>'+comparisonCharts(entries):
      '<div class="cmp-parameter-scroll" tabindex="0" aria-label="横向滚动查看任务参数"><div class="cmp-parameter-grid" style="--columns:'+Math.max(1,Math.min(entries.length,3))+';--peek:'+(entries.length>3?'64px':'0px')+'">'+
      entries.map((e,i)=>'<article class="cmp-parameter-card"><header><div class="cmp-card-title"><h3 title="'+esc(e.task.name)+'">'+esc(e.task.name)+(e.task.id===baselineTaskId?'<span class="cmp-baseline">基线</span>':'')+'</h3><div class="cmp-card-controls">'+
        (e.task.id===baselineTaskId?'':'<button data-cmp-action="baseline" data-index="'+i+'">设为基线</button>')+
        '<button data-cmp-action="switch" data-index="'+i+'">切换</button><button data-cmp-action="remove" data-index="'+i+'" aria-label="移除 '+esc(e.task.name)+'">×</button></div></div><p><span class="cmp-case-label">'+caseCode(e)+'</span> · '+esc(e.row.label)+recommendation(e.task,e.row.id)+'</p></header><h3>指标结果</h3>'+
        
        keys.filter(k=>!differencesOnly||new Set(entries.map(item=>item.row.values[k])).size>1).map(k=>{
          const n=e.row.values[k],base=baseline?.row.values[k];
          const delta=e!==baseline&&Number.isFinite(n)&&Number.isFinite(base)&&base!==0?
            ' · 较基线 '+(n>=base?'+':'')+fmt((n-base)/Math.abs(base)*100,1)+'%':'';
          const target=e.task.targets[k];
          const scale=Math.max(1,...entries.map(item=>item.row.values[k]||0),...entries.map(item=>item.task.targets[k]||0))*1.1;
          const visual=Number.isFinite(target)?'<div class="cmp-metric-track" aria-label="'+esc(metrics[k][0]+' '+targetLabel(k,target))+'"><i style="width:'+100*n/scale+'%"></i><b tabindex="0" data-tooltip="'+esc(metrics[k][0]+' '+targetLabel(k,target))+'" style="left:'+100*target/scale+'%"></b></div>':'';
          return rowHtml('metric-'+k,metrics[k][0]+(bestLabel(entries,k,n)?' '+bestLabel(entries,k,n):''),Number.isFinite(n)?value(k,n)+delta:'—').replace('<strong>',delta?'<strong class="'+(n===base?'':(k==='qps'?n>base:n<base)?'cmp-improved':'cmp-regressed')+'">'+(n>base?'↑ ':n<base?'↓ ':'持平 '):n===bestValue(entries,k)?'<strong class="cmp-winner"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M3 6l5 5 4-8 4 8 5-5-2 13H5z"/></svg> ':'<strong>').replace('</div>',visual+'</div>');
        }).join('')+'<h3>任务参数</h3>'+parameters.map(([key,label,read])=>rowHtml(key,label,read(e))).join('')+'</article>').join('')+'</div></div>');
    freezeComparison();
  }
  function freezeComparison(){
    const host=$('task-handoff');
    const freeze=document.createElement('div');freeze.className='cmp-frozen-region';host.prepend(freeze);
    const title=document.createElement('h2');title.className='cmp-frozen-title';title.textContent='';freeze.append(title);
    for(const selector of ['.cmp-summary','.cmp-view-toolbar','.cmp-task-strip']){const el=host.querySelector(selector);if(el)freeze.append(el);}
    const grid=host.querySelector('.cmp-parameter-grid');
    if(grid){
      const scroller=document.createElement('div');scroller.className='cmp-header-scroll';
      const heads=document.createElement('div');heads.className='cmp-parameter-grid cmp-frozen-headers';heads.style.cssText=grid.style.cssText;
      for(const card of grid.children){const holder=document.createElement('div');holder.className='cmp-parameter-card';holder.append(card.querySelector('header').cloneNode(true));heads.append(holder);}
      scroller.append(heads);freeze.append(scroller);
      const body=grid.parentElement;scroller.addEventListener('scroll',()=>{if(body.scrollLeft!==scroller.scrollLeft)body.scrollLeft=scroller.scrollLeft});body.addEventListener('scroll',()=>{if(scroller.scrollLeft!==body.scrollLeft)scroller.scrollLeft=body.scrollLeft});
      requestAnimationFrame(syncFrozenRegions);
    }
  }
  function syncFrozenRegions(){
    const nav=document.querySelector('.flow-header');
    const frozen=document.querySelector('.cmp-frozen-region');
    const original=document.querySelector('.cmp-parameter-scroll .cmp-parameter-card header');
    if(frozen&&original){const pinned=state.step===7&&original.getBoundingClientRect().top<=frozen.getBoundingClientRect().bottom;frozen.classList.toggle('has-pinned-tasks',pinned);}

    document.documentElement.style.setProperty('--assessment-nav-height',nav.getBoundingClientRect().height+'px');
    let overlay=document.querySelector('.task-frozen-date');
    if(!overlay){overlay=document.createElement('div');overlay.className='task-frozen-date';overlay.hidden=true;overlay.setAttribute('aria-hidden','true');document.body.append(overlay);}
    const table=$('task-list').querySelector('table');
    if(!table||state.step!==6){overlay.hidden=true;return;}
    const top=nav.getBoundingClientRect().bottom+(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--content-top-inset'))||0);
    const tools=document.querySelector('#view-6 .task-tools');const toolHeight=tools?.getBoundingClientRect().height||0;document.documentElement.style.setProperty('--task-filter-height',toolHeight+'px');const height=table.tHead.getBoundingClientRect().height+toolHeight;
    const rect=table.getBoundingClientRect(),edge=top+height;
    const groups=[...table.querySelectorAll('.task-date-group')];
    const active=groups.filter(row=>row.getBoundingClientRect().top<=edge).at(-1);
    overlay.hidden=!active||rect.bottom<=edge+32;
    if(!overlay.hidden){overlay.textContent=active.textContent;overlay.style.cssText='top:'+edge+'px;left:'+rect.left+'px;width:'+rect.width+'px';}

  }
  let frozenFrame;
  window.addEventListener('scroll',()=>{if(!frozenFrame)frozenFrame=requestAnimationFrame(()=>{frozenFrame=null;syncFrozenRegions()})},{passive:true});
  window.addEventListener('resize',syncFrozenRegions);
  new ResizeObserver(syncFrozenRegions).observe(document.querySelector('.flow-header'));
  function showSwitchTask(index){
    const entries=compareEntries(),current=entries[index];if(!current)return;
    const options=[...records.values()].filter(t=>t.status==='completed'&&t.results.length&&t.snapshot.scenario===current.task.snapshot.scenario&&!entries.some((e,i)=>i!==index&&e.task.id===t.id));
    const modal=document.createElement('dialog');modal.className='dialog cmp-add-dialog cmp-switch-dialog';
    modal.innerHTML='<div class="dialog-head"><h2>切换任务</h2><button class="dialog-close-icon" aria-label="关闭切换任务弹窗" data-close-switch>×</button></div><div class="dialog-body"><div data-switch-info></div><label>选择任务<select data-switch-task>'+options.map(t=>'<option value="'+esc(t.id)+'" '+(t.id===current.task.id?'selected':'')+'>'+esc(t.name)+'</option>').join('')+'</select></label><label>选择并行方案<select data-switch-case></select></label></div><footer><button class="primary" data-confirm>确定</button><button data-cancel>取消</button></footer>';
    const select=modal.querySelector('[data-switch-task]'),cases=modal.querySelector('[data-switch-case]');
    function update(){const task=records.get(select.value);modal.querySelector('[data-switch-info]').innerHTML=taskFacts(task);cases.innerHTML=candidateOptions(task,task.id===current.task.id?current.row.id:defaultCandidate(task).id);}
    select.onchange=update;update();document.body.append(modal);modal.addEventListener('close',()=>modal.remove());modal.querySelector('[data-cancel]').onclick=modal.querySelector('[data-close-switch]').onclick=()=>modal.close();
    modal.querySelector('[data-confirm]').onclick=()=>{const task=records.get(select.value);if(!task?.results.some(r=>r.id===cases.value))return;compareItems[index]={taskId:task.id,candidateId:cases.value};if(baselineTaskId===current.task.id)baselineTaskId=task.id;modal.close();render();};modal.showModal();
  }
  function addTaskCard(t){
    const cfg=t.snapshot.simulations?.[t.snapshot.scenario]||{};
    const live=state;let cards;
    try {state=t.snapshot;const counts=activeSlots().map(physicalCards);cards=counts.every(Number.isFinite)?counts.reduce((a,b)=>a+b,0)+' 张卡':'卡数待确认';} finally {state=live;}
    const quant=!cfg.linear||cfg.linear==='DISABLED'?'关闭':cfg.linear;
    const workload=t.snapshot.scenario==='video'?[cfg.width+' × '+cfg.height,cfg.frames+' 帧',cfg.batchSize+' 段'].join(' · '):t.workload;
    return '<label class="cmp-wide-task cmp-choice-card"><input type="checkbox" value="'+esc(t.id)+'"><span class="cmp-choice-content">'+
      '<span class="cmp-choice-heading"><strong>'+esc(t.name)+'</strong><span class="cmp-choice-status">'+esc(statusNames[t.status])+'</span></span>'+
      '<span class="cmp-choice-specs"><span><span class="cmp-choice-caption">模型</span><b>'+esc(t.model)+'</b></span><span><span class="cmp-choice-caption">硬件环境</span><b>'+esc(t.hardware.join('、'))+'</b></span></span>'+
      '<span class="cmp-choice-config"><span><span class="cmp-choice-caption">'+(t.snapshot.scenario==='video'?'生成规模':'请求负载')+'</span>'+esc(workload)+'</span><span><span class="cmp-choice-caption">卡数</span>'+esc(cards)+'</span><span><span class="cmp-choice-caption">线性量化</span>'+esc(quant)+'</span></span>'+
      '<span class="cmp-choice-meta"><span>任务 ID '+esc(t.id)+'</span><span>'+day(t.started)+' '+time(t.started)+'</span></span></span></label>';
  }
  function showAddTasks(){
    const entries=compareEntries(),scene=entries[0]?.task.snapshot.scenario;
    const choices=[...records.values()].filter(t=>t.status==='completed'&&t.results.length&&(!scene||t.snapshot.scenario===scene)&&!entries.some(e=>e.task.id===t.id));
    const modal=document.createElement('dialog');modal.className='dialog cmp-add-dialog';
    modal.innerHTML='<div class="dialog-head"><h2>添加任务</h2><button type="button" class="dialog-close-icon" data-close-add aria-label="关闭添加任务弹窗"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div><div class="dialog-body">'+(choices.length?choices.map(addTaskCard).join(''):'<p>没有可添加的同场景任务</p>')+'</div><footer><span role="status"></span><button class="primary" data-confirm>确定</button><button data-cancel>取消</button></footer>';
    document.body.append(modal);modal.addEventListener('close',()=>modal.remove());
    modal.querySelector('[data-cancel]').onclick=modal.querySelector('[data-close-add]').onclick=()=>modal.close();
    modal.querySelector('[data-confirm]').onclick=()=>{
      const ids=[...modal.querySelectorAll('input:checked')].map(n=>n.value);
      if(ids.length+entries.length>10){modal.querySelector('[role=status]').textContent='最多对比 10 个任务';return;}
      compareItems.push(...ids.map(id=>({taskId:id,candidateId:defaultCandidate(records.get(id)).id})));setupRows=null;modal.close();render();
    };modal.showModal();
  }
  $('task-handoff').addEventListener('click',event=>{
    const viewButton=event.target.closest('[data-compare-view]');
    if(viewButton){
      const scrollTop=window.scrollY;
      comparisonView=viewButton.dataset.compareView;
      render();
      $('task-handoff').querySelector('[data-compare-view="'+comparisonView+'"]').focus({preventScroll:true});
      window.scrollTo({top:scrollTop,behavior:'instant'});
      return;
    }
    const setupButton=event.target.closest('[data-setup-action]');
    if(setupButton){
      const index=Number(setupButton.dataset.index);
      switch(setupButton.dataset.setupAction){
        case 'add': if(setupRows.length<10)setupRows.push({});break;
        case 'edit': setupRows[index].confirmed=false;break;
        case 'remove': setupRows.splice(index,1);break;
        case 'confirm':{
          const row=setupRows[index],task=records.get(row.taskId);
          if(!task?.results.some(r=>r.id===row.candidateId))return;
          row.confirmed=true;
          if(setupRows.length===1)setupRows.push({});
          break;
        }
        case 'run':
          if(!setupValid())return;
          compareItems=setupRows.map(({taskId,candidateId})=>({taskId,candidateId}));
          setupRows=null;
          break;
        case 'cancel':setupRows=null;break;
      }
      render();
      return;
    }
    const button=event.target.closest('[data-cmp-action]');if(!button)return;
    const index=Number(button.dataset.index),entries=compareEntries();
    switch(button.dataset.cmpAction){
      case 'add':
        if(entries.length>=10)return;
        showAddTasks();return;
      case 'switch':
        showSwitchTask(index);return;
      case 'remove':compareItems.splice(index,1);break;
      case 'baseline':baselineTaskId=entries[index].task.id;break;
    }
    render();
  });
  $('task-handoff').addEventListener('change',event=>{
    const field=event.target;
    if(field.id==='cmp-difference'){differencesOnly=field.checked;render();return;}
    if(field.hasAttribute('data-setup-task')){
      const index=Number(field.dataset.setupTask),task=records.get(field.value);
      const first=setupRows.find((row,i)=>i!==index && row.taskId);
      if(task && (setupRows.some((row,i)=>i!==index && row.taskId===task.id) ||
        (first && task.snapshot.scenario!==records.get(first.taskId)?.snapshot.scenario)))return;
      setupRows[index]=task?{taskId:task.id,candidateId:defaultCandidate(task).id}:{};
    }else if(field.hasAttribute('data-setup-candidate')){
      setupRows[Number(field.dataset.setupCandidate)].candidateId=field.value;
    }else return;
    render();
  });
  for(const name of ['pointerover','focusin','pointerout','focusout']){
    $('task-handoff').addEventListener(name,event=>{
      const field=event.target.closest('[data-field]');if(!field)return;
      const active=name==='pointerover'||name==='focusin';
      for(const row of $('task-handoff').querySelectorAll('[data-field]'))row.classList.toggle('is-hovered',active&&row.dataset.field===field.dataset.field);
    });
  }
  function metricTable(row) {
    return '<table class="task-table"><thead><tr><th>指标</th><th>结果</th><th>有效上限 / 下限</th><th>判定</th></tr></thead><tbody>'+Object.entries(row.values).map(([key,n])=>{
      const limit=row.limits?.[key];
      return '<tr><th>'+metrics[key][0]+'</th><td>'+value(key,n)+'</td><td>'+(limit==null?'—':(key==='qps'?'≥ ':'≤ ')+value(key,limit))+'</td><td>'+(limit==null?'—':row.failed?.[key]?'未达标':'达标')+'</td></tr>';
    }).join('')+'</tbody></table>'+(row.phases||[]).map(([label,n])=>'<p>'+esc(label)+' · '+value('duration',n)+'</p>').join('');
  }
  function showDetail(task) { showResult(task); }
  function compare() {
    setupRows=null;baselineTaskId=null;
    compareItems=[...selected].slice(0,10).map(id=>records.get(id)).filter(t=>t?.results.length)
      .map(t=>({taskId:t.id,candidateId:defaultCandidate(t).id}));
    if (compareItems.length>=2) openTab(7);
  }

  let returnScroll=0;
  const resultMetrics={
    qps:['请求吞吐量 QPS','请求/秒 · 越高越好'],
    ttft:['平均首字等待时间 TTFT','毫秒 · 越低越好'],
    tpot:['平均每个后续词元耗时 TPOT','毫秒/词元 · 越低越好'],
    memory:['单元显存峰值','GiB · 受设备容量限制'],
    duration:['单视频生成耗时','秒 · 越低越好']
  };
  function resultCell(row,key) {
    if (row.values[key]==null) return '—';
    const n=row.values[key],limit=row.limits[key];
    const gap=row.failed?.[key] && limit!=null
      ? '<small class="result-miss">'+(key==='qps'?'低于下限 ':'超出上限 ')+value(key,Math.abs(n-limit))+'</small>' : '';
    return fmt(n,key==='qps'?2:1)+gap;
  }
  let historicalReport=null;
  function restoreLiveReport(){
    if(!historicalReport)return;
    const saved=historicalReport;historicalReport=null;state=saved.state;
    const back=$('view-2').querySelector('.report-back');back.textContent='← 返回配置';
    if(state.comparedRevision===state.revision)renderCandidates();
  }
  function showHistoricalReport(task){
    const live=historicalReport?.state||state;
    returnScroll=window.scrollY;
    cancelSearch();
    state=clone(task.snapshot);state.step=2;state.comparedRevision=state.revision;state.historyReportTaskId=task.id;
    historicalReport={state:live,rows:null,task};
    const structural=rows();
    const results=task.results.map((record,i)=>{
      const tp=Number(record.label?.match(/TP[= ]?(\d+)/)?.[1]||1);
      const pp=Number(record.label?.match(/PP[= ]?(\d+)/)?.[1]||1);
      const shape=record.report||structural.find(r=>r.id===record.id)||structural.find(r=>r.tp===tp&&r.pp===pp)||structural[i]||structural[0];
      const row={...clone(shape),id:record.id,values:clone(record.values),baseline:clone(record.values),limits:clone(record.limits||task.targets),phaseMetrics:record.phaseMetrics&&clone(record.phaseMetrics),source:record.source,point:null};
      row.failed=Object.fromEntries(Object.entries(row.limits).map(([k,n])=>[k,Number.isFinite(n)&&Number.isFinite(row.values[k])&&(k==='qps'?row.values[k]<n:row.values[k]>n)]));
      row.reasons=Object.keys(row.failed).filter(k=>row.failed[k]).map(k=>metrics[k][0]+' 未达目标');
      row.feasible=!row.reasons.length;
      row.margins=Object.fromEntries(Object.entries(row.limits).filter(([,n])=>Number.isFinite(n)&&n!==0).map(([k,n])=>[k,(k==='qps'?row.values[k]-n:n-row.values[k])/n]));
      if(record.values.duration!==undefined)row.video={...(row.video||{}),duration:record.values.duration,memory:record.values.memory,phases:record.phases||row.video?.phases||[]};
      return row;
    });
    historicalReport={state:live,rows:results,task};
    state.selected=defaultCandidate(task).id;sortKey=null;sortDirection=null;sim.resetReportView();
    $('search-loading').hidden=true;$('search-results').hidden=false;
    $('view-2').querySelector('.report-back').textContent='← 返回任务管理';
    renderCandidates();window.scrollTo(0,0);
  }
  document.addEventListener('click',event=>{
    if(!historicalReport)return;
    if(event.target.closest('#view-2 .report-back')){
      event.preventDefault();event.stopImmediatePropagation();const task=historicalReport.task,top=returnScroll;
      restoreLiveReport();openTab(6);window.scrollTo(0,top);
      document.querySelector('[data-run="'+task.id+'"] .task-name-link')?.focus({preventScroll:true});
    }else if(event.target.closest('[data-flow-step]'))restoreLiveReport();
  },true);
  function historyMetric(task,row,key){
    const n=row.values[key],limit=row.limits?.[key]??task.targets[key],hasLimit=Number.isFinite(limit),valid=Number.isFinite(n);
    const failed=valid&&hasLimit&&(key==='qps'?n<limit:n>limit),scale=Math.max(1,n||0,limit||0)*1.12;
    return '<article class="demo-conclusion-metric '+(!hasLimit?'no-target':failed?'misses-target':'meets-target')+'"><div class="demo-conclusion-metric-head"><h3>'+esc(metrics[key][0])+'</h3></div><div class="demo-conclusion-metric-value"><span><strong>'+(valid?fmt(n,key==='qps'?2:1):'—')+'</strong> '+esc(metrics[key][1])+'</span><span class="demo-conclusion-target">'+(hasLimit?esc(targetLabel(key,limit)):'未设目标')+'</span></div>'+(valid&&hasLimit?'<div class="demo-conclusion-track" aria-hidden="true" style="--actual:'+n/scale*100+'%;--limit:'+limit/scale*100+'%"><i></i><b></b></div>':'')+'</article>';
  }
  function historyBanner(task,row){
    const keys=row?Object.keys(row.values).filter(k=>metrics[k]):[];
    const passed=row&&Object.entries(row.limits||task.targets).every(([k,n])=>!Number.isFinite(n)||(Number.isFinite(row.values[k])&&(k==='qps'?row.values[k]>=n:row.values[k]<=n)));
    const status=row?(passed?'当前方案满足验收目标':'当前方案未满足全部验收目标'):'尚无可查看的仿真结果';
    return '<div class="demo-comparison-banner'+((row&&!passed)||(!row&&['failed','interrupted'].includes(task.status))?' no-pass':'')+'"><div class="demo-conclusion-copy"><h2 id="result-title" tabindex="-1">'+esc(task.name)+'</h2><p class="demo-conclusion-note"><span class="task-status '+task.status+'">'+statusNames[task.status]+'</span> '+esc(status)+'</p><dl class="demo-conclusion-config">'+[['模型',task.model],['硬件环境',row?row.label:task.hardware.join('、')],['提交时间',date(task.started)]].map(([label,n])=>'<div><dt>'+label+'</dt><dd>'+esc(n)+'</dd></div>').join('')+'</dl><div class="demo-conclusion-actions">'+action('command',task.loopDemo?'复制配置':'复制命令')+'</div></div><div class="demo-conclusion-metrics'+(keys.length<=2?' phase':'')+'">'+(row?keys.map(k=>historyMetric(task,row,k)).join(''):'<div class="history-report-empty"><strong>'+esc(statusNames[task.status])+'</strong><p>'+esc(task.error||summary(task))+'</p></div>')+'</div></div>';
  }
  function showResult(task) {
    let compactReport=false;
    if(task.results.length){
      const previousScroll=window.scrollY;
      try{showHistoricalReport(task);return;}
      catch(error){
        console.warn('历史结果无法使用完整报告版式',error);
        restoreLiveReport();
        window.scrollTo(0,previousScroll);
        compactReport=true;
      }
    }
    returnScroll=window.scrollY;
    const best=task.results.length?defaultCandidate(task):null,keys=best?Object.keys(best.values).filter(k=>metrics[k]):[];
    const host=$('view-8');host.dataset.run=task.id;host.classList.add('history-report');
    const fields=[['任务 ID',task.id],['仿真场景',task.labels[0]],['请求负载',task.workload],['硬件环境',task.hardware.join('、')],['验收目标',Object.entries(task.targets).map(([key,n])=>targetLabel(key,n)+' '+metrics[key][0]).join('、')||'未设置']];
    host.innerHTML='<div class="history-report-back">'+action('back-list','← 返回任务管理','text-action report-back')+'</div><section class="history-report-summary" aria-label="任务评估结论">'+historyBanner(task,best)+'</section>'+
      (compactReport?'<p class="subtle">这条历史记录保留了候选指标和提交配置，可在下方查看。</p>':'')+
      (best?'<section class="history-report-candidates"><h2 class="scatter-title">候选明细</h2><div class="table-wrap"><table class="candidates"><thead><tr><th>候选与部署</th>'+keys.map(k=>'<th>'+metrics[k][0]+'<small>'+metrics[k][1]+'</small></th>').join('')+'</tr></thead><tbody>'+task.results.map((r,i)=>'<tr><th scope="row"><label><input type="radio" name="history-candidate" value="'+i+'" '+(r===best?'checked':'')+'> '+caseCode({task,row:r})+'</label><small>'+esc(r.id+' · '+r.label)+'</small></th>'+keys.map(k=>'<td>'+resultCell(r,k)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div><section class="flow-panel" id="result-candidate"></section></section>':'')+
      '<section class="flow-panel history-report-config"><h2>提交时的配置</h2><dl class="history-report-fields">'+fields.map(([label,n])=>'<div><dt>'+label+'</dt><dd>'+esc(n)+'</dd></div>').join('')+'</dl><details><summary>完整运行参数</summary><pre>'+esc(task.parameters.map(([k,n])=>'--'+k+(n===true?'':' '+n)).join('\n'))+'</pre></details></section>';
    if(best)renderCandidateDetail(best);openTab(8);$('result-title').focus({preventScroll:true});
  }
  function renderCandidateDetail(row) {
    const task=records.get($('view-8').dataset.run);if(!row||!task)return;
    $('view-8').querySelector('.history-report-summary').innerHTML=historyBanner(task,row);
    $('result-candidate').innerHTML='<div class="flow-panel-head"><h2>当前候选指标</h2><span class="task-meta">'+caseCode({task,row})+' · '+esc(row.id)+'</span></div>'+metricTable(row);
  }
  $('view-8').addEventListener('change',event=>{
    if(event.target.name==='history-candidate')renderCandidateDetail(records.get($('view-8').dataset.run).results[Number(event.target.value)]);
  });
  function refresh() {
    if (state.step===6||state.step===7) render();
    if (dialog.open && detailId && records.has(detailId)) showDetail(records.get(detailId),$('task-results')?.open);
  }
  function openTab(step) { state.step=step; renderSteps(); render(); window.scrollTo(0,0); }
  function loadConfig(task) {
    cancelSearch();
    const previous=state.copyOrigin?.previous || clone(state);
    state=clone(task.snapshot);
    state.copyOrigin={id:task.id,name:task.name,started:task.started,previous};
    state.step=1;
    state.comparedRevision=0;
    go(1);
  }
  $('restore-before-copy').addEventListener('click',()=>{
    if (!state.copyOrigin) return;
    cancelSearch();
    state=state.copyOrigin.previous;
    go(1);
    $('simulation-title').focus({preventScroll:true});
  });
  function commandText(task) {
    const live = state;
    try {
      state = clone(task.snapshot);
      const module = sim.isText() ? 'text_generate' : sim.isVideo() ? 'video_generate' : 'throughput_optimizer';
      const quote = value => {
        const text = String(value);
        return /^[a-z0-9_./:@+-]+$/i.test(text) ? text : "'" + text.replaceAll("'", "'\"'\"'") + "'";
      };
      return activeSlots().map(slot => {
        const args = ['python', '-m', 'cli.inference.' + module];
        const params = task.parameters || sim.parameterLabels();
        args.push(quote(new Map(params).get('model-id')));
        for (const [key, val] of [...params, ...sim.deviceParams(slot)]) {
          if (key === 'model-id' || val == null || val === false || val === '') continue;
          args.push('--' + key);
          if (val === true) continue;
          const values = ['tp-sizes', 'pp-sizes'].includes(key) ? String(val).split(/\s+/) : [val];
          args.push(...values.map(quote));
        }
        return args.join(' ');
      }).join('\n');
    } finally { state = live; }
  }
  async function copyCommand(task) {
    const text = task.loopDemo ? JSON.stringify({model_id:'demo/Loop-Transformer',
      shared_layers:8, loop_iterations:task.snapshot.simulations[task.snapshot.scenario].loopIterations,
      simulation:task.snapshot},null,2) : commandText(task);
    try {
      await navigator.clipboard.writeText(text);
      notify(task.loopDemo?'已复制仿真配置':'已复制仿真命令，每套硬件环境一条');
    } catch {
      detailId = null;
      $('task-detail-title').textContent = task.loopDemo?'复制配置':'复制命令';
      body.innerHTML = '<textarea aria-label="'+$('task-detail-title').textContent+'" readonly rows="10" style="width:100%"></textarea>';
      const field = body.querySelector('textarea');
      field.value = text;
      dialog.showModal();
      field.select();
    }
  }
  function handle(event) {
    const button=event.target.closest('[data-task-action]');
    if (!button) return;
    const task=records.get(button.closest('[data-run]')?.dataset.run||detailId);
    switch(button.dataset.taskAction) {
      case 'clear': clearFilters(); break;
      case 'workbench': go(1); break;
      case 'manage': openTab(6); break;
      case 'detail': showDetail(task); break;
      case 'results': showResult(task); break;
      case 'back-list':
        openTab(6);
        window.scrollTo({top:returnScroll,behavior:'instant'});
        Array.from($('task-list').querySelectorAll('[data-run]')).find(el=>el.dataset.run===task.id)?.querySelector('[data-task-action="results"]')?.focus({preventScroll:true});
        break;
      case 'command': copyCommand(task); break;
      case 'copy':
        if (dialog.open) dialog.close();
        loadConfig(task);
        $('simulation-title').focus({preventScroll:true});
        break;
      case 'start-pair':
        compareItems=draftPair.map(item=>({...item}));
        render();
        break;
      case 'reset-pair':
        compareItems=[];
        draftPair.fill(null);
        render();
        break;
    }
  }
  for (const element of [$('task-list'),$('task-handoff'),$('view-8'),body]) element.addEventListener('click',handle);
  $('task-list').addEventListener('change',event=>{
    if (event.target.type!=='checkbox') return;
    const key=event.target.closest('[data-run]').dataset.run;
    if (event.target.checked && !selectionHint(records.get(key),records.get(selected.values().next().value))) selected.add(key);
    else selected.delete(key);
    syncSelection();
  });
  for (const key of ['query','status','model']) $('task-'+key).addEventListener('input',render);
  $('task-close').addEventListener('click',()=>dialog.close());
  $('task-clear-selection').addEventListener('click',()=>{ selected.clear();syncSelection(); });
  $('task-compare').addEventListener('click',compare);
  return {submit,finishPending,render,listRecords(){return [...records.values()];},showTask(id){const task=records.get(id);if(!task){notify('未找到这条任务记录。');return false;}showResult(task);return true;},get reportRows(){return historicalReport?.rows||null;},get reportSnapshot(){return clone(state.step===8?records.get($('view-8').dataset.run)?.snapshot||state:state);},loadReportConfiguration(snapshot){const task=historicalReport?.task||(state.step===8?records.get($('view-8').dataset.run):null);const origin=task?{id:task.id,name:task.name,started:task.started}:null;restoreLiveReport();const previous=clone(state);window.configurationControls.loadCustom(snapshot);if(origin){state.copyOrigin={...origin,previous};renderCopyOrigin();}}};
})();

window.taskHistory=taskHistory;
