window.MS_CAPTURE_DEMO = (() => {
  const label='训练性能采集',title='msProf · 万卡通信采集方案';
  const {files,plans,tib,runs,script,budget,group,candidates}=window.CaptureScenario;
  const [a,b,c]=plans;
  const ranks=runs.map(r=>r.rank).join('、');
  const questions=[
    `@scripts/run_pretrain.sh　@configs/parallel_config.yaml
@configs/runtime_config.yaml　@logs/

最近三次万卡训练验证都是从同一个 Checkpoint 恢复的。每次跑到第 200 步附近总会慢一下，平时一步 1.8 秒，偶尔要跑到 4 秒多。看日志好像是 AllReduce 等得久，但每次报慢的 Rank 都不一样。

下一轮要从这个 Checkpoint 开始正式训练了。帮我基于现在的脚本配一下 msProf，看看是不是有卡拖慢了通信。尽量少影响训练，先给我看看方案。`,
    '这个数据量太大了。每次任务只有 2.5 TiB，原始数据和解析结果都算在里面。这轮不能重跑，希望第 198 到 202 步附近的异常都能覆盖。平台可以优先回收部分数据，你看看怎么配更合适？',
    '就选你刚才推荐的分层采集吧。先查清 DP 27 里有没有卡拖慢通信，其他节点留基础数据就行。给磁盘留点余量，再帮我确认一下最终采哪些节点、采多久、开销多大。',
    '可以，就按这个方案来。帮我接到当前启动流程里，下一轮直接用这个方案跑。'
  ];
  function revision(i,esc){
    const rows=i===1?[
      ['总配额','2.5 TiB，含解析结果'],
      ['建议调整','全域 L1 → 重点节点 L1，其余 L0'],
      ['预计总量',tib(a.total)+' → '+tib(c.total)],
      ['窗口增时',a.impact+' → 重点 2.0%，普通 0.4%'],
      ['取舍','保留组内通信明细，放弃接口和主机采样']
    ]:[
      ['已选方案','v2 中的 C · 分层采集'],
      ['重点节点','160 台 L1，80–98 秒'],
      ['普通节点','1,120 台 L0，81–97 秒'],
      ['复核结果','预计占用 '+tib(c.total)+'，余 '+tib(budget-c.total)],
      ['覆盖范围','组内 160 个成员，普通节点缺少通信明细']
    ];
    const title=i===1?'初版与推荐方案 C 对比':'分层采集配置复核';
    return '<div class="cap-revision"><header><strong>'+title+'</strong><span>v'+i+' → v'+(i+1)+'</span></header><dl>'+
      rows.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl></div>';
  }
  function code(esc){
    const lines=script.trimEnd().split('\n');
    const highlight=line=>esc(line).replace(/(^#.*|--[a-z-]+|\$\w+|\b(?:if|then|fi|set|source|msprof|mkdir|exit|echo|cd)\b)/g,
      t=>'<b style="color:'+({'#':'#8fb698','-':'#8acaff','$':'#f3cc89'}[t[0]]||'#d9afff')+'">'+t+'</b>');
    return `<div class="cap-code">
      <div class="cap-bar"><strong>scripts/run_profile.sh</strong><button data-action="capture-expand">独立打开 ↗</button></div>
      <div class="cap-info">Shell · 新增文件 · v3 <button data-action="capture-copy">复制代码</button></div>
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
    const answers=[
      tools(['解析 run_pretrain.sh · 每节点启动一次 torchrun','读取 cluster/environment.json · 核对镜像兼容记录','检查 70B 训练配置 · TP 8 × PP 8 × DP 160','比对三次平台告警与通信耗时','检索 cluster/rank_mapping.json · 64 个 DP 组','按 Step 180 恢复记录推算异常窗口','匹配下发与通信预设，检查依赖','估算全域扰动和存储'])+
      `<p><strong>三次报告长等待的 Rank 都在 DP ${group}。</strong> 从日志看，Step 198、200、202 分别耗时 4.13、4.26、4.18 秒。我在工程里查了通信组映射，Rank ${ranks} 属于同一组。</p>
      <p>先到的卡也可能等得最久。建议对齐同一轮 AllReduce，看谁较晚进入通信，再往前查它的计算和主机下发。为保留组外线索，首版覆盖全部 1,280 台节点。</p>
      <p><strong>推荐「下发与通信」。</strong> 用 msProf CLI 拉起原脚本。三轮都从 Step 180 恢复，慢步集中在启动后约 83–95 秒。我把窗口放在 76–102 秒，前后各留约 7 秒。</p>
      <p>L1 保留集合通信，Runtime、AscendCL 和 10 Hz 主机采样辅助排查下发。暂时关闭硬件计数器和算子内存明细。窗口内预计增时 ${a.impact}，原始约 ${tib(a.raw)}，含解析约 ${tib(a.total)}。空间紧张时可以优先保留 DP ${group} 所在节点的明细。</p>`,
      tools(['分解 v1 各项成本，按 2.5 TiB 合计配额复算','复核三次异常的起止时间和偏移余量','展开 DP 27 的 160 个成员并定位节点','核对逐节点启动方式及采集粒度','比较四种范围、时间和精度组合','检查候选方案的通信证据覆盖'])+
      `<p>按你给的 2.5 TiB 配额，如果所有节点都保留通信明细，最多只能采 9 个整秒。三次慢步从最早开始到最晚结束跨了约 12 秒，光缩短窗口就有漏采风险。</p>
      <p>我查了 DP ${group} 的成员分布，160 个成员分散在 160 台机器上。平台可以逐台启动任务，所以还能按节点调整采集精度。</p>
      <p><strong>我把这次算出的四个候选方案列在了 v2 报告里。</strong> 以下估算都包含原始数据和解析结果。</p>
      <p><b>A · 全域通信</b>　${tib(b.total)}。关闭接口和主机采样后，采 18 秒仍超预算。<br>
      <b>B · 全域轻量</b>　${tib(candidates[1].total)}。能看全域基础耗时，但缺少 AllReduce 明细。<br>
      <b>C · 分层采集</b>　${tib(c.total)}。DP ${group} 所在节点保留通信明细，其他节点保留基础耗时。<br>
      <b>D · 仅重点节点</b>　${tib(candidates[3].total)}。占用最少，但看不到其他节点的计算异常。</p>
      <p><strong>综合预算和这次排查目标，我推荐方案 C。</strong> 它能在预算内覆盖三次历史慢步，既能比较 DP ${group} 全部成员的通信时间，又能回看其他节点的计算耗时。代价是普通节点缺少通信明细。</p>
      <p>平台可以先回收重点节点的文件。转存并释放本地副本后才会腾出空间，所以我按全部数据落盘计算。</p>`+revision(1,esc),
      tools(['固化 160 台重点节点并核对全部组成员','生成两档参数，对照三次历史慢步','检查 CLI 参数、输出路径与单节点容量','复算预算余量，核验重点组覆盖'])+
      `<p><strong>我把你选的分层采集方案细化成了 v3。</strong> 逐台核对后，预计总占用仍为 ${tib(c.total)}，余 ${tib(budget-c.total)}。</p>
      <p>节点 3、11、19…1275 上各有一名 DP ${group} 成员。每台机器的 8 个训练进程共用一条 msProf 命令，因此 160 台整机采 L1，共 1,280 个 Rank。窗口为 80–98 秒，预计增时 2.0%。</p>
      <p>其余 1,120 台机器的 8,960 个 Rank 采 L0，窗口收至 81–97 秒，预计增时 0.4%。同步训练仍可能受较慢节点影响。</p>
      <p>两档窗口都覆盖三次历史慢步。普通节点的时间余量更小，组外通信也缺少明细。原始数据约 ${tib(c.raw)}，运行前还需核对节点可用空间和解析临时空间。确认后我会生成启动脚本。</p>`+revision(2,esc),
      tools(['读取 v3 配置并生成 scripts/run_profile.sh','验证节点分档及脚本语法','逐项核对两档命令和报告参数'])+
      `<p><strong>已在演示工程新增 scripts/run_profile.sh。</strong> 脚本先检查通信组映射，再按节点编号选择 18 秒或 16 秒窗口，通过 msProf 启动 run_pretrain.sh。</p>`+code(esc)+
      `<p><strong>启动</strong>　平台在项目根目录每节点执行一次 <code>bash scripts/run_profile.sh</code>。沿用 NODE_RANK、MASTER_ADDR、MASTER_PORT 和唯一 RUN_ID，确保本轮镜像与静态节点顺序符合预检记录。</p>
      <p><strong>保存</strong>　节点本地目录 <code>/local/prof/$RUN_ID/node_$NODE_RANK/PROF_*</code>，由平台优先回收重点节点数据。</p>
      <p><strong>验收</strong>　检查退出码、原始文件及 msprof_*.db，核对每机 8 个进程和 DP ${group} 的 160 个成员。用本轮日志对齐 Step 198–202 与实际时间线，确认慢步及前后事件是否齐全。演示未提交训练。</p>`
    ];
    return questions.map((q,i)=>{
      const plan={version:Math.min(i+1,3)};
      const response={html:answers[i],capturePlan:plan};
      if(i<3)response.reportPlan=plan;
      return [q,response];
    });
  }
  function reply(value,previous,esc){
    const i=questions.indexOf(value);
    if(i>=0)return completedRounds(esc)[i][1];
    if(previous?.version===2 && /方案\s*C|分层|你推荐的/i.test(value))return completedRounds(esc)[2][1];
    if(!/msprof|训练性能采集/i.test(value)&&!(previous&&/确认|接入|生成|就按|映射|通信组|预算|2\.5/.test(value)))return null;
    const next=previous&&/确认|接入|生成|就按/.test(value)&&previous.version===3?3:
      previous&&/映射|通信组/.test(value)?2:previous&&/预算|2\.5/.test(value)?1:0;
    return completedRounds(esc)[next][1];
  }
  return {label,title,files,reply,report:window.captureReport,cardAction,completedRounds};
})();
