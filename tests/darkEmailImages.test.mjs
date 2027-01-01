import assert from 'node:assert/strict';
import test from 'node:test';
import { isDarkTransparentMark } from '../src/helpers/darkEmailImages.ts';

test('identifies dark transparent marks without changing colorful or opaque icons', () => {
  const pixels = (visible, transparent = 2) => new Uint8ClampedArray([...Array(8).fill(visible), ...Array(transparent).fill([0, 0, 0, 0])].flat());
  assert.equal(isDarkTransparentMark(pixels([20, 20, 20, 255])), true);
  assert.equal(isDarkTransparentMark(pixels([210, 20, 30, 255])), false);
  assert.equal(isDarkTransparentMark(pixels([20, 20, 20, 255], 0)), false);
  assert.equal(isDarkTransparentMark(pixels([240, 240, 240, 255])), false);
});
