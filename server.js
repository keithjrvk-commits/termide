#!/usr/bin/env node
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

const PUBLIC_DIR = path.join(__dirname, 'public');

function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser client (curl, scripts)
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function tokenAllowed(req, url) {
  if (!config.token) return true;
  const fromQuery = url ? url.searchParams.get('token') : null;
  const fromHeader = req.headers['x-termide-token'];
  const fromCookie = (req.headers.cookie || '')
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith('termide_token='));
  const cookieValue = fromCookie ? decodeURIComponent(fromCookie.split('=').slice(1).join('=')) : null;
  return [fromQuery, fromHeader, cookieValue].includes(config.token);
}

function apiGuard(req, res, next) {
  if (!tokenAllowed(req)) return res.status(401).json({ error: 'invalid or missing token' });
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !originAllowed(req)) {
    return res.status(403).json({ error: 'cross-origin request blocked' });
  }
  next();
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '6mb' }));

  app.use('/api', apiGuard);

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

  // Raw bytes: used for previews (images) and downloads.
  app.get('/api/files/raw', async (req, res, next) => {
    try {
      const abs = files.safePath(String(req.query.path || ''));
      const stat = await fsp.stat(abs);
      if (!stat.isFile()) throw new files.HttpError(400, 'not a file');
      res.setHeader('Cache-Control', 'no-store');
      if (req.query.download) {
        const name = path.basename(abs).replace(/["\\\r\n]/g, '');
        res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
      }
      res.sendFile(abs, { dotfiles: 'allow' }, (err) => err && next(err));
    } catch (err) {
      next(err);
    }
  });

  // Upload one file as raw bytes with its name in x-filename.
  app.post('/api/files/upload', express.raw({ type: 'application/octet-stream', limit: '50mb' }), async (req, res) => {
    const dir = String(req.query.path || '').replace(/\/+$/, '');
    const name = path.basename(String(req.headers['x-filename'] || '')).trim();
    if (!name) throw new files.HttpError(400, 'x-filename header required');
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
    if (!tokenAllowed(req, url) || !originAllowed(req)) {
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

  const app = createApp();
  const server = http.createServer(app);
  attachTerminalWs(server);

  server.listen(config.port, config.host, () => {
    const shown = config.host === '0.0.0.0' ? '127.0.0.1' : config.host;
    console.log(`TermIDE ${config.version} running at http://${shown}:${config.port}`);
    console.log(`Workspace: ${config.root}`);
    if (config.host === '0.0.0.0') console.log('Reachable from your LAN at this port.');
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
