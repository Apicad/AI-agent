/**
 * by-hand.mjs — to be written by hand, without AI.
 *
 * An agent that opens every page always finds the right one. This checks whether it
 * found the right page early.
 *
 *   opened  pages the agent opened, in order     ['index.md', 'pages/access.md']
 *   pages   pages that hold the answer           ['pages/access.md']
 *   limit   how many opened pages to look at     2
 *
 * Return true or false. Return null when `pages` is empty, because there is nothing to find.
 * Don't count 'index.md': every agent starts there.
 *
 * Check it with: node --test app/evals/by-hand.check.mjs
 */
export function foundInFirst(_opened, _pages, _limit) {
  return null; // not written yet, so the report leaves this line out
}
