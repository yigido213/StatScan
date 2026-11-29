'use strict';

const { isIP } = require('node:net');
const { clean } = require('./sandbox-log-reader');

const limits = [
  'Uyku süreleri ve kullanıcı etkileşimi bekleyen davranışlar gözlem süresinin dışında kalabilir.',
  'Certificate pinning ve TLS uyumsuzluklarında HTTPS içeriği görünmeyebilir. Alan adı, IP ve port yalnızca gözlemlendiğinde kaydedilir.',
  'CPUID, anti-debug, klavye kaydı, ekran yakalama ve mutex olaylarının kapsaması garanti değildir.',
  'Windows Sandbox Hyper-V tabanlıdır ve tespit edilebilir. Sonuçlar eksik olabilir.',
  'Konuk kayıtları değiştirilebilir. Sahte ağ yanıtları internet erişimi veya gerçek sunucu yanıtı sayılmaz.',
];
const unique = values => [...new Set(values.filter(Boolean))].slice(0, 200);
const sha = value => /^[a-f0-9]{64}$/i.test(value || '') ? value.toLowerCase() : '';
const html = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function buildReport(job) {
  const trace = job.trace;
  if (!trace) throw new Error('Sandbox raporu henüz hazır değil.');
  const root = trace.sample.rootPid || job.rootPid;
  const pids = new Set(root ? [root] : []);
  const links = [...trace.processes, ...job.events.filter(e => e.action === 'process-start').map(e => ({ pid: e.pid, ppid: e.parent }))];
  for (let i = 0; i < 12; i++) {
    const previous = pids.size;
    for (const p of links) if (p.pid && pids.has(p.ppid)) pids.add(p.pid);
    if (previous === pids.size) break;
  }
  const own = job.events.filter(e => pids.has(e.pid));
  const checks = [
    { title: 'Başka süreçte uzak iş parçacığı', mitre: 'T1055', points: 30, verify: e => e.action === 'remote-thread' && e.targetPid && e.targetPid !== e.pid },
    { title: 'Süreç imajında müdahale tespit edildi', mitre: 'T1055', points: 20, verify: e => e.source === 'sysmon' && e.action === 'process-tamper' && /hollow|tamper|image/i.test(e.detail) },
    { title: 'LSASS sürecine erişim', mitre: 'T1003.001', points: 25, verify: e => e.action === 'process-access' && /\\lsass\.exe$/i.test(e.target) && /^0x[0-9a-f]+$/i.test(e.detail) && (Number(e.detail) & 0x10) !== 0 },
    { title: 'Run veya RunOnce değeri yazıldı', mitre: 'T1547.001', points: 20, verify: e => e.action === 'registry-value' && /\\CurrentVersion\\Run(?:Once)?\\[^\\]+$/i.test(e.target) },
    { title: 'VM’e özgü sistem kaydı sorgulandı', mitre: 'T1497.001', points: 5, verify: e => e.source === 'procmon' && e.action === 'registry-query' && /VBOX|VMware|Virtual Machine\\Guest|Hyper-V/i.test(e.target) },
  ];
  let score = 0;
  const findings = [];
  for (const rule of checks) {
    const evidence = own.filter(rule.verify).slice(0, 6);
    if (!evidence.length) continue;
    const points = Math.min(rule.points, 100 - score);
    score += points;
    findings.push({ title: rule.title, mitre: rule.mitre, points, evidence });
  }
  const network = own.filter(e => e.category === 'network');
  const files = trace.files.items.filter(entry => !entry.sameAsSample).map(entry => ({ path: clean(entry.path, 700), sha256: sha(entry.sha256) }));
  const vmAware = findings.some(find => find.mitre === 'T1497.001');
  return {
    schema: 1, generated: new Date().toISOString(), name: clean(job.name, 180), score, maxScore: 100,
    attribution: 'Puan, örneğe veya ilişkilendirilen alt süreçlere ait kanıt başına bir kez eklenir. Gözlenmeyen davranış puanlanmaz.',
    findings, vmWarning: vmAware ? 'Örnek analiz ortamını fark etmiş olabilir.' : '',
    summary: { events: job.events.length, sampleEvents: own.length, trackedProcesses: pids.size, exitCode: trace.sample.exitCode,
      launchError: clean(trace.sample.launchError, 400), fileChanges: trace.files.events.length, registryChanges: trace.registry.persistence.length,
      taskChanges: trace.tasks.length, serviceChanges: trace.services.length, coverageLimited: !!job.coverageLimited },
    iocs: {
      addresses: unique(network.map(e => e.address).filter(isIP)), domains: unique(network.map(e => e.host).filter(host => /^[a-z0-9.-]+$/i.test(host) && host.includes('.'))),
      urls: unique(network.flatMap(e => e.detail.match(/https?:\/\/[^\s<>"']+/gi) || [])),
      hashes: unique([sha(job.sha256), ...files.map(e => e.sha256)]), paths: unique(files.map(e => e.path)), mutexes: [],
    },
    processes: links.filter(p => pids.has(p.pid)).slice(0, 120).map(p => ({ pid: p.pid, parent: p.ppid, path: clean(p.path, 500) })),
    files, limits,
  };
}

function toHtml(report) {
  const list = rows => `<ul>${rows.map(value => `<li>${html(value)}</li>`).join('')}</ul>`;
  const findings = report.findings.map(rule => `<h3>${html(rule.title)} (+${rule.points}) · ${html(rule.mitre)}</h3>${list(rule.evidence.map(e => [e.time, e.image, e.target, e.detail].filter(Boolean).join(' · ')))}`).join('');
  return `<!doctype html><html lang="tr"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>Kovan Sandbox Raporu</title><style>body{max-width:900px;margin:45px auto;padding:0 24px;font:16px/1.6 system-ui;color:#162238;overflow-wrap:anywhere}h1{line-height:1.2}header{border-bottom:1px solid #cfd8e8}small{color:#52627c}</style><body><header><h1>${html(report.name)}</h1><p><strong>${report.score}/100</strong> · ${html(report.generated)}</p></header><p>${html(report.attribution)}</p><p>${html(report.vmWarning)}</p><h2>Özet</h2><p>${report.summary.events} olay · ${report.summary.sampleEvents} örneğe bağlanan olay · ${report.summary.fileChanges} dosya değişikliği</p><h2>Kanıt ve puan dökümü</h2>${findings || '<p>Puanlanan davranış kaydedilmedi.</p>'}<h2>IOC’ler</h2>${Object.entries(report.iocs).map(([key, values]) => `<h3>${html(key)}</h3>${list(values)}`).join('')}<h2>Dosya yolu ve SHA-256</h2>${list(report.files.map(file => file.path + ' · ' + (file.sha256 || 'SHA-256 alınamadı')))}<h2>Görünürlük sınırları</h2>${list(report.limits)}</body></html>`;
}

module.exports = { buildReport, toHtml };
