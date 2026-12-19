// Spawn-in (GameEvents.playerSpawn): the player fades in through the ink swipe — presence 0 → 1 over `duration`, input
// ignored (combat not updated), invulnerable, hidden and silent, no hazards; nothing buffered fires afterwards.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { deliverHit, EVADED, makeHit } from '../shared/damage';
import { canSee } from '../shared/perception';
import { FREE, type MotorDirective, type PlayerCombatModule } from '../shared/player';
import { PLAYER } from '../shared/tuning';
import { inp, rig, type Rig } from './testkit';

const DT = FIXED_DT;
const DUR = 0.85;
const flat = (l: Level) => {
  l.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => 0);
  l.rivers = [];
  l.zones = [];
  l.solids = [];
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
const spawn = (r: Rig, reason: 'start' | 'respawn' = 'start') =>
  r.sim.events.emit('playerSpawn', { pos: { ...r.p.pos }, yaw: 0, reason, duration: DUR });
const N = Math.round(DUR / DT);

describe('spawn-in (GameEvents.playerSpawn)', () => {
  it('presence ramps 0 → 1 over the duration, then is absent', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: flat });
    expect(r.p.view().presence).toBeUndefined();
    spawn(r);
    expect(r.p.view().presence).toBe(0);
    const ps: number[] = [];
    for (let i = 0; i < N; i++) {
      r.step({});
      ps.push(r.p.view().presence ?? 1);
    }
    for (let i = 1; i < ps.length; i++) expect(ps[i]).toBeGreaterThan(ps[i - 1]);
    expect(ps[0]).toBeCloseTo(DT / DUR, 3);
    r.step({});
    expect(r.p.view().presence).toBeUndefined();
  });
  it('all input is ignored during it (no move, jump, dodge, attack); nothing buffered fires after it; held movement simply starts', () => {
    let attacks = 0;
    const combat: PlayerCombatModule = {
      update: (ctx): MotorDirective => {
        if (ctx.input.pressed.attack) attacks++;
        return FREE;
      },
      interrupt: () => {},
      hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
    };
    const r = rig({ x: 0, y: 0, z: 0 }, { level: flat, combat });
    spawn(r);
    const p0 = { ...r.p.pos };
    for (let i = 0; i < N; i++) r.step({ down: ['forward', 'jump', 'dodge', 'attack', 'sprint'], pressed: i % 10 === 0 ? ['jump', 'dodge', 'attack'] : [] });
    expect(Math.hypot(r.p.pos.x - p0.x, r.p.pos.z - p0.z)).toBeLessThan(0.01);
    expect(r.events('jump')).toHaveLength(0);
    expect(r.events('dodge')).toHaveLength(0);
    expect(attacks).toBe(0);
    // the sequence ends: a jump pressed during it does not fire now; held W starts moving at once
    r.run(10, { down: ['forward'] });
    expect(r.events('jump')).toHaveLength(0);
    expect(r.events('dodge')).toHaveLength(0);
    expect(r.p.motor.mode).toBe('ground');
    expect(r.p.pos.z - p0.z).toBeGreaterThan(0.3);
  });
  it('the body stands at the spawn facing its yaw, ground-snapped', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: flat });
    r.sim.events.emit('playerSpawn', { pos: { x: 3, y: 0.5, z: 4 }, yaw: 1.2, reason: 'start', duration: DUR });
    r.run(N);
    expect(r.p.pos.x).toBeCloseTo(3, 3);
    expect(r.p.pos.z).toBeCloseTo(4, 3);
    expect(r.p.pos.y).toBeLessThan(0.01);
    expect(r.p.motor.grounded).toBe(true);
    expect(r.p.yaw).toBeCloseTo(1.2, 3);
  });
  it('invulnerable, untargetable, hidden and silent while presence < 1: a blade 1 m away cannot hit it, watchers at 1 m and 4 m cannot see it', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: flat });
    spawn(r);
    r.step({});
    const res = deliverHit(r.sim.context(inp({}), DT), r.p, makeHit({ id: 77, pos: { x: 0, y: 0, z: 1 } }, r.p, { kind: 'enemySlash', damage: 1, knockback: 4 }));
    expect(res).toEqual({ ...EVADED, evadedBy: 'spawn' }); // (refused hits carry their reason: evadedBy)
    expect(r.p.hp()).toBe(r.p.maxHp());
    expect(r.p.stealth()).toEqual({ sneaking: false, hidden: true, noiseRadius: 0, untargetable: true });
    const vision = { range: 22, halfAngleDeg: 60, upDeg: 45, downDeg: 45, eyeHeight: 1.6 };
    expect(canSee(r.sim.context(inp({}), DT), { pos: { x: 0, y: 0, z: 4 }, yaw: Math.PI }, r.p, vision).seen).toBe(false);
    expect(canSee(r.sim.context(inp({}), DT), { pos: { x: 0, y: 0, z: 1 }, yaw: Math.PI }, r.p, vision).seen).toBe(false); // (untargetable: not even up close)
    r.run(N);
    expect(canSee(r.sim.context(inp({}), DT), { pos: { x: 0, y: 0, z: 4 }, yaw: Math.PI }, r.p, vision).seen).toBe(true);
  });
  it('a hazard under the spawn does nothing during it (it applies normally afterwards)', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: flat });
    r.sim.physics.level.zones.push({ id: 1701, kind: 'killVolume', box: box3(-2, -1, -2, 2, 3, 2) });
    spawn(r);
    r.run(N - 1);
    expect(r.events('playerDamaged')).toHaveLength(0);
    r.run(3);
    expect(r.events('playerDamaged').length).toBeGreaterThan(0);
  });
  it('respawn after death → exactly one spawn sequence (the game answers playerRespawn with playerSpawn)', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: flat });
    r.sim.events.on('playerRespawn', () => spawn(r, 'respawn')); // (what src/game does)
    deliverHit(r.sim.context(inp({}), DT), r.p, makeHit({ id: 77, pos: { x: 0, y: 0, z: 1 } }, r.p, { kind: 'enemySlash', damage: 99, knockback: 2 }));
    expect(r.p.alive()).toBe(false);
    let starts = 0;
    let was = false;
    for (let i = 0; i < Math.round((PLAYER.respawnDelay + DUR + 0.5) / DT); i++) {
      r.step({ down: ['forward'] });
      const now = r.p.view().presence !== undefined;
      if (now && !was) starts++;
      was = now;
    }
    expect(r.events('playerRespawn')).toHaveLength(1);
    expect(r.events('playerSpawn')).toHaveLength(1);
    expect(starts).toBe(1);
    expect(r.p.alive()).toBe(true);
  });
  it('with no playerSpawn ever emitted nothing changes (presence absent, input acts at once)', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: flat });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    expect(r.events('jump')).toHaveLength(1);
    expect(r.p.view().presence).toBeUndefined();
  });
});
