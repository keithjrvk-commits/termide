#!/usr/bin/env node
/**
 * Obfuscates the TermIDE frontend JavaScript for release.
 * Outputs minified, obfuscated bundles into public/js/.dist/
 * The server serves .dist versions automatically when present.
 */
const fs = require('fs');
const path = require('path');
const { minify } = require('terser');

const root = path.resolve(__dirname, '..');
const srcDir = path.join(root, 'public', 'js');
const outDir = path.join(root, 'public', 'js', '.dist');

const entries = [
  'api.js',
  'editor.js',
  'files.js',
  'terminal.js',
  'git.js',
  'chat.js',
  'settings.js',
  'setup.js',
  'palette.js',
  'app.js',
];

async function obfuscate(code) {
  const result = await minify(code, {
    mangle: { toplevel: true },
    compress: {
      dead_code: true,
      drop_console: true,
      drop_debugger: true,
      passes: 3,
    },
    format: { comments: false, indent_level: 0 },
  });
  if (!result.code) throw new Error(result.error || 'empty output');
  return result.code;
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  let count = 0;
  for (const entry of entries) {
    const inPath = path.join(srcDir, entry);
    if (!fs.existsSync(inPath)) continue;
    try {
      const code = fs.readFileSync(inPath, 'utf8');
      const out = await obfuscate(code);
      fs.writeFileSync(path.join(outDir, entry), out);
      count++;
    } catch (err) {
      console.error(`Obfuscation failed for ${entry}: ${err.message}`);
    }
  }
  console.log(`Obfuscated ${count} frontend files into public/js/.dist/`);
}

main();
