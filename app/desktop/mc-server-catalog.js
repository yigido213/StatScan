'use strict';

const fs = require('node:fs/promises');
const { createWriteStream } = require('node:fs');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { createHash } = require('node:crypto');

const AGENT = 'Kovan/0.7.1 (https://github.com/yigido213/StatScan)';
const MOJANG = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const PAPER = 'https://fill.papermc.io/v3/projects/paper';
const PURPUR = 'https://api.purpurmc.org/v2/purpur';
const FABRIC = 'https://meta.fabricmc.net/v2/versions';
const QUILT = 'https://meta.quiltmc.org/v3/versions';
const QUILT_MAVEN = 'https://maven.quiltmc.org/repository/release/org/quiltmc/quilt-installer';
const FORGE = 'https://maven.minecraftforge.net/net/minecraftforge/forge';
const NEOFORGE = 'https://maven.neoforged.net/releases/net/neoforged/neoforge';
const TYPES = ['vanilla', 'paper', 'purpur', 'fabric', 'forge', 'neoforge', 'quilt'];
const HOSTS = new Set([
  'piston-meta.mojang.com', 'piston-data.mojang.com', 'launcher.mojang.com', 'launchermeta.mojang.com',
  'fill.papermc.io', 'fill-data.papermc.io', 'api.purpurmc.org', 'meta.fabricmc.net',
  'meta.quiltmc.org', 'maven.quiltmc.org', 'maven.minecraftforge.net', 'maven.neoforged.net',
  'api.adoptium.net', 'corretto.aws', 'github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com',
  'downloads.gradle.org', 'repo.huaweicloud.com'
]);
const RELEASE = /^\d+(?:\.\d+){1,3}$/;
const BUILD = /^[a-z0-9][a-z0-9.+-]{0,95}$/i;

async function request(raw, timeout) {
  let url = new URL(raw);
  const signal = AbortSignal.timeout(timeout);
  for (let i = 0; i < 6; i++) {
    if (url.protocol !== 'https:' || url.port || url.username || url.password || !HOSTS.has(url.hostname)) {
      throw new Error('Download host is not permitted.');
    }
    const response = await fetch(url, { headers: { 'User-Agent': AGENT }, redirect: 'manual', signal });
    const next = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && next) {
      await response.body?.cancel();
      url = new URL(next, url);
      continue;
    }
    if (response.ok && response.body) return response;
    await response.body?.cancel();
    throw new Error('Download returned HTTP ' + response.status + ' (' + url.hostname + ').');
  }
  throw new Error('Too many download redirects.');
}

async function metadata(url) {
  return (await request(url, 18000)).text();
}
async function json(url) {
  return JSON.parse(await metadata(url));
}
async function maven(repo) {
  const xml = await metadata(repo + '/maven-metadata.xml');
  return [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map((match) => match[1]).filter((version) => BUILD.test(version));
}

async function download(asset, destination) {
  const response = await request(asset.url, 240000);
  const maxBytes = 320 * 1024 * 1024;
  const size = Number(response.headers.get('content-length'));
  if (size > maxBytes) {
    await response.body.cancel();
    throw new Error('Download is too large.');
  }
  const hash = asset.sha256 ? createHash('sha256') : asset.sha1 ? createHash('sha1') : null;
  let received = 0;
  const verify = new Transform({
    transform(chunk, _, next) {
      received += chunk.length;
      if (received > maxBytes) return next(new Error('Download is too large.'));
      if (hash) hash.update(chunk);
      next(null, chunk);
    }
  });
  await pipeline(Readable.fromWeb(response.body), verify, createWriteStream(destination, { flags: 'wx' }));
  if (!received || (hash && hash.digest('hex') !== (asset.sha256 || asset.sha1).toLowerCase())) {
    await fs.unlink(destination);
    throw new Error('Download integrity check failed.');
  }
}

function compareVersion(a, b) {
  return b.localeCompare(a, 'en', { numeric: true });
}

function neoMinecraft(build) {
  const parts = build.split('.').map(Number);
  if (parts.length === 4 && parts[0] >= 26) return parts.slice(0, parts[2] ? 3 : 2).join('.');
  if (parts.length === 3 && parts[0] >= 20) return [1, parts[0], ...(parts[1] ? [parts[1]] : [])].join('.');
  return '';
}

function createCatalog() {
  const requests = new Map();
  function cached(key, load, refresh = false) {
    if (refresh) requests.delete(key);
    let entry = requests.get(key);
    if (!entry || Date.now() >= entry.expires) {
      entry = { expires: Date.now() + 300000 };
      requests.set(key, entry);
      entry.value = load().catch((error) => {
        if (requests.get(key) === entry) requests.delete(key);
        throw error;
      });
    }
    return entry.value;
  }
  const manifest = (refresh) => cached('mojang', () => json(MOJANG), refresh);
  const forge = (refresh) => cached('forge', () => maven(FORGE), refresh);
  const neo = (refresh) => cached('neoforge', () => maven(NEOFORGE), refresh);

  async function versions(type, refresh = false) {
    if (type === 'vanilla') {
      return (await manifest(refresh)).versions.filter((entry) => entry.type === 'release' && RELEASE.test(entry.id))
        .map((entry) => entry.id);
    }
    if (type === 'forge' || type === 'neoforge') {
      const builds = await (type === 'forge' ? forge(refresh) : neo(refresh));
      return [...new Set(builds.map((v) => type === 'forge' ? v.split('-')[0] : neoMinecraft(v)).filter((v) => RELEASE.test(v)))]
        .sort(compareVersion);
    }
    const values = await cached(type, async () => {
      if (type === 'paper') return Object.values((await json(PAPER)).versions).flat();
      if (type === 'purpur') return (await json(PURPUR)).versions;
      if (type === 'fabric' || type === 'quilt') {
        return (await json((type === 'fabric' ? FABRIC : QUILT) + '/game'))
          .filter((v) => v.stable).map((v) => v.version);
      }
      throw new Error('Unknown server provider.');
    }, refresh);
    return [...new Set(values.filter((v) => RELEASE.test(v)))].sort(compareVersion);
  }

  async function resolve(type, version) {
    if (!TYPES.includes(type) || !RELEASE.test(version)) throw new Error('Invalid server version.');
    const release = (await manifest()).versions.find((v) => v.id === version && v.type === 'release');
    if (!release) throw new Error('Minecraft does not list this release.');
    const vanilla = await json(release.url);
    const versionParts = version.split('.').map(Number);
    let java = vanilla.javaVersion?.majorVersion || 8;
    if (type === 'paper' || type === 'purpur') {
      const [, minor, patch = 0] = versionParts;
      if (versionParts[0] === 1 && minor >= 20) java = Math.max(java, 21);
      if (versionParts[0] === 1 && minor >= 17 && minor <= 19) java = Math.max(java, 17);
      if (versionParts[0] === 1 && minor === 16 && patch === 5) java = Math.max(java, 16);
      if (versionParts[0] === 1 && (minor >= 12 && minor <= 15 || minor === 16 && patch < 5)) java = Math.max(java, 11);
    }
    const base = { java, version };
    const get = async () => {
      if (type === 'vanilla') return { ...base, asset: vanilla.downloads?.server };
      if (type === 'paper') {
        const builds = await json(PAPER + '/versions/' + version + '/builds');
        const build = builds.find((item) => item.channel === 'STABLE');
        const info = build?.downloads?.['server:default'];
        return { ...base, asset: info && { url: info.url, sha256: info.checksums?.sha256 } };
      }
      if (type === 'purpur') {
        const vv = await json(PURPUR + '/' + version);
        const build = vv.builds?.latest;
        if (!/^\d+$/.test(String(build))) return base;
        return { ...base, asset: { url: PURPUR + '/' + version + '/' + build + '/download' } };
      }
      if (type === 'fabric') {
        const [loaders, installers] = await Promise.all([json(FABRIC + '/loader/' + version), json(FABRIC + '/installer')]);
        const loader = loaders.find((entry) => entry.loader?.stable)?.loader.version;
        const installer = installers.find((entry) => entry.stable)?.version;
        if (!BUILD.test(loader || '') || !BUILD.test(installer || '')) return base;
        return { ...base, asset: { url: FABRIC + '/loader/' + version + '/' + loader + '/' + installer + '/server/jar' } };
      }
      if (type === 'quilt') {
        const [loaders, installers] = await Promise.all([json(QUILT + '/loader/' + version), maven(QUILT_MAVEN)]);
        const loader = loaders.map((value) => value.loader?.version).filter((v) => RELEASE.test(v || '')).sort(compareVersion)[0];
        const installer = installers.filter((v) => RELEASE.test(v)).sort(compareVersion)[0];
        if (!loader || !installer) return base;
        return { ...base, installer: 'quilt', build: loader,
          asset: { url: QUILT_MAVEN + '/' + installer + '/quilt-installer-' + installer + '.jar' } };
      }
      const builds = await (type === 'forge' ? forge() : neo());
      const build = builds.filter((v) => type === 'forge'
        ? v.startsWith(version + '-') && /^\d+(?:\.\d+){2,3}$/.test(v.slice(version.length + 1))
        : neoMinecraft(v) === version).sort(compareVersion)[0];
      if (!build) return base;
      const repo = type === 'forge' ? FORGE : NEOFORGE;
      return { ...base, installer: type, build, asset: { url: repo + '/' + build + '/' + type + '-' + build + '-installer.jar' } };
    };
    const info = await get();
    if (!info.asset?.url) throw new Error('No compatible stable server release is available.');
    return info;
  }

  return { versions, resolve };
}

async function javaAsset(major, jdkOnly = false) {
  const arch = process.arch === 'arm64' ? 'aarch64' : process.arch === 'ia32' ? 'x86' : 'x64';
  if (arch === 'x64' && [8, 11, 17, 21, 25].includes(major)) {
    const name = 'amazon-corretto-' + major + '-x64-windows-jdk.zip';
    const checksum = await metadata('https://corretto.aws/downloads/latest_sha256/' + name).catch(() => '');
    const sha256 = /\b[a-f0-9]{64}\b/i.exec(checksum)?.[0];
    if (sha256) return { url: 'https://corretto.aws/downloads/latest/' + name, sha256 };
  }
  for (const type of jdkOnly ? ['jdk'] : ['jre', 'jdk']) {
    const entries = await json('https://api.adoptium.net/v3/assets/latest/' + major +
      '/hotspot?architecture=' + arch + '&image_type=' + type + '&os=windows&vendor=eclipse').catch(() => []);
    const asset = entries.find((entry) => entry.binary?.package?.name.endsWith('.zip'))?.binary.package;
    if (asset?.link && /^[a-f0-9]{64}$/i.test(asset.checksum)) return { url: asset.link, sha256: asset.checksum };
  }
  throw new Error('No supported Java package was found for Java ' + major + '.');
}

module.exports = { createCatalog, download, javaAsset, TYPES, RELEASE };
