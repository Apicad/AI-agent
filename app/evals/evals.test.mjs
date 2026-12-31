import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { WebSocketServer } from 'ws';

import { logRun, readRuns, summarizeRuns } from '../scripts/run-log.mjs';
import { answerIsRight, foundPage, parseTranscript, rate } from './score.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const tmp = () => mkdtempSync(join(tmpdir(), 'evals-'));

function node(args, env = {}) {
  return new Promise((done) => {
    const child = spawn(process.execPath, args, { env: { ...process.env, ...env } });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => done({ code, out }));
  });
}

test('reads the pages opened and the final answer from a transcript', () => {
  const read = (file) => ({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: file } }] },
  });
  const lines = [read('/v/index.md'), read('/v/a.md'), read('/v/a.md')];
  lines.push({ type: 'result', result: 'It is 45 days.', total_cost_usd: 0.01, is_error: false });
  const run = parseTranscript(lines.map((l) => JSON.stringify(l)).join('\n') + '\nnot json', '/v');
  assert.deepEqual(run, {
    opened: ['index.md', 'a.md'],
    answer: 'It is 45 days.',
    costUsd: 0.01,
    isError: false,
  });
  assert.equal(parseTranscript('', '/v').isError, true);
});

test('scores pages and answers', () => {
  assert.equal(foundPage(['index.md', 'a.md'], ['a.md']), true);
  assert.equal(foundPage(['index.md'], ['a.md']), false);
  assert.equal(foundPage(['a.md'], []), null);
  assert.equal(answerIsRight('Kept for 45 days', ['45']), true);
  assert.equal(answerIsRight('Kept for 450 days', ['45']), false);
  assert.equal(answerIsRight('You can’t.', ["no|can't"]), true);
  assert.equal(answerIsRight('I do not know', ['no']), false);
  assert.equal(rate([true, false, null]), 0.5);
  assert.equal(rate([null]), null);
});

const fakeClaude = (body) => {
  const dir = tmp();
  writeFileSync(join(dir, 'claude'), `#!${process.execPath}\n${body}`);
  chmodSync(join(dir, 'claude'), 0o755);
  return { PATH: dir + delimiter + process.env.PATH };
};

test('a run is scored, and a failed start is not', async () => {
  const same = fakeClaude(
    `console.log(JSON.stringify({type:'result',result:'Not in the notes.',is_error:false}))`,
  );
  const scored = await node([join(here, 'run.mjs')], same);
  assert.match(scored.out, /found the right page: 0%/);
  assert.match(scored.out, /right answer: +17%/); // only the question the notes don't cover
  assert.equal(scored.code, 1);

  const failed = await node(
    [join(here, 'run.mjs')],
    fakeClaude(`console.log(JSON.stringify({type:'result',result:'Not signed in',is_error:true}))`),
  );
  assert.equal(failed.code, 2);
  assert.match(failed.out, /did not run\. Not signed in/);
  assert.doesNotMatch(failed.out, /0%/);
});

test('summarizes logged tasks per agent and skips a broken line', () => {
  const file = join(tmp(), 'runs.jsonl');
  logRun({ agent: 'qa', outcome: 'done', durationMs: 2000, inputTokens: 5, outputTokens: 5 }, file);
  logRun({ agent: 'qa', outcome: 'timeout', durationMs: 1000 }, file);
  writeFileSync(file, '{"agent":"q', { flag: 'a' });
  assert.deepEqual(summarizeRuns(readRuns(file)), [
    { agent: 'qa', tasks: 2, failed: 1, seconds: 3, tokens: 10 },
  ]);
});

test('send --wait logs a finished task and a timeout', async () => {
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise((r) => wss.on('listening', r));
  wss.on('connection', (ws) => {
    const say = (m) => ws.send(JSON.stringify(m));
    ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      if (m.type === 'listAgents') say({ type: 'agentsList', agents: [{ id: 1, name: 'qa' }] });
      if (m.type !== 'sendAgentMessage') return;
      setTimeout(() => say({ type: 'agentStatus', id: 1, status: 'active' }), 50);
      if (m.message === 'slow') return;
      const done = { status: 'waiting', durationMs: 900, inputTokens: 3, outputTokens: 4 };
      setTimeout(() => say({ type: 'agentStatus', id: 1, ...done }), 200);
    });
  });
  const file = join(tmp(), 'runs.jsonl');
  const env = {
    HOME: tmp(),
    PIXEL_AGENTS_WS: `ws://127.0.0.1:${wss.address().port}`,
    PIXEL_AGENTS_RUN_LOG: file,
  };
  const tool = join(here, '..', 'scripts', 'fleet-tools.mjs');
  const send = (message) =>
    node([tool, 'send', '--name', 'qa', '--message', message, '--wait', '--timeout', '1'], env);
  try {
    assert.equal((await send('quick')).code, 0);
    assert.notEqual((await send('slow')).code, 0);
    const runs = readRuns(file);
    assert.deepEqual(
      runs.map((r) => [r.agent, r.task, r.outcome, r.inputTokens]),
      [
        ['qa', 'quick', 'done', 3],
        ['qa', 'slow', 'timeout', undefined],
      ],
    );
    assert.match((await node([tool, 'runs', '--failed'], env)).out, /qa {2}timeout {2}slow/);
  } finally {
    wss.close();
    for (const client of wss.clients) client.terminate();
  }
});
