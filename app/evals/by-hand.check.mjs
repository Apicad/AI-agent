import assert from 'node:assert/strict';
import { test } from 'node:test';

import { foundInFirst } from './by-hand.mjs';

const pages = ['pages/access.md'];

test('finds the page inside the limit', () => {
  assert.equal(foundInFirst(['pages/access.md'], pages, 1), true);
  assert.equal(foundInFirst(['pages/naming.md', 'pages/access.md'], pages, 2), true);
});
test('a page after the limit is too late', () => {
  assert.equal(foundInFirst(['pages/naming.md', 'pages/access.md'], pages, 1), false);
});
test('index.md does not use up the limit', () => {
  assert.equal(foundInFirst(['index.md', 'pages/access.md'], pages, 1), true);
});
test('opening nothing is a miss', () => {
  assert.equal(foundInFirst([], pages, 2), false);
});
test('no right page means nothing to score', () => {
  assert.equal(foundInFirst(['pages/access.md'], [], 2), null);
});
