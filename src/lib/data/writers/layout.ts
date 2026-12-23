/*
 * Fixed-width text and GeoJSON output.
 *   Fixed width: each column as wide as its longest value (or the header), numbers right-aligned,
 *   one space between columns. Line breaks and tabs inside cells become spaces (noted).
 *   GeoJSON: one Feature per row. The geometry comes from a "geometry" column (GeoJSON text or an
 *   object) or from latitude/longitude columns; every other column is a property.
 */
import type { Dataset } from '../dataset';
import { LossLog } from '../loss';
import type { WriteOptions, WriteResult } from '../options';
import { isNumeric } from '../types';
import { jsonText, struct, type Value } from '../value';
import { geoColumns, geometryFrom } from '../readers/geo';
import { recordOf, textOf, utf8 } from './common';

export const writeFixed = (ds: Dataset, o: WriteOptions): WriteResult => {
  const log = new LossLog();
  const cells = ds.columns.map((c) =>
    c.values.map((v) => {
      const t = textOf(v, o, log, c.name);
      if (t !== t.trim()) log.add('changed', c.name, 'Spaces at the start and end of cells are not kept (fixed-width text pads with spaces)');
      if (v === '') log.add('changed', c.name, 'Empty text reads back as an empty cell');
      if (/[\r\n\t]/.test(t)) {
        log.add('changed', c.name, 'Line breaks and tabs inside cells became spaces');
        return t.replace(/[\r\n\t]+/g, ' ');
      }
      return t;
    }),
  );
  // a loop, not Math.max(...cells): spreading hundreds of thousands of values overflows the stack
  const widths = ds.columns.map((c, i) => {
    let w = Math.max(o.header ? c.name.length : 0, 1);
    for (const x of cells[i]) if (x.length > w) w = x.length;
    return w;
  });
  const right = ds.columns.map((c) => isNumeric(c.type));
  const pad = (s: string, i: number) => (right[i] ? s.padStart(widths[i]) : s.padEnd(widths[i]));
  const lines: string[] = [];
  if (o.header) lines.push(ds.columns.map((c, i) => pad(c.name, i)).join(' ').trimEnd());
  for (let r = 0; r < ds.rows; r++) lines.push(cells.map((col, i) => pad(col[r], i)).join(' ').trimEnd());
  const text = lines.join(o.lineEnding) + (lines.length ? o.lineEnding : '');
  return { bytes: utf8(text), rows: ds.rows, losses: log.list() };
};

export const writeGeojson = (ds: Dataset, o: WriteOptions): WriteResult => {
  const log = new LossLog();
  const g = geoColumns(ds.columns.map((c) => c.name));
  const useGeom = !!g.geometry;
  const usePoint = !useGeom && !!g.lat && !!g.lon;
  if (!useGeom && !usePoint) log.add('dropped', undefined, 'No geometry or latitude/longitude columns found: features have no geometry');
  const skip = new Set(
    [useGeom ? g.geometry : null, usePoint ? g.lat : null, usePoint ? g.lon : null, usePoint ? g.elevation : null, 'geometry_type'].filter((x): x is string => !!x),
  );
  const feats: string[] = [];
  const num = (v: Value): number | null => (typeof v === 'number' ? v : typeof v === 'bigint' ? Number(v) : v !== null && typeof v === 'object' && 'unscaled' in v ? Number(String(v)) : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
  for (let r = 0; r < ds.rows; r++) {
    const rec = recordOf(ds, r, o.nest);
    let geometry: Value = null;
    if (useGeom) {
      const raw = ds.columns.find((c) => c.name === g.geometry)!.values[r] ?? null;
      const geo = geometryFrom(raw);
      if (geo === undefined) log.add('dropped', g.geometry!, 'Values that are not GeoJSON geometries left out', typeof raw === 'string' ? raw : undefined);
      geometry = geo ?? null;
    } else if (usePoint) {
      const lat = num(rec[g.lat!]);
      const lon = num(rec[g.lon!]);
      const ele = g.elevation ? num(rec[g.elevation]) : null;
      if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        if (rec[g.lat!] !== null || rec[g.lon!] !== null) log.add('dropped', g.lat!, 'Rows with missing or out-of-range coordinates have no geometry');
      } else geometry = Object.assign(struct(), { type: 'Point', coordinates: ele === null ? [lon, lat] : [lon, lat, ele] });
    }
    const props = struct();
    let id: Value = null;
    for (const k of Object.keys(rec)) {
      if (skip.has(k)) continue;
      if (k === 'id' || k === 'feature_id') {
        if (id === null && (typeof rec[k] === 'string' || typeof rec[k] === 'number')) id = rec[k];
        if (k === 'feature_id') continue;
      }
      props[k] = rec[k];
    }
    const f = struct();
    f.type = 'Feature';
    if (id !== null) f.id = id;
    f.geometry = geometry;
    f.properties = props;
    feats.push(jsonText(f, 0, o.bigAsText));
  }
  for (const c of ds.columns) if (!skip.has(c.name) && (c.type.t === 'date' || c.type.t === 'timestamp' || c.type.t === 'time')) log.add('text', c.name, 'Dates and times written as ISO text');
  const sep = o.indent ? ',\n  ' : ',';
  const text = o.indent ? `{\n  "type": "FeatureCollection",\n  "features": [\n  ${feats.join(sep)}\n  ]\n}\n` : `{"type":"FeatureCollection","features":[${feats.join(sep)}]}`;
  return { bytes: utf8(text), rows: ds.rows, losses: log.list() };
};
