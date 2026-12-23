// @ts-nocheck
// PROBE ONLY: how far is the toll-road keeper (the teaching heavy) from every archer's post?
import { it } from 'vitest';
import { buildJourney } from './journey';
import { buildAscent } from './build';
import { PhysicsWorld } from '../../core/physics';
it('the keeper and the archers', { timeout: 1_200_000 }, () => {
  for (const seed of [1, 2, 3]) for (const [name, build] of [['journey', buildJourney], ['today', buildAscent]]) {
    const L = build(seed), E = L.spawns.enemies, by = new Map();
    for (const e of E) by.set(e.groupId, [...(by.get(e.groupId) ?? []), e]);
    const inFort = (p) => L.forts.some((f) => p.x >= f.bounds.min.x && p.x <= f.bounds.max.x && p.z >= f.bounds.min.z && p.z <= f.bounds.max.z);
    const lone = [...by.values()].filter((g) => g.length === 1 && g[0].class === 'heavy' && g[0].kind !== 'shogun' && !inFort(g[0].pos)).map((g) => g[0]);
    const archers = E.filter((e) => e.class === 'archer');
    const ph = new PhysicsWorld(L), C = L.checkpoints.filter((c) => c.shrine);
    for (const c of C) {
      const host = L.forts.find((f) => c.pos.x >= f.bounds.min.x && c.pos.x <= f.bounds.max.x && c.pos.z >= f.bounds.min.z && c.pos.z <= f.bounds.max.z);
      const see = archers.map((a) => ({ a, d: Math.hypot(a.pos.x - c.pos.x, a.pos.z - c.pos.z) })).filter((q) => q.d < 49 && ph.lineOfSight({ x: q.a.pos.x, y: q.a.pos.y + 1.55, z: q.a.pos.z }, { x: c.pos.x, y: c.pos.y + 1.2, z: c.pos.z })).sort((p, q) => p.d - q.d);
      console.log(`KEEPER ${name} seed ${seed}: shrine ${c.id} ${c.name} at (${c.pos.x.toFixed(1)}, ${c.pos.z.toFixed(1)}), ${host ? `INSIDE fort ${host.id}'s box` : 'outside every fort'}: ${see.length} archers under 49 m with a clear line${see.map((q) => `; ${q.a.id} ${q.d.toFixed(1)} m${q.d < 39 ? '' : ' (NEW over 39)'}`).join('')}`);
    }
    for (const h of lone) {
      const d = archers.map((a) => ({ id: a.id, d: Math.hypot(a.pos.x - h.pos.x, a.pos.z - h.pos.z), at: `(${a.pos.x.toFixed(1)}, ${a.pos.z.toFixed(1)})` })).sort((p, q) => p.d - q.d);
      console.log(`KEEPER ${name} seed ${seed}: heavy ${h.id} at (${h.pos.x.toFixed(1)}, ${h.pos.z.toFixed(1)}); ${archers.length} archers, under 49 m: ${d.filter((q) => q.d < 49).length}; nearest ${d.slice(0, 3).map((q) => `${q.id} ${q.d.toFixed(1)} m ${q.at}`).join(', ')}`);
    }
  }
});
