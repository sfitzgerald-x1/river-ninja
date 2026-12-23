// THE THROW'S REACH: the player's shuriken can hit for COMBAT.throwLife (≈ 40 m), then it is SPENT — it hits nobody, drops and
// sticks in the ground. Real player and kit, aimed by hand; inside 24 m nothing changes; the enemies' shurikens neither.
import { describe, expect, it } from 'vitest';
import type { Action, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { norm3, sub3 } from '../../core/math';
import { createPlayer } from '../player';
import { buildHudView, throwShuriken, type ShurikenFactory, type ShurikenSpec } from '../shared/enemy';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import type { DummyOptions } from '../shared/testing/stubs';
import { ABILITY, COMBAT, NINJA, STEALTH } from '../shared/tuning';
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
    // (raised against the drop, it is still in the air at the end of its life, ~39.9 m out; then it falls)
    expect(end.pos.z, say).toBeGreaterThan(39);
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

/** The player `h` m up, locked on an enemy `up` m above level ground (held there, in the air), who then stands `d` m away. */
const lockedOn = (d: number, h = 0, up = 0): { w: Arena; pitch: number } => {
  const w = arena(h, [dummy(50, AT(-20, 20, up))]);
  const pitch = (): number => {
    const c = w.m.center();
    const t = chestOf(w.ds[0]);
    return Math.atan2(t.y - c.y, t.z - c.z);
  };
  w.step(look(w, pitch(), ['lock']));
  w.ds[0].pos.z = d;
  w.step(look(w, pitch()), 2);
  if (w.kit.combat.lock.target?.id !== 50) throw new Error(`no lock at ${d} m from ${h} m up, the enemy ${up} m up`);
  return { w, pitch: pitch() };
};
const outOfReach = (w: Arena): boolean => !!buildHudView(w.sim.actors, w.p).lockOutOfReach;

describe('a locked enemy: the throw hits him exactly when the HUD does not say he is out of reach', () => {
  // `sure`: every metre from 24 to here is a hit; `never`: none from here on
  it.each([
    { name: 'level ground', h: 0, up: 0, sure: 40, never: 41 },
    { name: 'thrown from 5 m up', h: 5, up: 0, sure: 39, never: Infinity },
    { name: 'the enemy 5 m up', h: 0, up: 5, sure: 39, never: Infinity },
    { name: 'thrown from 15 m up', h: 15, up: 0, sure: 0, never: Infinity },
    { name: 'the enemy 15 m up', h: 0, up: 15, sure: 0, never: Infinity },
  ])('$name: every metre from 24 to 46', ({ name, h, up, sure, never }) => {
    const bad: string[] = [];
    let hits = 0;
    let misses = 0;
    for (let d = 24; d <= 46; d++) {
      // (beyond lockBreakRange, measured in 3D chest-to-chest, there is no lock; at d = 46 on level ground the 1 mm
      //  physics skin puts 3D distance at 46.00000001 m, so test right inside the break boundary at 45.95 m)
      const z = h === up && d === 46 ? COMBAT.lockBreakRange - 0.05 : d;
      if (h !== up && Math.hypot(z, h - up) >= COMBAT.lockBreakRange - 0.01) break;
      const { w, pitch } = lockedOn(z, h, up);
      const out = outOfReach(w);
      const p = release(w, pitch);
      while (p.alive() && !p.view().stuck) w.step(look(w, pitch));
      const hit = w.ds[0].log.length > 0;
      if (hit) hits++;
      else misses++;
      if (hit === out) bad.push(`${d} m: hit ${hit}, lockOutOfReach ${out}`);
      if (d <= sure && !hit) bad.push(`${d} m: missed`);
      if (d >= never && hit) bad.push(`${d} m: hit`);
    }
    expect(bad, name).toEqual([]);
    expect(hits, `${name}: hits`).toBeGreaterThan(0);
    expect(misses, `${name}: misses`).toBeGreaterThan(0);
  }, 120_000);

  it('the HUD marks him as the one the throw will hit, at 39 m as at 25 m (the preview aims as the throw does)', () => {
    for (const d of [25, 39]) {
      const { w } = lockedOn(d);
      const at = buildHudView(w.sim.actors, w.p).throwTarget;
      expect(at && gap(at, chestOf(w.ds[0])), `${d} m`).toBeLessThan(1e-9);
      expect(at, `${d} m`).toBeTruthy();
    }
  });

  it('no jump at 24 m: straight at the chest up to there, less than 0.05° above it at 24.1 m', () => {
    /** How far (rad) the locked shuriken leaves from the straight line to his chest. */
    const off = (d: number): number => {
      const { w, pitch } = lockedOn(d);
      const line = norm3(sub3(chestOf(w.ds[0]), w.m.center()));
      return gap(norm3(release(w, pitch).view().vel), line);
    };
    expect(off(23.9)).toBeLessThan(1e-12);
    // (1 mm physics skin puts 3D chest distance at 24.00000002 m → ~4.6e-11 rad, continuous to machine precision)
    expect(off(24)).toBeLessThan(1e-9);
    expect(off(24.1)).toBeGreaterThan(1e-6);
    expect(off(24.1)).toBeLessThan(D(0.05));
  });

  it('a moving enemy at 36–45 m running away or toward him at 3 m/s: the mark and the throw agree at release', () => {
    const bad: string[] = [];
    let awayHits = 0;
    let awayMisses = 0;
    let towardHits = 0;
    let towardMisses = 0;
    for (const vz of [3, -3] as const) {
      for (let d = 36; d <= 45; d++) {
        const { w, pitch } = lockedOn(d);
        const foe = w.ds[0];
        foe.vel = { x: 0, y: 0, z: vz };
        // (step once with vel set so lockOutOfReach reflects the led aim before E is pressed)
        w.step(look(w, pitch));
        if (vz === 3 && d === 38) expect(outOfReach(w), 'Sol repro: 38 m running away at 3 m/s must be out of reach').toBe(true);
        const out = outOfReach(w);
        const p = release(w, pitch);
        foe.update = (ctx) => {
          foe.pos.z += vz * ctx.dt;
        };
        while (p.alive() && !p.view().stuck) w.step(look(w, pitch));
        const hit = foe.log.length > 0;
        if (vz === 3) {
          if (hit) awayHits++;
          else awayMisses++;
        } else {
          if (hit) towardHits++;
          else towardMisses++;
        }
        if (hit === out) bad.push(`vz ${vz}, ${d} m: hit ${hit}, lockOutOfReach ${out}`);
      }
    }
    expect(bad).toEqual([]);
    expect(awayHits).toBeGreaterThan(0);
    expect(awayMisses).toBeGreaterThan(0);
    expect(towardHits).toBeGreaterThan(0);
    expect(towardMisses).toBeGreaterThan(0);
  }, 120_000);

  it('at the reach edge: oscillating ±0.1 m does not flicker lockOutOfReach (0.5 m margin on the out-of-reach side)', () => {
    const { w, pitch } = lockedOn(40.2);
    const foe = w.ds[0];
    let changes = 0;
    let prev = outOfReach(w);
    // oscillate across the ~40.3 m edge every 6 steps for 2 s (120 steps)
    for (let k = 0; k < 120; k++) {
      foe.pos.z = 40.35 + (Math.floor(k / 6) % 2 === 0 ? 0.1 : -0.1);
      w.step(look(w, pitch));
      const now = outOfReach(w);
      if (now !== prev) {
        changes++;
        prev = now;
      }
    }
    expect(changes, 'edge oscillations should flip at most once into out-of-reach').toBeLessThanOrEqual(1);
    expect(prev, 'stays on the out-of-reach side').toBe(true);
    // moving > 0.5 m inside reach cleanly flips back to in-reach
    foe.pos.z = 39.5;
    w.step(look(w, pitch));
    expect(outOfReach(w)).toBe(false);
  });

  it('known limit (accepted): a target at 36 m falling at 6 m/s is marked in reach (horizontal prediction only) while the shuriken passes above it', () => {
    // Thrower and target both start 10 m up so a clear lane holds during the ~0.95 s flight while the target falls ~5.7 m.
    const { w, pitch } = lockedOn(36, 10, 10);
    const foe = w.ds[0];
    foe.vel = { x: 0, y: -6, z: 0 };
    w.step(look(w, pitch));
    expect(outOfReach(w), 'horizontal-only reach prediction marks 36 m falling target in reach').toBe(false);
    const p = release(w, pitch);
    foe.update = (ctx) => {
      foe.pos.y = Math.max(0, foe.pos.y - 6 * ctx.dt);
    };
    let passedAbove = false;
    while (p.alive() && !p.view().stuck) {
      w.step(look(w, pitch));
      if (p.view().pos.z >= 36 && !passedAbove) passedAbove = p.view().pos.y > foe.bounds().max.y;
    }
    expect(foe.log, 'shuriken misses the falling target').toHaveLength(0);
    expect(passedAbove, 'shuriken passes above the falling target at z = 36').toBe(true);
  });
});

describe('Ink Fire at a locked enemy beyond the bolt', () => {
  const R = 'ability2' as Action;
  const FULL = Math.ceil(ABILITY.fire.levelTimes[1] / FIXED_DT) + 5;
  const fire = (w: Arena, down: boolean, pressed = false): InputState => {
    const i = look(w, 0, pressed ? [R] : []);
    i.down[R] = down;
    return i;
  };
  const charges = (w: Arena) => w.kit.combat.hud().abilities!.find((v) => v.id === 'fire')!.charges;
  const bolts = (w: Arena) => w.events('throw').filter((e) => e.kind === 'fireBolt').length;
  const grant = (w: Arena): Arena => {
    w.kit.combat.grantAbility('fire');
    w.clear();
    expect(charges(w)).toBe(ABILITY.fire.charges);
    return w;
  };
  /** Hold R to the full charge: lockOutOfReach after each step (`each` runs before it). */
  const hold = (w: Arena, each: (n: number) => void = () => {}): boolean[] => {
    const out: boolean[] = [];
    for (let n = 0; n < FULL; n++) {
      each(n);
      w.step(fire(w, true, n === 0));
      out.push(outOfReach(w));
    }
    expect(bolts(w), 'bolts while R is held').toBe(0);
    return out;
  };
  const thrown = (w: Arena, say: string) => {
    w.step(fire(w, false));
    expect(bolts(w), `${say}: bolts`).toBe(1);
    expect(charges(w), `${say}: charges`).toBe(ABILITY.fire.charges - ABILITY.fire.levels[2].charges);
    expect(w.events('abilityDenied'), say).toEqual([]);
  };

  it.each([27, 30, 40])('locked at %i m: out of reach from the first step of the hold; the release throws and spends nothing, and is denied', (d) => {
    const w = grant(lockedOn(d).w);
    expect(outOfReach(w), 'the shuriken reaches him').toBe(false);
    expect(new Set(hold(w))).toEqual(new Set([true]));
    w.step(fire(w, false));
    w.step(fire(w, false), 20);
    expect(bolts(w)).toBe(0);
    expect(w.sim.projectiles).toHaveLength(0);
    expect(charges(w)).toBe(ABILITY.fire.charges);
    expect(w.events('abilityUsed')).toEqual([]);
    expect(w.events('abilityDenied')).toEqual([{ ability: 'fire', reason: 'state' }]);
    expect(outOfReach(w), 'the shuriken again').toBe(false);
  });

  it('locked at 25 m: within reach all through the hold, and it throws', () => {
    const w = grant(lockedOn(25).w);
    expect(new Set(hold(w))).toEqual(new Set([false]));
    thrown(w, '25 m');
  });

  it('locked at 25 m and running sideways (the bolt is led off his body as it stands): still within reach, and it throws', () => {
    const w = grant(lockedOn(25).w);
    w.ds[0].vel = { x: 5, y: 0, z: 0 };
    expect(new Set(hold(w))).toEqual(new Set([false]));
    thrown(w, 'running');
  });

  it.each([30, 40])('no lock, an enemy at %i m: it throws', (d) => {
    const w = grant(arena(0, [dummy(50, AT(-20, d))]));
    expect(new Set(hold(w))).toEqual(new Set([false]));
    thrown(w, `${d} m`);
  });

  it('locked at 27 m, he comes to 25 m while R is held: out of reach, then within it, and it throws', () => {
    const w = grant(lockedOn(27).w);
    const half = Math.floor(FULL / 2);
    const out = hold(w, (n) => {
      if (n === half) w.ds[0].pos.z = 25;
    });
    expect(out).toEqual(out.map((_, n) => n < half));
    thrown(w, 'walked in');
  });

  it('Sol repro: hold R on a visible lock at 35 m, step behind a wall before lock expires, release: still denied and 0 charges spent', () => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 35))], (l) => {
      l.solids.push(wall(9002, -19, 0, 5, -15, 5, 6));
    });
    for (const d of w.ds) d.update = () => {};
    w.settle();
    w.clear();
    grant(w);
    w.step(look(w, 0, ['lock']));
    expect(w.kit.combat.lock.target?.id).toBe(50);
    expect(w.sim.physics.lineOfSight(w.m.center(), chestOf(w.ds[0]))).toBe(true);
    // hold R while visible: out of reach from step 1
    for (let n = 0; n < 30; n++) {
      w.step(fire(w, true, n === 0));
      expect(outOfReach(w), `visible step ${n}`).toBe(true);
    }
    // step sideways behind the wall (lock survives up to COMBAT.lockLoseSight = 2 s)
    w.p.pos.x = -17;
    expect(w.sim.physics.lineOfSight(w.m.center(), chestOf(w.ds[0]))).toBe(false);
    for (let n = 0; n < 30; n++) {
      w.step(fire(w, true));
      expect(w.kit.combat.lock.target?.id, 'lock still held behind wall').toBe(50);
      expect(outOfReach(w), `occluded step ${n}`).toBe(true);
    }
    w.step(fire(w, false));
    w.step(fire(w, false), 15);
    expect(bolts(w)).toBe(0);
    expect(w.sim.projectiles).toHaveLength(0);
    expect(charges(w)).toBe(ABILITY.fire.charges);
    expect(w.events('abilityDenied')).toEqual([{ ability: 'fire', reason: 'state' }]);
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
