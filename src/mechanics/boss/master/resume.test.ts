// B-RESUME: death no longer ends the run — the player resumes at the last village shrine (`player.respawn(pos, ctx)`,
// `playerRespawn`). The Shogun master must stand down cleanly when the player dies and reappears 150 m away: aggro
// dropped, his bolts / burning ground gone, FULL health, the arena gate OPEN, latch / lost-player cleared; a beaten
// master stays beaten; a second approach starts a normal fight (engage, the gate shuts).
import { describe, expect, it } from 'vitest';
import type { InputState, Level } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { GateController } from '../../../core/gates';
import { emptyInput } from '../../../core/input';
import { box3, distXZ } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { terrainFromFn } from '../../../core/terrain';
import { createCombatKit } from '../../combat';
import { createPlayer, type Player } from '../../player';
import { deliverHit, makeHit } from '../../shared/damage';
import { fireField } from '../../shared/fire';
import { SHOGUN_MASTER as M } from '../../shared/tuning';
import type { ShogunMaster } from './master';
import { createShogunMaster } from './index';
import { at, masterSpawn, templeHall } from './testkit';

const FAR = at(0, 0, -170); // the shrine: 150 m+ from the hall

function world() {
  const level: Level = templeHall();
  // a run-sized ground so the resume pose 150 m away is standable
  level.bounds = box3(-200, -10, -200, 200, 40, 200);
  level.terrain = terrainFromFn(-200, -200, 2, 201, 201, () => 0);
  const sim = new Sim(level);
  const gates = new GateController(sim);
  const kit = createCombatKit();
  const player = createPlayer({ spawn: at(0, 0, -8), yaw: 0, combat: kit.combat, autoRespawn: false }) as Player;
  sim.add(player);
  const master = createShogunMaster(masterSpawn(), level, { shuriken: kit.shuriken }) as ShogunMaster;
  sim.add(master);
  const log: { type: string; t: number }[] = [];
  sim.events.onAny((type) => log.push({ type: type as string, t: sim.time }));
  const step = (i: InputState = emptyInput()) => {
    sim.step(i, FIXED_DT);
    gates.step();
  };
  const run = (s: number) => {
    for (let k = 0; k < Math.round(s / FIXED_DT); k++) step();
  };
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  const count = (type: string, after = -1) => log.filter((e) => e.type === type && e.t >= after - 1e-9).length;
  return { sim, gates, player, master, step, run, ctx, count, log };
}
// the lethal path: health to 0, then the player's own death (emits playerDied)
const kill = (w: ReturnType<typeof world>) => {
  const pl = w.player as unknown as { health: { hp: number }; die(c: unknown): void };
  pl.health.hp = 0;
  pl.die(w.ctx());
  expect(w.player.alive()).toBe(false);
};
// his burning ground: his own count, and every live patch in the hall (he is the only fire source here)
const hisFire = (w: ReturnType<typeof world>) => Math.max(w.master.debug().firePatches, fireField(w.sim.physics).views().length);
const hisBolts = (w: ReturnType<typeof world>) => w.sim.projectiles.filter((p) => p.alive() && p.view().owner === 'enemy').length;
const hurtHim = (w: ReturnType<typeof world>, dmg: number) =>
  deliverHit(w.ctx(), w.master, makeHit(w.player, w.master, { kind: 'swipe', damage: dmg, poiseDamage: 0, knockback: 0 }));

describe('B-RESUME: the Shogun master when the player dies and resumes 150 m away', () => {
  it('stands down: aggro dropped, his fire and bolts gone, FULL health, the gate OPEN, lost / latch cleared; a second approach is a normal fight', () => {
    const w = world();
    const m = w.master;
    w.master.notice(w.ctx(), { ...w.player.pos }, 'boss');
    w.run(1.5);
    expect(w.count('bossEngaged')).toBe(1);
    expect(w.gates.isClosed(7)).toBe(true);
    // a fight in progress: hurt into phase 2, a cast with its bolts in the air and burning ground lit
    hurtHim(w, M.hp * 0.4);
    expect(m.debug().phase).toBe(2);
    w.run(0.5);
    m.debugStartAttack('fire', w.ctx());
    // his bolts land and light the floor (the player steps aside, so they miss him and burst on the floor)
    for (let k = 0; k < 360 && hisBolts(w) === 0; k++) w.step();
    w.player.teleport(at(4, 0, -8), w.ctx());
    for (let k = 0; k < 360 && hisFire(w) === 0; k++) {
      w.step();
      if (hisBolts(w) > 0 && distXZ(w.player.pos, at(4, 0, -8)) < 0.5) w.player.teleport(at(-4, 0, -8), w.ctx());
    }
    expect(hisFire(w)).toBeGreaterThan(0);
    const before = { hp: m.hp(), bolts: hisBolts(w), fire: hisFire(w) };
    // the player dies; the body lies there a while (the death beat), then resumes at the shrine
    kill(w);
    const diedAt = w.sim.time;
    w.run(2);
    w.player.respawn(FAR, w.ctx());
    const resumedAt = w.sim.time;
    w.run(4);
    const d = m.debug();
    console.log(`[resume] master before death hp ${before.hp} bolts ${before.bolts} fire ${before.fire} · after: hp ${m.hp()} state ${d.state} phase ${d.phase} lost ${d.lostPlayer} fire ${hisFire(w)} bolts ${hisBolts(w)} gate closed ${w.gates.isClosed(7)} · disengaged ${w.count('bossDisengaged', diedAt)} hits on player after resume ${w.log.filter((e) => e.type === 'playerDamaged' && e.t > resumedAt).length}`);
    expect(w.count('bossDisengaged', diedAt)).toBe(1);
    expect(m.hp()).toBe(m.maxHp()); // (the stages: full = stage 1's pool)
    expect(d.phase).toBe(1);
    expect(d.lostPlayer).toBe(false);
    expect((m as unknown as { latched: boolean }).latched).toBe(false);
    expect((m as unknown as { engaged: boolean }).engaged).toBe(false);
    expect(hisFire(w)).toBe(0);
    expect(hisBolts(w)).toBe(0);
    expect(w.gates.isClosed(7)).toBe(false);
    expect(w.log.filter((e) => e.type === 'playerDamaged' && e.t > resumedAt).length).toBe(0);
    expect(distXZ(m.pos, masterSpawn().pos)).toBeLessThan(3); // back at (or walking to) his post
    // the second approach: a normal fight — he engages and the gate shuts
    const engagedBefore = w.count('bossEngaged');
    w.player.teleport(at(0, 0, -8), w.ctx());
    for (let k = 0; k < 600 && w.count('bossEngaged') === engagedBefore; k++) w.step();
    w.run(1);
    expect(w.count('bossEngaged')).toBe(engagedBefore + 1);
    expect(w.gates.isClosed(7)).toBe(true);
  });

  it('a BEATEN master stays beaten: no respawn, no engagement, the gate open', () => {
    const w = world();
    const m = w.master;
    w.master.notice(w.ctx(), { ...w.player.pos }, 'boss');
    w.run(1.5);
    // (the stages: two pools, the kneel's cap, ×0.5 outside an opening in stage 2 — and his counter, live in stage 2, would
    // kill a player who stands and lands light hits: the player is immune for the kill only)
    const real = (w.player as unknown as { receiveHit: unknown }).receiveHit;
    (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => ({ applied: false, damage: 0, killed: false });
    for (let k = 0; k < 160 && m.alive(); k++) {
      hurtHim(w, 60);
      w.run(0.3);
    }
    (w.player as unknown as { receiveHit: unknown }).receiveHit = real;
    expect(m.alive()).toBe(false);
    expect(w.count('bossDefeated')).toBe(1);
    kill(w);
    w.run(2);
    w.player.respawn(FAR, w.ctx());
    w.run(2);
    w.player.teleport(at(0, 0, -8), w.ctx());
    w.run(4);
    expect(m.alive()).toBe(false);
    expect(w.count('bossEngaged')).toBe(1);
    expect(w.count('bossDefeated')).toBe(1);
    expect(w.gates.isClosed(7)).toBe(false);
  });
});
