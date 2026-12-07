const { spawn } = require('child_process');
const fsp = require('fs/promises');
const path = require('path');
const config = require('./config');
const { HttpError } = require('./files');

function git(args, { timeout = 20000, cwd = config.root } = {}) {
  return new Promise((resolve) => {
    const child = spawn('git', args, {
      cwd,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat' },
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, out, err: e.message });
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, out, err });
    });
  });
}

async function isRepo() {
  const res = await git(['rev-parse', '--is-inside-work-tree']);
  return res.code === 0 && res.out.trim() === 'true';
}

function fail(res, fallback) {
  const msg = (res.err || res.out || fallback || 'git failed').trim();
  throw new HttpError(400, msg);
}

const LABELS = {
  M: 'modified',
  A: 'added',
  D: 'deleted',
  R: 'renamed',
  C: 'copied',
  U: 'conflict',
  '?': 'untracked',
  '!': 'ignored',
  T: 'typechange',
};

async function status() {
  if (!(await isRepo())) return { repo: false };

  const res = await git(['status', '--porcelain=v1', '-b']);
  if (res.code !== 0) fail(res, 'git status failed');

  const lines = res.out.split('\n').filter(Boolean);
  const head = lines.shift() || '';
  let branch = null;
  let upstream = null;
  let ahead = 0;
  let behind = 0;

  let headText = head.replace(/^## /, '').replace(/^(?:No commits yet on |Initial commit on )/, '');
  const tracking = headText.match(/ \[(.+)\]$/);
  if (tracking) headText = headText.slice(0, -tracking[0].length);
  const [branchPart, upstreamPart] = headText.split('...');
  branch = branchPart && branchPart !== 'HEAD (no branch)' ? branchPart : 'HEAD';
  upstream = upstreamPart || null;
  if (tracking) {
    const a = tracking[1].match(/ahead (\d+)/);
    const b = tracking[1].match(/behind (\d+)/);
    if (a) ahead = Number(a[1]);
    if (b) behind = Number(b[1]);
  }

  const files = lines.map((line) => {
    const index = line[0];
    const worktree = line[1];
    let file = line.slice(3);
    let origPath = null;
    if (file.includes(' -> ')) {
      const parts = file.split(' -> ');
      origPath = parts[0].replace(/^"|"$/g, '');
      file = parts[1].replace(/^"|"$/g, '');
    }
    const code = index !== ' ' && index !== '?' ? index : worktree;
    return {
      path: file,
      origPath,
      index,
      worktree,
      staged: index !== ' ' && index !== '?',
      unstaged: worktree !== ' ' || index === '?',
      untracked: index === '?' && worktree === '?',
      label: LABELS[code] || 'changed',
    };
  });

  return { repo: true, branch, upstream, ahead, behind, files };
}

async function diff(filePath, staged) {
  const args = ['diff', '--no-color', '--patch'];
  if (staged) args.push('--cached');
  args.push('--');
  if (filePath) args.push(filePath);
  const res = await git(args);
  if (res.code !== 0) fail(res, 'git diff failed');
  if (res.out.trim()) return res.out;

  // Untracked file: produce a diff against /dev/null.
  if (filePath && !staged) {
    const abs = path.resolve(config.root, filePath);
    if (!abs.startsWith(config.root + path.sep)) throw new HttpError(403, 'path outside workspace');
    try {
      const content = await fsp.readFile(abs, 'utf8');
      return [
        `diff --git a/${filePath} b/${filePath}`,
        'new file mode 100644',
        '--- /dev/null',
        `+++ b/${filePath}`,
        ...content.split('\n').map((l) => `+${l}`),
      ].join('\n');
    } catch {
      return '';
    }
  }
  return '';
}

async function stage(paths) {
  const list = Array.isArray(paths) && paths.length ? paths : ['.'];
  const res = await git(['add', '-A', '--', ...list]);
  if (res.code !== 0) fail(res, 'git add failed');
  return { ok: true, output: res.out + res.err };
}

async function unstage(paths) {
  const list = Array.isArray(paths) && paths.length ? paths : ['.'];
  let res = await git(['reset', '-q', 'HEAD', '--', ...list]);
  if (res.code !== 0) {
    // Repository has no commits yet.
    res = await git(['rm', '-r', '--cached', '--quiet', '--', ...list]);
  }
  if (res.code !== 0) fail(res, 'git reset failed');
  return { ok: true };
}

async function discard(paths) {
  const list = Array.isArray(paths) && paths.length ? paths : [];
  if (!list.length) throw new HttpError(400, 'paths required');
  const done = [];
  for (const p of list) {
    const tracked = await git(['ls-files', '--error-unmatch', '--', p]);
    if (tracked.code === 0) {
      const res = await git(['checkout', '--', p]);
      if (res.code !== 0) fail(res, `cannot discard ${p}`);
    } else {
      const abs = path.resolve(config.root, p);
      if (!abs.startsWith(config.root + path.sep)) throw new HttpError(403, 'path outside workspace');
      await fsp.rm(abs, { recursive: true, force: true });
    }
    done.push(p);
  }
  return { ok: true, discarded: done };
}

async function commit(message) {
  if (!message || !message.trim()) throw new HttpError(400, 'commit message required');
  const res = await git(['commit', '-m', message]);
  if (res.code !== 0) {
    // A hook may write useful output to stdout.
    fail(res, 'git commit failed (nothing staged?)');
  }
  return { ok: true, output: res.out };
}

async function branches() {
  const res = await git(['branch', '--format=%(HEAD)%00%(refname:short)%00%(upstream:short)']);
  if (res.code !== 0) fail(res, 'cannot list branches');
  return res.out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [head, name, upstream] = line.split('\0');
      return { current: head.trim() === '*', name, upstream: upstream || null };
    });
}

async function checkout(branch, create) {
  if (!branch || !/^[^\s]+$/.test(branch)) throw new HttpError(400, 'invalid branch name');
  const res = await git(create ? ['checkout', '-b', branch] : ['checkout', branch]);
  if (res.code !== 0) fail(res, 'checkout failed');
  return { ok: true, output: res.out + res.err };
}

async function pull() {
  const res = await git(['pull'], { timeout: 120000 });
  if (res.code !== 0) fail(res, 'pull failed');
  return { ok: true, output: res.out + res.err };
}

async function push() {
  const res = await git(['push'], { timeout: 120000 });
  if (res.code !== 0) fail(res, 'push failed');
  return { ok: true, output: res.out + res.err };
}

async function log() {
  const res = await git(['log', '--oneline', '--decorate', '-n', '30']);
  if (res.code !== 0) return [];
  return res.out.split('\n').filter(Boolean);
}

async function init() {
  const res = await git(['init', '-b', 'main']);
  if (res.code !== 0) fail(res, 'git init failed');
  return { ok: true, output: res.out };
}

module.exports = { isRepo, status, diff, stage, unstage, discard, commit, branches, checkout, pull, push, log, init };
