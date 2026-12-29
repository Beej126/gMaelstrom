import assert from 'node:assert/strict';
import test from 'node:test';
import { getSelectedThreadReadAction } from '../src/services/threads/threadListHelpers.ts';

test('the action changes the majority of selected threads', () => {
  assert.equal(getSelectedThreadReadAction([true, true, false]), true);
  assert.equal(getSelectedThreadReadAction([false, false, true]), false);
  assert.equal(getSelectedThreadReadAction([true, true]), true);
  assert.equal(getSelectedThreadReadAction([false, false]), false);
});

test('ties default to read, and incomplete selections have no action', () => {
  assert.equal(getSelectedThreadReadAction([true, false]), true);
  assert.equal(getSelectedThreadReadAction([]), undefined);
  assert.equal(getSelectedThreadReadAction([true, undefined]), undefined);
});
