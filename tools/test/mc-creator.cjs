'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createMcCreator } = require('../../app/desktop/mc-creator.js');
const { createMcBuilder } = require('../../app/desktop/mc-creator-build.js');

const id = 'ev_noktasi';
const main = 'src/main/java/dev/kovan/' + id + '/Main.java';
const config = 'src/main/resources/config.yml';
const pluginFile = 'src/main/resources/plugin.yml';
const pkg = 'package dev.kovan.' + id + ';\n';
const pluginSource = pkg + 'import org.bukkit.plugin.java.JavaPlugin;\n' +
  'public class Main extends JavaPlugin { public void onEnable() { getLogger().info("Ev hazır"); } }';
const entries = {
  paper: pluginSource, purpur: pluginSource,
  fabric: pkg + 'import net.fabricmc.api.ModInitializer;\n' +
    'public class Main implements ModInitializer { public void onInitialize() { System.out.println("Ready"); } }',
  forge: pkg + 'import net.minecraftforge.fml.common.Mod;\n' +
    '@Mod("' + id + '") public class Main { public Main() { System.out.println("Ready"); } }'
};
const reply = (target, version) => ({
  action: 'project', id, name: 'Ev Noktası', target, version, message: 'Proje hazır.',
  files: [{ name: main, text: entries[target] }], remove: []
});
const request = { project: null, target: 'auto', version: 'auto', language: 'tr', context: '', prompt: 'Paper eklentisi yap' };
const secret = 'sk-fake_key_for_test_only';

async function test() {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'kovan-mccreator-test-'));
  let answer = reply('paper', '1.21.1');
  const makeCreator = overrides => createMcCreator({
    dataDir: tmp,
    safeStorage: {
      isEncryptionAvailable: () => true, encryptString: value => Buffer.from('encrypted:' + value),
      decryptString: value => value.toString().slice(10)
    },
    async fetch(url, options) {
      assert.equal(url, 'https://api.openai.com/v1/responses');
      assert.equal(options.headers.Authorization, 'Bearer ' + secret);
      const sent = JSON.parse(options.body);
      assert.equal(sent.store, false);
      assert.equal(sent.text.format.strict, true);
      const input = JSON.parse(sent.input);
      if (input.currentProject) assert.ok(input.currentProject.files.some(file => file.name === main));
      return Response.json({ status: 'completed', output: [{
        type: 'message', content: [{ type: 'output_text', text: JSON.stringify(answer) }]
      }] });
    },
    ...overrides
  });
  try {
    delete process.env.OPENAI_API_KEY;
    const tool = makeCreator();
    assert.deepEqual(await tool.load(), { active: -1, projects: [] });
    assert.deepEqual(await tool.generate(request), { error: 'key' });
    assert.deepEqual(await tool.saveKey(secret), { connected: true });
    answer.files.push({ name: config, text: 'delay: 0\n' }, { name: pluginFile, text: '{"commands":{"ev":{}}}' });
    const first = await tool.generate(request);
    const workspace = { active: 0, projects: [{ project: first.project, history: [{ role: 'user', text: request.prompt }] }] };
    assert.deepEqual(await tool.save(workspace), { ok: true });
    assert.deepEqual(await makeCreator().load(), workspace);
    const sources = tool.sources(first.project).files;
    const descriptor = JSON.parse(sources.find(file => file.name === pluginFile).text);
    assert.equal(descriptor.main, 'dev.kovan.' + id + '.Main');
    assert.equal(descriptor['api-version'], '1.21.1');
    assert.deepEqual(descriptor.commands, { ev: {} });
    assert.match(sources.find(file => file.name === 'build.gradle').text, /paper-api:1\.21\.1/);

    const revise = { ...request, project: first.project, target: 'paper', version: '1.21.1', prompt: 'Üç saniye beklesin' };
    answer = { ...reply('paper', '1.21.1'), files: [{ name: config, text: 'delay: 3\n' }] };
    const second = await tool.generate(revise);
    assert.equal(second.project.files.find(file => file.name === main).text, pluginSource);
    assert.equal(second.project.files.find(file => file.name === config).text, 'delay: 3\n');
    answer = { ...reply('paper', '1.21.1'), files: [], remove: [config] };
    assert.ok(!(await tool.generate({ ...revise, project: second.project })).project.files.some(file => file.name === config));
    answer = { ...reply('paper', '1.21.1'), files: [{ name: 'src/main/resources/../../build.gradle', text: 'evil' }] };
    assert.deepEqual(await tool.generate(revise), { error: 'output' });
    answer = { ...reply('paper', '1.21.1'), files: [{ name: 'build.gradle', text: 'evil' }] };
    assert.deepEqual(await tool.generate(revise), { error: 'output' });
    answer = { ...reply('paper', '1.21.1'), files: [], remove: [main] };
    assert.deepEqual(await tool.generate(revise), { error: 'output' });
    answer = { action: 'question', message: 'Mod mu, eklenti mi?' };
    assert.deepEqual(await tool.generate(request), { message: answer.message });
    const limited = makeCreator({ fetch: async () => new Response(null, { status: 429 }) });
    assert.deepEqual(await limited.generate(request), { error: 'limit' });
    console.log('Cloud contract, local persistence, project revisions, and path validation passed.');

    const tools = process.env.KOVAN_TEST_TOOLS;
    const build = tools && createMcBuilder(tools);
    for (const target of (process.env.KOVAN_TEST_TARGET ? [process.env.KOVAN_TEST_TARGET] : Object.keys(entries))) {
      for (const version of (process.env.KOVAN_TEST_VERSION ? [process.env.KOVAN_TEST_VERSION] : ['1.21.1', '1.20.1'])) {
        answer = reply(target, version);
        const { project } = await tool.generate({ ...request, target, version });
        const output = tool.sources(project).files;
        assert.ok(output.find(file => file.name === 'settings.gradle'));
        assert.ok(output.find(file => file.name === 'build.gradle'));
        const metadata = ({ fabric: 'fabric.mod.json', forge: 'META-INF/mods.toml' })[target] || 'plugin.yml';
        assert.ok(output.find(file => file.name === 'src/main/resources/' + metadata));
        if (build) {
          console.log('Building ' + target + ' ' + version);
          const result = await makeCreator({ build }).build(project);
          assert.ok(result.bytes?.[0] === 0x50 && result.bytes?.[1] === 0x4b, result.log || result.error);
          const jar = Buffer.from(result.bytes);
          assert.ok(jar.includes(Buffer.from('dev/kovan/' + id + '/Main.class')));
          assert.ok(jar.includes(Buffer.from(metadata)));
          console.log('JAR OK ' + target + ' ' + version + ' (' + result.bytes.length + ' bytes)');
        }
      }
    }
    assert.deepEqual(await tool.saveKey(''), { connected: false });
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
}

test().catch(error => { console.error(error); process.exitCode = 1; });
