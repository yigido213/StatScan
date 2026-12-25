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

// Smart App Control (uygulama denetimi ilkesi): Sandbox imajinda etkin olabilir ve imzasiz ornegi engeller.
// Toplayici (collector.ps1) ve panel bootstrap'i ilkeyi Sandbox icinde kapatip CiTool ile yeniler; rapor bunu anlar.
{
  const collector = fs.readFileSync(path.join(__dirname, '../../app/dyn/collector.ps1'), 'utf8');
  const bootstrap = fs.readFileSync(path.join(__dirname, '../../app/dyn/sandbox-bootstrap.ps1'), 'utf8');
  assert.match(collector, /VerifiedAndReputablePolicyState/);
  assert.match(collector, /CiTool\.exe/);
  assert.match(collector, /CiTool.*-r|& \$ciTool -r/);
  assert.match(collector, /function Disable-AppControl/);
  assert.ok(collector.indexOf('\n    Disable-AppControl') > 0 && collector.indexOf('\n    Disable-AppControl') < collector.indexOf('Start-Process @sp'), 'SAC kapatma ornek baslatmadan once cagrilir');
  assert.match(collector, /Denetimi ilkesi\|Application Control\|Uygulama Denetimi/, 'baslatma hatasinda uygulama denetimi yakalanir');
  assert.match(collector, /appControl = @\{ state = \$script:AppControl\.state/);
  assert.match(collector, /AppControl ilkesi|Smart App Control \(uygulama denetimi ilkesi\) Sandbox icinde kapatildi/);
  assert.match(bootstrap, /VerifiedAndReputablePolicyState/);
  assert.match(bootstrap, /CiTool/);
  assert.match(bootstrap, /app-control/);
  assert.ok(bootstrap.indexOf('VerifiedAndReputablePolicyState') < bootstrap.indexOf('fakenet.exe'), 'bootstrap araclari baslatmadan once kapatir');

  const acErr = 'Baslatilamadi: This command cannot be run due to the error: Uygulama Denetimi ilkesi bu dosyayı engelledi.';
  const t0 = sanitizeTrace({ guest: { os: 'Windows 11 Pro', appControl: { state: 1, after: 0, changed: true, error: '' } }, sample: { launchError: acErr }, processes: {} });
  assert.deepEqual(t0.guest.appControl, { state: 1, after: 0, changed: true, error: '' });
  const f0 = buildDynamic(t0, {}).findings.find((f) => f.id === 'dyn_launch_failed');
  assert.match(f0.why, /Smart App Control/); assert.match(f0.why, /kapalı/); assert.match(f0.act, /otomatik kapatır/);
  const t1 = sanitizeTrace({ guest: { appControl: { state: 1, after: 1, changed: false, error: 'erişim reddedildi' } }, sample: { launchError: acErr }, processes: {} });
  const f1 = buildDynamic(t1, {}).findings.find((f) => f.id === 'dyn_launch_failed');
  assert.match(f1.why, /deneyemedi/); assert.match(f1.why, /erişim reddedildi/);
  const t2 = sanitizeTrace({ sample: { launchError: 'Baslatilamadi: başka bir hata' }, processes: {} });
  assert.deepEqual(t2.guest.appControl, { state: null, after: null, changed: false, error: '' });
  assert.equal(buildDynamic(t2, {}).findings.find((f) => f.id === 'dyn_launch_failed').why, 'Baslatilamadi: başka bir hata');
  const t3 = sanitizeTrace({ guest: { appControl: { state: 0, after: 0, changed: false, error: '' } }, sample: { launchError: '' }, processes: {} });
  const d3 = buildDynamic(t3, {});
  assert.equal(d3.findings.some((f) => f.id === 'dyn_launch_failed'), false);
  assert.deepEqual(d3.info.appControl, undefined);
}

console.log('DLL launch plans, staging, App Control handling and reporting passed.');
