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

const browserSource = fs.readFileSync(path.join(root, 'static', 'app.js'), 'utf8');
const withoutImports = browserSource.replace(/^\s*import\s+.+?;\s*$/gm, '');
try {
  new vm.Script(withoutImports, { filename: 'static/app.js' });
} catch (error) {
  console.error(error);
  process.exit(1);
}
console.log('JavaScript syntax checks passed.');
