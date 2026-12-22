// THE STRETCH AND DENSE GROWTH (`Level.growths`, #507): the lead's rule (2026-12-22): a growth is ground, so every point of it goes with
// the ground it stands on; and "rigidly moved" is not enough — after the stretch it must still FOLLOW ITS TRAIL. No growth is
// authored beyond the first cut yet, so these are laid on the real journey's own paths before the stretch runs: one on each side of the
// cuts, one across the first, one across them all, each with an outline that crosses a cut at a slant and clearings lying on one.
// Depth is worked out here from the contract's words, not by the game's code; and the game's own reader (shared/growth.ts) must say the
// same of the stretched level. Seeds 1-3; 1-12 in the long form.
import { describe, expect, it } from 'vitest';
import type { Growth, Level } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { parsePrebuilt, prebuiltJson } from '../game/prebuiltLevel';
import { denseDepth } from '../mechanics/shared/growth';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { dzOf, JOURNEY_STRETCH, STRETCH_OF, stretchJourney } from './stretch';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const T = 1_200_000;
type XZ = { x: number; z: number };

const seg = (p: XZ, a: XZ, b: XZ) => {
  const [ex, ez] = [b.x - a.x, b.z - a.z];
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(a.x + t * ex - p.x, a.z + t * ez - p.z);
};
/** the contract's depth: 0 outside the outline, on a trail (≤ trailHalf) or in a clearing; else the least distance to any of them, ≤ 4 */
function depth(L: Level, g: Growth, p: XZ): number {
  let inside = false;
  let d = 4;
  g.bounds.forEach((a, i) => {
    const b = g.bounds[(i + 1) % g.bounds.length];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    d = Math.min(d, seg(p, a, b));
  });
  if (!inside) return 0;
  for (const id of g.trails) {
    const hit = L.paths!.filter((q) => q.id === id);
    expect(hit.length, `trail ${id} names one path`).toBe(1);
    for (let i = 1; i < hit[0].points.length; i++) d = Math.min(d, seg(p, hit[0].points[i - 1], hit[0].points[i]) - (g.trailHalf ?? 2.5));
  }
  for (const c of g.clearings ?? []) d = Math.min(d, Math.hypot(p.x - c.pos.x, p.z - c.pos.z) - c.radius);
  return Math.max(0, d);
}

/** an outline 14 m or more round the path, its sides slanted so that no edge crosses a cut square */
function growthOn(L: Level, id: number, path: string): Growth {
  const pts = L.paths!.find((q) => q.id === path)!.points;
  const [x0, x1] = [Math.min(...pts.map((q) => q.x)) - 14, Math.max(...pts.map((q) => q.x)) + 14];
  const [z0, z1] = [Math.min(...pts.map((q) => q.z)) - 14, Math.max(...pts.map((q) => q.z)) + 14];
  return { id, bounds: [{ x: x0 - 9, z: z0 }, { x: x1, z: z0 }, { x: x1 + 11, z: z1 }, { x: x0, z: z1 }], trails: [path] };
}

describe('the stretch carries dense growth with its ground', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}: it still follows its trail, on both sides of every cut and through the ground put in`, () => {
      const was = JOURNEY_STRETCH.on;
      JOURNEY_STRETCH.on = false;
      let old: Level;
      try {
        old = buildJourney(seed);
      } finally {
        JOURNEY_STRETCH.on = was;
      }
      expect('growths' in old, 'none is authored: no field').toBe(false);
      const cuts = JOURNEY_STRETCH.cuts;
      const zs = (p: { points: XZ[] }) => [Math.min(...p.points.map((q) => q.z)), Math.max(...p.points.map((q) => q.z))];
      const once = old.paths!.filter((p) => p.points.length > 1 && old.paths!.filter((q) => q.id === p.id).length === 1 && zs(p)[1] - zs(p)[0] > 12);
      const south = once.find((p) => zs(p)[1] < cuts[0].z - 40)!;
      const over = cuts.map((c) => once.find((p) => zs(p)[0] < c.z - 2 && zs(p)[1] > c.z + 2));
      const north = [...once].reverse().find((p) => zs(p)[0] > cuts[cuts.length - 1].z + 20)!;
      expect(south && north && over.some(Boolean), 'paths to lay them on').toBeTruthy();
      const L = structuredClone(old);
      const growths: Growth[] = [];
      for (const p of [south, ...over, north]) if (p && !growths.some((g) => g.trails[0] === p.id)) growths.push(growthOn(old, growths.length + 1, p.id));
      // one over every cut, all those trails in it; and a clearing on each cut, off the trail, in each growth that lies over it
      const all = growths.flatMap((g) => g.trails);
      const xs = growths.flatMap((g) => g.bounds.map((q) => q.x));
      growths.push({ id: 99, bounds: [{ x: Math.min(...xs) - 20, z: cuts[0].z - 60 }, { x: Math.max(...xs) + 20, z: cuts[0].z - 50 }, { x: Math.max(...xs) + 32, z: cuts[cuts.length - 1].z + 55 }, { x: Math.min(...xs) - 6, z: cuts[cuts.length - 1].z + 60 }], trails: all, trailHalf: 2, clearings: [] });
      for (const g of growths)
        for (const c of cuts) {
          const on = g.bounds.map((q) => q.z);
          if (Math.min(...on) < c.z - 8 && Math.max(...on) > c.z + 8) (g.clearings ??= []).push({ pos: { x: g.bounds[0].x + 16, y: 0, z: c.z + 1.5 }, radius: 5 });
        }
      const before = structuredClone(growths);
      L.growths = growths;
      const lv = stretchJourney(L);
      const rec = STRETCH_OF.get(lv)!;
      const D = (z: number) => dzOf(rec.cuts, z);
      const bad: string[] = [];
      const say = (m: string) => void (bad.length < 20 && bad.push(m));
      let trail = 0;
      let same = 0;
      let strip = 0;
      let clear = 0;
      let full = 0;
      for (const g0 of before) {
        const g = lv.growths!.find((q) => q.id === g0.id)!;
        // (1) nought at every half metre of each trail
        for (const id of g.trails) {
          const pts = lv.paths!.find((q) => q.id === id)!.points;
          for (let i = 1; i < pts.length; i++) {
            const n = Math.max(1, Math.ceil(Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z) * 2));
            for (let k = 0; k <= n; k++) {
              const p = { x: pts[i - 1].x + ((pts[i].x - pts[i - 1].x) * k) / n, z: pts[i - 1].z + ((pts[i].z - pts[i - 1].z) * k) / n };
              trail++;
              if (depth(lv, g, p) !== 0) say(`growth ${g.id}: ${depth(lv, g, p).toFixed(1)} m deep ON trail ${id} at (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
            }
          }
        }
        // (2) everywhere else as it was: a point more than its 4 m from any cut is exactly as deep where its ground went
        const [bx0, bx1] = [Math.min(...g0.bounds.map((q) => q.x)), Math.max(...g0.bounds.map((q) => q.x))];
        const [bz0, bz1] = [Math.min(...g0.bounds.map((q) => q.z)), Math.max(...g0.bounds.map((q) => q.z))];
        for (let x = bx0 - 2; x <= bx1 + 2; x += 3)
          for (let z = bz0 - 2; z <= bz1 + 2; z += 3) {
            if (rec.cuts.some((c) => Math.abs(z - c.z) < 4.01)) continue;
            const a = depth(old, g0, { x, z });
            const b = depth(lv, g, { x, z: z + D(z) });
            same++;
            if (a === 4) full++;
            if (Math.abs(a - b) > 1e-6) say(`growth ${g.id}: ${a.toFixed(2)} m deep at old (${x.toFixed(1)}, ${z.toFixed(1)}), ${b.toFixed(2)} after`);
          }
        // (3) the ground put in is the cut's own row carried north: the outline and the trail run straight through it
        for (const c of rec.cuts) {
          const z0 = c.z + D(c.z);
          for (let x = bx0 - 2; x <= bx1 + 2; x += 1) {
            const at = [0.35, 0.5, 0.65].map((f) => depth(lv, { ...g, clearings: [] }, { x, z: z0 + c.dz * f }));
            strip++;
            if (Math.max(...at) - Math.min(...at) > 1e-6) say(`growth ${g.id}: across the ground put in at ${c.z}, x ${x.toFixed(1)}: ${at.map((q) => q.toFixed(1)).join(' / ')} m deep`);
          }
        }
        // (4) every clearing clear wherever its ground went
        for (const c of g0.clearings ?? [])
          for (let r = 0; r < c.radius; r += 1)
            for (let k = 0; k < 24; k++) {
              const p = { x: c.pos.x + r * Math.cos((k * Math.PI) / 12), z: c.pos.z + r * Math.sin((k * Math.PI) / 12) };
              clear++;
              if (depth(lv, g, { x: p.x, z: p.z + D(p.z) }) !== 0) say(`growth ${g.id}: its clearing on the cut is not clear at old (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
            }
        // (5) a growth over a cut is NAMED there, and only such a one
        for (const c of rec.cuts) {
          const lies = [...g0.bounds.map((q) => q.z), ...(g0.clearings ?? []).flatMap((q) => [q.pos.z - q.radius, q.pos.z + q.radius])];
          const across = Math.min(...lies) < c.z && Math.max(...lies) > c.z;
          if (across !== !!c.growthsAcross?.includes(g0.id)) say(`growth ${g0.id}: ${across ? 'lies over' : 'does not lie over'} the cut at ${c.z}, and the record says otherwise`);
        }
      }
      // (6) THE GAME's READER agrees, on the stretched level: the deepest of them all, feet on the ground (no other dense ground in it)
      const alone = { ...lv, hunts: undefined, zones: [] } as Level;
      const physics = new PhysicsWorld(alone);
      let read = 0;
      let deep = 0;
      const big = lv.growths!.find((q) => q.id === 99)!.bounds;
      const [gx0, gx1, gz0, gz1] = [Math.min(...big.map((q) => q.x)), Math.max(...big.map((q) => q.x)), Math.min(...big.map((q) => q.z)), Math.max(...big.map((q) => q.z))];
      for (let x = gx0 + 0.3; x <= gx1; x += 4.7)
        for (let z = gz0 + 0.3; z <= gz1; z += 4.3) {
          const mine = Math.max(...lv.growths!.map((g) => depth(lv, g, { x, z })));
          const game = denseDepth({ level: alone, physics }, { x, y: physics.terrainHeight(x, z), z });
          read++;
          if (game > 2.5) deep++;
          if (Math.abs(mine - game) > 0.02) say(`the game reads ${game.toFixed(2)} m at (${x.toFixed(1)}, ${z.toFixed(1)}), the contract's words ${mine.toFixed(2)}`);
        }
      expect(Math.min(read, deep)).toBeGreaterThan(50);
      console.log(`STRETCH GROWTHS seed ${seed}: the game's reader asked at ${read} points, ${deep} of them deep; ${before.length} growths on ${all.join(', ')}; over the cuts: ${rec.cuts.map((c) => `${c.z}: ${c.growthsAcross?.join(' ') ?? 'none'}`).join('; ')}; checked ${trail} trail points, ${same} others (${full} at full depth), ${strip} columns of the ground put in, ${clear} in clearings; faults ${bad.length}`);
      expect(bad).toEqual([]);
      expect(Math.min(trail, strip, clear, full)).toBeGreaterThan(50);
      // the south one is untouched to the bit, and all of them survive the prebuilt copy
      expect(lv.growths![0]).toEqual(before[0]);
      expect((parsePrebuilt(prebuiltJson(lv)) as Level).growths).toEqual(lv.growths);
      // with the stretch off nothing moves
      JOURNEY_STRETCH.on = false;
      try {
        const same2 = structuredClone(old);
        same2.growths = structuredClone(before);
        expect(stretchJourney(same2).growths).toEqual(before);
      } finally {
        JOURNEY_STRETCH.on = was;
      }
    }, T);
});
