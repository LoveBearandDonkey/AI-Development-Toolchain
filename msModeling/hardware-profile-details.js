(() => {
  const store=hardwareProfiles;
  const listView=document.querySelector('#asset-content');
  const detail=document.createElement('section');
  detail.className='asset-profile-page';
  detail.hidden=true;
  detail.setAttribute('aria-labelledby','asset-profile-title');
  listView.after(detail);
  let id=null,version=null,tab='config',compareVersion=null,listScroll=0,returnAction=null;
  const text=x=>x===undefined?'未提供':typeof x==='object'?JSON.stringify(x):String(x);
  const date=x=>x?new Date(x).toLocaleString('zh-CN',{hour12:false,timeZone:'Asia/Shanghai'}):'时间未记录';
  const labels={device_profile:'设备规格',deployment:'部署配置',memory_size_bytes:'显存容量',memory_bandwidth_bytes_ps:'显存带宽',memory_efficiency:'访存效率',compute_efficiency:'计算效率',host_bandwidth_bytes_ps:'主机链路带宽',host_latency_s:'主机链路时延',mma_ops:'矩阵算力',gp_ops:'通用算力',comm_grid:'通信网格',shape:'拓扑维度',num_devices:'设备单元数',granularity:'设备粒度',static_cost:'固定开销',name:'名称',vendor:'厂商'};
  const label=path=>path.split('.').map(k=>labels[k]||k).join(' / ');
  function formatted(path,value){
    if(typeof value!=='number')return text(value);
    if(path.endsWith('bytes_ps'))return fmt(value/GIB,2)+' GiB/s';
    if(path.endsWith('_bytes'))return fmt(value/GIB,2)+' GiB';
    if(path.endsWith('latency_s'))return fmt(value*1e6,2)+' µs';
    if(path.includes('.mma_ops.')||path.includes('.gp_ops.'))return fmt(value/1e12,2)+' T op/s';
    if(path.includes('efficiency'))return fmt(value*100,2)+'%';
    return fmt(value,4);
  }
  function diffTable(a,b){
    const changes=store.differences({device_profile:a.device_profile,deployment:a.deployment},{device_profile:b.device_profile,deployment:b.deployment});
    return changes.length?'<div class="profile-table-wrap"><table class="profile-table"><thead><tr><th>参数</th><th>比较版本</th><th>当前查看版本</th></tr></thead><tbody>'+changes.map(d=>'<tr><th>'+esc(label(d.path))+'</th><td>'+esc(formatted(d.path,d.before))+'</td><td>'+esc(formatted(d.path,d.after))+'</td></tr>').join('')+'</tbody></table></div>':'<p class="profile-empty">参数一致。</p>';
  }
  function ask(title,body,fields,confirm,callback){
    const modal=document.createElement('dialog');modal.className='profile-prompt';
    modal.innerHTML='<form><header><h2>'+title+'</h2><button type="button" data-close aria-label="关闭">×</button></header><p>'+esc(body)+'</p>'+fields+'<p role="alert"></p><footer><button type="submit" class="primary">'+confirm+'</button><button type="button" data-close>取消</button></footer></form>';
    document.body.append(modal);modal.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>modal.close());modal.onclose=()=>modal.remove();
    modal.querySelector('form').onsubmit=e=>{e.preventDefault();try{const pending=callback(new FormData(e.target));if(pending?.then){const submit=e.target.querySelector('[type="submit"]');submit.disabled=true;pending.then(()=>modal.close(),error=>{modal.querySelector('[role="alert"]').textContent=error.message;submit.disabled=false;});}else modal.close();}catch(error){modal.querySelector('[role="alert"]').textContent=error.message;}};
    modal.showModal();
  }
  function changed(){assetLibrary.render();draw();}
  function copyProfile(profile,selected){
    ask('复制新建画像','来源为 '+profile.name+' v'+selected.version+'。新画像将保留父子血缘。','<label>新画像名称<input name="name" required maxlength="100" value="'+esc(profile.name+' · 副本')+'"></label><label>创建说明<input name="note" maxlength="200" placeholder="选填"></label>','确定',data=>{
      const name=data.get('name').trim();if(!name)throw Error('请输入画像名称');
      const p=store.derive(profile.id,selected.version,name,data.get('note').trim());store.edit(p.id,p.version);
    });
  }
  function calibrationForm(profile,selected){
    const records=Object.keys(localStorage).filter(k=>k.startsWith('msmodeling.asset.v1.')).flatMap(k=>{try{const a=JSON.parse(localStorage[k]);return a.category==='calibration'&&(a.hardwareId===profile.id||a.hardware===profile.name)?[a]:[];}catch{return [];}});
    const fields='<label>校准数据<select name="dataset">'+records.map(r=>'<option value="'+esc(r.id)+'">'+esc(r.name)+'</option>').join('')+'<option value="new">导入新的测量记录</option></select></label><label>测量文件（导入新记录时填写）<input type="file" name="file" accept=".json,.csv"></label><label>适用范围<input name="scope" required maxlength="300" placeholder="精度、框架版本、负载范围与测试环境"></label><label>修改说明<input name="note" required maxlength="200" placeholder="说明本版本的校准依据"></label><label class="profile-check"><input type="checkbox" name="validated">已使用独立测量样本验证该版本</label>';
    ask('关联校准数据','将基于当前参数生成新版本，记录校准依据和适用范围。',fields,'保存新版本',async data=>{
      let record=records.find(r=>r.id===data.get('dataset')),payload={};
      if(!record){
        const file=data.get('file');if(!file?.size||!/[.](json|csv)$/i.test(file.name))throw Error('请选择非空 JSON 或 CSV 测量文件');
        const content=await file.text();if(!content.trim())throw Error('文件内容为空');
        if(/[.]json$/i.test(file.name))payload=JSON.parse(content);
        record={id:crypto.randomUUID(),category:'calibration',name:file.name,filename:file.name,hardwareId:profile.id,hardware:profile.name,hardwareVersion:selected.version,text:content,updated:Date.now()};
      }else{try{payload=JSON.parse(record.text||'{}');}catch{}}
      if((record.example||/constructed|example|demo/i.test(payload.source||''))&&data.has('validated'))throw Error('构造数据不能标记为已校准');
      store.save({...profile,environment:selected.environment},{forceVersion:true,note:data.get('note').trim(),calibration:{datasetId:record.id,datasetName:record.name,sourceVersion:selected.version,scope:data.get('scope').trim(),validated:data.has('validated'),confirmation:'用户确认',linkedAt:new Date().toISOString()}});
      localStorage.setItem('msmodeling.asset.v1.'+record.id,JSON.stringify(record));
      version=store.get(id).version;changed();
    });
  }
  function calibrationEvidence(calibration){
    if(!calibration)return '<p>当前版本尚未关联校准数据。</p>';
    if(!calibration.example)return '<p>'+esc(calibration.datasetName+' · '+calibration.scope+' · '+(calibration.validated?'已验证（用户确认）':'待验证'))+'</p>';
    const fields=[
      ['测量记录',calibration.datasetName],
      ...calibration.measurement,
      ['适用范围',calibration.scope]
    ];
    return '<p>业务样例 · 测量结果为构造数据</p><dl class="profile-calibration-fields">'+fields.map(([label,value])=>
      '<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>';
  }
  function draw(){
    if(detail.hidden)return;
    const p=store.get(id);if(!p)return;
    const selected=p.versions.find(v=>v.version===version)||p.versions.at(-1);version=selected.version;
    const parent=selected.environment.source.lineage,cal=selected.calibration;
    const actions='<div class="profile-detail-actions" role="group" aria-label="画像操作">'+(!p.archived?'<button type="button" class="primary" data-detail-action="apply">应用 v'+version+'</button>':'')+'<button type="button" data-detail-action="copy">复制新建</button>'+(!p.builtin&&!p.archived?'<button type="button" data-detail-action="edit">编辑并保存新版本</button>':'')+(!p.builtin?'<button type="button" class="text-action" data-detail-action="archive">'+(p.archived?'取消归档':'归档画像')+'</button>':'')+'</div>';
    detail.innerHTML='<button type="button" class="text-action profile-page-back" data-profile-back>← 返回资产库</button><header class="profile-detail-head"><div><h2 id="asset-profile-title" tabindex="-1">'+esc(p.name)+'</h2><p>'+esc(p.builtin?'内置画像':parent?'派生画像':'自主创建')+' · '+(p.archived?'已归档':'可用')+' · '+(cal?.example?'校准样例':cal?.validated?'已校准':cal?'校准待验证':'未校准')+'</p></div>'+actions+'</header>'+
      '<div class="profile-detail-controls"><label>查看版本<select data-profile-version>'+[...p.versions].reverse().map(v=>'<option value="'+v.version+'" '+(v.version===version?'selected':'')+'>v'+v.version+(v.version===p.version?' · 当前':'')+'</option>').join('')+'</select></label><span>'+esc(date(selected.createdAt))+'</span></div>'+
      '<nav class="profile-detail-tabs" aria-label="画像详情">'+[['config','画像配置'],['versions','版本历史'],['lineage','血缘关系'],['usage','使用记录']].map(([key,title])=>'<button type="button" data-profile-tab="'+key+'" aria-pressed="'+(tab===key)+'">'+title+'</button>').join('')+'</nav><div class="profile-detail-body"></div>';
    const body=detail.querySelector('.profile-detail-body');
    if(tab==='config'){
      const live=state;
      try{state={...freshState(),activeEnvironments:['A'],environments:{A:clone(selected.environment)}};body.innerHTML='<div class="profile-overview"><div class="asset-device-scene">'+miniMatrix('A')+'</div><div><h3>单元规格</h3>'+environmentStats('A')+'</div></div><div class="profile-calibration"><h3>校准依据</h3>'+calibrationEvidence(cal)+(!p.builtin&&!p.archived?'<button type="button" data-detail-action="calibrate">关联校准数据</button>':'')+'</div><h3>完整参数</h3>'+parameterList(selected.environment);}
      finally{state=live;}
    }else if(tab==='versions'){
      compareVersion=p.versions.some(v=>v.version===compareVersion)?compareVersion:Math.max(1,version-1);
      body.innerHTML='<div class="profile-version-list">'+[...p.versions].reverse().map(v=>'<article><div><button type="button" class="text-action" data-select-version="'+v.version+'">v'+v.version+'</button><span>'+esc(date(v.createdAt))+'</span>'+(v.restoredFrom?'<span>恢复自 v'+v.restoredFrom+'</span>':'')+'</div><p>'+esc(v.note||'未填写修改说明')+'</p><div><button type="button" data-version-copy="'+v.version+'">基于此版本复制</button>'+(!p.builtin&&!p.archived&&v.version!==p.version?'<button type="button" data-version-restore="'+v.version+'">恢复此版本</button>':'')+'</div></article>').join('')+'</div><div class="profile-diff-heading"><h3>参数差异 · 查看 v'+version+'</h3><label>比较版本<select data-compare-version>'+p.versions.map(v=>'<option value="'+v.version+'" '+(compareVersion===v.version?'selected':'')+'>v'+v.version+'</option>').join('')+'</select></label></div>'+diffTable(p.versions.find(v=>v.version===compareVersion).environment,selected.environment);
    }else if(tab==='lineage'){
      const children=store.list().filter(child=>child.environment.source.lineage?.parentId===p.id);
      body.innerHTML='<div class="profile-lineage">'+(parent?'<section><h3>父画像</h3>'+'<button type="button" data-open-profile="'+esc(parent.parentId)+'" '+(parent.parentVersion?'data-open-version="'+parent.parentVersion+'"':'')+'>'+esc(parent.parentName)+' · '+(parent.parentVersion?'v'+parent.parentVersion:'来源版本未记录')+'</button><p>派生时间 '+esc(date(parent.createdAt))+'</p></section><div class="profile-lineage-arrow">↓</div>':'')+'<section class="profile-lineage-current"><h3>当前画像</h3><strong>'+esc(p.name)+' · v'+version+'</strong></section><div class="profile-lineage-arrow">↓</div><section><h3>直接子画像 · '+children.length+'</h3>'+(children.length?children.map(child=>'<button type="button" data-open-profile="'+esc(child.id)+'">'+esc(child.name)+(child.archived?'（已归档）':'')+'<small>基于当前画像 v'+(child.environment.source.lineage.parentVersion||'未记录')+' 创建</small></button>').join(''):'<p>暂无子画像</p>')+'</section></div>'+(parent?.parentProfile?'<h3>相对派生时父画像的参数差异</h3>'+diffTable({device_profile:parent.parentProfile,deployment:selected.environment.deployment},selected.environment):'');
    }else{
      const usages=store.usage(p.id);
      body.innerHTML=usages.length?'<div class="profile-table-wrap"><table class="profile-table"><thead><tr><th>仿真任务</th><th>使用版本</th><th>提交时间</th><th></th></tr></thead><tbody>'+usages.map(u=>'<tr><th>'+esc(u.task.name)+'</th><td>'+(u.version?'v'+u.version:'旧任务未记录版本')+'</td><td>'+esc(date(u.task.started))+'</td><td><button type="button" class="text-action" data-open-task="'+esc(u.task.id)+'">查看任务</button></td></tr>').join('')+'</tbody></table></div>':'<p class="profile-empty">暂无任务使用记录。</p>';
    }
    detail.querySelector('[data-profile-back]').onclick=()=>closeDetail(true);
    detail.querySelector('[data-profile-version]').onchange=e=>{version=Number(e.target.value);draw();};
    detail.querySelectorAll('[data-profile-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.profileTab;draw();});
    detail.querySelectorAll('[data-select-version]').forEach(b=>b.onclick=()=>{version=Number(b.dataset.selectVersion);draw();});
    detail.querySelector('[data-compare-version]')?.addEventListener('change',e=>{compareVersion=Number(e.target.value);draw();});
    detail.querySelectorAll('[data-open-profile]').forEach(b=>b.onclick=()=>{if(!store.get(b.dataset.openProfile)){notify('来源画像已不存在，保留的快照仍可查看。');return;}open(b.dataset.openProfile,Number(b.dataset.openVersion)||undefined,'lineage');});
    detail.querySelectorAll('[data-open-task]').forEach(b=>b.onclick=()=>{if(taskHistory.showTask(b.dataset.openTask))closeDetail(false);});
    detail.querySelectorAll('[data-version-copy]').forEach(b=>b.onclick=()=>copyProfile(p,p.versions.find(v=>v.version===Number(b.dataset.versionCopy))));
    detail.querySelectorAll('[data-version-restore]').forEach(b=>b.onclick=()=>ask('恢复为新版本','恢复 v'+b.dataset.versionRestore+' 的参数将创建 v'+(p.version+1)+'，已有版本和历史任务保持不变。','<label>恢复说明<input name="note" maxlength="200" placeholder="选填"></label>','恢复并保存',data=>{store.restore(id,Number(b.dataset.versionRestore),data.get('note').trim());version=store.get(id).version;changed();}));
    detail.querySelectorAll('[data-detail-action]').forEach(b=>b.onclick=()=>{
      try{
        switch(b.dataset.detailAction){
          case 'copy':copyProfile(p,selected);break;
          case 'edit':store.edit(id,version);break;
          case 'apply':store.apply(id,version);closeDetail(false);break;
          case 'calibrate':calibrationForm(p,selected);break;
          case 'archive':ask(p.archived?'取消归档':'归档画像',p.archived?'恢复后可再次应用该画像。':'归档后不再出现在可选画像中，历史任务、版本和父子关系仍然保留。','',p.archived?'恢复可用':'归档',()=>{store.archive(id,!p.archived);changed();});break;
        }
      }catch(error){notify(error.message);}
    });
  }
  function parameterList(environment){
    const flat=[];function visit(value,path){for(const [key,v] of Object.entries(value||{})){const p=path?path+'.'+key:key;if(v&&typeof v==='object')visit(v,p);else flat.push([label(p),formatted(p,v)]);}}
    visit(environment.device_profile,'device_profile');visit(environment.deployment,'deployment');
    return '<dl class="profile-parameters">'+flat.map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>';
  }
  function closeDetail(restoreScroll){
    detail.hidden=true;
    listView.hidden=false;
    if(!restoreScroll)return;
    window.scrollTo(0,listScroll);
    [...listView.querySelectorAll('[data-profile-action="view"]')]
      .find(button=>button.dataset.profileId===returnAction)?.focus({preventScroll:true});
  }
  function open(profileId,selectedVersion,selectedTab='config'){
    const profile=store.get(profileId);if(!profile)return;
    if(detail.hidden){listScroll=window.scrollY;returnAction=profileId;}
    id=profileId;version=selectedVersion||profile.version;tab=selectedTab;compareVersion=null;
    listView.hidden=true;
    detail.hidden=false;
    draw();
    window.scrollTo(0,0);
    detail.querySelector('#asset-profile-title').focus({preventScroll:true});
  }
  document.querySelector('#asset-content').addEventListener('click',e=>{
    const b=e.target.closest('[data-profile-action]');if(!b)return;
    const p=store.get(b.dataset.profileId);if(!p)return;
    try{if(b.dataset.profileAction==='view')open(p.id);else if(b.dataset.profileAction==='copy')copyProfile(p,p.versions.at(-1));else store.apply(p.id,p.version);}catch(error){notify(error.message);}
  });
  window.hardwareProfileDetails={open};
})();
