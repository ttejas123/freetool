/*
 * Source-code comparison helpers: language detection, Monaco language ids, functions and imports
 * that were added, removed or changed, and comment-only changes.
 *
 * JavaScript and TypeScript (with JSX) are parsed with Prettier's own Babel and TypeScript parsers
 * (already shipped for the Code Formatter), so their function list comes from a real syntax tree.
 * Other languages use line patterns, and the result says so. Code is parsed, never run.
 */
import { compareText } from './text';
import { defaultRules, stripComments, commentStyle } from './rules';

export interface Lang {
  id: string;
  name: string;
  /** Monaco language id. */
  monaco: string;
  exts: string[];
  /** Prettier language for "format before comparing", when supported. */
  prettier?: 'javascript' | 'typescript' | 'jsx' | 'tsx' | 'css' | 'scss' | 'less' | 'html' | 'json' | 'yaml' | 'markdown' | 'graphql' | 'sql' | 'xml';
}

export const LANGS: Lang[] = [
  { id: 'javascript', name: 'JavaScript', monaco: 'javascript', exts: ['js', 'mjs', 'cjs'], prettier: 'javascript' },
  { id: 'jsx', name: 'JSX', monaco: 'javascript', exts: ['jsx'], prettier: 'jsx' },
  { id: 'typescript', name: 'TypeScript', monaco: 'typescript', exts: ['ts', 'mts', 'cts'], prettier: 'typescript' },
  { id: 'tsx', name: 'TSX', monaco: 'typescript', exts: ['tsx'], prettier: 'tsx' },
  { id: 'python', name: 'Python', monaco: 'python', exts: ['py', 'pyw', 'pyi'] },
  { id: 'java', name: 'Java', monaco: 'java', exts: ['java'] },
  { id: 'c', name: 'C', monaco: 'c', exts: ['c', 'h'] },
  { id: 'cpp', name: 'C++', monaco: 'cpp', exts: ['cpp', 'cc', 'cxx', 'hpp', 'hh', 'hxx'] },
  { id: 'csharp', name: 'C#', monaco: 'csharp', exts: ['cs'] },
  { id: 'go', name: 'Go', monaco: 'go', exts: ['go'] },
  { id: 'rust', name: 'Rust', monaco: 'rust', exts: ['rs'] },
  { id: 'php', name: 'PHP', monaco: 'php', exts: ['php'] },
  { id: 'ruby', name: 'Ruby', monaco: 'ruby', exts: ['rb'] },
  { id: 'kotlin', name: 'Kotlin', monaco: 'kotlin', exts: ['kt', 'kts'] },
  { id: 'swift', name: 'Swift', monaco: 'swift', exts: ['swift'] },
  { id: 'sql', name: 'SQL', monaco: 'sql', exts: ['sql'], prettier: 'sql' },
  { id: 'bash', name: 'Bash', monaco: 'shell', exts: ['sh', 'bash', 'zsh'] },
  { id: 'html', name: 'HTML', monaco: 'html', exts: ['html', 'htm'], prettier: 'html' },
  { id: 'css', name: 'CSS', monaco: 'css', exts: ['css'], prettier: 'css' },
  { id: 'scss', name: 'SCSS', monaco: 'scss', exts: ['scss'], prettier: 'scss' },
  { id: 'less', name: 'Less', monaco: 'less', exts: ['less'], prettier: 'less' },
  { id: 'json', name: 'JSON', monaco: 'json', exts: ['json', 'jsonc'], prettier: 'json' },
  { id: 'yaml', name: 'YAML', monaco: 'yaml', exts: ['yaml', 'yml'], prettier: 'yaml' },
  { id: 'xml', name: 'XML', monaco: 'xml', exts: ['xml', 'svg', 'xsd', 'xsl', 'plist'], prettier: 'xml' },
  { id: 'markdown', name: 'Markdown', monaco: 'markdown', exts: ['md', 'markdown'], prettier: 'markdown' },
  { id: 'graphql', name: 'GraphQL', monaco: 'graphql', exts: ['graphql', 'gql'], prettier: 'graphql' },
  { id: 'dockerfile', name: 'Dockerfile', monaco: 'dockerfile', exts: ['dockerfile'] },
  { id: 'ini', name: 'INI / properties', monaco: 'ini', exts: ['ini', 'cfg', 'conf', 'properties', 'env'] },
  { id: 'toml', name: 'TOML', monaco: 'ini', exts: ['toml'] },
  { id: 'r', name: 'R', monaco: 'r', exts: ['r'] },
  { id: 'perl', name: 'Perl', monaco: 'perl', exts: ['pl', 'pm'] },
  { id: 'lua', name: 'Lua', monaco: 'lua', exts: ['lua'] },
  { id: 'dart', name: 'Dart', monaco: 'dart', exts: ['dart'] },
  { id: 'scala', name: 'Scala', monaco: 'scala', exts: ['scala'] },
  { id: 'text', name: 'Plain text', monaco: 'plaintext', exts: ['txt', 'text'] },
];

export const langById = (id: string) => LANGS.find((l) => l.id === id) ?? LANGS[LANGS.length - 1];

/** Language from a file name (extension or a well-known name). */
export const langFromName = (name: string): Lang | null => {
  const base = name.split(/[\\/]/).pop()!.toLowerCase();
  if (base === 'dockerfile' || base.startsWith('dockerfile.')) return langById('dockerfile');
  if (base === 'makefile') return langById('bash');
  if (base.startsWith('.env')) return langById('ini');
  const ext = base.includes('.') ? base.split('.').pop()! : '';
  return LANGS.find((l) => l.exts.includes(ext)) ?? null;
};

/** Guesses the language of a piece of code from its content (first 20,000 characters). */
export const detectLang = (code: string): Lang => {
  const s = code.slice(0, 20_000);
  const t = s.trimStart();
  const score = (re: RegExp) => (s.match(re) ?? []).length;
  if (!t) return langById('text');
  if (/^#!.*\b(?:ba|z)?sh\b/.test(t)) return langById('bash');
  if (/^#!.*\bpython/.test(t)) return langById('python');
  if (/^<\?php/.test(t)) return langById('php');
  if (/^(?:[{[])/.test(t)) {
    try {
      JSON.parse(s);
      return langById('json');
    } catch {
      /* not JSON */
    }
  }
  if (/^<\?xml|^<(?:svg|plist|project|configuration)\b/i.test(t)) return langById('xml');
  // markup that is not inside JavaScript (JSX also has <div>)
  if (/^<!doctype html|^<html\b/i.test(t) || (/^<(?:div|body|head|span|p|section|main)\b[^>]*>/i.test(t) && !/\b(?:function|const|let|import|export|return)\b/.test(s))) return langById('html');
  if (/^FROM\s+\S+/m.test(s) && /^(?:RUN|CMD|COPY|ENTRYPOINT)\b/m.test(s)) return langById('dockerfile');
  const cands: [string, number][] = [
    ['typescript', score(/:\s*(?:string|number|boolean|void|unknown|any)\b|\binterface\s+\w+\s*\{|\btype\s+\w+\s*=|\bimport\s+type\b|\bas\s+const\b|<\w+>\(/g) * 3 + score(/\b(?:const|let)\s+\w+/g)],
    ['javascript', score(/\b(?:const|let|var)\s+\w+\s*=|\bfunction\s+\w*\s*\(|=>\s*[{(]|\bconsole\.\w+|\brequire\(|\bmodule\.exports|\bexport\s+(?:default|const|function)/g) * 2],
    ['python', score(/^\s*def\s+\w+\(.*\):\s*$|^\s*(?:from\s+\S+\s+)?import\s+\w+|^\s*class\s+\w+(?:\(.*\))?:\s*$|\bself\.\w+|^\s*elif\b|\bNone\b|\bTrue\b|\bFalse\b/gm) * 3],
    ['java', score(/\bpublic\s+(?:static\s+)?(?:class|void|final)\b|\bSystem\.out\.|\bimport\s+java\.|@Override|\bprivate\s+\w+\s+\w+;/g) * 3],
    ['csharp', score(/\busing\s+System\b|\bnamespace\s+\w+|\bpublic\s+(?:async\s+)?(?:Task|void|string|int)\b|\bConsole\.Write|\{\s*get;\s*set;\s*\}/g) * 3],
    ['go', score(/^\s*package\s+\w+|\bfunc\s+(?:\(\w+\s+\*?\w+\)\s*)?\w+\(|:=|\bfmt\.\w+|\bgo\s+func\b/gm) * 3],
    ['rust', score(/\bfn\s+\w+\s*[<(]|\blet\s+mut\b|\bimpl\b|\buse\s+\w+::|\bprintln!|\b&mut\b|->\s*Result</g) * 3],
    ['php', score(/\$\w+\s*=|\bfunction\s+\w+\s*\(\$|\becho\b|->\w+\(/g) * 2],
    ['ruby', score(/^\s*def\s+\w+[?!]?(?:\(|\s*$)|^\s*end\s*$|\bputs\b|\battr_accessor\b|^\s*require\s+['"]/gm) * 2],
    ['cpp', score(/#include\s*<\w+>|\bstd::|\bcout\s*<<|\btemplate\s*<|\bnamespace\s+\w+\s*\{/g) * 3],
    ['c', score(/#include\s*<\w+\.h>|\bprintf\(|\bmalloc\(|\bint\s+main\s*\(/g) * 3],
    // statements, in any case; single keywords only in capitals (prose has "update", "where", "join")
    ['sql', score(/\bSELECT\b[^;]{1,300}?\bFROM\b|\bINSERT\s+INTO\b|\bUPDATE\s+\w+\s+SET\b|\bDELETE\s+FROM\b|\bCREATE\s+(?:TABLE|INDEX|VIEW)\b|\bALTER\s+TABLE\b/gi) * 3 + score(/\b(?:JOIN|WHERE|GROUP BY|ORDER BY)\b/g)],
    ['bash', score(/^\s*(?:if\s+\[|fi\b|then\b|done\b|echo\s|export\s+\w+=|\$\{\w+\}|\bsudo\b)/gm) * 2],
    ['css', score(/^[.#]?[\w-]+(?:\s*[,>+~]\s*[.#]?[\w-]+)*\s*\{[^}]*:[^}]*\}|@media\b|@import\b/gm) * 3],
    ['yaml', score(/^\s*[\w.-]+:\s+\S|^\s*-\s+\w+:\s|^---\s*$/gm)],
    ['kotlin', score(/\bfun\s+\w+\(|\bval\s+\w+\s*[:=]|\bdata\s+class\b/g) * 3],
    ['swift', score(/\bfunc\s+\w+\(|\bguard\s+let\b|\bvar\s+\w+\s*:\s*\w+\??\s*=|\bimport\s+(?:UIKit|Foundation|SwiftUI)/g) * 3],
  ];
  // JSX on top of JavaScript or TypeScript
  const jsx = /return\s*\(\s*<[A-Za-z]|<\/[A-Za-z][\w.]*>|<[A-Z]\w*[\s/>]/.test(s);
  cands.sort((a, b) => b[1] - a[1]);
  const [best, n] = cands[0];
  if (n < 2) return langById('text');
  if (best === 'typescript') return langById(jsx ? 'tsx' : 'typescript');
  if (best === 'javascript') return langById(jsx ? 'jsx' : 'javascript');
  return langById(best);
};

/* ---------------- functions and imports ---------------- */

export interface CodeSymbol {
  name: string;
  kind: 'function' | 'class' | 'method';
  /** 1-based first line. */
  line: number;
  /** Source text of the whole definition. */
  text: string;
}

export interface CodeOutline {
  symbols: CodeSymbol[];
  imports: string[];
  /** 'syntax' when a real parser was used, 'patterns' for the line-pattern fallback. */
  method: 'syntax' | 'patterns';
  /** Why the parser could not be used, when it failed. */
  parseError?: string;
}

type Node = { type?: string; [k: string]: unknown };

const rangeOf = (n: Node): [number, number] | null => {
  if (typeof n.start === 'number' && typeof n.end === 'number') return [n.start, n.end];
  if (Array.isArray(n.range)) return [n.range[0] as number, n.range[1] as number];
  return null;
};
const nameOf = (n: unknown): string | null => {
  const x = n as Node | null;
  if (!x) return null;
  if (x.type === 'Identifier' || x.type === 'PrivateName' || x.type === 'PrivateIdentifier') return String((x as { name: unknown }).name ?? ((x as { id?: Node }).id as Node | undefined)?.name ?? '');
  if (x.type === 'StringLiteral' || x.type === 'Literal') return String((x as { value: unknown }).value);
  return null;
};

/** Walks a Babel or TypeScript-ESTree tree for named functions, classes and methods, and imports. */
const outlineFromAst = (ast: Node, code: string): Omit<CodeOutline, 'method'> => {
  const symbols: CodeSymbol[] = [];
  const imports: string[] = [];
  const lineAt = (off: number) => code.slice(0, off).split('\n').length;
  const add = (name: string | null, kind: CodeSymbol['kind'], node: Node, owner?: string) => {
    const r = rangeOf(node);
    if (!name || !r) return;
    symbols.push({ name: owner ? `${owner}.${name}` : name, kind, line: lineAt(r[0]), text: code.slice(r[0], r[1]) });
  };
  const visit = (n: unknown, owner?: string, depth = 0): void => {
    if (!n || typeof n !== 'object' || depth > 200) return;
    if (Array.isArray(n)) {
      for (const x of n) visit(x, owner, depth + 1);
      return;
    }
    const node = n as Node;
    switch (node.type) {
      case 'ImportDeclaration': {
        const src = String((node.source as Node | undefined)?.value ?? '');
        const specs = ((node.specifiers as Node[] | undefined) ?? []).map((s) => nameOf(s.local) ?? '').filter(Boolean);
        imports.push(specs.length ? `${src}: ${specs.sort().join(', ')}` : src);
        return;
      }
      case 'FunctionDeclaration':
      case 'TSDeclareFunction':
        add(nameOf(node.id), 'function', node, owner);
        return;
      case 'ClassDeclaration':
      case 'ClassExpression': {
        const name = nameOf(node.id);
        add(name, 'class', node, owner);
        visit(node.body, name ?? owner, depth + 1);
        return;
      }
      case 'ClassMethod':
      case 'ClassPrivateMethod':
      case 'MethodDefinition':
      case 'TSAbstractMethodDefinition':
        add(nameOf(node.key), 'method', node, owner);
        return;
      case 'ClassProperty':
      case 'PropertyDefinition': {
        const v = node.value as Node | undefined;
        if (v && (v.type === 'ArrowFunctionExpression' || v.type === 'FunctionExpression')) add(nameOf(node.key), 'method', node, owner);
        return;
      }
      case 'VariableDeclarator': {
        const init = node.init as Node | undefined;
        if (init && (init.type === 'ArrowFunctionExpression' || init.type === 'FunctionExpression')) add(nameOf(node.id), 'function', node, owner);
        else if (init && init.type === 'CallExpression' && nameOf((init.callee as Node)) === 'require') {
          const arg = ((init.arguments as Node[]) ?? [])[0];
          if (arg) imports.push(String(arg.value ?? ''));
        } else visit(init, owner, depth + 1);
        return;
      }
      case 'ExportNamedDeclaration':
      case 'ExportDefaultDeclaration':
        visit(node.declaration, owner, depth + 1);
        if (node.source) imports.push(`${String((node.source as Node).value)} (re-export)`);
        return;
    }
    for (const k of Object.keys(node)) {
      if (k === 'loc' || k === 'range' || k === 'start' || k === 'end' || k === 'comments' || k === 'tokens' || k === 'leadingComments' || k === 'trailingComments' || k === 'extra') continue;
      const v = node[k];
      if (v && typeof v === 'object') visit(v, owner, depth + 1);
    }
  };
  visit((ast.program as Node | undefined) ?? ast);
  return { symbols, imports };
};

type ParserModule = { parsers: Record<string, { parse: (text: string, options: unknown) => unknown }> };

const parseJs = async (code: string, lang: string): Promise<Node> => {
  const ts = lang === 'typescript' || lang === 'tsx';
  const mod = (ts ? await import('prettier/plugins/typescript') : await import('prettier/plugins/babel')) as unknown as ParserModule;
  const parser = ts ? mod.parsers.typescript : mod.parsers.babel;
  return parser.parse(code, { filepath: ts ? (lang === 'tsx' ? 'x.tsx' : 'x.ts') : 'x.jsx' }) as Node;
};

const PATTERNS: Record<string, { fn: RegExp; cls?: RegExp; imp?: RegExp }> = {
  python: { fn: /^([ \t]*)(?:async\s+)?def\s+(\w+)\s*\(/gm, cls: /^([ \t]*)class\s+(\w+)/gm, imp: /^\s*(?:from\s+(\S+)\s+import\s+(.+)|import\s+(.+))$/gm },
  ruby: { fn: /^([ \t]*)def\s+(?:self\.)?([\w?!]+)/gm, cls: /^([ \t]*)(?:class|module)\s+([\w:]+)/gm, imp: /^\s*(?:require|require_relative)\s+['"]([^'"]+)['"]/gm },
  go: { fn: /^()func\s+(?:\([^)]*\)\s*)?(\w+)\s*[[(]/gm, cls: /^()type\s+(\w+)\s+(?:struct|interface)\b/gm, imp: /^\s*(?:import\s+)?(?:\w+\s+)?"([^"]+)"\s*$/gm },
  rust: { fn: /^([ \t]*)(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:const\s+)?(?:unsafe\s+)?fn\s+(\w+)/gm, cls: /^([ \t]*)(?:pub\s+)?(?:struct|enum|trait|impl)\s+(?:<[^>]*>\s*)?(\w+)/gm, imp: /^\s*use\s+([^;]+);/gm },
  php: { fn: /^([ \t]*)(?:(?:public|private|protected|static|final|abstract)\s+)*function\s+(\w+)/gm, cls: /^([ \t]*)(?:abstract\s+|final\s+)?(?:class|interface|trait)\s+(\w+)/gm, imp: /^\s*(?:use|require(?:_once)?|include(?:_once)?)\s+['"]?([^'";]+)/gm },
  java: { fn: /^([ \t]*)(?:(?:public|private|protected|static|final|abstract|synchronized|native|default)\s+)*(?:<[^>]+>\s+)?[\w<>[\],.?\s]+\s+(\w+)\s*\([^;]*$/gm, cls: /^([ \t]*)(?:(?:public|private|protected|abstract|final|static)\s+)*(?:class|interface|enum|record)\s+(\w+)/gm, imp: /^\s*import\s+(?:static\s+)?([\w.*]+);/gm },
  kotlin: { fn: /^([ \t]*)(?:(?:public|private|internal|protected|override|suspend|inline|open)\s+)*fun\s+(?:<[^>]+>\s*)?(?:\w+\.)?(\w+)/gm, cls: /^([ \t]*)(?:(?:data|sealed|open|abstract|enum)\s+)*(?:class|interface|object)\s+(\w+)/gm, imp: /^\s*import\s+([\w.*]+)/gm },
  swift: { fn: /^([ \t]*)(?:(?:public|private|internal|fileprivate|open|static|override|mutating)\s+)*func\s+(\w+)/gm, cls: /^([ \t]*)(?:(?:public|private|final|open)\s+)*(?:class|struct|enum|protocol|extension)\s+(\w+)/gm, imp: /^\s*import\s+(\w+)/gm },
  csharp: { fn: /^([ \t]*)(?:(?:public|private|protected|internal|static|virtual|override|abstract|async|sealed|extern)\s+)+[\w<>[\],.?\s]+\s+(\w+)\s*\([^;]*$/gm, cls: /^([ \t]*)(?:(?:public|private|protected|internal|abstract|sealed|static|partial)\s+)*(?:class|interface|struct|enum|record)\s+(\w+)/gm, imp: /^\s*using\s+([\w.]+);/gm },
  c: { fn: /^()(?:static\s+|inline\s+|extern\s+)*[\w*\s]+?\b(\w+)\s*\([^;]*\)\s*\{?\s*$/gm, imp: /^\s*#include\s*[<"]([^>"]+)[>"]/gm },
  cpp: { fn: /^([ \t]*)(?:template\s*<[^>]*>\s*)?(?:static\s+|inline\s+|virtual\s+|constexpr\s+)*[\w:*&<>\s]+?\b([\w:~]+)\s*\([^;]*\)\s*(?:const\s*)?(?:override\s*)?\{?\s*$/gm, cls: /^([ \t]*)(?:class|struct)\s+(\w+)/gm, imp: /^\s*#include\s*[<"]([^>"]+)[>"]/gm },
  bash: { fn: /^()(?:function\s+)?(\w+)\s*\(\)\s*\{?/gm, imp: /^\s*(?:source|\.)\s+(\S+)/gm },
  lua: { fn: /^([ \t]*)(?:local\s+)?function\s+([\w.:]+)/gm, imp: /require\s*\(?\s*['"]([^'"]+)['"]/gm },
  dart: { fn: /^([ \t]*)(?:static\s+|Future<[^>]*>\s+|void\s+|[\w<>?]+\s+)(\w+)\s*\([^;]*\)\s*(?:async\s*)?\{\s*$/gm, cls: /^([ \t]*)(?:abstract\s+)?class\s+(\w+)/gm, imp: /^\s*import\s+'([^']+)'/gm },
  scala: { fn: /^([ \t]*)(?:(?:override|private|protected|final)\s+)*def\s+(\w+)/gm, cls: /^([ \t]*)(?:case\s+)?(?:class|object|trait)\s+(\w+)/gm, imp: /^\s*import\s+([\w.{}, ]+)/gm },
  r: { fn: /^()([\w.]+)\s*(?:<-|=)\s*function\s*\(/gm, imp: /\b(?:library|require)\(([\w.]+)\)/gm },
  perl: { fn: /^()sub\s+(\w+)/gm, imp: /^\s*use\s+([\w:]+)/gm },
};

const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'else', 'do', 'new', 'sizeof', 'elif', 'when']);

/** Definitions found by line patterns: each runs until the next definition at the same or lower indent. */
const outlineFromPatterns = (code: string, lang: string): Omit<CodeOutline, 'method'> => {
  const p = PATTERNS[lang];
  if (!p) return { symbols: [], imports: [] };
  const lines = code.split('\n');
  const starts: { line: number; indent: number; name: string; kind: CodeSymbol['kind'] }[] = [];
  const collect = (re: RegExp, kind: CodeSymbol['kind']) => {
    re.lastIndex = 0;
    for (const m of code.matchAll(re)) {
      const name = m[2];
      if (!name || KEYWORDS.has(name)) continue;
      const line = code.slice(0, m.index).split('\n').length;
      starts.push({ line, indent: (m[1] ?? '').replace(/\t/g, '    ').length, name, kind });
    }
  };
  collect(p.fn, 'function');
  if (p.cls) collect(p.cls, 'class');
  starts.sort((a, b) => a.line - b.line);
  const symbols: CodeSymbol[] = starts.map((s, i) => {
    let end = lines.length;
    for (let j = i + 1; j < starts.length; j++)
      if (starts[j].indent <= s.indent) {
        end = starts[j].line - 1;
        break;
      }
    // a nested function inside a class reads as a method
    const owner = starts.slice(0, i).reverse().find((o) => o.kind === 'class' && o.indent < s.indent);
    return { name: owner && s.kind === 'function' ? `${owner.name}.${s.name}` : s.name, kind: owner && s.kind === 'function' ? 'method' : s.kind, line: s.line, text: lines.slice(s.line - 1, end).join('\n') };
  });
  const imports: string[] = [];
  if (p.imp) {
    p.imp.lastIndex = 0;
    for (const m of code.matchAll(p.imp)) imports.push(m.slice(1).filter(Boolean).join(': ').trim());
  }
  return { symbols, imports };
};

/** Functions, classes, methods and imports of a piece of code. */
export const outline = async (code: string, lang: string): Promise<CodeOutline> => {
  if (['javascript', 'jsx', 'typescript', 'tsx'].includes(lang)) {
    try {
      return { ...outlineFromAst(await parseJs(code, lang), code), method: 'syntax' };
    } catch (e) {
      // fall back to patterns written for the C family
      const js = /^[ \t]*(?:export\s+)?(?:async\s+)?function\s*\*?\s*(\w+)|^[ \t]*(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>/gm;
      const symbols: CodeSymbol[] = [];
      for (const m of code.matchAll(js)) symbols.push({ name: m[1] ?? m[2], kind: 'function', line: code.slice(0, m.index).split('\n').length, text: '' });
      const imports = [...code.matchAll(/^\s*import\s+(?:.+?\s+from\s+)?['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)/gm)].map((m) => m[1] ?? m[2]);
      return { symbols, imports, method: 'patterns', parseError: (e as Error).message.split('\n')[0] };
    }
  }
  return { ...outlineFromPatterns(code, lang), method: 'patterns' };
};

export interface SymbolChange {
  name: string;
  kind: CodeSymbol['kind'];
  change: 'added' | 'removed' | 'modified' | 'comments only';
  lineA?: number;
  lineB?: number;
}

export interface CodeChanges {
  symbols: SymbolChange[];
  importsAdded: string[];
  importsRemoved: string[];
  /** Every difference disappears when comments are ignored. */
  commentOnly: boolean;
  method: 'syntax' | 'patterns';
  parseErrors: string[];
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Which functions, classes and imports changed between two versions of a file. */
export const codeChanges = async (a: string, b: string, lang: string): Promise<CodeChanges> => {
  const [oa, ob] = await Promise.all([outline(a, lang), outline(b, lang)]);
  const style = commentStyle(lang);
  const byName = (o: CodeOutline) => {
    const m = new Map<string, CodeSymbol>();
    for (const s of o.symbols) if (!m.has(s.name)) m.set(s.name, s);
    return m;
  };
  const ma = byName(oa);
  const mb = byName(ob);
  const symbols: SymbolChange[] = [];
  for (const [name, s] of ma) {
    const t = mb.get(name);
    if (!t) symbols.push({ name, kind: s.kind, change: 'removed', lineA: s.line });
    else if (s.text !== t.text) {
      const same = squash(stripComments(s.text, style)) === squash(stripComments(t.text, style));
      // a class whose only change is inside one of its methods is still reported, as modified
      symbols.push({ name, kind: s.kind, change: same ? 'comments only' : 'modified', lineA: s.line, lineB: t.line });
    }
  }
  for (const [name, t] of mb) if (!ma.has(name)) symbols.push({ name, kind: t.kind, change: 'added', lineB: t.line });
  symbols.sort((x, y) => (x.lineB ?? x.lineA ?? 0) - (y.lineB ?? y.lineA ?? 0));
  const ia = new Set(oa.imports);
  const ib = new Set(ob.imports);
  const differs = a !== b;
  const commentOnly = differs && compareText(a, b, { rules: { ...defaultRules(), comments: true, blankLines: true, trailing: true }, lang, moveMin: 0 }).stats.identical;
  return {
    symbols,
    importsAdded: [...ib].filter((x) => !ia.has(x)),
    importsRemoved: [...ia].filter((x) => !ib.has(x)),
    commentOnly,
    method: oa.method === 'syntax' && ob.method === 'syntax' ? 'syntax' : 'patterns',
    parseErrors: [oa.parseError, ob.parseError].filter((x): x is string => !!x),
  };
};

/** Code tokens (identifiers, numbers, strings, operators) for token-level comparison. */
export const codeTokens = (code: string): string[] => code.match(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|[\p{L}_$][\p{L}\p{N}_$]*|\d[\d_.]*(?:[eE][+-]?\d+)?[a-zA-Z]*|\s+|[^\s]/gu) ?? [];
