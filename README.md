# TermIDE

A mobile-first web IDE for Android / Termux. It runs as a small local server on your
phone and gives you a full coding environment in the browser:

- **File browser** with search across file names and contents, create / rename / delete,
  upload from phone storage, download and image previews.
- **Code editor** (CodeMirror) with tabs, syntax highlighting for 15+ languages,
  unsaved-change tracking and adjustable font size.
- **Real terminal** (xterm.js + node-pty) with multiple tabs and one-tap presets for
  `opencode`, `codex`, `claude` and `antigravity` when they are installed.
- **Git panel**: status, per-file diffs, stage / unstage / discard, commit, branch
  switch and create, pull and push.
- **AI chat**: talks to your coding agents non-interactively and streams their answers
  into a chat UI. History survives reloads, answers can be copied, and command
  templates are configurable.
- **Installable PWA**: add it to your home screen and it opens like a native app,
  with the shell cached for offline use.
- **Command palette** (`Ctrl/Cmd+K`) for quick tab switching, actions and file jump.
- **Responsive**: bottom tab bar on phones, permanent file sidebar on tablets and
  desktops, tuned for landscape and safe-area insets.

Everything runs locally on your device. No accounts, no cloud, no telemetry.

## Install (Termux)

```bash
pkg update
pkg install nodejs-lts python clang make git

git clone https://github.com/keithjrvk-commits/termide
cd termide
npm install

# Optional: install the `termide` command globally
npm install -g .

termide --root ~/projects
```

`npm install` compiles `node-pty` for your device; that is why `clang`, `make` and
`python` are needed the first time.

If you want to browse shared storage, run `termux-setup-storage` once and point
TermIDE at `/sdcard` or a folder inside it.

## Usage

```bash
termide [options]

  -p, --port <port>    Port to listen on (default: 4269)
  -H, --host <host>    Host to bind (default: 127.0.0.1, use 0.0.0.0 for LAN)
  -r, --root <dir>     Workspace directory (default: current directory)
  -t, --token <token>  Require a token (also TERMIDE_TOKEN)
  -o, --open           Open the IDE in the default browser
  -h, --help           Show help
  -v, --version        Show version
```

Open `http://127.0.0.1:4269` in Chrome on the phone, then use the browser menu and
choose **Add to Home screen** to install it as an app.

Environment variables: `TERMIDE_PORT`, `TERMIDE_HOST`, `TERMIDE_ROOT`, `TERMIDE_TOKEN`,
`TERMIDE_ALLOWED_HOSTS` (comma-separated extra host names when you use a custom domain).

### AI agents

The AI panel runs one command per message. Templates live in **Settings** and use
`{prompt}` for your message. The defaults are:

| Agent       | Command                                         |
| ----------- | ----------------------------------------------- |
| opencode    | `opencode run --auto {prompt}`                  |
| Codex       | `codex exec -s workspace-write {prompt}`         |
| Claude      | `claude -p --permission-mode acceptEdits {prompt}` |
| Antigravity | `antigravity {prompt}`                          |

Change them to match your CLIs, add flags such as `--continue`/`-c` to keep context
between messages, or point an entry at your own script. Settings are stored in
`~/.termide/config.json`.

## Security

TermIDE is a local tool, so it is hardened rather than obfuscated:

- **Localhost by default** - it listens on `127.0.0.1`, so only apps on the phone
  can reach it.
- **Token protection** - with `--token` / `TERMIDE_TOKEN`, the token is exchanged
  for an `HttpOnly`, `SameSite=Strict` cookie. It is never stored in JavaScript
  storage, and the WS/API only accept it from the cookie, header or query.
- **DNS-rebinding protection** - the `Host` header must be a name this server
  actually answers to (`TERMIDE_ALLOWED_HOSTS` adds more).
- **Browser hardening** - strict Content-Security-Policy, `nosniff`,
  frame denial, no-referrer and a minimal Permissions-Policy.
- **Safe file serving** - workspace files are served with a sandbox CSP and
  unknown/dangerous types (HTML, JS, XML, ...) are forced to download, so a
  malicious file can never execute as a same-origin page. Only images, media,
  PDFs and fonts render inline.
- **Workspace sandbox** - every file operation is confined to the workspace
  root, including symlink resolution, and the access token is stripped from
  child shells and agents.
- **Rate limiting** on the API and on token attempts.

This app is open source and runs on hardware you own, so there is no DRM or
"anti-crack" layer - anyone holding the unlocked device can read its files.
The protections above defend against network attackers and sandbox escapes,
not the device owner. Use your phone lock screen, keep the server on localhost
or behind a token, and update it from this repository.

If you bind to `0.0.0.0` (LAN), always set a token:

```bash
termide --host 0.0.0.0 --token "$(head -c 12 /dev/urandom | base64)"
```

## How it works

```
server.js          Express app, REST API, WebSocket upgrade
src/config.js      Port / host / workspace / token configuration
src/files.js       Sandboxed file operations and search
src/git.js         Git commands (status, diff, stage, commit, branches, push/pull)
src/pty.js         PTY session manager (node-pty)
src/ai.js          AI agent command templates and streaming runner
public/            The PWA: HTML, CSS, vanilla JS, vendored CodeMirror + xterm
```

The frontend is plain JavaScript with no build step. `npm run vendor` copies the
browser libraries from `node_modules` into `public/vendor`.

## Development

```bash
npm start          # run the server
npm run check      # syntax-check every JS file
npm run vendor     # refresh vendored browser libraries
npm run icons      # regenerate the PWA icons
```

## License

MIT
