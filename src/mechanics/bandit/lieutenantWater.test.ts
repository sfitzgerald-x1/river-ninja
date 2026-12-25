// THE LIEUTENANT AND WATER HIS LEGS REFUSE (a 'deepWater' zone), a player who stands 1.3 m up behind it and throws as his hand refills:
// the Mechanics Lead's two tables. MEASURE=1: 20 runs a row, printed; else 6.
//   deep water he cannot cross: his guard is down for about 4 s of the 20 at the median, and he loses at most 32;
//   ponds he CAN walk round: KNOWN GAP, accepted by name: from about 12 m width he stands guard instead of walking round. It ends when
//   he asks for a way on foot before he guards.
import { describe, expect, it, vi } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { box3, distXZ, Rng, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { at, flatLevel, setupReal, spawn, zone } from './testkit';
const fine = (h: (x: number, z: number) => number) => ({ ...flatLevel(), terrain: terrainFromFn(-30, -30, 0.25, 241, 241, h) });
const FULL = !!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.MEASURE;
type Bare = { pos: Vec3; siege: unknown; receiveHit(h: HitInfo, c: unknown): { applied: boolean }; notice(c: unknown, at: Vec3, why: string): void; view(): { guard?: string } };
const shore = fine((_x, z) => Math.max(0, Math.min(1.3, 1.3 - 0.84 * (z - 1))));
const med = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
/** one run; half: the pond's half width (90: the whole shore, and past the ends of the map, or his men's maps lead him round it) */
function run(seed: number, span: number, half: number, throws: boolean, withMan = false) {
  const rng = new Rng(7001 + seed * 97), sx = rng.range(-4, 4), sz = rng.range(5, 10), first = rng.range(0, 1.5), phase = rng.range(0, 2), px = rng.range(-1, 1);
  const w = setupReal([spawn(900, at(sx, 0, sz), Math.PI, {}, 'lieutenant'), ...(withMan ? [spawn(901, at(sx + 2, 0, sz), Math.PI)] : [])], at(px, 1.3, 0.8), { ...shore, zones: [zone('deepWater', box3(-half, -2, 1.6, half, 1.2, 2.6))] }, 0, { check: false, autoRespawn: false });
  const l = w.sim.actors.find((a) => a.id === 900) as unknown as Bare;
  const man = w.sim.actors.find((a) => a.id === 901) as unknown as { keepOutOfLine(...a: unknown[]): void } | undefined, cover = man && vi.spyOn(man, 'keepOutOfLine');
  w.step(); l.notice(w.ctx(), { ...w.player.pos }, 'group');
  let ammo = 3, refill = 0, next = first, landed = 0, down = 0, there = -1, up = false;
  for (let i = 0; i < 20 * 60; i++) {
    const t = i / 60, leg = span / 3.5, k = leg ? Math.abs((((t / leg + phase) % 2) + 2) % 2 - 1) : 0;
    Object.assign(w.player.pos, at(px + (leg ? span * (1 - k) - span / 2 : 0), 1.3, 0.8)); Object.assign(w.player.vel, at(0, 0, 0)); (w.player as unknown as { health: { hp: number } }).health.hp = 4;
    if (ammo < 3 && (refill += 1 / 60) >= 2.5) { ammo++; refill = 0; }
    if (throws && ammo > 0 && t >= next && there < 0) {
      ammo--; next = t + 0.3;
      if (l.receiveHit({ kind: 'shuriken', damage: 0.001, attackerId: w.player.id, pos: { ...l.pos }, knockback: at(0, 0, 0), heavy: false, thrownFrom: { x: w.player.pos.x, y: 2.5, z: 0.8 } } as HitInfo, w.ctx()).applied) landed++;
    }
    w.step();
    if (l.view().guard !== 'deflect') down++;
    if (l.siege) up = true;
    if (there < 0 && distXZ(l.pos, w.player.pos) < 2.6 && w.player.pos.y - l.pos.y <= 1) there = t;
  }
  return { down: down / 60, lost: landed * 8, there, up, covered: (cover?.mock.calls.length ?? 0) / 60 };
}
const seeds = Array.from({ length: FULL ? 20 : 6 }, (_, n) => n);
describe('the lieutenant and water his legs refuse', () => {
  it.each([0, 1, 2.1, 3])('deep water he cannot cross, a thrower pacing %f m: he does not stand open', (span) => {
    const r = seeds.map((n) => run(n, span, 90, true));
    const over = r.filter((q) => q.lost > 32).length;
    if (FULL) console.log(`[deep] pacing ${span} m: guard down median ${med(r.map((q) => q.down)).toFixed(1)} s, most ${Math.max(...r.map((q) => q.down)).toFixed(1)} | health lost median ${med(r.map((q) => q.lost))}, most ${Math.max(...r.map((q) => q.lost))}, over 32 in ${over} of ${r.length}`);
    expect(med(r.map((q) => q.down)), 's of 20 without his guard, median').toBeLessThanOrEqual(4.5);
    expect(over, 'runs over 32 lost').toBeLessThanOrEqual(FULL ? 2 : 0);
  }, 600_000);
  // (#643, found by its reader: nobody here has the field `letGo`. This rule is every lieutenant's and his men's by the captain's word: on main 6e5b33ca, before it, his guard
  //  was down for 20 of the 20 s at the median and his man never took cover)
  it('with one of his men beside him, neither with a border, the thrower pacing 2.1 m: he guards, and his man takes cover with him', () => {
    const r = seeds.map((n) => run(n, 2.1, 90, true, true));
    console.log(`[deep, a man beside him] guard down ${r.map((q) => q.down.toFixed(1)).join(' ')} s, the man in cover ${r.map((q) => q.covered.toFixed(1)).join(' ')} s of 20`);
    expect(med(r.map((q) => q.down)), 's of 20 without his guard, median').toBeLessThanOrEqual(4.5);
    for (const q of r) expect(q.covered, 's of 20 his man is in cover').toBeGreaterThan(10);
  }, 600_000);
  it.each([false, true])('a pond 4 m wide: he walks round it (thrown at: %s)', (throws) => {
    const r = seeds.map((n) => run(n, 0, 2, throws));
    expect(r.filter((q) => q.there >= 0).length).toBeGreaterThanOrEqual(r.length - (FULL ? 2 : 1));
  }, 600_000);
  it.skipIf(!FULL).each([false, true])('ponds up to 24 m wide, printed (thrown at: %s)', (throws) => {
    for (const half of [2, 4, 6, 9, 12]) {
      const r = seeds.map((n) => run(n, 0, half, throws)), g = r.filter((q) => q.there >= 0);
      console.log(`[pond] ${2 * half} m wide, ${throws ? 'thrown at' : 'no throws'}: reaches him ${g.length} of ${r.length}, median ${g.length ? med(g.map((q) => q.there)).toFixed(1) : '-'} s | a stand-off in ${r.filter((q) => q.up).length}`);
    }
  }, 600_000);
});
