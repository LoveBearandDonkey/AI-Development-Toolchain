(() => {
  const scenes = {text: '文本生成', video: '视频生成', throughput: '吞吐优化'};
  const deployments = {
    mixed: ['混部 · 端到端', 'Prefill 和 Decode 在同一实例中执行，可按时延约束搜索吞吐。'],
    pd: ['分离 · 端到端', '在下方硬件环境中设置 Prefill 和 Decode 的每实例设备数，再比较实例配比。'],
    prefill: ['仅 P', '评估 Prefill 阶段，使用 TTFT 约束。'],
    decode: ['仅 D', '评估 Decode 阶段，使用 TPOT 约束。']
  };
  const metrics = {
    qps: ['QPS', 'req/s'], ttft: ['TTFT', 'ms'], tpot: ['TPOT', 'ms/token'],
    memory: ['单元显存', 'GiB']
  };
  const comparisonLabels = {qps: '请求吞吐', ttft: '平均首 token 时延', tpot: '平均后续生成时延', memory: '单元显存占用'};
  const precision = {
    BF16: [1, 1, 1], W8A8: [1.13, .88, .8], W8A8C8: [1.22, .79, .65], W4A8: [1.17, .83, .56]
  };
  const colors = {A: 'var(--modeling-env-a)', B: 'var(--modeling-env-b)', C: 'var(--modeling-env-c)'};
  function environmentColor(slot) {
    return colors[slot] || 'hsl(' + (activeSlots().indexOf(slot)*137.5 % 360) + ' 55% 45%)';
  }

  const layers = {qwen32: 64, qwen8: 36, distill32: 64, loopDemo: null};
  const modelIcons = {wan: '../pic/WAN%202.2.png', deepseek: '../pic/deepseek-32.svg', hunyuan: '../pic/hunyuan-video.png', glm:'assets/zai-logo.svg'};
  const videoModels = {
    'Wan2.2-T2V': {name: 'Wan2.2-T2V-A14B', id: 'Wan-AI/Wan2.2-T2V-A14B-Diffusers', icon: 'wan'},
    HunyuanVideo: {name: 'HunyuanVideo', id: 'tencent/HunyuanVideo', icon: 'hunyuan'}
  };
  const dtypeLabels = {float16: 'FP16', bfloat16: 'BF16', float32: 'FP32'};
  let comparisonOpen = false;
  let focusId = '';
  let referenceId = '';
  let numberSliders = [];
  const sliderPresets = {
    'optimizer-input': [1, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768],
    'optimizer-output': [1, 64, 128, 256, 512, 1024, 2048, 4096],
    'optimizer-concurrency': [1, 2, 4, 8, 16, 32, 64, 128, 256, 512],
    'prefix-hit': [0, 10, 25, 50, 75, 90, 99],
    qps: [0.1, 1, 2, 5, 10, 15, 20],
    ttft: [1, 250, 500, 1000, 1500, 2000, 3000, 5000],
    tpot: [1, 10, 20, 30, 50, 75, 100, 150],
    memory: [1, 16, 32, 48, 64, 96, 128, 192, 256]
  };
  let scatterRows = {};

  function defaultSimulation() {
    const common = () => ({mode: 'mixed', linear: 'DISABLED', attention: 'DISABLED', prefix: 0, loopIterations: 2, loopPolicy:'default',
      tp: [1, 2, 4, 8, 16], pp: [1], partitions: {}});
    return {text: {...common(), mode: 'prefill', numQueries: 32, queryLength: 2048, contextLength: 0, tp: [1]},
      throughput: {...common(), prefillDevices: 2, decodeDevices: 4}, video: {
      ...common(), videoModel: 'Wan2.2-T2V', height: 720, width: 1280, frames: 81, steps: 30,
      batchSize: 1, seqLen: 128, dtype: 'float16', useCfg: false, cfgParallel: false
    }};
  }

  function restoreSimulations(saved, savedModel) {
    const defaults = defaultSimulation();
    for (const [scene, cfg] of Object.entries(defaults)) {
      const old = saved?.[scene];
      if (!old) continue;
      Object.assign(cfg, old);
      if (old.linear === undefined && old.precision?.startsWith('W8A8')) cfg.linear = 'W8A8_DYNAMIC';
      if (old.linear === undefined && old.precision === 'W4A8') cfg.linear = 'W4A8_DYNAMIC';
      if (old.attention === undefined && old.precision === 'W8A8C8') cfg.attention = 'INT8';
      if (old.modelLayers && old.modelLayersSource === undefined) {
        cfg.modelLayersSource = old.modelId || (scene === 'video' ? videoModels[cfg.videoModel]?.id : MODELS[savedModel]?.id || MODELS.qwen32.id);
      }
      if (scene === 'text') {
        if (!['prefill', 'decode'].includes(cfg.mode)) cfg.mode = 'prefill';
        cfg.tp = cfg.tp.slice(0, 1);
        cfg.pp = cfg.pp.slice(0, 1);
      }
      if (scene === 'video' && old.resolution === '480p' && old.height === undefined) {
        cfg.height = 480;
        cfg.width = 832;
      }
    }
    return defaults;
  }

  function current() { return state.simulations[state.scenario]; }
  function isText() { return state.scenario === 'text'; }
  function isVideo() { return state.scenario === 'video'; }
  function isOptimizer() { return state.scenario === 'throughput'; }
  function modelSourceMode() { return current().modelSourceMode ?? (current().modelId ? 'custom' : 'builtin'); }
  function builtinModelId() { return isVideo() ? videoModels[current().videoModel]?.id || current().videoModel : MODELS[state.model].id; }
  function modelId() { return modelSourceMode() === 'custom' ? current().modelId || '' : builtinModelId(); }

  function isLoopModel() { return !isVideo() && modelId() === MODELS.loopDemo.id; }
  function modelMappings() {
    return [['text', MODELS], ['video', videoModels]].flatMap(([kind, presets]) =>
      Object.entries(presets).map(([key, {name, id, icon}]) => ({
        kind, key, name, id, icon, aliases: [...new Set([key, name, id.split('/').at(-1)])]
      })));
  }

  function findModel(source) {
    if (typeof source !== 'string') return undefined;
    const name = source.trim().replace(/[\\/]+$/, '').split(/[\\/]/).at(-1).toLowerCase();
    if (!name) return undefined;
    return modelMappings().find(preset => preset.aliases.some(alias => alias.toLowerCase() === name));
  }

  function useModelPreset(preset) {
    if (isVideo() && preset?.kind === 'video') current().videoModel = preset.key;
    if (!isVideo() && preset?.kind === 'text') state.model = preset.key;
  }

  function renderModelSource() {
    const custom = modelSourceMode() === 'custom';
    const builtin = $('builtin-model-source');
    builtin.hidden = custom;
    $('custom-model-source').hidden = !custom;
    const source = $('model-source');
    source.required = custom;
    source.setAttribute('aria-invalid', String(custom && !current().modelId));
    const selectedId = builtinModelId(), kind = isVideo() ? 'video' : 'text';
    builtin.innerHTML = modelMappings().filter(preset => preset.kind === kind).map(preset =>
      `<button type="button" data-model-preset="${esc(preset.key)}" aria-pressed="${preset.id === selectedId}">
       ${preset.icon ? `<img class="model-card-icon" src="${esc(modelIcons[preset.icon])}" alt="" width="32" height="32">` : ''}
       <span class="model-card-copy"><span>${esc(preset.name)}</span><small>可识别名称 ${esc(preset.aliases.join('、'))}</small></span>
      </button>`).join('');
  }
  function precisionLabel() {
    const {linear, attention, dtype} = current();
    return [isVideo() ? dtypeLabels[dtype] : modelSourceMode() === 'builtin' && linear === 'DISABLED' ? 'BF16' : '',
      linear !== 'DISABLED' ? linear : '', attention !== 'DISABLED' ? 'Attention ' + attention : ''
    ].filter(Boolean).join(' · ') || '模型默认精度';
  }
  function quantEffects() {
    const {linear, attention} = current();
    const key = linear.startsWith('W4A8') ? 'W4A8' : linear.startsWith('W8A8') || linear === 'FP8' ? 'W8A8' : 'BF16';
    return attention === 'DISABLED' ? precision[key] : precision.W8A8C8;
  }
  function phaseOnly() { return !isVideo() && ['prefill', 'decode'].includes(current().mode); }
  function targetFor(key) { return isOptimizer() ? state.targets[key] ?? null : null; }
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
  function layerCount() {
    const source = modelId();
    const {modelLayers, modelLayersSource} = current();
    return (modelLayersSource === source ? modelLayers : undefined) ?? layers[findModel(source)?.key];
  }
  function candidateLabel(row) {
    if (isVideo()) return 'Ulysses ' + row.ulysses + (current().cfgParallel ? ' × CFG 2' : '');
    const parallel = 'TP' + row.tp + ' × PP' + row.pp;
    return row.prefillDp ? parallel + ' · P DP' + row.prefillDp + ' / D DP' + row.dp : parallel + ' × DP' + row.dp;
  }
  function scenarioLabel() { return scenes[state.scenario]; }
  function workload() {
    const cfg = current();
    if (isVideo()) {
      const {width, height, frames, steps, batchSize, seqLen} = cfg;
      return {name: width + ' × ' + height + ' · ' + frames + ' 帧 · ' + steps + ' 步', width, height, frames, steps, batchSize, seqLen};
    }
    if (isText()) {
      const {numQueries, queryLength, contextLength} = cfg;
      return {name: deployments[cfg.mode][0], concurrency: numQueries, queryLength, contextLength,
        input: queryLength + contextLength, output: cfg.mode === 'decode' ? queryLength : 0};
    }
    const base = state.load === 'custom' ? state.customLoad : LOADS[state.load];
    return {name: base.name, input: cfg.inputLength === undefined ? base.input : cfg.inputLength,
      output: cfg.outputLength === undefined ? base.output : cfg.outputLength,
      concurrency: cfg.maxConcurrency === undefined ? base.concurrency : cfg.maxConcurrency};
  }

  function workloadLabel() {
    const load = workload();
    if (isVideo()) return load.name + ' · Batch ' + load.batchSize + ' · 提示词 ' + load.seqLen + ' tokens';
    if (isText()) return '请求数 ' + load.concurrency + ' · 新增 ' + load.queryLength + ' / 已有 ' + load.contextLength + ' tokens';
    return '输入 ' + load.input + ' / 输出 ' + load.output + ' tokens · 单实例并发上限 ' + (load.concurrency ?? '不限');
  }

  function partitionText(pp) {
    const total = layerCount();
    if (!total) return '';
    const each = Math.floor(total / pp);
    return Array.from({length: pp}, (_, i) => each + Number(i < total % pp)).join(', ');
  }

  function combinations(n) {
    const cfg = current();
    if (isVideo()) {
      const ulysses = n / (cfg.cfgParallel ? 2 : 1);
      return Number.isInteger(ulysses) && ulysses > 0 ? [{tp: 1, pp: 1, ulysses}] : [];
    }
    const ratio = cfg.mode === 'pd';
    if (ratio && cfg.prefillDevices + cfg.decodeDevices > n) return [];
    const sizes = ratio ? [cfg.prefillDevices, cfg.decodeDevices] : [n];
    return cfg.pp.flatMap(pp => cfg.tp.filter(tp => sizes.every(size => size % (tp * pp) === 0))
      .map(tp => {
        const partition = cfg.partitions[pp] || partitionText(pp);
        const [first, last = first] = sizes;
        return {tp, pp, dp: last / (tp * pp), ...(ratio && {prefillDp: first / (tp * pp)}),
          partition: partition ? partition.split(',').map(Number) : []};
      }));
  }

  function inputIssues() {
    const cfg = current();
    if (modelSourceMode() === 'custom' && !modelId()) return ['请填写模型 ID 或本地模型目录。'];
    if (isLoopModel() && (!Number.isInteger(cfg.loopIterations) || cfg.loopIterations < 1 || cfg.loopIterations > 16))
      return ['共享层循环次数须为 1–16 的整数。'];
    if(!isVideo()&&cfg.mode!=='decode'&&(!Number.isFinite(cfg.prefix)||cfg.prefix<0||cfg.prefix>99))return ['Prefix Cache命中率须为0–99%。'];
    const positive = value => Number.isInteger(value) && value > 0;
    if (isVideo()) {
      if (![cfg.batchSize, cfg.seqLen, cfg.height, cfg.width, cfg.frames, cfg.steps].every(positive))
        return ['请为视频尺寸、帧数、步数、Batch 和提示词长度填写正整数。'];
      return cfg.cfgParallel && activeSlots().some(slot => count(slot) % 2 !== 0)
        ? ['CFG 并行下，每套环境的设备数必须为偶数。'] : [];
    }
    if (isText() && (![cfg.numQueries, cfg.queryLength].every(positive) || !Number.isInteger(cfg.contextLength) || cfg.contextLength < 0))
      return ['请填写正整数请求数和新增 token 数，以及大于或等于 0 的已有上下文长度。'];
    if (isOptimizer()) {
      const {input, output, concurrency} = workload();
      if (![input, output].every(positive) || (concurrency !== null && !positive(concurrency)))
        return ['请输入正整数输入长度和输出长度。实例并发上限可留空或填写正整数。'];
      if (cfg.mode === 'prefill' && targetFor('ttft') === null) return ['请填写 Prefill 的 TTFT 上限。'];
      if (cfg.mode === 'decode' && targetFor('tpot') === null) return ['请填写 Decode 的 TPOT 上限。'];
      if (cfg.mode === 'pd' && ![cfg.prefillDevices, cfg.decodeDevices].every(positive))
        return ['请为 Prefill 和 Decode 单实例分别填写正整数设备数。'];
    }
    if (!cfg.tp.length || !cfg.pp.length) return ['请至少选择一个 TP 和一个 PP 尺寸。'];
    const total = layerCount();
    for (const pp of cfg.pp) {
      const text = cfg.partitions[pp];
      if (!text) continue;
      const values = text.split(',').map(Number);
      if (values.length !== pp || values.some(value => !Number.isInteger(value) || value < 1) ||
          (total && values.reduce((a, b) => a + b, 0) !== total)) {
        return ['PP ' + pp + ' 请填写 ' + pp + ' 个正整数，用逗号分隔' + (total ? '，层数合计 ' + total : '') + '。'];
      }
    }
    return activeSlots().filter(slot => !combinations(count(slot)).length).map(slot => {
      const devices = count(slot);
      const required = cfg.prefillDevices + cfg.decodeDevices;
      if (cfg.mode === 'pd' && required > devices) {
        return `环境 ${slot} 启用了 ${devices} 个设备单元，Prefill 和 Decode 各一个实例合计需要 ${required} 个。请增加设备单元数或调低每实例设备数。`;
      }
      return `环境 ${slot} 的设备配置与所选 TP × PP 范围没有匹配组合。请调整设备数或并行搜索范围。`;
    });
  }

  function parallelFields() {
    const cfg = current();
    if (isVideo()) return;
    const selectionType = isText() ? 'radio' : 'checkbox';
    $('parallel-title').textContent = '并行方案';
    const partitions = $('pp-partitions');
    const choicesRoot = $('parallel-choices');
    choicesRoot.innerHTML = [['tp', [1, 2, 4, 8, 16]], ['pp', [1, 2, 4]]].map(([kind, choices]) =>
      '<div class="parallel-choice-group" data-parallel-group="' + kind + '"><div class="demo-choices"><span>' + kind.toUpperCase() + (isText() ? ' 尺寸' : ' 搜索尺寸') + '</span>' +
      choices.map(n => '<label><input type="' + selectionType + '" name="parallel-' + kind + '" data-search="' + kind + '" value="' + n + '"' +
        (cfg[kind].includes(n) ? ' checked' : '') + '><span>' + n + '</span></label>').join('') + '</div></div>'
    ).join('');
    choicesRoot.querySelector('[data-parallel-group="pp"]').append(partitions);
    partitionFields();
  }

  function partitionFields() {
    const partitions = $('pp-partitions');
    const sizes = isOptimizer() ? current().pp.filter(pp => pp > 1) : [];
    partitions.hidden = sizes.length === 0;
    const totalLayers = sizes.length ? layerCount() : null;
    partitions.innerHTML = sizes.map(pp =>
      '<div class="field demo-partition"><label for="pp-layers-' + pp + '">PP ' + pp + ' 层分配</label>' +
      '<input type="text" id="pp-layers-' + pp + '" data-partition="' + pp + '" aria-describedby="pp-partitions-hint"' +
      ' placeholder="' + partitionText(pp) + '" value="' + esc(current().partitions[pp] || '') + '"></div>'
    ).join('') + (sizes.length ? '<p id="pp-partitions-hint" class="subtle">' +
      (totalLayers ? '共 ' + totalLayers + ' 层。' : '') + '留空时自动均分。</p>' : '');
  }

  function renderForm() {
    window.simulationTemplates?.refresh();
    const cfg = current(), video = isVideo(), optimizer = isOptimizer(), phase = phaseOnly();
    document.querySelectorAll('[data-scenario]').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.scenario === state.scenario)));
    $('deploy-field').hidden = $('throughput-workload').hidden = $('business-targets').hidden = !optimizer;
    $('disagg-phase').hidden = !optimizer;
    const instanceSettings = $('pd-instance-settings');
    (instanceSettings.closest('#pd-instance-group') || instanceSettings).hidden = !optimizer || cfg.mode !== 'pd';
    $('text-workload').hidden = !isText();
    $('text-parallel').hidden = $('prefix-field').hidden = video;
    $('video-workload').hidden = $('video-dtype-field').hidden = !video;
    const deployment = document.querySelector('.deployment-group');
    if (deployment) (deployment.closest('#config-deployment') || deployment).hidden = video;
    const textPhase = document.querySelector('[name="text-phase"]')?.closest('fieldset');
    if (textPhase) {
      textPhase.hidden = !isText();
      if (deployment && textPhase.parentElement !== deployment) deployment.append(textPhase);
    }
    const deployHint = $('deploy-hint');
    const scope = isText() ? textPhase : $('disagg-phase');
    if (scope && deployHint.parentElement !== scope) scope.append(deployHint);
    deployHint.textContent = deployments[cfg.mode][1];
    const choices = {'model-source-mode': modelSourceMode(), 'deploy-mode': phase ? (cfg.architecture||'disagg') : cfg.mode==='pd'?'disagg':'mixed', 'disagg-phase': phase?cfg.mode:'endtoend', 'text-phase': cfg.mode};
    for (const field of document.querySelectorAll('.demo-simulation input[type="radio"]')) {
      if (Object.hasOwn(choices, field.name)) field.checked = field.value === choices[field.name];
    }
    renderModelSource();
    const loopHost=$(isText()?'text-workload':'throughput-workload');
    const loopSettings = $('loop-settings');
    if ($('model-select').nextElementSibling !== loopSettings) $('model-select').after(loopSettings);
    const loadGrid = loopHost.querySelector('.task-input-grid');
    const prefixField = $('prefix-field');
    if (prefixField.parentElement !== loadGrid) loadGrid.append(prefixField);
    $('loop-settings').hidden = !isLoopModel();
    $('loop-iterations').disabled = !isLoopModel()||cfg.loopPolicy!=='fixed';
    $('loop-count-field').hidden=cfg.loopPolicy!=='fixed';
    const load = workload();
    const values = {...cfg, loopPolicy:cfg.loopPolicy||'default', inputLength: load.input, outputLength: load.output, maxConcurrency: load.concurrency};
    for (const field of document.querySelectorAll('.demo-simulation [data-setting]')) {
      const value = values[field.dataset.setting];
      if (field.type === 'checkbox') field.checked = Boolean(value);
      else if (field.type === 'radio') field.checked = field.value === value;
      else field.value = value ?? '';
    }
    const cfgParallel = document.querySelector('[data-setting="cfgParallel"]');
    cfgParallel.disabled = !cfg.useCfg;
    cfgParallel.closest('label').hidden = !cfg.useCfg;
    $('prefix-hit').value = cfg.prefix;
    $('prefix-hit').disabled = cfg.mode === 'decode';
    document.querySelectorAll('#target-fields > .field').forEach(field => {
      field.hidden = !activeMetrics().includes(field.querySelector('input[type="number"]').id);
    });
    parallelFields();
    syncFormStatus();
  }

  function bindNumberSliders(root) {
    numberSliders = numberSliders.filter(({field}) => field.isConnected);
    for (const field of root.querySelectorAll('input[data-slider-max], input[data-slider-budget], input[data-slider-presets]')) {
      const control = document.createElement('div');
      control.className = 'numeric task-slider';
      const track = document.createElement('div');
      const slider = document.createElement('input');
      slider.id = field.id + '-slider';
      slider.type = 'range';
      slider.min = field.dataset.sliderMin || field.min;
      slider.max = field.dataset.sliderMax || slider.min;
      slider.step = '1';
      slider.min = String(Math.ceil(Number(slider.min)||0));
      slider.setAttribute('aria-label', field.labels[0].textContent.trim() + '滑动调节');
      const presets = field.dataset.sliderPresets?.split(',').map(Number) ?? sliderPresets[field.id];
      const limits = document.createElement('div');
      limits.className = 'task-slider-limits';
      limits.setAttribute('aria-hidden', 'true');
      const minLabel = document.createElement('span'), maxLabel = document.createElement('span');
      if (presets) {
        slider.min = '0';
        slider.max = String(presets.length - 1);
        track.className = 'task-slider-preset-track';
        limits.classList.add('task-slider-ticks');
        const showOdd = ['optimizer-output', 'optimizer-concurrency', 'prefix-hit', 'qps'].includes(field.id);
        presets.forEach((value, index) => {
          const tick = document.createElement('span');
          const endpoint = index === 0 || index === presets.length - 1;
          tick.className = 'task-slider-tick';
          if (endpoint) tick.classList.add(index === 0 ? 'is-first' : 'is-last');
          if (endpoint || (index > 1 && index < presets.length - 2 && index % 2 === Number(showOdd))) {
            const label = document.createElement('span');
            label.textContent = field.id === 'prefix-hit' ? value + '%' : String(value);
            tick.append(label);
          }
          tick.style.left = `${index / (presets.length - 1) * 100}%`;
          limits.append(tick);
        });
      } else {
        minLabel.textContent = fmt(slider.min);
        limits.append(minLabel, maxLabel);
      }
      track.append(slider, limits);
      field.before(control);
      control.append(track, field);
      slider.addEventListener('input', () => {
        field.value = presets ? String(presets[Number(slider.value)]) : slider.value;
        field.dispatchEvent(new Event('input', {bubbles: true}));
      });
      numberSliders.push({field, slider, maxLabel, presets});
    }
  }

  function syncNumberSliders() {
    const counts = activeSlots().map(count);
    const budget = counts.length && counts.every(value => Number.isInteger(value) && value > 0)
      ? Math.min(...counts) : 0;
    for (const {field, slider, maxLabel, presets} of numberSliders) {
      if (presets) {
        const value = Number(field.value);
        const index = presets.reduce((nearest, preset, position) =>
          Math.abs(preset - value) < Math.abs(presets[nearest] - value) ? position : nearest, 0);
        slider.value = index;
        slider.disabled = field.disabled;
        slider.style.setProperty('--task-slider-fill', `${index / (presets.length - 1) * 100}%`);
        const spokenValue = field.value === '' ? '未设置' :
          `${field.value}${field.id === 'prefix-hit' ? '%' : ''}${presets[index] === value ? '' : '，手动输入'}`;
        slider.setAttribute('aria-valuetext', spokenValue);
        continue;
      }
      const min = Number(slider.min);
      if (field.dataset.sliderBudget) {
        const other = current()[field.dataset.sliderBudget];
        const available = budget - (Number.isInteger(other) && other > 0 ? other : 1);
        slider.max = String(Math.max(min, available));
        slider.disabled = available < min;
      }
      maxLabel.textContent = slider.disabled ? '设备不足' : fmt(slider.max);
      slider.value = field.value || slider.min;
      if (field.value === '') slider.setAttribute('aria-valuetext', '未设置');
      else if (Number(field.value) < min || Number(field.value) > Number(slider.max))
        slider.setAttribute('aria-valuetext', field.value + '，超出滑条范围');
      else slider.removeAttribute('aria-valuetext');
    }
  }

  function syncFormStatus() {
    const cfg = current();
    $('parallel-status').textContent = cfg.mode === 'pd' ? 'Prefill 和 Decode 分别按单实例设备数除以 TP × PP 推导 DP。'
      : 'DP 按每套环境的设备数除以 TP × PP 推导。';
    $('video-parallel-hint').textContent = cfg.cfgParallel ? '每套环境的设备数 = 2 × Ulysses。'
      : '每套环境的设备数 = Ulysses。';
    const edited = [cfg.inputLength, cfg.outputLength, cfg.maxConcurrency].some(value => value !== undefined);
    for (const button of document.querySelectorAll('[data-load]')) {
      button.setAttribute('aria-pressed', String(!edited && button.dataset.load === state.load));
    }
    $('prefix-value').value = current().mode === 'decode' ? '仅 Prefill 生效' : current().prefix + '%';
    syncNumberSliders();
    if($('prefix-hit-slider'))$('prefix-hit-slider').disabled=cfg.mode==='decode';
  }

  function applyLoadPreset(key) {
    state.load = key;
    delete current().inputLength;
    delete current().outputLength;
    delete current().maxConcurrency;
    renderForm();
    markChanged();
  }

  function bind() {
    const importField = $('model-config-file'), importStatus = $('model-import-status');
    const form = document.querySelector('#view-1 .task-sections');
    bindNumberSliders(form);
    form.addEventListener('click', event => {
      const option = event.target.closest('[data-model-preset]');
      if (option) {
        if (option.getAttribute('aria-pressed') === 'true') return;
        useModelPreset(findModel(option.dataset.modelPreset));
        importStatus.hidden = true;
        renderForm();
        markChanged();
        $('builtin-model-source').querySelector('[aria-pressed="true"]')?.focus();
        return;
      }
      const button = event.target.closest('[data-scenario]');
      if (!button || button.dataset.scenario === state.scenario) return;
      state.scenario = button.dataset.scenario;
      importStatus.hidden = true;
      renderForm();
      markChanged();
    });
    form.addEventListener('input', event => {
      const field = event.target, cfg = current();
      if (field.id === 'prefix-hit') cfg.prefix = Number(field.value);
      else if (field.dataset.setting && (field.type === 'number' || field.type === 'text')) {
        const key = field.dataset.setting;
        if (key === 'modelId') {
          const source = field.value.trim();
          cfg.modelId = source;
          useModelPreset(findModel(source));
          field.setAttribute('aria-invalid', String(!source));
          partitionFields();
          $('loop-settings').hidden = !isLoopModel();$('loop-iterations').disabled = !isLoopModel()||cfg.loopPolicy!=='fixed';
    $('loop-count-field').hidden=cfg.loopPolicy!=='fixed';
          importStatus.hidden = true;
        } else cfg[key] = field.value === '' ? null : Number(field.value);
      }
      else if (field.dataset.search) {
        const key = field.dataset.search;
        cfg[key] = Array.from(document.querySelectorAll('[data-search="' + key + '"]:checked'), el => Number(el.value));
        if (key === 'pp') partitionFields();
      } else if (field.dataset.partition) cfg.partitions[field.dataset.partition] = field.value.trim();
      else return;
      markChanged();
    });
    form.addEventListener('change', event => {
      const field = event.target, key = field.dataset.setting, cfg = current();
      if (field.matches('input[data-setting]:is([type="checkbox"], [type="radio"])')) {
        cfg[key] = field.type === 'checkbox' ? field.checked : field.value;
        if(key==='loopPolicy'&&field.value==='default')cfg.loopIterations=2;
        if (key === 'useCfg' && !field.checked) cfg.cfgParallel = false;
      } else if(field.name==='parallel-mode'){if(field.value==='auto'){cfg.customParallel={tp:[...cfg.tp],pp:[...cfg.pp]};}else if(cfg.customParallel){cfg.tp=[...cfg.customParallel.tp];cfg.pp=[...cfg.customParallel.pp];}cfg.parallelMode=field.value;parallelFields();
      } else if (field.name === 'model-source-mode') {
        cfg.modelSourceMode = field.value;
        importStatus.hidden = true;
      } else if (field.name === 'deploy-mode') {cfg.architecture=field.value;if(!phaseOnly())cfg.mode=field.value==='disagg'?'pd':'mixed';}
      else if (field.name === 'disagg-phase') {cfg.architecture??=cfg.mode==='mixed'?'mixed':'disagg';cfg.mode=field.value==='endtoend'?(cfg.architecture==='mixed'?'mixed':'pd'):field.value;}
      else if (field.name === 'text-phase') {
        cfg.mode = field.value;
        cfg.queryLength = cfg.mode === 'decode' ? 1 : 2048;
        cfg.contextLength = cfg.mode === 'decode' ? 4096 : 0;
      }
      else return;
      renderForm();
      markChanged();
    });
    $('import-model').addEventListener('click', () => importField.click());
    importField.addEventListener('change', async () => {
      const file = importField.files[0];
      if (!file) return;
      importField.value = '';
      importStatus.hidden = false;
      try {
        const config = JSON.parse(await file.text());
        const source = [config?.model_id, config?._name_or_path, config?.model_name, config?.model]
          .find(value => typeof value === 'string' && value.trim())?.trim();
        if (!source) throw new Error('配置中缺少模型 ID 或目录。');
        const preset = findModel(source);
        if (preset?.kind === 'video') state.scenario = 'video';
        else if (preset?.kind === 'text' && isVideo()) state.scenario = 'text';
        const usePresetId = preset && (source.toLowerCase() === preset.id.toLowerCase() || !/[\\/]/.test(source));
        const layers = Number.isInteger(config.num_hidden_layers) && config.num_hidden_layers > 0 ? config.num_hidden_layers : undefined;
        const cfg = current();
        cfg.modelSourceMode = usePresetId ? 'builtin' : 'custom';
        if (!usePresetId) cfg.modelId = source;
        useModelPreset(preset);
        cfg.modelLayers = layers;
        cfg.modelLayersSource = layers ? modelId() : undefined;
        renderForm();
        markChanged();
        importStatus.dataset.kind = 'success';
        const sourceStatus = usePresetId ? '已选中内置模型 ' + preset.name + '，模型 ID 为 ' : '已填入自定义模型来源 ';
        importStatus.textContent = sourceStatus + modelId() + '。' +
          (layers && !isVideo() ? '已读取 ' + layers + ' 层供吞吐优化的 PP 层分配使用。' : '');
      } catch (error) {
        importStatus.dataset.kind = 'error';
        importStatus.textContent = error instanceof SyntaxError ? '文件不是有效的 JSON 配置。' : error.message;
      }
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
    new ResizeObserver(resizeScatter).observe($('scatter'));
    $('video-results').addEventListener('click', event => {
      const button = event.target.closest('[data-video-slot]');
      if (button) selectCandidate(button.dataset.videoSlot);
    });
  }

  function adjustBaseline(values, row) {
    const cfg = current(), load = workload();
    const [qps, ttft, tpot, memory] = values;
    const [speed, latency, footprint] = quantEffects();
    // Estimate repeated compute and per-pass KV cache separately from shared weights.
    const passes = isLoopModel() && Number.isInteger(cfg.loopIterations) && cfg.loopIterations > 0 ? cfg.loopIterations : 1;
    const computeScale = passes;
    const memoryScale = 1 + .2 * (passes - 1);
    const layerShare = row.partition.length && layerCount() ? Math.max(...row.partition) / layerCount() : 1 / row.pp;
    const hit = cfg.mode === 'decode' ? 0 : cfg.prefix / 100;
    const modeScale = cfg.mode === 'pd' ? [1.16, .81, .89] : [1, 1, 1];
    return {
      qps: +(qps * speed * (1 + hit * .25) * modeScale[0] / computeScale / (1 + (row.pp - 1) * .12)).toFixed(2),
      ttft: Math.round(ttft * computeScale * latency * (1 - hit * .68) * modeScale[1] * (1 + (row.pp - 1) * .08)),
      tpot: +(tpot * computeScale * latency * modeScale[2] * (1 + (row.pp - 1) * .10)).toFixed(1),
      memory: +(memory * memoryScale * footprint * (.24 + layerShare * .76) *
        (load.output > 512 ? 1.06 : 1)).toFixed(1)
    };
  }

  function deploymentLabel() {
    const cfg = current();
    return phaseOnly() && isOptimizer()
      ? (cfg.architecture === 'mixed' ? '混部 · ' : '分离 · ') + deployments[cfg.mode][0]
      : deployments[cfg.mode][0];
  }

  function summaryLabels() {
    const cfg = current();
    return [
      scenarioLabel(), modelName() + ' · ' + precisionLabel(),
      ...(isLoopModel() ? [cfg.loopPolicy==='fixed'?'循环 '+cfg.loopIterations+' 次':'循环策略 · 默认'] : []),
      ...(isVideo()
        ? [cfg.cfgParallel ? 'Ulysses + CFG 并行' : 'Ulysses 并行']
        : [deploymentLabel(), ...(cfg.mode === 'decode' ? [] : ['Prefix Cache ' + cfg.prefix + '%']),
          'TP ' + cfg.tp.join('/') + ' · PP ' + cfg.pp.join('/')])
    ];
  }

  function parameterLabels() {
    const cfg = current(), load = workload();
    const labels = [['model-id', modelId()], ['quantize-linear-action', cfg.linear], ['quantize-attention-action', cfg.attention]];
    if(isLoopModel())labels.push(['loop-iterations',cfg.loopIterations]);
    if (isVideo()) {
      labels.push(['batch-size', cfg.batchSize], ['seq-len', cfg.seqLen], ['height', cfg.height], ['width', cfg.width],
        ['frame-num', cfg.frames], ['sample-step', cfg.steps], ['dtype', cfg.dtype]);
      if (cfg.useCfg) labels.push(['use-cfg', true]);
      if (cfg.cfgParallel) labels.push(['cfg-parallel', true]);
    } else if (isText()) {
      labels.push(['num-queries', cfg.numQueries], ['query-length', cfg.queryLength], ['context-length', cfg.contextLength],
        [cfg.mode, true], ['tp-size', cfg.tp[0]], ['pp-size', cfg.pp[0]]);
      if (cfg.mode !== 'decode') labels.push(['prefix-cache-hit-rate', cfg.prefix / 100]);
    } else {
      labels.push(['input-length', load.input], ['output-length', load.output], ['max-concurrency', load.concurrency],
        ['tp-sizes', cfg.tp.join(' ')], ['pp-sizes', cfg.pp.join(' ')],
        ...(activeMetrics().filter(key => key === 'ttft' || key === 'tpot').map(key => [key + '-limit', targetFor(key)])));
      const partitions = cfg.pp.filter(pp => cfg.partitions[pp])
        .map(pp => cfg.partitions[pp].split(',').map(Number));
      if (partitions.length) labels.push(['pp-layer-partitions', JSON.stringify(partitions)]);
      if (phaseOnly()) labels.push(['disagg', true]);
      if (cfg.mode === 'pd') labels.push(['enable-optimize-prefill-decode-ratio', true],
        ['prefill-devices-per-instance', cfg.prefillDevices], ['decode-devices-per-instance', cfg.decodeDevices]);
      if (cfg.mode !== 'decode') labels.push(['prefix-cache-hit-rate', cfg.prefix / 100]);
    }
    return labels.filter(([, value]) => value !== null && value !== undefined);
  }

  function deviceParams(slot) {
    const value = [['device', envProfile(slot).name], ['num-devices', count(slot)]];
    const [config] = combinations(count(slot));
    if (isVideo() && config) value.push(['ulysses-size', config.ulysses]);
    if (isText() && config) value.push(['dp-size', config.dp]);
    return value;
  }

  function conclusionMetric(row, key) {
    const value = row.values[key], limit = row.limits[key];
    const digits = key === 'qps' ? 2 : 1;
    const unit = metrics[key][1];
    const label = {qps: '请求吞吐', ttft: '平均 TTFT', tpot: '平均 TPOT', memory: '单元显存'}[key];
    const hasLimit = limit != null;
    const state = !hasLimit ? 'no-target' : row.failed[key] ? 'misses-target' : 'meets-target';
    const scale = Math.max(value, limit ?? 0) * 1.12;
    const businessTarget = targetFor(key);
    const targetLabel = key === 'memory' && (businessTarget === null || limit < businessTarget) ? '设备上限' : '目标';
    return `<article class="demo-conclusion-metric ${state}" data-conclusion-metric="${key}">
      <div class="demo-conclusion-metric-head"><h3>${label}</h3></div>
      <div class="demo-conclusion-metric-value">
        <span><strong>${fmt(value, digits)}</strong> ${unit}</span>
        ${hasLimit ? `<span class="demo-conclusion-target" title="${targetLabel}">${key === 'qps' ? '≥' : '≤'} ${fmt(limit, digits)} ${unit}</span>`
          : '<span class="demo-conclusion-target">未设目标</span>'}
      </div>
      ${hasLimit ? `<div class="demo-conclusion-track" aria-hidden="true"
        style="--actual:${value / scale * 100}%;--limit:${limit / scale * 100}%"><i></i><b></b></div>` : ''}
    </article>`;
  }

  function renderConclusion(list) {
    const best = list.find(row => row.feasible);
    const focus = best || list[0];
    const config = current();
    const mode = deployments[config.mode][0];
    const deploymentMode = phaseOnly() && isOptimizer() ? 'PD 分离 · ' + mode : mode;
    const unit = {card: '张卡', die: 'die'}[grain(focus.slot)] || '个设备单元';
    const deployment = [
      ['硬件环境', `${environmentName(focus.slot)} · ${count(focus.slot)} ${unit}`],
      ['仿真设置', `${deploymentMode} · ${precisionLabel()}`],
      ['方案编号', focus.id],
    ];
    const keys = activeMetrics();
    $('simulation-conclusion').innerHTML = `<div class="demo-comparison-banner${best ? '' : ' no-pass'}">
      <div class="demo-conclusion-copy">
        <h2>${best ? `<span>${esc(candidateLabel(best))}</span>${RECOMMENDATION_BADGE}` : '暂无满足全部目标的方案'}</h2>
        ${best ? '' : `<p class="demo-conclusion-note">当前展示 ${esc(candidateLabel(focus))}</p>`}
        <dl class="demo-conclusion-config">${deployment.map(([label, value]) =>
          `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>
        <div class="demo-conclusion-actions">
          <button type="button" class="primary" data-apply-plan="${focus.id}" aria-label="应用实验计划，候选 ${focus.id}">应用实验计划</button>
          ${list.length > 1 ? '<button type="button" id="open-comparison" class="secondary">对比</button>' : ''}
        </div>
      </div>
      <div class="demo-conclusion-metrics${keys.length === 2 ? ' phase' : ''}" aria-label="考核指标与目标">
        ${keys.map(key => conclusionMetric(focus, key)).join('')}
      </div>
      </div>`;
  }

  function relativeDifference(value, baseline) {
    if (baseline <= 0) return '';
    const percent = Math.abs(value - baseline) / baseline * 100;
    return percent > 0 && percent < .1 ? '&lt;0.1%' : `${fmt(percent)}%`;
  }

  function scatterHighlight(list, key) {
    const [first, second] = list;
    if (!first?.feasible) return '';
    let comparison = '';
    if (second?.feasible) {
      const best = first.values[key], next = second.values[key];
      const percent = relativeDifference(best, next);
      const runnerUp = `第二名（${esc(second.id)}）`;
      comparison = best === next ? `与${runnerUp}持平`
        : percent ? `优于${runnerUp} ${percent}` : `${runnerUp}指标为 0`;
    }
    return `<div class="demo-scatter-highlight"><strong>${esc(first.id)}</strong>
      <small>最佳方案${comparison ? ` | ${comparison}` : ''}</small></div>`;
  }

  function throughputComparison(focus, reference) {
    const target = targetFor('qps');
    const plans = [reference, focus];
    const scale = Math.max(target, ...plans.map(row => row.values.qps)) * 1.16;
    const bars = plans.map(row => `<div class="demo-summary-bar" style="--series:${environmentColor(row.slot)};--bar:${row.values.qps / scale * 100}%">
      <div class="demo-summary-bar-label"><span>${row.id} · ${candidateLabel(row)}</span><strong>${fmt(row.values.qps, 2)} 请求/秒</strong></div>
      <div class="demo-summary-bar-track" aria-hidden="true"><i></i></div></div>`).join('');
    return `<section class="demo-summary-card" aria-labelledby="demo-throughput-title"${target === null ? '' : ` data-has-target style="--target:${target / scale * 100}%"`}>
      <h3 id="demo-throughput-title">同负载请求吞吐</h3>${target === null ? '' : `<p>最低目标 ${fmt(target, 2)} 请求/秒 · 虚线标记</p>`}${bars}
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
        ${row.limits[key] == null ? '' : `<small class="${failed ? 'metric-failed' : 'metric-passed'}">${failed ? '未达标' : '达标'}</small>`}</td>`;
    };
    const focusColumn = ' class="demo-focus-column"';
    const body = activeMetrics().map(key => {
      const unit = key === 'qps' ? '请求/秒' : metrics[key][1];
      const digits = key === 'qps' ? 2 : 1;
      const target = targetFor(key);
      const threshold = target !== null ? `${key === 'qps' ? '≥' : '≤'} ${fmt(target, digits)} ${unit}` : key === 'memory' ? '按设备容量检查' : '';
      const difference = metricDifference(focus, reference, key);
      const modifier = key === 'qps' ? difference.value : -difference.value;
      const direction = modifier > 0 ? 'metric-passed' : modifier < 0 ? 'metric-failed' : '';
      const percent = relativeDifference(focus.values[key], reference.values[key]);
      const relative = percent ? ` · ${difference.value > 0 ? '+' : '−'}${percent}` : '';
      const delta = difference.value === 0 ? '<td>持平</td>' : `<td><strong class="${direction}">${difference.text}</strong><small>${unit}${relative}</small></td>`;
      return `<tr><th scope="row">${comparisonLabels[key]}<small>${threshold || unit}</small></th>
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

  function renderScatterPlot(list, xKey, yKey, width, height) {
    const phase = yKey === 'memory';
    const [xLabel, xUnit] = metrics[xKey], [yLabel, yUnit] = metrics[yKey];
    const xLimit = targetFor(xKey), yLimit = targetFor(yKey);
    const xValues = list.map(row => row.values[xKey]);
    const xLow = Math.min(...xValues), xHigh = Math.max(...xValues);
    const padding = (xHigh - xLow || xHigh || 1) * .08;
    const xMin = Math.max(0, xLow - padding), xMax = xHigh + padding;
    const yMax = (Math.max(yLimit ?? 0, ...list.map(row => row.values[yKey])) || 1) * 1.18;
    const compact = width < 440;
    const left = compact ? 44 : 52, right = width - (compact ? 16 : 24);
    const top = 28, bottom = height - 43;
    const labelSize = compact ? 9 : 10;
    const x = value => left + (value - xMin) / (xMax - xMin) * (right - left);
    const y = value => bottom - value / yMax * (bottom - top);
    const xTarget = x(Math.min(xMax, Math.max(xMin, xLimit ?? xMax)));
    const yTarget = y(yLimit ?? (phase ? yMax : 0));
    const xLimitVisible = xLimit !== null && xLimit >= xMin && xLimit <= xMax;
    const grid = [0, .25, .5, .75, 1].map(tick =>
      `<path d="M${left} ${y(yMax * tick)}H${right}" class="demo-gridline"/>` +
      `<text x="${left - 8}" y="${y(yMax * tick) + 4}" text-anchor="end">${fmt(yMax * tick, 1)}</text>`
    ).join('');
    const rawStep = (xMax - xMin) / Math.max(2, Math.min(8, Math.floor((right - left) / 64)));
    const magnitude = 10 ** Math.floor(Math.log10(rawStep));
    const tickStep = ([1, 2, 2.5, 5].find(step => step >= rawStep / magnitude) ?? 10) * magnitude;
    const digits = Math.max(0, 1 - Math.floor(Math.log10(tickStep)));
    let xTicks = '';
    for (let tick = Math.ceil(xMin / tickStep); tick <= Math.floor(xMax / tickStep); tick++) {
      const value = tick * tickStep;
      xTicks += `<text x="${x(value)}" y="${bottom + 16}" text-anchor="middle">${fmt(value, digits)}</text>`;
    }
    const dots = list.map((row, index) => ({row, rank: index + 1}))
      .sort((a,b) => Number(a.row.id === state.selected) - Number(b.row.id === state.selected))
      .map(({row, rank}) => {
        const selected = row.id === state.selected;
        const xValue = row.values[xKey], yValue = row.values[yKey];
        const inTargetZone = (xLimit === null || xValue <= xLimit) &&
          (yLimit === null || (phase ? yValue <= yLimit : yValue >= yLimit));
        const color = inTargetZone ? environmentColor(row.slot) : 'var(--msds-ink-tertiary, #777)';
        const idLines = row.id.split(/(?<=-)/);
        const longestLine = Math.max(...idLines.map(line => line.length));
        const halfWidth = longestLine * labelSize * .34, halfHeight = (idLines.length + .3) * labelSize / 2;
        const radius = Math.max(labelSize + 1, Math.ceil(Math.hypot(halfWidth, halfHeight)) + 1);
        const badgeOffset = (radius + 3) * Math.SQRT1_2;
        const idLabel = idLines.map((line, index) =>
          `<tspan x="0" y="${(index - (idLines.length - 1) / 2) * labelSize}">${esc(line)}</tspan>`).join('');
        const label = `第 ${rank} 名 · ${row.id} · ${candidateLabel(row)} · ${fmt(row.values[xKey])} ${xUnit}` +
          ` · ${fmt(row.values[yKey], 2)} ${yUnit} · ${fmt(row.values.memory)} GiB · ${row.source}` +
          ` · ${row.feasible ? '达标' : row.reasons.join('、')}`;
        return `<g data-dot="${row.id}" data-rank="${rank}" role="button" tabindex="0" aria-pressed="${selected}"
          aria-label="${esc(label)}" transform="translate(${x(xValue)} ${y(yValue)})" style="color:${row.feasible ? 'var(--modeling-chart-on-fill)' : color}">
          <title>${esc(label)}</title><circle r="${radius + 5}" fill="transparent"/>
          ${selected ? `<circle class="demo-dot-selection" r="${radius + 4.5}" fill="${color}" opacity=".22"/>` : ''}
          <circle class="demo-dot-focus" r="${radius + 5}" aria-hidden="true"/>
          <circle class="demo-dot-outline" r="${radius + 1.75}" aria-hidden="true"/>
          <circle r="${radius}" fill="${row.feasible ? color : 'var(--surface-1)'}" stroke="${color}" stroke-width="1.5"/>
          <text class="demo-dot-id" style="font-size:${labelSize}px" aria-hidden="true">${idLabel}</text>
          ${rank === 1 && row.feasible ? `<use class="demo-dot-recommendation" href="#simulation-recommendation-icon" x="${badgeOffset - 8}" y="${-badgeOffset - 8}" width="16" height="16" aria-hidden="true"/>` : ''}</g>`;
      }).join('');
    return `
      ${xLimit !== null || yLimit !== null ? `<rect x="${left}" y="${phase ? yTarget : top}" width="${xTarget - left}" height="${phase ? bottom - yTarget : yTarget - top}" fill="var(--modeling-success-fill)"/>` : ''}
      ${grid}${xTicks}<path d="${xLimitVisible ? `M${xTarget} ${top}V${bottom}` : ''}${yLimit === null ? '' : `M${left} ${yTarget}H${right}`}" class="demo-threshold"/>
      <text x="${left}" y="16">${yLabel} / ${yUnit}</text><text x="${right}" y="${height - 7}" text-anchor="end">${xLabel} / ${xUnit}</text>
      ${dots}`;
  }

  function resizeScatter() {
    const scatter = $('scatter');
    const plots = Array.from(scatter.querySelectorAll('[data-scatter-metric]'), plot => [plot, plot.clientWidth]);
    for (const [plot, width] of plots) {
      if (width <= 76 || plot.viewBox.baseVal.width === width) continue;
      const focused = plot.contains(document.activeElement) ? document.activeElement.dataset.dot : null;
      const height = plot.height.baseVal.value;
      const xKey = plot.dataset.scatterMetric;
      const yKey = phaseOnly() ? 'memory' : 'qps';
      plot.setAttribute('viewBox', `0 0 ${width} ${height}`);
      plot.innerHTML = renderScatterPlot(scatterRows[xKey], xKey, yKey, width, height);
      if (focused) plot.querySelector(`[data-dot="${focused}"]`)?.focus({preventScroll: true});
    }
  }

  function renderScatter(list) {
    const phase = phaseOnly();
    const horizontal = phase ? [current().mode === 'prefill' ? 'ttft' : 'tpot'] : ['ttft', 'tpot'];
    const yKey = phase ? 'memory' : 'qps';
    scatterRows = Object.fromEntries(horizontal.map(key => [key, [...list].sort((a, b) =>
      Number(b.feasible) - Number(a.feasible) || a.values[key] - b.values[key])]));
    const charts = horizontal.map(xKey => `<figure class="demo-scatter-figure">
      <figcaption>${comparisonLabels[yKey]}与${comparisonLabels[xKey]}</figcaption>
      ${scatterHighlight(scatterRows[xKey], xKey)}
      <svg class="demo-scatter" height="260" data-scatter-metric="${xKey}" aria-label="${metrics[yKey][0]} 与 ${metrics[xKey][0]} 的候选分布"></svg>
      </figure>`);
    $('scatter').innerHTML = '<h2 class="scatter-title" id="scatter-title">仿真评分</h2><div class="demo-scatter-grid' + (phase ? ' single' : '') + '">' +
      charts.join('') +
      '</div><div class="demo-legend">' +
      activeSlots().map(slot => '<span><i style="--swatch:' + environmentColor(slot) + '"></i>环境 ' + slot + '</span>').join('') +
      (list.some(row => row.feasible) ? '<span><svg class="demo-legend-recommendation" viewBox="0 0 20 20" aria-hidden="true"><use href="#simulation-recommendation-icon"/></svg> 达标候选第 1 名 · 按各图横轴指标</span>' : '') +
      '<span>灰色空心点 · 合适区外</span><span>彩色空心点 · 其他约束未达标</span>' +
      (activeMetrics().some(key => key !== 'memory' && targetFor(key) !== null) || (phase && targetFor('memory') !== null)
        ? '<span>虚线 · 业务门槛</span>' : '') +
      '</div>';
    resizeScatter();
  }

  function renderPD(row) {
    const panel = $('pd-results');
    panel.hidden = current().mode !== 'pd';
    if (panel.hidden || !row) return;
    const cfg = current();
    panel.innerHTML = '<h2>PD 配比 · ' + row.id + '</h2><div class="demo-kpis">' +
      [['Prefill 单实例', cfg.prefillDevices + ' 个设备单元', fmt(row.values.ttft) + ' ms TTFT'],
       ['Decode 单实例', cfg.decodeDevices + ' 个设备单元', fmt(row.values.tpot) + ' ms/token TPOT'],
       ['请求吞吐', fmt(row.values.qps, 2) + ' req/s', '设备预算 ' + count(row.slot) + ' 个单元']].map(([name, value, note]) =>
      '<div><span>' + name + '</span><strong>' + value + '</strong><small>' + note + '</small></div>').join('') + '</div>';
  }

  function videoStats(row) {
    const {steps, frames, height, width, videoModel, batchSize, seqLen} = current();
    const [speed,, footprint] = quantEffects();
    const load = frames / 81 * height * width / (720 * 1280) * batchSize;
    const hardware = {A: 1, B: 1.19, C: 1.48}[presetForEnvironment(row.slot)] ?? 1;
    const model = videoModel.startsWith('Wan') ? 1 : 1.19;
    const denoise = 70 * steps / 30 * load * hardware * model / (speed * Math.sqrt(row.ulysses));
    const phases = [['提示词编码', 1.8 * hardware * seqLen / 128], ['DiT 去噪', denoise], ['VAE 解码', 5.8 * load * hardware]];
    const duration = phases.reduce((sum, [, seconds]) => sum + seconds, 0);
    const memory = (46 * model * footprint / row.ulysses + 11 * load);
    return {phases, duration, memory};
  }

  function renderVideo(list, row) {
    const {phases, duration, memory} = row.video;
    $('video-results').innerHTML = '<div class="demo-card-head"><h2>视频生成 · ' + row.id + '</h2><span>仿真结果结果</span></div>' +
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
    const scenario = scenarioLabel();
    $('search-loading').querySelector('strong').textContent = '正在准备' + scenario + '任务';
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

  window.simulationDemo = {resetReportView(){comparisonOpen=false;focusId=referenceId='';},activeMetrics, adjustBaseline, applyLoadPreset, bind, bindNumberSliders, candidateLabel, combinations, current,
    defaultSimulation, deploymentLabel, deviceParams, inputIssues, isLoopModel, isOptimizer, isText, isVideo, modelId, modelSourceMode, parameterLabels, phaseOnly, precisionLabel,
    rankingMetric, rankingReason, renderForm, renderResult, restoreSimulations, summaryLabels, syncFormStatus, syncNumberSliders, targetFor, videoStats, workload, workloadLabel};
})();
