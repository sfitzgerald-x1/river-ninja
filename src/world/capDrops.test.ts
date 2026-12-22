// THE SHARED DROP TEST ITSELF (`capDrops`): it passes a stone that slides him off, and it fails where he can stay, and where nothing is tested.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../core/contract';
import { box3 } from '../core/math';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { makeTestLevel } from '../core/testLevel';
import { capDrops, type DropOptions, farOnGround, realPlayer } from './realTries.testkit';

const T = 300_000;
function world(solids: Solid[], ground: (x: number, z: number) => number = () => 0): Sim {
  const l = makeTestLevel();
  return new Sim(Object.assign(l, { terrain: terrainFromFn(-60, -60, 2, 61, 61, ground), rivers: [], zones: [], checkpoints: [], forts: [], decor: [], barredGates: [], spawns: { ...l.spawns, enemies: [] }, solids }) as Level);
}
const wall = (id: number, x0: number, x1: number, y: number, top: number): Solid => ({ id, box: box3(x0, y, 0, x1, top, 1), material: 'stone', tag: 'test' });
/** a wall 4 m high whose last 0.3 m is one piece, or two of unlike height */
const stones = (slide: boolean, tops: [number, number] = [4, 4]): Solid[] => [
  wall(1, -4, 4, 0, 3.7),
  { ...wall(2, -4, 0, 3.7, tops[0]), ...(slide ? { slideTop: true } : {}) },
  { ...wall(3, 0, 4, 3.7, tops[1]), ...(slide ? { slideTop: true } : {}) },
];
const run = (s: Solid[], grid?: number) => {
  const sim = world(s);
  return capDrops(sim, realPlayer(sim).p, s.slice(1).map((q) => q.box), 5, (q) => q.y > 3, grid ? { grid } : {});
};

describe('capDrops', () => {
  it('a flagged top: he touches it every time, gets his double jump, and never stays', () => {
    const r = run(stones(true), 1.2);
    console.log(`CAPDROPS flagged: ${r.touched} of ${r.drops} touched, ${r.doubles} double jumps, at rest at y ${r.rest.y.toFixed(2)}, ${r.faults.length} faults`);
    expect(r.faults).toEqual([]);
    expect(r.touched).toBeGreaterThan(r.drops * 0.9);
    expect(r.doubles).toBeGreaterThan(r.moves / 3);
    expect(r.rest.y).toBeLessThan(0.1);
    expect(r.footholds).toEqual([]);
    expect(r.rescued).toBe(0);
  }, T);
  it('the same top without its flag fails', () => {
    const r = run(stones(false), 1.2);
    console.log(`CAPDROPS bare: ${r.faults.length} faults of ${r.drops}, ${r.touched} touched`);
    expect(r.faults.length).toBeGreaterThan(r.drops / 4);
    expect(r.faults.some((f) => /a REST at .* on his feet for 180 ticks and more/.test(f))).toBe(true); // (he stands there for good)
    expect(r.footholds.some((q) => q.refund === 'double jump and dash')).toBe(true); // (and gets back what he had spent)
    console.log(`CAPDROPS bare: ${r.footholds.length} footholds, ${r.footholds.filter((q) => q.rest).length} of them rests; the shortest ${Math.min(...r.footholds.map((q) => q.ticks))} ticks`);
    // (he lands on it, but nothing sheds him: that is no touch of a slide-off top)
    expect(r.touched).toBe(0);
    expect(r.rest.y).toBeGreaterThan(3.9);
  }, T);
  it('a WIDE top, whose middle has no way off near enough: the game puts him back; that passes only unhurt, where he came from, and named as wide', () => {
    const s: Solid[] = [{ id: 1, box: box3(-10, 0, 0, 10, 4, 20), material: 'stone', tag: 'test', slideTop: true }];
    const at = (back?: DropOptions['back'], hurt = false) => {
      const sim = world(s), { p } = realPlayer(sim);
      if (hurt) sim.events.on('playerReturned', () => { p.health.hp -= 1; p.health.max = 99; });
      if (hurt) p.health.hp = p.health.max = 99;
      return capDrops(sim, p, s.map((q) => q.box), 1, (q) => q.y > 3, { grid: 5, ...(back ? { back } : {}) });
    };
    const from = { x: 0, y: 0, z: -12 }, home = (q: { x: number; z: number }) => Math.hypot(q.x, q.z + 12) < 3;
    const [plain, wide, unnamed, wrong] = [at(), at({ from, ok: home, wide: 'a test' }), at({ from, ok: home }), at({ from, ok: () => false, wide: 'a test' })];
    console.log(`CAPDROPS wide: ${wide.touched} of ${wide.drops} touched, ${wide.rescued} put back at ${[...wide.backAt].map(([k, n]) => `${k} × ${n}`).join(', ')}, stuck for at most ${wide.longest} ticks, ${wide.faults.length} faults; no side given ${plain.faults.length}; not named ${unnamed.faults.length}; back in the wrong place ${wrong.faults.length}`);
    expect(wide.faults).toEqual([]);
    expect(wide.rescued).toBeGreaterThan(wide.drops / 10);
    expect(wide.longest).toBeGreaterThan(10); // (ticks: how long he was held is really measured)
    expect(wide.pieces.map((q) => [q.drops, q.returns])).toEqual([[wide.drops, wide.rescued]]);
    expect(plain.faults.length).toBeGreaterThan(5);
    expect(unnamed.faults.length).toBe(1);
    expect(unnamed.faults[0]).toMatch(/at most one in ten/);
    expect(wrong.faults.length).toBe(wide.rescued);
    // (and one that costs him health is told)
    const hurt = at({ from, ok: home, wide: 'a test' }, true);
    expect(hurt.faults.filter((f) => f.endsWith(': hurt')).length).toBeGreaterThan(5);
  }, T);
  it('a zone that gives him back (deepWater over closed ground): the side he comes back to is judged there too', () => {
    const s: Solid[] = [{ id: 1, box: box3(-0.7, 0, 0, 0.7, 6, 3), material: 'stone', tag: 'test', slideTop: true }];
    const at = (right: boolean) => {
      const sim = world(s);
      sim.level.zones.push({ id: 1, kind: 'deepWater', box: box3(-20, -1, -5, 20, 2, 20) });
      return capDrops(sim, realPlayer(sim).p, [s[0].box], 1, (q) => q.y > 5, { back: { from: { x: 0, y: 0, z: -14 }, ok: (q) => right === q.z < -8 } });
    };
    const [good, wrong] = [at(true), at(false)];
    console.log(`CAPDROPS a zone's return: ${good.faults.length} faults; judged the wrong side ${wrong.faults.length}: ${wrong.faults[0] ?? ''}`);
    expect(good.faults).toEqual([]);
    expect(wrong.faults.filter((f) => f.includes('a zone (water)')).length).toBeGreaterThan(3);
  }, T);
  it('a cliff close behind the stone: no arrival starts up on it (he would only stand there and never come near the stone)', () => {
    // the stone ends 0.6 m before a cliff 80 m high: an arrival at 10 m/s comes from 0.9 m behind it, and would start on the cliff's top. (The slot
    // between the two holds him: he is given back, which is not this row's matter)
    const s: Solid[] = [{ id: 1, box: box3(-0.7, 0, -5, 0.7, 6, -0.6), material: 'stone', tag: 'test', slideTop: true }];
    const sim = world(s, (_x, z) => (z <= 0 ? 0 : Math.min(80, 40 * z)));
    const r = capDrops(sim, realPlayer(sim).p, [s[0].box], 4, (q) => q.y > 5.5, { grid: 1, back: { from: { x: 0, y: 0, z: -14 }, ok: () => true, wide: 'a slot beside it' } });
    console.log(`CAPDROPS a cliff behind it: ${r.drops} drops, ${r.unplaced} without a start of their own, ${r.touched} touched, ${r.faults.length} faults: ${r.faults[0] ?? ''}`);
    expect(r.unplaced).toBeGreaterThan(0);
    expect(r.drops).toBeGreaterThan(20);
    expect(r.faults).toEqual([]);
  }, T);
  it('a plain wall beside the stone, its edge within his reach from up there but not from the ground: the hold is found with `back` and without', () => {
    const s: Solid[] = [
      { id: 1, box: box3(-0.7, 0, 0, 0.7, 8, 3), material: 'stone', tag: 'test', slideTop: true },
      { id: 2, box: box3(-3, 0, 3, 3, 10.5, 5), material: 'stone', tag: 'test' },
    ];
    const at = (back?: DropOptions['back']) => { const sim = world(s); return capDrops(sim, realPlayer(sim).p, [s[0].box], 4, (q) => q.y > 8.05, { ...(back ? { back } : {}) }); };
    const [plain, from] = [at(), at({ from: { x: 0, y: 0, z: -12 }, ok: () => true, wide: 'a test' })];
    console.log(`CAPDROPS a hold beside it: ${plain.footholds.length} footholds without back, ${from.footholds.length} with it (of ${plain.drops})`);
    expect(plain.footholds.length).toBeGreaterThan(0);
    expect(from.footholds.length).toBeGreaterThan(0);
  }, T);
  it('beside a higher stone he starts clear of that one too, never set down on it (World Terrain: the joint of #1057 and #1269)', () => {
    const S = (id: number, b: Solid['box']): Solid => ({ id, box: b, material: 'stone', tag: 'test', slideTop: true });
    const s = [S(1, box3(-0.7, 0, 0, 0.7, 4, 2)), S(2, box3(-0.7, 0, 2, 0.7, 4.57, 4))], sim = world(s);
    const r = capDrops(sim, realPlayer(sim).p, s.map((q) => q.box), 1, (q) => q.y > 3, { grid: 0.6 });
    console.log(`CAPDROPS two heights: ${r.drops} drops, ${r.unplaced} without a clear start, ${r.touched} touched, started at least ${r.clearance.toFixed(2)} m clear, ${r.faults.length} faults: ${r.faults.slice(0, 3).join(' | ')}`);
    expect(r.clearance).toBeGreaterThan(1.19);
    expect(r.unplaced).toBe(0);
    expect(r.faults).toEqual([]);
  }, T);
  it('every stone itself (Sol on #503): one he never lands on is told by name, or named by the row with the reason; a blocked middle is no excuse', () => {
    // two stones side by side, level; over the second a slab: over all of it, over its middle only, or over none
    const two: Solid[] = [wall(1, -4, 0, 0, 4), wall(2, 0, 4, 0, 4)].map((q) => ({ ...q, slideTop: true }));
    const at = (slab: [number, number] | null, o: DropOptions = {}) => {
      const sim = world([...two, ...(slab ? [{ id: 3, box: box3(slab[0], 4.5, -3, slab[1], 9, 4), material: 'stone' as const, tag: 'slab' }] : [])]);
      return capDrops(sim, realPlayer(sim).p, two.map((q) => q.box), 2, (q) => q.y > 3.9, o);
    };
    const told = (r: ReturnType<typeof capDrops>) => r.faults.filter((f) => f.includes('no drop landed on it itself'));
    const [free, mid, all] = [at(null), at([1.2, 2.8]), at([-0.6, 5])];
    console.log(`CAPDROPS each stone: free ${free.pieces.map((q) => q.hits)}, its middle blocked ${mid.pieces.map((q) => q.hits)}, all of it ${all.pieces.map((q) => q.hits)}: ${told(all)[0] ?? ''}; off the first by ${JSON.stringify(free.pieces[0].sides)}`);
    expect([told(free), told(mid)]).toEqual([[], []]);
    expect(mid.pieces[1].hits).toBeGreaterThan(0);
    expect(told(all).length).toBe(1);
    expect(told(all)[0]).toContain('x 0.00…4.00');
    const why = [{ at: { x: 2, z: 0.5 }, why: 'a slab lies over it' }];
    expect(told(at([-0.6, 5], { covered: why }))).toEqual([]);
    expect(at([-0.6, 5], { covered: why }).covered[0]).toContain('a slab lies over it');
    expect(at(null, { covered: why }).faults.some((f) => f.includes('named as covered'))).toBe(true);
    // (and he comes off a wall 1 m thick to both of its sides)
    expect(free.pieces[0].sides['z-']).toBeGreaterThan(0);
    expect(free.pieces[0].sides['z+']).toBeGreaterThan(0);
  }, T);
  it('stuck far from every stone, on bare ground: not the stone’s; beside it, or beside another piece out there, it is', () => {
    const sim = world([...stones(true), { id: 9, box: box3(20, 0, 20, 21, 5, 21), material: 'stone', tag: 'test' }]), caps = [stones(true)[1].box];
    const far = (x: number, z: number) => farOnGround(sim, { x, y: 0, z }, caps);
    expect([far(12, 12), far(0, 2.5), far(19.7, 20.5)]).toEqual([true, false, false]);
  });
  it('a stone he cannot reach from above fails: nothing was tested', () => {
    const s = [...stones(true), { ...wall(4, -5, 5, 4.5, 5), box: box3(-5, 4.5, -1, 5, 5, 2) }];
    const sim = world(s);
    const r = capDrops(sim, realPlayer(sim).p, s.slice(1, 3).map((q) => q.box), 1, (q) => q.y > 3 && q.y < 4.5);
    expect(r.faults.some((f) => f.startsWith('no touch'))).toBe(true);
  }, T);
});
