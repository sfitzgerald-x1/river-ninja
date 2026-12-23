// THE RING IN A DUEL (the user: "the sorceror needs a second attack"). A player who stands still gets the closing ring round his feet, also with the
// sorcerer whole on his screen; one who moves gets the bolts; and never more than two rings running.
import { expect, it } from 'vitest';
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
  let was = { fan: 0, ring: 0 };
  for (let t = 0; t < secs; t += FIXED_DT) {
    const k = play(t, w, ring);
    w.step(scriptedInput(k.down ?? [], k.pressed ?? [], [], Math.atan2(s.pos.x - w.player.pos.x, s.pos.z - w.player.pos.z)));
    const c = s.stats.casts;
    if (c.fan > was.fan) spells.push('fan');
    if (c.ring > was.ring) spells.push('ring');
    was = { ...c };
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

it('hopping on the spot is standing still; who keeps moving in his sight gets the bolts alone', () => {
  const hops = duel(10, 30, (t) => ({ pressed: t % 1.2 < FIXED_DT ? ['jump'] : [], down: ['jump'] }));
  const turns = duel(10, 30, (t) => ({ down: [t % 2 < 1 ? 'left' : 'right'] }));
  const round = duel(10, 30, () => ({ down: ['left'] }));
  const count = (q: { spells: string[] }, k: string) => q.spells.filter((s) => s === k).length;
  console.log(`[ring] 30 s: hops ${count(hops, 'ring')} rings ${count(hops, 'fan')} fans; turns every second ${count(turns, 'ring')} / ${count(turns, 'fan')}; goes round him ${count(round, 'ring')} / ${count(round, 'fan')}`);
  expect(count(hops, 'ring')).toBeGreaterThan(1);
  for (const q of [turns, round]) {
    expect(count(q, 'ring')).toBe(0);
    expect(count(q, 'fan')).toBeGreaterThan(4);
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
  const planks = flat({ solids: [solid(box3(-30, 0, -30, 30, 0.4, 30))] });
  const r = duel(10, 25, () => ({}), planks, 0.4);
  expect(r.rings).toHaveLength(0);
  expect(r.spells.filter((q) => q === 'fan').length).toBeGreaterThan(3);
});
