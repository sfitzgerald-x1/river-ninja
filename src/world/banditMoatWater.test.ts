// THE WATER OF THE BANDIT KING'S MOAT (`banditMoatWater.ts`), on the finished journey, by the game's own water query. Each seed is built three
// times and shared by its rules: OFF (the switch off), DRY (the ground dug, the water step skipped) and ON. Seed 1; JOURNEY_LONG=1: seeds 1 – 12.
// Every fault names its place (x, z), the ground there and its size, for whoever tunes `BANDIT_MOAT_STRIPS`; the worst values of a seed's rules
// stand in one line, printed at its end, faults or not.
import { afterAll, describe, expect, it } from 'vitest';
import type { Level, River } from '../core/contract';
import { PhysicsWorld, riverSample } from '../core/physics';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { BANDIT_MOAT, BANDIT_MOAT_LAST, BANDIT_MOAT_ON } from './banditMoat';
import { BANDIT_MOAT_STRIPS, BANDIT_MOAT_WATER_STEP, type MoatPoint } from './banditMoatWater';
import { longForm } from './journey/mode';
import { validateWater } from './water';
import { SAKURA_MAZE_ON } from './journey/sakuraMaze';
import { SAKURA_GROUND_ON } from './sakuraGround';

// (THE SAKURA MAZE OFF here, with its ground: the moat is proven on the level without it. The two together are NOT proven: with the maze on, rows of the moat's ground and player tests are red
// (23 December). Before the moat is switched on it is built and tried with the maze, and this goes)
const mazeWas = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = false;
afterAll(() => { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = mazeWas; });

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const TIMEOUT = 600_000;
const W = BANDIT_MOAT.water;
/** the river's seven points at the southern mouth, written down here and not read from the build: [x, z, height without the moat, height with it, width
 *  with it]; every one is 5 m wide without it */
const RIVER_THERE: readonly (readonly [number, number, number, number, number])[] = [
  [20, -158, 3.39, 3.4, 6.2], [22.6, -160.3, 3.39, 3.4, 7.3], [26.4, -163.7, 3.35, 3.4, 8.2], [29, -166, 3.35, 3.4, 9], [29.6, -169.4, 3.35, 3.395, 9.3], [30.9, -176.6, 3.3, 3.385, 7.4],
  [31.5, -180, 3.3, 3.33, 5],
];
/** the pool under the river's small fall: 1 m deep and more before the moat, accepted */
const POOL = { x0: 9, x1: 20, z0: -112, z1: -104 };
/** and the slope from the moat's last dug points (x 16, bed 2.7) down into the river's own bed (x 18), as deep as the river is there */
const INTO_RIVER = { x0: 16, x1: 20, z0: -116, z1: -112 };
/** and the slope from the same dug row (z -114, bed 2.7) down into that pool (z -112, bed 2.2): it was under water before the moat, 1.08 m at most;
 *  never deeper than the pool's own bed there */
const INTO_POOL = { x0: 12.5, x1: 18, z0: -116.5, z1: -112, deepest: 1.2 };
/** BESIDE THE MOVING RIVER (within `reach` of its water) our edge meets the river's own: there the ground may lie as low as `low` */
const CORNER = { reach: 0.5, low: 3.42 };
/** the fort's inside: no moat */
const FORT = { x0: -24, x1: 17.5, z0: -162, z1: -118 };
type Rect = { x0: number; x1: number; z0: number; z1: number };
const inside = (r: Rect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

interface Built { level: Level; phys: PhysicsWorld; hf: Heightfield }
interface Three { off: Built; dry: Built; on: Built; dug: number }

function build(seed: number, moat: boolean, water: boolean): Built {
  const was = [BANDIT_MOAT_ON.on, BANDIT_MOAT_WATER_STEP.on];
  try {
    BANDIT_MOAT_ON.on = moat;
    BANDIT_MOAT_WATER_STEP.on = water;
    const level = buildJourney(seed);
    return { level, phys: new PhysicsWorld(level), hf: new Heightfield(level.terrain) };
  } finally {
    [BANDIT_MOAT_ON.on, BANDIT_MOAT_WATER_STEP.on] = was;
  }
}

const at = (x: number, z: number) => `(${x.toFixed(2)}, ${z.toFixed(2)})`;
/** the first faults and how many there are: a failing rule must stay readable */
const few = (bad: string[]) => (bad.length > 12 ? [...bad.slice(0, 12), `… ${bad.length} in all`] : bad);
const isStrip = (r: River, strip: readonly MoatPoint[]) =>
  r.flow === 0 && r.points.length === strip.length && strip.every(([x, z], i) => r.points[i].x === x && r.points[i].y === z);
const oursOf = (l: Level) => l.rivers.filter((r) => isStrip(r, BANDIT_MOAT_STRIPS.ring) || isStrip(r, BANDIT_MOAT_STRIPS.east));
/** the water of one record at x/z: its surface, or null outside it */
const surface = (r: River, x: number, z: number): number | null => {
  const s = riverSample(r, x, z);
  return s && s.dist <= s.halfWidth ? s.surfaceY : null;
};

/** a record's outline as physics sees it (round ends and corners too), a point every 0.25 m of the line or closer: a disc of the local width round
 *  each point of the line, less what lies inside the record */
function outline(r: River): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < r.points.length; i++) {
    const a = r.points[i], b = r.points[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.25));
    const across = Math.atan2(b.x - a.x, -(b.y - a.y)); // the first direction is square to the line: its two banks are hit exactly
    for (let k = 0; k <= n; k++) {
      const t = k / n, half = (r.widths[i] + (r.widths[i + 1] - r.widths[i]) * t) / 2;
      for (let j = 0; j < 64; j++) {
        const q = across + (j / 64) * Math.PI * 2;
        const x = a.x + (b.x - a.x) * t + Math.cos(q) * half, z = a.y + (b.y - a.y) * t + Math.sin(q) * half;
        const s = riverSample(r, x, z)!;
        if (s.dist >= s.halfWidth - 0.01) out.push([x, z]);
      }
    }
  }
  return out;
}

/** what differs between two lists of records, by id or by place in the list */
function differences<T>(what: string, a: readonly T[], b: readonly T[], id: (q: T, i: number) => string): string[] {
  const A = new Map(a.map((q, i) => [id(q, i), JSON.stringify(q)])), B = new Map(b.map((q, i) => [id(q, i), JSON.stringify(q)]));
  const out: string[] = [];
  for (const [k, v] of A) if (!B.has(k)) out.push(`${what} ${k} is gone: ${v}`);
    else if (B.get(k) !== v) out.push(`${what} ${k}: ${v} became ${B.get(k)}`);
  for (const [k, v] of B) if (!A.has(k)) out.push(`${what} ${k} is new: ${v}`);
  return out;
}

for (const seed of SEEDS)
  describe(`the moat's water, seed ${seed}`, () => {
    let built: Three | null = null;
    const three = (): Three => {
      if (built) return built;
      const off = build(seed, false, true), dry = build(seed, true, false), on = build(seed, true, true);
      return (built = { off, dry, on, dug: BANDIT_MOAT_LAST.cells });
    };
    const notes: string[] = [];
    const note = (rule: number, text: string) => notes.push(`${rule}: ${text}`);
    afterAll(() => {
      console.log(`moat water, seed ${seed} | ${notes.join(' | ')}`);
      built = null; // (three whole levels a seed)
    });
    const rule = (name: string, body: (t: Three) => void) => it(name, { timeout: TIMEOUT }, () => body(three()));

    rule('1. off is off: no water of ours, the river as it was', ({ off }) => {
      const flowing = off.level.rivers.filter((r) => r.flow > 0);
      const bad: string[] = [];
      let worst = 0;
      for (const [x, z, y] of RIVER_THERE) {
        const found = flowing.flatMap((r) => r.points.flatMap((p, i) => (Math.hypot(p.x - x, p.y - z) <= 0.5 ? [r.surfaceY[i]] : [])));
        if (found.length !== 1) bad.push(`${found.length} river points at ${at(x, z)}, not one`);
        for (const h of found) {
          worst = Math.max(worst, Math.abs(h - y));
          if (Math.abs(h - y) > 0.01) bad.push(`the river at ${at(x, z)} stands at ${h.toFixed(3)}, not ${y}`);
        }
      }
      note(1, `${oursOf(off.level).length} waters of ours off, the river ${worst.toFixed(4)} m off its heights`);
      expect(bad).toEqual([]);
      expect(oursOf(off.level)).toEqual([]);
    });

    rule('2. on: two waters more, the river level and wider at the southern mouth, nothing else', ({ off, dry, on, dug }) => {
      const ours = oursOf(on.level), others = on.level.rivers.filter((r) => !ours.includes(r));
      // (what the river must look like: the level's own with the switch off, its points at the mouth raised and widened)
      const there = (r: River, i: number) => (r.flow > 0 ? RIVER_THERE.find(([x, z]) => Math.hypot(r.points[i].x - x, r.points[i].y - z) <= 0.5) : undefined);
      const want = off.level.rivers.map((r) => ({
        ...r,
        surfaceY: r.surfaceY.map((y, i) => there(r, i)?.[3] ?? y),
        widths: r.widths.map((w, i) => there(r, i)?.[4] ?? w),
      }));
      // SOLIDS, ZONES AND FALLS against DRY, the same build with only the water step skipped (`BANDIT_MOAT_WATER_STEP`), record by record: solids
      // and zones by id, falls by their place in the list. ONE THING MAY GO: a loose rock on ground we dug, in our water or within 1 m of it. The
      // assembly takes loose rocks out of every water (`dropWetRocks`, ascent/build.ts), and it runs after the late jobs (seed 9: two at (12, -116))
      const still = new Set(on.level.solids.map((so) => so.id));
      const swept = new Set(dry.level.solids.filter((so) => {
        if (so.material !== 'rock' || still.has(so.id)) return false;
        const x = (so.box.min.x + so.box.max.x) / 2, z = (so.box.min.z + so.box.max.z) / 2, reach = 1 + (so.box.max.x - so.box.min.x) / 2;
        if (off.hf.height(x, z) - on.hf.height(x, z) < 0.5) return false;
        return ours.some((r) => { const q = riverSample(r, x, z); return !!q && q.dist - q.halfWidth <= reach; });
      }));
      const bad = [
        ...differences('river', want, others, (_, i) => `${i}`),
        ...differences('solid', dry.level.solids.filter((so) => !swept.has(so)), on.level.solids, (s) => `${s.id}`),
        ...differences('zone', dry.level.zones, on.level.zones, (z) => `${z.id}`),
        ...differences('fall', dry.level.falls ?? [], on.level.falls ?? [], (_, i) => `${i}`),
      ];
      note(2, `${on.level.rivers.length - off.level.rivers.length} waters more, ${bad.length} other differences, ${swept.size} loose rocks taken out of the water, ${dug} vertices dug`);
      expect(dug, 'the ground step dug nothing').toBeGreaterThan(0);
      expect(few(bad)).toEqual([]);
      expect(ours.length).toBe(2);
      expect(on.level.rivers.length).toBe(off.level.rivers.length + 2);
    });

    rule('3. no dry bed', ({ off, on }) => {
      const bad: string[] = [];
      let lowest = { y: Infinity, where: 'nowhere' };
      for (let x = -36; x <= 28; x += 0.25)
        for (let z = -177; z <= -104; z += 0.25) {
          if (inside(FORT, x, z)) continue;
          const y = on.hf.height(x, z);
          if (y >= 3.38 || on.phys.waterAt(x, z)) continue;
          const before = off.hf.height(x, z);
          if (Math.abs(y - before) < 1e-6 && !off.phys.waterAt(x, z)) continue; // (dry before, and not our ground)
          if (y < lowest.y) lowest = { y, where: at(x, z) };
          bad.push(`dry at ${at(x, z)}: the ground ${y.toFixed(3)} (${before.toFixed(3)} before) is ${(W - y).toFixed(3)} m under the water's height`);
        }
      note(3, bad.length ? `${bad.length} dry places, the lowest ${lowest.y.toFixed(3)} at ${lowest.where}` : 'no dry place');
      expect(few(bad)).toEqual([]);
    });

    rule('4. no water hanging in the air', ({ on }) => {
      const bad: string[] = [];
      let lowest = { y: Infinity, where: '' };
      let corner = { y: Infinity, where: '' };
      for (const r of oursOf(on.level))
        for (const [x, z] of outline(r)) {
          const near = on.level.rivers.flatMap((o) => (o === r ? [] : [surface(o, x, z)])).filter((y): y is number => y !== null);
          if (near.some((y) => Math.abs(y - W) <= 0.02)) continue;
          const y = on.hf.height(x, z);
          const beside = on.level.rivers.some((o) => {
            const q = o.flow > 0 ? riverSample(o, x, z) : null;
            return !!q && q.dist - q.halfWidth <= CORNER.reach;
          });
          if (beside) {
            if (y < corner.y) corner = { y, where: at(x, z) };
            if (y < CORNER.low) bad.push(`the edge beside the river at ${at(x, z)}: the ground ${y.toFixed(3)} is ${(CORNER.low - y).toFixed(3)} m too low`);
            continue;
          }
          if (y < lowest.y) lowest = { y, where: at(x, z) };
          if (y < 3.45) bad.push(`the edge at ${at(x, z)}: the ground ${y.toFixed(3)} is ${(3.45 - y).toFixed(3)} m too low${near.length ? `, in another water at ${near.map((q) => q.toFixed(3)).join(', ')}` : ''}`);
        }
      note(4, `the lowest edge ${lowest.y.toFixed(3)} at ${lowest.where}, beside the river ${corner.y.toFixed(3)} at ${corner.where}`);
      expect(few(bad)).toEqual([]);
    });

    rule('5. shallow, but for the pool under the small fall and the bed of the river beside it', ({ off, on }) => {
      const bad: string[] = [];
      let deepest = { d: 0, where: 'nowhere' };
      let pool = { d: 0, where: 'nowhere' };
      for (let x = -36; x <= 28; x += 0.25)
        for (let z = -177; z <= -104; z += 0.25) {
          const w = on.phys.waterAt(x, z);
          if (!w) continue;
          if (inside(POOL, x, z) || inside(INTO_RIVER, x, z)) {
            if (w.depth > pool.d) pool = { d: w.depth, where: at(x, z) };
            continue;
          }
          const y = on.hf.height(x, z);
          if (off.hf.height(x, z) - y < 1e-6) continue; // (not dug)
          if (inside(INTO_POOL, x, z)) {
            if (w.depth > INTO_POOL.deepest + 1e-6) bad.push(`${w.depth.toFixed(3)} m of water at ${at(x, z)} on the slope into the pool: ${(w.depth - INTO_POOL.deepest).toFixed(3)} m too deep`);
            continue;
          }
          if (w.depth > deepest.d) deepest = { d: w.depth, where: at(x, z) };
          if (w.depth > 0.8 + 1e-6) bad.push(`${w.depth.toFixed(3)} m of water at ${at(x, z)} over the ground ${y.toFixed(3)}: ${(w.depth - 0.8).toFixed(3)} m too deep`);
        }
      note(5, `${deepest.d.toFixed(3)} m deep at ${deepest.where}; the pool under the small fall ${pool.d.toFixed(3)} m at ${pool.where}`);
      expect(few(bad)).toEqual([]);
    });

    rule('6. the causeway is dry', ({ on }) => {
      const bad: string[] = [];
      let lowest = { y: Infinity, where: '' };
      for (let x = -6; x <= 2; x += 0.25)
        for (let z = -118; z <= -106; z += 0.25) {
          const y = on.hf.height(x, z), w = on.phys.waterAt(x, z);
          if (y < lowest.y) lowest = { y, where: at(x, z) };
          if (w) bad.push(`${w.depth.toFixed(3)} m of water at ${at(x, z)} over the ground ${y.toFixed(3)}`);
        }
      note(6, `the causeway's lowest ground ${lowest.y.toFixed(3)} at ${lowest.where}`);
      expect(few(bad)).toEqual([]);
    });

    rule('7. both mouths meet the river at its own height', ({ on }) => {
      const { ring, east } = BANDIT_MOAT_STRIPS;
      const said: string[] = [];
      const bad: string[] = [];
      for (const [name, strip, [mx, mz]] of [['south', ring, ring[0]], ['north-east', east, east[east.length - 1]]] as const) {
        const r = on.level.rivers.find((q) => isStrip(q, strip));
        let best = { d: Infinity, x: mx, z: mz };
        if (r)
          for (let x = mx - 5; x <= mx + 5; x += 0.1)
            for (let z = mz - 5; z <= mz + 5; z += 0.1) {
              const own = surface(r, x, z);
              if (own === null) continue;
              for (const o of on.level.rivers) {
                const river = o.flow > 0 ? surface(o, x, z) : null;
                if (river !== null && Math.abs(river - own) < best.d) best = { d: Math.abs(river - own), x, z };
              }
            }
        said.push(`${name} ${best.d.toFixed(4)} m at ${at(best.x, best.z)}`);
        if (best.d > 0.01)
          bad.push(`the ${name} mouth ${at(mx, mz)}, ground ${on.hf.height(mx, mz).toFixed(3)}: ${best.d === Infinity ? 'nowhere in the moving river' : `${best.d.toFixed(3)} m between the two surfaces at best, at ${at(best.x, best.z)}`}`);
      }
      note(7, said.join(', '));
      expect(bad).toEqual([]);
    });

    rule('8. the water rule finds nothing new', ({ off, on }) => {
      // (its messages name a water by its index: ours stand last, so every other index is the same on both levels)
      const before = new Set(validateWater(off.level, off.level.falls));
      const after = validateWater(on.level, on.level.falls);
      const known = (m: string) => /overlap at \(75\.8, 830\.5\)/.test(m); // (SE garden stream grille: water 0 at 80.5 meets water 24 at 79.8; cured after the switch — Captain 2026-12-26)
      const fresh = after.filter((m) => !before.has(m) && !known(m));
      note(8, `${before.size} problems before, ${after.length} with the moat, ${fresh.length} new`);
      expect(few(fresh)).toEqual([]);
    });
  });
