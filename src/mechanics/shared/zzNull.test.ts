// @ts-nocheck
// PROOF ONLY, never to be merged: why there is no way out of the river from four places of the journey (seed 1): what stands there, and what ends each way.
import { it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { PhysicsWorld } from '../../core/physics';
import { nearestDry, tooDeep } from './water';
import { MOVE } from './tuning';
it('null', () => {
  const phys = new PhysicsWorld(buildJourney(1)), f = (v) => v.toFixed(2), R = 0.35, H = 1.8;
  const box = (x, y0, y1, z, r) => ({ min: { x: x - r, y: y0, z: z - r }, max: { x: x + r, y: y1, z: z + r } });
  const names = (b) => phys.querySolids(b).map((s) => `${s.tag ?? s.material}#${s.id} (${f(s.box.min.x)}..${f(s.box.max.x)}, ${f(s.box.min.y)}..${f(s.box.max.y)}, ${f(s.box.min.z)}..${f(s.box.max.z)})`);
  for (const [x, z] of [[-33.2, 171.0], [-33.6, 165.6], [-33.5, 164.4], [-34.5, 163.1]]) {
    const y = phys.terrainHeight(x, z), w = phys.waterAt(x, z);
    console.log(`[null] (${x}, ${f(y)}, ${z}): surface ${w ? f(w.surfaceY) : '-'}; a body there touches ${names(box(x, y + 0.05, y + H, z, R)).join(', ') || 'nothing solid'}; zones ${(phys.level.zones ?? []).filter((q) => x > q.box.min.x && x < q.box.max.x && z > q.box.min.z && z < q.box.max.z).map((q) => `${q.kind} y ${f(q.box.min.y)}..${f(q.box.max.y)}`).join(', ') || 'none'}; answer ${JSON.stringify(nearestDry(phys, { x, y, z }, { radius: R, height: H }))}`);
    const ways = [];
    for (let k = 0; k < 16; k++) {
      const a = (k * Math.PI) / 8, ux = Math.sin(a), uz = Math.cos(a); let last = y, why = '20 m', d = 0.25;
      for (; d <= 20; d += 0.25) {
        const px = x + ux * d, pz = z + uz * d, g = phys.groundHeight(px, pz, last + MOVE.stepHeight), s = names(box(px, g.y + MOVE.stepHeight + 0.01, g.y + H - 0.05, pz, R - 0.01));
        if (s.length) { why = `solid ${s[0]}`; break; }
        if (!g.solid && phys.terrain.slopeDeg(px, pz) > 52 && g.y - last > 0.02) { why = `steep ${phys.terrain.slopeDeg(px, pz).toFixed(0)} deg`; break; }
        last = g.y;
        if (!tooDeep(phys, px, g.y + 0.05, pz)) { why = 'SHALLOW ENOUGH'; break; }
      }
      ways.push(`${(k * 22.5).toFixed(0)}: ${d.toFixed(1)} m ${why}`);
    }
    console.log(`[null] (${x}, ${z}) ways: ${ways.join(' | ')}`);
  }
}, 0);
