'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { download } = require('./mc-server-catalog.js');
const { javaFor } = require('./mc-server-manager.js');

const run = promisify(execFile);
const version = '8.14.3';
const folder = 'gradle-' + version;
const archive = folder + '-bin.zip';
const sha256 = 'bd71102213493060956ec229d946beee57158dbd89d0e62b91bca0fa2c5f3531';
const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
const cli = 'gradle-gradle-cli-main-' + version + '.jar';

async function gradleFor(root) {
  const dest = path.join(root, folder);
  const cached = path.join(dest, 'lib', cli);
  if (await fs.stat(cached).then(stat => stat.isFile(), () => false)) return cached;
  await fs.mkdir(root, { recursive: true });
  const stage = await fs.mkdtemp(path.join(root, '.gradle-'));
  try {
    const zip = path.join(stage, archive);
    try {
      await download({ url: 'https://downloads.gradle.org/distributions/' + archive, sha256 }, zip);
    } catch (_) {
      await fs.rm(zip, { force: true });
      await download({ url: 'https://repo.huaweicloud.com/gradle/' + archive, sha256 }, zip);
    }
    await run(tar, ['-xf', zip, '-C', stage], { windowsHide: true, timeout: 120000 });
    if (!(await fs.stat(path.join(stage, folder, 'lib', cli))).isFile()) throw new Error('Invalid Gradle distribution');
    await fs.rename(path.join(stage, folder), dest);
    return cached;
  } finally {
    await fs.rm(stage, { recursive: true, force: true });
  }
}

function createMcBuilder(root, { resolveJava = javaFor, resolveGradle = gradleFor, execute = run } = {}) {
  let busy = false;
  return async (project, files, major) => {
    if (busy) return { error: 'busy' };
    busy = true;
    let stage;
    let toolsReady = false;
    try {
      stage = await fs.mkdtemp(path.join(os.tmpdir(), 'kovan-minecraft-'));
      for (const file of files) {
        const dest = path.join(stage, file.name);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.writeFile(dest, file.text, { encoding: file.name.endsWith('.png') ? 'base64' : 'utf8', flag: 'wx' });
      }
      const java = await resolveJava(major, path.join(root, 'jdk'), () => {}, undefined, true);
      const gradle = await resolveGradle(root);
      toolsReady = true;
      const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
        !/^(?:_JAVA_OPTIONS|JAVA_TOOL_OPTIONS|JDK_JAVA_OPTIONS|JAVA_HOME|JAVA_OPTS|GRADLE_.+|ORG_GRADLE_.+|CLASSPATH|OPENAI_API_KEY)$/i.test(name)));
      env.JAVA_HOME = path.dirname(path.dirname(java));
      env.GRADLE_USER_HOME = path.join(root, 'cache');
      await execute(java, ['-jar', gradle, '--no-daemon', '--console=plain', '--max-workers=2',
        '-Dorg.gradle.java.installations.auto-download=false', 'build'], {
        cwd: stage, env, windowsHide: true, timeout: 900000, maxBuffer: 2 * 1024 * 1024
      });
      const name = project.id + '-1.0.0.jar';
      const output = path.join(stage, 'build', 'libs', name);
      const stat = await fs.stat(output);
      if (!stat.isFile() || stat.size < 1 || stat.size > 24 * 1024 * 1024) return { error: 'artifact' };
      return { name, bytes: new Uint8Array(await fs.readFile(output)) };
    } catch (error) {
      const log = [error.stdout, error.stderr].filter(Boolean).join('\n') ||
        [error.message, error.cause?.code].filter(Boolean).join(' ');
      return {
        error: !toolsReady ? 'tools' : error.killed ? 'build-timeout' : 'build',
        log: String(log).split(stage || '\0').join('[project]').slice(-10000)
      };
    } finally {
      try { if (stage) await fs.rm(stage, { recursive: true, force: true }); }
      catch (_) { /* A Java process can retain a file handle after a timeout. */ }
      busy = false;
    }
  };
}

module.exports = { createMcBuilder };
