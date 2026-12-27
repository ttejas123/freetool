/*
 * Phase 2 tests: the render plan (transitions, loops, layer splitting) and layer maths.
 * Run: npm run test:image-to-gif
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstTimes, plan, planTotal, stepAt, transitionFor } from '../core/plan';
import { DEFAULT_PLAYBACK, foldDuplicates } from '../core/timeline';
import { TRANSITIONS, type Transition } from '../core/transitions';
import { activity, charFx, evaluate, newEmoji, newText, perLetter, setKey, transformAt } from '../core/layers';

const fade: Transition = { kind: 'fade', ms: 400, ease: 'linear' };
const pb = DEFAULT_PLAYBACK;

test('at least 25 distinct transitions', () => {
  assert.ok(TRANSITIONS.length >= 25);
  assert.equal(new Set(TRANSITIONS.map((t) => t.id)).size, TRANSITIONS.length);
});

test('transitions add real in-between steps and time', () => {
  const steps = plan({ durations: [100, 100, 100], transitions: [fade, undefined, undefined], playback: pb, loop: 0, smooth: 20 });
  // 400 ms at 20 fps = 8 in-betweens, between frame 0 and 1 only
  const tween = steps.filter((s) => s.b !== undefined);
  assert.equal(tween.length, 8);
  assert.ok(tween.every((s) => s.a === 0 && s.b === 1 && s.kind === 'fade'));
  assert.ok(tween.every((s, i) => i === 0 || s.t! > tween[i - 1].t!), 'progress increases');
  assert.ok(tween[0].t! > 0 && tween[7].t! < 1, 'in-betweens never repeat the end frames');
  assert.equal(Math.round(planTotal(steps)), 700);
  // times are continuous
  steps.forEach((s, i) => i && assert.ok(Math.abs(s.time - (steps[i - 1].time + steps[i - 1].duration)) < 1e-6));
});

test('loop transition: last frame leads back to the first, only when looping', () => {
  const trs = [undefined, undefined, fade];
  const forever = plan({ durations: [100, 100, 100], transitions: trs, playback: pb, loop: 0, smooth: 10 });
  assert.equal(forever.filter((s) => s.b !== undefined).length, 4);
  assert.deepEqual([forever.at(-1)!.a, forever.at(-1)!.b], [2, 0]);
  const once = plan({ durations: [100, 100, 100], transitions: trs, playback: pb, loop: 1, smooth: 10 });
  assert.equal(once.filter((s) => s.b !== undefined).length, 0);
  assert.equal(transitionFor(2, 1, 3, false, [undefined, fade, undefined]), fade, 'reverse order uses the same transition');
});

test('speed scales transitions; ping-pong uses them both ways', () => {
  const fast = plan({ durations: [100, 100], transitions: [fade, undefined], playback: { ...pb, speed: 200 }, loop: 0, smooth: 20 });
  assert.equal(Math.round(planTotal(fast)), 300);
  const pp = plan({ durations: [100, 100, 100], transitions: [fade, fade, fade], playback: { ...pb, direction: 'pingpong' }, loop: 0, smooth: 10 });
  // 0→1, 1→2, 2→1 (and the bounce back 1→0 happens on the next loop as frame order 0 1 2 1)
  const pairs = pp.filter((s) => s.b !== undefined).map((s) => `${s.a}${s.b}`);
  assert.deepEqual([...new Set(pairs)], ['01', '12', '21']);
});

test('layers split long frames where they move, and cut where they start', () => {
  const t = newText(400, 300, 'Hi');
  t.start = 250;
  t.enter = { kind: 'fade', ms: 500 };
  const steps = plan({ durations: [1000, 1000], transitions: [], playback: pb, loop: 0, smooth: 20, activity: (total) => activity([t], total) });
  assert.ok(steps.some((s) => Math.abs(s.time - 250) < 1e-6), 'cut at the layer start');
  const moving = steps.filter((s) => s.time >= 250 && s.time < 750);
  assert.equal(moving.length, 10, '500 ms of movement at 20 fps');
  assert.ok(steps.filter((s) => s.time >= 1000).length === 1, 'still part is not split');
  assert.equal(Math.round(planTotal(steps)), 2000);
  assert.equal(stepAt(steps, 1500), steps.length - 1);
  assert.deepEqual(firstTimes(steps, 2), [0, 1000]);
});

test('keyframes interpolate and setKey keeps them sorted', () => {
  const e = newEmoji(400, 300);
  e.keys = setKey(e, 1000, { x: 0.9 });
  e.keys = setKey({ ...e }, 0, { x: 0.1 });
  assert.deepEqual(
    e.keys.map((k) => k.t),
    [0, 1000],
  );
  assert.equal(transformAt(e, 0).x, 0.1);
  assert.equal(transformAt(e, 500).x, 0.5);
  assert.equal(transformAt(e, 2000).x, 0.9);
  e.keys = setKey(e, 1000, { scale: 2 });
  assert.equal(e.keys.length, 2, 'same time updates instead of adding');
  assert.equal(e.keys[1].scale, 2);
});

test('layer timing, enter and exit', () => {
  const l = newEmoji(400, 300);
  l.start = 100;
  l.end = 900;
  l.enter = { kind: 'fade', ms: 200 };
  l.exit = { kind: 'zoom', ms: 200 };
  assert.equal(evaluate(l, 50, 1000), null);
  assert.equal(evaluate(l, 900, 1000), null);
  assert.equal(evaluate(l, 100, 1000)!.opacity, 0);
  assert.ok(Math.abs(evaluate(l, 200, 1000)!.opacity - 0.5) < 1e-9);
  assert.equal(evaluate(l, 500, 1000)!.opacity, 1);
  assert.ok(evaluate(l, 850, 1000)!.scale < 1);
  l.hidden = true;
  assert.equal(evaluate(l, 500, 1000), null);
});

test('text reveals', () => {
  const t = newText(400, 300, 'Hello world');
  t.reveal = { kind: 'typewriter', ms: 1100 };
  assert.ok(perLetter(t));
  const st = evaluate(t, 500, 3000)!;
  const shown = [...t.text].filter((c, i) => charFx(t, st, c, i, 11, 0, 2, 0, 1).alpha > 0).length;
  assert.equal(shown, 5);
  t.reveal = { kind: 'scramble', ms: 1000 };
  const s2 = evaluate(t, 0, 3000)!;
  assert.notEqual(charFx(t, s2, 'H', 0, 11, 0, 2, 0, 1).ch, 'H');
  assert.equal(charFx(t, s2, ' ', 5, 11, 0, 2, 0, 1).ch, ' ');
  const s3 = evaluate(t, 2000, 3000)!;
  assert.equal(charFx(t, s3, 'H', 0, 11, 0, 2, 0, 1).ch, 'H');
});

test('duplicate folding keeps small sharp changes and drops faint noise', () => {
  const W = 480;
  const H = 270;
  const base = () => {
    const d = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < d.length; i += 4) d.set([22, 21, 31, 255], i);
    return d;
  };
  const a = { width: W, height: H, data: base(), duration: 50 };
  // one "letter": a 14 × 30 block of white pixels
  const letter = base();
  for (let y = 120; y < 150; y++) for (let x = 200; x < 214; x++) letter.set([255, 255, 255, 255], (y * W + x) * 4);
  // re-encoding noise: ±8 on every pixel
  const noisy = base();
  for (let i = 0; i < noisy.length; i += 4) noisy[i] += i % 8 < 4 ? 8 : -8;
  const r = foldDuplicates([a, { ...a, data: noisy }, { ...a, data: letter }]);
  assert.equal(r.frames.length, 2, 'noise folded, letter kept');
  assert.equal(r.frames[0].duration, 100);
});
