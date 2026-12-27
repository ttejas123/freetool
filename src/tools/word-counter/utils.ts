/*
 * Text counts, reading level and keywords. Everything runs on the text as typed, in the browser.
 */

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

/** Common words left out of the keyword list. */
export const STOP = new Set(
  `a about above after again against all am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers herself him himself his how i if in into is it its itself just me more most my myself no nor not now of off on once only or other our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours yourself yourselves also get got one two us let i'm it's don't can't won't that's there's i've you're they're we're`.split(
    /\s+/,
  ),
);

const graphemes = (s: string) => {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)).length;
  }
  return Array.from(s).length;
};

/** Rough English syllable count, good enough for a reading score. */
const syllables = (word: string) => {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const core = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  return Math.max(1, core.match(/[aeiouy]{1,2}/g)?.length ?? 1);
};

export const duration = (minutes: number) => {
  if (minutes <= 0) return '0 sec';
  const sec = Math.round(minutes * 60);
  if (sec < 60) return `${sec} sec`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s && m < 10 ? `${m} min ${s} sec` : `${Math.round(sec / 60)} min`;
};

const LEVELS: [number, string, string][] = [
  [90, 'Very easy', 'An 11-year-old can follow it'],
  [80, 'Easy', 'Like a chat'],
  [70, 'Fairly easy', 'Easy for most readers'],
  [60, 'Plain English', 'Clear for teenagers and up'],
  [50, 'Fairly hard', 'Like a newspaper'],
  [30, 'Hard', 'Like a college text'],
  [-Infinity, 'Very hard', 'Like a legal or science paper'],
];

export const analyze = (text: string) => {
  const words = text.match(WORD) ?? [];
  const sentences = text
    .split(/(?<=[.!?…])["”’)\]]*\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => /[\p{L}\p{N}]/u.test(s));
  const sentenceWords = sentences.map((s) => s.match(WORD)?.length ?? 0);
  const syl = words.reduce((n, w) => n + syllables(w), 0);
  const wc = words.length;
  const sc = Math.max(sentences.length, wc ? 1 : 0);

  const ease = wc ? Math.max(0, Math.min(100, 206.835 - 1.015 * (wc / sc) - 84.6 * (syl / wc))) : 0;
  const grade = wc ? Math.max(0, 0.39 * (wc / sc) + 11.8 * (syl / wc) - 15.59) : 0;
  const [, level, levelHint] = LEVELS.find(([min]) => ease >= min)!;
  const lower = words.map((w) => w.toLowerCase());

  return {
    words: wc,
    characters: graphemes(text),
    noSpaces: graphemes(text.replace(/\s/g, '')),
    sentences: sentences.length,
    paragraphs: text.split(/\n\s*\n/).filter((p) => p.trim()).length,
    lines: text ? text.split('\n').length : 0,
    unique: new Set(lower).size,
    avgWord: wc ? words.reduce((n, w) => n + Array.from(w).length, 0) / wc : 0,
    avgSentence: sentences.length ? wc / sentences.length : 0,
    longest: words.reduce((a, w) => (Array.from(w).length > Array.from(a).length ? w : a), ''),
    longSentences: sentenceWords.filter((n) => n > 25).length,
    hardWords: words.filter((w) => syllables(w) >= 3).length,
    reading: duration(wc / 238),
    speaking: duration(wc / 150),
    ease: Math.round(ease),
    grade: Math.round(grade * 10) / 10,
    level,
    levelHint,
  };
};
export type Analysis = ReturnType<typeof analyze>;

/** Most used words or phrases (n words long), with how often they appear. */
export const keywords = (text: string, n: 1 | 2 | 3, skipCommon: boolean, limit = 12) => {
  const words = (text.match(WORD) ?? []).map((w) => w.toLowerCase());
  const counts = new Map<string, number>();
  for (let i = 0; i + n <= words.length; i++) {
    const gram = words.slice(i, i + n);
    if (skipCommon && (STOP.has(gram[0]) || STOP.has(gram[n - 1]))) continue;
    if (gram.every((w) => /^\p{N}+$/u.test(w))) continue;
    const key = gram.join(' ');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const total = Math.max(1, words.length);
  return [...counts.entries()]
    .filter(([, c]) => n === 1 || c > 1)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([word, count]) => ({ word, count, share: (count * n * 100) / total }));
};
