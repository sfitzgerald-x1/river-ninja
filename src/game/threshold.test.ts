// The full heal at the Shogun's doors (BarredGate.heal): every condition of the rule with its opposite, on the REAL player (his
// hearts, his feet on the ground) stepped as main.ts steps it: after the sim step, beside the shrine bells.
import { describe, expect, it } from 'vitest';
import type { BarredGate, GameEvents, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { scriptedInput } from '../core/input';
import { box3 } from '../core/math';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { createCombatKit } from '../mechanics/combat';
import { createPlayer } from '../mechanics/player';
import { BossFights } from './resume';
import { ThresholdHeal } from './threshold';

const HEAL = box3(-8, -0.5, 9, 8, 3, 14.5);
const gate = (id: number, heal?: BarredGate['heal']): BarredGate => ({ id, bar: [box3(-5, 0, 14, 5, 6, 15)], court: box3(-22, -0.5, -14, 22, 3, 14.5), groups: [513], ...(heal ? { heal } : {}) });

/** the Shogun's hall north of the gate, and another boss's far south */
const forts = [[1, -50, -40, 901], [4, 16, 40, 904]].map(([id, z0, z1, bossSpawnId]) => ({ id, name: `f${id}`, bounds: box3(-18, 0, z0, 18, 8, z1), courtyard: box3(-18, 0, z0, 18, 8, z1), entrances: [], bossSpawnId }));
const bosses = [{ id: 901, kind: 'shogun', boss: 'banditKing' }, { id: 904, kind: 'shogun', boss: 'shogun' }];

function rig(gates: BarredGate[] = [gate(7), gate(8, HEAL)], z = 11, enemies: object[] = bosses) {
  const level = {
    terrain: terrainFromFn(-60, -60, 1, 121, 121, () => 0), solids: [], zones: [], rivers: [], bounds: box3(-60, -10, -60, 60, 60, 60),
    spawns: { player: { x: 0, y: 0, z }, playerYaw: 0, enemies }, checkpoints: [], forts, decor: [], pickups: [], barredGates: gates,
  } as unknown as Level;
  const sim = new Sim(level);
  const kit = createCombatKit();
  let refills = 0;
  const refill = kit.combat.refill?.bind(kit.combat);
  kit.combat.refill = () => { refills++; refill?.(); };
  const player = createPlayer({ spawn: level.spawns.player, yaw: 0, combat: kit.combat, autoRespawn: false, maxHp: 7 }) as ReturnType<typeof createPlayer>;
  sim.add(player);
  const heal = new ThresholdHeal(level, sim.events, sim.physics);
  const fights = new BossFights();
  const seen: GameEvents['gateHeal'][] = [];
  sim.events.on('gateHeal', (e) => seen.push(e));
  let others = 0;
  const at = { spawning: false };
  for (const k of ['heal', 'pickup', 'maxHealthUp'] as const) sim.events.on(k, () => others++);
  const step = (down: string[] = [], n = 1, pressed: string[] = []) => {
    let got = 0;
    for (let i = 0; i < n; i++) {
      sim.step(scriptedInput(down as never[], pressed as never[]), FIXED_DT);
      got += heal.step(player, { grounded: player.view().grounded, spawning: at.spawning, inFight: fights.inFight(player.pos, forts, () => true), beaten: fights.beaten });
    }
    return got;
  };
  step([], 20); // (settle on the ground)
  const lift = (gateId = 8, restored = false) => sim.events.emit('barredGate', { gateId, pos: { x: 0, y: 3, z: 14.5 }, liftIn: 1.2, ...(restored ? { restored } : {}) });
  const hurt = (hp: number) => void (player.health.hp = hp);
  return { sim, player, fights, at, seen, step, lift, hurt, refills: () => refills, others: () => others };
}

describe('the full heal at a barred gate (BarredGate.heal)', () => {
  it('gate lifted, hurt, alive, on the ground, in the box, no fight: hearts to the current max, one gateHeal, nothing else restored', () => {
    const r = rig();
    r.hurt(2);
    r.lift();
    expect(r.step()).toBe(5);
    expect(r.player.hp()).toBe(7);
    expect(r.player.maxHp()).toBe(7);
    expect(r.seen).toEqual([{ gateId: 8, pos: { x: 0, y: 0, z: 11.75 }, amount: 5 }]);
    expect(r.step([], 60)).toBe(0);
    expect(r.seen.length).toBe(1);
    expect(r.refills()).toBe(0); // (no shuriken, no ability charge)
    expect(r.others()).toBe(0);
  });

  it('the gate still barred: nothing; another gate lifting does not count; then its own lift heals him where he stands', () => {
    const r = rig();
    r.hurt(2);
    expect(r.step([], 10)).toBe(0);
    r.lift(7);
    expect(r.step([], 10)).toBe(0);
    expect(r.player.hp()).toBe(2);
    r.lift(8);
    expect(r.step()).toBe(5);
  });

  it('a lift restored on a resume counts as a live one', () => {
    const r = rig();
    r.hurt(3);
    r.lift(8, true);
    expect(r.step()).toBe(4);
    expect(r.player.hp()).toBe(7);
  });

  it('already full: nothing changes and nothing is emitted; hurt again in the box, he is healed again', () => {
    const r = rig();
    r.lift();
    expect(r.step([], 30)).toBe(0);
    expect(r.seen).toEqual([]);
    r.hurt(6);
    expect(r.step()).toBe(1);
    r.hurt(1);
    expect(r.step()).toBe(6);
    expect(r.seen.map((e) => e.amount)).toEqual([1, 6]);
  });

  it('walks in from outside: not healed until his feet are in the box', () => {
    const r = rig(undefined, 5);
    r.lift();
    r.hurt(2);
    expect(r.step([], 10)).toBe(0);
    let at = NaN;
    for (let i = 0; i < 240 && Number.isNaN(at); i++) if (r.step(['forward'])) at = r.player.pos.z;
    expect(at).toBeGreaterThanOrEqual(HEAL.min.z);
    expect(at).toBeLessThan(HEAL.min.z + 0.5); // (on the first step inside)
    expect(r.player.hp()).toBe(7);
  });

  it('dead: never healed', () => {
    const r = rig();
    r.lift();
    r.hurt(0);
    expect(r.player.alive()).toBe(false);
    expect(r.step([], 5)).toBe(0);
    expect(r.player.hp()).toBe(0);
    expect(r.seen).toEqual([]);
  });

  it('in the air over the box: not healed; healed as he lands', () => {
    const r = rig();
    r.lift();
    r.step(['jump'], 1, ['jump']);
    let air = 0;
    while (r.player.view().grounded && air++ < 10) r.step(['jump']);
    expect(r.player.view().grounded).toBe(false);
    r.hurt(2);
    let steps = 0;
    for (; steps < 240; steps++) {
      const got = r.step();
      if (r.player.view().grounded) { expect(got).toBe(5); break; }
      expect(got).toBe(0);
      expect(r.player.hp()).toBe(2);
    }
    expect(steps).toBeGreaterThan(3);
    expect(steps).toBeLessThan(240);
  });

  /** a fight as main.ts hears it: the event reaches the heal, and the fights' own book */
  const engage = (r: ReturnType<typeof rig>, fortId: number) => { r.sim.events.emit('bossEngaged', { enemyId: 900 + fortId, fortId, name: 'boss' }); r.fights.engage(fortId, 900 + fortId); };
  const letGo = (r: ReturnType<typeof rig>, fortId: number) => { r.sim.events.emit('bossDisengaged', { enemyId: 900 + fortId, fortId }); r.fights.disengage(fortId); };

  it('another boss engaged: not healed; that fight over, healed', () => {
    const r = rig();
    r.lift();
    r.hurt(2);
    engage(r, 1);
    expect(r.step([], 30)).toBe(0);
    expect(r.player.hp()).toBe(2);
    letGo(r, 1);
    expect(r.step()).toBe(5);
  });

  it('the Shogun engaged: not healed, his feet in the box; let go again (he is whole then: palace/shogunFight.test.ts), healed', () => {
    const r = rig();
    r.lift();
    for (let k = 0; k < 3; k++) {
      engage(r, 4);
      r.hurt(2);
      expect(r.step([], 60)).toBe(0);
      expect(r.player.hp()).toBe(2);
      letGo(r, 4);
      expect(r.step()).toBe(5);
    }
  });

  it('only at the Shogun\'s doors: a heal box on a level whose bosses are others never heals', () => {
    const r = rig(undefined, 11, [bosses[0], { ...bosses[1], boss: 'hollowRonin' }]);
    r.lift();
    r.hurt(2);
    expect(r.step([], 10)).toBe(0);
    const old = rig(undefined, 11, [bosses[0], { id: 904, kind: 'shogun' }]); // (a spawn without `boss` is a shogun)
    old.lift();
    old.hurt(2);
    expect(old.step()).toBe(5);
  });

  it('the Shogun beaten: never healed again; another boss beaten does not count', () => {
    const r = rig();
    r.lift();
    r.hurt(2);
    r.fights.defeat(1);
    expect(r.step()).toBe(5);
    r.fights.defeat(4);
    r.hurt(2);
    expect(r.step([], 30)).toBe(0);
    expect(r.player.hp()).toBe(2);
  });

  it('during a load or a spawn-in: not healed; healed once he has stepped out of it', () => {
    const r = rig();
    r.lift(8, true);
    r.hurt(2);
    r.at.spawning = true;
    expect(r.step([], 30)).toBe(0);
    expect(r.seen).toEqual([]);
    r.at.spawning = false;
    expect(r.step()).toBe(5);
  });

  it('the gate lifting on this very step: `barredGate` first, then `gateHeal`, in the same step', () => {
    const r = rig();
    r.hurt(2);
    const order: string[] = [];
    r.sim.events.on('barredGate', () => void order.push('barredGate'));
    r.sim.events.on('gateHeal', () => void order.push('gateHeal'));
    r.lift();
    expect(r.step()).toBe(5);
    expect(order).toEqual(['barredGate', 'gateHeal']);
  });

  it('any gate with a heal box, whatever its id; a gate without one, or a level without gates, never heals', () => {
    const a = rig([gate(3, HEAL)]);
    a.hurt(2);
    a.lift(3);
    expect(a.step()).toBe(5);
    expect(a.seen[0].gateId).toBe(3);
    const b = rig([gate(8)]);
    b.hurt(2);
    b.lift(8);
    expect(b.step([], 10)).toBe(0);
    const c = rig([]);
    c.hurt(2);
    c.lift(8);
    expect(c.step([], 10)).toBe(0);
  });
});
