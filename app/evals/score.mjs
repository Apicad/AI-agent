/**
 * score.mjs — turn one agent run into a pass or a fail.
 *
 * Two separate questions, because they fail for different reasons:
 *   1. Did the agent open the right page?   (retrieval)
 *   2. Did the answer contain the facts?    (answer)
 */
import { relative, resolve } from 'path';

/** Files the agent opened, in order, and its final answer, from Claude Code's stream-json output. */
export function parseTranscript(text, vault) {
  const result = { opened: [], answer: '', costUsd: 0, isError: true };
  for (const line of text.split('\n')) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (event.type === 'assistant') {
      for (const block of event.message?.content ?? []) {
        if (block.type === 'tool_use' && block.name === 'Read' && block.input?.file_path) {
          const page = relative(vault, resolve(vault, block.input.file_path));
          if (!result.opened.includes(page)) result.opened.push(page);
        }
      }
    } else if (event.type === 'result') {
      result.answer = event.result ?? '';
      result.costUsd = event.total_cost_usd ?? 0;
      result.isError = Boolean(event.is_error);
    }
  }
  return result;
}

/** true or false, or null when the question has no right page (the notes don't cover it). */
export function foundPage(opened, pages) {
  if (!pages.length) return null;
  return pages.some((page) => opened.includes(page));
}

/** Every expected fact must appear as whole words. "a|b" means either one is enough. */
export function answerIsRight(answer, facts) {
  const plain = (text) => ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  const text = plain(answer);
  return facts.every((fact) => fact.split('|').some((option) => text.includes(plain(option))));
}

/** Share of true among true/false values. Nulls don't count. */
export function rate(values) {
  const counted = values.filter((v) => v !== null);
  return counted.length ? counted.filter(Boolean).length / counted.length : null;
}
