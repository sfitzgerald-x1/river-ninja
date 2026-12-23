// @ts-nocheck
// PROBE ONLY: archer 115 on the King's fort and the teaching heavy on the toll road (39.3 m): from where on her post does she see the player where, and from how far? Her eyes 1.55 m
// over her feet, anywhere within 2.5 m of her post on the same surface; the player anywhere within 14 m (his leash) of the heavy, seen at any of three heights (0.4, 1.0, 1.6 m).
import { expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from './journey';
it('115 and the keeper', { timeout: 1_200_000 }, () => {
  let checked = 0;
  for (const seed of [1, 2, 3]) {
    const L = buildJourney(seed), ph = new PhysicsWorld(L), by = (id) => L.spawns.enemies.find((e) => e.id === id), h = by(112);
    for (const id of [115, 113, 114]) {
      const a = by(id), stands = [];
      for (let x = -2.5; x <= 2.5; x += 0.5) for (let z = -2.5; z <= 2.5; z += 0.5) if (Math.hypot(x, z) <= 2.5) { const y = ph.groundHeight(a.pos.x + x, a.pos.z + z, a.pos.y + 0.6).y; if (Math.abs(y - a.pos.y) < 0.1) stands.push({ x: a.pos.x + x, y: y + 1.55, z: a.pos.z + z }); }
      for (const [name, r] of [['his own place', 0.4], ['within 4 m of him', 4], ['within his 8.5 m yard', 8.5], ['within 14 m of him (his leash)', 14], ['within 17 m of him (leash and 3 m)', 17]]) {
        let places = 0, in30 = 0, seen30 = 0, close = Infinity, closeAt = '', seen40 = 0, seen44 = 0, near = Infinity, at = '';
        for (let x = -r; x <= r + 1e-9; x += 1) for (let z = -r; z <= r + 1e-9; z += 1) {
          if (Math.hypot(x, z) > r) continue;
          const p = { x: h.pos.x + x, z: h.pos.z + z }, y = ph.groundHeight(p.x, p.z, h.pos.y + 1.5).y;
          if (Math.abs(y - h.pos.y) > 2) continue;
          places++;
          const any = Math.min(...stands.map((s) => Math.hypot(p.x - s.x, y + 0.9 - s.y, p.z - s.z)));
          if (any <= 30) in30++;
          if (any < close) (close = any), (closeAt = `(${p.x.toFixed(1)}, ${y.toFixed(1)}, ${p.z.toFixed(1)})`);
          let best = Infinity;
          for (const s of stands) { const d = Math.hypot(p.x - s.x, y + 0.9 - s.y, p.z - s.z); if (d < best && [0.4, 1, 1.6].some((u) => ph.lineOfSight(s, { x: p.x, y: y + u, z: p.z }))) best = d; }
          if (best <= 30) seen30++;
          if (best <= 40) seen40++;
          if (best <= 44) seen44++;
          if (best < near) (near = best), (at = `(${p.x.toFixed(1)}, ${y.toFixed(1)}, ${p.z.toFixed(1)})`);
        }
        checked += places;
        console.log(`KEEPER seed ${seed}: archer ${id} (${stands.length} places on her post), the player ${name}: ${places} places; she sees him at ${seen44} from within 44 m, at ${seen40} from within 40 m; the nearest she sees ${near === Infinity ? 'none at any distance' : `${near.toFixed(1)} m, at ${at}`}; SEEN OR NOT: nearest place ${close.toFixed(1)} m, at ${closeAt}; ${in30} places within 30 m of her, she sees him at ${seen30} of them`);
      }
    }
  }
  expect(checked).toBeGreaterThan(1000);
});
