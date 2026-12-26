// The journey's runnable faces survive the assembly (the finding: the world coder's `dropWetRocks` dropped leg 2's gap
// face because it stands in the gap's pool — a later filter can drop a declared face silently: this test, on the BUILT
// journey, not the composed leg, says so), and leg 2's gap with the real player on the built level, seeds 1–3.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createPlayer, type Player } from '../../mechanics/player';
import { longJump, wallRun } from '../../mechanics/player/jumpkit';
import { driveRoute } from '../../poc/world/routeDriver';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { COURT, courtStands } from './palace/templeCourt';
import { longForm } from './mode';

// THE LEAD's CI BUDGET: by default (every PR) seed 1 only, the gap's long jump and face run ONCE each, the pool exit from
// ONE point (the deepest); THE LONG FORM (`JOURNEY_LONG=1`) seeds 1–3, 5 / 5 each, the 12 jumps from the pool, the way back,
// the pool's nine points. Each seed's level is built once for this file.
const LONG = longForm();
const SEEDS = LONG ? [1, 2, 3] : [1];
const N = LONG ? 5 : 1;
const builtLevels = new Map<number, Level>();
const journeyOf = (seed: number): Level => {
  if (!builtLevels.has(seed)) builtLevels.set(seed, buildJourney(seed));
  return builtLevels.get(seed)!;
};

const T = { timeout: 900_000 };
const FACE_TAGS = new Set(['run-rock', 'runnable']);
const same = (a: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }, b: typeof a) =>
  Math.max(Math.abs(a.min.x - b.min.x), Math.abs(a.min.y - b.min.y), Math.abs(a.min.z - b.min.z), Math.abs(a.max.x - b.max.x), Math.abs(a.max.y - b.max.y), Math.abs(a.max.z - b.max.z)) < 1e-3;

describe('the journey: every runnable face the legs declare is on the built level', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}: legs 2–4's run-rock / runnable faces exist by tag and box`, T, () => {
      const L = journeyOf(seed);
      const P = JOURNEY_PARTS.get(L)!;
      const missing: string[] = [];
      const counts: string[] = [];
      P.legs.forEach((leg, i) => {
        const faces = leg.solids.filter((s) => FACE_TAGS.has(s.tag ?? ''));
        counts.push(`leg ${i + 2}: ${faces.length}`);
        for (const f of faces) {
          // With the Garden of the Four Seasons on, templeCourt.ts removes leg 4's old slot gorge (COURT.gorge, x 50..62, z 840..912).
          if (i === 2 && courtStands(L) && f.box.max.x >= COURT.gorge.x0 && f.box.min.x <= COURT.gorge.x1 && f.box.min.z < COURT.gorge.z1) continue;
          if (!L.solids.some((q) => q.tag === f.tag && same(q.box, f.box))) missing.push(`leg ${i + 2} ${f.tag} x ${f.box.min.x.toFixed(2)}…${f.box.max.x.toFixed(2)} z ${f.box.min.z.toFixed(2)}…${f.box.max.z.toFixed(2)}`);
        }
      });
      console.log(`FACES seed ${seed}: ${counts.join(', ')}; missing ${missing.length}${missing.length ? ': ' + missing.join('; ') : ''}`);
      expect(missing).toEqual([]);
    });
});

describe("the journey, leg 2's gap on the BUILT level (the real player)", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}: the face where the leg built it, the jump ${N} / ${N}, the face run ${N} / ${N}${LONG ? ', the way back (from the pool: logged)' : ''}`, T, () => {
      const L: Level = journeyOf(seed);
      const G = JOURNEY_PARTS.get(L)!.legs[0].checks.gap!;
      const rig = (at: { x: number; z: number }, yaw = 0): { sim: Sim; p: Player } => {
        const sim = new Sim(structuredClone(L));
        const p = createPlayer({ spawn: { x: at.x, y: sim.physics.groundHeight(at.x, at.z).y, z: at.z }, yaw });
        sim.add(p);
        for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
        return { sim, p };
      };
      const far = { x: (G.north.min.x + G.north.max.x) / 2, z: G.north.min.z + 2 };
      const onFar = (p: { z: number; y: number }) => p.z >= G.north.min.z - 0.1 && p.y > G.road - 0.3;
      const face = G.face ? L.solids.find((q) => q.tag === 'run-rock' && same(q.box, G.face!)) : undefined;
      let jump = 0;
      for (let j = 1; j <= N; j++) {
        const { sim, p } = rig({ x: (G.south.min.x + G.south.max.x) / 2, z: G.south.max.z - 4.5 });
        longJump(sim, p, { target: far, rise: 0, onto: 'solid', jitter: { ticks: 3, yaw: 0.1, seed: j } });
        if (onFar(p.pos)) jump++;
      }
      let run = 0;
      if (face)
        for (let j = 1; j <= N; j++) {
          const runX = face.box.max.x;
          const { sim, p } = rig({ x: runX + 3.5, z: G.south.max.z - 6 });
          const r = wallRun(sim, p, { wall: { from: { x: runX, z: face.box.min.z }, to: { x: runX, z: face.box.max.z } }, entry: 'sprint', exit: 'jumpOff', target: far, double: false, dash: false, aimAlong: 1.5, jitter: { ticks: 3, yaw: 0.1, seed: j } });
          if (r.ran && r.firstGround && onFar(r.firstGround)) run++;
        }
      // from the pool under the gap: a long jump at the far deck from 12 points in the water, none reach it
      let fromPool = 0;
      let tries = 0;
      for (const x of LONG ? [-35.5, -33.5, -31.5] : []) for (const z of [162, 164.5, 167, 169.5]) {
        const { sim, p } = rig({ x, z });
        if (p.pos.y > G.road - 3) continue;
        tries++;
        longJump(sim, p, { target: far, rise: 0, onto: 'solid' });
        for (let k = 0; k < 90; k++) sim.step(emptyInput(), FIXED_DT);
        if (onFar(p.pos)) fromPool++;
      }
      const back = rig({ x: -36, z: 163 }, Math.PI);
      const r = LONG ? driveRoute(back.sim, back.p, [{ x: -36, z: 163 }, { x: -38, z: 153 }, { x: -38, z: 151.5 }, { x: -29.5, z: 152.5 }], { legTimeout: 30 }) : { failure: null };
      console.log(`GAP seed ${seed}: the face ${face ? `on the level (x ${face.box.min.x.toFixed(2)}…${face.box.max.x.toFixed(2)}, z ${face.box.min.z.toFixed(2)}…${face.box.max.z.toFixed(2)}, top ${face.box.max.y.toFixed(2)})` : 'MISSING from the level'}; jump ${jump}/${N}; face run ${face ? `${run}/${N}` : 'n/a'}; from the pool ${fromPool}/${tries}; way back ${r.failure ?? 'ok'} at y ${back.p.pos.y.toFixed(2)}`);
      expect(face, 'the gap face is on the level').toBeTruthy();
      expect(jump).toBe(N);
      expect(run).toBe(N);
      expect(r.failure).toBeNull();
    });
  // A FALL INTO LEG 2's GAP COMES OUT — FORWARD OR BACK, NEVER STRANDED (the lead's ruling). Leg 2's gap is a LESSON,
  // not a gate: both lines across are optional (only a slot gorge requires a wall run), no enemy, seal, shrine or boss lies
  // between its decks, so wading out north onto the far deck skips nothing; a fall costs the wade and the climb. That is
  // why this pool may lead forward while legs 3 and 4's slot gorges keep "nothing from the pit to the far side" (there the
  // chain IS the crossing). DO NOT "fix" the forward exit into a trap: what must hold is that the player always gets out.
  for (const seed of SEEDS)
    it(`seed ${seed}: A FALL INTO LEG 2's GAP ALWAYS GETS OUT (the walk south or the north climb, leg 2's kit, no Phase) — the forward exit is ruled allowed`, T, () => {
      const L: Level = journeyOf(seed);
      const G = JOURNEY_PARTS.get(L)!.legs[0].checks.gap!;
      const probe = new Sim(structuredClone(L));
      const inPool = (x: number, z: number) => !!probe.physics.waterAt(x, z) && probe.physics.groundHeight(x, z).y < G.road - 3;
      const pts: { x: number; z: number }[] = [];
      for (const x of [-35.5, -33.5, -31.5]) for (const z of [162, 164.5, 167, 169.5]) if (inPool(x, z) && probe.physics.groundHeight(x, z).y < probe.physics.terrain.height(x, z) + 0.05) pts.push({ x, z });
      let deep = { x: 0, z: 0, y: Infinity };
      for (let x = -38; x <= -29; x += 0.5) for (let z = 158; z <= 172; z += 0.5) { const y = probe.physics.terrain.height(x, z); if (inPool(x, z) && y < deep.y) deep = { x, z, y }; }
      pts.push({ x: deep.x, z: deep.z });
      if (!LONG) pts.splice(0, pts.length - 1); // by default the deepest point only (the long form: all nine)
      const LIMIT = 30; // s, from the water to dry ground on a deck or the road
      const out = (q: { y: number; x: number; z: number }) => q.y > G.road - 0.3 && !probe.physics.waterAt(q.x, q.z);
      const rows: string[] = [];
      for (const at of pts) {
        const tries: [string, (sim: Sim, p: Player) => void][] = [
          ['south', (sim, p) => void driveRoute(sim, p, [{ x: p.pos.x, z: p.pos.z }, { x: -36, z: 163 }, { x: -38, z: 153 }, { x: -38, z: 151.5 }, { x: -29.5, z: 152.5 }], { legTimeout: 20 })],
          ['north', (sim, p) => void longJump(sim, p, { target: { x: (G.north.min.x + G.north.max.x) / 2, z: G.north.min.z + 2 }, rise: 0, onto: 'solid' })],
        ];
        let got = '';
        for (const [name, go] of tries) {
          const sim = new Sim(structuredClone(L));
          const p = createPlayer({ spawn: { x: at.x, y: sim.physics.groundHeight(at.x, at.z).y, z: at.z }, yaw: 0 });
          sim.add(p);
          for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
          let steps = 0;
          const st = sim.step.bind(sim);
          sim.step = (i, dt) => { steps++; return st(i, dt); };
          go(sim, p);
          for (let k = 0; k < 60 && !out(p.pos); k++) sim.step(emptyInput(), FIXED_DT);
          const t = steps * FIXED_DT;
          if (!out(p.pos) || t > LIMIT) continue;
          // and he stays out: 3 s standing, nothing returns him to the water
          for (let k = 0; k < Math.round(3 / FIXED_DT); k++) sim.step(emptyInput(), FIXED_DT);
          if (!out(p.pos) || !p.alive()) continue;
          got = `${name} in ${t.toFixed(1)} s to (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(1)})`;
          break;
        }
        rows.push(`(${at.x}, ${at.z}): ${got || 'STRANDED'}`);
      }
      console.log(`POOL seed ${seed}: ${pts.length} points (deepest (${deep.x}, ${deep.y.toFixed(2)}, ${deep.z})): ${rows.join('; ')}`);
      expect(rows.filter((r) => r.endsWith('STRANDED'))).toEqual([]);
    });
});
