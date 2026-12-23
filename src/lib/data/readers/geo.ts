/*
 * Map data:
 *   GeoJSON (RFC 7946) read and written. Each feature is a row: its properties, then
 *   geometry_type, longitude and latitude (points), and geometry (the GeoJSON geometry as text,
 *   so lines and shapes survive a round trip).
 *   GPX 1.0/1.1 read: waypoints, route points and track points, one row each.
 *   KML 2.2 read: placemarks with their name, description, extended data and geometry.
 * XML is read without expanding entities (same rules as the XML reader).
 */
import { XMLParser } from 'fast-xml-parser';
import { fromRecords, type Dataset } from '../dataset';
import { DataError, checkCells, type Limits } from '../limits';
import type { ReadOptions } from '../options';
import { Decimal, isStruct, jsonText, parseTimestamp, struct, type Struct, type Value } from '../value';
import { parseJson } from '../json';
import { typeLeaves } from './tree';

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/* ---------------- GeoJSON ---------------- */

const GEOMS = new Set(['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon', 'GeometryCollection']);

const checkCoords = (c: Value, depth: number): boolean => {
  if (!Array.isArray(c)) return false;
  if (depth === 0) return c.length >= 2 && c.length <= 4 && c.every((x) => typeof x === 'number' && Number.isFinite(x));
  return c.every((x) => checkCoords(x, depth - 1));
};
const DEPTH: Record<string, number> = { Point: 0, MultiPoint: 1, LineString: 1, MultiLineString: 2, Polygon: 2, MultiPolygon: 3 };

const validGeometry = (g: Value, depth = 0): boolean => {
  if (g === null) return true;
  if (!isStruct(g) || typeof g.type !== 'string' || !GEOMS.has(g.type) || depth > 8) return false;
  if (g.type === 'GeometryCollection') return Array.isArray(g.geometries) && g.geometries.every((x) => validGeometry(x, depth + 1));
  return checkCoords(g.coordinates, DEPTH[g.type]);
};

/** Plain numbers in a geometry (the JSON reader may give exact decimals or bigints). */
const plain = (v: Value): Value => {
  if (Array.isArray(v)) return v.map(plain);
  if (v instanceof Decimal) return Number(v.toString());
  if (typeof v === 'bigint') return Number(v);
  return v;
};

export const readGeojson = (text: string, o: ReadOptions, l: Limits): Dataset => {
  let doc: Value;
  try {
    doc = parseJson(text, { depth: l.depth });
  } catch (e) {
    throw new DataError(`This GeoJSON is not valid JSON: ${e instanceof Error ? e.message : ''}`);
  }
  doc = plainNumbersInGeometry(doc);
  if (!isStruct(doc) || typeof doc.type !== 'string') throw new DataError('This is not GeoJSON (no "type" at the top).');
  const features: Value[] = doc.type === 'FeatureCollection' ? (Array.isArray(doc.features) ? doc.features : []) : doc.type === 'Feature' ? [doc] : GEOMS.has(doc.type) ? [Object.assign(struct(), { type: 'Feature', geometry: doc, properties: null })] : [];
  if (!features.length && doc.type !== 'FeatureCollection') throw new DataError(`This GeoJSON has type "${doc.type.slice(0, 40)}", which is not a feature or geometry.`);
  checkCells(features.length, 4, l);
  let bad = 0;
  const rows = features.map((f) => {
    const r = struct();
    if (!isStruct(f)) {
      bad++;
      return r;
    }
    const props = isStruct(f.properties) ? f.properties : struct();
    if (f.id !== undefined && f.id !== null) r[Object.prototype.hasOwnProperty.call(props, 'id') ? 'feature_id' : 'id'] = f.id;
    for (const k of Object.keys(props)) r[k] = props[k];
    const g = f.geometry ?? null;
    const ok = validGeometry(g);
    if (!ok) bad++;
    const geom = ok && isStruct(g) ? g : null;
    const key = (k: string) => (Object.prototype.hasOwnProperty.call(props, k) ? `geometry_${k}` : k);
    r[key('geometry_type')] = geom ? (geom.type as string) : null;
    const point = geom?.type === 'Point' ? (geom.coordinates as number[]) : null;
    r[key('longitude')] = point ? point[0] : null;
    r[key('latitude')] = point ? point[1] : null;
    if (point && point.length > 2) r[key('elevation')] = point[2];
    r[key('geometry')] = geom ? jsonText(geom) : null;
    return r;
  });
  const ds = fromRecords(rows, 'geojson');
  checkCells(ds.rows, ds.columns.length, l);
  ds.meta.details.push({ label: 'Features', value: features.length.toLocaleString('en') });
  if (bad) ds.meta.warnings.push(`${bad === 1 ? '1 feature has' : `${bad} features have`} a missing or invalid geometry; ${bad === 1 ? 'its' : 'their'} geometry is empty.`);
  void o;
  return ds;
};

/** Coordinates as plain floats; everything else as read. */
const plainNumbersInGeometry = (v: Value, depth = 0): Value => {
  if (depth > 64) return v;
  if (Array.isArray(v)) return v.map((x) => plainNumbersInGeometry(x, depth + 1));
  if (isStruct(v)) {
    const out = struct();
    for (const k of Object.keys(v)) out[k] = k === 'coordinates' ? plain(v[k]) : plainNumbersInGeometry(v[k], depth + 1);
    return out;
  }
  return v;
};

/* ---------------- GPX and KML ---------------- */

const xmlDoc = (text: string, l: Limits): Struct => {
  const body = text.replace(/^\uFEFF/, '');
  if (/<!ENTITY/i.test(body.slice(0, 1_000_000))) throw new DataError('This file declares its own XML entities (<!ENTITY>), which are refused for safety.');
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@',
    textNodeName: '#text',
    parseTagValue: false,
    parseAttributeValue: false,
    processEntities: false,
    htmlEntities: false,
    ignoreDeclaration: true,
    ignorePiTags: true,
    removeNSPrefix: true,
    maxNestedTags: l.depth,
    isArray: (name) => ['wpt', 'rte', 'rtept', 'trk', 'trkseg', 'trkpt', 'Placemark', 'Folder', 'Document', 'Data', 'SimpleData', 'Point', 'LineString', 'Polygon', 'LinearRing', 'innerBoundaryIs'].includes(name),
  });
  try {
    return parser.parse(body, true) as Struct;
  } catch (e) {
    const bad = /"(__proto__|constructor|prototype)" is a reserved/.exec((e as Error).message);
    if (bad) throw new DataError(`This file uses the name "${bad[1]}", which is refused for safety.`);
    throw new DataError(`This file has an XML mistake: ${(e as Error).message.replace(/\s*Line.*$/is, '')}`);
  }
};

const textOf = (v: unknown): string | null => {
  if (v === undefined || v === null) return null;
  if (typeof v === 'string') return decode(v).trim();
  if (typeof v === 'object' && v && '#text' in v) return textOf((v as Record<string, unknown>)['#text']);
  return null;
};
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[e],
  );
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]) as Record<string, unknown>[];

export const readGpx = (text: string, o: ReadOptions, l: Limits): Dataset => {
  const doc = xmlDoc(text, l);
  const gpx = doc.gpx as Record<string, unknown> | undefined;
  if (!gpx || typeof gpx !== 'object') throw new DataError('This is not a GPX file (no <gpx> element).');
  const rows: Struct[] = [];
  const point = (p: Record<string, unknown>, kind: string, extra: Record<string, Value>) => {
    const r = struct();
    r.kind = kind;
    for (const [k, v] of Object.entries(extra)) r[k] = v;
    r.name = textOf(p.name);
    r.latitude = num(p['@lat']);
    r.longitude = num(p['@lon']);
    const ele = num(textOf(p.ele));
    r.elevation = ele;
    const time = textOf(p.time);
    r.time = time ? (parseTimestamp(time) ?? time) : null;
    r.description = textOf(p.desc);
    r.type = textOf(p.type);
    r.symbol = textOf(p.sym);
    rows.push(r);
    if (rows.length % 50_000 === 0) checkCells(rows.length, 12, l);
  };
  for (const w of arr(gpx.wpt)) point(w, 'waypoint', { track: null, segment: null });
  for (const rt of arr(gpx.rte)) for (const p of arr(rt.rtept)) point(p, 'route point', { track: textOf(rt.name), segment: null });
  for (const t of arr(gpx.trk)) arr(t.trkseg).forEach((s, i) => arr(s.trkpt).forEach((p) => point(p, 'track point', { track: textOf(t.name), segment: i + 1 })));
  if (!rows.length) throw new DataError('This GPX file has no waypoints, routes or tracks.');
  // columns that are empty everywhere are left out
  const keep = Object.keys(rows[0]).filter((k) => rows.some((r) => r[k] !== null));
  const ds = fromRecords(
    rows.map((r) => Object.assign(struct(), ...keep.map((k) => ({ [k]: r[k] })))),
    'gpx',
  );
  void o;
  ds.meta.details.push({ label: 'Points', value: rows.length.toLocaleString('en') });
  return ds;
};

const kmlCoords = (s: unknown): number[][] =>
  (textOf(s) ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => t.split(',').map(Number))
    .filter((c) => c.length >= 2 && c.every(Number.isFinite));

const kmlGeometry = (pm: Record<string, unknown>): Struct | null => {
  const geoms: Struct[] = [];
  const walk = (node: Record<string, unknown>, depth: number) => {
    if (depth > 6) return;
    for (const p of arr(node.Point)) {
      const c = kmlCoords(p.coordinates)[0];
      if (c) geoms.push(Object.assign(struct(), { type: 'Point', coordinates: c }));
    }
    for (const ls of arr(node.LineString)) geoms.push(Object.assign(struct(), { type: 'LineString', coordinates: kmlCoords(ls.coordinates) }));
    for (const pg of arr(node.Polygon)) {
      const outer = arr((pg.outerBoundaryIs as Record<string, unknown> | undefined)?.LinearRing)[0];
      const inner = arr(pg.innerBoundaryIs).flatMap((b) => arr(b.LinearRing));
      geoms.push(Object.assign(struct(), { type: 'Polygon', coordinates: [kmlCoords(outer?.coordinates), ...inner.map((r) => kmlCoords(r.coordinates))] }));
    }
    if (node.MultiGeometry) for (const m of arr(node.MultiGeometry)) walk(m, depth + 1);
  };
  walk(pm, 0);
  if (!geoms.length) return null;
  return geoms.length === 1 ? geoms[0] : Object.assign(struct(), { type: 'GeometryCollection', geometries: geoms });
};

export const readKml = (text: string, o: ReadOptions, l: Limits): Dataset => {
  const doc = xmlDoc(text, l);
  const kml = doc.kml as Record<string, unknown> | undefined;
  if (!kml || typeof kml !== 'object') throw new DataError('This is not a KML file (no <kml> element).');
  const rows: Struct[] = [];
  const visit = (node: Record<string, unknown>, folder: string | null, depth: number) => {
    if (depth > 32) return;
    for (const pm of arr(node.Placemark)) {
      const r = struct();
      if (folder) r.folder = folder;
      r.name = textOf(pm.name);
      r.description = textOf(pm.description);
      const ext = pm.ExtendedData as Record<string, unknown> | undefined;
      if (ext) {
        for (const d of arr(ext.Data)) if (typeof d['@name'] === 'string') r[d['@name']] = textOf(d.value);
        for (const sd of arr((ext.SchemaData as Record<string, unknown> | undefined)?.SimpleData)) if (typeof sd['@name'] === 'string') r[sd['@name']] = textOf(sd);
      }
      const g = kmlGeometry(pm);
      r.geometry_type = g ? (g.type as string) : null;
      const pt = g?.type === 'Point' ? (g.coordinates as number[]) : null;
      r.longitude = pt ? pt[0] : null;
      r.latitude = pt ? pt[1] : null;
      if (pt && pt.length > 2) r.elevation = pt[2];
      r.geometry = g ? jsonText(g) : null;
      rows.push(r);
      if (rows.length % 50_000 === 0) checkCells(rows.length, 8, l);
    }
    for (const d of arr(node.Document)) visit(d, folder, depth + 1);
    for (const f of arr(node.Folder)) visit(f, [folder, textOf(f.name)].filter(Boolean).join(' › ') || null, depth + 1);
  };
  visit(kml, null, 0);
  if (!rows.length) throw new DataError('This KML file has no placemarks.');
  // extended data is text: spot numbers and dates in it
  const ds = fromRecords(typeLeaves(rows, o.types), 'kml');
  ds.meta.details.push({ label: 'Placemarks', value: rows.length.toLocaleString('en') });
  return ds;
};

/* ---------------- GeoJSON output ---------------- */

const LAT = ['latitude', 'lat', 'y'];
const LON = ['longitude', 'lon', 'lng', 'long', 'x'];

/** Which columns hold the position: a geometry column, or latitude and longitude. */
export const geoColumns = (names: string[]) => {
  const low = names.map((n) => n.toLowerCase());
  const find = (opts: string[]) => {
    for (const o of opts) {
      const i = low.indexOf(o);
      if (i >= 0) return names[i];
    }
    return null;
  };
  return { geometry: find(['geometry', 'geom', 'geojson']), lat: find(LAT), lon: find(LON), elevation: find(['elevation', 'ele', 'altitude', 'alt']) };
};

export const geometryFrom = (v: Value): Struct | null | undefined => {
  let g: Value = v;
  if (typeof v === 'string') {
    try {
      g = parseJson(v, { depth: 64 });
    } catch {
      return undefined;
    }
  }
  if (g === null) return null;
  g = plainNumbersInGeometry(g);
  return validGeometry(g) && isStruct(g) ? g : undefined;
};
