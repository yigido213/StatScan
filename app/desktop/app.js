'use strict';
const windowTheme = require('./window-theme.js');
/* StatScan masaustu uygulamasi (Electron ana sureci). main.js (yukleyici) tarafindan baslatilir; guncellenebilir. */
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, Menu, dialog, ipcMain, shell, session, nativeImage, clipboard } = require('electron');

/* Depodan dogrudan guncelleme: userData/kovan-repo icinde dogrulanmis bir yapi varsa uygulama ORADAN calisir (host.js REPOMOD).
   Kapatmak: statscan-app.config.json -> update.repo=false. Yapi bozuksa/acilmiyorsa REPOMOD kendiliginden geri alir; sorunsuzsa uygulamayla gelen kod calisir. */
function repoEnabled() { try { const c = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'statscan-app.config.json'), 'utf8')); return !(c && c.update && c.update.repo === false); } catch (e) { return true; } }
function repoHandOff(ctx) {
  let R; try { R = require('./host.js').repoModule; } catch (e) { return false; } if (!R || !repoEnabled()) return false;
  /* Ikinci kopya (ornegin yeniden baslat sirasinda) acilis sayacini ARTIRMASIN: kilit pickBoot'tan once alinir (ayni surecte tekrar istemek zararsiz). */
  if (!app.requestSingleInstanceLock()) { app.quit(); return true; }
  const ud = app.getPath('userData'); const b = R.pickBoot({ dataDir: ud }); if (!b) return false;
  let m; try { m = require(path.join(b.root, 'desktop', 'app.js')); } catch (e) { R.rollback(ud, 'yuklenemedi: ' + String(e && e.message || e).slice(0, 120)); return false; }
  try { m.start(Object.assign({}, ctx, { root: b.root, repoRoot: b.root, repo: b.info })); return true; } catch (e) { R.rollback(ud, 'baslatilamadi: ' + String(e && e.message || e).slice(0, 120)); try { app.relaunch(); } catch (e2) { /* yoksay */ } app.exit(0); return true; }
}

/* Acilis suresi olcumu: userData/kovan-startup.log (son 20 satir; yalniz sure, kisisel veri yok). */
const T0 = Date.now() - Math.round(process.uptime() * 1000);
function tmark(label) { try { const f = path.join(app.getPath('userData'), 'kovan-startup.log'); let old = ''; try { old = fs.readFileSync(f, 'utf8'); } catch (e) { old = ''; } const lines = old.split('\n').filter(Boolean).slice(-19); lines.push(new Date().toISOString().slice(0, 19) + '  +' + (Date.now() - T0) + ' ms  ' + label); fs.writeFileSync(f, lines.join('\n') + '\n'); } catch (e) { /* olcum yazilamazsa sessiz */ } }

function start(ctx) {
  if (!ctx.repoRoot && repoHandOff(ctx)) return;
  const D = require(path.join(ctx.root, 'dyn', 'statscan-dyn.js'));
  const { createHost, repoModule } = require('./host.js');
  const U = ctx.updater;
  const HTML = path.join(ctx.root, 'StatScan.html');
  const pageURL = require('node:url').pathToFileURL(HTML).href;
  const ICON = path.join(ctx.root, 'desktop', 'assets', 'icon.png');
  let win = null; let host = null; let updateJob = null;
  function updateProgress(job, phase, info) {
    job.phase = phase; if (info !== undefined) job.info = info; else if (!phase) job.info = null;
    if (job.manual && win && !win.isDestroyed()) win.webContents.send('kovan:update-progress', phase, phase === 'downloading' ? { ...(job.info || {}), autoRestart: !!job.autoRestart } : undefined);
  }
  /* Indirme sirasinda arayuzdeki 'Otomatik yeniden baslat' anahtari; her indirmede kapali baslar */
  ipcMain.on('kovan:update-autorestart', (event, on) => { if (event.sender !== win?.webContents || typeof on !== 'boolean' || !updateJob) return; updateJob.autoRestart = on; });
  let chess = null;
  let messageReady = false;
  let windowCreated = false;
  let messageId = 0;
  const messages = new Map();

  function sendMessages() {
    if (!messageReady || !win || win.isDestroyed()) return;
    for (const [id, entry] of messages) {
      if (entry.sent) continue;
      entry.sent = true;
      win.webContents.send('kovan:message', id, entry.options);
    }
  }
  function clearMessages() {
    messageReady = false;
    for (const entry of messages.values()) entry.resolve(false);
    messages.clear();
  }
  function showMessage(options) {
    if (windowCreated && (!win || win.isDestroyed())) return Promise.resolve(false);
    return new Promise((resolve) => {
      messages.set(++messageId, { options, resolve, sent: false });
      sendMessages();
    });
  }
  function showError(title, message) {
    return showMessage({ type: 'error', title, message });
  }
  ipcMain.on('kovan:message:answer', (event, id, accepted) => {
    if (event.sender !== win?.webContents || typeof accepted !== 'boolean') return;
    const frame = event.senderFrame;
    if (!frame || frame !== event.sender.mainFrame || frame.url.split('#')[0] !== pageURL) return;
    const entry = messages.get(id);
    if (!entry?.sent) return;
    messages.delete(id);
    entry.resolve(accepted);
  });

  const userFile = (n) => path.join(app.getPath('userData'), n);
  function configPath() {
    const user = userFile('statscan-dyn.config.json'); if (fs.existsSync(user)) return user;
    const shipped = path.join(ctx.bundledRoot, 'dyn', 'statscan-dyn.config.json'); return fs.existsSync(shipped) ? shipped : user;
  }
  /* Uygulama ayarlari (guncelleme kaynagi). Dosya yoksa ornek olusturulur. */
  const DEFAULT_FEED = 'https://raw.githubusercontent.com/yigido213/StatScan/main/latest.json'; /* ayar bossa kullanilir; paket imzasi her durumda dogrulanir */
  function appConfig() {
    const f = userFile('statscan-app.config.json'); let c = null;
    try { c = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { c = null; }
    if (!c) { c = { update: { feedUrl: '', auto: true } }; try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(c, null, 2)); } catch (e) { /* yazilamazsa varsayilan */ } }
    const u = c.update && typeof c.update === 'object' ? c.update : {};
    const st = c.startup && typeof c.startup === 'object' ? c.startup : {};
    const ig = c.integration && typeof c.integration === 'object' ? c.integration : {};
    return { file: f, feedUrl: typeof u.feedUrl === 'string' && u.feedUrl.trim() ? u.feedUrl.trim() : DEFAULT_FEED, auto: u.auto !== false, startMinimized: st.minimized === true, repo: u.repo !== false, explorerMenu: ig.explorerMenu === true };
  }
  function saveAppConfig(patch) { /* okuma-degistirme-yazma; baska alanlar korunur */
    const f = userFile('statscan-app.config.json'); let c = {}; try { c = JSON.parse(fs.readFileSync(f, 'utf8')) || {}; } catch (e) { c = {}; }
    if (typeof c !== 'object') c = {}; c.update = c.update && typeof c.update === 'object' ? c.update : {}; c.startup = c.startup && typeof c.startup === 'object' ? c.startup : {};
    if ('auto' in patch) c.update.auto = !!patch.auto; if ('startMinimized' in patch) c.startup.minimized = !!patch.startMinimized;
    if ('explorerMenu' in patch) { c.integration = c.integration && typeof c.integration === 'object' ? c.integration : {}; c.integration.explorerMenu = !!patch.explorerMenu; }
    fs.mkdirSync(path.dirname(f), { recursive: true }); const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(c, null, 2)); fs.renameSync(t, f);
  }
  const LOGIN_ARGS = ['--autostart'];
  const autostartSupport = () => (process.platform !== 'win32' && process.platform !== 'darwin' ? { supported: false, reason: 'Oturum açılışında başlatma yalnızca Windows ve macOS’ta desteklenir.' } : !app.isPackaged ? { supported: false, reason: 'Geliştirme modunda (paketlenmemiş) çalışıyor; yalnızca kurulu uygulamada ayarlanabilir.' } : { supported: true, reason: '' });
  /* Explorer sag tik menusu ("StatScan ile tara"): yalniz kullanici Ayarlar'dan acinca HKCU'ya yazilir; bkz. explorer-menu.js */
  const EM = require('./explorer-menu.js');
  const explorerMenu = EM.createExplorerMenu({ packaged: app.isPackaged, execPath: process.execPath });
  const openQueue = EM.createOpenQueue();
  openQueue.add(process.argv); /* Explorer'dan ilk acilis: dosya arayuz hazir olunca alinir */
  const explorerState = async () => { const s = explorerMenu.support(); if (!s.supported) return { supported: false, enabled: false, reason: s.reason }; const st = await explorerMenu.status(); return { supported: true, enabled: st.enabled, reason: '' }; };
  const setExplorer = async (on) => { const r = on ? await explorerMenu.enable() : await explorerMenu.disable(); if (!r.error) saveAppConfig({ explorerMenu: !!on }); return r; };
  const classicState = async () => { const s = explorerMenu.classicSupport(); if (!s.supported) return { supported: false, enabled: false, reason: s.reason }; const st = await explorerMenu.classicStatus(); return { supported: true, enabled: st.enabled, reason: '' }; };
  const setClassic = (on) => (on ? explorerMenu.enableClassic() : explorerMenu.disableClassic());
  const settingsDeps = { explorerState, setExplorer, classicState, setClassic, autostartSupport, getLogin: () => app.getLoginItemSettings({ args: LOGIN_ARGS }).openAtLogin, setLogin: (on) => app.setLoginItemSettings({ openAtLogin: !!on, args: LOGIN_ARGS }), getApp: appConfig, setApp: saveAppConfig, checkUpdate: () => checkUpdates(true) };
  function buildService() {
    const engine = D.loadEngine(HTML); let cfg;
    try { cfg = D.loadConfig(configPath()); } catch (e) { showError('StatScan yapılandırması okunamadı', String(e && e.message || e) + '\n\nVarsayılan (güvenli) ayarlarla devam ediliyor.'); cfg = D.loadConfig(null); }
    return D.createService({ config: cfg, engine, deps: {} });
  }
  function confirm(options) {
    return showMessage({ type: 'warning', cancel: 'Vazgeç', ...options });
  }
  async function stopMcForRestart() {
    try { await host?.closeMcServer(); return true; }
    catch (error) { showError('Minecraft', error.message); return false; }
  }
  async function restartNow() {
    if (await stopMcForRestart()) { try { host && host.svc.closeAll(); } catch (e) { /* kapanirken */ } app.relaunch(); app.exit(0); }
  }
  async function offerRestart(version, notes) {
    const accepted = await showMessage({ type: 'info', cancel: 'Sonra', ok: 'Şimdi yeniden başlat', title: 'StatScan güncellendi', message: 'Sürüm ' + version + ' hazır.', detail: (notes ? notes + '\n\n' : '') + 'Yeni sürüm uygulama yeniden başlatılınca geçerli olur. Devam eden bir dinamik analiz varsa bitmesini bekle.' });
    if (accepted && await stopMcForRestart()) { try { host && host.svc.closeAll(); } catch (e) { /* kapanirken */ } app.relaunch(); app.exit(0); }
  }
  function checkUpdates(manual) {
    if (updateJob) {
      if (manual && !updateJob.manual) {
        updateJob.manual = true;
        updateProgress(updateJob, updateJob.phase);
      }
      return updateJob.promise;
    }
    const job = { manual, phase: 'checking' };
    updateJob = job;
    updateProgress(job, 'checking');
    job.promise = runUpdate(job).finally(() => {
      updateProgress(job, null);
      updateJob = null;
    });
    return job.promise;
  }
  function fmtUpdateDate(iso) {
    if (!iso) return '';
    const d = new Date(iso); if (Number.isNaN(d.getTime())) return '';
    try { return d.toLocaleString('tr-TR', { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
  }
  /* Güncelleme açıklaması (Markdown): commit gövdesi (tablo/başlık/liste olabilir) + özet tablo.
     Arayüzdeki kovanMessage tabloları, başlıkları, listeleri, kalın yazıyı ve `kod` biçimini çizer. */
  function updateNotes(info, settled) {
    const full = String((info && (info.notes || info.msg)) || '').replace(/\r\n?/g, '\n').trim();
    const body = full.split('\n').slice(1).join('\n').trim();
    const parts = [];
    if (body) parts.push(body);
    const mb = (n) => (n / 1048576).toFixed(1).replace('.', ',') + ' MB';
    const rows = [];
    const commit = String((info && info.commit) || '').slice(0, 7);
    const date = fmtUpdateDate(info && info.date);
    if (commit || date) rows.push('| Sürüm | ' + [commit, date].filter(Boolean).join(' · ') + ' |');
    if (info && Number.isFinite(info.files) && Number.isFinite(info.bytes)) {
      const total = mb(info.bytes) + ' · ' + info.files + ' dosya';
      if (Number.isFinite(info.downloadBytes) && Number.isFinite(info.downloadFiles)) {
        const reused = Number.isFinite(info.reusedFiles) ? info.reusedFiles : Math.max(0, info.files - info.downloadFiles);
        rows.push('| ' + (settled ? 'İndirilen' : 'İndirilecek') + ' | ' + mb(info.downloadBytes) + ' · ' + info.downloadFiles + ' dosya' + (reused > 0 ? ' · değişmeyen ' + reused + ' dosya yeniden kullanılır' : '') + ' |');
        rows.push('| Yeni sürüm boyutu | ' + total + ' |');
      } else rows.push('| Boyut | ' + total + ' |');
    }
    const changed = info && Array.isArray(info.changed) ? info.changed.filter((x) => typeof x === 'string').slice(0, 30) : [];
    if (changed.length) rows.push('| Değişen dosyalar | ' + changed.map((p) => '`' + p + '`').join(', ') + ' |');
    if (rows.length) parts.push('| Bilgi | Değer |\n| --- | --- |\n' + rows.join('\n'));
    return parts.join('\n\n');
  }
  async function runUpdate(job) {
    try {
      const cfg = appConfig();
      const userData = app.getPath('userData');
      if (!cfg.repo) {
        const r = await U.checkAndInstall({ feedUrl: cfg.feedUrl, currentVersion: ctx.version, userData, publicKey: ctx.publicKey });
        updateProgress(job, null);
        if (r.updated) await offerRestart(r.version, r.notes);
        else if (job.manual) showMessage({ type: 'info', title: 'Güncelleme', message: 'StatScan güncel.', detail: 'Sürüm ' + ctx.version + (r.latest ? ' (sunucudaki en yeni: ' + r.latest + ')' : '') });
        return;
      }
      const r = await repoModule.check({
        dataDir: userData,
        /* Yalniz elle denetimde sorulur; acilistaki otomatik denetim eskisi gibi dogrudan indirir */
        confirmDownload: async (i) => {
          if (!job.manual) return true;
          updateProgress(job, 'asking');
          const info = updateNotes(i);
          return showMessage({ type: 'info', ok: 'İndir', cancel: 'Sonra', title: 'Yeni sürüm var', message: 'Sürüm ' + i.commit.slice(0, 7) + ' indirilsin mi?', detail: (info ? info + '\n\n' : '') + 'Yalnız değişen dosyalar indirilir; değişmeyen dosyalar doğrulanıp diskten yeniden kullanılır. İndirme bitince yeniden başlatman istenir.' });
        },
        onDownload: () => updateProgress(job, 'preparing'),
        onProgress: (done, total) => updateProgress(job, 'downloading', { done, total })
      });
      if (r.status === 'staged' && job.manual) { const t = job.info && job.info.total; updateProgress(job, 'downloading', { done: t || 1, total: t || 1 }); await new Promise((res) => setTimeout(res, 600)); }
      updateProgress(job, null);
      const s7 = r.commit.slice(0, 7);
      const restartPending = r.status === 'current' && r.tree !== ctx.repo?.tree;
      if (r.status === 'declined') return;
      if (r.status === 'staged' && job.manual && job.autoRestart) await restartNow();
      else if (r.status === 'staged' || (job.manual && restartPending)) await offerRestart(s7, updateNotes(r, true) || r.msg);
      else if (job.manual) showMessage({ type: 'info', title: 'Güncelleme', message: r.status === 'blocked' ? 'Bu sürüm daha önce açılmadı, geri alındı.' : 'Kovan güncel.', detail: r.status === 'blocked' ? 'Depodaki son sürüm (' + s7 + ') açılışta sorun çıkardığı için kullanılmıyor; düzeltilmiş yeni bir sürüm gelince otomatik indirilir.' : 'GitHub deposundaki son sürüm: ' + s7 + (ctx.repo ? ' (çalışan: ' + ctx.repo.commit.slice(0, 7) + ')' : '') });
    } catch (e) { if (job.manual) showError('Güncelleme başarısız', String(e && e.message || e)); }
  }
  async function resetRepo() {
    if (!(await confirm({ title: 'Depodan yüklenen sürümü sıfırla', message: 'GitHub’dan indirilmiş sürümler silinir; uygulama yeniden açılınca uygulamayla gelen sürüm çalışır, sonra depodan yine güncellenir.', ok: 'Sıfırla ve yeniden başlat', danger: true }))) return;
    if (!await stopMcForRestart()) return;
    repoModule.reset(app.getPath('userData')); try { host && host.svc.closeAll(); } catch (e) { /* kapanirken */ } app.relaunch(); app.exit(0);
  }
  async function applyFile() {
    const r = await dialog.showOpenDialog(win, { title: 'Güncelleme dosyası seç', filters: [{ name: 'StatScan güncellemesi', extensions: ['ssu'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return;
    try {
      const st = fs.statSync(r.filePaths[0]); if (st.size > 64 * 1024 * 1024) throw new Error('Dosya çok büyük.');
      const res = U.installPackage(fs.readFileSync(r.filePaths[0]), { publicKey: ctx.publicKey, userData: app.getPath('userData'), currentVersion: ctx.version });
      await offerRestart(res.version, res.notes);
    } catch (e) { showError('Güncelleme uygulanmadı', String(e && e.message || e)); }
  }

  function createWindow() {
    win = new BrowserWindow({
      width: 1280, height: 900, minWidth: 900, minHeight: 640, show: false, backgroundColor: windowTheme.backgroundColor, title: 'Kovan', icon: ICON,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false, devTools: !app.isPackaged }
    });
    windowCreated = true;
    win.webContents.on('did-navigate', () => { if (messageReady) clearMessages(); });
    win.webContents.on('render-process-gone', clearMessages);
    win.webContents.on('did-finish-load', () => { messageReady = true; sendMessages(); });
    const quietStart = process.argv.includes('--autostart') && appConfig().startMinimized;
    if (!quietStart) win.show(); /* koyu arka planli pencere hemen gorunur; icerik hazir olunca dolar */
    tmark('pencere olusturuldu');
    win.once('ready-to-show', () => { tmark('ilk cizim hazir'); if (process.argv.includes('--autostart') && appConfig().startMinimized) { win.showInactive(); win.minimize(); } else win.show(); });
    win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
    win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) e.preventDefault(); });
    win.webContents.once('did-finish-load', () => { tmark('sayfa yuklendi'); }); win.webContents.once('did-finish-load', () => setTimeout(() => { try { if (ctx.repo) repoModule.markGood(app.getPath('userData'), ctx.repo.tree); U.markGood(app.getPath('userData')); U.cleanOld(app.getPath('userData'), ctx.source === 'update' ? ctx.version : ''); } catch (e) { /* yoksay */ } }, 4000));
    const contents = win.webContents;
    const downloadSession = contents.session;
    const archiveSaveDialog = (_event, item, sender) => {
      if (sender !== contents || !item.getURL().startsWith('blob:') || item.getMimeType() !== 'application/x-statscan-archive-download') return;
      item.setSaveDialogOptions({ defaultPath: path.join(app.getPath('downloads'), path.basename(item.getFilename())) });
    };
    downloadSession.on('will-download', archiveSaveDialog);
    contents.once('destroyed', () => downloadSession.removeListener('will-download', archiveSaveDialog));
    win.loadFile(HTML);
    win.on('closed', () => { chess?.stop(); clearMessages(); win = null; if (selectWindow && !selectWindow.isDestroyed()) selectWindow.close(); });
  }
  function setMenu() {
    const t = [
      { label: 'Dosya', submenu: [{ role: 'quit', label: 'Çıkış' }] },
      { label: 'Görünüm', submenu: [{ role: 'resetZoom', label: 'Yakınlaştırmayı sıfırla' }, { role: 'zoomIn', label: 'Yakınlaştır' }, { role: 'zoomOut', label: 'Uzaklaştır' }, { role: 'togglefullscreen', label: 'Tam ekran' }] },
      { label: 'Yardım', submenu: [
        { label: 'Güncellemeleri denetle', click: () => checkUpdates(true) },
        { label: 'Güncelleme dosyası uygula (.ssu)…', click: applyFile },
        { label: 'Depodan yüklenen sürümü sıfırla…', click: resetRepo },
        { label: 'Yapılandırma dosyasını göster', click: () => host && host.handlers['app:showConfig']() },
        { label: 'Uygulama ayarlarını göster (güncelleme kaynağı)', click: () => shell.showItemInFolder(appConfig().file) },
        { type: 'separator' },
        { label: 'StatScan hakkında', click: () => showMessage({ type: 'info', title: 'StatScan', message: 'StatScan ' + ctx.version, detail: 'Statik tarama + isteğe bağlı Windows Sandbox dinamik analizi.\nSezgisel bir araçtır; her zararlıyı yakalayamaz.\nDosyalar ana sistemde asla çalıştırılmaz.\n\nKaynak: ' + (ctx.repo ? 'GitHub deposundan indirilen sürüm (' + ctx.repo.commit.slice(0, 7) + ')' : ctx.source === 'update' ? 'imzalı güncelleme' : 'uygulamayla gelen sürüm') }) }
      ] }
    ];
    if (!app.isPackaged) t[1].submenu.push({ role: 'toggleDevTools', label: 'Geliştirici araçları' });
    Menu.setApplicationMenu(Menu.buildFromTemplate(t));
  }

  if (!app.requestSingleInstanceLock()) { app.quit(); return; }
  app.on('second-instance', (_event, argv) => {
    let added = 0; try { added = openQueue.add(argv); } catch (e) { /* gecersiz arguman: yoksay */ }
    if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); if (added && messageReady && !win.isDestroyed()) win.webContents.send('kovan:open-file'); }
  });
  /* Blitz mac acilis bindirmesi: League mac baslayinca (oyun disinda -> oyunda gecisinde) kucuk, tiklanamaz-odakli pencere acar.
     Yalniz statik mac oncesi bilgi gosterir (build/not); dusman buyu sayaci YOK. Ayar: lol:ov:get (varsayilan kapali). */
  let selectWindow = null;
  function startSelectPopup() {
    const { screen } = require('electron');
    let inSelect = false;
    let busy = false;
    let failures = 0; let retryAt = 0;
    const poll = async () => {
      if (busy || Date.now() < retryAt || !win || win.isDestroyed()) return;
      busy = true;
      try {
        const snapshot = await host.handlers['lol:lcu'](null, true);
        if (!win || win.isDestroyed()) return;
        if (snapshot.state !== 'champselect') {
          if (!inSelect && snapshot.state === 'noclient') retryAt = Date.now() + 8000;
          if (snapshot.state === 'idle' || ++failures >= 2) {
            inSelect = false;
            if (selectWindow && !selectWindow.isDestroyed()) selectWindow.close();
          }
          return;
        }
        failures = 0;
        if (!inSelect) {
          inSelect = true;
          const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
          const width = Math.min(630, wa.width - 24);
          const height = Math.min(480, wa.height - 24);
          const popup = new BrowserWindow({ width, height, x: wa.x + wa.width - width - 12, y: wa.y + 12,
            title: 'Blitz · Şampiyon seçimi', show: false, alwaysOnTop: true, skipTaskbar: true,
            autoHideMenuBar: true, backgroundColor: windowTheme.backgroundColor,
            webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false } });
          selectWindow = popup;
          popup.setMenu(null);
          popup.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
          popup.webContents.on('will-navigate', (event) => event.preventDefault());
          popup.on('closed', () => { if (selectWindow === popup) selectWindow = null; });
          try { await popup.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(selectPopupHtml)); }
          catch (e) { if (!popup.isDestroyed()) popup.close(); return; }
          if (!popup.isDestroyed()) popup.showInactive();
        }
        const popup = selectWindow;
        if (popup && !popup.isDestroyed()) {
          await popup.webContents.executeJavaScript('renderTeams(' + JSON.stringify(snapshot) + ')');
        }
      } catch (e) { /* League bağlantısı yenileniyor */ }
      finally { busy = false; }
    };
    const timer = setInterval(poll, 2000);
    app.once('before-quit', () => clearInterval(timer));
  }

  const selectPopupHtml = `<!doctype html><html lang="tr"><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'">
    <title>Blitz · Şampiyon seçimi</title>
    <style>${windowTheme.css}
      body{margin:0;padding:20px;background:var(--bg);color:var(--paper);font:14px var(--f-body)}
      h1{margin:0 0 16px;font:400 38px/1 var(--f-display)}h1 em{color:var(--accent)}.eyebrow{display:block;color:var(--muted);font:500 10px var(--f-body);letter-spacing:.16em;text-transform:uppercase;margin-bottom:8px}h2{margin:0 0 8px;font-size:14px;color:var(--accent)}section+section h2{color:var(--s3)}
      main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
      section{padding:12px;border:1px solid var(--surface2);border-radius:12px}ul{list-style:none;padding:0;margin:0}
      li{display:flex;justify-content:space-between;gap:6px;padding:8px 0;border-top:1px solid var(--surface);overflow-wrap:anywhere}
      small{flex:none;color:var(--muted)}li.me{color:var(--accent);font-weight:600}
      .draft-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(220px,1fr);gap:12px;align-items:start}
      .draft-counters h2{color:var(--accent);margin:0}.draft-counters p{margin:0;color:var(--muted);line-height:1.35}
      .counter-card{margin-top:10px;padding-top:10px;border-top:1px solid var(--surface2)}
      .counter-card h3{font-size:14px;margin:0 0 4px}.counter-card li{display:grid;grid-template-columns:minmax(0,1fr) auto 60px;align-items:center}.counter-card li b{text-align:right}
      .counter-card b{color:var(--accent);font-variant-numeric:tabular-nums}.counter-meta{display:block;margin:4px 0}
      @media(max-width:500px){.draft-layout{grid-template-columns:1fr}.draft-counters{grid-row:1}}
    </style>
    <span class="eyebrow">Blitz</span><h1>Şampiyon <em>seçimi.</em></h1><div class="draft-layout">
    <main><section><h2>Takımım</h2><ul id="allies"></ul></section>
    <section><h2>Rakip takım</h2><ul id="enemies"></ul></section></main>
    <section class="draft-counters" aria-labelledby="counter-title"><h2 id="counter-title">OP.GG · Karşı seçimler</h2><div id="draft-counters"></div></section></div>
    <script>
      let lastSnapshot = '';
      function renderTeams(snapshot) {
        const signature = JSON.stringify(snapshot);
        if (signature === lastSnapshot) return;
        lastSnapshot = signature;
        const roles = { top: 'Üst', jungle: 'Orman', mid: 'Orta', bot: 'ADC', support: 'Destek' };
        for (const side of ['allies', 'enemies']) {
          const list = document.getElementById(side);
          const rows = snapshot[side].map(player => {
            const row = document.createElement('li');
            if (player.me && side === 'allies') row.className = 'me';
            const name = document.createElement('span');
            name.textContent = player.name || 'Seçim bekleniyor';
            const role = document.createElement('small');
            role.textContent = (roles[player.role] || '') + (player.inferred ? ' · Tahmin' : '');
            row.append(name, role);
            return row;
          });
          if (!rows.length) { const row = document.createElement('li'); row.textContent = 'Seçimler henüz görünmüyor'; rows.push(row); }
          list.replaceChildren(...rows);
        }
        const add = (parent, tag, text, cls) => {
          const element = document.createElement(tag);
          element.textContent = text;
          if (cls) element.className = cls;
          parent.append(element);
          return element;
        };
        const content = document.createDocumentFragment();
        const cards = snapshot.counters || [];
        if (!cards.length) {
          const lane = roles[snapshot.myRole];
          add(content, 'p', lane ? lane + ' koridorundaki rakip bekleniyor.' : 'Koridorun belirleniyor.', 'counter-meta');
        }
        for (const card of cards) {
          const block = add(content, 'div', '', 'counter-card');
          add(block, 'h3', card.name + ' · ' + roles[card.role] + (card.inferred ? ' (tahmin)' : ''));
          if (card.state !== 'ok') {
            const message = card.state === 'loading' ? 'OP.GG verisi alınıyor…' :
              card.state === 'unavailable' ? 'OP.GG’ye ulaşılamadı.' : 'Bu koridor için güncel karşı seçim verisi yok.';
            add(block, 'p', message);
            continue;
          }
          add(block, 'small', 'Yama ' + card.patch + ' · Zümrüt+ · Tüm sunucular', 'counter-meta');
          const list = add(block, 'ul', '');
          for (const pick of card.picks) {
            const item = add(list, 'li', '');
            add(item, 'span', pick.name);
            add(item, 'small', pick.games.toLocaleString('tr-TR') + ' maç');
            add(item, 'b', new Intl.NumberFormat('tr-TR', { style: 'percent', maximumFractionDigits: 2 }).format(pick.wr / 100));
          }
        }
        document.getElementById('draft-counters').replaceChildren(content);
      }
    </script></html>`;

  let ovWin = null; let ovWasIn = false; let ovTimer = null;
  function openOverlay(secs) {
    const { BrowserWindow, screen } = require('electron'); const { lolModule } = require('./host.js');
    if (ovWin && !ovWin.isDestroyed()) ovWin.close();
    const wa = screen.getPrimaryDisplay().workArea; const w = 400; const h = 520;
    ovWin = new BrowserWindow({ width: w, height: h, x: wa.x + wa.width - w - 16, y: wa.y + 16, frame: false, transparent: true, alwaysOnTop: true, focusable: false, skipTaskbar: true, resizable: false, show: false,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false, devTools: false } });
    try { ovWin.setAlwaysOnTop(true, 'screen-saver'); } catch (e) { /* yoksay */ }
    ovWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); ovWin.webContents.on('will-navigate', (ev) => ev.preventDefault());
    ovWin.once('ready-to-show', () => { try { ovWin.showInactive(); } catch (e) { /* yoksay */ } });
    ovWin.on('closed', () => { ovWin = null; });
    ovWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(lolModule.lolOverlayHtml(secs)));
  }
  function startOverlay() {
    if (ovTimer || !host || !host.handlers || !host.handlers['lol:ov:get']) return; const { lolModule } = require('./host.js'); let busy = false;
    ovTimer = setInterval(async () => {
      if (busy) return; busy = true;
      try { const cfg = await host.handlers['lol:ov:get'](null); if (!cfg || !cfg.on) { ovWasIn = false; return; }
        const live = await host.handlers['lol:live'](null); const d = lolModule.overlayDecide(ovWasIn, cfg, live); ovWasIn = d.inGame; if (d.open) openOverlay(cfg.secs);
      } catch (e) { /* lig istemcisi yok: sessiz */ } finally { busy = false; }
    }, 6000);
  }
  /* Tab'a basinca altin farki bindirmesi: saydam pencere mac boyunca acik; Tab yalniz iceriği gosterir/gizler.
     Tab durumu icin tek PowerShell sureci (host.js createTabWatcher, yalniz Windows). Odak almaz, oyuna tus gondermez. */
  let gWin = null; let gTab = null; let gTimer = null;
  let gReady = false, gDown = false, gLatest = null;
  function closeGold() { gReady = false; gDown = false; gLatest = null; if (gTab) { try { gTab.stop(); } catch (e) { /* yoksay */ } gTab = null; } if (gWin && !gWin.isDestroyed()) { try { gWin.close(); } catch (e) { /* yoksay */ } } gWin = null; }
  const GOLD_WIDTH = 302;
  const GOLD_HEADER_HEIGHT = 122;
  function goldBounds() {
    const { screen } = require('electron');
    const { bounds } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const rowHeight = Math.round(Math.max(34, bounds.height * 0.056));
    return { width: GOLD_WIDTH, height: GOLD_HEADER_HEIGHT + rowHeight * 5,
      x: Math.round(bounds.x + (bounds.width - GOLD_WIDTH) / 2),
      y: Math.round(bounds.y + Math.max(8, bounds.height * 0.265 - GOLD_HEADER_HEIGHT)) };
  }
  function updateGoldVisibility() {
    if (!gReady || !gWin || gWin.isDestroyed()) return;
    if (gDown) {
      const next = goldBounds(), current = gWin.getBounds();
      if (Object.keys(next).some((key) => next[key] !== current[key])) gWin.setBounds(next, false);
    }
    gWin.webContents.send('lol:gold:visibility', gDown, gDown ? gLatest : null);
  }
  function openGold() {
    const { BrowserWindow } = require('electron'); const { lolModule } = require('./host.js');
    const win = gWin = new BrowserWindow({ ...goldBounds(), frame: false, transparent: true, alwaysOnTop: true, focusable: false, skipTaskbar: true, resizable: false, show: false,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false, devTools: false, backgroundThrottling: false } });
    try { gWin.setAlwaysOnTop(true, 'screen-saver'); } catch (e) { /* yoksay */ } try { gWin.setIgnoreMouseEvents(true); } catch (e) { /* yoksay */ }
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (ev) => ev.preventDefault());
    win.on('closed', () => { if (gWin === win) { gWin = null; gReady = false; } });
    win.webContents.once('did-finish-load', () => {
      if (gWin !== win || win.isDestroyed()) return;
      gReady = true;
      win.showInactive();
      updateGoldVisibility();
    });
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(lolModule.lolGoldHtml())).catch(() => {
      if (gWin === win) closeGold();
    });
  }
  function startGold() {
    if (gTimer || !host || !host.handlers || !host.handlers['lol:gold']) return; const { lolModule } = require('./host.js'); let busy = false;
    gTimer = setInterval(async () => {
      if (busy) return; busy = true;
      try { const cfg = await host.handlers['lol:gold:get'](null); if (!cfg || !cfg.on) { closeGold(); return; }
        const g = await host.handlers['lol:gold'](null); if (!g || g.state !== 'ok') { closeGold(); return; }
        gLatest = g;
        if (!gWin || gWin.isDestroyed()) openGold();
        if (!gTab) gTab = lolModule.createTabWatcher({ onChange: (down) => { gDown = down; updateGoldVisibility(); } });
        gTab.start();
      } catch (e) { closeGold(); } finally { busy = false; }
    }, 5000);
  }
  app.on('before-quit', () => { try { closeGold(); } catch (e) { /* yoksay */ } });
  let closeSandbox = null;
  let sandboxQuit = false;
  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    const screenshots = process.platform === 'win32' ? {
      directory: path.join(app.getPath('pictures'), 'Screenshots'), nativeImage,
      writeImage: (image) => clipboard.writeImage(image), reveal: (file) => shell.showItemInFolder(file),
      trash: (file) => shell.trashItem(file), confirm
    } : null;
    const chooseFileHolder = process.platform === 'win32' ? async () => {
      const result = await dialog.showOpenDialog(win, { properties: ['openFile'] });
      return result.canceled ? null : result.filePaths[0];
    } : null;
    const mcServers = process.platform === 'win32' ? {
      defaultRoot: path.join(app.getPath('desktop'), 'Worlds'), dataDir: app.getPath('userData'),
      chooseRoot: async (initial) => {
        const r = await dialog.showOpenDialog(win, { defaultPath: initial, properties: ['openDirectory', 'createDirectory'] });
        return r.canceled ? null : r.filePaths[0];
      },
      reveal: (directory) => shell.openPath(directory),
      confirm, trash: (directory) => shell.trashItem(directory)
    } : null;
    const buildRoot = userFile('kovan-minecraft-creator');
    const mcCreator = {
      dataDir: buildRoot,
      build: process.platform === 'win32' ? require('./mc-creator-build.js').createMcBuilder(buildRoot) : undefined
    };
    host = createHost({ mcCreator, screenshots, chooseFileHolder, mcServers, obfOutputRoot: path.join(app.getPath('documents'), 'StatScan-Cikti'), obfToolsDir: userFile('tools'), storePath: userFile('store.json'), historyPath: userFile('tarama-gecmisi.json'), downloadsDir: app.getPath('downloads'), modsDirs: (() => { const o = []; const ad = app.getPath('appData'); o.push({ label: 'Minecraft mods (.minecraft)', path: path.join(ad, '.minecraft', 'mods') }); return o; })(), chooseFolder: async () => { const r = await dialog.showOpenDialog({ title: 'İzlenecek klasörü seç', properties: ['openDirectory'] }); return r.canceled ? null : r.filePaths[0]; }, notify: (t, b) => { try { const { Notification } = require('electron'); if (Notification.isSupported()) new Notification({ title: t, body: b }).show(); } catch (e) { /* yoksay */ } }, service: buildService(), confirm, openExternal: (u) => shell.openExternal(u), showItemInFolder: (p) => shell.showItemInFolder(p), configPath: configPath(), version: ctx.repo ? ctx.version + '+' + ctx.repo.commit.slice(0, 7) : ctx.version, settings: settingsDeps, shellOpen: openQueue, upd: { fetch: (url, options) => session.defaultSession.fetch(url, options) }, lol: { dataDir: app.getPath('userData') }, hesap: { dataDir: app.getPath('userData') }, flow: { dataDir: app.getPath('userData'), chooseApp: async () => { const r = await dialog.showOpenDialog(win || undefined, { title: 'Akışa eklenecek uygulamayı seç (.exe / .lnk)', properties: ['openFile'], filters: [{ name: 'Uygulama veya kısayol', extensions: ['exe', 'lnk', 'url'] }, { name: 'Tüm dosyalar', extensions: ['*'] }] }); return r.canceled ? null : r.filePaths[0]; }, fileIcon: async (p) => {
        /* .lnk icin once hedefin/kisayolun kendi simgesi (genel 'kisayol' simgesi gelmesin); olmazsa kisayolun kendisi */
        const tryIcon = async (q) => { try { const im = await app.getFileIcon(q, { size: 'large' }); return im && !im.isEmpty() ? im.toDataURL() : null; } catch (e) { return null; } };
        const fs = require('fs'); const cand = [];
        if (/\.lnk$/i.test(p) && process.platform === 'win32') {
          try {
            const l = shell.readShortcutLink(p);
            if (l && l.icon && /\.(ico|exe|dll)$/i.test(l.icon)) { const ex = l.icon.replace(/%([^%]+)%/g, (m, k) => process.env[k] || m); cand.push(ex); }
            if (l && l.target) cand.push(l.target);
          } catch (e) { /* kisayol okunamadi: kisayolun kendi simgesi denenir */ }
        }
        for (const q of cand) {
          try { if (!fs.existsSync(q)) continue; } catch (e) { continue; }
          if (/\.ico$/i.test(q)) { try { const { nativeImage } = require('electron'); const im = nativeImage.createFromPath(q); if (im && !im.isEmpty()) return im.resize({ width: 64, height: 64 }).toDataURL(); } catch (e) { /* sonraki aday */ } continue; }
          const v = await tryIcon(q); if (v) return v;
        }
        return tryIcon(p);
      }, openPath: (p) => shell.openPath(p) }, game: { dataDir: app.getPath('userData'), chooseConfig: async (name) => { const r = await dialog.showOpenDialog(win || undefined, { title: (name ? name + ' — ' : '') + 'Ayar dosyasını seç (.ini / .cfg / .conf)', properties: ['openFile'], filters: [{ name: 'Ayar dosyası', extensions: ['ini', 'cfg', 'conf'] }] }); return r.canceled ? null : r.filePaths[0]; }, choosePm: async () => { const r = await dialog.showOpenDialog(win || undefined, { title: 'PresentMon dosyasını seç (PresentMon-*.exe)', properties: ['openFile'], filters: [{ name: 'PresentMon', extensions: process.platform === 'win32' ? ['exe'] : ['*'] }, { name: 'Tüm dosyalar', extensions: ['*'] }] }); return r.canceled ? null : r.filePaths[0]; } }, disk: { chooseFolder: async () => { const r = await dialog.showOpenDialog(win || undefined, { title: 'Taranacak klasörü seç (salt okunur)', properties: ['openDirectory'] }); return r.canceled ? null : r.filePaths[0]; }, trash: (p) => shell.trashItem(p) }, mem: { dataDir: app.getPath('userData'), engine: D.loadEngine(HTML), chooseDump: async () => { const r = await dialog.showOpenDialog(win || undefined, { title: 'Bellek dökümünü seç (yalnızca okunur)', properties: ['openFile'], filters: [{ name: 'Bellek dökümü', extensions: ['raw', 'mem', 'dmp', 'vmem', 'lime'] }, { name: 'Tüm dosyalar', extensions: ['*'] }] }); return r.canceled ? null : r.filePaths[0]; }, chooseVol: async () => { const r = await dialog.showOpenDialog(win || undefined, { title: 'Volatility 3 dosyasını seç (vol / vol.exe / vol.py)', properties: ['openFile'], filters: [{ name: 'Volatility', extensions: process.platform === 'win32' ? ['exe', 'py'] : ['*'] }, { name: 'Tüm dosyalar', extensions: ['*'] }] }); return r.canceled ? null : r.filePaths[0]; } }, access: { dataDir: app.getPath('userData'), publicKey: ctx.publicKey, chooseFile: async () => { const r = await dialog.showOpenDialog(win || undefined, { title: 'Sahip anahtarını seç (private.pem)', properties: ['openFile'], filters: [{ name: 'PEM anahtarı', extensions: ['pem', 'key'] }, { name: 'Tüm dosyalar', extensions: ['*'] }] }); return r.canceled ? null : r.filePaths[0]; } } });
    host.register(ipcMain);
    ipcMain.handle('redact:copy', (event, bytes) => {
      const frame = event.senderFrame;
      if (event.sender !== win?.webContents || !frame || frame.parent ||
          ![pageURL + '#/redact', pageURL + '#/fotokirp'].includes(frame.url) || host.access?.isBlocked() ||
          !(bytes instanceof ArrayBuffer) || bytes.byteLength > 110 * 1024 ** 2) return false;
      const png = Buffer.from(bytes);
      if (png.length < 24 || png.toString('hex', 0, 8) !== '89504e470d0a1a0a' || png.toString('ascii', 12, 16) !== 'IHDR') return false;
      const width = png.readUInt32BE(16);
      const height = png.readUInt32BE(20);
      if (!width || !height || Math.max(width, height) > 8192 || width * height > 24_000_000) return false;
      const image = nativeImage.createFromBuffer(png);
      if (image.isEmpty()) return false;
      clipboard.writeImage(image);
      return true;
    });
    if (process.platform === 'win32') {
      const { desktopCapturer, screen, globalShortcut } = require('electron');
      const { accessModule } = require('./host.js');
      chess = require('./chess-overlay.js').createChessOverlay({
        BrowserWindow, desktopCapturer, screen, globalShortcut, directory: userFile('kovan-chess'),
        mediaSession: session, ipcMain,
        canUse: () => !!host.access && !host.access.isBlocked() && accessModule.OWNER_IDS.includes(host.access.id())
      });
      for (const method of ['state', 'start', 'stop', 'setOptions']) {
        ipcMain.handle('chess:' + method, (event, options) => {
          const frame = event.senderFrame;
          if (event.sender !== win?.webContents || !frame || frame.parent ||
              frame.url.split('#')[0] !== pageURL || !chess.state().allowed) return { allowed: false };
          return method === 'setOptions' ? chess.setOptions(options) : chess[method]();
        });
      }
    }
    require('./process-dump.js').register({
      ipcMain, dialog, window: () => win, pageURL: require('node:url').pathToFileURL(HTML).href
    });
    closeSandbox = require('./malware-sandbox.js').register({
      ipcMain, dialog, confirm, window: () => win, pageURL
    });
    try { startOverlay(); } catch (e) { /* bindirme acilmadi: ozellik devre disi */ }
    try { startGold(); } catch (e) { /* altin bindirmesi acilmadi: ozellik devre disi */ }
    try { host.access && host.access.start(); } catch (e) { /* engelli liste denetimi acilmadi: engel uygulanmaz */ }
    setMenu(); createWindow();
    if (appConfig().explorerMenu) explorerMenu.ensure().catch(() => { /* menu yeniden yazilamadi: ayar ekranindan tekrar denenir */ });
    startSelectPopup();
    if (ctx.rolledBack) setTimeout(() => showMessage({ type: 'warning', title: 'Güncelleme geri alındı', message: 'Önceki güncelleme kullanılmadı; uygulamayla gelen sürüm açıldı.', detail: String(ctx.rolledBack) }), 1500);
    if (appConfig().auto) setTimeout(() => checkUpdates(false), 10000);
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
  });
  let mcQuitPending = false;
  app.on('before-quit', event => {
    if (mcQuitPending) { event.preventDefault(); return; }
    const saving = host?.closeMcServer();
    if (saving) {
      event.preventDefault();
      mcQuitPending = true;
      saving.then(() => { mcQuitPending = false; app.quit(); }, (error) => {
        mcQuitPending = false;
        showError('Minecraft', error.message);
      });
      return;
    }
    host?.closeAssistant();
    chess?.stop();
    try { host && host.svc.closeAll(); } catch (e) { /* kapanirken */ }
    if (sandboxQuit) return;
    const pending = closeSandbox?.();
    if (pending) {
      event.preventDefault(); sandboxQuit = true;
      pending.catch(() => {}).finally(() => app.quit());
    }
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
module.exports = { start };
