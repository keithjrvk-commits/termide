# TermIDE

Closed-source mobile IDE for Android/Termux. Code editor, integrated AI chat, built-in Git client, and full Termux terminal access for on-the-go development.

Proprietary software. Not open source. Do not redistribute.

## Features
- File browser with search across file names and contents
- Code editor (CodeMirror) with tabs, syntax highlighting, search & replace, bracket matching
- Real PTY terminals (xterm.js) with opencode, codex, claude presets
- Git panel: status, diffs, stage/unstage/discard, commit, branches, pull/push
- AI chat streaming from local CLI agents
- Installable PWA, responsive UI, command palette (Ctrl+K)
- License-key activation and tamper protection

## Install (Termux)

```bash
pkg update
pkg install nodejs-lts python clang make git

# Obtain the installer package from your licensed copy and run:
npm install termide-x.x.x.tgz
npm install -g termide

termide --root ~/projects --license KEY
```

## License

TermIDE is proprietary software. A license key is required to run it. See LICENSE.md for restrictions: no reverse engineering, no modification, no public redistribution.

## Security

- Host validation (DNS rebinding protection)
- Strict Content-Security-Policy and security headers
- HttpOnly cookie token authentication
- Rate limiting on API and auth endpoints
- Sandboxed raw file serving; workspace path sandbox
- Token stripped from child processes
- Code integrity verification at startup
- License key validation
