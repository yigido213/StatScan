'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createCatalog, download, javaAsset, TYPES, RELEASE } = require('./mc-server-catalog.js');

const run = promisify(execFile);
const INFO = '.kovan-server.json';
const READY = /\bDone \([0-9.]+s\)!/;
const SYS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');

function validName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 64 && name === name.trim() &&
    !/[<>:"/\\|?*\x00-\x1f]|\.$/.test(name) && !/^(?:CON|PRN|AUX|NUL|COM\d|LPT\d)(?:\.|$)/i.test(name) &&
    !name.startsWith('.');
}

function validate(req) {
  return Boolean(req && validName(req.name) && TYPES.includes(req.type) &&
    typeof req.version === 'string' && RELEASE.test(req.version) &&
    Number.isInteger(req.min) && Number.isInteger(req.max) && req.min >= 512 && req.max <= 131072 &&
    req.min <= req.max && typeof req.lan === 'boolean' && req.acceptEula === true);
}

function javaOptions() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^(_JAVA_OPTIONS|JAVA_TOOL_OPTIONS|JDK_JAVA_OPTIONS)$/i.test(key)) delete env[key];
  return { windowsHide: true, env };
}

async function isFile(file) {
  return (await fs.lstat(file).catch(() => null))?.isFile() === true;
}

async function exists(target) {
  return Boolean(await fs.lstat(target).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }));
}

async function javaMajor(file) {
  try {
    const result = await run(file, ['-version'], { ...javaOptions(), timeout: 8000 });
    const match = /version\s+"(1\.)?(\d+)/.exec(result.stdout + result.stderr);
    return Number(match?.[2]);
  } catch {
    return 0;
  }
}

async function javaFor(major, runtimeDir, progress, fetchAsset = javaAsset, jdkOnly = false) {
  const dest = path.join(runtimeDir, 'java-' + major);
  const cached = path.join(dest, 'bin', 'java.exe');
  const supported = async file => (!jdkOnly || await isFile(path.join(path.dirname(file), 'javac.exe'))) &&
    await javaMajor(file) === major;
  if (await supported(cached)) return cached;
  const home = process.env.JAVA_HOME;
  const found = await run(path.join(SYS, 'where.exe'), ['java.exe'],
    { ...javaOptions(), timeout: 5000 }).then(({ stdout }) => stdout.trim().split(/\r?\n/), () => []);
  const candidates = [...new Set([...(home ? [path.join(home, 'bin', 'java.exe')] : []), ...found])];
  for (const candidate of candidates) {
    if (path.isAbsolute(candidate) && await supported(candidate)) return candidate;
  }
  progress('java');
  await fs.mkdir(runtimeDir, { recursive: true });
  const temp = await fs.mkdtemp(path.join(runtimeDir, '.java-'));
  try {
    const bundle = path.join(temp, 'runtime.zip');
    await download(await fetchAsset(major, jdkOnly), bundle);
    await run(path.join(SYS, 'tar.exe'), ['-xf', bundle, '-C', temp], { ...javaOptions(), timeout: 120000 });
    const folders = await fs.readdir(temp, { withFileTypes: true });
    const candidates = folders.filter((entry) => entry.isDirectory()).map((entry) => path.join(temp, entry.name));
    const available = await Promise.all(candidates.map((candidate) => isFile(path.join(candidate, 'bin', 'java.exe'))));
    const source = candidates[available.indexOf(true)];
    if (!source || !(await supported(path.join(source, 'bin', 'java.exe')))) {
      throw new Error('Java ' + major + ' could not be validated.');
    }
    if (await exists(dest)) throw new Error('The cached Java folder needs to be repaired: ' + dest);
    await fs.rename(source, dest);
    return cached;
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}

function launchArgs(profile) {
  const options = ['-Xms' + profile.min + 'M', '-Xmx' + profile.max + 'M'];
  if (profile.launch === 'forge-args') {
    const group = profile.type === 'forge' ? 'net/minecraftforge/forge/' : 'net/neoforged/neoforge/';
    return [...options, '@libraries/' + group + profile.build + '/win_args.txt', 'nogui'];
  }
  const jar = profile.launch === 'quilt' ? 'quilt-server-launch.jar'
    : profile.launch === 'forge-jar' ? 'forge-' + profile.build + '.jar'
      : profile.launch === 'forge-universal' ? 'forge-' + profile.build + '-universal.jar' : 'server.jar';
  return [...options, '-jar', jar, 'nogui'];
}

function propertiesName(name) {
  return name.replace(/[^ -~]|[\\=:#!]/gu, (character) => character.split('')
    .map((char) => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')).join(''));
}

function batch(java, args) {
  const quoted = [java, ...args].map((value) => '"' + value.replace(/%/g, '%%') + '"');
  return ['@echo off', 'chcp 65001 >nul', 'setlocal DisableDelayedExpansion', 'cd /d "%~dp0" || exit /b 1',
    quoted.join(' '), 'exit /b %errorlevel%', ''].join('\r\n');
}

async function installServer(stage, java, info, type, progress, fetchAsset) {
  const file = path.join(stage, info.installer ? 'installer.jar' : 'server.jar');
  progress('server');
  await fetchAsset(info.asset, file);
  if (!info.installer) return 'jar';
  progress('installer');
  const params = type === 'quilt' ? ['install', 'server', info.version, info.build, '--download-server'] : ['--installServer'];
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await run(java, ['-jar', file, ...params], { ...javaOptions(), cwd: stage, timeout: 300000, maxBuffer: 4 * 1024 * 1024 });
      break;
    } catch (error) {
      const output = String(error.stderr || '') + '\n' + String(error.stdout || '');
      if (attempt === 0 && /libraries failed to download/i.test(output)) continue;
      throw new Error('Installer failed. ' + (output.trim() || error.message).slice(-800));
    }
  }

  if (type === 'quilt') {
    const folder = path.join(stage, 'server');
    if (await isFile(path.join(folder, 'quilt-server-launch.jar'))) {
      for (const entry of await fs.readdir(folder)) await fs.rename(path.join(folder, entry), path.join(stage, entry));
      await fs.rmdir(folder);
    }
    if (await isFile(path.join(stage, 'quilt-server-launch.jar'))) return 'quilt';
  } else {
    const group = type === 'forge' ? 'net/minecraftforge/forge' : 'net/neoforged/neoforge';
    if (await isFile(path.join(stage, 'libraries', group, info.build, 'win_args.txt'))) return 'forge-args';
    if (type === 'forge' && await isFile(path.join(stage, 'forge-' + info.build + '.jar'))) return 'forge-jar';
    if (type === 'forge' && await isFile(path.join(stage, 'forge-' + info.build + '-universal.jar'))) return 'forge-universal';
  }
  throw new Error('Installer did not create the expected server start files.');
}

function validProfile(value, name) {
  if (!validate({ ...value, acceptEula: true }) || value.name !== name || !Number.isInteger(value.java) ||
      value.java < 8 || value.java > 99) return false;
  if (value.type === 'quilt') return value.launch === 'quilt';
  if (value.type !== 'forge' && value.type !== 'neoforge') return value.launch === 'jar';
  if (typeof value.build !== 'string' || !/^[0-9][0-9.-]{2,80}$/.test(value.build)) return false;
  return value.launch === 'forge-args' || (value.type === 'forge' && ['forge-jar', 'forge-universal'].includes(value.launch));
}

function createMcServerManager({ defaultRoot, dataDir, chooseRoot, reveal, confirm, trash, catalog = createCatalog(),
  resolveJava = javaFor, fetchAsset = download, spawnServer = spawn, totalMemory = os.totalmem() }) {
  const settings = path.join(dataDir, 'kovan-mc-servers.json');
  const runtime = path.join(dataDir, 'kovan-mc-java');
  let root;
  let busy = false;
  let active = null;
  let log = '';
  let task = null;

  async function currentRoot() {
    if (root) return root;
    const saved = await fs.readFile(settings, 'utf8').then(JSON.parse).catch(() => null);
    root ||= typeof saved?.root === 'string' && path.isAbsolute(saved.root) ? saved.root : defaultRoot;
    return root;
  }

  async function readProfile(directory, name) {
    if (!validName(name)) return null;
    const target = path.join(directory, name);
    if (!(await fs.lstat(target).catch(() => null))?.isDirectory()) return null;
    const file = path.join(target, INFO);
    const stat = await fs.lstat(file).catch(() => null);
    if (!stat?.isFile() || stat.size > 8192) return null;
    const values = await fs.readFile(file, 'utf8').then(JSON.parse).catch(() => null);
    return validProfile(values, name) ? values : null;
  }

  async function state() {
    const directory = await currentRoot();
    const entries = await fs.readdir(directory, { withFileTypes: true }).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
      return [];
    });
    const profiles = await Promise.all(entries.filter((entry) => entry.isDirectory()).map((entry) => readProfile(directory, entry.name)));
    return { root: directory, profiles: profiles.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name)),
      active: active && { name: active.name, state: active.state }, limit: Math.floor(totalMemory / 1048576),
      task, log };
  }

  async function browse() {
    if (busy || active) return { error: 'busy' };
    busy = true;
    try {
      const value = await chooseRoot(await currentRoot());
      if (!value) return { cancelled: true };
      await fs.mkdir(dataDir, { recursive: true });
      await fs.writeFile(settings, JSON.stringify({ root: value }));
      root = value;
      return { ok: true };
    } finally { busy = false; }
  }

  async function install(req) {
    if (!validate(req)) return { error: 'input' };
    if (req.max > Math.floor(totalMemory / 1048576)) return { error: 'memory' };
    if (busy || active) return { error: 'busy' };
    busy = true;
    let stage;
    const progress = (step) => { task = { name: req.name, step }; };
    progress('catalog');
    try {
      const directory = await currentRoot();
      await fs.mkdir(directory, { recursive: true });
      const destination = path.join(directory, req.name);
      if (await exists(destination)) return { error: 'exists' };
      const info = await catalog.resolve(req.type, req.version);
      const java = await resolveJava(info.java, runtime, progress);
      stage = await fs.mkdtemp(path.join(directory, '.kovan-install-'));
      const launch = await installServer(stage, java, info, req.type, progress, fetchAsset);
      const { name, type, version, min, max, lan } = req;
      const profile = { name, type, version, min, max, lan, java: info.java, launch, build: info.build };
      await fs.writeFile(path.join(stage, 'eula.txt'), 'eula=true\n');
      await fs.writeFile(path.join(stage, 'server.properties'), ['motd=' + propertiesName(name),
        'level-name=world', 'server-ip=' + (lan ? '' : '127.0.0.1'), 'server-port=25565',
        'online-mode=true', 'enable-rcon=false', ''].join('\n'));
      await fs.writeFile(path.join(stage, 'start.bat'), batch(java, launchArgs(profile)));
      await fs.writeFile(path.join(stage, INFO), JSON.stringify(profile, null, 2));
      if (await exists(destination)) return { error: 'exists' };
      await fs.rename(stage, destination);
      stage = null;
      return { ok: true };
    } catch (error) {
      return { error: 'install', message: String(error.message).slice(0, 900) };
    } finally {
      if (stage) await fs.rm(stage, { recursive: true, force: true }).catch(() => {});
      task = null;
      busy = false;
    }
  }

  async function start(name, restart = false) {
    if (busy || (!restart && active)) return { error: 'busy' };
    if (restart && (active?.name !== name || active?.state !== 'running')) return { error: 'not-running' };
    busy = true;
    try {
      const directory = await currentRoot();
      const profile = await readProfile(directory, name);
      if (!profile) return { error: 'profile' };
      const cwd = path.join(directory, name);
      if (!/^eula=true\s*$/m.test(await fs.readFile(path.join(cwd, 'eula.txt'), 'utf8').catch(() => ''))) {
        return { error: 'eula' };
      }
      const java = await resolveJava(profile.java, runtime, (step) => { task = { name, step }; });
      if (restart) {
        if (active?.name !== name || active.state !== 'running') return { error: 'not-running' };
        task = { name, step: 'restart' };
        if (await waitForStop(60000) !== 0) return { error: 'restart' };
      }
      const child = spawnServer(java, launchArgs(profile), { ...javaOptions(), cwd, stdio: ['pipe', 'pipe', 'pipe'] });
      const item = { name, state: 'starting', child };
      active = item;
      log = '';
      const record = (data) => {
        log = (log + data).slice(-24000);
        if (item.state === 'starting' && READY.test(log)) item.state = 'running';
      };
      child.stdout?.setEncoding('utf8').on('data', record);
      child.stderr?.setEncoding('utf8').on('data', record);
      child.stdin?.on('error', () => {});
      child.once('error', (error) => {
        record('\n' + error.message + '\n');
        if (active === item) active = null;
      });
      child.once('close', (code) => {
        record('\n' + (code === 0 ? '[Server stopped]' : '[Server exited: ' + code + ']') + '\n');
        if (active === item) active = null;
      });
      return { ok: true };
    } catch (error) {
      return { error: restart ? 'restart' : 'start', message: String(error.message).slice(0, 900) };
    } finally {
      busy = false;
      task = null;
    }
  }

  function stop() {
    if (!active) return { error: 'profile' };
    if (active.state !== 'stopping') {
      active.state = 'stopping';
      active.child.stdin?.write('stop\n');
    }
    return { ok: true };
  }

  async function open(name) {
    const directory = await currentRoot();
    if (!await readProfile(directory, name)) return { error: 'profile' };
    const error = await reveal(path.join(directory, name));
    return error ? { error: 'operation' } : { ok: true };
  }

  async function remove(name) {
    if (!validName(name)) return { error: 'profile' };
    if (busy) return { error: 'busy' };
    if (active?.name === name) return { error: 'active-delete' };
    busy = true;
    try {
      const directory = await currentRoot();
      if (!await readProfile(directory, name)) return { error: 'profile' };
      const accepted = await confirm({ title: 'Minecraft sunucusunu sil',
        message: '“' + name + '” sunucusunun klasörü dünya ve ayarlarıyla birlikte Geri Dönüşüm Kutusu’na taşınacak.',
        ok: 'Sil', danger: true });
      if (!accepted) return { cancelled: true };
      if (!await readProfile(directory, name)) return { error: 'profile' };
      await trash(path.join(directory, name));
      return { ok: true };
    } catch (error) {
      return { error: 'delete', message: String(error.message).slice(0, 900) };
    } finally {
      busy = false;
    }
  }

  function waitForStop(timeout = 20000) {
    if (!active) return null;
    const child = active.child;
    return new Promise((resolve, reject) => {
      const closed = (code) => { clearTimeout(timer); resolve(code); };
      const timer = setTimeout(() => {
        child.removeListener('close', closed);
        reject(new Error('Minecraft sunucusu hâlâ kapanıyor.'));
      }, timeout);
      child.once('close', closed);
      stop();
    });
  }

  function shutdown() {
    if (busy) return Promise.reject(new Error('Minecraft sunucu işlemi sürüyor.'));
    return waitForStop();
  }

  return { state, browse, install, start: (name) => start(name), restart: (name) => start(name, true), stop, open, remove, shutdown,
    versions: (type, refresh) => catalog.versions(type, refresh) };
}

module.exports = { createMcServerManager, launchArgs, validName, validate, javaFor };
