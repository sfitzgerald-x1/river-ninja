// The ascent with the REAL player: driven bottom to top along the run (stairs, the toll bridge, the pond's arched
// bridge and stepping stones, every arena's floor and exit) at full health — once with no enemies, once with every
// squad and boss present but the player ghosted (sim.player = null: nobody targets him). Arena gates stay open (no
// boss engages). Then each closed arena gate holds the real player back.
import { describe, expect, it } from 'vitest';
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
    console.log(`ascent, no enemies: ${r.legs}/${ASCENT_ROUTE.length - 1} legs in ${(r.steps * FIXED_DT).toFixed(0)} s sim, checkpoints ${r.checkpoints.join(',')}, hp ${r.hp}`);
    expect(r.failure).toBeNull();
    expect(new Set(r.checkpoints).size).toBe(level.checkpoints.length);
    expect(r.damage).toBe(0);
    expect(player.hp()).toBe(player.maxHp());
  });

  it('bottom to top with every squad and boss present, the player ghosted', { timeout: 300_000 }, () => {
    const { r } = run(true);
    console.log(`ascent, enemies present (ghost): ${r.legs}/${ASCENT_ROUTE.length - 1} legs, checkpoints ${r.checkpoints.join(',')}, hp ${r.hp}`);
    expect(r.failure).toBeNull();
    expect(new Set(r.checkpoints).size).toBe(level.checkpoints.length);
  });

  it('a closed arena gate holds the real player back (each arena with an exit)', { timeout: 300_000 }, () => {
    for (const f of level.forts.filter((ff) => ff.id < 4)) {
      const lv = structuredClone(level);
      lv.solids.push({ id: 99000 + f.id, box: f.gate!, material: 'wood', tag: 'gate' });
      const sim = new Sim(lv);
      const player = createPlayer({ spawn: lv.spawns.player, yaw: 0 });
      sim.add(player);
      // from the arena's middle, walk out through the exit gate's middle and on 6 m
      const c = f.courtyard;
      const g = f.gate!;
      const gx = (g.min.x + g.max.x) / 2;
      const gz = (g.min.z + g.max.z) / 2;
      const start = { x: (c.min.x + c.max.x) / 2, z: (c.min.z + c.max.z) / 2 };
      player.teleport({ x: start.x, y: sim.physics.groundHeight(start.x, start.z).y + 0.02, z: start.z }, sim.context(emptyInput(), FIXED_DT));
      const dx = gx - start.x;
      const dz = gz - start.z;
      const L = Math.hypot(dx, dz);
      const beyond = { x: gx + (dx / L) * 6, z: gz + (dz / L) * 6 };
      const r = driveRoute(sim, player, [{ x: start.x, z: start.z }, { x: gx, z: gz }, { x: beyond.x, z: beyond.z }], { legTimeout: 8 });
      expect(r.failure, `arena ${f.id}: the player stopped at the closed gate`).not.toBeNull();
      // every exit faces north (+z): the player is still south of the gate's far face
      expect(player.motor.pos.z, `arena ${f.id}`).toBeLessThan(g.max.z + 0.3);
    }
  });
});
