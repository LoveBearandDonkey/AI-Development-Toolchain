(() => {
  'use strict';

  const metrics = {
    qps: ['QPS', 'req/s'],
    ttft: ['平均 TTFT', 'ms'],
    tpot: ['平均 TPOT', 'ms/token'],
    memory: ['单元内存峰值', 'GiB']
  };
  const metricKeys = Object.keys(metrics);
  const empty = '<p class="subtle">填写搜索范围后，可查看示例参数和对比指标。</p>';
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
      source: point?.source === 'manual' ? '手工录入点' : point ? '示例测量点' : '寻优示例',
      feasible: reasons.length === 0
    };
  }

  function showSingle() {
    const row = chosen();
    if (!row || !canExportPlans()) return;
    const used = row.baseline.memory;
    const logContext = Math.log2(Math.max(1, sim.workload().input / 2048));
    const kv = used * Math.min(.54, .20 + logContext * .09);
    const memory = window.demoCharts.memoryBar([['权重', used * .85 - kv], ['KV Cache', kv],
      ['激活', used * .09], ['预留', used * .06]], row.capacity);
    const matmul = 39 - Math.min(12, Math.log2(row.tp) * 3);
    const attention = 21 + Math.min(11, logContext * 4);
    const communication = 9 + Math.log2(row.tp) * 5 + (row.pp - 1) * 2;
    const hotspots = [['MatMul', '计算', matmul], ['Attention / KV Cache', '访存', attention],
      ['AllReduce / P2P', '通信', communication], ['其余算子', '混合', 100 - matmul - attention - communication]]
      .sort((a, b) => b[2] - a[2]);
    const panel = $('single-output');
    panel.hidden = false;
    panel.innerHTML = '<h3>' + row.id + ' · ' + esc(sim.candidateLabel(row)) + '</h3><p class="subtle">' +
      esc(modelName() + ' · ' + sim.precisionLabel() + ' · ' + sim.workloadLabel()) +
      ' · 构造仿真</p><div class="demo-diagnosis">' + memory + '<div><h3>算子耗时占比</h3>' +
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
      '<h3>示例交付 · 细粒度服务仿真</h3><p>沿用 ' + esc(row.id + ' · ' + sim.workload().name) +
      '，示意对同一实例布局发出多个请求时的响应。</p>' +
      '<table><thead><tr><th>指标</th><th>示例值</th></tr></thead><tbody>' +
      '<tr><td>接纳等待</td><td>' + fmt(wait) + ' ms</td></tr><tr><td>客户端 TTFT</td><td>' +
      fmt(row.baseline.ttft + wait) + ' ms</td></tr><tr><td>请求吞吐</td><td>' +
      metricValue('qps', row.baseline.qps) + '</td></tr></tbody></table>' +
      '<p class="subtle">下一步可用本候选进入实机寻优，也可直接复测。</p>';
  }

  function tuningTable(result) {
    const title = result.feasible ? '示例推荐' : '当前较优示例';
    const note = result.feasible
      ? '示例指标达到目标，可把此参数带到同负载复测。'
      : '本轮没有示例组合达到全部目标。可调整范围，或带当前参数去复测。';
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
    $('measurement-status').textContent = '已填入示例，点击「应用验证结果」查看结果。';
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
      issues.push('请先载入达标或未达标示例。');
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
    $('accept-status').textContent = confirmed ? '已保留 '+row.id+' · '+(row.point.source==='example'?'示例结论':'用户录入结论') : '';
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

  function checklistEnvironment(slot, open) {
    const ranks = count(slot), cards = physicalCards(slot);
    const hasCount = Number.isInteger(ranks) && ranks > 0;
    const unit = {die: 'die', card: '张卡'}[grain(slot)] || '个设备单元';
    const topologyRows = envTopologies(slot).map((topology, layer) => {
      const bandwidth = Number.isFinite(topology.bandwidth_bytes_ps) ? fmt(topology.bandwidth_bytes_ps / 1e9) + ' GB/s' : '—';
      const latency = Number.isFinite(topology.latency_s) ? fmt(topology.latency_s * 1e6, 2) + ' µs' : '—';
      return `<div><dt>D${layer} · ${esc(topology.type || '互连')}</dt><dd>${bandwidth} · ${latency}</dd></div>`;
    }).join('');
    return `<details class="checklist-environment" data-slot="${slot}"${open ? ' open' : ''}>
      <summary>环境 ${slot} · ${esc(environmentName(slot))}<small>${hasCount ? fmt(ranks, 0) + ' ' + unit : '数量待填写'}</small></summary>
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

  function syncTask() {
    const list = $('draft-task');
    const opened = new Set(Array.from(list.querySelectorAll('details[open]'), entry => entry.dataset.slot));
    const environments = activeSlots().map(slot => checklistEnvironment(slot, opened.has(slot))).join('');
    const sections = [
      ['模型与部署', sim.summaryLabels()],
      [sim.isOptimizer() ? '负载与目标' : '请求输入', workloadLabels()]
    ];
    list.innerHTML = sections.map(([title, values]) => '<section><h3>' + title + '</h3><ul>' +
      values.map(value => '<li>' + esc(value) + '</li>').join('') + '</ul></section>').join('') +
      '<section><h3>硬件环境</h3>' + (environments || '<ul><li>尚未选择环境</li></ul>') + '</section>' +
      '<details class="checklist-environment checklist-parameters" data-slot="parameters"' + (opened.has('parameters') ? ' open' : '') +
      '><summary>运行参数</summary><ul>' + sim.parameterLabels().map(([key, value]) =>
        '<li><code>--' + key + (value === true ? '' : ' ' + esc(value)) + '</code></li>').join('') + '</ul></details>';
  }

  function sync() {
    const row = chosen();
    if (state.step === 1) syncTask();
    if (state.step === 2 && !sim.isVideo()) {
      if (diagnosticScene !== state.scenario) {
        diagnosticScene = state.scenario;
        singleOpen = state.scenario === 'text';
      }
      $('candidate-routes').hidden = !row || !canExportPlans();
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
    if (step === 2) {
      const slot = chosen()?.slot || activeSlots()[0];
      if (slot) editEnvironment(slot);
      else createEnvironment();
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
    if (result) saveJson('示例寻优-'+result.candidate+'.json', result);
  });
  $('save-planning').addEventListener('click', () => {
    const row = chosen();
    if (row) {
      saveJson('部署规划-'+row.id+'.json', {...plan(row), kind:'deployment_planning_example', status:'planning_saved'});
      notify('已保存 '+row.id+' 的部署规划示例。');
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
  const initial = handoffStep !== 1 ? handoffStep : direct;
  if ([3,4,5].includes(initial)) navigate(initial);
})();
