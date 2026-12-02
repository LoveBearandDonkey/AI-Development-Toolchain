// Illustrative telemetry for a two-Step, 128-Rank training run.
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const panel = byId('cluster-capture');
  const rackNames = ['A', 'B', 'C', 'D'];
  const nodesPerRack = 4;
  const ranksPerNode = 8;
  const stepDuration = 100;
  const defaultStep = 18421;
  const nodes = rackNames.flatMap((letter, rack) => Array.from({length: nodesPerRack}, (_, slot) => ({
    rack, slot,
    name: 'node-' + letter.toLowerCase() + '0' + (slot + 1),
    index: rack * nodesPerRack + slot,
  })));
  const gaps = new Map([[56, 8], [57, 12], [58, 19], [59, 100], [72, 16], [73, 27], [74, 38], [75, 51]]);
  const nodeArrivalOffsets = [0, -1, 0, 1, -2, 0, 2, 0, -1, 0, 1, 0, 0, 2, -1, 0];
  const ranks = nodes.flatMap(node => Array.from({length: ranksPerNode}, (_, device) => {
    const rank = node.index * ranksPerNode + device;
    const arrival = node.name === 'node-c02'
      ? [58, 60, 61, 63, 64, 66, 70, 72][device]
      : 41 + (rank * 5 + node.index) % 8 + nodeArrivalOffsets[node.index];
    const host = node.name === 'node-c02' ? 3.8 + device * 0.6 : 0.8 + (rank * 7 % 16) / 10;
    const transfer = node.name === 'node-d03' ? 12.8 + device : 7.2 + (rank * 3 % 40) / 10;
    return {rank, node, device, pid: 5100 + node.slot * 32 + device, arrival, host, transfer};
  }));
  const arrivals = ranks.map(rank => rank.arrival).sort((a, b) => a - b);
  const midpoint = arrivals.length / 2;
  const median = (arrivals[midpoint - 1] + arrivals[midpoint]) / 2;
  const latest = arrivals.at(-1);
  const metrics = {
    coverage: {
      caption: '覆盖率', range: [0, 50, 100], low: 'var(--lab-heat-missing)', middle: 'var(--lab-heat-warm)', high: 'var(--lab-heat-good)',
      value: rank => step === defaultStep ? 100 : 100 - (gaps.get(rank.rank) ?? 0),
      format: value => value + '%', unit: '', lowerIsWorse: true,
      description: '有效记录时长占目标 Step 的比例',
    },
    arrival: {
      caption: '到达偏移', range: [-8, 0, 30], low: 'var(--lab-heat-low)', middle: 'var(--lab-heat-neutral)', high: 'var(--lab-heat-hot)',
      value: rank => rank.arrival - median,
      format: value => (value > 0 ? '+' : '') + Number(value.toFixed(1)), unit: ' ms',
      description: '同轮 AllReduce · 相对全组到达中位数',
    },
    host: {
      caption: 'Host 下发', range: [0, 4, 8], low: 'var(--lab-heat-neutral)', middle: 'var(--lab-heat-purple-mid)', high: 'var(--lab-heat-purple-high)',
      value: rank => rank.host, format: value => value.toFixed(1), unit: ' ms',
      description: '当前 Step 的 Host 下发耗时',
    },
    transfer: {
      caption: '通信传输', range: [0, 10, 20], low: 'var(--lab-heat-neutral)', middle: 'var(--lab-heat-warm)', high: 'var(--lab-heat-hot)',
      value: rank => rank.transfer, format: value => value.toFixed(1), unit: ' ms',
      description: '同轮 AllReduce · 各 Rank 的传输耗时',
    },
  };
  const topology = byId('cluster-topology-map');
  const grid = byId('cluster-topology-grid');
  const nav = byId('cluster-topology-nav');
  const trackRows = byId('cluster-rank-tracks');
  const metricSelect = byId('cluster-metric');
  const stepButtons = [...panel.querySelectorAll('[data-cluster-step]')];
  let step, scope, selected;

  const isComparable = () => step === defaultStep;
  const metric = () => metrics[metricSelect.value];
  const memberRanks = node => {
    const first = node.index * ranksPerNode;
    return ranks.slice(first, first + ranksPerNode);
  };
  const rackRanks = rack => nodes.filter(node => node.rack === rack).flatMap(memberRanks);
  const worst = (members, measure) => members.reduce((current, rank) => {
    const change = measure.value(rank) - measure.value(current);
    return (measure.lowerIsWorse ? change < 0 : change > 0) ? rank : current;
  });
  const number = (rank, measure) => measure.format(measure.value(rank)) + measure.unit;
  const color = (value, measure) => {
    const [min, middle, max] = measure.range;
    const fraction = value < middle ? (value - min) / (middle - min) : (value - middle) / (max - middle);
    const weight = Math.floor(Math.max(0, Math.min(fraction, 1)) * 100);
    const [start, end] = value < middle ? [measure.low, measure.middle] : [measure.middle, measure.high];
    return 'color-mix(in srgb,' + end + ' ' + weight + '%,' + start + ')';
  };
  const segment = (phase, duration) => duration > 0
    ? '<span class="cluster-' + phase + '" style="width:' + (100 * duration / stepDuration) + '%"></span>' : '';
  const legendItem = ([phase, label]) => '<span><i class="cluster-' + phase + '" aria-hidden="true"></i>' + label + '</span>';

  function showConclusion() {
    const measure = isComparable() ? metrics.arrival : metrics.coverage;
    const problem = worst(ranks, measure);
    const incomplete = gaps.size;
    byId('cluster-result').dataset.comparable = String(isComparable());
    byId('cluster-status').textContent = (isComparable() ? ranks.length : ranks.length - incomplete) + ' / ' + ranks.length +
      (isComparable() ? ' 全局 Rank 可比' : ' 全局 Rank 完整');
    byId('cluster-attached').textContent = '目标训练进程 ' + ranks.length + ' / ' + ranks.length + ' 已附着';
    byId('cluster-result-title').textContent = isComparable()
      ? problem.node.name + ' 的 8 个 Rank 集中晚到'
      : '两处节点有采集缺口，' + incomplete + ' 个 Rank 未覆盖完整 Step';
    byId('cluster-result-note').textContent = isComparable()
      ? 'Rank ' + problem.rank + ' 比全组到达中位数晚 ' + (problem.arrival - median) + ' ms。切换指标查看 Host 下发与传输耗时的分布。'
      : '最差覆盖率 ' + number(problem, measure) + '（Rank ' + problem.rank + '）。Step ' + defaultStep + ' 可做全组通信对比。';
    byId('cluster-event').textContent = isComparable()
      ? 'AllReduce #12 · 128 Rank 同组 · 跨节点已对时' : '目标 Step 的实际采集区间';
    byId('cluster-legend').innerHTML = (isComparable()
      ? [['before', '到达前'], ['wait', '到齐前时差'], ['comm', '传输']]
      : [['recorded', '已采集'], ['gap', '未覆盖']]).map(legendItem).join('');
  }

  function renderScale() {
    const measure = metric();
    byId('cluster-metric-context').textContent = measure.description + ' · 机架和节点显示最差 Rank';
    const [min, middle, max] = measure.range;
    const middlePosition = 100 * (middle - min) / (max - min);
    byId('cluster-scale').style.background =
      'linear-gradient(90deg,' + measure.low + ',' + measure.middle + ' ' + middlePosition + '%,' + measure.high + ')';
    byId('cluster-scale-ticks').innerHTML = measure.range.map((value, index) =>
      '<span style="left:' + [0, middlePosition, 100][index] + '%">' + measure.format(value) + measure.unit + '</span>').join('');
  }

  function renderGrid() {
    const measure = metric();
    const label = (level, index) => level === 'rack' ? '机架 ' + rackNames[index] : nodes[index].name;
    const tile = (level, index, members, caption, active) => {
      const point = worst(members, measure);
      const title = level === 'rank' ? 'Rank ' + index : label(level, index);
      return '<button type="button" data-level="' + level + '" data-index="' + index + '" aria-pressed="' + active +
        '" title="' + title + ' · ' + measure.caption + ' ' + number(point, measure) +
        '" style="--rank-fill:' + color(measure.value(point), measure) + '"><span>' + caption +
        '</span><strong>' + number(point, measure) + '</strong></button>';
    };
    const nodeTile = (node, caption) => tile('node', node.index, memberRanks(node), caption, node === selected.node);
    if (scope === 'cluster') {
      grid.innerHTML = rackNames.map((name, rack) => '<div class="cluster-rack">' +
        tile('rack', rack, rackRanks(rack), '机架 ' + name, rack === selected.node.rack) +
        '<div class="cluster-rack-nodes">' + nodes.filter(node => node.rack === rack)
          .map(node => nodeTile(node, node.name.slice(5))).join('') + '</div></div>').join('');
    } else if (scope === 'rack') {
      grid.innerHTML = nodes.filter(node => node.rack === selected.node.rack)
        .map(node => nodeTile(node, node.name.slice(5))).join('');
    } else {
      grid.innerHTML = memberRanks(selected.node).map(rank =>
        tile('rank', rank.rank, [rank], 'R' + rank.rank, rank === selected)).join('');
    }
    const button = (level, index, text) => '<button type="button" data-level="' + level + '" data-index="' + index +
      '"' + (scope === level ? ' aria-current="location"' : '') + '>' + text + '</button>';
    nav.innerHTML = button('cluster', 0, '全组') +
      (scope === 'cluster' ? '' : button('rack', selected.node.rack, '机架 ' + rackNames[selected.node.rack])) +
      (scope === 'node' ? button('node', selected.node.index, selected.node.name) : '');
  }

  function renderTopology() {
    if (!window.HardwareTwin) return;
    const node = selected.node;
    const first = scope === 'cluster' ? 0 : scope === 'rack'
      ? node.rack * nodesPerRack * ranksPerNode : node.index * ranksPerNode;
    const shape = scope === 'cluster' ? [rackNames.length, nodesPerRack, 4, 2]
      : scope === 'rack' ? [1, nodesPerRack, 4, 2] : [1, 4, 2];
    const count = shape.reduce((product, width) => product * width, 1);
    const model = window.HardwareTwin.render({grid: shape, count, grain: 'die', selectionCleared: true, zoom: 1.1});
    topology.innerHTML = model.svg;
    const assemblyType = scope === 'cluster' ? 'rack' : 'server';
    for (const assembly of topology.querySelectorAll('[data-assembly]')) {
      const {assembly: type, rankStart} = assembly.dataset;
      const location = ranks[first + Number(rankStart)].node;
      const physicalName = type === 'rack' ? '机架 ' + rackNames[location.rack] : location.name;
      if (type === 'rack' || type === 'server') {
        assembly.querySelector('title').textContent = physicalName;
        const caption = assembly.querySelector('[data-engraving="' + type + '"]');
        if (caption) caption.textContent = physicalName;
      }
      for (const hit of assembly.querySelectorAll(':scope > [data-select-tier]')) {
        if (scope !== 'node' && type === assemblyType) {
          hit.dataset.drill = type === 'rack' ? 'rack' : 'node';
          hit.dataset.index = type === 'rack' ? location.rack : location.index;
          hit.setAttribute('aria-label', '展开' + physicalName);
          hit.removeAttribute('aria-pressed');
        } else {
          for (const attribute of ['role', 'tabindex', 'aria-label', 'aria-pressed']) hit.removeAttribute(attribute);
        }
      }
    }
    topology.querySelector('[data-assembly="cluster"] > [data-select-tier] text')?.remove();
    for (const chip of topology.querySelectorAll('[data-rank]')) {
      const rank = ranks[first + Number(chip.dataset.rank)];
      chip.dataset.rank = rank.rank;
      chip.querySelector('[data-engraving="rank"]').textContent = 'R' + rank.rank;
      if (scope === 'node') {
        chip.dataset.drill = 'rank';
        chip.dataset.index = rank.rank;
      } else {
        for (const attribute of ['role', 'tabindex', 'aria-pressed']) chip.removeAttribute(attribute);
      }
    }
  }

  function paintTopology() {
    const measure = metric();
    for (const chip of topology.querySelectorAll('[data-rank]')) {
      const rank = ranks[Number(chip.dataset.rank)];
      const summary = rank.node.name + ' · Rank ' + rank.rank + ' · ' + measure.caption + ' ' + number(rank, measure);
      chip.style.setProperty('--rank-fill', color(measure.value(rank), measure));
      chip.querySelector('title').textContent = summary;
      if (scope === 'node') {
        chip.setAttribute('aria-label', summary);
        chip.setAttribute('aria-pressed', String(rank === selected));
      }
    }
  }

  function renderTimeline() {
    const members = memberRanks(selected.node);
    const reference = ranks.find(rank => rank.node !== selected.node && rank.arrival === Math.round(median));
    const lanes = isComparable() && reference ? [reference, ...members] : members;
    byId('cluster-time-scope').textContent = selected.node.name + ' · Rank ' + members[0].rank + '–' + members.at(-1).rank;
    trackRows.innerHTML = lanes.map(rank => {
      const start = gaps.get(rank.rank) ?? 0;
      const bars = isComparable()
        ? segment('before', rank.arrival) + segment('wait', latest - rank.arrival) + segment('comm', rank.transfer)
        : segment('gap', start) + segment('recorded', stepDuration - start);
      const label = isComparable()
        ? rank.arrival + ' ms 到达，时差 ' + (latest - rank.arrival) + ' ms，传输 ' + rank.transfer.toFixed(1) + ' ms'
        : start === stepDuration ? '该 Step 无记录'
        : start + '–' + stepDuration + ' ms 已采集';
      const suffix = rank === reference ? '对照 · ' + rank.node.name : 'PID ' + rank.pid;
      return '<tr class="cluster-row" data-rank="' + rank.rank + '" data-selected="' + (rank === selected) +
        '"><th scope="row"><button class="cluster-rank-select" type="button" aria-pressed="' + (rank === selected) +
        '">Rank ' + rank.rank + ' · NPU ' + rank.device + '<small>' + suffix +
        '</small></button></th><td><div class="cluster-track" role="img" aria-label="' + label + '">' + bars + '</div></td></tr>';
    }).join('');
  }

  function renderSelection() {
    const rank = selected;
    byId('cluster-topology-rank').textContent = 'Rank ' + rank.rank + ' · ' + rank.node.name + ' · NPU ' + rank.device;
    const measures = isComparable() ? Object.values(metrics) : [metrics.coverage];
    byId('cluster-topology-detail').textContent = ['训练 PID ' + rank.pid,
      ...measures.map(measure => measure.caption + ' ' + number(rank, measure))].join(' · ');
  }

  function render({geometry = false} = {}) {
    if (geometry) renderTopology();
    paintTopology();
    renderScale();
    renderGrid();
    renderTimeline();
    renderSelection();
  }

  function choose(level, index) {
    const original = selected;
    const oldScope = scope;
    if (level === 'rank') {
      selected = ranks[index];
      if (selected.node !== original.node) scope = 'node';
    } else {
      scope = level;
      if (level === 'node') selected = worst(memberRanks(nodes[index]), metric());
      if (level === 'rack') selected = worst(rackRanks(index), metric());
    }
    const geometry = oldScope !== scope ||
      (scope === 'rack' && original.node.rack !== selected.node.rack) ||
      (scope === 'node' && original.node !== selected.node);
    render({geometry});
  }

  function showStep(next) {
    const geometry = scope !== 'cluster';
    step = next;
    const comparable = isComparable();
    const measure = comparable ? 'arrival' : 'coverage';
    metricSelect.value = measure;
    for (const option of metricSelect.options) option.disabled = !comparable && option.value !== 'coverage';
    scope = 'cluster';
    selected = worst(ranks, metrics[measure]);
    showConclusion();
    for (const button of stepButtons) button.setAttribute('aria-pressed', String(Number(button.dataset.clusterStep) === step));
    render({geometry});
  }

  for (const button of stepButtons) button.addEventListener('click', () => showStep(Number(button.dataset.clusterStep)));
  metricSelect.addEventListener('change', () => {
    paintTopology();
    renderScale();
    renderGrid();
  });
  function handleDrill(event) {
    const action = event.target.closest('[data-level], [data-drill]');
    if (!action) return;
    event.preventDefault();
    const level = action.dataset.level || action.dataset.drill;
    choose(level, Number(action.dataset.index));
    if (!action.isConnected) {
      const target = level === 'rank' ? grid.querySelector('[data-index="' + selected.rank + '"]') : nav.querySelector('[aria-current]');
      target?.focus({preventScroll: true});
    }
  }
  nav.addEventListener('click', handleDrill);
  grid.addEventListener('click', handleDrill);
  topology.addEventListener('click', handleDrill);
  topology.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') handleDrill(event);
  });
  trackRows.addEventListener('click', event => {
    const row = event.target.closest('[data-rank]');
    if (!row) return;
    choose('rank', Number(row.dataset.rank));
    trackRows.querySelector('[data-selected="true"] button')?.focus({preventScroll: true});
  });
  window.addEventListener('profiler-reset', () => showStep(defaultStep));
  showStep(defaultStep);
})();
