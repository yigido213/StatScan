'use strict';

const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { existsSync } = require('node:fs');
const { createServer } = require('node:net');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const MODEL = 'qwen3.5:9b-q4_K_M';
const LOOPBACK = '127.0.0.1';

async function freePort() {
  const listener = createServer();
  return new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, LOOPBACK, () => {
      const { port } = listener.address();
      listener.close(error => error ? reject(error) : resolve(port));
    });
  });
}

function requestAssistantChat(local, messages, { stream, think, tokens, context, signal, temperature, schema }) {
  return fetch(local ? local.base + '/v1/chat/completions' : 'http://127.0.0.1:11434/api/chat', {
    method: 'POST', redirect: 'error', signal,
    headers: { ...local?.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(local ? {
      model: MODEL, stream, messages, max_tokens: tokens, temperature,
      chat_template_kwargs: { enable_thinking: think },
      ...(schema && { response_format: {
        type: 'json_schema', json_schema: { name: 'minecraft_project', strict: true, schema }
      } })
    } : {
      model: MODEL, stream, think, messages,
      options: { num_ctx: context, num_predict: tokens, temperature },
      ...(schema && { format: schema })
    })
  });
}

function createAssistantRuntime(directory = path.join(path.dirname(process.execPath), 'Kovan-AI')) {
  const executable = path.join(directory, 'llama-server.exe');
  const model = path.join(directory, 'qwen3.5-9b-q4_k_m.gguf');
  const projector = () => [
    path.join(directory, 'mmproj.gguf'),
    path.join(directory, '..', 'Ollama-Local', 'models', 'blobs',
      'sha256-f836f08f921193f4d6b6a6952dba0a6fb116759d26a757bcb395d570d73976ca')
  ].find(candidate => existsSync(candidate));
  let runner;
  let starting;
  let closed = false;
  const installed = () => process.platform === 'win32' && existsSync(executable) && existsSync(model);

  async function start() {
    const port = await freePort();
    if (closed) throw new Error('Assistant closed');
    const key = randomBytes(32).toString('hex');
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^LLAMA_/i.test(name)));
    env.LLAMA_API_KEY = key;
    const visionModel = projector();
    const child = spawn(executable, [
      '--model', model, '--alias', MODEL, '--host', LOOPBACK, '--port', String(port),
      '--ctx-size', '16384', '--parallel', '1', '--fit-target', '512',
      '--jinja', '--no-webui', '--sleep-idle-seconds', '600',
      ...(visionModel ? ['--mmproj', visionModel, '--no-mmproj-offload'] : [])
    ], { cwd: directory, env, windowsHide: true, stdio: 'ignore' });
    const base = 'http://' + LOOPBACK + ':' + port;
    const headers = { Authorization: 'Bearer ' + key };
    const state = { child, base, headers, vision: Boolean(visionModel) };
    runner = state;
    let exited = false;
    const clearRunner = () => {
      exited = true;
      if (runner === state) runner = undefined;
    };
    child.once('error', clearRunner);
    child.once('exit', clearRunner);
    const deadline = Date.now() + 120000;
    while (!closed && !exited && Date.now() < deadline) {
      try {
        const result = await fetch(base + '/health', {
          headers, redirect: 'error', signal: AbortSignal.timeout(1500)
        });
        if (result.ok && (await result.json()).status === 'ok' && !closed && !exited) return state;
      } catch (_) { /* model is still starting */ }
      await delay(250);
    }
    child.kill();
    throw new Error('Local model could not start');
  }

  async function ready() {
    if (closed || !installed()) return null;
    if (starting) return starting;
    if (runner) return runner;
    starting = start().finally(() => { starting = undefined; });
    return starting;
  }

  async function warm() {
    const active = await ready();
    if (!active) return { ok: true, mode: 'ollama' };
    // A zero-token completion wakes the runner again after its idle timer.
    const response = await fetch(active.base + '/completion', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(120000),
      headers: { ...active.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: ' ', n_predict: 0, stream: false })
    });
    if (!response.ok) throw new Error('Local warmup failed');
    await response.arrayBuffer();
    return { ok: true, mode: 'local' };
  }

  const close = () => {
    closed = true;
    runner?.child.kill();
  };

  return { ready, warm, close };
}

module.exports = { createAssistantRuntime, requestAssistantChat, MODEL };
