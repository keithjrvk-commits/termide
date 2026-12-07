# TermIDE

A mobile IDE for Android/Termux: code editor, integrated AI chat, built-in Git client, and full Termux terminal access for on-the-go development.

Free to use. Not open source - see [LICENSE.md](LICENSE.md).

## Features
- File browser with search across file names and contents, upload, download and image previews
- Code editor with tabs, syntax highlighting, search & replace, bracket matching
- Real terminal sessions with opencode, codex, claude presets
- Git panel: status, diffs, stage/unstage, commit, branches, pull/push
- AI chat with streaming agent output
- Installable PWA, responsive layout, command palette (Ctrl+K)
- Light & dark themes, onboarding, AI model & provider setup

## Install (Termux)

```bash
pkg update
pkg install nodejs-lts python clang make git

git clone https://github.com/keithjrvk-commits/termide
cd termide
npm install
npm install -g .

termide --root ~/projects
```

`npm install` compiles `node-pty` for your device, which is why `clang`, `make`
and `python` are needed the first time.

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

Open `http://127.0.0.1:4269` in Chrome on the phone, then use the browser menu
and choose **Add to Home screen** to install it as an app.

Environment variables: `TERMIDE_PORT`, `TERMIDE_HOST`, `TERMIDE_ROOT`,
`TERMIDE_TOKEN`, `TERMIDE_ALLOWED_HOSTS`.

### AI agents

The AI panel runs one command per message. Templates live in **Settings** and
use `{prompt}` for your message. The defaults are:

| Agent       | Command                                           |
| ----------- | ------------------------------------------------- |
| opencode    | `opencode run --auto {prompt}`                    |
| Codex       | `codex exec -s workspace-write {prompt}`           |
| Claude      | `claude -p --permission-mode acceptEdits {prompt}` |
| Antigravity | `antigravity {prompt}`                            |

Change them to match your CLIs, or add flags such as `--continue`/`-c` to keep
context between messages. Settings are stored in `~/.termide/config.json`.

## Security

- Localhost by default; optional token protection with an HttpOnly cookie
- Host validation (DNS-rebinding protection) and strict CSP headers
- Rate limiting; sandboxed file serving; workspace path sandbox
- Optional integrity check that warns if the build was modified

If you bind to `0.0.0.0` (LAN), set a token:

```bash
termide --host 0.0.0.0 --token "$(head -c 12 /dev/urandom | base64)"
```

## License

Proprietary, free to use. Not open source. See LICENSE.md.
