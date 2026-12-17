/* Transport to the packaged workbench. This file contains no validation rules. */
(() => {
  const channel='mindspeed-config-demo/v1';
  const bundled=new URL('vendor/mindspeed/index.html',document.currentScript.src).href;
  const embedStyles=new URL('mindspeed-embed.css',document.currentScript.src).href;
  const embedScrollbars=new URL('webview-scrollbar.js',document.currentScript.src).href;
  const applyBridge=new URL('mindspeed-apply.js',document.currentScript.src).href;
  const sessions=new Map();

  document.addEventListener('msi:mindspeed-frame',event=>{
    const {id,frame}=event.detail;
    frame.addEventListener('load',()=>{
      // Same-origin fallback pages keep their packaged files and hashes intact.
      // Cross-origin MCP pages receive this stylesheet from the bridge instead.
      try{
        const doc=frame.contentDocument;
        if(!doc)return;
        if(!doc.querySelector('[data-mindspeed-embed]')){
          const link=doc.createElement('link');link.rel='stylesheet';link.href=embedStyles;
          link.dataset.mindspeedEmbed='';doc.head.append(link);
        }
        if(!frame.hidden&&!doc.querySelector('[data-webview-scrollbars]')){
          const script=doc.createElement('script');script.src=embedScrollbars;
          script.dataset.webviewScrollbars='';doc.head.append(script);
        }
        if(!frame.hidden&&!doc.querySelector('[data-mindspeed-apply]')){
          const script=doc.createElement('script');script.src=applyBridge;
          script.dataset.mindspeedApply='';doc.head.append(script);
        }
      }catch(_){}
    });
    const session=sessions.get(id);
    if(!session)return;
    const origin=new URL(session.url).origin;
    const requestId=crypto.randomUUID();
    let sent=false;
    const stop=()=>{clearInterval(poll);clearTimeout(timeout);window.removeEventListener('message',receive);session.signal?.removeEventListener('abort',cancel);};
    const fail=error=>{stop();session.reject?.(error);};
    const cancel=()=>fail(new DOMException('本次检查已停止','AbortError'));
    const receive=event=>{
      if(event.source!==frame.contentWindow || event.origin!==origin || event.data?.channel!==channel || event.data.requestId!==requestId)return;
      if(event.data.type==='ready' && !sent){sent=true;frame.contentWindow.postMessage({channel,type:'check',requestId,payload:session.payload},origin);}
      if(event.data.type==='result'){stop();session.resolve?.({...event.data.result,id,url:session.url});}
      if(event.data.type==='error')fail(new Error(event.data.message||'页面本地校验失败'));
    };
    const hello=()=>frame.contentWindow?.postMessage({channel,type:'hello',requestId},origin);
    window.addEventListener('message',receive);
    const poll=setInterval(hello,250);
    const timeout=setTimeout(()=>fail(new Error('工作台未响应，请确认已发布带页面通信入口的静态版本')),8000);
    session.signal?.addEventListener('abort',cancel,{once:true});
    if(session.signal?.aborted)cancel();else hello();
  });

  function previewUrl(target){
    const url=new URL(target,location.href);
    url.searchParams.set('embed','1');
    url.searchParams.set('preview','1');
    return url.href;
  }
  function prepareHistory(id,payload){
    const url=previewUrl(bundled);
    sessions.set(id,{payload,url});
    return {id,url};
  }
  window.MS_MINDSPEED_PAGES=Object.freeze({prepareHistory,async check(payload,signal){
    const candidates=[window.MINDSPEED_DEMO_WORKBENCH_URL||bundled,bundled];
    let lastError;
    for(const target of [...new Set(candidates)]){
      if(signal.aborted)throw new DOMException('本次检查已停止','AbortError');
      const id=crypto.randomUUID(),url=previewUrl(target);
      const evaluator=document.createElement('iframe');
      evaluator.hidden=true;
      evaluator.setAttribute('sandbox','allow-scripts allow-same-origin');
      evaluator.src=url;
      try{
        return await new Promise((resolve,reject)=>{
          sessions.set(id,{payload,url,signal,resolve:result=>{
            // Retain source contents for tab switches and reopening this result.
            Object.assign(sessions.get(id),{signal:null,resolve:null,reject:null});resolve(result);
          },reject});
          document.body.append(evaluator);
          document.dispatchEvent(new CustomEvent('msi:mindspeed-frame',{detail:{id,frame:evaluator}}));
        });
      }catch(error){sessions.delete(id);if(signal.aborted)throw error;lastError=error;}
      finally{evaluator.remove();}
    }
    throw lastError;
  }});
})();
