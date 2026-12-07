/* App boot: state, tab switching, PWA install. */
window.TermIDE = window.TermIDE || {};
(function () {
  const T = window.TermIDE;
  T.state = { info: null };

  let installEvent = null;
  let currentTab = 'files';
  const wideQuery = window.matchMedia('(min-width: 1000px)');
  const isWide = () => wideQuery.matches;

  async function boot() {
    try {
      await T.api.authReady;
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
    T.setup.init();
    T.palette.init();
    applyTheme(localStorage.getItem('termide.theme') || 'dark');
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
    wideQuery.addEventListener('change', () => {
      if (isWide() && currentTab === 'files') currentTab = 'editor';
      renderLayout();
      T.terminal.fitActive();
    });
  }

  function showTab(name) {
    if (name === 'files' && isWide()) name = 'editor';
    currentTab = name;
    localStorage.setItem('termide.tab', name);
    renderLayout();
    if (name === 'files') T.files.onShow();
    if (name === 'git') T.git.onShow();
    if (name === 'terminal') T.terminal.onShow();
    if (name === 'editor') T.editor.focus();
  }
  T.showTab = showTab;

  function applyTheme(theme) {
    document.body.classList.toggle('theme-light', theme === 'light');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f4f6f7' : '#0a0d10');
    localStorage.setItem('termide.theme', theme);
  }
  T.applyTheme = applyTheme;

  function renderLayout() {
    const wide = isWide();
    document.body.classList.toggle('wide', wide);
    for (const btn of document.querySelectorAll('#tabbar .tab')) {
      btn.classList.toggle('active', btn.dataset.tab === currentTab);
    }
    for (const panel of document.querySelectorAll('.panel')) {
      const name = panel.dataset.panel;
      // On wide screens the file browser is a permanent sidebar.
      panel.hidden = name === 'files' ? !wide && currentTab !== 'files' : name !== currentTab;
    }
  }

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
