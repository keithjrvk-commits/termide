/* Command palette: quick tab switching, actions and file jump (Ctrl/Cmd+K). */
window.TermIDE = window.TermIDE || {};
(function () {
  const T = window.TermIDE;
  let handle = null;

  function commands() {
    return [
      { label: 'Go to Files', hint: 'tab', run: () => T.showTab('files') },
      { label: 'Go to Editor', hint: 'tab', run: () => T.showTab('editor') },
      { label: 'Go to Terminal', hint: 'tab', run: () => T.showTab('terminal') },
      { label: 'New terminal', hint: 'shell', run: () => { T.showTab('terminal'); T.terminal.newSession({ kind: 'shell' }); } },
      { label: 'Go to Git', hint: 'tab', run: () => T.showTab('git') },
      { label: 'Go to AI chat', hint: 'tab', run: () => T.showTab('ai') },
      { label: 'Save current file', hint: 'Ctrl-S', run: () => T.editor.save() },
      { label: 'Refresh Git status', hint: 'git', run: () => T.git.refresh() },
      { label: 'Settings', hint: '', run: () => T.settings.open() },
      { label: 'Set up AI models & providers', hint: '', run: () => T.setup.openSetup() },
      { label: 'Reload app', hint: '', run: () => location.reload() },
    ];
  }

  function init() {
    document.getElementById('btn-palette').addEventListener('click', open);
    document.addEventListener('keydown', (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      // Ctrl-K is "kill line" inside a terminal; leave it alone there.
      if (event.target.closest && event.target.closest('.terminal-host')) return;
      event.preventDefault();
      open();
    });
  }

  function open() {
    if (handle) return;
    const input = T.el('input', {
      class: 'palette-input',
      placeholder: 'Search files or run a command\u2026',
      autocomplete: 'off',
      spellcheck: 'false',
    });
    const list = T.el('div', { class: 'palette-list' });
    let items = [];
    let active = 0;
    let query = '';
    let fileResults = [];
    let timer = null;

    function render() {
      list.textContent = '';
      if (!items.length) {
        list.append(T.el('div', { class: 'palette-empty' }, 'No matches'));
        return;
      }
      items.forEach((item, index) => {
        list.append(
          T.el(
            'button',
            { class: `palette-item ${index === active ? 'active' : ''}`, type: 'button', onclick: () => choose(index) },
            T.el('span', { class: 'palette-label' }, item.label),
            item.hint ? T.el('span', { class: 'palette-hint' }, item.hint) : null
          )
        );
      });
      list.querySelector('.palette-item.active')?.scrollIntoView?.({ block: 'nearest' });
    }

    function setItems(next) {
      items = next;
      active = Math.min(active, Math.max(0, items.length - 1));
      render();
    }

    function filter() {
      const q = query.toLowerCase();
      const cmds = commands().filter((c) => c.label.toLowerCase().includes(q));
      const fileItems = q
        ? fileResults.map((file) => ({
            label: file,
            hint: 'file',
            run: () => {
              T.editor.open(file);
              T.showTab('editor');
            },
          }))
        : [];
      setItems([...cmds, ...fileItems]);
    }

    function choose(index) {
      const item = items[index];
      if (!item) return;
      close();
      item.run();
    }

    function close() {
      if (!handle) return;
      handle.close(); // onClose below resets the state
    }

    input.addEventListener('input', () => {
      query = input.value.trim();
      filter();
      clearTimeout(timer);
      if (query.length < 2) return;
      timer = setTimeout(async () => {
        try {
          const data = await T.api.get(`/files/search?q=${encodeURIComponent(query)}`);
          fileResults = (data.files || []).slice(0, 8);
        } catch {
          fileResults = [];
        }
        if (input.value.trim() === query) filter();
      }, 260);
    });

    input.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        active = Math.min(active + 1, items.length - 1);
        render();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        active = Math.max(active - 1, 0);
        render();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        choose(active);
      } else if (event.key === 'Escape') {
        close();
      }
    });

    handle = T.modal({
      title: null,
      body: T.el('div', { class: 'palette' }, input, list),
      onClose: () => {
        handle = null;
        clearTimeout(timer);
      },
    });
    filter();
    setTimeout(() => input.focus(), 30);
  }

  T.palette = { init, open };
})();
