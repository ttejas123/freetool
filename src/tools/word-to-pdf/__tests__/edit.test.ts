/* Editing in the page: model → HTML → model keeps what was not changed, and applies what was. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDocx } from '../engine/docx';
import { headerText, htmlToBlocks, pictures, removePicture, resizePicture, sectionToHtml, setHeaderText } from '../engine/edit';
import { paraText, paragraphs, type Block, type Doc, type Para, type Table } from '../engine/model';
import { richDocx } from './fixtures';

const url = () => 'blob:test';
const paras = (blocks: Block[]) => [...paragraphs(blocks)];
/** Paragraphs that show: cells merged into the one above have none. */
const shown = (blocks: Block[]): Para[] =>
  blocks.flatMap((b) => (b.t === 'p' ? [b] : b.t === 'table' ? b.rows.flatMap((r) => r.cells.flatMap((c) => (c.vmerge === 'continue' ? [] : shown(c.blocks)))) : shown(b.blocks)));
/** Runs with neighbours of the same look joined, for comparing. */
const norm = (p: Para) => {
  const out: unknown[] = [];
  for (const r of p.runs) {
    const prev = out.at(-1) as { t: string; text: string; p: unknown; link?: unknown } | undefined;
    if (r.t === 'text' && prev?.t === 'text' && JSON.stringify(prev.p) === JSON.stringify(r.p) && JSON.stringify(prev.link) === JSON.stringify(r.link)) prev.text += r.text;
    else out.push(JSON.parse(JSON.stringify(r)));
  }
  return { pp: JSON.parse(JSON.stringify(p.pp)), runs: out };
};

const roundTrip = (doc: Doc, si: number, change: (html: string) => string = (h) => h) => {
  const s = sectionToHtml(doc, si, url);
  return htmlToBlocks(change(s.html), doc, s).blocks;
};

test('an unchanged section comes back the same: paragraphs, runs, lists, fields, notes, links, pictures, tables', async () => {
  const doc = parseDocx(await richDocx());
  for (let si = 0; si < doc.sections.length; si++) {
    const before = shown(doc.sections[si].blocks);
    const after = shown(roundTrip(doc, si));
    assert.equal(after.length, before.length, `section ${si + 1}: paragraph count`);
    before.forEach((p, i) => {
      const a = norm(after[i]);
      const b = norm({ ...p, pp: { ...p.pp, breakBefore: p.pp.breakBefore || undefined } as Para['pp'] });
      if (!b.pp.breakBefore) delete (b.pp as { breakBefore?: boolean }).breakBefore;
      if (!a.pp.breakBefore) delete (a.pp as { breakBefore?: boolean }).breakBefore;
      assert.deepEqual(a, b, `section ${si + 1}, paragraph ${i + 1}: “${paraText(p).slice(0, 30)}”`);
    });
  }
  const t0 = doc.sections[0].blocks.find((b): b is Table => b.t === 'table')!;
  const t1 = roundTrip(doc, 0).find((b): b is Table => b.t === 'table')!;
  assert.deepEqual(t1.cols, t0.cols);
  assert.equal(t1.rows.length, t0.rows.length);
  assert.deepEqual(
    t1.rows.map((r) => r.cells.map((c) => [c.span, c.vmerge ?? '', c.shade ?? ''])),
    t0.rows.map((r) => r.cells.map((c) => [c.span, c.vmerge ?? '', c.shade ?? ''])),
  );
  assert.deepEqual(t1.rows.map((r) => !!r.header), t0.rows.map((r) => !!r.header));
});

test('edits apply: typed text, bold, a paragraph made a heading, new paragraphs, a page break, a new table', async () => {
  const doc = parseDocx(await richDocx());
  const blocks = roundTrip(doc, 0, (html) => {
    let h = html.replace('First step', 'First step, edited');
    // bold on part of a run, as the browser writes it
    h = h.replace('Embedded font line', 'Embedded <b>font</b> line');
    // the paragraph after the heading becomes a heading 2 (the browser keeps its attributes)
    h = h.replace(/<p (data-k="[^"]+" style="[^"]*")>(<span[^>]*>Plain, <\/span>)/, '<h2 $1>$2');
    h = h.replace(/(<\/span>)<\/p>(<p[^>]*><span[^>]*>Embedded)/, '$1</h2>$2');
    // a new paragraph typed at the end, a page break and a table inserted
    return `${h}<div data-break="" contenteditable="false"></div><p>Typed  at the   end</p><table><tbody><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></tbody></table>`;
  });
  const ps = paras(blocks);
  assert.ok(ps.some((p) => paraText(p).includes('First step, edited')));
  const emb = ps.find((p) => paraText(p).startsWith('Embedded'))!;
  const bold = emb.runs.find((r) => r.t === 'text' && r.text === 'font');
  assert.ok(bold && bold.t === 'text' && bold.p.bold, 'bold applied');
  const plain = emb.runs.find((r) => r.t === 'text' && r.text.startsWith('Embedded'));
  assert.ok(plain && plain.t === 'text' && plain.p.font === 'Fixture Serif', 'the rest keeps its font');
  const h2 = ps.find((p) => paraText(p).startsWith('Plain,'))!;
  assert.equal(h2.pp.level, 1, 'made a heading');
  const typed = ps.find((p) => paraText(p).includes('Typed'))!;
  assert.equal(paraText(typed), 'Typed  at the   end', 'spaces kept as typed');
  assert.ok(typed.pp.breakBefore, 'page break before it');
  const t = blocks.at(-1) as Table;
  assert.equal(t.t, 'table');
  assert.equal(t.rows.length, 2);
  assert.equal(paraText(paras(t.rows[1].cells[1].blocks)[0]), 'D');
});

test('header and footer text, with page fields', async () => {
  const doc = parseDocx(await richDocx());
  assert.equal(headerText(doc, 'headers'), 'Quarterly Review');
  assert.match(headerText(doc, 'footers'), /\{page\}.*\{pages\}/);
  const next = setHeaderText(doc, 'footers', 'Confidential · {page}/{pages}', 'right');
  for (const s of next.sections) {
    const p = paras(s.footers.default!)[0];
    assert.equal(p.pp.align, 'right');
    assert.ok(p.runs.some((r) => r.t === 'field' && r.code === 'PAGE'));
    assert.ok(p.runs.some((r) => r.t === 'field' && r.code === 'NUMPAGES'));
  }
  assert.equal(headerText(next, 'footers'), 'Confidential · {page}/{pages}');
  const none = setHeaderText(doc, 'headers', '');
  assert.ok(none.sections.every((s) => !s.headers.default));
  assert.equal(headerText(doc, 'headers'), 'Quarterly Review', 'the original is not changed');
});

test('pictures: list, resize keeping the shape, remove', async () => {
  const doc = parseDocx(await richDocx());
  const [pic] = pictures(doc);
  assert.ok(pic && Math.round(pic.w) === 180 && Math.round(pic.h) === 90);
  const bigger = resizePicture(doc, pic.id, 360);
  assert.equal(Math.round(pictures(bigger)[0].h), 180);
  const gone = removePicture(doc, pic.id);
  assert.equal(pictures(gone).length, 0);
  assert.ok(!gone.images[pic.id]);
  assert.equal(pictures(doc).length, 1, 'the original is not changed');
});

test('the editor shows the formatting: every style attribute reads back whole in a browser parser', async () => {
  const { parseFragment } = await import('parse5');
  const doc = parseDocx(await richDocx());
  const { html } = sectionToHtml(doc, 0, url);
  const styles: string[] = [];
  const walk = (n: { attrs?: { name: string; value: string }[]; childNodes?: unknown[] }) => {
    for (const a of n.attrs ?? []) if (a.name === 'style') styles.push(a.value);
    for (const c of n.childNodes ?? []) walk(c as typeof n);
  };
  walk(parseFragment(html) as unknown as Parameters<typeof walk>[0]);
  const fonts = styles.filter((s) => s.includes('font-family'));
  assert.ok(fonts.length > 5, 'runs carry a font');
  for (const s of fonts) assert.match(s, /font-size: [\d.]+pt/, `style cut short: ${s}`);
  assert.ok(styles.some((s) => /color: #2e74b5/i.test(s)), 'heading colour shown');
});
