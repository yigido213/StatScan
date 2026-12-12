'use strict';

const fs = require('node:fs/promises');
const { createWriteStream } = require('node:fs');
const { execFile } = require('node:child_process');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { promisify } = require('node:util');

const RELEASE = '26.1';
const ARCHIVE = 'arasan26.1.zip';
const ARCHIVE_SIZE = 29832657;
const ARCHIVE_HASH = '57af9ca4d8a9f57662421c1b54652b246b02cce011f9e2ed26c2252813420690';
const BINARY = 'arasanx-64.exe';
const FILES = {
  [BINARY]: '9415f482edcbfbb4c024a8b8d59c425cfee926a9d25a933c3d1e003df24805ad',
  'arasanv8-20261005.nnue': '1f98bc6c1ac615646d66d409e138225c56765ad0c1065f1ce20a22a56c631927',
  LICENSE: 'a43e6f9323213a0e825ab02ec3be83c244407b901b376baa3a01655447af2a9a',
};
const CONFIG = [
  'uci',
  'setoption name OwnBook value false',
  'setoption name UCI_Elo value 2450',
  'setoption name UCI_LimitStrength value true',
  'isready',
].join('\n') + '\n';

const directoryFor = directory => path.resolve(directory, 'arasan-' + RELEASE);
const digest = data => createHash('sha256').update(data).digest('hex');

async function correctFile(file, expected) {
  const info = await fs.lstat(file).catch(() => null);
  if (!info?.isFile() || info.size > ARCHIVE_SIZE * 2) return false;
  return digest(await fs.readFile(file)) === expected;
}

async function downloadArchive(file) {
  const urls = [
    'https://github.com/jdart1/arasan-chess/releases/download/v' + RELEASE + '/' + ARCHIVE,
    'https://arasanchess.org/' + ARCHIVE,
  ];
  for (const url of urls) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(85000) });
      if (!response.ok || !response.body) throw new Error('download failed');
      let size = 0;
      const bounded = new Transform({
        transform(chunk, _encoding, callback) {
          size += chunk.length;
          callback(size > ARCHIVE_SIZE ? new Error('archive exceeds expected size') : null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(response.body), bounded, createWriteStream(file, { flags: 'w' }));
      if (size === ARCHIVE_SIZE && await correctFile(file, ARCHIVE_HASH)) return;
    } catch { /* The second official download serves the same pinned archive. */ }
  }
  throw new Error('Arasan paketi indirilemedi veya doğrulanamadı.');
}

async function prepareArasan(directory) {
  if (process.platform !== 'win32' || !['x64', 'arm64'].includes(process.arch) || !process.env.SystemRoot) {
    throw new Error('Arasan 2450 modu 64 bit Windows gerektiriyor.');
  }
  const folder = directoryFor(directory);
  await fs.mkdir(folder, { recursive: true });
  const files = Object.entries(FILES);
  const intact = await Promise.all(files.map(([name, hash]) => correctFile(path.join(folder, name), hash)));
  if (intact.every(Boolean)) return;

  const stage = await fs.mkdtemp(path.join(folder, 'staging-'));
  try {
    const archive = path.join(stage, ARCHIVE);
    await downloadArchive(archive);
    const tar = path.join(process.env.SystemRoot, 'System32', 'tar.exe');
    await promisify(execFile)(tar, ['-xf', archive, '-C', stage, ...Object.keys(FILES)],
      { timeout: 20000, windowsHide: true });
    const verified = await Promise.all(files.map(([name, hash]) => correctFile(path.join(stage, name), hash)));
    if (!verified.every(Boolean)) throw new Error('Arasan motor dosyaları doğrulanamadı.');
    for (const [name] of files) await fs.rename(path.join(stage, name), path.join(folder, name));
  } finally {
    await fs.rm(stage, { recursive: true, force: true });
  }
}

module.exports = { prepareArasan, directoryFor, BINARY, CONFIG };
