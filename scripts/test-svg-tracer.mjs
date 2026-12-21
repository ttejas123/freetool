/*
 * Runs the SVG tracer's automated tests (src/tools/svg-tracer/__tests__) with Node's built-in test
 * runner. The TypeScript sources are transpiled with the project's own TypeScript into a temp folder
 * first, so no test framework needs to be installed.
 *
 *   npm run test:svg-tracer
 */
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'tools', 'svg-tracer');
const out = mkdtempSync(join(tmpdir(), 'svg-tracer-tests-'));

const DIRS = ['core', 'worker', '__tests__'];
const tests = [];
for (const dir of DIRS) {
  for (const f of readdirSync(join(root, dir))) {
    if (!f.endsWith('.ts') || f.endsWith('.worker.ts') || f === 'client.ts') continue;
    const src = readFileSync(join(root, dir, f), 'utf8');
    let js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
    // relative imports need explicit extensions in Node
    js = js.replace(/(from\s+['"])(\.{1,2}\/[^'"]+)(['"])/g, (_, a, p, b) => `${a}${p}.mjs${b}`);
    mkdirSync(join(out, dir), { recursive: true });
    const target = join(out, dir, f.replace(/\.ts$/, '.mjs'));
    writeFileSync(target, js);
    if (dir === '__tests__' && f.endsWith('.test.ts')) tests.push(target);
  }
}

const res = spawnSync(process.execPath, ['--test', ...tests], { stdio: 'inherit' });
// KEEP=1 keeps the transpiled files for debugging
if (process.env.KEEP) console.log(`Transpiled files kept in ${out}`);
else rmSync(out, { recursive: true, force: true });
if (res.status !== 0) console.error(`\nFailing tests (sources in ${relative(process.cwd(), root)}/__tests__)`);
process.exit(res.status ?? 1);
