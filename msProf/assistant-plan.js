'use strict';
const byId = id => document.getElementById(id);
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
function build(p) {
  const attach = p.method === 'attach', comm = p.goal === '多卡通信';
  const level = (p.level === 'auto' ? comm ? 'L1' : 'L0' : p.level).toLowerCase();
  const memory = p.memory;
  const flags = {'task-time':level, ascendcl:'on', 'runtime-api':p.runtime?'on':'off', 'task-memory':memory?'on':'off','ai-core':'off'};
  const mode = attach
    ? ['--dynamic=on', '--pid='+p.pid]
    : [...(+p.delay > 0 ? ['--delay='+p.delay] : []), '--duration='+p.duration, '--application="bash $entry"'];
  const lines = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    "command -v msprof >/dev/null || { echo 'msprof is missing. Load the CANN environment first.' >&2; exit 1; }",
    'cd -- '+quote(p.cwd),
    'mkdir -p -- '+quote(p.output)
  ];
  if (attach) {
    lines.push('for pid in '+p.pid.replaceAll(',', ' ')+'; do',
      '  kill -0 "$pid" || { echo "Cannot access target PID $pid" >&2; exit 1; }',
      'done');
  } else {
    lines.push('export MODEL_PATH='+quote(p.model), 'entry=$(mktemp /tmp/msprof-app.XXXXXXXX)',
      "trap 'rm -f -- \"$entry\"' EXIT", "printf '%s\\n' "+quote(p.command)+' > "$entry"');
  }
  lines.push('msprof --output='+quote(p.output)+' '+mode.concat(Object.entries(flags).map(([k,v])=>'--'+k+'='+v)).join(' '));
  script = lines.join('\n')+'\n';
  const paragraphs = [
    '你提到“'+p.issue+'”。'+(comm?'本次重点比较各 Rank 的计算与通信时间，定位最早出现等待的位置。':memory?'本次重点对照算子执行和内存分配，定位持续增长的阶段。':'本次先定位耗时较长的算子，再与正常窗口比较。'),
    ...(p.cadence ? ['你补充的复现规律是：'+p.cadence+'。对照这个规律检查采集窗口，尽量在同一份时间线里保留慢步和相邻正常步。'] : []),
    attach ? '根据运行中的'+p.scene+'任务选择动态连接。启动原任务前需设置 PROFILING_MODE=dynamic。脚本仅连接指定 PID，连接后输入 start 开始记录，约 '+p.duration+' 秒后输入 stop，再输入 quit。'
      : '按原有'+p.scene+'入口启动模型。在指定工作目录中导出 MODEL_PATH，再由 msprof 启动填写的 Bash 命令，保留原有的数据、批量和并行参数。',
    (attach?'窗口由交互命令控制。':'启动后等待 '+p.delay+' 秒，再记录 '+p.duration+' 秒。请让窗口覆盖稳定训练步或实际推理请求。')+' 按 '+p.ranks+' 个本机 Rank 估算体量。',
    '为分析'+p.goal+'，使用 '+level.toUpperCase()+' 算子时间线'+(level==='l1'?'以记录算子及集合通信明细':'以记录基础执行耗时')+'。'+(memory?'同时记录算子内存分配。':'关闭算子内存明细以减少扰动。')+(p.runtime?'记录 Runtime 调用以关联主机下发。':'仅保留 AscendCL 接口用于关联应用调用。')
  ];
  say(paragraphs.join('\n\n'));
  const rows = [['性能问题',p.issue], ...(p.cadence ? [['复现规律',p.cadence]] : []),['诊断目标 / 场景',p.goal+' / '+p.scene],['模型地址',p.model],['工作目录',p.cwd],['原任务启动命令',p.command],['本机 Rank 数',p.ranks],['采集方式',attach?'动态连接 · PID '+p.pid:'随应用启动'],['采集窗口',attach?'手动控制，预计 '+p.duration+' 秒':'延迟 '+p.delay+' 秒，持续 '+p.duration+' 秒'],['输出目录',p.output],...Object.entries(flags)];
  renderRows('params', rows);
  renderCost(p, level, comm);
  byId('empty').hidden=true;
  byId('answer').hidden=false;
  byId('status').textContent='第 '+(++version)+' 版';
}

function renderRows(id, rows) {
  byId(id).replaceChildren(...rows.map(values => {
    const row = document.createElement('tr');
    values.forEach((value, index) => {
      const cell = document.createElement(index ? 'td' : 'th');
      if (!index) cell.scope = 'row';
      cell.textContent = value;
      row.append(cell);
    });
    return row;
  }));
}

function size(mib) {
  return mib >= 1024 ? (mib / 1024).toFixed(2)+' GiB' : mib.toFixed(1)+' MiB';
}

function renderCost(p, level, comm) {
  const model = CaptureVolume.model;
  const rankSeconds = p.ranks * p.duration;
  const timeline = level === 'l1' ? model.l1MBps : model.l0MBps;
  const items = [
    ['采集基础', model.baseMB * p.ranks, .2],
    ['算子时间线 · '+level.toUpperCase(), timeline * rankSeconds, level === 'l1' ? 1.8 : .2],
    ['AscendCL 接口', model.ascendclMBps * rankSeconds, .1],
    ['Runtime 接口 · '+(p.runtime?'开启':'关闭'), p.runtime ? model.runtimeMBps * rankSeconds : 0, p.runtime ? 1.1 : 0],
    ['算子内存 · '+(p.memory?'开启':'关闭'), p.memory ? model.memoryMBps * rankSeconds : 0, p.memory ? 10.5 : 0]
  ];
  const total = items.reduce((sum, item) => sum+item[1], 0);
  const impact = items.reduce((sum, item) => sum+item[2], 0);
  byId('cost').textContent = '按 '+p.ranks+' Rank × '+p.duration+' 秒估算，原始数据约 '+size(total)
    +'，采集期间耗时预计增加 '+impact.toFixed(1)+'%。耗时贡献按百分点列出，取自本地估算模型，实际值需通过对照运行测量。';
  renderRows('costItems', items.map(([name, mib, points]) => [name, size(mib), '+'+points.toFixed(1)+' 个百分点']));
  const advice = [];
  if (p.memory) advice.push('算子内存预计增加 '+size(model.memoryMBps * rankSeconds)
    +' 和 10.5 个百分点。'+(p.goal==='内存开销'?'当前诊断依赖这项证据，建议保留并缩短到能看到增长的窗口。':'当前目标可以先看时间线，建议关闭算子内存。'));
  if (!p.memory && p.goal==='内存开销') advice.push('算子内存已关闭，当前采集无法直接对照算子的内存分配。开启预计增加 '+size(model.memoryMBps * rankSeconds)+' 和 10.5 个百分点，建议配合较短的复现窗口。');
  if (p.runtime) advice.push('Runtime 接口预计增加 '+size(model.runtimeMBps * rankSeconds)
    +' 和 1.1 个百分点。只有需要追踪运行时调用或主机下发时才建议保留。');
  if (comm && level === 'l0') advice.push('L0 缺少本次通信诊断需要的明细。切到 L1 预计增加 '
    +size((model.l1MBps-model.l0MBps)*rankSeconds)+' 和 1.6 个百分点。');
  if (comm && +p.ranks < 2) advice.push('当前只覆盖 1 个 Rank，无法比较通信两端的等待。建议检查实际启动参数和采集范围。');
  if (comm && level === 'l1') advice.push('L1 用于保留集合通信明细，建议先压缩采集窗口，覆盖正常步和慢步。');
  if (!comm && level === 'l1') advice.push('若只比较算子基础耗时，可降到 L0，预计少写 '
    +size((model.l1MBps-model.l0MBps)*rankSeconds)+'，耗时增幅约低 1.6 个百分点，同时会丢失 L1 明细。');
  const shorter = Math.max(1, Math.floor(p.duration/2));
  const saving = (total-model.baseMB*p.ranks)*(p.duration-shorter)/p.duration;
  if (saving) advice.push('窗口缩至 '+shorter+' 秒预计少写 '+size(saving)
    +'。'+(p.scene==='推理'?'保留能覆盖实际请求的窗口，避免只采到空闲期。':'保留能覆盖异常步和对照步的窗口，避免只采到预热。'));
  if (p.method==='attach') advice.push('动态连接依赖目标进程启动前启用 PROFILING_MODE=dynamic，窗口由实际手动记录时间决定。');
  advice.push('输出目录需可写，余量应覆盖约 '+size(total)+' 的原始数据以及后续解析产物。');
  byId('advice').replaceChildren(...advice.map(message => {
    const item = document.createElement('li');
    item.textContent = message;
    return item;
  }));
}

function showCode(plan, source) {
  const card = document.createElement('article');
  card.className = 'code-card';
  const title = document.createElement('strong');
  title.textContent = '新增文件 · capture.sh';
  const diff = document.createElement('pre');
  const lines = source.trimEnd().split('\n');
  diff.textContent = '--- /dev/null\n+++ b/capture.sh\n@@ -0,0 +1,'+lines.length+' @@\n'+lines.map(line=>'+'+line).join('\n');
  const hint = document.createElement('p');
  hint.textContent = '将脚本放到目标 Ascend Linux 主机，在已加载 CANN 环境的终端运行 bash capture.sh。'
    +(plan.method==='attach'?'目标进程需在启动前设置 PROFILING_MODE=dynamic。连接后输入 start，约 '+plan.duration+' 秒后输入 stop，再输入 quit。':'脚本会用 msprof 拉起原任务。工作目录、模型和启动命令需要在该主机上可用。')
    +' 采集结果写入 '+plan.output+'。';
  const download = document.createElement('a');
  download.className = 'text-action';
  download.href = '#';
  download.textContent = '下载 capture.sh';
  download.onclick = event => {
    event.preventDefault();
    const url = URL.createObjectURL(new Blob([source], {type:'text/plain'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'capture.sh';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url), 1000);
  };
  card.append(title, diff, hint, download);
  byId('messages').append(card);
  byId('history').scrollTop = byId('history').scrollHeight;
}

let script='',version=0,pending='';
let confirmPlan;
let task={};
let guided=false;
const promptBox=byId('prompt');
const labels={issue:'性能问题',scene:'运行场景',cadence:'复现规律',model:'模型地址',cwd:'工作目录',method:'采集方式',command:'启动命令',pid:'目标 PID',ranks:'Rank 数',delay:'延迟',duration:'时长',output:'输出目录',level:'时间线',runtime:'Runtime 接口',memory:'算子内存'};
const questions={
 issue:'你观察到了什么现象？比如训练偶发慢步，或推理显存持续增长。',
 scene:'这个问题发生在训练还是推理时？',
 cadence:'听起来需要对照同一训练步里各个 Rank 的计算和集合通信时间，看看等待从哪里开始。慢步从什么时候出现，大概隔几步来一次？如果日志里有预热耗时和正常步耗时，也请一起发给我。',model:'模型从哪里加载？请发模型目录或仓库地址。',
 cwd:'运行任务时所在的 Linux 工作目录是什么？请发绝对路径。',
 method:'要随应用启动采集，还是连接运行中的进程？',command:'请粘贴实际使用的启动命令，保留模型、输入数据、批量和并行启动参数。',
 pid:'要连接哪些用卡进程？请发 PID，多个 PID 用英文逗号隔开。',ranks:'本机有多少个 Rank 参与采集？',
 delay:'应用启动后等多少秒开始记录？',duration:'需要记录多少秒？',output:'采集结果写到执行端哪个目录？请发绝对路径。'
};
const example={issue:'8 卡训练时有的 Rank 等待集合通信，想定位慢步',scene:'训练',cadence:'预热约 15 秒，之后每 20 步慢一次，正常步约 0.5 秒',model:'/models/Qwen3-32B',cwd:'/workspace/train',method:'随应用启动',command:'torchrun --nproc_per_node=8 train.py --model "$MODEL_PATH" --batch-size 2',ranks:'8',delay:'15',duration:'20',output:'/tmp/msprof'};
function describe(values){return Object.entries(labels).filter(([k])=>values[k]!==undefined).map(([k,label])=>label+'：'+values[k]).join('\n')}
function say(message,user=false){
 const el=document.createElement('div');el.className='msg '+(user?'user':'agent');el.textContent=message;byId('messages').append(el);byId('welcome').hidden=true;byId('history').scrollTop=byId('history').scrollHeight;
}
function fill(value){promptBox.value=value;promptBox.focus()}
byId('example').onclick=event=>{event.preventDefault();fill(describe(example))};
byId('guided').onclick=event=>{
 event.preventDefault();
 guided=true;
 const replies=[
  '我在一台机器上跑八卡训练。稳定训练后每隔几十步就有一个慢步，其他卡看起来都在等集合通信。我想知道最早是哪个 Rank 开始慢的。',
  example.cadence,
  example.model,
  example.cwd,
  example.method,
  example.command,
  example.delay+' 秒',
  example.duration+' 秒',
  example.output
 ];
 for(const reply of replies)submitMessage(reply);
 byId('history').scrollTop=0;
};
function nextQuestion(key, attach){
 if(guided && task.scene?.includes('训练') && /慢|卡顿/.test(task.issue)){
  if(key==='command')return '接下来把复现方式固定下来。请贴原来的启动命令，用它确认多卡怎么启动、模型和数据怎么传、批量设置是多少。';
  if(key==='delay' || key==='duration'){
   const context='例如预热 15 秒、正常步约 0.5 秒、每 20 步慢一次，慢步间隔约 10 秒。从预热后记录 20 秒，可给慢步和相邻正常步留出对照空间。';
   if(key==='delay')return context+' 按你的日志，从启动后第几秒开始采？';
   return context+(attach?' 连接后，准备手动记录多少秒？':' 从第 '+task.delay+' 秒开始，你想记录多少秒？');
  }
 }
 return questions[key];
}
byId('restart').onclick=()=>location.reload();
function readMessage(text){
 const updates={};
 let last='';
 for(const line of text.split('\n')){
  const match=line.trim().match(/^([^：:]{1,16})[：:]\s*(.*)$/);
  const key=match&&Object.keys(labels).find(k=>labels[k].toLowerCase()===match[1].trim().toLowerCase());
  if(key){updates[key]=match[2];last=key}
  else if(last==='command')updates.command+='\n'+line;
 }
 if(Object.keys(updates).length)return updates;
 if(pending){updates[pending]=text;}
 else if(!version)updates.issue=text;
 const infer=(key,re)=>{const m=text.match(re);if(m&&!updates[key])updates[key]=m[1]};
 if(!pending||pending==='issue'){
 infer('scene',/(训练|推理)/);
 infer('ranks',/(\d+)\s*个?\s*Rank/i);
 infer('model',/模型(?:地址|路径|目录)?[为是\s]+([^\s，。；]+)/);
 infer('cwd',/工作目录[为是\s]+(\/[^\s，。；]+)/);
 infer('command',/(?:启动命令[为是\s]+|^)((?:torchrun|python3?|bash)\s+[^\n，。；]+)/m);
 infer('method',/(随应用启动|连接运行中的进程)/);
 }
 if(!pending){
  const level=text.match(/(?:时间线|切到|降到|改成|改为)\s*(L[01])/i);
  if(level)updates.level=level[1];
  for(const [key,label] of [['runtime','Runtime(?: 接口)?'],['memory','算子内存']]){
   const match=text.match(new RegExp('(开启|关闭)\\s*'+label,'i'));
   if(match)updates[key]=match[1]==='开启'?'开':'关';
  }
 }
 if(!pending||pending==='issue'||pending==='duration'||pending==='delay'){
 for(const [key,re] of [['duration',/(?:采集时长|时长|持续|记录|采集)(?:改为|改成|调整为|为|到)?\s*(\d+)\s*秒/],['delay',/(?:等待|延迟)(?:改为|改成|为)?\s*(\d+)\s*秒/]]){
 const m=text.match(re);if(m)updates[key]=m[1]}
 }
 return updates;
}
function problem(k,v){
 if(!v)return '请补充'+labels[k]+'。';
 if(['cwd','output'].includes(k)&&!v.startsWith('/'))return '请使用以 / 开头的 Linux 绝对路径。';
 if(['delay','duration','ranks'].includes(k)){
 const min=k==='delay'?0:1,max={delay:86400,duration:3600,ranks:65536}[k];
 if(!/^\d+$/.test(v)||+v<min||+v>max)return '请填写 '+min+' 至 '+max+' 之间的整数。';
 }
 if(k==='scene'&&!/训练|推理/.test(v))return questions.scene;
 if(k==='method'&&!/启动|连接|运行中|attach|launch/.test(v))return questions.method;
 if(k==='pid'&&!/^[1-9]\d*(,[1-9]\d*)*$/.test(v))return questions.pid;
 if(k==='level'&&!/^(auto|L[01])$/i.test(v))return '时间线可填 auto、L0 或 L1。';
 if(['runtime','memory'].includes(k)&&!['开','关','on','off'].includes(v))return labels[k]+'请填开或关。';
 return '';
}
function send(){
 const text=promptBox.value.trim();
 if(!text)return;
 promptBox.value='';
 submitMessage(text);
}

function submitMessage(text){
 say(text,true);
 if (/^(确认|确认方案|确认并生成代码|生成代码)[。！!]*$/.test(text)) {
  if(confirmPlan) confirmPlan();
  else say('请先补齐信息并生成一版可确认的方案。');
  return;
 }
 const updates=readMessage(text);
 if(!Object.keys(updates).length){say('你希望调整哪一项？可以说“采集时长改为 10 秒”，也可以发“时间线改为 L0”或“关闭 Runtime”。');return}
 confirmPlan=undefined;
 Object.assign(task,updates);
 if(updates.command && !updates.ranks && !task.ranks){
  const localProcesses=updates.command.match(/--nproc[_-]per[_-]node(?:=|\s+)(\d+)\b/);
  if(localProcesses)task.ranks=localProcesses[1];
 }
 for(const k of ['ranks','delay','duration'])if(task[k])task[k]=task[k].replace(/\s*(?:秒|个|卡|个 Rank)$/i,'');
 const attach=/连接|运行中|attach/.test(task.method);
 const needsCadence=guided && task.scene?.includes('训练') && /慢|卡顿/.test(task.issue);
 const keys=Object.keys(labels).filter(k=>(k!=='cadence'||needsCadence)&&(k!=='pid'||attach)&&(k!=='delay'||!attach)&&(!['level','runtime','memory'].includes(k)||k in task));
 pending=keys.find(k=>problem(k,task[k]))||'';
 if(pending){
 byId('status').textContent=version?'第 '+version+' 版 · 正在补充信息':'补充任务信息';
 say(task[pending]?problem(pending,task[pending]):nextQuestion(pending, attach)||problem(pending,''));return
 }
 const goal=/通信|同步|多卡/.test(task.issue)?'多卡通信':/内存|显存/.test(task.issue)?'内存开销':'算子耗时';
 const plan = {...task,scene:task.scene.includes('推理')?'推理':'训练',method:attach?'attach':'launch',goal,level:task.level||'auto',runtime:/^(开|on)$/.test(task.runtime),memory:task.memory===undefined?goal==='内存开销':/^(开|on)$/.test(task.memory)};
 build(plan);
 const source = script;
 say('第 '+version+' 版方案已生成，完整配置、成本和建议见右侧采集报告。想调整的话，直接告诉我改哪一项，比如“采集时长改为 10 秒”。方案合适的话，请回复“确认”。');
 confirmPlan = () => {
   confirmPlan = undefined;
   say('已生成采集脚本。');
   showCode(plan, source);
 };
}
byId('composer').onsubmit=e=>{e.preventDefault();send()};
promptBox.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send()}};
