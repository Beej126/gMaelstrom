import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcileThreadList } from '../src/services/threads/threadListHelpers.ts';

test('stale list responses do not restore a pending or newly trashed thread', () => {
  const suppressed = new Map([['removed', 'pending']]);
  const stale = [{ id: 'first' }, { id: 'removed' }, { id: 'last' }];
  assert.deepEqual(reconcileThreadList(stale, suppressed).map(thread => thread.id), ['first', 'last']);
  suppressed.set('removed', 'removed');
  assert.deepEqual(reconcileThreadList(stale, suppressed).map(thread => thread.id), ['first', 'last']);
  assert.equal(suppressed.has('removed'), true);

  reconcileThreadList([{ id: 'first' }, { id: 'last' }], suppressed);
  assert.equal(suppressed.has('removed'), false);
});

test('pending removals remain suppressed until success or rollback', () => {
  const suppressed = new Map([['removed', 'pending']]);
  reconcileThreadList([{ id: 'other' }], suppressed);
  assert.equal(suppressed.has('removed'), true);
  suppressed.delete('removed');
  assert.deepEqual(reconcileThreadList([{ id: 'removed' }], suppressed), [{ id: 'removed' }]);
});
