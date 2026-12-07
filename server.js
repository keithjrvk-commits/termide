#!/usr/bin/env node
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const express = require('express');
const { WebSocketServer } = require('ws');
const config = require('./src/config');
const files = require('./src/files');
const git = require('./src/git');
const ptyManager = require('./src/pty');
const ai = require('./src/ai');
const license = require('./src/license');

function detectRoot() {
  const indicators = ['/system/bin/su', '/system/xbin/su', '/sbin/su', '/system/su', '/su/bin/su', '/magisk/.core/busybox/su', '/data/adb/magisk'];
  for (const ind of indicators) {
    try {
      if (fs.existsSync(ind)) return true;
    } catch {
      /* ignore */
    }
  }
  return false;
}

const PUBLIC_DIR = path.join(__dirname, 'public');
const INTEGRITY_MANIFEST = path.join(__dirname, 'integrity.json');

function verifyIntegrity() {
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(INTEGRITY_MANIFEST, 'utf8'));
  } catch {
    console.error('Integrity manifest missing. Refusing to start.');
    process.exit(1);
  }
  const tampered = [];
  for (const [rel, expected] of Object.entries(manifest)) {
    const abs = path.join(__dirname, rel);
    let actual;
    try {
      actual = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
    } catch {
      tampered.push(rel + ' (missing)');
      continue;
    }
    if (actual !== expected) tampered.push(rel);
  }
  if (tampered.length) {
    console.error('Integrity check failed - files have been modified:');
    for (const t of tampered) console.error('  - ' + t);
    console.error('Refusing to start a tampered build.');
    process.exit(1);
  }
}
const COOKIE_NAME = 'termide_token';
const AUTH_COOKIE_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

// Media types that are safe to render inline in the browser.
const INLINE_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
};

function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser client (curl, scripts)
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    try {
      out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      /* malformed cookie */
    }
  }
  return out;
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function tokenAllowed(req, url) {
  if (!config.token) return true;
  const candidates = [
    url ? url.searchParams.get('token') : null,
    req.headers['x-termide-token'],
    parseCookies(req)[COOKIE_NAME],
  ].filter((value) => typeof value === 'string' && value.length);
  return candidates.some((value) => safeEqual(value, config.token));
}

/** Blocks DNS-rebinding attacks: Host must be a name this server answers to. */
function hostAllowed(req) {
  const host = String(req.headers.host || '').toLowerCase();
  if (!host) return true; // HTTP/1.0 or non-browser client
  const hostname = host.replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  const allowed = new Set([
    'localhost',
    '127.0.0.1',
    '::1',
    os.hostname().toLowerCase(),
    ...config.allowedHosts,
  ]);
  if (config.host !== '0.0.0.0') {
    allowed.add(config.host.toLowerCase());
  } else {
    for (const list of Object.values(os.networkInterfaces())) {
      for (const iface of list || []) if (iface.address) allowed.add(iface.address.toLowerCase());
    }
  }
  return allowed.has(hostname);
}

function hostGuard(req, res, next) {
  if (!hostAllowed(req)) {
    return res.status(403).json({ error: 'host not allowed - add it with TERMIDE_ALLOWED_HOSTS' });
  }
  next();
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  "connect-src 'self' ws: wss:",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

function securityHeaders(req, res, next) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), usb=(), payment=(), magnetometer=(), gyroscope=()'
  );
  next();
}

function rateLimit({ windowMs, max, name }) {
  const hits = new Map();
  const timer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, entry] of hits) if (entry.start < cutoff) hits.delete(key);
  }, windowMs);
  timer.unref();
  return (req, res, next) => {
    const key = req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || now - entry.start > windowMs) {
      entry = { start: now, count: 0 };
      hits.set(key, entry);
    }
    entry.count++;
    if (entry.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((entry.start + windowMs - now) / 1000)));
      return res.status(429).json({ error: `rate limit exceeded (${name})` });
    }
    next();
  };
}

function apiGuard(req, res, next) {
  const isAuth = req.path === '/auth';
  if (!isAuth && !tokenAllowed(req)) {
    return res.status(401).json({ error: 'invalid or missing token', locked: true });
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !originAllowed(req)) {
    return res.status(403).json({ error: 'cross-origin request blocked' });
  }
  next();
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(hostGuard);
  app.use(securityHeaders);
  app.use(express.json({ limit: '6mb' }));

  app.use('/api', rateLimit({ windowMs: 60000, max: 600, name: 'api' }));
  app.use('/api', apiGuard);

  // Serve obfuscated frontend bundles in release builds.
  app.use('/js/', (req, res, next) => {
    const distPath = path.join(PUBLIC_DIR, 'js', '.dist', path.basename(req.url));
    if (/\.js$/.test(req.url) && fs.existsSync(distPath)) {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      return fs.createReadStream(distPath).on('error', next).pipe(res);
    }
    next();
  });

  app.post('/api/auth', rateLimit({ windowMs: 60000, max: 10, name: 'auth' }), (req, res) => {
    if (!config.token) return res.json({ ok: true, tokenRequired: false });
    const token = String(req.body?.token || '');
    if (!token || !safeEqual(token, config.token)) {
      return res.status(401).json({ error: 'invalid token' });
    }
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${AUTH_COOKIE_MAX_AGE}`
    );
    res.json({ ok: true });
  });

  app.delete('/api/auth', (req, res) => {
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
    res.json({ ok: true });
  });

  app.get('/api/info', async (req, res) => {
    res.json({
      app: 'TermIDE',
      version: config.version,
      root: config.root,
      platform: process.platform,
      arch: process.arch,
      hostname: os.hostname(),
      terminals: ptyManager.availablePresets(),
      git: await git.isRepo(),
      agents: ai.agents(),
      tokenRequired: Boolean(config.token),
      rooted: detectRoot(),
    });
  });

  // ---- files ----
  app.get('/api/files/list', async (req, res) => {
    res.json(await files.listDir(String(req.query.path || '')));
  });
  app.get('/api/files/read', async (req, res) => {
    res.json(await files.readFile(String(req.query.path || '')));
  });
  app.post('/api/files/write', async (req, res) => {
    const { path: p, content } = req.body || {};
    res.json(await files.writeFile(String(p || ''), content));
  });
  app.post('/api/files/mkdir', async (req, res) => {
    res.json(await files.mkdir(String(req.body?.path || '')));
  });
  app.post('/api/files/rename', async (req, res) => {
    res.json(await files.rename(String(req.body?.from || ''), String(req.body?.to || '')));
  });
  app.post('/api/files/delete', async (req, res) => {
    res.json(await files.remove(String(req.body?.path || '')));
  });

  // Raw bytes: used for previews (images, media) and downloads.
  // Anything that is not a known-safe media type is forced to download so a
  // workspace file can never execute as a same-origin page.
  app.get('/api/files/raw', async (req, res, next) => {
    try {
      const abs = files.safePath(String(req.query.path || ''));
      const stat = await fsp.stat(abs);
      if (!stat.isFile()) throw new files.HttpError(400, 'not a file');
      const ext = path.extname(abs).slice(1).toLowerCase();
      const inlineType = req.query.download ? null : INLINE_TYPES[ext];
      const name = path.basename(abs).replace(/["\\\r\n]/g, '');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:");
      res.setHeader('Content-Disposition', `${inlineType ? 'inline' : 'attachment'}; filename="${name}"`);
      res.setHeader('Content-Type', inlineType || 'application/octet-stream');
      res.setHeader('Content-Length', stat.size);
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(abs).on('error', next).pipe(res);
    } catch (err) {
      next(err);
    }
  });

  // Upload one file as raw bytes with its name in x-filename.
  app.post('/api/files/upload', express.raw({ type: 'application/octet-stream', limit: '50mb' }), async (req, res) => {
    const dir = String(req.query.path || '').replace(/\/+$/, '');
    const name = path
      .basename(String(req.headers['x-filename'] || ''))
      .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_')
      .trim()
      .slice(0, 200);
    if (!name || name === '.' || name === '..') throw new files.HttpError(400, 'valid x-filename header required');
    const target = dir ? `${dir}/${name}` : name;
    res.json(await files.writeBuffer(target, req.body));
  });
  app.get('/api/files/search', async (req, res) => {
    res.json(await files.search(String(req.query.q || '')));
  });

  // ---- git ----
  app.get('/api/git/status', async (req, res) => res.json(await git.status()));
  app.get('/api/git/diff', async (req, res) => {
    res.json({ diff: await git.diff(req.query.path ? String(req.query.path) : null, req.query.staged === '1') });
  });
  app.post('/api/git/stage', async (req, res) => res.json(await git.stage(req.body?.paths)));
  app.post('/api/git/unstage', async (req, res) => res.json(await git.unstage(req.body?.paths)));
  app.post('/api/git/discard', async (req, res) => res.json(await git.discard(req.body?.paths)));
  app.post('/api/git/commit', async (req, res) => res.json(await git.commit(String(req.body?.message || ''))));
  app.get('/api/git/branches', async (req, res) => res.json(await git.branches()));
  app.post('/api/git/checkout', async (req, res) => {
    res.json(await git.checkout(String(req.body?.branch || ''), Boolean(req.body?.create)));
  });
  app.post('/api/git/pull', async (req, res) => res.json(await git.pull()));
  app.post('/api/git/push', async (req, res) => res.json(await git.push()));
  app.get('/api/git/log', async (req, res) => res.json(await git.log()));
  app.post('/api/git/init', async (req, res) => res.json(await git.init()));

  // ---- AI agents ----
  app.get('/api/ai/agents', (req, res) => res.json(ai.agents()));
  app.post('/api/ai/config', (req, res) => res.json(ai.saveAgents(req.body?.agents)));
  app.post('/api/ai/run', (req, res) => {
    const { agent, prompt } = req.body || {};
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const send = (event, data) => {
      if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    send('start', { agent, cwd: config.root });
    let child;
    try {
      child = ai.run({
        agent,
        prompt,
        onChunk: (text) => send('chunk', { text }),
        onDone: (result) => {
          send('done', result);
          res.end();
        },
      });
    } catch (err) {
      send('error', { message: err.message });
      res.end();
      return;
    }
    res.on('close', () => {
      if (res.writableEnded) return; // normal completion, not an abort
      try {
        child.kill('SIGTERM');
      } catch {
        /* already gone */
      }
    });
  });

  app.use(
    express.static(PUBLIC_DIR, {
      index: 'index.html',
      setHeaders(res, filePath) {
        if (filePath.endsWith('sw.js') || filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        } else if (filePath.includes(`${path.sep}vendor${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    })
  );

  // SPA fallback for everything that is not an API call.
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: err.message || 'internal error' });
  });

  return app;
}

function attachTerminalWs(server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws/pty') {
      socket.destroy();
      return;
    }
    if (!tokenAllowed(req, url) || !originAllowed(req) || !hostAllowed(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, url);
    });
  });

  wss.on('connection', (ws, req, url) => {
    let session;
    try {
      session = ptyManager.createSession({
        kind: url.searchParams.get('kind') || 'shell',
        cols: Number(url.searchParams.get('cols')) || 80,
        rows: Number(url.searchParams.get('rows')) || 24,
        cwd: url.searchParams.get('cwd') || '',
      });
    } catch (err) {
      ws.send(JSON.stringify({ type: 'error', message: err.message }));
      ws.close();
      return;
    }

    const { id, pty, label } = session;
    ws.send(JSON.stringify({ type: 'ready', id, title: label, preset: session.kind }));

    const onData = (data) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'output', data }));
    };
    pty.onData(onData);
    pty.onExit(({ exitCode, signal }) => {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify({ type: 'exit', code: exitCode, signal }));
        ws.close();
      }
    });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg.type === 'input' && typeof msg.data === 'string') {
        pty.write(msg.data);
      } else if (msg.type === 'resize') {
        const cols = Math.max(10, Math.min(400, Number(msg.cols) || 80));
        const rows = Math.max(4, Math.min(200, Number(msg.rows) || 24));
        try {
          pty.resize(cols, rows);
        } catch {
          /* pty already gone */
        }
      } else if (msg.type === 'kill') {
        ptyManager.killSession(id);
      }
    });

    ws.on('close', () => ptyManager.killSession(id));
    ws.on('error', () => ptyManager.killSession(id));
  });
}

function start(options = {}) {
  if (options.port) config.port = options.port;
  if (options.host) config.host = options.host;
  if (options.root) config.reloadRoot(options.root);
  if (options.token !== undefined) config.token = options.token;
  if (options.license) config.license = options.license;

  // License activation (closed-source protection).
  if (!license.hasLicense()) {
    const result = license.validateLicense(config.license);
    if (!result.ok) {
      console.error(`License error: ${result.reason}`);
      console.error('Run: termide --license XXXXXXXX-XXXXXXXX-XXXXXXXX');
      process.exit(1);
    }
  }

  // Code integrity verification (anti-tamper).
  verifyIntegrity();

  const app = createApp();
  const server = http.createServer(app);
  attachTerminalWs(server);

  server.listen(config.port, config.host, () => {
    const shown = config.host === '0.0.0.0' ? '127.0.0.1' : config.host;
    console.log(`TermIDE ${config.version} running at http://${shown}:${config.port}`);
    console.log(`Workspace: ${config.root}`);
    if (config.host === '0.0.0.0') {
      for (const list of Object.values(os.networkInterfaces())) {
        for (const iface of list || []) {
          if (iface.family === 'IPv4' && !iface.internal) {
            console.log(`  also reachable at http://${iface.address}:${config.port}`);
          }
        }
      }
    }
    if (config.token) console.log('Token protection is ON.');
  });

  const shutdown = () => {
    ptyManager.killAll();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return server;
}

if (require.main === module) start();
module.exports = { start, createApp };
