'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createMcCreator } = require('../../app/desktop/mc-creator.js');
const { createMcBuilder } = require('../../app/desktop/mc-creator-build.js');

async function test() {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kovan-mccreator-test-'));
  const tools = process.env.KOVAN_TEST_TOOLS;
  const build = tools && createMcBuilder(tools);
  const tool = createMcCreator({ dataDir, build });
  const preset = { features: ['welcome', 'home', 'heal'], welcome: 'Merhaba {player}! "Hoş geldin."' };
  const input = { name: 'Ev Noktası', target: 'paper', version: '1.21.1', preset };
  try {
    assert.deepEqual(await tool.load(), { active: -1, projects: [] });
    assert.deepEqual(tool.generate({ ...input, preset: { features: [], welcome: '' } }), { error: 'request' });
    assert.deepEqual(tool.generate({ ...input, target: 'other' }), { error: 'request' });
    assert.deepEqual(tool.generate({ ...input, id: '../project' }), { error: 'request' });
    const { project } = tool.generate(input);
    assert.equal(project.id, 'ev_noktasi');
    const workspace = { active: 0, projects: [{ project }] };
    assert.deepEqual(await tool.save(workspace), { ok: true });
    assert.deepEqual(await createMcCreator({ dataDir }).load(), workspace);
    const prior = { ...project };
    delete prior.preset;
    const legacy = { active: 0, projects: [{ project: prior, history: [] }] };
    assert.deepEqual(await tool.save(legacy), { ok: true });
    assert.deepEqual(await tool.load(), legacy);
    const revision = tool.generate({
      ...input, id: project.id, name: 'Yeni Ev', preset: { features: ['welcome'], welcome: 'Selam {player}' }
    }).project;
    assert.equal(revision.id, project.id);
    assert.ok(revision.files[0].text.includes('Selam {player}'));
    assert.ok(!revision.files[0].text.includes('getCommand("home")'));
    assert.deepEqual(tool.sources({ ...project, files: [{ name: '../build.gradle', text: 'escape' }] }), { error: 'request' });
    console.log('Preset generation, revision, local persistence, and legacy project loading passed.');

    const assistInput = { name: input.name, target: input.target, version: input.version,
      project, prompt: 'Karşılama mesajını değiştir', language: 'tr', history: [] };
    const newMain = { name: project.files[0].name, text: project.files[0].text.replace('Merhaba', 'Selam') };
    const revised = await tool.assist(assistInput, async (messages, schema) => {
      assert.ok(messages[0].content.includes('Mojang'));
      const context = JSON.parse(messages[1].content);
      assert.equal(context.files.length, project.files.length - 1);
      assert.ok(context.plugin.commands.home);
      assert.ok(schema.required.includes('plugin'));
      return { text: JSON.stringify({ message: 'Mesaj değişti.', files: [newMain], remove: [] }) };
    });
    assert.equal(revised.project.preset, undefined);
    assert.equal(revised.project.files.find(file => file.name === newMain.name).text, newMain.text);
    assert.ok(revised.project.files.some(file => file.name.endsWith('plugin.yml')));
    const rejected = await tool.assist(assistInput, async () => ({ text: JSON.stringify({
      message: 'Geçersiz dosya', files: [{ name: '../build.gradle', text: 'escape' }], remove: []
    }) }));
    assert.deepEqual(rejected, { error: 'output' });
    assert.deepEqual(await tool.assist(assistInput, async () => ({
      text: JSON.stringify({ message: 'Hangi mesaj?', files: [], remove: [] })
    })), { message: 'Hangi mesaj?' });
    assert.deepEqual(await tool.assist({ ...assistInput, target: 'forge' }, async () => assert.fail()), { error: 'request' });
    const newCommand = await tool.assist(assistInput, async () => ({ text: JSON.stringify({
      message: 'Komut tanımı değişti.', files: [], remove: [], plugin: {
        description: '', commands: [{ name: 'selam', description: '', usage: '', permission: '', aliases: ['merhaba'] }],
        permissions: []
      }
    }) }));
    assert.deepEqual(JSON.parse(newCommand.project.files.find(file => file.name.endsWith('plugin.yml')).text)
      .commands, { selam: { aliases: ['merhaba'] } });
    console.log('Assistant revisions preserve untouched files and reject invalid paths.');

    if (process.env.KOVAN_ASSIST_MODEL_DIR) {
      const { createAssistantRuntime } = require('../../app/desktop/assistant-runtime.js');
      const { createHost } = require('../../app/desktop/host.js');
      const runtime = createAssistantRuntime(process.env.KOVAN_ASSIST_MODEL_DIR);
      const host = createHost({ service: {}, assistant: runtime, mcCreator: { dataDir, build } });
      const ipcEvent = { senderFrame: {} };
      try {
        const created = await host.handlers['mccreator:assist'](ipcEvent, {
          ...assistInput, name: 'Selam', project: null,
          prompt: 'Oyuncular /selam yazınca Merhaba! mesajını yalnızca kendilerine gönder. Komutu plugin.yml dosyasına kaydet.'
        });
        assert.ok(created.project, created.error || created.message);
        assert.ok(created.project.files.some(file => file.text.includes('Merhaba')));
        console.log('Local assistant generated Paper /selam.');
        const edited = await host.handlers['mccreator:assist'](ipcEvent, {
          ...assistInput, name: created.project.name, project: created.project,
          prompt: 'Var olan /selam komutundaki mesajı Maden açık! olarak değiştir.'
        });
        assert.ok(edited.project, edited.error || edited.message);
        assert.ok(edited.project.files.some(file => file.text.includes('Maden açık!')));
        assert.equal(edited.project.id, created.project.id);
        console.log('Local assistant revised the same project.');
        if (build) {
          const jar = await tool.build(edited.project);
          assert.ok(jar.bytes?.length > 100, jar.log || jar.error);
          console.log('Local assistant project compiled to a JAR.');
        }
      } finally { host.closeAssistant(); }
      return;
    }

    const targets = process.env.KOVAN_TEST_TARGET ? [process.env.KOVAN_TEST_TARGET] : ['paper', 'purpur', 'fabric', 'forge'];
    const versions = process.env.KOVAN_TEST_VERSION ? [process.env.KOVAN_TEST_VERSION] : ['1.21.1', '1.20.1'];
    for (const target of targets) {
      for (const version of versions) {
        const { project } = tool.generate({ ...input, target, version });
        const output = tool.sources(project).files;
        const metadata = ({ fabric: 'fabric.mod.json', forge: 'META-INF/mods.toml' })[target] || 'plugin.yml';
        assert.ok(output.find(file => file.name === 'src/main/resources/' + metadata));
        assert.ok(output.find(file => file.name === 'build.gradle'));
        if (metadata === 'plugin.yml') {
          const descriptor = JSON.parse(output.find(file => file.name.endsWith(metadata)).text);
          assert.deepEqual(Object.keys(descriptor.commands), ['sethome', 'home', 'heal']);
          assert.equal(descriptor.permissions['ev_noktasi.heal'].default, 'op');
        }
        if (build) {
          console.log('Building ' + target + ' ' + version);
          const result = await tool.build(project);
          assert.ok(result.bytes?.[0] === 0x50 && result.bytes?.[1] === 0x4b, result.log || result.error);
          const jar = Buffer.from(result.bytes);
          assert.ok(jar.includes(Buffer.from('dev/kovan/ev_noktasi/Main.class')));
          assert.ok(jar.includes(Buffer.from(metadata)));
          console.log('JAR OK ' + target + ' ' + version);
        }
      }
    }
  } finally {
    await fs.rm(dataDir, { recursive: true, force: true });
  }
}

test().catch(error => { console.error(error); process.exitCode = 1; });
