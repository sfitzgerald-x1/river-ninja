// The user: hearts no longer come back by waiting. "No, only shrines, stealth kills, finishers and finds heal." (A mini-boss's
// fall, the Shogun's doors, a new pip and a resume still do.) The real player with the game's own numbers.
// Stealth kills, finishers, the boss's beads and the ink caches have their own tests; they all run with waiting switched off.
import { describe, expect, it } from 'vitest';
import type { Actor, GameEvents, Level, SimContext } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { scriptedInput } from '../core/input';
import { box3 } from '../core/math';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { createCombatKit } from '../mechanics/combat';
import { createPlayer } from '../mechanics/player';
import { REWARD } from '../mechanics/shared/tuning';
import { Pickups } from './pickups';
import { healAtShrine, resumePlayer } from './resume';

const level = (): Level =>
  ({ terrain: terrainFromFn(-60, -60, 1, 121, 121, () => 0), solids: [], zones: [], rivers: [], decor: [], forts: [], pickups: [{ id: 1, pos: { x: 0, y: 0, z: 0 }, kind: 'pip' }],
    bounds: box3(-60, -10, -60, 60, 60, 60), spawns: { player: { x: 0, y: 0, z: 0 }, playerYaw: 0, enemies: [] }, checkpoints: [{ id: 1, pos: { x: 0, y: 0, z: 0 } }] }) as unknown as Level;
const page = () => {
  const lv = level();
  const sim = new Sim(lv);
  const player = createPlayer({ spawn: lv.spawns.player, yaw: 0, combat: createCombatKit().combat, autoRespawn: false });
  sim.add(player);
  player.bindEvents(sim.events);
  let ctx!: SimContext;
  const run = (seconds: number) => { for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) ctx = sim.step(scriptedInput([]), FIXED_DT); return ctx; };
  const hurtTo = (hp: number) => {
    run(3); // (no mercy window left)
    player.receiveHit({ attackerId: 0, kind: 'hazard', damage: player.hp() - hp, knockback: { x: 0, y: 0, z: 0 }, pos: { ...player.pos }, heavy: false }, sim.context(scriptedInput([]), FIXED_DT));
    expect(player.hp()).toBe(hp);
  };
  return { lv, sim, player, run, hurtTo };
};
/** A boss in his fight with the player, who does nothing. */
const boss = (engaged: () => boolean): Actor =>
  ({ id: 900, kind: 'shogun', faction: 'enemy', pos: { x: 0, y: 0, z: 12 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, alive: () => true, hp: () => 10, maxHp: () => 10, awareness: () => 'alert', notice: () => undefined,
    bounds: () => box3(-0.8, 0, 11.2, 0.8, 2.9, 12.8), bossInfo: () => ({ name: 'Boss', fortId: 1, engaged: engaged(), phase: 1 }), update: () => undefined, view: () => ({ id: 900, anim: 'idle' }), receiveHit: () => ({ applied: false, damage: 0, killed: false }) }) as unknown as Actor;
const FIVE_MIN = 300;

describe('hearts do not come back by waiting', () => {
  it('the switch is off', () => expect(REWARD.regenByWaiting).toBe(false));

  it('five minutes standing still at one heart, on a plain checkpoint too: one heart', { timeout: 60_000 }, () => {
    const g = page();
    g.hurtTo(1);
    g.run(FIVE_MIN);
    expect(g.player.hp()).toBe(1);
  });

  it('five minutes of a boss fight, and five more after he has let go', { timeout: 60_000 }, () => {
    const g = page();
    let on = true;
    g.sim.add(boss(() => on));
    g.hurtTo(2);
    g.run(FIVE_MIN);
    on = false;
    g.run(FIVE_MIN);
    expect(g.player.hp()).toBe(2);
  });

  it('after a death: back with full hearts, and what he loses then stays lost', { timeout: 60_000 }, () => {
    const g = page();
    g.hurtTo(1);
    g.hurtTo(0);
    expect(g.player.alive()).toBe(false);
    resumePlayer(g.player, { x: 0, y: 0, z: 0 }, g.run(2.2));
    expect(g.player.hp()).toBe(g.player.maxHp());
    g.hurtTo(1);
    g.run(FIVE_MIN);
    expect(g.player.hp()).toBe(1);
  });

  it('after a reload (a new page: full hearts), the same', { timeout: 60_000 }, () => {
    const g = page();
    expect(g.player.hp()).toBe(g.player.maxHp());
    g.hurtTo(3);
    g.run(FIVE_MIN);
    expect(g.player.hp()).toBe(3);
  });

  it('a shrine, an ink cache, a new pip and a boss’s fall heal as before', () => {
    const g = page();
    const heals: GameEvents['heal'][] = [];
    g.sim.events.on('heal', (e) => heals.push(e));
    const max = g.player.maxHp();
    g.hurtTo(1);
    expect([Pickups.of(g.lv).step(g.player, g.sim.events), g.player.hp()]).toEqual([1, 2]);
    expect([healAtShrine(g.player, g.sim.events), g.player.hp(), heals]).toEqual([max - 2, max, [{ amount: max - 2, source: 'shrine' }]]);
    g.hurtTo(1);
    g.sim.events.emit('maxHealthUp', { maxHp: max + 1, kills: 10, nextAt: null, prevAt: 10, gained: true });
    expect([g.player.hp(), g.player.maxHp()]).toEqual([2, max + 1]);
    g.player.restore?.(g.run(FIXED_DT));
    expect(g.player.hp()).toBe(max + 1);
  });
});
