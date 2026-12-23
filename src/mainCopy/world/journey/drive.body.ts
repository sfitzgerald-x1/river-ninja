// THE JOURNEY, LEG 2 — the REAL player (createPlayer) driven along the leg (the world coder's `driveRoute`), from the
// forest gate to the court bridge's far end: the ford, the hamlet lane past its shrine, the road north, the cliff road's
// gap crossed with movement's best long jump (`longJump`, jumpkit.ts), the spur stair, the Spur shrine, the court
// bridge. No enemies (the leg's squads are checked by `journeyProblems`). Then the gap alone, 5 jittered tries (a decent
// player makes it 5 of 5), and the pool's way back to the road.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createPlayer, type Player } from '../../mechanics/player';
import { longJump, wallRun } from '../../mechanics/player/jumpkit';
import { driveRoute } from '../../poc/world/routeDriver';
import type { RoutePoint } from '../riverValley';
import { composeLeg2 } from './compose';
import { LEG2_ROAD_IDS } from './leg2';

let C = composeLeg2(1);
let L = C.level;
let G = C.structures.checks.gap!;
/** Point the module's leg at another seed (the full drive runs seeds 1–3; the gap tests seed 1). */
const useSeed = (seed: number) => {
  C = seed === 1 ? BASE : composeLeg2(seed);
  L = C.level;
  G = C.structures.checks.gap!;
};
const BASE = C;
const T = { timeout: 600_000 };

/** The leg's walked line from the forest gate to the gap's near deck, and from the far deck to the court bridge's end. */
function routes(): { before: RoutePoint[]; after: RoutePoint[] } {
  const road = C.structures.checks.road;
  const nearZ = G.south.max.z - 1.5;
  const farZ = G.north.min.z + 1.5;
  const before: RoutePoint[] = [{ x: -29.5, z: -10 }];
  const after: RoutePoint[] = [{ x: (G.north.min.x + G.north.max.x) / 2, z: farZ }];
  for (const p of road) {
    if (p.z < -10) continue;
    if (p.z < G.south.min.z - 1) before.push({ x: p.x, z: p.z });
    else if (p.z > G.north.max.z) after.push({ x: p.x, z: p.z });
  }
  before.push({ x: (G.south.min.x + G.south.max.x) / 2, z: G.south.min.z + 0.5 }, { x: (G.south.min.x + G.south.max.x) / 2, z: nearZ - 2.5 });
  // on past the court approach's last point: over the court bridge to its far end
  const br = C.structures.checks.bridges.find((b) => b.name === 'court-bridge')!.box;
  const cx = (br.min.x + br.max.x) / 2;
  const i = after.findIndex((p) => p.z > br.min.z - 2);
  after.splice(i < 0 ? after.length : i, after.length, { x: cx, z: br.min.z - 1.5 }, { x: cx, z: br.max.z - 0.6 });
  return { before, after };
}

function rig(at: { x: number; z: number }, yaw = 0): { sim: Sim; p: Player } {
  const sim = new Sim(structuredClone(L));
  const p = createPlayer({ spawn: { x: at.x, y: sim.physics.groundHeight(at.x, at.z).y, z: at.z }, yaw });
  sim.add(p);
  for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
  return { sim, p };
}

/** Across the gap from the near deck (`longJump` sprinting from 4 m before its end). */
function jumpGap(sim: Sim, p: Player, seed?: number) {
  const target = { x: (G.north.min.x + G.north.max.x) / 2, z: G.north.min.z + 2 };
  return longJump(sim, p, { target, rise: 0, onto: 'solid', ...(seed !== undefined ? { jitter: { ticks: 3, yaw: 0.1, seed } } : {}) });
}
const onFarDeck = (p: Player) => p.pos.z >= G.north.min.z - 0.1 && p.pos.y > G.road - 0.3;

describe('the journey, leg 2: the real player', () => {
  for (const seed of [3, 2, 1])
  it(`seed ${seed}, from the forest gate to the court bridge: both shrines in order, the gap jumped`, T, () => {
    void LEG2_ROAD_IDS;
    useSeed(seed);
    const { before, after } = routes();
    const { sim, p } = rig(before[0], 0.07);
    const r1 = driveRoute(sim, p, before, { legTimeout: 30 });
    console.log(`JOURNEY drive seed ${seed} to the gap: ${r1.legs}/${before.length - 1} legs, ${(r1.steps * FIXED_DT).toFixed(0)} s, shrines ${r1.shrines.join(',')}, failure ${r1.failure}`);
    expect(r1.failure).toBeNull();
    const j = jumpGap(sim, p);
    console.log(`JOURNEY the gap (${G.length.toFixed(1)} m deck to deck): landed (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(1)}) standing ${j.standing}`);
    expect(onFarDeck(p)).toBe(true);
    const r2 = driveRoute(sim, p, [{ x: p.pos.x, z: p.pos.z }, ...after], { legTimeout: 30 });
    console.log(`JOURNEY drive on to the court bridge: ${r2.legs}/${after.length} legs, ${(r2.steps * FIXED_DT).toFixed(0)} s, shrines ${r2.shrines.join(',')}, failure ${r2.failure}`);
    expect(r2.failure).toBeNull();
    const shrines = L.checkpoints.filter((c) => c.shrine && c.leg === 2).map((c) => c.id);
    expect([...r1.shrines, ...r2.shrines]).toEqual(shrines);
  });

  it('the gap: 5 of 5 jittered long jumps from the near deck land on the far one', T, () => {
    const start = { x: (G.south.min.x + G.south.max.x) / 2, z: G.south.max.z - 4.5 };
    let ok = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const { sim, p } = rig(start, 0);
      jumpGap(sim, p, seed);
      if (onFarDeck(p)) ok++;
      console.log(`JOURNEY gap try ${seed}: (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(1)})`);
    }
    expect(ok).toBe(5);
  });

  it('the gap ALONG THE FACE: a sprint entry runs it and jumps off onto the far deck, no double jump or dash — 5 of 5 jittered', T, () => {
    const F = G.face!;
    const runX = F.max.x; // the face's road side
    let ok = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const { sim, p } = rig({ x: runX + 3.5, z: G.south.max.z - 6 }, 0);
      const r = wallRun(sim, p, { wall: { from: { x: runX, z: F.min.z }, to: { x: runX, z: F.max.z } }, entry: 'sprint', exit: 'jumpOff', target: { x: (G.north.min.x + G.north.max.x) / 2, z: G.north.min.z + 2 }, double: false, dash: false, aimAlong: 1.5, jitter: { ticks: 3, yaw: 0.1, seed } });
      const landed = r.firstGround && r.firstGround.z >= G.north.min.z - 0.1 && r.firstGround.y > G.road - 0.3;
      if (r.ran && landed) ok++;
      console.log(`JOURNEY the gap along the face, try ${seed}: ran ${r.ran} ${r.ranAlong.toFixed(1)} m, first ground ${r.firstGround ? `(${r.firstGround.x.toFixed(1)}, ${r.firstGround.y.toFixed(2)}, ${r.firstGround.z.toFixed(1)})` : 'none'}`);
    }
    expect(ok).toBe(5);
  });

  it("the pool's way back: from the water to the road south of the gap", T, () => {
    const { sim, p } = rig({ x: -36, z: 163 }, Math.PI);
    const r = driveRoute(sim, p, [{ x: -36, z: 163 }, { x: -38, z: 153 }, { x: -38, z: 151.5 }, { x: -29.5, z: 152.5 }], { legTimeout: 30 });
    console.log(`JOURNEY the way back: ${r.legs} legs, failure ${r.failure}, at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(1)})`);
    expect(r.failure).toBeNull();
    expect(p.pos.y).toBeGreaterThan(G.road - 0.3);
  });
});
