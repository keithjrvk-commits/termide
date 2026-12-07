/* Shared helpers: API client, DOM, toasts, modals. */
window.TermIDE = window.TermIDE || {};
(function () {
  const T = window.TermIDE;
  const TOKEN_KEY = 'termide.token';

  // Pick up ?token= once, then keep it in localStorage.
  const params = new URLSearchParams(location.search);
  if (params.get('token')) {
    localStorage.setItem(TOKEN_KEY, params.get('token'));
    params.delete('token');
    const qs = params.toString();
    history.replaceState({}, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
  }

  const getToken = () => localStorage.getItem(TOKEN_KEY) || '';
  const setToken = (t) => {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
    // Keep a cookie in sync so <img> previews and download links authenticate.
    document.cookie = t
      ? `termide_token=${encodeURIComponent(t)}; path=/; SameSite=Strict`
      : 'termide_token=; path=/; Max-Age=0; SameSite=Strict';
  };
  setToken(getToken());

  let tokenPromptOpen = false;
  async function promptToken() {
    if (tokenPromptOpen) return;
    tokenPromptOpen = true;
    const value = await prompt({
      title: 'Access token',
      label: 'This server is protected. Enter the token to continue.',
      type: 'password',
      placeholder: 'Token',
      confirmText: 'Unlock',
    });
    tokenPromptOpen = false;
    if (value) {
      setToken(value);
      location.reload();
    }
  }

  async function req(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (getToken()) headers['x-termide-token'] = getToken();
    let body = options.body;
    if (body !== undefined && typeof body !== 'string') {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(body);
    }
    const res = await fetch('/api' + path, { ...options, headers, body });
    const isJson = (res.headers.get('content-type') || '').includes('application/json');
    const data = isJson ? await res.json() : await res.text();
    if (!res.ok) {
      if (res.status === 401) promptToken();
      throw new Error((data && data.error) || res.statusText || `HTTP ${res.status}`);
    }
    return data;
  }

  const get = (path) => req(path);
  const post = (path, body) => req(path, { method: 'POST', body });

  function wsUrl(query = {}) {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = new URL(`${proto}//${location.host}/ws/pty`);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    if (getToken()) url.searchParams.set('token', getToken());
    return url.toString();
  }

  // ---------- DOM ----------
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
      else if (key === 'html') node.innerHTML = value;
      else if (value === true) node.setAttribute(key, '');
      else node.setAttribute(key, value);
    }
    for (const child of children.flat()) {
      if (child === undefined || child === null || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function esc(text) {
    return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function fmtSize(bytes) {
    if (!Number.isFinite(bytes)) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} K`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} M`;
  }

  function fmtTime(ms) {
    const d = new Date(ms);
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    if (d.toDateString() === now.toDateString()) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // ---------- toast ----------
  function toast(message, type = '', ms = 2800) {
    const root = document.getElementById('toast-root');
    const node = el('div', { class: `toast ${type}` }, message);
    root.append(node);
    setTimeout(() => {
      node.style.opacity = '0';
      node.style.transition = 'opacity .2s';
      setTimeout(() => node.remove(), 220);
    }, ms);
  }

  // ---------- modal ----------
  function modal({ title, body, actions = [], dismissible = true }) {
    const root = document.getElementById('modal-root');
    const bodyWrap = el('div', { class: 'sheet-body' });
    if (typeof body === 'string') bodyWrap.innerHTML = body;
    else if (body) bodyWrap.append(body);

    const close = () => {
      backdrop.remove();
      document.removeEventListener('keydown', onKey);
    };
    const actionRow = el('div', { class: 'actions' });
    for (const action of actions) {
      const btn = el(
        'button',
        { class: `btn ${action.class || ''}`, type: 'button' },
        action.label
      );
      btn.addEventListener('click', async () => {
        if (action.keepOpen) {
          await action.onClick?.(close);
        } else {
          close();
          await action.onClick?.();
        }
      });
      actionRow.append(btn);
    }
    const sheet = el('div', { class: 'sheet' }, title ? el('h2', {}, title) : null, bodyWrap, actions.length ? actionRow : null);
    const backdrop = el('div', { class: 'modal-backdrop' }, sheet);
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop && dismissible) close();
    });
    const onKey = (event) => {
      if (event.key === 'Escape' && dismissible) close();
    };
    document.addEventListener('keydown', onKey);
    root.append(backdrop);
    const firstInput = sheet.querySelector('input, textarea');
    if (firstInput) setTimeout(() => firstInput.focus(), 30);
    return { close, sheet };
  }

  function prompt({ title, label, value = '', placeholder = '', confirmText = 'OK', type = 'text' }) {
    return new Promise((resolve) => {
      let settled = false;
      const input = el('input', { type, value, placeholder, autocomplete: 'off', spellcheck: 'false' });
      const body = el('div', { class: 'field' }, label ? el('label', {}, label) : null, input);
      const done = (result) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
      const dialog = modal({
        title,
        body,
        actions: [
          { label: 'Cancel', onClick: () => done(null) },
          { label: confirmText, class: 'primary', onClick: () => done(input.value) },
        ],
      });
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          dialog.close();
          done(input.value);
        }
      });
      // Backdrop dismissal also resolves with null.
      const backdrop = document.querySelector('.modal-backdrop:last-child');
      if (backdrop) {
        const observer = new MutationObserver(() => {
          if (!document.body.contains(backdrop)) {
            observer.disconnect();
            done(null);
          }
        });
        observer.observe(document.getElementById('modal-root'), { childList: true });
      }
    });
  }

  function confirmDialog({ title = 'Are you sure?', message = '', danger = false, confirmText = 'Confirm' }) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (v) => {
        if (settled) return;
        settled = true;
        resolve(v);
      };
      modal({
        title,
        body: el('p', { class: 'hint' }, message),
        actions: [
          { label: 'Cancel', onClick: () => done(false) },
          { label: confirmText, class: danger ? 'danger' : 'primary', onClick: () => done(true) },
        ],
      });
      const backdrop = document.querySelector('.modal-backdrop:last-child');
      if (backdrop) {
        const observer = new MutationObserver(() => {
          if (!document.body.contains(backdrop)) {
            observer.disconnect();
            done(false);
          }
        });
        observer.observe(document.getElementById('modal-root'), { childList: true });
      }
    });
  }

  function actionSheet(title, actions) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (v) => {
        if (settled) return;
        settled = true;
        resolve(v);
      };
      modal({
        title,
        body: el(
          'div',
          { class: 'sheet-body' },
          ...actions.map((action) =>
            el('button', {
              class: `btn ${action.class || 'ghost'}`,
              type: 'button',
              style: 'justify-content:flex-start;text-align:left',
              onclick: () => {
                document.querySelector('.modal-backdrop:last-child')?.remove();
                done(action.id);
              },
            }, action.label)
          )
        ),
      });
      const backdrop = document.querySelector('.modal-backdrop:last-child');
      if (backdrop) {
        const observer = new MutationObserver(() => {
          if (!document.body.contains(backdrop)) {
            observer.disconnect();
            done(null);
          }
        });
        observer.observe(document.getElementById('modal-root'), { childList: true });
      }
    });
  }

  T.api = { req, get, post, wsUrl, getToken, setToken };
  T.el = el;
  T.esc = esc;
  T.fmtSize = fmtSize;
  T.fmtTime = fmtTime;
  T.toast = toast;
  T.modal = modal;
  T.prompt = prompt;
  T.confirm = confirmDialog;
  T.actionSheet = actionSheet;
})();
