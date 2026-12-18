window.captureReport = ({version}) => {
  const {plans, runs, tib, budget, options, candidates, command, group, files} = window.CaptureScenario;
  const [initial, baseline, selected] = plans;
  const first = version === 1, compare = version === 2;
  const p = first ? initial : selected;
  const pct = (p.total/budget*100).toFixed(1);
  const number = n=>n.toLocaleString('en-US');
  const span = t=>t.delay+'–'+t.end+' 秒';
  const covered = runs.filter(r=>p.tiers.every(t=>t.delay<=r.start && r.start+r.elapsed/1000<=t.end));
  const table = (headers,rows)=>`<div class="scroll"><table><thead><tr>
    ${headers.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody>
    ${rows.map(row=>'<tr>'+row.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')}
    </tbody></table></div>`;
  const section = (title,body)=>`<section><h2>${title}</h2>${body}</section>`;
  const detail = (title,body)=>`<details><summary>${title}</summary>${body}</details>`;
  const status = (text,kind='yes')=>`<span class="status ${kind}">${text}</span>`;
  const metric = (label,value,note)=>`<div>${label}<b>${value}</b><small>${note}</small></div>`;
  const titles=['下发与通信','2.5 TiB 预算下的四种采集方案','DP '+group+' 分层采集'];
  const heading = `<header>
    <div class="pair"><code>msProf　/　采集报告 v${version}</code>${first?status('待核对存储配额','warn'):status(compare?'推荐方案预计符合预算':'预计符合预算')}</div>
    <h1>${titles[version-1]}</h1>
    ${first?'全域保留通信与主机下发记录，排查 AllReduce 等待。':
      compare?'本次比较全域通信、全域轻量、分层采集和仅采重点节点四种方式。<p><b>推荐方案 C · 分层采集</b>　保留 DP '+group+' 的通信明细和全域基础耗时。下方指标为方案 C 的估算。</p>':
      '已选用 v2 中的分层采集方案，优先查明 DP '+group+' 成员是否晚到。'}
    <p>70B 预训练　·　1,280 节点　·　10,240 Rank　·　CLI 应用启动</p>
    <div class="metrics">
      ${metric('预计总占用',tib(p.total),'原始数据 + DB')}
      ${metric('窗口内预计增时',p.tiers[0].impact,first?'全域节点':'重点节点 · 普通节点 0.4%')}
      ${metric('目标成员覆盖','160 / 160','DP '+group+' · 计划范围')}
      ${metric('历史慢步覆盖',covered.length+' / '+runs.length,'按历史时间回看')}
    </div>
    ${first?'':`<div class="pair"><b>存储预算 · ${pct}%</b><b>${tib(p.total)} / 2.50 TiB</b></div>
    <div class="bar"><i style="width:${pct}%"></i></div>`}
    <div class="pair"><small>原始 ${tib(p.raw)}　+　解析 ${tib(p.db)}</small>
    ${first?'':'<em>预计余 '+tib(budget-p.total)+'</em>'}</div>
    <p class="warning">${first?'全域明细占用较大。空间有限时，可优先保留 DP 27 所在节点的明细。':'普通节点缺少集合通信明细，组外问题可能需要补采。'}</p>
    <small>演示估算 · 未经实测校准，未计解析临时空间。同步任务耗时还受最慢节点影响。</small>
  </header>`;

  const history = table(['记录','慢步','告警 Rank','DP 组','步耗时','AllReduce'],runs.map(r=>[
    '12/'+r.day,r.step,r.rank,group,r.elapsed/1000+' s',r.collective/1000+' s'
  ]))+`<p>三轮稳定性验证均从 Step 180 恢复。告警集中在同一通信组，先到的卡也可能等得最久。对齐同一梯度桶的通信事件，回看前序计算，才能判断是否有人晚到。</p>`;
  const timeline = section('采集窗口',`
    <div class="pair"><small>相对应用启动时间 · 秒</small><strong>橙色为历史慢步</strong></div>
    <div class="track"><div></div><div class="axis">${[70,75,80,85,90,95,100,105].map(t=>'<span>'+t+'</span>').join('')}</div></div>
    ${p.tiers.map(t=>`<div class="track"><b>${t.level.toUpperCase()} · ${t.duration} 秒</b><div class="grid">
      <i style="left:${(t.delay-70)/35*100}%;width:${t.duration/35*100}%">${t.delay}–${t.end}</i></div></div>`).join('')}
    ${runs.map(r=>`<div class="track"><span>Step ${r.step}</span><div class="grid">
      <i class="slow" style="left:${(r.start-70)/35*100}%;width:${r.elapsed/350}%"></i>
      <small style="left:${(r.start-70+r.elapsed/1000)/35*100}%">${r.start} s 起</small></div></div>`).join('')}
    <p>历史异常从 83 秒到 95.18 秒。${first?'前后各留约 7 秒。':'重点节点前后各留约 3 秒，普通节点约 2 秒。'}CLI 按秒计时，恢复进度或各机启动时间偏移可能导致漏采。</p>`);
  const scope = section('节点采集范围',first?
    '<b>1,280 台全部开启 L1</b><p>结合 Runtime、AscendCL 和 10 Hz 主机采样检查下发空档。暂时关闭 AI Core、算子内存、AI CPU 和业务标记。</p>':
    `<div class="bar range"><i style="width:12.5%"></i></div>
    <div class="scope">${p.tiers.map((t,i)=>`<div><b>${i?'普通':'重点'}节点 · ${number(t.count)} 台</b>
      <br>${t.level.toUpperCase()} · ${i?'基础耗时':'通信明细'} · ${span(t)}
      <br><small>${number(t.count*8)} Rank · 预计增时 ${t.impact}</small></div>`).join('')}</div>
    <p>DP ${group} 的 160 个成员各占一台机器上的一个进程。每台机器的 8 个进程共用一条 msProf 命令，L1 也覆盖同机的另外 1,120 个 Rank。</p>`);
  const comparison = table(['方案','总占用','预计增时','覆盖与取舍'],candidates.map((item,i)=>[
    ['A · 全域通信','B · 全域轻量','<em>C · 分层采集</em>','D · 仅重点节点'][i],
    tib(item.total),item.split?'0.4%–2.0%':item.impact,
    ['通信明细完整，超出 '+tib(baseline.total-budget),'全域 L0，缺通信明细','<em>推荐 · 组内明细和全域基础耗时</em>','仅 160 台 L1，其他节点无数据'][i]
  ]))+`<p>A、B、D 均采 80–98 秒。C 将普通节点缩至 81–97 秒。增时按采集节点估算。平台优先回收只改变传输顺序，须转存并释放本地文件才能腾出空间。</p>`;
  const alternatives = compare ? section('四种方案比较',comparison+
    `<p>全域基准已关闭接口和主机采样，将 26 秒缩到 18 秒，总量从 ${tib(initial.total)} 降至 ${tib(baseline.total)}。若坚持全域 L1，2.5 TiB 仅够约 9 秒，无法覆盖历史异常跨度。</p>`):
    first?section('可选调整','<p>若只关注通信，可省去接口与主机采样，代价是难以确认主机下发是否变慢。若再按节点缩小明细范围，优先保留 DP 27。</p>'):detail('查看候选方案对比',comparison);
  const evidence = section('采完可以判断什么',table(['排查问题','证据覆盖'],[
    ['DP 27 是否有成员较晚进入同一轮 AllReduce？',status('可对比')],
    ['进入通信前的计算是否耗时异常？',status('可分析')],
    ['重点组的通信过程是否拉长？',status('可分析')],
    ['其他节点是否有明显的计算延迟？',status('可初判')],
    ['其他通信组是否也有慢卡？',first?status('可对比'):status('证据有限','warn')],
    ['主机下发是否出现空档？',first?status('可分析'):status('需补采','mute')],
    ['AI Core 硬件利用率是否异常？',status('未采集','mute')]
  ])+'<p>跨节点比较需要校准时钟，按通信域和操作序号匹配事件，并结合训练日志判断等待。确认链路故障还需网络监控。</p>');
  function parameters(plan){
    return table(['采集项','CLI 参数','配置','依据','开启成本'],options(plan).map(([name,key,value,why,cost])=>
      [name,'<code>--'+key+'</code>',value,why,cost]))+
      '<p>静态检查通过。L1 支持集合通信，未额外开启 --hccl。硬件计数器关闭，省略指标组。Host 频率随主机资源采样启用。</p>';
  }
  const cli = plan=>`<p>out = /local/prof/$RUN_ID/node_$NODE_RANK</p>
    ${plan.split?'<p>节点编号除以 8 余 3 时，level=l1，delay=80，duration=18。其余节点 level=l0，delay=81，duration=16。</p>':''}
    <pre>${command(plan)}</pre>`;
  const costs = table(['精度','单 Rank','单节点','原始量','含 DB'],p.tiers.map(t=>[
    t.level,t.mb.toFixed(1)+' MB',(t.mb*8/1000).toFixed(3)+' GB',tib(t.raw),tib(t.raw*p.total/p.raw)
  ]))+table(['精度','采集项','单 Rank','该档总量'],p.tiers.flatMap(t=>t.parts.map(x=>[
    t.level,x.name,x.mb.toFixed(1)+' MB',tib(x.mb*t.count*8)
  ])));
  const engineering = section('技术详情',
    detail('训练工程与环境检查',`<p>GPT 70B · TP 8 × PP 8 × DP 160 · HCCL。每节点 bash scripts/run_pretrain.sh → torchrun → src/pretrain_gpt.py。以下为平台预检与历史兼容记录，执行前核对当前镜像与可用空间。</p>
      <pre>${files['cluster/environment.json']}</pre>`)+
    detail('历史日志与通信组映射',(first?'':history)+
      '<p>启动后 40 秒完成初始化，约 53 秒恢复完成。平台告警对应梯度桶 12。按 cluster/rank_mapping.json 的 64 组成员表交叉查询，3 次告警都指向 DP 27。固定拓扑下组员编号为 27 + 64 × i，节点为 3、11、19…1275。</p>')+
    detail('采集参数与兼容性',parameters(p))+
    detail('msProf CLI 命令',cli(p))+
    (compare?detail('全域基准 A 的成本、参数和命令',`<p>原始 ${tib(baseline.raw)} + DB ${tib(baseline.db)}，共 ${tib(baseline.total)}。</p>`+parameters(baseline)+cli(baseline)):'')+
    detail('各采集项及节点容量',costs)+
    detail('估算依据','<p>沿用实验台 CLI 模型，每 Rank 8 MB 加上各项 MB/s × 对应窗口秒数，DB 为原始量的 50%。1 MB = 10⁶ 字节，1 TiB = 2⁴⁰ 字节。总量按未舍入值汇总。</p><p>窗口内增时按百分点累加，基础 0.2，L0 加 0.2，L1 加 1.8，启用 AscendCL、Runtime、10 Hz Host 分别加 0.1、1.1、1.1。估算用于方案比较，实际峰值还受临时文件影响。</p>')+
    detail('产物与验收','<pre>/local/prof/$RUN_ID/node_$NODE_RANK/PROF_*</pre><p>检查原始数据及 msprof_*.db，核对每节点 8 个训练进程、重点组集合通信事件，并对照本轮日志检查 Step 198–202。</p>'));
  const blocks=first?[section('三次慢步指向同一通信组',history),timeline,scope,evidence,alternatives]:
    compare?[alternatives,scope,timeline,evidence]:[scope,timeline,evidence,alternatives];
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>msProf · v${version}</title><style>
    *{box-sizing:border-box}
    html{color-scheme:dark;background:#0c0e11;color:#cbd2dc;font:13px/1.65 "Segoe UI","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
    body{max-width:1080px;margin:auto;padding:clamp(10px,2.6vw,30px)}
    header,section,body>details{background:#14171b;border:1px solid #292e36;border-radius:9px;padding:clamp(12px,2vw,22px);margin-bottom:14px}
    header{background:linear-gradient(120deg,#162331,#12161b 75%);border-color:#2c4056}
    h1,h2,b{color:#f1f5fa}h1{font-size:22px;margin:9px 0 2px}h2{font-size:16px;margin:0 0 12px}
    p{margin:8px 0;color:#b3bfcb}small{font-size:12px;color:#a8b5c4}
    code,pre{color:#9acbff;font:12px/1.65 Consolas,monospace}pre{background:#0d1014;padding:12px}
    .pair{display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap;align-items:center}
    .metrics,.scope{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:14px 0}
    .metrics div{background:#080c1266;border-radius:6px;padding:11px}
    .metrics b{display:block;font-size:clamp(16px,2.6vw,22px)}
    .scope{grid-template-columns:1fr 1fr}.scope b{color:#85baff}.scope div+div b{color:#72cebd}
    .bar{height:7px;background:#343e4a;border-radius:5px;overflow:hidden;margin:8px 0}
    .bar i{display:block;background:#64bca8;height:100%}.range{background:#36776e;height:11px}.range i{background:#78b4ff}
    .warning,strong,.warn{color:#eec17f}em,.yes{color:#7ad8be;font-style:normal}.mute{color:#a7b0bd}
    .status{white-space:nowrap}.status:before{content:"";display:inline-block;height:6px;width:6px;border-radius:50%;background:currentColor;margin-right:6px}
    table{width:100%;border-collapse:collapse;text-align:left;font-size:12px}td,th{padding:9px;border-bottom:1px solid #2b3037}
    th{white-space:nowrap;background:#1d2229;color:#b6c3d3}td:first-child,td:nth-child(2){white-space:nowrap}
    tr:has(em){background:#19312e}td code{white-space:nowrap}pre,.scroll{overflow:auto}
    summary{cursor:pointer;color:#c6d9ef;padding:10px 0}section details{border-top:1px solid #2b3037}body>details summary{padding:0}
    .track{display:grid;grid-template-columns:84px 1fr;align-items:center;margin:7px 12px 0 0;font-size:12px}
    .axis{display:flex;justify-content:space-between;color:#9eacba;position:relative;height:17px}
    .axis span{flex:0 0 0;width:0;min-width:0;text-indent:-7px}
    .grid{height:21px;position:relative;background:repeating-linear-gradient(to right,#35404d 0 1px,transparent 1px 14.285714%)}
    .grid i{position:absolute;display:block;background:#295689;color:#f4f7fa;font-style:normal;text-align:center;border-radius:4px}
    .track:nth-of-type(4) b+.grid i{background:#276359}
    .grid .slow{background:#dfac67;top:6px;height:9px}.grid small{position:absolute;margin-left:5px;white-space:nowrap}
    @media(max-width:720px){.metrics{grid-template-columns:1fr 1fr}td,th{padding:7px 5px}}
    @media(max-width:450px){.scope{grid-template-columns:1fr}.grid small{display:none}.track{grid-template-columns:69px 1fr}.axis{font-size:10px}.metrics div{padding:7px}}
  </style><body>${heading}${blocks.join('')}${engineering}</body></html>`;
};
