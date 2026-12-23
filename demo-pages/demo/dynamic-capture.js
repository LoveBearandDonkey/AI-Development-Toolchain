// The initial workspace is a snapshot. Capture events advance separately.
window.MS_DYNAMIC_CAPTURE = (() => {
  'use strict';
  const label = '训练动态采集';
  const title = 'msProf · 万卡 MoE 训练动态采集';
  const project = 'moe-code-mix';
  const analysisTitle='MoE 训练吞吐下降与通信异常分析报告';
  const pages=['动态采集方案对比','实时监控','采集记录',analysisTitle];
  const reportLabels=['查看动态采集方案对比','查看任务','查看任务记录','查看'+analysisTitle];
  const {evidenceCard} = window.MS_CAPTURE_DEMO;
  const {page, section, metric, status, detail, table} = window.CaptureReportLayout;

  // Within each pool of 32 nodes, equal local device indices form an expert-parallel group.
  const nodes = 1536;
  const devices = 8;
  const worldSize = nodes * devices;
  const job = 'moe-mix-'+worldSize+'-r07';
  const cardCount = worldSize.toLocaleString('en-US');
  const epSize = 32;
  const experts = 64;
  const topK = 2;
  const sequenceLength = 2048;
  const groups = Array.from({length:worldSize / epSize}, (_,id) => {
    const first = Math.floor(id / devices) * epSize * devices + id % devices;
    return {id, ranks:Array.from({length:epSize}, (_,i) => first + i * devices)};
  });
  const currentStep = 6400;
  const batchSteps = [6112, 6148, 6217, 6285, 6330, 6374];
  const alerts = [
    {step:6148, elapsed_ms:4960, rank:53, combine_ms:71},
    {step:6217, elapsed_ms:5180, rank:197, combine_ms:76},
    {step:6330, elapsed_ms:5080, rank:85, combine_ms:73},
    {step:6374, elapsed_ms:5240, rank:229, combine_ms:81}
  ].map(event => ({...event, layer:16, collective:'AlltoAll', phase:'combine'}));
  const group = groups.find(g => alerts.every(event => g.ranks.includes(event.rank)));
  const members = group.ranks;
  const candidates = [4,5,6].flatMap(id=>groups[id].ranks).map(rank => ({
    rank, node: Math.floor(rank / devices), npu: rank % devices,
    container_pid: 3100 + rank, command: 'python3 src/train_moe.py', attach_ready: true
  }));
  const processes=candidates.filter(p=>members.includes(p.rank));
  const scopes={
    A:{name:'目标组短采',count:32,groups:'EP 5',devices:[5],processes},
    B:{name:'跨组对照',count:96,groups:'EP 4、5、6',devices:[4,5,6],processes:candidates}
  };
  const initialProfiling = {
    mode:'dynamic', active_sessions:0, tool:'msProf CLI', attach_ready:candidates.length,
    clock_skew_ms_max:1, output:'/local/prof'
  };

  // One packed sequence per rank per step. Dashboard rates count input tokens only.
  const throughput = ms => Number((worldSize * sequenceLength / ms / 10).toFixed(1));
  const baselineMs = 3200;
  const normalRate = throughput(baselineMs);
  const slowRate = throughput(5120);
  const steps = Array.from({length:360}, (_,i) => {
    const step = currentStep - 359 + i;
    const alert = alerts.find(event => event.step===step);
    const ms = alert?.elapsed_ms ?? baselineMs + (i * 29 % 81) - 40;
    return {step, ms, batch:batchSteps.includes(step)?'code_dense':'mixed', rate:throughput(ms)};
  });
  const json = value => JSON.stringify(value,null,2);
  const files = {
    'README.md': `# MoE 混合语料续训 · 演示
任务 ${job} 在 ${nodes} 台八卡节点上运行，共 ${cardCount} 张卡，分成 ${groups.length} 个专家并行组。
每张卡每步处理一条打包后的 2,048 token 序列。监控展示全作业每秒处理的输入 token 数。
平台在提交时设置 PROFILING_MODE=dynamic，提供训练镜像、moe_engine 和分布式启动参数。
数据队列在目标步前两步报告批次标签。code_dense 表示代码占比至少 80%。
runtime/ 是首次查询时的快照。进程清单覆盖同一训练阶段的 EP 4、5、6，各节点 8 个进程共用一个训练容器。框架为每步保留分层路由计数和阶段标记，平台按需拉取摘要。
AlltoAll 的 dispatch 将输入送往专家，combine 把结果发回原卡。`,
    'scripts/run_mix.sh': `#!/usr/bin/env bash
set -eu
torchrun --nnodes=${nodes} --nproc-per-node=${devices} --node-rank="$NODE_RANK" \\
  --master-addr="$MASTER_ADDR" --master-port="$MASTER_PORT" \\
  src/train_moe.py --config configs/mix.json`,
    'src/train_moe.py': `import argparse
import json
import os
import torch
import torch_npu
from moe_engine import continue_training

parser = argparse.ArgumentParser()
parser.add_argument("--config", required=True)
args = parser.parse_args()
torch.npu.set_device(int(os.environ["LOCAL_RANK"]))
with open(args.config, encoding="utf-8") as stream:
    continue_training(**json.load(stream))`,
    'configs/mix.json': json({
      model:'MoE-16B', layers:24, experts, top_k:topK, expert_parallel_size:epSize,
      sequence_length:sequenceLength, sequences_per_rank:1, gradient_accumulation:1,
      datasets:['text','code'], batch_notice_steps:2, log_collective_stage:true,
      expert_counts:'per_step_summary', checkpoint:'/ckpt/moe16b/mix-r06'
    }),
    'cluster/rank_mapping.json': json({world_size:worldSize, nodes, local_world_size:devices,
      experts_per_rank:experts/epSize, ep_groups:groups})
      .replace(/"ranks": \[[^\]]+\]/g, row=>row.replace(/\s+/g,' ')),
    'cluster/environment.json': json({source:'训练平台 · 任务预检（模拟）', os:'Linux', npu:'Atlas A2',
      devices, cann:'9.2.0 Beta1', msprof:'可用', PROFILING_MODE:'dynamic', clock_sync:'已启用'}),
    'runtime/job_status.json': json({job_id:job, status:'RUNNING', world_size:worldSize,
      current_step:currentStep, total_steps:24000, snapshot:'首次查询'}),
    'runtime/profiling_status.json': json(initialProfiling),
    'runtime/process_mapping.json': json(candidates),
    'runtime/step_metrics.csv': ['step,batch,elapsed_ms,ten_thousand_tokens_per_sec',
      ...steps.map(row=>[row.step,row.batch,row.ms,row.rate].join(','))].join('\n'),
    'runtime/alerts.json': json(alerts),
    'logs/data_queue.log': batchSteps.map(step =>
      'step='+(step-2)+' batch_ready target_step='+step+' batch=code_dense').join('\n'),
    'logs/collectives.log': alerts.map(event => '[通信告警] '+Object.entries(event)
      .map(([key,value]) => key+'='+value).join(' ')).join('\n')
  };

  const fmt=n=>n.toLocaleString('en-US');
  const extra=alerts.reduce((s,a)=>s+a.elapsed_ms-baselineMs,0);
  const impact=(100*extra/(baselineMs*steps.length)).toFixed(2)+'%';
  const normalStep=6472, slowStep=6532;
  const average=sequenceLength*topK;
  // Distribute remaining routes in pairs so all 131,072 tasks are accounted for.
  const others=members.filter(rank=>rank!==149 && rank!==85);
  const events=members.map((rank,i)=>{
    const j=others.indexOf(rank);
    const delta=(j%2?-1:1)*(60+Math.floor(j/2)*17);
    const count=rank===149?13312:rank===85?4096:(j<6?3776:3792)+delta;
    const start=rank===85?0:rank===149?62:1+i%6;
    const end=rank===149?74:rank===85?73:72+i%2;
    const compute=rank===149?84:rank===85?25:24+i%3;
    return {rank,start,end,compute,count,unit:(1000*compute/count).toFixed(2)};
  });
  const late=events.find(e=>e.rank===149), early=events.find(e=>e.rank===85);
  const question='@'+job+'\n\n这轮续训加了代码数据后，吞吐偶尔从每秒 790 万 token 掉到 500 万左右，还有通信慢的告警。训练不能停，帮我看看下次出现时怎么采，尽量控制开销。';
  const planRows=[
    ['连接方式','Dynamic Attach · <code>--dynamic=on --pid=&lt;容器 PID&gt;</code>'],
    ['记录内容','<code>--task-time=l1</code> · 计算任务与集合通信'],
    ['启动条件','队列提前两步提示 <code>code_dense</code>（代码占比 ≥ 80%），平台发送 <code>start</code>'],
    ['采集预算','观察 12 分钟，最多 2 次，每次最长 15 秒'],
    ['停止条件','目标步完成或超时即 <code>stop</code>，窗口间只读日志，任务结束后 <code>quit</code>'],
    ['关联数据','框架已有的训练步、分层阶段标记和专家路由计数']
  ];
  const comparison=[['分发完成时差','3 → 4 ms'],['Rank 149 专家计算','26 → 84 ms'],
    ['组内计算中位数','25 → 25 ms'],['回传开始时差','5 → 62 ms']];
  const plan=version=>({dynamic:true,version});
  const approval='选方案 A。观察 12 分钟，最多采两次，别扩大范围。抓到后直接分析，有结果通知我。';
  const checks=[
    ['正在查看最近的训练日志','已读取 360 步的吞吐和批次标签'],
    ['正在比对慢步和通信告警','4 次明显降速均伴随 EP 5 回传告警'],
    ['正在核对批次预告和进程状态','队列可提前两步预告，目标进程支持动态连接'],
    ['正在比较采集范围和开销','已比较目标组短采与跨组对照']
  ];
  function intro(p,stopped=false,completed=p.index*2) {
    if(stopped&&!p.configured)return '<p>已停止检查，未连接训练进程。</p>';
    if(!p.configured)return '<div class="dc-check dc-checks" role="status"><span class="codicon codicon-loading codicon-modifier-spin"></span>'+checks[completed][0]+'…</div>';
    const rows=checks.map(([,result])=>
      '<div class="dc-check"><span class="codicon codicon-check"></span>'+result+'</div>').join('');
    return '<details class="constraint-tool-call"><summary>已查看训练日志、通信告警和运行配置</summary>'+rows+'</details>'+
      '<p>最近 360 步有 4 次明显降速，都出现在高代码占比批次，且都伴随 <strong>EP 5 第 16 层 AlltoAll 回传告警</strong>。另外两个同类批次正常。</p>'+
      '<p>每次报慢的卡都不同。要分清是通信本身变慢，还是有卡晚到，得看同一次回传里各张卡什么时候进入、什么时候完成。</p>'+
      '<p>数据队列会提前两步预告这类批次。训练可以照常跑，等收到预告再开始采集，目标步结束就停。</p>'+
      '<div class="dc-options"><b>动态采集方案</b><div><strong>A　目标组短采</strong><span>32 个进程</span></div>覆盖 EP 5，定位组内晚到的成员。'+
      '<div><b>B　跨组对照</b><span>96 个进程</span></div>加采 EP 4 和 6，判断其他组是否也有相似波动。'+
      '<small>观察 12 分钟 · 最多 2 次 · 每次上限 15 秒</small></div>'+
      '<p><strong>推荐 A。</strong>四次告警都指向 EP 5。先完整覆盖这一组就能比较时间差，比 B 少采 64 个进程。你希望先查这一组，还是同时采两组作对照？</p>';
  }
  function elapsed(p) {
    const seconds=Math.floor(stream.filter(r=>r.step>6416 && r.step<=p.step).reduce((sum,r)=>sum+r.ms,0)/1000+
      (p.recording?Math.max(0,p.seconds-6.4):0));
    return {seconds,text:[Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':')};
  }
  function taskSummary(p,choice='A') {
    const {count}=scopes[choice];
    if(p.recording)return '目标步 '+fmt(p.round===1?normalStep:slowStep)+' · 已采 '+p.seconds+' / 15 秒';
    if(p.state==='匹配进程')return count+' 个目标进程 · 正在匹配容器 PID';
    if(!p.round)return count+'/'+count+' 已连接 · 等待批次预告，尚未采集';
    if(p.round===1)return '第 6,472 步正常，已停采并保留对照。等待下一批次。';
    if(!p.received)return '第 6,532 步吞吐下降 37.5% · 已停采，回收摘要中';
    if(p.received<32)return 'EP 5 摘要到位 30/32 · 待回收 Rank 117、149';
    if(!p.valid)return '摘要已收齐 · 正在校验同次通信事件';
    if(p.step===6536)return 'EP 5 已对齐 · 正在比较回传前的计算';
    if(p.step===6537)return '正在核对第 16 层路由计数和计算耗时';
    return '正在评估慢步对训练进度的影响';
  }
  function taskCard(task) {
    const p=phases[task.index],done=p.index===last,clock=elapsed(p);
    const scope=scopes[task.choice];
    const info=task.stopped?'已结束任务，训练仍在运行。':done?'2 次采集 · 命中 1 次 · 有效到位 '+scope.count+'/'+scope.count:taskSummary(p,task.choice);
    return '<div class="dc-task"><div class="dc-head"><b>MoE 训练通信异常排查</b><span>'+(task.stopped?'已停止':done?'已完成':'运行中')+'</span></div>'+
      '<small>'+task.id+'　·　方案 '+task.choice+'　·　'+scope.count+' 个进程</small>'+
      '<div class="dc-info" role="status">'+info+'</div>'+(task.stopped||done?'':'<progress value="'+clock.seconds+'" max="720"></progress>')+
      '<div class="dc-foot"><span>'+(done?'采集用时 21.12 秒':'已观察 '+clock.text+' / 12:00')+'</span>'+
      '<a href="#task" data-action="dynamic-task" data-id="'+task.id+'">'+(done||task.stopped?'查看任务记录':'查看任务')+' ↗</a></div></div>';
  }
  function findings(p,esc,choice='A') {
    if(p.step<6536)return '';
    let html='<p><strong>第 6,532 步捕获异常。</strong>吞吐从对照步的 '+normalRate+' 万降至 '+slowRate+' 万 token/s。EP 5 的 32 份记录已对齐。</p>'+(choice==='B'?'<p>同一步 EP 4、6 的回传开始时差分别为 6、5 ms，未见同等幅度的波动。</p>':'')+'<p>第 16 层的时间差主要出现在回传之前。报慢的 Rank 85 比 Rank 149 早 '+(late.start-early.start)+' ms 进入回传，两者的完成时间仅相差约 '+(late.end-early.end)+' ms，接近时钟同步误差。</p>'+
      '<div class="capture-comparison">'+evidenceCard('正常步 → 慢步','6,472 → 6,532',comparison,esc)+'</div>';
    if(p.step>=6537)html+='<p>同一步里，Rank 149 分到 13,312 份任务，是组内平均值的 <strong>3.25 倍</strong>。它和 85 每千份任务分别用时 '+late.unit+' 和 '+early.unit+' ms。单位任务用时接近，支持第 16 层负载不均的判断。</p>'+
      '<p>这层多算了 58 ms，尚不能解释整步多出的 1.92 秒。</p>';
    if(p.step>=6538)html+='<p><strong>影响范围</strong>　异常后连续 6 步吞吐恢复到每秒约 790 万 token。最初检查的 360 步里，4 次慢步累计多用 7.66 秒，占同期基准耗时的 '+impact+'。</p>';
    if(p.index===last)html+='<p><strong>建议继续训练，保留轻量监控。</strong>目前未见持续降速，同一步的记录已足以核对第 16 层负载，采集已结束，无需补采。</p>'+
      '<p><strong>下一步</strong>　专家 36 接到 9,728 份任务，优先检查它的路由分布。调整后用同类批次复核负载峰值和回传时差。若连续 3 步降速超过 20%，建议先告警，再确认是否扩大排查范围。</p>';
    return html;
  }
  function matches(value) {
    return (value.includes(job)||value.includes(label)) && !/不要采|先别采|取消|暂不|别开始/.test(value);
  }
  const styles=`
    .choices{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0}
    .choices button[aria-pressed=true]{background:#234e78;border-color:#6ca8e6;color:white}
    .band text{fill:#dfecff}
    input[type=range]{width:55%;accent-color:#6eb4fa}
    .ranks span{text-align:center;border-radius:4px;padding:4px 0;background:#21344a}
    .mark{cursor:pointer}.mark:hover .hit,.mark:focus .hit{stroke:#ebc381;fill:#4a3923}
    select{color:#deebfa;background:#172637;border:1px solid #456180;padding:6px;border-radius:5px}
    .duo{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin:10px 0}
    .duo div{border-left:2px solid #4279af;background:#192330;padding:8px 12px}
    .duo b{display:block;color:#c5dffb}
    .conclusion h1{margin-top:0}
    .conclusion h2{border-top:1px solid #314050;margin:14px 0 6px;padding-top:12px}
    .conclusion p{color:#d2dce7}
    .conclusion dl{margin:12px 0 0;display:grid;grid-template-columns:auto 1fr;gap:8px 16px}
    .conclusion dt{color:#a9b9ca}
    .conclusion dd{margin:0}
    .conclusion dd b{color:#83dec8}
    #rankDiff{margin-top:14px;border-top:1px solid #2b3949;padding-top:12px}
    .rankmap{background:linear-gradient(#182535,#10151b);border-radius:6px}
    @media(max-width:460px){.duo{grid-template-columns:1fr}.rankmap text{font-size:15px}}
    .compare{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:12px 0}
    .compare button{display:grid;gap:6px;text-align:left;padding:13px;background:#121c28}
    .compare button[aria-pressed=true]{background:#162e46;border-color:#68b2fa;box-shadow:inset 0 2px #68b2fa}
    .compare b{font-size:15px}.compare em{font-size:20px}.compare small{white-space:normal}
    .node-grid{display:grid;grid-template-columns:repeat(16,1fr);gap:4px;margin:10px 0}
    .node-grid button{display:grid;gap:2px;font:11px Consolas,monospace;background:#121c25;padding:5px 3px;border-color:transparent}
    .node-grid button[aria-pressed=true]{border-color:#92caff}.node-grid i{height:5px;border-radius:1px;background:#344256}
    .node-grid .main{background:#62c9ae}.node-grid .ref{background:#5796f4}
    @media(max-width:510px){.node-grid{grid-template-columns:repeat(8,1fr)}.compare button{padding:8px}}
    h1{font-size:clamp(18px,3vw,23px);line-height:1.4} header .metrics{margin-bottom:0}
    .metrics b{overflow-wrap:anywhere}.metrics div{min-width:0}
    button{font:inherit;color:#c5dcf4;cursor:pointer;background:#202e3e;border:1px solid #39526d;border-radius:5px;padding:5px 11px}
    button:hover,button:focus-visible{background:#304c69}button.primary{background:#1767b7;color:white;border-color:#3982cd}
    svg{display:block;width:100%;margin:12px 0 4px}text{font:12px "Microsoft YaHei",sans-serif;fill:#a9b9ca}
    .hint{padding:9px 12px;background:#182536;border-left:3px solid #589ce1;color:#d4e6fa;border-radius:3px}
    .ranks{display:grid;grid-template-columns:repeat(8,1fr);gap:5px;margin:10px 0}
    .ranks button{padding:4px 0;min-width:0;background:#232a34;border-color:#384352;color:#c1cad5}
    .ranks .linked{background:#18314e;border-color:#2c527c;color:#acd6ff}
    .ranks .recording{background:#295b91;color:white}
    .ranks .valid{background:#133a35;border-color:#25665c;color:#97e4d2}
    .ranks .missing,.ranks .late{background:#50371d;border-color:#996734;color:#ffcb89}
    .ranks button:hover,.ranks [aria-pressed=true]{outline:1px solid white}
    .strip{display:flex;align-items:end;gap:3px;position:relative;height:138px;margin:20px 0 6px}
    .strip i{background:#548fcd;flex:1;border-radius:3px 3px 0 0}
    .strip i:hover{background:white}.strip .hot{background:#efb466}
    .strip span{position:absolute;width:100%;border-top:1px dashed #c1d8f4;pointer-events:none}
    .heat{display:grid;grid-template-columns:54px repeat(6,1fr);text-align:center;gap:3px;margin:10px 0}
    .heat span{padding:5px 0;border-radius:3px;font-size:12px}
    .log{display:grid;grid-template-columns:65px 1fr;gap:5px}
    .bar i{transition:width .3s}.bar .active{background:#619fea}
    #process{margin-bottom:8px;color:#abcdf4} [hidden]{display:none!important}
    #snapshot header,#snapshot section,#snapshot+section{padding:12px 15px;margin-bottom:10px}
    #snapshot .metrics{margin-top:8px}#snapshot .metrics div{padding:7px 10px}
    #snapshot h1{margin-top:3px}#snapshot h2,#snapshot+section h2{margin-bottom:6px}
    #snapshot p{margin:5px 0}
    @media(min-width:650px){.ranks{grid-template-columns:repeat(16,1fr)}}
    @media(max-width:480px){.ranks{grid-template-columns:repeat(4,1fr)}text{font-size:15px}}
  `;
  function header(heading,subtitle,metrics) {
    return '<header><div class="pair"><code>msProf　/　动态采集 · 模拟</code>'+status('训练运行中')+
      '</div><h1>'+heading+'</h1><p>'+job+'　·　'+subtitle+'</p><div class="metrics">'+metrics+'</div></header>';
  }
  const hint=s=>'<p class="hint">'+s+'</p>';

  function trend(rows,windows=[]) {
    const x=i=>54+584*i/(rows.length-1);
    const y=v=>10+(820-v)*.25;
    const label=(a,b,s)=>'<text x="'+a+'" y="'+b+'">'+s+'</text>';
    const bands=windows.map((target,i)=>{
      const start=rows.findIndex(r=>r.step===target-2);
      if(start<0)return '';
      const end=Math.min(start+2,rows.length-1);
      return '<rect x="'+(x(start)-4)+'" width="'+(x(end)-x(start)+8)+'" y="4" height="128" fill="#4188cd" opacity=".28"/>'+label(Math.min(595,x(start)),69,'窗口 '+(i+1));
    }).join('');
    const axis=[800,650,500].map(v=>label(8,y(v)+4,v)+'<path stroke="#2a3848" d="M54 '+y(v)+'H638"/>').join('');
    const dots=rows.map((r,i)=>{
      const a=alerts.find(e=>e.step===r.step);
      const rank=a?.rank ?? (r.step===slowStep ? 85 : null);
      const dense=r.batch==='code_dense';
      const tip='第 '+fmt(r.step)+' 步 · '+r.rate+' 万 token/s · '+r.ms+' ms · '+(dense?'高代码占比':'混合批次')+
        (rank?' · EP 5 / Rank '+rank+' / AlltoAll 回传 '+(a?.combine_ms??(early.end-early.start))+' ms':'');
      const width=584/(rows.length-1);
      return '<g transform="translate('+x(i)+' 0)"><title>'+tip+'</title>'+
        (dense?'<circle cy="108" r="4" fill="#80bcff"/>':'')+
        (rank?'<circle cy="'+y(r.rate)+'" r="4" fill="#efb466"/><path fill="#efb466" d="M0 120l5 9h-10Z"/>':'')+
        '<rect fill="transparent" x="'+(-width/2)+'" width="'+width+'" height="134"/></g>';
    }).join('');
    return '<svg viewBox="0 0 658 155" role="img" aria-label="吞吐、批次与回传告警，横轴为训练步">'+axis+bands+
      '<polyline fill="none" stroke="#68bbae" stroke-width="2" points="'+rows.map((r,i)=>x(i)+','+y(r.rate)).join(' ')+'"/>'+
      (windows.length?'':'<rect id="cursor" x="0" y="4" height="131" width="16" rx="4" fill="#80bcff" fill-opacity=".17" stroke="#80bcff"/>')+
      label(2,112,'批次')+label(2,130,'告警')+dots+label(49,150,fmt(rows[0].step))+label(603,150,fmt(rows.at(-1).step))+'</svg>'+
      '<small>吞吐（万 token/s）　<span style="color:#80bcff">● 高代码占比</span>　<strong>▲ 回传告警</strong>'+(windows.length?'　蓝色区间为采集窗口':'')+'</small>';
  }
  function inspection({locked=false,choice='A'}={}) {
    if(locked){
      const scope=scopes[choice];
      return header('方案 '+choice+' · '+scope.name,'创建时的配置快照 · Dynamic Attach',
        metric('目标组',scope.groups,'32 个节点')+metric('进程数',scope.count,'每节点 '+scope.devices.length+' 个')+
        metric('观察时长','12 分钟','不自动扩大范围')+metric('窗口上限','2 × 15 秒','目标步完成即停'))+
        section('执行配置',table(['参数','已确认设置'],planRows))+
        section('节点与进程映射','<small>绿色为 EP 5，蓝色为对照组。选择节点查看命令。</small>'+
          '<div id="topology">'+topology(choice,0)+'</div><div id="nodeDetail">'+nodeDetail(choice,0)+'</div>');
    }
    const samples=batchSteps.map(step=>'<button data-sample="'+step+'">'+fmt(step)+'</button>').join('');
    return header('动态采集方案对比','训练运行中 · 判断通信延长是否与组内成员晚到有关',
      metric('训练规模',cardCount+' 卡','384 个专家并行组')+metric('重点通信组','EP 5','4 次回传告警')+
      metric('采集窗口','最多 2 次','每次上限 15 秒')+metric('观察时长','12 分钟','从创建任务起算'))+
      section('推荐 A · 先完整覆盖告警所在组',
        '<p>只采报慢的卡会漏掉可能晚到的成员。A 能比较同一次回传的全部成员，比 B 少采 64 个进程。需要验证波动是否跨组时再选 B。</p>'+
        '<div class="compare"><button data-scope="A"><b>A　目标组短采 · 推荐</b><em>32 个进程</em><small>EP 5　·　每节点 1 个 PID</small><span>上限 960 进程秒</span></button>'+
        '<button data-scope="B"><b>B　跨组对照</b><em>96 个进程</em><small>EP 4、5、6　·　每节点 3 个 PID</small><span>上限 2,880 进程秒</span></button></div>'+
        '<small>选择方案预览范围和命令，不会开始或更改采集。绿色为 EP 5，蓝色为对照组。</small>'+
        '<div id="topology">'+topology('A',0)+'</div><div id="nodeDetail">'+nodeDetail('A',0)+'</div>'+
        '<small>每列代表一台八卡节点，从上到下为 NPU 0–7。选择节点查看对应容器 PID。</small>')+
      section('覆盖范围与代价',
        table(['配置项','A · 目标组','B · 跨组对照'],[
          ['通信域','EP 5','EP 4、5、6'],['节点 × 每节点进程','32 × 1','32 × 3'],['集群进程覆盖','0.26%','0.78%'],
          ['单次上限','480 进程秒','1,440 进程秒'],['两次上限','960 进程秒','2,880 进程秒'],
          ['相对数据量估算','1×','约 3×'],['证据范围','组内晚到与回传时长','另两组同层、同一步的对照']
        ])+
        '<p>进程秒按进程数乘采集秒数计算。假设各进程事件密度接近，B 的数据量约为 A 的 3 倍。训练耗时增幅需实测。对照组处于同一训练阶段，输入分片不同，不能据此排除网络问题。</p>')+
      section('两方案共用参数与执行策略',table(['配置项','设置'],planRows)+
        '<p>训练启动前已设置 <code>PROFILING_MODE=dynamic</code>。msProf 负责按 PID 连接、启停和本地输出。模拟平台负责队列通知、跨节点协调、超时停止与优先解析摘要。采到有效异常后不再开启新窗口。</p>'+
        '<p>验收条件为目标组事件齐全，步号、层号、通信组、操作序号可匹配，时钟同步满足比较精度。未命中或证据不全时报告缺口，不自动扩大范围。</p>')+
      section('触发依据 · 360 步历史观测',trend(steps)+
        '<p>选择高代码占比批次，核对目标步与告警进程。</p><div class="choices">'+samples+'</div><div id="selectedBatch"></div>'+
        '<p>4 次慢步对应不同的告警进程，均在 EP 5 第 16 层回传。采集整个通信组才能区分早到等待和晚到。其余 354 个普通批次未出现同类慢步。</p>')+
      section('采集窗口推演 · 提前两步触发',
        '<p>用选中批次的步时估算窗口。拖动上限检查覆盖情况，仅作推演，不更改当前任务。</p>'+
        '<div class="pair"><label for="budget">窗口上限　<output id="limit"></output></label><input type="range" id="budget" min="6" max="18" value="15" step="0.5"></div><div id="forecast"></div>');
  }
  function topology(choice,node){
    return '<div class="node-grid">'+processes.map(p=>{
      const cells=Array.from({length:devices},(_,i)=>'<i class="'+(i===5?'main':scopes[choice].devices.includes(i)?'ref':'')+'"></i>').join('');
      const label=scopes[choice].processes.filter(r=>r.node===p.node).map(r=>'Rank '+r.rank+' / NPU '+r.npu+' / PID '+r.container_pid).join(' · ');
      return '<button data-node="'+p.node+'" title="'+label+'" aria-pressed="'+(p.node===node)+'">'+String(p.node).padStart(2,'0')+cells+'</button>';
    }).join('')+'</div>';
  }
  function nodeDetail(choice,node){
    const procs=scopes[choice].processes.filter(p=>p.node===node);
    return '<b>节点 '+node+' · 方案 '+choice+'</b>　'+procs.map(p=>'Rank '+p.rank+' / NPU '+p.npu).join('　')+
      '<pre>msprof --dynamic=on --pid='+procs.map(p=>p.container_pid).join(',')+' --task-time=l1 --output=/local/prof/'+job+'/node_'+node+'</pre>';
  }
  function forecast(doc,step) {
    const item=steps.find(r=>r.step===step);
    doc.getElementById('cursor').setAttribute('x',46+584*steps.indexOf(item)/(steps.length-1));
    const alert=alerts.find(a=>a.step===step);
    const limit=Number(doc.getElementById('budget').value);
    doc.getElementById('limit').textContent=limit+' 秒';
    for(const b of doc.querySelectorAll('[data-sample]'))b.setAttribute('aria-pressed',Number(b.dataset.sample)===step);
    doc.getElementById('selectedBatch').innerHTML=hint('第 '+fmt(step)+' 步　'+item.rate+' 万 token/s　·　'+item.ms+' ms　·　'+
      (alert?'Rank '+alert.rank+' 回传 '+alert.combine_ms+' ms':'吞吐正常，无告警'));
    const lead=baselineMs*2/1000;
    const duration=item.ms/1000;
    const margin=limit-lead-duration;
    doc.getElementById('forecast').innerHTML=windowBand(step,lead,duration,limit)+
      '<p>前两步按基准共 '+lead+' 秒，目标步 '+duration+' 秒。'+
      (margin<0?'<strong>窗口不足，预计漏掉 '+(-margin).toFixed(2)+' 秒。</strong>':'<em>可覆盖目标步，余量 '+margin.toFixed(2)+' 秒。</em>')+'</p>';
  }
  function windowBand(step,lead,duration,limit) {
    const x=t=>18+t*33;
    const end=lead+duration;
    return '<svg class="band" viewBox="0 0 632 102" role="img" aria-label="提示、前两步、目标步与窗口上限">'+
      '<text x="18" y="17">start</text><text x="'+(x(end)-6)+'" y="17" text-anchor="end">目标结束 '+end.toFixed(2)+' s</text>'+
      [0,1,2].map(i=>{
        const left=x(i*lead/2), w=33*(i===2?duration:lead/2);
        return '<rect x="'+left+'" y="28" width="'+(w-2)+'" height="35" rx="4" fill="'+(i===2?'#20685f':'#22456d')+'"/><text x="'+(left+w/2)+'" y="50" text-anchor="middle">'+fmt(step-2+i)+'</text>';
      }).join('')+
      '<path d="M18 74H612" stroke="#405067"/><path d="M'+x(limit)+' 25V78" stroke="#f1bb72" stroke-width="2" stroke-dasharray="4 3"/>'+
      '<text x="'+x(limit)+'" text-anchor="end" y="94" style="fill:#efbd7a">上限 '+limit+' s</text><text x="18" y="94">0 s</text></svg>';
  }
  // Step is the last completed step. Advance quiet periods faster than capture windows.
  const phases=[
    [6400,'检查日志','核对近期吞吐和告警。'],
    [6401,'定位异常','核对 EP 5 分组、通知和动态连接条件。'],
    [6403,'待选择方案','已对比目标组短采和跨组对照，尚未连接。'],
    [6416,'匹配进程','按节点核对目标容器 PID、NPU 和训练任务实例。'],
    [6420,'已连接','目标进程全部连接。时钟偏差 ≤ 1 ms，输出目录可写。尚未采集。'],
    [6445,'等待提示','仅跟踪训练步和队列通知。'],
    [6469,'采集中','收到第 6,472 步的批次提示，发送 start。',1,0],
    [6470,'采集中','记录分发、专家计算与回传事件。',1,3.2],
    [6471,'采集中','正在覆盖第 6,472 步。',1,6.4],
    [6472,'已停采','已发送 stop。第 6,472 步吞吐正常，保留作对照。',1,9.6,32],
    [6498,'等待提示','保留连接，暂停性能采集。等待下一次高代码占比批次。',1,9.6,32],
    [6529,'采集中','收到第 6,532 步的提示，再次发送 start。',2,0],
    [6530,'采集中','目标进程已开始记录。',2,3.2],
    [6531,'采集中','正在覆盖第 6,532 步。',2,6.4],
    [6531,'采集中','目标步仍未结束，继续采集。',2,9.6],
    [6532,'已停采','吞吐降至 491.5 万 token/s，Rank 85 报告回传慢。已发送 stop，优先解析通信摘要。',2,11.52],
    [6534,'回收摘要','摘要到位 30/32 · 待回收 Rank 117、149。',2,11.52,30],
    [6535,'校验事件','EP 5 的 32 份摘要已收齐，正在匹配同一步、层、通信域和操作序号。',2,11.52,32],
    [6536,'组内对齐','EP 5 通信事件 32/32 已对齐，原始文件仍在后台回收。',2,11.52,32],
    [6537,'负载核对','框架路由计数已对齐。Rank 149 的任务量为平均值的 3.25 倍。',2,11.52,32],
    [6538,'影响评估','异常后 6 步吞吐已恢复。正在对照历史慢步的累计耗时。',2,11.52,32],
    [6538,'已结束','路由计数与计算明细已对齐，执行 quit。训练继续，保留轻量监控。',2,11.52,32]
  ].map(([step,state,note,round=0,seconds=0,received=0],index)=>({
    index,step,state,note,round,seconds,received,configured:step>=6403,executing:step>=6416,recording:state==='采集中',
    valid:received===32 && state!=='校验事件'?32:0
  }));
  const last=phases.length-1;
  const dwell=p=>p.state==='待选择方案'?5000:p.step>=6536?6500:p.recording?3000:4000;
  const stream=Array.from({length:phases.at(-1).step-currentStep},(_,i)=>{
    const step=currentStep+i+1;
    const inWindow=[normalStep,slowStep].some(target=>step>=target-2 && step<=target);
    const ms=step===slowStep?5120:inWindow?baselineMs:baselineMs+(i*29%41)-20;
    return {step,ms,rate:throughput(ms),batch:[normalStep,slowStep].includes(step)?'code_dense':'mixed'};
  });
  function monitorBody({choice='A'}={}) {
    return '<div id="snapshot"></div>'+
      section('EP 5 · 进程与数据到位情况',
        '<div id="coverage"></div><div class="ranks">'+processes.map(p=>
          '<button data-rank="'+p.rank+'" title="节点 '+p.node+' · NPU '+p.npu+' · PID '+p.container_pid+'">'+p.rank+'</button>').join('')+
        '</div><div id="process"></div><div id="reference"></div>'+
        detail('核对目标进程与连接命令',nodeDetail(choice,0)+
          table(['Rank','节点','NPU','容器 PID'],scopes[choice].processes.map(p=>[p.rank,p.node,p.npu,p.container_pid]))))+
      section('训练吞吐与采集时段','<div id="trend"></div>');
  }
  function paint(doc,{index,stopped,choice='A'}) {
    const {count,groups:scope}=scopes[choice];
    const get=id=>doc.getElementById(id);
    if(!get('snapshot'))return;
    const p=phases[index], done=index===last, closed=done||stopped;
    const rows=steps.slice(-8).concat(stream.slice(0,p.step-currentStep));
    const connected=p.step>=6420&&!closed;
    const target=[0,normalStep,slowStep][p.round];
    const note=stopped?'任务已提前结束，训练继续。仅保留已取得的证据。':p.note;
    const clock=elapsed(p);
    get('snapshot').innerHTML=header('MoE 训练通信异常排查','方案 '+choice+' · '+scope+' · '+(closed?'结束时快照':'加速演示 · 观察上限 12 分钟'),
      metric('已完成训练步',fmt(p.step),'共 24,000 步')+metric('最新吞吐',rows.at(-1).rate+' 万','token/s')+
      metric('连接进程',(connected?count:0)+' / '+count,closed?'已断开':connected?'已连接':'匹配中')+
      metric('采集状态',stopped?'提前结束':p.state,'窗口 '+p.round+' / 2'))+
      section('观察进度 · '+clock.text+' / 12:00',
        '<div class="bar"><i style="width:'+clock.seconds/720*100+'%"></i></div>'+
        '<b>'+ (target?'目标步 '+fmt(target):'等待批次信号')+'</b>'+
        '<div class="pair"><small>窗口用时 · 目标步完成即停</small><code>'+p.seconds+' / 15 s</code></div>'+
        '<div class="bar"><i class="'+(p.recording&&!closed?'active':'')+'" style="width:'+p.seconds/15*100+'%"></i></div>'+
        hint(note)+'<div class="pair"><small>训练与采集独立运行</small>'+
        (closed?status('会话已关闭','mute'):'<button data-run="stop">结束采集并断开</button>')+'</div>');
    get('trend').innerHTML=trend(rows,[normalStep,slowStep].slice(0,p.round));
    const pending=p.received===30;
    const valid=p.valid===32;
    get('reference').innerHTML=choice==='B'?'<small>对照组 EP 4、6　·　'+(valid?'各 32/32 已对齐':p.received?'各 32/32 摘要已回收，校验中':'尚无本窗口摘要')+'</small>':'';
    const ratio=valid?'32/32 · 100%':stopped?'未完成校验':'待校验';
    get('coverage').innerHTML='<div class="pair">摘要回收 '+p.received+'/32'+(pending?' · 93.8%':'')+
      '<small>'+(pending?'橙色待回收 · Rank 117、149':p.round===2&&valid?'橙色标记最晚进入回传的 Rank 149':valid?'绿色表示目标事件已对齐':p.received?'已收到，校验中':'选择 Rank 查看进程')+'</small>'+
      '<span class="'+(valid?'yes':'mute')+'">有效到位 '+ratio+'</span></div>';
    for(const button of doc.querySelectorAll('[data-rank]')){
      const rank=Number(button.dataset.rank);
      button.className=valid?(p.round===2&&rank===149?'late':'valid'):
        pending&&[117,149].includes(rank)?'missing':p.received?'linked':closed?'':p.recording?'recording':connected?'linked':'';
    }
  }
  function selectRank(doc,rank) {
    const p=processes.find(p=>p.rank===rank);
    for(const b of doc.querySelectorAll('[data-rank]'))b.setAttribute('aria-pressed',Number(b.dataset.rank)===rank);
    doc.getElementById('process').textContent='Rank '+rank+'　·　node_'+p.node+'　·　NPU '+p.npu+'　·　容器 PID '+p.container_pid+'　·　'+p.command;
  }
  function recordsBody(){
    return '<div id="recordHead"></div>'+section('采集窗口 · 选择记录核对覆盖范围',
      '<div class="choices" id="windows"></div><div id="windowDetail"></div>')+
      section('执行与回收记录','<div id="log" class="log"></div>');
  }
  function paintRecords(doc,plan){
    const get=id=>doc.getElementById(id);
    if(!get('windows'))return;
    const current=phases[plan.index];
    const windows=[1,2].map(i=>phases.slice(0,plan.index+1).findLast(p=>p.round===i))
      .filter(p=>p && (!p.recording||plan.stopped));
    const picked=windows.find(p=>p.round===Number(get('windows').dataset.choice))||windows.at(-1);
    const total=windows.reduce((sum,p)=>sum+p.seconds,0);
    const ready=windows.filter(p=>p.valid===epSize);
    const ended=plan.index===last;
    get('recordHead').innerHTML=header('方案 '+(plan.choice||'A')+' · 动态采集记录','已停止的窗口 · 截至第 '+fmt(current.step)+' 步',
      metric('已停采',windows.length+' / 2','计划最多两次')+metric('累计时长',total.toFixed(2)+' s','不含等待时间')+
      metric('完成校验',ready.length+' / '+windows.length,'按窗口统计')+
      metric('原始文件',ended?'已回收':!windows.length?'暂无停采窗口':plan.stopped?'待核实':'回收中','节点本地输出'));
    get('windows').innerHTML=windows.map(p=>'<button data-window="'+p.round+'" aria-pressed="'+(p===picked)+'">窗口 '+p.round+' · '+fmt(p.round===1?normalStep:slowStep)+' 步</button>').join('');
    if(!picked){
      get('windowDetail').innerHTML='<p>暂无已结束的窗口。</p>';
      get('log').textContent=plan.stopped?'任务提前结束。':current.note;
      return;
    }
    const target=picked.round===1?normalStep:slowStep;
    const item=stream.find(r=>r.step===target);
    const valid=picked.valid===epSize;
    const result=picked.recording?'提前终止，目标步未覆盖':picked.round===1?'正常对照':'捕获慢步';
    const missing=picked.received===30;
    const cells=members.map(rank=>{
      const absent=missing&&[117,149].includes(rank);
      return '<span class="'+(valid?'valid':absent?'missing':'')+'">'+rank+'</span>';
    }).join('');
    get('windowDetail').innerHTML='<div class="pair"><b>'+result+'</b><code>'+picked.seconds+' s'+(picked.recording?'':'　·　'+item.rate+' 万 token/s')+'</code></div>'+
      (picked.recording?'':windowBand(target,6.4,item.ms/1000,15))+
      '<div class="pair">摘要 '+picked.received+'/32　·　'+(valid?'有效到位 100%':missing?'缺 Rank 117、149':'有效性待核实')+
      '<small>EP 5 · 第 16 层回传</small></div><div class="ranks">'+cells+'</div>'+
      (plan.choice==='B'&&valid?'<p>EP 4、6 各 32/32 有效，共 96 个进程。</p>':'')+
      '<small>输出目录示例 · 节点 0</small><pre>/local/prof/'+job+'/node_0/PROF_'+target+'</pre>';
    get('log').innerHTML=(plan.stopped?'<code>'+fmt(current.step)+'</code><span>提前结束，已断开采集。</span>':'')+
      phases.slice(0,plan.index+1).filter(p=>p.executing&&!p.recording||p.recording&&!p.seconds).reverse().map(p=>'<code>'+fmt(p.step)+'</code><span>'+p.note+'</span>').join('');
  }

  // Normal and slow records share the same rank order and device time reference per collective.
  const control=events.map(({rank},i)=>{
    const count=average+(i%2?1:-1)*(40+Math.floor(i/2)*6);
    const compute=rank===149?26:24+i%3;
    return {rank,start:rank===85?0:i%6,end:15+i%2,count,compute,unit:(1000*compute/count).toFixed(2)};
  });
  const cohorts=[control,events];
  function rankChart(index,rank) {
    const set=cohorts[index];
    const selected=set.find(e=>e.rank===rank);
    const x=i=>42+i*18;
    const y=t=>188-2*t;
    const bars=set.map((e,i)=>{
      const hot=e.rank===rank;
      const color=hot?'#f4bd72':e.rank===85?'#7bd8c7':'#5e9cde';
      const caption='Rank '+e.rank+' · 进入 '+e.start+' ms · 完成 '+e.end+' ms · 回传 '+(e.end-e.start)+' ms';
      return '<g class="mark" role="button" tabindex="0" data-pick="'+e.rank+'" aria-label="'+caption+'"><title>'+caption+'</title>'+
        '<rect class="hit" x="'+(x(i)-8)+'" y="18" width="17" height="171" rx="4" fill="'+(hot?'#473620':'transparent')+'"/>'+
        '<path d="M'+x(i)+' '+y(e.start)+'V'+y(e.end)+'" stroke="'+color+'" stroke-width="4" stroke-linecap="round"/>'+
        '<circle cx="'+x(i)+'" cy="'+y(e.start)+'" r="4" fill="'+color+'"/>'+
        (hot||e.rank===85&&Math.abs(i-members.indexOf(rank))>1||i%4===0&&Math.abs(i-members.indexOf(rank))>1?'<text x="'+x(i)+'" y="208" text-anchor="middle" style="fill:'+color+'">'+e.rank+'</text>':'')+'</g>';
    }).join('');
    return '<svg class="rankmap" viewBox="0 0 632 220" aria-label="32 个 Rank 回传进入与完成时间">'+
      [0,20,40,60,80].map(t=>'<text x="5" y="'+(y(t)+4)+'">'+t+'</text><path d="M31 '+y(t)+'H616" stroke="#2b3949"/>').join('')+
      bars+'<path stroke="#f4bd72" stroke-dasharray="4 4" opacity=".75" d="M31 '+y(selected.start)+'H616"/>'+
      '<text x="610" y="'+(y(selected.start)-8)+'" style="fill:#ffcf83;paint-order:stroke;stroke:#121a27;stroke-width:4px" text-anchor="end">Rank '+rank+' · '+selected.start+' ms 进入</text>'+
      '</svg><div class="pair"><b>Rank '+rank+'</b><span>进入 '+selected.start+' ms　完成 '+selected.end+' ms　耗时 '+(selected.end-selected.start)+' ms</span></div>';
  }
  function compareRank(doc,index,rank){
    const chart=doc.getElementById('rankChart');
    chart.dataset.window=index;
    chart.dataset.rank=rank;
    for(const b of doc.querySelectorAll('[data-cohort]'))b.setAttribute('aria-pressed',Number(b.dataset.cohort)===index);
    const list=cohorts.map(set=>set.find(e=>e.rank===rank));
    doc.getElementById('rankChoice').value=rank;
    chart.innerHTML=rankChart(index,rank);
    const rows=[['任务量','count',' 份'],['专家计算','compute',' ms'],['回传开始','start',' ms'],['每千份用时','unit',' ms']];
    doc.getElementById('rankDiff').innerHTML='<div class="pair"><b>Rank '+rank+' · 两个窗口对照</b><small>正常步 → 慢步</small></div>'+
      '<div class="duo">'+rows.map(([name,key,unit])=>'<div><small>'+name+'</small><b>'+list.map(e=>fmt(e[key])).join(' → ')+unit+'</b></div>').join('')+'</div>';
  }
  function analysis() {
    const cells=values=>values.map(v=>'<span style="background:'+(v>=50?'#884631':v>=30?'#73512d':v>10?'#414351':'#1b4948')+'">'+v+'</span>').join('');
    return section('第 16 层 · 32 个 Rank 的回传区间',
      '<div class="pair"><div class="choices"><button data-cohort="0">6,472 正常步</button><button data-cohort="1">6,532 慢步</button></div>'+
      '<label>对照进程 <select id="rankChoice">'+members.map(r=>'<option value="'+r+'">Rank '+r+'</option>').join('')+'</select></label></div>'+
      '<small>最早进入为 0 ms。圆点为进入，上端为完成。点击竖线切换 Rank，绿色为告警卡 85，橙色为当前选择。</small>'+
      '<div id="rankChart"></div><div id="rankDiff"></div>'+
      hint('慢步中，'+[early,late].map(e=>'Rank '+e.rank+' 在 '+e.start+' ms 进入、'+e.end+' ms 完成。').join('')+'开始时差无法直接当作纯等待耗时。')+
      detail('事件对齐口径','<p>按训练步、通信组、层号、操作序号匹配，节点时钟偏差 ≤ 1 ms。只统计目标事件完整且可对齐的成员。</p>'))+
      section('跨层对比 · 回传开始时差（ms）',
        '<div class="heat"><b>步 / 层</b><b>L4</b><b>L8</b><b>L12</b><b>L16</b><b>L20</b><b>L24</b><b>6,472</b>'+cells([4,5,3,5,4,4])+'<b>6,532</b>'+cells([5,21,37,62,32,19])+'</div>'+
        '<p>抽查的 6 层中有 5 层时差扩大到 19 ms 以上，第 16 层最明显。分发完成时差仅从 3 ms 增至 4 ms。</p>');
  }
  function conclusion(choice) {
    const scope=scopes[choice];
    return '<header class="conclusion"><h1>'+analysisTitle+'</h1>'+
      '<small>训练任务 '+job+'　·　截至第 6,538 步　·　方案 '+choice+'（'+scope.groups+'）</small>'+
      '<h2>分析结论</h2>'+
      '<p>第 6,532 步吞吐较对照步下降 <b>37.5%</b>。EP 5 第 16 层发生 AlltoAll 回传延迟，Rank 149 比告警进程 Rank 85 晚 <b>'+(late.start-early.start)+' ms</b> 进入回传。</p>'+
      '<p>Rank 149 的专家任务量为组内平均值的 <b>3.25 倍</b>，专家计算较对照步增加 58 ms。证据支持该层存在负载不均，整步增加的 1.92 秒仍有待解释。</p>'+
      '<dl><dt>训练建议</dt><dd><b>继续训练。</b>随后连续 6 步吞吐已恢复，保留吞吐和通信告警监控。</dd>'+
      '<dt>采集建议</dt><dd><b>结束本轮采集，暂不补采。</b>两个窗口的目标事件均已对齐，每次有效到位 '+scope.count+'/'+scope.count+'（100%），已有路由计数可用于核查专家负载。</dd></dl></header>';
  }
  function decision({choice='A'}={}) {
    const bars=events.map(e=>'<i class="'+(e===late?'hot':'')+'" style="height:'+e.count/140+'%" title="Rank '+e.rank+' · '+fmt(e.count)+' 份"></i>').join('');
    return conclusion(choice)+
      section('异常步与对照步比较',
        '<p>两个窗口均覆盖高代码占比批次。第 6,472 步吞吐正常，第 6,532 步触发 EP 5 回传告警。</p>'+
        table(['观测指标','第 6,472 步','第 6,532 步','变化'],[
          ['单步耗时','3.20 s','5.12 s','+1.92 s'],
          ['吞吐（万 token/s）',normalRate,slowRate,'−37.5%'],
          ['第 16 层回传开始时差','5 ms','62 ms','+57 ms'],
          ['Rank 149 专家计算耗时','26 ms','84 ms','+58 ms']
        ])+
        '<p>第 6,533 至 6,538 步吞吐恢复至每秒约 790 万 token。初查的 360 步中，4 次慢步较每步 3.2 秒的基准累计多用 '+extra/1000+' 秒，占同期基准耗时 1,152 秒的 '+impact+'。该比例仅反映初查时段的慢步影响。</p>')+
      analysis()+
      (choice==='B'?section('同一步跨组核对',hint('第 6,532 步第 16 层回传开始时差　EP 4 为 6 ms，EP 5 为 62 ms，EP 6 为 5 ms。对照组未见同幅度的延后，仍需考虑输入分片差异。')):'')+
      section('第 16 层专家负载与计算耗时分析',
        '<div class="pair"><small>第 6,532 步 · 框架路由计数 32/32</small><strong>Rank 149　13,312 份</strong></div>'+
        '<div class="strip">'+bars+'<span style="bottom:'+average/140+'%"></span></div>'+
        '<div class="pair"><small>Rank 5</small><small>虚线 · 平均 4,096 份</small><small>Rank 253</small></div>'+
        '<p>Rank 149 上的专家 36 收到 9,728 份任务，专家 37 收到 3,584 份。</p>'+
        table(['Rank','任务量','专家计算','每千份用时'],[early,late].map(e=>[e.rank,fmt(e.count),e.compute+' ms',e.unit+' ms']))+
        hint('两张卡每千份任务的计算耗时接近。Rank 149 的任务量增加与计算延长相符，优先核查专家 36 的路由分布。')+
        detail('核对全部任务量与计数口径','<p>每张卡输入 2,048 个 token，每个 token 分给两个专家。本批无填充和丢弃，共 131,072 份任务。</p>'+
          table(['Rank','任务量','专家计算'],events.map(e=>[e.rank,fmt(e.count),e.compute+' ms']))))+
      section('后续排查与处置条件',
        '<p>不同层的计算与通信可能重叠，各层时差无法直接相加。当前仅捕获一次慢步，尚不足以将整步降速归因于代码数据或单个专家。</p>'+
        table(['观察条件','建议动作'],[
          ['当前已恢复','检查专家 36 路由分布，调整后用同类批次复核负载与回传时差'],
          ['连续 3 步吞吐较基准下降超过 20%','触发告警，评估跨层补采，核对整步关键路径'],
          ['步数停滞且心跳异常','立即告警，转平台现场取证，保留相关进程栈和日志，由负责人评估停训']
        ])+'<p><small>本轮采集已结束，两个窗口累计采集 21.12 秒，原始文件已回收，采集连接已断开。</small></p>');
  }
  function update(doc,version,plan) {
    if(version===2)paint(doc,plan);
    if(version===3)paintRecords(doc,plan);
  }
  function bind(doc,version,plan,stop) {
    update(doc,version,plan);
    if(version===1){
      let sample=6374,choice=doc.getElementById('budget')?'A':plan.choice,node=0;
      function showScope(){
        for(const b of doc.querySelectorAll('[data-scope]'))b.setAttribute('aria-pressed',b.dataset.scope===choice);
        doc.getElementById('topology').innerHTML=topology(choice,node);
        doc.getElementById('nodeDetail').innerHTML=nodeDetail(choice,node);
      }
      showScope();
      doc.addEventListener('click',event=>{
        const b=event.target.closest('[data-scope],[data-node]');
        if(!b)return;
        if(b.dataset.scope)choice=b.dataset.scope;
        else node=Number(b.dataset.node);
        showScope();
      });
      if(!doc.getElementById('budget'))return;
      const draw=()=>forecast(doc,sample);
      doc.getElementById('budget').oninput=draw;
      doc.addEventListener('click',event=>{
        const target=event.target.closest('[data-sample]');
        if(target){sample=Number(target.dataset.sample);draw();}
      });
      draw();
    }
    if(version===2){
      selectRank(doc,5);
      doc.addEventListener('click',event=>{
        const button=event.target.closest('button');
        if(button?.dataset.rank)selectRank(doc,Number(button.dataset.rank));
        if(button?.dataset.run==='stop')stop();
      });
    }
    if(version===3){
      doc.getElementById('windows').onclick=event=>{
        const choice=event.target.closest('[data-window]');
        if(!choice)return;
        doc.getElementById('windows').dataset.choice=choice.dataset.window;
        paintRecords(doc,plan);
      };
    }
    if(version===4){
      const chart=doc.getElementById('rankChart');
      const pick=rank=>compareRank(doc,Number(chart.dataset.window),Number(rank));
      doc.getElementById('rankChoice').onchange=event=>pick(event.target.value);
      doc.addEventListener('click',event=>{
        const mark=event.target.closest('[data-pick]');
        if(mark)pick(mark.dataset.pick);
        const mode=event.target.closest('[data-cohort]');
        if(mode)compareRank(doc,Number(mode.dataset.cohort),Number(chart.dataset.rank));
      });
      chart.onkeydown=event=>{
        if(event.target.dataset.pick && ['Enter',' '].includes(event.key)){
          event.preventDefault();
          const rank=event.target.dataset.pick;
          pick(rank);
          chart.querySelector('[data-pick="'+rank+'"]').focus();
        }
      };
      compareRank(doc,1,149);
    }
  }
  function report(options) {
    const i=options.version-1;
    return page(pages[i],[inspection,monitorBody,recordsBody,decision][i](options),styles);
  }
  return {label,title,project,files,approval,scopes,taskSummary,intro,taskCard,findings,matches,report,reportLabels,pages,phases,dwell,bind,update,question,plan};
})();
