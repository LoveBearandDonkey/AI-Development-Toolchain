window.CaptureReportLayout = (() => {
  const table = (headers,rows)=>`<div class="scroll"><table><thead><tr>
    ${headers.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody>
    ${rows.map(row=>'<tr>'+row.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')}
    </tbody></table></div>`;
  const section = (title,body)=>`<section><h2>${title}</h2>${body}</section>`;
  const detail = (title,body)=>`<details><summary>${title}</summary>${body}</details>`;
  const status = (text,kind='yes')=>`<span class="status ${kind}">${text}</span>`;
  const metric = (label,value,note)=>`<div>${label}<b>${value}</b><small>${note}</small></div>`;
  function page(title,body,extraStyles='') {
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>msProf · ${title}</title><style>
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
    @media(max-width:640px){.metrics{grid-template-columns:1fr 1fr}td,th{padding:7px 5px}}
    @media(max-width:450px){.scope{grid-template-columns:1fr}.grid small{display:none}.track{grid-template-columns:69px 1fr}.axis{font-size:10px}.metrics div{padding:7px}}
  ${extraStyles}</style><body>${body}</body></html>`;
  }
  return {table,section,detail,status,metric,page};
})();

window.captureReport = ({version}) => {
  const {plans,profiles,tib,budget,reserve,options,candidates,command,stage,equalDuration,focus,groups,files,nodes,cards,stepSeconds}=window.CaptureScenario;
  const {table,section,detail,status,metric,page}=window.CaptureReportLayout;
  const first=version===1, p=plans[version-1], [a,b,c,d]=candidates;
  const span=t=>t.delay+'–'+t.end+' 秒';
  const number=n=>n.toLocaleString('en-US');
  const sharedLabels=first?420:600;
  const style=`
    header{background:linear-gradient(115deg,#17293c,#14191f 78%);padding-bottom:14px}
    header p{color:#d2dfe9;margin:6px 0}
    header .metrics div{display:flex;flex-direction:column;justify-content:space-between}
    .metrics b{color:#c2deff}.metrics div:first-child b{color:#7de4cc}
    .sample{color:#95c4ff}.base{color:#44bb9d}
    .duration{background:#2b3644;height:5px;overflow:hidden;border-radius:3px;margin:0 0 6px}
    .duration i{background:#95c4ff;height:100%;display:block}
    .flow{display:grid;grid-template-columns:1fr auto 1fr auto;align-items:center;gap:9px;border-top:1px solid #303841;padding:10px 0}
    .flow code{padding:5px 8px;background:#1b2938;border-radius:4px;width:max-content;max-width:100%;overflow-wrap:anywhere}
    .flow small{display:block}.flow i{font-style:normal;color:#7195b6}
    .trace{padding:12px 12px 8px;margin:10px 0;background:#0d1219;border-radius:6px}
    .lane{display:grid;grid-template-columns:58px 1fr;align-items:center;font-size:12px;gap:6px;margin:6px 0}
    .lane div{height:14px;display:flex;background:repeating-linear-gradient(90deg,#2b3644 0 1px,transparent 1px 10%)}
    .lane i{border-radius:2px;background:#78adfa}
    .lane .comm{background:#55bfae}.lane .uncovered{background:repeating-linear-gradient(-45deg,#ffa95b 0 3px,#b5753d 3px 6px)}
    .lane .cpu{background:#b49bee}
    .phases{display:flex;height:28px;margin-top:16px;border-radius:4px;overflow:hidden;gap:2px}
    .phases i{background:#303a47;font:12px/28px "Segoe UI";text-align:center}
    .phases i:nth-child(2){background:#484862}.phases i:nth-child(3){background:#285375}.phases i:last-child{background:#246859}
    .choices{display:grid;grid-template-columns:repeat(var(--columns),minmax(0,1fr));gap:0 10px;margin:14px 0;font-size:13px}
    .fields{display:none}
    .choice,.fields{grid-row:span var(--rows);grid-template-rows:subgrid}
    .choice{display:grid;border-radius:10px;box-shadow:inset 0 0 0 1px #324154;background:#10161e}
    .fact,.fields>div{padding:5px 12px;display:flex;align-items:center;justify-content:space-between;gap:4px;line-height:1.55}
    .field,.fields{color:#a6b4c5;font-size:12px}
    .fact>div{text-align:right;color:#edf3fb}
    .fact:is(.map,.length,.plan-head,.group,.pro,.con){display:block}
    .fact:is(.map,.length,.plan-head,.group,.pro,.con)>div{text-align:left}
    .fact:is(.map,.length,.plan-head,.group) .field{display:none}
    .plan-head{position:sticky;top:0;z-index:1;padding-block:12px 9px;background:#141d29}
    .choice .plan-head{border-radius:10px 10px 0 0;box-shadow:inset 0 0 0 1px #324154}
    .fields .plan-head{background:#14171b}
    .plan-title{display:flex;align-items:center;gap:7px}
    .plan-title b{color:#9ac5ff;background:#203751;border-radius:5px;font:600 14px/24px Consolas,monospace;width:24px;text-align:center}
    h3{font-size:15px;margin:0}
    .choice svg{display:block;width:100%;background:#0e1319}
    rect:hover{fill:white}
    .amount{border-block:1px solid #718eac36;margin:6px 10px;padding:8px 0}
    .amount>div{font-weight:600;font-size:16px}
    .pro .field,.con .field{display:block;font-weight:600;margin-bottom:2px}
    .pro .field{color:#80dbbf}.con .field{color:#e6b174}
    .pro>div,.con>div{color:#c5cfda}
    .choice .group,.fields .group{background:#779fc512;padding-block:7px;margin:8px 1px 4px;font-weight:600;font-size:12px}
    .group>div,.fields .group{color:#a9cbf5}
    .fact:last-child{padding-bottom:16px}
    .caption{font-size:12px;margin-bottom:12px}
    .stages{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:5px;margin:8px 0}
    .stages div{text-align:center;background:#182a29;border:1px solid #244641;border-radius:5px;padding:5px 0}
    .stages b{display:block;color:#67c9b3}.stages .active{background:#18385d;border-color:#6aa1e7}
    .active :is(small,b){color:#bcdcff}
    .legend{display:flex;gap:12px;flex-wrap:wrap;align-items:center;font-size:12px}
    .legend span::before{content:"";display:inline-block;width:8px;height:8px;border-radius:1px;margin-right:5px;background:currentColor}
    .conditions,.reference{display:flex;align-items:center;gap:6px 16px;flex-wrap:wrap;font-size:12px}
    .conditions{margin-top:12px;color:#c3d8f2}
    .conditions span{border-left:2px solid #588dca;padding-left:8px}
    .reference{margin-bottom:12px;color:#bbccde;background:#101822;padding:9px 12px;border-radius:5px}
    .reference b{color:#a5caff}
    .choice .scene>div{color:#b6d5ff;font-weight:600}
    .choice .saving>div{color:#aec8ea}
    .choice .scene{display:block}
    .choice .scene>div{text-align:left}
    .profiles .signal{display:grid;grid-template-columns:66px 1fr;align-items:center;gap:5px;font-size:12px;color:#bfcde0;margin:5px 0}
    .signal i{display:block;height:8px;background:repeating-linear-gradient(90deg,#3a4554 0 4px,transparent 4px 7px)}
    .signal .on{background:#76acf2;border-radius:2px}
    .signal:first-child .on{background:#c89aed}.signal:nth-child(2) .on{background:#8f9bf0}.signal:last-child .on{background:#60cbb9}
    .budget-chart{border-block:1px solid #2b3644;margin-top:16px;padding:16px 0}
    .capacity{display:grid;grid-template-columns:42px 1fr 72px;align-items:center;font-size:12px;gap:8px;margin:8px 0}
    .capacity div{display:flex;height:12px;background:#222c38;position:relative;border-radius:2px}
    .capacity div:after{content:"";position:absolute;left:calc(var(--quota) - var(--hold));width:var(--hold);top:-8px;bottom:-8px;background:#ffd3922e;border-right:1px dashed #ffd392}
    .capacity i{background:#82b8fa}.capacity i+i{background:#436b9b}
    .capacity span{text-align:right}
    .capacity:nth-of-type(4){border-top:1px solid #36414f;padding-top:10px}
    .choice:hover{box-shadow:inset 0 0 0 1px #6186b1}
    .choice .saving{display:block}.choice .saving>div{margin-top:3px;text-align:left}
    .saving i{display:block;background:#293342;height:5px;border-radius:2px;margin-top:5px}
    .saving u{display:block;height:100%;border-radius:2px;background:#ac9bdf}
    .saving small{color:#c0b2eb;float:right}
    .choices .fact:not(.plan-head):hover{background-color:#1c2a3d}
    .callout{border-left:2px solid #56c4b0;padding:8px 12px;background:#152723;color:#c7ded9;margin-top:14px}
    .scope div{background:#101419;border-radius:6px;padding:12px}
    @media(min-width:${sharedLabels}px) and (max-width:959px){
      .choices{grid-template-columns:98px repeat(var(--columns),minmax(0,1fr));column-gap:5px;font-size:12px}
      .fields{display:grid}.fields>div{padding-inline:1px}.fields>div.pro{color:#80dbbf}.fields>div.con{color:#e6b174}
      .fields .amount{margin-inline:0}.choice .field{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
      .choice .fact{padding-inline:7px;justify-content:center}
      .plan-title{gap:4px;justify-content:center}.plan-title b{font-size:12px;width:18px;line-height:20px}
      h3{font-size:13px}.choice .plan-head>div,.choice .length>div,.choice .group>div{text-align:center}
      .choice .group>div{visibility:hidden}.choice .group{padding-block:0}
      .fields .group{white-space:nowrap}
      .choice .amount{margin-inline:6px;padding-inline:0}
    }
    @media(max-width:720px){.metrics{gap:5px}.metrics div{padding:8px}.choices{font-size:12px}}
    @media(max-width:660px){.choices{grid-template-columns:86px repeat(var(--columns),minmax(0,1fr))}.plan-title{gap:3px}h3{font-size:12px}.fact{padding-inline:5px}.choice .fact{padding-inline:5px}.amount>div{font-size:14px}}
    @media(max-width:${sharedLabels-1}px){
      .choices{grid-template-columns:repeat(2,minmax(0,1fr));gap:0 8px}.choice{margin-bottom:10px}
      .choice .fact{padding-inline:10px}.choice .amount{padding-inline:0;margin-inline:10px}
      .choice svg{max-height:140px}.plan-title{gap:6px}h3{font-size:14px}
    }
    @media(min-width:${sharedLabels}px) and (max-width:959px){.choice .scene>div{text-align:center}}
    @media(max-width:419px){.profiles{grid-template-columns:1fr}.profiles .signal{grid-template-columns:90px 1fr}}
    @media(min-width:420px) and (max-width:599px){
      .profiles{grid-template-columns:72px repeat(3,minmax(0,1fr));column-gap:4px}
      .profiles .signal{grid-template-columns:1fr;gap:1px;margin:0 0 4px}
      .profiles .signal i{height:5px}.profiles .fields .group{white-space:normal}
      .profiles .amount>div{font-size:13px}.profiles .fact>div{margin-left:0}
      .profiles .plan-title{flex-wrap:wrap}.profiles h3{font-size:12px}
    }
    @media(max-width:540px){h1{font-size:19px}.flow{grid-template-columns:1fr auto}.flow i{display:none}.flow code{grid-column:1}.flow div{grid-column:1/-1}.stages{gap:2px}.stages small{font-size:10px}}
    @media(max-width:435px){.fact{flex-wrap:wrap}.fact>div{margin-left:auto}.amount>div{font-size:15px}.choice .fact{padding-inline:7px}.choice .amount{padding-inline:0}}
    @media(max-width:350px){.choices,.metrics{grid-template-columns:1fr}.choice svg{max-height:none}}
  `;
  const [main,other]=p.tiers;
  const [device,baseline,advanced]=profiles;
  const heading=`<header>
    <div class="pair"><code>msProf　/　专项对比报告 v${version}</code><small>70B 预训练 · ${number(nodes)} 台服务器 · ${number(nodes*cards)} 张卡</small></div>
    <h1>${first?'计算与通信分析 · 采集项对比':'存储配额下的采集范围与时长对比'}</h1>
    <p>${first?'在相同节点和时段下，对比设备时间线、Runtime 和 AscendCL 接口记录的分析用途与采集开销。':
      '关闭主机接口，保留全部节点的计算耗时。通信明细可限定在部分节点，目标为连续约 10 步。'}</p>
    <div class="conditions">${(first?['全部节点 L1','启动后 '+span(main),'连续 18 秒 · 约 10 步']:
      ['总配额 '+tib(budget),'至少预留 '+tib(reserve),'可用 '+tib(budget-reserve)]).map(x=>'<span>'+x+'</span>').join('')}</div>
  </header>`;

  // 同一项在各列共享行高，较窄的编辑区改为共用行标题。
  function comparisonGrid(items,labels,rows){
    const fields=rows.map(({name,kind})=>`<div class="${kind}">${name}</div>`).join('');
    const choices=items.map((item,i)=>{
      const contents=rows.map(({name,format,kind})=>
        `<div class="fact ${kind}"><span class="field">${name}</span><div>${format(item,i)}</div></div>`).join('');
      return `<article aria-label="方案 ${labels[i]} · ${item.name}" class="choice">${contents}</article>`;
    }).join('');
    return `<div class="choices ${first?'profiles':''}" style="--columns:${items.length};--rows:${rows.length}"><div class="fields" aria-hidden="true">${fields}</div>${choices}</div>`;
  }
  const row=(name,format,kind='')=>({name,format,kind});
  const group=name=>row(name,()=>name,'group');
  const titleRow=labels=>row('方案',(item,i)=>`<div class="plan-title"><b>${labels[i]}</b><h3>${item.name}</h3></div>`,'plan-head');
  const costRows=[
    row('原始数据',item=>tib(item.raw)),
    row('解析结果',item=>tib(item.db)),
    row('L1 单步耗时变化',item=>'+'+item.tiers[0].impact)
  ];
  const goalRows=(scenes,benefits,limits)=>[
    row('适用场景',(_,i)=>scenes[i],'scene'),
    row('主要优势',(_,i)=>benefits[i],'pro'),
    row('主要限制',(_,i)=>limits[i],'con')
  ];

  function profileComparison(){
    const labels=['1','2','3'];
    function tracks(item){
      return [['AscendCL',item.ascendcl],['Runtime',item.trace],['计算',true],['集合通信',true]]
        .map(([name,enabled])=>`<div class="signal"><span>${name}</span><i class="${enabled?'on':''}" title="${name} · ${enabled?'采集':'关闭'}"></i></div>`).join('');
    }
    const rows=[
      titleRow(labels),
      row('记录范围',tracks,'map'),
      row('预计总占用',item=>tib(item.total),'amount'),
      row('单步额外耗时',item=>`约 ${item.tiers[0].extraMs} 毫秒`),
      ...goalRows(['计算通信重叠分析','任务下发间隙分析','跨接口调用分析'],
        ['保留设备侧事件，三种配置中额外开销最小。','对齐 Runtime 调用与设备执行，检查下发是否延迟。','同时查看 AscendCL 和 Runtime 调用，追溯主机接口耗时。'],
        ['缺少主机接口记录，无法回看下发过程。','无法直接查看上层 AscendCL 调用。','增加接口记录量，仍需另查框架调用栈。']),
      group('采集参数'),
      row('算子时间线',item=>item.tiers[0].level.toUpperCase()),
      row('Runtime',item=>item.trace?'开启':'关闭'),
      row('AscendCL',item=>item.ascendcl?'开启':'关闭'),
      group('存储与单步开销'),...costRows
    ];
    return section('01　采集项与开销对比',`
      <p class="caption">各方案均记录计算和集合通信。下图为记录范围示意，彩色条表示采集，灰色虚线表示关闭。</p>
      ${comparisonGrid(profiles,labels,rows)}
      <small>未开启采集时平均每步 ${stepSeconds.toFixed(2)} 秒。单步开销仅适用于采集期间。存储量含原始数据和解析结果，未计临时空间。所有数值均为演示估算。</small>`)+
    section('02　配置建议',`
      <h3>方案 2 · ${baseline.name}</h3>
      <p>在全部 ${number(nodes)} 台服务器上开启 L1 及 Runtime 接口。通过 msProf CLI 拉起原训练脚本，跳过初始化和预热，在应用启动后第 ${main.delay} 秒开始采集，持续 ${main.duration} 秒。</p>
      <div class="metrics">
        ${metric('采集时段',span(main),'约 '+p.steps+' 步')}
        ${metric('预计存储占用',tib(p.total),'含解析结果')}
        ${metric('单步耗时变化','+'+main.impact,'每步约多 '+main.extraMs+' 毫秒')}
        ${metric('采集期间每步',((stepSeconds+main.extraMs/1000).toFixed(3))+' 秒','未采集时 1.80 秒')}
      </div>`)+
    section('03　推荐依据',`
      <p>本次既要计算通信重叠时间，也要回看主机下发任务的时间。与方案 1 相比，开启 Runtime 预计多占 ${tib(baseline.total-device.total)}，可将主机调用与设备空闲区间对齐。</p>
      <p>方案 3 适用于继续追查 AscendCL 调用。当前只需跟踪 Runtime 层，方案 2 可少占 ${tib(advanced.total-baseline.total)}。三种配置均关闭硬件计数器和算子内存采集。</p>`);
  }

  function configuration(){
    const flow=(label,note,option,on)=>`<div class="flow"><div><b>${label}</b><small>${note}</small></div><i>⟶</i><code>${option}</code>${status(on?'开启':'关闭',on?'yes':'mute')}</div>`;
    const lane=(label,blocks)=>`<div class="lane"><span>${label}</span><div>${blocks.map(([gap,width,kind])=>`<i class="${kind}" style="margin-left:${gap}%;width:${width}%"></i>`).join('')}</div></div>`;
    return section('计算与通信重叠分析方法',`
      <div class="pair"><small>单卡时间线示意 · 非实测</small><small class="warning">斜纹为未被计算覆盖的通信</small></div>
      <div class="trace">
        ${lane('主机下发',[[1,4,'cpu'],[13,4,'cpu'],[19,4,'cpu'],[14,4,'cpu'],[18,4,'cpu']])}
        ${lane('计算',[[5,28,''],[12,28,''],[12,15,'']])}
        ${lane('集合通信',[[22,11,'comm'],[0,12,'uncovered'],[0,6,'comm'],[12,10,'comm'],[0,12,'uncovered'],[0,5,'comm']])}
      </div>
      <p>按单卡、单步合并计算区间与集合通信区间，分别去除重复计时。两类区间的交集为重叠时间。通信总时长减去重叠时间，得到未被计算覆盖的通信时长。结合算子依赖判断这部分通信是否延长了训练步。</p>
      ${flow('对齐计算与集合通信','保留算子信息和通信事件','--task-time=l1',true)}
      ${flow('检查任务下发间隙','查看主机 Runtime 接口调用','--runtime-api=on',true)}
      ${flow('硬件利用率与内存分配','本次只分析执行时间','--ai-core / --task-memory',false)}
    `)+section('采集时段与选择依据',`
      <div class="phases"><i style="width:54.55%">初始化</i><i style="width:13.63%">预热</i><i style="width:11.36%">缓冲</i><i style="width:20.46%">采集</i></div>
      <div class="pair"><small>启动 0 s</small><small>48 s 开始预热　·　60 s 进入稳定阶段　·　70–88 s 采集</small></div>
      <p>试跑日志显示，前 5 步预热在第 60 秒结束，随后 25 步平均每步 1.8 秒。预留 10 秒应对启动时间波动，再连续采集 18 秒。msProf CLI 按秒计时，实际覆盖的完整步数需与本轮日志核对。</p>
      <p>所有节点采集便于横向对照 8 个流水线阶段。原始数据 ${tib(p.raw)}，解析结果 ${tib(p.db)}，请核对配额和临时空间。</p>`);
  }

  // 同一节点在四幅图中的坐标固定，按 NODE_RANK 从左到右排列。
  function nodeMap(item){
    const cells=Array.from({length:nodes},(_,n)=>{
      const t=focus.has(n)?item.tiers[0]:item===d?null:item.tiers.at(-1);
      const fill=!t?'#36404c':t.level==='l1'?'#95c4ff':'#34957e';
      const info=t?t.level.toUpperCase()+' · '+span(t):'未采集';
      return `<rect x="${(n%40)*5}" y="${Math.floor(n/40)*4}" width="4" height="3" fill="${fill}"><title>节点 ${n} · PP ${n%8} · ${info}</title></rect>`;
    });
    return `<svg viewBox="0 0 200 128" role="img" aria-label="${item.name}节点分布">${cells.join('')}</svg>`;
  }
  function comparison(){
    const labels=['A','B','C','D'];
    const count=n=>n?number(n)+' 台':'—';
    const rows=[
      titleRow(labels),
      row('节点分布',nodeMap,'map'),
      row('通信明细时长',item=>`<div class="duration"><i style="width:${100*item.tiers[0].duration/a.tiers[0].duration}%"></i></div>
        <b>${item.tiers[0].duration} 秒</b> · 约 ${item.steps} 步`,'length'),
      row('预计总占用',item=>tib(item.total),'amount'),
      row('较 v1 节省',item=>{
        const saved=baseline.total-item.total;
        const percent=100*saved/baseline.total;
        return `<small>${percent.toFixed(0)}%</small>${tib(saved)}<i><u style="width:${percent}%"></u></i>`;
      },'saving'),
      ...goalRows(['跨阶段完整对比','全节点短时排查','样本与全局对照','单阶段专项分析'],
        ['8 个阶段均可连续分析约 10 步通信。','缩短时间，保留所有节点的通信明细。','可对照同一阶段各副本的通信和其他阶段的计算。','只记录目标阶段，落盘量和回收范围最小。'],
        ['采集量最大，需增加存储配额。','只覆盖约 4 步，较难观察持续变化。','其他阶段仅有基础耗时，无法比较其通信重叠。','其余 1,120 台无记录，缺少跨阶段对照。']),
      group('节点与采集参数'),
      row('L1 明细节点',item=>count(item.tiers[0].count)),
      row('L1 采集时段',item=>span(item.tiers[0])),
      row('L0 基础节点',item=>count(item.tiers[1]?.count)),
      row('L0 采集时段',item=>item.split?span(item.tiers[1]):'—'),
      row('未采集节点',item=>count(nodes-item.tiers.reduce((sum,t)=>sum+t.count,0))),
      row('完整 DP 组数',item=>(item.tiers[0].count===nodes?64:groups.length)+' / 64'),
      group('存储与单步开销'),...costRows,
      row('L0 单步耗时变化',item=>item.split?'+'+item.tiers[1].impact:'—'),
      row('剩余配额',item=>item.total>budget?'超 '+tib(item.total-budget):tib(budget-item.total))
    ];
    // v1 三种配置与本轮四个方案采用同一比例尺，以未舍入的总量绘制。
    const all=[...profiles,...candidates];
    const scale=Math.max(...all.map(item=>item.total),budget);
    const width=mb=>100*mb/scale+'%';
    const bars=all.map((item,i)=>`<div class="capacity">
      <b>${i<profiles.length?'v1 · '+(i+1):'v2 · '+labels[i-profiles.length]}</b>
      <div title="原始 ${tib(item.raw)}，解析 ${tib(item.db)}"><i style="width:${width(item.raw)}"></i><i style="width:${width(item.db)}"></i></div>
      <span>${tib(item.total)}</span></div>`).join('');
    const stages=Array.from({length:8},(_,i)=>`<div class="${i===stage?'active':''}"><small>PP ${i}</small><b>${i===stage?'L1':'L0'}</b></div>`).join('');
    return section('01　节点覆盖与采集时长对比',`
      <div class="reference"><b>v1 对比基准 · 方案 2</b><span>全部节点 L1 ＋ Runtime</span><span>18 秒</span><span>${tib(baseline.total)}</span><span>每步 +${baseline.impact}</span></div>
      <div class="legend"><span class="sample">L1 计算与通信明细</span><span class="base">L0 基础耗时</span><span class="mute">未采集</span></div>
      <p class="caption">每格代表一台服务器，悬停查看节点和时段。蓝条表示通信明细时长，紫条表示相对 v1 方案 2 的存储节省比例。</p>
      ${comparisonGrid(candidates,labels,rows)}
      <small>时段从应用启动时算起，步数按每步 1.8 秒折算。各方案均关闭 Runtime、AscendCL、硬件计数器和算子内存采集。演示估算未计解析临时空间，差额按未舍入值计算。</small>
      <div class="budget-chart" style="--quota:${width(budget)};--hold:${width(reserve)}">
        <h3>两轮方案存储占用对比</h3>
        <p class="caption">浅蓝为原始数据，深蓝为解析结果。虚线标记本轮 ${tib(budget)} 配额，阴影为 ${tib(reserve)} 预留空间。</p>
        ${bars}
      </div>
      <p>将 v1 方案 2 的 Runtime 接口采集关闭后，配置与 v1 方案 1、v2 方案 A 一致。全部节点保持 18 秒 L1，预计少占 ${tib(baseline.total-a.total)}，采集期间单步额外耗时从约 ${baseline.tiers[0].extraMs} 毫秒降至 ${a.tiers[0].extraMs} 毫秒。四种新方案均无法回溯主机接口调用。</p>`)+
    section('02　配置建议',`
      <h3>方案 C · 分层采集</h3>
      <p>${number(main.count)} 台样本服务器使用 L1，保留约 ${p.steps} 步计算与通信明细。其余 ${number(other.count)} 台使用 L0，保留基本计算耗时。</p>
      <div class="scope">${c.tiers.map((t,i)=>`<div><b>${i?'其他':'样本'}节点 · ${number(t.count)} 台</b><br>${t.level.toUpperCase()} · ${span(t)} · ${t.duration} 秒<br>单步耗时 +${t.impact} · 约多 ${t.extraMs} 毫秒<br>含解析 ${tib(t.raw*(1+window.CaptureVolume.model.dbExpansion))}</div>`).join('')}</div>
      <div class="callout">预计合计 <b>${tib(c.total)}</b>，比 v1 方案 2 少 ${tib(baseline.total-c.total)}，剩余 <b>${tib(budget-c.total)}</b>。单步开销按各档节点估算，同步训练的实际耗时还受最慢节点影响。</div>`)+
    section('03　推荐依据',`
      <p><b>存储预留</b>　可用额度为 ${tib(budget-reserve)}。A 需要 ${tib(a.total)}。分层后两档都采 18 秒仍需 ${tib(equalDuration.total)}，因此将 L0 时段前后各收窄 1 秒，预计节省 ${tib(equalDuration.total-c.total)}。</p>
      <p><b>连续观察</b>　B 可在同一时段比较所有节点的通信。本轮更需要连续约 10 步的明细，C 比 B 多用 ${tib(c.total-b.total)}，把样本的记录从 8 秒延长到 18 秒。</p>
      <p><b>跨阶段对照</b>　D 和 C 的样本记录相同。C 额外保留 1,120 台服务器的计算耗时，便于对照其他阶段的计算负载。</p>`)+
    section('样本选择与分析范围',`
        <p>每个数据并行副本跨 8 台服务器，每台负责一个流水线阶段。选择第 4 个阶段（PP ${stage}），避开首尾的嵌入和输出层，便于比较 160 个副本中相同的 Transformer 层。</p>
        <div class="pair"><small>单个副本的流水线阶段</small><small>同一配置应用于 160 个副本</small></div>
        <div class="stages">${stages}</div>
        <p>节点 3、11、19…1275 各采整机 8 个进程，覆盖 160 个完整的张量并行组（TP）和 8 个完整的数据并行组（DP 24–31）。</p>
        <p class="warning">样本重叠比例仅反映第 4 个阶段，无法代表整个模型。关闭主机接口后，无法回溯 Runtime 调用。</p>`);
  }
  const engineering=section('建议配置的技术详情',
    detail('工程环境与启动方式',`<p>PyTorch + torch_npu · 每节点通过 msProf 拉起原脚本，由 torchrun 启动 8 个进程。以下为演示工程的兼容记录。</p><pre>${files['cluster/environment.json']}</pre>`)+
    detail('参数选择与依赖',table(['采集项','CLI 参数','值','理由'],options(p).map(([name,key,value,why])=>[name,'<code>--'+key+'</code>',value,why]))+
      '<p>L1 支持集合通信算子，省略额外的 --hccl。关闭硬件计数器后无需指标组，关闭主机资源采样后无需采样频率。</p>')+
    detail('msProf CLI 命令',`<p>out = /local/prof/$RUN_ID/node_$NODE_RANK</p>
      ${first?'':'<p>NODE_RANK 除以 8 余 3 时 level=l1、delay=70、duration=18，其余节点 level=l0、delay=71、duration=16。</p>'}
      <pre>${command(p)}</pre>`)+
    detail('存储占用与单步耗时估算',table(['采集级别','项目','单 Rank','该档原始量'],p.tiers.flatMap(t=>t.parts.map(x=>[t.level.toUpperCase(),x.name,x.mb.toFixed(1)+' MB',tib(x.mb*t.count*cards)])))+
      `<p>原始 ${tib(p.raw)} + 解析 ${tib(p.db)}，合计 ${tib(p.total)}。每个 Rank 按 8 MB 加各项速率乘窗口秒数，DB 按原始量的 50% 计。1 MB = 10⁶ 字节，1 TiB = 2⁴⁰ 字节，合计按未舍入值计算。</p>
      <p>实验台演示模型按百分点累加，基础 0.2，L0 加 0.2，L1 加 1.8，Runtime 加 1.1。同步任务受最慢节点影响，实际单步耗时和存储占用需实测。</p>`)+
    detail('采集后核对',`<p>检查 /local/prof/$RUN_ID/node_$NODE_RANK/PROF_* 的原始记录和 msprof_*.db。对照运行日志、时钟同步和每机 8 个进程的实际记录，仅比较窗口内完整的稳定训练步。</p>`));
  return page('专项对比报告 v'+version,heading+(first?profileComparison()+configuration():comparison())+engineering,style);
};
