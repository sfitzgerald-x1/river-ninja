// A WHITE NINJA WHO LIES IN WAIT LOOKS AND LISTENS (the user ran straight past one in the summer maze; the Mechanics Lead's
// rules, PHANTOM_AI.notice*). He hears a LOUD player (a run's noise or more; not sneaking, hidden or phased) at once, sees
// him with a meter of his own, and then his whole group springs as by its road circle; one he has noticed never counts as
// having found him. On patrol a run heard for 0.3 s alerts him. Courts, unseen ones, hunters, gate and boss groups: as before.
// Every bar over 20 seeds with different lines. The real player's motor makes the gaits and their noise.
import { describe, expect, it } from 'vitest';
import type { Action, BarredGate, EnemySpawn, InputState, Level, Zone } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { boxCenter, box3, distXZ, Rng, wrapAngle, yawOf, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { assassinationGeometry, canSee, findAssassinationTarget, stealthOf } from '../shared/perception';
import { NINJA, STEALTH } from '../shared/tuning';
import { PHANTOM_AI } from './phantom';
import { resumePlayer } from '../../game/resume';
import { buildJourney } from '../../world/ascent/journey';
import { alertOn, at, flatLevel, setup, setupReal, solid, spawn, zone } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
type Gait = 'run' | 'sprint' | 'walk' | 'sneak' | 'stand';
type Amb = NonNullable<EnemySpawn['ambush']>;
const T = 240_000;
const SEEDS = Array.from({ length: 20 }, (_, i) => i);
const STEP = 1 / 60;
const FAR = at(-50, 0, -50); // a road circle none of the lines comes near
const OVERHEAD = at(0, 20, 0); // a circle he can never be in (over ambushDy above him), its point near enough for the leash
const G = 5;
/** One that waits at (x, z), looking along +z. */
const white = (id: number, x = 0, z = 0, amb: Partial<Amb> = {}, group = G): EnemySpawn => spawn(id, at(x, 0, z), 0, 'phantom', { groupId: group, ambush: { at: FAR, radius: 4, ...amb } });
const authored = (spawns: EnemySpawn[], over: Partial<Level> = {}): Level => {
  const l = { ...flatLevel(), ...over };
  return { ...l, spawns: { ...l.spawns, enemies: spawns } };
};
const input = (gait: Gait, yaw: number, pressed: Action[] = []): InputState => {
  if (gait === 'stand') return scriptedInput([], pressed, [], yaw);
  const s = scriptedInput(gait === 'sprint' ? ['forward', 'sprint'] : gait === 'sneak' ? ['forward', 'sneak'] : ['forward'], pressed, [], yaw);
  if (gait === 'walk') s.move = { x: 0, y: 0.4 }; // (the stick under half: the walk)
  return s;
};
/** The world, settled, with him far off. */
const rig = (spawns: EnemySpawn[], level = authored(spawns), real = true): B => {
  const w = (real ? setupReal : setup)(spawns, at(55, 0, 55), level, 0) as B;
  w.run(0.3);
  return w;
};
const put = (w: B, x: number, z: number) => (Object.assign(w.player.pos, { x, y: 0, z }), Object.assign(w.player.vel, { x: 0, y: 0, z: 0 }));
const heal = (w: B) => (w.player.health.hp = w.player.health.max);
const cues = (w: B, g = G): number => w.events('ambush', (e: B) => e.groupId === g).length;
const loudNow = (w: B) => stealthOf(w.player).noiseRadius >= STEALTH.noiseRun;
/** (this file's own reading of the rules, not the code under test) */
const hearsHim = (w: B, a: B) => {
  const c = boxCenter(w.player.bounds());
  return loudNow(w) && Math.hypot(c.x - a.pos.x, c.y - a.pos.y - 1, c.z - a.pos.z) <= stealthOf(w.player).noiseRadius;
};
const seesHim = (w: B, a: B) => {
  const c = boxCenter(w.player.bounds());
  const dx = c.x - a.pos.x, dz = c.z - a.pos.z;
  const off = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - a.yaw), Math.cos(Math.atan2(dx, dz) - a.yaw)));
  return Math.hypot(dx, c.y - a.pos.y - NINJA.eyeHeight, dz) <= NINJA.visionRange && off <= (NINJA.visionHalfAngleDeg * Math.PI) / 180;
};
/** A line past (0, 0): from `r` m off at `bearing` (0 = in front of him), passing `off` m beside him. */
const linePast = (bearing: number, r: number, off: number) => ({
  x: Math.sin(bearing) * r + Math.cos(bearing) * off,
  z: Math.cos(bearing) * r - Math.sin(bearing) * off,
  yaw: bearing + Math.PI,
});
/** Seed i's line: the bearings go right round him (front, side, behind), 0.5 to `most` m beside him, on either side. */
const seeded = (i: number, most = 6, salt = 0) => {
  const rng = new Rng(4001 + i * 97 + salt);
  const bearing = ((i + rng.next()) * 2 * Math.PI) / SEEDS.length;
  return linePast(bearing, 18, (i % 2 ? 1 : -1) * (0.5 + (most - 0.5) * rng.next()));
};
/** Moves him for `s` seconds; `each` after every step (true = stop). */
const go = (w: B, gait: Gait, yaw: number, s: number, each?: () => boolean | void) => {
  for (let k = 0; k < Math.round(s * 60); k++) {
    heal(w);
    w.step(input(gait, yaw));
    if (each?.()) return;
  }
};
/** Goes for `runUp` s, then jumps again on the first step of each landing, the key held (`once`: a single jump). How often he jumped. */
const hop = (w: B, gait: Gait, yaw: number, s: number, runUp: number, each?: () => boolean | void, once = false): number => {
  let jumps = 0;
  for (let k = 0; k < Math.round(s * 60); k++) {
    heal(w);
    const up = k >= Math.round(runUp * 60) && w.player.view().grounded && !(once && jumps > 0), i = input(gait, yaw, up ? ['jump'] : []);
    if (up) jumps++;
    if (jumps) i.down.jump = true;
    w.step(i);
    if (each?.()) break;
  }
  return jumps;
};
/** Is he inside `r` m of `a`, by the ears' measure? (his published noise is 0 in the air) */
const insideOf = (w: B, a: B, r: number) => {
  const c = boxCenter(w.player.bounds());
  return Math.hypot(c.x - a.pos.x, c.y - a.pos.y - 1, c.z - a.pos.z) <= r;
};
/** How long he had been in range without a break when `done` came true (s), or null if it never did. */
const reaction = (w: B, gait: Gait, yaw: number, s: number, inRange: () => boolean, done: () => boolean): number | null => {
  let n = 0, out: number | null = null;
  go(w, gait, yaw, s, () => {
    n = inRange() || done() ? n + 1 : 0;
    if (!done()) return false;
    out = n * STEP;
    return true;
  });
  return out;
};
const show = (ts: (number | null)[]) => ts.map((t) => (t === null ? '-' : t.toFixed(2))).join(' ');
const within = (ts: (number | null)[], s: number) => ts.filter((t) => t !== null && t <= s + STEP + 1e-6).length;
const fnv = (h: number, s: string) => {
  for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 16777619) >>> 0;
  return h;
};
/** How far (rad) `a` is turned away from him. */
const offHim = (w: B, a: B) => Math.abs(wrapAngle(yawOf({ x: w.player.pos.x - a.pos.x, y: 0, z: w.player.pos.z - a.pos.z }) - a.yaw));
/** From where he is he walks up to `a`'s post (yaw 0), round it to its back and sneaks the last metres, and strikes on the step the
 *  prompt's own test names `a`. `there`: he stood at its back with no such step; `killed`: it was assassinated. */
const sneakUp = (w: B, a: B, each?: () => void): { there: boolean; killed: boolean } => {
  const { x, z } = a.post, b0 = Math.atan2(w.player.pos.x - x, w.player.pos.z - z), side = b0 < 0 ? -1 : 1;
  const way: { x: number; y: number; z: number }[] = [];
  for (let d = Math.abs(b0); d < Math.PI; d += 0.6) way.push(at(x + Math.sin(side * d) * 4.5, 0, z + Math.cos(side * d) * 4.5));
  const last = way.length;
  way.push(at(x, 0, z - 1.3));
  let i = 0, stood = 0;
  for (let k = 0; k < 14 * 60 && stood < 30; k++) {
    heal(w);
    const to = way[i], p = w.player.pos, yaw = yawOf({ x: to.x - p.x, y: 0, z: to.z - p.z });
    if (findAssassinationTarget(w.ctx(), w.player)?.target === a) {
      w.step(input('sneak', yaw, ['attack']));
      go(w, 'stand', yaw, 1);
      break;
    }
    if (distXZ(p, to) >= 0.35) w.step(input(i === last ? 'sneak' : 'walk', yaw));
    else {
      if (i < last) i++;
      else stood++;
      w.step(scriptedInput(['sneak'], [], [], yaw));
    }
    each?.();
  }
  return { there: stood > 0, killed: w.events('assassinate', (e: B) => e.targetId === a.id).length > 0 };
};
/** `id`'s strikes since `t0`: the soonest any began (s), and how much shorter than announced its shortest warning was (s, negative). */
const warnings = (w: B, id: number, t0: number) => {
  const tells = w.events('enemyTelegraph', (e: B) => e.enemyId === id).filter((e: B) => e.time >= t0);
  const cuts = w.events('swipe', (e: B) => e.ownerId === id).filter((e: B) => e.time >= t0);
  const short = cuts.map((c: B) => {
    const tell = tells.filter((e: B) => e.time < c.time).pop();
    return tell ? c.time - tell.time - tell.p.duration : -Infinity;
  });
  return { cuts: cuts.length, soonest: Math.min(Infinity, ...[...tells, ...cuts].map((e: B) => e.time - t0)), short: Math.min(Infinity, ...short) };
};
/** Where he is, 6 m from one waiting at (0, 0): seeds 0, 2, … in its view; 1, 3, … behind it, where only a run tells it of him. */
const sixOff = (i: number, salt: number) => {
  const rng = new Rng(salt + i * 31), behind = i % 2 === 1, dir = i % 4 < 2 ? 1 : -1;
  const b = behind ? Math.PI - dir * (0.2 + 0.15 * rng.next()) : dir * (0.15 + 0.45 * rng.next());
  return { x: Math.sin(b) * 6, z: Math.cos(b) * 6, behind, runYaw: (-dir * Math.PI) / 2, out: at(Math.sin(b) * 10, 0, Math.cos(b) * 10) };
};
/** One white at (0, 0), sprung by him close in front of it, then let go of him: he stands `r` m off in its plain view all the while. */
const letGoInView = (i: number, salt: number) => {
  const rng = new Rng(salt + i * 43), b = ((i % 2 ? 1 : -1) * (3 + 22 * rng.next()) * Math.PI) / 180, r = 11 + 2 * rng.next();
  const w = rig([white(501, 0, 0, { at: at(0, 0, -12), radius: 4 })]), a = w.phantoms[0], x = Math.sin(b) * r, z = Math.cos(b) * r;
  put(w, 0, 5);
  go(w, 'stand', 0, 2, () => cues(w) > 0);
  expect([i, cues(w)]).toEqual([i, 1]);
  put(w, x, z);
  go(w, 'stand', 0, 4, () => (put(w, x, z), a.awareness() === 'unaware'));
  expect([i, a.awareness(), seesHim(w, a)]).toEqual([i, 'unaware', true]);
  return { w, a, x, z };
};
const COURT = box3(-20, -1, -20, 20, 4, 20);
const GATE: BarredGate = { id: 1, bar: [box3(50, 0, 50, 52, 3, 52)], court: COURT, groups: [G] };
const boss = (): EnemySpawn => ({ ...spawn(99, at(40, 0, -40), 0, 'phantom', { groupId: G }), boss: 'hollowRonin' });

describe('a white ninja who lies in wait looks and listens', () => {
  // a. Shows the change reaches nobody it should not. The hashes are for the owner, who runs this same row on the code before
  //    (every name it uses is there too): they must be equal. Nothing in this file can tell that by itself.
  it('a. nothing else moves: 60 s with him walking far off, a court’s, an unseen and an ordinary one', () => {
    const court = { at: at(0, 0, 0), radius: 14, leash: COURT };
    const cast: [string, EnemySpawn][] = [
      ['court', white(501, 0, 6, court)],
      ['unseen', white(502, 0, 6, { ...court, unseen: true })],
      ['ordinary', spawn(503, at(-5, 0, 0), 0, 'phantom', { groupId: G, patrol: [at(-5, 0, 0), at(5, 0, 0)] })],
    ];
    for (const [name, sp] of cast) {
      const w = rig([sp]);
      put(w, 30, 50);
      let h = 2166136261, moved = 0, k = 0;
      const a = w.phantoms[0], p0 = { ...a.pos };
      for (; k < 3600; k++) {
        w.step(input('walk', (Math.floor(k / 300) % 2 ? -1 : 1) * (Math.PI / 2)));
        h = fnv(h, `${a.pos.x.toFixed(5)},${a.pos.y.toFixed(5)},${a.pos.z.toFixed(5)},${a.awareness()};`);
        moved = Math.max(moved, distXZ(a.pos, p0));
      }
      h = fnv(h, JSON.stringify(w.log, (_k, v) => (typeof v === 'number' ? v.toFixed(5) : v)));
      console.log(`[notice] a. ${name}: 60 s hash #${h.toString(16)} (${w.log.length} events, moved ${moved.toFixed(1)} m)`);
      expect([name, a.awareness(), cues(w)]).toEqual([name, 'unaware', 0]);
      if (name === 'ordinary') expect(moved).toBeGreaterThan(5);
      else expect(moved).toBeLessThan(0.05);
    }
  }, T);

  // a2. Rule 6. Without the exceptions each of them springs as the last one (no exception) does.
  it('a2. a runner 3 m behind a court’s, an unseen, a hunter, a gate’s, a boss’s: as before, he does not stir', () => {
    const one = (amb: Partial<Amb> = {}) => white(501, 0, 0, { at: OVERHEAD, radius: 14, ...amb });
    const cast: [string, EnemySpawn, (s: EnemySpawn[]) => Level, number][] = [
      ['court', one({ leash: COURT }), (s) => authored(s), 0],
      ['unseen', one({ unseen: true }), (s) => authored(s), 0],
      ['hunter', one({ hunt: 1 }), (s) => authored(s), 0],
      ['gate', one(), (s) => authored(s, { barredGates: [GATE] }), 0],
      ['boss', one(), (s) => authored([...s, boss()]), 0],
      ['any other', one(), (s) => authored(s), 1],
    ];
    const got = cast.map(([name, sp, level, want]) => {
      const w = rig([sp], level([sp]));
      put(w, -14, -3);
      let heard = 0;
      go(w, 'run', Math.PI / 2, 3, () => void (hearsHim(w, w.phantoms[0]) && heard++));
      expect([name, heard > 20]).toEqual([name, true]);
      return { name, want, n: cues(w) };
    });
    console.log(`[notice] a2. cues: ${got.map((g) => `${g.name} ${g.n}`).join(' · ')}`);
    for (const g of got) expect([g.name, g.n]).toEqual([g.name, g.want]);
  }, T);

  // b. Rules 1 and 2. Without them nobody is ever noticed here: no line comes near the circle.
  it('b. a runner and a sprinter past one lying in wait, from all sides: noticed within 0.5 s of coming into range', () => {
    for (const gait of ['run', 'sprint'] as const) {
      const ts = SEEDS.map((i) => {
        const l = seeded(i, 6, gait === 'run' ? 0 : 31), w = rig([white(501)]), a = w.phantoms[0];
        put(w, l.x, l.z);
        let nearest = Infinity;
        const t = reaction(w, gait, l.yaw, 5, () => ((nearest = Math.min(nearest, distXZ(w.player.pos, FAR))), loudNow(w) && (hearsHim(w, a) || seesHim(w, a))), () => cues(w) > 0);
        expect(nearest).toBeGreaterThan(4 + 1);
        return t;
      });
      console.log(`[notice] b. ${gait}: ${within(ts, 0.5)} of 20 within 0.5 s · ${show(ts)}`);
      expect(within(ts, 0.5)).toBeGreaterThanOrEqual(19);
    }
  }, T);

  // c. Rule 2, the eyes alone (a walk is never LOUD). Without it: never noticed.
  it('c. a walker in his view: noticed within 1.5 s', () => {
    const ts = SEEDS.map((i) => {
      const rng = new Rng(7001 + i * 61), w = rig([white(501)]), a = w.phantoms[0];
      const bearing = ((rng.next() * 70 - 35) * Math.PI) / 180, r = 8 + 6 * rng.next(), off = (i % 2 ? 1 : -1) * (0.5 + 5.5 * rng.next());
      const from = { x: Math.sin(bearing) * r, y: 0, z: Math.cos(bearing) * r };
      put(w, from.x, from.z);
      const yaw = yawOf({ x: Math.cos(bearing) * off - from.x, y: 0, z: -Math.sin(bearing) * off - from.z });
      let loud = false;
      const t = reaction(w, 'walk', yaw, 5, () => ((loud ||= loudNow(w)), seesHim(w, a)), () => cues(w) > 0);
      expect(loud).toBe(false);
      return t;
    });
    console.log(`[notice] c. walker in view: ${within(ts, 1.5)} of 20 within 1.5 s · ${show(ts)}`);
    expect(within(ts, 1.5)).toBeGreaterThanOrEqual(18);
  }, T);

  // d. The limits of rules 1 and 2. Each has its control, noticed in the same place: without it "never" could be a player
  //    who was never in range at all.
  it('d1. a sneaker outside his view: never noticed (the same line at a run: always)', () => {
    const past = (i: number, gait: Gait) => {
      const w = rig([white(501)]), rng = new Rng(9001 + i * 53);
      put(w, i % 2 ? -8 : 8, -(1 + 5 * rng.next())); // (behind him all the way)
      go(w, gait, ((i % 2 ? 1 : -1) * Math.PI) / 2, gait === 'sneak' ? 7 : 2);
      return cues(w);
    };
    const sneak = SEEDS.map((i) => past(i, 'sneak')).filter((n) => n > 0).length, run = SEEDS.map((i) => past(i, 'run')).filter((n) => n > 0).length;
    console.log(`[notice] d1. behind him: a sneaker noticed ${sneak} of 20, a runner ${run} of 20`);
    expect([sneak, run]).toEqual([0, 20]);
  }, T);

  it('d2. in dense growth in front of him, at every gait: never noticed, though his eyes reach a runner there', () => {
    const growth = { ...zone('thicket', box3(-20, -1, 1.5, 20, 8, 20)), dense: true } as Zone;
    const said: string[] = [];
    for (const gait of ['sneak', 'walk', 'run'] as const) {
      let noticed = 0, eyes = 0, noise = 0;
      for (const i of SEEDS) {
        const sp = [white(501)], w = rig(sp, authored(sp, { zones: [growth] })), rng = new Rng(11_001 + i * 41);
        put(w, i % 2 ? -12 : 12, 4 + 4 * rng.next());
        go(w, 'stand', 0, 0.2);
        go(w, gait, ((i % 2 ? 1 : -1) * Math.PI) / 2, 4, () => {
          expect(stealthOf(w.player).hidden).toBe(true);
          noise = Math.max(noise, stealthOf(w.player).noiseRadius);
          if (canSee(w.ctx(), w.phantoms[0], w.player, { range: NINJA.visionRange, halfAngleDeg: NINJA.visionHalfAngleDeg, upDeg: NINJA.visionUpDeg, downDeg: NINJA.visionDownDeg, eyeHeight: NINJA.eyeHeight }).seen) eyes++;
        });
        if (cues(w)) noticed++;
      }
      said.push(`${gait} ${noticed} of 20 (noise ${noise} m, in his eyes' reach ${eyes} steps)`);
      expect([gait, noticed]).toEqual([gait, 0]);
      if (gait === 'run') expect([noise >= STEALTH.noiseRun, eyes > 100]).toEqual([true, true]);
    }
    console.log(`[notice] d2. dense growth: ${said.join(' · ')}`);
  }, T);

  it('d3. phased, standing still before him: never noticed (unphased in the same spot: always)', () => {
    const stand = (i: number, phased: boolean) => {
      const rng = new Rng(13_001 + i * 37), b = ((rng.next() * 80 - 40) * Math.PI) / 180, r = 1.5 + 6 * rng.next(), w = rig([white(501)], undefined, false);
      // (the stub has no Phase: the profile the real player publishes in it)
      if (phased) w.player.stealth = () => ({ sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 });
      put(w, Math.sin(b) * r, Math.cos(b) * r);
      go(w, 'stand', 0, 3);
      return cues(w);
    };
    const ph = SEEDS.filter((i) => stand(i, true) > 0).length, un = SEEDS.filter((i) => stand(i, false) > 0).length;
    console.log(`[notice] d3. standing before him: phased noticed ${ph} of 20, unphased ${un} of 20`);
    expect([ph, un]).toEqual([0, 20]);
  }, T);

  it('d4. a sneaker from behind still assassinates him, silently', () => {
    let kills = 0, heard = 0;
    for (const i of SEEDS) {
      const rng = new Rng(15_001 + i * 29), b = Math.PI + ((rng.next() * 60 - 30) * Math.PI) / 180, w = rig([white(501)]);
      put(w, Math.sin(b) * 5, Math.cos(b) * 5);
      go(w, 'sneak', b + Math.PI, 3, () => findAssassinationTarget(w.ctx(), w.player) !== null);
      w.step(input('sneak', b + Math.PI, ['attack']));
      go(w, 'stand', b + Math.PI, 1.5);
      if (w.phantoms[0].isDead()) kills++;
      heard += cues(w) + w.events('awareness', (e: B) => e.level !== 'unaware').length;
    }
    console.log(`[notice] d4. assassinated from behind: ${kills} of 20, cues and alarms ${heard}`);
    expect([kills, heard]).toEqual([20, 0]);
  }, T);

  // e. Rule 3: it is the spring of the circle, cue, tell and all. Without the notice there is no cue and no strike to judge.
  it('e. after noticing: one cue for the group, no strike begins within ambushNoStrike of it, every warning whole', () => {
    let soonest = Infinity, shortest = Infinity, struck = 0;
    for (const i of SEEDS) {
      const amb = { at: OVERHEAD, radius: 4 }, l = seeded(i, 6, 77), w = rig([white(501, 0, 0, amb), white(502, -5, 3, amb), white(503, 5, 3, amb)]);
      put(w, l.x, l.z);
      go(w, 'run', l.yaw, 5, () => cues(w) > 0);
      expect([i, cues(w)]).toEqual([i, 1]);
      go(w, 'stand', l.yaw, 5);
      expect([i, cues(w)]).toEqual([i, 1]);
      expect([i, w.phantoms.every((a: B) => a.awareness() !== 'unaware')]).toEqual([i, true]);
      const t0 = w.events('ambush')[0].time;
      const tells = w.events('enemyTelegraph'), swipes = w.events('swipe', (e: B) => e.ownerId !== w.player.id);
      for (const e of [...tells, ...swipes]) soonest = Math.min(soonest, e.time - t0);
      for (const s of swipes) {
        const tell = tells.filter((e: B) => e.p.enemyId === s.p.ownerId && e.time < s.time).pop();
        expect([i, !!tell]).toEqual([i, true]);
        shortest = Math.min(shortest, s.time - tell.time - tell.p.duration);
      }
      if (swipes.length) struck++;
    }
    console.log(`[notice] e. first strike began ${soonest.toFixed(2)} s after the cue at the soonest; shortest warning ${shortest.toFixed(3)} s off its announced length; struck in ${struck} of 20`);
    expect(struck).toBeGreaterThanOrEqual(15);
    expect(soonest).toBeGreaterThanOrEqual(PHANTOM_AI.ambushNoStrike - 1e-6);
    expect(shortest).toBeGreaterThanOrEqual(-1.5 * STEP);
  }, T);

  // f. Rule 4. (His line runs within 1.5 m of it; it rises long before that and may push him off, so 6 m is what is asked.) In the pass he is heard long before he is close; the second half is the one that needs the rule: found first,
  //    THEN loud. Without it he stays found, and passive, until the runner is over ambushKeep away.
  it('f. a runner who comes within 6 m, on a line that would pass within 1.5 m: he rises; so does one who was found by a sneaker who then breaks into a run beside him', () => {
    const passes = SEEDS.filter((i) => {
      const l = seeded(i, 1.5, 55), w = rig([white(501, 0, 0, { at: OVERHEAD })]);
      put(w, l.x, l.z);
      let close = Infinity;
      go(w, 'run', l.yaw, 3.5, () => void (close = Math.min(close, Math.hypot(w.player.pos.x, w.player.pos.z))));
      expect([i, close < 6]).toEqual([i, true]); // (awake, he may push him off the line or be gone from the spot)
      return cues(w) === 1 && w.phantoms[0].awareness() !== 'unaware';
    }).length;
    const found = SEEDS.filter((i) => {
      const rng = new Rng(17_001 + i * 23), b = Math.PI + ((rng.next() * 100 - 50) * Math.PI) / 180, r = 1.2 + 0.6 * rng.next(), w = rig([white(501, 0, 0, { at: OVERHEAD })]), a = w.phantoms[0];
      put(w, Math.sin(b) * r, Math.cos(b) * r);
      for (let k = 0; k < 20; k++) w.step(scriptedInput(['sneak'], [], [], b));
      expect([i, a.found, a.awareness()]).toEqual([i, true, 'unaware']);
      go(w, 'run', b, 1, () => a.awareness() !== 'unaware');
      return a.awareness() !== 'unaware' && distXZ(w.player.pos, a.pos) <= PHANTOM_AI.ambushKeep + 1.5; // (noticeLoudFor of a run)
    }).length;
    console.log(`[notice] f. rose at a runner past him ${passes} of 20; found, then loud beside him ${found} of 20`);
    expect([passes, found]).toEqual([20, 20]);
  }, T);

  // g. Rule 3's conditions. Without the one decision for all groups the first listed (3) would take the pursuit, or both.
  it('g. two pursuing groups notice him together: one pursuit, the lowest id; armAfter alive: a loud passer wakes nobody', () => {
    const ROAD = { id: 'road', points: [at(0, 0, -58), at(0, 0, 58)], width: 4, surface: 'earth' as const, main: true };
    const chaser = (id: number, x: number, z: number, g: number) => white(id, x, z, { at: at(0, 0, 50), radius: 5, pursue: true, pursuePath: 'road' }, g);
    const chase = (sp: EnemySpawn[]) => {
      const w = rig(sp, authored(sp, { paths: [ROAD] }));
      put(w, 0, -18);
      go(w, 'sprint', 0, 2.6);
      const on = (g: number) => w.phantoms.some((a: B) => a.groupId === g && a.pursuingNow);
      return [cues(w, 2), cues(w, 3), on(2), on(3)];
    };
    const same = chase([chaser(301, -3, 0, 3), chaser(201, 3, 0, 2)]); // (both hear him on one step)
    const later = chase([chaser(301, -3, 0, 3), chaser(201, 3, 6, 2)]); // (3 hears him first: 2 waits)
    const red = spawn(131, at(50, 0, -50), 0, 'blade', { groupId: 13 });
    const sp = [white(501, 0, 0, { at: OVERHEAD, armAfter: [13] }), red], w = rig(sp);
    const pass = () => (put(w, -14, -3), go(w, 'run', Math.PI / 2, 3), cues(w));
    const held = pass();
    const r = w.enemies.find((e: B) => e.id === 131);
    deliverHit(w.ctx(), r, makeHit(w.player, r, { kind: 'swipe', damage: 999, knockback: 0 }));
    const freed = pass();
    console.log(`[notice] g. together [cue 2, cue 3, 2 pursues, 3 pursues] ${same.join(' ')} · 3 first ${later.join(' ')} · armAfter alive ${held} cues, dead ${freed}`);
    expect(same).toEqual([1, 0, true, false]);
    expect(later).toEqual([0, 1, false, true]);
    expect([held, freed]).toEqual([0, 1]);
  }, T);

  // h. Rule 5. In the open he turns to a noise and may see the runner in time without the rule; behind a wall only his ears
  //    can do it: without the rule he is suspicious there, never alert.
  it('h. on patrol: a runner behind him within 7 m startles him for 0.6 s and has alerted him right after; a walker and a sneaker as before', () => {
    const wall = solid(box3(-14, -1, -1.2, 14, 4, -0.9));
    const plain = () => spawn(601, at(0, 0, 0), 0, 'phantom', { groupId: G });
    const behind = (i: number, gait: Gait, near: number, far: number, walled: boolean, gate = false) => {
      const s = [plain()], w = rig(s, authored(s, { solids: walled ? [wall] : [], ...(gate ? { barredGates: [GATE] } : {}) })), rng = new Rng(19_001 + i * 19), dir = i % 2 ? 1 : -1;
      put(w, -dir * 10, -(near + (far - near) * rng.next()));
      return { w, a: w.phantoms[0], yaw: (dir * Math.PI) / 2, gait };
    };
    const alertIn = (walled: boolean) =>
      SEEDS.map((i) => {
        const { w, a, yaw } = behind(i, 'run', 2, 6, walled);
        const t = reaction(w, 'run', yaw, 3, () => hearsHim(w, a), () => a.awareness() === 'alert');
        return { t, why: w.events('awareness', (e: B) => e.level === 'alert')[0]?.p.reason };
      });
    const open = alertIn(false), shut = alertIn(true);
    console.log(`[notice] h. runner behind him: ${within(open.map((x) => x.t), 0.5)} of 20 within 0.5 s · ${show(open.map((x) => x.t))}; behind a wall ${within(shut.map((x) => x.t), 0.5)} of 20, by noise ${shut.filter((x) => x.why === 'noise').length}`);
    // as before: a walk is not heard past 3 m and a sneak never; a walk within 3 m makes him suspicious, no more, and so does a
    // run past one of a gate's group
    const quiet = (gait: Gait, near: number) => SEEDS.filter((i) => {
      const { w, yaw } = behind(i, gait, near, 6, false);
      go(w, gait, yaw, 5);
      return w.events('awareness').length > 0;
    }).length;
    const walkers = quiet('walk', 3.6), sneakers = quiet('sneak', 1.5);
    const halfSecond = (gait: Gait, near: number, far: number, gate: boolean) => SEEDS.map((i) => {
      const { w, a, yaw } = behind(i, gait, near, far, true, gate);
      go(w, gait, yaw, 5, () => a.awareness() !== 'unaware');
      go(w, gait, yaw, 0.5);
      return a.awareness();
    });
    const nearWalk = halfSecond('walk', 1.7, 2.3, false), gated = halfSecond('run', 2, 6, true);
    console.log(`[notice] h. stirred by a walker over 3.6 m off ${walkers}, by a sneaker ${sneakers} of 20; behind a wall 0.5 s after he hears: a walk ${[...new Set(nearWalk)].join('/')}, a gate's own at a run ${[...new Set(gated)].join('/')}`);
    // (the user, 25 Dec: whoever runs up from behind has a small window before he is alerted; it was 0.5 s without one)
    expect(within(open.map((x) => x.t), 0.65)).toBeGreaterThanOrEqual(19);
    expect(within(shut.map((x) => x.t), 0.65)).toBeGreaterThanOrEqual(19);
    expect(within(shut.map((x) => x.t), 0.55), 'the window is there').toBeLessThanOrEqual(3);
    expect(shut.filter((x) => x.why === 'noise').length).toBeGreaterThanOrEqual(19);
    expect([walkers, sneakers]).toEqual([0, 0]);
    expect(nearWalk).toContain('suspicious'); // (the others never came within 3 m of it in that time; the code before says the same)
    expect(nearWalk).not.toContain('alert');
    expect([...new Set(gated)]).toEqual(['suspicious']);
  }, T);

  // i. Rule 3's leash. Without noticeHold he goes home 1 s after his cue.
  it('i. noticed over 25 m from his circle: he stays noticeHold, then lets go as ever; inside once, the leash is today’s', () => {
    const whole = PHANTOM_AI.noticeHold + PHANTOM_AI.ambushLetGo;
    const home = (w: B, s: number, keep?: { x: number; z: number }) => {
      const t0 = w.sim.time;
      let t = -1;
      go(w, 'stand', 0, s, () => {
        if (keep) put(w, keep.x, keep.z); // (its cuts push him: where he is when it lets go counts)
        return w.phantoms[0].awareness() === 'unaware' ? ((t = w.sim.time - t0), true) : false;
      });
      return t;
    };
    const rows = SEEDS.map((i) => {
      const rng = new Rng(21_001 + i * 17), b = ((rng.next() * 50 - 25) * Math.PI) / 180, r = 3 + 2.5 * rng.next();
      const spot = at(Math.sin(b) * r, 0, Math.cos(b) * r);
      const start = () => {
        const w = rig([white(501, 0, 0, { at: at(0, 0, -28), radius: 4 })], undefined, false);
        put(w, spot.x, spot.z);
        go(w, 'stand', 0, 2, () => cues(w) > 0);
        expect([i, cues(w)]).toEqual([i, 1]);
        expect(distXZ(w.player.pos, at(0, 0, -28))).toBeGreaterThan(25);
        return w;
      };
      // he stays there, in full view: held, let go, and no second cue in the 2 s after (row o: until when)
      const a = start(), stays = home(a, 8, spot);
      go(a, 'stand', 0, 2);
      const still = cues(a);
      put(a, 0, 50);
      go(a, 'stand', 0, PHANTOM_AI.noticeRearm + 0.2);
      put(a, spot.x, spot.z);
      go(a, 'stand', 0, 2);
      // he runs for it at once
      const g = start();
      put(g, 0, 50);
      const gone = home(g, 8);
      // he has been inside the leash: from then on it is the ordinary second
      const c = start();
      put(c, 0, -14);
      go(c, 'stand', 0, 0.3);
      put(c, spot.x, spot.z);
      return { stays, still, again: cues(a), gone, inside: home(c, 8) };
    });
    const span = (k: 'stays' | 'gone' | 'inside') => `${Math.min(...rows.map((x) => x[k])).toFixed(2)}–${Math.max(...rows.map((x) => x[k])).toFixed(2)} s`;
    console.log(`[notice] i. lets go: he stays ${span('stays')}, he goes ${span('gone')}, he was inside once ${span('inside')}`);
    for (const x of rows) {
      for (const t of [x.stays, x.gone]) {
        expect(t).toBeGreaterThanOrEqual(PHANTOM_AI.noticeHold);
        expect(Math.abs(t - whole)).toBeLessThanOrEqual(0.1);
      }
      expect(Math.abs(x.inside - PHANTOM_AI.ambushLetGo)).toBeLessThanOrEqual(0.1);
      expect([x.still, x.again]).toEqual([1, 2]);
    }
  }, T);

  // k. The re-arm. With one quiet step for it, it rises again at the first gap in his noise, at a man who is leaving. He stands 4 m
  //    behind it when it lets go, as near as the runs then pass: from farther off he would be coming back (row n). The runs end
  //    within noticeRearmMax.
  it('k. it has let go: a runner within its hearing, with gaps in his noise as a roll makes them, does not wake it again; back after noticeRearm he does', () => {
    const rows = SEEDS.map((i) => {
      const rng = new Rng(23_001 + i * 13), w = rig([white(501, 0, 0, { at: at(0, 0, -28), radius: 4 })]), dir = i % 2 ? 1 : -1, yaw = (dir * Math.PI) / 2;
      put(w, -dir * 6, -4);
      go(w, 'run', yaw, 2, () => cues(w) > 0);
      expect([i, cues(w)]).toEqual([i, 1]);
      put(w, 0, -4);
      go(w, 'stand', 0, 8, () => (put(w, 0, -4), w.phantoms[0].awareness() === 'unaware'));
      expect([i, w.phantoms[0].awareness()]).toEqual([i, 'unaware']);
      const t0 = w.sim.time;
      let heard = 0, quiet = 0; // (it is home, and he runs by it on that very step, stands a moment, runs on)
      for (let k = 0; k < 4; k++) {
        put(w, dir * (1.2 * k - 5), -4);
        go(w, 'run', yaw, 0.35, () => void (hearsHim(w, w.phantoms[0]) && heard++));
        go(w, 'stand', 0, 0.3 + 0.2 * rng.next(), () => void (!hearsHim(w, w.phantoms[0]) && quiet++));
      }
      const during = cues(w);
      expect(w.sim.time - t0).toBeLessThan(PHANTOM_AI.noticeRearmMax);
      put(w, 0, 50);
      go(w, 'stand', 0, PHANTOM_AI.noticeRearm + 0.2);
      put(w, -dir * 6, -4);
      go(w, 'run', yaw, 2, () => cues(w) > during);
      return { heard, quiet, during, after: cues(w) };
    });
    console.log(`[notice] k. cues while he runs on beside it with gaps ${[...new Set(rows.map((x) => x.during))].join('/')} (heard ${Math.min(...rows.map((x) => x.heard))}+ steps, quiet ${Math.min(...rows.map((x) => x.quiet))}+), after ${PHANTOM_AI.noticeRearm} s away ${[...new Set(rows.map((x) => x.after))].join('/')}`);
    for (const x of rows) {
      expect([x.heard > 20, x.quiet > 5]).toEqual([true, true]);
      expect([x.during, x.after]).toEqual([1, 2]);
    }
  }, T);

  // l. A stroke on the spot is as loud as a run, and its step-in is faster than a walk for 0.08 s: the pace in LOUD does not keep it out.
  //    Without noticeLoudFor a fight beside a hidden one would call it in.
  it('l. he strikes the air 3 m behind one that lies in wait: it stays as it was', () => {
    const w = rig([white(501, 0, 0, { at: OVERHEAD })]);
    put(w, 0, -3);
    let noise = 0;
    for (let k = 0; k < 90; k++) {
      heal(w);
      w.step(input('stand', Math.PI, k % 30 === 0 ? ['attack'] : []));
      noise = Math.max(noise, stealthOf(w.player).noiseRadius);
    }
    console.log(`[notice] l. strokes on the spot: noise ${noise} m, cues ${cues(w)}`);
    expect(noise).toBeGreaterThanOrEqual(STEALTH.noiseRun);
    expect(cues(w)).toBe(0);
  }, T);

  // n. The Mechanics Lead's recipe. Without the pause's end (the second pass, both its numbers out of reach) it notices nobody who stays
  //    in its view, and what he does then is a free kill: that pass is what shows the recipe itself works.
  it('n. it has let go of him: he walks straight back in plain view, round behind it, and tries to assassinate it: it has noticed him', () => {
    const recipe = () => SEEDS.map((i) => {
      const { w, a } = letGoInView(i, 25_001);
      return { ...sneakUp(w, a), cues: cues(w) };
    });
    const now = recipe(), ai = PHANTOM_AI as B, { noticeRearmMax, noticeNearer } = PHANTOM_AI;
    let before: ReturnType<typeof recipe> = [];
    try {
      ai.noticeRearmMax = ai.noticeNearer = 1e9;
      before = recipe();
    } finally {
      Object.assign(ai, { noticeRearmMax, noticeNearer });
    }
    const kills = (xs: typeof now) => xs.filter((x) => x.killed).length, again = now.filter((x) => x.cues >= 2).length;
    console.log(`[notice] n. let go, walked back, round behind it: assassinated ${kills(now)} of 20, noticed again ${again} of 20; without the pause's end assassinated ${kills(before)} of 20`);
    expect(kills(now)).toBeLessThanOrEqual(2);
    expect(again).toBeGreaterThanOrEqual(18);
    expect(kills(before)).toBeGreaterThanOrEqual(8); // (measured 10: in the others he is seen on his way round it even so)
  }, T);

  // o. Without noticeRearmMax it never notices him again there; without the pause it does within a second.
  it('o. it has let go and he stands still in plain view, no nearer: noticed again after noticeRearmMax, not before', () => {
    const ts = SEEDS.map((i) => {
      const { w, x, z } = letGoInView(i, 27_001), t0 = w.sim.time;
      let t = null as number | null;
      go(w, 'stand', 0, 8, () => (put(w, x, z), cues(w) > 1 && ((t = w.sim.time - t0), true)));
      return t;
    });
    console.log(`[notice] o. noticed again after ${show(ts)} s`);
    for (const t of ts) {
      expect(t).not.toBeNull();
      expect(t!).toBeGreaterThanOrEqual(PHANTOM_AI.noticeRearmMax - 1e-6);
      expect(t!).toBeLessThanOrEqual(PHANTOM_AI.noticeRearmMax + NINJA.detectTimeFar + 0.1); // (its meter fills from nothing)
    }
  }, T);

  // p. One group at a time: the road's rule sends the awake group home when another springs, so the second may not rise in the first's
  //    fight. Without standing by it is blind meanwhile, and the kill is free; without being held back it calls the first one home.
  it('p. he fights one group 6 m from another: that one stands by, faces him, cannot be assassinated, and rises whole when the fight is over', () => {
    let kills = 0, there = 0, slowest = 0, moved = 0, late = 0, soonest = Infinity, short = Infinity, cuts = 0;
    for (const i of SEEDS) {
      const s = sixOff(i, 29_001), w = rig([white(501, s.out.x, s.out.z, { at: OVERHEAD }, 5), white(601, 0, 0, { at: OVERHEAD }, 6)]), [a, b] = w.phantoms as B[];
      put(w, s.x, s.z);
      a.receiveHit(makeHit(w.player, a, { kind: 'shuriken', damage: 1, knockback: 0 }), w.ctx());
      let steps = 0, still = 0, since = -1, faced = -1;
      const each = () => {
        steps++;
        if (b.awareness() === 'unaware' && !b.found) still++;
        if (b.standsBy && since < 0) since = w.sim.time;
        if (since >= 0 && faced < 0 && offHim(w, b) < 0.2) faced = w.sim.time - since;
        moved = Math.max(moved, distXZ(b.pos, b.post));
      };
      go(w, s.behind ? 'run' : 'stand', s.runYaw, s.behind ? 0.6 : 1, () => (each(), b.standsBy));
      expect([i, b.standsBy]).toEqual([i, true]);
      const got = sneakUp(w, b, each);
      if (got.killed || b.isDead()) kills++;
      if (got.there) there++;
      expect([i, faced >= 0]).toEqual([i, true]);
      slowest = Math.max(slowest, faced);
      // at its very back (its yaw turned by hand, between two steps): it is the state that refuses him, not the way it faces; phased he may
      for (let k = 0; k < 180; k++) {
        put(w, 0, -1.5);
        heal(w);
        w.step(scriptedInput(['sneak']));
        each();
        if (stealthOf(w.player).sneaking) break;
      }
      const yaw = b.yaw;
      b.yaw = yawOf({ x: b.pos.x - w.player.pos.x, y: 0, z: b.pos.z - w.player.pos.z });
      expect([i, stealthOf(w.player).sneaking, assassinationGeometry(w.player, b), b.canBeAssassinatedBy(w.player)]).toEqual([i, true, 'behind', false]);
      b.standsBy = false;
      expect([i, b.canBeAssassinatedBy(w.player)]).toEqual([i, true]);
      b.standsBy = true;
      w.player.stealth = () => ({ sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 });
      expect([i, b.canBeAssassinatedBy(w.player)]).toEqual([i, true]);
      delete w.player.stealth; // (the player's own again)
      b.yaw = yaw;
      // (row m) he fights on in full view of it: one cue in all, the first group's, and nothing at all of the second
      const x = s.behind ? -s.x : s.x, z = Math.abs(s.z);
      while (steps < 300) go(w, 'stand', Math.PI, 0.1, () => (put(w, x, z), each()));
      const its = w.log.filter((e: B) => [e.p.enemyId, e.p.actorId, e.p.ownerId].includes(b.id)).map((e: B) => e.type);
      expect([i, cues(w, 5), cues(w, 6), steps - still, its]).toEqual([i, 1, 0, 0, []]);
      // the first one dies (as a kill delivers it: inside its portal it could not be hit)
      a.die(w.ctx(), false);
      const t0 = w.sim.time;
      go(w, 'stand', Math.PI, 3, () => cues(w, 6) > 0);
      expect([i, cues(w, 6), b.awareness()]).toEqual([i, 1, 'alert']);
      late = Math.max(late, w.sim.time - t0);
      go(w, 'stand', Math.PI, 5);
      expect([i, cues(w, 6)]).toEqual([i, 1]);
      const x6 = warnings(w, b.id, w.events('ambush', (e: B) => e.groupId === 6)[0].time);
      soonest = Math.min(soonest, x6.soonest);
      short = Math.min(short, x6.short);
      if (x6.cuts) cuts++;
    }
    console.log(`[notice] p. standing by: assassinated ${kills} of 20 (at its back ${there} times), faced him within ${slowest.toFixed(2)} s, moved ${moved.toFixed(2)} m; the first dead, it rose within ${late.toFixed(2)} s, first strike ${soonest.toFixed(2)} s after its cue at the soonest, shortest warning ${short.toFixed(3)} s off, struck in ${cuts}`);
    expect(kills).toBe(0);
    expect(there).toBeGreaterThanOrEqual(15);
    expect(slowest).toBeLessThanOrEqual(0.6);
    expect(moved).toBeLessThan(1); // (a body that brushes it may push it a little)
    expect(late).toBeLessThanOrEqual(0.1);
    expect(cuts).toBeGreaterThanOrEqual(15);
    expect(soonest).toBeGreaterThanOrEqual(PHANTOM_AI.ambushNoStrike - 1e-6);
    expect(short).toBeGreaterThanOrEqual(-1.5 * STEP);
  }, T);

  // q. Only other WAITING groups of whites that have risen hold it back, no patrol and no red. If a red did too, it would stand by: no kill either, but no cue, which is what is asked first here.
  it('q. a red fights him 6 m from it: it notices him and rises as ever, and is not assassinated', () => {
    let kills = 0, slowest = 0, soonest = Infinity, short = Infinity, cuts = 0;
    for (const i of SEEDS) {
      const s = sixOff(i, 31_001), w = rig([white(601, 0, 0, { at: OVERHEAD }, 6), spawn(131, s.out, 0, 'blade', { groupId: 13 })]), b = w.phantoms[0], red = w.enemies.find((e: B) => e.id === 131);
      put(w, s.x, s.z);
      alertOn(w, red);
      expect([i, red.awareness()]).toEqual([i, 'alert']);
      const t0 = w.sim.time;
      go(w, s.behind ? 'run' : 'stand', s.runYaw, s.behind ? 0.6 : 1, () => cues(w, 6) > 0);
      expect([i, cues(w, 6), b.awareness(), red.hp() > 0]).toEqual([i, 1, 'alert', true]);
      slowest = Math.max(slowest, w.sim.time - t0);
      if (sneakUp(w, b).killed || b.isDead()) kills++;
      go(w, 'stand', 0, 5);
      const x = warnings(w, b.id, w.events('ambush', (e: B) => e.groupId === 6)[0].time);
      soonest = Math.min(soonest, x.soonest);
      short = Math.min(short, x.short);
      if (x.cuts) cuts++;
    }
    console.log(`[notice] q. beside a red's fight: rose within ${slowest.toFixed(2)} s, assassinated ${kills} of 20; first strike ${soonest.toFixed(2)} s after its cue at the soonest, shortest warning ${short.toFixed(3)} s off, struck in ${cuts}`);
    expect(kills).toBe(0);
    expect(cuts).toBeGreaterThanOrEqual(15);
    expect(soonest).toBeGreaterThanOrEqual(PHANTOM_AI.ambushNoStrike - 1e-6);
    expect(short).toBeGreaterThanOrEqual(-1.5 * STEP);
  }, T);

  // r. Without standing by the second is blind until the slot is free: it neither turns nor refuses the assassination.
  it('r. two pursuing groups: the second stands by while the first pursues, and takes the pursuit when that one is dead', () => {
    const ROAD = { id: 'road', points: [at(0, 0, -58), at(0, 0, 58)], width: 4, surface: 'earth' as const, main: true };
    const chaser = (id: number, x: number, z: number, g: number) => white(id, x, z, { at: at(0, 0, 50), radius: 5, pursue: true, pursuePath: 'road' }, g);
    let kills = 0, widest = 0, late = 0;
    for (const i of SEEDS) {
      const rng = new Rng(33_001 + i * 47), dir = i % 2 ? 1 : -1, x = dir * (rng.next() - 0.5), z = 6 + rng.next();
      const sp = [chaser(301, -6 * dir, -3, 3), chaser(201, 2 * dir, 0, 2)], w = rig(sp, authored(sp, { paths: [ROAD] })), [b, a] = w.phantoms as B[];
      const state = () => [cues(w, 2), cues(w, 3), a.pursuingNow, b.pursuingNow];
      put(w, x, z);
      go(w, 'stand', 0, 3, () => (put(w, x, z), b.standsBy)); // (the nearer one's meter is full first)
      expect([i, b.standsBy, ...state()]).toEqual([i, true, 1, 0, true, false]);
      go(w, 'stand', 0, 0.6, () => void put(w, x, z));
      go(w, 'stand', 0, 2, () => {
        put(w, x, z);
        widest = Math.max(widest, offHim(w, b));
      });
      if (sneakUp(w, b).killed || b.isDead()) kills++;
      expect([i, b.standsBy, b.awareness(), ...state()]).toEqual([i, true, 'unaware', 1, 0, true, false]);
      const t0 = w.sim.time;
      a.die(w.ctx(), false);
      go(w, 'stand', 0, 2, () => b.pursuingNow);
      late = Math.max(late, w.sim.time - t0);
      expect([i, cues(w, 3), b.pursuingNow, b.standsBy, b.awareness()]).toEqual([i, 1, true, false, 'alert']);
    }
    console.log(`[notice] r. the second pursuing group: turned at most ${widest.toFixed(2)} rad off him, assassinated ${kills} of 20, took the pursuit within ${late.toFixed(2)} s`);
    expect(kills).toBe(0);
    expect(widest).toBeLessThan(0.2);
    expect(late).toBeLessThanOrEqual(0.1);
  }, T);

  // s. Without the standing down it stays turned to where he went, and nobody can ever assassinate it again.
  it('s. standing by, and he leaves for good: after noticeRearm it turns back and waits as before; a sneaker from behind assassinates it', () => {
    let kills = 0, soonest = Infinity, latest = 0, off = 0, turned = Infinity;
    for (const i of SEEDS) {
      const s = sixOff(2 * i, 35_001), rng = new Rng(37_001 + i * 29), w = rig([white(501, s.out.x, s.out.z, { at: OVERHEAD }, 5), white(601, 0, 0, { at: OVERHEAD }, 6)]), [a, b] = w.phantoms as B[];
      put(w, s.x, s.z);
      a.receiveHit(makeHit(w.player, a, { kind: 'shuriken', damage: 1, knockback: 0 }), w.ctx());
      go(w, 'stand', 0, 1, () => (put(w, s.x, s.z), b.standsBy));
      go(w, 'stand', 0, 0.6, () => void put(w, s.x, s.z));
      expect([i, b.standsBy]).toEqual([i, true]);
      turned = Math.min(turned, Math.abs(wrapAngle(b.yaw)));
      put(w, 50, 50);
      const t0 = w.sim.time;
      go(w, 'stand', 0, 5, () => !b.standsBy);
      expect([i, b.standsBy]).toEqual([i, false]);
      soonest = Math.min(soonest, w.sim.time - t0);
      latest = Math.max(latest, w.sim.time - t0);
      go(w, 'stand', 0, 1.5);
      off = Math.max(off, Math.abs(wrapAngle(b.yaw - b.postYaw)));
      a.die(w.ctx(), false); // (so that nobody disturbs the sneaker)
      go(w, 'stand', 0, 0.5);
      const d = Math.PI + ((rng.next() * 60 - 30) * Math.PI) / 180;
      put(w, Math.sin(d) * 4.5, Math.cos(d) * 4.5);
      if (sneakUp(w, b).killed && b.isDead()) kills++;
      expect([i, cues(w, 6)]).toEqual([i, 0]);
    }
    console.log(`[notice] s. he left: it had turned ${turned.toFixed(2)} rad or more, stood down after ${soonest.toFixed(2)}–${latest.toFixed(2)} s, then ${off.toFixed(4)} rad off its post's way; assassinated from behind ${kills} of 20`);
    expect(turned).toBeGreaterThan(0.1);
    expect(soonest).toBeGreaterThanOrEqual(PHANTOM_AI.noticeRearm - 1.5 * STEP);
    expect(latest).toBeLessThanOrEqual(PHANTOM_AI.noticeRearm + 1.5 * STEP);
    expect(off).toBeLessThan(0.001);
    expect(kills).toBe(20);
  }, T);

  // t. Without atRestPlace it rises on a player who has only just come out of a boss's fight, or rests (at the Hollow Ronin's exit: he
  //    was 23.7 m from it when F1 rose; F1's nearest post is 33.5 m from it). Only the noticing rests there: its CIRCLE springs it as ever.
  it('t. he runs by it near a shrine or a boss\'s exit: it notices nobody there; a hit or its circle wakes it there, and beyond that ground a run does', () => {
    const cue = (cp: B, act: (w: B) => void, amb: Partial<Amb> = { at: OVERHEAD }) => {
      const sp = [white(501, 0, 0, amb)], w = rig(sp, authored(sp, { checkpoints: cp ? [cp] : [] }));
      put(w, -4, -4);
      act(w);
      return cues(w);
    };
    const run = (w: B) => go(w, 'run', Math.PI / 2, 0.9, () => cues(w) > 0), hit = (w: B) => { const a = w.phantoms[0]; a.receiveHit(makeHit(w.player, a, { kind: 'shuriken', damage: 1, knockback: 0 }), w.ctx()); w.step(input('stand', 0)); };
    const at0 = (d: number, extra: B) => ({ id: 'rest', pos: at(0, 0, -4 - d), yaw: 0, name: 'rest', ...extra });
    const rows = {
      none: cue(null, run),
      shrine: [cue(at0(8, { shrine: true }), run), cue(at0(PHANTOM_AI.noticeShrine + 6, { shrine: true }), run), cue(at0(8, { shrine: true }), hit)],
      exit: [cue(at0(18, { bossExit: 3 }), run), cue(at0(PHANTOM_AI.noticeBossExit + 6, { bossExit: 3 }), run), cue(at0(18, { bossExit: 3 }), hit)],
      plain: cue(at0(8, {}), run),
      // (he runs into its circle, 3 m round (5, 0, -4), on the same ground where the rows above notice nobody)
      circle: [at0(8, { shrine: true }), at0(18, { bossExit: 3 })].map((cp) => cue(cp, (w) => go(w, 'run', Math.PI / 2, 1.2, () => cues(w) > 0), { at: at(5, 0, -4), radius: 3 })),
    };
    console.log(`[notice] t. cues: no such place ${rows.none}, an ordinary checkpoint ${rows.plain}; near / far / near and hit: shrine ${rows.shrine.join(' ')}, a boss's exit ${rows.exit.join(' ')}; its circle entered near a shrine / an exit ${rows.circle.join(' ')}`);
    expect(rows).toEqual({ none: 1, shrine: [0, 1, 1], exit: [0, 1, 1], plain: 1, circle: [1, 1] });
  }, T);

  // u. Row t's other side (the Mechanics Lead): whoever notices nobody there could be walked up to and killed. A group moved this near to
  //    a shrine or a boss's exit turns this red: then it must stand by there instead (row p), not be blind.
  it('u. on the built journey no waiting white has its post within reach of a shrine\'s or a boss\'s exit\'s ground', () => {
    // (a hunter is none of them: it notices nobody by itself, its hunt does. A level may have no waiting white at all, as the valley's while its
    //  hunters are off: so the reckoning is also asked about a post 1 m beyond a shrine's ground, which it must report)
    const l = buildJourney(1), rest = l.checkpoints.filter((c) => c.shrine || c.bossExit !== undefined);
    const beyond = (pos: Vec3) => Math.min(...rest.map((c) => distXZ(c.pos, pos) - (c.shrine ? PHANTOM_AI.noticeShrine : PHANTOM_AI.noticeBossExit)));
    const tooNear = (x: { beyond: number }) => x.beyond < PHANTOM_AI.ambushFound + 0.5;
    const posts = l.spawns.enemies.filter((e) => e.class === 'phantom' && e.ambush && e.ambush.hunt === undefined && !e.ambush.leash && !e.ambush.unseen).map((e) => ({ id: e.id, beyond: beyond(e.pos) }));
    const nearest = [...posts].sort((x, y) => x.beyond - y.beyond)[0], shrine = rest.find((c) => c.shrine)!;
    const wrong = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => at(shrine.pos.x + Math.sin((i * Math.PI) / 4) * (PHANTOM_AI.noticeShrine + 1), shrine.pos.y, shrine.pos.z + Math.cos((i * Math.PI) / 4) * (PHANTOM_AI.noticeShrine + 1)));
    console.log(`[notice] u. ${posts.length} waiting whites, ${rest.length} places to rest or come out${nearest ? `; the nearest post, #${nearest.id}, lies ${nearest.beyond.toFixed(1)} m beyond their ground` : ': NOBODY WAITS ON THIS LEVEL, only the made-up post is measured'}`);
    expect(rest.some((c) => c.shrine) && rest.some((c) => c.bossExit !== undefined)).toBe(true);
    expect(wrong.every((pos) => tooNear({ beyond: beyond(pos) }))).toBe(true);
    expect(posts.filter(tooNear)).toEqual([]);
  }, T);

  // v. A hop out of a run is as loud as the run. Without it he makes no noise but on the one step he lands on: whoever hops past behind it is
  //    never noticed. He runs up for 0.35 s, out of its hearing: the clock must be full when he first leaves the ground.
  it('v. he HOPS past, at a run and at a sprint: noticed within 0.5 s of coming inside that gait\'s noise, by one that waits and by one on patrol; hops out of a sneak, a walk or on the spot: by nobody', () => {
    // (`RUN_UP` 0: he starts hopping from a standstill, 8 m farther off, and touches the ground for one step at a time from then on)
    const wall = solid(box3(-14, -1, -1.2, 14, 4, -0.9));
    for (const [gait, RUN_UP] of [['run', 0.35], ['sprint', 0.35], ['run', 0], ['sprint', 0]] as const) {
      const r = gait === 'run' ? STEALTH.noiseRun : STEALTH.noiseSprint;
      let silent = 0, fewest = Infinity;
      const ts = SEEDS.map((i) => {
        const l = seeded(i, 6, gait === 'run' ? 211 : 251), w = rig([white(501)]), a = w.phantoms[0];
        const back = RUN_UP ? 0 : 8;
        put(w, l.x - Math.sin(l.yaw) * back, l.z - Math.cos(l.yaw) * back);
        let n = 0, t = null as number | null;
        const jumps = hop(w, gait, l.yaw, 5, RUN_UP, () => {
          const done = cues(w) > 0, inside = insideOf(w, a, r);
          if (inside && stealthOf(w.player).noiseRadius === 0) silent++;
          n = inside || done ? n + 1 : 0;
          if (done) t = n * STEP;
          return done;
        });
        fewest = Math.min(fewest, jumps);
        return t;
      });
      const patrol = SEEDS.map((i) => {
        const s = [spawn(601, at(0, 0, 0), 0, 'phantom', { groupId: G })], w = rig(s, authored(s, { solids: [wall] })), a = w.phantoms[0], rng = new Rng(39_001 + i * 19), dir = i % 2 ? 1 : -1;
        put(w, -dir * 16, -(2 + 4 * rng.next()));
        hop(w, gait, (dir * Math.PI) / 2, 4, RUN_UP, () => a.awareness() === 'alert');
        return w.events('awareness', (e: B) => e.level === 'alert')[0]?.p.reason as string | undefined;
      });
      console.log(`[notice] v. hopping at a ${gait}, run-up ${RUN_UP} s: waiting, ${within(ts, 0.5)} of 20 within 0.5 s · ${show(ts)} (${silent} silent steps inside ${r} m, ${fewest}+ jumps); on patrol behind a wall alert ${patrol.filter(Boolean).length} of 20, by noise ${patrol.filter((x) => x === 'noise').length}`);
      expect(fewest).toBeGreaterThanOrEqual(1);
      expect(silent).toBeGreaterThan(0); // (some were noticed in the very air)
      expect(within(ts, 0.5)).toBe(20);
      expect(patrol.filter((x) => x === 'noise').length).toBeGreaterThanOrEqual(19);
    }
    const quiet = (gait: Gait) => SEEDS.filter((i) => {
      const rng = new Rng(40_001 + i * 23), dir = i % 2 ? 1 : -1, w = rig([white(501)]);
      put(w, gait === 'stand' ? dir * 3 * rng.next() : -dir * (gait === 'walk' ? 8 : 4), -(1.5 + 4.5 * rng.next())); // (behind it all the way)
      const jumps = hop(w, gait, (dir * Math.PI) / 2, 5, 0.5, undefined, gait === 'sneak');
      expect([gait, i, gait === 'sneak' ? jumps === 1 : jumps > 3]).toEqual([gait, i, true]);
      return cues(w) > 0;
    }).length;
    const none = [quiet('sneak'), quiet('stand'), quiet('walk')];
    console.log(`[notice] v. behind it: a sneaker who jumps once noticed ${none[0]} of 20, hopping on the spot ${none[1]}, a walk with jumps ${none[2]}`);
    expect(none).toEqual([0, 0, 0]);
  }, T);

  // w. A group his hit woke may stay up for good. Without the 30 m it holds every later group back: the second one only stands by.
  it('w. he has hit one group and left it 45 m behind: the next rises as if that one had never been touched; only 10 m apart it stands by', () => {
    let apart = 0, nearest = Infinity;
    const rose = (i: number, touched: boolean) => {
      const rng = new Rng(41_001 + i * 59), l = linePast(((i + rng.next()) * 2 * Math.PI) / SEEDS.length, 15, (i % 2 ? 1 : -1) * (0.5 + 3.5 * rng.next()));
      const w = rig([white(501, -30, 0, { at: OVERHEAD }, 5), white(601, 30, 0, { at: i % 2 ? OVERHEAD : FAR }, 6)]), a = w.phantoms[0];
      put(w, -30, -12); // Throw from within the first post’s leash, not the 101 m setup point.
      if (touched) a.receiveHit(makeHit(w.player, a, { kind: 'shuriken', damage: 1, knockback: 0 }), w.ctx());
      w.step(input('stand', 0));
      expect([i, cues(w, 5), a.awareness()]).toEqual([i, touched ? 1 : 0, touched ? 'alert' : 'unaware']);
      put(w, 30 + l.x, l.z);
      const t0 = w.sim.time;
      let t = null as number | null;
      go(w, 'run', l.yaw, 4, () => {
        nearest = Math.min(nearest, distXZ(w.player.pos, a.post));
        return cues(w, 6) > 0 && ((t = w.sim.time - t0), true);
      });
      if (touched && t !== null) {
        const cue = w.sim.time;
        go(w, 'stand', 0, 4);
        // (never two groups' strikes at once: the first has gone home)
        expect([i, cues(w, 5), cues(w, 6), a.awareness(), warnings(w, 501, cue).soonest]).toEqual([i, 1, 1, 'unaware', Infinity]);
      }
      return t;
    };
    const hit = SEEDS.map((i) => rose(i, true)), free = SEEDS.map((i) => rose(i, false));
    hit.forEach((t, i) => (apart = Math.max(apart, t === null || free[i] === null ? Infinity : Math.abs(t - free[i]!))));
    let stood = 0;
    for (const i of SEEDS) {
      const rng = new Rng(42_001 + i * 37), w = rig([white(501, 0, 10, { at: OVERHEAD }, 5), white(601, 0, 0, { at: OVERHEAD }, 6)]), [a, b] = w.phantoms as B[], x = 3 * rng.next() - 1.5, z = 4 + 2 * rng.next();
      put(w, x, z);
      a.receiveHit(makeHit(w.player, a, { kind: 'shuriken', damage: 1, knockback: 0 }), w.ctx());
      go(w, 'stand', 0, 1, () => (put(w, x, z), b.standsBy));
      if (b.standsBy) stood++;
      go(w, 'stand', 0, 5, () => void put(w, x, z));
      const its = warnings(w, 601, 0);
      expect([i, a.awareness() !== 'unaware', b.standsBy, cues(w, 5), cues(w, 6), its.cuts, its.soonest]).toEqual([i, true, true, 1, 0, 0, Infinity]);
    }
    console.log(`[notice] w. the first one hit, he never nearer than ${nearest.toFixed(1)} m to it: the second rose ${hit.filter((t) => t !== null).length} of 20 · ${show(hit)}; at most ${apart.toFixed(3)} s from the run with the first untouched; 10 m apart it stood by ${stood} of 20`);
    expect(nearest).toBeGreaterThan(PHANTOM_AI.leash);
    expect(hit.filter((t) => t !== null).length).toBe(20);
    expect(apart).toBeLessThanOrEqual(2 * STEP + 1e-6);
    expect(stood).toBe(20);
  }, T);

  // x. Without the condition it rises on one it cannot perceive, the step the first group is dead; and it turns after a hidden one.
  it('x. standing by, and he is phased (or hidden) when the first group dies: no cue until he can be perceived again; it does not turn after him', () => {
    const said: string[] = [];
    for (const how of ['phased', 'hidden'] as const) {
      let blind = 0, turned = 0, late = 0;
      for (const i of SEEDS) {
        const s = sixOff(2 * i, 43_001), w = rig([white(501, s.out.x, s.out.z, { at: OVERHEAD }, 5), white(601, 0, 0, { at: OVERHEAD }, 6)]), [a, b] = w.phantoms as B[];
        put(w, s.x, s.z);
        a.receiveHit(makeHit(w.player, a, { kind: 'shuriken', damage: 1, knockback: 0 }), w.ctx());
        go(w, 'stand', 0, 1, () => (put(w, s.x, s.z), b.standsBy));
        go(w, 'stand', 0, 0.6, () => void put(w, s.x, s.z));
        expect([i, b.standsBy, cues(w, 6)]).toEqual([i, true, 0]);
        w.player.stealth = () => (how === 'phased' ? { sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 } : { sneaking: false, hidden: true, noiseRadius: 0 });
        const yaw = b.wantYaw, unseen = () => {
          put(w, -s.x, s.z); // (on its other side now)
          turned = Math.max(turned, Math.abs(wrapAngle(b.wantYaw - yaw)));
        };
        go(w, 'stand', 0, 0.5, unseen);
        a.die(w.ctx(), false);
        go(w, 'stand', 0, 1, unseen);
        blind += cues(w, 6);
        delete w.player.stealth; // (the player's own again, inside noticeRearm)
        const t0 = w.sim.time;
        go(w, 'stand', 0, 1, () => (put(w, -s.x, s.z), cues(w, 6) > 0));
        expect([how, i, cues(w, 6)]).toEqual([how, i, 1]);
        late = Math.max(late, w.sim.time - t0);
      }
      said.push(`${how}: ${blind} cues meanwhile, turned ${turned.toFixed(2)} rad after him, rose within ${late.toFixed(2)} s of seeing him again`);
      expect([how, blind]).toEqual([how, 0]);
      expect(turned).toBeLessThan(1e-6);
      expect(late).toBeLessThanOrEqual(0.1);
    }
    console.log(`[notice] x. ${said.join(' · ')}`);
  }, T);

  // y. DOCUMENTS a rule that was there before (it passes on the code before the hops too): on patrol a runner in view fills the meter at
  //    twice the rate. Without noticeLoudMul the two times are the same.
  it('y. on patrol, the eyes: a runner in view beyond 7 m is noticed about twice as fast as one on the same line with a walk\'s noise', () => {
    const time = (i: number, hushed: boolean) => {
      const rng = new Rng(45_001 + i * 31), dir = i % 2 ? 1 : -1, z = 9 + 2 * rng.next(), w = rig([spawn(601, at(0, 0, 0), 0, 'phantom', { groupId: G })]), a = w.phantoms[0];
      if (hushed) {
        const own = w.player.stealth.bind(w.player);
        w.player.stealth = () => ({ ...own(), noiseRadius: Math.min(own().noiseRadius, STEALTH.noiseWalk) });
      }
      put(w, -dir * (z * 1.2 + 3), z); // (from outside its view: at his full pace when he enters it)
      const t = reaction(w, 'run', (dir * Math.PI) / 2, 4, () => seesHim(w, a), () => a.awareness() === 'alert');
      expect([i, t !== null, w.events('awareness', (e: B) => e.level === 'alert')[0]?.p.reason]).toEqual([i, true, 'sight']);
      return t!;
    };
    const loud = SEEDS.map((i) => time(i, false)), hushed = SEEDS.map((i) => time(i, true));
    const mean = (ts: number[]) => ts.reduce((s, t) => s + t, 0) / ts.length;
    console.log(`[notice] y. in a patrolling one's view: a runner noticed after ${mean(loud).toFixed(2)} s, with a walk's noise after ${mean(hushed).toFixed(2)} s (× ${(mean(hushed) / mean(loud)).toFixed(2)})`);
    expect(mean(hushed) / mean(loud)).toBeGreaterThanOrEqual(1.5); // (under 2: he comes nearer, and a nearer one fills it faster anyway)
    expect(mean(hushed) / mean(loud)).toBeLessThanOrEqual(2.4);
  }, T);

  // z. Shows the pause after a respawn. (The code before the hops had it already.) Without the pause it notices him within a second;
  //    without noticeRearmMax never, while he stands there. After that its meter fills from nothing, as in row o.
  it('z. he dies and comes back in plain view of it, far from any shrine: noticed not before 2 s, and then soon after 4 s at the latest', () => {
    const ts = SEEDS.map((i) => {
      const rng = new Rng(47_001 + i * 43), b = ((i % 2 ? 1 : -1) * (3 + 22 * rng.next()) * Math.PI) / 180, r = 10 + 3 * rng.next(), w = rig([white(501)]), a = w.phantoms[0];
      deliverHit(w.ctx(), w.player, { ...makeHit(a, w.player, { damage: 999, kind: 'hazard', knockback: 0 }), heavy: true });
      expect([i, w.player.alive()]).toEqual([i, false]);
      w.run(1);
      resumePlayer(w.player, at(Math.sin(b) * r, 0, Math.cos(b) * r), w.ctx());
      const t0 = w.sim.time;
      let t = null as number | null;
      go(w, 'stand', 0, 8, () => {
        if (w.sim.time - t0 > 0.5 && cues(w) === 0) expect([i, seesHim(w, a)]).toEqual([i, true]);
        return cues(w) > 0 && ((t = w.sim.time - t0), true);
      });
      return t;
    });
    console.log(`[notice] z. back from a death in its plain view: noticed after ${show(ts)} s`);
    for (const t of ts) {
      expect(t).not.toBeNull();
      expect(t!).toBeGreaterThanOrEqual(PHANTOM_AI.noticeRearm);
      expect(t!).toBeLessThanOrEqual(PHANTOM_AI.noticeRearmMax + NINJA.detectTimeFar + 0.1);
    }
  }, T);

  // aa. Without standing by from the let-go it has its back to him, notices nobody, and a sneaker (whom it never sees nor hears) kills it.
  //     Its circle's middle is 18.5 m in front of it, not 15: at the post itself he must still be beyond the 18 m leash, or it does not let go.
  //     The walker sneaks from 2.6 m on: nobody is assassinated from behind but by a sneaker.
  it('aa. it lets go while he stands 0 to 6 m behind its post: walking or sneaking straight in he never assassinates it; it rises, its warning whole', () => {
    const said: string[] = [], all: number[][] = [];
    let soonest = Infinity, short = Infinity, cuts = 0, rose = 0;
    for (const gait of ['walk', 'sneak'] as const) {
      const kills = [0, 1, 2, 3, 4, 5, 6].map((d) => SEEDS.filter((i) => {
        const rng = new Rng(49_001 + i * 41 + d * 7), b = Math.PI + ((rng.next() * 60 - 30) * Math.PI) / 180, x = Math.sin(b) * d, z = Math.cos(b) * d;
        const w = rig([white(501, 0, 0, { at: at(0, 0, 18.5), radius: 4 })]), a = w.phantoms[0];
        put(w, 0, 18.5);
        go(w, 'stand', 0, 1, () => cues(w) > 0);
        expect([i, d, cues(w)]).toEqual([i, d, 1]);
        go(w, 'stand', 0, 4, () => (put(w, x, z), a.squad.ambushAt === null)); // (its strikes may push him: back to the spot after every step)
        expect([i, d, a.squad.ambushAt, a.awareness(), distXZ(a.pos, a.post) < 1]).toEqual([i, d, null, 'unaware', true]); // (home; at 0 m their bodies push each other apart)
        for (let k = 0; k < 8 * 60 && cues(w) < 2 && !a.isDead(); k++) {
          heal(w);
          const p = w.player.pos, off = distXZ(p, a.post), yaw = off > 0.05 ? yawOf({ x: a.post.x - p.x, y: 0, z: a.post.z - p.z }) : 0;
          if (findAssassinationTarget(w.ctx(), w.player)?.target === a) {
            w.step(input('sneak', yaw, ['attack']));
            go(w, 'stand', yaw, 1);
            break;
          }
          w.step(off <= 0.9 ? scriptedInput(['sneak'], [], [], yaw) : input(off <= 2.6 ? 'sneak' : gait, yaw));
        }
        if (cues(w) === 2) {
          rose++;
          const t0 = w.events('ambush')[1].time;
          go(w, 'stand', 0, 5);
          const x5 = warnings(w, a.id, t0);
          soonest = Math.min(soonest, x5.soonest);
          short = Math.min(short, x5.short);
          if (x5.cuts) cuts++;
        }
        return a.isDead();
      }).length);
      all.push(kills);
      said.push(`${gait} ${kills.join(' ')}`);
    }
    console.log(`[notice] aa. kills of 20 from 0 1 2 3 4 5 6 m behind it: ${said.join(' · ')}; it rose ${rose} of 280, first strike ${soonest.toFixed(2)} s after its cue at the soonest, shortest warning ${short.toFixed(3)} s off, struck in ${cuts}`);
    expect(all).toEqual([[0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0]]);
    expect(rose).toBe(280);
    expect(cuts).toBeGreaterThanOrEqual(210);
    expect(soonest).toBeGreaterThanOrEqual(PHANTOM_AI.ambushNoStrike - 1e-6);
    expect(short).toBeGreaterThanOrEqual(-1.5 * STEP);
  }, T);

  // bb. The other side of row aa (the Mechanics Lead): standing by must not be a white that can be cut for the length of the pause.
  it('bb. he strikes it while it stands by after a let-go: it wakes on that very step, once, and answers with its whole warning', () => {
    let woke = 0, answered = 0, soonest = Infinity, latest = 0, short = Infinity;
    for (const i of SEEDS) {
      const rng = new Rng(51_001 + i * 53), b = Math.PI + (rng.next() - 0.5) * 2, d = 1.2 + rng.next(), x = Math.sin(b) * d, z = Math.cos(b) * d;
      const w = rig([white(501, 0, 0, { at: at(0, 0, 21), radius: 4 })]), a = w.phantoms[0];
      put(w, 0, 21);
      go(w, 'stand', 0, 1, () => cues(w) > 0);
      go(w, 'stand', 0, 4, () => (put(w, x, z), a.squad.ambushAt === null));
      go(w, 'stand', 0, 0.05 + (3.3 * i) / SEEDS.length, () => void put(w, x, z)); // (from its first steps to the pause's end)
      expect([i, a.standsBy, a.awareness(), cues(w)]).toEqual([i, true, 'unaware', 1]);
      const r = a.receiveHit(makeHit(w.player, a, { kind: 'swipe', damage: 1, knockback: 0 }), w.ctx()), t0 = w.sim.time;
      if (r.applied && a.awareness() === 'alert' && !a.standsBy && cues(w) === 2) woke++;
      go(w, 'stand', 0, 8);
      const x5 = warnings(w, a.id, t0);
      if (x5.cuts) answered++;
      soonest = Math.min(soonest, x5.soonest);
      latest = Math.max(latest, x5.soonest);
      short = Math.min(short, x5.short);
      expect([i, cues(w)]).toEqual([i, 2]);
    }
    console.log(`[notice] bb. struck while it stands by after a let-go: awake on that step ${woke} of 20, answered ${answered}; its first warning ${soonest.toFixed(2)} to ${latest.toFixed(2)} s after the blow, shortest warning ${short.toFixed(3)} s off`);
    expect([woke, answered]).toEqual([20, 20]);
    expect(short).toBeGreaterThanOrEqual(-1.5 * STEP);
  }, T);

  // cc. (the reviewer) Near is not "fights him": without noticeIdle a group up on a wall's top, woken by his hit, that cannot reach him keeps
  //     the one below standing by for as long as he stays.
  it('cc. the group he hit stands on a 20 m top and cannot reach him: the one on the ground stands by at first, and rises once that one has done nothing for noticeIdle', () => {
    let early = Infinity, late = 0, down = 0;
    for (const i of SEEDS) {
      const rng = new Rng(53_001 + i * 61), dir = i % 2 ? 1 : -1, x = dir * 2 * rng.next(), z = 7 + 3 * rng.next();
      const top = solid(box3(dir * 9, 0, -1.5, dir * 9 + 3, 20, 1.5)), up: EnemySpawn = { ...white(501, dir * 9 + 1.5, 0, { at: at(0, 60, 0) }, 5), pos: at(dir * 9 + 1.5, 20, 0) };
      const sp = [up, white(601, 0, 0, { at: OVERHEAD }, 6)], w = rig(sp, authored(sp, { solids: [top] })), [a, b] = w.phantoms as B[];
      put(w, x, z);
      a.receiveHit(makeHit(w.player, a, { kind: 'shuriken', damage: 1, knockback: 0 }), w.ctx());
      const t0 = w.sim.time;
      go(w, 'stand', 0, 20, () => (put(w, x, z), cues(w, 6) > 0));
      const told = w.events('enemyTelegraph', (e: B) => e.enemyId === a.id).map((e: B) => e.time as number), last = Math.max(t0, ...told);
      if (cues(w, 6) === 0) {
        // (it found a mark down there after all and fights him: then the second goes on standing by)
        down++;
        expect([i, told.length > 0, w.sim.time - last < PHANTOM_AI.noticeIdle, b.standsBy, a.awareness()]).toEqual([i, true, true, true, 'alert']);
        continue;
      }
      expect([i, cues(w, 5), cues(w, 6), b.awareness()]).toEqual([i, 1, 1, 'alert']);
      early = Math.min(early, w.sim.time - last);
      late = Math.max(late, w.sim.time - last);
    }
    console.log(`[notice] cc. the first group on a top (it got down and fought him in ${down} of 20: the second stood by); in the others the second rose ${early.toFixed(2)} to ${late.toFixed(2)} s after that one had last done anything`);
    expect(down).toBeLessThanOrEqual(5);
    expect(early).toBeGreaterThanOrEqual(PHANTOM_AI.noticeIdle - 2 * STEP);
    expect(late).toBeLessThanOrEqual(PHANTOM_AI.noticeIdle + 0.1);
  }, T);

  // dd. (the reviewer) Row x for a wall: without the clear line it turns after him behind the stone, and rises there the step the first is dead.
  it('dd. standing by, and he is quiet behind a wall when the first group dies: it does not turn after him and does not rise until it sees him', () => {
    let blind = 0, turned = 0, late = 0;
    for (const i of SEEDS) {
      const rng = new Rng(55_001 + i * 67), dir = i % 2 ? 1 : -1, wall = solid(box3(Math.min(-6 * dir, -dir), -1, 3, Math.max(-6 * dir, -dir), 5, 3.4)), open = [dir * (3.5 + rng.next()), 5];
      const sp = [white(501, dir * 11, 8, { at: OVERHEAD }, 5), white(601, 0, 0, { at: OVERHEAD }, 6)], w = rig(sp, authored(sp, { solids: [wall] })), [a, b] = w.phantoms as B[];
      put(w, open[0], open[1]);
      a.receiveHit(makeHit(w.player, a, { kind: 'shuriken', damage: 1, knockback: 0 }), w.ctx());
      go(w, 'stand', 0, 1.2, () => (put(w, open[0], open[1]), b.standsBy));
      go(w, 'stand', 0, 0.6, () => void put(w, open[0], open[1]));
      expect([i, b.standsBy, cues(w, 6)]).toEqual([i, true, 0]);
      const yaw = b.wantYaw, x = -dir * (3 + rng.next()), behind = () => {
        put(w, x, 5.5);
        turned = Math.max(turned, Math.abs(wrapAngle(b.wantYaw - yaw)));
      };
      go(w, 'stand', 0, 0.4, behind);
      a.die(w.ctx(), false);
      go(w, 'stand', 0, 1, behind);
      blind += cues(w, 6);
      const t0 = w.sim.time;
      go(w, 'stand', 0, 1, () => (put(w, open[0], open[1]), cues(w, 6) > 0));
      expect([i, cues(w, 6)]).toEqual([i, 1]);
      late = Math.max(late, w.sim.time - t0);
    }
    console.log(`[notice] dd. behind a wall: ${blind} cues meanwhile, turned ${turned.toFixed(2)} rad after him, rose within ${late.toFixed(2)} s of seeing him again`);
    expect(blind).toBe(0);
    expect(turned).toBeLessThan(1e-6);
    expect(late).toBeLessThanOrEqual(0.1);
  }, T);

  // ee. INTENDED (the captain): Phase is a boss's power, and getting past somebody is what it is for. A jump from a stand, two Phase steps
  //     and the double jump in the air carry no run's noise. Do not "cure" this; the ordinary hop, slide and sprint are loud (rows b, v).
  it('ee. as intended: a standing jump with two Phase steps and a double jump in the air gets past 3 m behind it unheard', () => {
    let fewest = Infinity, across = Infinity;
    const heard = SEEDS.filter((i) => {
      const rng = new Rng(57_001 + i * 71), dir = i % 2 ? 1 : -1, w = rig([white(501)]), yaw = (dir * Math.PI) / 2;
      w.player.grantAbility('phase');
      put(w, -dir * (4 + rng.next()), -3);
      go(w, 'stand', yaw, 0.3);
      const x0 = w.player.pos.x;
      let steps = 0, was = JSON.stringify(w.player.body.phasedTo); // (where his last Phase step ended)
      for (let k = 0; k < 150 && !(k > 5 && w.player.view().grounded); k++) {
        const press: Action[] = k === 0 || k === 44 ? ['jump'] : k >= 8 && steps < 2 && k % 4 === 0 ? ['ability3' as Action] : [];
        w.step(scriptedInput(['forward', 'jump'], press, [], yaw));
        const now = JSON.stringify(w.player.body.phasedTo);
        if (now !== was) steps++;
        was = now;
      }
      fewest = Math.min(fewest, steps);
      across = Math.min(across, Math.abs(w.player.pos.x - x0));
      go(w, 'stand', yaw, 1);
      return cues(w) > 0;
    }).length;
    console.log(`[notice] ee. past it by Phase in the air: ${fewest}+ Phase steps, ${across.toFixed(1)}+ m across, noticed ${heard} of 20`);
    expect(fewest).toBeGreaterThanOrEqual(2);
    expect(across).toBeGreaterThan(8);
    expect(heard).toBe(0);
  }, T);

  // ff. (the Mechanics Lead) The price of noticeIdle: a group that is up and could not get at him for longer holds nobody back. (One he only
  //     hides from strikes at where it lost him, and is not idle: so he is out of its reach here.) When the next one rises, the first must
  //     be out of it, though he runs about in the view of both: one group's three, one warning at a time. Half the groups pursue.
  it('ff. two groups 18 m apart (as F1 and F3 are), the first up and without him for more than noticeIdle; the second sees him, then both: only ever one group is up, and no two warnings at once', () => {
    const ROAD = { id: 'road', points: [at(0, 0, -58), at(0, 0, 58)], width: 4, surface: 'earth' as const, main: true };
    let most = 0, both = 0, rose = 0, home = 0, told = 0, close = Infinity;
    for (const i of SEEDS) {
      const rng = new Rng(59_001 + i * 73), amb: Partial<Amb> = i % 2 ? { at: at(0, 0, 50), radius: 5, pursue: true, pursuePath: 'road' } : { at: OVERHEAD };
      const three = (id: number, x: number, g: number) => [-2.5, 0, 2.5].map((dz, k) => white(id + k, x + (k === 1 ? 1 : 0), dz, amb, g));
      const sp = [...three(501, -12, 5), ...three(601, 6, 6)], w = rig(sp, authored(sp, { paths: [ROAD] })), all = w.phantoms as B[];
      // (away beyond the 30 m it keeps to its posts; then before the second one, within its 16 m and beyond the 24 m an alert one sees from its post)
      const x = 5 * rng.next() - 2.5, z = 8 + 3 * rng.next(), x0 = 13 + rng.next(), z0 = 11 + rng.next(), away = -46 - 4 * rng.next();
      put(w, away, z0);
      all[0].receiveHit(makeHit(w.player, all[0], { kind: 'shuriken', damage: 1, knockback: 0 }), w.ctx());
      go(w, 'stand', 0, PHANTOM_AI.noticeIdle + 1 + rng.next(), () => void put(w, away, z0));
      expect([i, all[0].squad.ambushAt !== null, cues(w, 5), cues(w, 6)]).toEqual([i, true, 1, 0]); // (up all the while)
      const t0 = w.sim.time, up = (g: number) => all.filter((a) => a.groupId === g && a.awareness() !== 'unaware').length;
      const count = () => {
        const a = up(5), b = up(6);
        most = Math.max(most, a + b);
        if (a && b) both++;
      };
      go(w, 'stand', 0, 2.5, () => (put(w, x0, z0), count()));
      if (cues(w, 6) === 1) rose++;
      if (up(5) === 0) home++;
      go(w, 'run', 0, 12, () => {
        // (round about between them)
        if (Math.hypot(w.player.pos.x, w.player.pos.z - 8) > 5) put(w, x, z);
        count();
      });
      const tells = w.events('enemyTelegraph').filter((e: B) => e.time >= t0).map((e: B) => e.time as number);
      told += tells.length;
      for (let k = 1; k < tells.length; k++) close = Math.min(close, tells[k] - tells[k - 1]);
    }
    console.log(`[notice] ff. two groups 18 m apart, the first up and out of reach of him for over 12 s: the second rose in ${rose} of 20, the first had gone home in ${home}; at most ${most} up at once, both groups ${both} steps; ${told} warnings, the closest two ${close.toFixed(2)} s apart`);
    expect([rose, home]).toEqual([20, 20]); // (else the row says nothing)
    expect(both).toBeLessThanOrEqual(20); // (the step of the change itself: the second is up, the first goes home in the same update)
    expect(most).toBeLessThanOrEqual(3);
    expect(told).toBeGreaterThan(40);
    expect(close).toBeGreaterThanOrEqual(0.8);
  }, T);

  // gg. (the reviewer) Row dd for the let-go: the standing by it begins with is no sight of him. With the turn made in letGoGroup it faced him through the stone.
  it('gg. it lets go while he is quiet behind a wall near its post: it stands by there, facing its post\'s way; without the wall it turns to him', () => {
    const turn = (i: number, walled: boolean) => {
      const rng = new Rng(63_001 + i * 79), x = 3 * rng.next() - 1.5, z = -(4.5 + 2 * rng.next()), sp = [white(501, 0, 0, { at: at(0, 0, 21), radius: 4 })];
      const w = rig(sp, authored(sp, { solids: walled ? [solid(box3(-7, -1, -2.6, 7, 6, -2.2))] : [] })), a = w.phantoms[0];
      put(w, 0, 21);
      go(w, 'stand', 0, 1, () => cues(w) > 0);
      go(w, 'stand', 0, 6, () => (put(w, x, z), a.squad.ambushAt === null));
      expect([i, walled, a.standsBy, a.squad.ambushAt]).toEqual([i, walled, true, null]);
      let most = 0, stood = 0;
      go(w, 'stand', 0, 1.5, () => {
        put(w, x, z);
        if (a.standsBy) stood++;
        most = Math.max(most, Math.abs(wrapAngle(a.yaw - a.postYaw)), Math.abs(wrapAngle(a.wantYaw - a.postYaw)));
      });
      expect([i, walled, stood, cues(w)]).toEqual([i, walled, 90, 1]);
      return most;
    };
    const stone = SEEDS.map((i) => turn(i, true)), open = SEEDS.map((i) => turn(i, false));
    console.log(`[notice] gg. let go with him behind a wall: turned at most ${Math.max(...stone).toFixed(3)} rad off its post's way; in the open ${Math.min(...open).toFixed(2)} or more`);
    expect(Math.max(...stone)).toBeLessThan(0.001);
    expect(Math.min(...open)).toBeGreaterThan(1.5);
  }, T);

  // j. Pins the numbers; it shows nothing about what is done with them.
  it('j. the numbers', () => {
    const { noticeLoudMul, noticeLoudFor, noticeHold, noticeRearm, noticeHeard, noticeHeardGap, ambushTell, ambushNoStrike, ambushFound, ambushKeep, ambushLeash, ambushLetGo, noticeRearmMax, noticeNearer, noticeShrine, noticeBossExit, noticeAirFor, noticeClose, noticeIdle } = PHANTOM_AI;
    const got = [noticeLoudMul, noticeLoudFor, noticeHold, noticeRearm, noticeHeard, noticeHeardGap, ambushTell, ambushNoStrike, ambushFound, ambushKeep, ambushLeash, ambushLetGo, STEALTH.noiseWalk, STEALTH.noiseRun, STEALTH.noiseSprint, NINJA.visionRange, NINJA.visionHalfAngleDeg, NINJA.detectTimeNear, NINJA.detectTimeFar, NINJA.detectDrain, noticeRearmMax, noticeNearer, noticeShrine, noticeBossExit, noticeAirFor, noticeClose, noticeIdle];
    console.log(`[notice] j. ${got.join(' ')}`);
    expect(got).toEqual([2, 0.2, 4, 2, 0.3, 0.25, 0.6, 0.8, 2, 3, 18, 1, 3, 7, 10, 16, 50, 0.25, 1, 0.4, 4, 0.5, 15, 25, 1.5, 8, 12]);
  });

  // (the sakura maze's hidden shuriken: the user knows and likes him as he was before #644, and the captain gave him the switch)
  it('hh. one who only guards (`guardOnly`): no runner or sprinter past him wakes him, on 20 lines all round; his circle does, and a hit', () => {
    const woken = (gait: Gait, amb: Partial<Amb>) => SEEDS.filter((i) => {
      const l = seeded(i), w = rig([white(101, 0, 0, amb)]);
      put(w, l.x, l.z);
      go(w, gait, l.yaw, 4, () => void heal(w));
      return cues(w) > 0;
    }).length;
    const run = woken('run', { guardOnly: true }), sprint = woken('sprint', { guardOnly: true }), other = woken('run', {});
    const c = rig([white(101, 0, 0, { guardOnly: true, at: at(0, 0, 12) })]);
    put(c, 0, 20);
    go(c, 'run', Math.PI, 1.5);
    const h = rig([white(101, 0, 0, { guardOnly: true })]);
    put(h, 0, -8);
    deliverHit(h.ctx(), h.phantoms[0], makeHit(h.player, h.phantoms[0], { kind: 'shuriken', damage: 6, poiseDamage: 4, heavy: false, knockback: 0 }));
    h.run(0.5);
    console.log(`[notice] hh: the guard is woken by ${run} of 20 runners and ${sprint} of 20 sprinters; one without the switch by ${other} of 20 runners; his circle ${cues(c)} cue, a hit: ${h.phantoms[0].aware}`);
    expect([run, sprint, other]).toEqual([0, 0, 20]);
    expect(cues(c)).toBe(1);
    expect(h.phantoms[0].aware).not.toBe('unaware');
  }, T);
});
