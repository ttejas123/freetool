/*
 * Code formatting. Code is only parsed and printed, never run:
 *   Prettier (standalone, MIT) for HTML, CSS, SCSS, Less, JavaScript, TypeScript, JSX/TSX,
 *   GraphQL, Markdown and YAML; sql-formatter (MIT) for SQL dialects; our own formatters for
 *   TOML (keeps comments; the result is checked to mean the same data) and cURL commands.
 */
import { DataError } from '@/lib/data/limits';
import { formatXml } from '../xml';
import { deepEqual, adopt } from '../value';

export type CodeLang = 'html' | 'css' | 'scss' | 'less' | 'javascript' | 'typescript' | 'jsx' | 'tsx' | 'json' | 'graphql' | 'markdown' | 'yaml' | 'sql' | 'toml' | 'curl' | 'xml' | 'vue';

export interface CodeLangInfo {
  id: CodeLang;
  name: string;
  monaco: string;
  ext: string;
  engine: 'prettier' | 'sql-formatter' | 'own';
}

export const CODE_LANGS: CodeLangInfo[] = [
  { id: 'html', name: 'HTML', monaco: 'html', ext: 'html', engine: 'prettier' },
  { id: 'css', name: 'CSS', monaco: 'css', ext: 'css', engine: 'prettier' },
  { id: 'scss', name: 'SCSS', monaco: 'scss', ext: 'scss', engine: 'prettier' },
  { id: 'less', name: 'Less', monaco: 'less', ext: 'less', engine: 'prettier' },
  { id: 'javascript', name: 'JavaScript', monaco: 'javascript', ext: 'js', engine: 'prettier' },
  { id: 'typescript', name: 'TypeScript', monaco: 'typescript', ext: 'ts', engine: 'prettier' },
  { id: 'jsx', name: 'JSX', monaco: 'javascript', ext: 'jsx', engine: 'prettier' },
  { id: 'tsx', name: 'TSX', monaco: 'typescript', ext: 'tsx', engine: 'prettier' },
  { id: 'vue', name: 'Vue', monaco: 'html', ext: 'vue', engine: 'prettier' },
  { id: 'graphql', name: 'GraphQL', monaco: 'graphql', ext: 'graphql', engine: 'prettier' },
  { id: 'markdown', name: 'Markdown', monaco: 'markdown', ext: 'md', engine: 'prettier' },
  { id: 'yaml', name: 'YAML', monaco: 'yaml', ext: 'yaml', engine: 'prettier' },
  { id: 'json', name: 'JSON', monaco: 'json', ext: 'json', engine: 'prettier' },
  { id: 'sql', name: 'SQL', monaco: 'sql', ext: 'sql', engine: 'sql-formatter' },
  { id: 'toml', name: 'TOML', monaco: 'ini', ext: 'toml', engine: 'own' },
  { id: 'xml', name: 'XML', monaco: 'xml', ext: 'xml', engine: 'own' },
  { id: 'curl', name: 'cURL', monaco: 'shell', ext: 'sh', engine: 'own' },
];

export const SQL_DIALECTS = [
  { id: 'sql', name: 'Standard SQL' },
  { id: 'postgresql', name: 'PostgreSQL' },
  { id: 'mysql', name: 'MySQL' },
  { id: 'mariadb', name: 'MariaDB' },
  { id: 'sqlite', name: 'SQLite' },
  { id: 'tsql', name: 'SQL Server (T-SQL)' },
  { id: 'plsql', name: 'Oracle PL/SQL' },
  { id: 'bigquery', name: 'BigQuery' },
  { id: 'snowflake', name: 'Snowflake' },
  { id: 'redshift', name: 'Redshift' },
  { id: 'spark', name: 'Spark SQL' },
  { id: 'trino', name: 'Trino / Presto' },
  { id: 'duckdb', name: 'DuckDB' },
] as const;

export interface CodeFormatOptions {
  indent?: number | 'tab';
  printWidth?: number;
  semi?: boolean;
  singleQuote?: boolean;
  trailingComma?: 'all' | 'es5' | 'none';
  sqlDialect?: string;
  keywordCase?: 'preserve' | 'upper' | 'lower';
}

const PARSER: Record<string, { parser: string; plugins: string[] }> = {
  html: { parser: 'html', plugins: ['html', 'babel', 'estree', 'postcss'] },
  vue: { parser: 'vue', plugins: ['html', 'babel', 'estree', 'postcss', 'typescript'] },
  css: { parser: 'css', plugins: ['postcss'] },
  scss: { parser: 'scss', plugins: ['postcss'] },
  less: { parser: 'less', plugins: ['postcss'] },
  javascript: { parser: 'babel', plugins: ['babel', 'estree'] },
  jsx: { parser: 'babel', plugins: ['babel', 'estree'] },
  typescript: { parser: 'typescript', plugins: ['typescript', 'estree'] },
  tsx: { parser: 'typescript', plugins: ['typescript', 'estree'] },
  graphql: { parser: 'graphql', plugins: ['graphql'] },
  markdown: { parser: 'markdown', plugins: ['markdown', 'babel', 'estree', 'postcss', 'html', 'yaml'] },
  yaml: { parser: 'yaml', plugins: ['yaml'] },
  json: { parser: 'json', plugins: ['babel', 'estree'] },
};

const loadPlugin = async (name: string): Promise<unknown> => {
  switch (name) {
    case 'babel':
      return import('prettier/plugins/babel');
    case 'estree':
      return import('prettier/plugins/estree');
    case 'typescript':
      return import('prettier/plugins/typescript');
    case 'postcss':
      return import('prettier/plugins/postcss');
    case 'html':
      return import('prettier/plugins/html');
    case 'markdown':
      return import('prettier/plugins/markdown');
    case 'graphql':
      return import('prettier/plugins/graphql');
    case 'yaml':
      return import('prettier/plugins/yaml');
  }
  throw new Error(name);
};

/** Parses with Prettier and returns the error (for code-generator checks too), or null. */
export const prettierCheck = async (code: string, lang: CodeLang): Promise<string | null> => {
  try {
    await formatCode(code, lang, {});
    return null;
  } catch (e) {
    return (e as Error).message;
  }
};

export const formatCode = async (code: string, lang: CodeLang, o: CodeFormatOptions = {}): Promise<string> => {
  if (code.length > 5_000_000) throw new DataError('This is larger than 5 MB; format it in parts.');
  const tab = o.indent === 'tab';
  const width = typeof o.indent === 'number' ? o.indent : 2;
  switch (lang) {
    case 'sql': {
      const { format } = await import('sql-formatter');
      try {
        return format(code, { language: (o.sqlDialect ?? 'sql') as never, tabWidth: width, useTabs: tab, keywordCase: o.keywordCase ?? 'upper', linesBetweenQueries: 1 }) + '\n';
      } catch (e) {
        throw new DataError((e as Error).message.split('\n')[0]);
      }
    }
    case 'toml':
      return formatToml(code, tab ? '\t' : ' '.repeat(width));
    case 'xml':
      return formatXml(code, { indent: tab ? 'tab' : width });
    case 'curl':
      return formatCurl(code);
    default: {
      const cfg = PARSER[lang];
      if (!cfg) throw new DataError(`No formatter for ${lang}`);
      const prettier = await import('prettier/standalone');
      const plugins = await Promise.all(cfg.plugins.map(loadPlugin));
      try {
        return await prettier.format(code, {
          parser: cfg.parser,
          plugins: plugins as never,
          tabWidth: width,
          useTabs: tab,
          printWidth: o.printWidth ?? 80,
          semi: o.semi ?? true,
          singleQuote: o.singleQuote ?? false,
          trailingComma: o.trailingComma ?? 'all',
          // never reach out to embedded languages we did not load
          embeddedLanguageFormatting: 'auto',
        });
      } catch (e) {
        const err = e as { message: string; loc?: { start: { line: number; column: number } } };
        const first = err.message.split('\n')[0].replace(/\s*\(\d+:\d+\)$/, '');
        throw new DataError(first, err.loc?.start.line, err.loc?.start.column);
      }
    }
  }
};

/* ---------------- TOML ---------------- */

/** Splits a TOML line into code and comment, outside strings. */
const splitComment = (line: string): [string, string] => {
  let q = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '\\' && q === '"') i++;
      else if (line.startsWith(q, i)) {
        i += q.length - 1;
        q = '';
      }
    } else if (line.startsWith('"""', i) || line.startsWith("'''", i)) {
      q = line.slice(i, i + 3);
      i += 2;
    } else if (c === '"' || c === "'") q = c;
    else if (c === '#') return [line.slice(0, i), line.slice(i)];
  }
  return [line, ''];
};

export const formatToml = async (src: string, unit = '  '): Promise<string> => {
  const { parse } = await import('smol-toml');
  let before: unknown;
  try {
    before = parse(src);
  } catch (e) {
    const err = e as { message: string; line?: number; column?: number };
    throw new DataError(err.message.split('\n')[0], err.line, err.column);
  }
  const out: string[] = [];
  let inMulti = '';
  let depth = 0; // brackets of multi-line arrays / inline tables
  for (const raw of src.replace(/\r\n?/g, '\n').split('\n')) {
    if (inMulti) {
      out.push(raw);
      if (raw.includes(inMulti)) inMulti = '';
      continue;
    }
    const line = raw.trim();
    if (!line) {
      if (out.length && out[out.length - 1] !== '') out.push('');
      continue;
    }
    if (line.startsWith('#')) {
      out.push((depth ? unit : '') + line);
      continue;
    }
    const [code, comment] = splitComment(line);
    let c = code.trim();
    if (depth === 0 && /^\[\[?/.test(c)) {
      c = c.replace(/^\[\[\s*(.*?)\s*\]\]$/, '[[$1]]').replace(/^\[\s*([^[\]]*?)\s*\]$/, '[$1]');
      if (out.length && out[out.length - 1] !== '') out.push('');
    } else if (depth === 0) {
      // key = value, first = outside quotes
      let q = '';
      for (let i = 0; i < c.length; i++) {
        const ch = c[i];
        if (q) {
          if (ch === q) q = '';
        } else if (ch === '"' || ch === "'") q = ch;
        else if (ch === '=') {
          c = `${c.slice(0, i).trim()} = ${c.slice(i + 1).trim()}`;
          break;
        }
      }
    }
    const opens = (c.match(/[[{]/g) ?? []).length - (c.match(/[\]}]/g) ?? []).length;
    const ind = depth > 0 && !/^[\]}]/.test(c) ? unit : '';
    out.push(`${ind}${c}${comment ? `${c ? ' ' : ''}${comment.trim()}` : ''}`);
    if (/"""|'''/.test(c) && (c.match(/"""|'''/g) ?? []).length % 2 === 1) inMulti = c.includes('"""') ? '"""' : "'''";
    if (!/^\[/.test(c) || depth > 0) depth = Math.max(0, depth + opens);
  }
  while (out[out.length - 1] === '') out.pop();
  const text = out.join('\n') + '\n';
  // the formatted file must mean exactly the same data
  const after = parse(text);
  if (!deepEqual(adopt(before), adopt(after))) throw new DataError('Formatting would change this TOML, so it was left as it is.');
  return text;
};

/* ---------------- cURL ---------------- */

/** Shell words of a command (quotes and backslash-newlines handled). Nothing is run. */
export const shellWords = (s: string): string[] => {
  const words: string[] = [];
  let cur = '';
  let has = false;
  let i = 0;
  const src = s.replace(/\\\r?\n/g, ' ').replace(/\^\r?\n/g, ' ');
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      if (has) words.push(cur);
      cur = '';
      has = false;
      i++;
      continue;
    }
    has = true;
    if (c === "'") {
      const j = src.indexOf("'", i + 1);
      if (j < 0) throw new DataError('A single quote is never closed');
      cur += src.slice(i + 1, j);
      i = j + 1;
    } else if (c === '"') {
      i++;
      while (i < src.length && src[i] !== '"') {
        if (src[i] === '\\' && /["\\$`\n]/.test(src[i + 1] ?? '')) i++;
        cur += src[i++];
      }
      if (i >= src.length) throw new DataError('A double quote is never closed');
      i++;
    } else if (c === '$' && src[i + 1] === "'") {
      const j = src.indexOf("'", i + 2);
      if (j < 0) throw new DataError("A $'…' string is never closed");
      cur += src.slice(i + 2, j).replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\'/g, "'").replace(/\\\\/g, '\\');
      i = j + 1;
    } else if (c === '\\') {
      cur += src[i + 1] ?? '';
      i += 2;
    } else {
      cur += c;
      i++;
    }
  }
  if (has) words.push(cur);
  return words;
};

const shq = (w: string) => (/^[\w@%+=:,./-]+$/.test(w) ? w : `'${w.replace(/'/g, `'\\''`)}'`);

/** Options that take a value. */
const WITH_VALUE = new Set(['-X', '--request', '-H', '--header', '-d', '--data', '--data-raw', '--data-binary', '--data-urlencode', '-F', '--form', '-u', '--user', '-A', '--user-agent', '-e', '--referer', '-b', '--cookie', '-c', '--cookie-jar', '-o', '--output', '-x', '--proxy', '--url', '-m', '--max-time', '--connect-timeout', '-T', '--upload-file', '-E', '--cert', '--key', '--cacert', '-w', '--write-out', '--resolve', '-r', '--range', '--json', '-K', '--config']);

export const formatCurl = (cmd: string): string => {
  const words = shellWords(cmd.trim().replace(/^\$\s+/, ''));
  if (!words.length || words[0] !== 'curl') throw new DataError('This does not start with curl');
  const lines: string[] = ['curl'];
  let url = '';
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    if (WITH_VALUE.has(w) && i + 1 < words.length) {
      lines.push(`${w} ${shq(words[++i])}`);
    } else if (/^--?[A-Za-z]/.test(w)) {
      const m = /^(--[\w-]+)=(.*)$/.exec(w);
      lines.push(m ? `${m[1]} ${shq(m[2])}` : w);
    } else if (!url) url = w;
    else lines.push(shq(w));
  }
  if (url) lines.splice(1, 0, shq(url));
  return lines.map((l, i) => (i ? `  ${l}` : l)).join(' \\\n') + '\n';
};
