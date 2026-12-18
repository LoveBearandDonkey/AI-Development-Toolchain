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
const {runs,plans,files,command,script,budget,tib} = scenario;

test('静态站点随附的估算模块与实验台一致',()=>{
  assert.equal(read('vendor/capture-volume.js'),read('../../msProf/capture-volume.js'));
});

test('三次慢步从恢复时间起连续计时，并落入各版 CLI 窗口',()=>{
  for(const run of runs){
    const rows=files['logs/run_12'+run.day+'.log'].split('\n');
    const time=row=>(Date.parse(row.split(' ')[0])-Date.parse(rows[0].split(' ')[0]))/1000;
    let cursor=time(rows[2]);
    for(const row of rows.filter(r=>r.includes(' rank='))){
      const delta=row.match(/elapsed_ms=(\d+)/);
      if(delta)cursor+=Number(delta[1])/1000;
      assert.equal(Math.round(cursor*1000),Math.round(time(row)*1000));
    }
    const events=rows.filter(row=>row.includes('rank='+run.rank+' step='+run.step+' '));
    assert.equal(time(events[0]),run.start);
    assert.equal(time(events[1]),run.start+run.elapsed/1000);
    for(const t of plans[2].tiers)assert.ok(t.delay<=run.start && t.end>=time(events[1]));
    for(const p of plans)assert.ok(p.delay<=run.start && p.end>=time(events[1]));
  }
});

test('按节点分配一份配置，覆盖 DP 27 全部成员',()=>{
  const mapping=JSON.parse(files['cluster/rank_mapping.json']);
  const [,stride,remainder]=script.match(/NODE_RANK % (\d+) == (\d+)/);
  assert.equal(mapping.dp_groups.length,64);
  assert.equal(new Set(mapping.dp_groups.flatMap(g=>g.ranks)).size,10240);
  const members=mapping.dp_groups.find(g=>g.group_id===scenario.group).ranks;
  assert.equal(members.length,160);
  for(const r of runs)assert.ok(members.includes(r.rank));
  const nodes=new Set(members.map(rank=>Math.floor(rank/8)));
  assert.equal(nodes.size,160);
  for(let n=0;n<1280;n++)assert.equal(nodes.has(n),n%Number(stride)===Number(remainder));
});

test('版本、成本、命令和交付脚本一致',()=>{
  const rounds=demo.completedRounds(String);
  assert.equal(rounds.length,4);
  for(const [i,[,answer]] of rounds.slice(0,3).entries()){
    const version=i+1,p=plans[i];
    assert.equal(answer.reportPlan.version,version);
    const report=demo.report(answer.reportPlan);
    assert.ok(report.includes(command(p)));
    assert.ok(report.includes(tib(p.raw)));
    assert.equal(p.tiers.reduce((n,t)=>n+t.count,0),1280);
    assert.equal(p.raw+p.db<=budget,version===3);
  }
  const delivery=rounds[3][1];
  assert.equal(delivery.capturePlan.version,3);
  assert.equal(delivery.reportPlan,undefined);
  assert.match(delivery.html,/data-action="capture-save"/);
  assert.equal(demo.reply('确认，生成采集脚本',{version:3},String).reportPlan,undefined);
  assert.equal(plans[2].raw,1280*(8+18*18)+8960*(8+8*16));
  assert.deepEqual(Array.from(scenario.candidates,p=>tib(p.total)),['4.64 TiB','2.12 TiB','2.24 TiB','0.58 TiB']);
  assert.ok(rounds[0][1].html.includes('DP 27'));
  assert.doesNotMatch(rounds[0][1].html+demo.report({version:1}),/方案 [A-D]|推荐 C|2\.5 TiB/);
  const comparison=rounds[1][1].html;
  const order=['四个候选方案','A ·','B ·','C ·','D ·','推荐方案 C'].map(label=>comparison.indexOf(label));
  assert.ok(order.every((pos,i)=>pos>=0 && (i===0 || pos>order[i-1])));
  assert.ok(!rounds[2][1].html.includes(tib(plans[1].total)));
  assert.equal(demo.reply('选方案 C',{version:2},String).reportPlan.version,3);
  for(const t of plans[2].tiers){
    assert.ok(script.includes('level='+t.level+'\n  delay='+t.delay+'\n  duration='+t.duration));
  }
  assert.ok(script.endsWith(command(plans[2])+'\n'));
  assert.equal(script,files['scripts/run_profile.sh']);
});
