/*
 * Tech news straight from each source's public API (all three allow browser requests,
 * no key, no backend, nothing about the visitor is sent):
 *   Hacker News  → hn.algolia.com front page (ranked, with points and comments)
 *   Dev.to       → dev.to/api top posts of the last day (cover images, reactions)
 *   TechCrunch   → techcrunch.com WordPress API (featured images, authors)
 * Shared by the Tech News page and the "Today in tech" section on the home page.
 * Results are kept in sessionStorage for a few minutes so switching pages doesn't refetch.
 */

export type SourceId = 'hn' | 'devto' | 'tc';
export type NewsSource = { id: SourceId; name: string; dot: string };

export const SOURCES: NewsSource[] = [
  { id: 'tc', name: 'TechCrunch', dot: 'bg-emerald-500' },
  { id: 'devto', name: 'Dev.to', dot: 'bg-ft-violet' },
  { id: 'hn', name: 'Hacker News', dot: 'bg-ft-orange' },
];
const byId = Object.fromEntries(SOURCES.map((s) => [s.id, s])) as Record<SourceId, NewsSource>;

export type NewsItem = {
  id: string;
  title: string;
  link: string;
  /** Hostname of the article, e.g. "github.com". */
  domain: string;
  /** Milliseconds since epoch; 0 when the source gave no usable date. */
  time: number;
  author: string;
  excerpt: string;
  tags: string[];
  image?: string;
  /** Hacker News points or Dev.to reactions. */
  score?: number;
  comments?: number;
  readMinutes?: number;
  /** Discussion thread (Hacker News comments). */
  discussion?: string;
  source: NewsSource;
};

const CACHE_MS = 10 * 60 * 1000;
const cacheKey = (id: SourceId) => `ft-news2:${id}`;

/** Only plain web links are rendered, so a feed cannot inject javascript: URLs. */
const safeUrl = (u: unknown, httpsOnly = false): string | undefined => {
  if (typeof u !== 'string' || !u) return undefined;
  try {
    const url = new URL(u.trim());
    if (url.protocol === 'https:' || (!httpsOnly && url.protocol === 'http:')) return url.href;
  } catch {
    /* not a URL */
  }
  return undefined;
};

/** Accepts ISO strings with or without a zone; a missing zone means UTC. */
const parseTime = (s: unknown): number => {
  if (typeof s !== 'string' || !s) return 0;
  const iso = s.includes('T') ? s : s.replace(' ', 'T');
  const t = Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(iso) ? iso : `${iso}Z`);
  return Number.isFinite(t) ? t : 0;
};

/** HTML → plain text without putting it in the live page (DOMParser never runs scripts). */
const toText = (html: unknown): string => {
  if (typeof html !== 'string' || !html) return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
};

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const hostOf = (link: string) => new URL(link).hostname.replace(/^www\./, '');

type Adapter = { url: string; parse: (data: unknown) => NewsItem[] };

const ADAPTERS: Record<SourceId, Adapter> = {
  hn: {
    url: 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=30',
    parse: (data) => {
      const hits = (data as { hits?: Record<string, unknown>[] })?.hits ?? [];
      return hits.flatMap((h) => {
        const discussion = `https://news.ycombinator.com/item?id=${encodeURIComponent(String(h.objectID ?? ''))}`;
        const link = safeUrl(h.url) ?? discussion;
        const title = clip(toText(h.title), 240);
        if (!title) return [];
        return [
          {
            id: discussion,
            title,
            link,
            domain: hostOf(link),
            time: parseTime(h.created_at),
            author: clip(String(h.author ?? ''), 40),
            excerpt: '',
            tags: [],
            score: num(h.points),
            comments: num(h.num_comments),
            discussion,
            source: byId.hn,
          },
        ];
      });
    },
  },
  devto: {
    url: 'https://dev.to/api/articles?top=1&per_page=30',
    parse: (data) =>
      (Array.isArray(data) ? (data as Record<string, unknown>[]) : []).flatMap((a) => {
        const link = safeUrl(a.url);
        const title = clip(toText(a.title), 240);
        if (!link || !title) return [];
        const user = a.user as { name?: unknown } | undefined;
        return [
          {
            id: link,
            title,
            link,
            domain: hostOf(link),
            time: parseTime(a.published_at),
            author: clip(toText(user?.name), 40),
            excerpt: clip(toText(a.description), 220),
            tags: Array.isArray(a.tag_list) ? a.tag_list.filter((t): t is string => typeof t === 'string').slice(0, 3) : [],
            image: safeUrl(a.cover_image, true) ?? safeUrl(a.social_image, true),
            score: num(a.positive_reactions_count),
            comments: num(a.comments_count),
            readMinutes: num(a.reading_time_minutes),
            source: byId.devto,
          },
        ];
      }),
  },
  tc: {
    url: 'https://techcrunch.com/wp-json/wp/v2/posts?per_page=20&_fields=id,date_gmt,link,title,excerpt,jetpack_featured_media_url,yoast_head_json.author',
    parse: (data) =>
      (Array.isArray(data) ? (data as Record<string, unknown>[]) : []).flatMap((p) => {
        const link = safeUrl(p.link);
        const title = clip(toText((p.title as { rendered?: unknown })?.rendered), 240);
        if (!link || !title) return [];
        const yoast = p.yoast_head_json as { author?: unknown } | undefined;
        return [
          {
            id: link,
            title,
            link,
            domain: hostOf(link),
            time: parseTime(p.date_gmt),
            author: clip(toText(yoast?.author), 40),
            excerpt: clip(toText((p.excerpt as { rendered?: unknown })?.rendered), 240),
            tags: [],
            image: safeUrl(p.jetpack_featured_media_url, true),
            source: byId.tc,
          },
        ];
      }),
  },
};

const readCache = (id: SourceId): { at: number; data: unknown } | null => {
  try {
    const v = JSON.parse(sessionStorage.getItem(cacheKey(id)) ?? 'null');
    return v && Date.now() - v.at < CACHE_MS ? v : null;
  } catch {
    return null;
  }
};

/** Fetches one source in its own order (ranked for HN and Dev.to, newest first for TechCrunch). */
export const fetchSource = async (id: SourceId, fresh = false): Promise<{ items: NewsItem[]; at: number }> => {
  let entry = fresh ? null : readCache(id);
  if (!entry) {
    const res = await fetch(ADAPTERS[id].url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error(`${byId[id].name} did not respond (${res.status}).`);
    entry = { at: Date.now(), data: await res.json() };
    try {
      sessionStorage.setItem(cacheKey(id), JSON.stringify(entry));
    } catch {
      /* storage full or blocked: fine, just no cache */
    }
  }
  return { items: ADAPTERS[id].parse(entry.data), at: entry.at };
};

export type NewsResult = {
  /** Every story, newest first. */
  items: NewsItem[];
  /** Each source in its own order. */
  bySource: Record<SourceId, NewsItem[]>;
  /** Names of sources that could not be loaded. */
  failed: string[];
  at: number;
};

/** All sources at once. Sources that fail are reported, the rest still show. */
export const fetchAll = async (fresh = false): Promise<NewsResult> => {
  const results = await Promise.allSettled(SOURCES.map((s) => fetchSource(s.id, fresh)));
  const bySource = { hn: [], devto: [], tc: [] } as Record<SourceId, NewsItem[]>;
  const failed: string[] = [];
  let at = 0;
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      bySource[SOURCES[i].id] = r.value.items;
      at = Math.max(at, r.value.at);
    } else failed.push(SOURCES[i].name);
  });
  const items = [...bySource.tc, ...bySource.devto, ...bySource.hn].sort((a, b) => b.time - a.time);
  return { items, bySource, failed, at };
};

/** "just now", "12 min ago", "3 h ago", "2 d ago", then a date. */
export const timeAgo = (t: number, now = Date.now()): string => {
  if (!t) return '';
  const s = Math.max(0, (now - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};
