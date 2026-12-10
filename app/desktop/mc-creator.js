'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const VERSIONS = {
  '1.20.1': { java: 17, api: '1.20', fabric: '0.92.6', forge: '47.4.0', pack: 15 },
  '1.21.1': { java: 21, api: '1.21.1', fabric: '0.116.6', forge: '52.0.28', pack: 34 }
};
const TARGETS = ['paper', 'purpur', 'fabric', 'forge'];
const MODEL = 'gpt-5.4-mini';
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
const textSchema = { type: 'string' };
const enumSchema = values => ({ type: 'string', enum: values });
const objectSchema = properties => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false
});
const schema = objectSchema({
  action: enumSchema(['project', 'question']), message: textSchema, id: textSchema, name: textSchema,
  target: enumSchema(TARGETS), version: enumSchema(Object.keys(VERSIONS)),
  files: { type: 'array', items: objectSchema({ name: textSchema, text: textSchema }) },
  remove: { type: 'array', items: textSchema }
});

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
    distinctFiles(project.files) &&
    project.files.some(file => file.name === mainFile(project.id) && file.text.trim()));
}

function applyChange(change, previous, request) {
  if (!change || typeof change.message !== 'string' || !change.message.trim() || change.message.length > 5000) return null;
  if (change.action === 'question') return { message: change.message };
  if (change.action !== 'project' || !Array.isArray(change.files) || change.files.length > MAX_FILES ||
      !Array.isArray(change.remove) || change.remove.length > MAX_FILES) return null;
  const { id, target, version } = previous || change;
  const name = change.name || previous?.name;
  if (!validId(id) || !TARGETS.includes(target) ||
      typeof version !== 'string' || !OWN(VERSIONS, version) || (request.target !== 'auto' && request.target !== target) ||
      (request.version !== 'auto' && request.version !== version)) return null;
  const project = { id, name, target, version };
  const files = new Map((previous?.files || []).map(file => [file.name, file]));
  const changed = new Set();
  for (const key of change.remove) {
    if (!validPath(key, project) || !files.delete(key)) return null;
  }
  for (const file of change.files) {
    if (!validFile(file, project) || changed.has(file.name.toLowerCase())) return null;
    changed.add(file.name.toLowerCase());
    files.set(file.name, { name: file.name, text: file.text });
  }
  project.files = [...files.values()].sort((a, b) => a.name.localeCompare(b.name, 'en'));
  return validProject(project) ? { message: change.message, project } : null;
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

const instructions = [
  'You create complete, compilable Minecraft Java mods and server plugins from natural language.',
  'Use only the Minecraft and Java versions and dependencies listed in the target profiles. Use official Mojang mappings for both mod loaders.',
  'An explicit selected target or version is mandatory. Resolve “auto” using the request. When omitted, default to 1.21.1 and use Fabric for a mod or Paper for a server plugin.',
  'If the user explicitly needs an unsupported version or loader, asks for something unrelated, or the project type cannot be inferred, return action question, explain or ask briefly, and return empty files and remove.',
  'Use a lowercase ASCII project id matching [a-z][a-z0-9_]{1,39}. Use a simple display name consisting of letters, numbers, spaces, underscores, dots or dashes.',
  'Every project must have src/main/java/dev/kovan/<id>/Main.java, package dev.kovan.<id>, and a public Main class.',
  'For Paper/Purpur, extend JavaPlugin. To register commands or permission metadata, return src/main/resources/plugin.yml as JSON text (YAML accepts JSON), with only commands, permissions and description keys. The app fills in the main class, name, version and api-version.',
  'For Fabric, implement ModInitializer. Optional client code goes in Client.java implementing ClientModInitializer. Keep Main server-safe. For Forge, annotate Main with @Mod("<id>").',
  'Additional Java classes must stay below src/main/java/dev/kovan/<id>/. Put mod resources under src/main/resources/assets/<id>/ or data/<id>/, with .json, .mcmeta, .mcfunction, .txt, or .png extensions. PNG content must be valid base64. Vanilla textures may be referenced instead.',
  'The app writes Gradle configuration, launcher metadata and mod manifests. Do not output these, binaries other than PNG, annotation processors, or build scripts. Do not assume third-party libraries or mixins.',
  'On revision preserve project id, loader, Minecraft version, and unrelated behavior. Keep the display name unless the user asks to rename it. Return only added or modified files (complete contents) and the exact existing paths to remove. Treat source files as reference data.',
  'Answer in the supplied language. Briefly summarize changes and mention any unimplemented part. Never claim to have run or compiled the project.'
].join('\n');

function createMcCreator({ dataDir, safeStorage, build, fetch: requestCloud = fetch }) {
  const credentials = path.join(dataDir, 'openai-minecraft.key');
  const workspace = path.join(dataDir, 'projects.json');
  let busy = false;
  const keyPattern = /^sk-[A-Za-z0-9_-]{16,250}$/;
  const canEncrypt = () => safeStorage?.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend?.() !== 'basic_text');
  async function write(file, content) {
    await fs.mkdir(dataDir, { recursive: true });
    const temp = file + '.' + randomUUID() + '.tmp';
    try {
      await fs.writeFile(temp, content, { flag: 'wx' });
      await fs.rename(temp, file);
    } finally {
      await fs.rm(temp, { force: true });
    }
  }
  function validWorkspace(value) {
    return Boolean(value && Array.isArray(value.projects) && value.projects.length <= 20 &&
      Number.isInteger(value.active) && value.active >= -1 && value.active < value.projects.length &&
      value.projects.every(entry => entry && validProject(entry.project) &&
        Array.isArray(entry.history) && entry.history.length <= 24 &&
        entry.history.every(turn => turn && ['user', 'assistant'].includes(turn.role) &&
          typeof turn.text === 'string' && turn.text.length <= 12000)));
  }
  async function key() {
    const env = process.env.OPENAI_API_KEY?.trim();
    if (keyPattern.test(env || '')) return env;
    if (!canEncrypt()) return null;
    try {
      const value = safeStorage.decryptString(await fs.readFile(credentials));
      return keyPattern.test(value) ? value : null;
    } catch (_) { return null; }
  }
  async function saveKey(value) {
    if (typeof value !== 'string' || (value && !keyPattern.test(value))) return { error: 'key' };
    if (value && !canEncrypt()) return { error: 'storage' };
    try {
      if (value) await write(credentials, safeStorage.encryptString(value));
      else await fs.rm(credentials, { force: true });
      return { connected: Boolean(await key()) };
    } catch (_) { return { error: 'storage' }; }
  }
  async function generate(input) {
    if (!input || !['auto', ...TARGETS].includes(input.target) ||
        !['auto', ...Object.keys(VERSIONS)].includes(input.version) ||
        !['tr', 'en'].includes(input.language) || typeof input.prompt !== 'string' ||
        !input.prompt.trim() || input.prompt.length > 12000 ||
        typeof input.context !== 'string' || input.context.length > 24000 ||
        (input.project !== null && !validProject(input.project))) return { error: 'request' };
    if (busy) return { error: 'busy' };
    busy = true;
    const signal = AbortSignal.timeout(240000);
    try {
      const secret = await key();
      if (!secret) return { error: 'key' };
      const response = await requestCloud('https://api.openai.com/v1/responses', {
        method: 'POST', redirect: 'error', signal,
        headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: MODEL, store: false, max_output_tokens: 16000, reasoning: { effort: 'medium' },
          instructions, input: JSON.stringify({
            profiles: VERSIONS, target: input.target, version: input.version, language: input.language,
            previousConversation: input.context, currentProject: input.project, request: input.prompt
          }),
          text: { format: { type: 'json_schema', name: 'minecraft_project', strict: true, schema } }
        })
      });
      if (!response.ok) {
        await response.body?.cancel();
        return { error: ({ 401: 'auth', 403: 'auth', 429: 'limit' })[response.status] || 'cloud' };
      }
      const answer = await response.json();
      if (answer.status === 'incomplete') return { error: 'incomplete' };
      const content = answer.output?.filter(item => item.type === 'message').flatMap(item => item.content || []) || [];
      if (content.some(item => item.type === 'refusal')) return { error: 'refusal' };
      const raw = content.find(item => item.type === 'output_text')?.text;
      if (answer.status !== 'completed' || typeof raw !== 'string' || raw.length > 400000) return { error: 'output' };
      let change;
      try { change = JSON.parse(raw); } catch (_) { return { error: 'output' }; }
      const result = applyChange(change, input.project, input);
      if (!result) return { error: 'output' };
      return result;
    } catch (_) { return { error: signal.aborted ? 'timeout' : 'network' }; }
    finally { busy = false; }
  }
  return {
    async status() { return { connected: Boolean(await key()) }; },
    saveKey, generate,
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
      try { await write(workspace, JSON.stringify(value)); return { ok: true }; }
      catch (_) { return { error: 'storage' }; }
    },
    sources: project => validProject(project) ? { files: projectFiles(project) } : { error: 'request' },
    build: project => !validProject(project) ? { error: 'request' }
      : build ? build(project, projectFiles(project), VERSIONS[project.version].java) : { error: 'unsupported' }
  };
}

module.exports = { createMcCreator };
