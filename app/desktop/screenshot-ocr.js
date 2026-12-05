'use strict';

const { Worker } = require('node:worker_threads');
const fs = require('node:fs/promises');
const path = require('node:path');

const ASSETS = path.join(__dirname, '../ocr');
const MODEL_PARTS = { eng: 3, tur: 2 };
const LANGUAGE_SETS = { mixed: ['tur', 'eng'], tur: ['tur'], eng: ['eng'] };
const MODES = { auto: [3, 6, 11], block: [6], sparse: [11] };
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_PIXELS = 5_000_000;
const MAX_PNG_BYTES = 20 * 1024 * 1024;
const TIMEOUT = 90_000;

function validImage(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 33 || bytes.byteLength > MAX_PNG_BYTES) return false;
  const header = Buffer.from(bytes.buffer, bytes.byteOffset, 24);
  const width = header.readUInt32BE(16);
  const height = header.readUInt32BE(20);
  return header.subarray(0, 8).equals(PNG) && header.readUInt32BE(8) === 13 &&
    header.toString('ascii', 12, 16) === 'IHDR' && width > 0 && width <= 8192 &&
    height > 0 && height <= 8192 && width * height <= MAX_PIXELS;
}

async function readModel(code) {
  const count = MODEL_PARTS[code];
  const chunks = await Promise.all(Array.from({ length: count }, (_, index) =>
    fs.readFile(path.join(ASSETS, code + '-' + (index + 1) + '.txt'), 'ascii')));
  return { code, data: Buffer.from(chunks.join(''), 'base64') };
}

function createOcrWorker(timeout) {
  const worker = new Worker(path.join(ASSETS, 'worker.js'), {
    resourceLimits: { maxOldGenerationSizeMb: 192 }
  });
  const deadline = Date.now() + timeout;
  let next = 0;
  let pending = null;
  let failed = null;
  const fail = (error) => {
    failed = error;
    pending?.finish(error);
  };
  worker.on('error', fail);
  worker.on('exit', () => fail(new Error('OCR worker exited')));
  worker.on('message', ({ jobId, status, data }) => {
    if (!pending || jobId !== pending.id || status === 'progress') return;
    if (status === 'resolve') pending.finish(null, data);
    else pending.finish(new Error(String(data)));
  });

  return {
    send(action, payload) {
      return new Promise((resolve, reject) => {
        if (failed) { reject(failed); return; }
        const id = ++next;
        const remaining = deadline - Date.now();
        if (remaining <= 0) { reject(new Error('OCR timeout')); return; }
        const timer = setTimeout(() => fail(new Error('OCR timeout')), remaining);
        pending = { id, finish(error, data) {
          clearTimeout(timer);
          pending = null;
          if (error) reject(error);
          else resolve(data);
        } };
        try { worker.postMessage({ workerId: 'kovan-ocr', jobId: id, action, payload }); }
        catch (error) { pending.finish(error); }
      });
    },
    close: () => worker.terminate()
  };
}

function reading(data, mode) {
  const text = String(data.text || '').trim().slice(0, 100_000);
  const confidence = Number.isFinite(data.confidence) ? data.confidence : 0;
  const characters = (text.match(/[\p{L}\p{N}]/gu) || []).length;
  // Nudge toward fuller readings while favoring coherent text over scattered UI marks.
  const score = characters ? confidence * 0.7 + 9 * Math.log2(1 + characters) - (mode === 11 ? 4 : 0) : -Infinity;
  return { text: characters ? text : '', confidence, score };
}

function createScreenshotOcr() {
  let busy = false;
  return async function recognize(images, language, layout) {
    if (typeof language !== 'string' || typeof layout !== 'string' ||
        !Object.hasOwn(LANGUAGE_SETS, language) || !Object.hasOwn(MODES, layout) ||
        !Array.isArray(images) || images.length !== 2 || !images.every(validImage)) return { error: 'request' };
    if (busy) return { error: 'busy' };
    busy = true;
    let worker;
    try {
      const langs = LANGUAGE_SETS[language];
      const models = await Promise.all(langs.map(readModel));
      worker = createOcrWorker(TIMEOUT);
      await worker.send('load', { options: { lstmOnly: true } });
      await worker.send('loadLanguage', { langs: models, options: { lstmOnly: true, cacheMethod: 'none' } });
      await worker.send('initialize', { langs: langs.join('+'), oem: 1, config: {} });
      let best = { text: '', confidence: 0, score: -Infinity };
      const modes = MODES[layout];
      const passes = modes.length === 1 ? [[images[0], modes[0]], [images[1], modes[0]]]
        : [[images[0], modes[0]], [images[1], modes[1]], [images[1], modes[2]]];
      for (const [image, mode] of passes) {
        const data = await worker.send('recognize', {
          image,
          options: { tessedit_pageseg_mode: String(mode), user_defined_dpi: '180' },
          output: { text: true }
        });
        const candidate = reading(data, mode);
        if (candidate.score > best.score) best = candidate;
      }
      return { text: best.text, review: !!best.text && best.confidence < 80 };
    } catch (error) {
      return { error: error?.message === 'OCR timeout' ? 'timeout' : 'engine' };
    } finally {
      try { await worker?.close(); }
      finally { busy = false; }
    }
  };
}

module.exports = { createScreenshotOcr };
