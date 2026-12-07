/* AI chat: runs coding agents non-interactively and streams their output. */
window.TermIDE = window.TermIDE || {};
(function () {
  const T = window.TermIDE;

  let agents = [];
  let selected = localStorage.getItem('termide.agent') || 'opencode';
  const messages = [];
  let running = null; // { controller, msg }
  let msgId = 0;
  const STORE_KEY = 'termide.chat.v1';

  const STOP_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
  const SEND_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 12 20 4l-8 16-2-6z"/></svg>';

  function init() {
    const input = document.getElementById('ai-input');
    document.getElementById('ai-send').addEventListener('click', () => (running ? stop() : send()));
    document.getElementById('ai-clear').addEventListener('click', () => {
      messages.length = 0;
      localStorage.removeItem(STORE_KEY);
      renderAll();
    });
    input.addEventListener('input', autoGrow);
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.shiftKey) return;
      if (window.matchMedia('(pointer: coarse)').matches) return; // let mobile users type newlines
      event.preventDefault();
      if (!running) send();
    });
    setRunning(false);
    loadMessages();
    if (messages.length) {
      document.querySelector('.ai-welcome')?.remove();
      renderAll();
    }
  }

  function saveMessages() {
    try {
      const data = messages.slice(-100).map((m) => ({
        role: m.role,
        text: (m.text || '').slice(0, 100000),
        agent: m.agent,
        label: m.label,
        time: m.time,
        status: m.status === 'running' ? 'stopped' : m.status,
        error: m.error,
        code: m.code,
        duration: m.duration,
      }));
      localStorage.setItem(STORE_KEY, JSON.stringify(data));
    } catch {
      /* storage full - keep going */
    }
  }

  function loadMessages() {
    try {
      const data = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
      if (!Array.isArray(data)) return;
      for (const m of data) {
        if (!m || !m.role) continue;
        messages.push({ ...m, id: ++msgId });
      }
    } catch {
      /* corrupt entry - ignore */
    }
  }

  function loadAgents(list) {
    agents = list || [];
    if (!agents.find((a) => a.id === selected) && agents.length) selected = agents[0].id;
    renderAgentChips();
  }

  function renderAgentChips() {
    const wrap = document.getElementById('ai-agents');
    wrap.textContent = '';
    for (const agent of agents) {
      const chip = T.el(
        'button',
        {
          class: `agent-chip ${agent.id === selected ? 'active' : ''} ${agent.available ? '' : 'missing'}`,
          type: 'button',
          title: agent.available ? agent.command : 'CLI not installed',
          onclick: () => {
            selected = agent.id;
            localStorage.setItem('termide.agent', agent.id);
            renderAgentChips();
          },
        },
        agent.label
      );
      wrap.append(chip);
    }
  }

  function autoGrow() {
    const input = document.getElementById('ai-input');
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 140)}px`;
  }

  function setRunning(value, msg) {
    running = value ? { controller: msg?.controller, msg } : null;
    const btn = document.getElementById('ai-send');
    btn.innerHTML = value ? STOP_SVG : SEND_SVG;
    btn.classList.toggle('danger', Boolean(value));
    btn.setAttribute('aria-label', value ? 'Stop' : 'Send');
  }

  function stop() {
    if (!running) return;
    running.controller.abort();
  }

  function stripAnsi(text) {
    return text
      .replace(/\x1b\][^\x07]*\x07/g, '')
      .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
      .replace(/\x1b[@-_]/g, '');
  }

  async function send() {
    if (running) return;
    const input = document.getElementById('ai-input');
    const prompt = input.value.trim();
    if (!prompt) return;
    const agent = agents.find((a) => a.id === selected);
    if (!agent) return;
    if (!agent.available) {
      T.toast(`${agent.label} is not installed on this device`, 'error', 3500);
      return;
    }

    input.value = '';
    autoGrow();
    document.querySelector('.ai-welcome')?.remove();

    const userMsg = { id: ++msgId, role: 'user', text: prompt, time: Date.now() };
    const agentMsg = {
      id: ++msgId,
      role: 'agent',
      agent: agent.id,
      label: agent.label,
      text: '',
      time: Date.now(),
      status: 'running',
      started: performance.now(),
    };
    messages.push(userMsg, agentMsg);
    appendMessage(userMsg);
    appendMessage(agentMsg);
    scrollToBottom(true);
    saveMessages();

    const controller = new AbortController();
    setRunning(true, { controller });

    try {
      const res = await fetch('/api/ai/run', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(T.api.getToken() ? { 'x-termide-token': T.api.getToken() } : {}),
        },
        body: JSON.stringify({ agent: agent.id, prompt }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      await readStream(res, agentMsg);
    } catch (err) {
      if (err.name === 'AbortError') {
        agentMsg.status = 'stopped';
        agentMsg.text += agentMsg.text ? '\n\n[stopped]' : '[stopped]';
      } else {
        agentMsg.status = 'error';
        agentMsg.error = err.message;
      }
      updateMessage(agentMsg);
    } finally {
      setRunning(false);
      scrollToBottom();
    }
  }

  async function readStream(res, msg) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        handleEvent(block, msg);
      }
    }
    if (msg.status === 'running') {
      msg.status = 'done';
      updateMessage(msg);
    }
  }

  function handleEvent(block, msg) {
    let event = 'message';
    const dataLines = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event: ')) event = line.slice(7).trim();
      else if (line.startsWith('data: ')) dataLines.push(line.slice(6));
    }
    let payload = {};
    try {
      payload = JSON.parse(dataLines.join('\n') || '{}');
    } catch {
      return;
    }
    if (event === 'chunk') {
      msg.text += stripAnsi(payload.text || '');
      const bubble = document.querySelector(`.msg[data-id="${msg.id}"] .bubble`);
      if (bubble) {
        bubble.textContent = msg.text;
        bubble.classList.add('streaming');
      }
      scrollToBottom();
    } else if (event === 'done') {
      if (payload.code === 0 && !payload.error) {
        msg.status = 'done';
        msg.code = payload.code;
      } else {
        msg.status = 'error';
        msg.error = payload.error || `exit code ${payload.code}`;
      }
      msg.duration = ((performance.now() - msg.started) / 1000).toFixed(1);
      updateMessage(msg);
    } else if (event === 'error') {
      msg.status = 'error';
      msg.error = payload.message || 'agent failed';
      updateMessage(msg);
    }
  }

  function appendMessage(msg) {
    document.getElementById('ai-messages').append(buildMessage(msg));
  }

  function buildMessage(msg) {
    const node = T.el('div', { class: `msg ${msg.role}`, dataset: { id: String(msg.id) } });
    const head = T.el('div', { class: 'msg-head' });
    if (msg.role === 'user') {
      head.append(T.el('span', { class: 'who' }, 'You'), T.el('span', {}, clock(msg.time)));
      node.append(head, T.el('div', { class: 'bubble' }, msg.text));
    } else {
      head.append(T.el('span', { class: 'who' }, msg.label || 'Agent'), T.el('span', {}, clock(msg.time)), copyButton(msg));
      const bubble = T.el('div', { class: 'bubble' });
      if (msg.text) {
        if (msg.status === 'running') bubble.textContent = msg.text;
        else bubble.innerHTML = md(msg.text);
      }
      if (msg.status === 'error' && msg.error) bubble.append(T.el('div', { class: 'err' }, `\u2717 ${msg.error}`));
      node.append(head, bubble, T.el('div', { class: 'msg-status' }));
      renderStatus(node, msg);
    }
    return node;
  }

  function copyButton(msg) {
    return T.el('button', {
      class: 'msg-copy',
      type: 'button',
      title: 'Copy',
      ariaLabel: 'Copy message',
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(msg.text || '');
          T.toast('Copied', 'success', 1200);
        } catch {
          T.toast('Copy not available', 'error', 2200);
        }
      },
    }, '\u29C9');
  }

  function updateMessage(msg) {
    const node = document.querySelector(`.msg[data-id="${msg.id}"]`);
    if (!node) return;
    const bubble = node.querySelector('.bubble');
    if (msg.role === 'agent') {
      if (msg.text) {
        bubble.classList.remove('streaming');
        bubble.innerHTML = md(msg.text);
      }
      if (msg.status === 'error' && msg.error) {
        bubble.append(T.el('div', { class: 'err' }, `\u2717 ${msg.error}`));
      }
      renderStatus(node, msg);
    }
    saveMessages();
    scrollToBottom();
  }

  function renderStatus(node, msg) {
    const status = node.querySelector('.msg-status');
    if (!status) return;
    status.textContent = '';
    if (msg.status === 'running') {
      const elapsed = ((performance.now() - msg.started) / 1000).toFixed(0);
      status.append(T.el('span', { class: 'spinner' }), T.el('span', {}, `running \u00B7 ${elapsed}s`));
    } else if (msg.status === 'done') {
      status.append(T.el('span', {}, `\u2713 done${msg.duration ? ` in ${msg.duration}s` : ''}`));
    } else if (msg.status === 'error') {
      status.append(T.el('span', { class: 'err' }, `\u2717 failed`));
    } else if (msg.status === 'stopped') {
      status.append(T.el('span', {}, '\u25A0 stopped'));
    }
  }

  function clock(ms) {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function scrollToBottom(force) {
    const wrap = document.getElementById('ai-messages');
    const nearBottom = wrap.scrollHeight - wrap.scrollTop - wrap.clientHeight < 140;
    if (force || nearBottom) wrap.scrollTop = wrap.scrollHeight;
  }

  // Tick elapsed time for the running status line.
  setInterval(() => {
    if (!running) return;
    const node = document.querySelector(`.msg[data-id="${running.msg.id}"] .msg-status`);
    if (node) renderStatus(node.closest('.msg'), running.msg);
  }, 1000);

  // Minimal, safe markdown rendering (input is escaped first).
  function md(text) {
    if (!text) return '';
    const blocks = [];
    let out = T.esc(text);
    out = out.replace(/```[^\n]*\n([\s\S]*?)```/g, (_, code) => {
      blocks.push(`<pre><code>${code.replace(/\n$/, '')}</code></pre>`);
      return `\u0000BLOCK${blocks.length - 1}\u0000`;
    });
    out = out.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/^#{1,3} (.+)$/gm, '<h3>$1</h3>');
    out = out.replace(/^(?:- |\* )(.+)$/gm, '<li>$1</li>');
    out = out.replace(/(?:<li>.*<\/li>\n?)+/g, (match) => `<ul>${match}</ul>`);
    out = out
      .split(/\n{2,}/)
      .map((part) => {
        const trimmed = part.trim();
        if (!trimmed) return '';
        if (/^<(h3|pre|ul)/.test(trimmed)) return part;
        return `<p>${part.replace(/\n/g, '<br>')}</p>`;
      })
      .join('');
    out = out.replace(/\u0000BLOCK(\d+)\u0000/g, (_, index) => blocks[Number(index)]);
    return out;
  }

  function renderAll() {
    const wrap = document.getElementById('ai-messages');
    wrap.textContent = '';
    if (!messages.length) {
      wrap.append(
        T.el('div', { class: 'ai-welcome' },
          T.el('div', { class: 'empty-mark' }, 'AI'),
          T.el('p', {}, 'Chat with your coding agents. They run right here in your workspace.')
        )
      );
      return;
    }
    for (const msg of messages) wrap.append(buildMessage(msg));
    scrollToBottom(true);
  }

  T.chat = { init, loadAgents, agents: () => agents };
})();
