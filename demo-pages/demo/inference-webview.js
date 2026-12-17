/* Loaded after the upstream deployment assessment in the generated Webview. */
(() => {
  if (window.parent === window) return;
  const hostOrigin = location.origin==='null'?'*':location.origin;

  const scrollbars = document.createElement('script');
  scrollbars.src = new URL('webview-scrollbar.js', document.currentScript.src).href;
  document.head.append(scrollbars);

  const candidateTable = document.querySelector('.table-wrap:has(> .candidates)');
  if (candidateTable) {
    candidateTable.tabIndex = 0;
    candidateTable.setAttribute('role', 'region');
    candidateTable.setAttribute('aria-label', '推理候选方案');
    const compact = document.createElement('style');
    compact.textContent = `
      @media (max-width:1100px) {
        .candidates { min-width:640px; table-layout:fixed }
        .candidates th, .candidates td { padding:8px; white-space:normal; overflow-wrap:anywhere }
        .candidates th:first-child { width:64px }
        .candidates th:nth-child(2) { width:24% }
        .candidates th button { text-align:left; gap:4px }
        .candidates th.candidate-action-head { width:64px }
      }
      @media (max-width:700px) {
        .candidates th.candidate-action-head, .candidates tbody td.candidate-action {
          position:sticky; right:0; background:var(--surface-1);
        }
        .candidates tbody tr.selected td.candidate-action {
          background:linear-gradient(var(--brand-fill),var(--brand-fill)),var(--surface-1);
        }
      }
    `;
    document.head.append(compact);
  }

  if (typeof handoffStep==='undefined' || !window.prototypeFlow || typeof inputIssues!=='function') return;
  if (handoffStep === 3 && !inputIssues().length) {
    window.parent.postMessage({
      type: 'insightchat:inference-results',
      hash: location.hash,
      candidates: rows().map(({id, slot, tp, pp, dp, values, feasible}) => ({
        id, slot, tp, pp, dp, values, feasible,
      })),
    }, '*');
  }
  window.parent.postMessage({type:'insightchat:inference-ready'}, hostOrigin);

  const applyPlan = document.getElementById('download-plan');
  if (applyPlan) applyPlan.textContent = '应用实验计划';

  document.addEventListener('click', event => {
    const button = event.target.closest('[data-apply-plan], #download-plan, #export-selected-plan, [data-export-plan]');
    if (!button || button.disabled) return;
    if (button === applyPlan) {
      event.preventDefault();
      event.stopPropagation();
    }
    if (!canExportPlans()) return;
    const candidateId = button.dataset.applyPlan || button.dataset.exportPlan;
    const candidate = candidateId
      ? rows().find(row => row.id === candidateId)
      : state.step === 5 ? window.prototypeFlow.verificationCandidate() : chosen();
    if (!candidate) return;

    const apply = button === applyPlan || button.hasAttribute('data-apply-plan');
    window.parent.postMessage({type: 'insightchat:inference-plan', plan: plan(candidate), apply}, hostOrigin);
  }, true);
})();
