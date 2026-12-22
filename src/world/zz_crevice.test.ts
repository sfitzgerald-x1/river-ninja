// @ts-nocheck
import { it } from 'vitest';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';
import { buildJourney } from './ascent/journey';
import { trapPlaces, trapSweep, walkEdges } from './trapSweep.testkit';
it('the crevice at (33.3, 61.5, 540.6)', { timeout: 3_600_000 }, () => {
  const at = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
  for (const seed of [1, 2, 3]) {
    const L = buildJourney(seed), ph = new PhysicsWorld(L);
    if (seed === 1) for (let z = 538.6; z <= 542.7; z += 0.5) console.log(`ZV ground z ${z.toFixed(1)}: ${Array.from({ length: 13 }, (_, i) => ph.terrainHeight(30.3 + i * 0.5, z).toFixed(1)).join(' ')} (x 30.3 ... 36.3)`);
    const beside = L.solids.filter((s) => s.box.min.x < 35 && s.box.max.x > 31.5 && s.box.min.z < 542.5 && s.box.max.z > 538.7 && s.box.max.y > 58 && s.box.min.y < 66);
    console.log(`ZV seed ${seed} solids there: ${beside.map((s) => `#${s.id} ${s.tag} ${s.shape ?? 'box'}`).join(', ') || 'none: ground only'}`);
    // walked into, from every edge of the ground round it
    const w = walkEdges(L, { x0: 26, z0: 533, x1: 41, z1: 548 }), r = trapSweep(L, w.edges);
    console.log(`ZV seed ${seed} on foot: ${w.places.length} places, ${r.tries} edges, ${r.traps.length} held: ${trapPlaces(r.traps).map((q) => `${q.n} at ${at(q.at)}, ${q.first.how}, ${q.first.mode}, from ${at(q.first.from)} towards ${q.first.dir * 45} deg`).join(' | ')}`);
    // let fall over it, still and moving, from 1.5 and 6 m
    const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] }, checkpoints: [], barredGates: [] }), p = createPlayer({ spawn: { x: 0, y: 200, z: 0 }, yaw: 0 });
    sim.add(p);
    let n = 0, back = false; const held = [];
    sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') back = true; });
    for (let x = 31.3; x <= 35.4; x += 0.25) for (let z = 538.6; z <= 542.7; z += 0.25) for (const h of [1.5, 6]) for (let d = -1; d < 4; d++) {
      n++; back = false;
      p.respawn({ x, y: ph.terrainHeight(x, z) + h, z }, sim.context(emptyInput(), FIXED_DT));
      if (d >= 0) Object.assign(p.vel, { x: Math.sin(d * Math.PI / 2) * 6, y: 0, z: Math.cos(d * Math.PI / 2) * 6 });
      let last = { ...p.pos };
      for (let k = 0; k < 300 && !back && !p.body.grounded && p.body.mode !== 'swim'; k++) { last = { ...p.pos }; sim.step(emptyInput(), FIXED_DT); }
      if (back || (!p.body.grounded && p.body.mode !== 'swim')) held.push({ from: { x, y: 0, z }, dir: 0, at: last, how: back ? 'freed by the game' : 'held', mode: p.body.mode });
    }
    console.log(`ZV seed ${seed} falls: ${n}, ${held.length} held: ${trapPlaces(held).slice(0, 8).map((q) => `${q.n} at ${at(q.at)} (x ${q.x.map((v) => v.toFixed(1)).join('…')}, z ${q.z.map((v) => v.toFixed(1)).join('…')}), ${q.first.how}`).join(' | ')}`);
  }
});
