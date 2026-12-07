/* Code editor: CodeMirror 5 with multiple documents and tabs. */
window.TermIDE = window.TermIDE || {};
(function () {
  const T = window.TermIDE;

  const MODES = [
    [/(\.js|\.mjs|\.cjs|\.jsx|\.ts|\.tsx)$/i, { name: 'javascript' }],
    [/\.json$/i, { name: 'javascript', json: true }],
    [/\.py$/i, 'python'],
    [/(\.sh|\.bash|\.zsh|\.fish)$/i, 'shell'],
    [/\.md$/i, 'markdown'],
    [/\.css$/i, 'css'],
    [/\.(html|htm)$/i, 'htmlmixed'],
    [/\.(xml|svg)$/i, 'xml'],
    [/\.(yml|yaml)$/i, 'yaml'],
    [/\.go$/i, 'go'],
    [/\.rs$/i, 'rust'],
    [/\.(diff|patch)$/i, 'diff'],
    [/\.sql$/i, 'sql'],
    [/\.toml$/i, 'toml'],
    [/(^|\/)Dockerfile$/i, 'dockerfile'],
  ];

  function modeFor(path) {
    for (const [pattern, mode] of MODES) if (pattern.test(path)) return mode;
    return null;
  }

  const docs = new Map(); // path -> { path, name, cmDoc, mode }
  let activePath = null;
  let cm = null;

  function init() {
    const textarea = document.getElementById('editor-textarea');
    cm = window.CodeMirror.fromTextArea(textarea, {
      lineNumbers: true,
      lineWrapping: true,
      indentUnit: 2,
      tabSize: 2,
      viewportMargin: 30,
      matchBrackets: true,
      autoCloseBrackets: true,
      styleActiveLine: true,
      extraKeys: {
        'Ctrl-S': () => save(),
        'Cmd-S': () => save(),
        'Ctrl-/': 'toggleComment',
        'Cmd-/': 'toggleComment',
        'Ctrl-F': 'findPersistent',
        'Cmd-F': 'findPersistent',
        'Ctrl-G': 'findNext',
        'Shift-Ctrl-G': 'findPrev',
        'Shift-Ctrl-F': 'replace',
        'Shift-Ctrl-R': 'replaceAll',
      },
    });
    cm.setSize('100%', '100%');
    cm.getWrapperElement().style.display = 'none';
    cm.on('change', () => {
      const doc = docs.get(activePath);
      if (doc) updateTab(doc);
      toggleDirtyBadge();
    });
    cm.on('cursorActivity', () => {
      const pos = cm.getCursor();
      document.getElementById('editor-cursor').textContent = `${pos.line + 1}:${pos.ch + 1}`;
    });
    document.getElementById('editor-save').addEventListener('click', save);
    document.getElementById('editor-close').addEventListener('click', () => closePath(activePath));
    applyFontSize(localStorage.getItem('termide.editorFont') || 13);
    renderTabs();
  }

  function applyFontSize(size) {
    const px = Math.max(10, Math.min(24, Number(size) || 13));
    if (cm) {
      cm.getWrapperElement().style.fontSize = `${px}px`;
      cm.refresh();
    }
    localStorage.setItem('termide.editorFont', String(px));
    return px;
  }

  async function open(path, options = {}) {
    if (T.files && T.files.isImage(path)) {
      T.files.preview(path);
      return;
    }
    if (!docs.has(path)) {
      const file = await T.api.get(`/files/read?path=${encodeURIComponent(path)}`);
      const cmDoc = window.CodeMirror.Doc(file.content, modeFor(path) || 'text/plain');
      cmDoc.markClean();
      docs.set(path, { path, name: path.split('/').pop(), cmDoc, mode: modeFor(path) });
    }
    activate(path);
    if (options.line) {
      const line = Math.max(0, Number(options.line) - 1);
      cm.setCursor({ line, ch: 0 });
      cm.scrollIntoView({ line, ch: 0 }, 120);
    }
    if (options.focus !== false) focus();
  }

  function activate(path) {
    const doc = docs.get(path);
    if (!doc) return;
    activePath = path;
    cm.swapDoc(doc.cmDoc);
    cm.getWrapperElement().style.display = '';
    document.getElementById('editor-empty').hidden = true;
    document.getElementById('editor-path').textContent = path;
    const pos = cm.getCursor();
    document.getElementById('editor-cursor').textContent = `${pos.line + 1}:${pos.ch + 1}`;
    renderTabs();
    toggleDirtyBadge();
  }

  function focus() {
    if (activePath) setTimeout(() => cm.focus(), 30);
  }

  async function save() {
    if (!activePath) return;
    const doc = docs.get(activePath);
    if (!doc) return;
    const content = doc.cmDoc.getValue();
    try {
      await T.api.post('/files/write', { path: doc.path, content });
      doc.cmDoc.markClean();
      updateTab(doc);
      toggleDirtyBadge();
      T.toast(`Saved ${doc.name}`, 'success', 1600);
      document.dispatchEvent(new CustomEvent('termide:file-saved', { detail: { path: doc.path } }));
    } catch (err) {
      T.toast(`Save failed: ${err.message}`, 'error', 4000);
    }
  }

  async function closePath(path) {
    const doc = docs.get(path);
    if (!doc) return;
    if (!doc.cmDoc.isClean()) {
      const choice = await askUnsaved(doc.name);
      if (choice === 'cancel') return;
      if (choice === 'save') await save();
    }
    const wasActive = activePath === path;
    docs.delete(path);
    if (wasActive) {
      activePath = docs.size ? [...docs.keys()][docs.size - 1] : null;
      if (activePath) {
        activate(activePath);
      } else {
        cm.getWrapperElement().style.display = 'none';
        document.getElementById('editor-empty').hidden = false;
        document.getElementById('editor-path').textContent = 'No file open';
        document.getElementById('editor-cursor').textContent = '';
      }
    }
    renderTabs();
    toggleDirtyBadge();
  }

  function askUnsaved(name) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      T.modal({
        title: `Unsaved changes in ${name}`,
        body: T.el('p', { class: 'hint' }, 'Save before closing?'),
        actions: [
          { label: 'Cancel', onClick: () => done('cancel') },
          { label: 'Discard', class: 'danger', onClick: () => done('discard') },
          { label: 'Save', class: 'primary', onClick: () => done('save') },
        ],
      });
    });
  }

  function renderTabs() {
    const strip = document.getElementById('editor-tabs');
    strip.textContent = '';
    for (const doc of docs.values()) {
      const dirty = !doc.cmDoc.isClean();
      const tab = T.el(
        'button',
        { class: `file-tab ${doc.path === activePath ? 'active' : ''}`, type: 'button', title: doc.path },
        T.el('span', { class: 'name' }, doc.name),
        dirty ? T.el('span', { class: 'dirty' }, '\u25CF') : null,
        T.el('span', {
          class: 'close',
          role: 'button',
          ariaLabel: 'Close',
          onclick: (event) => {
            event.stopPropagation();
            closePath(doc.path);
          },
        }, '\u00D7')
      );
      tab.addEventListener('click', () => activate(doc.path));
      strip.append(tab);
    }
  }

  function updateTab(doc) {
    renderTabs();
  }

  function toggleDirtyBadge() {
    const anyDirty = [...docs.values()].some((doc) => !doc.cmDoc.isClean());
    document.getElementById('editor-badge').hidden = !anyDirty;
  }

  T.editor = { init, open, save, closeActive: () => closePath(activePath), focus, setFontSize: applyFontSize, docs };
})();
