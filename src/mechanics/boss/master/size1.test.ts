// SIZE.1 (the size review): THE BLADE IS MAIN'S BLADE, VERTICALLY TOO. His body is 1.25×, but every attack volume's
// vertical extent is main's in absolute metres (BLADE_H): the chain / counter / shadow-step wedges from his feet to
// main's 2.0 m, the rush capsule at main's chest. And the roar's player-footing check keeps main's step height.
// Fixtures are the reviewer's (real player); the expected values are main's (f05b7c2), measured by the reviewer.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../../core/math';
import { terrainFromFn } from '../../../core/terrain';
import type { Player } from '../../player';
import { BLADE_H, MASTER_AI } from './master';
import { at, MASTER_ID, masterSpawn, setupReal, solid, templeHall } from './testkit';

type W = ReturnType<typeof setupReal>;
const hitsOn = (w: W, kind: string) => w.events('hit', (e) => e.attackerId === MASTER_ID && e.targetId === w.player.id && e.kind === kind).length;

/** The player on a shelf `y` m high in front of him (negative: he stands on a landing −y high, the player on the floor). */
function sample(y: number, attack: 'cut' | 'rush'): number {
  const level = templeHall();
  if (y > 0) level.solids.push(solid(box3(-1, 0, 1.8, 1, y, 4.25), 'stone', 'review shelf'));
  if (y < 0) level.solids.push(solid(box3(-2, 0, 5, 2, -y, 9), 'stone', 'review shelf'));
  const w = setupReal(at(0, Math.max(0, y) + 0.001, attack === 'rush' && y === 0 ? 2 : 3.8), masterSpawn(at(0, Math.max(0, -y) + 0.001, 6), Math.PI), level);
  w.run(0.1);
  if (attack === 'cut') (w.master as unknown as { strikeWedge(c: unknown, yaw: number, r: number, arc: number, d: number, k: number): void }).strikeWedge(w.ctx(), Math.PI, 2.6, 140, 2, 0);
  else {
    w.master.debugStartAttack('rush', w.ctx());
    w.run(1.6);
  }
  return hitsOn(w, attack === 'cut' ? 'enemySlash' : 'enemyRush');
}

describe('SIZE.1: the blade is main\'s blade, vertically too', () => {
  it('BLADE_H is main\'s 2.0 m, below his 2.5 m body', () => {
    expect(BLADE_H).toBeCloseTo(2.0, 9);
    expect(MASTER_AI.scale).toBe(1.25);
  });
  it('a CUT hits a player at −0.65 / 0 / 0.45 / 1.9 m and misses at 2.25 / 2.6 / 5 m — as on main', () => {
    for (const y of [-0.65, 0, 0.45, 1.9]) expect(sample(y, 'cut')).toBe(1);
    for (const y of [2.25, 2.6, 5]) expect(sample(y, 'cut')).toBe(0);
  });
  it('the RUSH hits at −0.65 / 0 / 1.9 m and misses on the 2.25 m shelf — as on main', () => {
    for (const y of [-0.65, 0, 1.9]) expect(sample(y, 'rush')).toBe(1);
    for (const y of [2.25, 2.6, 5]) expect(sample(y, 'rush')).toBe(0);
  });
  it('the live first chain cut misses the real player on a 2.45 m ledge (as on main)', () => {
    const level = templeHall();
    level.solids.push(solid(box3(-1, 0, 1.8, 1, 2.45, 4.15), 'stone', 'review shelf'));
    const w = setupReal(at(0, 2.451, 3.8), masterSpawn(), level);
    w.run(0.05);
    w.master.debugStartAttack('chain', w.ctx());
    for (let f = 0; f < 50 && w.events('swipe', (e) => e.ownerId === MASTER_ID).length === 0; f++) w.step();
    expect(w.events('swipe', (e) => e.ownerId === MASTER_ID)).toHaveLength(1);
    expect(hitsOn(w, 'enemySlash')).toBe(0);
  });
  it('the ROAR down a 0.47 m ramp pushes the player exactly as on main (the player-side footing keeps main\'s step height)', () => {
    const level = templeHall();
    level.terrain = terrainFromFn(-30, -30, 0.1, 601, 601, (_x, z) => 0.47 * Math.max(0, Math.min(1, (z - 2.5) / 1.8)));
    const w = setupReal(at(0, 0.471, 4.55), masterSpawn(at(0, 0.471, 6), Math.PI), level);
    for (let i = 0; i < 7; i++) w.player.update(w.ctx());
    (w.master as unknown as { startRoar(c: unknown): void }).startRoar(w.ctx());
    const vz0 = (w.player as Player).motor.vel.z;
    let z = w.player.pos.z;
    for (let i = 0; i < 43; i++) {
      w.step();
      z = Math.min(z, w.player.pos.z);
    }
    expect(vz0).toBeCloseTo(-6.037384, 4); // main: −6.037 m/s (the 1.25× step height gave −9.00)
    expect(z).toBeCloseTo(4.338551, 3); // main: 0.21 m (it was 0.51 m)
  });
});
