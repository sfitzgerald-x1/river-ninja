// THE FOREST WALLS on the real `buildJourney` (forestWalls.ts; the lead's accepted proposal and rulings): W1 along the loop's
// inside and W2 + W3 across its mouth, on the palisade's line, butting its end faces; 2.8 m over the ground under them; their
// solids appended after the palisade's (one late structure right after the loop's); every hide ≥ 4 m off, no wall in a fight
// square or a trigger disc, no 0.5–1.4 m gap to anything over 1.2 m, nothing over 1.2 m opposite W1's west end within 3.5 m
// (no slot), the canes cleared within 0.8 m; the palisade's top ≥ 8.2 m over every wall top (the lead's ruling (a), the
// journey coder's raise); a real body never stuck along both sides of each wall and round its ends; and THE SKIPS (the
// player's walking planner, each trigger disc solid): F4 + F5 across the loop ≥ 50 m (was 8.7–9.7 of 80 m of road), F3 + F4 +
// F5 across the mouth ≥ 30 m (was 7.2 of 98 m). Seed 1 by default; seeds 1–3 in the long form (`JOURNEY_LONG=1`).
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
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

/** THE REAL PLAYER on a skip route: spawned at `a` facing `b`, W held with sprint (and, `jump`, Space pressed every 0.4 s —
 *  untimed), 10 s. Returns whether he CROSSED a wall (his side of a wall's line flipped while inside its x span), where he
 *  ended, and when (s) he first came within 2.5 m of `b` (Infinity: never). */
function sprintRun(L: Level, walls: Solid[], a: [number, number], b: [number, number], jump: boolean): { crossed: string[]; end: Vec3; arrive: number } {
  const sim = new Sim(L);
  const p = createPlayer({ spawn: { x: a[0], y: sim.physics.groundHeight(a[0], a[1]).y, z: a[1] }, yaw: 0 });
  sim.add(p);
  const m = (p as unknown as { motor: { pos: Vec3; vel?: Vec3 } }).motor;
  const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
  for (let k = 0; k < 3; k++) sim.step(emptyInput(), FIXED_DT);
  const side = (w: Solid) => Math.sign(m.pos.z - (w.box.min.z + w.box.max.z) / 2);
  const inSpan = (w: Solid) => m.pos.x > w.box.min.x && m.pos.x < w.box.max.x;
  const last = walls.map((w) => side(w));
  const crossed: string[] = [];
  let arrive = Infinity;
  for (let k = 0; k < 600; k++) {
    const i = emptyInput();
    i.move = { x: 0, y: 1 };
    i.cameraYaw = yaw;
    const d = i.down as Record<string, boolean>, pr = i.pressed as Record<string, boolean>;
    d.sprint = true;
    if (jump && k % 24 === 12) { d.jump = true; pr.jump = true; }
    sim.step(i, FIXED_DT);
    walls.forEach((w, n) => {
      const sd = side(w);
      if (inSpan(w) && sd !== last[n] && sd !== 0) crossed.push(`over #${w.id} at (${m.pos.x.toFixed(1)}, ${m.pos.y.toFixed(1)}, ${m.pos.z.toFixed(1)}) t ${(k * FIXED_DT).toFixed(1)} s`);
      if (sd !== 0) last[n] = sd;
    });
    if (arrive === Infinity && Math.hypot(m.pos.x - b[0], m.pos.z - b[1]) < 2.5) arrive = k * FIXED_DT;
  }
  return { crossed, end: { ...m.pos }, arrive };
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
      // 2.8 m over the highest ground under each; their ids one block after the palisade's (a late structure: nothing moved)
      for (const w of walls) {
        let hi = -Infinity;
        for (let x = w.box.min.x; x <= w.box.max.x; x += 0.25) for (let z = w.box.min.z; z <= w.box.max.z; z += 0.15) hi = Math.max(hi, hf.height(x, z));
        expect(w.box.max.y - hi).toBeGreaterThan(FOREST_WALL.h - 0.02);
        expect(w.box.max.y - hi).toBeLessThan(FOREST_WALL.h + 0.02);
      }
      expect(Math.min(...walls.map((w) => w.id))).toBeGreaterThan(Math.max(...pal.map((p) => p.id)));
      expect(lateBlockProblems(L, walls)).toEqual([]);
      // THE PALISADE OUT OF REACH (ruling (a)): its top ≥ 8.2 m (Phase's lip 6.7 + 1.5) over every wall top that butts it
      for (const w of walls) expect(pb.top - w.box.max.y, `palisade top ${pb.top} over wall #${w.id} top ${w.box.max.y}`).toBeGreaterThanOrEqual(8.2 - 1e-6);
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
      // THE REAL PLAYER at a sprint (W + sprint; and with an untimed jump): never over a wall; where he ends, when he arrives
      for (const [name, a, b, walk] of [['F4 + F5', [-19.1, 609.3], [-20, 619.1], across], ['F3–F5 (mouth)', [2, 610.8], [-4, 617.6], mouth], ["F2's bend → north road", [10, 607.5], [0, 633], Infinity]] as const) {
        for (const jump of [false, true]) {
          const r = sprintRun(L, walls, a as [number, number], b as [number, number], jump);
          console.log(`FOREST WALLS seed ${seed}: ${name}, W + sprint${jump ? ' + untimed jump' : ''}: crossed ${r.crossed.length ? r.crossed.join(' | ') : 'no'}; ends (${r.end.x.toFixed(1)}, ${r.end.y.toFixed(1)}, ${r.end.z.toFixed(1)}); arrives ${Number.isFinite(r.arrive) ? r.arrive.toFixed(1) + ' s' : 'no'} (the walk: ${Number.isFinite(walk) ? walk.toFixed(1) + ' m' : '—'})`);
          expect(r.crossed, `${name}${jump ? ' (jump)' : ''}`).toEqual([]);
        }
      }
      expect(across).toBeGreaterThanOrEqual(50);
      expect(mouth).toBeGreaterThanOrEqual(30);
    });
  if (!longForm()) it.skip('seeds 2 and 3: the long form only (JOURNEY_LONG=1)', () => {});
});
