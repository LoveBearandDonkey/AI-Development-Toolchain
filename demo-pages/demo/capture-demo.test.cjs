const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname,name),'utf8').replaceAll('\r\n','\n');
const context = vm.createContext({window:{}});
for(const file of ['vendor/capture-volume.js','capture-model.js','capture-report.js','capture-demo.js']){
  vm.runInContext(read(file),context,{filename:file});
}
const {CaptureScenario:scenario,MS_CAPTURE_DEMO:demo} = context.window;
const {plans,files,command,script,budget,reserve,tib,candidates} = scenario;

test('静态站点随附的估算模块与实验台一致',()=>{
  assert.equal(read('vendor/capture-volume.js'),read('../../msProf/capture-volume.js'));
});

test('单页存档独立保留慢步案例和三版报告',()=>{
  const page=read('archive/capture-slow-step.html');
  const archived=vm.createContext({window:{}});
  assert.doesNotMatch(page,/<script[^>]+src=|<link[^>]+href=/);
  for(const [,code] of page.matchAll(/<!-- [\w./-]+\.js -->\s*<script>([\s\S]*?)<\/script>/g)){
    vm.runInContext(code,archived);
  }
  const historic=archived.window.MS_CAPTURE_DEMO;
  const rounds=historic.completedRounds(String);
  assert.equal(rounds.length,4);
  assert.match(historic.files['scripts/run_pretrain.sh'],/step_180/);
  for(const [i,[,answer]] of rounds.entries()){
    if(i===3)assert.equal(answer.reportPlan,undefined);
    else {
      assert.equal(answer.reportPlan.version,i+1);
      assert.match(historic.report(answer.reportPlan),/DP 27/);
    }
  }
});

test('稳定阶段日志、CLI 窗口和训练入口一致',()=>{
  const rows=files['logs/run_1214.log'].split('\n');
  const train=rows.filter(r=>r.includes('phase=train'));
  const time=row=>Number(row.match(/^\+([\d.]+)s/)[1]);
  assert.equal(time(rows.find(r=>r.includes('warmup complete'))),scenario.stableAt);
  let cursor=48000;
  for(const row of rows.filter(r=>r.includes('elapsed_ms='))){
    cursor+=Number(row.match(/elapsed_ms=(\d+)/)[1]);
    assert.equal(Math.round(time(row)*1000),cursor);
  }
  assert.equal(train.length,25);
  assert.equal((time(train.at(-1))-scenario.stableAt)/train.length,scenario.stepSeconds);
  for(const plan of [...plans,...candidates])for(const t of plan.tiers){
    assert.ok(t.delay>=scenario.stableAt && t.end<=time(train.at(-1)));
    assert.equal(t.duration,t.end-t.delay);
  }
  assert.doesNotMatch(Object.values(files).join('\n'),/--resume|step_180|慢步|checkpoint restored/i);
  assert.match(files['scripts/run_pretrain.sh'],/torchrun/);
  assert.equal(plans[0].tiers[0].duration,10*scenario.stepSeconds);
});

test('样本阶段恰好覆盖 160 台节点、8 个完整 DP 组及同机所有卡',()=>{
  const mapping=JSON.parse(files['cluster/rank_mapping.json']);
  const [,stride,remainder]=script.match(/NODE_RANK % (\d+) == (\d+)/);
  assert.equal(mapping.dp_groups.length,64);
  assert.equal(new Set(mapping.dp_groups.flatMap(g=>g.ranks)).size,10240);
  assert.equal(scenario.focus.size,160);
  const ranks=new Set();
  for(let n=0;n<1280;n++){
    assert.equal(scenario.focus.has(n),n%Number(stride)===Number(remainder));
    if(scenario.focus.has(n))for(let k=0;k<8;k++)ranks.add(n*8+k);
  }
  assert.equal(ranks.size,1280);
  for(const {group_id,ranks:members} of mapping.dp_groups){
    assert.equal(members.filter(r=>ranks.has(r)).length,group_id>=24&&group_id<=31?160:0);
  }
});

test('扣除 0.25 TiB 预留后，方案 C 满足通信时长和全机对照要求',()=>{
  const [initial,c]=plans;
  const [a,b,,d]=candidates;
  assert.equal(tib(initial.total),'6.40 TiB');
  assert.equal(initial.impact,'3.1%');
  assert.deepEqual(Array.from(candidates,p=>tib(p.total)),['4.64 TiB','2.12 TiB','2.24 TiB','0.58 TiB']);
  assert.equal(candidates[2],c);
  assert.equal(tib(budget-c.total),'0.26 TiB');
  assert.equal(tib(scenario.equalDuration.total),'2.44 TiB');
  assert.equal(c.raw,1280*(8+18*18)+8960*(8+8*16));
  const limit=budget-reserve;
  assert.ok(a.total>budget && b.total<=limit && c.total<=limit && d.total<=limit);
  assert.equal(b.tiers[0].duration,8);
  assert.ok(b.total+10240*18*1.5>limit);
  assert.ok(c.total+8960*8*1.5>limit);
  assert.equal(c.impact,'2.0% / 0.4%');
  assert.deepEqual(Array.from(c.tiers,t=>[t.level,t.count,t.delay,t.end]),[['l1',160,70,88],['l0',1120,71,87]]);
  assert.match(command(initial),/--runtime-api=on/);
  for(const item of candidates)assert.match(command(item),/--runtime-api=off/);
  for(const t of c.tiers)assert.ok(script.includes('level='+t.level+'\n  delay='+t.delay+'\n  duration='+t.duration));
  assert.ok(script.endsWith(command(c)+'\n'));
  assert.match(script,/--application="bash scripts\/run_pretrain.sh"/);
  assert.equal(script,files['scripts/run_profile.sh']);
});

test('三轮对话只交付两份只读报告，先比较再推荐，确认后交付代码',()=>{
  const rounds=demo.completedRounds(String);
  assert.equal(rounds.length,3);
  const text=rounds.map(([q,r])=>q+r.html).join('');
  assert.doesNotMatch(text,/不太熟|太大影响|慢步|Checkpoint|DP 27|v3/i);
  for(const [,path] of rounds[0][0].matchAll(/@([\w./-]+)/g))assert.ok(files[path]);
  for(const [i,[,answer]] of rounds.slice(0,2).entries()){
    assert.equal(answer.reportPlan.version,i+1);
    const report=demo.report(answer.reportPlan);
    assert.ok(report.includes(command(plans[i])));
    assert.ok(report.includes(tib(plans[i].total)));
    assert.doesNotMatch(report,/<button|<input|慢步|DP 27|v3/);
    if(i===0)assert.doesNotMatch(report+answer.html,/方案 [A-D]|2\.5 TiB/);
    else assert.equal(report.match(/<rect /g).length,4*1280);
  }
  const order=['四个候选方案','A ·','B ·','C ·','D ·','推荐方案 C'].map(label=>rounds[1][1].html.indexOf(label));
  assert.ok(order.every((pos,i)=>pos>=0 && (i===0 || pos>order[i-1])));
  const delivery=rounds[2][1];
  assert.equal(delivery.capturePlan.version,2);
  assert.equal(delivery.reportPlan,undefined);
  for(const action of ['copy','expand','save'])assert.ok(delivery.html.includes('capture-'+action));
  assert.equal(demo.reply('配额 2.5 TiB',{version:1},String).reportPlan.version,2);
  assert.equal(demo.reply('确认方案 C，生成启动脚本',{version:2},String).html,delivery.html);
});

test('首轮固定采集时段与范围，三套配置只改变主机接口',()=>{
  const {profiles}=scenario;
  assert.equal(profiles[1],plans[0]);
  assert.equal(command(profiles[0]),command(candidates[0]));
  assert.deepEqual(Array.from(profiles,item=>tib(item.total)),['4.64 TiB','6.40 TiB','7.15 TiB']);
  assert.deepEqual(Array.from(profiles,item=>item.tiers[0].extraMs),[36,56,58]);
  for(const [i,item] of profiles.entries()){
    const t=item.tiers[0];
    assert.deepEqual([t.level,t.count,t.delay,t.duration],['l1',1280,70,18]);
    assert.ok(command(item).includes('--runtime-api='+(i>=1?'on':'off')));
    assert.ok(command(item).includes('--ascendcl='+(i===2?'on':'off')));
    assert.equal(t.mb,8+18*(18+(i>=1?7:0)+(i===2?3:0)));
  }
  const answer=demo.completedRounds(String)[0][1].html;
  assert.ok(answer.indexOf('推荐方案 2')>answer.indexOf('3 ·'));
});

test('两版报告均先中立比较，再给配置建议和依据，跨版本对照使用 v1 方案 2',()=>{
  for(const [i,items] of [scenario.profiles,candidates].entries()){
    const report=demo.report({version:i+1});
    assert.doesNotMatch(report,/全域|窗口内预计增时|<h[123]>[^<]*[？?]/);
    const order=['01　','<article ','02　配置建议','03　推荐依据','建议配置的技术详情'].map(text=>report.indexOf(text));
    assert.ok(order.every((pos,n)=>pos>=0 && (!n || pos>order[n-1])));
    const comparison=report.slice(report.indexOf('<body>'),order[2]);
    assert.doesNotMatch(comparison,/推荐|selected|verdict|超出配额|时长不足|覆盖不足|✓|△/);
    const columns=Array.from(comparison.matchAll(/<article [^>]*class="choice">([\s\S]*?)<\/article>/g),m=>m[1]);
    assert.equal(columns.length,items.length);
    for(const [j,item] of items.entries()){
      const column=columns[j];
      for(const text of [item.name,'适用场景','主要优势','主要限制','存储与单步开销',tib(item.total),tib(item.raw),tib(item.db)]){
        assert.ok(column.includes(text),text);
      }
      for(const t of item.tiers){
        if(i)assert.ok(column.includes(t.delay+'–'+t.end+' 秒'));
        assert.ok(column.includes('+'+t.impact));
      }
      if(i)assert.ok(column.includes(tib(plans[0].total-item.total)));
    }
    if(i===0){
      for(const text of ['1,280','L1','Runtime','70–88 秒','18 秒','约 10 步','6.40 TiB','3.1%','56 毫秒','1.80 秒','1.856 秒']){
        assert.ok(report.includes(text),text);
      }
    }else{
      assert.equal((comparison.match(/class="capacity"/g)||[]).length,7);
      assert.match(comparison,/v1 对比基准 · 方案 2/);
      assert.match(report,/比 v1 方案 2 少 4.16 TiB/);
    }
  }
});

test('动态采集复用同一步框架计数，在两个窗口后直接给出训练建议',()=>{
  vm.runInContext(read('dynamic-capture.js'),context);
  const dynamic=context.window.MS_DYNAMIC_CAPTURE;
  const {phases}=dynamic;
  const config=dynamic.report(dynamic.plan(1));
  assert.match(config,/--pid=3105 --task-time=l1/);
  assert.doesNotMatch(config,/按方案开始采集|？/);
  assert.equal(dynamic.matches(dynamic.question),true);
  assert.equal(dynamic.matches('训练动态采集先别采'),false);
  assert.match(dynamic.intro(phases[0]),/正在查看最近的训练日志/);
  assert.doesNotMatch(dynamic.intro(phases[1]),/采集前检查|只读日志|4 次明显降速/);
  assert.match(dynamic.intro(phases[2]),/4 次明显降速/);
  assert.doesNotMatch(dynamic.intro(phases[2]),/Rank 149|6,532|msProf|已连接/);
  assert.match(dynamic.intro(phases[2]),/推荐 A/);
  assert.match(config,/2,880 进程秒/);
  assert.equal(dynamic.scopes.A.processes.length,32);
  assert.equal(dynamic.scopes.B.processes.length,96);
  assert.equal(new Set(dynamic.scopes.B.processes.map(p=>p.node)).size,32);
  const pending=dynamic.taskCard({id:'DC-001',choice:'A',index:phases.findIndex(p=>p.received===30)});
  assert.match(pending,/30\/32/);
  assert.doesNotMatch(pending,/晚到|负载不均|训练建议/);
  assert.equal(phases[1].configured,false);
  assert.equal(phases[2].configured,true);
  assert.equal(phases[2].executing,false);
  assert.equal(phases[3].state,'匹配进程');
  assert.ok(phases.findIndex(p=>p.recording)>phases.findIndex(p=>p.state==='已连接'));
  assert.match(config,/id="budget"/);
  assert.doesNotMatch(config,/data-run="monitor"/);
  assert.match(dynamic.report(dynamic.plan(2)),/id="snapshot"/);
  assert.match(dynamic.report(dynamic.plan(3)),/id="windows"/);
  const evidence=step=>dynamic.findings(phases.find(p=>p.step===step),String);
  assert.equal(evidence(6535),'');
  assert.match(evidence(6536),/62 ms/);
  assert.match(evidence(6536),/相差约 1 ms/);
  assert.match(dynamic.report(dynamic.plan(4)),/Rank 85 在 0 ms 进入、73 ms 完成。Rank 149 在 62 ms 进入、74 ms 完成/);
  assert.match(dynamic.report({...dynamic.plan(4),choice:'B'}),/96\/96/);
  assert.doesNotMatch(evidence(6536),/13,312/);
  assert.match(evidence(6537),/13,312/);
  assert.match(evidence(6538),/0\.66%/);
  assert.doesNotMatch(evidence(6538),/建议继续训练/);
  assert.match(dynamic.findings(phases.at(-1),String),/建议继续训练/);
  assert.match(dynamic.report(dynamic.plan(4)),/13,312/);
  assert.equal(phases.filter(p=>p.recording && !p.seconds).length,2);
  assert.equal(phases.find(p=>p.received===30).valid,0);
  assert.equal(phases.find(p=>p.state==='校验事件').valid,0);
  assert.equal(phases.at(-1).valid,32);
  assert.ok(phases.every(p=>p.seconds<=15));
  const procs=JSON.parse(dynamic.files['runtime/process_mapping.json']);
  assert.equal(procs.length,96);
  assert.equal(procs.find(p=>p.rank===149).container_pid,3249);
});
