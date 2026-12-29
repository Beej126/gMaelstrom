import assert from 'node:assert/strict';
import test from 'node:test';
import { getThreadResultCount, updateThreadPageCache, updateThreadPageTokens } from '../src/services/threads/threadListHelpers.ts';

test('next-page tokens advance the list and terminate without reusing the first page', () => {
  let tokens = updateThreadPageTokens([null], 0, 'page-2', true);
  assert.deepEqual(tokens, [null, 'page-2']);
  tokens = updateThreadPageTokens(tokens, 1, 'page-3', true);
  assert.deepEqual(tokens, [null, 'page-2', 'page-3']);
  tokens = updateThreadPageTokens(tokens, 2, undefined, true);
  assert.deepEqual(tokens, [null, 'page-2', 'page-3', null]);
  assert.deepEqual(updateThreadPageTokens(tokens, 0, 'page-2', false), tokens);
  assert.deepEqual(updateThreadPageTokens(tokens, 0, 'new-page-2', false), [null, 'new-page-2']);
});

test('estimates cannot truncate pages, while the final page establishes a count', () => {
  assert.equal(getThreadResultCount(1, 20, 20, 0, 200, true), 200);
  assert.equal(getThreadResultCount(1, 20, 20, undefined, 0, true), 41);
  assert.equal(getThreadResultCount(2, 20, 7, 999, 999, false), 47);
  assert.equal(getThreadResultCount(0, 20, 0, undefined, 0, false), 0);
});

test('later pages stay at their own offsets even after a short earlier page', () => {
  const cache = updateThreadPageCache(['a', 'b'], 1, 4, ['next-a', 'next-b']);
  assert.deepEqual(cache.slice(0, 2), ['a', 'b']);
  assert.deepEqual(cache.slice(4, 6), ['next-a', 'next-b']);
  assert.equal(cache.length, 6);
  assert.deepEqual(updateThreadPageCache(cache, 0, 4, ['updated']), ['updated']);
});
