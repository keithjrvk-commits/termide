#!/usr/bin/env node
/**
 * Copies the browser libraries (CodeMirror 5, xterm.js) from node_modules
 * into public/vendor so the app runs with no bundler and works offline.
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const copies = [
  ['codemirror/lib/codemirror.js', 'codemirror/codemirror.js'],
  ['codemirror/lib/codemirror.css', 'codemirror/codemirror.css'],
  ['codemirror/addon/mode/simple.js', 'codemirror/simple.js'],
  ['codemirror/addon/dialog/dialog.js', 'codemirror/dialog.js'],
  ['codemirror/addon/dialog/dialog.css', 'codemirror/dialog.css'],
  ['codemirror/addon/search/search.js', 'codemirror/search.js'],
  ['codemirror/addon/search/searchcursor.js', 'codemirror/searchcursor.js'],
  ['codemirror/addon/edit/matchbrackets.js', 'codemirror/matchbrackets.js'],
  ['codemirror/addon/edit/closebrackets.js', 'codemirror/closebrackets.js'],
  ['codemirror/addon/selection/active-line.js', 'codemirror/active-line.js'],
  ['codemirror/mode/meta.js', 'codemirror/meta.js'],
  ['codemirror/mode/shell/shell.js', 'codemirror/shell.js'],
  ['codemirror/mode/javascript/javascript.js', 'codemirror/javascript.js'],
  ['codemirror/mode/python/python.js', 'codemirror/python.js'],
  ['codemirror/mode/markdown/markdown.js', 'codemirror/markdown.js'],
  ['codemirror/mode/css/css.js', 'codemirror/css.js'],
  ['codemirror/mode/xml/xml.js', 'codemirror/xml.js'],
  ['codemirror/mode/htmlmixed/htmlmixed.js', 'codemirror/htmlmixed.js'],
  ['codemirror/mode/yaml/yaml.js', 'codemirror/yaml.js'],
  ['codemirror/mode/go/go.js', 'codemirror/go.js'],
  ['codemirror/mode/rust/rust.js', 'codemirror/rust.js'],
  ['codemirror/mode/diff/diff.js', 'codemirror/diff.js'],
  ['codemirror/mode/sql/sql.js', 'codemirror/sql.js'],
  ['codemirror/mode/toml/toml.js', 'codemirror/toml.js'],
  ['codemirror/mode/dockerfile/dockerfile.js', 'codemirror/dockerfile.js'],
  ['@xterm/xterm/lib/xterm.js', 'xterm/xterm.js'],
  ['@xterm/xterm/css/xterm.css', 'xterm/xterm.css'],
  ['@xterm/addon-fit/lib/addon-fit.js', 'xterm/addon-fit.js'],
];

for (const [from, to] of copies) {
  const src = path.join(root, 'node_modules', from);
  const dst = path.join(root, 'public', 'vendor', to);
  if (!fs.existsSync(src)) {
    console.error(`missing: ${from} (run npm install)`);
    process.exitCode = 1;
    continue;
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  console.log(`vendored ${to}`);
}
