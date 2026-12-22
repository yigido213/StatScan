const archiveTreeSources = new WeakMap();
const archiveEntryResults = new WeakMap();
const archiveSfxSources = new WeakMap();
const ARCHIVE_TREE_ENTRY_LIMIT = 256e6;
const ARCHIVE_TREE_NEST_LIMIT = 8;

function archiveOutputName(filename) {
  let name = baseName(filename).replace(/[<>:"|?*\x00-\x1f\x7f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '_').trim().replace(/[. ]+$/, '');
  if (!name || /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(name)) name = 'arsiv-' + name;
  return name;
}

async function readArchiveTreeEntry(bytes, entry, key) {
  const data = await readEntry(bytes, entry, entry.size, key);
  if (data.length !== entry.size || (!(entry.aes && entry.crc === 0) && mzCrc(data) !== entry.crc)) throw new Error('Arşiv girdisinin bütünlüğü doğrulanamadı.');
  return data;
}

async function readArchiveTreeBlob(file, entry, key) {
  if (!Number.isSafeInteger(entry.off) || entry.off < 0 || entry.off + 30 > file.size) {
    throw new Error('Arşiv girdisinin başlığı geçersiz.');
  }
  // A local ZIP header has at most 65,535 bytes each for the name and extra fields.
  const end = entry.off + 30 + 2 * 65535 + entry.csize;
  const bytes = new Uint8Array(await file.slice(entry.off, end).arrayBuffer());
  return readArchiveTreeEntry(bytes, { ...entry, off: 0 }, key);
}

function archiveTreeItems(source) {
  return source.entries.map((entry) => {
    const result = archiveEntryResults.get(entry);
    const rm = entry.realMethod != null ? entry.realMethod : entry.method;
    const canRead = !entry.dir && (!entry.enc || (typeof source.key === 'string' && source.key.length > 0)) && Number.isSafeInteger(entry.size) &&
      entry.size >= 0 && entry.size <= ARCHIVE_TREE_ENTRY_LIMIT && Number.isSafeInteger(entry.csize) &&
      entry.csize >= 0 && entry.csize <= ARCHIVE_TREE_ENTRY_LIMIT + 1e6 && (rm === 0 || rm === 8);
    return {
      path: entry.name,
      filename: archiveOutputName(entry.name),
      size: entry.size,
      folder: entry.dir,
      encrypted: entry.enc,
      result,
      read: canRead ? source.read.bind(null, entry) : null,
      nested: !entry.dir && /\.(zip|jar|apk|war|ear|jmod|docx|docm|xlsx|xlsm|pptx|pptm)$/i.test(entry.name)
    };
  });
}

function archiveTreeOf(result) {
  const source = archiveTreeSources.get(result);
  const sfx = archiveSfxSources.get(result);
  return { items: source ? archiveTreeItems(source) : null, sfx };
}

async function openArchiveTree(entry, depth) {
  if (!entry.read || depth >= ARCHIVE_TREE_NEST_LIMIT) throw new Error('Bu arşiv dalı açılamıyor.');
  const bytes = await entry.read();
  if (sniff(bytes, entry.path) !== 'zip') throw new Error('ZIP biçiminde bir arşiv bulunamadı.');
  return archiveTreeItems({ entries: readZip(bytes), read: readArchiveTreeEntry.bind(null, bytes) });
}
