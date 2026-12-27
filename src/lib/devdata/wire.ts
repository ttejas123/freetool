/*
 * Moving data between the page and the worker. postMessage copies plain data only: class instances
 * (Decimal, dates) would arrive as bare objects, and the null-prototype records that hold the
 * user's objects would gain a prototype. So, before sending:
 *   null-prototype record (user object)  → Map (any key, order kept)
 *   Decimal                               → { $d: [unscaled, scale] }
 *   date / time values                    → their ISO text
 *   a real Map (e.g. parse positions)     → { $m: entries }
 *   ordinary objects (results, options)   → kept, contents converted
 * Ordinary objects never come from user data, so their $-keys cannot clash with it.
 */
import { Decimal, LocalDate, TimeOfDay, Timestamp, struct } from '@/lib/data/value';

export const packDeep = (v: unknown): unknown => {
  if (v === null || typeof v !== 'object' || v instanceof Uint8Array) return v;
  if (Array.isArray(v)) return v.map(packDeep);
  if (v instanceof Decimal) return { $d: [v.unscaled, v.scale] };
  if (v instanceof LocalDate || v instanceof Timestamp || v instanceof TimeOfDay) return String(v);
  if (v instanceof Map) return { $m: [...v].map(([k, x]) => [k, packDeep(x)]) };
  if (v instanceof Error) return { $e: v.message };
  if (Object.getPrototypeOf(v) === null) {
    const m = new Map<string, unknown>();
    for (const k of Object.keys(v)) m.set(k, packDeep((v as Record<string, unknown>)[k]));
    return m;
  }
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v)) {
    const x = (v as Record<string, unknown>)[k];
    if (typeof x !== 'function') out[k] = packDeep(x);
  }
  return out;
};

export const unpackDeep = (v: unknown): unknown => {
  if (v === null || typeof v !== 'object' || v instanceof Uint8Array) return v;
  if (Array.isArray(v)) return v.map(unpackDeep);
  if (v instanceof Map) {
    const o = struct();
    for (const [k, x] of v) Object.defineProperty(o, k, { value: unpackDeep(x), enumerable: true, writable: true, configurable: true });
    return o;
  }
  const r = v as Record<string, unknown>;
  if ('$d' in r && Array.isArray(r.$d) && Object.keys(r).length === 1) return new Decimal(r.$d[0] as bigint, r.$d[1] as number);
  if ('$m' in r && Array.isArray(r.$m) && Object.keys(r).length === 1) return new Map((r.$m as [string, unknown][]).map(([k, x]) => [k, unpackDeep(x)]));
  if ('$e' in r && Object.keys(r).length === 1) return new Error(String(r.$e));
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(r)) out[k] = unpackDeep(r[k]);
  return out;
};
