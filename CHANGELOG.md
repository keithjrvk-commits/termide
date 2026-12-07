# Changelog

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
