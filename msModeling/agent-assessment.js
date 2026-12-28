(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const preview = byId('assessment-preview');
  const agent = byId('assessment-agent');
  const toggle = byId('agent-toggle');
  const messages = byId('agent-messages');
  const input = byId('agent-input');
  const send = byId('agent-send');
  const embedded = new URLSearchParams(location.search).has('embedded') && parent !== window;
  const escape = value => String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const format = value => value == null ? '未提供' : value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });

  const sampleScript = 'vllm serve Qwen/Qwen3-0.6B --tensor-parallel-size 8';
  const samplePrompt = '请评估现网 vLLM 问答服务迁到自研卡的性能。现网输出吞吐用 9,000 token/s 作为示例对照，请先让我核对配置再运行。\n\n' + sampleScript;
  const fixture = { model: 'Qwen/Qwen3-0.6B', tp: 8, profile: 'ATLAS_350_425T', concurrency: 64, inputLength: 1024, outputLength: 256 };
  const plans = {
    A: { title: '任务 A · 迁移基线', groups: '1 组 × 8 卡', batch: 64, throughput: 7441.36, ttft: 455.50, tpot: 6.74 },
    B: { title: '任务 B · 分组复跑', groups: '2 组 × 4 卡', batch: 32, throughput: 18592.04, ttft: 57.12, tpot: 3.20 }
  };
  const state = {
    view: 'assessment', compareMode: 'metrics', report: 'A', phase: 'idle',
    settings: null, source: null, results: {}, previewOpen: false, activeCard: null, baselineOnly: false
  };
  const metricRows = [
    ['输出吞吐（token/s）', 'throughput'],
    ['平均 TTFT（ms）', 'ttft'],
    ['平均 TPOT（ms/token）', 'tpot']
  ];

  function setAgentOpen(open) {
    if (embedded && !open) {
      parent.postMessage({ type: 'msmodeling-agent-close' }, '*');
      return;
    }
    agent.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    (open ? input : toggle).focus();
  }

  function syncTheme() {
    agent.dataset.theme = getComputedStyle(document.documentElement).colorScheme.includes('dark') ? 'dark' : 'light';
  }

  function addMessage(role, text, card) {
    const message = document.createElement('div');
    message.className = 'wzh-chat-message ' + role;
    const content = document.createElement('div');
    content.className = 'wzh-chat-body-content';
    content.textContent = text;
    message.append(content);
    if (card) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'assessment-result-card';
      button.setAttribute('aria-controls', 'assessment-output');
      button.setAttribute('aria-expanded', 'false');
      button.innerHTML = '<span class="assessment-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 19V9m6 10V5m6 14v-7M3 21h18"/></svg></span>'
        + '<span class="assessment-card-copy"><strong>' + card.title + '</strong><small>' + card.description + '</small></span>'
        + '<span class="assessment-card-arrow" aria-hidden="true">›</span>';
      button.addEventListener('click', () => openOutput(card, button));
      message.append(button);
    }
    messages.insertBefore(message, messages.querySelector('.wzh-chat-action-list'));
    messages.scrollTop = messages.scrollHeight;
  }

  function renderAgentAction() {
    messages.querySelector('.wzh-chat-action-list')?.remove();
    const actions = {
      baseline: ['run-b', '确认并运行 B'],
      result: ['handoff', '选 B 做真机验证']
    };
    const action = actions[state.phase];
    if (!action) return;
    const container = document.createElement('div');
    container.className = 'wzh-chat-action-list';
    container.innerHTML = '<button class="primary" type="button" data-action="' + action[0] + '">' + action[1] + '</button>';
    messages.append(container);
    messages.scrollTop = messages.scrollHeight;
  }

  function readScript(text) {
    const line = text.split(/\r?\n/).find(part => /\bvllm\s+serve\s+/i.test(part));
    if (!line) return null;
    const model = line.match(/\bvllm\s+serve\s+(?:"([^"]+)"|'([^']+)'|([^\s]+))/i)?.slice(1).find(Boolean);
    const tp = Number(text.match(/--tensor-parallel-size(?:=|\s+)(\d+)(?=\s|$)/)?.[1]);
    if (!model || model.startsWith('-') || !Number.isSafeInteger(tp) || tp < 1) return null;
    return {
      model, tp, line,
      demoCommand: line.trim() === sampleScript,
      throughput: text.match(/现网(?:输出)?吞吐[^\d\r\n]*([0-9][0-9,，]*(?:\.\d+)?)\s*token\/s/i)?.[1]?.replace(/[,，]/g, '') ?? '',
      sampleReference: /示例对照/.test(text)
    };
  }

  function receive(text) {
    if (state.results.A || state.phase.startsWith('running')) {
      addMessage('ai', '当前迁移任务已经开始。你可以通过左侧页面查看配置、对比或单任务报告，再使用面板中的确认操作继续。');
      return;
    }
    const source = readScript(text);
    if (!source) {
      addMessage('ai', '请粘贴包含模型名和 --tensor-parallel-size 的 vLLM 部署命令，也可以点快捷指令填入示例。');
      return;
    }
    state.source = source;
    state.settings = {
      model: source.model, tp: source.tp, profile: source.demoCommand ? fixture.profile : '',
      concurrency: source.demoCommand ? fixture.concurrency : '',
      inputLength: source.demoCommand ? fixture.inputLength : '',
      outputLength: source.demoCommand ? fixture.outputLength : '',
      production: source.throughput, reference: source.sampleReference ? 'sample' : 'unverified'
    };
    state.phase = 'draft';
    setView('assessment');
    addMessage('ai', '已从脚本提取模型和张量并行度。请打开配置卡片，核对目标设备画像、负载和现网对照，再提交任务 A。现网吞吐只用于结果对照。', {
      title: '核对迁移配置', description: '部署脚本、设备画像、请求负载与现网对照', view: 'assessment'
    });
  }

  function setView(view) {
    state.view = view;
    render();
    preview.scrollTop = 0;
  }

  function openOutput({ view, section, baselineOnly = false }, card) {
    state.activeCard?.setAttribute('aria-expanded', 'false');
    state.activeCard = card ?? null;
    state.activeCard?.setAttribute('aria-expanded', 'true');
    state.previewOpen = true;
    state.baselineOnly = baselineOnly;
    setView(view);
    state.activeCard?.scrollIntoView({ block: 'nearest' });
    if (section) requestAnimationFrame(() => byId(section)?.scrollIntoView({ block: 'nearest' }));
  }

  function closeOutput(restoreFocus = true) {
    state.previewOpen = false;
    state.activeCard?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) state.activeCard?.focus();
    state.activeCard = null;
    render();
  }

  function heading(title, description, status = '') {
    return '<header class="assessment-heading"><div><h1>' + title + '</h1><p class="muted">' + description + '</p></div>'
      + (status ? '<span class="assessment-status">' + status + '</span>' : '') + '</header>';
  }

  function field(label, key, value, options = '') {
    return '<label><strong>' + label + '</strong><input name="' + key + '" value="' + escape(value) + '" ' + options + '></label>';
  }

  function renderAssessment() {
    const title = heading('仿真评估', '现网 vLLM 服务迁移到自研卡的性能评估。');
    if (state.phase === 'idle') {
      return title + '<section class="flow-panel assessment-summary"><h2>vLLM 部署迁移</h2>'
        + '<p class="muted">通过右上角 Agent 发送部署脚本，建立迁移基线并验证分组方案。</p></section>';
    }
    if (state.phase === 'runningA') return renderProgress();
    if (state.results.A) {
      return title + '<section class="flow-panel assessment-summary"><h2>任务 W21 · 迁移评估</h2>'
        + '<p class="muted">任务 A 已完成' + (state.results.B ? '，任务 B 已完成。' : '。')
        + '</p><div class="assessment-actions"><button type="button" data-action="comparison">查看任务对比</button></div></section>';
    }

    const config = state.settings;
    return title + '<form id="migration-config" class="flow-panel">'
      + '<div class="assessment-section-heading"><div><h2>任务 A · 基线配置</h2><p class="muted">模型和张量并行度来自脚本。请核对其余字段。</p></div>'
      + '<span class="assessment-status">待确认</span></div>'
      + '<pre class="assessment-code"><code>' + escape(state.source.line) + '</code></pre>'
      + '<div class="assessment-fields">'
      + field('模型', 'model', config.model, 'readonly')
      + field('张量并行度（TP）', 'tp', config.tp, 'readonly')
      + field('目标设备画像', 'profile', config.profile, 'required')
      + field('并发', 'concurrency', config.concurrency, 'type="number" min="1" step="1" required')
      + field('输入长度（tokens）', 'inputLength', config.inputLength, 'type="number" min="1" step="1" required')
      + field('输出长度（tokens）', 'outputLength', config.outputLength, 'type="number" min="1" step="1" required')
      + field('现网输出吞吐（token/s，可选）', 'production', config.production, 'type="number" min="0.01" step="any"')
      + '<label><strong>现网读数来源</strong><select name="reference">'
      + '<option value="unverified"' + (config.reference === 'unverified' ? ' selected' : '') + '>用户提供 · 口径待核对</option>'
      + '<option value="sample"' + (config.reference === 'sample' ? ' selected' : '') + '>示例假设</option></select></label></div>'
      + (state.phase === 'pending' ? '<p role="status" class="assessment-pending">配置已记录，等待对应的仿真结果。此原型仅为故事四的示例配置内置读数。</p>' : '')
      + '<div class="assessment-actions"><button class="primary" type="submit">确认并运行 A</button></div></form>';
  }

  function renderProgress() {
    const label = state.phase === 'runningA' ? '任务 A · 迁移基线' : '任务 B · 分组复跑';
    return '<section class="flow-panel assessment-summary" role="status"><h2>' + label + '正在运行</h2>'
      + '<progress class="assessment-progress" aria-label="' + label + '运行进度"></progress>'
      + '<p class="muted">演示运行。完成后，Agent 会在对话中提供任务对比卡片。</p></section>';
  }

  function summaryText() {
    const production = state.settings.production;
    const a = state.results.A;
    if (production === '') return '现网输出吞吐未提供。可先查看目标设备上的仿真结果，现网性能差额待核对。';
    const sample = state.settings.reference === 'sample';
    const gap = (a.throughput / Number(production) - 1) * 100;
    const text = Math.abs(gap) < 0.05 ? '与现网对照基本持平'
      : (gap < 0 ? '低约 ' : '高约 ') + format(Math.round(Math.abs(gap) * 10) / 10) + '%';
    return 'A 的输出吞吐' + text + '。' + (sample ? '现网值为示例假设。' : '现网采集口径仍需核对。');
  }

  function table(headers, rows) {
    return '<div class="assessment-table-wrap"><table class="assessment-table"><thead><tr>'
      + headers.map(item => '<th scope="col">' + item + '</th>').join('') + '</tr></thead><tbody>'
      + rows.map(([label, ...values]) => '<tr><th scope="row">' + label + '</th>'
        + values.map(value => '<td>' + value + '</td>').join('') + '</tr>').join('')
      + '</tbody></table></div>';
  }

  function taskHeader(run) {
    return '<button class="assessment-link cmp-card-title" type="button" data-action="report-' + run.id + '">'
      + run.title + '</button><small>目标设备仿真 · 示例</small>';
  }

  function renderComparison() {
    const a = state.results.A;
    const b = state.baselineOnly ? null : state.results.B;
    const runs = b ? [a, b] : [a];
    const production = state.settings.production;
    const reference = production === '' ? '等待读数' : state.settings.reference === 'sample' ? '示例假设' : '用户提供 · 口径待核对';
    const items = ['指标', '现网对照<small>' + reference + '</small>', ...runs.map(taskHeader)];
    const metrics = metricRows.map(([label, key]) => [label,
      key === 'throughput' && production !== '' ? format(Number(production)) : '未提供',
      ...runs.map(run => format(run[key]))]);
    const config = a.config;
    const parameters = [
      ['设备画像', '原集群 · 详情未提供', ...runs.map(() => escape(config.profile))],
      ['模型', '脚本声明 ' + escape(config.model), ...runs.map(() => escape(config.model))],
      ['卡分组', '脚本声明 TP ' + config.tp, ...runs.map(run => run.groups)],
      ['每实例批大小', '未提供', ...runs.map(run => run.batch)],
      ['并发 / 输入 / 输出', '实测口径未提供', ...runs.map(() => config.concurrency + ' / ' + config.inputLength + ' / ' + config.outputLength)]
    ];
    const mode = state.compareMode;
    const matrix = mode === 'metrics' ? table(items, metrics) : table(['配置', ...items.slice(1)], parameters);
    const summary = '<section class="flow-panel cmp-summary assessment-summary"><h2>'
      + (b ? '方案 B 的目标侧仿真表现领先' : '迁移基线已完成') + '</h2><p>' + summaryText() + '</p>'
      + (b ? '<p>同一目标设备和负载下，B 的输出吞吐为 A 的 <strong>' + (b.throughput / a.throughput).toFixed(2)
        + ' 倍</strong>，两项平均延迟均下降。</p>' : '') + '</section>';
    const basis = '<section class="flow-panel assessment-summary"><h2>对照口径</h2>'
      + '<p>模型与基线并行度来自部署脚本。现网实际负载、量化与读数采集方式未提供。现网设备与目标画像是本次迁移的不同条件。</p>'
      + (b ? '<p>A 与 B 使用相同目标设备和负载。本轮复跑变更为分组和联动的每实例批大小。</p>' : '') + '</section>';
    return heading('任务对比', 'W21 · vLLM 部署迁移') + summary
      + '<section class="flow-panel"><div class="assessment-section-heading assessment-compare-head"><div><h2>对比结果</h2>'
      + '<p class="muted">点击任务名称查看单任务评估报告。</p></div><div class="assessment-actions" role="group" aria-label="对比视图">'
      + '<button type="button" data-action="metrics" aria-pressed="' + (mode === 'metrics') + '">指标对比</button>'
      + '<button type="button" data-action="parameters" aria-pressed="' + (mode === 'parameters') + '">参数对比</button></div></div>'
      + matrix + '</section>' + basis
      + (state.phase === 'runningB' ? renderProgress() : '')
      + (!b && state.phase !== 'runningB' ? renderDraft() : '')
      + (b && state.phase === 'handoff' ? renderHandoff() : '');
  }

  function renderDraft() {
    return '<section class="flow-panel assessment-summary"><div class="assessment-section-heading"><h2>B · 拟复跑配置</h2>'
      + '<span class="assessment-status">' + (state.results.B ? '复跑已完成' : '草稿 · 待确认') + '</span></div>'
      + '<p>故事一的输入阶段 Trace 记录了 56 次 AllReduce，累计 48.507 ms。结合四卡组内直连的拓扑假设，建议验证两组 4 卡。</p>'
      + table(['配置', '任务 A', '拟提交 B'], [['卡分组', plans.A.groups, plans.B.groups], ['每实例批大小', 64, '32 · 随分组联动']])
      + '<p class="muted">总卡数、目标设备与工作负载沿用 A。'
      + (state.results.B ? '最新结果可通过任务 B 的对比卡片查看。' : '请在 Agent 面板确认复跑。') + '</p></section>';
  }

  function renderHandoff() {
    const config = state.results.B.config;
    return '<section id="migration-handoff" class="flow-panel assessment-summary"><div class="assessment-section-heading"><h2>真机验证交接单</h2>'
      + '<span class="assessment-status">已生成 · 待实测</span></div>'
      + '<p><strong>方案 B</strong> · ' + escape(config.profile) + ' · ' + escape(config.model)
      + ' · 两组 4 卡 · 每实例批大小 32</p><p>使用 ' + config.concurrency + ' 并发，输入 ' + config.inputLength + ' / 输出 '
      + config.outputLength + ' tokens。</p><p>复测输出吞吐、平均 TTFT、平均 TPOT。依据为 A/B 仿真结果和故事一的卡间通信 Trace。</p>'
      + '<div class="assessment-actions"><button type="button" data-action="report-A">查看 A 报告</button>'
      + '<button type="button" data-action="report-B">查看 B 报告</button></div></section>';
  }

  function renderReport() {
    const run = state.results[state.report];
    const config = run.config;
    const rows = metricRows.map(([label, key]) => [label, format(run[key])]);
    const facts = [['模型', config.model], ['目标设备', config.profile], ['卡分组', run.groups], ['每实例批大小', run.batch],
      ['请求负载', config.concurrency + ' 并发 · ' + config.inputLength + ' 输入 / ' + config.outputLength + ' 输出']];
    const diagnosis = run.id === 'A'
      ? '该次运行使用 8 卡一组。故事一的输入阶段通信 Trace 可用于解释下一步为何优先验证分组。'
      : '该次运行使用两组 4 卡，按组内直连设定复跑。真机验收需按本报告的设备配置和请求负载测量。';
    return '<div><button type="button" class="assessment-link" data-action="comparison">← 返回任务对比</button></div>'
      + heading('评估报告', run.title, '目标设备仿真 · 示例')
      + '<section class="flow-panel assessment-summary"><h2>仿真结论</h2><p>本次输出吞吐 <strong>'
      + format(run.throughput) + ' token/s</strong>，平均首字延迟 ' + format(run.ttft)
      + ' ms，平均每输出 token 延迟 ' + format(run.tpot) + ' ms/token。</p></section>'
      + '<section class="flow-panel assessment-summary"><h2>运行配置</h2><div class="assessment-facts">'
      + facts.map(([label, value]) => '<div class="assessment-fact"><small>' + label + '</small><strong>'
        + escape(value) + '</strong></div>').join('') + '</div></section>'
      + '<section class="flow-panel assessment-summary"><h2>结果明细</h2>' + table(['指标', '仿真读数'], rows) + '</section>'
      + '<section class="flow-panel assessment-summary"><h2>单点推理诊断</h2><p>' + diagnosis + '</p></section>';
  }

  function render() {
    const pages = { assessment: renderAssessment, comparison: renderComparison, report: renderReport };
    preview.innerHTML = '<article class="assessment-content">' + pages[state.view]() + '</article>';
    for (const tab of document.querySelectorAll('[data-view]')) {
      if (tab.dataset.view === state.view) tab.setAttribute('aria-current', 'step');
      else tab.removeAttribute('aria-current');
      tab.disabled = tab.dataset.view !== 'assessment' && !state.results.A;
    }
    renderAgentAction();
    byId('assessment-output-title').textContent = {
      assessment: '迁移配置', comparison: '任务对比', report: '评估报告 · 任务 ' + state.report
    }[state.view];
    if (embedded) {
      document.body.toggleAttribute('data-agent-preview', state.previewOpen);
      parent.postMessage({
        type: 'msmodeling-agent-view', active: state.previewOpen, view: state.view,
        hasResults: Boolean(state.results.A)
      }, '*');
    }
  }

  function finishRun(id) {
    state.results[id] = { id, ...plans[id], config: { ...state.settings } };
    state.phase = id === 'A' ? 'baseline' : 'result';
    state.report = id;
    state.compareMode = 'metrics';
    state.view = 'comparison';
    closeOutput(false);
    addMessage('ai', id === 'A'
      ? '任务 A 已完成。' + summaryText()
        + ' 建议用两组 4 卡复跑，批大小随分组调整为 32。可以先打开对比，查看依据和配置差异。'
      : '任务 B 已完成。B 在同一目标负载的仿真中吞吐更高，两项平均延迟更低，建议选 B 做真机验证。', {
      title: id === 'A' ? '现网与任务 A 对比' : '现网、任务 A 与任务 B 对比',
      description: id === 'A' ? '性能指标、口径核对和 B 的拟复跑配置' : '三个结果的对比，可下钻查看 A、B 的单任务报告',
      view: 'comparison', baselineOnly: id === 'A'
    });
  }

  function run(id) {
    state.phase = 'running' + id;
    setView(id === 'A' ? 'assessment' : 'comparison');
    setTimeout(() => finishRun(id), 1100);
  }

  function confirmBaseline(form) {
    const values = Object.fromEntries(new FormData(form));
    state.settings = { ...values, model: state.source.model, tp: state.source.tp, profile: values.profile.trim() };
    const matchesFixture = state.source.demoCommand
      && Object.entries(fixture).every(([key, value]) => String(state.settings[key]) === String(value));
    if (matchesFixture) {
      addMessage('user', '确认并运行 A。');
      addMessage('ai', '已提交任务 A。运行完成后，我会把结果和任务对比卡片发到这里。');
      run('A');
      return;
    }
    state.phase = 'pending';
    addMessage('ai', '这套配置已记录，等待对应的仿真结果。当前演示内置故事四示例配置的读数。');
    render();
  }

  function onAction(action) {
    if (action === 'report-A' || action === 'report-B') {
      state.report = action.slice(-1);
      setView('report');
      preview.querySelector('[data-action="comparison"]').focus();
    } else if (action === 'comparison') {
      const report = state.view === 'report' ? state.report : null;
      setView('comparison');
      if (report) preview.querySelector('[data-action="report-' + report + '"]').focus();
    } else if (action === 'metrics' || action === 'parameters') {
      state.compareMode = action;
      render();
      preview.querySelector('[data-action="' + action + '"]').focus();
    } else if (action === 'run-b' && state.phase === 'baseline') {
      addMessage('user', '确认按两组 4 卡和批大小 32 运行 B。');
      addMessage('ai', '已提交任务 B。完成后会更新任务对比。');
      run('B');
    } else if (action === 'handoff' && state.phase === 'result') {
      state.phase = 'handoff';
      closeOutput(false);
      addMessage('user', '选 B 做真机验证。');
      addMessage('ai', '已选定方案 B，真机验证交接单已生成。', {
        title: '真机验证交接单', description: '方案 B 的配置、仿真依据和真机复测项',
        view: 'comparison', section: 'migration-handoff'
      });
    }
  }

  if (embedded) {
    document.body.setAttribute('data-agent-embedded', '');
    setAgentOpen(true);
    window.addEventListener('message', event => {
      if (event.source !== parent) return;
      if (event.data?.type === 'msmodeling-agent-theme' && ['calc', 'chase'].includes(event.data.theme)) {
        document.documentElement.dataset.msTheme = event.data.theme;
        syncTheme();
      }
      if (event.data?.type === 'msmodeling-agent-navigate') {
        const view = event.data.view;
        if (view === 'assessment' || (['report', 'comparison'].includes(view) && state.results.A)) setView(view);
      }
    });
  }
  syncTheme();
  document.addEventListener('modeling:theme-change', syncTheme);
  toggle.addEventListener('click', () => setAgentOpen(agent.hidden));
  byId('agent-close').addEventListener('click', () => setAgentOpen(false));
  byId('assessment-output-close').addEventListener('click', () => closeOutput());
  input.addEventListener('input', () => { send.disabled = !input.value.trim(); });
  byId('migration-shortcut').addEventListener('click', () => {
    input.value = samplePrompt;
    send.disabled = false;
    input.focus();
  });
  byId('agent-form').addEventListener('submit', event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    send.disabled = true;
    addMessage('user', text);
    receive(text);
  });
  preview.addEventListener('submit', event => {
    if (event.target.id !== 'migration-config') return;
    event.preventDefault();
    confirmBaseline(event.target);
  });
  document.addEventListener('click', event => {
    const action = event.target.closest('button[data-action]')?.dataset.action;
    if (action) onAction(action);
    const view = event.target.closest('button[data-view]')?.dataset.view;
    if (view) setView(view);
  });
  render();
})();
