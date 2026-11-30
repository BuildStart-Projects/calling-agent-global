// A QR-looking pattern for product mockups. Deliberately NOT a scannable code.
import { useMemo } from "react";

const N = 25;

function finder(x: number, y: number, ox: number, oy: number) {
  const dx = x - ox, dy = y - oy;
  if (dx < 0 || dy < 0 || dx > 6 || dy > 6) return null;
  const edge = dx === 0 || dy === 0 || dx === 6 || dy === 6;
  const core = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
  return edge || core;
}

export function FakeQr({ className }: { className?: string }) {
  const cells = useMemo(() => {
    let h = 2166136261;
    const out: [number, number][] = [];
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const f = finder(x, y, 0, 0) ?? finder(x, y, N - 7, 0) ?? finder(x, y, 0, N - 7);
        let on: boolean;
        if (f !== null) on = f;
        else if ((x < 8 && y < 8) || (x > N - 9 && y < 8) || (x < 8 && y > N - 9)) on = false;
        else { h = Math.imul(h ^ (x * 31 + y * 17), 16777619) >>> 0; on = (h & 7) < 4; }
        if (on) out.push([x, y]);
      }
    }
    return out;
  }, []);
  return (
    <svg viewBox={`0 0 ${N} ${N}`} className={className} role="img" aria-label="QR code (illustration)" shapeRendering="crispEdges">
      <rect width={N} height={N} fill="#fff" />
      <path d={cells.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join("")} fill="#111" />
    </svg>
  );
}
