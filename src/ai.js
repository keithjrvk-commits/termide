const { spawn } = require('child_process');
const config = require('./config');
const { HttpError } = require('./files');
const { commandExists } = require('./pty');

const DEFAULT_AGENTS = {
  opencode: { label: 'opencode', command: 'opencode run --auto {prompt}' },
  codex: { label: 'Codex', command: 'codex exec -s workspace-write {prompt}' },
  claude: { label: 'Claude', command: 'claude -p --permission-mode acceptEdits {prompt}' },
  antigravity: { label: 'Antigravity', command: 'antigravity {prompt}' },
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
      available: commandExists(binary),
      isDefault: command === def.command,
    };
  });
}

function saveAgents(patch) {
  if (!patch || typeof patch !== 'object') throw new HttpError(400, 'agents object required');
  const data = config.readUserConfig();
  data.agents = data.agents || {};
  for (const [id, entry] of Object.entries(patch)) {
    if (!DEFAULT_AGENTS[id]) throw new HttpError(400, `unknown agent: ${id}`);
    if (!entry || typeof entry.command !== 'string') throw new HttpError(400, `command required for ${id}`);
    const command = entry.command.trim();
    if (!command.includes('{prompt}')) throw new HttpError(400, `command for ${id} must contain {prompt}`);
    if (command.length > 1000) throw new HttpError(400, 'command too long');
    data.agents[id] = { command };
  }
  config.writeUserConfig(data);
  return agents();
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

  const command = meta.command.replace(/\{prompt\}/g, shq(prompt));
  const childEnv = { ...process.env };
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

module.exports = { agents, saveAgents, run, DEFAULT_AGENTS };
