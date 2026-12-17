/* Sends the existing workbench action to the embedding demo. */
(() => {
  if (parent === window || !document.referrer) return;
  const origin = new URL(document.referrer).origin;
  document.addEventListener('click', event => {
    if (event.target.closest('#mcpWorkbenchOverview .mcp-overview__primary')) {
      parent.postMessage({ type: 'insightchat:mindspeed-apply' }, origin);
    }
  });
})();
