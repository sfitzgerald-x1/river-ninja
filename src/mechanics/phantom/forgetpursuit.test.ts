// THE WORLD GOES BACK (game: worldReset.ts), for the white assassins of the roads: every enemy leaves, `forgetSquads`, `forgetWhites`, fresh
// ones come in under their old ids and groups. The one pursuit must be free again: its record names the OLD squad, but holds by group id.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import { forgetSquads } from '../enemies';
import { stubShuriken } from '../shared/testing/stubs';
import { createPhantom, forgetWhites } from './index';
import { at, flatLevel, setup, spawn } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const ROAD = { id: 'road', points: [at(0, 0, -58), at(0, 0, 58)], width: 4, surface: 'earth' as const, main: true };
const pair = (g: number, z: number): EnemySpawn[] => [-6, 6].map((x, i) => spawn(g * 100 + i, at(x, 0, z + 4), Math.PI, 'phantom', { groupId: g, ambush: { at: at(0, 0, z), radius: 5, pursue: true, pursuePath: 'road' } } as B));

/** Group 1 is pursuing him as the world goes back; then he passes both groups' triggers again. Which groups spring? */
function passes(forget: boolean): number[] {
  const spawns = [...pair(1, -20), ...pair(2, 25)], flat = flatLevel();
  // (a pursuit is judged from the level's authored spawns)
  const level = { ...flat, paths: [ROAD], spawns: { ...flat.spawns, enemies: spawns } } as B;
  const w = setup(spawns, at(0, 0, -45), level) as B, sprung: number[] = [];
  w.sim.events.on('ambush', (e: B) => void sprung.push(e.groupId));
  /** he runs to z (a jump of more than 6 m would count as a respawn), then stays for s seconds */
  const go = (s: number, z: number) => {
    for (let k = s * 60; k > 0; w.step()) {
      const d = z - w.player.pos.z;
      Object.assign(w.player.pos, at(0, 0, w.player.pos.z + Math.sign(d) * Math.min(Math.abs(d), 0.25)));
      w.player.health.hp = w.player.health.max;
      if (d === 0) k--;
    }
  };
  go(0.5, -45);
  go(1, -20);
  expect(sprung).toEqual([1]);
  expect(w.phantoms.some((h: B) => h.groupId === 1 && h.pursuingNow)).toBe(true);
  const ctx = w.ctx();
  for (const h of w.phantoms) h.retire(ctx);
  for (const h of w.phantoms) w.sim.actors.splice(w.sim.actors.indexOf(h), 1);
  forgetSquads(w.sim.physics);
  if (forget) forgetWhites(w.sim.physics);
  Object.assign(w.player.pos, at(0, 0, -45));
  for (const q of spawns) w.sim.add(createPhantom(q, level, { shuriken: stubShuriken } as B));
  sprung.length = 0;
  go(0.5, -45);
  go(1, -20);
  return sprung;
}

describe('the world goes back while a group is pursuing him', () => {
  it('the same group springs and pursues again, as at a load; without forgetWhites its old pursuit is held for good and it never does', () => {
    expect(passes(true)).toEqual([1]);
    expect(passes(false)).toEqual([]);
  }, 120_000);
});
