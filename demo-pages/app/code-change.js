/* Shared chat evidence cards and the existing code-review fixture. */
(() => {
  const pythonIcon = new URL('../src/pic/icon/python.png', document.currentScript.src).href;
  const escHtml = value => String(value).replace(/[&<>]/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;'}[char]));

  const ANSWER_VIZ_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M4 19V9M10 19V5M16 19v-7M3 21h18"></path></svg>';
  const ANSWER_VIZ_ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="m9 6 6 6-6 6"></path></svg>';
  function createAnswerVisualizationCard(moduleId, meta) {
    if (!meta) return null;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'wzh-chat-viz-card';
    button.dataset.vizModule = moduleId;
    button.dataset.vizTitle = meta.title;
    button.setAttribute('aria-label', '打开' + meta.title);
    button.innerHTML =
      '<span class="wzh-chat-viz-card-icon">' + ANSWER_VIZ_ICON + '</span>' +
      '<span class="wzh-chat-viz-card-copy">' +
        '<span class="wzh-chat-viz-card-title">' + meta.title + '</span>' +
        '<span class="wzh-chat-viz-card-desc">' + meta.desc + '</span>' +
      '</span>' +
      '<span class="wzh-chat-viz-card-arrow">' + ANSWER_VIZ_ARROW + '</span>';
    return button;
  }

  function createCodeChangeAnswerCard() {
    const card = createAnswerVisualizationCard('code', { title: '代码变更', desc: '' });
    card.classList.add('wzh-chat-viz-card--code');
    card.querySelector('.wzh-chat-viz-card-desc').innerHTML =
      '2 个文件 · <b>+7</b> <em>−3</em>';
    card.insertAdjacentHTML('beforeend',
      '<span class="wzh-code-card-files">' +
        '<span class="wzh-code-card-file"><span>model/config.py</span><b>+3</b><em>−1</em></span>' +
        '<span class="wzh-code-card-file"><span>model/pipeline.py</span><b>+4</b><em>−2</em></span>' +
      '</span>');
    return card;
  }

  const CODE_CHANGE_FILES = {
    'model/config.py': {
      added: 3, removed: 1,
      lines: [
        ['context', 16, '    pipeline_stages: int = 4'],
        ['context', 17, '    num_layers: int = 32'],
        ['removed', 18, '    stage_layer_counts = (8, 8, 8, 8)'],
        ['added', 18, '    stage_layer_counts = (8, 8, 9, 7)'],
        ['added', 19, '    if sum(stage_layer_counts) != num_layers:'],
        ['added', 20, '        raise ValueError("stage layers must match num_layers")'],
        ['context', 21, '    hidden_size: int = 4096'],
      ],
    },
    'model/pipeline.py': {
      added: 4, removed: 2,
      lines: [
        ['context', 38, 'def build_stage_layers(config, stage_id):'],
        ['context', 39, '    """Return the decoder layers assigned to this PP stage."""'],
        ['removed', 40, '    start = stage_id * layers_per_stage'],
        ['added', 40, '    start = sum(config.stage_layer_counts[:stage_id])'],
        ['removed', 41, '    end = start + layers_per_stage'],
        ['added', 41, '    end = start + config.stage_layer_counts[stage_id]'],
        ['added', 42, '    if stage_id == config.pipeline_stages - 1:'],
        ['added', 43, '        assert end == config.num_layers'],
        ['context', 44, '    return [DecoderLayer(config, i) for i in range(start, end)]'],
      ],
    },
  };
  const CODE_PROJECT_TREE = {
    name: 'openpangu-flash', children: [
      { name: 'configs', children: [
        { name: 'pretrain_8npu.yaml' }, { name: 'parallel.yaml' },
      ] },
      { name: 'data', children: [
        { name: '__init__.py' }, { name: 'dataset.py' }, { name: 'tokenizer.py' },
      ] },
      { name: 'model', children: [
        { name: '__init__.py' }, { name: 'attention.py' }, { name: 'config.py', modified: true },
        { name: 'decoder.py' }, { name: 'embedding.py' }, { name: 'moe.py' },
        { name: 'pipeline.py', modified: true }, { name: 'rotary.py' },
      ] },
      { name: 'scripts', children: [
        { name: 'profile.sh' }, { name: 'train.sh' },
      ] },
      { name: 'tests', children: [
        { name: 'test_model.py' }, { name: 'test_pipeline.py' },
      ] },
      { name: '.gitignore' }, { name: 'README.md' }, { name: 'requirements.txt' }, { name: 'train.py' },
    ],
  };

  function createCodeChangeView() {
    const view = document.createElement('div');
    view.className = 'wzh-code-review';
    view.innerHTML =
      '<section class="pto-ide-frame__pane wzh-code-diff-pane" aria-label="代码变更详情">' +
        '<header class="wzh-code-pane-head"><span class="wzh-code-pane-title">变更</span>' +
          '<span class="wzh-code-pane-summary">已编辑 2 个文件 <b>+7</b> <em>−3</em></span></header>' +
        '<div class="pto-ide-frame__pane-body wzh-code-file-list">' +
          '<div class="wzh-code-file-strip" aria-label="已更改的文件"></div>' +
          '<p class="wzh-code-no-change" hidden></p>' +
        '</div>' +
      '</section>' +
      '<section class="pto-ide-frame__pane wzh-code-tree-pane" aria-label="完整代码工程树">' +
        '<header class="wzh-code-pane-head"><span class="wzh-code-pane-title">资源管理器</span></header>' +
        '<label class="wzh-code-search"><span aria-hidden="true">⌕</span>' +
          '<input type="search" placeholder="筛选文件…" aria-label="筛选工程文件"></label>' +
        '<div class="wzh-code-tree-label">OPENPANGU-FLASH <span>2 个已修改</span></div>' +
        '<div class="pto-ide-frame__pane-body wzh-code-tree" role="tree"></div>' +
      '</section>';

    const tree = view.querySelector('.wzh-code-tree');
    const renderNodes = (nodes, parent, prefix = '') => {
      nodes.forEach((node) => {
        const path = prefix ? prefix + '/' + node.name : node.name;
        if (node.children) {
          const folder = document.createElement('div');
          folder.className = 'wzh-code-folder';
          folder.dataset.path = path;
          folder.innerHTML = '<button class="wzh-code-tree-row wzh-code-folder-toggle" type="button" aria-expanded="true">' +
            '<span class="wzh-code-chevron" aria-hidden="true">' + ANSWER_VIZ_ARROW + '</span>' +
            '<span class="wzh-code-tree-name"></span></button><div class="wzh-code-folder-children" role="group"></div>';
          folder.querySelector('.wzh-code-tree-name').textContent = node.name;
          folder.querySelector('.wzh-code-folder-toggle').addEventListener('click', (event) => {
            const button = event.currentTarget;
            button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true'));
          });
          renderNodes(node.children, folder.querySelector('.wzh-code-folder-children'), path);
          if (folder.querySelector('[data-modified="true"]')) folder.classList.add('has-changes');
          parent.appendChild(folder);
        } else {
          const file = document.createElement('button');
          file.type = 'button';
          file.className = 'wzh-code-tree-row wzh-code-tree-file' + (node.modified ? ' is-modified' : '');
          file.dataset.path = path;
          file.dataset.modified = String(Boolean(node.modified));
          file.setAttribute('role', 'treeitem');
          file.innerHTML = '<span class="wzh-code-tree-name"></span>' +
            (node.modified ? '<span class="wzh-code-status" aria-label="已修改">M</span>' : '');
          file.querySelector('.wzh-code-tree-name').textContent = node.name;
          parent.appendChild(file);
        }
      });
    };
    renderNodes(CODE_PROJECT_TREE.children, tree);

    const strip = view.querySelector('.wzh-code-file-strip');
    Object.entries(CODE_CHANGE_FILES).forEach(([path, file]) => {
      const entry = document.createElement('div');
      entry.className = 'wzh-code-file-entry';
      entry.dataset.path = path;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'wzh-code-changed-file';
      button.dataset.path = path;
      button.innerHTML = '<img class="wzh-code-file-icon" src="' + pythonIcon + '" alt="">' +
        '<span class="wzh-code-changed-name"></span><span class="wzh-code-line-stats"><b>+' + file.added + '</b> <em>−' + file.removed + '</em></span>' +
        '<span class="wzh-code-expand-icon" aria-hidden="true">' + ANSWER_VIZ_ARROW + '</span>';
      button.querySelector('.wzh-code-changed-name').textContent = path;
      const diff = document.createElement('div');
      diff.className = 'wzh-code-diff-body';
      diff.innerHTML = '<div class="wzh-code-hunk">@@ ' +
        (path.endsWith('config.py') ? '-16,4 +16,6' : '-38,4 +38,6') + ' @@</div>' +
        file.lines.map(([kind, line, source]) =>
          '<div class="wzh-code-line is-' + kind + '"><span class="wzh-code-line-num">' + line + '</span>' +
          '<span class="wzh-code-line-mark">' + (kind === 'added' ? '+' : kind === 'removed' ? '−' : ' ') + '</span>' +
          '<code>' + escHtml(source) + '</code></div>').join('');
      entry.append(button, diff);
      strip.appendChild(entry);
    });

    const expandedPaths = new Set(Object.keys(CODE_CHANGE_FILES));
    let selectedPath = null;
    const note = view.querySelector('.wzh-code-no-change');
    const selectFile = (path, toggle = false) => {
      const hasChanges = Object.hasOwn(CODE_CHANGE_FILES, path);
      if (toggle && expandedPaths.has(path)) {
        expandedPaths.delete(path);
        if (selectedPath === path) selectedPath = null;
      } else {
        selectedPath = path;
        if (hasChanges) expandedPaths.add(path);
        else expandedPaths.clear();
      }
      strip.querySelectorAll('.wzh-code-file-entry').forEach((entry) => {
        const expanded = expandedPaths.has(entry.dataset.path);
        entry.classList.toggle('is-selected', entry.dataset.path === selectedPath);
        entry.querySelector('.wzh-code-changed-file').setAttribute('aria-expanded', String(expanded));
        entry.querySelector('.wzh-code-diff-body').hidden = !expanded;
      });
      tree.querySelectorAll('.wzh-code-tree-file').forEach((node) => {
        node.classList.toggle('is-selected', node.dataset.path === selectedPath);
      });
      note.hidden = hasChanges;
      if (!hasChanges) note.textContent = path + ' 没有本轮代码变更。';
    };
    view.addEventListener('click', (event) => {
      const file = event.target.closest('.wzh-code-tree-file, .wzh-code-changed-file');
      if (file) selectFile(file.dataset.path, file.classList.contains('wzh-code-changed-file'));
    });
    view.querySelector('.wzh-code-search input').addEventListener('input', (event) => {
      const query = event.target.value.trim().toLowerCase();
      tree.querySelectorAll('.wzh-code-tree-file').forEach((file) => {
        file.hidden = Boolean(query && !file.dataset.path.toLowerCase().includes(query));
      });
      Array.from(tree.querySelectorAll('.wzh-code-folder')).reverse().forEach((folder) => {
        folder.hidden = Boolean(query && !folder.querySelector('.wzh-code-tree-file:not([hidden])'));
        if (query && !folder.hidden) folder.querySelector('.wzh-code-folder-toggle').setAttribute('aria-expanded', 'true');
      });
    });
    selectFile('model/pipeline.py');
    return view;
  }

  window.MSI_CODE_CHANGE = { createAnswerVisualizationCard, createCodeChangeAnswerCard, createCodeChangeView };
})();
