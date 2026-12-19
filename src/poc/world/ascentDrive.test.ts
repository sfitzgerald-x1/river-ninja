// The ascent with the REAL player: driven bottom to top along the run (stairs, the toll bridge, the pond's arched
// bridge and stepping stones, every arena's floor and exit) at full health — once with no enemies, once with every
// squad and boss present but the player ghosted (sim.player = null: nobody targets him). Arena gates stay open (no
// boss engages). Then each closed arena gate holds the real player back.
import { describe, expect, it } from 'vitest';
import type { Box3 } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createShogun } from '../../mechanics/boss';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja } from '../../mechanics/enemies';
import { createPlayer } from '../../mechanics/player';
import { spawnEnemies } from '../../mechanics/shared/enemy';
import { ASCENT_ROUTE, buildAscent } from '../../world/ascent';
import { driveRoute } from './routeDriver';
import { beyondSeal } from '../../world/ascent/closure';
/** Each arena's exit on the run (x, z). */
const A_EXIT: Record<number, [number, number]> = { 1: [-2, -127], 2: [-11, 30], 3: [46, 149] };

const level = buildAscent(1);

function run(enemies: boolean) {
  const lv = structuredClone(level);
  const sim = new Sim(lv);
  const kit = createCombatKit();
  const player = createPlayer({ spawn: lv.spawns.player, yaw: lv.spawns.playerYaw, combat: kit.combat });
  sim.add(player);
  if (enemies) {
    spawnEnemies(lv, { ninja: createNinja, shogun: createShogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
    sim.player = null;
  }
  for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
  return { sim, player, r: driveRoute(sim, player, ASCENT_ROUTE, { legTimeout: 30 }) };
}

describe('the ascent with the real player', () => {
  it('bottom to top, no enemies: every leg, every checkpoint, full health', { timeout: 300_000 }, () => {
    const { r, player } = run(false);
    console.log(`ascent, no enemies: ${r.legs}/${ASCENT_ROUTE.length - 1} legs in ${(r.steps * FIXED_DT).toFixed(0)} s sim, checkpoints ${r.checkpoints.join(',')}, shrines ${r.shrines.join(',')}, hp ${r.hp}`);
    expect(r.failure).toBeNull();
    // every plain checkpoint (shrines emit no checkpoint event: movement's P-SHRINE) …
    expect(new Set(r.checkpoints).size).toBe(level.checkpoints.filter((c) => !c.shrine).length);
    // … and the resume shrines reached in route order (the game marks one reached within 4 m)
    expect(r.shrines).toEqual(level.checkpoints.filter((c) => c.shrine).map((c) => c.id));
    expect(r.damage).toBe(0);
    expect(player.hp()).toBe(player.maxHp());
  });

  it('bottom to top with every squad and boss present, the player ghosted', { timeout: 300_000 }, () => {
    const { r } = run(true);
    console.log(`ascent, enemies present (ghost): ${r.legs}/${ASCENT_ROUTE.length - 1} legs, checkpoints ${r.checkpoints.join(',')}, shrines ${r.shrines.join(',')}, hp ${r.hp}`);
    expect(r.failure).toBeNull();
    expect(new Set(r.checkpoints).size).toBe(level.checkpoints.filter((c) => !c.shrine).length);
    expect(r.shrines).toEqual(level.checkpoints.filter((c) => c.shrine).map((c) => c.id));
  });

  it('the seals with the real player (main\'s motor): along the run the closed seal stops him at the stair\'s foot, and with the seals open (bossDefeated) he WALKS 14 m past it (the entrance gate is a soft line: leaving the arena is allowed)', { timeout: 300_000 }, () => {
    for (const f of level.forts.filter((ff) => ff.seal?.length)) {
      const run = (lv: typeof level, pts: { x: number; z: number }[]) => {
        const sim = new Sim(lv);
        const player = createPlayer({ spawn: lv.spawns.player, yaw: 0 });
        sim.add(player);
        player.teleport({ x: pts[0].x, y: sim.physics.groundHeight(pts[0].x, pts[0].z).y + 0.02, z: pts[0].z }, sim.context(emptyInput(), FIXED_DT));
        const r = driveRoute(sim, player, pts, { legTimeout: 10 });
        return { r, p: { ...player.motor.pos } };
      };
      const withDoors = (boxes: Box3[]) => {
        const lv = structuredClone(level);
        lv.solids.push(...boxes.map((box, i) => ({ id: 99000 + f.id * 10 + i, box, material: 'wood' as const, tag: 'gate' })));
        return lv;
      };
      // the way on: along the run's route from the arena's exit to 14 m past the seal
      const seal = f.seal![f.seal!.length - 1];
      const probes = beyondSeal(seal);
      const exitIdx = ASCENT_ROUTE.findIndex((q) => Math.hypot(q.x - (A_EXIT[f.id]?.[0] ?? 0), q.z - (A_EXIT[f.id]?.[1] ?? 0)) < 1.5);
      const sIdx = ASCENT_ROUTE.findIndex((q, k) => k > exitIdx && Math.hypot(q.x - probes[6].x, q.z - probes[6].z) < 15);
      const legs = [...ASCENT_ROUTE.slice(exitIdx, Math.max(sIdx, exitIdx + 1)).map((q) => ({ x: q.x, z: q.z, move: q.move })), { x: probes[6].x, z: probes[6].z }];
      const sealed = run(withDoors([...f.seal!]), legs);
      expect(sealed.r.failure, `arena ${f.id}: the closed seal stops the walk`).not.toBeNull();
      const open = run(withDoors([]), legs);
      expect(open.r.failure, `arena ${f.id}: with the seals open the way on is a walk (${open.r.failure})`).toBeNull();
    }
  });
});
