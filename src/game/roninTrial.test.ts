// The ronin's test link (?at=…&ronin=1|pair|reds): who stands where, and that it does nothing on its own.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../core/contract';
import { flatLevel } from '../mechanics/archer/testkit';
import { roninTrial } from './registry';

const level = (enemies: EnemySpawn[] = []): Level => ({ ...flatLevel(), spawns: { player: { x: 90, y: 41, z: 336.5 }, playerYaw: 0, enemies } });
const q = (s: string) => new URLSearchParams(s);
const other = (id: number, z: number, groupId: number): EnemySpawn => ({ id, kind: 'ninja', class: 'blade', pos: { x: 90, y: 41, z }, yaw: 0, groupId });

describe("the ronin's test link", () => {
  it('is off without both parameters, or with an unknown value', () => {
    for (const s of ['', 'ronin=1', 'at=90,336.5', 'at=90,336.5&ronin=5']) expect(roninTrial(level(), q(s))).toBeNull();
  });
  it('places him 11 m ahead, facing the player; a pair; or him with two red ninjas, in one group', () => {
    const got = (kind: string) => roninTrial(level(), q(`at=90,336.5&ronin=${kind}`), () => 7)!;
    expect(got('1').map((e) => e.class)).toEqual(['wanderer']);
    expect(got('1')[0]).toMatchObject({ pos: { x: 90, y: 7, z: 347.5 }, yaw: Math.PI });
    expect(got('pair').map((e) => e.class)).toEqual(['wanderer', 'wanderer']);
    expect(got('reds').map((e) => e.class)).toEqual(['wanderer', 'blade', 'blade']);
    for (const kind of ['1', 'pair', 'reds']) {
      const s = got(kind);
      expect(new Set(s.map((e) => e.id)).size).toBe(s.length);
      expect(new Set(s.map((e) => e.groupId)).size).toBe(1);
    }
  });
  it('clears whole groups with a member within 45 m, and leaves the rest', () => {
    const got = roninTrial(level([other(1001, 340, 1), other(1002, 440, 1), other(1003, 440, 2)]), q('at=90,336.5&ronin=1'))!;
    expect(got.map((e) => e.id)).toEqual([1003, 9801]);
  });
  it('leaves the members of a battle for a heart where they are, however near: the game would bring them back', () => {
    const l = level([other(1001, 340, 1), other(781, 341, 78)]);
    l.battles = [{ groupId: 78, gap: 0.4 }];
    expect(roninTrial(l, q('at=90,336.5&ronin=1'))!.map((e) => e.id)).toEqual([781, 9801]);
  });
});
