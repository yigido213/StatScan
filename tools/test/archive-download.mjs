import assert from 'node:assert/strict';
import { loadEngine, scan } from './engine.mjs';
import { zipStore } from './zipw.mjs';

const engine = loadEngine();
for (const [kind, header] of Object.entries({
  xz: 'fd377a585a000004e6d6b446', rar: '526172211a0700', '7z': '377abcaf271c', cab: '4d534346'
})) {
  for (const mode of ['quick', 'normal', 'deep']) {
    const bytes = Buffer.alloc(64);
    bytes.write(header, 'hex');
    const report = await scan(engine, 'sample.' + kind, bytes, mode);
    assert.ok(report.partial && report.limits.some(limit => limit.kind === kind), kind + ' ' + mode);
  }
}
const options = { keepArchiveDownloads: true };
const jar = zipStore([['example/Marker.class', 'test fixture']]);
const archive = zipStore([
  ['artifacts/first.jar', jar],
  ['../artifacts/second.jar', jar],
  ['other/CON.jar', jar],
]);
const result = await scan(engine, 'outer.zip', archive, 'normal', options);
assert.equal(result.children.length, 3);
assert.equal(result.children[1].deduped, true);

for (const [index, name] of ['first.jar', 'second.jar', 'arsiv-CON.jar'].entries()) {
  const child = result.children[index];
  const download = engine.archiveDownload(child);
  assert.equal(download.name, name);
  assert.deepEqual(await download.read(), jar);
}
assert.equal(engine.archiveDownload(JSON.parse(JSON.stringify(result)).children[0]), undefined);

const archiveWithoutDownloads = await scan(engine, 'outer.zip', archive, 'normal');
assert.equal(engine.archiveDownload(archiveWithoutDownloads.children[0]), undefined);

const corrupt = archive.slice();
const bytes = new DataView(corrupt.buffer);
const directoryOffset = bytes.getUint32(corrupt.length - 6, true);
bytes.setUint32(directoryOffset + 16, 0, true);
const bad = await scan(engine, 'outer.zip', corrupt, 'normal', options);
await assert.rejects(engine.archiveDownload(bad.children[0]).read(), /bütünlüğü/);
console.log('Archive entry downloads: bytes, duplicate entries, safe names, report and CRC checks passed');


const nested = zipStore([['docs/readme.txt', 'archive tree fixture']]);
const wrapper = zipStore([['next.zip', nested]]);
const treeZip = zipStore([
  ['explicit/', new Uint8Array()],
  ['artifacts/next.jar', wrapper],
  ['notes.txt', 'searchable file'],
  ['../artifacts/next.jar', wrapper],
]);
const uploadedZip = new File([treeZip], 'tree.zip');
const scannedZip = await engine.scanFile(uploadedZip, { mode: 'quick', ...options });
const items = engine.archiveTreeOf(scannedZip).items;
assert.deepEqual(items.map(item => item.path), ['explicit/', 'artifacts/next.jar', 'notes.txt', '../artifacts/next.jar']);
assert.equal(items[0].folder, true);
assert.equal(items[0].read, null);
assert.equal(new TextDecoder().decode(await items[2].read()), 'searchable file');
const unopened = engine.archiveTreeOf(items[1].result).items[0];
assert.equal(unopened.path, 'next.zip');
assert.equal(unopened.result, undefined);
const nestedItems = await engine.openArchiveTree(unopened, 2);
assert.equal(nestedItems[0].path, 'docs/readme.txt');
assert.equal(new TextDecoder().decode(await nestedItems[0].read()), 'archive tree fixture');
await assert.rejects(engine.openArchiveTree(items[1], 8), /açılamıyor/);
assert.equal(engine.hasArchiveTree(JSON.parse(JSON.stringify(scannedZip))), false);

const scannedDuplicates = await scan(engine, 'outer.zip', archive, 'normal', options);
const duplicates = engine.archiveTreeOf(scannedDuplicates).items;
for (const [index, entry] of duplicates.entries()) {
  assert.equal(entry.result, scannedDuplicates.children[index]);
  assert.equal(engine.archiveTreeOf(entry.result).items[0].path, 'example/Marker.class');
}
console.log('Archive tree: full manifest, lazy archive opening, duplicate findings and file-backed reads passed');
