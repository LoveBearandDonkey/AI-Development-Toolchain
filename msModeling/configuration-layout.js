(() => {
  const root=document.querySelector('#view-1 .task-sections');
  function module(id,title){const section=document.createElement('section');section.id=id;section.className='config-module demo-simulation';section.innerHTML='<h2 tabindex="-1">'+title+'</h2>';root.append(section);return section;}
  const old=root.querySelector('.task-section.demo-simulation');
  const task=module('config-task','任务设置');task.append(old.querySelector('.demo-scenes'),old.querySelector('[aria-label="配置来源"]'),old.querySelector('.template-choice'));
  const deployment = module('config-deployment', '部署方案');
  const deploymentGroup = old.querySelector('.deployment-group');
  deployment.hidden = deploymentGroup.hidden;
  deploymentGroup.hidden = false;
  deploymentGroup.querySelector('h3').remove();
  deployment.append(deploymentGroup);
  const model=module('config-model','模型与推理配置');model.append(old.querySelector('.flow-panel-head'),document.querySelector('#model-import-status'),document.querySelector('#model-select'),document.querySelector('#loop-settings'),old.querySelector('.task-workload'),old.querySelector('.demo-settings'));model.querySelector('#model-parameters').textContent='模型配置';old.querySelector('.inference-config-title')?.remove();
  const target = module('config-target', '目标与并行方案');
  target.append(document.querySelector('#business-targets'), document.querySelector('#parallel-section'));
  const validation = document.createElement('p');
  validation.id = 'parallel-inline-error';
  validation.className = 'error';
  validation.hidden = true;
  document.querySelector('#text-parallel').append(validation);
  const resource = module('config-resource', '硬件环境');
  const environment = document.querySelector('.environment-panel');
  environment.querySelector('#environment-title').textContent = '评估环境';
  const instanceSettings = document.querySelector('#pd-instance-settings');
  const instanceGroup = document.createElement('section');
  instanceGroup.id = 'pd-instance-group';
  instanceGroup.setAttribute('aria-labelledby', 'pd-instance-title');
  instanceGroup.innerHTML = '<h3 id="pd-instance-title">分离实例设备数</h3>';
  instanceGroup.hidden = instanceSettings.hidden;
  instanceSettings.hidden = false;
  instanceGroup.append(instanceSettings);
  resource.append(environment, instanceGroup);
  old.remove();
  function errors(){const problems=sim.inputIssues();const parallelProblems=problems.filter(message=>/并行|TP|PP|整除|设备/.test(message));const searchProblems=parallelProblems.filter(message=>!/设备/.test(message));validation.hidden=!searchProblems.length;validation.textContent=searchProblems.join(' ');let modelError=document.querySelector('#model-inline-error');if(!modelError){modelError=document.createElement('p');modelError.id='model-inline-error';modelError.className='error';modelError.setAttribute('role','alert');model.append(modelError);}const modelProblems=problems.filter(message=>!parallelProblems.includes(message));modelError.hidden=!modelProblems.length;modelError.textContent=modelProblems.join(' ');window.prototypeFlow.syncTask();document.querySelector('#compare').setAttribute('aria-describedby','submission-note');document.querySelector('#submission-note').textContent=problems.length?'请处理配置中的 '+problems.length+' 项问题':'';}
  const note=document.createElement('span');note.id='submission-note';note.setAttribute('role','status');document.querySelector('.model-task-footer').prepend(note);
  root.addEventListener('input',errors);root.addEventListener('change',errors);
  function alignTabContent(){
    const header=document.querySelector('.flow-header'),tab=header.querySelector('.flow-link[aria-current]')||header.querySelector('.flow-link');
    const inset=Math.max(0,24-(header.getBoundingClientRect().bottom-tab.getBoundingClientRect().bottom));
    document.documentElement.style.setProperty('--content-top-inset',inset+'px');
  }
  new ResizeObserver(alignTabContent).observe(document.querySelector('.flow-header'));
  new MutationObserver(alignTabContent).observe(document.querySelector('.flow-tabs'),{subtree:true,attributes:true,attributeFilter:['aria-current']});
  alignTabContent();
  renderInputs();window.prototypeFlow.syncTask();errors();
})();
