// GUARD BOX (EnemySpawn.guardBox, the palace's yard and last stair): a blade that stays on its own ground. THE REAL PLAYER on
// real input. A yard 16 × 12 m with a 3 m gap in its south wall; he stands outside, in the gap, or inside.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level, Solid } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, type Box3, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { anyEngaged } from '../shared/engagement';
import { NINJA } from '../shared/tuning';
import { at, flatLevel, setupReal, spawn, type World } from './testkit';

const PI = Math.PI;
const BOX: Box3 = box3(-7.5, 0, 0.6, 7.5, 0, 11.4);
const wall = (id: number, x0: number, z0: number, x1: number, z1: number): Solid => ({ id, box: box3(x0, 0, z0, x1, 5, z1), material: 'stone' }) as Solid;
/** The yard: x −8…8, z 0…12; its south wall (z −1…0) open at x −1.5…1.5. */
const yard = (): Level => flatLevel([wall(1, -9, -1, -1.5, 0), wall(2, 1.5, -1, 9, 0), wall(3, -9, 0, -8, 13), wall(4, 8, 0, 9, 13), wall(5, -9, 12, 9, 13)]);
const guard = (id: number, x: number, z: number, extra: Partial<EnemySpawn> = {}): EnemySpawn => spawn(id, at(x, 0, z), PI, { groupId: 61, guardBox: BOX, ...extra });
const inside = (p: Vec3, b = BOX, eps = 1e-9) => p.x >= b.min.x - eps && p.x <= b.max.x + eps && p.z >= b.min.z - eps && p.z <= b.max.z + eps;
const build = (sp: EnemySpawn[], player: Vec3, yaw = 0) => setupReal(sp, player, yard(), yaw) as unknown as World;
/** Every blade inside its box, on every step; the player kept alive. */
function step(w: World, input = scriptedInput(), keep = true): void {
  if (keep) w.player.health.hp = w.player.health.max;
  w.step(input);
  for (const n of w.ninjas) if (!inside(n.pos)) throw new Error(`t ${w.sim.time.toFixed(2)}: ${n.id} at ${JSON.stringify(n.pos)}`);
}
const look = (w: World, to: Vec3) => Math.atan2(to.x - w.player.pos.x, to.z - w.player.pos.z);
const throwsBy = (w: World, id: number) => w.events('enemyTelegraph', (p) => p.enemyId === id && p.kind === 'throw').length;

describe('a red with a guard box', () => {
  it('fights a player inside its yard, and does not follow him out', () => {
    const w = build([guard(6101, -2, 6), guard(6102, 2, 8)], at(0, 0, 3), 0);
    for (let i = 0; i < 240; i++) step(w);
    expect(w.events('enemyTelegraph', (p) => p.kind === 'slash').length, 'it fights him inside').toBeGreaterThan(0);
    // he runs out through the gap and on
    for (let i = 0; i < 200; i++) step(w, scriptedInput(['forward'], [], [], Math.atan2(0 - w.player.pos.x, -20 - w.player.pos.z)));
    expect(w.player.pos.z).toBeLessThan(-8);
    for (let i = 0; i < 900; i++) step(w);
    for (const n of w.ninjas) {
      expect(n.awareness()).toBe('unaware');
      expect(distXZ(n.pos, n.spawnPos), 'home').toBeLessThan(0.6);
    }
  });
  it('in plain view through the gap: it faces him from the edge for 4 s, walks home, and has let him go 12 s after he was noticed; he can heal', () => {
    const w = build([guard(6111, 0, 8)], at(0, 0, -5), 0);
    let alertAt = NaN, homeAt = NaN, calmAt = NaN;
    for (let i = 0; i < 40 * 60; i++) {
      step(w);
      const n = w.ninjas[0], t = w.sim.time;
      if (Number.isNaN(alertAt) && n.awareness() !== 'unaware') alertAt = t;
      if (!Number.isNaN(alertAt) && Number.isNaN(homeAt) && t > alertAt + 3 && distXZ(n.pos, n.spawnPos) < 0.6) homeAt = t;
      if (!Number.isNaN(alertAt) && Number.isNaN(calmAt) && n.awareness() === 'unaware') calmAt = t;
      if (!Number.isNaN(calmAt)) expect(n.awareness(), `noticed again at ${t.toFixed(1)} s`).toBe('unaware');
    }
    expect(alertAt).toBeLessThan(3);
    expect(homeAt - alertAt).toBeGreaterThan(4);
    expect(calmAt - alertAt).toBeGreaterThan(11.5);
    expect(calmAt - alertAt).toBeLessThan(12.8);
    expect(anyEngaged(w.ctx(), w.player)).toBe(false);
    expect(throwsBy(w, 6111), 'no throw at a player outside who did nothing').toBe(0);
  });
  it('he comes back in after it let him go: it fights him at once', () => {
    const w = build([guard(6121, 0, 8)], at(0, 0, -5), 0);
    for (let i = 0; i < 20 * 60; i++) step(w);
    expect(w.ninjas[0].awareness()).toBe('unaware');
    for (let i = 0; i < 90; i++) step(w, scriptedInput(['forward'], [], [], look(w, at(0, 0, 4))));
    expect(w.ninjas[0].awareness()).toBe('alert');
  });
  it('the doorway is no safe spot: a player within a slash of the edge is struck from inside', () => {
    const w = build([guard(6131, 0, 6)], at(0, 0, -1.2), 0);
    for (let i = 0; i < 300; i++) step(w);
    expect(w.events('playerDamaged').length).toBeGreaterThan(0);
  });
  it('hurt from outside it throws back within 3 s, and stops when he stops', () => {
    const w = build([guard(6141, 0, 8)], at(0, 0, -5), 0);
    for (let i = 0; i < 90; i++) step(w);
    expect(throwsBy(w, 6141)).toBe(0);
    const n = w.ninjas[0];
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'shuriken', damage: 1, knockback: 0 }));
    for (let i = 0; i < 180; i++) step(w);
    const answered = throwsBy(w, 6141);
    expect(answered).toBeGreaterThan(0);
    for (let i = 0; i < 600; i++) step(w);
    expect(throwsBy(w, 6141) - answered, 'at most the one begun inside the 3 s').toBeLessThanOrEqual(1);
  });
  it('knocked at the gap by his hardest hits it stops at the edge as at a wall: no extra damage, no stun, never in a solid', () => {
    for (const [x, kb] of [[0, 9], [0, 22], [-1.2, 22], [1.4, 22], [-3, 22]] as const) {
      const w = build([guard(6151, x, 1.4)], at(x, 0, 4), PI);
      for (let i = 0; i < 10; i++) step(w);
      const n = w.ninjas[0];
      const before = n.health.hp;
      deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 6, knockback: kb, heavy: true }));
      const after = n.health.hp;
      for (let i = 0; i < 90; i++) {
        step(w);
        expect(w.sim.physics.isFree({ min: { x: n.pos.x - 0.34, y: n.pos.y + 0.05, z: n.pos.z - 0.34 }, max: { x: n.pos.x + 0.34, y: n.pos.y + 1.6, z: n.pos.z + 0.34 } })).toBe(true);
      }
      expect(before - after).toBeLessThanOrEqual(6);
      expect(n.health.hp, 'the edge itself does no damage').toBe(after);
    }
  });
  it('stopped at the edge where a post stands: it goes back to where the step began, never into the post', () => {
    const post: Solid = { id: 9, box: box3(3, 0, 0.1, 5, 5, 1.6), material: 'stone' } as Solid; // (it straddles the edge, z 0.6)
    const l = yard();
    const w = setupReal([guard(6155, 2, 3)], at(0, 0, -30), { ...l, solids: [...l.solids, post] }, 0) as unknown as World;
    w.run(0.1);
    const n = w.ninjas[0];
    const from = at(2.4, n.pos.y, 1);
    n.pos.x = 4; // behind the post, off its ground: the place straight in from here is inside the post
    n.pos.z = -0.5;
    (n as unknown as { keepInBox(c: unknown, b: Box3, f: Vec3): void }).keepInBox(w.ctx(), BOX, from);
    expect(inside(n.pos)).toBe(true);
    expect([n.pos.x, n.pos.z]).toEqual([2.4, 1]);
  });
  it('a noise outside brings it to look, only as far as the edge', () => {
    const w = build([guard(6161, 5, 8)], at(6, 0, -30), 0);
    w.ninjas[0].notice(w.ctx(), at(0, 0, -6), 'noise');
    let nearest = Infinity;
    for (let i = 0; i < 600; i++) {
      step(w);
      nearest = Math.min(nearest, distXZ(w.ninjas[0].pos, at(0, 0, BOX.min.z)));
    }
    expect(nearest).toBeLessThan(1.2);
    expect(w.ninjas[0].awareness()).toBe('unaware');
  });
  it('without a guard box the same red follows him out (today\'s rule)', () => {
    const w = build([spawn(6171, at(0, 0, 8), PI, { groupId: 62 })], at(0, 0, -5), 0);
    let out = false;
    for (let i = 0; i < 300; i++) {
      w.player.health.hp = w.player.health.max;
      w.step(scriptedInput());
      out = out || w.ninjas[0].pos.z < -1;
    }
    expect(out).toBe(true);
    expect(NINJA.throwRangeMax).toBe(18);
  });
});
