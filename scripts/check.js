'use strict';

const fs = require('node:fs');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const serverCheck = spawnSync(process.execPath, ['--check', path.join(root, 'server.js')], {
  cwd: root,
  stdio: 'inherit'
});
if (serverCheck.status !== 0) process.exit(serverCheck.status || 1);

for (const relativePath of ['static/app.js', 'static/control.js', 'static/microphone-core.js']) {
  const source = fs.readFileSync(path.join(root, relativePath), 'utf8');
  const withoutImports = source.replace(/^\s*import\s+.+?;\s*$/gm, '');
  try {
    new vm.Script(withoutImports, { filename: relativePath });
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
}
console.log('Server and browser JavaScript syntax checks passed.');
