(() => {
  'use strict';

  const metrics = {
    qps: ['QPS', 'req/s'],
    ttft: ['平均 TTFT', 'ms'],
    tpot: ['平均 TPOT', 'ms/token'],
    memory: ['单元内存峰值', 'GiB']
  };
  const metricKeys = Object.keys(metrics);
  const checklistMarkup = new WeakMap();
  const empty = '<p class="subtle">填写搜索范围后，可查看参数和对比指标。</p>';
  let loadedExample = null;
  let singleOpen = false;
  let diagnosticScene = '';
  let servingScope = '';

  function taskLabels(row) {
    return [
      ...sim.summaryLabels(),
      ...workloadLabels(),
      ...(row && !sim.isVideo() ? [row.id + ' · ' + environmentName(row.slot) + ' · ' + sim.candidateLabel(row)] : [])
    ];
  }

  function workloadLabels() {
    return [
      sim.workloadLabel(),
      ...sim.activeMetrics().filter(key => sim.targetFor(key) !== null).map(key =>
        metrics[key][0] + (key === 'qps' ? ' ≥ ' : ' ≤ ') + metricValue(key, sim.targetFor(key)))
    ];
  }

  function metricValue(key, value) {
    return fmt(value, key === 'qps' ? 2 : 1) + ' ' + metrics[key][1];
  }

  function metricLimit(row, key) {
    const target = sim.targetFor(key);
    return key === 'memory' ? Math.min(row.capacity, target ?? Infinity) : target;
  }

  function aboveOrBelow(row, values, key) {
    const limit = metricLimit(row, key);
    return limit !== null && (key === 'qps' ? values[key] < limit : values[key] > limit);
  }

  function currentTuning(row = chosen()) {
    return row && state.tuningResult?.scope === row.scope ? state.tuningResult : null;
  }

  function tuningLabel(tuning) {
    return tuning.parameters.engine + ' · ' + tuning.parameters.benchmark + ' · 并发上限 ' + tuning.parameters.concurrencyLimit;
  }

  function verificationCandidate() {
    const row = chosen();
    const tuning = state.retestSource === 'tuned' ? currentTuning(row) : null;
    if (!row || !tuning) return row;
    const scope = JSON.stringify([row.scope, tuning.parameters]);
    const point = state.points[scope] || null;
    const values = point?.values || tuning.values;
    const failed = Object.fromEntries(metricKeys.map(key => [key, aboveOrBelow(row, values, key)]));
    const reasons = metricKeys.filter(key => failed[key]).map(key => metrics[key][0] + ' 未达目标');
    const margins = Object.fromEntries(metricKeys.flatMap(key => {
      const limit = metricLimit(row, key);
      return limit === null ? [] : [[key, (key === 'qps' ? values[key] - limit : limit - values[key]) / limit]];
    }));
    return {
      ...row, scope, tuning, point, values, failed, reasons, margins,
      source: point?.source === 'manual' ? '手工录入点' : point ? '测量点' : '寻优',
      feasible: reasons.length === 0
    };
  }

  function showSingle() {
    const row = chosen();
    if (!row || !canExportPlans()) return;
    const used = row.baseline.memory;
    const logContext = Math.log2(Math.max(1, sim.workload().input / 2048));
    const parts=row.memoryBreakdown;
    const available=parts&&['weights','kvCache','activation'].every(k=>Number.isFinite(parts[k]));
    const fill=Math.max(0,Math.min(100,100*used/row.capacity));
    const memory=available?window.demoCharts.memoryBar([['权重',parts.weights],['KV Cache',parts.kvCache],['激活',parts.activation]],row.capacity):
      '<section class="memory-availability"><h3>单元显存构成</h3><div class="memory-capacity-readout"><strong>'+fmt(used)+' <small>GiB</small></strong><span>/ '+fmt(row.capacity)+' GiB</span></div><div class="memory-capacity-track" role="meter" aria-label="单元显存占用" aria-valuemin="0" aria-valuemax="'+row.capacity+'" aria-valuenow="'+used+'"><i style="width:'+fill+'%"></i></div><p class="subtle">总占用 '+fmt(fill)+'% · '+(used>row.capacity?'超出容量 '+fmt(used-row.capacity):'剩余容量 '+fmt(row.capacity-used))+' GiB</p><div class="memory-part-grid">'+[['权重','weights'],['KV Cache','kvCache'],['激活','activation']].map(([label,key])=>'<div><span>'+label+'</span><strong>'+(Number.isFinite(parts?.[key])?fmt(parts[key])+' GiB':'未提供')+'</strong></div>').join('')+'</div></section>';
    const matmul = 39 - Math.min(12, Math.log2(row.tp) * 3);
    const attention = 21 + Math.min(11, logContext * 4);
    const communication = 9 + Math.log2(row.tp) * 5 + (row.pp - 1) * 2;
    const hotspots = [['MatMul', '计算', matmul], ['Attention / KV Cache', '访存', attention],
      ['AllReduce / P2P', '通信', communication], ['其余算子', '混合', 100 - matmul - attention - communication]]
      .sort((a, b) => b[2] - a[2]);
    const ratio=used/row.capacity;
    const pressure=ratio>1?'显存占用已超出容量 '+fmt(used-row.capacity)+' GiB。':ratio>=.9?'显存占用接近容量，剩余 '+fmt(row.capacity-used)+' GiB。':'当前显存占用 '+fmt(ratio*100)+'%，剩余 '+fmt(row.capacity-used)+' GiB。';
    let advice;
    if(available){
      const main=Object.entries(parts).filter(([key,value])=>['weights','kvCache','activation'].includes(key)&&Number.isFinite(value)).sort((a,b)=>b[1]-a[1])[0][0];
      advice=main==='kvCache'?'KV Cache 占用最高，可优先比较降低并发或 KV 量化后的显存与吞吐变化。':main==='weights'?'权重占用最高，可优先比较权重量化或增加模型切分后的效果。':'激活占用最高，可优先比较减小 Batch 或调整执行策略后的效果。';
    }else advice='显存分项尚未提供，暂不能判断主要占用来源。'+(ratio>=.9?'可先降低并发验证容量是否满足，再补充分项定位原因。':'可继续结合时延和吞吐选择方案，暂不必仅为显存余量增加设备。');
    const timeAdvice=hotspots[0][1]==='通信'?'耗时以通信为主，可比较减少跨设备通信或调整并行组合后的效果。':'耗时以 '+hotspots[0][0]+' 为主，可调整并行组合后比较时延与吞吐。';
    const conclusion='<section class="single-conclusion" aria-label="当前方案结论"><h3>当前方案结论</h3><p>'+esc(pressure+advice)+'</p><p>'+esc(timeAdvice)+'</p></section>';
    const panel = $('single-output');
    panel.hidden = false;
    panel.innerHTML = '<h3>' + row.id + ' · ' + esc(sim.candidateLabel(row)) + '</h3><p class="subtle">' +
      esc(modelName() + ' · ' + sim.precisionLabel() + ' · ' + sim.workloadLabel()) +
      ' · 仿真结果</p>'+conclusion+'<div class="demo-diagnosis">' + memory + '<div><h3>算子耗时占比</h3>' +
      hotspots.map(([name, bound, share]) => '<div class="demo-time-row"><span>' + name + '<small>' + bound +
      '</small></span><i style="--bar:' + share + '%"></i><b>' + share + '%</b></div>').join('') + '</div></div>';
  }

  function showServing() {
    const row = chosen();
    if (!row || !canExportPlans()) return;
    servingScope = row.scope;
    const wait = Math.round(row.baseline.ttft * .18);
    $('serving-output').hidden = false;
    $('serving-output').innerHTML =
      '<h3>交付 · 细粒度服务仿真</h3><p>沿用 ' + esc(row.id + ' · ' + sim.workload().name) +
      '，示意对同一实例布局发出多个请求时的响应。</p>' +
      '<table><thead><tr><th>指标</th><th>值</th></tr></thead><tbody>' +
      '<tr><td>接纳等待</td><td>' + fmt(wait) + ' ms</td></tr><tr><td>客户端 TTFT</td><td>' +
      fmt(row.baseline.ttft + wait) + ' ms</td></tr><tr><td>请求吞吐</td><td>' +
      metricValue('qps', row.baseline.qps) + '</td></tr></tbody></table>' +
      '<p class="subtle">下一步可用本候选进入实机寻优，也可直接复测。</p>';
  }

  function tuningTable(result) {
    const title = result.feasible ? '推荐' : '当前较优';
    const note = result.feasible
      ? '指标达到目标，可把此参数带到同负载复测。'
      : '本轮没有组合达到全部目标。可调整范围，或带当前参数去复测。';
    return '<h3>' + title + ' · ' + esc(tuningLabel(result)) + '</h3>' +
      '<p class="subtle">' + note + ' 下表为构造数据。</p><div class="flow-preview flow-table-scroll">' +
      '<table><thead><tr><th>并发上限</th><th>QPS</th><th>TTFT</th><th>TPOT</th><th>单元内存</th><th>目标</th></tr></thead><tbody>' +
      result.trials.map(trial => '<tr><td>' + trial.limit + (trial.limit === result.parameters.concurrencyLimit ? ' · 已选' : '') +
        '</td>' + metricKeys.map(key => '<td>' + metricValue(key, trial.values[key]) + '</td>').join('') +
        '<td>' + (trial.feasible ? '达标' : '未达标') + '</td></tr>').join('') + '</tbody></table></div>';
  }

  function renderTuning(row) {
    if (!row) return;
    const result = currentTuning(row);
    if (result) {
      $('tuning-engine').value = result.parameters.engine;
      $('tuning-benchmark').value = result.parameters.benchmark;
      $('tuning-min').value = result.range[0];
      $('tuning-max').value = result.range[1];
    }
    $('tuning-output').innerHTML = result ? tuningTable(result) : empty;
    $('export-tuning').disabled = $('use-tuning').disabled = !result;
    $('tuning-status').textContent = '';
  }

  function runTuning() {
    const row = chosen();
    if (!row) return;
    const min = Number($('tuning-min').value), max = Number($('tuning-max').value);
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min) {
      $('tuning-status').textContent = '请输入有效的正整数范围，结束值需大于或等于起点。';
      return;
    }
    const middle = Math.round(min + (max - min) * .5), baseline = row.baseline;
    const trials = [...new Set([min,middle,max])].map(limit => {
      const pressure = (limit - middle) / Math.max(max - min,1);
      const values = {
        qps:baseline.qps * (1.12 - Math.abs(pressure) * .15),
        ttft:baseline.ttft * (.92 + pressure * .22),
        tpot:baseline.tpot * (.95 + pressure * .12),
        memory:baseline.memory * (1.02 + pressure * .10)
      };
      const misses = metricKeys.filter(key => aboveOrBelow(row, values, key)).length;
      return {limit, values, misses, feasible:misses === 0};
    });
    const recommendation = [...trials].sort((a,b) => a.misses - b.misses || b.values.qps - a.values.qps)[0];
    const parameters = {
      engine:$('tuning-engine').value,
      benchmark:$('tuning-benchmark').value,
      concurrencyLimit:recommendation.limit
    };
    state.tuningResult = {
      source:'example', candidate:row.id, scope:row.scope, task:taskLabels(row), range:[min,max], parameters,
      baseline, values:recommendation.values, feasible:recommendation.feasible, trials
    };
    renderTuning(row);
  }

  function openRetest(source) {
    state.retestSource = source === 'tuned' && currentTuning() ? 'tuned' : 'candidate';
    loadedExample = null;
    go(5);
  }

  function loadBaseline(baseline) {
    $('baseline-run').value = baseline?.runId || '';
    for (const key of metricKeys) $('baseline-'+key).value = baseline?.values[key] ?? '';
  }

  function loadRetestExample(passes) {
    const row = verificationCandidate();
    if (!row || state.measurementSource !== 'example') return;
    const values = Object.fromEntries(metricKeys.map(key => {
      const limit = metricLimit(row, key);
      return [key, limit === null ? row.baseline[key] : limit * (key === 'qps' ? 1.12 : .86)];
    }));
    if (!passes) {
      const key = metricLimit(row, 'ttft') === null ? 'memory' : 'ttft';
      values[key] = metricLimit(row, key) * 1.25;
    }
    loadedExample = {scope:row.scope, values, runId:'EXAMPLE-' + row.id + (passes ? '-PASS' : '-RETRY')};
    $('measurement-run').value = loadedExample.runId;
    for (const key of metricKeys) $('measure-'+key).value = values[key];
    $('measurement-status').textContent = '已填入，点击「应用验证结果」查看结果。';
  }

  function readMetrics(prefix) {
    return Object.fromEntries(metricKeys.map(key => [key, Number($(prefix+'-'+key).value)]));
  }

  function applyRetest() {
    const row = verificationCandidate();
    if (!row) return;
    const source = state.measurementSource, runId = $('measurement-run').value.trim(), values = readMetrics('measure');
    const positive = value => Number.isFinite(value) && value > 0;
    const issues = [];
    if (!runId) issues.push('请填写复测运行 ID。');
    if (!Object.values(values).every(positive)) issues.push('请为四项复测指标填写正数。');
    let baseline;
    if (source === 'manual') {
      baseline = {runId:$('baseline-run').value.trim(), values:readMetrics('baseline')};
      if (!baseline.runId || baseline.runId === runId) issues.push('请填写与复测不同的基线运行 ID。');
      if (!Object.values(baseline.values).every(positive)) issues.push('请为四项基线指标填写正数。');
    } else if (loadedExample?.scope !== row.scope || loadedExample.runId !== runId ||
               metricKeys.some(key => loadedExample.values[key] !== values[key])) {
      issues.push('请先载入达标或未达标。');
    }
    $('measurement-error').hidden = !issues.length;
    $('measurement-error').textContent = issues.join(' ');
    if (issues.length) return;
    state.points[row.scope] = {scope:row.scope, candidate:row.id, source, runId, values, baseline, verified:false};
    if (state.finalized?.scope === row.scope) state.finalized = null;
    $('measurement-status').textContent = '已应用复测记录 ' + runId + '。';
    renderChart();
  }

  function renderAcceptance(row) {
    const confirmed = state.finalized?.scope === row.scope && state.finalized.runId === row.point?.runId;
    $('accept-actions').innerHTML = !row.point ? '' : row.feasible
      ? '<button class="primary" id="accept-plan">'+(confirmed?'下载已选方案':'保留这套方案')+'</button>'
      : '<button class="secondary" data-view="3">返回仿真换候选</button><button class="secondary" data-view="4">返回实机寻优</button>';
    $('accept-status').textContent = confirmed ? '已保留 '+row.id+' · '+(row.point.source==='example'?'结论':'用户录入结论') : '';
  }

  function saveAccepted() {
    const row = verificationCandidate();
    if (!row?.point || !row.feasible) return;
    state.finalized = {scope:row.scope, runId:row.point.runId, candidate:row.id, source:row.point.source};
    saveJson('已选部署方案-'+row.id+'.json', {
      status:'selected', task:taskLabels(row), plan:plan(row), measurement:row.point, selection:state.finalized
    });
    renderAcceptance(row);
  }

  function checklistEnvironment(slot) {
    const ranks = count(slot), cards = physicalCards(slot);
    const hasCount = Number.isInteger(ranks) && ranks > 0;
    const unit = {die: 'die', card: '张卡'}[grain(slot)] || '个设备单元';
    const topologyRows = envTopologies(slot).map((topology, layer) => {
      const bandwidth = Number.isFinite(topology.bandwidth_bytes_ps) ? fmt(topology.bandwidth_bytes_ps / 1e9) + ' GB/s' : '—';
      const latency = Number.isFinite(topology.latency_s) ? fmt(topology.latency_s * 1e6, 2) + ' µs' : '—';
      return `<div><dt>D${layer} · ${esc(topology.type || '互连')}</dt><dd>${bandwidth} · ${latency}</dd></div>`;
    }).join('');
    return `<details class="checklist-environment" data-slot="${slot}">
      <summary>环境 ${slot} · ${esc(environmentName(slot))}<small>${hasCount ? fmt(ranks, 0) + ' ' + unit : '数量待填写'}${state.environments[slot].source.assetRef ? ' · v' + state.environments[slot].source.assetRef.version : ''}</small></summary>
      <div class="checklist-env-stats">${environmentStats(slot)}</div>
      <dl class="checklist-topology">
        <div><dt>物理卡折算</dt><dd>${hasCount && Number.isFinite(cards) ? fmt(cards) + ' 张' : '—'}</dd></div>
        <div><dt>通信网格</dt><dd>${esc(envGrid(slot).join(' × '))}</dd></div>
        ${sim.deviceParams(slot).map(([key, value]) => `<div class="checklist-parameters"><dt><code>--${key}</code></dt><dd>${esc(value)}</dd></div>`).join('')}
        ${topologyRows}
      </dl>
      ${state.environments[slot].source.mode === 'custom' ? '<p class="subtle">自定义画像注册后可通过 --device 选择。</p>' : ''}
    </details>`;
  }

  function checklistParallelPlans(slot, cfg) {
    const devices = count(slot);
    const pd = cfg.mode === 'pd';
    const validDevices = Number.isInteger(devices) && devices > 0 && devices <= cap(slot);
    const validInstances = !pd || [cfg.prefillDevices, cfg.decodeDevices].every(size => Number.isInteger(size) && size > 0);
    const plans = validDevices && validInstances ? sim.combinations(devices) : [];
    const label = `环境 ${slot}`;
    if (!plans.length) {
      const status = !validDevices ? '请核对设备数量' : !validInstances ? '请核对实例设备数' : '无匹配组合';
      return `<div class="checklist-parallel-empty"><span>${label}</span><small>${status}</small></div>`;
    }
    return `<details class="checklist-environment checklist-parallel" data-slot="parallel-${slot}">
      <summary><span>${label}</span><small>${plans.length} 套匹配组合</small></summary>
      <table aria-label="${label}的设备匹配组合">
        <thead><tr><th scope="col">TP</th><th scope="col">PP</th>${pd ? '<th scope="col">Prefill DP</th><th scope="col">Decode DP</th>' : '<th scope="col">DP</th>'}</tr></thead>
        <tbody>${plans.map(plan => `<tr><td>${plan.tp}</td><td>${plan.pp}</td>${pd ? `<td>${plan.prefillDp}</td>` : ''}<td>${plan.dp}</td></tr>`).join('')}</tbody>
      </table>
    </details>`;
  }

  function toggleChecklistSection(event) {
    const heading = event.target.closest('.checklist-environment > summary');
    if (!heading) return;
    event.preventDefault();
    const section = heading.parentElement;
    section.open = !section.open;
  }

  function syncTask(list = $('draft-task'), options = {}) {
    const environments = activeSlots().map(checklistEnvironment).join('');
    const section=(id,title,body)=>'<section><h3>'+title+'</h3>'+body+'</section>';
    const fields=items=>'<ul>'+items.map(([key,value])=>'<li class="preview-detail"><span>'+esc(key)+'</span><strong>'+esc(value)+'</strong></li>').join('')+'</ul>';
    const cfg=sim.current();
    const parallel = sim.isVideo()
      ? fields(activeSlots().map(slot => ['环境 '+slot, 'Ulysses '+count(slot)/(cfg.cfgParallel?2:1)+(cfg.cfgParallel?' × CFG 2':'')]))
      : fields([['并行搜索范围', 'TP '+cfg.tp.join('/')+' · PP '+cfg.pp.join('/')]]) +
        activeSlots().map(slot => checklistParallelPlans(slot, cfg)).join('');
    const markup=section('config-task','任务设置',fields([['场景',sim.summaryLabels()[0]],['配置方式',options.source || (document.querySelector('[name="config-source"]:checked')?.value==='template'?'模板配置':'自定义配置')]]))+
      (sim.isVideo()?'':section('config-deployment','部署方案',fields([['架构与评估范围',sim.deploymentLabel()]])))+
      section('config-model','模型与推理配置',fields([['模型',modelName()],['精度',sim.precisionLabel()],['请求',sim.workloadLabel()],
        ...(sim.isLoopModel()?[['循环次数',cfg.loopIterations]]:[]), ...(!sim.isVideo()&&cfg.mode!=='decode'?[['Prefix Cache 命中率',cfg.prefix+'%']]:[])]))+
      section('config-target','目标与并行方案',parallel+fields(sim.activeMetrics().filter(key=>sim.targetFor(key)!==null)
        .map(key=>[metrics[key][0],(key==='qps'?'≥ ':'≤ ')+metricValue(key,sim.targetFor(key))])))+
      section('config-resource','硬件环境',environments)+
      '<details class="checklist-environment checklist-parameters" data-slot="parameters"><summary>运行参数</summary>'+fields(sim.parameterLabels())+'</details>';

    if (checklistMarkup.get(list) === markup) return;
    if (!checklistMarkup.has(list)) list.addEventListener('click', toggleChecklistSection);
    const opened = new Set(Array.from(list.querySelectorAll('details[open]'), entry => entry.dataset.slot));
    list.innerHTML = markup;
    checklistMarkup.set(list, markup);
    for (const entry of list.querySelectorAll('details[data-slot]')) {
      entry.open = opened.has(entry.dataset.slot);
    }
  }

  function sync() {
    const row = chosen();
    if (state.step === 1) syncTask();
    if (state.step === 2 && !sim.isVideo()) {
      if (diagnosticScene !== state.scenario) {
        diagnosticScene = state.scenario;
        singleOpen = state.scenario === 'text';
      }
      $('candidate-routes').hidden = true;
      $('single-output').hidden = !row || !singleOpen || !canExportPlans();
      $('serving-output').hidden = !row || servingScope !== row.scope;
      $('preview-single').disabled = !canExportPlans();
      $('preview-single').textContent = singleOpen ? '收起单点诊断' : '展开单点诊断';
      $('preview-single').setAttribute('aria-expanded', String(singleOpen && canExportPlans()));
      if (!$('single-output').hidden) showSingle();
    }
    if (state.step === 4) renderTuning(row);
  }

  function navigate(step) {
    if (step === 6 || step === 7) {
      window.scrollTo({top:0,behavior:'instant'});
      state.step = step;
      taskHistory.render();
      renderSteps();
      window.scrollTo({top: 0, behavior: 'instant'});
      return;
    }
    if (step === 9 || step === 2) {
      state.step=9;
      renderSteps();
      try {
        assetLibrary.render();
      } catch (error) {
        console.error('资产库加载失败',error);
        $('asset-feedback').textContent='资产加载失败，请重新打开页面后再试。';
      }
      window.scrollTo(0,0);
      return;
    }
    if (step === 5 && canExportPlans() && !sim.isVideo() && !sim.phaseOnly()) {
      openRetest(state.retestSource === 'tuned' ? 'tuned' : 'candidate');
      return;
    }
    go(step === 3 ? 2 : step);
  }

  window.prototypeFlow = {
    sync, syncTask, openRetest, verificationCandidate, tuningLabel,
    loadRetestExample, loadBaseline, applyRetest, renderAcceptance
  };

  document.querySelector('.flow-tabs').addEventListener('click', event => {
    const link = event.target.closest('[data-flow-step]');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(Number(link.dataset.flowStep));
  });
  $('to-hardware').addEventListener('click', createEnvironment);
  $('preview-single').addEventListener('click', () => { singleOpen = !singleOpen; sync(); });
  $('preview-serving').addEventListener('click', showServing);
  $('run-tuning-example').addEventListener('click', runTuning);
  $('use-tuning').addEventListener('click', () => openRetest('tuned'));
  $('export-tuning').addEventListener('click', () => {
    const result = currentTuning();
    if (result) saveJson('寻优-'+result.candidate+'.json', result);
  });
  $('save-planning').addEventListener('click', () => {
    const row = chosen();
    if (row) {
      saveJson('部署规划-'+row.id+'.json', {...plan(row), kind:'deployment_planning_example', status:'planning_saved'});
      notify('已保存 '+row.id+' 的部署规划。');
    }
  });
  $('view-4').addEventListener('input', event => {
    if (!event.target.id.startsWith('tuning-')) return;
    if (state.tuningResult?.scope === chosen()?.scope) state.tuningResult = null;
    $('tuning-output').innerHTML = empty;
    $('export-tuning').disabled = $('use-tuning').disabled = true;
    $('tuning-status').textContent = '';
    const engine = $('tuning-engine').value, bench = $('tuning-benchmark');
    bench.options[1].disabled = engine !== 'vLLM';
    if (bench.selectedOptions[0].disabled) bench.selectedIndex = 0;
  });
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-apply-plan],[data-view],[data-review],#accept-plan');
    if (!button) return;
    if (button.dataset.applyPlan) {
      if (!canExportPlans()) return;
      const id = button.dataset.applyPlan;
      selectCandidate(id);
      document.querySelector('[data-apply-plan]')?.focus({preventScroll:true});
      notify('已应用候选 ' + id + ' 的实验计划。');
    } else if (button.id === 'accept-plan') saveAccepted();
    else if (button.dataset.review) openRetest(button.dataset.review);
    else navigate(Number(button.dataset.view));
  });

  const direct = Number(new URLSearchParams(location.hash.slice(1)).get('flow'));
  sync();
  const reloaded=performance.getEntriesByType('navigation')[0]?.type==='reload';
  if(reloaded){state.step=1;state.scenario='throughput';renderInputs();renderSteps();}
  const initial = reloaded?1:handoffStep !== 1 ? handoffStep : direct;
  if ([3,4,5,6,7,9].includes(initial)) navigate(initial);
})();
