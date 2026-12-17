(function () {
  'use strict';

  window.mountAgentRemoval = function (dialog, onRemove, isCurrentChatAgent = () => false) {
    const grid = dialog.querySelector('.wzh-settings-agent-grid');
    const layout = dialog.querySelector('.wzh-settings-layout');
    const warning = document.createElement('div');
    warning.className = 'wzh-settings-warning agent-remove-warning';
    warning.hidden = true;
    warning.tabIndex = -1;
    warning.setAttribute('role', 'alertdialog');
    warning.setAttribute('aria-modal', 'true');
    warning.setAttribute('aria-labelledby', dialog.id + '-remove-title');
    warning.setAttribute('aria-describedby', dialog.id + '-remove-description');
    warning.innerHTML = `<div class="wzh-settings-warning-card">
      <h3>移除 Agent</h3><p></p>
      <div class="wzh-settings-warning-actions">
        <button type="button" class="wzh-settings-warning-save">确定</button>
        <button type="button" class="wzh-settings-warning-discard btn">取消</button>
      </div></div>`;
    dialog.append(warning);
    const title = warning.querySelector('h3');
    title.id = dialog.id + '-remove-title';
    const description = warning.querySelector('p');
    description.id = dialog.id + '-remove-description';
    const [confirm, cancel] = warning.querySelectorAll('button');
    const close = dialog.querySelector('.wzh-settings-close').cloneNode(true);
    close.removeAttribute('id');
    close.classList.add('agent-remove-close');
    close.title = '关闭移除确认';
    close.setAttribute('aria-label', close.title);
    warning.querySelector('.wzh-settings-warning-card').append(close);
    const controls = [confirm, cancel, close];
    let pending = null;

    function dismiss() {
      layout.inert = false;
      warning.hidden = true;
      pending = null;
    }
    new MutationObserver(() => {
      if (pending && !dialog.open) dismiss();
    }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
    cancel.onclick = () => {
      const { button } = pending;
      dismiss();
      button.focus();
    };
    close.onclick = () => cancel.click();
    confirm.onclick = () => {
      const { card, wrapper } = pending;
      dismiss();
      wrapper.remove();
      onRemove(card);
      grid.querySelector('[aria-pressed="true"]')?.focus();
    };
    window.addEventListener('keydown', event => {
      if (!pending || !dialog.open || !dialog.contains(event.target)) return;
      if (event.key === 'Escape' || event.key === 'Tab') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.key === 'Escape') cancel.click();
        else {
          const index = controls.indexOf(document.activeElement);
          const next = event.shiftKey ? (index < 0 ? controls.length - 1 : index - 1) : index + 1;
          controls[(next + controls.length) % controls.length].focus();
        }
      }
    }, true);

    grid.querySelectorAll('[data-settings-agent]').forEach(card => {
      if (card.matches('.wzh-settings-agent-card--add') || card.querySelector('.wzh-official-mark')) return;
      const name = card.querySelector('span').firstChild.textContent.trim();
      const wrapper = document.createElement('div');
      wrapper.className = 'agent-removable-card';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'agent-card-remove';
      button.title = '移除 ' + name;
      button.setAttribute('aria-label', button.title);
      button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1"><circle cx="10" cy="10" r="7.5" vector-effect="non-scaling-stroke"/><path d="M6 10h8" vector-effect="non-scaling-stroke"/></svg>';
      card.replaceWith(wrapper);
      wrapper.append(card, button);
      button.onclick = () => {
        pending = { card, wrapper, button };
        description.textContent = isCurrentChatAgent(card.dataset.settingsAgent)
          ? '你正在使用“' + name + '”。移除其配置后，将自动切换到 MS Insight Native。本地已安装的 Agent 不受影响。是否继续？'
          : '将移除当前配置页中“' + name + '”的配置数据，本地已安装的 Agent 不受到影响。是否继续？';
        warning.hidden = false;
        layout.inert = true;
        warning.focus({ preventScroll: true });
      };
    });
  };
})();
