/*
 * @pdf-lib/fontkit (MIT) with two fixes, shared by the PDF tools:
 *
 * 1. Its complex-script shapers (Devanagari, Bengali, Khmer…) use generator code compiled for
 *    regenerator-runtime (MIT) without loading it; it is loaded here.
 * 2. Its TrueType subsetter writes short `loca` offsets (stored halved) whenever the subset is
 *    small, but copies glyph records as they are. Fonts whose glyph records have odd lengths
 *    (Carlito, for one) then point every later glyph at the wrong bytes, and viewers such as
 *    Apple Preview draw blank letters. Each copied glyph is padded to an even length, as the
 *    TrueType format expects, so every offset stays exact.
 */
import 'regenerator-runtime/runtime.js';
import base from '@pdf-lib/fontkit';

type FontkitFont = ReturnType<typeof base.create>;
interface Bytes extends Uint8Array {
  copy?: (target: Uint8Array) => number;
}
interface SubsetProto {
  _addGlyph: (this: SubsetThis, gid: number) => number;
  __ftEvenGlyphs?: boolean;
}
interface SubsetThis {
  glyf: Bytes[];
  offset: number;
  glyphEncoder?: unknown;
}

const padEven = (proto: SubsetProto) => {
  if (proto.__ftEvenGlyphs) return;
  const add = proto._addGlyph;
  proto._addGlyph = function (this: SubsetThis, gid: number) {
    const r = add.call(this, gid);
    const i = this.glyf.length - 1;
    const g = this.glyf[i];
    if (g && g.length % 2) {
      // the same buffer type fontkit uses, one zero byte longer
      const Ctor = g.constructor as { alloc?: (n: number) => Bytes } & (new (n: number) => Bytes);
      const out = Ctor.alloc ? Ctor.alloc(g.length + 1) : new Ctor(g.length + 1);
      out.set(g);
      this.glyf[i] = out;
      this.offset += 1;
    }
    return r;
  };
  proto.__ftEvenGlyphs = true;
};

const fix = (font: FontkitFont) => {
  const f = font as unknown as { createSubset?: () => object };
  if (typeof f.createSubset !== 'function') return;
  const sub = f.createSubset() as SubsetThis;
  // only the TrueType subsetter has a glyph encoder; CFF fonts are left as they are
  if (!('glyphEncoder' in sub)) return;
  const proto = Object.getPrototypeOf(sub) as SubsetProto;
  if (typeof proto._addGlyph === 'function') padEven(proto);
};

/** fontkit for pdf-lib's registerFontkit and for measuring text. */
export const fontkit: typeof base = {
  ...base,
  create(buffer: Uint8Array, postscriptName?: string) {
    const font = base.create(buffer, postscriptName);
    fix(font);
    return font;
  },
};

export default fontkit;
