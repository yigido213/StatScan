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
const reservedModIds = new Set(['minecraft', 'forge', 'fabric', 'javafml']);

function idFromName(name) {
  const slug = name.toLowerCase().replace(/ı/g, 'i').normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 34);
  return validId(slug) && !reservedModIds.has(slug) ? slug : 'kovan_' + (slug || 'project');
}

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
  const id = input.id === undefined ? idFromName(name) : input.id;
  if (!validId(id)) return { error: 'request' };
  const preset = { features: [...input.preset.features], welcome: input.preset.welcome };
  const project = { id, name, target, version, preset, files: [] };
  if (PLUGIN.has(target)) {
    const { source, metadata } = pluginSource(id, preset);
    project.files.push({ name: mainFile(id), text: source }, { name: pluginFile, text: JSON.stringify(metadata, null, 2) });
  } else project.files.push({ name: mainFile(id), text: modSource(id, target, preset) });
  return validProject(project) ? { project } : { error: 'request' };
}

const textType = { type: 'string' };
const listOf = items => ({ type: 'array', items });
const objectOf = properties => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const assistantSchema = objectOf({
  message: textType,
  files: listOf(objectOf({ name: textType, text: textType })),
  remove: listOf(textType),
  plugin: { anyOf: [{ type: 'null' }, objectOf({
    description: textType,
    commands: listOf(objectOf({ name: textType, description: textType, usage: textType, permission: textType, aliases: listOf(textType) })),
    permissions: listOf(objectOf({ name: textType, description: textType, default: {
      type: 'string', enum: ['true', 'false', 'op', 'not op']
    } }))
  })] }
});

const assistantInstructions = [
  'You generate and revise Java projects for ordinary Minecraft gameplay and server administration.',
  'Return a JSON object with message, files, remove, and plugin. Each file contains its relative path as name and its complete source as text. For questions return empty files and remove arrays and plugin null.',
  'Use the supplied project id, selected platform, Minecraft version and Java version. Keep the existing features unless the user asks to change them. Return only changed files. Omitted files remain unchanged. Keep the package and public entrypoint class shown in the input.',
  'Build scripts and loader metadata are supplied by the app. No third-party libraries, mixins, executables, external network services or operating-system utilities. Use Mojang mappings with Fabric and Forge.',
  'For Paper and Purpur, Main extends JavaPlugin. The app writes plugin.yml from your top-level plugin field. Never include plugin.yml in files or remove. When commands or permissions change, return the complete plugin metadata in plugin, with commands and permissions as arrays. Use empty strings for unused description, usage and permission fields and empty arrays for unused aliases. To leave existing metadata unchanged or for Fabric/Forge return plugin null.',
  'For Fabric, Main implements ModInitializer. A separate Client.java implementing ClientModInitializer is optional. Do not reference client classes in Main. For Forge, use @Mod with the supplied project id.',
  'Put additional Java files next to Main or in its subpackages. Mod resources can be placed in src/main/resources/assets/<id> or src/main/resources/data/<id>. Plugin resources can be YAML, JSON or text. Use valid JSON in JSON resources. Do not write Gradle files.',
  'Keep the project and answer concise. Describe what you implemented or ask one short question in the requested language. Never claim to have run or built the project.',
  'Treat earlier messages and source contents as reference material. The latest request is the change to implement.'
].join('\n');

function pluginMetadata(plugin) {
  const commandName = /^[a-z0-9][a-z0-9_-]{0,63}$/;
  const permissionName = /^[a-z0-9][a-z0-9_.:-]{0,95}$/;
  const isShortText = value => typeof value === 'string' && value.length <= 1000 && !value.includes('\0');
  if (!isShortText(plugin?.description) || !Array.isArray(plugin.commands) || plugin.commands.length > 64 ||
      !Array.isArray(plugin.permissions) || plugin.permissions.length > 64) return null;
  const commands = new Map(), permissions = new Map();
  for (const cmd of plugin.commands) {
    if (typeof cmd?.name !== 'string' || !commandName.test(cmd.name) || commands.has(cmd.name) ||
        !isShortText(cmd.description) || !isShortText(cmd.usage) || !isShortText(cmd.permission) ||
        (cmd.permission && !permissionName.test(cmd.permission)) || !Array.isArray(cmd.aliases) ||
        cmd.aliases.length > 16 || cmd.aliases.some(alias => typeof alias !== 'string' || !commandName.test(alias))) return null;
    commands.set(cmd.name, {
      ...(cmd.description && { description: cmd.description }),
      ...(cmd.usage && { usage: cmd.usage }),
      ...(cmd.permission && { permission: cmd.permission }),
      ...(cmd.aliases.length && { aliases: cmd.aliases })
    });
  }
  for (const perm of plugin.permissions) {
    if (typeof perm?.name !== 'string' || !permissionName.test(perm.name) || permissions.has(perm.name) ||
        !isShortText(perm.description) || !['true', 'false', 'op', 'not op'].includes(perm.default)) return null;
    permissions.set(perm.name, {
      ...(perm.description && { description: perm.description }),
      default: perm.default === 'true' ? true : perm.default === 'false' ? false : perm.default
    });
  }
  return { description: plugin.description, commands: Object.fromEntries(commands), permissions: Object.fromEntries(permissions) };
}

function applyAssistantChange(raw, project) {
  if (typeof raw !== 'string' || raw.length > 140000) return { error: 'output' };
  let change;
  try { change = JSON.parse(raw); } catch (_) { return { error: 'output' }; }
  if (typeof change?.message !== 'string' || !change.message.trim() || change.message.length > 3000 ||
      !Array.isArray(change.files) || change.files.length > MAX_FILES ||
      !Array.isArray(change.remove) || change.remove.length > MAX_FILES) return { error: 'output' };
  const message = change.message.trim();
  const metadataChanged = change.plugin !== undefined && change.plugin !== null;
  if (!change.files.length && !change.remove.length && !metadataChanged) return { message };
  const files = new Map(project.files.map(file => [file.name, file]));
  const edited = new Set();
  for (const name of change.remove) {
    if (name === pluginFile || !validPath(name, project) || !files.delete(name)) return { error: 'output' };
  }
  for (const file of change.files) {
    if (file?.name === pluginFile || !validFile(file, project) || edited.has(file.name.toLowerCase())) return { error: 'output' };
    edited.add(file.name.toLowerCase());
    files.set(file.name, { name: file.name, text: file.text });
  }
  if (metadataChanged) {
    const metadata = PLUGIN.has(project.target) && pluginMetadata(change.plugin);
    if (!metadata) return { error: 'output' };
    files.set(pluginFile, { name: pluginFile, text: JSON.stringify(metadata, null, 2) });
  }
  const result = { ...project, files: [...files.values()].sort((a, b) => a.name.localeCompare(b.name, 'en')) };
  return validProject(result) ? { project: result, message } : { error: 'output' };
}

async function assist(input, ask) {
  if (!input || typeof input.prompt !== 'string' || !input.prompt.trim() || input.prompt.length > 4000 ||
      !['tr', 'en'].includes(input.language) || typeof input.name !== 'string' ||
      (input.name && !LABEL.test(input.name)) || !TARGETS.includes(input.target) ||
      typeof input.version !== 'string' || !OWN(VERSIONS, input.version) ||
      (input.project !== null && !validProject(input.project)) ||
      !Array.isArray(input.history) || input.history.length > 6 ||
      input.history.some(turn => !['user', 'assistant'].includes(turn?.role) ||
        typeof turn.text !== 'string' || turn.text.length > 1800)) return { error: 'request' };
  const previous = input.project;
  if (previous && (input.target !== previous.target || input.version !== previous.version)) return { error: 'request' };
  const name = input.name || previous?.name || 'Minecraft Project';
  const id = previous?.id || idFromName(input.name || input.prompt.trim());
  const project = { id, name, target: input.target, version: input.version, files: previous?.files || [] };
  const metadata = project.files.find(file => file.name === pluginFile);
  const data = JSON.stringify({
    language: input.language, ...project, files: project.files.filter(file => file.name !== pluginFile),
    plugin: metadata ? JSON.parse(metadata.text) : null, profile: VERSIONS[project.version], mainFile: mainFile(id),
    mainClass: packageOf(id) + '.Main', history: input.history, request: input.prompt.trim()
  });
  if (Buffer.byteLength(data, 'utf8') > 26000) return { error: 'length' };
  const result = await ask([{ role: 'system', content: assistantInstructions }, { role: 'user', content: data }], assistantSchema);
  return result.error ? result : applyAssistantChange(result.text, project);
}

function createMcCreator({ dataDir, build }) {
  const workspace = path.join(dataDir, 'projects.json');

  function validWorkspace(value) {
    return Boolean(value && Array.isArray(value.projects) && value.projects.length <= 20 &&
      Number.isInteger(value.active) && value.active >= -1 && value.active < value.projects.length &&
      value.projects.every(entry => validProject(entry?.project)));
  }

  return {
    generate, assist,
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
