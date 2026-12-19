// The boss reviewer's re-read of 54ddfd62, its findings pinned (adapted from its probes, expectations reversed):
//  1. THE SECOND AFTER THE ROAR, COMPLETELY: a real player's Fire bolt in it draws no dodge (the bolt simply lands), and
//     EVERY start path — chain, rush, fire, step, anti-air, counter, the bolt dodge, the reactive sidestep, footwork —
//     tried in that second enters no start state; the backstop in setState never had to refuse one (each asks first);
//  2. HIS FIRE NEVER HURTS THROUGH A WALL: the reviewer's far-side walk-up takes nothing over 200 ticks; a line clipped by
//     a wall lights its patches on the drawn segment, each ≥ its radius back from the clipped end; one of his patches
//     burns a player on his side and nothing through a wall (shared `wallBlocks`);
//  3. THE CAMERA ONLY ORDERS: with −15° / +15° / +40° the only clear spots, every camera yaw (15° steps) spawns the same
//     pair (−15° / +40°); one valid spot → none.
import { describe, expect, it } from 'vitest';
import { FIXED_DT as DT } from '../../../core/contract';
import { emptyInput, scriptedInput } from '../../../core/input';
import { box3 } from '../../../core/math';
import { makeHit } from '../../shared/damage';
import { fireField } from '../../shared/fire';
import { ECHO } from './echo';
import { LOCKED_STARTS, MASTER_AI, type MasterAttack } from './master';
import { at, engage, masterSpawn, pastEngageBeat, setupReal, solid, templeHall } from './testkit';

const rad = (d: number) => (d * Math.PI) / 180;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const world = (p = at(0, 0, 2), lvl = templeHall()) => {
  const w = setupReal(p, masterSpawn(), lvl);
  w.run(0.05);
  engage(w);
  pastEngageBeat(w);
  return { w, b: w.master as B };
};
type W = ReturnType<typeof world>['w'];
function until(w: W, cond: () => boolean, n = 480) {
  for (let i = 0; i < n && !cond(); i++) w.step();
  expect(cond()).toBe(true);
}
function crack(w: W, b: B) {
  b.health.hp = 1;
  b.receiveHit(makeHit(w.player, b, { kind: 'swipe', heavy: false, damage: 200, knockback: 0 }), w.ctx());
  until(w, () => !b.breaking);
}
const near = (c: { x: number; z: number }, p: { x: number; y: number; z: number }, deg: number) => {
  const a = rad(deg) + Math.atan2(c.x - p.x, c.z - p.z);
  return at(p.x + 1.8 * Math.sin(a), p.y, p.z + 1.8 * Math.cos(a));
};

describe("the review of 54ddfd62", () => {
  it('1. a real Fire bolt in the post-roar second draws no dodge: it lands (ticks 1 and 51 of the second)', () => {
    for (const tick of [1, 51]) {
      const { w, b } = world(at(0, 0, -1));
      crack(w, b);
      expect(b.startsLocked()).toBe(true);
      w.run((tick - 1) * DT);
      (w.player as B).combat.grantAbility('fire');
      w.step(scriptedInput([], ['ability2']));
      const states: string[] = [b.state];
      for (let i = 0; i < 8; i++) {
        w.step();
        states.push(b.state);
      }
      const threw = w.events('throw').some((e) => e.p.ownerId === w.player.id && e.p.kind === 'fireBolt');
      console.log(`[review54] bolt at post-roar tick ${tick}: thrown ${threw}; his states ${[...new Set(states)].join(', ')}`);
      expect(threw).toBe(true);
      expect(states).not.toContain('dodge');
    }
  });

  it('1. EVERY start path tried in the post-roar second enters no start state; the setState backstop refuses nothing', () => {
    const rows: string[] = [];
    const paths: (MasterAttack | 'swings' | 'bolt' | 'idle')[] = ['chain', 'rush', 'fire', 'step', 'antiAir', 'counter', 'swings', 'bolt', 'idle'];
    for (const path of paths) {
      const { w, b } = world(at(0, 0, 3.2));
      (w.player as B).receiveHit = () => ({ applied: true, damage: 0, killed: false });
      crack(w, b);
      const entered = new Set<string>();
      for (let i = 0; b.startsLocked(); i++) {
        if (i === 2) {
          if (path === 'swings') {
            b.swingsSinceStep = 99;
            b.onPlayerSwing(w.ctx(), w.player, { comboIndex: 0, air: false });
          } else if (path === 'bolt') b.onPlayerBolt(w.ctx(), at(0, 1, 1), { x: 0, y: 0, z: 20 });
          else if (path !== 'idle') expect(b.debugStartAttack(path, w.ctx()), path).toBe(false); // (refused: it reports so)
        }
        w.step(emptyInput());
        if (LOCKED_STARTS.has(b.state)) entered.add(b.state);
      }
      rows.push(`${path}: ${entered.size ? [...entered].join('+') : 'none'}`);
      expect([...entered], path).toEqual([]);
      expect(b.refusedStarts, path).toBe(0);
    }
    console.log(`[review54] starts in the post-roar second — ${rows.join(' · ')}; after it he acts (${MASTER_AI.stages.firstAttack} s)`);
  });

  it("2. his fire never hurts through a wall: the reviewer's far-side walk-up takes nothing over 200 ticks", () => {
    const lvl = templeHall();
    lvl.solids.push(solid(box3(-2, 0, 3, 2, 4, 3.2)));
    const { w, b } = world(at(0, 0, 0.85), lvl);
    b.phase = 2;
    b.casts = 1;
    b.fireCd = 0;
    expect(b.debugStartAttack('fire', w.ctx())).toBe(true);
    b.yaw = b.wantYaw = Math.PI;
    until(w, () => b.state === 'descend', 220);
    for (let j = 0; j < 200; j++) w.step(j < 11 ? scriptedInput(['back'], [], [], Math.PI) : emptyInput());
    const hits = w.events('playerDamaged').length;
    console.log(`[review54] reviewer's walk-up: player at z ${w.player.pos.z.toFixed(2)} (wall 3.0–3.2), hits ${hits}`);
    expect(w.player.pos.z).toBeLessThan(3);
    expect(hits).toBe(0);
  });

  it('2. a line clipped by a wall: every patch centre on the segment ≥ its radius back from the clipped end; behind the wall nothing over 200 ticks', () => {
    const lvl = templeHall();
    lvl.solids.push(solid(box3(-12, 0, -6.2, 12, 4, -6)));
    const { w, b } = world(at(5, 0, 2), lvl);
    const hidden = { x: 0, y: 0, z: -6.7 }; // a second, real body would be the player; the patch test below covers burning
    b.phase = 2;
    b.casts = 1;
    b.fireCd = 0;
    expect(b.debugStartAttack('fire', w.ctx())).toBe(true);
    for (let i = 0; i < 220 && b.state !== 'descend'; i++) {
      b.yaw = b.wantYaw = Math.PI; // (held down the lane: the line runs along his facing)
      w.step();
    }
    expect(b.state).toBe('descend');
    const tell = w.events('groundTell').find((e) => e.p.ownerId === b.id)!.p as { a: { x: number; z: number }; b: { x: number; z: number } };
    const zs = fireField(w.sim.physics).views().map((v) => ({ x: v.pos.x, z: v.pos.z, r: v.radius }));
    console.log(`[review54] lane line: tell z ${tell.a.z.toFixed(2)} → ${tell.b.z.toFixed(2)}; patch centres z ${zs.map((q) => q.z.toFixed(2)).join(', ')}`);
    expect(tell.b.z).toBeGreaterThan(-6 - 1e-6);
    expect(zs.length).toBeGreaterThan(0);
    for (const q of zs) {
      expect(Math.abs(q.x - tell.a.x)).toBeLessThan(1e-6); // on the drawn segment
      expect(q.z - tell.b.z).toBeGreaterThanOrEqual(q.r - 1e-6); // ≥ its radius back from the clipped end
      expect(fireField(w.sim.physics).burns(w.ctx(), hidden, 'player')).toBe(false);
    }
  });

  it('2. one of his patches burns a point on his side of a wall inside its disc, and not one behind the wall (wallBlocks)', () => {
    const lvl = templeHall();
    lvl.solids.push(solid(box3(3.6, 0, -4, 3.8, 4, 0)));
    const { w, b } = world(at(0, 0, 2), lvl);
    b.ignite(w.ctx(), at(3, 0, -2), 1.6);
    const f = fireField(w.sim.physics);
    const lit = f.views().length;
    const mine = f.burns(w.ctx(), at(2.2, 0, -2), 'player');
    const behind = f.burns(w.ctx(), at(4.3, 0, -2), 'player');
    console.log(`[review54] his patch at (3, −2) r 1.6, wall x 3.6–3.8: lit ${lit}; burns (2.2, −2) ${mine}; burns (4.3, −2) behind the wall ${behind}`);
    expect(lit).toBe(1);
    expect(mine).toBe(true);
    expect(behind).toBe(false);
  });

  it('3. the camera only orders: with −15° / +15° / +40° clear every camera yaw spawns −15° / +40°; one valid spot → none', () => {
    const got: string[] = [];
    for (const [allowed, yaws] of [
      [[15, 40, -15], Array.from({ length: 24 }, (_, i) => -180 + 15 * i)],
      [[15], [15, -15]],
    ] as const) {
      for (const yaw of yaws) {
        const { w, b } = world();
        crack(w, b);
        const p = { ...w.player.pos };
        const portal = at(p.x, p.y, p.z + 2.6);
        w.sim.physics.setDynamicSolids(
          ECHO.frontDegs
            .filter((d) => !(allowed as readonly number[]).includes(d))
            .map((d) => {
              const q = near(portal, p, d);
              return solid(box3(q.x - 0.035, q.y, q.z - 0.035, q.x + 0.035, q.y + 3, q.z + 0.035));
            }),
        );
        b.spawnEchoes(w.sim.context({ ...emptyInput(), cameraYaw: rad(yaw) }, DT), p, portal, w.player);
        const degs = b.echoes.map((e: B) => Math.round(Math.atan2(e.pos.x - p.x, e.pos.z - p.z) / rad(1))).sort((x: number, y: number) => x - y);
        got.push(`${allowed.length === 1 ? 'one spot' : 'three'} @${yaw}°: [${degs.join(',')}]`);
        expect(degs, `camera ${yaw}°`).toEqual(allowed.length === 1 ? [] : [-15, 40]);
      }
    }
    console.log(`[review54] ${got.filter((_, i) => i % 6 === 0 || i >= 24).join(' · ')}`);
  });
});
