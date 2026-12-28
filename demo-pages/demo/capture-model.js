// 演示工程和 CLI 方案共用的输入。容量使用实验台的十进制 MB，配额使用 TiB。
window.CaptureScenario = (() => {
  const nodes = 1280, cards = 8, stride = 64;
  const dpGroups = Array.from({length:stride}, (_,group_id)=>({
    group_id, ranks:Array.from({length:nodes*cards/stride}, (_,i)=>i*stride+group_id)
  }));
  // 每个 DP 副本由 8 个流水线阶段组成，每个阶段正好占一台 8 卡机器。
  const stage=3, stages=stride/cards;
  const groups=dpGroups.filter(g=>Math.floor(g.group_id/cards)===stage);
  const focus=new Set(groups.flatMap(g=>g.ranks.map(rank=>Math.floor(rank/cards))));
  const warmup=[3100,2600,2300,2100,1900],stepSeconds=1.8;
  const stableAt=48+warmup.reduce((sum,t)=>sum+t,0)/1000;
  function log(){
    const rows=['+0.000s launch run_pretrain.sh WORLD_SIZE=10240',
      '+40.000s HCCL init complete', '+48.000s model ready, warmup begins'];
    let ms=48000;
    for(let n=1;n<=30;n++){
      if(n===6)rows.push('+'+(ms/1000).toFixed(3)+'s warmup complete');
      const dt=n<=5?warmup[n-1]:stepSeconds*1000+[0,23,-35,14,-2][n%5];
      ms+=dt;
      rows.push('+'+(ms/1000).toFixed(3)+'s step='+n+' phase='+(n<=5?'warmup':'train')+' elapsed_ms='+dt);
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
目标为分析稳定训练阶段的计算与集合通信重叠。最近一次同配置试跑的
logs/run_1214.log 记录了相对应用启动时间和每步耗时，前五步用于预热。
每个 DP 副本按流水线顺序占 8 台机器，PP 阶段编号从 0 开始。
中间阶段为相同结构的 Transformer 层，首尾另有嵌入或输出层。
训练数据、节点和性能开销均为演示数据。`,
    'configs/model_config.yaml':`name: GPT-70B
layers: 80
hidden_size: 8192
ffn_hidden_size: 28672
attention_heads: 64
kv_heads: 8
seq_length: 2048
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
warmup_steps: 5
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
  --runtime configs/runtime_config.yaml --data /datasets/pretrain 2>&1 | tee "logs/\${RUN_ID:?}_node_$NODE_RANK.log"
`,
    'src/pretrain_gpt.py':`import argparse
import os
import torch
import torch_npu
import yaml
from llm_engine import pretrain

parser = argparse.ArgumentParser()
for key in ("model", "parallel", "runtime", "data"):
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
         dataset=args.data)`,
    'logs/run_1214.log':log(),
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
  const reserve=.25*2**40/1e6;
  const duration=Math.round(10*stepSeconds),delay=stableAt+10;
  // 与实验台共用容量模型，窗口内增时采用 estimateWeights 的百分点。
  function tier(count,level,start,seconds,trace=false,ascendcl=false){
    const state={task:true,level,runtime:trace,ascendcl,extra:{'ge-api':'off'}};
    const ctx=collectionWindow({method:'cli',windowSeconds:seconds,ranks:count*cards});
    if(!ctx.valid) throw new Error(ctx.reason);
    const parts=[{name:'采集基础',mb:model.baseMB},...rates(state,ctx).map(x=>({name:x.name,mb:x.rate*ctx.duration}))];
    const mb=parts.reduce((a,b)=>a+b.mb,0);
    const impact=.2+(level==='l1'?1.8:.2)+(trace?1.1:0)+(ascendcl ? 0.1:0);
    return {count,level,trace,ascendcl,delay:start,duration:seconds,end:start+seconds,parts,mb,raw:mb*ctx.ranks,impact:impact.toFixed(1)+'%',extraMs:Math.round(stepSeconds*1000*impact/100)};
  }
  function plan(name,tiers){
    const raw=tiers.reduce((a,t)=>a+t.raw,0),db=raw*model.dbExpansion;
    return {name,tiers,raw,db,total:raw+db,split:tiers.length>1,trace:tiers[0].trace,ascendcl:tiers[0].ascendcl,
      impact:tiers.map(t=>t.impact).join(' / '),steps:Math.round(tiers[0].duration/stepSeconds)};
  }
  // v1 固定范围与时段，只改变主机侧记录。v2 的 A 复用 v1 的设备侧配置。
  const full=plan('全部节点',[tier(nodes,'l1',delay,duration)]);
  const initial=plan('任务下发跟踪',[tier(nodes,'l1',delay,duration,true)]);
  const profiles=[plan('设备时间线',full.tiers),initial,
    plan('双层接口跟踪',[tier(nodes,'l1',delay,duration,true,true)])];
  const detailed=tier(focus.size,'l1',delay,duration);
  // 按原始数据额度反推整秒窗口，给解析结果和用户要求的余量留足空间。
  const rawLimit=(budget-reserve)/(1+model.dbExpansion);
  function fit(count,rate,available){
    return Math.min(duration,Math.floor((available/(count*cards)-model.baseMB)/rate));
  }
  const short=fit(nodes,model.l1MBps,rawLimit);
  const ordinary=nodes-focus.size;
  const seconds=fit(ordinary,model.l0MBps,rawLimit-detailed.raw);
  const split=plan('分层采集',[detailed,tier(ordinary,'l0',delay+Math.floor((duration-seconds)/2),seconds)]);
  const equalDuration=plan('分层同窗',[detailed,tier(ordinary,'l0',delay,duration)]);
  const plans=[initial,split];
  const candidates=[full,plan('缩短时长',[tier(nodes,'l1',delay,short)]),split,plan('仅样本节点',[detailed])];
  const yn=b=>b?'on':'off';
  function options(p){
    return [
      ['输出目录','output','"$out"','每作业、每节点隔离','本地盘'],
      ['原入口','application','"bash scripts/run_pretrain.sh"','保留静态 torchrun','无代码插桩'],
      ['延迟','delay',p.split?'"$delay"':p.tiers[0].delay,'跳过初始化和预热','影响覆盖'],
      ['时长','duration',p.split?'"$duration"':p.tiers[0].duration,'记录稳定训练过程','线性增长'],
      ['算子时间线','task-time',p.split?'"$level"':p.tiers[0].level,'L1 含集合通信，L0 保留基础耗时','18 / 8 MB/s'],
      ['应用接口','ascendcl',yn(p.ascendcl),p.ascendcl?'关联 AscendCL 调用':p.trace?'只跟踪 Runtime 层':'不记录主机接口','3 MB/s'],
      ['运行时','runtime-api',yn(p.trace),p.trace?'检查下发间隙':'不记录主机接口','7 MB/s'],
      ['硬件计数器','ai-core','off','不追踪流水线利用率','高'],
      ['算子内存','task-memory','off','暂不查分配峰值','11 MB/s'],
      ['AI CPU','aicpu','off','无相关异常线索','5 MB/s'],
      ['业务标记','msproftx','off','工程没有自定义打点','1.5 MB/s'],
      ['解析格式','type','db','自动解析为数据库','另计原始量 × 0.5']
    ];
  }
  function command(p){
    return ['msprof',...options(p).map(([,key,value])=>'  --'+key+'='+value)].join(' '+String.fromCharCode(92,10));
  }
  const [priority,base]=plans[1].tiers;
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
groups = {g["group_id"]: g["ranks"] for g in m["dp_groups"]}
if (m["world_size"] != 10240 or m["local_world_size"] != 8
    or m["rank_order"] != p["rank_order"] or p["rank_order"] != ["dp", "pp", "tp"]
    or [p[k + "_parallel"] for k in ("tensor","pipeline","data")] != [8,8,160]
    or len(groups) != 64
    or any(groups.get(i) != list(range(i, 10240, ${stride})) for i in range(64))):
    raise SystemExit("通信拓扑已变更，请重新生成采集方案")
PY

if (( NODE_RANK % ${stride/cards} == ${stage} )); then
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
${command(plans[1])}
`;
  files['scripts/run_profile.sh']=script;
  return {files,groups,stage,equalDuration,focus,plans,profiles,candidates,nodes,cards,stepSeconds,stableAt,reserve,options,command,script,budget,tib};
})();
