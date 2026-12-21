import { useEffect, useRef, useState } from 'react';

/**
 * State persisted in localStorage. It starts from `initial` on the server and in the first client
 * render (no hydration mismatch), then loads the stored value; `parse` validates it and returns
 * null to reject it. Storage errors (private mode, quota) are ignored.
 */
export function useStoredState<T>(key: string, initial: T, parse: (raw: unknown) => T | null) {
  const [value, setValue] = useState<T>(initial);
  const loaded = useRef(false);
  const parseRef = useRef(parse);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) {
        const v = parseRef.current(JSON.parse(raw));
        if (v !== null) setValue(v);
      }
    } catch {
      // unreadable value: keep the default
    }
    loaded.current = true;
  }, [key]);

  useEffect(() => {
    if (!loaded.current) return;
    const t = window.setTimeout(() => {
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
      } catch {
        // storage full or blocked
      }
    }, 150);
    return () => window.clearTimeout(t);
  }, [key, value]);

  return [value, setValue] as const;
}

/** A list of known ids from storage (unknown ids are dropped). */
export const parseIdList = (isKnown: (id: string) => boolean, max: number) => (raw: unknown) =>
  Array.isArray(raw) ? [...new Set(raw.filter((x): x is string => typeof x === 'string' && isKnown(x)))].slice(0, max) : null;
