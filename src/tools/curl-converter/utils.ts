/*
 * Helpers for the cURL converter. The conversion itself is done by the `curlconverter` package
 * (loaded on demand); this file holds the language list, input clean-up, secret hiding and the
 * plain-English request summary.
 */

export type Lang = { id: string; name: string; lib?: string; fn: string; ext: string; group: string };

/** Every target, grouped the way people look for them. `lib` is the library or style. */
export const LANGS: Lang[] = [
  { id: 'python', name: 'Python', lib: 'requests', fn: 'toPythonWarn', ext: 'py', group: 'Popular' },
  { id: 'javascript', name: 'JavaScript', lib: 'fetch', fn: 'toJavaScriptWarn', ext: 'js', group: 'Popular' },
  { id: 'node', name: 'Node.js', lib: 'fetch', fn: 'toNodeWarn', ext: 'js', group: 'Popular' },
  { id: 'go', name: 'Go', fn: 'toGoWarn', ext: 'go', group: 'Popular' },
  { id: 'php', name: 'PHP', lib: 'cURL', fn: 'toPhpWarn', ext: 'php', group: 'Popular' },
  { id: 'java', name: 'Java', lib: 'HttpClient', fn: 'toJavaWarn', ext: 'java', group: 'Popular' },
  { id: 'csharp', name: 'C#', fn: 'toCSharpWarn', ext: 'cs', group: 'Popular' },
  { id: 'rust', name: 'Rust', fn: 'toRustWarn', ext: 'rs', group: 'Popular' },

  { id: 'python-http', name: 'Python', lib: 'http.client', fn: 'toPythonHttpWarn', ext: 'py', group: 'More libraries' },
  { id: 'js-jquery', name: 'JavaScript', lib: 'jQuery', fn: 'toJavaScriptJqueryWarn', ext: 'js', group: 'More libraries' },
  { id: 'js-xhr', name: 'JavaScript', lib: 'XHR', fn: 'toJavaScriptXHRWarn', ext: 'js', group: 'More libraries' },
  { id: 'node-axios', name: 'Node.js', lib: 'Axios', fn: 'toNodeAxiosWarn', ext: 'js', group: 'More libraries' },
  { id: 'node-got', name: 'Node.js', lib: 'Got', fn: 'toNodeGotWarn', ext: 'js', group: 'More libraries' },
  { id: 'node-ky', name: 'Node.js', lib: 'Ky', fn: 'toNodeKyWarn', ext: 'js', group: 'More libraries' },
  { id: 'node-http', name: 'Node.js', lib: 'http', fn: 'toNodeHttpWarn', ext: 'js', group: 'More libraries' },
  { id: 'php-guzzle', name: 'PHP', lib: 'Guzzle', fn: 'toPhpGuzzleWarn', ext: 'php', group: 'More libraries' },
  { id: 'java-okhttp', name: 'Java', lib: 'OkHttp', fn: 'toJavaOkHttpWarn', ext: 'java', group: 'More libraries' },
  { id: 'java-jsoup', name: 'Java', lib: 'jsoup', fn: 'toJavaJsoupWarn', ext: 'java', group: 'More libraries' },
  { id: 'ruby-httparty', name: 'Ruby', lib: 'HTTParty', fn: 'toRubyHttpartyWarn', ext: 'rb', group: 'More libraries' },

  { id: 'ruby', name: 'Ruby', fn: 'toRubyWarn', ext: 'rb', group: 'Other languages' },
  { id: 'swift', name: 'Swift', fn: 'toSwiftWarn', ext: 'swift', group: 'Other languages' },
  { id: 'kotlin', name: 'Kotlin', fn: 'toKotlinWarn', ext: 'kt', group: 'Other languages' },
  { id: 'dart', name: 'Dart', fn: 'toDartWarn', ext: 'dart', group: 'Other languages' },
  { id: 'c', name: 'C', lib: 'libcurl', fn: 'toCWarn', ext: 'c', group: 'Other languages' },
  { id: 'objc', name: 'Objective-C', fn: 'toObjectiveCWarn', ext: 'm', group: 'Other languages' },
  { id: 'elixir', name: 'Elixir', fn: 'toElixirWarn', ext: 'ex', group: 'Other languages' },
  { id: 'clojure', name: 'Clojure', fn: 'toClojureWarn', ext: 'clj', group: 'Other languages' },
  { id: 'perl', name: 'Perl', fn: 'toPerlWarn', ext: 'pl', group: 'Other languages' },
  { id: 'lua', name: 'Lua', fn: 'toLuaWarn', ext: 'lua', group: 'Other languages' },
  { id: 'r', name: 'R', lib: 'httr', fn: 'toRWarn', ext: 'r', group: 'Other languages' },
  { id: 'julia', name: 'Julia', fn: 'toJuliaWarn', ext: 'jl', group: 'Other languages' },
  { id: 'matlab', name: 'MATLAB', fn: 'toMATLABWarn', ext: 'm', group: 'Other languages' },
  { id: 'ocaml', name: 'OCaml', fn: 'toOCamlWarn', ext: 'ml', group: 'Other languages' },

  { id: 'powershell', name: 'PowerShell', fn: 'toPowershellRestMethodWarn', ext: 'ps1', group: 'Command line & config' },
  { id: 'httpie', name: 'HTTPie', fn: 'toHttpieWarn', ext: 'sh', group: 'Command line & config' },
  { id: 'wget', name: 'Wget', fn: 'toWgetWarn', ext: 'sh', group: 'Command line & config' },
  { id: 'http', name: 'Raw HTTP', fn: 'toHTTPWarn', ext: 'http', group: 'Command line & config' },
  { id: 'ansible', name: 'Ansible', fn: 'toAnsibleWarn', ext: 'yml', group: 'Command line & config' },
  { id: 'har', name: 'HAR', fn: 'toHarStringWarn', ext: 'har', group: 'Command line & config' },
  { id: 'json', name: 'JSON', fn: 'toJsonStringWarn', ext: 'json', group: 'Command line & config' },
];

export const langLabel = (l: Lang) => (l.lib ? `${l.name} · ${l.lib}` : l.name);
export const findLang = (id: string) => LANGS.find((l) => l.id === id) ?? LANGS[0];

/** Toolbar shortcuts. */
export const QUICK = ['python', 'javascript', 'node', 'go', 'php'];

/**
 * Cleans what people paste: a "$ " prompt, Windows cmd (^) or PowerShell (`) line breaks,
 * curly quotes from chat apps and docs, and leading blank lines.
 */
export const normalizeCurl = (raw: string): string => {
  let s = raw.replace(/\r\n?/g, '\n').trim();
  s = s.replace(/^\s*[$>#]\s+(?=curl\b)/, '');
  // Windows "Copy as cURL (cmd)": ^ before line breaks and ^" escapes
  if (/\^\n/.test(s) || /\^"/.test(s)) s = s.replace(/\^\n/g, '\\\n').replace(/\^(.)/g, '$1');
  // PowerShell back-tick line breaks
  s = s.replace(/`\n/g, '\\\n');
  s = s.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'");
  return s;
};

export const looksLikeCurl = (s: string) => /^\s*curl(\.exe)?\b/i.test(s);

/* ---------- parsed request ---------- */

export type Parsed = {
  url: string;
  raw_url?: string;
  method: string;
  headers?: Record<string, string | null>;
  cookies?: Record<string, string>;
  queries?: Record<string, string | string[]>;
  data?: unknown;
  files?: Record<string, string>;
  auth?: { user: string; password: string };
  auth_type?: string;
  insecure?: boolean;
  compressed?: boolean;
};

const SECRET_HEADER = /^(authorization|proxy-authorization|cookie|x-api-key|api-key|apikey|x-auth-token|x-access-token|x-csrf-token|x-xsrf-token|private-token|x-amz-security-token)$/i;
const SECRET_KEY = /(token|secret|password|passwd|api[_-]?key|apikey|session|signature|sig|auth|key)$/i;

/** Values worth hiding before sharing code: auth headers, cookies, basic-auth passwords, key-like query values. */
export const findSecrets = (p: Parsed | null): string[] => {
  if (!p) return [];
  const out = new Set<string>();
  const add = (v?: string | null) => {
    if (!v) return;
    const t = v.replace(/^(Bearer|Basic|Token|Bot)\s+/i, '').trim();
    if (t.length >= 6) out.add(t);
  };
  for (const [k, v] of Object.entries(p.headers ?? {})) if (SECRET_HEADER.test(k)) add(v);
  for (const v of Object.values(p.cookies ?? {})) add(v);
  if (p.auth) add(p.auth.password);
  for (const [k, v] of Object.entries(p.queries ?? {})) if (SECRET_KEY.test(k)) (Array.isArray(v) ? v : [v]).forEach(add);
  if (p.data && typeof p.data === 'object')
    for (const [k, v] of Object.entries(p.data as Record<string, unknown>)) if (SECRET_KEY.test(k) && typeof v === 'string') add(v);
  // longest first, so a cookie string is replaced before the pieces inside it
  return [...out].sort((a, b) => b.length - a.length);
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Swaps each secret for a placeholder (also in its URL-encoded and base64 forms). */
export const hideSecrets = (code: string, secrets: string[]): string => {
  let out = code;
  for (const s of secrets) {
    const forms = new Set([s, encodeURIComponent(s)]);
    for (const f of forms) out = out.replace(new RegExp(escapeRe(f), 'g'), 'YOUR_SECRET');
  }
  return out;
};

/** Basic auth is often shown base64-encoded in the output: hide that too. */
export const hideBasicAuth = (code: string, p: Parsed | null) => {
  if (!p?.auth) return code;
  try {
    const b64 = btoa(`${p.auth.user}:${p.auth.password}`);
    return code.split(b64).join(btoa(`${p.auth.user}:YOUR_SECRET`));
  } catch {
    return code;
  }
};

/** Short body description for the summary. */
export const bodyKind = (p: Parsed): string | null => {
  if (p.files && Object.keys(p.files).length) return 'Form with files';
  if (p.data === undefined || p.data === null || p.data === '') return null;
  const ct = Object.entries(p.headers ?? {}).find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '';
  if (/json/i.test(ct) || (typeof p.data === 'object' && !/form/i.test(ct))) return 'JSON';
  if (/x-www-form-urlencoded/i.test(ct) || typeof p.data === 'object') return 'Form fields';
  if (/xml/i.test(ct)) return 'XML';
  return 'Text';
};

export const bodyText = (p: Parsed): string => {
  if (p.data === undefined || p.data === null) return '';
  if (typeof p.data === 'string') return p.data;
  return JSON.stringify(p.data, null, 2);
};

/** Readable version of a curlconverter error. */
export const friendlyError = (msg: string): string => {
  if (/not a curl command|expected a curl command/i.test(msg)) return 'This doesn’t look like a cURL command. It should start with “curl”.';
  const unk = msg.match(/option (\S+): is unknown/);
  if (unk) return `cURL doesn’t know the option ${unk[1]}. Check the spelling or remove it.`;
  if (/no url/i.test(msg)) return 'Add the web address (URL) to call.';
  if (/bash parsing error|unterminated|unclosed|quote/i.test(msg)) return 'A quote is opened but never closed. Check the ' + "' and \" marks.";
  return msg.replace(/^Error:\s*/, '');
};

/* ---------- examples ---------- */

export const EXAMPLES: { id: string; title: string; hint: string; curl: string }[] = [
  { id: 'get', title: 'Get data', hint: 'A simple GET request', curl: 'curl https://api.github.com/repos/vercel/next.js' },
  {
    id: 'json',
    title: 'Send JSON',
    hint: 'POST with a JSON body and a token',
    curl: `curl -X POST https://api.example.com/v1/orders \\
  -H "Authorization: Bearer sk_live_51Hx9KpA2" \\
  -H "Content-Type: application/json" \\
  -d '{"item": "Cold brew", "qty": 2}'`,
  },
  {
    id: 'form',
    title: 'Submit a form',
    hint: 'Form fields, like a login',
    curl: `curl https://example.com/login \\
  --data-urlencode "email=me@example.com" \\
  --data-urlencode "password=hunter22"`,
  },
  { id: 'upload', title: 'Upload a file', hint: 'Multipart with a file', curl: 'curl -F "file=@photo.jpg" -F "title=Holiday" https://api.example.com/upload' },
  { id: 'auth', title: 'Username and password', hint: 'Basic auth', curl: 'curl -u ada:s3cretpass https://api.example.com/me' },
  {
    id: 'query',
    title: 'Search with filters',
    hint: 'Query parameters and a header',
    curl: `curl -G https://api.example.com/search \\
  -d q=coffee -d limit=10 \\
  -H "Accept: application/json"`,
  },
];
