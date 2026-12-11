'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { createPositionAnalysis } = require('../../app/desktop/chess-analysis.js');
const { createEngine, prepare } = require('../../app/desktop/chess-overlay.js');
const { immediateThreat, readVariation } = require('../../app/desktop/chess-insights.js');

const directory = process.env.KOVAN_CHESS_TEST_ENGINE || path.join(process.env.APPDATA || '.', 'StatScan', 'kovan-chess');
const opening = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const mate = '7k/5Q2/6K1/8/8/8/8/8 w - - 0 1';
const input = { fen: opening, language: 'tr' };

async function test() {
  await prepare(directory);
  const { Chess } = require(path.join(directory, 'chess.js'));
  let allowed = true;
  let assistantFacts;
  let runtime;
  let host;
  if (process.env.KOVAN_ASSIST_MODEL_DIR) {
    runtime = require('../../app/desktop/assistant-runtime.js').createAssistantRuntime(process.env.KOVAN_ASSIST_MODEL_DIR);
    host = require('../../app/desktop/host.js').createHost({ service: {}, assistant: runtime });
  }
  const analyze = createPositionAnalysis({
    directory, canUse: () => allowed, prepare: async () => {}, engineFactory: createEngine, loadChess: () => Chess,
    explain: async (facts, language) => {
      assistantFacts = facts;
      return host ? host.explainChess(facts, language) : { text: 'Stockfish çizgisine göre bir gelişim hamlesi düşün.' };
    }
  });
  try {
    allowed = false;
    assert.deepEqual(await analyze({ ...input, method: 'position' }), { error: 'access' });
    allowed = true;
    assert.deepEqual(await analyze({ ...input, fen: 'not a position', method: 'position' }), { error: 'fen' });
    assert.deepEqual(await analyze({ ...input, fen: '8/8/8/8/8/8/4k3/4K3 w - - 0 1', method: 'quick' }), { error: 'fen' });
    const metrics = await analyze({ ...input, method: 'position' });
    assert.equal(metrics.position.w.material, 39);
    assert.equal(metrics.position.b.material, 39);
    assert.equal(metrics.position.w.isolated, 0);
    const tactics = await analyze({ ...input, fen: mate, method: 'tactics' });
    assert.ok(tactics.tactics.mates.includes('Qg7#'));
    assert.equal(tactics.lines, undefined);
    const terminal = await analyze({ ...input, fen: '7k/6Q1/6K1/8/8/8/8/8 b - - 0 1', method: 'quick' });
    assert.equal(terminal.terminal, 'mate');
    assert.deepEqual(terminal.lines, []);
    assert.ok(immediateThreat(Chess, '7k/6Q1/6K1/8/8/8/8/8 b - - 0 1').includes('tehdit'));
    const variation = readVariation('info depth 8 seldepth 10 multipv 1 score cp 27 pv e2e4 e7e5 g1f3');
    assert.deepEqual(variation.pv, ['e2e4', 'e7e5', 'g1f3']);
    assert.equal(variation.reply, 'e7e5');
    for (const method of ['quick', 'deep']) {
      const pending = analyze({ ...input, method });
      assert.deepEqual(await analyze({ ...input, method }), { error: 'busy' });
      const result = await pending;
      assert.equal(result.lines?.length, 3, result.error);
      assert.ok(result.lines.every(line => line.moves.length > 1 && line.depth > 0 && line.score?.type === 'cp'));
      for (const line of result.lines) {
        const verification = new Chess(opening);
        for (const san of line.moves) assert.ok(verification.move(san));
      }
      console.log('Stockfish ' + method + ' returned three legal lines.');
    }
    const report = await analyze({ ...input, method: 'assistant' });
    assert.ok(report.explanation, report.assistantError || report.error);
    assert.ok(assistantFacts.lines.length && assistantFacts.tactics.legalMoves === 20 && assistantFacts.position.w.material === 39);
    console.log(host ? 'Kovan Assistant explained the verified chess position.' : 'Tactics, positional metrics, and assistant grounding passed.');
  } finally {
    runtime?.close();
  }
}

test().catch(error => { console.error(error); process.exitCode = 1; });
