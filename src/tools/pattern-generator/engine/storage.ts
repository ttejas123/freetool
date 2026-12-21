// The localStorage hook is shared with other tools.
export { useStoredState } from '@/hooks/useStoredState';

/** A list of known ids from storage (unknown ids are dropped). */
export const parseIdList = (isKnown: (id: string) => boolean, max: number) => (raw: unknown) =>
  Array.isArray(raw) ? [...new Set(raw.filter((x): x is string => typeof x === 'string' && isKnown(x)))].slice(0, max) : null;
