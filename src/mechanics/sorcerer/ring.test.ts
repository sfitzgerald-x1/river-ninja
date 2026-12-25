// THE RING IN A DUEL (the user: "the sorceror needs a second attack"). A player who stands still gets the closing ring round his feet, also with the
// sorcerer whole on his screen; one who keeps moving gets the cage and the bolts, never a ring; and never more than two rings running.
import { describe, expect, it } from 'vitest';
import type { Action, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { SORCERER } from './spells';
import { arena, at, flat, solid, spawn, type Arena } from './testkit';

type Keys = { down?: Action[]; pressed?: Action[] };
/** `secs` of a duel, the player's eyes on him: the spells in their order, the rings as they were announced, and the hits by the ring. */
const duel = (from: number, secs: number, play: (t: number, w: Arena, ring: { at: Vec3; time: number } | null) => Keys, level: Level = flat(), y = 0) => {
  const w = arena([spawn(301, at(0, 0, 0), 0)], at(0, y, from), { level, yaw: Math.PI, maxHp: 500 });
  w.step();
  w.alertAll();
  const s = w.sorcerers[0];
  const spells: string[] = [];
  let ring: { at: Vec3; time: number } | null = null;
  let was = { fan: 0, ring: 0, cages: 0 };
  let caged = false; // (a cage counts as a fan too, as its last one leaves him: named once)
  for (let t = 0; t < secs; t += FIXED_DT) {
    const k = play(t, w, ring);
    w.step(scriptedInput(k.down ?? [], k.pressed ?? [], [], Math.atan2(s.pos.x - w.player.pos.x, s.pos.z - w.player.pos.z)));
    const c = { ...s.stats.casts, cages: s.stats.cages };
    if (c.cages > was.cages) {
      spells.push('cage');
      caged = true;
    }
    if (c.fan > was.fan) {
      if (!caged) spells.push('fan');
      caged = false;
    }
    if (c.ring > was.ring) spells.push('ring');
    was = c;
    const tell = w.events('groundTell', (e) => e.kind === 'fireRing').at(-1);
    ring = tell ? { at: tell.p.a as Vec3, time: tell.time } : null;
  }
  return { w, spells, rings: w.events('groundTell', (e) => e.kind === 'fireRing') };
};

it('who stands still gets rings and bolts, never more than two rings running, each ring round his feet', () => {
  for (const from of [8, 10, 12]) {
    const r = duel(from, 40, () => ({}));
    const row = r.spells.join(' ');
    console.log(`[ring] stands still ${from} m from him, 40 s: ${row}`);
    expect(r.spells.filter((q) => q === 'ring').length).toBeGreaterThan(3);
    expect(r.spells.filter((q) => q === 'fan').length).toBeGreaterThan(1);
    expect(row).not.toContain('ring ring ring');
    // (a ring that hits pushes him: wherever he then stands)
    for (const e of r.rings) expect(e.p.dangerStart as number).toBeGreaterThanOrEqual(SORCERER.charge - 1e-6);
  }
});

it('hopping on the spot is standing still; who keeps moving in his sight gets the cage and the bolts, never a ring', () => {
  const hops = duel(10, 30, (t) => ({ pressed: t % 1.2 < FIXED_DT ? ['jump'] : [], down: ['jump'] }));
  const turns = duel(10, 30, (t) => ({ down: [t % 2 < 1 ? 'left' : 'right'] }));
  const round = duel(10, 30, () => ({ down: ['left'] }));
  const count = (q: { spells: string[] }, k: string) => q.spells.filter((s) => s === k).length;
  const row = (q: { spells: string[] }) => `${count(q, 'ring')} rings, ${count(q, 'fan')} fans, ${count(q, 'cage')} cages`;
  console.log(`[ring] 30 s: hops ${row(hops)}; turns every second ${row(turns)}; goes round him ${row(round)}`);
  expect(count(hops, 'ring')).toBeGreaterThan(1);
  expect(count(hops, 'cage')).toBe(0);
  for (const q of [turns, round]) {
    expect(count(q, 'ring')).toBe(0);
    expect(count(q, 'cage')).toBeGreaterThan(0);
    expect(count(q, 'fan')).toBeGreaterThan(1);
    expect(q.spells.join(' ')).not.toContain('cage cage');
  }
});

it('who answers it is not touched: 0.35 s after the mark he runs or rolls out, any way he likes', () => {
  for (const how of ['runs', 'rolls'] as const) for (const dir of ['left', 'right', 'back', 'forward'] as const) {
    let [rings, hits] = [0, 0];
    for (const from of [8, 10, 12]) {
      let rolled = -1;
      const { w, rings: told } = duel(from, 30, (_t, a, ring) => {
        const since = ring ? a.sim.time - ring.time : Infinity;
        if (!ring || since < 0.35 || since > 1.8 || distXZ(a.player.pos, ring.at) > 3.2) return {};
        if (how === 'rolls' && rolled !== ring.time) return (rolled = ring.time), { down: [dir], pressed: ['dodge'] };
        return { down: [dir] };
      });
      const lit = w.events('groundTellLit');
      rings += told.filter((e) => lit.some((l) => l.p.tellId === e.p.tellId)).length;
      // (by the ring itself: while it closes; the bolts of his other casts he does not answer here)
      hits += w.events('playerDamaged').filter((h) => lit.some((l) => h.time >= l.time && h.time <= l.time + SORCERER.ring.closeTime + FIXED_DT)).length;
    }
    console.log(`[ring] ${how} out of it, ${dir}: ${hits} hits of ${rings} rings`);
    expect(rings).toBeGreaterThan(3);
    expect(hits).toBe(0);
  }
});

it('on planks, where no ring can burn, he throws the bolts at one who stands as well', () => {
  const planks = flat({ solids: [solid(box3(-0.7, 0, 9.3, 0.7, 5.0, 10.7))] });
  const r = duel(10, 25, () => ({}), planks, 5.0);
  expect(r.rings).toHaveLength(0);
  expect(r.spells.filter((q) => q === 'fan').length).toBeGreaterThan(3);
});

// (the review: he remembered where a player had stood before he died, and met him with a ring 0.43 s after he was back)
describe('standing begins anew', () => {
  const stands = (w: Arena) => scriptedInput([], [], [], Math.atan2(w.sorcerers[0].pos.x - w.player.pos.x, w.sorcerers[0].pos.z - w.player.pos.z));
  const shut = solid(box3(-6, 0, 4, 6, 9, 4.4));
  for (const [name, happens, secs] of [
    ['after a death on the same spot', (w: Arena) => (w.sim.events.emit('playerDied', { pos: { ...w.player.pos } }), w.sim.events.emit('playerRespawn', { pos: { ...w.player.pos } } as never), w.alertAll()), 0],
    ['after a hazard has put him back on the same spot', (w: Arena) => void (w.player as unknown as { hazardReturns: number }).hazardReturns++, 0],
    ['after half a second behind something solid', (w: Arena) => w.sim.physics.setDynamicSolids([shut]), 0.5],
  ] as [string, (w: Arena) => void, number][])
    it(`${name}: no ring begins sooner than ${SORCERER.ringFor.still} s after it`, () => {
      let [soonest, rings] = [Infinity, 0];
      for (let k = 0; k < 20; k++) {
        const w = arena([spawn(301, at(0, 0, 0), 0)], at(0, 0, 10), { level: flat(), yaw: Math.PI, maxHp: 500 });
        w.step();
        w.alertAll();
        for (let t = 0; t < 4 + k * 0.21; t += FIXED_DT) w.step(stands(w));
        happens(w);
        for (let t = 0; t < secs; t += FIXED_DT) w.step(stands(w));
        if (secs) w.sim.physics.setDynamicSolids([]);
        const from = w.sim.time;
        for (let t = 0; t < 12; t += FIXED_DT) w.step(stands(w));
        const first = w.events('groundTell', (e) => e.kind === 'fireRing').find((e) => e.time > from + 1e-9);
        if (first) (soonest = Math.min(soonest, first.time - from)), rings++;
      }
      console.log(`[ring] ${name}: 20 moments, a ring followed in ${rings}, the soonest ${soonest.toFixed(2)} s after it`);
      expect(rings).toBeGreaterThan(10);
      expect(soonest).toBeGreaterThanOrEqual(SORCERER.ringFor.still - 1e-6);
    });
});
