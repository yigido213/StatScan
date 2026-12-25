'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createManager, cleanSessions } = require('../../app/desktop/malware-sandbox');
const { readEvents, readBounded } = require('../../app/desktop/sandbox-log-reader');
const { buildReport, liveFindings, toHtml } = require('../../app/desktop/sandbox-report');
const { sanitizeTrace } = require('../../app/dyn/statscan-dyn');

async function run() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-panel-'));
  try {
    const log = path.join(base, 'events.ndjson');
    const sampleEvent = { source: 'sysmon', category: 'behavior', action: 'remote-thread', time: '2026-11-29T01:02:03Z', pid: 7, targetPid: 10, detail: '<img src=x>' };
    fs.writeFileSync(log, JSON.stringify(sampleEvent) + '\n{bad}\n' + JSON.stringify({ ...sampleEvent, pid: 9 }));
    const live = readEvents(base, 0);
    assert.equal(live.rows.length, 1);
    assert.equal(live.rows[0].detail, '<img src=x>');
    fs.appendFileSync(log, '\n');
    assert.equal(readEvents(base, live.offset).rows[0].pid, 9);
    assert.throws(() => readBounded(base, '../secret.txt'));
    fs.linkSync(log, path.join(base, 'alternate-link'));
    assert.throws(() => readEvents(base, 0), /normal/);
    fs.unlinkSync(path.join(base, 'alternate-link'));

    const raw = { sample: { rootPid: 7 }, processes: { poll: [{ pid: 9, ppid: 7 }] } };
    const report = buildReport({ name: '<script>unsafe</script>', trace: sanitizeTrace(raw), events: [sampleEvent, { ...sampleEvent, pid: 99 }] });
    assert.equal(report.score, 30);
    assert.equal(report.findings[0].points, 30);
    assert.equal(report.findings[0].evidence.length, 1);
    assert.ok(toHtml(report).includes('&lt;script&gt;unsafe'));
    assert.ok(!toHtml(report).includes('<img src=x>'));
    const vmQuery = { ...sampleEvent, source: 'procmon', action: 'registry-query', target: 'HKLM\\SOFTWARE\\Microsoft\\Virtual Machine\\Guest\\Parameters' };
    const vmReport = buildReport({ name: 'fixture', trace: sanitizeTrace(raw), events: [vmQuery] });
    assert.equal(vmReport.score, 5);
    assert.match(vmReport.vmWarning, /fark etmiş olabilir/);
    const liveActivity = liveFindings({ rootPid: 7, rootStartedAt: Date.parse('2026-11-29T01:02:00Z'), events: [
      { ...sampleEvent, time: '2026-11-29T01:01:59Z', pid: 7, image: 'svchost.exe' },
      { ...sampleEvent, action: 'process-start', pid: 9, parent: 7, image: 'child.exe' },
      { ...sampleEvent, pid: 9, category: 'file', action: 'file-create', target: 'C:\\temp\\test.cmd' },
      { ...sampleEvent, pid: 99, category: 'network', action: 'socket', image: 'msedge.exe' },
    ] });
    assert.equal(liveActivity.score, 12);
    assert.deepEqual(liveActivity.rows.map(row => row.process), ['child.exe', 'child.exe']);

    // Disk temizliği: açılışta eski session-*/setup-* klasörleri silinir, Tools korunur; biten oturumun klasörü tamamen kaldırılır.
    const cleanBase = fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-clean-'));
    try {
      fs.mkdirSync(path.join(cleanBase, 'session-old', 'logs'), { recursive: true });
      fs.writeFileSync(path.join(cleanBase, 'session-old', 'logs', 'events.ndjson'), 'x');
      fs.mkdirSync(path.join(cleanBase, 'setup-old'), { recursive: true });
      fs.writeFileSync(path.join(cleanBase, 'setup-old', 'a.zip'), 'x');
      fs.mkdirSync(path.join(cleanBase, 'Tools'), { recursive: true });
      fs.writeFileSync(path.join(cleanBase, 'Tools', 'keep.txt'), 'keep');
      assert.equal(cleanSessions(cleanBase), 2);
      assert.ok(!fs.existsSync(path.join(cleanBase, 'session-old')) && !fs.existsSync(path.join(cleanBase, 'setup-old')) && fs.existsSync(path.join(cleanBase, 'Tools', 'keep.txt')));
    } finally { fs.rmSync(cleanBase, { recursive: true, force: true }); }

    const testFile = path.join(base, 'fixture.exe');
    fs.writeFileSync(testFile, 'fixture');
    const calls = [];
    let active;
    let transientListError = true;
    const manager = createManager({ base, readyTimeout: 18, prepareSession: (_dir, job) => { job.logs = base; return '<test/>'; },
      sleep: () => new Promise(resolve => setTimeout(resolve, 5)),
      run: async (args) => {
        calls.push(args);
        if (args[0] === 'list') {
          if (transientListError) { transientListError = false; throw new Error('Unable to establish HTTP/2 connection.'); }
          return JSON.stringify({ WindowsSandboxEnvironments: active ? [{ Id: active }] : [] });
        }
        if (args[0] === 'start') { active = args[2]; return JSON.stringify({ Id: active }); }
        if (args[0] === 'connect') return '';
        if (args[0] === 'stop') { assert.equal(args[2], active); active = null; return ''; }
        throw new Error('Unexpected command: ' + args[0]);
      },
    });
    const id = manager.start(testFile);
    await manager.get(id).settled;
    assert.equal(manager.get(id).state, 'timeout');
    assert.equal(active, null);
    assert.deepEqual(calls.map(args => args[0]), ['list', 'list', 'start', 'connect', 'list', 'stop', 'list']);
    const storageLimit = createManager({ base, checkStorage: () => 'Storage limit',
      prepareSession: (_dir, job) => { job.logs = base; return '<test/>'; },
      run: async ([action, , id]) => {
        if (action === 'list') return JSON.stringify({ WindowsSandboxEnvironments: active ? [{ Id: active }] : [] });
        if (action === 'start') { active = id; return JSON.stringify({ Id: id }); }
        if (action === 'stop') { assert.equal(id, active); active = null; }
        return '';
      },
    });
    const limited = storageLimit.get(storageLimit.start(testFile));
    await limited.settled;
    assert.equal(limited.state, 'storage-limit');
    assert.equal(limited.warning, 'Storage limit');
    assert.ok(limited.partial && buildReport(limited));
    assert.equal(active, null);
    const marker = path.join(base, 'finish-analysis.flag');
    let checks = 0;
    const closedWindow = createManager({ base, checkInterval: 0, checkStorage: () => '', windowOpen: async () => ++checks === 1,
      prepareSession: (_dir, job) => { job.logs = base; job.finishFlag = marker; return '<test/>'; },
      run: async ([action, , id]) => {
        if (action === 'list') return JSON.stringify({ WindowsSandboxEnvironments: active ? [{ Id: active }] : [] });
        if (action === 'start') { active = id; return JSON.stringify({ Id: id }); }
        if (action === 'stop') { assert.equal(id, active); active = null; }
        return '';
      },
      sleep: async () => {
        if (checks > 6) throw new Error('Sandbox window close did not trigger cleanup.');
        if (fs.existsSync(marker)) {
          fs.writeFileSync(path.join(base, 'result.json'), JSON.stringify(raw));
          fs.writeFileSync(path.join(base, 'panel-done.flag'), 'done');
        }
      },
    });
    const manuallyClosed = closedWindow.get(closedWindow.start(testFile));
    await manuallyClosed.settled;
    assert.ok(fs.existsSync(marker));
    assert.equal(manuallyClosed.state, 'done');
    assert.equal(active, null);
    let sessionDir = '';
    const diskCleanup = createManager({ base, checkStorage: () => '',
      prepareSession: (root, job) => {
        sessionDir = fs.mkdtempSync(path.join(root, 'session-'));
        fs.mkdirSync(path.join(sessionDir, 'logs')); fs.mkdirSync(path.join(sessionDir, 'sample')); fs.mkdirSync(path.join(sessionDir, 'tools'));
        fs.writeFileSync(path.join(sessionDir, 'sample', 'sample.dat'), 'sample'); fs.writeFileSync(path.join(sessionDir, 'tools', 'run.json'), '{}');
        job.directory = sessionDir; job.logs = path.join(sessionDir, 'logs'); return '<test/>';
      },
      run: async ([action, , id]) => {
        if (action === 'list') return JSON.stringify({ WindowsSandboxEnvironments: [] });
        if (action === 'start') return JSON.stringify({ Id: id });
        if (action === 'stop') return '';
        return '';
      },
    });
    const cleanedJob = diskCleanup.get(diskCleanup.start(testFile));
    await cleanedJob.settled;
    assert.equal(cleanedJob.state, 'done');
    assert.ok(sessionDir && !fs.existsSync(sessionDir), 'Sandbox oturum klasörü (loglar dahil) analiz bitince silinmeli');

    fs.unlinkSync(path.join(base, 'panel-done.flag'));
    fs.writeFileSync(path.join(base, 'status.json'), JSON.stringify({ phase: 'running', rootPid: 7 }));
    const noise = JSON.stringify({ ...sampleEvent, pid: 99 }) + '\n';
    fs.writeFileSync(log, noise.repeat(120000));
    let appended = false;
    let reads = 0;
    const fullLog = createManager({ base, checkStorage: () => '',
      prepareSession: (_dir, job) => { job.logs = base; return '<test/>'; },
      run: async ([action, , id]) => {
        if (action === 'list') return JSON.stringify({ WindowsSandboxEnvironments: active ? [{ Id: active }] : [] });
        if (action === 'start') { active = id; return JSON.stringify({ Id: active }); }
        if (action === 'stop') { assert.equal(id, active); active = null; }
        return '';
      },
      sleep: async () => {
        assert.ok(++reads <= 100, 'Sandbox could not retain 120,000 events');
        const job = fullLog.get(active);
        if (job.events.length < 120000) return;
        if (!appended) {
          assert.equal(job.coverageLimited, undefined);
          fs.appendFileSync(log, noise + JSON.stringify(sampleEvent) + '\n');
          appended = true;
        } else {
          assert.equal(job.coverageLimited, true);
          assert.equal(job.events[0].sequence, 1);
          assert.equal(job.events.at(-1).pid, 7);
          fs.writeFileSync(path.join(base, 'panel-done.flag'), 'done');
        }
      },
    });
    const fullJob = fullLog.get(fullLog.start(testFile));
    await fullJob.settled;
    assert.equal(fullJob.state, 'done');
    assert.equal(fullJob.events.length, 120000);
    assert.equal(buildReport(fullJob).score, 30);
    console.log('Sandbox log bounds, report escaping, ancestry, scoring and teardown passed.');
  } finally {
    for (const name of fs.readdirSync(base)) fs.unlinkSync(path.join(base, name));
    fs.rmdirSync(base);
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
