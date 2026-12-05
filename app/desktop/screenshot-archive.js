'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');

const IMAGE = /\.(png|jpe?g)$/i;
const MAX_IMAGE_BYTES = 64 * 1024 * 1024;
const IMAGE_LIMITS = { thumb: [320, 240], preview: [1600, 1300] };

function fileId(name, stats) {
  return createHash('sha256').update(JSON.stringify([
    name, stats.dev, stats.ino, stats.size, stats.birthtimeMs, stats.mtimeMs, stats.ctimeMs
  ])).digest('hex');
}

function createScreenshotArchive({ directory, nativeImage, writeImage, reveal, trash, confirm }) {
  let snapshot = new Map();
  let listing;
  let deleting = false;

  async function listFiles() {
    let items;
    try {
      items = await fs.readdir(directory, { withFileTypes: true });
    } catch (error) {
      snapshot = new Map();
      return error.code === 'ENOENT' ? { directory, missing: true, items: [] } : { directory, error: 'folder' };
    }
    const names = items.filter((item) => item.isFile() && IMAGE.test(item.name)).map((item) => item.name);
    const found = new Map();
    for (let offset = 0; offset < names.length; offset += 48) {
      await Promise.all(names.slice(offset, offset + 48).map(async (name) => {
        try {
          const stats = await fs.lstat(path.join(directory, name));
          if (!stats.isFile() || !stats.size) return;
          const id = fileId(name, stats);
          found.set(id, { id, name, timestamp: stats.mtimeMs, size: stats.size });
        } catch { /* the file may disappear while scanning */ }
      }));
    }
    snapshot = found;
    const sorted = [...found.values()].sort((a, b) => b.timestamp - a.timestamp || a.name.localeCompare(b.name));
    return { directory, items: sorted };
  }

  function list() {
    listing ??= listFiles().finally(() => { listing = null; });
    return listing;
  }

  async function lookup(id) {
    const item = typeof id === 'string' && snapshot.get(id);
    if (!item) return null;
    const filename = path.join(directory, item.name);
    try {
      const stats = await fs.lstat(filename);
      return stats.isFile() && fileId(item.name, stats) === id ? { filename, item } : null;
    } catch {
      return null;
    }
  }

  async function image(id, mode) {
    if (mode !== 'thumb' && mode !== 'preview') return { error: 'request' };
    const target = await lookup(id);
    if (!target) return { error: 'missing' };
    if (target.item.size > MAX_IMAGE_BYTES) return { error: 'image' };
    const [width, height] = IMAGE_LIMITS[mode];
    try {
      let result;
      if (mode === 'thumb' && nativeImage.createThumbnailFromPath) {
        result = await nativeImage.createThumbnailFromPath(target.filename, { width, height }).catch(() => null);
      }
      if (!result || result.isEmpty()) result = nativeImage.createFromPath(target.filename);
      if (result.isEmpty()) return { error: 'image' };
      const size = result.getSize();
      const scale = Math.min(1, width / size.width, height / size.height);
      if (scale < 1) result = result.resize({ width: Math.max(1, Math.round(size.width * scale)) });
      return { url: result.toDataURL() };
    } catch {
      return { error: 'image' };
    }
  }

  async function act(id, action, locale) {
    if (action !== 'copy' && action !== 'reveal' && action !== 'trash') return { error: 'request' };
    let target = await lookup(id);
    if (!target) return { error: 'missing' };
    if (action === 'trash') {
      if (deleting) return { error: 'busy' };
      deleting = true;
      try {
        const english = locale === 'en';
        const approved = await confirm({
          title: english ? 'Move screenshot to Recycle Bin?' : 'Ekran görüntüsü silinsin mi?',
          message: target.item.name + '\n\n' + (english ? 'This file will be moved to the Recycle Bin.' : 'Bu dosya Geri Dönüşüm Kutusu’na taşınacak.'),
          ok: english ? 'Delete' : 'Sil',
          danger: true,
          cancel: english ? 'Cancel' : 'Vazgeç'
        });
        if (!approved) return { cancelled: true };
        target = await lookup(id);
        if (!target) return { error: 'missing' };
        await trash(target.filename);
        if (listing) await listing;
        snapshot.delete(id);
        return { ok: true };
      } catch {
        return { error: 'trash' };
      } finally {
        deleting = false;
      }
    }
    try {
      if (action === 'reveal') reveal(target.filename);
      else {
        if (target.item.size > MAX_IMAGE_BYTES) return { error: 'image' };
        const source = nativeImage.createFromPath(target.filename);
        if (source.isEmpty()) return { error: 'image' };
        writeImage(source);
      }
      return { ok: true };
    } catch {
      return { error: action };
    }
  }

  return { list, image, act };
}

module.exports = { createScreenshotArchive };
