import { test } from 'vitest';
import { buildAscent } from './build';
import { ARENAS } from './arenas';
import { Columns, KICK, reachFlood } from './containment';
test('q', () => {
  const l = buildAscent(1);
  for (const A of ARENAS.filter((a) => !a.roofed)) {
    const f = l.forts.find((ff) => ff.id === A.fortId)!;
    const B = f.bounds;
    const cols = new Columns(l, [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])], { x0: B.min.x - 14, z0: B.min.z - 14, x1: B.max.x + 14, z1: B.max.z + 14 });
    const r = reachFlood(cols, { x: (f.courtyard.min.x + f.courtyard.max.x) / 2 + 3, z: (f.courtyard.min.z + f.courtyard.max.z) / 2 + 3, y: A.floorY }, KICK);
    const rows: string[] = [];
    for (const [k, ys] of r.reached) {
      const p = cols.centre(k);
      const d = Math.min(...A.perimeter.map((q) => Math.hypot(Math.max(q.x0 - p.x, 0, p.x - q.x1), Math.max(q.z0 - p.z, 0, p.z - q.z1))));
      const top = Math.max(...ys) - A.floorY;
      if (d < 12 && top > 0.7) rows.push(`${p.x.toFixed(2)},${p.z.toFixed(2)} d ${d.toFixed(2)} top ${top.toFixed(2)}`);
    }
    console.log('A', A.stop, rows.length, rows.slice(0, 12).join(' | '));
  }
}, 300000);
