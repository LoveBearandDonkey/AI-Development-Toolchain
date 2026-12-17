/* Preserves the strategy map layout and connects Apply to the chat host. */
(function (root, adapt) {
  if (typeof module === 'object' && module.exports) module.exports = adapt;
  else root.adaptFsdpWebview = adapt;
})(globalThis, function adaptFsdpWebview(html, scrollbarUrl) {
  function replaceOnce(original, replacement) {
    const start = html.indexOf(original);
    if (start < 0 || html.indexOf(original, start + original.length) >= 0) {
      throw new Error(`FSDP strategy map integration point changed: ${original}`);
    }
    html = html.slice(0, start) + replacement + html.slice(start + original.length);
  }

  if (!/<button\b[^>]*\blive-capacity-apply\b[^>]*>/.test(html) || !html.includes('data-optimize-first')) {
    throw new Error('FSDP strategy map integration point changed: live capacity action');
  }
  // The embedded page's base URL points to GitHub Pages. History stays in the frame.
  replaceOnce("history.pushState(null,'',hash);", "history.pushState(null,'',new URL(hash,location.href));");
  // Chat replies also run the initial assessment in a hidden frame.
  replaceOnce("if(document.startViewTransition&&!matchMedia('(prefers-reduced-motion: reduce)').matches){",
    "if(recordHistory&&document.startViewTransition&&!matchMedia('(prefers-reduced-motion: reduce)').matches){");
  replaceOnce("if(location.hash==='#strategy-simulation')launchAssessment(false);\nconst strategyToolbar",
    "const initialAssessment = window.parent !== window || location.hash === '#strategy-simulation' ? launchAssessment(false) : null;\nconst strategyToolbar");

  const clickHandler = ' if(t.dataset.step!==void 0){this.goToStep(Number(t.dataset.step));return;}';
  replaceOnce(clickHandler, ` if(t.matches('.live-capacity-apply:not([data-optimize-first])')&&!this.busy){
    const d=fineState(),context=fineCapacityPreview(),preview=finePreviewRecommendation();
    const custom=fineCustomOpen&&fineDraftReady(d)&&!context.draftUnassessed;
    if(context.error||(!preview&&!custom)){
     this.error=context.error||'请选择推荐方案，或先配置自定义策略。';this.draw();return;
    }
    const candidate=preview?.row??context.current;
    const draft=!preview&&custom?fineCompiledDraft(d):null;
    const rules=preview?.row.rules??draft.rules;
    const topRank=fineWorst(candidate.memory);
    const payload={
     type:'insightchat:fsdp-plan',name:preview?.row.name??'自定义策略',
     backend:d.backend,caseId:B.id,dataLevel:B.data_level,budget:fineBudget(d),
     rules:(draft?.checkpoint?.moduleRules??rules).map(rule=>{
      const module=B.modules.find(item=>item.id===rule.target);
      return {...rule,path:module?.path,rank:module?.rank};
     }),
     checkpoint:draft?.checkpoint?.memory??null,
     stepMs:candidate.predicted_step_ms,feasible:candidate.memory.feasible,
     rank:topRank.rank,peakGiB:topRank.peak_bytes/P
    };
    window.parent.postMessage(payload,location.origin==='null'?'*':location.origin);
    return;
   }
  ${clickHandler}`);

  replaceOnce(' get canCompare(){', ` selectInitialRecommendation(){
  const [first]=fineVisibleRecommendations(fineRecommendations()).visible;
  if (!first || finePreviewRecommendation()) return;
  fineSelectRecommendation(first);
  this.draw();
 }
 recommendationSummary(){
  const model=fineRecommendations();
  if(!model.base||!model.rows)return null;
  const describe=candidate=>({id:candidate.id,name:candidate.name,peakGiB:finePeak(candidate.memory)/P,
   stepMs:candidate.predicted_step_ms,rank:candidate.memory.worst_rank,feasible:candidate.memory.feasible,
   rules:(candidate.rules||[]).map(rule=>{
    const module=B.modules.find(item=>item.id===rule.target);
    return {policy:rule.policy,path:module?.path||rule.target,rank:module?.rank,layer:module?.layer};
   })});
  return {budget:fineBudget(),baseline:describe(model.base),candidates:model.rows.map(describe)};
 }
 get canCompare(){`);

  replaceOnce('</body>', `<script>
  (async () => {
    const lab = document.querySelector('strategy-lab');
    if (!lab || window.parent === window) return;
    document.querySelector('.strategy-toolbar-band')?.remove();
    document.documentElement.style.setProperty('--strategy-toolbar-height', '0px');
    await initialAssessment;
    if (lab.shadowRoot?.querySelector('[data-recommend-preview]')) lab.selectInitialRecommendation();
    window.parent.postMessage({type:'insightchat:fsdp-ready',summary:lab.recommendationSummary()}, location.origin==='null'?'*':location.origin);
  })();
  </script>
  <script src="${scrollbarUrl}"></script>
  </body>`);

  return html;
});
