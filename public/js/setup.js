/* AI setup: models, provider keys and CLI installation, plus the welcome flow. */
window.TermIDE = window.TermIDE || {};
(function () {
  const T = window.TermIDE;
  const WELCOME_KEY = 'termide.welcomed.v2';

  const AGENT_META = {
    opencode: { hint: 'Open-source coding agent. Pick a model from the list.', keyLabel: null },
    codex: { hint: 'OpenAI Codex CLI. Needs an OpenAI key or `codex login`.', keyLabel: 'OPENAI_API_KEY' },
    claude: { hint: 'Claude Code CLI. Needs an Anthropic key or `claude login`.', keyLabel: 'ANTHROPIC_API_KEY' },
    antigravity: { hint: 'Google Antigravity CLI, if your vendor ships it.', keyLabel: null },
  };

  function init() {
    document.getElementById('ai-setup').addEventListener('click', openSetup);
    if (!localStorage.getItem(WELCOME_KEY)) setTimeout(openWelcome, 350);
  }

  function statusDot(available) {
    return T.el('span', { class: `status-dot ${available ? 'on' : 'off'}` });
  }

  // ---------- welcome ----------

  function openWelcome() {
    const features = [
      ['</>', 'Editor', 'Tabs, syntax highlighting, search and replace.'],
      ['>_', 'Terminal', 'Real shell with opencode, Codex and Claude one tap away.'],
      ['git', 'Git client', 'Stage, commit, branch, pull and push.'],
      ['AI', 'AI chat', 'Your coding agents, streamed into one chat.'],
    ];
    const body = T.el(
      'div',
      { class: 'welcome' },
      T.el('div', { class: 'welcome-hero' },
        T.el('div', { class: 'hero-mark' }, '>_'),
        T.el('h1', {}, 'TermIDE'),
        T.el('p', { class: 'hero-tag' }, 'Your pocket-sized dev machine for Android.')
      ),
      T.el('div', { class: 'feature-grid' },
        ...features.map(([icon, title, text]) =>
          T.el('div', { class: 'feature-card' },
            T.el('div', { class: 'feature-icon' }, icon),
            T.el('div', { class: 'feature-title' }, title),
            T.el('div', { class: 'feature-text' }, text)
          )
        )
      ),
      T.el('p', { class: 'hint welcome-hint' },
        'AI chat works once a coding CLI is installed. TermIDE can check what you have and help you set it up.')
    );
    T.modal({
      title: null,
      body,
      actions: [
        { label: 'Skip', onClick: () => {} },
        {
          label: 'Set up AI',
          class: 'primary',
          onClick: () => {
            localStorage.setItem(WELCOME_KEY, '1');
            openSetup();
          },
        },
      ],
      onClose: () => localStorage.setItem(WELCOME_KEY, '1'),
    });
  }

  // ---------- setup sheet ----------

  async function openSetup() {
    let agents = [];
    let models = [];
    try {
      [agents, models] = await Promise.all([T.api.get('/ai/agents'), T.api.get('/ai/models')]);
    } catch (err) {
      T.toast(err.message, 'error', 3500);
      return;
    }
    T.chat.loadAgents(agents);

    const body = T.el('div', { class: 'sheet-body setup-body' });
    const inputs = {};

    for (const agent of agents) {
      const meta = AGENT_META[agent.id] || {};
      const entry = { model: null, env: {} };
      inputs[agent.id] = entry;

      const card = T.el('div', { class: `setup-card ${agent.available ? 'ready' : 'missing'}` });
      card.append(
        T.el('div', { class: 'setup-head' },
          statusDot(agent.available),
          T.el('span', { class: 'setup-name' }, agent.label),
          T.el('span', { class: 'setup-state' }, agent.available ? 'installed' : 'not installed')
        )
      );

      if (agent.available) {
        if (agent.id === 'opencode' && models.models.length) {
          const select = T.el('select', { class: 'setup-input' });
          select.append(T.el('option', { value: '' }, 'Default model'));
          for (const model of models.models) {
            const option = T.el('option', { value: model }, model);
            if (model === agent.model) option.selected = true;
            select.append(option);
          }
          select.addEventListener('change', () => (entry.model = select.value));
          card.append(T.el('div', { class: 'field' }, T.el('label', {}, 'Model'), select));
        } else {
          const input = T.el('input', {
            class: 'setup-input',
            placeholder: agent.model || 'default model (e.g. gpt-5-codex)',
            value: agent.model || '',
            spellcheck: 'false',
          });
          input.addEventListener('input', () => (entry.model = input.value.trim()));
          card.append(T.el('div', { class: 'field' }, T.el('label', {}, 'Model'), input));
        }
        if (meta.keyLabel) {
          const key = T.el('input', {
            class: 'setup-input',
            type: 'password',
            placeholder: agent.envKeys.includes(meta.keyLabel) ? 'saved - leave empty to keep' : 'optional',
            autocomplete: 'off',
          });
          key.addEventListener('input', () => (entry.env[meta.keyLabel] = key.value.trim()));
          card.append(T.el('div', { class: 'field' }, T.el('label', {}, meta.keyLabel), key));
        }
      } else {
        const cmd = T.el('code', { class: 'install-cmd' }, agent.install || 'see the vendor docs');
        card.append(
          T.el('div', { class: 'install-row' },
            cmd,
            T.el('button', {
              class: 'icon-btn',
              type: 'button',
              ariaLabel: 'Copy install command',
              onclick: async () => {
                try {
                  await navigator.clipboard.writeText(agent.install);
                  T.toast('Install command copied', 'success', 1500);
                } catch {
                  T.toast(agent.install, '', 5000);
                }
              },
            }, '\u29C9')
          )
        );
        if (agent.docs) {
          card.append(T.el('a', { class: 'hint', href: agent.docs, target: '_blank', rel: 'noreferrer' }, agent.docs));
        }
      }
      if (meta.hint) card.append(T.el('div', { class: 'hint' }, meta.hint));
      body.append(card);
    }

    T.modal({
      title: 'AI setup',
      body,
      actions: [
        { label: 'Close' },
        {
          label: 'Save',
          class: 'primary',
          onClick: async () => {
            const patch = {};
            for (const [id, entry] of Object.entries(inputs)) {
              const item = {};
              if (entry.model !== null && entry.model !== '') item.model = entry.model;
              if (Object.keys(entry.env).length) item.env = entry.env;
              if (Object.keys(item).length) patch[id] = item;
            }
            try {
              const saved = await T.api.post('/ai/config', { agents: patch });
              T.chat.loadAgents(saved);
              T.toast('AI settings saved', 'success', 1800);
            } catch (err) {
              T.toast(err.message, 'error', 4000);
            }
          },
        },
      ],
    });
  }

  T.setup = { init, openSetup, openWelcome };
})();
