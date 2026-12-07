# Changelog

## 0.5.1 - 2026-12-07

- Antigravity: rewired to the real `agy` CLI (not `antigravity`); print mode
  (`agy -p {prompt}`), per-agent `--model`, terminal preset runs `agy`.
- Packaged release artifacts (npm tarball + source/bundle zips + checksums).

## 0.5.0 - 2026-12-07

- **Full visual redesign**: refined dark + light themes, real shadows, gradients,
  smoother motion, better typography, responsive grid layout, mobile tuning.
- **Onboarding**: first-run welcome screen.
- **AI setup sheet**: per-agent status, install commands + docs, **model picker**
  (real `opencode models` list where available, free-text model elsewhere),
  provider API keys as environment variables, saved per agent.
- Per-agent command templates support `{model}`; chosen model passed via
  `--model` / `-m` for opencode, Codex and Claude.
- Theme toggle (dark / light).

## 0.4.0 - 2026-12-07

- Free to use: no license-key activation.
- Proprietary (not open source) license; repository is public.
- Tamper detection: SHA-256 integrity manifest, warns on start if modified.
- Frontend obfuscation (mangled/minified bundles served in release builds).
- Root/jailbreak detection reported in server info.

## 0.3.0 - 2026-12-07

- Responsive layout: permanent file sidebar on tablets/desktop, landscape tuning,
  safe-area support and reduced-motion handling.
- Command palette (`Ctrl/Cmd+K`) for tabs, actions and file jump.
- Editor: search & replace dialog, bracket matching, auto-closing brackets and
  active-line highlight.
- Security hardening: Host validation (DNS rebinding), strict CSP and security
  headers, HttpOnly cookie auth (token no longer stored in JS), rate limiting,
  sandboxed raw file serving, symlink-aware workspace sandbox, and the token is
  stripped from child shells/agents.
- One-time token migration from the URL or old localStorage into the secure cookie.
- Terminal resizing is clamped to sane bounds.

## 0.2.0 - 2026-12-07

- File upload from phone storage and file download from the file browser.
- Image previews (PNG, JPEG, GIF, WebP, SVG, ...) instead of opening them as text.
- Git diff sheet can toggle between staged and unstaged changes.
- "Commit & push" shortcut when the branch has an upstream.
- AI chat history survives reloads, answers can be copied, and runs are stored locally.
- Editor and terminal font sizes are configurable in Settings.
- Token is also kept in a cookie so image previews and download links authenticate.

## 0.1.0 - 2026-12-07

- First release: mobile-first web IDE for Android/Termux.
- File browser with file/content search, create, rename and delete.
- CodeMirror editor with tabs and syntax highlighting.
- Real PTY terminals (node-pty + xterm.js) with opencode, Codex, Claude and
  Antigravity presets.
- Git panel: status, diffs, stage/unstage/discard, commit, branches, pull/push.
- AI chat with streaming agent output and editable command templates.
- Installable PWA with offline app shell.
