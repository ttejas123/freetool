/* The fontkit fix: font subsets stay readable when glyph records have odd lengths (Carlito). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fontkit } from '../../../lib/pdf/fontkit';
import { font } from './fixtures';

type Glyph = { id: number; path: { commands: unknown[] } };
type Sub = { includeGlyph(g: Glyph): number; encodeStream(): { on(e: string, f: (c?: Uint8Array) => void): void } };
type Font = { layout(s: string): { glyphs: Glyph[] }; createSubset(): Sub; getGlyph(id: number): Glyph; numGlyphs: number };

const subsetOf = async (file: string, text: string) => {
  const f = fontkit.create(font(file)) as unknown as Font;
  const sub = f.createSubset();
  const glyphs = f.layout(text).glyphs;
  for (const g of glyphs) sub.includeGlyph(g);
  const chunks: Uint8Array[] = [];
  const st = sub.encodeStream();
  await new Promise<void>((res) => {
    st.on('data', (c) => chunks.push(c!));
    st.on('end', () => res());
  });
  return { original: f, glyphs, bytes: new Uint8Array(Buffer.concat(chunks)) };
};

for (const file of ['Carlito-Regular.ttf', 'Carlito-Bold.ttf', 'LiberationSans-Regular.ttf', 'Caladea-Regular.ttf']) {
  test(`subset of ${file} keeps every glyph outline`, async () => {
    const text = 'Quarterly Review 2026 abcdefghijklmnopqrstuvwxyz ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const { original, glyphs, bytes } = await subsetOf(file, text);
    const sub = fontkit.create(bytes) as unknown as Font;
    const ids = [...new Set(glyphs.map((g) => g.id))];
    // subset ids are 0 (.notdef) then the glyphs in the order they were added
    ids.forEach((id, i) => {
      const want = original.getGlyph(id).path.commands.length;
      const got = sub.getGlyph(i + 1).path.commands.length;
      assert.equal(got, want, `glyph ${i + 1} (from ${id}) has its outline`);
    });
  });
}
