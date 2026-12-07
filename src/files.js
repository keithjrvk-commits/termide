const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { spawn } = require('child_process');
const config = require('./config');

const MAX_EDIT_BYTES = 5 * 1024 * 1024;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Resolve a client-supplied path inside the workspace root. */
function safePath(rel) {
  const root = config.root;
  const target = path.resolve(root, rel || '.');
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new HttpError(403, 'path outside workspace');
  }
  // Follow symlinks on the nearest existing ancestor and verify the real
  // location is still inside the workspace.
  let probe = target;
  let suffix = '';
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) break;
    suffix = suffix ? path.join(path.basename(probe), suffix) : path.basename(probe);
    probe = parent;
  }
  let realProbe;
  try {
    realProbe = fs.realpathSync(probe);
  } catch {
    realProbe = probe;
  }
  let rootReal;
  try {
    rootReal = fs.realpathSync(root);
  } catch {
    rootReal = root;
  }
  const realTarget = suffix ? path.resolve(realProbe, suffix) : realProbe;
  if (realTarget !== rootReal && !realTarget.startsWith(rootReal + path.sep)) {
    throw new HttpError(403, 'path outside workspace');
  }
  return target;
}

function toRel(abs) {
  const rel = path.relative(config.root, abs);
  return rel ? rel.split(path.sep).join('/') : '';
}

async function listDir(rel) {
  const dir = safePath(rel);
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const out = [];
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    let stat;
    try {
      stat = await fsp.stat(abs);
    } catch {
      continue; // broken symlink
    }
    const type = entry.isDirectory() ? 'dir' : entry.isSymbolicLink() ? 'link' : 'file';
    out.push({
      name: entry.name,
      path: toRel(abs),
      type,
      hidden: entry.name.startsWith('.'),
      size: stat.size,
      mtime: stat.mtimeMs,
    });
  }
  out.sort((a, b) => (a.type === 'dir') - (b.type === 'dir') || a.name.localeCompare(b.name));
  return { path: toRel(dir), entries: out };
}

async function readFile(rel) {
  const abs = safePath(rel);
  const stat = await fsp.stat(abs);
  if (!stat.isFile()) throw new HttpError(400, 'not a file');
  if (stat.size > MAX_EDIT_BYTES) throw new HttpError(413, 'file too large to edit');
  const buf = await fsp.readFile(abs);
  if (buf.subarray(0, 8192).includes(0)) throw new HttpError(415, 'binary file');
  return { path: toRel(abs), content: buf.toString('utf8'), size: stat.size };
}

async function writeFile(rel, content) {
  if (typeof content !== 'string') throw new HttpError(400, 'content required');
  if (Buffer.byteLength(content) > MAX_EDIT_BYTES) throw new HttpError(413, 'content too large');
  const abs = safePath(rel);
  await fsp.mkdir(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.termide-tmp`;
  await fsp.writeFile(tmp, content);
  await fsp.rename(tmp, abs);
  return { path: toRel(abs), size: Buffer.byteLength(content) };
}

async function writeBuffer(rel, buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new HttpError(400, 'empty upload');
  const abs = safePath(rel);
  await fsp.mkdir(path.dirname(abs), { recursive: true });
  await fsp.writeFile(abs, buffer);
  return { path: toRel(abs), size: buffer.length };
}

async function mkdir(rel) {
  const abs = safePath(rel);
  await fsp.mkdir(abs, { recursive: true });
  return { path: toRel(abs) };
}

async function rename(from, to) {
  const src = safePath(from);
  const dst = safePath(to);
  await fsp.mkdir(path.dirname(dst), { recursive: true });
  await fsp.rename(src, dst);
  return { from: toRel(src), to: toRel(dst) };
}

async function remove(rel) {
  const abs = safePath(rel);
  if (abs === config.root) throw new HttpError(403, 'cannot delete workspace root');
  await fsp.rm(abs, { recursive: true, force: true });
  return { path: toRel(abs) };
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: config.root, ...opts });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), opts.timeout || 8000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', () => {
      clearTimeout(timer);
      resolve({ code: -1, out, err });
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, out, err });
    });
  });
}

async function search(query) {
  const q = String(query || '').trim();
  if (!q || q.length > 200) return { files: [], matches: [] };

  const rg = await run('sh', ['-c', 'command -v rg']);
  const rgBin = rg.out.trim();

  if (!rgBin) {
    // Fallback: filename search by walking a couple of levels.
    const files = [];
    async function walk(dir, depth) {
      if (depth > 4 || files.length > 100) return;
      let entries;
      try {
        entries = await fsp.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (['node_modules', '.git'].includes(e.name)) continue;
        const abs = path.join(dir, e.name);
        if (e.name.toLowerCase().includes(q.toLowerCase())) files.push(toRel(abs));
        if (e.isDirectory()) await walk(abs, depth + 1);
      }
    }
    await walk(config.root, 0);
    return { files, matches: [] };
  }

  const [nameRes, contentRes] = await Promise.all([
    run('sh', ['-c', `rg --files -g '!node_modules' -g '!.git' 2>/dev/null | rg -i -F -- ${shq(q)} | head -n 50`]),
    run('sh', [
      '-c',
      `rg -n --no-heading --color never -i -m 3 -F -g '!node_modules' -g '!.git' -- ${shq(q)} . 2>/dev/null | head -n 80`,
    ]),
  ]);

  const files = nameRes.out.split('\n').filter(Boolean);
  const matches = contentRes.out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/^\.?\/?(.*?):(\d+):(.*)$/);
      return m ? { file: m[1], line: Number(m[2]), text: m[3].slice(0, 200) } : null;
    })
    .filter(Boolean);

  return { files, matches };
}

function shq(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

module.exports = {
  HttpError,
  safePath,
  toRel,
  listDir,
  readFile,
  writeFile,
  writeBuffer,
  mkdir,
  rename,
  remove,
  search,
};
