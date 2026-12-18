// 演示工程和 CLI 方案共用的输入。容量使用实验台的十进制 MB，配额使用 TiB。
window.CaptureScenario = (() => {
  const nodes = 1280, cards = 8, stride = 64;
  const dpGroups = Array.from({length:stride}, (_,group_id)=>({
    group_id, ranks:Array.from({length:nodes*cards/stride}, (_,i)=>i*stride+group_id)
  }));
  const runs = [
    {day:14, step:198, rank:219, start:83, baseline:1792, elapsed:4132, collective:2641, wait:2398},
    {day:15, step:200, rank:3355, start:87, baseline:1820, elapsed:4260, collective:2780, wait:2507},
    {day:16, step:202, rank:8603, start:91, baseline:1800, elapsed:4180, collective:2690, wait:2431}
  ];
  const common = dpGroups.find(g=>runs.every(r=>g.ranks.includes(r.rank)));
  if(!common) throw Error('未找到共同通信组，请复核拓扑');
  const group = common.group_id;
  const focus = new Set(common.ranks.map(rank=>Math.floor(rank/cards)));
  function log({day,step,rank,start,baseline,elapsed,collective,wait}) {
    // 毫秒累加，恢复时间由该次慢步起点和前序正常步反推。
    const normal = n=>baseline+[0,23,-35,14,-2][(n+day)%5];
    let ready = start*1000;
    for(let n=181;n<step;n++)ready-=normal(n);
    const line = (ms,msg)=>'2026-12-'+day+'T'+new Date(ms).toISOString().slice(11)+' +'+(ms/1000).toFixed(3)+'s '+msg;
    const rows = [line(0,'launch run_pretrain.sh WORLD_SIZE=10240'),
      line(40000,'HCCL init + model build complete, restoring /ckpt/70b/step_180'),
      line(ready,'checkpoint restored global_step=180')];
    for(let n=181,t=ready;n<=205;n++){
      const slow=n===step, dt=slow?elapsed:normal(n);
      const id='rank='+rank+' step='+n;
      rows.push(line(t,id+' begin'));
      t+=dt;
      const comm=slow?collective:300+(n*17)%29;
      rows.push(line(t,id+' elapsed_ms='+dt+' grad.AllReduce_ms='+comm+' wait_ms='+(slow?wait:55+n%13)));
      if(slow){
        rows.push(line(t,'[平台告警] step='+n+' step_ms='+dt+' baseline_p50_ms='+baseline+
          ' collective=AllReduce bucket=12 reporting_rank='+rank+' collective_ms='+comm));
        rows.push(line(t,'[引擎摘要] bucket=12 其他进程耗时抽样(ms) rank_'+(rank-64)+'='+(comm-178)+' rank_'+(rank+64)+'='+(comm-1103)));
      }
    }
    return rows.join('\n');
  }
  const files = {
    'README.md':`# llm-70b-pretrain · 演示工程
远程 Linux / Atlas A2 × 8 / CANN 9.1 / msProf CLI / PyTorch + torch_npu
平台已安装内部训练包 llm_engine，镜像兼容记录见 cluster/environment.json。
平台每节点从项目根目录启动 bash scripts/run_pretrain.sh，注入
NODE_RANK (0–1279)、MASTER_ADDR、MASTER_PORT、RUN_ID（唯一作业号）。
固定节点顺序，不弹性重排。节点本地 /local/prof 可写，平台提供时钟同步与文件回收。
上线前进行三次万卡稳定性验证，下一轮从同一快照进入正式长训。
日志为平台归并的告警进程片段和通信摘要。UTC 时间与应用启动偏移并列。
耗时为引擎统计，等待为估计值，可能与计算重叠。
每次实验均恢复同一份 Step 180 快照，日志由训练引擎输出。`,
    'configs/model_config.yaml':`name: GPT-70B
layers: 80
hidden_size: 8192
ffn_hidden_size: 28672
attention_heads: 64
kv_heads: 8
seq_length: 4096
vocab_size: 32000
activation: swiglu`,
    'configs/parallel_config.yaml':`backend: hccl
tensor_parallel: 8
pipeline_parallel: 8
data_parallel: 160
rank_order: [dp, pp, tp]  # TP 最快变化
gradient_sync: all_reduce`,
    'configs/runtime_config.yaml':`precision: bf16
micro_batch_size: 1
gradient_accumulation_steps: 16
global_batch_size: 2560
train_steps: 100000
log_interval: 1
log_collective_wait: true
activation_recompute: full
distributed_optimizer: false`,
    'scripts/run_pretrain.sh':`#!/usr/bin/env bash
set -eo pipefail
cd "$(dirname "$0")/.."
export NNODES=1280 NPROC_PER_NODE=8
export HCCL_CONNECT_TIMEOUT=1800
mkdir -p logs
torchrun --nnodes="$NNODES" --nproc-per-node="$NPROC_PER_NODE" \\
  --node-rank="\${NODE_RANK:?}" --master-addr="\${MASTER_ADDR:?}" \\
  --master-port="\${MASTER_PORT:?}" src/pretrain_gpt.py \\
  --model configs/model_config.yaml --parallel configs/parallel_config.yaml \\
  --runtime configs/runtime_config.yaml --data /datasets/pretrain \\
  --resume /ckpt/70b/step_180 2>&1 | tee "logs/\${RUN_ID:?}_node_$NODE_RANK.log"
`,
    'src/pretrain_gpt.py':`import argparse
import os
import torch
import torch_npu
import yaml
from llm_engine import pretrain

parser = argparse.ArgumentParser()
for key in ("model", "parallel", "runtime", "data", "resume"):
    parser.add_argument("--" + key, required=True)
args = parser.parse_args()

def load(path):
    with open(path, encoding="utf-8") as stream:
        return yaml.safe_load(stream)

torch.npu.set_device(int(os.environ["LOCAL_RANK"]))
parallel = load(args.parallel)
assert int(os.environ["WORLD_SIZE"]) == (
    parallel["tensor_parallel"] * parallel["pipeline_parallel"] * parallel["data_parallel"]
)
pretrain(model=load(args.model), parallel=parallel, runtime=load(args.runtime),
         dataset=args.data, checkpoint=args.resume)`,
    ...Object.fromEntries(runs.map(r=>['logs/run_12'+r.day+'.log', log(r)])),
    'cluster/environment.json':JSON.stringify({
      source:'平台预检与历史兼容记录（演示）', os:'Linux', npu:'Atlas A2', devices:8,
      cann:'9.1', env_script:'/usr/local/Ascend/ascend-toolkit/set_env.sh',
      msprof:'可用', torchrun:'同镜像 8 进程延迟采集验证通过', output:'/local/prof 可写',
      rank_order:'static', clock_sync:'已启用'
    },null,2),
    'cluster/rank_mapping.json':JSON.stringify({
      world_size:nodes*cards, nodes, local_world_size:cards, parallelism:{tp:8,pp:8,dp:160},
      rank_order:['dp','pp','tp'], global_rank:'node_rank * 8 + local_rank', dp_groups:dpGroups
    },null,2).replace(/"ranks": \[[^\]]+\]/g,arr=>arr.replace(/\s+/g,' '))
  };
  const {model,rates,collectionWindow}=window.CaptureVolume;
  const tib=mb=>(mb*1e6/2**40).toFixed(2)+' TiB';
  const budget=2.5*2**40/1e6;
  // 对齐性能采集实验台 estimateWeights（百分点），深度方案使用 PipeUtilization。
  function tier(count,level,delay,duration,trace=false){
    const state={task:true,level,runtime:trace,ascendcl:trace,host:trace,hostFreq:10,
      memory:false,core:false,extra:{'ge-api':'off','host-sys-usage':'cpu,mem','aic-mode':'task-based'}};
    const ctx=collectionWindow({method:'cli',windowSeconds:duration,ranks:count*cards});
    if(!ctx.valid) throw new Error(ctx.reason);
    const parts=[{name:'采集基础',mb:model.baseMB},...rates(state,ctx).map(x=>({name:x.name,mb:x.rate*ctx.duration}))];
    const mb=parts.reduce((a,b)=>a+b.mb,0);
    const impact=.2+(level==='l1'?1.8:.2)+(trace ? .1+1.1+.8+.03*state.hostFreq : 0);
    return {count,level,delay,duration,end:delay+duration,parts,mb,raw:mb*ctx.ranks,impact:impact.toFixed(1)+'%'};
  }
  function plan(name,delay,duration,mode){
    const split=mode==='split', trace=mode==='trace';
    const tiers=split ? [
      tier(focus.size,'l1',delay,duration),
      tier(nodes-focus.size,'l0',delay+1,duration-2)
    ] : [tier(mode==='focus'?focus.size:nodes,mode==='light'?'l0':'l1',delay,duration,trace)];
    const raw=tiers.reduce((a,t)=>a+t.raw,0),db=raw*model.dbExpansion;
    return {name,delay,duration,end:delay+duration,tiers,raw,db,total:raw+db,split,trace,
      impact:tiers.map(t=>t.impact).join(' / '),scope:tiers.map(t=>t.count+' 节点 '+t.level.toUpperCase()).join(' + ')};
  }
  const plans=[plan('下发与通信',76,26,'trace'),plan('全域通信',80,18,'comm'),plan('DP 27 所在节点优先',80,18,'split')];
  const candidates=[plans[1],plan('全域轻量',80,18,'light'),plans[2],plan('仅重点节点',80,18,'focus')];
  const yn=b=>b?'on':'off';
  function options(p){
    return [
      ['输出目录','output','"$out"','每作业、每节点隔离','本地盘'],
      ['原入口','application','"bash scripts/run_pretrain.sh"','保留静态 torchrun','无代码插桩'],
      ['延迟','delay',p.split?'"$delay"':p.delay,'跳过恢复阶段','影响覆盖'],
      ['时长','duration',p.split?'"$duration"':p.duration,'覆盖历史慢步前后','线性增长'],
      ['算子时间线','task-time',p.split?'"$level"':p.tiers[0].level,'L1 含集合通信，L0 保留基础耗时','18 / 8 MB/s'],
      ['接口','ascendcl',yn(p.trace),'关联应用调用','3 MB/s'],
      ['运行时','runtime-api',yn(p.trace),'检查下发间隙','7 MB/s'],
      ['硬件计数器','ai-core','off','不追踪流水线利用率','高'],
      ['算子内存','task-memory','off','暂不查分配峰值','11 MB/s'],
      ['AI CPU','aicpu','off','无相关异常线索','5 MB/s'],
      ['业务标记','msproftx','off','工程没有自定义打点','1.5 MB/s'],
      ...(p.trace?[['主机资源','host-sys-usage','cpu,mem','排查资源争用','随频率增长'],['采样率','host-sys-usage-freq',10,'仅随 Host 启用','合计 0.65 MB/s']]:[]),
      ['解析格式','type','db','自动解析为数据库','另计原始量 × 0.5']
    ];
  }
  function command(p){
    return ['msprof',...options(p).map(([,key,value])=>'  --'+key+'='+value)].join(' '+String.fromCharCode(92,10));
  }
  const [priority,base]=plans[2].tiers;
  const script=`#!/usr/bin/env bash
set -eo pipefail
cd "$(dirname "$0")/.."
source /usr/local/Ascend/ascend-toolkit/set_env.sh
set -u
command -v torchrun >/dev/null
command -v msprof >/dev/null
: "\${MASTER_ADDR:?}" "\${MASTER_PORT:?}"
[[ "$RUN_ID" =~ ^[a-zA-Z0-9_-]+$ ]] || exit 2
[[ "$NODE_RANK" =~ ^(0|[1-9][0-9]{0,3})$ ]] && (( NODE_RANK < 1280 )) || exit 2

# 校验本轮拓扑与启动参数，避免节点重排后沿用旧策略
python3 - <<'PY'
import json, yaml
with open("cluster/rank_mapping.json") as f:
    m = json.load(f)
with open("configs/parallel_config.yaml") as f:
    p = yaml.safe_load(f)
ranks = next(g["ranks"] for g in m["dp_groups"] if g["group_id"] == ${group})
if (m["world_size"] != 10240 or m["local_world_size"] != 8
    or m["rank_order"] != p["rank_order"] or p["rank_order"] != ["dp", "pp", "tp"]
    or [p[k + "_parallel"] for k in ("tensor","pipeline","data")] != [8,8,160]
    or sorted(ranks) != list(range(${group}, 10240, ${stride}))):
    raise SystemExit("通信拓扑已变更，请重新生成采集方案")
PY

if (( NODE_RANK % ${stride/cards} == ${Math.floor(group/cards)} )); then
  level=${priority.level}
  delay=${priority.delay}
  duration=${priority.duration}
else
  level=${base.level}
  delay=${base.delay}
  duration=${base.duration}
fi
out="/local/prof/$RUN_ID/node_$NODE_RANK"
mkdir -p "/local/prof/$RUN_ID"
mkdir "$out"
echo "node=$NODE_RANK level=$level delay=$delay duration=$duration out=$out"
${command(plans[2])}
`;
  files['scripts/run_profile.sh']=script;
  return {files,group,focus,plans,candidates,runs,options,command,script,budget,tib};
})();
