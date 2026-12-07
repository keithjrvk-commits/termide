/* Terminal tabs backed by real PTY sessions over WebSocket. */
window.TermIDE = window.TermIDE || {};
(function () {
  const T = window.TermIDE;

  const sessions = new Map();
  let activeKey = null;
  let counter = 0;

  const QUICK_KEYS = {
    esc: '\x1b',
    tab: '\t',
    'ctrl-c': '\x03',
    'ctrl-d': '\x04',
    'ctrl-l': '\x0c',
    up: '\x1b[A',
    down: '\x1b[B',
    right: '\x1b[C',
    left: '\x1b[D',
    pipe: '|',
    tilde: '~',
    slash: '/',
    dash: '-',
  };

  const THEME = {
    background: '#0b0e11',
    foreground: '#d9e3e9',
    cursor: '#3ddc84',
    cursorAccent: '#0b0e11',
    selectionBackground: 'rgba(106, 166, 255, 0.3)',
    black: '#1b2329',
    red: '#ff6b6b',
    green: '#3ddc84',
    yellow: '#f0b64b',
    blue: '#6aa6ff',
    magenta: '#b58cff',
    cyan: '#62d8e0',
    white: '#d9e3e9',
    brightBlack: '#5c6f7a',
    brightRed: '#ff9b9b',
    brightGreen: '#7bf0ab',
    brightYellow: '#ffd27a',
    brightBlue: '#9cc2ff',
    brightMagenta: '#d0b3ff',
    brightCyan: '#9ceef3',
    brightWhite: '#ffffff',
  };

  function safeFit(session) {
    try {
      const dims = session.fit.proposeDimensions?.();
      if (!dims || !Number.isFinite(dims.cols) || !Number.isFinite(dims.rows)) return;
      const cols = Math.max(10, Math.min(400, Math.floor(dims.cols)));
      const rows = Math.max(4, Math.min(200, Math.floor(dims.rows)));
      if (cols !== session.term.cols || rows !== session.term.rows) session.term.resize(cols, rows);
    } catch {
      /* host hidden or not measurable */
    }
  }

  function init() {
    document.getElementById('terminal-new').addEventListener('click', openMenu);
    document.getElementById('terminal-empty-new').addEventListener('click', () => newSession({ kind: 'shell' }));
    for (const btn of document.querySelectorAll('#quick-keys button')) {
      btn.addEventListener('click', () => {
        const key = QUICK_KEYS[btn.dataset.key];
        const session = sessions.get(activeKey);
        if (!session || key === undefined) return;
        if (session.ws.readyState === WebSocket.OPEN) {
          session.ws.send(JSON.stringify({ type: 'input', data: key }));
        }
        session.term.focus();
      });
    }
    window.addEventListener('resize', () => fitActive());
    window.addEventListener('orientationchange', () => setTimeout(fitActive, 150));
  }

  async function openMenu() {
    const presets = (T.state.info && T.state.info.terminals) || [
      { id: 'shell', label: 'Shell', available: true },
      { id: 'opencode', label: 'opencode', available: false },
      { id: 'codex', label: 'Codex', available: false },
      { id: 'claude', label: 'Claude', available: false },
      { id: 'antigravity', label: 'Antigravity', available: false },
    ];
    const choice = await T.actionSheet(
      'New terminal',
      presets.map((preset) => ({
        id: preset.id,
        label: preset.available ? preset.label : `${preset.label} - not installed`,
        class: preset.available ? 'ghost' : 'ghost',
      }))
    );
    if (!choice) return;
    const preset = presets.find((p) => p.id === choice);
    if (preset && !preset.available) {
      T.toast(`${preset.label} is not installed on this device`, 'error', 3500);
      return;
    }
    newSession({ kind: choice });
  }

  function newSession({ kind = 'shell', cwd = '' } = {}) {
    const key = `term-${++counter}`;
    const host = T.el('div', { class: 'terminal-host', dataset: { key } });
    document.getElementById('terminal-hosts').append(host);
    document.getElementById('terminal-empty').hidden = true;

    const term = new window.Terminal({
      cursorBlink: true,
      fontFamily: 'ui-monospace, "SF Mono", "Cascadia Code", "Roboto Mono", Menlo, Consolas, monospace',
      fontSize: Number(localStorage.getItem('termide.termFont')) || (window.innerWidth < 420 ? 12 : 13),
      lineHeight: 1.2,
      scrollback: 8000,
      theme: THEME,
      allowTransparency: true,
    });
    const fit = new window.FitAddon.FitAddon();
    term.loadAddon(fit);
    term.open(host);
    host.addEventListener('click', () => term.focus());

    const ws = new WebSocket(
      T.api.wsUrl({ kind, cwd, cols: term.cols || 80, rows: term.rows || 24 })
    );

    const session = { key, kind, title: kind, term, fit, ws, host, dead: false };
    sessions.set(key, session);

    ws.addEventListener('open', () => {
      safeFit(session);
      term.focus();
    });
    ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (msg.type === 'output') {
        term.write(msg.data);
      } else if (msg.type === 'ready') {
        session.title = msg.title;
        renderTabs();
      } else if (msg.type === 'exit') {
        session.dead = true;
        term.write(`\r\n\x1b[90m[process exited with code ${msg.code}]\x1b[0m\r\n`);
        renderTabs();
      } else if (msg.type === 'error') {
        session.dead = true;
        term.write(`\r\n\x1b[31m${msg.message}\x1b[0m\r\n`);
        renderTabs();
      }
    });
    ws.addEventListener('close', () => {
      if (!session.dead) {
        session.dead = true;
        term.write('\r\n\x1b[90m[connection closed]\x1b[0m\r\n');
        renderTabs();
      }
    });
    ws.addEventListener('error', () => {
      session.dead = true;
      term.write('\r\n\x1b[31m[connection error]\x1b[0m\r\n');
      renderTabs();
    });

    term.onData((data) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'input', data }));
    });
    term.onResize(({ cols, rows }) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'resize', cols, rows }));
    });

    activate(key);
    return session;
  }

  function activate(key) {
    const session = sessions.get(key);
    if (!session) return;
    activeKey = key;
    for (const [id, s] of sessions) s.host.classList.toggle('active', id === key);
    renderTabs();
    requestAnimationFrame(() => {
      safeFit(session);
      session.term.focus();
    });
  }

  function closeSession(key) {
    const session = sessions.get(key);
    if (!session) return;
    try {
      if (session.ws.readyState === WebSocket.OPEN) session.ws.send(JSON.stringify({ type: 'kill' }));
      session.ws.close();
    } catch {
      /* ignore */
    }
    session.term.dispose();
    session.host.remove();
    sessions.delete(key);
    if (activeKey === key) {
      activeKey = sessions.size ? [...sessions.keys()][sessions.size - 1] : null;
      if (activeKey) activate(activeKey);
    }
    if (!sessions.size) document.getElementById('terminal-empty').hidden = false;
    renderTabs();
  }

  function renderTabs() {
    const tabs = document.getElementById('terminal-tabs');
    tabs.textContent = '';
    for (const session of sessions.values()) {
      const tab = T.el(
        'button',
        { class: `file-tab terminal-tab ${session.key === activeKey ? 'active' : ''} ${session.dead ? 'dead' : ''}`, type: 'button' },
        T.el('span', { class: 'status-dot' }),
        T.el('span', { class: 'name' }, session.title),
        T.el('span', {
          class: 'close',
          role: 'button',
          ariaLabel: 'Close',
          onclick: (event) => {
            event.stopPropagation();
            closeSession(session.key);
          },
        }, '\u00D7')
      );
      tab.addEventListener('click', () => activate(session.key));
      tabs.append(tab);
    }
  }

  function fitActive() {
    const session = sessions.get(activeKey);
    if (!session) return;
    safeFit(session);
  }

  function onShow() {
    requestAnimationFrame(fitActive);
  }

  function setFontSize(size) {
    const px = Math.max(9, Math.min(20, Number(size) || 13));
    localStorage.setItem('termide.termFont', String(px));
    for (const session of sessions.values()) {
      session.term.options.fontSize = px;
      safeFit(session);
    }
    return px;
  }

  T.terminal = { init, newSession, fitActive, onShow, setFontSize, sessions };
})();
