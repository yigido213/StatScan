// Usage: node tools/vendor-qr.cjs <directory with pinned npm packages>
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const packages = path.join(path.resolve(process.argv[2]), 'node_modules');
const root = path.resolve(__dirname, '..');
const dependencies = [
  ['jsqr', '1.4.0', 'LICENSE'],
  ['qrcode', '1.5.4', 'license'],
  ['dijkstrajs', '1.0.3', 'LICENSE.md']
];
const notices = dependencies.map(([name, expected, license]) => {
  const dir = path.join(packages, name);
  const { version } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  if (version !== expected) throw Error('Unexpected package version: ' + name + ' ' + version);
  return name + ' ' + version + '\n' + fs.readFileSync(path.join(dir, license), 'utf8');
});
require(path.join(packages, 'esbuild')).buildSync({
  stdin: {
    contents: "export { default as read } from 'jsqr';\nexport { create as create } from 'qrcode/lib/core/qrcode.js';",
    resolveDir: path.dirname(packages),
    sourcefile: 'offline-qr-entry.js'
  },
  outfile: path.join(root, 'src/engine/109-qr-vendor.js'),
  banner: { js: '// Bundled by tools/vendor-qr.cjs. See app/qr-notices.txt for licenses.' },
  bundle: true,
  platform: 'browser',
  format: 'iife',
  globalName: 'qrVendor',
  legalComments: 'eof',
  minify: true
});
fs.writeFileSync(path.join(root, 'app/qr-notices.txt'), notices.join('\n\n'));
