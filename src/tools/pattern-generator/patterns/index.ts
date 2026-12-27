/*
 * The pattern registry.
 *
 * To add a pattern, add a spec to its category file: the gallery, controls and exports pick it up
 * automatically. To add a category, create a file that calls `definePatterns`, then add it to
 * CATEGORIES and SOURCES below (and its id to CategoryId in engine/types.ts).
 */

import type { Category, CategoryId, PatternDef } from '../engine/types';
import abstract from './abstract';
import brick from './brick';
import chevron from './chevron';
import classic from './classic';
import circles from './circles';
import diamonds from './diamonds';
import floral from './floral';
import hexagons from './hexagons';
import illusions from './illusions';
import japanese from './japanese';
import lines from './lines';
import memphis from './memphis';
import minimal from './minimal';
import organic from './organic';
import pixel from './pixel';
import plaid from './plaid';
import squares from './squares';
import stars from './stars';
import triangles from './triangles';
import waves from './waves';
import zigzag from './zigzag';

export const CATEGORIES: Category[] = [
  { id: 'classic', name: 'Classic', blurb: 'The original 32 patterns' },
  { id: 'triangles', name: 'Triangles', blurb: 'Tessellations, quilts and confetti' },
  { id: 'squares', name: 'Squares & grids', blurb: 'Checks, grids and blocks' },
  { id: 'circles', name: 'Circles & dots', blurb: 'Polka, rings and halftones' },
  { id: 'diamonds', name: 'Diamonds', blurb: 'Harlequin, argyle and lattices' },
  { id: 'hexagons', name: 'Hexagons', blurb: 'Honeycombs and hex tiles' },
  { id: 'lines', name: 'Lines & stripes', blurb: 'Stripes, hatching and dashes' },
  { id: 'waves', name: 'Waves', blurb: 'Sine waves, swells and ripples' },
  { id: 'chevron', name: 'Chevron', blurb: 'V bands and arrowheads' },
  { id: 'zigzag', name: 'Zigzag', blurb: 'Sharp, stepped and rickrack' },
  { id: 'stars', name: 'Stars & crosses', blurb: 'Stars, sparkles and plus signs' },
  { id: 'abstract', name: 'Abstract geometric', blurb: 'Truchet, Bauhaus and low poly' },
  { id: 'japanese', name: 'Japanese-inspired', blurb: 'Seigaiha, asanoha and kikko' },
  { id: 'floral', name: 'Floral', blurb: 'Blossoms, vines and sprigs' },
  { id: 'memphis', name: 'Memphis style', blurb: 'Squiggles and bold confetti' },
  { id: 'pixel', name: 'Pixel art', blurb: '8-bit sprites and dithering' },
  { id: 'plaid', name: 'Plaid & tartan', blurb: 'Gingham, flannel and tartans' },
  { id: 'brick', name: 'Brick & construction', blurb: 'Bonds, pavers and hazard' },
  { id: 'illusions', name: '3D illusions', blurb: 'Cubes, prisms and op art' },
  { id: 'organic', name: 'Organic shapes', blurb: 'Blobs, terrazzo and contours' },
  { id: 'minimal', name: 'Minimal', blurb: 'Quiet dots and hairlines' },
];

const SOURCES: Record<CategoryId, PatternDef[]> = {
  classic,
  triangles,
  squares,
  circles,
  diamonds,
  hexagons,
  lines,
  waves,
  chevron,
  zigzag,
  stars,
  abstract,
  japanese,
  floral,
  memphis,
  pixel,
  plaid,
  brick,
  illusions,
  organic,
  minimal,
};

export const PATTERNS: PatternDef[] = CATEGORIES.flatMap((c) => SOURCES[c.id]);

// registry integrity: unique ids and usable tiles, checked once at load
const seen = new Set<string>();
for (const p of PATTERNS) {
  if (seen.has(p.id)) throw new Error(`Duplicate pattern id: ${p.id}`);
  if (!(p.tile.w > 0 && p.tile.h > 0)) throw new Error(`Pattern ${p.id} has an empty tile`);
  seen.add(p.id);
}

const BY_ID = new Map(PATTERNS.map((p) => [p.id, p]));
export const getPattern = (id: string | null | undefined): PatternDef | undefined => (id ? BY_ID.get(id) : undefined);
export const categoryName = (id: CategoryId) => CATEGORIES.find((c) => c.id === id)?.name ?? id;
export const countByCategory = Object.fromEntries(CATEGORIES.map((c) => [c.id, SOURCES[c.id].length])) as Record<CategoryId, number>;
