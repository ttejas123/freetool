/*
 * Bookmarks and links across a merge.
 *
 * pdf-lib copies a page with everything it references. Two things go wrong with that:
 *   - a link annotation (or its /P entry) points at another page, so that whole page is copied
 *     again as an invisible orphan (bigger files, broken links);
 *   - named destinations live in the source's catalog, which is not copied.
 * So before copying, links get their destination resolved to a page number marker; after copying,
 * markers are pointed at the merged pages (or the link is dropped if its page was left out).
 * Bookmarks (outlines) are read from each source the same way and re-created in the result.
 */
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNull, PDFNumber, PDFRef, PDFString, type PDFObject, type PDFPage } from 'pdf-lib';

const N = (s: string) => PDFName.of(s);
const MARK = N('FtMergeDest');

/** A destination: a page of the source and the rest of the destination array (/XYZ l t z, /Fit …). */
export interface Dest {
  page: number;
  view: PDFObject[];
}
export interface OutlineItem {
  title: string;
  dest: Dest | null;
  children: OutlineItem[];
  open: boolean;
}

const deref = (doc: PDFDocument, o: PDFObject | undefined): PDFObject | undefined => (o instanceof PDFRef ? doc.context.lookup(o) : o);
const textOf = (o: PDFObject | undefined) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : o instanceof PDFName ? o.decodeText() : '');

/** Looks a name up in a name tree (Names / Kids), with a guard against loops. */
const nameTreeGet = (doc: PDFDocument, node: PDFObject | undefined, key: string, seen = new Set<PDFObject>()): PDFObject | undefined => {
  const d = deref(doc, node);
  if (!(d instanceof PDFDict) || seen.has(d) || seen.size > 2000) return undefined;
  seen.add(d);
  const names = deref(doc, d.get(N('Names')));
  if (names instanceof PDFArray)
    for (let i = 0; i + 1 < names.size(); i += 2) if (textOf(deref(doc, names.get(i))) === key) return deref(doc, names.get(i + 1));
  const kids = deref(doc, d.get(N('Kids')));
  if (kids instanceof PDFArray)
    for (let i = 0; i < kids.size(); i++) {
      const kid = deref(doc, kids.get(i));
      if (kid instanceof PDFDict) {
        const limits = deref(doc, kid.get(N('Limits')));
        if (limits instanceof PDFArray && limits.size() === 2) {
          const lo = textOf(deref(doc, limits.get(0)));
          const hi = textOf(deref(doc, limits.get(1)));
          if (key < lo || key > hi) continue;
        }
      }
      const r = nameTreeGet(doc, kid, key, seen);
      if (r) return r;
    }
  return undefined;
};

/** Page refs of a document, as "objNum genNum" strings, to page indices. */
export const pageIndex = (doc: PDFDocument) => new Map(doc.getPages().map((p, i) => [p.ref.toString(), i]));

/** Turns any destination (array, name, string, or a dict with /D) into a page index and view. */
export const resolveDest = (doc: PDFDocument, raw: PDFObject | undefined, pages: Map<string, number>, depth = 0): Dest | null => {
  if (depth > 5) return null;
  const d = deref(doc, raw);
  if (!d) return null;
  if (d instanceof PDFArray) {
    const first = d.get(0);
    let page: number | undefined;
    if (first instanceof PDFRef) page = pages.get(first.toString());
    else if (first instanceof PDFNumber) page = first.asNumber(); // already a page number
    if (page === undefined) return null;
    const view: PDFObject[] = [];
    for (let i = 1; i < d.size(); i++) view.push(d.get(i));
    return { page, view: view.length ? view : [N('Fit')] };
  }
  if (d instanceof PDFDict) return resolveDest(doc, d.get(N('D')), pages, depth + 1);
  if (d instanceof PDFName || d instanceof PDFString || d instanceof PDFHexString) {
    const key = textOf(d);
    const catalog = doc.catalog;
    // PDF 1.1 style: /Dests dictionary in the catalog
    const old = deref(doc, catalog.get(N('Dests')));
    if (old instanceof PDFDict) {
      const hit = old.get(N(key));
      if (hit) return resolveDest(doc, hit, pages, depth + 1);
    }
    const names = deref(doc, catalog.get(N('Names')));
    if (names instanceof PDFDict) {
      const hit = nameTreeGet(doc, names.get(N('Dests')), key);
      if (hit) return resolveDest(doc, hit, pages, depth + 1);
    }
  }
  return null;
};

/** The bookmark tree of a document. */
export const readOutline = (doc: PDFDocument): OutlineItem[] => {
  const pages = pageIndex(doc);
  const root = deref(doc, doc.catalog.get(N('Outlines')));
  if (!(root instanceof PDFDict)) return [];
  const seen = new Set<PDFObject>();
  const walk = (first: PDFObject | undefined, level: number): OutlineItem[] => {
    const out: OutlineItem[] = [];
    let cur = deref(doc, first);
    while (cur instanceof PDFDict && !seen.has(cur) && seen.size < 20000) {
      seen.add(cur);
      let dest = resolveDest(doc, cur.get(N('Dest')), pages);
      if (!dest) {
        const a = deref(doc, cur.get(N('A')));
        if (a instanceof PDFDict && deref(doc, a.get(N('S'))) === N('GoTo')) dest = resolveDest(doc, a.get(N('D')), pages);
      }
      const count = deref(doc, cur.get(N('Count')));
      out.push({
        title: textOf(deref(doc, cur.get(N('Title')))).replace(/\s+/g, ' ').trim() || 'Untitled',
        dest,
        children: level < 12 ? walk(cur.get(N('First')), level + 1) : [],
        open: count instanceof PDFNumber && count.asNumber() > 0,
      });
      cur = deref(doc, cur.get(N('Next')));
    }
    return out;
  };
  return walk(root.get(N('First')), 0);
};

/**
 * Prepares a source document's pages for copying: drops /P, resolves link destinations to page
 * number markers, and drops /StructParent (the structure tree is not merged).
 */
export const prepareLinks = (doc: PDFDocument) => {
  const pages = pageIndex(doc);
  for (const page of doc.getPages()) {
    page.node.delete(N('StructParents'));
    // article beads point at pages too, and would drag them along in a copy
    page.node.delete(N('B'));
    const annots = deref(doc, page.node.get(N('Annots')));
    if (!(annots instanceof PDFArray)) continue;
    for (let i = 0; i < annots.size(); i++) {
      const a = deref(doc, annots.get(i));
      if (!(a instanceof PDFDict)) continue;
      a.delete(N('P'));
      a.delete(N('StructParent'));
      if (deref(doc, a.get(N('Subtype'))) !== N('Link')) continue;
      let raw = a.get(N('Dest'));
      const act = deref(doc, a.get(N('A')));
      if (!raw && act instanceof PDFDict && deref(doc, act.get(N('S'))) === N('GoTo')) raw = act.get(N('D'));
      if (!raw) continue; // a web link or another action: copied as it is
      const dest = resolveDest(doc, raw, pages);
      a.delete(N('A'));
      if (!dest) {
        a.set(N('Dest'), PDFNull);
        a.set(MARK, PDFNumber.of(-1));
        continue;
      }
      a.set(N('Dest'), doc.context.obj([PDFNumber.of(dest.page), ...dest.view]));
      a.set(MARK, PDFNumber.of(dest.page));
    }
  }
};

/**
 * After copying: points marked links at the merged page that holds their target, or removes them
 * when that page is not in the result. `target(page)` gives the merged page ref for a source page.
 */
export const fixLinks = (doc: PDFDocument, page: PDFPage, target: (srcPage: number) => PDFRef | undefined) => {
  const annots = deref(doc, page.node.get(N('Annots')));
  let kept = 0;
  let dropped = 0;
  if (!(annots instanceof PDFArray)) return { kept, dropped };
  const keep: PDFObject[] = [];
  for (let i = 0; i < annots.size(); i++) {
    const ref = annots.get(i);
    const a = deref(doc, ref);
    if (!(a instanceof PDFDict)) continue;
    a.set(N('P'), page.ref);
    const mark = a.get(MARK);
    if (!(mark instanceof PDFNumber)) {
      keep.push(ref);
      continue;
    }
    a.delete(MARK);
    const to = mark.asNumber() >= 0 ? target(mark.asNumber()) : undefined;
    const dest = deref(doc, a.get(N('Dest')));
    if (to && dest instanceof PDFArray) {
      dest.set(0, to);
      keep.push(ref);
      kept++;
    } else dropped++;
  }
  page.node.set(N('Annots'), doc.context.obj(keep));
  return { kept, dropped };
};

/* ---------- writing bookmarks ---------- */

export interface NewOutline {
  title: string;
  /** Merged page ref, and the view (defaults to the whole page). */
  page: PDFRef | null;
  view?: PDFObject[];
  children: NewOutline[];
  open?: boolean;
}

/** Writes the outline tree into the catalog and asks readers to show the bookmarks panel. */
export const writeOutline = (doc: PDFDocument, items: NewOutline[]) => {
  const ctx = doc.context;
  const live = (list: NewOutline[]): NewOutline[] => list.map((i) => ({ ...i, children: live(i.children) })).filter((i) => i.page || i.children.length);
  const top = live(items);
  if (!top.length) return 0;
  let count = 0;
  const rootRef = ctx.nextRef();
  /** Writes siblings under parent; returns refs and the number of visible descendants. */
  const build = (list: NewOutline[], parent: PDFRef): { refs: PDFRef[]; visible: number } => {
    const refs = list.map(() => ctx.nextRef());
    let visible = 0;
    list.forEach((item, i) => {
      count++;
      const d = ctx.obj({}) as PDFDict;
      d.set(N('Title'), PDFHexString.fromText(item.title));
      d.set(N('Parent'), parent);
      if (i > 0) d.set(N('Prev'), refs[i - 1]);
      if (i < list.length - 1) d.set(N('Next'), refs[i + 1]);
      if (item.page) d.set(N('Dest'), ctx.obj([item.page, ...(item.view ?? [N('Fit')])]));
      if (item.children.length) {
        const kids = build(item.children, refs[i]);
        d.set(N('First'), kids.refs[0]);
        d.set(N('Last'), kids.refs[kids.refs.length - 1]);
        // positive count = open (children shown), negative = closed
        d.set(N('Count'), PDFNumber.of(item.open ? kids.visible : -kids.visible));
        if (item.open) visible += kids.visible;
      }
      visible++;
      ctx.assign(refs[i], d);
    });
    return { refs, visible };
  };
  const kids = build(top, rootRef);
  ctx.assign(rootRef, ctx.obj({ Type: 'Outlines', First: kids.refs[0], Last: kids.refs[kids.refs.length - 1], Count: kids.visible }));
  doc.catalog.set(N('Outlines'), rootRef);
  doc.catalog.set(N('PageMode'), N('UseOutlines'));
  return count;
};

/** A clickable area on a page that jumps to another page. */
export const addLink = (doc: PDFDocument, page: PDFPage, rect: [number, number, number, number], to: PDFRef) => {
  const ctx = doc.context;
  const annot = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: rect, Border: [0, 0, 0], Dest: [to, 'Fit'], P: page.ref }));
  const annots = page.node.lookup(N('Annots'));
  if (annots instanceof PDFArray) annots.push(annot);
  else page.node.set(N('Annots'), ctx.obj([annot]));
};
