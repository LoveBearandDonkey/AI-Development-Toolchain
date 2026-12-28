window.MS_CAPTURE_DEMO = (() => {
  const label='训练性能采集',title='msProf · 计算与通信采集方案';
  const {files,plans,tib,script,budget,stage,profiles,candidates}=window.CaptureScenario;
  const [device,initial,advanced]=profiles;
  const questions=[
    `@scripts/run_pretrain.sh　@configs/parallel_config.yaml
@configs/runtime_config.yaml　@logs/run_1214.log

这个 70B 模型的万卡训练吞吐低于预期。下一轮用 msProf 采稳定训练阶段连续约 10 步的数据，我要看计算和通信重叠了多久、还有多少通信时间没被计算覆盖。

跳过初始化和预热，记录主机下发任务的时间，不改训练代码。先比较一下采集配置，估算各自的数据量和采集期间每步会多花多少时间。`,
    '总配额是 2.5 TiB，原始数据和解析结果都算在内，至少留出 0.25 TiB。每台机器都要保留计算耗时，通信明细可以只采部分节点，但要连续采约 10 步。关掉主机接口采集，比较一下方案，给我推荐一套配置。',
    '选方案 C。帮我生成启动脚本，每台机器用同一条命令启动，保留原训练脚本。'
  ];
  function evidenceCard(title,caption,rows,esc){
    return '<div class="cap-revision"><header><strong>'+esc(title)+'</strong><span>'+esc(caption)+'</span></header><dl>'+
      rows.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl></div>';
  }
  function code(esc){
    const lines=script.trimEnd().split('\n');
    const highlight=line=>esc(line).replace(/(^#.*|--[a-z-]+|\$\w+|\b(?:if|then|fi|set|source|msprof|mkdir|exit|echo|cd)\b)/g,
      t=>'<b style="color:'+({'#':'#8fb698','-':'#8acaff','$':'#f3cc89'}[t[0]]||'#d9afff')+'">'+t+'</b>');
    return `<div class="cap-code">
      <div class="cap-bar"><strong>scripts/run_profile.sh</strong><button data-action="capture-expand">独立打开 ↗</button></div>
      <div class="cap-info">Shell · 新增文件 · 方案 C <button data-action="capture-copy">复制代码</button></div>
      <div class="cap-scroll" tabindex="0"><div class="cap-lines">${lines.map((line,i)=>`<div class="cap-line cap-add"><span>${i+1}</span><i>+</i><code>${highlight(line)}</code></div>`).join('')}</div></div>
      <div class="cap-bottom">新增 ${lines.length} 行 · 保留原入口<button data-action="capture-save">下载脚本</button></div></div>`;
  }
  async function cardAction(button,action) {
    const card=button.closest('.cap-code');
    const text=script;
    if(action==='capture-copy'){
      try {
        await navigator.clipboard.writeText(text);
        button.textContent='已复制';
      }catch{
        const area=document.createElement('textarea');
        area.value=text;
        area.readOnly=true;
        area.style.cssText='width:100%;height:96px';
        card.append(area);
        area.select();
        if(document.execCommand('copy')){
          area.remove();
          button.textContent='已复制';
        }else{
          button.textContent='请按 Ctrl+C';
          area.onblur=()=>area.remove();
        }
      }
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
    a.download='run_profile.sh';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }

  function tools(items){
    return '<details class="constraint-tool-call"><summary><span class="codicon codicon-tools"></span> 工具检查 · '+items.length+' 项完成（演示）</summary>'+
      items.map(t=>'<div style="padding:3px 8px"><span style="color:#49b897">✓</span> '+t+'</div>').join('')+'</details>';
  }
  function completedRounds(esc){
    const [a,b,c,d]=candidates;
    const answers=[
      tools(['解析 run_pretrain.sh · 每节点一次 torchrun','读取平台镜像记录 · PyTorch + torch_npu','检查并行配置 · TP 8 × PP 8 × DP 160','计算预热结束时间和稳定步均值','按分析目标筛选 CLI 参数并核对依赖','按 10,240 个进程估算容量及采集期间的单步开销'])+
      `<p>上次试跑在第 60 秒结束预热，之后 25 步平均每步 1.8 秒。我把采集时段定在应用启动后第 70–88 秒，约 10 步。三种配置都覆盖全部 1,280 台服务器，用 L1 记录计算和集合通信。</p>
      <p><b>1 · ${device.name}</b>　${tib(device.total)}。可以计算通信重叠时间，每步预计多 ${device.tiers[0].extraMs} 毫秒。<br>
      <b>2 · ${initial.name}</b>　${tib(initial.total)}。增加 Runtime 接口记录，每步预计多 ${initial.tiers[0].extraMs} 毫秒。<br>
      <b>3 · ${advanced.name}</b>　${tib(advanced.total)}。同时跟踪 AscendCL 和 Runtime 调用，每步预计多 ${advanced.tiers[0].extraMs} 毫秒。</p>
      <p><strong>推荐方案 2。</strong> 你还需要查看主机下发任务的时间。Runtime 记录能帮助检查设备空闲前的下发间隙。相比方案 3，省去 AscendCL 接口记录可少占 ${tib(advanced.total-initial.total)}。</p>
      <p>我会用 <code>--application</code> 启动原脚本，保留 torchrun 和训练代码。以上为演示估算，完整步数需对照本轮日志确认。</p>`,
      tools(['扣除预留空间，计算可用额度','关闭 Runtime 接口并复算全部节点的采集成本','按节点映射展开 8 个流水线阶段','反推 L1 和 L0 的整秒采集时长','对比四种方案的覆盖范围和数据量','校验样本阶段的 TP 和 DP 组完整性'])+
      `<p>扣除预留空间后，原始数据和解析结果合计可用 <strong>2.25 TiB</strong>。关掉主机接口后，全部节点都开 L1 最多采 ${b.tiers[0].duration} 秒，只相当于约 ${b.steps} 步。</p>
      <p>我比较了四个候选方案。</p>
      <p><b>A · ${a.name}</b>　${tib(a.total)}。保留全部节点 18 秒明细，适合比较 8 个阶段。<br>
      <b>B · ${b.name}</b>　${tib(b.total)}。覆盖全部节点，适合快速检查约 ${b.steps} 步。<br>
      <b>C · ${c.name}</b>　${tib(c.total)}。样本节点采约 10 步明细，全部节点保留计算耗时。<br>
      <b>D · ${d.name}</b>　${tib(d.total)}。只记录 160 台样本，适合单阶段分析。</p>
      <p><strong>推荐方案 C。</strong> 比 v1 方案 2 少占 ${tib(initial.total-c.total)}，在预留空间的前提下，能同时保留约 10 步通信明细和所有节点的计算耗时。</p>
      <p>我选了流水线中间的第 4 个阶段（PP ${stage}），避开首尾的嵌入和输出层。它在 160 个数据并行副本上各占一台机器，可以对比相同层的计算和通信，保留 8 个完整的数据并行通信组。</p>`+
      evidenceCard('方案 C · 逐节点配置','v2',[
        ...c.tiers.map((t,i)=>[i?'其余 1,120 台':'样本 160 台',`${t.level.toUpperCase()} · ${t.delay}–${t.end} 秒，单步耗时预计增加 ${t.impact}`]),
        ['原始与解析',tib(c.raw)+' + '+tib(c.db)],
        ['预计合计',tib(c.total)+'，剩余 '+tib(budget-c.total)]
      ],esc)+
      '<p>样本以外的节点只能对照基础耗时，无法据此推断全模型的通信重叠比例。两档都关闭主机接口，采集后也无法回溯 Runtime 调用。</p>',
      tools(['核对方案 C 的节点分档与时间窗口','生成 scripts/run_profile.sh','核对启动参数及按作业、节点隔离的输出路径'])+
      `<p><strong>已在演示工程新增 scripts/run_profile.sh。</strong> 脚本核对静态拓扑，根据 NODE_RANK 选择 L1 或 L0，通过 msProf 启动原来的 run_pretrain.sh。采集窗口结束后训练继续。</p>`+code(esc)+
      `<p>平台在项目根目录对每台机器执行 <code>bash scripts/run_profile.sh</code>，沿用 NODE_RANK、MASTER_ADDR、MASTER_PORT 和唯一 RUN_ID。先核对镜像、节点顺序、本地空间和解析临时空间。</p>
      <p>数据写入 <code>/local/prof/$RUN_ID/node_$NODE_RANK/PROF_*</code>。检查原始文件和 msprof_*.db，对照本轮日志选取完整训练步，在样本节点比较计算与通信区间。演示未提交训练。</p>`
    ];
    return questions.map((q,i)=>{
      const plan={version:Math.min(i+1,plans.length)};
      const response={html:answers[i],capturePlan:plan};
      if(i<plans.length)response.reportPlan=plan;
      return [q,response];
    });
  }
  function reply(value,previous,esc){
    let index=questions.indexOf(value);
    if(index<0 && previous?.version===2 && /方案\s*C|分层|你推荐的|确认|生成.*脚本/i.test(value))index=2;
    if(index<0 && previous && /预算|配额|2\.5/.test(value))index=1;
    if(index<0 && /msprof|训练性能采集/i.test(value))index=0;
    return index<0?null:completedRounds(esc)[index][1];
  }
  return {label,title,files,reply,report:window.captureReport,cardAction,completedRounds,tools,evidenceCard};
})();
