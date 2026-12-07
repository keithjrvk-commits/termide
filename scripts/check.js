#!/usr/bin/env node
/** Syntax-checks every JavaScript file in the project with `node --check`. */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const targets = ['server.js', 'bin', 'src', 'public/js', 'scripts'];
const files = [];

function walk(target) {
  const abs = path.join(root, target);
  if (!fs.existsSync(abs)) return;
  const stat = fs.statSync(abs);
  if (stat.isFile()) {
    if (abs.endsWith('.js')) files.push(abs);
    return;
  }
  for (const entry of fs.readdirSync(abs)) {
    if (entry === 'node_modules') continue;
    walk(path.join(target, entry));
  }
}

for (const target of targets) walk(target);

let failed = 0;
for (const file of files.sort()) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    failed++;
    console.error(`\u2717 ${path.relative(root, file)}`);
    console.error(String(err.stderr || err.message).split('\n').slice(0, 8).join('\n'));
  }
}
if (failed) {
  console.error(`\n${failed} file(s) failed.`);
  process.exit(1);
}
console.log(`\u2713 ${files.length} JavaScript files OK`);
