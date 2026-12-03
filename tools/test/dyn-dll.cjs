'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchPlan, planJob, stageJob, validateConfig, sanitizeTrace, buildDynamic } = require('../../app/dyn/statscan-dyn.js');

function peHeader(machine, magic, flags = 0x2002) {
  const data = Buffer.alloc(512);
  const pe = 0x80;
  data.writeUInt16LE(0x5a4d);
  data.writeUInt32LE(pe, 0x3c);
  data.writeUInt32LE(0x4550, pe);
  data.writeUInt16LE(machine, pe + 4);
  data.writeUInt16LE(magic === 0x10b ? 224 : 240, pe + 20);
  data.writeUInt16LE(flags, pe + 22);
  data.writeUInt16LE(magic, pe + 24);
  return data;
}

const defaults = validateConfig({}).value;
const x86 = peHeader(0x014c, 0x10b);
const x64 = peHeader(0x8664, 0x20b);
const plan = (data, analysis = defaults.analysis) => launchPlan('dll', 'dll', analysis, false, data);

assert.deepEqual(plan(x86), { dllPlatform: 'x86' });
assert.deepEqual(plan(x64), { dllPlatform: 'x64' });
assert.deepEqual(plan(x86, { dllExport: 'DllMain' }), { dllPlatform: 'x86' });
assert.equal(plan(x86, { dllExport: 'Run' }).program, '{syswow64}\\rundll32.exe');
assert.equal(plan(x64, { dllExport: 'Run' }).program, '{system32}\\rundll32.exe');
assert.equal(plan(x64, { launch: { dll: { program: 'custom.exe' } } }).source, 'config');

for (const invalid of [Buffer.from('MZ'), x64.subarray(0, 200), peHeader(0xaa64, 0x20b), peHeader(0x8664, 0x20b, 2)]) {
  assert.equal(plan(invalid).skip, true);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kovan-dll-test-'));
try {
  const sample = { name: 'fixture.dll', data: x64 };
  const job = planJob(defaults, sample, 'dll', root);
  stageJob(job, sample);
  assert.equal(job.folders[0].readOnly, true);
  assert.match(job.wsb, /<Networking>Disable<\/Networking>/);
  assert.deepEqual(fs.readFileSync(path.join(job.inDir, 'sample.dat')), x64);
  assert.ok(fs.existsSync(path.join(job.inDir, 'dll-runner.cs.txt')));
  const exe = { name: 'fixture.exe', data: peHeader(0x8664, 0x20b, 2) };
  const exeJob = planJob(defaults, exe, 'exe', root);
  assert.deepEqual(exeJob.run.launch, { program: '{sample}', args: [] });
  stageJob(exeJob, exe);
  assert.equal(fs.existsSync(path.join(exeJob.inDir, 'dll-runner.cs.txt')), false);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

const trace = sanitizeTrace({ elapsedSec: 30, sample: { dllLoader: true, rootPid: 123, aliveAtEnd: true, cpuSec: 0 } });
assert.equal(buildDynamic(trace, {}).findings.some(finding => finding.id === 'dyn_idle_wait'), false);
trace.sample.launchError = 'DLL yuklenemedi (Win32 126)';
assert.equal(buildDynamic(trace, {}).findings.some(finding => finding.id === 'dyn_launch_failed'), true);

console.log('DLL launch plans, staging and reporting passed.');
