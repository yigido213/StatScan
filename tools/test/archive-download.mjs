import assert from 'node:assert/strict';
import { loadEngine, scan } from './engine.mjs';
import { zipStore } from './zipw.mjs';

const engine = loadEngine();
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
