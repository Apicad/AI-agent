#!/usr/bin/env node
/**
 * run.mjs — ask an agent questions with known answers and score it.
 *
 *   node app/evals/run.mjs                                   made-up sample notes
 *   node app/evals/run.mjs --vault <path> --cases <file>     your own notes
 *     [--agent <name>]   use one fleet agent's identity
 *     [--model <name>]   default: haiku
 *     [--out <file>]     save every answer as JSON
 *
 * Every question gets a new session, so one answer can't help the next. The agent
 * can only read and search: it has no tool that writes files or runs commands.
 */
import { spawn } from 'child_process';
import { readFileSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

import { foundInFirst } from './by-hand.mjs';
import { answerIsRight, foundPage, parseTranscript, rate } from './score.mjs';

const RULES =
  'Answer only from the notes in this folder. Start with its index, then open the page you need. ' +
  'Give a short answer. If the notes do not have it, reply exactly: Not in the notes.';
const TIMEOUT_MS = 180_000;

const here = dirname(fileURLToPath(import.meta.url));
const args = {};
for (let i = 2; i < process.argv.length; i += 2) {
  args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
}
const vault = resolve(args.vault ?? join(here, 'sample', 'vault'));
const cases = JSON.parse(readFileSync(args.cases ?? join(here, 'sample', 'cases.json'), 'utf-8'));

let rules = RULES;
if (args.agent) {
  const { buildIdentityPrompt } = await import('../scripts/fleet-lib.mjs');
  rules = `${buildIdentityPrompt(vault, args.agent)}\n\n${RULES}`;
}

function ask(question) {
  const flags = [
    ['--print', '--output-format', 'stream-json', '--verbose', '--no-session-persistence'],
    ['--model', args.model ?? 'haiku'],
    ['--tools', 'Read,Grep,Glob', '--strict-mcp-config', '--setting-sources', 'project'],
    ['--append-system-prompt', rules, '--', question],
  ].flat();
  return new Promise((done) => {
    const child = spawn('claude', flags, {
      cwd: vault,
      stdio: ['ignore', 'pipe', 'inherit'],
      timeout: TIMEOUT_MS,
    });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.on('error', (err) => {
      console.error(`could not start claude: ${err.message}`);
      done('');
    });
    child.on('close', () => done(output));
  });
}

const mark = (v) => (v === null ? '-' : v ? 'yes' : 'NO').padEnd(3);
const percent = (v) => (v === null ? 'n/a' : `${Math.round(v * 100)}%`);

const results = [];
for (const test of cases) {
  const run = parseTranscript(await ask(test.question), vault);
  // A failed start (not signed in, no network) says nothing about the agent, so don't score it.
  if (run.isError) {
    console.error(`stopped: the agent did not run. ${run.answer}`);
    process.exit(2);
  }
  const result = {
    question: test.question,
    foundPage: foundPage(run.opened, test.pages),
    foundEarly: foundInFirst(run.opened, test.pages, 2),
    rightAnswer: answerIsRight(run.answer, test.answer),
    ...run,
  };
  results.push(result);
  console.log(
    `page ${mark(result.foundPage)}  answer ${mark(result.rightAnswer)}  ${test.question}`,
  );
}

const cost = results.reduce((sum, r) => sum + r.costUsd, 0);
console.log(`\nfound the right page: ${percent(rate(results.map((r) => r.foundPage)))}`);
const early = rate(results.map((r) => r.foundEarly));
if (early !== null) console.log(`in its first 2 pages:  ${percent(early)}`);
console.log(`right answer:         ${percent(rate(results.map((r) => r.rightAnswer)))}`);
console.log(`questions: ${results.length}   cost: $${cost.toFixed(3)}`);
if (args.out) writeFileSync(args.out, JSON.stringify(results, null, 2));
process.exitCode = results.every((r) => r.rightAnswer && r.foundPage !== false) ? 0 : 1;
