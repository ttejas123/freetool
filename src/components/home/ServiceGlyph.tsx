import SERVICE_ICONS from '@/data/service-icons.json';
import TOOL_ICONS from '@/data/tool-icons.json';

/*
 * The studio's hand-drawn 16×16 pixel icons: one set for services, one for tools.
 * The service set also renders the 512px PNGs in public/images/service-icons
 * (scripts/render-service-icons.cjs).
 */

type IconSet = Record<string, { label: string; rows: string[] }>;
type Cells = Array<[number, number]>;

const GRID = 16;

/** Filled cells per icon, centred on the 16×16 grid; computed once at module load. */
const toCells = (set: IconSet) =>
  Object.fromEntries(
    Object.entries(set).map(([id, { rows }]) => {
      const w = Math.max(...rows.map((r) => r.length));
      const ox = Math.floor((GRID - w) / 2);
      const oy = Math.floor((GRID - rows.length) / 2);
      const cells: Cells = [];
      rows.forEach((row, y) => [...row].forEach((ch, x) => ch === '#' && cells.push([ox + x, oy + y])));
      return [id, cells];
    })
  ) as Record<string, Cells>;

const SERVICE_CELLS = toCells(SERVICE_ICONS);
const TOOL_CELLS = toCells(TOOL_ICONS);

const Glyph = ({ cells, className }: { cells: Cells; className: string }) => (
  <svg viewBox={`0 0 ${GRID} ${GRID}`} className={className} fill="currentColor" shapeRendering="crispEdges" aria-hidden="true">
    {cells.map(([x, y]) => (
      <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" />
    ))}
  </svg>
);

export type ServiceGlyphId = keyof typeof SERVICE_ICONS;

export const ServiceGlyph = ({ id, className = 'w-14 h-14' }: { id: ServiceGlyphId; className?: string }) => (
  <Glyph cells={SERVICE_CELLS[id]} className={className} />
);

/** True when a tool has its own hand-drawn icon. */
export const hasToolGlyph = (toolId: string) => toolId in TOOL_CELLS;

export const ToolGlyph = ({ id, className = 'w-14 h-14' }: { id: string; className?: string }) =>
  TOOL_CELLS[id] ? <Glyph cells={TOOL_CELLS[id]} className={className} /> : null;
