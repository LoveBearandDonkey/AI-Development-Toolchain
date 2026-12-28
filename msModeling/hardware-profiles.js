'use strict';
window.hardwareProfiles=(()=>{
  const prefix='msmodeling.asset.v1.';
  const copy=x=>JSON.parse(JSON.stringify(x));
  const key=id=>prefix+id;
  const stamp=()=>new Date().toISOString();
  function canonical(env){if(env?.device_profile?.comm_grid){delete env.device_profile.grid;delete env.device_profile.topologies;}const parent=env?.source?.lineage?.parentProfile;if(parent?.comm_grid){delete parent.grid;delete parent.topologies;}return env;}
  function normalize(item){
    const p=copy(item);canonical(p.environment);p.version=Number(p.version)||1;
    p.versions=p.versions?.length?p.versions:[{version:p.version,createdAt:p.updated?new Date(p.updated).toISOString():null,note:p.builtin?'内置初始版本':'已有画像的初始快照',environment:copy(p.environment),calibration:null}];
    p.versions.forEach(v=>canonical(v.environment));
    p.environment.source??={};p.environment.source.assetRef={id:p.id,version:p.version};
    return p;
  }
  function stored(){return Object.keys(localStorage).filter(k=>k.startsWith(prefix)).flatMap(k=>{try{const p=JSON.parse(localStorage[k]);return p.category==='hardware'?[normalize(p)]:[];}catch{return [];}});}
  function archivedExamples(){
    const rootId='archive-example-atlas-a3',name='Atlas 800 A3 · 早期基准';
    const environment=makeEnvironment(A_ID,8);
    environment.device_profile.name=name;
    environment.source.mode='custom';
    const child=copy(environment);
    child.device_profile.name='Atlas 800 A3 · 带宽微调';
    child.source.lineage={parentId:rootId,parentName:name,parentVersion:1,rootId,
      parentProfile:copy(environment.device_profile),changedFields:[]};
    const calibrated=copy(child);
    const previousBandwidth=child.device_profile.memory_bandwidth_bytes_ps;
    const measuredBandwidth=1556.48 * 2**30;
    calibrated.device_profile.memory_bandwidth_bytes_ps=measuredBandwidth;
    calibrated.source.lineage.changedFields=['memory_bandwidth_bytes_ps'];
    const calibration={
      example:true,sourceVersion:1,datasetName:'单 die HBM 顺序读带宽测量',
      scope:'同型号、同驱动和运行时、同功耗与频率设置下的单 die 连续读取。不适用于跨卡通信或端到端推理吞吐。',
      measurement:[
        ['测量条件','单 die，连续读取 4 GiB 数据。预热 10 次后测量 30 次，取有效读带宽中位数。'],
        ['校准测量','1,556.48 GiB/s'],
        ['独立复测','重新启动进程后，按相同条件复测 30 次，中位数为 1,551.20 GiB/s。v2 与复测值相差约 0.34%。'],
        ['画像调整',fmt(previousBandwidth / 2**30,2)+' → '+fmt(measuredBandwidth / 2**30,2)+' GiB/s']
      ]
    };
    return [
      {id:rootId,name,environment},
      {id:'archive-example-atlas-a3-bandwidth',name:child.device_profile.name,environment:calibrated,version:2,versions:[
        {version:1,createdAt:'2026-12-22T02:00:00Z',note:'从早期基准 v1 复制，沿用原显存带宽',environment:child,calibration:null},
        {version:2,createdAt:'2026-12-23T06:00:00Z',note:'根据单 die HBM 顺序读测量更新显存带宽',environment:calibrated,calibration}
      ]}
    ].map(item=>({...item,category:'hardware',archived:true,example:true}));
  }
  function list(){
    const saved=stored(),ids=new Set(saved.map(profile=>profile.id));
    const builtins=HARDWARE.map(profile=>({
      id:'builtin:'+profile.name,
      name:Object.values(PRESETS).find(preset=>preset.id===profile.name)?.name||profile.name,
      category:'hardware',builtin:true,environment:makeEnvironment(profile.name,1)
    }));
    return [...builtins,...archivedExamples()].filter(profile=>!ids.has(profile.id)).map(normalize).concat(saved);
  }
  function get(id){return list().find(p=>p.id===id);}
  function signature(env){return JSON.stringify([env.device_profile,env.deployment,env.source?.base_profile,env.source?.interconnect_profile]);}
  function differences(a,b,path=''){
    const keys=new Set([...Object.keys(a||{}),...Object.keys(b||{})]);
    return [...keys].flatMap(k=>{const p=path?path+'.'+k:k,x=a?.[k],y=b?.[k];if(x&&y&&typeof x==='object'&&typeof y==='object')return differences(x,y,p);return JSON.stringify(x)===JSON.stringify(y)?[]:[{path:p,before:x,after:y}];});
  }
  function write(item){localStorage.setItem(key(item.id),JSON.stringify(item));return item;}
  function save(item,options={}){
    item=copy(item);canonical(item.environment);
    if(item.environment.source?.lineage?.parentProfile)item.environment.source.lineage.changedFields=differences(item.environment.source.lineage.parentProfile,item.environment.device_profile).filter(d=>d.path!=='name').map(d=>d.path);
    const previous=get(item.id);
    let next=normalize({...previous,...copy(item),versions:previous?.versions||item.versions});
    const changed=previous&&signature(previous.environment)!==signature(item.environment);
    if(previous&&(changed||options.forceVersion)){
      next.version=previous.version+1;
      next.versions=[...previous.versions,{version:next.version,createdAt:stamp(),note:options.note||item.versionNote||'更新画像配置',environment:copy(item.environment),restoredFrom:options.restoredFrom||null,calibration:options.calibration||null}];
    }else if(!previous){
      next.version=1;next.versions=[{version:1,createdAt:stamp(),note:options.note||item.versionNote||'创建画像',environment:copy(item.environment),calibration:options.calibration||null}];
    }
    next.updated=Date.now();next.environment.source.assetRef={id:next.id,version:next.version};
    next.versions.at(-1).environment.source??={};next.versions.at(-1).environment.source.assetRef={id:next.id,version:next.version};
    return write(next);
  }
  function derive(id,version,name,note){
    const parent=get(id),base=parent?.versions.find(v=>v.version===Number(version));
    if(!base)throw Error('来源版本不存在');
    const environment=copy(base.environment);environment.device_profile.name=name;environment.source.mode='custom';environment.source.needs_calibration=true;delete environment.source.assetRef;
    environment.source.lineage={parentId:id,parentName:parent.name,parentVersion:base.version,rootId:parent.environment.source.lineage?.rootId||id,createdAt:stamp(),parentProfile:copy(base.environment.device_profile),changedFields:[]};
    return save({id:crypto.randomUUID(),name,category:'hardware',environment},{note:note||'从 '+parent.name+' v'+version+' 复制新建'});
  }
  function restore(id,version,note){
    const p=get(id);if(p.builtin)throw Error('内置画像请先复制新建');
    const old=p.versions.find(v=>v.version===Number(version));if(!old)throw Error('历史版本不存在');
    const environment=copy(old.environment);
    return save({...p,environment},{forceVersion:true,restoredFrom:old.version,note:note||'恢复 v'+version+' 的参数'});
  }
  function archive(id,archived){const p=get(id);if(!p||p.builtin)throw Error('仅自定义画像可归档');p.archived=archived;p.updated=Date.now();return write(p);}
  function apply(id,version){
    const p=get(id);if(!p||p.archived)throw Error('画像已归档，无法应用');
    const v=p.versions.find(v=>v.version===Number(version));if(!v)throw Error('版本不存在');
    const slot=nextEnvironmentSlot();if(!slot)throw Error('已达到可配置环境数量上限');
    state.environments[slot]=copy(v.environment);state.environments[slot].source.assetRef={id,version:v.version};
    state.activeEnvironments.push(slot);markChanged();go(1);notify('已应用 '+p.name+' v'+v.version);
  }
  function edit(id,version){
    const p=get(id);if(p.builtin)throw Error('内置画像请先复制新建');
    if(p.archived)throw Error('请先取消归档再编辑');
    const v=p.versions.find(v=>v.version===Number(version));
    const context={slot:'A',task:copy(state),environment:copy(v.environment),libraryId:id,expectedVersion:p.version};
    location.href='硬件画像.html#assessment='+encodeURIComponent(JSON.stringify(context));
  }
  function usage(id){
    const p=get(id),names=new Set(p.versions.map(v=>v.environment.device_profile.name));
    return (window.taskHistory?.listRecords()||[]).flatMap(t=>Object.values(t.snapshot.environments||{}).filter(env=>env.source?.assetRef?.id===id||(!env.source?.assetRef&&names.has(env.device_profile?.name))).map(env=>({task:t,version:env.source?.assetRef?.version||null})));
  }
  return {list,get,save,derive,restore,archive,apply,edit,usage,differences,normalize};
})();
