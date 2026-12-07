#!/usr/bin/env node
/**
 * End-to-end smoke test: loads the real app in jsdom from a running
 * TermIDE server, exercises the main panels and reports page errors.
 *
 *   node server.js &   # or npm start
 *   npm run smoke
 */
const { JSDOM, VirtualConsole } = require('jsdom');

const BASE = process.env.TERMIDE_URL || 'http://127.0.0.1:4269';
const pageErrors = [];
const cssWarnings = [];
const results = [];

function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? '\u2713' : '\u2717'} ${name}${detail ? ` - ${detail}` : ''}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class FakeWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  constructor(url) {
    this.url = url;
    this.readyState = FakeWebSocket.CONNECTING;
    this.listeners = {};
    setTimeout(() => {
      this.readyState = FakeWebSocket.OPEN;
      this.emit('open', {});
      this.emit('message', {
        data: JSON.stringify({ type: 'ready', id: 'fake', title: 'Fake shell', preset: 'shell' }),
      });
    }, 10);
  }

  addEventListener(type, fn) {
    (this.listeners[type] = this.listeners[type] || []).push(fn);
  }

  emit(type, event) {
    for (const fn of this.listeners[type] || []) fn(event);
  }

  send() {}
  close() {
    this.readyState = FakeWebSocket.CLOSED;
  }
}

async function main() {
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('error', (...args) => pageErrors.push(args.map(String).join(' ')));
  virtualConsole.on('jsdomError', (err) => {
    if (/Could not parse CSS/i.test(err.message)) cssWarnings.push(err.message);
    else if (/Not implemented/i.test(err.message)) cssWarnings.push(err.message);
    else pageErrors.push(err.message);
  });
  virtualConsole.on('log', (...args) => console.log('[page]', ...args));

  const dom = await JSDOM.fromURL(`${BASE}/`, {
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      window.localStorage.setItem(
        'termide.chat.v1',
        JSON.stringify([
          { role: 'user', text: 'persisted question', time: Date.now(), status: 'done' },
          { role: 'agent', label: 'opencode', text: '**persisted** answer', time: Date.now(), status: 'done' },
        ])
      );
      // Override window.fetch so T.api.get reaches the running server.
      // `fetch` here resolves to Node's global fetch (no recursion).
      window.fetch = (url, options) => fetch(new URL(url, BASE), options);

      // Minimal media-query engine so responsive behavior can be tested.
      let viewportWidth = 400;
      const mediaLists = [];
      const matchesQuery = (query) => {
        const min = query.match(/min-width:\s*(\d+)px/);
        if (min) return viewportWidth >= Number(min[1]);
        return false;
      };
      const makeMediaList = (query) => {
        const listeners = [];
        const mql = {
          media: query,
          get matches() {
            return matchesQuery(query);
          },
          addEventListener(type, fn) {
            if (type === 'change') listeners.push(fn);
          },
          removeEventListener() {},
          addListener(fn) {
            listeners.push(fn);
          },
          removeListener() {},
          onchange: null,
          dispatchEvent() {
            return false;
          },
          emit() {
            for (const fn of listeners) fn({ matches: mql.matches, media: query });
          },
        };
        mediaLists.push(mql);
        return mql;
      };
      window.matchMedia = makeMediaList;
      window.__setViewport = (width) => {
        viewportWidth = width;
        // Only notify layout media queries; xterm has internal ones that are
        // meaningless outside a real browser.
        for (const mql of mediaLists) if (mql.media.includes('min-width')) mql.emit();
      };

      window.WebSocket = FakeWebSocket;
    },
  });
  const { window } = dom;
  const { document } = window;
  const T = () => window.TermIDE;

  // Wait for boot(): /api/info then all module init.
  for (let i = 0; i < 100 && !(T() && T().state && T().state.info); i++) await sleep(100);

  check('app booted', Boolean(T() && T().state && T().state.info), T()?.state?.info ? '' : 'state.info missing');
  check('workspace path shown', document.getElementById('workspace-path').textContent.includes('termide'));

  await sleep(800); // initial files + git fetches

  const fileRows = document.querySelectorAll('#files-list .row');
  check('file list rendered', fileRows.length > 0, `${fileRows.length} entries`);
  check('upload button present', Boolean(document.getElementById('files-upload')));

  // Image preview.
  try {
    T().files.preview('public/icons/icon-192.png');
    await sleep(100);
    check('image preview modal', Boolean(document.querySelector('.modal-backdrop img')));
    document.querySelector('.modal-backdrop')?.remove();
  } catch (err) {
    check('image preview modal', false, err.message);
  }

  // Chat history restored from localStorage.
  check('chat history restored', document.querySelectorAll('#ai-messages .msg').length === 2);

  // Open README.md in the editor.
  const readmeRow = [...fileRows].find((row) => row.textContent.includes('README.md'));
  readmeRow?.click();
  for (let i = 0; i < 50 && !document.querySelector('#editor-tabs .file-tab'); i++) await sleep(100);
  check('editor tab opened', Boolean(document.querySelector('#editor-tabs .file-tab')));
  check('CodeMirror visible', document.querySelector('.CodeMirror')?.style.display !== 'none');

  // Save the untouched file (button) - exercises the write endpoint.
  document.getElementById('editor-save').click();
  await sleep(500);

  // Git panel.
  T().showTab('git');
  await sleep(400);
  check('git panel rendered', document.getElementById('git-body').children.length > 0);
  check('git badge visible', !document.getElementById('git-badge').hidden);

  // Terminal (xterm + fake socket).
  try {
    T().showTab('terminal');
    T().terminal.newSession({ kind: 'shell' });
    await sleep(300);
    check('terminal session tab', Boolean(document.querySelector('.terminal-tab')));
  } catch (err) {
    check('terminal session tab', false, err.message);
  }

  // Settings sheet.
  document.getElementById('btn-settings').click();
  await sleep(100);
  check('settings sheet opens', Boolean(document.querySelector('.modal-backdrop .sheet')));
  check('agent command fields', document.querySelectorAll('.modal-backdrop input').length >= 4);
  check('appearance font fields', document.querySelectorAll('.modal-backdrop input[type="number"]').length === 2);
  document.querySelector('.modal-backdrop')?.remove();

  // Tab navigation.
  for (const name of ['files', 'editor', 'terminal', 'git', 'ai']) {
    T().showTab(name);
    const panel = document.querySelector(`.panel[data-panel="${name}"]`);
    if (panel.hidden) check(`tab ${name}`, false, 'panel not visible');
  }
  check('all tabs switch', true);

  // Editor search addon.
  check('editor search addon', typeof window.CodeMirror.commands.findPersistent === 'function');

  // Command palette.
  T().palette.open();
  await sleep(80);
  const paletteInput = document.querySelector('.palette-input');
  check('command palette opens', Boolean(paletteInput));
  if (paletteInput) {
    paletteInput.value = 'git';
    paletteInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    await sleep(80);
    check(
      'palette filters commands',
      [...document.querySelectorAll('.palette-item')].some((item) => /Git/i.test(item.textContent))
    );
  }
  document.querySelector('.modal-backdrop')?.remove();

  // Responsive layout: wide screens get a permanent file sidebar.
  window.__setViewport(1200);
  await sleep(100);
  check('wide layout sidebar', document.body.classList.contains('wide') && !document.getElementById('panel-files').hidden);
  window.__setViewport(400);
  await sleep(100);
  check('narrow layout restored', !document.body.classList.contains('wide'));

  await sleep(300);
  check('no page errors', pageErrors.length === 0, pageErrors.slice(0, 4).join(' | '));
  if (cssWarnings.length) console.log(`(${cssWarnings.length} CSS parse warnings ignored - jsdom limitation)`);

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  dom.window.close();
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
