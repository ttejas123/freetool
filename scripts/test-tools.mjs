/*
 * Runs a tool's automated tests (src/tools/<tool>/__tests__) with Node's built-in test runner.
 * The TypeScript sources are transpiled with the project's own TypeScript into a temp folder first
 * (keeping their paths relative to src/, so imports between folders keep working), so no test
 * framework needs to be installed.
 *
 *   node scripts/test-tools.mjs svg-tracer
 *   node scripts/test-tools.mjs remove-background
 *   KEEP=1 …   keeps the transpiled files for debugging
 *   ONLY=name …  runs only test files whose name contains `name`
 */
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

/** Folders (relative to src/) each tool's tests need. Browser-only files are skipped below. */
const SUITES = {
  search: ['utils', 'utils/__tests__', 'data', 'tools'],
  'svg-tracer': ['tools/svg-tracer/core', 'tools/svg-tracer/worker', 'tools/svg-tracer/__tests__', 'lib/image'],
  'remove-background': ['tools/remove-background/core', 'tools/remove-background/ai', 'tools/remove-background/__tests__', 'lib/image'],
  'image-filter': ['tools/image-filter/engine', 'tools/image-filter/engine/filters', 'tools/image-filter/__tests__'],
  'image-to-gif': ['tools/image-to-gif/core', 'tools/image-to-gif/__tests__'],
  'color-palette': ['tools/color-palette/engine', 'tools/color-palette/__tests__', 'tools/image-filter/engine', 'lib/handoff'],
  'merge-pdf': ['tools/merge-pdf/engine', 'tools/merge-pdf/__tests__', 'lib/pdf'],
  'word-to-pdf': ['tools/word-to-pdf/engine', 'tools/word-to-pdf/__tests__', 'tools/merge-pdf/engine', 'lib/pdf', 'lib/handoff'],
  'json-studio': ['lib/devdata', 'lib/devdata/json', 'lib/devdata/query', 'lib/devdata/compare', 'lib/devdata/transform', 'lib/devdata/schema', 'lib/devdata/codegen', 'lib/devdata/codegen/targets', 'lib/devdata/convert', 'lib/devdata/xml', 'lib/devdata/yaml', 'lib/devdata/codefmt', 'lib/devdata/text', 'lib/devdata/__tests__', 'lib/data', 'lib/data/readers', 'lib/data/writers', 'tools/base64-encoder', 'tools/compression-tool', 'tools/random-data'],
  'diff-checker': ['lib/compare', 'lib/compare/__tests__', 'lib/data', 'lib/data/readers', 'lib/data/writers', 'lib/devdata', 'lib/devdata/json', 'lib/devdata/compare', 'lib/devdata/xml', 'lib/devdata/yaml', 'lib/devdata/codefmt', 'tools/word-to-pdf/engine', 'tools/merge-pdf/engine', 'lib/pdf'],
  'compression-tool': ['lib/pack', 'lib/pack/vendor', 'lib/pack/__tests__', 'lib/data', 'lib/data/readers', 'lib/data/writers', 'lib/compare', 'lib/devdata', 'lib/devdata/json', 'lib/devdata/compare', 'lib/devdata/xml', 'lib/devdata/yaml', 'lib/devdata/codefmt', 'tools/word-to-pdf/engine', 'tools/merge-pdf/engine', 'lib/pdf', 'tools/compression-tool'],
  'data-converter': ['lib/data', 'lib/data/readers', 'lib/data/writers', 'lib/data/__tests__', 'tools/data-converter/worker', 'tools/data-converter/__tests__', 'lib/handoff'],
};
/** Files that need a browser (DOM, workers, ONNX Runtime) and are not loaded by the tests. */
const SKIP = (f) => f.endsWith('.worker.ts') || f === 'client.ts' || f === 'session.ts' || f === 'fetchModel.ts';

const suite = process.argv[2];
if (!SUITES[suite]) {
  console.error(`Usage: node scripts/test-tools.mjs <${Object.keys(SUITES).join('|')}>`);
  process.exit(2);
}

// inside the project (node_modules/.cache), so package imports such as pdf-lib resolve as usual
const cache = join(src, '..', 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const out = mkdtempSync(join(existsSync(cache) ? cache : tmpdir(), `${suite}-tests-`));
const tests = [];
for (const dir of SUITES[suite]) {
  const from = join(src, dir);
  if (!existsSync(from)) continue;
  for (const f of readdirSync(from)) {
    if (!f.endsWith('.ts') || SKIP(f)) continue;
    let js = ts.transpileModule(readFileSync(join(from, f), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
    // "@/x" → relative path, and relative imports need explicit extensions in Node
    js = js.replace(/((?:from\s+|import\(\s*)['"])@\/([^'"]+)(['"])/g, (_, a, p, b) => `${a}${relative(join(src, dir), join(src, p)).replace(/\\/g, '/').replace(/^(?!\.)/, './')}${b}`);
    // a folder import ("./codegen") means its index file
    const ext = (p) => (!existsSync(join(from, `${p}.ts`)) && existsSync(join(from, p, 'index.ts')) ? `${p}/index.mjs` : `${p}.mjs`);
    js = js.replace(/(from\s+['"])(\.{1,2}\/[^'"]+)(['"])/g, (_, a, p, b) => `${a}${ext(p)}${b}`);
    // dynamic imports of project files (loaded only when needed) get the same extension
    js = js.replace(/(import\(\s*['"])(\.{1,2}\/[^'"]+?)(['"]\s*\))/g, (_, a, p, b) => `${a}${ext(p)}${b}`);
    mkdirSync(join(out, dir), { recursive: true });
    const target = join(out, dir, f.replace(/\.ts$/, '.mjs'));
    writeFileSync(target, js);
    if (dir.endsWith('__tests__') && f.endsWith('.test.ts') && (!process.env.ONLY || f.includes(process.env.ONLY))) tests.push(target);
  }
}

const res = spawnSync(process.execPath, ['--test', ...tests], { stdio: 'inherit' });
if (process.env.KEEP) console.log(`Transpiled files kept in ${out}`);
else rmSync(out, { recursive: true, force: true });
if (res.status !== 0) console.error(`\nFailing tests (sources in src/tools/${suite}/__tests__)`);
process.exit(res.status ?? 1);
