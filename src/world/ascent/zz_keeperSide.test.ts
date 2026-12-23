// @ts-nocheck
// PROBE ONLY, the sakura maze on: the places within 17 m of the teaching heavy (112) that archer 115 still sees from under 30 m: do they belong to his lesson, or are they
// cut off from his yard by the King's new wall? For each: does a line run from there to any place of his yard, chest to chest? Without the maze's walls as a control.
import { expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from './journey';
it('115 and the yard', { timeout: 1_200_000 }, () => {
  const out = [];
  for (const seed of [1, 2, 3]) {
    const on = buildJourney(seed), bare = { ...on, solids: on.solids.filter((s) => !s.tag?.startsWith('sakura-') && s.tag !== 'king-wall') };
    for (const [name, L] of [['with the maze', on], ['CONTROL, its walls and the King’s away', bare]]) {
      const ph = new PhysicsWorld(L), by = (id) => L.spawns.enemies.find((e) => e.id === id), h = by(112), a = by(115), stands = [];
      for (let x = -2.5; x <= 2.5; x += 0.5) for (let z = -2.5; z <= 2.5; z += 0.5) if (Math.hypot(x, z) <= 2.5) { const y = ph.groundHeight(a.pos.x + x, a.pos.z + z, a.pos.y + 0.6).y; if (Math.abs(y - a.pos.y) < 0.1) stands.push({ x: a.pos.x + x, y: y + 1.55, z: a.pos.z + z }); }
      const yard = [];
      for (let x = -4.5; x <= 4.5; x += 1.5) for (let z = -4.5; z <= 4.5; z += 1.5) if (Math.hypot(x, z) <= 4.6) yard.push({ x: 45.8 + x, y: ph.groundHeight(45.8 + x, -175 + z, h.pos.y + 1.5).y + 1.2, z: -175 + z });
      const seen = [];
      for (let x = -17; x <= 17; x++) for (let z = -17; z <= 17; z++) {
        const r = Math.hypot(x, z);
        if (r > 17) continue;
        const p = { x: h.pos.x + x, z: h.pos.z + z }, y = ph.groundHeight(p.x, p.z, h.pos.y + 1.5).y;
        if (Math.abs(y - h.pos.y) > 2) continue;
        if (!stands.some((s) => Math.hypot(p.x - s.x, y + 0.9 - s.y, p.z - s.z) <= 30 && [0.4, 1, 1.6].some((u) => ph.lineOfSight(s, { x: p.x, y: y + u, z: p.z })))) continue;
        seen.push({ ...p, y, r, yard: yard.some((q) => ph.lineOfSight({ x: p.x, y: y + 1.2, z: p.z }, q)) });
      }
      const box = (q) => (q.length ? `x ${Math.min(...q.map((n) => n.x)).toFixed(1)}…${Math.max(...q.map((n) => n.x)).toFixed(1)}, z ${Math.min(...q.map((n) => n.z)).toFixed(1)}…${Math.max(...q.map((n) => n.z)).toFixed(1)}` : 'none');
      const own = seen.filter((q) => q.yard);
      out.push([name, own.length]);
      console.log(`SIDE seed ${seed}, ${name}: 115 sees ${seen.filter((q) => q.r <= 14).length} places within 14 m of 112 and ${seen.length} within 17 m from under 30 m, ${box(seen)}; with a line to his yard: ${own.filter((q) => q.r <= 14).length} and ${own.length}, ${box(own)}${own.length ? `: ${own.slice(0, 12).map((q) => `(${q.x.toFixed(1)}, ${q.z.toFixed(1)})`).join(' ')}` : ''}`);
      if (L === on) console.log(`SIDE seed ${seed}: walls between: ${L.solids.filter((s) => (s.tag === 'king-wall' || s.tag?.startsWith('sakura-')) && s.box.max.x > 30 && s.box.min.x < 48 && s.box.max.z > -192 && s.box.min.z < -155).map((s) => `${s.tag} x ${s.box.min.x.toFixed(1)}…${s.box.max.x.toFixed(1)} z ${s.box.min.z.toFixed(1)}…${s.box.max.z.toFixed(1)} top ${s.box.max.y.toFixed(1)}`).join('; ')}`);
    }
  }
  expect(out.filter(([n]) => n.startsWith('CONTROL')).every(([, k]) => k > 0), 'without the walls she sees places of the lesson').toBe(true);
});
