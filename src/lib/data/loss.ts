/* Collects what a writer had to change, with counts and one example each. */
import type { Loss } from './options';

export class LossLog {
  private map = new Map<string, Loss>();

  add(kind: Loss['kind'], column: string | undefined, message: string, example?: string, n = 1) {
    const key = `${kind}|${column ?? ''}|${message}`;
    const l = this.map.get(key);
    if (l) l.count += n;
    else this.map.set(key, { kind, column, message, count: n, example: example === undefined ? undefined : example.length > 80 ? `${example.slice(0, 77)}…` : example });
  }

  list(): Loss[] {
    const order = { changed: 0, dropped: 1, text: 2 };
    return [...this.map.values()].sort((a, b) => order[a.kind] - order[b.kind] || b.count - a.count);
  }
}
