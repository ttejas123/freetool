/*
 * Tool search that runs entirely in the browser: no server, and nothing typed leaves the page.
 *
 *   query ─► words ─► spelling (nearest known word) ─► synonyms ─► score per tool ─► ranked list
 *
 * A tool scores in two ways, both weighted so rare words count more than common ones:
 *   1. words found in its name, tags, phrases (data/searchIntents), category and description;
 *   2. its best single phrase, i.e. how closely one tag or everyday phrase matches the whole query.
 *      This is what lets a described task ("my photo is too big to email") find the right tool.
 *
 * That works at once. When the small language model has loaded (searchAi.ts), it joins in: tools are
 * ranked mainly by meaning, it decides between possible spellings, and real words it knows are left alone.
 */
import type { RegistryTool } from '../tools/toolRegistry';
import { SEARCH_INTENTS } from '../data/searchIntents';

type SearchableTool = Pick<RegistryTool, 'id' | 'name' | 'description' | 'category' | 'tags' | 'faq'>;

export interface SearchMatch {
  tool: RegistryTool;
  score: number;
  /** The tag or everyday phrase that matched best; empty when the name says it already. */
  reason: string;
}

export interface SearchOutcome {
  results: SearchMatch[];
  /** The query with spelling fixed, or null when nothing was changed. */
  corrected: string | null;
  /** True for words of a text that matched the query (for highlighting). */
  isHit: (word: string) => boolean;
  /** Texts the language model should read; searching again afterwards gives a better answer. */
  unread: string[];
}

/** Words that say nothing about which tool is wanted. */
const STOP = new Set(
  ('a an and any app are as at be been but by can cannot could did do does for free from get give had has have help hello hey hi how i if im in into is it its just let like looking me my need no not of on one online or our out please so some something that the their them then there these thing this to tool tools too us use using very want wanted was way we what when where which who will with without would you your take put keep know tell see find somewhere someone anything everything really quickly fast one two three four five single few much many more most all every each only same time than about after before because between across onto off over under does doing done were am another other others its he she his her now here there also am').split(' '),
);
/**
 * Everyday words that no tool uses but that sit one or two letters from a word one does
 * ("project" / "product"). They are spelled correctly, so they must not be "corrected".
 */
const REAL_WORDS = new Set(
  'accept accepts accepted article articles invoice invoices correct correctly project projects product products affect allow almost already amount answer apart apply around arrive article asked attach attached bake bank banner bill board boat boss bought bride bring brown business buy call camera cannon card care carry chair chance charge cheap child choice class clear client clients close cloth coach coat cook cooking cost could count country couple course cover cream credit custom customer daily dark daughter dear decide deal dinner doctor door dream dress drink drive driver during early earth east eat either employee enter event ever exam except expense extra face fact fail fall family farm father fault field fight figure fill final fine finger finish fire first fish floor flower follow food foot force forget forgot form forward found friend front full fund funny game garden girl glass gold grade great green ground group grow guess guest hair half hall hand happen happy hard head hear heart heat heaven hold hole holiday home hope hospital hotel hour house hurt husband idea inside insurance invite invitation issue job jump kitchen lady land lane last late laugh laundry lawyer lead learn leave left lesson letter level library life lift light limit line list listen live load loan local lose loss lost love lunch main manage manager market marriage master match matter meal mean meet member menu message mine mirror miss mobile moment money month mother mouse mouth move music near neck never news next nice night noise nose nothing offer office often order owner paid pain paint pair paper parent park part party past patch patient pay payment peace people pepper period person phone piece place plan plane plant plate play player please pocket point police poor post pound power present president press price prince print prize problem profit promise proof proper proud pull push quality question quiet race radio rain raise reach real reason receipt receive recipe record red refund rent reply report rest return rice rich ride right ring rise road rock role roof room round rule safe salary sale salt sand scale scene school science score screen sea season seat second secret sell sense serve service shape sheep ship shirt shoe shop shoulder side sight sign silver sister site skill skin sleep slide slow smart smell smile smoke smooth snow soap social soft soil sold son song soon sort sound soup south space speak special spend spoon sport spring staff stage stair stamp stand star start state station stay steal step stick still stock stomach stone stop store story strange street strong student study stuff style sugar suit summer sun support sure surface swim system table tail talk tall taste tax teach teacher team tear term thank thick thin think third ticket tie tight tired title today together tomorrow tonight tooth top total touch towel tower town toy trade traffic train travel tree trip trouble truck true trust try turn twice type ugly uncle under until upon usual valley value view village visit wait walk wall war warm wash waste watch water wave weak wear weather wedding week west wet wheel white whole wide wife wild win wind window wine winter wise wish woman wonder wood world worry worse worth wrong yard year yellow yesterday young'.split(' '),
);
/** Common verbs: a small hint, never enough on their own. */
const WEAK = new Set(['make', 'create', 'generate', 'convert', 'turn', 'change', 'file', 'files', 'build', 'online', 'show', 'open', 'work', 'best', 'good', 'new', 'simple', 'easy']);

/** Other words for the same thing. They count a little less than the word itself. */
const SYNONYMS: Record<string, string[]> = {
  photo: ['image'], pic: ['image', 'photo'], picture: ['image', 'photo'], img: ['image'], jpeg: ['jpg', 'image'], photograph: ['image', 'photo'], screenshot: ['image'], selfie: ['image', 'photo'], image: ['photo', 'picture'],
  small: ['smaller', 'compress', 'reduce'], smaller: ['compress', 'reduce'], reduce: ['compress', 'smaller'], shrink: ['compress', 'smaller'], lighter: ['compress', 'smaller'], compress: ['smaller', 'reduce'], big: ['large'], large: ['big'], heavy: ['big', 'large'], huge: ['big', 'large'],
  combine: ['merge', 'join'], join: ['merge', 'combine'], unite: ['merge', 'combine'], merge: ['combine', 'join'],
  delete: ['remove', 'erase'], erase: ['remove'], cut: ['remove', 'cutout'], bg: ['background'], backdrop: ['background'],
  doc: ['word', 'docx', 'document'], docx: ['word'], cv: ['resume'], xls: ['excel'], spreadsheet: ['excel', 'csv'], sheet: ['excel', 'spreadsheet'],
  link: ['url'], url: ['link'], shorten: ['short', 'shortener'], short: ['shorten', 'shorter'],
  voice: ['speech', 'audio'], audio: ['speech', 'recording'], recording: ['audio', 'speech'], transcript: ['transcribe'], mp3: ['audio'], movie: ['video'], film: ['video'], clip: ['video'], youtube: ['video'],
  fake: ['dummy', 'random'], dummy: ['fake', 'random'], mock: ['fake', 'random'],
  difference: ['compare', 'diff'], compare: ['difference', 'diff'], same: ['compare', 'difference'], versus: ['compare'],
  chart: ['graph'], graph: ['chart'], plot: ['chart', 'graph'],
  capital: ['uppercase'], caps: ['uppercase', 'capital'], pretty: ['beautify', 'format'], beautify: ['format', 'readable'], neat: ['format', 'beautify'], fix: ['repair'], repair: ['fix'],
  essay: ['text'], extract: ['get'], handwriting: ['handwritten'], pwd: ['password'], pass: ['password'], passcode: ['password'], js: ['javascript'], ts: ['typescript'], py: ['python'], postgres: ['sql'], mysql: ['sql'], db: ['database'],
  foto: ['image', 'photo'], article: ['essay', 'text'], paragraph: ['text'], invoice: ['receipt', 'document'], paper: ['document'], contract: ['document'], instagram: ['image'], lecture: ['recording'], kilo: ['kg'], kilogram: ['kg'], lbs: ['pounds'], pound: ['kg'], inch: ['inches'], centimeter: ['cm'], kilometer: ['km'], weight: ['kg'], send: ['share'], sketch: ['drawing'], translate: [],
};

const words = (text: string): string[] =>
  text
    .replace(/<[^>]*>/g, ' ')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f’']/g, '')
    .replace(/colour/g, 'color')
    .match(/[a-z0-9]+/g) ?? [];

/** Cuts common endings so "compress", "compressor" and "compressing" are one word. Not a full stemmer. */
export const stem = (w: string): string => {
  let s = w;
  if (s.length < 4 || /\d/.test(s)) return s;
  if (s.endsWith('ies')) s = `${s.slice(0, -3)}y`;
  else if (s.endsWith('s') && !/(ss|us|is)$/.test(s)) s = s.slice(0, -1);
  for (const end of ['ation', 'ing', 'ion', 'ed', 'er']) {
    if (s.endsWith(end) && s.length - end.length >= 3) {
      s = s.slice(0, -end.length);
      break;
    }
  }
  if (/[ts]or$/.test(s) && s.length > 5) s = s.slice(0, -2);
  if (s.length > 3 && s.endsWith('e')) s = s.slice(0, -1);
  if (s.length > 3 && /([bdfgklmnprtz])\1$/.test(s)) s = s.slice(0, -1);
  return s;
};

const stemmedSynonyms = new Map<string, Set<string>>();
for (const [w, others] of Object.entries(SYNONYMS)) {
  const key = stem(w);
  const set = stemmedSynonyms.get(key) ?? new Set<string>();
  for (const o of others) if (stem(o) !== key) set.add(stem(o));
  stemmedSynonyms.set(key, set);
}
const weakStems = new Set([...WEAK].map(stem));

/** Typing mistakes between two words: insert, delete, replace, or swap two neighbours. Stops above `max`. */
export const editDistance = (a: string, b: string, max: number): number => {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let least = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, before[j - 2] + 1);
      row[j] = d;
      least = Math.min(least, d);
    }
    if (least > max) return max + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length];
};

interface Phrase {
  text: string;
  /** Meaningful stems, in order. */
  stems: string[];
}
interface Doc {
  tool: SearchableTool;
  weights: Map<string, number>;
  phrases: Phrase[];
}
interface Index {
  docs: Doc[];
  /** How many tools use each stem. */
  df: Map<string, number>;
  /** Real words, for spelling. The number says how important the word is (name/tag > phrase > description). */
  vocab: Map<string, number>;
}

const FIELD = { name: 5, tag: 3.5, intent: 3, category: 1.5, description: 1, faq: 0.4 };

const buildIndex = (tools: readonly SearchableTool[]): Index => {
  const df = new Map<string, number>();
  const vocab = new Map<string, number>();
  const learn = (w: string, rank: number) => vocab.set(w, Math.max(vocab.get(w) ?? 0, rank));
  for (const [w, others] of Object.entries(SYNONYMS)) for (const x of [w, ...others]) learn(x, 2);
  for (const w of STOP) learn(w, 1);
  const docs = tools.map((tool): Doc => {
    const weights = new Map<string, number>();
    const add = (text: string, weight: number, rank: number) => {
      for (const w of new Set(words(text))) {
        learn(w, rank);
        if (STOP.has(w)) continue;
        // the strongest field counts in full, repeats add a little
        const s = stem(w);
        const had = weights.get(s) ?? 0;
        weights.set(s, Math.max(had, weight) + Math.min(had, weight) * 0.1);
      }
    };
    const intents = SEARCH_INTENTS[tool.id] ?? [];
    add(tool.name, FIELD.name, 3);
    add(tool.tags.join(' '), FIELD.tag, 3);
    add(intents.join(' '), FIELD.intent, 2);
    add(tool.category, FIELD.category, 2);
    add(tool.description, FIELD.description, 1);
    for (const f of tool.faq ?? []) add(f.question, FIELD.faq, 1);
    for (const s of weights.keys()) df.set(s, (df.get(s) ?? 0) + 1);
    const phrases = [tool.name, ...tool.tags, ...intents].map((text) => ({ text, stems: words(text).filter((w) => !STOP.has(w)).map(stem) }));
    return { tool, weights, phrases };
  });
  return { docs, df, vocab };
};

const cache = new WeakMap<object, Index>();
const indexOf = (tools: readonly SearchableTool[]): Index => {
  let ix = cache.get(tools);
  if (!ix) cache.set(tools, (ix = buildIndex(tools)));
  return ix;
};

/** Known words close to a misspelled one, likeliest first (lower score = likelier). */
const spellings = (w: string, vocab: Map<string, number>): { word: string; score: number }[] => {
  if (w.length < 3 || /\d/.test(w)) return [];
  const max = w.length >= 7 ? 2 : 1;
  const found: { word: string; score: number }[] = [];
  for (const [v, rank] of vocab) {
    if (v.length < 3 || /\d/.test(v)) continue;
    const d = editDistance(w, v, max);
    if (d > max) continue;
    // a wrong first letter is rarer: only as the one mistake, and only for a word from a tool's name or tags ("gson")
    const first = v[0] === w[0] || (v[0] === w[1] && v[1] === w[0]);
    if (!first && (d > 1 || rank < 3)) continue;
    // three letters: only swapped neighbours ("pfd" → "pdf") or one missing inside a tool word ("jsn" → "json")
    if (w.length === 3) {
      const swapped = v.length === 3 && [...w].sort().join('') === [...v].sort().join('');
      const missing = v.length === 4 && rank === 3 && v[3] === w[2];
      if (!swapped && !missing) continue;
    }
    // same letters in another order is the likeliest slip ("wnat" is "want", not "what")
    const sameLetters = v.length === w.length && [...w].sort().join('') === [...v].sort().join('');
    const score = d - (sameLetters ? 0.4 : 0) + (first ? 0 : 0.5) + (v.length < w.length ? 0.1 : 0) - rank * 0.12;
    found.push({ word: v, score });
  }
  return found.sort((a, b) => a.score - b.score).slice(0, 4);
};

/** "removebg" → ["remove", "bg"], when both halves are known words. */
const splitWord = (w: string, vocab: Map<string, number>): string[] | null => {
  if (w.length < 5) return null;
  const isWord = (x: string) => !STOP.has(x) && (vocab.get(x) ?? 0) >= 2;
  for (let i = w.length - 2; i >= 2; i--) {
    const a = w.slice(0, i);
    const b = w.slice(i);
    if (isWord(a) && isWord(b)) return [a, b];
  }
  return null;
};

/** The language model as this file sees it. */
export interface SearchAi {
  /** Is this a real word (so not a typing mistake)? */
  knows: (word: string) => boolean;
  /** How close a text is to each tool, in the order of the tool list; null when the model hasn't read it yet. */
  near: (text: string) => number[] | null;
}
/** What the model reads about a tool: its name, first sentence, everyday phrases and longer tags. */
export const toolPhrases = (t: SearchableTool): string[] => [
  t.name,
  t.description.replace(/<[^>]*>/g, '').split(/[.!?](?:\s|$)/)[0],
  ...(SEARCH_INTENTS[t.id] ?? []),
  ...t.tags.filter((x) => x.includes(' ')),
];
/** Below this the model is only guessing (off-topic searches reach about 0.6). */
const MEANS_IT = 0.62;
/** Tools this far behind the best one are left out. */
const TAIL = 0.75;
/** How much matching words add to matching meaning: one or two words are a keyword search, more are a description. */
const WORDS_SHARE = { keywords: 0.2, sentence: 0.1 };

/** Searches the tools; `ai` is the language model once it has loaded. An empty query returns every tool in its own order. */
export const searchTools = (query: string, tools: RegistryTool[], ai?: SearchAi | null): SearchOutcome => {
  const typed = words(query.slice(0, 300).replace(/\bhow (many|long)\b/gi, 'count')).slice(0, 40);
  if (!typed.length) return { results: tools.map((tool) => ({ tool, score: 0, reason: '' })), corrected: null, isHit: () => false, unread: [] };

  const { docs, df, vocab } = indexOf(tools);
  const vocabStems = [...df.keys()];
  const midWord = /[a-z0-9]$/i.test(query);

  const unread: string[] = [];
  const read = (text: string): number[] | null => {
    const near = ai?.near(text) ?? null;
    if (ai && !near) unread.push(text);
    return near;
  };

  let changed = false;
  /** Each query word as the stems that may stand for it, with how much each one counts. */
  const terms: { options: Map<string, number>; weight: number }[] = [];
  const fixed: string[] = [];
  const inOrder: string[] = [];

  const addTerm = (w: string, prefixes: string[] = []) => {
    const s = stem(w);
    const options = new Map<string, number>([[s, 1]]);
    for (const p of prefixes) if (!options.has(p)) options.set(p, 0.75);
    for (const o of stemmedSynonyms.get(s) ?? []) if (!options.has(o)) options.set(o, 0.65);
    const known = [...options.keys()].filter((o) => df.has(o));
    // a rare word tells tools apart better than a common one
    const count = known.length ? Math.min(...known.map((o) => df.get(o)!)) : 0;
    const idf = count ? Math.log(1 + docs.length / count) : 1;
    terms.push({ options, weight: idf * (weakStems.has(s) ? 0.3 : 1) });
    inOrder.push(s);
  };

  let unfinished = false;
  typed.forEach((w, i) => {
    if (vocab.has(w) || df.has(stem(w)) || REAL_WORDS.has(w) || (!(i === typed.length - 1 && midWord) && ai?.knows(w))) {
      fixed.push(w);
      if (!STOP.has(w)) addTerm(w, i === typed.length - 1 && midWord && w.length < 5 ? vocabStems.filter((v) => v.startsWith(w)) : []);
      return;
    }
    // still typing the last word: match its beginning before calling it a mistake
    if (i === typed.length - 1 && midWord && w.length >= 2) {
      const starts = vocabStems.filter((v) => v.startsWith(w));
      if (starts.length || [...vocab.keys()].some((v) => v.startsWith(w))) {
        fixed.push(w);
        unfinished = true;
        addTerm(w, starts);
        return;
      }
    }
    const parts = splitWord(w, vocab);
    const near = parts ? [] : spellings(w, vocab);
    let right: string | string[] | null = parts ?? near[0]?.word ?? null;
    // several spellings are about as likely: take the one that makes the sentence mean something here
    const likely = near.filter((n) => n.score < near[0].score + 0.35);
    if (ai && likely.length > 1) {
      let best = -Infinity;
      for (const { word, score } of likely) {
        const close = read([...fixed, word, ...typed.slice(i + 1)].join(' '));
        if (!close) continue;
        const sense = Math.max(...close) - score * 0.3;
        if (sense > best) {
          best = sense;
          right = word;
        }
      }
    }
    if (!right) {
      fixed.push(w);
      addTerm(w);
      return;
    }
    const list = Array.isArray(right) ? right : [right];
    changed = true;
    fixed.push(...list);
    for (const x of list) if (!STOP.has(x)) addTerm(x);
  });

  const hits = new Set(terms.flatMap((t) => [...t.options.keys()]));
  const isHit = (word: string) => words(word).some((w) => !STOP.has(w) && hits.has(stem(w)));
  const corrected = changed ? fixed.join(' ') : null;
  if (!terms.length) return { results: [], corrected, isHit, unread };

  const total = terms.reduce((n, t) => n + t.weight, 0);
  const full = fixed.join(' ');
  // "a to b": the order matters ("word to pdf" is not "pdf to word")
  const to = fixed.lastIndexOf('to');
  const from = to > 0 ? stem(fixed[to - 1]) : '';
  const into = to > 0 && to < fixed.length - 1 ? stem(fixed[to + 1]) : '';

  const idfOf = (s: string) => Math.log(1 + docs.length / (df.get(s) ?? 1)) * (weakStems.has(s) ? 0.3 : 1);

  const results = docs.map(({ tool, weights, phrases }) => {
    let found = 0;
    let covered = 0;
    for (const { options, weight } of terms) {
      let best = 0;
      let quality = 0;
      for (const [s, q] of options) {
        const w = weights.get(s);
        if (!w) continue;
        const v = (w / (w + 1.5)) * q;
        if (v > best) {
          best = v;
          quality = q;
        }
      }
      found += best * weight;
      covered += quality * weight;
    }
    if (!found) return { tool, score: 0, reason: '' };

    let bestPhrase = 0;
    let reason = '';
    phrases.forEach((p, n) => {
      const have = new Set(p.stems);
      let matched = 0;
      const used = new Set<string>();
      for (const { options, weight } of terms) {
        let q = 0;
        let by = '';
        for (const [s, v] of options) {
          if (v > q && have.has(s)) {
            q = v;
            by = s;
          }
        }
        matched += q * weight;
        if (by) used.add(by);
      }
      if (!matched) return;
      let size = 0;
      let usedSize = 0;
      for (const s of have) {
        size += idfOf(s);
        if (used.has(s)) usedSize += idfOf(s);
      }
      // how much of the query the phrase covers, and how much of the phrase the query covers
      let sim = Math.sqrt((matched / total) * (usedSize / size));
      if (from && into) {
        const a = p.stems.indexOf(from);
        const b = p.stems.indexOf(into);
        if (a >= 0 && b >= 0) sim *= a < b ? 1.3 : 0.5;
      }
      if (sim > bestPhrase) {
        bestPhrase = sim;
        reason = n === 0 ? '' : p.text;
      }
    });

    const name = words(tool.name).join(' ');
    const nameBonus = name === full ? 2 : full.length > 2 && name.startsWith(full) ? 0.8 : 0;
    return { tool, score: (found / total) * (0.5 + 0.5 * (covered / total)) + 1.4 * bestPhrase + nameBonus, reason };
  });

  // drop the long tail that only shares a common word
  const top = Math.max(...results.map((r) => r.score));
  const cut = Math.max(0.12, top * 0.3);
  const byWords = results.filter((r) => r.score >= cut);

  // half a word means nothing yet, so the model reads only the finished ones
  const sentence = (unfinished ? fixed.slice(0, -1) : fixed).join(' ');
  // the model finds a meaning in anything, so don't ask it about gibberish
  const real = fixed.some((w) => !STOP.has(w) && (vocab.has(w) || df.has(stem(w)) || REAL_WORDS.has(w) || ai?.knows(w)));
  const near = sentence && real ? read(sentence) : null;
  if (!near) return { results: byWords.sort((a, b) => b.score - a.score) as SearchMatch[], corrected, isHit, unread };

  const nearest = Math.max(...near);
  const share = terms.length < 3 ? WORDS_SHARE.keywords : WORDS_SHARE.sentence;
  const both = results
    .map((r, i) => ({ ...r, near: near[i], score: near[i] + r.score * share }))
    .filter((r, i) => results[i].score >= cut || (r.near >= MEANS_IT && r.near >= nearest * 0.88))
    .sort((a, b) => b.score - a.score);
  return {
    results: both.filter((r) => r.score >= both[0].score * TAIL).map(({ tool, score, reason }) => ({ tool: tool as RegistryTool, score, reason })),
    corrected,
    isHit,
    unread,
  };
};
