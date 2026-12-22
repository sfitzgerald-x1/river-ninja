// TWO GATES, ONE COURT, on the built palace: the last member stands right behind one gate's bars, where the gates give him up.
// When the first gate lifts, its bars no longer hide him: the second must not take him for a member again and stay shut.
import { describe, expect, it } from 'vitest';
import type { Actor, BarredGate, Level } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { BarredGates, memberIds } from '../../../core/barredGates';
import { emptyInput } from '../../../core/input';
import type { Vec3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { buildJourney } from '../../ascent/journey';

const BUILT = buildJourney(1);
const ALL = BUILT.barredGates ?? [];
const same = (a: BarredGate, b: BarredGate) => [...a.groups].sort().join() === [...b.groups].sort().join();
const COURTS = ALL.filter((g, i) => ALL.findIndex((o) => same(g, o)) === i).map((g) => ALL.filter((o) => same(g, o))).filter((c) => c.length > 1);
const show = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const LIMIT = 200;

/** Free standing places `d` m beyond the bar, on the side away from the court's middle. */
function behind(sim: Sim, g: BarredGate, d: number): Vec3 | null {
  for (const b of g.bar) {
    const k = b.max.x - b.min.x < b.max.z - b.min.z ? 'x' : 'z', o = k === 'x' ? 'z' : 'x';
    const out = (b.min[k] + b.max[k]) / 2 > (g.court.min[k] + g.court.max[k]) / 2 ? 1 : -1;
    for (const s of [0.5, 0.35, 0.65, 0.2, 0.8]) {
      const p = { x: 0, y: 0, z: 0 };
      p[k] = (out > 0 ? b.max[k] : b.min[k]) + out * d;
      p[o] = b.min[o] + (b.max[o] - b.min[o]) * s;
      p.y = sim.physics.groundHeight(p.x, p.z, b.min.y + 1).y + 0.01;
      if (Math.abs(p.y - b.min.y) < 1.2 && sim.physics.isFree({ min: { x: p.x - 0.3, y: p.y + 0.05, z: p.z - 0.3 }, max: { x: p.x + 0.3, y: p.y + 1.6, z: p.z + 0.3 } })) return p;
    }
  }
  return null;
}

describe('two gates of one court (palace, seed 1)', () => {
  it('which gates share a court', () => {
    console.log(`[pairs] ${COURTS.map((c) => `${c.map((g) => g.id).join(' + ')} (groups ${c[0].groups.join()}, one box: ${c.every((g) => JSON.stringify(g.court) === JSON.stringify(c[0].court))})`).join(' | ')}`);
    expect(COURTS.length).toBeGreaterThan(0);
  });

  it.each(COURTS.flatMap((c) => c.map((g) => ({ at: g.id, g, court: c, ids: c.map((x) => x.id).join('+') }))))('court of gates $ids, its last member behind gate $at', { timeout: 1_800_000 }, ({ g, court }) => {
    const L = structuredClone(BUILT) as Level;
    const members = [...memberIds(L, court[0])], m = members[0];
    const his = L.spawns.enemies.find((e) => e.id === (members[1] ?? m))!; // (the player stands where another of them was posted)
    L.spawns.player = { ...his.pos };
    const sim = new Sim(L, { activation: true });
    const player = components.createPlayer(sim, L);
    const said: string[] = [];
    const gates = new BarredGates(sim, { warn: (t) => said.push(t), error: () => undefined });
    components.spawnSome(sim, L, L.spawns.enemies.filter((e) => e.id === m));
    const at = [0.6, 0.9, 1.3].map((d) => behind(sim, g, d)).find((p) => p);
    if (!at) { console.log(`[pair] behind gate ${g.id}: no room to stand`); return; }
    const a = sim.actors.find((q) => q.id === m) as Actor;
    const when = new Map<number, number>();
    const tick = (pin: boolean) => {
      const ctx = sim.step(emptyInput(), FIXED_DT);
      player.restore?.(ctx);
      Object.assign(player.pos, his.pos);
      if (pin) { Object.assign(a.pos, at); Object.assign(a.vel, { x: 0, y: 0, z: 0 }); }
      gates.step();
      for (const c of court) if (gates.isOpen(c.id) && !when.has(c.id)) when.set(c.id, sim.time);
    };
    while (sim.time < LIMIT && when.size < court.length) tick(true);
    const times = court.map((c) => `gate ${c.id} ${when.has(c.id) ? `open after ${when.get(c.id)!.toFixed(1)} s` : `SHUT after ${LIMIT} s`}`).join(', ');
    let then = '';
    if (when.size < court.length) {
      // does it open once he is dead?
      const t = sim.time;
      for (let i = 0; i < 20 && a.hp() > 0; i++) { a.receiveHit({ attackerId: player.id, kind: 'heavy', damage: 9999, knockback: { x: 0, y: 0, z: 0 }, pos: { ...a.pos }, heavy: true }, sim.context(emptyInput(), FIXED_DT)); tick(true); }
      while (sim.time < t + 5 && when.size < court.length) tick(false);
      then = `; ${when.size === court.length ? `${(sim.time - t).toFixed(1)} s after his death all are open` : 'STILL SHUT after his death'}`;
    }
    console.log(`[pair] enemy ${m} behind gate ${g.id} at ${show(at)}: ${times}${then}; said: ${said.map((x) => x.slice(0, 150)).join(' / ')}`);
    expect([...when.values()].every((x) => x < 40) && when.size === court.length, times).toBe(true);
  });
});
