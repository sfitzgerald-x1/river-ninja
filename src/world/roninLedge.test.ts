// THE LEDGE OUTSIDE THE RONIN's FORT (`roninLedge.ts`), on the finished journey:
//  - NOWHERE TO STAND on it, every 0.25 m, from its south end to the rock beside the fall, but where the cap stone lies;
//  - THE REAL PLAYER, dropped along its whole length, base kit: he never comes to rest up there;
//  - THE ROCK west of the fall is whole;
//  - NOTHING ELSE MOVES: against the same level with only this step off.
// Seeds 1, 2, 3 and 100; JOURNEY_LONG=1: 1 – 12 and 100.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, MAX_WALK_SLOPE_DEG } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { createPlayer } from '../mechanics/player';
import { roninFight, shrineArena } from '../mechanics/ronin/bots';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { RONIN_LEDGE, RONIN_LEDGE_OF } from './roninLedge';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 100] : [1, 2, 3, 100];
const R = RONIN_LEDGE;
/** the motor's walk limit (`forestGround.ts` on the stretch: `realStandable`) */
const WALK = 50.74;
const BODY = 0.35;
/** where the REAL player stands (the movement coder's rule, `motor.ts`): the ground within the walk limit, or a rounded lip — a
 *  steeper centre whose ground one body radius uphill is within it and level with the footprint's support */
function stands(hf: Heightfield, x: number, z: number): boolean {
  if (hf.slopeDeg(x, z) <= WALK) return true;
  const n = hf.normal(x, z);
  const l = Math.hypot(n.x, n.z) || 1;
  const [qx, qz] = [x - (BODY * n.x) / l, z - (BODY * n.z) / l];
  if (hf.slopeDeg(qx, qz) > MAX_WALK_SLOPE_DEG) return false;
  let sup = hf.height(x, z);
  for (const [a, b] of [[0.315, 0.315], [0.315, -0.315], [-0.315, 0.315], [-0.315, -0.315]]) sup = Math.max(sup, hf.height(x + a, z + b));
  return Math.abs(hf.height(qx, qz) - sup) <= 0.1;
}

describe("the ledge outside the Ronin's fort is closed", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const on = buildJourney(seed);
      R.on = false;
      let off: Level;
      try {
        off = buildJourney(seed);
      } finally {
        R.on = true;
      }
      const rec = RONIN_LEDGE_OF.get(on)!;
      const bad: string[] = [];
      const note = (s: string) => bad.push(s);
      const hf = new Heightfield(on.terrain);
      const cap = on.solids.find((s) => s.id === rec.cap)!.box;
      // (1) nowhere to stand
      let n = 0;
      // (from half a metre in: its first row rises out of the open hillside, 63 m, where he stands anyway;
      // to a pace short of the rock beside the fall: that rock's own top, 75 m, is natural on most seeds, and nothing reaches it from here)
      for (let z = R.z0 + 0.5; z <= R.rock.rows[0][0] - 1; z += 0.25)
        for (let x = 65; x <= 78; x += 0.0625) {
          if (hf.height(x, z) < 58 || !stands(hf, x, z)) continue;
          if (x > cap.min.x - BODY && x < cap.max.x + BODY && z > cap.min.z - BODY && z < cap.max.z + BODY) continue;
          if (n++ < 12) note(`he stands at (${x}, ${hf.height(x, z).toFixed(1)}, ${z}), ${hf.slopeDeg(x, z).toFixed(0)}°`);
        }
      // (2) the rock west of the fall
      for (const [z, y] of R.rock.rows) for (let x = R.rock.x0; x <= R.rock.x1; x += 2) if (hf.height(x, z) < y - 1e-3) note(`the rock west of the fall only ${hf.height(x, z).toFixed(1)} at (${x}, ${z})`);
      if (rec.standing.length) note(`on the changed ground: ${rec.standing.join(', ')}`);
      // (3) nothing else moves
      const ed = new Set(rec.edited);
      for (let k = 0; k < on.terrain.heights.length; k++) if (!ed.has(k) && on.terrain.heights[k] !== off.terrain.heights[k]) note(`height ${k} moved`);
      const gone = { solids: new Set(rec.removed.solids), decor: new Set(rec.removed.decor) };
      const strip = (l: Level) => JSON.stringify({ ...l, terrain: 0, solids: l.solids.filter((s) => s.id !== rec.cap && !gone.solids.has(s.id)), decor: l.decor.filter((d) => !gone.decor.has(d.id)) });
      if (strip(on) !== strip(off)) for (const k of Object.keys(off) as (keyof Level)[]) if (!['terrain', 'solids', 'decor'].includes(k) && JSON.stringify(on[k]) !== JSON.stringify(off[k])) note(`the level's ${String(k)} changed`);
      if (strip(on) !== strip(off) && !bad.length) note('a solid or decor record changed');
      // (4) the real player, dropped along it
      const sim = new Sim(on);
      const p = createPlayer({ spawn: { x: 0, y: 100, z: 0 }, yaw: 0 });
      sim.add(p);
      let drops = 0;
      let slowest = 0;
      for (let z = R.z0 + 2; z <= R.z1; z += seed === 1 ? 2 : 6)
        for (const x of [66.5, 68, 68.8, 69.4, 70, 70.6, 71.2, 72, 74, 75.5]) {
          if (z >= R.narrow.z && x > R.narrow.x + 0.5) continue;
          p.respawn({ x, y: Math.max(hf.height(x, z), cap.max.y) + 1.5, z }, sim.context(emptyInput(), FIXED_DT));
          drops++;
          let t = 0;
          for (; t < 360 && p.pos.y > 60; t++) sim.step(emptyInput(), FIXED_DT);
          slowest = Math.max(slowest, t);
          if (p.pos.y > 60 && p.pos.z > R.z0) note(`dropped at (${x}, ${z}) he is still up at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}) after 6 s`);
        }
      console.log(`RONIN LEDGE seed ${seed}: ${rec.edited.length} vertices, ${gone.solids.size} trunks and rocks and ${gone.decor.size} decor gone; ${n} places to stand; ${drops} drops, the slowest down in ${(slowest / 60).toFixed(1)} s; ${bad.length} faults`);
      expect(bad.slice(0, 40)).toEqual([]);
    }, 1_200_000);
});

// HIS FIGHT DOES NOT CHANGE (the lead's condition): on the journey's own court, the same bot on the same draw, with the step on and
// off — the whole record of the fight, hit by hit and frame-exact in time, is the same.
describe("the Hollow Ronin's reference fights are identical with the ledge closed", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}`, () => {
      const build = (closed: boolean) => {
        R.on = closed;
        try {
          return buildJourney(seed);
        } finally {
          R.on = true;
        }
      };
      const [off, on] = [build(false), build(true)];
      expect(RONIN_LEDGE_OF.has(on) && !RONIN_LEDGE_OF.has(off)).toBe(true);
      for (const kind of ['decent', 'skilled'] as const)
        for (const draw of [0, 1, 2]) {
          const [a, b] = [off, on].map((l) => JSON.stringify(roninFight(kind, draw, { ...shrineArena(seed), level: () => structuredClone(l), trace: true })));
          if (draw === 0) console.log(`RONIN FIGHT seed ${seed} ${kind}: ${a.length} characters of record, ${(JSON.parse(a) as { t: number }).t.toFixed(2)} s; ${a === b ? 'identical' : 'DIFFERENT'}`);
          expect(b === a, `${kind}, draw ${draw}`).toBe(true);
        }
    }, 1_200_000);
});
