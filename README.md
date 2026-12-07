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

Environment variables: `TERMIDE_PORT`, `TERMIDE_HOST`, `TERMIDE_ROOT`, `TERMIDE_TOKEN`.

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

TermIDE listens on `127.0.0.1` by default, so only apps on the phone can reach it.
If you bind to `0.0.0.0` (LAN), set a token:

```bash
termide --host 0.0.0.0 --token "$(head -c 12 /dev/urandom | base64)"
```

Cross-origin requests and browser pages from other origins are rejected, and file
operations are confined to the workspace root.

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
