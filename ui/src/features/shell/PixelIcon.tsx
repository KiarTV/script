/** An 8×8 pixel icon on the bitmap type's grid ("#" is a lit pixel), drawn at 16px. */
export function PixelIcon({ rows }: { rows: string[] }) {
  return (
    <svg width="16" height="16" viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true" className="flex-none">
      {rows.flatMap((r, y) => [...r].map((c, x) => (c === "#" ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="currentColor" /> : null)))}
    </svg>
  );
}
