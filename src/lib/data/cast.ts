/* Converting one value to a chosen type (cast steps and schema mapping). */
import { isNum, parseDateStyle } from './expr';
import { parseForType } from './types';
import { Decimal, LocalDate, Timestamp, compare, show, type Value } from './value';

export type CastTo = 'text' | 'int' | 'number' | 'decimal' | 'bool' | 'date' | 'timestamp' | 'auto';
export type DateOrder = 'dmy' | 'mdy' | 'ymd' | 'iso';

const toF = (v: Value) => (v instanceof Decimal ? v.toNumber() : Number(v));


const TRUE = new Set(['true', 'yes', 'y', '1', 'on']);
const FALSE = new Set(['false', 'no', 'n', '0', 'off']);

/** One value converted to a type; undefined when it does not fit. */
export const castValue = (v: Value, to: CastTo, order: DateOrder): Value | undefined => {
  if (v === null) return null;
  const s = typeof v === 'string' ? v.trim() : null;
  if (s === '') return null;
  switch (to) {
    case 'text':
      return show(v);
    case 'bool':
      if (typeof v === 'boolean') return v;
      if (isNum(v)) return compare(v, 0) !== 0;
      if (s !== null && TRUE.has(s.toLowerCase())) return true;
      if (s !== null && FALSE.has(s.toLowerCase())) return false;
      return undefined;
    case 'int': {
      const n = isNum(v) ? v : s !== null ? parseForType(s.replace(/[\s_]/g, ''), { t: 'bigint' }) : undefined;
      if (n === undefined || n === null) {
        // "3.0" is a whole number; "3.5" is not
        const d = s !== null ? Decimal.parse(s) : null;
        if (d && d.canonical().indexOf('.') < 0) return BigInt(d.canonical());
        return undefined;
      }
      if (n instanceof Decimal) return n.canonical().indexOf('.') < 0 ? BigInt(n.canonical()) : undefined;
      if (typeof n === 'number') return Number.isInteger(n) ? n : undefined;
      return n;
    }
    case 'number': {
      if (isNum(v)) return toF(v);
      const n = s !== null ? Number(s.replace(/[\s_]/g, '')) : NaN;
      return s !== null && s !== '' && !Number.isNaN(n) ? n : undefined;
    }
    case 'decimal': {
      if (v instanceof Decimal) return v;
      if (typeof v === 'number') return Number.isFinite(v) ? Decimal.fromNumber(v) : undefined;
      if (typeof v === 'bigint') return new Decimal(v, 0);
      return s !== null ? (Decimal.parse(s.replace(/[\s_]/g, '')) ?? undefined) : undefined;
    }
    case 'date': {
      if (v instanceof LocalDate) return v;
      if (v instanceof Timestamp) return new LocalDate(Number((v.wall().ns - (((v.wall().ns % 86_400_000_000_000n) + 86_400_000_000_000n) % 86_400_000_000_000n)) / 86_400_000_000_000n));
      const d = s !== null ? parseDateStyle(s, order) : null;
      return d instanceof LocalDate ? d : d instanceof Timestamp ? castValue(d, 'date', order) : undefined;
    }
    case 'timestamp': {
      if (v instanceof Timestamp) return v;
      if (v instanceof LocalDate) return new Timestamp(BigInt(v.days) * 86_400_000_000_000n, null);
      const d = s !== null ? parseDateStyle(s, order) : null;
      return d instanceof Timestamp ? d : d instanceof LocalDate ? new Timestamp(BigInt(d.days) * 86_400_000_000_000n, null) : undefined;
    }
    case 'auto':
      return v;
  }
};

