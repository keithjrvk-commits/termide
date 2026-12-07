/* TermIDE service worker: app shell offline, API always live. */
const CACHE = 'termide-shell-v3';
const ASSETS = [
  '/',
  '/index.html',
  '/app.css',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/vendor/codemirror/codemirror.js',
  '/vendor/codemirror/codemirror.css',
  '/vendor/codemirror/simple.js',
  '/vendor/codemirror/dialog.js',
  '/vendor/codemirror/dialog.css',
  '/vendor/codemirror/search.js',
  '/vendor/codemirror/searchcursor.js',
  '/vendor/codemirror/matchbrackets.js',
  '/vendor/codemirror/closebrackets.js',
  '/vendor/codemirror/active-line.js',
  '/vendor/codemirror/meta.js',
  '/vendor/codemirror/shell.js',
  '/vendor/codemirror/javascript.js',
  '/vendor/codemirror/python.js',
  '/vendor/codemirror/markdown.js',
  '/vendor/codemirror/css.js',
  '/vendor/codemirror/xml.js',
  '/vendor/codemirror/htmlmixed.js',
  '/vendor/codemirror/yaml.js',
  '/vendor/codemirror/go.js',
  '/vendor/codemirror/rust.js',
  '/vendor/codemirror/diff.js',
  '/vendor/codemirror/sql.js',
  '/vendor/codemirror/toml.js',
  '/vendor/codemirror/dockerfile.js',
  '/vendor/xterm/xterm.js',
  '/vendor/xterm/xterm.css',
  '/vendor/xterm/addon-fit.js',
  '/js/api.js',
  '/js/editor.js',
  '/js/files.js',
  '/js/terminal.js',
  '/js/git.js',
  '/js/chat.js',
  '/js/settings.js',
  '/js/setup.js',
  '/js/palette.js',
  '/js/app.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws/')) return;

  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put('/index.html', copy));
          return res;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then(
      (hit) =>
        hit ||
        fetch(event.request).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(event.request, copy));
          }
          return res;
        })
    )
  );
});
