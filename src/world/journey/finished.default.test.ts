// THE FINISHED LEVEL BY DEFAULT (every PR; the lead's CI budget): the cheap structural and single-shot checks on the real
// `buildJourney(1)` — the seed the game ships — built ONCE for this file (./mode.ts's finished mode; each composeLegN(1)
// is the leg-shaped view of that one level). Everything heavier (the matrices, the N-of-30 / N-of-60 rows, seeds 2 and 3,
// the drives, the lake, the pagoda, the lantern stop) runs in the LONG FORM (`JOURNEY_LONG=1`): the `*.finished*.test.ts`
// files and the composed leg suites. Here:
//  - `journeyProblems` for legs 2, 3 and 4 on seed 1 (leg 4's squads held while main's skeleton carries none of them);
//  - the margins: the watchtower archer beyond every ground within 38 m by 0.8 m (Phase's lip; a level fix's pin), the pit →
//    the far deck against Phase's lip, the entry deck and stair top beyond Phase's air reach of the annex and court;
//  - ONE chain crossing per slot gorge (leg 3: two kicks; leg 4: two kicks from the west face's start).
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
import { besidesTheOldLeg } from './gardenLeg.testkit';
import { courtStands } from './palace/courtData';
import { LEG3_GORGE } from './leg3';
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

describe('the finished level (seed 1, by default): journeyProblems, the margins, one chain per gorge', () => {
  it('journeyProblems: legs 2, 3 and 4 clean on seed 1 (leg 4 held while the skeleton carries none of its enemies)', T, () => {
    for (const C of [composeLeg2(1), composeLeg3(1), composeLeg4(1)]) {
      const leg = C.structures.leg;
      const ours = C.level.spawns.enemies.filter((e) => e.leg === leg).length;
      const p = besidesTheOldLeg(C.level, journeyProblems(C.level, C.structures, C.ctx, { held: true }).filter((q) => !PENDING.test(q)));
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
    // (the Garden of the Four Seasons closed the gorge: no pit, no far deck, no annex. Who gets behind a shut gate there: palace/reach.test.ts)
    if (courtStands(C.level)) return;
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
    expect(on3, 'leg 3').toBe(true);
    // leg 4 (its gorge is closed where the Garden of the Four Seasons stands)
    const C4 = composeLeg4(1);
    if (courtStands(C4.level)) return;
    const G4 = ozDeep(LEG4_JOURNEY.gorge, C4.level); // (the layout is in OLD coordinates: read on the stretched level)
    const runX = G4.faces.west.x1;
    const b = rig(C4.level, { x: runX + 3.5, z: G4.entry.z0 - 5.5 });
    const r4 = slotChain(b.sim, b.p, { wall: { from: { x: runX, z: G4.entry.z0 + 0.5 }, to: { x: runX, z: G4.faces.west.z1 } }, exchanges: 2, jitter: { ticks: 3, yaw: 0.1, seed: 1 } });
    const on4 = !!r4.firstGround && r4.firstGround.z >= G4.far.z0 - 0.1 && r4.firstGround.y >= G4.far.y - 0.3;
    const fmt = (r: typeof r3) => `${r.runs.length} runs (${r.runs.map((q) => q.length.toFixed(1)).join(' / ')} m), first ground ${r.firstGround ? `(${r.firstGround.x.toFixed(1)}, ${r.firstGround.y.toFixed(2)}, ${r.firstGround.z.toFixed(1)})` : 'none'}`;
    console.log(`FINISHED chain seed 1: leg 3 ${fmt(r3)} ${on3 ? 'ACROSS' : 'SHORT'}; leg 4 ${fmt(r4)} ${on4 ? 'ACROSS' : 'SHORT'}`);
    expect(on4).toBe(true);
  });
});
