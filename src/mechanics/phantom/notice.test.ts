// A WHITE NINJA WHO LIES IN WAIT LOOKS AND LISTENS (the user ran straight past one in the summer maze; the Mechanics Lead's
// rules, PHANTOM_AI.notice*). He hears a LOUD player (a run's noise or more; not sneaking, hidden or phased) at once, sees
// him with a meter of his own, and then his whole group springs as by its road circle; one he has noticed never counts as
// having found him. On patrol a run heard for 0.3 s alerts him. Courts, unseen ones, hunters, gate and boss groups: as before.
// Every bar over 20 seeds with different lines. The real player's motor makes the gaits and their noise.
import { describe, expect, it } from 'vitest';
import type { Action, BarredGate, EnemySpawn, InputState, Level, Zone } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { boxCenter, box3, distXZ, Rng, yawOf } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { canSee, findAssassinationTarget, stealthOf } from '../shared/perception';
import { NINJA, STEALTH } from '../shared/tuning';
import { PHANTOM_AI } from './phantom';
import { at, flatLevel, setup, setupReal, solid, spawn, zone } from './testkit';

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

  // f. Rule 4. In the pass he is heard long before he is close; the second half is the one that needs the rule: found first,
  //    THEN loud. Without it he stays found, and passive, until the runner is over ambushKeep away.
  it('f. a runner within 1.5 m: he rises; so does one who was found by a sneaker who then breaks into a run beside him', () => {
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
  it('h. on patrol: a runner behind him within 7 m alerts him within 0.5 s; a walker and a sneaker as before', () => {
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
    expect(within(open.map((x) => x.t), 0.5)).toBeGreaterThanOrEqual(19);
    expect(within(shut.map((x) => x.t), 0.5)).toBeGreaterThanOrEqual(19);
    expect(shut.filter((x) => x.why === 'noise').length).toBeGreaterThanOrEqual(19);
    expect([walkers, sneakers]).toEqual([0, 0]);
    expect(nearWalk).toContain('suspicious'); // (the others never came within 3 m of it in that time; the code before says the same)
    expect(nearWalk).not.toContain('alert');
    expect([...new Set(gated)]).toEqual(['suspicious']);
  }, T);

  // i. Rule 3's leash. Without noticeHold he goes home 1 s after his cue.
  it('i. noticed over 25 m from his circle: he stays noticeHold, then lets go as ever; inside once, the leash is today’s', () => {
    const whole = PHANTOM_AI.noticeHold + PHANTOM_AI.ambushLetGo;
    const home = (w: B, s: number) => {
      const t0 = w.sim.time;
      let t = -1;
      go(w, 'stand', 0, s, () => (w.phantoms[0].awareness() === 'unaware' ? ((t = w.sim.time - t0), true) : false));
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
      // he stays there, in full view: held, let go, and no second cue until he has been out of its sight and hearing
      const a = start(), stays = home(a, 8);
      put(a, spot.x, spot.z); // (its cuts pushed him)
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

  // k. The re-arm. With one quiet step for it, it rises again at the first gap in his noise, at a man who is leaving.
  it('k. it has let go: a runner within its hearing, with gaps in his noise as a roll makes them, does not wake it again; back after noticeRearm he does', () => {
    const rows = SEEDS.map((i) => {
      const rng = new Rng(23_001 + i * 13), w = rig([white(501, 0, 0, { at: at(0, 0, -28), radius: 4 })]), dir = i % 2 ? 1 : -1, yaw = (dir * Math.PI) / 2;
      put(w, -dir * 6, -4);
      go(w, 'run', yaw, 2, () => cues(w) > 0);
      expect([i, cues(w)]).toEqual([i, 1]);
      put(w, 0, 50);
      go(w, 'stand', 0, 8, () => w.phantoms[0].awareness() === 'unaware');
      expect([i, w.phantoms[0].awareness()]).toEqual([i, 'unaware']);
      let heard = 0, quiet = 0; // (it is home, and he runs by it on that very step, stands a moment, runs on)
      for (let k = 0; k < 8; k++) {
        put(w, dir * (1.2 * k - 5), -4);
        go(w, 'run', yaw, 0.35, () => void (hearsHim(w, w.phantoms[0]) && heard++));
        go(w, 'stand', 0, 0.3 + 0.2 * rng.next(), () => void (!hearsHim(w, w.phantoms[0]) && quiet++));
      }
      const during = cues(w);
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

  // l. A stroke on the spot is as loud as a run. Without the pace in LOUD, a fight beside a hidden one would call it in.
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

  // m. One group at a time: the road's rule sends the awake group home when another springs. Without the last rule of lookAndListen the
  //    one he has just struck is called off, and the other takes its place.
  it('m. he fights one group in full view of another: that one keeps still, and rises as soon as the fight is over', () => {
    const w = rig([white(501, -4, 0, { at: OVERHEAD }, 5), white(601, 4, 0, { at: OVERHEAD }, 6)], undefined, false), [a, b] = w.phantoms as B[];
    put(w, 0, 8);
    a.receiveHit(makeHit(w.player, a, { kind: 'shuriken', damage: 1, knockback: 0 }), w.ctx());
    let still = 0;
    go(w, 'stand', Math.PI, 5, () => void (put(w, 0, 8), b.awareness() === 'unaware' && still++));
    expect([cues(w, 5), cues(w, 6), still]).toEqual([1, 0, 300]);
    deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage: 999, knockback: 0 }));
    for (let k = 0; k < 600 && !a.isDead(); k++) (w.step(input('stand', 0)), put(w, 0, 8), a.targetable?.() !== false && deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage: 999, knockback: 0 })));
    expect(a.isDead()).toBe(true);
    const t0 = w.sim.time;
    go(w, 'stand', Math.PI, 3, () => (put(w, 0, 8), cues(w, 6) > 0));
    console.log(`[notice] m. still ${still} of 300 steps while the other fights; ${(w.sim.time - t0).toFixed(2)} s after its death the second rises: ${cues(w, 6)}`);
    expect(cues(w, 6)).toBe(1);
  }, T);

  // j. Pins the numbers; it shows nothing about what is done with them.
  it('j. the numbers', () => {
    const { noticeLoudMul, noticeLoudFor, noticeHold, noticeRearm, noticeHeard, noticeHeardGap, ambushTell, ambushNoStrike, ambushFound, ambushKeep, ambushLeash, ambushLetGo } = PHANTOM_AI;
    const got = [noticeLoudMul, noticeLoudFor, noticeHold, noticeRearm, noticeHeard, noticeHeardGap, ambushTell, ambushNoStrike, ambushFound, ambushKeep, ambushLeash, ambushLetGo, STEALTH.noiseWalk, STEALTH.noiseRun, STEALTH.noiseSprint, NINJA.visionRange, NINJA.visionHalfAngleDeg, NINJA.detectTimeNear, NINJA.detectTimeFar, NINJA.detectDrain];
    console.log(`[notice] j. ${got.join(' ')}`);
    expect(got).toEqual([2, 0.2, 4, 2, 0.3, 0.25, 0.6, 0.8, 2, 3, 18, 1, 3, 7, 10, 16, 50, 0.25, 1, 0.4]);
  });
});
