// SHORT BOWS (Fort.shortBows): the archers posted at such a fort keep the bow from before the 40 m one, at all times: 30 m of reach, 34 m of
// sight, no turn toward a throw. The Bandit King's fort, until it has its screens (its fights: reach40.seeds.test.ts, group 2).
import { describe, expect, it } from 'vitest';
import type { Fort, HitInfo, Level } from '../../core/contract';
import { box3, dist3, type Vec3 } from '../../core/math';
import { yawToward } from '../shared/targeting';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI } from './archer';
import { arena, archerSpawn, at, flatLevel } from './testkit';

const FORT = 7;
/** She stands `d` m from him, posted at fort 7 (or at none), and knows of him; he stands still for `secs`. The farthest draw she begins, bow to chest. */
function field(d: number, o: { short?: boolean; posted?: boolean; secs?: number } = {}) {
  const level: Level = flatLevel();
  const all = box3(-60, -1, -60, 60, 12, 60);
  const fort: Fort = { id: FORT, name: 'a fort', bounds: all, courtyard: all, entrances: [], bossSpawnId: 900 };
  if (o.short) fort.shortBows = true;
  level.forts = [fort];
  const her = at(0, 0, d);
  const w = arena([archerSpawn(10, her, Math.PI, o.posted === false ? {} : { fortId: FORT })], at(0, 0, 0), { level, player: 'stub' });
  const a = w.archers[0];
  w.run(0.05);
  w.alertAll();
  let far = 0;
  let was: number | null = null;
  w.run(o.secs ?? 12, () => w.input(), () => {
    const now = a.drawStartedAt();
    if (now !== null && was === null) {
      const p = w.player.pos;
      const yaw = yawToward(a.pos, p);
      const bow: Vec3 = { x: a.pos.x + Math.sin(yaw) * ARCHER_AI.bowForward, y: a.pos.y + ARCHER_AI.bowHeight, z: a.pos.z + Math.cos(yaw) * ARCHER_AI.bowForward };
      far = Math.max(far, dist3(bow, { x: p.x, y: p.y + 1, z: p.z }));
    }
    was = now;
    (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(9);
  });
  return { w, a, far };
}

describe('short bows', () => {
  it('no draw from beyond 30 m; without the field, or posted at no fort, she draws from 36 m', () => {
    const short = field(33, { short: true });
    const long = field(36, {});
    const free = field(36, { short: true, posted: false });
    console.log(`[short-bows] farthest draw: with the field, she from 33 m on, ${short.far.toFixed(1)} m; without it ${long.far.toFixed(1)} m; posted at no fort ${free.far.toFixed(1)} m`);
    expect(short.far, 'she does shoot').toBeGreaterThan(0);
    expect(short.far).toBeLessThanOrEqual(ARCHER_AI.fortFight.maxRange + 0.2);
    expect(long.far).toBeGreaterThan(32);
    expect(free.far).toBeGreaterThan(32);
    expect(ARCHER.maxRange, 'the ordinary reach').toBe(40);
    const over = field(42, {});
    expect(over.far, 'without longBow she never draws beyond 40 m').toBeLessThanOrEqual(ARCHER.maxRange + 0.2);
  });

  it('a throw from afar does not turn her to its place, as before that bow; without the field it does', () => {
    const facing = (short: boolean) => {
      const { w, a } = field(38, { short, secs: 0.05 });
      const from = at(30, 1, 0);
      const hit = { attackerId: w.player.id, damage: 1, kind: 'shuriken', pos: { ...a.pos }, knockback: { x: 0, y: 0, z: 0 }, heavy: false, thrownFrom: from } as unknown as HitInfo;
      a.receiveHit(hit, w.ctx());
      const s = a as unknown as { thrownAt: boolean; lastKnown: Vec3 };
      return { turnsTo: s.lastKnown.x, mayAnswer: s.thrownAt };
    };
    expect(facing(true).turnsTo, 'she learns only where it struck her').toBeCloseTo(0, 0);
    expect(facing(false).turnsTo, 'she learns where he threw from').toBeCloseTo(30, 0);
    // (his hit opens another group's ground to her, whatever her bow: the lead, a36d7fe8)
    expect([facing(true).mayAnswer, facing(false).mayAnswer]).toEqual([true, true]);
  });
});
