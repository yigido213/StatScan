'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { validPreset, pluginSource, modSource } = require('./mc-creator-presets.js');

const VERSIONS = {
  '1.20.1': { java: 17, api: '1.20', fabric: '0.92.6', forge: '47.4.0', pack: 15 },
  '1.21.1': { java: 21, api: '1.21.1', fabric: '0.116.6', forge: '52.0.28', pack: 34 }
};
const TARGETS = ['paper', 'purpur', 'fabric', 'forge'];
const PLUGIN = new Set(['paper', 'purpur']);
const MAX_FILES = 100;
const MAX_CONTENT = 180000;
const ID = /^[a-z][a-z0-9_]{1,39}$/;
const LABEL = /^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,59}$/u;
const disabledPaths = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;
const reservedIds = new Set(('abstract assert boolean break byte case catch char class const continue default do double ' +
  'else enum extends false final finally float for goto if implements import instanceof int interface long native new null ' +
  'package private protected public return short static strictfp super switch synchronized this throw throws transient true ' +
  'try void volatile while').split(' '));
const packageOf = id => 'dev.kovan.' + id;
const mainFile = id => 'src/main/java/dev/kovan/' + id + '/Main.java';
const clientFile = id => 'src/main/java/dev/kovan/' + id + '/Client.java';
const pluginFile = 'src/main/resources/plugin.yml';
const OWN = (obj, key) => Object.hasOwn(obj, key);
const validId = id => typeof id === 'string' && ID.test(id) && !reservedIds.has(id) && !disabledPaths.test(id);

function distinctFiles(files) {
  const names = new Set(files.map(file => file.name.toLowerCase()));
  if (names.size !== files.length) return false;
  for (const name of names) {
    for (let slash = name.indexOf('/'); slash !== -1; slash = name.indexOf('/', slash + 1)) {
      if (names.has(name.slice(0, slash))) return false;
    }
  }
  return true;
}

function validPath(name, project) {
  if (typeof name !== 'string' || name.length > 200 ||
      !name.split('/').every(segment => /^[a-z0-9_][a-z0-9_.-]*$/i.test(segment) &&
        !segment.endsWith('.') && !disabledPaths.test(segment))) return false;
  if (name.startsWith('src/main/java/dev/kovan/' + project.id + '/')) return name.endsWith('.java');
  if (PLUGIN.has(project.target)) {
    return name === pluginFile || /^src\/main\/resources\/(?!\.)(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:yml|yaml|json|txt)$/.test(name) &&
      name !== 'src/main/resources/paper-plugin.yml';
  }
  return new RegExp('^src/main/resources/(?:assets|data)/' + project.id + '/.+\\.(?:json|mcmeta|txt|mcfunction|png)$').test(name);
}

function validFile(file, project) {
  if (!validPath(file?.name, project) || typeof file.text !== 'string' ||
      file.text.length > 60000 || file.text.includes('\0')) return false;
  if (file.name.endsWith('.png')) {
    return /^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(file.text) && file.text.length % 4 === 0;
  }
  if (file.name.endsWith('.json') || file.name.endsWith('.mcmeta') || file.name === pluginFile) {
    try {
      const json = JSON.parse(file.text);
      if (file.name === pluginFile) {
        return json && typeof json === 'object' && !Array.isArray(json) &&
          Object.keys(json).every(key => key === 'commands' || key === 'permissions' || key === 'description');
      }
    } catch (_) { return false; }
  }
  return true;
}

function validProject(project) {
  return Boolean(project && validId(project.id) &&
    typeof project.name === 'string' && LABEL.test(project.name) &&
    TARGETS.includes(project.target) && typeof project.version === 'string' && OWN(VERSIONS, project.version) &&
    Array.isArray(project.files) && project.files.length <= MAX_FILES &&
    project.files.every(file => validFile(file, project)) &&
    project.files.reduce((sum, file) => sum + file.text.length, 0) <= MAX_CONTENT &&
    (project.preset === undefined || validPreset(project.preset)) && distinctFiles(project.files) &&
    project.files.some(file => file.name === mainFile(project.id) && file.text.trim()));
}

function projectFiles(project) {
  const { id, name, target, version, files } = project;
  const { java, api, pack, fabric, forge } = VERSIONS[version];
  const main = packageOf(id) + '.Main';
  const add = (file, text) => result.push({ name: file, text });
  const result = files.filter(file => file.name !== pluginFile);
  let plugins = "id 'java'";
  let repos = 'mavenCentral()';
  let setup = '';
  let dependencies = '';
  const pluginRepos = [];
  if (PLUGIN.has(target)) {
    const paper = 'https://repo.papermc.io/repository/maven-public/';
    const purpur = 'https://repo.purpurmc.org/snapshots/';
    repos += "\n    maven { url = '" + paper + "' }\n    maven { url = '" + purpur + "' }";
    const artifact = target === 'purpur' ? 'org.purpurmc.purpur:purpur-api' : 'io.papermc.paper:paper-api';
    dependencies = "compileOnly '" + artifact + ':' + version + "-R0.1-SNAPSHOT'";
    const metadata = files.find(file => file.name === pluginFile);
    add(pluginFile, JSON.stringify({
      ...(metadata ? JSON.parse(metadata.text) : {}), name: /^[a-z0-9 _.-]+$/i.test(name) ? name.replace(/ /g, '_') : id,
      version: '1.0.0', main, 'api-version': api
    }, null, 2) + '\n');
  } else if (target === 'fabric') {
    const maven = 'https://maven.fabricmc.net/';
    pluginRepos.push(maven);
    repos += "\n    maven { url = '" + maven + "' }";
    plugins += "\n    id 'fabric-loom' version '1.10.5'";
    dependencies = [
      "minecraft 'com.mojang:minecraft:" + version + "'",
      'mappings loom.officialMojangMappings()',
      "modImplementation 'net.fabricmc:fabric-loader:0.16.14'",
      "modImplementation 'net.fabricmc.fabric-api:fabric-api:" + fabric + '+' + version + "'"
    ].join('\n    ');
    add('src/main/resources/fabric.mod.json', JSON.stringify({
      schemaVersion: 1, id, version: '1.0.0', name, environment: '*',
      entrypoints: { main: [main], ...(files.some(file => file.name === clientFile(id)) &&
        { client: [packageOf(id) + '.Client'] }) },
      depends: { fabricloader: '>=0.16.14', minecraft: version, java: '>=' + java, 'fabric-api': '*' }
    }, null, 2) + '\n');
  } else {
    const maven = 'https://maven.minecraftforge.net/';
    pluginRepos.push(maven);
    plugins += "\n    id 'net.minecraftforge.gradle' version '6.0.54'";
    dependencies = "minecraft 'net.minecraftforge:forge:" + version + '-' + forge + "'";
    setup = "minecraft {\n    mappings channel: 'official', version: '" + version + "'\n" +
      (java === 21 ? '    reobf = false\n' : '') + '}\n';
    if (java === 21) {
      dependencies += "\n    implementation('net.sf.jopt-simple:jopt-simple:5.0.4') { version { strictly '5.0.4' } }";
    } else {
      setup += "tasks.named('jar') { finalizedBy 'reobfJar' }\n";
    }
    const major = forge.split('.')[0];
    add('src/main/resources/META-INF/mods.toml', [
      'modLoader="javafml"', 'loaderVersion="[' + major + ',)"', 'license="All Rights Reserved"', '',
      '[[mods]]', 'modId="' + id + '"', 'version="1.0.0"', 'displayName=' + JSON.stringify(name), '',
      ...[['forge', '[' + forge + ',)'], ['minecraft', '[' + version + ']']].flatMap(([dep, range]) => [
        '[[dependencies.' + id + ']]', 'modId="' + dep + '"', 'mandatory=true', 'versionRange="' + range + '"',
        'ordering="NONE"', 'side="BOTH"', ''
      ])
    ].join('\n'));
    add('src/main/resources/pack.mcmeta', JSON.stringify({ pack: { pack_format: pack, description: name } }) + '\n');
  }
  add('settings.gradle', 'pluginManagement {\n    repositories {\n        gradlePluginPortal()\n' +
    pluginRepos.map(url => "        maven { url = '" + url + "' }\n").join('') + '    }\n}\n' +
    "rootProject.name = '" + id + "'\n");
  add('build.gradle', "plugins {\n    " + plugins + "\n}\n\ngroup = 'dev.kovan'\nversion = '1.0.0'\n" +
    '\nrepositories {\n    ' + repos + '\n}\n\n' + setup + '\ndependencies {\n    ' + dependencies +
    '\n}\n\njava {\n    toolchain.languageVersion = JavaLanguageVersion.of(' + java + ')\n}\n' +
    "\ntasks.withType(JavaCompile).configureEach {\n    options.encoding = 'UTF-8'\n    options.compilerArgs += '-proc:none'\n}\n");
  if (!PLUGIN.has(target)) add('gradle.properties', 'org.gradle.jvmargs=-Xmx2G -Dfile.encoding=UTF-8\n');
  return result;
}

function generate(input) {
  if (!input || typeof input.name !== 'string' || !LABEL.test(input.name) ||
      !TARGETS.includes(input.target) || typeof input.version !== 'string' || !OWN(VERSIONS, input.version) ||
      !validPreset(input.preset)) return { error: 'request' };
  const { name, target, version } = input;
  const slug = name.toLowerCase().replace(/ı/g, 'i').normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 34);
  const id = input.id === undefined
    ? (validId(slug) && !/^(?:minecraft|forge|fabric|javafml)$/.test(slug) ? slug : 'kovan_' + (slug || 'project'))
    : input.id;
  if (!validId(id)) return { error: 'request' };
  const preset = { features: [...input.preset.features], welcome: input.preset.welcome };
  const project = { id, name, target, version, preset, files: [] };
  if (PLUGIN.has(target)) {
    const { source, metadata } = pluginSource(id, preset);
    project.files.push({ name: mainFile(id), text: source }, { name: pluginFile, text: JSON.stringify(metadata, null, 2) });
  } else project.files.push({ name: mainFile(id), text: modSource(id, target, preset) });
  return validProject(project) ? { project } : { error: 'request' };
}

function createMcCreator({ dataDir, build }) {
  const workspace = path.join(dataDir, 'projects.json');

  function validWorkspace(value) {
    return Boolean(value && Array.isArray(value.projects) && value.projects.length <= 20 &&
      Number.isInteger(value.active) && value.active >= -1 && value.active < value.projects.length &&
      value.projects.every(entry => validProject(entry?.project)));
  }

  return {
    generate,
    async load() {
      try {
        const value = JSON.parse(await fs.readFile(workspace, 'utf8'));
        return validWorkspace(value) ? value : { error: 'storage' };
      } catch (error) {
        return error.code === 'ENOENT' ? { active: -1, projects: [] } : { error: 'storage' };
      }
    },
    async save(value) {
      if (!validWorkspace(value)) return { error: 'request' };
      const temp = workspace + '.' + randomUUID() + '.tmp';
      try {
        await fs.mkdir(dataDir, { recursive: true });
        await fs.writeFile(temp, JSON.stringify(value), { flag: 'wx' });
        await fs.rename(temp, workspace);
        return { ok: true };
      } catch (_) {
        return { error: 'storage' };
      } finally {
        await fs.rm(temp, { force: true }).catch(() => {});
      }
    },
    sources: project => validProject(project) ? { files: projectFiles(project) } : { error: 'request' },
    build: project => !validProject(project) ? { error: 'request' }
      : build ? build(project, projectFiles(project), VERSIONS[project.version].java) : { error: 'unsupported' }
  };
}

module.exports = { createMcCreator };
