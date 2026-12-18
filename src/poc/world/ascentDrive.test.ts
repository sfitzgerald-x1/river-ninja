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

  it('closed doors hold the real player (main\'s motor): each arena\'s entrance (Fort.gate) and its exit door (Fort.seal[0]) — the player walks at each door from the arena\'s middle and stays inside; the opened exit lets him walk out', { timeout: 300_000 }, () => {
    const through = (lv: typeof level, door: Box3, c: Box3) => {
      const sim = new Sim(lv);
      const player = createPlayer({ spawn: lv.spawns.player, yaw: 0 });
      sim.add(player);
      const gx = (door.min.x + door.max.x) / 2;
      const gz = (door.min.z + door.max.z) / 2;
      const start = { x: (c.min.x + c.max.x) / 2, z: (c.min.z + c.max.z) / 2 };
      player.teleport({ x: start.x, y: sim.physics.groundHeight(start.x, start.z).y + 0.02, z: start.z }, sim.context(emptyInput(), FIXED_DT));
      const dx = gx - start.x;
      const dz = gz - start.z;
      const L = Math.hypot(dx, dz);
      const beyond = { x: gx + (dx / L) * 6, z: gz + (dz / L) * 6 };
      const r = driveRoute(sim, player, [{ x: start.x, z: start.z }, { x: gx, z: gz }, { x: beyond.x, z: beyond.z }], { legTimeout: 8 });
      const p = player.motor.pos;
      // past: how far the body's centre is beyond the door's OUTER face (the door's thin axis; < 0 = still inside)
      const alongX = door.max.x - door.min.x < door.max.z - door.min.z;
      const past = alongX ? (dx > 0 ? p.x - door.max.x : door.min.x - p.x) : dz > 0 ? p.z - door.max.z : door.min.z - p.z;
      return { failure: r.failure, inside: p.x >= c.min.x - 2.5 && p.x <= c.max.x + 2.5 && p.z >= c.min.z - 2.5 && p.z <= c.max.z + 2.5, past };
    };
    for (const f of level.forts.filter((ff) => ff.seal?.length)) {
      for (const [what, door] of [
        ['entrance', f.gate!],
        ['exit', f.seal![0]],
      ] as const) {
        const lv = structuredClone(level);
        lv.solids.push(...[f.gate!, ...f.seal!].map((box, i) => ({ id: 99000 + f.id * 10 + i, box, material: 'wood' as const, tag: 'gate' })));
        const r = through(lv, door, f.courtyard);
        expect(r.failure, `arena ${f.id} ${what}: the player stopped at the closed door`).not.toBeNull();
        expect(r.past, `arena ${f.id} ${what}: still on the arena side of the door`).toBeLessThan(0);
        expect(r.inside, `arena ${f.id} ${what}: still in the arena`).toBe(true);
      }
      // the boss falls: the exit door opens (the way-on seal is further on) and the player walks out without a jump
      const lv = structuredClone(level);
      lv.solids.push({ id: 99000 + f.id * 10, box: f.gate!, material: 'wood', tag: 'gate' });
      const r = through(lv, f.seal![0], f.courtyard);
      expect(r.failure, `arena ${f.id}: the opened exit lets the player walk out`).toBeNull();
      expect(r.past, `arena ${f.id}: walked out past the opened exit`).toBeGreaterThan(3);
    }
  });
});
