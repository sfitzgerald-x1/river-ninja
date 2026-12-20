// THE FOREST WALLS on the real `buildJourney` (forestWalls.ts; the lead's accepted proposal and rulings): W1 along the loop's
// inside and W2 + W3 across its mouth, on the palisade's line, butting its end faces; 7.0 m over the ground under them (the
// lead's ruling (b): an old ruined terrace rampart nobody crosses); their
// solids appended after the palisade's (one late structure right after the loop's); every hide ≥ 4 m off, no wall in a fight
// square or a trigger disc, no 0.5–1.4 m gap to anything over 1.2 m, nothing over 1.2 m opposite W1's west end within 3.5 m
// (no slot), the canes cleared within 0.8 m, NOTHING CLIMBABLE WITHIN 3.5 m (no rock or solid whose top is within 6.6 m of
// a wall's top, no walkable ground within 6.5 m of it: 7 m is closed only for a single plain wall); the palisade still
// ≥ 6.6 m over every wall top (it stays at 80.5); a real body never stuck along both sides and round the ends; THE REAL
// PLAYER (forestWalls.climbkit: the movement coder's input classes — W + sprint; Space at 0.30 / 0.40 / 0.50 s held and
// tapped from 1.5–8 m, square on and at ±30°; every deliberate-climb trick of its kickkit) never over, onto or hanging from
// a wall at the three skip crossings, calibrated on kickkit's flat wall (the same runner crosses 5.5 m and tops 6.5 m);
// and THE WALK-ROUND FLOORS (the planner, each trigger disc solid): F4 + F5 ≥ 50 m (was 8.7–9.7 of 80 m of road), F3 + F4 +
// F5 ≥ 30 m (was 7.2 of 98). Seed 1 by default (the grid reduced); seeds 1–3 with the full grid from both sides, and the
// journey coder's 12 CI seeds built, in the long form (`JOURNEY_LONG=1`).
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, type Level, type Solid } from '../../core/contract';
import { flatLevel, singleWall, TRICKS } from '../../mechanics/player/kickkit';
import { attempt, spaceScripts, succeeded, type Face, type Script } from './forestWalls.climbkit';
import type { Box3, Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import { GroundPlanner, isPartial, PENDING, type PathResult } from '../../mechanics/bandit/groundPath';
import { bodySurvey } from '../bodySurvey';
import { loopParts } from '../journey/forestLoop.testkit';
import { lateBlockProblems } from '../journey/lateOrder';
import { longForm } from '../journey/mode';
import { FOREST_WALL } from './forestWalls';
import { buildJourney } from './journey';

const T = { timeout: 1_800_000 };
const SEEDS = longForm() ? [1, 2, 3] : [1];
const gapXZ = (a: Box3, b: Box3) => Math.max(a.min.x - b.max.x, b.min.x - a.max.x, a.min.z - b.max.z, b.min.z - a.max.z);
const dXZ = (b: Box3, x: number, z: number) => Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z));
const len = (p: Vec3[]) => p.reduce((s, q, i) => (i ? s + Math.hypot(q.x - p[i - 1].x, q.z - p[i - 1].z) : 0), 0);

/** the player's plain-walk route length from a to b with F3 / F4 / F5's trigger discs solid (m; Infinity = none) */
function skip(L: Level, discs: { at: { x: number; z: number }; radius: number }[], a: [number, number], b: [number, number]): number {
  const lv: Level = structuredClone(L);
  let id = 900000;
  for (const d of discs) lv.solids.push({ id: id++, box: box3(d.at.x - d.radius, -100, d.at.z - d.radius, d.at.x + d.radius, 300, d.at.z + d.radius), material: 'stone', shape: 'cylinder', tag: 'probe' } as Solid);
  const ph = new PhysicsWorld(lv);
  const pl = new GroundPlanner(ph, BODY_SIZE.player.radius, BODY_SIZE.player.height, 2.0);
  const A = { x: a[0], y: ph.groundHeight(a[0], a[1]).y, z: a[1] }, B = { x: b[0], y: ph.groundHeight(b[0], b[1]).y, z: b[1] };
  let r: PathResult = PENDING;
  for (let k = 0; k < 80 && r === PENDING; k++) r = pl.path(A, B);
  if (Array.isArray(r)) return len(r);
  if (r === null) return Infinity;
  throw new Error(`planner: ${isPartial(r) ? 'a limit (partial)' : r}`);
}

/** the three skip crossings: [name, wall index (0 = W1, 1 = W2 + W3), x on the face] */
const CROSSINGS = [['F4 + F5', 0, -19.6], ['F3–F5 (the mouth)', 1, -0.5], ["F2's bend → north road", 1, 7.5]] as const;

/** Every attempt at `f` with the input classes; returns the successes. */
function attack(L: Level, f: Face, full: boolean): { n: number; hits: string[] } {
  const hf = new Heightfield(L.terrain);
  const lv = (l: Level) => Object.assign(l, L);
  const g = (x: number, z: number) => hf.height(x, z);
  const hits: string[] = [];
  let n = 0;
  const scripts: Script[] = [{ kind: 'run' }, ...spaceScripts()];
  for (const d of full ? [1.5, 3, 5, 8] : [3, 5]) for (const ang of full ? [0, 30, -30] : [0]) for (const s of scripts) {
    n++;
    const r = attempt(lv, g, f, d, ang, s);
    if (succeeded(r)) hits.push(`${JSON.stringify(s)} d ${d} ${ang}° → ${r.over ? 'over' : r.onTop ? 'on top' : 'hanging'}`);
  }
  for (const t of TRICKS.filter((t) => t.angle !== 60 && (full || t.angle === 0))) for (const sgn of t.angle ? [1, -1] : [1]) {
    n++;
    const r = attempt(lv, g, f, 9, sgn * t.angle, { kind: 'trick', t });
    if (succeeded(r)) hits.push(`trick ${JSON.stringify(t)} → ${r.over ? 'over' : r.onTop ? 'on top' : 'hanging'}`);
  }
  return { n, hits };
}

describe('the forest walls', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}: two walls on the palisade's line, after its solids, clear of every hide, fight square and trigger; the palisade out of reach; no body stuck; the skips ≥ 50 / 30 m`, T, () => {
      const L = buildJourney(seed);
      const { leg4, loop } = loopParts(L);
      const hf = new Heightfield(L.terrain);
      const walls = L.solids.filter((s) => s.tag === 'forest-wall').sort((a, b) => a.box.min.x - b.box.min.x);
      const pal = L.solids.filter((s) => s.tag === 'forest-palisade');
      expect(walls).toHaveLength(2);
      expect(pal).toHaveLength(3);
      const pb = { x0: Math.min(...pal.map((p) => p.box.min.x)), x1: Math.max(...pal.map((p) => p.box.max.x)), z0: pal[0].box.min.z, z1: pal[0].box.max.z, top: Math.max(...pal.map((p) => p.box.max.y)) };
      const [w1, w23] = walls;
      // the line: the palisade's z; W1 from x0 to the palisade's west end, W2 + W3 from its east end to x1 (butting: no gap)
      const mm = (v: number[]) => v.map((x) => Math.round(x * 1000) / 1000);
      for (const w of walls) expect(mm([w.box.min.z, w.box.max.z])).toEqual(mm([pb.z0, pb.z1]));
      expect(mm([w1.box.min.x, w1.box.max.x, w23.box.min.x, w23.box.max.x])).toEqual(mm([FOREST_WALL.x0, pb.x0, pb.x1, FOREST_WALL.x1]));
      // FOREST_WALL.h (7.0) over the highest ground under each; their ids one block after the palisade's (a late structure: nothing moved)
      for (const w of walls) {
        let hi = -Infinity;
        for (let x = w.box.min.x; x <= w.box.max.x; x += 0.25) for (let z = w.box.min.z; z <= w.box.max.z; z += 0.15) hi = Math.max(hi, hf.height(x, z));
        expect(w.box.max.y - hi).toBeGreaterThan(FOREST_WALL.h - 0.02);
        expect(w.box.max.y - hi).toBeLessThan(FOREST_WALL.h + 0.02);
      }
      expect(Math.min(...walls.map((w) => w.id))).toBeGreaterThan(Math.max(...pal.map((p) => p.id)));
      expect(lateBlockProblems(L, walls)).toEqual([]);
      // THE PALISADE stays at 80.5 (ruling (b)): still ≥ 6.6 m over every wall top — a 7 m top nobody reaches is no standing place
      for (const w of walls) expect(pb.top - w.box.max.y, `palisade top ${pb.top} over wall #${w.id} top ${w.box.max.y}`).toBeGreaterThanOrEqual(6.6);
      // NOTHING CLIMBABLE WITHIN 3.5 m: no solid (a rock, a trunk) whose top is within 6.6 m of the wall's top, no walkable
      // ground within 6.5 m of it (7 m is closed only for a SINGLE plain wall)
      for (const w of walls) {
        const top = w.box.max.y;
        expect(L.solids.filter((q) => q.id !== w.id && !pal.includes(q) && gapXZ(box3(w.box.min.x - 3.5, 0, w.box.min.z - 3.5, w.box.max.x + 3.5, 0, w.box.max.z + 3.5), q.box) < 0 && q.box.max.y > top - 6.6).map((q) => `${q.tag}#${q.id} top ${q.box.max.y}`), `climbable beside wall #${w.id}`).toEqual([]);
        let hi = -Infinity;
        for (let x = w.box.min.x - 3.5; x <= w.box.max.x + 3.5; x += 0.25) for (let z = w.box.min.z - 3.5; z <= w.box.max.z + 3.5; z += 0.25) {
          if (x > w.box.min.x && x < w.box.max.x && z > w.box.min.z && z < w.box.max.z) continue;
          if (hf.normal(x, z).y >= Math.cos((50 * Math.PI) / 180)) hi = Math.max(hi, hf.height(x, z));
        }
        expect(top - hi, `walkable ground within 3.5 m of wall #${w.id}`).toBeGreaterThanOrEqual(6.5);
      }
      // clear of every hide (≥ 4 m), fight square and trigger disc
      const squads = [...leg4.squads, ...loop.squads].filter((s) => /^F[1-5]$/.test(s.key));
      const fights = [...(leg4.checks.fights ?? []), ...(loop.checks.fights ?? [])].filter((f) => /^F[1-5]$/.test(f.key));
      for (const w of walls) {
        for (const s of squads) for (const m of s.members) expect(dXZ(w.box, m.pos.x, m.pos.z), `wall #${w.id} to a ${s.key} hide`).toBeGreaterThanOrEqual(4);
        for (const f of fights) expect(gapXZ(w.box, box3(f.x - 6, 0, f.z - 6, f.x + 6, 0, f.z + 6)), `wall #${w.id} to ${f.key}'s fight square`).toBeGreaterThanOrEqual(0);
        for (const s of squads) { const a = s.members[0].ambush!; expect(dXZ(w.box, a.at.x, a.at.z), `wall #${w.id} to ${s.key}'s trigger`).toBeGreaterThan(a.radius); }
        // no 0.5–1.4 m gap to any solid over 1.2 m tall that overlaps it in height
        const near = L.solids.filter((q) => q.id !== w.id && q.box.max.y - q.box.min.y > 1.2 && q.box.max.y > w.box.min.y && q.box.min.y < w.box.max.y);
        expect(near.filter((q) => { const g = gapXZ(w.box, q.box); return g >= 0.5 && g <= 1.4; }).map((q) => `${q.tag}#${q.id}`)).toEqual([]);
        // the canes cleared within 0.8 m
        expect(L.decor.filter((d) => d.kind === 'bamboo' && dXZ(w.box, d.pos.x, d.pos.z) < FOREST_WALL.clear - 1e-6)).toEqual([]);
      }
      // no slot at W1's west end: nothing over 1.2 m stands opposite it within 3.5 m
      const westEnd = box3(w1.box.min.x - 3.5, w1.box.min.y, w1.box.min.z - 3.5, w1.box.min.x, w1.box.max.y, w1.box.max.z + 3.5);
      expect(L.solids.filter((q) => q.box.max.y - q.box.min.y > 1.2 && q.id !== w1.id && gapXZ(westEnd, q.box) < 0).map((q) => `${q.tag}#${q.id}`)).toEqual([]);
      // no kick pair up a face: nothing over 1.2 m within 3.5 m opposite either long face (the palisade is the same line)
      for (const w of walls) {
        const band = box3(w.box.min.x, w.box.min.y, w.box.min.z - 3.5, w.box.max.x, w.box.max.y, w.box.max.z + 3.5);
        expect(L.solids.filter((q) => q.id !== w.id && q.tag !== 'forest-palisade' && q.tag !== 'forest-wall' && q.box.max.y - q.box.min.y > 1.2 && gapXZ(band, q.box) < 0).map((q) => `${q.tag}#${q.id}`), `opposite wall #${w.id}`).toEqual([]);
      }
      // a real body never stuck along both sides of each wall and round its ends
      for (const w of walls) {
        const r = bodySurvey(L, { x0: w.box.min.x - 2, x1: w.box.max.x + 2, z0: w.box.min.z - 1.5, z1: w.box.max.z + 1.5 }, 0.5);
        console.log(`FOREST WALLS seed ${seed} #${w.id} (x ${w.box.min.x} … ${w.box.max.x}, top ${w.box.max.y}): ${r.drops} drops, stuck ${r.stuck.length}`);
        expect(r.drops).toBeGreaterThan(50);
        expect(r.stuck).toEqual([]);
      }
      // THE SKIPS (each trigger disc solid): across the loop past F3 (F4 + F5), across the mouth before F3 (F3 + F4 + F5)
      const discs = squads.filter((s) => ['F3', 'F4', 'F5'].includes(s.key)).map((s) => s.members[0].ambush!);
      const across = skip(L, discs, [-19.1, 609.3], [-20, 619.1]);
      const mouth = skip(L, discs, [2, 610.8], [-4, 617.6]);
      console.log(`FOREST WALLS seed ${seed}: skips — F4 + F5 ${across.toFixed(1)} m (was 8.7–9.7 of 80), F3 + F4 + F5 ${mouth.toFixed(1)} m (was 7.2 of 98); palisade top ${pb.top}`);
      expect(across).toBeGreaterThanOrEqual(50);
      expect(mouth).toBeGreaterThanOrEqual(30);
    });
  it("the runner is calibrated on kickkit's flat wall: its Space rhythms cross 5.5 m, its tricks top 6.5 m, nothing gets over 7 m", T, () => {
    const count = (h: number) => {
      const solids = singleWall(h);
      const f: Face = { wall: solids[0], x: 0, side: -1 };
      let space = 0, tricks = 0;
      for (const d of [1.5, 3, 5, 8]) for (const ang of [0, 30]) for (const s of [{ kind: 'run' } as Script, ...spaceScripts()]) if (succeeded(attempt(flatLevel(solids), () => 0, f, d, ang, s))) space++;
      for (const t of TRICKS.filter((t) => t.angle !== 60)) if (succeeded(attempt(flatLevel(solids), () => 0, f, 9 * Math.cos((t.angle * Math.PI) / 180), t.angle, { kind: 'trick', t }))) tricks++;
      return { space, tricks };
    };
    const c55 = count(5.5), c65 = count(6.5), c70 = count(7.0);
    console.log(`FOREST WALLS calibration (flat wall): 5.5 m inputs ${c55.space} / tricks ${c55.tricks}; 6.5 m ${c65.space} / ${c65.tricks}; 7.0 m ${c70.space} / ${c70.tricks}`);
    expect(c55.space).toBeGreaterThan(0);
    expect(c65.tricks).toBeGreaterThan(0);
    expect(c70).toEqual({ space: 0, tricks: 0 });
  });
  for (const seed of SEEDS)
    it(`seed ${seed}: THE REAL PLAYER never over, onto or hanging from a wall at the three skip crossings${longForm() ? ' (both sides, the full grid)' : ' (from the south, a reduced grid)'}`, T, () => {
      const L = buildJourney(seed);
      const walls = L.solids.filter((s) => s.tag === 'forest-wall').sort((a, b) => a.box.min.x - b.box.min.x);
      for (const [name, wi, x] of CROSSINGS)
        for (const side of longForm() ? ([-1, 1] as const) : ([-1] as const)) {
          const r = attack(L, { wall: walls[wi], x, side }, longForm());
          console.log(`FOREST WALLS seed ${seed}: ${name} from the ${side < 0 ? 'south' : 'north'}: ${r.hits.length} of ${r.n} attempts over / onto / hanging`);
          expect(r.hits, `${name} from the ${side < 0 ? 'south' : 'north'}`).toEqual([]);
        }
    });
  if (longForm())
    it("the journey coder's 12 CI seeds: the walls build 7 m over their ground, nothing climbable beside them, the palisade ≥ 6.6 m over them", T, () => {
      const loopThrows: number[] = [];
      for (const seed of [1, 2, 3, 5, 7, 10, 13, 20, 22, 42, 100, 1000]) {
        let L: Level;
        try {
          L = buildJourney(seed);
        } catch (e) {
          // (main's own loop throws where F5 has no place: the journey coder's fix, `rn/journey-loop-seeds`, omits it)
          if (/forest loop: ambush F\d has no place/.test(String(e))) { loopThrows.push(seed); continue; }
          throw e;
        }
        const hf = new Heightfield(L.terrain);
        const walls = L.solids.filter((s) => s.tag === 'forest-wall');
        const pal = L.solids.filter((s) => s.tag === 'forest-palisade');
        expect(walls, `seed ${seed}`).toHaveLength(2);
        for (const w of walls) {
          let hi = -Infinity;
          for (let x = w.box.min.x; x <= w.box.max.x; x += 0.25) for (let z = w.box.min.z; z <= w.box.max.z; z += 0.15) hi = Math.max(hi, hf.height(x, z));
          expect(w.box.max.y - hi, `seed ${seed} wall #${w.id}`).toBeCloseTo(FOREST_WALL.h, 1);
          expect(Math.max(...pal.map((p) => p.box.max.y)) - w.box.max.y, `seed ${seed}`).toBeGreaterThanOrEqual(6.6);
          expect(L.solids.filter((q) => q.id !== w.id && !pal.includes(q) && gapXZ(box3(w.box.min.x - 3.5, 0, w.box.min.z - 3.5, w.box.max.x + 3.5, 0, w.box.max.z + 3.5), q.box) < 0 && q.box.max.y > w.box.max.y - 6.6).map((q) => `${q.tag}#${q.id}`), `seed ${seed}`).toEqual([]);
        }
      }
      console.log(`FOREST WALLS CI seeds: built on all but ${loopThrows.length ? loopThrows.join(', ') + " (main's loop throws there: the journey coder's fix pending)" : 'none'}`);
    });
  if (!longForm()) it.skip('seeds 2 and 3: the long form only (JOURNEY_LONG=1)', () => {});
});
