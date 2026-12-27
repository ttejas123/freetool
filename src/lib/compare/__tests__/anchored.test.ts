import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffLines, uniqueAnchors } from '../anchored';
import { compareText } from '../text';

/** Rebuilds both sides from the parts; a correct diff gives back exactly a and b. */
const rebuild = (parts: { value: string[]; added?: boolean; removed?: boolean; count?: number }[], a: string[], b: string[]) => {
  const ra: string[] = [];
  const rb: string[] = [];
  let ia = 0;
  let ib = 0;
  for (const p of parts) {
    const n = p.count ?? p.value.length;
    for (let k = 0; k < n; k++) {
      if (p.added) rb.push(b[ib++]);
      else if (p.removed) ra.push(a[ia++]);
      else {
        assert.equal(a[ia], b[ib], 'equal run must hold equal lines');
        ra.push(a[ia++]);
        rb.push(b[ib++]);
      }
    }
  }
  assert.deepEqual(ra, a);
  assert.deepEqual(rb, b);
};

let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

test('unique anchors are in order on both sides', () => {
  const anchors = uniqueAnchors(['a', 'x', 'b', 'c', 'x'], ['c', 'a', 'b', 'd']);
  assert.deepEqual(anchors, [[0, 1], [2, 2]]);
});

test('anchored diff of large inputs rebuilds both sides exactly', () => {
  const a = Array.from({ length: 60_000 }, (_, i) => (i % 10 === 0 ? 'repeated' : `line ${i}`));
  const b: string[] = [];
  for (const l of a) {
    const r = rnd();
    if (r < 0.01) continue; // removed
    if (r < 0.02) b.push(`${l} changed`);
    else b.push(l);
    if (rnd() < 0.005) b.push(`inserted ${b.length}`);
  }
  const t = performance.now();
  const parts = diffLines(a, b, { timeout: 8000 })!;
  assert.ok(performance.now() - t < 5000, 'stays fast');
  rebuild(parts, a, b);
  const same = parts.filter((p) => !p.added && !p.removed).reduce((s, p) => s + (p.count ?? p.value.length), 0);
  assert.ok(same > a.length * 0.95, `most lines stay matched (${same})`);
});

test('small inputs use plain Myers (shortest diff)', () => {
  const parts = diffLines(['a', 'b', 'c'], ['a', 'c', 'd'])!;
  rebuild(parts, ['a', 'b', 'c'], ['a', 'c', 'd']);
  assert.equal(parts.filter((p) => p.added || p.removed).length, 2);
});

test('compareText on 200k lines finishes and counts the real edits', () => {
  const make = (n: number, s: number) => Array.from({ length: n }, (_, i) => (i % 97 === s ? `changed ${i} ${s}` : `line ${i}: text ${i % 13}`)).join('\n');
  const t = performance.now();
  const r = compareText(make(200_000, 0), make(200_000, 5));
  assert.ok(performance.now() - t < 10_000);
  assert.equal(r.partial, false);
  // lines differ where i % 97 is 0 or 5: 2062 + 2062 positions, each a change row or a removed + added pair
  const n = (t: string) => r.rows.filter((x) => x.type === t).length;
  assert.equal(n('change') + n('del'), 4124);
  assert.equal(n('change') + n('add'), 4124);
});
