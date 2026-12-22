// THE FINISHED LEVEL BY DEFAULT (every PR; the lead's CI budget): the cheap structural and single-shot checks on the real
// `buildJourney(1)` — the seed the game ships — built ONCE for this file (./mode.ts's finished mode; each composeLegN(1)
// is the leg-shaped view of that one level). Everything heavier (the matrices, the N-of-30 / N-of-60 rows, seeds 2 and 3,
// the drives, the lake, the pagoda, the lantern stop) runs in the LONG FORM (`JOURNEY_LONG=1`): the `*.finished*.test.ts`
// files and the composed leg suites. Here:
//  - `journeyProblems` for legs 2, 3 and 4 on seed 1 (leg 4's squads held while main's skeleton carries none of them);
//  - the margins: the watchtower archer beyond every ground within 38 m by 0.8 m (Phase's lip; a level fix's pin), the pit →
//    the far deck against Phase's lip, the entry deck and stair top beyond Phase's air reach of the annex and court;
//  - ONE chain crossing per slot gorge (leg 3: two kicks; leg 4: two kicks from the west face's start);
//  - leg 3's lesson ONCE on SEED 2 (the seed whose outcrop ended the run: a level fix's pin).
import { barnArcherProblem, isRoadShrine, towerStands } from './stablesView';
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer, type Player } from '../../mechanics/player';
import { slotChain } from '../../mechanics/player/jumpkit';
import { KIT_PHASE, LEG4_JOURNEY } from '../relief';
import { composeLeg2, composeLeg3, composeLeg4 } from './compose';
import { LEG3_GORGE, LEG3_LESSON } from './leg3';
import { setFinishedMode } from './mode';
import { journeyProblems } from './validate';
import { floodFrom } from './forestHunt';
import { PhysicsWorld } from '../../core/physics';
import { ozDeep } from './stretch.testkit';

setFinishedMode(true, 1);
const T = { timeout: 300_000 };
const PENDING = /PENDING/;
const rig = (l: Level, at: { x: number; z: number }, yaw = 0): { sim: Sim; p: Player } => {
  const sim = new Sim(structuredClone(l));
  const p = createPlayer({ spawn: { x: at.x, y: sim.physics.groundHeight(at.x, at.z).y, z: at.z }, yaw });
  sim.add(p);
  for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
  return { sim, p };
};
const boxBoxD = (a: Box3, b: Box3) => Math.hypot(Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x), Math.max(0, a.min.z - b.max.z, b.min.z - a.max.z));

describe('the finished level (seed 1, by default): journeyProblems, the margins, one chain per gorge, the lesson on seed 2', () => {
  it('journeyProblems: legs 2, 3 and 4 clean on seed 1 (leg 4 held while the skeleton carries none of its enemies)', T, () => {
    for (const C of [composeLeg2(1), composeLeg3(1), composeLeg4(1)]) {
      const leg = C.structures.leg;
      const ours = C.level.spawns.enemies.filter((e) => e.leg === leg).length;
      const p = journeyProblems(C.level, C.structures, C.ctx, { held: true }).filter((q) => !PENDING.test(q));
      console.log(`FINISHED leg ${leg} seed 1: ${ours} enemies of the leg on the level; ${p.length} problems${p.length ? '\n  ' + p.join('\n  ') : ''}`);
      expect(p).toEqual([]);
    }
  });

  it('the margins: the watchtower archer (> 0.8 m beyond Phase\'s lip from every ground within 38 m); the pit → the far deck; the entry deck → the annex and court', T, () => {
    const C = composeLeg4(1);
    const J = ozDeep(LEG4_JOURNEY, C.level); // (the layout in OLD coordinates, read on the stretched level)
    const G = J.gorge;
    const tower = towerStands(C.level); // (the new valley: gone for the rock face, on record; its archer's post is the barn's board)
    if (!tower) expect(barnArcherProblem(C.level)).toBeNull();
    const archer = C.structures.squads.find((s) => s.key === 'tower')?.members[0];
    const phys = new Sim(structuredClone(C.level)).physics;
    let worst = Infinity;
    const TW = J.village.tower;
    const shrine = C.level.checkpoints.find(isRoadShrine)!;
    const walked = floodFrom(phys.terrain, new PhysicsWorld({ terrain: C.level.terrain, solids: [], zones: [], rivers: [...C.level.rivers] } as unknown as Level), shrine.pos.x, shrine.pos.z);
    if (tower && archer) for (let dx = -42; dx <= 42; dx++)
      for (let dz = -42; dz <= 42; dz++) {
        const x = archer.pos.x + dx;
        const z = archer.pos.z + dz;
        const d = Math.hypot(Math.max(0, TW.x0 - x, x - TW.x1), Math.max(0, TW.z0 - z, z - TW.z1));
        // (ground a player REACHES only: walkable and joined to the village by walkable ground — the spur's crest and the east
        // wall's rim are no ground anybody stands on)
        if (d <= 38 && walked(x, z)) worst = Math.min(worst, archer.pos.y - (phys.terrain.height(x, z) + KIT_PHASE.lip(d)));
      }
    const floor = Math.max(...[G.x - 1.5, G.x, G.x + 1.5].map((x) => phys.terrain.height(x, G.far.z0 - 2.5)));
    const pit = G.far.y - floor - KIT_PHASE.lip(1);
    const entry: Box3 = { min: { x: G.entry.x0, y: 0, z: G.stair.z1 - 2 }, max: { x: G.entry.x1, y: G.entry.y, z: G.entry.z1 } };
    const reach = [J.a4.annex[0], J.a4.pad].map((r) => boxBoxD(entry, { min: { x: r.x0, y: 0, z: r.z0 }, max: { x: r.x1, y: J.Y, z: r.z1 } }));
    console.log(`FINISHED margins seed 1: the watchtower archer ${worst.toFixed(2)} m (> 0.8); the pit → the far deck ${pit.toFixed(2)} m (≥ 1.0); the entry deck → the annex ${reach[0].toFixed(1)} m, the court ${reach[1].toFixed(1)} m (> ${KIT_PHASE.airMax.toFixed(2)})`);
    if (tower) expect(worst < Infinity, 'the tower stands, so its margin was measured').toBe(true);
    expect(worst).toBeGreaterThan(0.8);
    expect(pit).toBeGreaterThanOrEqual(1.0);
    for (const d of reach) expect(d).toBeGreaterThan(KIT_PHASE.airMax);
  });

  it('ONE chain crossing per slot gorge (leg 3: two kicks; leg 4: two kicks from the west face\'s start)', T, () => {
    // leg 3
    const C3 = composeLeg3(1);
    const G3 = LEG3_GORGE;
    const E = G3.faces.find((f) => f.side === G3.entryFace)!.box;
    const lip3 = G3.entryDeck.z1;
    const a = rig(C3.level, { x: E.min.x - 3.5, z: lip3 - 6.5 });
    const r3 = slotChain(a.sim, a.p, { wall: { from: { x: E.min.x, z: lip3 - 2 }, to: { x: E.min.x, z: E.max.z } }, exchanges: 2, jitter: { ticks: 3, yaw: 0.1, seed: 1 } });
    const on3 = !!r3.firstGround && r3.firstGround.z >= G3.farDeck.z0 - 0.1 && r3.firstGround.y >= G3.farDeck.y - 0.3;
    // leg 4
    const C4 = composeLeg4(1);
    const G4 = ozDeep(LEG4_JOURNEY.gorge, C4.level); // (the layout is in OLD coordinates: read on the stretched level)
    const runX = G4.faces.west.x1;
    const b = rig(C4.level, { x: runX + 3.5, z: G4.entry.z0 - 5.5 });
    const r4 = slotChain(b.sim, b.p, { wall: { from: { x: runX, z: G4.entry.z0 + 0.5 }, to: { x: runX, z: G4.faces.west.z1 } }, exchanges: 2, jitter: { ticks: 3, yaw: 0.1, seed: 1 } });
    const on4 = !!r4.firstGround && r4.firstGround.z >= G4.far.z0 - 0.1 && r4.firstGround.y >= G4.far.y - 0.3;
    const fmt = (r: typeof r3) => `${r.runs.length} runs (${r.runs.map((q) => q.length.toFixed(1)).join(' / ')} m), first ground ${r.firstGround ? `(${r.firstGround.x.toFixed(1)}, ${r.firstGround.y.toFixed(2)}, ${r.firstGround.z.toFixed(1)})` : 'none'}`;
    console.log(`FINISHED chain seed 1: leg 3 ${fmt(r3)} ${on3 ? 'ACROSS' : 'SHORT'}; leg 4 ${fmt(r4)} ${on4 ? 'ACROSS' : 'SHORT'}`);
    expect(on3).toBe(true);
    expect(on4).toBe(true);
  });

  it("leg 3's lesson ONCE on SEED 2 (the seed whose outcrop ended the run before the lesson cleared its slot)", T, () => {
    const C = composeLeg3(2);
    const Ls = LEG3_LESSON;
    const start = { x: Ls.x1 + 5, z: Ls.south - 1.2 };
    const aim = { x: Ls.x1 - 0.5, z: Ls.north - 0.5 };
    const { sim, p } = rig(C.level, start, Math.atan2(aim.x - start.x, aim.z - start.z));
    const res = slotChain(sim, p, { wall: { from: { x: Ls.x1, z: Ls.north }, to: { x: Ls.x0, z: Ls.north } }, exchanges: 1, entry: 'sprint', jitter: { ticks: 3, yaw: 0.1, seed: 1 } });
    const g = res.firstGround;
    const across = !!g && g.x <= Ls.dip.x0 && g.y >= Ls.dip.floor + 0.8;
    console.log(`FINISHED lesson seed 2: ${res.runs.length} runs (${res.runs.map((r) => r.length.toFixed(1)).join(' / ')} m), first ground ${g ? `(${g.x.toFixed(1)}, ${g.y.toFixed(2)}, ${g.z.toFixed(1)})` : 'none'} ${across ? 'ACROSS' : 'in the dip'}`);
    expect(across).toBe(true);
  });
});
