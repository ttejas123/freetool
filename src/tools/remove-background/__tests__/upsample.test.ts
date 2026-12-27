import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyColourDelta, upsampleMask } from '../core/upsample';
import { resizeAlpha } from '../core/filters';
import { mad, scene } from './fixtures';

test('upsampleMask: full-size edges follow the photo better than plain enlarging', () => {
  const full = scene(480, 360, undefined, undefined, 2, false);
  const work = scene(160, 120, undefined, undefined, 2, false);
  const up = upsampleMask(work.truth, work.image, full.image);
  assert.equal(up.length, 480 * 360);
  const plain = resizeAlpha(work.truth, 480, 360).data;
  const errUp = mad(up, full.truth.data);
  const errPlain = mad(plain, full.truth.data);
  assert.ok(errUp < errPlain, `guided ${errUp.toFixed(2)} vs bilinear ${errPlain.toFixed(2)}`);
  // solid areas are copied exactly
  assert.equal(up[0], 0);
  assert.equal(up[180 * 480 + 240 - 100], 255);
});

test('upsampleMask: same size returns a copy', () => {
  const s = scene(40, 30);
  const up = upsampleMask(s.truth, s.image, s.image);
  assert.deepEqual(up, s.truth.data);
  assert.notEqual(up, s.truth.data);
});

test('applyColourDelta: carries colour fixes to the full image only where visible', () => {
  const work = scene(40, 30).image;
  const cleaned = { ...work, data: work.data.map((v, i) => (i % 4 === 1 ? Math.max(0, v - 50) : v)) };
  const full = scene(80, 60).image;
  const before = full.data.slice();
  const mask = new Uint8Array(80 * 60);
  mask.fill(255, 0, 80 * 30); // top half visible
  applyColourDelta(work, cleaned, full, mask);
  const top = 10 * 80 + 40;
  const bottom = 50 * 80 + 40;
  assert.ok(full.data[top * 4 + 1] < before[top * 4 + 1] - 20, 'green reduced where visible');
  assert.equal(full.data[bottom * 4 + 1], before[bottom * 4 + 1], 'hidden pixels untouched');
  assert.equal(full.data[top * 4], before[top * 4], 'other channels untouched');
});
