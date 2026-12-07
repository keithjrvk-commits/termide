#!/usr/bin/env node
/**
 * Generates integrity.json: SHA-256 hashes of all critical source files.
 * Run this after every release build before packaging:
 *   node scripts/integrity.js
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const manifestPath = path.join(root, 'integrity.json');

const includeGlobs = [
  'server.js',
  'bin/termide.js',
  'src/**/*.js',
  'public/js/**/*.js',
  'public/js/.dist/**',
  'public/vendor/codemirror/**/*.js',
  'public/vendor/codemirror/**/*.css',
  'public/vendor/xterm/**/*.js',
  'public/vendor/xterm/**/*.css',
  'public/app.css',
  'public/index.html',
  'public/manifest.webmanifest',
  'public/sw.js',
];

function walk(dir, relBase, out) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    const rel = path.join(relBase, entry.name);
    if (entry.isDirectory()) {
      walk(abs, rel, out);
    } else {
      out.push(rel);
    }
  }
}

const files = [];
for (const pattern of includeGlobs) {
  // Simple glob support: ** matches any depth.
  if (pattern.includes('**')) {
    const [dirPart] = pattern.split('/**');
    const dir = path.join(root, dirPart);
    walk(dir, dirPart, files);
  } else {
    const abs = path.join(root, pattern);
    if (fs.existsSync(abs)) files.push(pattern);
  }
}

const manifest = {};
for (const rel of files.sort()) {
  const abs = path.join(root, rel);
  const hash = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
  manifest[rel.replace(/\\/g, '/')] = hash;
}

fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`Wrote ${manifestPath} with ${Object.keys(manifest).length} files.`);
