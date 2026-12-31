/**
 * run-log.mjs — one JSON line per task sent to an agent, so failures and cost
 * can be looked up later instead of remembered.
 *
 * Written by `fleet-tools send --wait`, read by `fleet-tools runs`.
 * File: ~/.pixel-agents/runs.jsonl (override with PIXEL_AGENTS_RUN_LOG).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';

export const runLogPath = () =>
  process.env.PIXEL_AGENTS_RUN_LOG || join(homedir(), '.pixel-agents', 'runs.jsonl');

/** outcome: 'done' | 'timeout' | 'not-ready'. Never throws: logging must not break a task. */
export function logRun(run, file = runLogPath()) {
  try {
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...run }) + '\n', {
      mode: 0o600,
    });
  } catch (err) {
    console.warn(`[run-log] could not write ${file}: ${err.message}`);
  }
}

export function readRuns(file = runLogPath()) {
  if (!existsSync(file)) return [];
  const runs = [];
  for (const line of readFileSync(file, 'utf-8').split('\n')) {
    try {
      if (line) runs.push(JSON.parse(line));
    } catch {
      /* a crash can leave a half-written last line */
    }
  }
  return runs;
}

/** One row per agent, most tokens first. */
export function summarizeRuns(runs) {
  const rows = new Map();
  for (const run of runs) {
    const row = rows.get(run.agent) ?? {
      agent: run.agent,
      tasks: 0,
      failed: 0,
      seconds: 0,
      tokens: 0,
    };
    row.tasks += 1;
    if (run.outcome !== 'done') row.failed += 1;
    row.seconds += (run.durationMs ?? 0) / 1000;
    row.tokens += (run.inputTokens ?? 0) + (run.outputTokens ?? 0);
    rows.set(run.agent, row);
  }
  return [...rows.values()]
    .map((row) => ({ ...row, seconds: Math.round(row.seconds) }))
    .sort((a, b) => b.tokens - a.tokens);
}
