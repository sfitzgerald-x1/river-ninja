// The death beat (user: "you should watch your character fall / ragdoll from the final hit and then 'Fallen' comes over
// the screen"): createPlayer({ autoRespawn: false }) keeps a dead player dead — stepped, falling, settling — until the
// game calls respawn(). The default (true) respawns after PLAYER.respawnDelay exactly as before.
import { describe, expect, it } from 'vitest';
import type { HitInfo, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { PLAYER } from '../shared/tuning';
import { makeTestLevel } from '../../core/testLevel';
import { createPlayer } from './index';

const DT = FIXED_DT;
const flat = (solids: Solid[] = [], deg = 0) => {
  const l: Level = makeTestLevel();
  const g = Math.tan((deg * Math.PI) / 180);
  l.terrain = terrainFromFn(-40, -40, 0.5, 161, 161, (_x, z) => z * g);
  l.solids = solids;
  l.rivers = [];
  l.zones = [];
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
  return l;
};
const lethal = (kx = 0, kz = 8): HitInfo => ({ attackerId: 77, kind: 'enemySlash', damage: 999, knockback: { x: kx, y: 3, z: kz }, pos: { x: 0, y: 1, z: -1 }, heavy: true });
function world(autoRespawn: boolean | undefined, level: Level, spawn = { x: 0, y: 0, z: 0 }) {
  const sim = new Sim(level);
  const p = createPlayer({ spawn, yaw: 0, ...(autoRespawn === undefined ? {} : { autoRespawn }) });
  sim.add(p);
  const events: string[] = [];
  sim.events.onAny((t) => events.push(t as string));
  for (let i = 0; i < 20; i++) sim.step(emptyInput(), DT);
  return { sim, p, events, step: (n = 1) => { for (let i = 0; i < n; i++) sim.step(emptyInput(), DT); } };
}

describe('the death beat: autoRespawn', () => {
  it('default: respawns after PLAYER.respawnDelay as before', () => {
    const w = world(undefined, flat());
    w.p.receiveHit(lethal(), w.sim.context(emptyInput(), DT));
    expect(w.p.alive()).toBe(false);
    w.step(Math.ceil(PLAYER.respawnDelay / DT) + 2);
    expect(w.p.alive()).toBe(true);
    expect(w.events.filter((e) => e === 'playerRespawn')).toHaveLength(1);
  });
  it('autoRespawn false: still dead after 5 s, no playerRespawn, exactly one playerDied, HUD dead; animTime / animProgress advance', () => {
    const w = world(false, flat());
    w.p.receiveHit(lethal(), w.sim.context(emptyInput(), DT));
    let lastT = -1;
    let lastP = -1;
    for (let i = 0; i < 300; i++) {
      w.step();
      const v = w.p.view();
      expect(v.anim).toBe('dead');
      if (i < 132) {
        expect(v.animTime, `tick ${i}`).toBeGreaterThan(lastT);
        expect(v.animProgress, `tick ${i}`).toBeGreaterThanOrEqual(lastP);
      }
      lastT = v.animTime;
      lastP = v.animProgress;
    }
    expect(w.p.alive()).toBe(false);
    expect(w.p.hud().dead).toBe(true);
    expect(w.events.filter((e) => e === 'playerRespawn')).toHaveLength(0);
    expect(w.events.filter((e) => e === 'playerDied')).toHaveLength(1);
    expect(w.p.timeDead).toBeGreaterThan(4.9);
  });
  const settles = (level: Level, spawn = { x: 0, y: 0, z: 0 }) => {
    const w = world(false, level, spawn);
    const p0 = { ...w.p.pos };
    w.p.receiveHit(lethal(), w.sim.context(emptyInput(), DT));
    let restAt = -1;
    let prev = { ...w.p.pos };
    for (let i = 0; i < 300; i++) {
      w.step();
      const d = Math.hypot(w.p.pos.x - prev.x, w.p.pos.y - prev.y, w.p.pos.z - prev.z);
      if (restAt < 0 && d < 0.01 && i > 5) restAt = i;
      if (restAt >= 0) expect(d, `tick ${i} after rest at ${restAt}`).toBeLessThan(0.01);
      prev = { ...w.p.pos };
    }
    return { travel: Math.hypot(w.p.pos.x - p0.x, w.p.pos.z - p0.z), restAt, y: w.p.pos.y, ground: w.sim.physics.groundHeight(w.p.pos.x, w.p.pos.z, w.p.pos.y + 0.5).y };
  };
  it('a lethal hit with 8 m/s knockback on flat ground: the body travels, rests within ≈ 1.5 s, then stays (< 0.01 m per tick)', () => {
    const o = settles(flat());
    expect(o.travel).toBeGreaterThan(0.3);
    expect(o.restAt).toBeGreaterThan(0);
    expect(o.restAt * DT).toBeLessThanOrEqual(1.5);
    expect(Math.abs(o.y - o.ground)).toBeLessThan(0.05);
  });
  it('on a 20° slope: comes to rest on the slope and stays', () => {
    const o = settles(flat([], 20), { x: 0, y: 0, z: 0 });
    expect(o.restAt * DT).toBeLessThanOrEqual(1.5);
    // (core rests the feet on the footprint's highest sample: on 20° that is ≈ radius × tan 20° above the centre's
    // terrain — on the slope, not floating, not sunk)
    expect(o.y - o.ground).toBeGreaterThan(-0.01);
    expect(o.y - o.ground).toBeLessThan(0.15);
  });
  it('off a 3 m ledge: falls, lands and rests on the ground below', () => {
    const o = settles(flat([{ id: 7001, box: box3(-5, -1, -5, 5, 3, 0.5), material: 'stone' }]), { x: 0, y: 3, z: 0 });
    expect(o.y).toBeLessThan(0.1);
    expect(o.restAt * DT).toBeLessThanOrEqual(2);
  });
  it('an explicit respawn() from the game restores the player', () => {
    const w = world(false, flat());
    w.p.receiveHit(lethal(), w.sim.context(emptyInput(), DT));
    w.step(180);
    expect(w.p.alive()).toBe(false);
    w.p.respawn({ x: 3, y: 0, z: 3 }, w.sim.context(emptyInput(), DT));
    w.step(5);
    expect(w.p.alive()).toBe(true);
    expect(w.p.hud().dead).toBe(false);
  });
});
