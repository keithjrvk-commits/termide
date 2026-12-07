/* App boot: state, tab switching, PWA install. */
window.TermIDE = window.TermIDE || {};
(function () {
  const T = window.TermIDE;
  T.state = { info: null };

  let installEvent = null;

  async function boot() {
    try {
      T.state.info = await T.api.get('/info');
    } catch (err) {
      T.state.info = {};
      T.toast(`Cannot reach server: ${err.message}`, 'error', 5000);
    }

    renderWorkspace();

    T.editor.init();
    T.files.init();
    T.terminal.init();
    T.git.init();
    T.chat.init();
    T.settings.init();
    T.chat.loadAgents(T.state.info.agents || []);

    bindTabs();
    showTab(localStorage.getItem('termide.tab') || 'files');

    // Prime the Git badge / initial state even when the panel is hidden.
    T.git.refresh();

    registerServiceWorker();
    setupInstall();
  }

  function renderWorkspace() {
    const root = (T.state.info && T.state.info.root) || '';
    const el = document.getElementById('workspace-path');
    el.textContent = root || '\u2026';
    el.title = root;
  }

  function bindTabs() {
    for (const btn of document.querySelectorAll('#tabbar .tab')) {
      btn.addEventListener('click', () => showTab(btn.dataset.tab));
    }
  }

  function showTab(name) {
    localStorage.setItem('termide.tab', name);
    for (const btn of document.querySelectorAll('#tabbar .tab')) {
      btn.classList.toggle('active', btn.dataset.tab === name);
    }
    for (const panel of document.querySelectorAll('.panel')) {
      panel.hidden = panel.dataset.panel !== name;
    }
    if (name === 'files') T.files.onShow();
    if (name === 'git') T.git.onShow();
    if (name === 'terminal') T.terminal.onShow();
    if (name === 'editor') T.editor.focus();
  }
  T.showTab = showTab;

  document.addEventListener('termide:file-saved', () => {
    if (T.git) T.git.refresh();
  });

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* offline mode is a bonus, not a requirement */
    });
  }

  function setupInstall() {
    const btn = document.getElementById('btn-install');
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      installEvent = event;
      btn.hidden = false;
    });
    btn.addEventListener('click', async () => {
      if (!installEvent) return;
      installEvent.prompt();
      await installEvent.userChoice;
      installEvent = null;
      btn.hidden = true;
    });
    window.addEventListener('appinstalled', () => {
      btn.hidden = true;
      T.toast('TermIDE installed', 'success');
    });
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
