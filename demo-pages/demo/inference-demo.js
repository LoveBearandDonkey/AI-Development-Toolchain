/* The VS Code inference demo starts with the assessment's default model and goals. */
window.MS_INFERENCE_DEMO = (() => {
  const title = 'msModeling · 推理性能仿真';
  const page = 'msModeling/部署方案评估.html';
  const profileId = 'ATLAS_800_A3_752T_128G_DIE';
  const environment = {
    schema: 'msmodeling-hardware-workbench/v1',
    source: {
      base_profile: profileId, interconnect_profile: 'custom', mode: 'custom',
      scope: 'local worktree snapshot', captured_on: '2026-11-20', needs_calibration: true,
      note: 'Built-in efficiency, host-link and static-cost values may also require calibration.',
    },
    device_profile: {
      name: 'CUSTOM_' + profileId, vendor: 'HUAWEI',
      compute_efficiency: 0.7, memory_size_bytes: 64 * 1024 ** 3,
      memory_bandwidth_bytes_ps: 1.6 * 1024 ** 4, memory_efficiency: 0.6,
      host_bandwidth_bytes_ps: 70e9, host_latency_s: 5e-6, host_transfer_efficiency: 0.8,
      mma_ops: {float32: 99.5e12, bfloat16: 353.9e12, float16: 376e12, int8: 752e12},
      gp_ops: {float32: 11e12, bfloat16: 22e12, float16: 22e12},
      static_cost: {mma_op_cost_s: 0.0000049999999999999996, gp_op_cost_s: 2e-6, comm_op_cost_s: 0.000009999999999999999},
      comm_grid: {
        shape: [2, 2, 2, 2], rank_order: 'row-major',
        topologies: [[196e9, 5.5e-6], [196e9, 5e-7], [224e9, 2e-7], [50e9, 1e-6]]
          .map(([bandwidth_bytes_ps, latency_s], start_dim) => ({
            start_dim, bandwidth_bytes_ps, latency_s, comm_efficiency: 0.7, type: 'CLOS',
          })),
      },
    },
    deployment: {num_devices: 16, granularity: 'die', rank_preview: 'one rank per modeled unit; illustrative'},
    editor_constraints: {
      active_rank_limit: 16, custom_grid_follows_rank_count: true, max_grid_dimensions: 4,
      max_grid_dimension_size: 1024, max_grid_capacity: 65536, efficiency_interval: '(0,1]',
      note: 'Editor limits are not universal backend limits.',
    },
  };
  const hash = '#assessment=' + encodeURIComponent(JSON.stringify({
    slot: 'A', task: null, step: 3, capacityLoad: null, environment,
  }));
  const url = 'https://lovebearanddonkey.github.io/AI-Development-Toolchain/' + encodeURI(page) + hash;
  const frameUrl = 'vendor/msmodeling/' + encodeURI(page) + hash;
  const question = '请对 Qwen/Qwen3-32B 做推理性能仿真，在默认「吞吐优化」场景下比较 Atlas 800 A3（16 个 die，使用自定义互连画像）与 Atlas 850（8 个设备单元）的部署方案。\n\n采用 PD 混部，关闭 Linear 和 Attention／KV Cache 量化（BF16），Prefix Cache 命中率 0%。标准问答负载为输入 2048 tokens、输出 256 tokens、单实例并发上限 32。搜索 TP 1／2／4／8／16，PP 固定为 1，按各环境可用设备数确定 DP。\n\n先筛选满足平均 TTFT ≤ 1500 ms、平均 TPOT ≤ 55 ms/token、QPS ≥ 2 req/s、单元显存峰值 ≤ 128 GiB 且不超过设备实际容量的候选，再按吞吐排序。请比较候选的取舍，并给出值得上真机验证的方案。';
  const paragraphs = [
    ['先统一比较口径', '本轮围绕 Qwen3-32B 的混部服务做吞吐选型。固定 BF16、2048 输入、256 输出、单实例并发上限 32 和 0% Prefix Cache 命中率。在这组约束下，TTFT 反映请求进入服务后到首个 token 的等待，TPOT 反映流式生成阶段的速度，QPS 反映整套部署的请求产出。每项指标都要在同一负载下解读。'],
    ['设备容量先于吞吐排序', 'A3 环境把 16 个 die 作为建模单元，相当于 8 张物理卡。它的单 die 显存上限是 64 GiB，因此即使业务允许 128 GiB，也要以设备容量为硬约束。Atlas 850 使用 8 个建模单元。比较这两套环境时先确认设备粒度，再检查每个候选的权重、KV Cache 和运行时占用，避免把单元显存和整机资源混在一起。'],
    ['较小的 TP 可以留出更多副本', '当 PP 固定为 1 时，较小的 TP 把更少的设备分给每个实例，通常可以安排更多 DP 副本。这样能减少每个实例的集合通信并提升并发承载，但单个设备需存放更多权重和 KV Cache，长输入或高并发时更容易碰到显存瓶颈。即使 QPS 较高，任何一个延迟或容量约束没有满足，该候选也应退出推荐排序。'],
    ['较大的 TP 要核对通信和副本数', '增加 TP 能把更多工作和权重分散到不同设备，留出显存空间，并可能缩短单请求的计算时间。同时，每个实例占用更多设备，DP 副本变少，跨设备同步也可能抵消一部分收益。A3 的自定义网格包含不同带宽和延迟的层级，比较高 TP 方案时，应核对 Rank 分组和互连层级，并在真机上观察集合通信、排队和调度开销。'],
    ['平均指标过线之后，再量稳定性', '表中指标来自部署评估页的构造仿真。优先选择满足全部约束且 QPS 靠前的候选，再留一个相邻 TP 或另一套硬件上的达标候选。接着固定模型权重、输入输出长度和请求序列，先记录基线，再扫描服务并发上限。每档同时看 QPS、平均与 P99 延迟、显存峰值和错误率，确认吞吐提升时仍留有稳定运行余量。'],
    ['真机实验先保持变量可追溯', '记录模型版本、引擎和驱动版本、设备映射、并行配置、预热与采样窗口。先复跑基线，再逐项改动运行参数，保留每轮配置与报告。若新方案在同负载下超过延迟阈值、出现显存不足或吞吐提升难以复现，可回到已验证的基线，再根据瓶颈调整候选。'],
  ];
  const headers = ['候选', '并行配置', 'QPS (req/s)', 'TTFT (ms)', 'TPOT (ms/token)', '显存 (GiB)', '约束结果'];
  // Recorded from the initial assessment for the question above.
  const historyCandidates = [
    ['B4', 4, 2, 3.2, 810, 36, 76, true],
    ['A4', 4, 4, 2.6, 1050, 44, 47, true],
    ['B8', 8, 1, 2.45, 760, 48, 58, true],
    ['A8', 8, 2, 2.25, 920, 52, 35, true],
    ['A16', 16, 1, 2.1, 850, 50, 29, true],
    ['B1', 1, 8, 4.3, 1950, 68, 270, false],
    ['B2', 2, 4, 3.8, 1580, 58, 148, false],
    ['A1', 1, 16, 3.4, 2200, 72, 148, false],
    ['A2', 2, 8, 3, 1650, 59, 82, false],
  ].map(([id, tp, dp, qps, ttft, tpot, memory, feasible]) => ({
    id, slot: id[0], tp, pp: 1, dp, values: {qps, ttft, tpot, memory}, feasible,
  }));
  const fmt = (n, digits = 1) => Number.isFinite(n) ? n.toFixed(digits).replace(/\.?0+$/, '') : '—';
  const planStart = '请基于 msModeling 实验计划';

  function answer(candidates, esc) {
    const cells = candidates?.map(({id, slot, tp, pp, dp, values, feasible}) => [
      id + ' · ' + (slot === 'A' ? 'A3' : '850'), 'TP' + tp + ' / PP' + pp + ' / DP' + dp,
      fmt(values.qps, 2), fmt(values.ttft), fmt(values.tpot), fmt(values.memory), feasible ? '达标' : '未达标',
    ]);
    const table = cells?.length ? `<div class="chat-table-scroll" role="region" aria-label="候选方案对比" tabindex="0"><table><thead><tr>${headers.map(col => `<th scope="col">${col}</th>`).join('')}</tr></thead><tbody>${cells.map(row => `<tr>${row.map((cell, index) => index === 0 ? `<th scope="row">${esc(cell)}</th>` : `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '';
    const lines = cells?.length ? [headers, headers.map(() => '---'), ...cells]
      .map(row => '| ' + row.join(' | ') + ' |').join('\n') : '';
    const best = candidates?.find(candidate => candidate.feasible);
    const summary = best ? `本轮 ${candidates.length} 个候选中有 ${candidates.filter(candidate => candidate.feasible).length} 个达标。优先验证 ${best.id}，其 QPS 为 ${fmt(best.values.qps, 2)} req/s，平均 TTFT 为 ${fmt(best.values.ttft)} ms，平均 TPOT 为 ${fmt(best.values.tpot)} ms/token。` : '';
    const label = '打开部署方案评估';
    return {
      html: paragraphs.map(([heading, body]) => `<p><strong>${heading}。</strong>${body}</p>`).join('') +
        (summary ? `<p>${esc(summary)}</p>` : '') + table + `<p><a href="${esc(url)}" data-action="inference-view" aria-controls="editorContent"><span class="codicon codicon-link" aria-hidden="true"></span>${label}</a></p>`,
      copyText: [...paragraphs.map(([heading, body]) => `**${heading}。**${body}`), summary, lines, `[${label}](${url})`].filter(Boolean).join('\n\n'),
    };
  }

  function formatPlan(plan, {apply=false}={}) {
    if (plan?.kind !== 'experiment_plan_not_executed' || !plan.candidate || !plan.environment?.deployment || !plan.workload) return '';
    if (apply) return `${planStart}「${plan.candidate.id}」应用以下配置，并展示修改的 Diff。\n\n${JSON.stringify(plan,null,2)}`;
    const {candidate, environment, workload, simulation, targets} = plan;
    const {device_profile: device, deployment} = environment;
    const parallel = `TP=${candidate.tp}、PP=${candidate.pp}、DP=${candidate.dp}`;
    const tuning = candidate.tuning ? `\n沿用已选寻优参数 ${JSON.stringify(candidate.tuning)}。` : '';
    const memory = device?.memory_size_bytes ? `，单元容量 ${fmt(device.memory_size_bytes / 1024 ** 3)} GiB` : '';
    const grid = device?.comm_grid?.shape?.join(' × ');
    const limits = [
      ['qps', 'QPS ≥ ', 'req/s'], ['ttft', '平均 TTFT ≤ ', 'ms'],
      ['tpot', '平均 TPOT ≤ ', 'ms/token'], ['memory', '单元显存峰值 ≤ ', 'GiB'],
    ].filter(([key]) => targets?.[key] != null)
      .map(([key, label, unit]) => `${label}${targets[key]} ${unit}`).join('，');
    return `${planStart}「${candidate.id}」制定真机寻优方案。\n\n模型 ${plan.model}，软件栈 ${plan.stack}。环境 ${device?.name || '待确认'}，使用 ${deployment.num_devices} 个${deployment.granularity === 'die' ? ' die' : '设备单元'}${memory}${grid ? '，互连网格 ' + grid : ''}。\n部署从 ${parallel} 起步${candidate.layers?.length ? '，PP 层分配 ' + candidate.layers.join(' / ') : ''}。${simulation ? `部署模式 ${({mixed:'PD 混部',pd:'PD 配比'})[simulation.mode] || simulation.mode}，Linear 量化 ${simulation.linear === 'DISABLED' ? '关闭' : simulation.linear}，Attention／KV Cache 量化 ${simulation.attention === 'DISABLED' ? '关闭' : simulation.attention}，Prefix Cache 命中率 ${simulation.prefix}%。` : ''}\n同负载使用输入 ${workload.input} tokens、输出 ${workload.output} tokens，并发上限从 ${workload.concurrency ?? '当前部署值'} 起步。${tuning}\n\n请先固定模型、引擎和设备映射，预热并记录基线。保持请求序列和测量窗口一致，以当前配置为锚点扫描并发上限和批调度参数，每次只调整一类参数。按 ${limits || '当前业务约束'} 筛选${memory ? '，显存也必须满足设备实际容量' : ''}。同时记录 P99 TTFT／TPOT、错误率与持续运行稳定性。为优胜配置给出同负载复测、运行记录和回退条件。`;
  }

  return {title, url, frameUrl, hash, question, answer, formatPlan, history: esc => answer(historyCandidates, esc),
    isQuestion: value => value === question, isPlan: value => value.startsWith(planStart)};
})();
