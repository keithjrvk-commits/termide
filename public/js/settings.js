/* Settings sheet: agent commands, workspace info, token, about. */
window.TermIDE = window.TermIDE || {};
(function () {
  const T = window.TermIDE;

  function init() {
    document.getElementById('btn-settings').addEventListener('click', open);
    document.getElementById('workspace-path').addEventListener('click', open);
  }

  async function signOut() {
    try {
      await fetch('/api/auth', { method: 'DELETE' });
    } catch {
      /* offline */
    }
    location.reload();
  }

  function open() {
    const info = T.state.info || {};
    const body = T.el('div', { class: 'sheet-body' });

    body.append(
      T.el('div', { class: 'field' },
        T.el('label', {}, 'Workspace'),
        T.el('div', { class: 'chip', style: 'font-size:11px; padding:8px 10px; word-break:break-all' }, info.root || '?')
      )
    );

    const editorFont = T.el('input', { type: 'number', min: '10', max: '24', value: localStorage.getItem('termide.editorFont') || '13' });
    const termFont = T.el('input', { type: 'number', min: '9', max: '20', value: localStorage.getItem('termide.termFont') || '13' });
    body.append(
      T.el('div', { class: 'section-title', style: 'padding-left:0' }, 'Appearance'),
      T.el('div', { class: 'field' }, T.el('label', {}, 'Editor font size'), editorFont),
      T.el('div', { class: 'field' }, T.el('label', {}, 'Terminal font size'), termFont),
      T.el('div', { class: 'field' },
        T.el('label', {}, 'Theme'),
        (() => {
          const select = T.el('select', {},
            T.el('option', { value: 'dark' }, 'Dark'),
            T.el('option', { value: 'light' }, 'Light')
          );
          select.value = localStorage.getItem('termide.theme') || 'dark';
          select.addEventListener('change', () => T.applyTheme(select.value));
          return select;
        })()
      )
    );

    body.append(T.el('div', { class: 'section-title', style: 'padding-left:0' }, 'AI agent commands'));
    body.append(
      T.el('div', { class: 'field' },
        T.el('button', {
          class: 'btn ghost',
          type: 'button',
          style: 'justify-content:flex-start',
          onclick: () => {
            document.querySelector('.modal-backdrop:last-child')?.remove();
            T.setup.openSetup();
          },
        }, 'AI models & providers\u2026')
      )
    );
    body.append(
      T.el('p', { class: 'hint' },
        'Each command runs in the workspace. Use {prompt} where the message goes.',
        T.el('br'),
        'Examples: opencode run --auto {prompt} \u00B7 codex exec {prompt} \u00B7 claude -p {prompt}'
      )
    );

    const inputs = {};
    for (const agent of info.agents || []) {
      const input = T.el('input', { value: agent.command, spellcheck: 'false', autocomplete: 'off' });
      inputs[agent.id] = input;
      body.append(T.el('div', { class: 'field' }, T.el('label', {}, agent.label), input));
    }

    const securityRows = [
      T.el('div', { class: 'field' },
        T.el('label', {}, 'Token protection'),
        T.el('div', { class: 'hint' },
          info.tokenRequired
            ? 'On - the token is kept in an HttpOnly cookie.'
            : 'Off - the server listens on localhost unless you bind it elsewhere.'
        )
      ),
    ];
    if (info.tokenRequired) {
      securityRows.push(T.el('button', { class: 'btn ghost small', type: 'button', onclick: signOut }, 'Sign out'));
    }

    body.append(
      T.el('div', { class: 'section-title', style: 'padding-left:0' }, 'Security'),
      ...securityRows
    );

    body.append(
      T.el('div', { class: 'section-title', style: 'padding-left:0' }, 'About'),
      T.el('div', { class: 'hint' },
        `TermIDE ${info.version || ''} \u00B7 ${info.platform || ''}/${info.arch || ''}`,
        T.el('br'),
        'A mobile-first IDE for Android/Termux: editor, terminal, Git and AI agents.',
        T.el('br'),
        T.el('a', { href: 'https://github.com/keithjrvk-commits/termide', target: '_blank', rel: 'noreferrer' }, 'github.com/keithjrvk-commits/termide')
      )
    );

    T.modal({
      title: 'Settings',
      body,
      actions: [
        { label: 'Close' },
        {
          label: 'Save',
          class: 'primary',
          onClick: async () => {
            try {
              const agents = {};
              for (const [id, input] of Object.entries(inputs)) agents[id] = { command: input.value.trim() };
              const saved = await T.api.post('/ai/config', { agents });
              T.state.info.agents = saved;
              T.chat.loadAgents(saved);
              T.editor.setFontSize(editorFont.value);
              T.terminal.setFontSize(termFont.value);
              T.toast('Settings saved', 'success', 1800);
            } catch (err) {
              T.toast(err.message, 'error', 4500);
            }
          },
        },
      ],
    });
  }

  T.settings = { init, open };
})();
