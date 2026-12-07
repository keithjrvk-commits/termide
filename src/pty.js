const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const pty = require('node-pty');
const config = require('./config');
const { safePath, HttpError } = require('./files');

let counter = 0;
const sessions = new Map();
const MAX_SESSIONS = 16;

const PRESETS = {
  shell: { label: 'Shell', command: () => process.env.SHELL || 'sh', args: () => [] },
  opencode: { label: 'opencode', command: () => 'opencode', args: () => [] },
  codex: { label: 'Codex', command: () => 'codex', args: () => [] },
  claude: { label: 'Claude', command: () => 'claude', args: () => [] },
  antigravity: { label: 'Antigravity', command: () => 'antigravity', args: () => [] },
};

function commandExists(cmd) {
  try {
    execFileSync('sh', ['-c', `command -v ${cmd}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function availablePresets() {
  return Object.entries(PRESETS).map(([id, preset]) => ({
    id,
    label: preset.label,
    available: commandExists(preset.command()),
  }));
}

function createSession({ kind = 'shell', cols = 80, rows = 24, cwd = '' }) {
  if (sessions.size >= MAX_SESSIONS) throw new HttpError(429, 'too many terminal sessions');
  const preset = PRESETS[kind];
  if (!preset) throw new HttpError(400, `unknown terminal preset: ${kind}`);

  const command = preset.command();
  if (!commandExists(command)) throw new HttpError(400, `"${command}" is not installed`);

  const workdir = safePath(cwd);
  const id = `pty-${Date.now().toString(36)}-${++counter}`;
  // Never leak the access token into shells/agents.
  const childEnv = { ...process.env };
  delete childEnv.TERMIDE_TOKEN;
  const child = pty.spawn(command, preset.args(), {
    name: 'xterm-256color',
    cols: Math.max(10, Math.min(400, Number(cols) || 80)),
    rows: Math.max(4, Math.min(200, Number(rows) || 24)),
    cwd: workdir,
    env: {
      ...childEnv,
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      TERMIDE: '1',
      TERMIDE_ROOT: config.root,
    },
  });

  const session = { id, kind, label: preset.label, pty: child, title: `${preset.label} ${counter}` };
  sessions.set(id, session);

  child.onExit(() => {
    sessions.delete(id);
  });

  return session;
}

function getSession(id) {
  return sessions.get(id);
}

function killSession(id) {
  const session = sessions.get(id);
  if (!session) return;
  try {
    session.pty.kill();
  } catch {
    /* already gone */
  }
  sessions.delete(id);
}

function killAll() {
  for (const id of [...sessions.keys()]) killSession(id);
}

module.exports = { availablePresets, createSession, getSession, killSession, killAll, PRESETS, commandExists };
