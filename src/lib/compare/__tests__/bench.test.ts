/* Timings of the engines on large inputs. Skipped unless BENCH=1:  BENCH=1 ONLY=bench npm run test:diff-checker */
import { test } from 'node:test';
import { compareText } from '../text';
import { compareStructured } from '../structure';
import { readCsv, compareTables } from '../table';
import { compareBinary } from '../binary';
import { comparePixels, ssim, changedRegions } from '../image';
import { parseLog, compareLogs } from '../logs';
import { merge3 } from '../merge';

const time = async (label: string, f: () => unknown) => {
  const t = performance.now();
  await f();
  const ms = performance.now() - t;
  console.log(`BENCH ${label}: ${ms.toFixed(0)} ms`);
};

test('benchmarks', { skip: !process.env.BENCH }, async () => {
  const lines = (n: number, seed: number) => Array.from({ length: n }, (_, i) => (i % 97 === seed ? `changed line ${i} ${seed}` : `line ${i}: the quick brown fox jumps over the lazy dog ${i % 13}`)).join('\n');
  const a100k = lines(100_000, 0);
  const b100k = lines(100_000, 5);
  await time('text 100k lines, ~2% changed', () => compareText(a100k, b100k));
  const a1m = lines(1_000_000, 0);
  const b1m = lines(1_000_000, 5);
  await time('text 1M lines (~60 MB), ~2% changed', () => compareText(a1m, b1m, { moveMin: 0 }));

  const obj = (k: number) => JSON.stringify({ items: Array.from({ length: 50_000 }, (_, i) => ({ id: i, name: `item ${i}`, price: i % 100, tags: ['a', 'b'], on: i % k === 0 })) });
  const ja = obj(7);
  const jb = obj(11);
  console.log(`BENCH JSON size ${(ja.length / 1e6).toFixed(1)} MB`);
  await time('JSON ~4 MB, 50k objects, by position', () => compareStructured(ja, jb, 'json', {}));
  await time('JSON ~4 MB, 50k objects, lists by id', () => compareStructured(ja, jb, 'json', { arrays: 'key' }));

  const csv = (d: number) => 'id,name,price,stock\n' + Array.from({ length: 100_000 }, (_, i) => `${i},name ${i},${i % 50 === d ? 99 : i % 100},${i % 7}`).join('\n');
  const [ca, cb] = await Promise.all([readCsv(csv(0)), readCsv(csv(3))]);
  await time('CSV 100k rows, keyed by id', () => compareTables(ca.sheets[0], cb.sheets[0], { keys: ['id'] }));
  await time('CSV 100k rows, by position', () => compareTables(ca.sheets[0], cb.sheets[0], {}));

  const bin = new Uint8Array(100 * 1024 * 1024).map((_, i) => i & 255);
  const bin2 = bin.slice();
  for (let i = 0; i < bin2.length; i += 1_000_003) bin2[i] ^= 1;
  await time('binary 100 MB, ~100 changed bytes (with SHA-256)', () => compareBinary(bin, bin2));

  const W = 2000;
  const H = 2000;
  const ia = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 7) & 255)) };
  const ib = { width: W, height: H, data: ia.data.slice() };
  for (let y = 500; y < 700; y++) for (let x = 500; x < 900; x++) ib.data[(y * W + x) * 4] = 255;
  await time('pixels 4 MP', () => changedRegions(comparePixels(ia, ib)));
  await time('SSIM 4 MP', () => ssim(ia, ib));

  const log = (s: number) => Array.from({ length: 200_000 }, (_, i) => `2024-05-0${s} 10:00:${String(i % 60).padStart(2, '0')} ${i % 50 === 0 ? 'ERROR' : 'INFO'} [http-${i % 8}] GET /api/item/${i} 200 ${i % 90}ms request_id=${(i * 2654435761).toString(16)}`).join('\n');
  const la = log(1);
  const lb = log(2);
  await time('logs 200k lines (parse both + compare)', () => compareLogs(parseLog(la), parseLog(lb)));

  const base = lines(100_000, 50);
  await time('three-way merge 100k lines', () => merge3(base, lines(100_000, 3), lines(100_000, 9)));
});
