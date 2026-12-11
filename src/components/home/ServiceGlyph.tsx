import ICONS from '@/data/service-icons.json';

/*
 * The studio's hand-drawn 16×16 pixel service icons. The same patterns render the
 * 512px PNGs in public/images/service-icons (scripts/render-service-icons.cjs).
 */

export type ServiceGlyphId = keyof typeof ICONS;

const GRID = 16;

/** Filled cells per icon, centred on the 16×16 grid; computed once at module load. */
const CELLS = Object.fromEntries(
  Object.entries(ICONS).map(([id, { rows }]) => {
    const w = Math.max(...rows.map((r) => r.length));
    const ox = Math.floor((GRID - w) / 2);
    const oy = Math.floor((GRID - rows.length) / 2);
    const cells: Array<[number, number]> = [];
    rows.forEach((row, y) => [...row].forEach((ch, x) => ch === '#' && cells.push([ox + x, oy + y])));
    return [id, cells];
  })
) as Record<ServiceGlyphId, Array<[number, number]>>;

export const ServiceGlyph = ({ id, className = 'w-14 h-14' }: { id: ServiceGlyphId; className?: string }) => (
  <svg viewBox={`0 0 ${GRID} ${GRID}`} className={className} fill="currentColor" shapeRendering="crispEdges" aria-hidden="true">
    {CELLS[id].map(([x, y]) => (
      <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" />
    ))}
  </svg>
);
