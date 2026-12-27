/*
 * Shared types for the pattern generator.
 *
 * A pattern is a seamless TILE: `render` draws its contents in a box of `tile.w × tile.h` units
 * and the renderer repeats that box with an SVG <pattern>. Every pattern is customised through
 * the same PatternConfig, so the UI never needs to know about individual patterns.
 */

export type CategoryId =
  | 'classic'
  | 'triangles'
  | 'squares'
  | 'circles'
  | 'diamonds'
  | 'hexagons'
  | 'lines'
  | 'waves'
  | 'chevron'
  | 'zigzag'
  | 'stars'
  | 'abstract'
  | 'japanese'
  | 'floral'
  | 'memphis'
  | 'pixel'
  | 'plaid'
  | 'brick'
  | 'illusions'
  | 'organic'
  | 'minimal';

export interface Category {
  id: CategoryId;
  name: string;
  blurb: string;
}

/** Controls a pattern may opt out of; everything else (colours, size, rotation, offsets…) works for all. */
export type OptionKey = 'stroke' | 'density' | 'spacing';

/** The one configuration every pattern understands. */
export interface PatternConfig {
  background: string;
  /** Foreground colours; a pattern uses the first `slots` of them. */
  colors: string[];
  /** Foreground opacity, 0–100. */
  opacity: number;
  /** Background opacity, 0–100. */
  bgOpacity: number;
  /** Tile scale in percent, 25–400. */
  size: number;
  /** Degrees, 0–360. */
  rotation: number;
  /** Line width in px (before scaling), 0.5–12. */
  stroke: number;
  /** Extra space between tiles in px (before scaling), 0–100. */
  spacingX: number;
  spacingY: number;
  /** Shift of the whole pattern in percent of a tile, 0–100. */
  offsetX: number;
  offsetY: number;
  /** Shape size inside the tile in percent, 20–200. */
  density: number;
  /** Swap the background with the first foreground colour. */
  invert: boolean;
  /** Leave the background out (transparent). */
  transparent: boolean;
}

export interface FillOptions {
  /** 0–1, for patterns that blend layers (plaid). */
  opacity?: number;
  evenodd?: boolean;
}

export interface LineOptions {
  /** Multiplies the configured stroke width. */
  mult?: number;
  cap?: 'round' | 'butt' | 'square';
  join?: 'round' | 'miter' | 'bevel';
  /** Dash lengths in tile units, e.g. [4, 3]. */
  dash?: number[];
  opacity?: number;
}

/** What a pattern's render function receives. All helpers return SVG markup strings. */
export interface RenderContext {
  /** Tile size in units. */
  w: number;
  h: number;
  /** Density factor: 1 by default, 0.2–2. */
  k: number;
  /** Stroke width in tile units. */
  sw: number;
  /** Colour for a foreground slot (cycles if the pattern has fewer colours). */
  color(slot: number): string;
  /** A filled path. */
  fill(d: string, slot?: number, opts?: FillOptions): string;
  /** A stroked path (no fill). */
  line(d: string, slot?: number, opts?: LineOptions): string;
}

export interface PatternDef {
  /** Unique, URL-safe. */
  id: string;
  name: string;
  category: CategoryId;
  /** Lower-case words used by search. */
  tags: string[];
  /** Tile size in units (px at 100% size). */
  tile: { w: number; h: number };
  /** Number of foreground colours the pattern uses (1–4). */
  slots: number;
  /** Default colours. */
  colors: { background: string; foreground: string[] };
  /** Pattern-specific controls this pattern supports. */
  options: OptionKey[];
  /** Overrides of the base configuration (e.g. a thinner default stroke). */
  defaults: Partial<PatternConfig>;
  /**
   * When false, `render` draws every shape that touches the tile itself (needed when draw order
   * matters across tile edges, e.g. overlapping scales); otherwise the renderer adds the 8
   * neighbouring copies so shapes crossing an edge continue seamlessly.
   */
  wrap: boolean;
  render(ctx: RenderContext): string;
}
