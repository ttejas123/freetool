/*
 * Application log comparison. Each file is read into events: one line, or a JSON object per line,
 * with following indented lines (stack traces, "Caused by:", "... 12 more") attached to it. Every
 * event gets a template: its message with times, UUIDs, request and trace IDs, process IDs, hex
 * tokens, IPs and numbers replaced, so the same kind of event matches across runs.
 *
 * The comparison then reports templates that appear only on one side, count changes, level
 * changes, changed stack traces, and the order of events (a sequence diff on templates). The
 * original lines are always kept for inspection.
 */
import { diffLines } from './anchored';
import { TIMESTAMP_PLACEHOLDER, UUID_PLACEHOLDER, ID_PLACEHOLDER, NUMBER_PLACEHOLDER, splitLines } from './rules';

export type Level = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'other';

export const LEVELS: Level[] = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'other'];

export interface LogEvent {
  /** 1-based first line in the file. */
  line: number;
  /** Original text (all lines of the event). */
  raw: string;
  level: Level;
  /** Timestamp text as written, when found. */
  time?: string;
  message: string;
  template: string;
  /** Stack trace frames, normalised (no line numbers, no addresses). */
  stack?: string;
  /** Fields of a JSON log line. */
  fields?: Record<string, unknown>;
}

export interface LogOptions {
  /** Fields of JSON lines that make up the message (default: msg, message, event, error). */
  keys?: string[];
  /** Keep numbers in templates (off: every number is a placeholder). */
  keepNumbers?: boolean;
  /** Levels to include (empty: all). */
  levels?: Level[];
  /** Only events whose original text contains this (case-insensitive). */
  search?: string;
}

const LEVEL_RE = /\b(FATAL|CRITICAL|CRIT|EMERG(?:ENCY)?|ALERT|ERROR|ERR|SEVERE|WARN(?:ING)?|NOTICE|INFO|INFORMATION|DEBUG|DBG|TRACE|VERBOSE|FINE(?:ST|R)?)\b|\[(F|E|W|I|D|T|V)\]|^\s*([EWIDVF])\/\w/;

const levelOf = (s: string): Level => {
  const m = LEVEL_RE.exec(s);
  const t = (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').toUpperCase();
  if (!t) return 'other';
  if (/^(?:FATAL|CRITICAL|CRIT|EMERG|EMERGENCY|ALERT|F)$/.test(t)) return 'fatal';
  if (/^(?:ERROR|ERR|SEVERE|E)$/.test(t)) return 'error';
  if (/^(?:WARN|WARNING|W)$/.test(t)) return 'warn';
  if (/^(?:INFO|INFORMATION|NOTICE|I)$/.test(t)) return 'info';
  if (/^(?:DEBUG|DBG|FINE|FINER|D|V|VERBOSE)$/.test(t)) return 'debug';
  return 'trace';
};

const levelFromField = (v: unknown): Level => {
  if (typeof v === 'number') return v >= 60 ? 'fatal' : v >= 50 ? 'error' : v >= 40 ? 'warn' : v >= 30 ? 'info' : v >= 20 ? 'debug' : 'trace';
  return typeof v === 'string' ? levelOf(v.toUpperCase()) : 'other';
};

const TIME = /^\s*\[?(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d{1,9})?(?:Z|[+-]\d{2}:?\d{2})?|\d{1,2}\/[A-Z][a-z]{2}\/\d{4}:\d{2}:\d{2}:\d{2}(?: [+-]\d{4})?|[A-Z][a-z]{2} +\d{1,2} \d{2}:\d{2}:\d{2}|\d{2}:\d{2}:\d{2}(?:[.,]\d{1,9})?)\]?/;
const STACK_LINE = /^(?:\s+at\s|\s+\.\.\.\s*\d+\s+more|Caused by:|\s+File "|Traceback \(most recent call last\)|\s+[\w$.<>]+\(.*:\d+\)|\s{2,}\S|\t)/;

/** Message with the parts that change from run to run replaced. */
export const templateOf = (msg: string, keepNumbers = false): string => {
  let s = msg
    .replace(/\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:[.,]\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?\b|\b\d{2}:\d{2}:\d{2}(?:[.,]\d+)?\b/g, TIMESTAMP_PLACEHOLDER)
    .replace(/\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g, UUID_PLACEHOLDER)
    .replace(/\b((?:request|req|session|sess|trace|span|correlation|transaction|txn|user|order)[-_]?id|pid|tid|thread)(["']?\s*[:=#]\s*["']?)([\w.-]+)/gi, (_m, k: string, sep: string) => `${k}${sep}${ID_PLACEHOLDER}`)
    .replace(/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{12,}\b/gi, ID_PLACEHOLDER)
    .replace(/\b0x[0-9a-f]+\b/gi, '⟨addr⟩')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, '⟨ip⟩')
    .replace(/\[(?:pid|thread)?\s*\d+\]/gi, '[⟨pid⟩]');
  // numbers, also with a unit glued on (31ms, 2.5s, 10MB, 80%)
  if (!keepNumbers) s = s.replace(/(?<![\w⟨])-?\d+(?:\.\d+)?(?=(?:ns|us|µs|ms|s|m|h|d|b|kb|mb|gb|tb|kib|mib|gib|px|%)?(?![\w⟩]))/gi, NUMBER_PLACEHOLDER);
  return s.replace(/\s+/g, ' ').trim();
};

const normStack = (lines: string[]) =>
  lines
    .map((l) => l.trim().replace(/:\d+(?::\d+)?\)/g, ')').replace(/line \d+/g, 'line ⟨n⟩').replace(/\b0x[0-9a-f]+\b/gi, '⟨addr⟩').replace(/\.\.\. \d+ more/, '... more'))
    .join('\n');

const MSG_KEYS = ['msg', 'message', 'event', 'error', 'err', 'text', 'log'];

/** Events of a log file. */
export const parseLog = (text: string, o: LogOptions = {}): LogEvent[] => {
  const lines = splitLines(text);
  const events: LogEvent[] = [];
  const keys = o.keys?.length ? o.keys : MSG_KEYS;
  let cur: (LogEvent & { stackLines: string[] }) | null = null;
  const flush = () => {
    if (!cur) return;
    if (cur.stackLines.length) cur.stack = normStack(cur.stackLines);
    const ev: LogEvent & { stackLines?: string[] } = { ...cur };
    delete ev.stackLines;
    events.push(ev);
    cur = null;
  };
  lines.forEach((raw, i) => {
    if (!raw.trim()) return;
    if (cur && STACK_LINE.test(raw) && !TIME.test(raw)) {
      cur.raw += '\n' + raw;
      cur.stackLines.push(raw);
      return;
    }
    flush();
    const t = raw.trim();
    if (t.startsWith('{') && t.endsWith('}')) {
      try {
        const obj = JSON.parse(t) as Record<string, unknown>;
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          const msgKey = keys.find((k) => typeof obj[k] === 'string' || (obj[k] && typeof obj[k] === 'object'));
          const msgVal = msgKey ? obj[msgKey] : undefined;
          const message = typeof msgVal === 'string' ? msgVal : msgVal ? JSON.stringify(msgVal) : t;
          const lvl = obj.level ?? obj.severity ?? obj.lvl ?? obj.levelname ?? obj['log.level'];
          const time = obj.time ?? obj.timestamp ?? obj.ts ?? obj['@timestamp'] ?? obj.date;
          const stack = typeof obj.stack === 'string' ? obj.stack : typeof obj.stacktrace === 'string' ? obj.stacktrace : typeof (obj.err as Record<string, unknown> | undefined)?.stack === 'string' ? ((obj.err as Record<string, unknown>).stack as string) : undefined;
          cur = { line: i + 1, raw, level: lvl !== undefined ? levelFromField(lvl) : levelOf(message), ...(time !== undefined && { time: String(time) }), message, template: templateOf(message, o.keepNumbers), fields: obj, stackLines: stack ? stack.split('\n').slice(1) : [] };
          return;
        }
      } catch {
        /* not JSON: read as text */
      }
    }
    const tm = TIME.exec(raw);
    const rest = tm ? raw.slice(tm[0].length) : raw;
    const message = rest.replace(/^\s*[-|:]?\s*/, '');
    cur = { line: i + 1, raw, level: levelOf(raw), ...(tm && { time: tm[1] }), message, template: templateOf(message, o.keepNumbers), stackLines: [] };
  });
  flush();
  return filterEvents(events, o);
};

export const filterEvents = (events: LogEvent[], o: LogOptions) => {
  const lv = o.levels?.length ? new Set(o.levels) : null;
  const q = o.search?.trim().toLowerCase();
  return events.filter((e) => (!lv || lv.has(e.level)) && (!q || e.raw.toLowerCase().includes(q)));
};

export interface TemplateRow {
  template: string;
  level: Level;
  countA: number;
  countB: number;
  /** First line on each side. */
  lineA?: number;
  lineB?: number;
  /** Example original text from each side. */
  exampleA?: string;
  exampleB?: string;
  status: 'added' | 'removed' | 'more' | 'fewer' | 'same';
  /** The stack traces of this event differ between the sides. */
  stackChanged?: boolean;
  /** Level differs between sides for the same message. */
  levelA?: Level;
  levelB?: Level;
}

export interface LogDiff {
  rows: TemplateRow[];
  /** Order of events by template: inserted and removed events, in sequence. */
  sequence: { type: 'same' | 'add' | 'del'; template: string; line?: number }[];
  levelsA: Record<Level, number>;
  levelsB: Record<Level, number>;
  eventsA: number;
  eventsB: number;
  /** Templates new on the right with level error or fatal. */
  newErrors: number;
  goneErrors: number;
}

const countLevels = (evs: LogEvent[]) => {
  const out = Object.fromEntries(LEVELS.map((l) => [l, 0])) as Record<Level, number>;
  for (const e of evs) out[e.level]++;
  return out;
};

const RANK: Record<Level, number> = { fatal: 0, error: 1, warn: 2, info: 3, debug: 4, trace: 5, other: 6 };

export const compareLogs = (a: LogEvent[], b: LogEvent[]): LogDiff => {
  type Agg = { count: number; first: LogEvent; stacks: Set<string>; level: Level };
  const group = (evs: LogEvent[]) => {
    const m = new Map<string, Agg>();
    for (const e of evs) {
      const g = m.get(e.template);
      if (g) {
        g.count++;
        if (e.stack) g.stacks.add(e.stack);
        if (RANK[e.level] < RANK[g.level]) g.level = e.level;
      } else m.set(e.template, { count: 1, first: e, stacks: new Set(e.stack ? [e.stack] : []), level: e.level });
    }
    return m;
  };
  const ga = group(a);
  const gb = group(b);
  const rows: TemplateRow[] = [];
  const keys = new Set([...ga.keys(), ...gb.keys()]);
  for (const k of keys) {
    const x = ga.get(k);
    const y = gb.get(k);
    const countA = x?.count ?? 0;
    const countB = y?.count ?? 0;
    const status: TemplateRow['status'] = !x ? 'added' : !y ? 'removed' : countB > countA ? 'more' : countB < countA ? 'fewer' : 'same';
    const stackChanged = !!(x && y && (x.stacks.size || y.stacks.size) && [...x.stacks].sort().join('\u0000') !== [...y.stacks].sort().join('\u0000'));
    rows.push({
      template: k,
      level: y?.level ?? x!.level,
      countA,
      countB,
      lineA: x?.first.line,
      lineB: y?.first.line,
      exampleA: x?.first.raw,
      exampleB: y?.first.raw,
      status,
      ...(stackChanged && { stackChanged }),
      ...(x && y && x.level !== y.level && { levelA: x.level, levelB: y.level }),
    });
  }
  const order: Record<TemplateRow['status'], number> = { added: 0, removed: 1, more: 2, fewer: 3, same: 4 };
  rows.sort((p, q) => order[p.status] - order[q.status] || RANK[p.level] - RANK[q.level] || (q.countB + q.countA) - (p.countB + p.countA));
  const parts = diffLines(
    a.map((e) => e.template),
    b.map((e) => e.template),
    { timeout: 5000 },
  ) ?? [{ value: a.map((e) => e.template), removed: true, added: false, count: a.length }, { value: b.map((e) => e.template), added: true, removed: false, count: b.length }];
  const sequence: LogDiff['sequence'] = [];
  let ia = 0;
  let ib = 0;
  for (const p of parts)
    for (const t of p.value) {
      if (p.added) sequence.push({ type: 'add', template: t, line: b[ib++]?.line });
      else if (p.removed) sequence.push({ type: 'del', template: t, line: a[ia++]?.line });
      else {
        sequence.push({ type: 'same', template: t, line: b[ib]?.line });
        ia++;
        ib++;
      }
    }
  const isErr = (l: Level) => l === 'error' || l === 'fatal';
  return {
    rows,
    sequence,
    levelsA: countLevels(a),
    levelsB: countLevels(b),
    eventsA: a.length,
    eventsB: b.length,
    newErrors: rows.filter((r) => r.status === 'added' && isErr(r.level)).length,
    goneErrors: rows.filter((r) => r.status === 'removed' && isErr(r.level)).length,
  };
};
