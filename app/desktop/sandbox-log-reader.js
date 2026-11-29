'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MiB = 1024 * 1024;
const LIMITS = Object.freeze({ 'events.ndjson': 2048 * MiB, 'result.json': 10 * MiB, 'status.json': 4096, 'panel-done.flag': 16 });
const CATEGORIES = new Set(['status', 'process', 'network', 'file', 'registry', 'behavior']);
const SOURCES = new Set(['bootstrap', 'sysmon', 'fakenet', 'procmon']);

const comparable = value => process.platform === 'win32' ? value.toLowerCase() : value;
const clean = (value, limit = 800) => typeof value === 'string'
  ? value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0, limit) : '';
const sameFile = (a, b) => a.dev === b.dev && a.ino === b.ino;

function readBounded(dir, name, offset = 0, chunkSize) {
  if (!Object.hasOwn(LIMITS, name) || !Number.isSafeInteger(offset) || offset < 0) throw new Error('Geçersiz Sandbox log isteği.');
  const folder = path.resolve(dir);
  const file = path.join(folder, name);
  const initialFolder = fs.lstatSync(folder, { bigint: true });
  if (!initialFolder.isDirectory() || comparable(fs.realpathSync.native(folder)) !== comparable(folder)) {
    throw new Error('Sandbox log dizini yönlendirilmiş.');
  }
  try {
    const before = fs.lstatSync(file, { bigint: true });
    if (!before.isFile() || before.nlink !== 1n || comparable(fs.realpathSync.native(file)) !== comparable(file)) {
      throw new Error('Sandbox log dosyası normal bir dosya değil.');
    }
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
      const opened = fs.fstatSync(fd, { bigint: true });
      const after = fs.lstatSync(file, { bigint: true });
      const currentFolder = fs.lstatSync(folder, { bigint: true });
      if (!opened.isFile() || opened.nlink !== 1n || !after.isFile() || !sameFile(before, opened) || !sameFile(after, opened) ||
          !sameFile(initialFolder, currentFolder) || comparable(fs.realpathSync.native(file)) !== comparable(file)) {
        throw new Error('Sandbox log dosyası okuma sırasında değişti.');
      }
      const cap = LIMITS[name];
      if (opened.size > BigInt(cap)) throw new Error('Sandbox logu boyut sınırını aştı.');
      const length = Math.min(Math.max(0, Number(opened.size) - offset), chunkSize ?? Math.min(cap, 10 * MiB));
      const data = Buffer.alloc(length);
      const bytes = length ? fs.readSync(fd, data, 0, length, offset) : 0;
      return data.subarray(0, bytes);
    } finally { fs.closeSync(fd); }
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EBUSY') return null;
    throw error;
  }
}

function cleanEvent(raw) {
  if (!raw || !CATEGORIES.has(raw.category) || !SOURCES.has(raw.source) || typeof raw.time !== 'string' || raw.time.length > 40) return null;
  const time = Date.parse(raw.time);
  const action = clean(raw.action, 80);
  if (!Number.isFinite(time) || !action) return null;
  const number = (value, max) => Number.isInteger(value) && value > 0 && value <= max ? value : 0;
  return {
    time: new Date(time).toISOString(), category: raw.category, source: raw.source, action,
    detail: clean(raw.detail, 1400), protocol: clean(raw.protocol, 12), image: clean(raw.image, 450), target: clean(raw.target, 550),
    host: clean(raw.host, 253), address: clean(raw.address, 64), sourceIP: clean(raw.sourceIP, 64),
    port: number(raw.port, 65535), sourcePort: number(raw.sourcePort, 65535),
    pid: number(raw.pid, 0xffffffff), parent: number(raw.parent, 0xffffffff), targetPid: number(raw.targetPid, 0xffffffff),
  };
}

function readEvents(dir, from) {
  const data = readBounded(dir, 'events.ndjson', from, 256 * 1024);
  if (!data?.length) return { rows: [], offset: from };
  const end = data.lastIndexOf(10);
  if (end < 0) {
    if (data.length === 256 * 1024) throw new Error('Sandbox olay satırı çok uzun.');
    return { rows: [], offset: from };
  }
  const rows = [];
  for (const line of data.subarray(0, end).toString('utf8').split('\n')) {
    if (!line || line.length > 16000) continue;
    try {
      const event = cleanEvent(JSON.parse(line));
      if (event) rows.push(event);
    } catch { /* malformed, untrusted guest line */ }
  }
  return { rows, offset: from + end + 1 };
}

function readJson(dir, name) {
  const data = readBounded(dir, name);
  return data?.length ? JSON.parse(data.toString('utf8').replace(/^\uFEFF/, '')) : null;
}

module.exports = { readBounded, readEvents, readJson, clean, cleanEvent };
