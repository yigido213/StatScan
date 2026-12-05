'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');

const runFile = promisify(execFile);

async function inspectFileHolders(filename) {
  const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = path.join(__dirname, 'file-holder.ps1');
  const { stdout } = await runFile(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], {
    env: { ...process.env, KOVAN_FILE_HOLDER_PATH: filename },
    timeout: 15000,
    maxBuffer: 2 * 1024 * 1024,
    windowsHide: true
  });
  const { holders } = JSON.parse(stdout.trim());
  if (!Array.isArray(holders)) throw new Error('Invalid Restart Manager response');
  return holders;
}

function createFileHolder(chooseFile, inspect = inspectFileHolders) {
  let selected;
  let busy = false;

  async function scan(pick) {
    if (busy) return { error: 'busy' };
    busy = true;
    try {
      if (pick) {
        const chosen = await chooseFile();
        if (!chosen) return { cancelled: true };
        selected = chosen;
      }
      if (!selected) return { error: 'no-file' };
      const filename = selected;
      try {
        if (!(await fs.stat(filename)).isFile()) return { file: filename, error: 'file' };
      } catch {
        return { file: filename, error: 'file' };
      }
      try {
        return { file: filename, holders: await inspect(filename) };
      } catch {
        return { file: filename, error: 'query' };
      }
    } finally {
      busy = false;
    }
  }

  return { scan };
}

module.exports = { createFileHolder, inspectFileHolders };
