/*
 * Undo / redo stack for every editing step (brush strokes, selection fills, setting changes, new
 * engine results). Entries carry their own size so the stack stays within a memory budget: the
 * oldest steps are dropped first.
 */

export interface Entry<T> {
  label: string;
  data: T;
  bytes: number;
  /** Steps with the same tag within `mergeMs` become one (dragging a slider). */
  tag?: string;
  at?: number;
}

export class History<T> {
  past: Entry<T>[] = [];
  future: Entry<T>[] = [];
  private used = 0;

  constructor(
    private readonly maxBytes = 256 * 1024 * 1024,
    private readonly maxSteps = 120,
    private readonly mergeMs = 900,
  ) {}

  get bytes() {
    return this.used;
  }

  /**
   * Record a step. When it continues the previous step (same tag, soon after), `merge` combines
   * them (keep the older "before", take the newer "after").
   */
  push(e: Entry<T>, merge?: (older: T, newer: T) => T) {
    const now = e.at ?? Date.now();
    for (const f of this.future) this.used -= f.bytes;
    this.future = [];
    const last = this.past[this.past.length - 1];
    if (merge && e.tag && last && last.tag === e.tag && last.at !== undefined && now - last.at < this.mergeMs) {
      this.used -= last.bytes;
      last.data = merge(last.data, e.data);
      last.bytes = Math.max(last.bytes, e.bytes);
      last.at = now;
      this.used += last.bytes;
    } else {
      this.past.push({ ...e, at: now });
      this.used += e.bytes;
    }
    while (this.past.length > 1 && (this.used > this.maxBytes || this.past.length > this.maxSteps)) {
      const dropped = this.past.shift();
      if (dropped) this.used -= dropped.bytes;
    }
  }

  /** Step to undo (moved to the redo list), or null. */
  undo(): Entry<T> | null {
    const e = this.past.pop();
    if (!e) return null;
    this.future.unshift(e);
    return e;
  }

  redo(): Entry<T> | null {
    const e = this.future.shift();
    if (!e) return null;
    this.past.push(e);
    return e;
  }

  clear() {
    this.past = [];
    this.future = [];
    this.used = 0;
  }
}
