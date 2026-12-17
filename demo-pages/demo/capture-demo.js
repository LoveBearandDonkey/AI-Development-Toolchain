window.MS_CAPTURE_DEMO = (() => {
  const label = '训练性能采集';
  const title = 'msProf · 万卡通信采集方案';
  const question = `我们在 1,280 台八卡节点上跑 70B 模型预训练，10,240 个 Rank，TP 8、PP 8、DP 160。最近三次从同一个检查点恢复，分别在全局 Step 198、200、202 出现慢步。平时一步 1.8 秒，慢的时候要 4.2 秒。几个节点的日志都显示梯度 AllReduce 等了很久，但每次报慢的 Rank 都不一样。

下一轮仍从 Step 180 完成后的检查点恢复。平台会拉起全部进程，train.py 里每次 train_step(batch) 完成一个全局更新，包含梯度累积。我们能改训练循环，不能为了排查单独重跑万卡。各节点有 /local/prof 本地盘，平台会分批回收文件。

帮我安排一次采集。要保留全量数据，但别让我等所有文件传完才知道先查哪里。原始数据总量最好在 2.5 TiB 以内，采集期间步时增幅控制在 3% 以内。你会怎样区分某个 Rank 晚到和通信本身变慢？先给我方案，确认后再出接入代码。`;

  const examples={
    budget:'2.5 TiB 是硬上限，没法再申请空间。万卡任务只有一次采集机会，第 198 到 202 步都要覆盖。平台可以先回收可疑通信组的摘要，这能解决容量问题吗？',
    group:'我核对了三轮日志，最早报慢的几个 Rank 不同，但都落在 DP 组 27。平台能导出这组全部 160 个 Rank 的名单，也支持组内 Level1、其他 Rank 走 Level0。先按这个范围出新版。',
    unknown:'三轮日志指向不同的 DP 组，目前圈不出可疑组。五步窗口和 2.5 TiB 上限都先保留。',
  };
  const ranks = 10240;
  const budget = 2560;
  const resumed = 180;
  const history = [198,200,202];
  const range = p => 'Step '+p.first+'–'+p.last;
  const size = p => p.gib.toLocaleString('en-US')+' GiB';
  function plan(steps, level=1, slow=1) {
    const first = 200 - Math.floor(steps/2);
    const seconds = Number(((steps-slow)*1.8+slow*4.2).toFixed(1));
    const rate = [10,20,27][level];
    const mib = Number((8 + seconds*rate).toFixed(1));
    const gib = Math.ceil(mib*ranks/1024);
    const last = first+steps-1;
    const hits = history.filter(step=>step>=first && step<=last).length;
    return {steps,level,first,last,seconds,mib,gib,hits,skip:first-resumed-2,impact:[0.9,2.5,3.2][level]};
  }
  function verdict(p) {
    if (!p.level) return '缺少集合通信明细';
    if (p.impact>3) return 'Runtime 超出扰动目标';
    if (p.gib>budget) return '预计超过容量预算';
    if (p.hits<3) return '可能漏采第 198、202 步';
    return '覆盖三次历史慢步位置';
  }
  function answer(steps,esc,state={steps,version:1}) {
    const p=plan(steps);
    const stress=plan(steps,1,2);
    const parts=[
      ['这轮先抓什么', '我会在下一次恢复训练时，让全部 10,240 个 Rank 记录 '+range(p)+'，保留 Level1 通信明细。'+
        (steps===5?'三次慢步落在三个不同位置。五步是同时覆盖这三个位置的最短连续窗口。若慢步贴着边界，只能从一侧选相邻正常步。':'这版按你的要求缩到三步，原始数据减少 720 GiB。但历史上的三次慢步只覆盖第 200 步那一次。除非已有更准的触发信号，我仍建议五步。')],
      ['为什么耗时最长的 Rank 未必最可疑','同一次 AllReduce 中，早到的进程可能等得最久。先按 TP、PP 坐标找到对应的 DP 组，再用全局步、梯度桶、通信序号和数据量核对操作。日志中轮流报慢的 Rank 可能属于不同组，直接混在一起排序会误导排查。'],
      ['从检查点算起','第 180 步已经完成，恢复后的第一次更新是第 181 步。跳过 '+p.skip+' 次更新，第 '+(p.first-1)+' 步预热，然后记录 '+steps+' 步。只在完整更新后调用一次 prof.step()，避免梯度累积把窗口提前。用原有平台启动配置，各 Rank 分目录写本地盘。'],
      ['什么时候能开始分析','平台先收各 Rank 的步号、通信组、操作序号、开始与结束时间及文件索引。某个目标组 160 个成员到齐并通过时钟校验后，就能先比较这一组。缺成员时只标线索，不能判定谁最后到达。全量文件继续回收，优先拉取可疑 Rank 和同组正常 Rank 的 Timeline。'],
      ['怎样验证两种解释','若最晚进入时间明显推迟，而最后到达至集体完成的时间接近正常步，先查晚到者之前的计算、数据等待和主机下发。若到达时间接近，完成阶段仍显著拉长，再对照链路拥塞、重传和内存读写监控。先核对事件时间口径，避免把主机排队当成设备等待。'],
      ['开销与止损','按窗口内一个慢步计算，约 '+size(p)+'，全局还余 '+(budget-p.gib)+' GiB。若出现两个慢步，约 '+size(stress)+'，'+(stress.gib>budget?'会超出预算 '+(stress.gib-budget)+' GiB。需要提前申请余量，或接受窄窗口的漏采风险。':'仍在预算内。')+'步时增幅 2.5% 是示例估算，需用已有同负载短采记录校准。'],
    ];
    const next=steps===5?'如果容量是硬限制，可以回复“改成 3 步”。接受当前窗口和预算风险后，回复“确认”查看接入代码。':'回复“改成 5 步”恢复历史覆盖，或回复“确认”查看三步版本的接入代码。';
    const rows=[plan(5),plan(3),plan(5,2)].map(o=>['Level'+o.level+' · '+o.steps+' 步',size(o),o.impact+'%',verdict(o)]);
    const headers=['候选','原始数据','步时增幅','取舍'];
    const table='<div class="chat-table-scroll"><table><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+
      rows.map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
    return {
      capturePlan:state,reportPlan:state,
      html:parts.map(([h,b])=>'<p><strong>'+esc(h)+'。</strong>'+esc(b)+'</p>').join('')+table+
        '<p>上述为采前估算。分批分析依赖平台的摘要提取和汇总能力。</p>'+reportLink(state,esc)+
        '<p>'+next+(steps===5?' '+draft('budget','试着提出预算约束'):'')+'</p>',
      copyText:[...parts.map(pair=>pair.join('。')),headers.join(' | '),...rows.map(row=>row.join(' | ')),next].join('\n\n'),
    };
  }

  function source({steps,group}) {
    const p=plan(steps);
    const rankConfig=group ? [
      'import json',
      '# 使用与本次运行对应的 DP 组成员名单',
      'with open(os.environ["PROFILE_DP_RANK_MAP"], encoding="utf-8") as stream:',
      '    members = json.load(stream)["'+group+'"]',
      'if len(members) != 160 or len(set(members)) != 160 or any(',
      '    type(member) is not int or not 0 <= member < 10240 for member in members',
      '):',
      '    raise ValueError("Expected 160 unique global ranks in DP group '+group+'")',
      'level = profiler.ProfilerLevel.Level1 if rank in members else profiler.ProfilerLevel.Level0',
      '',
    ].join('\n') : '';
    return `import os
from pathlib import Path
import torch_npu.profiler as profiler

# 在分布式初始化后、恢复 Step 180 的训练循环处接入
rank = int(os.environ["RANK"])
output = Path("/local/prof") / os.environ["PROFILE_RUN_ID"] / f"rank_{rank}"
output.mkdir(parents=True, exist_ok=True)

${rankConfig}config = profiler._ExperimentalConfig(
    profiler_level=${group?'level':'profiler.ProfilerLevel.Level1'},
    aic_metrics=profiler.AiCMetrics.AiCoreNone,
    export_type=[profiler.ExportType.Db],
)
with profiler.profile(
    activities=[profiler.ProfilerActivity.CPU, profiler.ProfilerActivity.NPU],
    schedule=profiler.schedule(
        skip_first=${p.skip}, wait=0, warmup=1, active=${steps}, repeat=1,
    ),
    on_trace_ready=profiler.tensorboard_trace_handler(str(output)),
    experimental_config=config,
    profile_memory=False, with_stack=False, record_shapes=False,
) as trace:
    for batch in train_loader:
        train_step(batch)
        trace.step()  # 每个全局更新一次`;
  }
  function code(state,esc) {
    const {steps,group,version}=state;
    const p=plan(steps);
    const lines=source(state).split('\n');
    const old=['for batch in train_loader:', '    train_step(batch)'];
    const render=(line,i,removed)=>`<div class="cap-line ${removed?'cap-del':'cap-add'}"><span>${i+1}</span><i>${removed?'−':'+'}</i><code>${esc(line)}</code></div>`;
    const note='已按 '+range(p)+' 生成训练循环改动。请在平台为本次运行统一设置唯一的 PROFILE_RUN_ID，沿用原有启动参数，并确认每个进程有全局 RANK。'+(group?'在所有节点配置 PROFILE_DP_RANK_MAP，指向同一份平台导出的 JSON。该文件以 DP 组号为键、全局 Rank 列表为值。':'');
    const card=`<div class="cap-code" data-window="${steps}" data-group="${group||0}">
      <div class="cap-bar"><strong><span class="codicon codicon-file-code"></span> train.py</strong><button data-action="capture-expand">独立打开 ↗</button></div>
      <div class="cap-info">Python · v${version} · ${range(p)} · ${group?'分层采集':'Level1'} <button data-action="capture-copy">复制代码</button></div>
      <div class="cap-scroll" tabindex="0"><div class="cap-lines">${old.map((line,i)=>render(line,i,true)).join('')}${lines.map((line,i)=>render(line,i,false)).join('')}</div></div>
      <div class="cap-bottom">接入示例 · 未写入工作区 <button data-action="capture-save">下载 Python 片段</button></div></div>`;
    return {capturePlan:state,html:'<p>'+note+'</p>',trailingHtml:card+'<p>此片段负责各 Rank 采集。通信组映射、摘要提取与分批回收由平台接入。先核对运行 ID、首个全局步和各节点空间，再随原任务发起。</p>',copyText:note+'\n\n'+source(state)};
  }
  function cardAction(button,action) {
    const card=button.closest('.cap-code');
    const text=source({steps:Number(card.dataset.window),group:Number(card.dataset.group)});
    if(action==='capture-copy'){
      navigator.clipboard.writeText(text).then(()=>button.textContent='已复制').catch(()=>button.textContent='请手动复制');
      return;
    }
    if(action==='capture-expand'){
      const dialog=document.createElement('dialog');
      dialog.className='cap-dialog';
      const clone=card.cloneNode(true);
      const close=clone.querySelector('[data-action="capture-expand"]');
      close.textContent='关闭 ×';
      close.removeAttribute('data-action');
      close.onclick=()=>dialog.close();
      dialog.onclose=()=>dialog.remove();
      dialog.onclick=e=>{
        const target=e.target.closest('[data-action]');
        if(target)cardAction(target,target.dataset.action);
      };
      dialog.append(clone);
      document.body.append(dialog);
      dialog.showModal();
      return;
    }
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
    a.download='train_capture.py';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }
  function draft(key,label) {
    return '<button class="capture-draft" type="button" data-action="capture-draft" data-example="'+key+'">'+label+'</button>';
  }
  function reportLink(state,esc) {
    return '<p><a href="#capture" data-action="capture-view" data-plan="'+esc(JSON.stringify(state))+'"><span class="codicon codicon-link" aria-hidden="true"></span> 查看采集报告 · v'+state.version+'</a></p>';
  }
  function mixed(steps,slow=1) {
    return Math.ceil((160*plan(steps,1,slow).mib+(ranks-160)*plan(steps,0,slow).mib)/1024);
  }
  function versionCard(state,rows,esc) {
    return '<div class="cap-revision"><header><strong>方案变化</strong><span>v'+(state.version-1)+' → v'+state.version+'</span></header><dl>'+
      rows.map(([key,value])=>'<div><dt>'+esc(key)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl></div>';
  }
  function budgetReply(previous,esc) {
    const state={steps:5,version:previous.version+1,blocked:true};
    return {capturePlan:state,reportPlan:state,
      html:'<p><strong>优先回收摘要能让你更早开始分析，原始数据仍按实际采集范围落盘。</strong>五步全 Rank Level1 在一个慢步时预计 2,360 GiB，两个慢步时预计 2,840 GiB，超过硬上限 280 GiB。缩成三步会漏掉第 198 和 202 步。</p><p>如果日志能圈定一个完整的 DP 组，可以保留这组的 Level1，其他 Rank 用 Level0 记录步时和基础时间线。日志能把问题缩到具体组吗？请给出组号、依据，并确认平台能提供完整成员映射。</p>',
      trailingHtml:versionCard(state,[['新增约束','2.5 TiB 硬上限，覆盖 Step 198–202'],['预算冲突','两个慢步预计超出 280 GiB。只调整摘要回收顺序无法降低写盘量。'],['待补信息','可疑 DP 组、圈定依据和成员映射。']],esc)+reportLink(state,esc)+
        '<p class="capture-followup">'+draft('group','补充可疑通信组')+draft('unknown','说明目前无法圈定')+'</p>',
    };
  }
  function groupReply(previous,group,esc) {
    const state={steps:5,version:previous.version+1,group};
    const rows=[['采集范围','全量 Level1 → DP 组 '+group+' 的 160 Rank 用 Level1，其余 10,080 Rank 用 Level0'],['窗口与证据','仍覆盖 3 / 3 个历史位置。可对齐目标组全部通信参与者，其他组保留基础时间线。'],['预计原始数据','2,360 → '+mixed(5)+' GiB；两个慢步时约 '+mixed(5,2)+' GiB。'],['执行前核对','分发本次运行的完整 Rank 名单。校准步时增幅和各节点空间。硬上限需靠平台监测和停止采集机制约束。']];
    return {capturePlan:state,reportPlan:state,
      html:'<p>按你的日志线索缩小 Level1 范围，保留第 198–202 步。平台先回收目标组摘要。160 个成员全部到齐并通过时钟校验后，再比较同一次 AllReduce 的进入和结束时间。</p><p>其他组仍可比较步时。如果真正的异常在其他组，本轮缺少判定谁晚到所需的通信明细。</p>',
      trailingHtml:versionCard(state,rows,esc)+reportLink(state,esc)+'<p>接受其他组的证据取舍后，回复“确认”查看 v'+state.version+' 的接入代码。</p>',
      copyText:rows.map(row=>row.join(' · ')).join('\n'),
    };
  }
  function reply(value,previous,esc) {
    if (value===question) return answer(5,esc);
    if (!previous) return;
    if (previous.blocked) {
      const group=value.match(/DP\s*组\s*(\d+)/i);
      if (group && +group[1]>=1 && +group[1]<=64 && /日志|观测|记录/.test(value) && /名单|映射/.test(value) && !/无法|不能|没有|不支持|不同.{0,6}(组|通信域)/.test(value)) {
        return groupReply(previous,+group[1],esc);
      }
      return {capturePlan:previous,html:'<p>目前仍无法同时满足五步覆盖和容量硬上限。请补充可疑 DP 组和成员映射，或说明哪项约束有调整空间。</p>'+reportLink(previous,esc)};
    }
    if (/^(确认|确认方案|生成代码|确认并生成代码)[。！!]*$/.test(value)) return code(previous,esc);
    if (/硬上限|硬限制|没法再申请/.test(value) && !previous.group) return budgetReply(previous,esc);
    const match=value.match(/(?:改成|改为|采集|记录|缩到|调整为)?\s*([35])\s*步/);
    if (match && !previous.group) {
      const steps=Number(match[1]);
      const state={steps,version:previous.version+1};
      const response=answer(steps,esc,state);
      response.trailingHtml=versionCard(state,[['窗口',range(plan(previous.steps))+' → '+range(plan(steps))],['证据与成本',plan(previous.steps).hits+' → '+plan(steps).hits+' 个历史位置，'+size(plan(previous.steps))+' → '+size(plan(steps))]],esc);
      return response;
    }
  }
  function report(state) {
    const {steps,group,blocked,version}=state;
    const p=plan(steps);
    const stress=plan(steps,1,2);
    if (group) {
      p.gib=mixed(steps);
      stress.gib=mixed(steps,2);
    }
    const options=[plan(steps),plan(steps===5?3:5),plan(steps,0),plan(steps,2)];
    const metrics=[
      ['历史位置覆盖',p.hits+' / 3','次',range(p)],
      ['计划采集范围','10,240','Rank','64 个 DP 组 × 160'],
      ['预计原始数据',p.gib.toLocaleString('en-US'),'GiB','预算 2,560 GiB'],
      ['预计步时增幅',group?'待校准':p.impact,group?'':'%','目标 ≤ 3% · 待校准'],
    ];
    const params=[
      ['任务与并行','70B 预训练 · 1,280 节点 × 8 卡 · TP 8 × PP 8 × DP 160 · 每卡 1 Rank'],
      ['接入位置','train.py · 各 Rank 从 Step 180 完成后恢复 · 每个全局更新推进一次'],
      ['通信范围',group?'DP 组 '+group+' 的 160 成员 Level1，其余 10,080 Rank Level0':'64 个 DP 组全采 · 按实际进程组映射、步号、梯度桶和调用序号对齐'],
      ['采集计划','skip_first='+p.skip+' · wait=0 · warmup=1 · active='+steps+' · repeat=1'],
      ['精度与活动',(group?'组内 Level1、其余 Level0':'Level1')+' · CPU + NPU · 关闭内存、调用栈、Shape 和 AI Core 指标'],
      ['数据交付','DB · /local/prof/{运行 ID}/rank_{全局 Rank} · 平台先收事件摘要，再分批回收全部文件'],
    ];
    return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${title}</title>
    <style>
      *{box-sizing:border-box}body{margin:0;padding:clamp(16px,3vw,38px);font:14px/1.65 "Segoe UI","Microsoft YaHei",sans-serif;color:#16283e;background:white}
      header{display:grid;grid-template-columns:1.2fr 1fr 1fr;gap:12px;padding:22px;border-radius:18px;background:linear-gradient(115deg,#e0efff,#edeaff)}
      .intro{grid-row:span 2;align-self:center}h1,h2,b{color:#0a192f}h1{font-size:23px;line-height:1.3;margin:8px 0}h2{font-size:20px;margin:28px 0 12px}
      .metric{background:#ffffffa8;padding:13px;border-radius:13px}.metric b{display:inline-block;font-size:24px;margin-right:5px}small{display:block;color:#536780;font-size:13px}
      .tag{color:#12654d;background:#def7ea;border-radius:5px;padding:3px 7px;font-size:12px}
      .grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}section{border:1px solid #e1e8f2;border-radius:16px;padding:18px}
      .strip{display:flex;gap:4px;margin:15px 0}.strip span{flex:1;text-align:center;padding:9px 0;background:#e4efff;border-radius:5px;color:#195bbb}.strip .target{background:#1769db;color:white}
      .line{margin:12px 0;background:#edf1f7;height:9px;border-radius:5px;overflow:hidden}.line i{display:block;height:100%;background:#21a57a}
      table{width:100%;border-collapse:collapse;text-align:left}td,th{border-bottom:1px solid #e6edf5;padding:12px 10px;overflow-wrap:anywhere}th{font-weight:500;color:#47617e}tbody tr:first-child.selected{background:#eaf4ff}td:first-child{font-weight:600}footer{margin-top:18px;color:#566a80}
      @media(max-width:760px){header{grid-template-columns:1fr 1fr;padding:14px}.intro{grid-column:span 2}.grid{grid-template-columns:1fr}td,th{padding:8px 4px;font-size:13px}}
    </style><header><div class="intro"><small>70B 预训练 · 万卡通信排查 · v${version}</small><h1>全量采集，按组分析</h1><span class="tag">${blocked?'待解决预算冲突':group?'分层采集 · 待确认':steps===5?'有条件推荐':'窄窗口 · 有漏采风险'}</span><p>${group?'DP 组 '+group+' Level1，其余 Level0':'Level1'} · ${steps} 步<br>从 Step 180 恢复</p></div>
    ${metrics.map(([name,value,unit,note])=>`<div class="metric">${name}<br><b>${value}</b> ${unit}<small>${note}</small></div>`).join('')}</header>
    <h2>这套配置适合本轮吗？</h2>
    <p>${blocked?'五步全量 Level1 在两个慢步时超过硬上限。需确认可疑通信组，或调整约束。':group?'保留目标组通信明细，同时覆盖三个历史位置。其他组只能比较步时和基础时间线。':steps===5?'若能预留额外空间，优先选五步。它覆盖了三次历史慢步的位置，但多一个慢步就可能超过 2.5 TiB。':'三步能减轻落盘压力，但只覆盖一个历史位置。只有慢步已经稳定在第 200 步附近时才建议采用。'}</p>
    <div class="grid"><section><b>历史慢步与计划窗口</b>
    <div class="strip">${history.flatMap((s,i)=>i===2?[s]:[s,s+1]).map(s=>`<span style="${s<p.first||s>p.last?'background:#f1f3f6;color:#647083':''}" class="${history.includes(s)?'target':''}">${s}${history.includes(s)?' ◆':''}</span>`).join('')}</div>
    <small>◆ 标记三次独立运行的慢步。蓝色为本次记录范围，灰色为窗口外。第 ${p.first-1} 步预热。历史覆盖不能保证下次复现。</small></section>
    <section><b>预计占原始数据预算 ${Math.round(p.gib/budget*100)}%</b>
    <div class="line"><i style="width:${p.gib/budget*100}%"></i></div>
    <small>单个慢步时共 ${p.seconds} 秒，${group?'Level1 Rank '+p.mib+' MiB，Level0 Rank '+plan(steps,0).mib+' MiB。':'每 Rank '+p.mib+' MiB，每节点约 '+(p.mib*8/1024).toFixed(2)+' GiB。'}若出现两个慢步，预计 ${size(stress)}，${stress.gib>budget?'超出 '+(stress.gib-budget)+' GiB':'剩余 '+(budget-stress.gib)+' GiB'}。</small></section></div>
    <h2>方案取舍</h2><table><thead><tr><th>方案</th><th>历史覆盖</th><th>原始数据</th><th>步时增幅</th><th>判断</th></tr></thead><tbody>
    ${group?'<tr class="selected"><td>分层 · 5 步</td><td>3 / 3</td><td>'+size(p)+'</td><td>待校准</td><td>仅 DP 组 '+group+' 保留通信明细</td></tr>':''}${options.map((o,i)=>`<tr class="${i||group?'':'selected'}"><td>Level${o.level} · ${o.steps} 步</td><td>${o.hits} / 3</td><td>${size(o)}</td><td>${o.impact}%</td><td>${verdict(o)}</td></tr>`).join('')}</tbody></table>
    <p>保留 Level1。降至 Level0 会损失通信明细，升至 Level2 增加 Runtime 记录，预计超出步时目标。初轮关闭调用栈和内存跟踪，定位可疑计算阶段后再局部补采。</p>
    <h2>开采前需核对</h2>
    <table><tr><th>本地盘</th><td>最紧张节点也要容纳当前窗口。两个慢步时约需 ${(stress.mib*8/1024).toFixed(2)} GiB / 节点，另留解析和临时文件空间。</td></tr>
    <tr><th>训练扰动</th><td>正常步 1,800 ms，3% 对应 54 ms。${group?'按最慢 Rank 实测分层采集的步时增幅。':'示例增幅约 45 ms，仅余 9 ms。'}用同配置短采记录校准，单独检查结束时集中写盘的长尾。</td></tr>
    <tr><th>可比性</th><td>核实进程组映射、跨节点时钟误差和采集端事件口径。若误差接近观察到的进入时间差，暂缓判断谁晚到。</td></tr></table>
    <h2>分批回收时，哪些结论可用？</h2>
    <div class="grid"><section><b>目标组未收齐</b><p>按运行 ID 和通信域列出已到达、缺失的 Rank。先看已有正常步与慢步，保留缺口，避免把最慢文件误认成最慢进程。</p></section>
    <section><b>目标组 160 / 160 到齐后</b><p>核对同一次 AllReduce。比较进入时间跨度和最后到达至操作完成的时长。优先取晚到者和对照 Rank 的时间线，再结合网络和内存监控复核。</p></section></div>
    <h2>完整配置</h2><table>${params.map(([k,v])=>`<tr><th style="width:24%">${k}</th><td>${v}</td></tr>`).join('')}</table>
    <footer>采前演示估算 · 每 Rank 固定 8 MiB，Level0 / 1 / 2 含 CPU 活动按 10 / 20 / 27 MiB/s 计算。默认一个慢步 4.2 秒，其余每步 1.8 秒。总量按 10,240 Rank 等速估计，未计解析副本。组内先分析需平台支持摘要提取，当前报告未接入实测数据。</footer></html>`;
  }
  return {label,title,question,answer,reply,report,cardAction,examples};
})();
