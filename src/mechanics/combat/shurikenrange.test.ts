// THE THROW'S REACH: the player's shuriken can hit for COMBAT.throwLife (≈ 40 m), then it is SPENT — it hits nobody, drops and
// sticks in the ground. Real player and kit, aimed by hand; inside 24 m nothing changes; the enemies' shurikens neither.
import { describe, expect, it } from 'vitest';
import type { Action, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { createPlayer } from '../player';
import { buildHudView, throwShuriken, type ShurikenFactory, type ShurikenSpec } from '../shared/enemy';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import type { DummyOptions } from '../shared/testing/stubs';
import { COMBAT, NINJA, STEALTH } from '../shared/tuning';
import { createShuriken, type Cuttable } from './shuriken';
import { AT, dummy, makeArena, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const D = (deg: number) => (deg * Math.PI) / 180;
const xyz = (p: Vec3) => `(${p.x.toFixed(3)}, ${p.y.toFixed(3)}, ${p.z.toFixed(3)})`;
const gap = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** The player at z = 0 looking along +Z over level ground, on top of a block `h` m high whose edge is at his toes (a steep
 *  throw clears it); the dummies are held where they are put. */
const arena = (h: number, dummies: DummyOptions[] = []): Arena => {
  const w = makeArena(real, AT(-20, 0, h), 0, dummies, (l) => {
    if (h > 0) l.solids.push(wall(9001, -22, 0, -3, -18, h, 0.1));
  });
  for (const d of w.ds) d.update = () => {};
  w.settle();
  w.clear();
  if (Math.abs(w.p.pos.y - h) > 0.01 || Math.abs(w.p.pos.z) > 1e-6) throw new Error(`the player stands at ${xyz(w.p.pos)}, not ${h} m up`);
  w.ds.forEach((d, i) => {
    if (gap(d.pos, dummies[i].pos) > 0) throw new Error(`the dummy moved to ${xyz(d.pos)}`);
  });
  return w;
};
/** Aimed by hand: the camera at the chest, `pitch` rad above level. */
const look = (w: Arena, pitch: number, pressed: Action[] = []): InputState => {
  const i = w.input([], pressed);
  i.cameraPos = { ...w.m.center() };
  i.aimDir = { x: 0, y: Math.sin(pitch), z: Math.cos(pitch) };
  i.cameraPitch = pitch;
  return i;
};
/** Press throw and step until the shuriken has left (it has flown its first step). */
const release = (w: Arena, pitch: number, dt = FIXED_DT): Cuttable => {
  w.step(look(w, pitch, ['throw']), 1, dt);
  for (let k = 0; k < 200 && !w.sim.projectiles.length; k++) w.step(look(w, pitch), 1, dt);
  if (!w.sim.projectiles.length) throw new Error('no shuriken left the hand');
  return w.sim.projectiles[0] as Cuttable;
};
/** Fly it to its end (stuck or gone): where it was spent, and how far any flightPreview was from the step then flown. */
const follow = (w: Arena, p: Cuttable, pitch: number, dt = FIXED_DT) => {
  let spent: { pos: Vec3; spin: number } | null = null;
  let previewErr = 0;
  while (p.alive() && !p.view().stuck) {
    const v = p.view();
    if (!spent && v.lifeLeft === 0) spent = { pos: v.pos, spin: v.spin };
    const f = p.flightPreview(w.sim.context(emptyInput(), dt));
    w.step(look(w, pitch), 1, dt);
    previewErr = f ? Math.max(previewErr, gap(p.view().pos, { x: f.from.x + f.d.x * f.tMax, y: f.from.y + f.d.y * f.tMax, z: f.from.z + f.d.z * f.tMax })) : Infinity;
  }
  return { spent, previewErr, end: p.view() };
};

/** The farthest standing enemy (m, horizontally) any pitch hits from `h` m up, searched inward from `from` m. */
const farthest = (h: number, from: number, scale = 1, dStep = 0.25, pitchStep = 0.5): number => {
  const dt = FIXED_DT * scale;
  for (let d = from; d > 20; d -= dStep) {
    // finely around the straight line to him, coarsely everywhere else
    const line = Math.atan2(-h, d);
    const pitches = [-60, -40, -20, -10, 0, 10, 20, 45, 70].map(D);
    for (let a = -4; a <= 4; a += pitchStep) pitches.push(line + D(a));
    for (const pitch of pitches) {
      const w = arena(h, [dummy(50, AT(-20, d))]);
      const p = release(w, pitch, dt);
      while (p.alive() && !p.view().stuck) w.step(look(w, pitch), 1, dt);
      if (w.ds[0].log.length) return d;
    }
  }
  return 0;
};
const REACH = [
  { name: 'level ground', h: 0, min: 39.5, max: 41.0, never: 41.5 },
  { name: '15 m up', h: 15, min: 37.5, max: 39.5, never: 40.0 },
];
const ENDS = [
  // On flat ground a pitch = 0 chest throw meets the floor under gravity at ~35.15 m (~0.93 s < 1.05 s); 5° up clears the floor to expiry.
  { name: '5° up', h: 0, pitch: D(5) },
  { name: '45° up', h: 0, pitch: D(45) },
  { name: 'level from 15 m up', h: 15, pitch: 0 },
];

/** Row 4 for one throw at one time scale; returns where it was spent. */
const endsInTheGround = (o: (typeof ENDS)[number], scale: number): Vec3 => {
  const dt = FIXED_DT * scale;
  const w = arena(o.h);
  const p = release(w, o.pitch, dt);
  const { spent, previewErr, end } = follow(w, p, o.pitch, dt);
  const say = `${o.name}, time × ${scale}: spent at ${spent ? xyz(spent.pos) : 'never'}, ended at ${xyz(end.pos)}`;
  expect(spent, say).not.toBeNull();
  expect(end.stuck, `${say}: not stuck, it vanished`).toBe(true);
  expect(Math.abs(end.pos.y - w.sim.physics.groundHeight(end.pos.x, end.pos.z).y), `${say}: not on the ground`).toBeLessThan(0.01);
  expect(end.spin, `${say}: no spin while falling`).toBeGreaterThan(spent!.spin);
  expect(previewErr, `${say}: flightPreview was wrong by (m)`).toBeLessThan(1e-4);
  let n = 0;
  while (p.alive() && n * dt < 10) {
    w.step(look(w, o.pitch), 1, dt);
    n++;
  }
  expect(n * dt, `${say}: s it stayed`).toBeGreaterThan(COMBAT.shurikenStuckTime - 1e-6);
  expect(n * dt, `${say}: s it stayed`).toBeLessThan(COMBAT.shurikenStuckTime + 1.5 * dt);
  const im = w.events('projectileImpact');
  expect(im.map((e) => e.onEntity), `${say}: impacts`).toEqual([false]);
  expect(gap(im[0].pos, end.pos), `${say}: impact at ${xyz(im[0].pos)}`).toBeLessThan(1e-9);
  return spent!.pos;
};

describe("the player's shuriken reaches about 40 m", () => {
  it.each(REACH)('$name: the farthest enemy any pitch can hit is $min–$max m away, nobody from $never m on', ({ name, h, min, max, never }) => {
    const far = farthest(h, never + 4);
    const say = `${name}: farthest hit ${far} m`;
    expect(far, say).toBeLessThan(never);
    expect(far, say).toBeGreaterThanOrEqual(min);
    expect(far, say).toBeLessThanOrEqual(max);
  }, 120_000);

  it('nothing changes within 24 m: the same positions step for step, the same hit on the same step, as with the old life and no drop', () => {
    const bad: string[] = [];
    for (const h of [0, 5, 10, 15])
      for (const awareness of ['alert', 'unaware'] as const)
        for (let d = 3; d <= 24; d++) {
          const pair = [0, 1].map(() => arena(h, [dummy(50, AT(-20, d), { awareness })]));
          // the second player's throws leave as they did before: the default life, no flag
          const deps = (pair[1].kit.combat as unknown as { deps: { shuriken: ShurikenFactory } }).deps;
          const make = deps.shuriken;
          deps.shuriken = (c, s) => make(c, { ...s, life: undefined, drops: undefined } as ShurikenSpec);
          const c = pair[0].m.center();
          const t = chestOf(pair[0].ds[0]);
          const pitch = Math.atan2(t.y - c.y, t.z - c.z);
          const [a, b] = pair.map((w) => release(w, pitch));
          const say = `${d} m, ${h} m up, ${awareness}`;
          if (!(a.view().lifeLeft! < COMBAT.throwLife && b.view().lifeLeft! > COMBAT.throwLife)) bad.push(`${say}: lives left ${a.view().lifeLeft} and ${b.view().lifeLeft}`);
          for (let n = 1; n < 200; n++) {
            const [s, o] = [a, b].map((p, i) => {
              const v = p.view();
              return JSON.stringify([p.alive(), v.pos, v.vel, v.spin, v.stuck, pair[i].ds[0].log.map((x) => x.damage)]);
            });
            if (s !== o) {
              bad.push(`${say}, step ${n}: ${s} instead of ${o}`);
              break;
            }
            if (!a.alive()) break;
            for (const w of pair) w.step(look(w, pitch));
          }
          const got = pair[0].ds[0].log.map((x) => x.damage);
          const want = COMBAT.shurikenDamage * (awareness === 'unaware' ? COMBAT.shurikenSneakMul : 1);
          if (got.length !== 1 || got[0] !== want) bad.push(`${say}: damage [${got}] instead of [${want}]`);
        }
    expect(bad.slice(0, 10), `${bad.length} differences`).toEqual([]);
  }, 120_000);
});

describe('the end of a throw that hits nobody', () => {
  it.each(ENDS)('$name: it drops, sticks in the ground with one impact, and stays', (o) => {
    endsInTheGround(o, 1);
  });

  it.each(ENDS)('$name: an enemy standing where it comes down takes no hit', ({ name, h, pitch }) => {
    const free = arena(h);
    const at = follow(free, release(free, pitch), pitch).end.pos;
    const w = arena(h, [dummy(50, AT(at.x, at.z))]);
    const { previewErr, end } = follow(w, release(w, pitch), pitch);
    const say = `${name}: he stands at ${xyz(w.ds[0].pos)}, it ended at ${xyz(end.pos)}, ${w.ds[0].log.length} hits`;
    expect(w.ds[0].log.length, say).toBe(0);
    expect(gap(end.pos, at), say).toBeLessThan(1e-9);
    expect(previewErr, `${say}: flightPreview was wrong by (m)`).toBeLessThan(1e-4);
    expect(w.events('projectileImpact').map((e) => e.onEntity), say).toEqual([false]);
  });

  it('over a drop with no end it falls 1.6 s, then it is gone', () => {
    const w = arena(0);
    const p = createShuriken(w.sim.context(emptyInput(), FIXED_DT), { ownerId: w.p.id, faction: 'player', pos: AT(-20, 0, 110), vel: { x: 0, y: 0, z: COMBAT.shurikenSpeed }, damage: 8, hitKind: 'shuriken', life: COMBAT.throwLife, drops: true } as ShurikenSpec);
    let n = 0;
    while (p.alive() && n++ < 600) p.update(w.sim.context(emptyInput(), FIXED_DT));
    expect(p.view().stuck).toBe(false);
    expect(n * FIXED_DT, `gone after ${n} steps at ${xyz(p.view().pos)}`).toBeCloseTo(COMBAT.throwLife + 1.6, 6);
  });
});

describe('any step length', () => {
  it.each([0.25, 0.1])('time × %s: the same reach', (scale) => {
    for (const { name, h, min, max, never } of REACH) {
      const far = farthest(h, never + 2, scale, 0.5, 1);
      const say = `${name}, time × ${scale}: farthest hit ${far} m`;
      expect(far, say).toBeLessThan(never);
      expect(far, say).toBeGreaterThanOrEqual(min);
      expect(far, say).toBeLessThanOrEqual(max);
    }
  }, 300_000);

  it.each(ENDS)('$name: the same end, spent at the same point', (o) => {
    const [full, quarter, tenth] = [1, 0.25, 0.1].map((s) => endsInTheGround(o, s));
    const say = `${o.name}: spent at ${xyz(full)}, ${xyz(quarter)} (× 0.25), ${xyz(tenth)} (× 0.1)`;
    expect(gap(quarter, tenth), say).toBeLessThan(0.01);
    // The flight's gravity is stepped semi-implicitly (as before this change, bit for bit): at full speed it falls
    // ½ g t dt = 2.25 cm further than the exact arc, so against full speed the 1 cm holds horizontally and the height
    // is held to that known difference.
    const stepping = 0.5 * COMBAT.shurikenGravity * (COMBAT.throwLife - COMBAT.shurikenFlatTime) * FIXED_DT;
    for (const slow of [quarter, tenth]) {
      expect(Math.hypot(slow.x - full.x, slow.z - full.z), say).toBeLessThan(0.01);
      expect(slow.y - full.y, say).toBeGreaterThan(-1e-6);
      expect(slow.y - full.y, say).toBeLessThan(stepping + 1e-6);
    }
  });
});

describe('a locked enemy beyond the reach (lock 40 m, break 46 m)', () => {
  const hud = (w: Arena) => buildHudView(w.sim.actors, w.p);
  /** Locked at 20 m (a lock is taken within lockRange), then he stands `d` m away; `others` stand where they are put. */
  const locked = (d: number, others: DummyOptions[] = []): Arena => {
    const w = arena(0, [dummy(50, AT(-20, 20)), ...others]);
    w.step(look(w, 0, ['lock']));
    w.ds[0].pos.z = d;
    w.step(look(w, 0), 2);
    const at = hud(w).lockOn;
    expect(at && Math.hypot(at.x + 20, at.z - d), `the lock is at ${at && xyz(at)}`).toBeLessThan(0.01);
    return w;
  };

  it('an enemy at 39 m can be locked directly, and at 47 m the lock breaks', () => {
    const w = arena(0, [dummy(50, AT(-20, 39))]);
    w.step(look(w, 0, ['lock']));
    expect(w.kit.combat.lock.target?.id).toBe(50);
    w.ds[0].pos.z = 47;
    w.step(look(w, 0), 2);
    expect(w.kit.combat.lock.target).toBeNull();
  });

  it('E at a locked enemy at 44 m flies at him and drops short in sight, with nobody else about', () => {
    const w = locked(44);
    const { end } = follow(w, release(w, 0), 0);
    const say = `ended at ${xyz(end.pos)}`;
    expect(end.stuck, say).toBe(true);
    expect(end.pos.y, say).toBeLessThan(0.1);
    expect(Math.abs(end.pos.x + 20), say).toBeLessThan(0.5);
    // (on level ground a chest-to-chest throw falls to the floor at ~35.1 m under shurikenGravity, well short of 44 m)
    expect(end.pos.z, say).toBeGreaterThan(34);
    expect(end.pos.z, say).toBeLessThan(44 - 0.35);
    expect(w.ds[0].log, say).toHaveLength(0);
  });

  it('…and never at another one, unaware, 15 m away in view: he is not hit, and it lands out of his hearing', () => {
    const near = AT(-14, 13.7);
    const w = locked(44, [dummy(51, near, { awareness: 'unaware' })]);
    const { end } = follow(w, release(w, 0), 0);
    const say = `ended at ${xyz(end.pos)}, ${gap(end.pos, near).toFixed(1)} m from him`;
    expect(w.ds[1].log, say).toHaveLength(0);
    expect(w.ds[1].awareness(), say).toBe('unaware');
    expect(Math.abs(end.pos.x + 20), say).toBeLessThan(0.5);
    expect(gap(end.pos, near), say).toBeGreaterThan(STEALTH.noiseImpact);
  });

  it('the HUD knows: lockOutOfReach false at 25 m and 35 m, true at 41 m and 44 m, and false without a lock', () => {
    for (const [d, out] of [[25, false], [35, false], [41, true], [44, true]] as const) expect(!!hud(locked(d)).lockOutOfReach, `${d} m`).toBe(out);
    const free = arena(0, [dummy(50, AT(-20, 44))]);
    free.step(look(free, 0), 2);
    expect(hud(free).lockOn).toBeNull();
    expect(!!hud(free).lockOutOfReach).toBe(false);
  });
});

describe("the enemies' shurikens are untouched", () => {
  it('without a life of its own it flies COMBAT.shurikenLife, then disappears in the air without an event', () => {
    const w = arena(0);
    const p = throwShuriken(w.sim.context(emptyInput(), FIXED_DT), w.kit.shuriken, { ownerId: 900, faction: 'enemy', pos: AT(-20, 0, 60), vel: { x: 0, y: 0, z: NINJA.shurikenSpeed }, damage: NINJA.shurikenDamage, hitKind: 'enemyShuriken' });
    let n = 0;
    while (p.alive() && n < 600) {
      w.step();
      n++;
    }
    const say = `gone after ${n} steps (${(n * FIXED_DT).toFixed(3)} s) at ${xyz(p.view().pos)}`;
    expect(n, say).toBe(Math.round(COMBAT.shurikenLife / FIXED_DT));
    expect(p.view().stuck, say).toBe(false);
    expect(p.view().pos.y, say).toBeGreaterThan(50);
    expect(w.events('projectileImpact'), say).toEqual([]);
  });
});
