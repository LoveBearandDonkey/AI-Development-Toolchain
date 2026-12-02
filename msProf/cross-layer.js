(() => {
  'use strict';

  const get = id => document.getElementById(`cross-layer-${id}`);
  const panel = get('content');
  const source = get('source');
  const depth = get('depth');
  const showAll = get('show-all');
  const diagram = get('diagram');
  const plot = get('plot');
  const callsNode = get('calls');
  const windowEnd = 1200;
  const [timeX, timeY, laneX, laneY] = [275, 60, -82, 44];
  const timeAxisLength = Math.hypot(timeX, timeY);
  const perpendicularLaneLength = Math.abs(timeX * laneY - timeY * laneX) / timeAxisLength;
  const nodeRadius = 3.2;
  const nodeStrokeWidth = 1.5;
  const nodeOuterRadius = nodeRadius + nodeStrokeWidth / 2;
  const halfLaneWidth = nodeOuterRadius / perpendicularLaneLength;
  let diagramScale = 1;

  const layers = [
    { id: 'framework', title: '框架', note: 'PyTorch / Host' },
    { id: 'cann', title: 'CANN', note: 'ACL / Runtime' },
    { id: 'device', title: 'NPU 执行', note: '计算 / 通信 / 搬运' },
    { id: 'detail', title: '任务明细', note: 'AI Core / HCCL' },
    { id: 'output', title: '落盘', note: 'Timeline 预览' },
  ];
  const outputLayer = layers.length - 1;
  const artifactKinds = ['原始记录', 'Timeline', 'Summary', 'DB'];
  const artifacts = {
    torch: ['FRAMEWORK/ · PROF_*/', 'trace_view.json', 'kernel_details.csv', 'ascend_pytorch_profiler_{Rank_ID}.db'],
    cli: ['PROF_*/', 'msprof_*.json', 'op_summary_*.csv', 'msprof_*.db'],
  };

  const profiles = {
    torch: [
      { name: 'Level0', features: ['framework', 'task'], note: '框架算子与基础 NPU 任务。示例保留框架到设备的 async_npu 关联。' },
      { name: 'Level1', features: ['framework', 'task', 'acl', 'detail'], note: '增加 AscendCL、AI Core 指标与 HCCL 通信明细。' },
      { name: 'Level2', features: ['framework', 'task', 'acl', 'runtime', 'detail'], note: '在 Level1 基础上采集 Runtime 和 AI CPU 明细。本时间窗没有 AI CPU 事件。' },
    ],
    cli: [
      { name: 'l0', features: ['task', 'acl', 'runtime'], note: '采集下发与执行耗时。示例另开 AscendCL 和 Runtime，无框架 trace。' },
      { name: 'l1', features: ['task', 'acl', 'runtime', 'detail'], note: '增加算子基本信息。示例另开 AscendCL、Runtime、HCCL 和 task-based AI Core 采集。' },
      { name: 'l2', features: ['task', 'acl', 'runtime', 'detail', 'attr'], note: '增加算子属性。示例另开 AscendCL、Runtime、HCCL 和 task-based AI Core 采集。' },
    ],
  };

  const featureLayers = { framework: 0, acl: 1, runtime: 1, task: 2, detail: 3 };
  const featureLabels = { framework: 'PyTorch', acl: 'AscendCL', runtime: 'Runtime', task: 'NPU 任务', detail: '任务明细' };
  const timelineFeatures = ['framework', 'acl', 'runtime', 'task'];
  const makeEvent = (name, start, duration, lane, note = '') => ({ name, start, duration, lane, note });

  // Explicit associations for a single illustrative trace. Times are relative microseconds.
  const calls = [
    {
      id: 'matmul', name: 'MatMul', color: 'var(--lab-trace-matmul)', association: '1042', taskId: '601',
      events: {
        framework: makeEvent('aten::matmul', 140, 42, 0.43, 'Host 线程 2416'),
        acl: makeEvent('aclnnMatmul', 148, 31, 0.37),
        runtime: makeEvent('rtKernelLaunch', 169, 7, 0.78),
        task: makeEvent('MatMul', 230, 128, 0.36, 'Stream 3 · AI Core'),
        detail: makeEvent('AI Core PMU', 230, null, 0.41, 'Cube 利用率 72%'),
      },
      attr: 'transposeX1=false · transposeX2=true',
    },
    {
      id: 'attention', name: 'FlashAttention', color: 'var(--lab-trace-attention)', association: '1053', taskId: '615',
      events: {
        framework: makeEvent('npu::fusion_attention', 430, 74, 0.59, 'Host 线程 2416'),
        acl: makeEvent('aclnnFlashAttentionScore', 443, 56, 0.48),
        runtime: makeEvent('rtKernelLaunch', 484, 8, 0.86),
        task: makeEvent('FlashAttention', 518, 231, 0.36, 'Stream 3 · AI Core'),
        detail: makeEvent('AI Core PMU', 518, null, 0.42, 'Cube 利用率 84%'),
      },
    },
    {
      id: 'allreduce', name: 'AllReduce', color: 'var(--lab-trace-allreduce)', association: '1068',
      events: {
        framework: makeEvent('c10d::allreduce_', 754, 63, 0.37, 'Host 线程 2416'),
        acl: makeEvent('HcclAllReduce', 763, 43, 0.4),
        task: makeEvent('AllReduce', 829, 174, 0.68, 'Stream 7 · HCCL'),
        detail: makeEvent('HCCL 明细', 829, null, 0.68, '传输 123 µs · 等待 39 µs'),
      },
    },
    {
      id: 'memcpy', name: 'Memcpy', color: 'var(--lab-trace-memcpy)', association: '1080',
      events: {
        framework: makeEvent('aten::copy_', 1020, 32, 0.53, 'Host 线程 2416'),
        acl: makeEvent('aclrtMemcpyAsync', 1025, 18, 0.56),
        runtime: makeEvent('rtMemcpyAsync', 1031, 9, 0.88),
        task: makeEvent('MemcpyAsync', 1070, 45, 0.85, 'Stream 11 · 数据搬运'),
      },
    },
  ];

  const lastDepth = { torch: 2, cli: 1 };
  let captureSource = source.querySelector('input:checked').value;
  let selected = null;
  const svg = (tag, attrs = {}, content = '') => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
    if (content) node.textContent = content;
    return node;
  };

  const html = (tag, className = '', content = '') => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = content;
    return node;
  };

  function project(layer, fraction, lane) {
    const top = 18 + layer * 66 + (layer === outputLayer ? 23 : 0);
    return [185 + fraction * timeX + lane * laneX, top + fraction * timeY + lane * laneY];
  }

  function line(from, to, className) {
    return svg('line', { x1: from[0], y1: from[1], x2: to[0], y2: to[1], class: className });
  }

  function polygon(points, className) {
    return svg('polygon', { points: points.map(point => point.join(',')).join(' '), class: className });
  }

  function plane(index, available) {
    const layer = layers[index];
    const group = svg('g', { class: `cross-layer-plot-layer${available ? '' : ' is-missing'}`, 'data-layer': layer.id });
    const corners = [project(index, 0, 0), project(index, 1, 0), project(index, 1, 1), project(index, 0, 1)];
    group.append(polygon(corners, 'cross-layer-plot-plane'));
    for (let column = 1; column < 12; column++) {
      const fraction = column / 12;
      group.append(line(project(index, fraction, 0), project(index, fraction, 1), `cross-layer-plot-grid${column % 3 === 0 ? ' is-major' : ''}`));
    }
    const laneCount = index === outputLayer ? timelineFeatures.length : 5;
    for (let lane = 1; lane < laneCount; lane++) {
      group.append(line(project(index, 0, lane / laneCount), project(index, 1, lane / laneCount), 'cross-layer-plot-grid'));
    }
    const [x, y] = corners[3];
    group.append(svg('path', { d: `M 12 ${y + 5} H ${x - 7} L ${x} ${y}`, class: 'cross-layer-plot-guide' }));
    group.append(svg('text', { x: 12, y: y - 4, class: 'cross-layer-layer-title' }, layer.title));
    group.append(svg('text', { x: 12, y: y + 20, class: 'cross-layer-layer-note' }, available ? layer.note : '此档示例无数据'));
    return group;
  }

  function eventPoint(feature, event) {
    return project(featureLayers[feature], event.start / windowEnd, event.lane);
  }

  function relations(visible) {
    const links = [];
    if (visible.framework) links.push({ from: 'framework', to: 'task', kind: 'framework' });
    if (visible.acl) links.push({ from: 'acl', to: 'task', kind: 'device' });
    if (visible.detail) links.push({ from: 'task', to: 'detail', kind: 'detail' });
    return links;
  }

  function drawLink(call, events, relation) {
    const [x, y] = eventPoint(relation.from, events[relation.from]);
    const [targetX, targetY] = eventPoint(relation.to, events[relation.to]);
    const bend = relation.kind === 'framework' ? -29 : 0;
    const approach = 25;
    // Stop the arrow just outside the destination circle while preserving the curve tangent.
    const inset = 4.8 / Math.hypot(bend, approach);
    const endX = targetX + bend * inset;
    const endY = targetY - approach * inset;
    const d = `M ${x} ${y} C ${x + bend} ${y + approach} ${targetX + bend} ${targetY - approach} ${endX} ${endY}`;
    const className = `cross-layer-edge is-${relation.kind}${call === selected ? ' is-selected' : ''}`;
    return svg('path', {
      d, class: className, color: call.color, 'data-relation': relation.kind, 'marker-end': `url(#cross-layer-arrow-${call.id})`,
    });
  }

  function durationBar(call, event, layer, lane, className) {
    const bandStart = Math.max(0, Math.min(1 - 2 * halfLaneWidth, lane - halfLaneWidth));
    const [left, top] = project(layer, event.start / windowEnd, bandStart);
    // Project a rectangle from the layer's local coordinates, including its time-axis gradient.
    return svg('rect', {
      width: event.duration / windowEnd, height: 2 * halfLaneWidth,
      transform: `matrix(${timeX} ${timeY} ${laneX} ${laneY} ${left} ${top})`,
      fill: `url(#cross-layer-duration-${call.id})`, class: className,
    });
  }

  function drawEvent(call, feature, event) {
    const point = eventPoint(feature, event);
    const [x, y] = point;
    const group = svg('g', { 'data-call': call.id, style: `--call-color:${call.color}`, class: `cross-layer-plot-node${call === selected ? ' is-selected' : ''}` });
    const timing = event.duration === null ? `${event.start} µs` : `${event.start}–${event.start + event.duration} µs · 耗时 ${event.duration} µs`;
    group.append(svg('title', {}, `${featureLabels[feature]} · ${event.name} · ${timing}`));
    if (event.duration !== null) {
      const duration = event.duration / windowEnd;
      const laneShift = duration * timeAxisLength < 6 ? 0.12 : 0;
      const preferredLane = event.lane + laneShift;
      const barLane = preferredLane + halfLaneWidth <= 1 ? preferredLane : event.lane - laneShift;
      group.append(durationBar(call, event, featureLayers[feature], barLane, 'cross-layer-node-span'));
    }
    group.append(svg('circle', { cx: x, cy: y, r: 10, fill: 'transparent' }));
    group.append(svg('circle', { cx: x, cy: y, r: nodeRadius, 'stroke-width': nodeStrokeWidth, class: 'cross-layer-node-dot' }));
    if (call === selected) {
      const labelX = x + nodeOuterRadius + 8 / diagramScale;
      const label = svg('text', {
        x: labelX, y, 'dominant-baseline': 'central', class: 'cross-layer-node-label',
      }, event.name);
      if (event.duration !== null) {
        label.append(svg('tspan', { dx: 6, class: 'cross-layer-node-duration' }, `${event.duration} µs`));
      }
      group.append(label);
    }
    return group;
  }

  function drawTimeline(group, visibleCalls) {
    for (const [index, feature] of timelineFeatures.entries()) {
      const lane = (index + 0.5) / timelineFeatures.length;
      const [x, y] = project(outputLayer, 0, lane);
      const rowCalls = visibleCalls.filter(({ events }) => events[feature] && events[feature].duration !== null);
      group.append(svg('text', {
        x: x - 5, y, 'text-anchor': 'end', 'dominant-baseline': 'central',
        class: `cross-layer-timeline-label${rowCalls.length ? '' : ' is-missing'}`,
      }, featureLabels[feature]));
      for (const { call, events } of rowCalls) {
        const event = events[feature];
        const bar = durationBar(call, event, outputLayer, lane, 'cross-layer-timeline-bar');
        bar.setAttribute('data-call', call.id);
        bar.setAttribute('data-timeline-feature', feature);
        bar.append(svg('title', {}, `${event.name} · ${event.start}–${event.start + event.duration} µs · 耗时 ${event.duration} µs`));
        group.append(bar);
      }
    }
    for (let time = 0; time <= windowEnd; time += 300) {
      const [x, y] = project(outputLayer, time / windowEnd, 1);
      group.append(line([x, y], [x, y + 4], 'cross-layer-plot-guide'));
      group.append(svg('text', { x, y: y + 15, 'text-anchor': 'middle', class: 'cross-layer-axis' }, String(time)));
    }
    const [x, y] = project(outputLayer, 1, 1);
    group.append(svg('text', { x: x + 27, y: y + 15, class: 'cross-layer-axis' }, 'µs'));
  }

  function drawPlot(visibleCalls, visibleFeatures, active) {
    const scene = document.createDocumentFragment();
    for (let index = 0; index < outputLayer - 1; index++) {
      for (const [start, end] of [[[0, 1], [1, 1]], [[1, 0], [1, 1]]]) {
        scene.append(polygon([project(index, ...start), project(index, ...end), project(index + 1, ...end), project(index + 1, ...start)],
          `cross-layer-plot-side${start[0] === 0 ? ' is-front' : ''}`));
      }
    }
    layers.forEach((_, index) => {
      const layer = plane(index, index === outputLayer || visibleFeatures.some(feature => featureLayers[feature] === index));
      if (index === outputLayer) drawTimeline(layer, active ? [active] : visibleCalls);
      scene.append(layer);
    });

    // Draw the selected series last within each pass so parallel links remain readable.
    const ordered = visibleCalls.filter(item => item.call !== selected).concat(visibleCalls.filter(item => item.call === selected));
    for (const { call, events, links } of ordered) {
      links.forEach(link => scene.append(drawLink(call, events, link)));
    }
    for (const { call, events } of ordered) {
      Object.entries(events).forEach(([feature, event]) => scene.append(drawEvent(call, feature, event)));
    }
    plot.replaceChildren(scene);
  }

  function renderEvents(active, features) {
    if (!active) {
      get('active-name').textContent = '调用明细';
      get('selection').textContent = '选择一条调用链查看事件。';
      get('events').replaceChildren();
      return;
    }
    const { call, events, links } = active;
    get('active-name').textContent = call.name;
    const count = Object.keys(events).length;
    get('selection').textContent = `${count} 项记录 · ${links.length} 条关联 · 执行 ${call.events.task.duration} µs`;
    const rows = Object.entries(events).map(([feature, event]) => {
      const row = html('li');
      const label = html('div', 'cross-layer-event-label', featureLabels[feature]);
      const interval = event.duration === null ? event.start : `${event.start}–${event.start + event.duration}`;
      label.append(html('span', '', `${interval} µs`));
      row.append(label, html('code', '', event.name));
      const note = [event.note];
      if (feature === 'task' && links.some(link => link.kind === 'device')) note.push(`connectionId ${call.association}`);
      if (feature === 'task' && features.includes('attr')) note.push(call.attr ? `attr · ${call.attr}` : '示例无算子属性');
      if (feature === 'detail' && call.taskId) note.push(`globalTaskId ${call.taskId}`);
      const details = note.filter(Boolean).join(' · ');
      if (details) row.append(html('span', 'cross-layer-event-note', details));
      return row;
    });
    get('events').replaceChildren(...rows);
  }

  function render() {
    const { features, note } = profiles[captureSource][lastDepth[captureSource]];
    const trace = calls.map(call => {
      const events = Object.fromEntries(Object.entries(call.events).filter(([feature]) => features.includes(feature)));
      return { call, events, links: relations(events) };
    });
    const active = trace.find(item => item.call === selected);
    panel.classList.toggle('has-selection', Boolean(active));
    showAll.disabled = !active;
    if (!active) showAll.checked = true;
    drawPlot(showAll.checked ? trace : [active], features, active);
    renderEvents(active, features);
    get('capability').textContent = note;
    for (const button of callsNode.children) button.setAttribute('aria-pressed', String(button.dataset.call === selected?.id));
  }

  function populateLevels() {
    depth.replaceChildren(...profiles[captureSource].map((profile, index) => {
      const label = html('label');
      const input = html('input');
      input.type = 'radio';
      input.name = 'cross-layer-depth';
      input.value = index;
      input.checked = index === lastDepth[captureSource];
      label.append(input, html('span', '', profile.name));
      return label;
    }));
    get('artifacts').replaceChildren(...artifactKinds.map((kind, index) => {
      const item = html('div');
      item.append(html('dt', '', kind), html('dd', '', artifacts[captureSource][index]));
      return item;
    }));
    render();
  }

  function selectCall(event) {
    const node = event.target.closest('[data-call]');
    if (!node) return;
    const call = calls.find(item => item.id === node.dataset.call);
    selected = call === selected ? null : call;
    render();
  }

  callsNode.append(...calls.map(call => {
    const button = html('button');
    button.type = 'button';
    button.dataset.call = call.id;
    button.style.setProperty('--call-color', call.color);
    button.append(html('span', 'cross-layer-call-dot'), document.createTextNode(call.name),
      html('span', 'cross-layer-call-time', `${call.events.task.duration} µs`));
    return button;
  }));
  callsNode.addEventListener('click', selectCall);
  plot.addEventListener('click', selectCall);
  showAll.addEventListener('change', render);
  source.addEventListener('change', event => {
    captureSource = event.target.value;
    populateLevels();
  });
  depth.addEventListener('change', event => {
    lastDepth[captureSource] = Number(event.target.value);
    render();
  });
  const tracePaint = svg('defs');
  for (const call of calls) {
    const marker = svg('marker', {
      id: `cross-layer-arrow-${call.id}`, viewBox: '0 -4 8 8', refX: 8, refY: 0,
      markerWidth: 8, markerHeight: 8, markerUnits: 'userSpaceOnUse', orient: 'auto',
    });
    marker.append(svg('path', { d: 'M 0 -3.8 L 8 0 L 0 3.8 Z', fill: call.color }));
    const gradient = svg('linearGradient', { id: `cross-layer-duration-${call.id}` });
    gradient.append(
      svg('stop', { offset: '0%', 'stop-color': call.color, 'stop-opacity': 0.2 }),
      svg('stop', { offset: '100%', 'stop-color': call.color, 'stop-opacity': 0.72 }),
    );
    tracePaint.append(marker, gradient);
  }
  plot.before(tracePaint);
  get('call-count').textContent = `${calls.length} 条`;
  populateLevels();
  new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    const viewBox = diagram.viewBox.baseVal;
    const scale = Math.min(width / viewBox.width, height / viewBox.height);
    if (scale > 0 && scale !== diagramScale) {
      diagramScale = scale;
      render();
    }
  }).observe(diagram);
})();
