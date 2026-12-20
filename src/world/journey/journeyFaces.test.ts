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

const T = { timeout: 900_000 };
const FACE_TAGS = new Set(['run-rock', 'runnable']);
const same = (a: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }, b: typeof a) =>
  Math.max(Math.abs(a.min.x - b.min.x), Math.abs(a.min.y - b.min.y), Math.abs(a.min.z - b.min.z), Math.abs(a.max.x - b.max.x), Math.abs(a.max.y - b.max.y), Math.abs(a.max.z - b.max.z)) < 1e-3;

describe('the journey: every runnable face the legs declare is on the built level', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: legs 2–4's run-rock / runnable faces exist by tag and box`, T, () => {
      const L = buildJourney(seed);
      const P = JOURNEY_PARTS.get(L)!;
      const missing: string[] = [];
      const counts: string[] = [];
      P.legs.forEach((leg, i) => {
        const faces = leg.solids.filter((s) => FACE_TAGS.has(s.tag ?? ''));
        counts.push(`leg ${i + 2}: ${faces.length}`);
        for (const f of faces) if (!L.solids.some((q) => q.tag === f.tag && same(q.box, f.box))) missing.push(`leg ${i + 2} ${f.tag} x ${f.box.min.x.toFixed(2)}…${f.box.max.x.toFixed(2)} z ${f.box.min.z.toFixed(2)}…${f.box.max.z.toFixed(2)}`);
      });
      console.log(`FACES seed ${seed}: ${counts.join(', ')}; missing ${missing.length}${missing.length ? ': ' + missing.join('; ') : ''}`);
      expect(missing).toEqual([]);
    });
});

describe("the journey, leg 2's gap on the BUILT level (the real player)", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: the face where the leg built it, the jump 5 / 5, the face run 5 / 5, the way back (from the pool: logged)`, T, () => {
      const L: Level = buildJourney(seed);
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
      for (const j of [1, 2, 3, 4, 5]) {
        const { sim, p } = rig({ x: (G.south.min.x + G.south.max.x) / 2, z: G.south.max.z - 4.5 });
        longJump(sim, p, { target: far, rise: 0, onto: 'solid', jitter: { ticks: 3, yaw: 0.1, seed: j } });
        if (onFar(p.pos)) jump++;
      }
      let run = 0;
      if (face)
        for (const j of [1, 2, 3, 4, 5]) {
          const runX = face.box.max.x;
          const { sim, p } = rig({ x: runX + 3.5, z: G.south.max.z - 6 });
          const r = wallRun(sim, p, { wall: { from: { x: runX, z: face.box.min.z }, to: { x: runX, z: face.box.max.z } }, entry: 'sprint', exit: 'jumpOff', target: far, double: false, dash: false, aimAlong: 1.5, jitter: { ticks: 3, yaw: 0.1, seed: j } });
          if (r.ran && r.firstGround && onFar(r.firstGround)) run++;
        }
      // from the pool under the gap: a long jump at the far deck from 12 points in the water, none reach it
      let fromPool = 0;
      let tries = 0;
      for (const x of [-35.5, -33.5, -31.5]) for (const z of [162, 164.5, 167, 169.5]) {
        const { sim, p } = rig({ x, z });
        if (p.pos.y > G.road - 3) continue;
        tries++;
        longJump(sim, p, { target: far, rise: 0, onto: 'solid' });
        for (let k = 0; k < 90; k++) sim.step(emptyInput(), FIXED_DT);
        if (onFar(p.pos)) fromPool++;
      }
      const back = rig({ x: -36, z: 163 }, Math.PI);
      const r = driveRoute(back.sim, back.p, [{ x: -36, z: 163 }, { x: -38, z: 153 }, { x: -38, z: 151.5 }, { x: -29.5, z: 152.5 }], { legTimeout: 30 });
      console.log(`GAP seed ${seed}: the face ${face ? `on the level (x ${face.box.min.x.toFixed(2)}…${face.box.max.x.toFixed(2)}, z ${face.box.min.z.toFixed(2)}…${face.box.max.z.toFixed(2)}, top ${face.box.max.y.toFixed(2)})` : 'MISSING from the level'}; jump ${jump}/5; face run ${face ? `${run}/5` : 'n/a'}; from the pool ${fromPool}/${tries}; way back ${r.failure ?? 'ok'} at y ${back.p.pos.y.toFixed(2)}`);
      expect(face, 'the gap face is on the level').toBeTruthy();
      expect(jump).toBe(5);
      expect(run).toBe(5);
      expect(r.failure).toBeNull();
    });
  // FROM THE POOL: the pool's north end rises out of the water (ground 20.88 at z 172, water 21.3) right under the north
  // stub's lip (24.43, ≈ 3.5 m up): a faller wades north and mantles onto the far deck (4 / 8 from the pool's points with
  // the face, 11 / 12 without, every seed). The terrain's pool, not the face: the lead rules whether a fall may come out
  // forward; until then this is named, not asserted
  it.todo("nothing from the gap's pool reaches the far deck (the pool's north end is ≈ 3.5 m under the north stub's lip): the lead's ruling");
});
