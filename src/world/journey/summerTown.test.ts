// The walled village, rough version (summerTown.ts): the switch changes nothing while off; on, the ring has no gap, its boxes
// keep the slide-off rule's width, the grate stands in the river, both gateways are open to a body, and nobody walks, wades
// or swims round it. The real player's tries (jumps, wall runs, abilities) are the Movement Audit's.
import { afterEach, describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../ascent/journey';
import { lateBlockProblems } from './lateOrder';
import { SUMMER_TOWN, SUMMER_TOWN_ON, TOWN_TOWERS, type TownGate } from './summerTown';

const build = (on: boolean, seed = 1, shut: TownGate[] = []): Level => {
  SUMMER_TOWN_ON.on = on;
  SUMMER_TOWN.shut.clear();
  for (const g of shut) SUMMER_TOWN.shut.add(g);
  return buildJourney(seed);
};
afterEach(() => { SUMMER_TOWN_ON.on = false; SUMMER_TOWN.shut.clear(); });
const town = (l: Level): Solid[] => l.solids.filter((s) => s.tag?.startsWith('town-') || (s.group === undefined && (s.tag === 'bridge-step' || (s.tag === 'bridge' && s.box.min.x === SUMMER_TOWN.bridge.x0))));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Where a walker, wader or swimmer gets from `start`: a 0.5 m flood over the real physics (step ≤ 0.45 m up, any drop),
 *  each cell at every height he comes to (the river's bed under a bridge, and its deck). */
function reach(level: Level, start: [number, number]): (x: number, z: number) => boolean {
  const ph = new PhysicsWorld(level);
  const X0 = -100, Z0 = -20, C = 0.5, W = 380, H = 380;
  const ys = new Map<number, number[]>();
  const add = (k: number, y: number) => { const v = ys.get(k); if (v?.some((q) => Math.abs(q - y) < 0.6)) return false; if (v) v.push(y); else ys.set(k, [y]); return true; };
  const feet = (x: number, z: number, from: number) => {
    const g = ph.groundHeight(x, z, from + 0.45);
    const w = ph.waterAt(x, z);
    return { y: w && w.surfaceY - 0.8 > g.y ? w.surfaceY - 0.8 : g.y, walk: !!g.solid || ph.terrain.normal(x, z).y >= Math.cos((50 * Math.PI) / 180) || !!w };
  };
  const i0 = Math.round((start[0] - X0) / C), j0 = Math.round((start[1] - Z0) / C);
  const q: [number, number][] = [[j0 * W + i0, ph.groundHeight(start[0], start[1], 60).y]];
  add(...q[0]);
  while (q.length) {
    const [k, y] = q.pop()!;
    const i = k % W, j = (k - i) / W;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const I = i + a, J = j + b, K = J * W + I;
      if (I < 0 || J < 0 || I >= W || J >= H) continue;
      const x = X0 + I * C, z = Z0 + J * C;
      const f = feet(x, z, y);
      if (!f.walk || f.y > y + 0.45 || ys.get(K)?.some((v) => Math.abs(v - f.y) < 0.6)) continue;
      const lift = Math.max(f.y, y) + 0.46; // (from a step above the feet: the next stair tread is no wall)
      if (!ph.isFree(box3(x - 0.3, lift, z - 0.3, x + 0.3, lift + 1.2, z + 0.3))) continue;
      add(K, f.y);
      q.push([K, f.y]);
    }
  }
  return (x, z) => ys.has(Math.round((z - Z0) / C) * W + Math.round((x - X0) / C));
}
const START: [number, number] = [-29, 0];
const VILLAGE: [number, number] = [24, 96];
const OUT: [number, number] = [-28, 152.5];

describe('the walled village (rough version)', () => {
  it('off: the level is what it was — nothing of the town, and the same with the switch flipped back', () => {
    const a = build(false);
    expect(a.solids.some((s) => s.tag?.startsWith('town-'))).toBe(false);
    build(true);
    expect(same(build(false), a)).toBe(true);
  }, 120_000);

  it('on: appended as one late block; every solid that stays keeps its id and box', () => {
    const a = build(false);
    const b = build(true);
    const mine = b.solids.filter((s) => s.id > Math.max(...a.solids.map((q) => q.id)));
    expect(lateBlockProblems(b, mine)).toEqual([]);
    const was = new Map(a.solids.map((s) => [s.id, s]));
    for (const s of b.solids) if (was.has(s.id)) expect(same(s, was.get(s.id)), `solid ${s.id}`).toBe(true);
    const gone = a.solids.filter((s) => !b.solids.some((q) => q.id === s.id));
    expect(new Set(gone.map((s) => s.tag))).toEqual(new Set([...new Set(gone.map((s) => s.tag))].filter((t) => ['trunk', 'rock', 'outcrop'].includes(t ?? ''))));
    expect(b.spawns).toEqual(a.spawns);
    expect(b.checkpoints).toEqual(a.checkpoints);
  }, 120_000);

  it('every wall, tower, grate and gate piece sheds a body: slide-off tops, 1.5 m or less across', () => {
    const l = build(true, 1, ['main', 'exit']);
    const w = l.solids.filter((s) => s.tag?.startsWith('town-'));
    expect(w.length).toBeGreaterThan(30);
    for (const s of w) {
      expect(s.slideTop, `${s.tag} #${s.id}`).toBe(true);
      expect(Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z)).toBeLessThanOrEqual(1.5 + 1e-6);
    }
    expect(TOWN_TOWERS.length).toBe(7);
  }, 60_000);

  for (const seed of [1, 8]) {
    it(`seed ${seed}: the grate stands in the river from under its bed to the wall's top`, () => {
      const l = build(true, seed);
      const ph = new PhysicsWorld(l);
      const g = l.solids.find((s) => s.tag === 'town-grate')!;
      for (let x = -48.4; x <= -39.4; x += 0.5) {
        expect(ph.waterAt(x, 145.5), `water at ${x}`).toBeTruthy();
        expect(g.box.min.y).toBeLessThan(ph.terrain.height(x, 147) - 0.5);
      }
    }, 60_000);

    it(`seed ${seed}: under the main gate it is stone down into the river's bed, and with the bar shut there is no gap up to the wall's top`, () => {
      const l = build(true, seed, ['main']);
      const ph = new PhysicsWorld(l);
      const M = SUMMER_TOWN.main;
      for (let z = M.z0 - 1; z <= M.z1 + 1; z += 0.1)
        for (let y = Math.min(ph.terrain.height(M.x - 0.5, z), ph.terrain.height(M.x + 0.5, z)) - 0.3; y < SUMMER_TOWN.top - 0.1; y += 0.1)
          expect(ph.isFree(box3(M.x - 0.5, y, z - 0.02, M.x + 0.5, y + 0.05, z + 0.02)), `a gap at z ${z.toFixed(1)}, y ${y.toFixed(1)}`).toBe(false);
    }, 120_000);

    it(`seed ${seed}: on foot, wading or swimming — shut, nobody gets in; the main gate lets him in, not out; both, through`, () => {
      const at = (shut: TownGate[], from = START) => { const r = reach(build(true, seed, shut), from); return { village: r(...VILLAGE), out: r(...OUT), start: r(...START) }; };
      expect(at(['main', 'exit'])).toEqual({ village: false, out: false, start: true });
      expect(at(['exit'])).toEqual({ village: true, out: false, start: true });
      expect(at([])).toEqual({ village: true, out: true, start: true });
      expect(at(['main', 'exit'], VILLAGE)).toEqual({ village: true, out: false, start: false });
    }, 240_000);
  }
  it('town pieces are found by the helper (tags are what the renderer reads)', () => {
    const t = new Set(town(build(true, 1, ['main', 'exit'])).map((s) => s.tag));
    for (const k of ['town-wall', 'town-tower', 'town-grate', 'town-gate-head', 'town-gate-bar', 'bridge', 'bridge-step']) expect(t.has(k), k).toBe(true);
  }, 60_000);
});
