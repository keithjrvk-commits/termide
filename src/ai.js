const { spawn, execFile } = require('child_process');
const config = require('./config');
const { HttpError } = require('./files');
const { commandExists } = require('./pty');

const DEFAULT_AGENTS = {
  opencode: {
    label: 'opencode',
    command: 'opencode run --auto {model} {prompt}',
    install: 'curl -fsSL https://opencode.ai/install | bash',
    docs: 'https://opencode.ai',
  },
  codex: {
    label: 'Codex',
    command: 'codex exec -s workspace-write {model} {prompt}',
    install: 'npm install -g @openai/codex',
    docs: 'https://github.com/openai/codex',
  },
  claude: {
    label: 'Claude',
    command: 'claude -p --permission-mode acceptEdits {model} {prompt}',
    install: 'npm install -g @anthropic-ai/claude-code',
    docs: 'https://claude.com/claude-code',
  },
  antigravity: {
    label: 'Antigravity',
    command: 'agy {model} -p {prompt}',
    install: 'Install Antigravity, then run `agy install` and authenticate `agy` once',
    docs: '',
  },
};

// Flag name used to pass a model to each CLI.
const MODEL_FLAGS = {
  opencode: (model) => (model ? `--model ${shq(model)}` : ''),
  codex: (model) => (model ? `-m ${shq(model)}` : ''),
  claude: (model) => (model ? `--model ${shq(model)}` : ''),
  antigravity: (model) => (model ? `--model ${shq(model)}` : ''),
};

function shq(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

function agents() {
  const user = config.readUserConfig().agents || {};
  return Object.entries(DEFAULT_AGENTS).map(([id, def]) => {
    const custom = user[id] || {};
    const command = typeof custom.command === 'string' && custom.command.trim() ? custom.command : def.command;
    const binary = command.trim().split(/\s+/)[0];
    return {
      id,
      label: custom.label || def.label,
      command,
      model: custom.model || '',
      envKeys: Object.keys(custom.env || {}),
      available: commandExists(binary),
      isDefault: command === def.command,
      install: def.install,
      docs: def.docs,
    };
  });
}

function saveAgents(patch) {
  if (!patch || typeof patch !== 'object') throw new HttpError(400, 'agents object required');
  const data = config.readUserConfig();
  data.agents = data.agents || {};
  for (const [id, entry] of Object.entries(patch)) {
    if (!DEFAULT_AGENTS[id]) throw new HttpError(400, `unknown agent: ${id}`);
    if (!entry || typeof entry !== 'object') throw new HttpError(400, `agent config required for ${id}`);
    const next = { ...(data.agents[id] || {}) };
    if (typeof entry.command === 'string') {
      const command = entry.command.trim();
      if (!command.includes('{prompt}')) throw new HttpError(400, `command for ${id} must contain {prompt}`);
      if (command.length > 1000) throw new HttpError(400, 'command too long');
      next.command = command;
    }
    if (entry.model !== undefined) {
      const model = String(entry.model).trim().slice(0, 200);
      if (model) next.model = model;
      else delete next.model;
    }
    if (entry.env && typeof entry.env === 'object') {
      next.env = next.env || {};
      for (const [key, value] of Object.entries(entry.env)) {
        if (!/^[A-Z][A-Z0-9_]{1,60}$/.test(key)) throw new HttpError(400, `invalid env var name: ${key}`);
        const text = String(value ?? '').trim().slice(0, 4000);
        if (text) next.env[key] = text;
        else delete next.env[key];
      }
      if (!Object.keys(next.env).length) delete next.env;
    }
    data.agents[id] = next;
  }
  config.writeUserConfig(data);
  return agents();
}

/** Lists models available through opencode (the only CLI with a model list). */
function listModels() {
  return new Promise((resolve) => {
    if (!commandExists('opencode')) return resolve({ source: 'opencode', models: [] });
    execFile('opencode', ['models'], { timeout: 15000, maxBuffer: 1024 * 1024 }, (err, stdout) => {
      const models = String(stdout || '')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => /^[\w.-]+\/[\w.#-]+$/.test(line));
      resolve({ source: 'opencode', models: err && !models.length ? [] : models });
    });
  });
}

/**
 * Runs one agent command and streams output through onChunk.
 * Returns a child process handle; the caller can kill it.
 */
function run({ agent, prompt, onChunk, onDone }) {
  const meta = agents().find((a) => a.id === agent);
  if (!meta) throw new HttpError(400, `unknown agent: ${agent}`);
  if (!prompt || typeof prompt !== 'string' || !prompt.trim()) throw new HttpError(400, 'prompt required');
  if (prompt.length > 100000) throw new HttpError(413, 'prompt too long');
  if (!meta.available) throw new HttpError(400, `"${meta.command.split(/\s+/)[0]}" is not installed`);

  const modelFlag = MODEL_FLAGS[agent] ? MODEL_FLAGS[agent](meta.model) : '';
  let command;
  if (meta.command.includes('{model}')) {
    command = meta.command.replace(/\{model\}/g, modelFlag).replace(/\{prompt\}/g, shq(prompt));
  } else if (modelFlag) {
    command = `${meta.command.replace(/\{prompt\}/g, shq(prompt))} ${modelFlag}`;
  } else {
    command = meta.command.replace(/\{prompt\}/g, shq(prompt));
  }
  command = command.replace(/\s+/g, ' ');

  const userConfig = (config.readUserConfig().agents || {})[agent] || {};
  const childEnv = { ...process.env, ...(userConfig.env || {}) };
  delete childEnv.TERMIDE_TOKEN;
  const child = spawn('sh', ['-c', command], {
    cwd: config.root,
    env: {
      ...childEnv,
      TERM: 'dumb',
      NO_COLOR: '1',
      FORCE_COLOR: '0',
      CI: process.env.CI || '',
      TERMIDE: '1',
      TERMIDE_ROOT: config.root,
    },
  });

  let finished = false;
  const finish = (payload) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    if (onDone) onDone(payload);
  };

  child.stdout.on('data', (d) => onChunk && onChunk(d.toString()));
  child.stderr.on('data', (d) => onChunk && onChunk(d.toString()));
  child.on('error', (e) => finish({ code: -1, error: e.message }));
  child.on('exit', (code, signal) => finish({ code, signal }));

  const timer = setTimeout(() => {
    try {
      child.kill('SIGKILL');
    } catch {
      /* gone */
    }
    finish({ code: -1, error: 'timed out after 10 minutes' });
  }, 10 * 60 * 1000);

  return child;
}

module.exports = { agents, saveAgents, listModels, run, DEFAULT_AGENTS };
