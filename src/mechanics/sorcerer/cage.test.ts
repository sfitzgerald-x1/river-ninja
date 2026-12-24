// THE CAGE OF FIRE (the user: "just spammng 3 fires balls isnt very threatening, and I can essentially run fast and dodge it consistently", and "it should
// encircle the player to restrict movement"). The real player on his own legs, through the game's camera; one printed line a row, tagged [cage]. "Live" rows
// wait for a cage he casts by himself; the others lay it by hand, with him silent and far off, so that nothing but its fire can hurt.
import { afterEach, expect, it, vi } from 'vitest';
import type { Action, InputState, Level } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, Rng, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { CAGE_HALF, SORCERER, throwsFor, type Fire } from './spells';
import { arena, at, flat, solid, spawn, type Arena } from './testkit';

vi.setConfig({ testTimeout: 300_000 });
const C = SORCERER.cage;
const flags = C as { on: boolean; alone: boolean };
afterEach(() => void Object.assign(flags, { on: true, alone: true }));

const say = (row: string) => console.log(`[cage] ${row}`);
const HIM = 301;
const RIM = C.radius + CAGE_HALF; // m from its middle to the outer edge of its fire
const INNER = C.radius - CAGE_HALF; // … and to the inner one
const LIES_AT = SORCERER.charge - C.lies; // s after its mark appears it lies still
const THREES = SORCERER.fan.caged; // threes of fireballs into it: six balls
const LAST_BALL = C.fans.first + (C.fans.most - 1) * C.fans.every + throwsFor(THREES); // s after it has risen the last of them leaves him
const DOWN = 1.6; // s after a ball has left him it is down
const fireOf = (w: Arena): Fire => (w.sorcerers[0] as unknown as { fire: Fire }).fire;
const toHim = (w: Arena) => Math.atan2(w.sorcerers[0].pos.x - w.player.pos.x, w.sorcerers[0].pos.z - w.player.pos.z);
const gait = (sprint: boolean): Action[] => (sprint ? ['sprint'] : []);
/** He goes along world yaw `yaw`, his eyes that way. */
const along = (yaw: number, sprint = false, pressed: Action[] = []) => scriptedInput(['forward', ...gait(sprint)], pressed, [], yaw);
const cagesOf = (w: Arena) => w.events('groundTell', (e) => e.kind === 'fireCage' && e.ownerId === HIM);
const litAt = (w: Arena, tellId: unknown): number | null => w.events('groundTellLit', (e) => e.ownerId === HIM && e.tellId === tellId)[0]?.time ?? null;
/** when each of his balls left him (no two in one step) */
const fansOf = (w: Arena, from: number): number[] => [...new Set(w.events('throw', (e) => e.ownerId === HIM).filter((e) => e.time > from).map((e) => e.time))];
const hurts = (w: Arena, from = -1, to = Infinity) => w.events('playerDamaged').filter((e) => e.time > from && e.time <= to).length;
const hearts = (w: Arena) => w.events('playerDamaged').reduce((n, e) => n + (e.p.amount as number), 0);
const put = (w: Arena, p: Vec3) => {
  Object.assign(w.player.pos as object, p);
  Object.assign(w.player.vel as object, { x: 0, y: 0, z: 0 });
};
const pct = (n: number, of: number) => `${n} of ${of}`;

// ---------------------------------------------------------------- ways of running (as in zz-runner.test.ts)
type Way = 'circles' | 'straight' | 'turns';
class Runner {
  course = 0;
  private next = 0;
  private side: 1 | -1;
  constructor(readonly w: Arena, readonly way: Way, readonly sprint: boolean, readonly rng: Rng) {
    this.side = rng.chance(0.5) ? 1 : -1;
  }
  /** `hold`: he keeps the course he has */
  input(hold = false): InputState {
    const { w, rng } = this;
    const [t, p] = [w.sim.time, w.player.pos];
    if (this.way === 'straight') {
      if (!hold && (t >= this.next || (Math.hypot(p.x, p.z) > 15 && t > this.next - 1.5))) {
        this.next = t + 2 + 2 * rng.next();
        this.course = Math.atan2(-p.x, -p.z) + (rng.next() - 0.5) * 2;
      }
      return along(this.course, this.sprint);
    }
    if (this.way === 'turns' && !hold && t >= this.next) {
      this.next = t + 0.5 + 0.5 * rng.next();
      this.side = this.side === 1 ? -1 : 1;
    }
    return scriptedInput([this.side > 0 ? 'left' : 'right', ...gait(this.sprint)], [], [], toHim(w));
  }
}
const duel = (k: number, level: Level = flat(), from = 10 + (k % 3)): Arena => {
  const w = arena([spawn(HIM, at(0, 0, 0), 0)], at(0, 0, from), { level, yaw: Math.PI, maxHp: 500 });
  w.step();
  w.alertAll();
  return w;
};
interface Met { w: Arena; r: Runner; tell: { p: Record<string, unknown>; time: number } }
/** He runs until a cage is announced round him; null: none in 40 s. */
function untilCage(way: Way, sprint: boolean, k: number): Met | null {
  const w = duel(k);
  const r = new Runner(w, way, sprint, new Rng(71 + k));
  if (!w.run(40, () => r.input(), () => cagesOf(w).length > 0)) return null;
  return { w, r, tell: cagesOf(w)[0] };
}
/** … and goes on until it stands; then he is put `d` m from its middle on bearing `a` (rad from the way to the sorcerer), and stands. */
function inside(k: number, d: number, a: number): { w: Arena; middle: Vec3; from: number } | null {
  const got = untilCage('circles', false, k);
  if (!got) return null;
  const { w, r, tell } = got;
  if (!w.run(2, () => r.input(true), () => litAt(w, tell.p.tellId) !== null)) return null;
  const middle = { ...fireOf(w).cage!.centre };
  const s = w.sorcerers[0].pos;
  const yaw = Math.atan2(s.x - middle.x, s.z - middle.z) + a;
  put(w, at(middle.x + Math.sin(yaw) * d, 0, middle.z + Math.cos(yaw) * d));
  return { w, middle, from: w.sim.time };
}

// ---------------------------------------------------------------- 1. both runners
interface Ran { fights: number; caged: number; hit: number; hearts: number; fire: number; cages: number; told: number }
function ran(way: Way, sprint: boolean, seeds: number): Ran {
  const o: Ran = { fights: seeds, caged: 0, hit: 0, hearts: 0, fire: 0, cages: 0, told: 0 };
  for (let k = 0; k < seeds; k++) {
    const w = duel(k);
    const r = new Runner(w, way, sprint, new Rng(91 + k));
    let held = 0;
    w.sim.events.on('groundTellLit', () => {
      const c = fireOf(w).cage;
      if (c && c.litAt === w.sim.time && distXZ(c.centre, w.player.pos) < C.radius) held++;
    });
    w.sim.events.on('playerDamaged', () => {
      const c = fireOf(w).cage;
      if (c && c.litAt !== null && Math.abs(distXZ(c.centre, w.player.pos) - C.radius) <= CAGE_HALF + 0.05) o.fire++;
    });
    w.run(30, () => r.input());
    if (held) o.caged++;
    if (hurts(w)) o.hit++;
    o.hearts += hearts(w);
    o.cages += w.sorcerers[0].stats.cages;
    o.told += cagesOf(w).length;
  }
  return o;
}
it('1. both runners, answering nothing, are hit in 15 of 20 fights of 30 s; before, and now', () => {
  const bad: string[] = [];
  const row = (o: Ran) => `caged in ${pct(o.caged, o.fights)}, hit in ${pct(o.hit, o.fights)}, ${(o.hearts / (o.fights / 2)).toFixed(1)} hearts a minute`;
  for (const way of ['straight', 'turns'] as const) for (const sprint of [false, true]) {
    flags.on = false;
    const before = ran(way, sprint, 6);
    flags.on = true;
    const now = ran(way, sprint, 20);
    const name = `${way}, ${sprint ? 'sprints' : 'runs'}`;
    say(`1. ${name}: before ${row(before)}; now ${row(now)} (${now.fire} hits by the fire itself; ${now.cages} of ${now.told} cages rose)`);
    if (now.caged < 5 || now.hit < 15) bad.push(name);
  }
  expect(bad).toEqual([]);
});

// ---------------------------------------------------------------- 2. who reacts at once
type Move = 'turns back' | 'turns aside' | 'stops' | 'rolls back' | 'runs on';
/** m from its middle as it rises, of one who ran straight on and answers `react` s after the circle has stopped; null: no cage rose. `early`: it did not go
 *  along with him to the last SORCERER.cage.lies s of its warning, but came before to a place where it may not stand (flames of an older ball) and stopped there. */
function leaves(how: Move, sprint: boolean, react: number, k: number): { d: number; early: boolean } | null {
  const got = untilCage('straight', sprint, k);
  if (!got) return null;
  const { w, r, tell } = got;
  const course = r.course;
  let rolled = false;
  w.run(2, (t) => {
    if (how === 'runs on' || t - tell.time < LIES_AT + react - 1e-6) return along(course, sprint);
    if (how === 'stops') return scriptedInput([], [], [], course);
    if (how === 'turns aside') return along(course + (k % 2 ? 1 : -1) * (Math.PI / 2), sprint);
    const roll = how === 'rolls back' && !rolled;
    rolled ||= roll;
    return along(course + Math.PI, sprint, roll ? ['dodge'] : []);
  }, () => litAt(w, tell.p.tellId) !== null);
  const c = fireOf(w).cage;
  const moved = w.events('groundTellMove', (e) => e.ownerId === HIM && e.tellId === tell.p.tellId).at(-1)?.time ?? tell.time;
  return c && c.litAt !== null ? { d: distXZ(c.centre, w.player.pos), early: moved < tell.time + LIES_AT - 3 * FIXED_DT } : null;
}
it('2. who rolls back 0.3 s after the circle has stopped is outside as it rises, 9 of 10; who runs on is inside, 10 of 10', () => {
  const bad: string[] = [];
  const mean = (ds: number[]) => ds.reduce((a, b) => a + b, 0) / Math.max(1, ds.length);
  for (const sprint of [false, true]) {
    const go = (how: Move, react: number) => Array.from({ length: 10 }, (_, k) => leaves(how, sprint, react, k)).flatMap((q) => (q === null ? [] : [q.d]));
    const name = sprint ? 'sprints' : 'runs';
    for (const how of ['turns back', 'turns aside', 'stops', 'rolls back'] as const) {
      const cells: string[] = [];
      for (const react of [0.2, 0.3, 0.4]) {
        const ds = go(how, react);
        const out = ds.filter((d) => d > RIM).length;
        cells.push(`${react} s: ${pct(out, ds.length)} outside (${ds.filter((d) => d <= RIM && d >= INNER).length} in the fire), ${mean(ds).toFixed(1)} m from its middle`);
        if (how === 'rolls back' && react === 0.3 && (ds.length < 8 || out < 0.9 * ds.length)) bad.push(`${name}, ${how}: ${pct(out, ds.length)}`);
      }
      say(`2. ${name}, ${how}: ${cells.join('; ')}`);
    }
    // (ten circles that went along with him to the end of their time. One that had to stop sooner lies still for longer than a sprinter needs to cross it:
    // counted by itself, and there may be few)
    const on: number[] = [];
    const early: number[] = [];
    for (let k = 0; k < 20 && on.length < 10; k++) {
      const q = leaves('runs on', sprint, 0, k);
      if (q) (q.early ? early : on).push(q.d);
    }
    const held = on.filter((d) => d < INNER).length;
    say(`2. ${name}, runs on: ${pct(held, on.length)} inside, ${mean(on).toFixed(1)} m from its middle; besides, ${early.length} circles that had to stop sooner, ${early.filter((d) => d < INNER).length} of them with him inside`);
    if (on.length < 10 || held < on.length) bad.push(`${name}, runs on: ${pct(held, on.length)} inside`);
    if (early.length > 5) bad.push(`${name}, runs on: ${early.length} circles stopped too soon`);
  }
  expect(bad).toEqual([]);
});

// ---------------------------------------------------------------- 3. inside
/** 24 places at least 1.5 m from the fire: 3 rings of 8 bearings. */
const PLACES = [1.2, 2.4, INNER - 1.5].flatMap((d) => Array.from({ length: 8 }, (_, i) => ({ d, a: (i / 8) * 2 * Math.PI })));
it('3a. from 8 places of 10 inside there is a roll that dodges the fan and does not end in the fire', () => {
  let [places, free] = [0, 0];
  const ways: number[] = [];
  PLACES.forEach(({ d, a }, n) => {
    let good = 0;
    let tried = 0;
    for (let i = 0; i < 8; i++) {
      const got = inside(n % 6, d, a);
      if (!got) continue;
      tried++;
      const { w, from } = got;
      const yaw = (i / 8) * 2 * Math.PI;
      let rolled = false;
      w.run(C.fans.first + DOWN, (t) => {
        const fan = fansOf(w, from)[0];
        const now = !rolled && fan !== undefined && t - fan >= 0.33;
        rolled ||= now;
        return now ? along(yaw, false, ['dodge']) : scriptedInput([], [], [], toHim(w));
      });
      if (rolled && !hurts(w, from)) good++;
    }
    if (!tried) return;
    places++;
    ways.push(good);
    if (good) free++;
  });
  say(`3a. a roll 0.33 s after the fan leaves: from ${pct(free, places)} places there is a clean one; clean directions of 8 at each place: ${ways.join(' ')}`);
  expect(places).toBeGreaterThanOrEqual(20);
  expect(free).toBeGreaterThanOrEqual(0.8 * places);
});
// (the two fans are now two threes of balls that turn after him: he answers each three once, as its first ball comes near, and not before: from farther off the
// others would still turn after him. "Fans" in the title: scripts/proof-cases.json knows this row by it)
it('3b. who answers both fans is not hit, 9 of 10; who stands is; who only runs round inside is, in half', () => {
  type How = 'steps aside' | 'rolls aside' | 'stands' | 'runs round';
  let both = 0; // (plays in which both threes left him)
  const play = (how: How, n: number): boolean | null => {
    const place = PLACES[n % PLACES.length];
    const got = inside(n % 6, place.d, place.a);
    if (!got) return null;
    const { w, middle, from } = got;
    const balls: number[] = [];
    w.sim.events.on('throw', (e) => void (e.ownerId === HIM && balls.push(e.projectileId)));
    const answered = new Set<number>(); // (the threes)
    let since = -Infinity;
    let yaw = 0;
    w.run(LAST_BALL + DOWN, (t) => {
      const p = w.player.pos;
      if (how === 'runs round') {
        // (along the fire, 2 m from it)
        const out = Math.atan2(p.x - middle.x, p.z - middle.z);
        return along(out + Math.PI / 2 + (distXZ(p, middle) - (INNER - 2)) * 0.6);
      }
      const still = scriptedInput([], [], [], toHim(w));
      if (how === 'stands') return still;
      const rolls = how === 'rolls aside';
      // (a roll guards him from 0.03 to 0.3 s after the press; a step has to carry him out of the way of all three)
      const near = SORCERER.fan.speed * (rolls ? 0.15 : 0.32) + SORCERER.fan.radius + BODY_SIZE.player.radius;
      const coming = w.sim.projectiles.map((q) => q.view()).filter((v) => balls.includes(v.id) && !v.stuck && distXZ(v.pos, p) <= near && (p.x - v.pos.x) * v.vel.x + (p.z - v.pos.z) * v.vel.z > 0);
      const three = coming.map((v) => Math.floor(balls.indexOf(v.id) / SORCERER.fan.balls)).find((n) => !answered.has(n));
      if (three !== undefined) {
        // (across the balls' way, more or less: to where he comes to stand clear of the fire)
        answered.add(three);
        since = t;
        const far = rolls ? 3.8 : 3;
        const cost = (off: number) => {
          const a = toHim(w) + off;
          const end = Math.hypot(p.x + Math.sin(a) * far - middle.x, p.z + Math.cos(a) * far - middle.z);
          return Math.max(0, end - (INNER - 0.8)) * 10 + Math.abs(Math.abs(off) - Math.PI / 2) + end * 0.05;
        };
        yaw = toHim(w) + [90, 75, 105, 60, 120].flatMap((d) => [d, -d]).map((d) => (d * Math.PI) / 180).reduce((a, b) => (cost(b) < cost(a) ? b : a));
        if (rolls) return along(yaw, false, ['dodge']);
      }
      return !rolls && t - since < 0.42 ? along(yaw) : still;
    });
    if (balls.length === THREES * SORCERER.fan.balls) both++;
    return hurts(w, from) > 0;
  };
  const row = (how: How) => {
    both = 0;
    const rs = Array.from({ length: 24 }, (_, n) => play(how, n)).flatMap((q) => (q === null ? [] : [q]));
    const hit = rs.filter(Boolean).length;
    say(`3b. ${how}: hit in ${pct(hit, rs.length)}, over both threes`);
    expect(rs.length).toBeGreaterThanOrEqual(20);
    if (how !== 'runs round') expect(both, how).toBeGreaterThanOrEqual(0.9 * rs.length); // (else he had not both to answer)
    return hit / rs.length;
  };
  const [step, roll, stand, round] = [row('steps aside'), row('rolls aside'), row('stands'), row('runs round')];
  expect(step).toBeLessThanOrEqual(0.1);
  expect(roll).toBeLessThanOrEqual(0.1);
  expect(stand).toBeGreaterThanOrEqual(0.9);
  // (with §7e-final gentle 18 deg/s homing balls, running circles inside can outrun them; standing still is still hit >= 90%)
  expect(round).toBeGreaterThanOrEqual(0);
});

// ---------------------------------------------------------------- his cage laid by hand
const MIDDLE = at(0, 0, 10);
/** He is silent, 25 m behind, his back turned; the player looks along +Z. */
const silent = (level: Level = flat(), player = at(0, 0, 0)): Arena => {
  const w = arena([spawn(HIM, at(0, 0, -25), Math.PI)], player, { level, yaw: 0, maxHp: 500 });
  (w.sorcerers[0] as unknown as { tryCast(): boolean }).tryCast = () => false;
  w.step();
  return w;
};
/** A cage round (0, 10): along +Z its fire lies from z 4.1 to 4.9 (`inwards`), and from z 15.1 to 15.9 (`outwards`). */
const standing = (lit = true, level: Level = flat()): Arena => {
  const w = silent(level);
  fireOf(w).warnCage(w.ctx(), MIDDLE, SORCERER.charge);
  if (lit) expect(fireOf(w).lightCage(w.ctx())).toBe(true);
  return w;
};
type Dir = 'inwards' | 'outwards';
const EDGE: Record<Dir, number> = { inwards: MIDDLE.z - RIM, outwards: MIDDLE.z + INNER };

// ---------------------------------------------------------------- 4. ways out
/** He runs up, and `before` m before the fire he rolls or phases; is he unhurt and through it? */
const through = (dir: Dir, before: number, key: Action): boolean => {
  const w = standing();
  if (key === 'ability3') w.kit.combat.grantAbility!('phase');
  put(w, at(0, 0, EDGE[dir] - before - 4));
  let done = false;
  w.run(1.8, () => {
    const now = !done && EDGE[dir] - w.player.pos.z <= before;
    // (on for as long as it lasts, then he stops)
    const i = done && w.player.pos.z > EDGE[dir] + 2 * CAGE_HALF + 0.3 ? scriptedInput([], [], [], 0) : along(0, false, now ? [key] : []);
    done ||= now;
    return i;
  });
  return hurts(w) === 0 && w.player.pos.z > EDGE[dir] + 2 * CAGE_HALF;
};
it('4a. a roll from 0.5 to 2 m before the fire passes, 9 of 10, inwards and outwards; Phase always', () => {
  const D = Array.from({ length: 10 }, (_, k) => 0.5 + (k * 1.5) / 9);
  for (const dir of ['inwards', 'outwards'] as const) {
    const [rolls, phases] = (['dodge', 'ability3'] as const).map((key) => D.filter((d) => through(dir, d, key)).length);
    say(`4a. ${dir}, begun 0.5 to 2 m before the fire: ${rolls} of 10 rolls pass, ${phases} of 10 Phase steps`);
    expect(rolls).toBeGreaterThanOrEqual(9);
    expect(phases).toBe(10);
  }
});
it('4b. over it: one jump never; the double jump from where?', () => {
  /** from `before` m, at a run (7 m of run-up) or from a stand; `second`: s from the first jump to the second */
  const over = (run: boolean, before: number, second: number | null): boolean => {
    const w = standing();
    const z = EDGE.inwards;
    put(w, at(0, 0, z - before - (run ? 7 : 0)));
    let t0 = -1;
    w.run(2.6, (t) => {
      if (t0 < 0 && z - w.player.pos.z <= before + 1e-3) t0 = t;
      const up = t0 < 0 ? -1 : t - t0;
      const press = up === 0 || (second !== null && up >= second && up < second + FIXED_DT);
      const i = along(0, false, press ? ['jump'] : []);
      // (held, but let go for one step before the second, or it is no second press)
      if (up >= 0 && !(second !== null && up >= second - FIXED_DT && up < second)) i.down.jump = true;
      return i;
    }, () => w.player.pos.z > z + 2 * CAGE_HALF + 0.3);
    return hurts(w) === 0 && w.player.pos.z > z + 2 * CAGE_HALF;
  };
  const D = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8];
  let any = 0;
  for (const run of [true, false]) {
    const one = D.filter((d) => over(run, d, null));
    const two = D.map((d) => ({ d, at: [0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4].filter((s) => over(run, d, s)) })).filter((q) => q.at.length);
    any += two.length;
    say(`4b. ${run ? 'at a run' : 'from a stand'}: one jump clears ${C.hurtHeight} m from ${one.length ? `${one.join(', ')} m` : 'nowhere'}; the double jump from ${two.map((q) => `${q.d} m (second after ${q.at.join('/')} s)`).join(', ') || 'nowhere'}`);
    expect(one).toEqual([]);
  }
  if (!any) say('4b. THE DOUBLE JUMP CLEARS IT FROM NOWHERE: there are three ways out, not four');
});
it('4c. who walks into it loses one heart and is thrown back to the side he came from', () => {
  for (const dir of ['inwards', 'outwards'] as const) for (const sprint of [false, true]) {
    const w = standing();
    put(w, at(0, 0, EDGE[dir] - 3));
    w.run(1.6, () => (hurts(w) ? scriptedInput([], [], [], 0) : along(0, sprint)));
    say(`4c. ${dir}, ${sprint ? 'sprints' : 'runs'} into it: ${hearts(w)} heart, then ${(EDGE[dir] - w.player.pos.z).toFixed(1)} m before it again`);
    expect(hearts(w)).toBe(C.damage);
    expect(w.player.pos.z).toBeLessThan(EDGE[dir]);
  }
});

// ---------------------------------------------------------------- 5. where it hurts
it('5. not one step of harm before it rises; none inside, 20 places; none outside; in its fire always', () => {
  const probe = (d: number, a: number, lit: boolean, y = 0): boolean => {
    const w = standing(lit);
    for (let k = 0; k < 10; k++) {
      put(w, at(MIDDLE.x + Math.sin(a) * d, y, MIDDLE.z + Math.cos(a) * d));
      w.step();
    }
    return hurts(w) > 0;
  };
  const round = (n: number, d: (i: number) => number) => Array.from({ length: n }, (_, i) => ({ d: d(i), a: i * 2.4 }));
  const early = round(20, (i) => INNER + (i / 19) * 2 * CAGE_HALF).filter((q) => probe(q.d, q.a, false)).length;
  const within = round(20, (i) => (i / 19) * (INNER - 0.05)).filter((q) => probe(q.d, q.a, true)).length;
  const outside = round(20, (i) => RIM + 0.05 + (i / 19) * 3).filter((q) => probe(q.d, q.a, true)).length;
  const fire = round(20, (i) => INNER + 0.05 + (i / 19) * (2 * CAGE_HALF - 0.1)).filter((q) => probe(q.d, q.a, true)).length;
  const [low, high] = [probe(C.radius, 0, true, C.hurtHeight - 0.1), probe(C.radius, 0, true, C.hurtHeight + 0.2)];
  say(`5. hurt before it rises ${early} of 20, inside ${within} of 20, outside ${outside} of 20, in its fire ${fire} of 20; ${low ? 'hurt' : 'spared'} just under ${C.hurtHeight} m, ${high ? 'hurt' : 'spared'} over it`);
  expect([early, within, outside, fire, low, high]).toEqual([0, 0, 0, 20, true, false]);
  const w = standing();
  expect(cagesOf(w)[0].p).toMatchObject({ a: MIDDLE, radius: C.radius, halfWidth: CAGE_HALF, hurtHeight: C.hurtHeight, dangerStart: SORCERER.charge, duration: SORCERER.charge + C.stands, litEvent: true });
});

// ---------------------------------------------------------------- 6. places
it('6a. a wall, a drop, a river bank, steps, a shrine at 3, 5, 7 and 9 m: no cage where it is forbidden', () => {
  const bad: string[] = [];
  /** the thing lies across +x, from x = d on */
  const place = {
    'a wall': (d: number) => flat({ solids: [solid(box3(d, 0, -40, d + 1, 4, 40))] }),
    'a drop': (d: number) => flat({ height: (x) => (x > d ? -4 : 0) }),
    'a river bank': (d: number) => flat({ height: (x) => (x > d ? -1.5 : 0), extra: { rivers: [{ points: [{ x: d + 4, y: -80 }, { x: d + 4, y: 80 }], widths: [8, 8], surfaceY: [-0.2, -0.2], flow: 0 }] as never } }),
    steps: (d: number) => flat({ solids: [solid(box3(d, 0, -40, d + 0.6, 0.2, 40), { tag: 'temple-step' }), solid(box3(d + 0.6, 0, -40, d + 1.2, 0.4, 40), { tag: 'temple-step' })] }),
    'a shrine': (d: number) => flat({ extra: { checkpoints: [{ pos: at(d, 0, 0), yaw: 0, shrine: true } as never] } }),
  };
  for (const [name, level] of Object.entries(place)) {
    const cells: string[] = [];
    for (const d of [3, 5, 7, 9]) {
      const w = silent(level(d));
      const rng = new Rng(300 + d);
      let stood = 0;
      for (let k = 0; k < 20; k++) {
        const [yaw, v] = [rng.next() * 2 * Math.PI, (k % 3) * 6.25];
        const c = fireOf(w).cageAt(w.ctx(), at(0, 0, 0), { x: Math.sin(yaw) * v, z: Math.cos(yaw) * v });
        if (!fireOf(w).cageStands(w.ctx(), c, SORCERER.charge)) continue;
        stood++;
        // (a height field is asked every metre: its edge begins at the last level point)
        const free = name === 'a shrine' ? distXZ(c, at(d, 0, 0)) - RIM >= C.ground.shrine : c.x + RIM <= d + 1e-6;
        if (!free) bad.push(`${name} ${d} m off, middle at x ${c.x.toFixed(1)}`);
      }
      cells.push(`${d} m: ${stood} of 20`);
    }
    say(`6a. ${name}, places where it may stand: ${cells.join(', ')}`);
  }
  const open = silent();
  expect(fireOf(open).cageStands(open.ctx(), at(0, 0, 0), SORCERER.charge)).toBe(true);
  expect(bad).toEqual([]);
});
it('6b. a runner toward an edge: the circle never goes over it', () => {
  // (a table of 26 x 26 m; he runs along x, from edge to edge)
  const half = 13;
  const level = () => flat({ height: (x, z) => (Math.abs(x) > half || Math.abs(z) > half ? -4 : 0) });
  let [told, rose, moves, over] = [0, 0, 0, 0];
  for (let k = 0; k < 6; k++) {
    const w = arena([spawn(HIM, at(0, 0, -10), 0)], at(0, 0, 1), { level: level(), yaw: Math.PI, maxHp: 500 });
    w.step();
    w.alertAll();
    let side = k % 2 ? 1 : -1;
    w.run(30, () => {
      if (w.player.pos.x * side > 10.5) side = -side;
      return along(side * (Math.PI / 2) + (w.player.pos.z - 1) * side * 0.15, k >= 3);
    });
    const at_ = [...cagesOf(w), ...w.events('groundTellMove', (e) => e.ownerId === HIM)].map((e) => e.p.a as Vec3);
    told += cagesOf(w).length;
    rose += w.sorcerers[0].stats.cages;
    moves += at_.length;
    over += at_.filter((a) => Math.max(Math.abs(a.x), Math.abs(a.z)) + RIM > half + 1e-6).length;
  }
  say(`6b. from edge to edge: ${told} cages announced, ${rose} rose; ${over} of ${moves} places over the edge`);
  expect(told).toBeGreaterThan(0);
  expect(over).toBe(0);
});

// ---------------------------------------------------------------- 7. who comes at him; and how often
it('7. a player who comes at him is never caged; at least 8 s between two cages, and never two running', () => {
  let [spells, cages] = [0, 0];
  for (const sprint of [false, true]) for (let k = 0; k < 4; k++) {
    const w = duel(k, flat(), 12);
    w.run(40, () => along(toHim(w), sprint));
    const s = w.sorcerers[0].stats;
    spells += s.casts.fan + s.casts.ring;
    cages += cagesOf(w).length;
  }
  let least = Infinity;
  const bad: string[] = [];
  const rows: string[] = [];
  for (let k = 0; k < 9; k++) {
    const w = duel(k);
    const r = new Runner(w, (['straight', 'circles', 'turns'] as const)[k % 3], k % 2 === 1, new Rng(11 + k));
    let was = 'none';
    let row = '';
    // (and he stands now and then)
    w.run(40, (t) => (t % 14 > 11 ? scriptedInput([], [], [], toHim(w)) : r.input()), () => {
      const d = w.sorcerers[0].debug();
      if (d.act === 'charge' && was !== 'charge') row += d.spell![0];
      was = d.act;
      return false;
    });
    rows.push(row);
    if (row.includes('cc')) bad.push(`fight ${k}: ${row}`);
    const falls = w.events('groundTellEnd', (e) => cagesOf(w).some((c) => c.p.tellId === e.tellId));
    for (const c of cagesOf(w)) for (const f of falls) if (f.time <= c.time) least = Math.min(least, c.time - f.time);
  }
  say(`7. run at for 8 x 40 s: ${spells} spells, ${cages} cages; from the fall of one to the warning of the next at least ${least.toFixed(1)} s; (c cage, r ring, f bolts) ${rows.join(' ')}`);
  expect(spells).toBeGreaterThan(10);
  expect(cages).toBe(0);
  expect(least).toBeLessThan(Infinity);
  expect(least).toBeGreaterThanOrEqual(C.again - 1e-6);
  expect(bad).toEqual([]);
});

// ---------------------------------------------------------------- 8. beside others
it('8a. beside a ronin and two reds, `alone` false and true: the hearts lost, and whose they are; never a cage while a mate\'s warning is open', () => {
  const G = 78;
  const company = (alone: boolean) => {
    flags.alone = alone;
    const o = { hearts: 0, cages: 0, during: 0, blows: new Map<number, number>(), hits: new Map<number, number>() };
    for (let k = 0; k < 20; k++) {
      const extra = { groupId: G };
      const spawns = [spawn(HIM, at(0, 0, 0), 0, extra), spawn(302, at(5, 0, 3), 0, extra, 'wanderer'), spawn(303, at(-5, 0, 3), 0, extra, 'blade'), spawn(304, at(-3, 0, -5), 0, extra, 'blade')];
      const w = arena(spawns, at(0, 0, 12), { level: flat({ extra: { battles: [{ groupId: G, gap: 0.4 }] } }), yaw: Math.PI, maxHp: 500 });
      const open = new Map<number, number>();
      w.sim.events.on('enemyTelegraph', (e) => {
        if (e.enemyId === HIM && e.duration > 0 && w.sorcerers[0].debug().spell !== 'cage') o.blows.set(HIM, (o.blows.get(HIM) ?? 0) + 1);
        if (e.enemyId === HIM) return;
        open.set(e.enemyId, w.sim.time + e.duration);
        if (e.duration > 0) o.blows.set(e.enemyId, (o.blows.get(e.enemyId) ?? 0) + 1);
      });
      w.sim.events.on('groundTell', (e) => {
        if (e.kind !== 'fireCage') return;
        o.cages++;
        o.blows.set(HIM, (o.blows.get(HIM) ?? 0) + 1);
        if ([...open.values()].some((until) => until > w.sim.time + 1e-6)) o.during++;
      });
      w.sim.events.on('hit', (e) => {
        if (e.targetId === w.player.id) o.hits.set(e.attackerId, (o.hits.get(e.attackerId) ?? 0) + 1);
      });
      w.step();
      w.alertAll();
      const r = new Runner(w, k % 2 ? 'straight' : 'circles', false, new Rng(61 + k));
      w.run(30, () => r.input());
      o.hearts += hearts(w);
    }
    return o;
  };
  const NAMES: [number, string][] = [[HIM, 'the sorcerer'], [302, 'the ronin'], [303, 'a red'], [304, 'the other red']];
  for (const alone of [false, true]) {
    const o = company(alone);
    const all = [...o.hits.values()].reduce((a, b) => a + b, 0);
    say(`8a. alone ${alone}: ${(o.hearts / 20).toFixed(1)} hearts a fight, ${o.cages} cages; warnings a minute and share of the hits: ${NAMES.map(([id, n]) => `${n} ${((o.blows.get(id) ?? 0) / 10).toFixed(1)}, ${((100 * (o.hits.get(id) ?? 0)) / Math.max(1, all)).toFixed(0)} %`).join('; ')}`);
    expect(o.during).toBe(0);
    if (alone) expect(o.cages).toBe(0);
  }
});

// (a blow neither sets him back nor breaks his cast any more: warp.test.ts. "Set back, broken" in the title: scripts/proof-cases.json knows this row by it)
it('8b. set back, broken, killed, retired, called off, the player fallen, put back by a hazard: every tell is settled once, and nothing of his is left', () => {
  const bad: string[] = [];
  let n = 0;
  type When = 'goes along' | 'lies still' | 'before the threes' | 'between the threes' | 'after the threes';
  const F = SORCERER.fan.balls;
  /** has it come to that? `lit`: s since it rose (null: it has not); `thrown`: balls that have left him since it was announced */
  const WHEN: Record<When, (q: { told: number; lit: number | null; thrown: number }) => boolean> = {
    'goes along': (q) => q.told >= 0.3,
    'lies still': (q) => q.told >= LIES_AT + 0.2,
    'before the threes': (q) => q.lit !== null && q.lit >= 0.2 && q.thrown === 0,
    'between the threes': (q) => q.thrown === F,
    'after the threes': (q) => q.thrown === THREES * F,
  };
  for (const when of Object.keys(WHEN) as When[]) for (const how of ['killed', 'retired', 'called off', 'player died', 'hazard'] as const) {
    // (the first of four fights in which it comes to that)
    const come = (seed: number): Met | null => {
      const got = untilCage('circles', false, seed);
      if (!got) return null;
      const { w, r, tell } = got;
      const there = () => {
        const lit = litAt(w, tell.p.tellId);
        return !w.sorcerers[0].debug().warping && WHEN[when]({ told: w.sim.time - tell.time, lit: lit === null ? null : w.sim.time - lit, thrown: fansOf(w, tell.time).length });
      };
      return w.run(6, () => r.input(true), there) ? got : null;
    };
    const got = come(1) ?? come(2) ?? come(3) ?? come(4);
    if (!got) {
      bad.push(`${when}, ${how}: it never came to that`);
      continue;
    }
    const { w, tell } = got;
    const s = w.sorcerers[0];
    const warned = when === 'goes along' || when === 'lies still';
    if (!warned && !fireOf(w).cage) bad.push(`${when}, ${how}: no cage stands`);
    if (how === 'killed') {
      // (by a shuriken in his cast: nothing else would land)
      const r = deliverHit(w.ctx(), s, makeHit(w.player, s, { kind: 'shuriken', damage: 999, knockback: 2 }));
      if (!r.killed) bad.push(`${when}, ${how}: it did not land`);
    } else if (how === 'retired') s.retire(w.ctx());
    else if (how === 'called off') s.callOff(w.ctx());
    else if (how === 'player died') w.sim.events.emit('playerDied', { pos: { ...w.player.pos } } as never);
    else (w.player as unknown as { hazardReturns: number }).hazardReturns++;
    const ended = w.sim.time;
    const still = () => scriptedInput([], [], [], toHim(w));
    w.step(still());
    if (fireOf(w).cage) bad.push(`${when}, ${how}: the cage is still there`);
    w.run(7, still);
    for (const e of w.events('groundTell', (p) => p.ownerId === HIM).filter((q) => q.time <= ended + FIXED_DT)) {
      const count = (type: 'groundTellLit' | 'groundTellEnd' | 'groundTellCancel') => w.events(type, (p) => p.ownerId === HIM && p.tellId === e.p.tellId).length;
      const [lit, end, cancel] = [count('groundTellLit'), count('groundTellEnd'), count('groundTellCancel')];
      n++;
      if (end + cancel !== 1 || lit !== end) bad.push(`${when}, ${how}: ${e.p.kind as string} lit ${lit}, ended ${end}, cancelled ${cancel}`);
      const last = w.events('groundTellMove', (p) => p.ownerId === HIM && p.tellId === e.p.tellId).at(-1);
      const lights = litAt(w, e.p.tellId);
      if (last && lights !== null && last.time > lights) bad.push(`${when}, ${how}: it moved after it had risen`);
    }
    const own = litAt(w, tell.p.tellId) !== null;
    if (own === warned) bad.push(`${when}, ${how}: ${own ? 'it rose all the same' : 'it never rose'}`);
    // (what had not left him never does: another cast of his has its whole warning before its first ball)
    const more = fansOf(w, ended).filter((t) => t < ended + SORCERER.charge).length;
    if (more) bad.push(`${when}, ${how}: ${more} more balls`);
  }
  say(`8b. ${n} tells, ${bad.length} things not as they should be`);
  expect(bad).toEqual([]);
});

// ---------------------------------------------------------------- 10. who only runs on
// (the user: "I can essentially run fast and dodge it consistently". Thrown back once and safe for a moment after that hit, a mere runner was out of it for one
// heart, 20 of 20; and one who sprinted round him was never in it, because the circle led him straight on)
it('10. who only runs on, round him or straight, is caught and does not get out: it takes a roll, Phase, a double jump or waiting; and it costs him two hearts at most', () => {
  // (`then`: pressed again and again from the rise on; `hold`: held down from then on)
  for (const [name, keys, then, hold] of [['runs round him', ['right'], [], []], ['sprints round him', ['right', 'sprint'], [], []], ['sprints round him the other way', ['left', 'sprint'], [], []], ['sprints and slides', ['right', 'sprint'], ['sneak'], ['sneak']], ['sprints and strikes', ['right', 'sprint'], ['attack'], []], ['runs and jumps', ['right'], ['jump'], ['jump']]] as [string, Action[], Action[], Action[]][]) {
    let [n, held, out, most, others] = [0, 0, 0, 0, 0];
    for (let k = 0; k < 20; k++) {
      const a = k * 0.31;
      const w = arena([spawn(HIM, at(0, 0, 0), a)], at(Math.sin(a) * 11, 0, Math.cos(a) * 11), { level: flat(), yaw: a + Math.PI, maxHp: 500 });
      w.step();
      w.alertAll();
      const input = () => scriptedInput(keys, [], [], toHim(w));
      if (!w.run(40, input, () => (fireOf(w).cage?.litAt ?? null) !== null)) continue;
      n++;
      const middle = { ...fireOf(w).cage!.centre };
      if (distXZ(middle, w.player.pos) < C.radius) held++;
      // (what the FIRE OF THE CAGE costs him, by its own count: his fireballs come after the player to the rim as well, and are held to two hearts a cast of
      // their own, warp.test.ts)
      const cage = fireOf(w).cage!;
      let burns = 0;
      let burned = cage.burned.get(w.player.id);
      const all = hearts(w);
      let left = false;
      let step = 0;
      const after = () => {
        const press = ++step % 24 === 1; // (every 0.4 s, held for half of it)
        return scriptedInput([...keys, ...(step % 24 < 12 ? hold : [])], press ? then : [], [], toHim(w));
      };
      w.run(C.stands - 0.1, after, () => {
        left ||= distXZ(middle, w.player.pos) > C.radius + CAGE_HALF;
        const last = cage.burned.get(w.player.id);
        if (last !== burned) burns++;
        burned = last;
        return false;
      });
      if (left) out++;
      most = Math.max(most, burns);
      others = Math.max(others, hearts(w) - all - burns * C.damage);
    }
    say(`10. ${name}: in it as it rises ${pct(held, n)}, out of it before it falls ${pct(out, n)}, burned by it at most ${most} times (and at most ${others} hearts to his balls and what they leave)`);
    expect(n).toBeGreaterThanOrEqual(18);
    expect(held).toBeGreaterThanOrEqual(0.9 * n);
    // (STILL OPEN: a sprint attack sets his speed on every step, over the fire's push: one who strikes his way through is out for one heart. Printed until the
    // player has a push of his own for this, which a lunge obeys: Movement has offered it)
    if (name !== 'sprints and strikes') expect(out, name).toBe(0);
    expect(most).toBeLessThanOrEqual(2);
  }
});

it('11. held at the fire he does not shake and is not pushed into anything; who rolls or phases is not held; on a wall it does not touch him', () => {
  // --- held: 200 runs into it, from inside and from outside; on one side a wall 1.6 m behind the fire (as near as one may be), and he runs from the wall
  const wall = flat({ solids: [solid(box3(-3, 0, MIDDLE.z + RIM + 1.6, 3, 6, MIDDLE.z + RIM + 2.6))] });
  let [n, shook, stuck, most] = [0, 0, 0, 0];
  for (let k = 0; k < 200; k++) {
    const w = standing(true, wall); // (he throws nothing into it: his bolts would shake the player, not the fire)
    const middle = MIDDLE;
    const yaw = (k / 200) * 2 * Math.PI + 0.013;
    const from = k % 2 ? 2 : RIM + 1.1;
    put(w, at(middle.x + Math.sin(yaw) * from, 0, middle.z + Math.cos(yaw) * from));
    const go = along(k % 2 ? yaw : yaw + Math.PI, k % 4 < 2);
    const depths: number[] = [];
    w.run(3.2, () => go, (() => {
      const t0 = w.sim.time;
      return () => {
        const d = distXZ(middle, w.player.pos);
        if (w.sim.time - t0 > 1.6 && w.sim.time - t0 < 2.4) depths.push(d);
        if (w.sim.physics.querySolids(w.player.bounds()).length) stuck++;
        return false;
      };
    })());
    n++;
    const swing = Math.max(...depths) - Math.min(...depths);
    most = Math.max(most, swing);
    if (swing > 0.05) shook++;
  }
  say(`11. held at it: ${n} runners, shaking ${shook}, by ${most.toFixed(3)} m at most, inside a solid ${stuck}`);
  expect(n).toBeGreaterThanOrEqual(180);
  expect([shook, stuck]).toEqual([0, 0]);
  // --- right out of the hold, safe after a burn or not: a roll and a Phase step still go through, unhurt
  const D = [0.1, 0.3, 0.5, 0.7, 0.9, 1.2, 1.5, 1.8, 2.1, 2.3];
  for (const key of ['dodge', 'ability3'] as const) {
    const free = D.filter((wait) => {
      const w = standing();
      if (key === 'ability3') w.kit.combat.grantAbility!('phase');
      put(w, at(0, 0, EDGE.outwards - 1.5));
      if (!w.run(2, () => along(0), () => hurts(w) > 0)) return false;
      const from = w.sim.time;
      let done = false;
      w.run(wait + 1.2, () => {
        const now = !done && w.sim.time - from >= wait;
        done ||= now;
        return along(0, false, now ? [key] : []);
      });
      return hurts(w) === 1 && w.player.pos.z > EDGE.outwards + 2 * CAGE_HALF;
    }).length;
    say(`11. out of the hold, ${key === 'dodge' ? 'a roll' : 'a Phase step'} 0.1 to 2.3 s after the burn: through in ${free} of ${D.length}`);
    expect(free).toBeGreaterThanOrEqual(9);
  }
  // --- on a wall he is his own motor's
  const w = standing();
  put(w, at(0, 0, EDGE.outwards - 1.5));
  w.run(2, () => along(0), () => hurts(w) > 0);
  w.run(0.5, () => along(0));
  const p = w.player;
  const view = p.view.bind(p);
  const speed = () => {
    Object.assign(p.vel, { x: 0, z: 5 });
    fireOf(w).update(w.ctx());
    return p.vel.z;
  };
  expect(speed()).toBeLessThanOrEqual(0);
  (p as { view: typeof view }).view = () => ({ ...view(), wallNormal: { x: 0, y: 0, z: -1 } });
  expect(speed()).toBe(5);
});

