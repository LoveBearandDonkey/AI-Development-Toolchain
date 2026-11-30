(() => {
  const scenes = {text: '文本生成', video: '视频生成', throughput: '吞吐优化'};
  const deployments = {
    mixed: ['聚合', '同一组设备完成 Prefill 和 Decode，展示端到端候选。'],
    pd: ['PD 分离', '分别查看 Prefill 和 Decode 的示例配置与阶段吞吐。'],
    prefill: ['仅 Prefill', '关注首 token 时延和内存。'],
    decode: ['仅 Decode', '关注逐 token 时延和内存。']
  };
  const metrics = {
    qps: ['QPS', 'req/s'], ttft: ['TTFT', 'ms'], tpot: ['TPOT', 'ms/token'],
    memory: ['单元显存', 'GiB']
  };
  const comparisonLabels = {qps: '请求吞吐', ttft: '平均首 token 时延', tpot: '平均后续生成时延', memory: '单元显存占用'};
  const precision = {
    BF16: [1, 1, 1], W8A8: [1.13, .88, .8], W8A8C8: [1.22, .79, .65], W4A8: [1.17, .83, .56]
  };
  const colors = {A: '#326fbd', B: '#0c927b', C: '#a16ac2'};
  const layers = {qwen32: 64, qwen8: 36, distill32: 64};
  let comparisonOpen = false;
  let focusId = '';
  let referenceId = '';

  function defaultSimulation() {
    const common = () => ({mode: 'mixed', precision: 'BF16', prefix: 0,
      tp: [1, 2, 4, 8, 16], pp: [1], partitions: {}});
    return {text: common(), throughput: common(), video: {
      ...common(), videoModel: 'Wan2.2-T2V', resolution: '720p', frames: 81, steps: 30
    }};
  }

  function current() { return state.simulations[state.scenario]; }
  function isVideo() { return state.scenario === 'video'; }
  function phaseOnly() { return !isVideo() && ['prefill', 'decode'].includes(current().mode); }
  function activeMetrics() {
    return current().mode === 'prefill' ? ['ttft', 'memory']
      : current().mode === 'decode' ? ['tpot', 'memory'] : Object.keys(metrics);
  }
  function rankingMetric() {
    return current().mode === 'prefill' ? 'ttft' : current().mode === 'decode' ? 'tpot' : 'qps';
  }
  function rankingReason() {
    const key = rankingMetric();
    return comparisonLabels[key] + (key === 'qps' ? '最高' : '最短');
  }
  function layerCount() { return isVideo() ? (current().videoModel.startsWith('Wan') ? 40 : 48) : layers[state.model]; }
  function candidateLabel(row) { return 'TP' + row.tp + ' × PP' + row.pp + ' × DP' + row.dp; }
  function scenarioLabel() { return scenes[state.scenario]; }
  function workload() {
    if (isVideo()) {
      const {resolution, frames, steps} = current();
      return {name: resolution + ' · ' + frames + ' 帧 · ' + steps + ' 步', resolution, frames, steps};
    }
    return state.load === 'custom' ? state.customLoad : LOADS[state.load];
  }

  function partitionText(pp) {
    const total = layerCount(), each = Math.floor(total / pp);
    return Array.from({length: pp}, (_, i) => each + Number(i < total % pp)).join(', ');
  }

  function combinations(n) {
    return current().pp.flatMap(pp => current().tp.filter(tp => n % (tp * pp) === 0)
      .map(tp => ({tp, pp, dp: n / (tp * pp), partition: (current().partitions[pp] || partitionText(pp))
        .split(',').map(Number)})));
  }

  function inputIssues() {
    const cfg = current();
    if (!cfg.tp.length || !cfg.pp.length) return ['请至少选择一个 TP 和一个 PP 搜索尺寸。'];
    for (const pp of cfg.pp) {
      const text = cfg.partitions[pp];
      if (!text) continue;
      const values = text.split(',').map(Number);
      if (values.length !== pp || values.some(value => !Number.isInteger(value) || value < 1) ||
          values.reduce((a, b) => a + b, 0) !== layerCount()) {
        return ['PP ' + pp + ' 请填写 ' + pp + ' 个正整数，用逗号分隔，层数合计 ' + layerCount() + '。'];
      }
    }
    if (activeSlots().length && activeSlots().every(slot => !combinations(count(slot)).length)) {
      return ['当前环境没有能容纳所选 TP × PP 的设备组合。'];
    }
    return [];
  }

  function parallelFields() {
    const cfg = current();
    $('parallel-choices').innerHTML = [['tp', [1, 2, 4, 8, 16]], ['pp', [1, 2, 4]]].map(([kind, choices]) =>
      '<div class="demo-choices"><span>' + kind.toUpperCase() + ' 搜索尺寸</span>' +
      choices.map(n => '<label><input type="checkbox" data-search="' + kind + '" value="' + n + '"' +
        (cfg[kind].includes(n) ? ' checked' : '') + '><span>' + n + '</span></label>').join('') + '</div>'
    ).join('');
    partitionFields();
  }

  function partitionFields() {
    $('pp-partitions').innerHTML = current().pp.filter(pp => pp > 1).map(pp =>
      '<div class="field demo-partition"><label for="pp-layers-' + pp + '">PP ' + pp + ' 层分配 <small>共 ' + layerCount() +
      ' 层，留空自动均分</small></label><input type="text" id="pp-layers-' + pp + '" data-partition="' + pp +
      '" placeholder="' + partitionText(pp) + '" value="' + esc(current().partitions[pp] || '') + '"></div>'
    ).join('');
  }

  function renderForm() {
    const cfg = current(), video = isVideo();
    document.querySelectorAll('[data-scenario]').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.scenario === state.scenario)));
    $('deploy-field').hidden = $('prefix-field').hidden = video;
    $('text-workload').hidden = $('business-targets').hidden = video;
    $('video-workload').hidden = !video;
    $('deploy-mode').value = cfg.mode;
    $('deploy-hint').textContent = deployments[cfg.mode][1];
    $('sim-precision').value = cfg.precision;
    $('prefix-hit').value = cfg.prefix;
    $('prefix-hit').disabled = cfg.mode === 'decode';
    $('custom-workload').hidden = state.load !== 'custom';
    if (state.load === 'custom') {
      const load = workload();
      if (!video) $('custom-workload').textContent = '来自硬件画像 · 输入 ' + load.input +
        ' / 输出 ' + load.output + ' tokens · 并发 ' + load.concurrency;
    }
    document.querySelectorAll('[data-video-setting]').forEach(field => {
      if (video) field.value = cfg[field.dataset.videoSetting];
    });
    $('compare').textContent = video ? '运行视频生成示例' : state.scenario === 'text' ? '运行文本生成示例' : '搜索吞吐候选';
    document.querySelectorAll('#target-fields > .field').forEach(field => {
      field.hidden = !activeMetrics().includes(field.querySelector('input[type="number"]').id);
    });
    parallelFields();
    syncFormStatus();
  }

  function syncFormStatus() {
    $('parallel-status').textContent = inputIssues()[0] || 'DP 按每套环境的设备数和 TP × PP 推导。';
    $('prefix-value').value = current().mode === 'decode' ? '仅 Prefill 生效' : current().prefix + '%';
  }

  function bind() {
    document.querySelector('.demo-simulation').addEventListener('click', event => {
      const button = event.target.closest('[data-scenario]');
      if (!button || button.dataset.scenario === state.scenario) return;
      state.scenario = button.dataset.scenario;
      renderForm();
      markChanged();
    });
    document.querySelector('.demo-simulation').addEventListener('input', event => {
      const field = event.target, cfg = current();
      if (field.id === 'prefix-hit') cfg.prefix = Number(field.value);
      else if (field.id === 'sim-precision') cfg.precision = field.value;
      else if (field.id === 'deploy-mode') {
        cfg.mode = field.value;
        renderForm();
      } else if (field.dataset.search) {
        const key = field.dataset.search;
        cfg[key] = Array.from(document.querySelectorAll('[data-search="' + key + '"]:checked'), el => Number(el.value));
        if (key === 'pp') partitionFields();
      } else if (field.dataset.partition) cfg.partitions[field.dataset.partition] = field.value.trim();
      else return;
      markChanged();
    });
    $('model-select').addEventListener('change', partitionFields);
    $('video-workload').addEventListener('change', event => {
      const field = event.target, key = field.dataset.videoSetting;
      if (!key) return;
      current()[key] = ['frames', 'steps'].includes(key) ? Number(field.value) : field.value;
      if (key === 'videoModel') partitionFields();
      markChanged();
    });
    $('simulation-conclusion').addEventListener('click', event => {
      if (event.target.closest('#open-comparison')) showComparison(true);
    });
    $('simulation-comparison').addEventListener('click', event => {
      if (event.target.closest('#close-comparison')) showComparison(false);
    });
    $('simulation-comparison').addEventListener('change', event => {
      const {id, value} = event.target;
      if (id === 'comparison-reference') referenceId = value;
      else if (id === 'comparison-focus') focusId = value;
      else return;
      renderComparison(rows());
      $(id)?.focus({preventScroll: true});
    });
    $('scatter').addEventListener('click', event => {
      const dot = event.target.closest('[data-dot]');
      if (!dot) return;
      const {dot: id} = dot.dataset;
      const {scatterMetric} = dot.closest('svg').dataset;
      selectCandidate(id);
      $('scatter').querySelector(`[data-scatter-metric="${scatterMetric}"] [data-dot="${id}"]`)?.focus();
    });
    $('scatter').addEventListener('keydown', event => {
      if (event.target.matches('[data-dot]') && ['Enter', ' '].includes(event.key)) {
        event.preventDefault();
        event.target.dispatchEvent(new MouseEvent('click', {bubbles: true}));
      }
    });
    $('video-results').addEventListener('click', event => {
      const button = event.target.closest('[data-video-slot]');
      if (button) selectCandidate(button.dataset.videoSlot);
    });
  }

  function adjustBaseline(values, row) {
    const cfg = current(), load = workload();
    const [qps, ttft, tpot, memory] = values;
    const [speed, latency, footprint] = precision[cfg.precision];
    const layerShare = Math.max(...row.partition) / layerCount();
    const hit = cfg.mode === 'decode' ? 0 : cfg.prefix / 100;
    const modeScale = cfg.mode === 'pd' ? [1.16, .81, .89] : [1, 1, 1];
    return {
      qps: +(qps * speed * (1 + hit * .25) * modeScale[0] / (1 + (row.pp - 1) * .12)).toFixed(2),
      ttft: Math.round(ttft * latency * (1 - hit * .68) * modeScale[1] * (1 + (row.pp - 1) * .08)),
      tpot: +(tpot * latency * modeScale[2] * (1 + (row.pp - 1) * .10)).toFixed(1),
      memory: +(memory * footprint * (.24 + layerShare * .76) *
        (load.output > 512 ? 1.06 : 1)).toFixed(1)
    };
  }

  function summaryLabels() {
    const cfg = current();
    return [
      scenarioLabel(), modelName() + ' · ' + cfg.precision,
      ...(isVideo() ? [] : [deployments[cfg.mode][0], 'Prefix Cache ' + (cfg.mode === 'decode' ? '—' : cfg.prefix + '%')]),
      'TP ' + cfg.tp.join('/') + ' · PP ' + cfg.pp.join('/')
    ];
  }

  function renderConclusion(list) {
    const passed = list.filter(row => row.feasible);
    const best = passed[0];
    const config = current();
    const detail = best ? activeMetrics().map(key =>
      `${comparisonLabels[key]} ${fmt(best.values[key], key === 'qps' ? 2 : 1)} ${key === 'qps' ? '请求/秒' : metrics[key][1]}`
    ).join(' · ') : '';
    const deployment = best && [environmentName(best.slot),
      `${count(best.slot)} ${grain(best.slot) === 'card' ? '张卡' : grain(best.slot) === 'die' ? 'die' : '个设备单元'}`,
      candidateLabel(best), deployments[config.mode][0], config.precision].join(' · ');
    $('simulation-conclusion').innerHTML = `<div class="demo-comparison-banner${best ? '' : ' no-pass'}">
      <div><h2>${best ? `推荐 ${best.id} 优先验证` : '暂无满足全部目标的方案'}</h2>
      ${best ? `<p class="demo-conclusion-config">${esc(deployment)}</p><p>${detail}</p>` : ''}
      <p class="demo-conclusion-note">${passed.length} / ${list.length} 个候选达标。${best
        ? `达标候选中${rankingReason()}。`
        : '可在候选表查看各方案未达标的指标。'}</p></div>
      ${list.length > 1 ? '<button type="button" id="open-comparison" class="secondary">进入同负载对比</button>' : ''}</div>`;
  }

  function throughputComparison(focus, reference) {
    const target = state.targets.qps;
    const plans = [reference, focus];
    const scale = Math.max(target, ...plans.map(row => row.values.qps)) * 1.16;
    const bars = plans.map(row => `<div class="demo-summary-bar" style="--series:${colors[row.slot]};--bar:${row.values.qps / scale * 100}%">
      <div class="demo-summary-bar-label"><span>${row.id} · ${candidateLabel(row)}</span><strong>${fmt(row.values.qps, 2)} 请求/秒</strong></div>
      <div class="demo-summary-bar-track" aria-hidden="true"><i></i></div></div>`).join('');
    return `<section class="demo-summary-card" aria-labelledby="demo-throughput-title" style="--target:${target / scale * 100}%">
      <h3 id="demo-throughput-title">同负载请求吞吐</h3><p>最低目标 ${fmt(target, 2)} 请求/秒 · 虚线标记</p>${bars}
      <div class="demo-summary-axis" aria-hidden="true"><span>0</span><span>${fmt(scale, 2)}</span></div></section>`;
  }

  function metricDifference(focus, reference, key) {
    const digits = key === 'qps' ? 2 : 1;
    const value = Number((focus.values[key] - reference.values[key]).toFixed(digits));
    const text = value === 0 ? '持平' : `${value > 0 ? '+' : '−'}${fmt(Math.abs(value), digits)}`;
    return {value, text};
  }

  function comparisonMetrics(focus, reference) {
    const planHeading = (row, label, highlight = '') => {
      const unit = {die: 'die', card: '卡'}[grain(row.slot)] || '单元';
      return `<th scope="col"${highlight}><strong>${label} ${row.id}</strong>
        <small>${esc(environmentName(row.slot))} · ${count(row.slot)} ${unit}</small>
        <small>${esc(row.source)}</small></th>`;
    };
    const cell = (row, key, className = '') => {
      const failed = row.failed[key];
      return `<td${className}><strong>${fmt(row.values[key], key === 'qps' ? 2 : 1)}</strong>
        <small class="${failed ? 'metric-failed' : 'metric-passed'}">${failed ? '未达标' : '达标'}</small></td>`;
    };
    const focusColumn = ' class="demo-focus-column"';
    const body = activeMetrics().map(key => {
      const unit = key === 'qps' ? '请求/秒' : metrics[key][1];
      const digits = key === 'qps' ? 2 : 1;
      const threshold = `${key === 'qps' ? '≥' : '≤'} ${fmt(state.targets[key], digits)} ${unit}`;
      const difference = metricDifference(focus, reference, key);
      const modifier = key === 'qps' ? difference.value : -difference.value;
      const direction = modifier > 0 ? 'metric-passed' : modifier < 0 ? 'metric-failed' : '';
      const delta = difference.value === 0 ? '<td>持平</td>' : `<td><strong class="${direction}">${difference.text}</strong><small>${unit}</small></td>`;
      return `<tr><th scope="row">${comparisonLabels[key]}<small>${threshold}${key === 'memory' ? ' · 受设备容量限制' : ''}</small></th>
        ${cell(reference, key)}${cell(focus, key, focusColumn)}${delta}</tr>`;
    }).join('');
    return `<section class="demo-summary-card" aria-labelledby="demo-metric-title">
      <h3 id="demo-metric-title">同负载指标对比</h3><table class="demo-summary-table" aria-labelledby="demo-metric-title"><thead><tr>
      <th scope="col">指标与目标</th>${planHeading(reference, '基线')}
      ${planHeading(focus, '方案', focusColumn)}<th scope="col">较基线</th>
      </tr></thead><tbody>${body}</tbody></table></section>`;
  }

  function renderComparison(list) {
    const focus = list.find(row => row.id === focusId) || list[0];
    const alternatives = list.filter(row => row.id !== focus.id);
    const reference = alternatives.find(row => row.id === referenceId);
    referenceId = reference?.id || '';
    const showThroughput = !phaseOnly();
    const options = (candidates, selected) => candidates.map(row =>
      `<option value="${row.id}"${row.id === selected ? ' selected' : ''}>${row.id} · ${esc(environmentName(row.slot))} · ${candidateLabel(row)}</option>`
    ).join('');
    $('simulation-comparison').innerHTML = `<div class="demo-comparison-head"><h2 id="simulation-comparison-title" tabindex="-1">同负载对比</h2>
      <button type="button" id="close-comparison" class="secondary">返回仿真结果</button></div>
      <div class="demo-comparison-fields">
        <label>对比方案 <select id="comparison-focus">${options(list, focus.id)}</select></label>
        <label>对比基线 <select id="comparison-reference"><option value="">请选择基线</option>${options(alternatives, referenceId)}</select></label>
      </div>${reference ? `<div class="demo-summary-grid${showThroughput ? '' : ' single'}">
        ${showThroughput ? throughputComparison(focus, reference) : ''}${comparisonMetrics(focus, reference)}</div>`
        : '<p class="demo-comparison-empty">选择一个候选作为基线，即可查看同负载下的指标差值。</p>'}`;
  }

  function showComparison(open) {
    const list = rows();
    if (open && list.length < 2) return;
    comparisonOpen = open;
    renderResult(list);
    $(open ? 'simulation-comparison-title' : 'open-comparison')?.focus({preventScroll: true});
    window.scrollTo({top: 0, behavior: 'instant'});
  }

  function renderScatterPlot(list, xKey, yKey) {
    const phase = yKey === 'memory';
    const [xLabel, xUnit] = metrics[xKey], [yLabel, yUnit] = metrics[yKey];
    const xMax = Math.max(state.targets[xKey], ...list.map(row => row.values[xKey])) * 1.12;
    const yMax = Math.max(state.targets[yKey], ...list.map(row => row.values[yKey])) * 1.18;
    const left = 52, right = 455, top = 28, bottom = 179;
    const x = value => left + value / xMax * (right - left);
    const y = value => bottom - value / yMax * (bottom - top);
    const xTarget = x(state.targets[xKey]), yTarget = y(state.targets[yKey]);
    const grid = [0, .25, .5, .75, 1].map(tick =>
      `<path d="M${left} ${y(yMax * tick)}H${right}" class="demo-gridline"/>` +
      `<text x="${left - 8}" y="${y(yMax * tick) + 4}" text-anchor="end">${fmt(yMax * tick, 1)}</text>` +
      `<text x="${x(xMax * tick)}" y="${bottom + 16}" text-anchor="middle">${fmt(xMax * tick, 0)}</text>`
    ).join('');
    const points = [];
    const directions = [[0,-1], [1,0], [-1,0], [0,1], [1,-1], [-1,-1], [1,1], [-1,1]];
    const offsets = [20, 32, 46, 60].flatMap(distance => directions.map(([dx, dy]) => [dx * distance, dy * distance]));
    for (const [index, row] of list.entries()) {
      const x0 = x(row.values[xKey]), y0 = y(row.values[yKey]);
      const available = (cx, cy) => points.every(point =>
        Math.hypot(cx - point.x, cy - point.y) >= 20 &&
        (point.rank !== 1 || Math.hypot(cx - point.x - 11, cy - point.y + 11) >= 15));
      const withinPlot = ([dx, dy]) => x0 + dx >= left + 9 && x0 + dx <= right - 9 &&
        y0 + dy >= top + 9 && y0 + dy <= bottom - 9 && available(x0 + dx, y0 + dy);
      const sameSideOfTargets = ([dx, dy]) => (x0 <= xTarget) === (x0 + dx <= xTarget) &&
        (y0 <= yTarget) === (y0 + dy <= yTarget);
      const offset = !available(x0, y0) && (offsets.find(move => sameSideOfTargets(move) && withinPlot(move)) || offsets.find(withinPlot));
      const [dx, dy] = offset || [0, 0];
      points.push({row, rank: index + 1, x0, y0, x: x0 + dx, y: y0 + dy});
    }
    const leaders = points.filter(point => point.x !== point.x0 || point.y !== point.y0).map(point =>
      `<line class="demo-dot-leader" x1="${point.x0}" y1="${point.y0}" x2="${point.x}" y2="${point.y}"/>
       <circle cx="${point.x0}" cy="${point.y0}" r="2" fill="${colors[point.row.slot]}"/>`).join('');
    const dots = [...points].sort((a,b) => Number(a.row.id === state.selected) - Number(b.row.id === state.selected))
      .map(({row, rank, x, y}) => {
        const selected = row.id === state.selected;
        const color = colors[row.slot];
        const label = `第 ${rank} 名 · ${row.id} · ${candidateLabel(row)} · ${fmt(row.values[xKey])} ${xUnit}` +
          ` · ${fmt(row.values[yKey], 2)} ${yUnit} · ${fmt(row.values.memory)} GiB · ${row.source}` +
          ` · ${row.feasible ? '达标' : row.reasons.join('、')}`;
        return `<g data-dot="${row.id}" data-rank="${rank}" role="button" tabindex="0" aria-pressed="${selected}"
          aria-label="${esc(label)}" transform="translate(${x} ${y})" style="color:${row.feasible ? '#fff' : color}">
          <title>${esc(label)}</title><circle r="13" fill="transparent"/>
          ${selected ? `<circle class="demo-dot-selection" r="11.5" fill="${color}" opacity=".22"/>` : ''}
          <circle class="demo-dot-focus" r="12.5" aria-hidden="true"/>
          <circle r="8.5" fill="${row.feasible ? color : '#fff'}" stroke="${color}" stroke-width="1.5"/>
          <text class="demo-dot-rank" aria-hidden="true">${rank}</text>
          ${rank === 1 ? '<path class="demo-dot-star" aria-hidden="true" transform="translate(11 -11)" d="M0-7 2.1-2.2 7.2-1.7 3.4 1.7 4.5 6.8 0 4.1-4.5 6.8-3.4 1.7-7.2-1.7-2.1-2.2Z"/>' : ''}</g>`;
      }).join('');
    const markup = `<figure class="demo-scatter-figure"><figcaption>${comparisonLabels[yKey]}与${comparisonLabels[xKey]}</figcaption>
      <svg viewBox="0 0 480 222" class="demo-scatter" data-scatter-metric="${xKey}" aria-label="${yLabel} 与 ${xLabel} 的候选分布">
      <rect x="${left}" y="${phase ? yTarget : top}" width="${xTarget - left}" height="${phase ? bottom - yTarget : yTarget - top}" fill="#eef8f2"/>
      ${grid}<path d="M${xTarget} ${top}V${bottom}M${left} ${yTarget}H${right}" class="demo-threshold"/>
      <text x="${left}" y="16">${yLabel} / ${yUnit}</text><text x="${right}" y="215" text-anchor="end">${xLabel} / ${xUnit}</text>
      ${leaders}${dots}</svg></figure>`;
    return {markup, hasLeaders: Boolean(leaders)};
  }

  function renderScatter(list) {
    const phase = phaseOnly();
    const horizontal = phase ? [current().mode === 'prefill' ? 'ttft' : 'tpot'] : ['ttft', 'tpot'];
    const charts = horizontal.map(key => renderScatterPlot(list, key, phase ? 'memory' : 'qps'));
    $('scatter').innerHTML = '<h2 id="scatter-title">候选分布</h2><div class="demo-scatter-grid' + (phase ? ' single' : '') + '">' +
      charts.map(chart => chart.markup).join('') +
      '</div><div class="demo-legend">' +
      activeSlots().map(slot => '<span><i style="--swatch:' + colors[slot] + '"></i>环境 ' + slot + '</span>').join('') +
      '<span><b class="demo-star-legend">★</b> 第 1 名</span><span>空心点 · 有约束未达标</span><span>虚线 · 业务门槛</span>' +
      (charts.some(chart => chart.hasLeaders) ? '<span>细线指向实际坐标</span>' : '') + '</div>';
  }

  function renderPD(row) {
    const panel = $('pd-results');
    panel.hidden = current().mode !== 'pd';
    if (panel.hidden || !row) return;
    const qps = row.baseline.qps, prefill = qps * 1.18;
    panel.innerHTML = '<h2>PD 分离 · ' + row.id + '</h2><div class="demo-kpis">' +
      [['Prefill', fmt(prefill, 2) + ' req/s', fmt(row.baseline.ttft) + ' ms TTFT'],
       ['Decode', fmt(qps, 2) + ' req/s', fmt(row.baseline.tpot) + ' ms/token TPOT'],
       ['示例 P:D 配比', '1 : 2', fmt(qps, 2) + ' req/s · 平衡吞吐']].map(([name, value, note]) =>
      '<div><span>' + name + '</span><strong>' + value + '</strong><small>' + note + '</small></div>').join('') + '</div>';
  }

  function videoStats(row) {
    const {steps, frames, resolution, videoModel} = current();
    const [speed,, footprint] = precision[current().precision];
    const load = frames / 81 * (resolution === '720p' ? 1 : .54);
    const hardware = {A: 1, B: 1.19, C: 1.48}[row.slot];
    const model = videoModel.startsWith('Wan') ? 1 : 1.19;
    const denoise = 70 * steps / 30 * load * hardware * model / (speed * Math.sqrt(row.tp * row.pp / 2));
    const phases = [['提示词编码', 1.8 * hardware], ['DiT 去噪', denoise], ['VAE 解码', 5.8 * load * hardware]];
    const duration = phases.reduce((sum, [, seconds]) => sum + seconds, 0);
    const memory = (46 * model * footprint / (row.tp * row.pp) + 11 * load);
    return {phases, duration, memory};
  }

  function renderVideo(list, row) {
    const {phases, duration, memory} = row.video;
    $('video-results').innerHTML = '<div class="demo-card-head"><h2>视频生成 · ' + row.id + '</h2><span>构造仿真结果</span></div>' +
      '<div class="demo-kpis">' + [['单视频生成耗时', fmt(duration) + ' s'], ['单元显存峰值', fmt(memory) + ' GiB'],
      ['并行配置', candidateLabel(row)]].map(([label, value]) => '<div><span>' + label + '</span><strong>' + value + '</strong></div>').join('') +
      '</div><div class="demo-video-grid"><div><h3>阶段耗时</h3>' + phases.map(([label, seconds]) =>
      '<div class="demo-time-row"><span>' + label + '</span><i style="--bar:' + seconds / duration * 100 +
      '%"></i><b>' + fmt(seconds) + ' s</b></div>').join('') + '</div><div><h3>切换候选</h3><div class="demo-video-cases">' +
      list.map(item => '<button type="button" data-video-slot="' + item.id + '" aria-pressed="' + (item.id === row.id) + '">' +
        item.id + ' · ' + candidateLabel(item) + '<small>' + esc(environmentName(item.slot)) + ' · ' +
        fmt(item.video.duration) + ' s</small></button>').join('') +
      '</div></div></div>' + window.demoCharts.memoryBar([['模型权重', memory * .53], ['潜变量与中间张量', memory * .28],
        ['VAE 激活', memory * .12], ['预留', memory * .07]], row.capacity);
  }

  function renderResult(list) {
    const row = chosen();
    const video = isVideo(), phase = phaseOnly();
    $('result-task').innerHTML = [...summaryLabels(), workload().name, '构造仿真'].map(value =>
      '<span>' + esc(value) + '</span>').join('');
    $('search-loading').querySelector('strong').textContent = '正在准备' + scenarioLabel() + '示例';
    if (video || list.length < 2) {
      comparisonOpen = false;
      focusId = referenceId = '';
    }
    $('text-results').hidden = video || comparisonOpen;
    $('simulation-comparison').hidden = !comparisonOpen;
    $('single-point').hidden = video;
    $('video-results').hidden = !video;
    $('export-selected-plan').hidden = video;
    $('full-request-actions').hidden = phase;
    $('phase-note').hidden = !phase;
    $('text-results').dataset.deploy = current().mode;
    $('simulation-conclusion').hidden = video || !list.length;
    $('scatter').hidden = video || !list.length;
    if (!row || !canExportPlans()) return;
    if (video) renderVideo(list, row);
    else {
      if (comparisonOpen) renderComparison(list);
      else renderConclusion(list);
      renderScatter(list);
      renderPD(row);
    }
  }

  window.simulationDemo = {activeMetrics, adjustBaseline, bind, candidateLabel, combinations, current,
    defaultSimulation, inputIssues, isVideo, partitionFields, phaseOnly, rankingMetric, rankingReason, renderForm, renderResult,
    summaryLabels, syncFormStatus, videoStats, workload};
})();
