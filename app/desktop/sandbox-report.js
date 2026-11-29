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

function liveFindings(job) {
  const root = job.rootPid || job.trace?.sample.rootPid;
  const pids = new Set(root ? [root] : []);
  const parentOf = new Map((job.trace?.processes || []).map(p => [p.pid, p.ppid]));
  const runtimeAt = job.rootStartedAt || 0;
  const starts = job.events.filter(event => event.action === 'process-start' && Date.parse(event.time) >= runtimeAt);
  starts.sort((a, b) => a.time.localeCompare(b.time));
  for (const event of starts) parentOf.set(event.pid, event.parent);
  for (let pass = 0; pass < 12; pass++) {
    const count = pids.size;
    for (const [pid, parent] of parentOf) if (pid && pids.has(parent)) pids.add(pid);
    if (pids.size === count) break;
  }
  const ordered = job.events.filter(event => pids.has(event.pid)).sort((a, b) => a.time.localeCompare(b.time));
  const names = new Map(ordered.filter(event => event.pid && event.image).map(event => [event.pid, event.image]));
  const rules = [
    ['injection','Uzak süreçte iş parçacığı başlattı','T1055',30,e=>e.action==='remote-thread' && e.targetPid && e.targetPid!==e.pid],
    ['injection','Süreç imajına müdahale tespit edildi','T1055',20,e=>e.source==='sysmon' && e.action==='process-tamper' && /hollow|tamper|image/i.test(e.detail)],
    ['credentials','LSASS belleğini okuma yetkisi istedi','T1003.001',25,e=>e.action==='process-access' && /\\lsass\.exe$/i.test(e.target) && /^0x[0-9a-f]+$/i.test(e.detail) && (Number(e.detail)&0x10)!==0],
    ['persistence','Windows başlangıç kaydına değer yazdı','T1547.001',20,e=>e.action==='registry-value' && /\\CurrentVersion\\Run(?:Once)?\\[^\\]+$/i.test(e.target)],
    ['antivm','Sanal makineyle ilişkili kayıt anahtarını sorguladı','T1497.001',5,e=>e.source==='procmon' && e.action==='registry-query' && /VBOX|VMware|Virtual Machine\\Guest|Hyper-V/i.test(e.target)],
    ['files','Çalıştırılabilir bir dosya oluşturdu','',12,e=>e.action==='file-create' && /\.(exe|dll|scr|sys|msi|bat|cmd|ps1)$/i.test(e.target)],
    ['files','Bir dosya oluşturdu','',0,e=>e.action==='file-create'],
    ['network','Bir ağ bağlantısı başlattı veya denedi','',0,e=>e.category==='network' && ['connection-attempt','socket'].includes(e.action)],
    ['network','Bir alan adı sorguladı','',0,e=>e.action==='dns-query'],
    ['other','Yeni bir süreç başladı','',0,e=>e.action==='process-start'],
    ['other','İzlenen süreç bir işlem gerçekleştirdi','',0,e=>e.category==='behavior'],
  ];
  const rows = [], seen = new Set();
  let score = 0;
  for (const event of ordered) {
    if (Date.parse(event.time) < runtimeAt) continue;
    const ruleIndex = rules.findIndex(rule => rule[4](event));
    if (ruleIndex < 0) continue;
    const [topic, title, mitre, weight] = rules[ruleIndex];
    const points = seen.has(ruleIndex) ? 0 : Math.min(weight, 100 - score);
    seen.add(ruleIndex); score += points;
    rows.push({ topic, title, mitre, points, severity: weight >= 20 ? 'high' : weight ? 'medium' : 'info', ruleIndex,
      process: event.image || names.get(event.pid) || (event.pid === root ? job.name : ''), event });
  }
  return { rows: rows.reverse(), score, pids };
}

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
  const live = liveFindings(job);
  const findings = live.rows.filter(row => row.points).map(row => ({ title: row.title, mitre: row.mitre, points: row.points, evidence: [row.event] }));
  const network = own.filter(e => e.category === 'network');
  const files = trace.files.items.filter(entry => !entry.sameAsSample).map(entry => ({ path: clean(entry.path, 700), sha256: sha(entry.sha256) }));
  const vmAware = findings.some(find => find.mitre === 'T1497.001');
  return {
    schema: 1, generated: new Date().toISOString(), name: clean(job.name, 180), score: live.score, maxScore: 100, partial: !!job.partial,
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
    files, limits: job.partial ? ['Sandbox, son konuk özeti yazılmadan kapandı. Rapor elde kalan canlı kayıtlardan üretildi.', ...limits] : limits,
  };
}

function toHtml(report) {
  const list = rows => `<ul>${rows.map(value => `<li>${html(value)}</li>`).join('')}</ul>`;
  const findings = report.findings.map(rule => `<h3>${html(rule.title)} (+${rule.points}) · ${html(rule.mitre)}</h3>${list(rule.evidence.map(e => [e.time, e.image, e.target, e.detail].filter(Boolean).join(' · ')))}`).join('');
  return `<!doctype html><html lang="tr"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>Kovan Sandbox Raporu</title><style>body{max-width:900px;margin:45px auto;padding:0 24px;font:16px/1.6 system-ui;color:#162238;overflow-wrap:anywhere}h1{line-height:1.2}header{border-bottom:1px solid #cfd8e8}small{color:#52627c}</style><body><header><h1>${html(report.name)}</h1><p><strong>${report.score}/100</strong> · ${html(report.generated)}</p></header><p>${html(report.attribution)}</p><p>${html(report.vmWarning)}</p><h2>Özet</h2><p>${report.summary.events} olay · ${report.summary.sampleEvents} örneğe bağlanan olay · ${report.summary.fileChanges} dosya değişikliği</p><h2>Kanıt ve puan dökümü</h2>${findings || '<p>Puanlanan davranış kaydedilmedi.</p>'}<h2>IOC’ler</h2>${Object.entries(report.iocs).map(([key, values]) => `<h3>${html(key)}</h3>${list(values)}`).join('')}<h2>Dosya yolu ve SHA-256</h2>${list(report.files.map(file => file.path + ' · ' + (file.sha256 || 'SHA-256 alınamadı')))}<h2>Görünürlük sınırları</h2>${list(report.limits)}</body></html>`;
}

module.exports = { buildReport, toHtml, liveFindings };
