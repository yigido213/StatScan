// Build pinned OCR assets. Usage: node tools/vendor-ocr.cjs <asset directory>
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { gzipSync } = require('node:zlib');

const scratch = path.resolve(process.argv[2]);
const packages = path.join(scratch, 'node_modules');
const assetDir = path.resolve(__dirname, '../app/ocr');
fs.mkdirSync(assetDir, { recursive: true });
const packagePath = (name, ...parts) => path.join(packages, name, ...parts);
const license = (name, filename = 'LICENSE') => fs.readFileSync(packagePath(name, filename), 'utf8');
const version = (name) => JSON.parse(fs.readFileSync(packagePath(name, 'package.json'), 'utf8')).version;

const modelCommit = 'e12c65a915945e4c28e237a9b52bc4a8f39a0cec';
const modelHashes = {
  eng: '8280aed0782fe27257a68ea10fe7ef324ca0f8d85bd2fd145d1c2b560bcb66ba',
  tur: 'e0c3338dc17503dc7d335a507c9ae01b2b46cfd07561171e1e1ac55d85e8e438'
};
const splitAt = 6 * 1024 * 1024; // Base64 characters per file, below the updater limit.
for (const [code, expectedHash] of Object.entries(modelHashes)) {
  const raw = fs.readFileSync(path.join(scratch, code + '.traineddata'));
  if (createHash('sha256').update(raw).digest('hex') !== expectedHash) throw Error('Unexpected model: ' + code);
  const encoded = gzipSync(raw, { level: 9 }).toString('base64');
  for (let offset = 0, part = 1; offset < encoded.length; offset += splitAt, part++) {
    const text = encoded.slice(offset, offset + splitAt).match(/.{1,120}/g).join('\n');
    fs.writeFileSync(path.join(assetDir, code + '-' + part + '.txt'), text + '\n');
  }
}

for (const name of ['tesseract.js', 'tesseract.js-core']) {
  if (version(name) !== '7.0.0') throw Error('Unexpected package version: ' + name);
}
fs.copyFileSync(packagePath('tesseract.js-core', 'tesseract-core-lstm.wasm.js'), path.join(assetDir, 'core.js'));
require(packagePath('esbuild')).buildSync({
  stdin: {
    contents: [
      "const { parentPort } = require('node:worker_threads');",
      "const { gunzipSync } = require('node:zlib');",
      "const api = require('./src/worker-script');",
      "api.setAdapter({ getCore: () => require('./core.js'), gunzip: gunzipSync });",
      "parentPort.on('message', packet => api.dispatchHandlers(packet, result => parentPort.postMessage(result)));"
    ].join('\n'),
    resolveDir: packagePath('tesseract.js'),
    sourcefile: 'offline-ocr-entry.js'
  },
  outfile: path.join(assetDir, 'worker.js'),
  external: ['./core.js'],
  bundle: true,
  platform: 'node',
  minify: true,
  legalComments: 'eof'
});
const notices = [
  'Kovan OCR third-party notices. Tesseract.js and tesseract.js-core are used locally in a worker; the adapter is Kovan code.',
  'tessdata_best models eng and tur, revision ' + modelCommit + '\n' + fs.readFileSync(path.join(scratch, 'LICENSE'), 'utf8'),
  'Tesseract.js 7.0.0\n' + license('tesseract.js', 'LICENSE.md'),
  'tesseract.js-core 7.0.0\n' + license('tesseract.js-core'),
  'regenerator-runtime ' + version('regenerator-runtime') + '\n' + license('regenerator-runtime'),
  'is-url ' + version('is-url') + '\n' + license('is-url', 'LICENSE-MIT')
];
fs.writeFileSync(path.join(assetDir, 'NOTICES.txt'), notices.join('\n\n'));
