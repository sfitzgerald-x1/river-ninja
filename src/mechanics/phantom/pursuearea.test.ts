// A PURSUIT TIED TO AN AREA (`EnemySpawn.ambush.pursueArea`; the Mechanics Lead): one white guards a clearing, a path with a bend leads
// to a camp; he chases the player all the way into it and never past its fence. The area is two boxes: the clearing with its path, and
// the camp. Every row says what it would show without the rule; where that can be run (the field left out), the row runs it too.
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn, type InputState, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, forwardFromYaw, rightFromYaw, Rng, type Box3, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createArcher } from '../archer';
import { createBandit } from '../bandit';
import { fighterBot, GameEye, onLaunch, senseFor, viewOf } from '../combat/fighter';
import { createNinja } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { clearPath } from '../shared/hitbox';
import { byClass } from '../shared/enemy';
import { StubPlayer, stubShuriken } from '../shared/testing/stubs';
import { arrivalRank, CHEST, WHITE_ARRIVAL } from './appear';
import { traceOf } from './huntkit';
import { createPhantom } from './index';
import { PHANTOM_AI, pursuitAuthoringErrors } from './phantom';
import { at, flatLevel, setup, setupReal, solid, spawn } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
afterEach(() => void Object.assign(WHITE_ARRIVAL, { inView: false, courts: false, marks: 0, onScreen: 0, fallbacks: 0, strikes: new Map(), kept: { lost: 0, waited: 0, noSpot: 0, leaves: 0 } }));

// ---------------------------------------------------------------- the ground
/** the clearing with its path, and the camp: they overlap by 4 m, and their union has an inner corner at (9, -18), at the bend */
const CLEARING = box3(-9, -1, -50, 9, 8, -14), CAMP = box3(-9, -1, -18, 40, 8, 24), AREA = [CLEARING, CAMP];
const LANE = [at(0, 0, -42), at(0, 0, -12), at(24, 0, -6), at(24, 0, 14)];
const TRIGGER = at(0, 0, -42), POST = at(0, 0, -36);
const inside = (p: { x: number; z: number }, boxes: Box3[] = AREA, eps = 1e-6) => boxes.some((b) => p.x >= b.min.x - eps && p.x <= b.max.x + eps && p.z >= b.min.z - eps && p.z <= b.max.z + eps);
const white = (area: Box3[] | null = AREA, o: { id?: number; g?: number; post?: Vec3; ambush?: B } = {}): EnemySpawn =>
  spawn(o.id ?? 101, o.post ?? POST, Math.PI, 'phantom', { groupId: o.g ?? 1, ambush: { at: TRIGGER, radius: 4, pursue: true, pursuePath: 'lane', ...(area ? { pursueArea: area } : {}), ...o.ambush } });
/** the flat field with its paths and its AUTHORED spawns (the runtime judges a pursuit from them) */
const ground = (spawns: EnemySpawn[], extra: Partial<Level> = {}): Level => {
  const l = flatLevel();
  return {
    ...l,
    paths: [
      { id: 'lane', points: LANE, width: 3, surface: 'earth' },
      { id: 'other', points: [at(-40, 0, 20), at(-40, 0, 44)], width: 3, surface: 'earth' },
    ],
    ...extra,
    spawns: { ...l.spawns, enemies: spawns },
  };
};
const START = at(0, 0, -48); // (in the clearing, 6 m from the trigger's centre)
const rig = (spawns: EnemySpawn[] = [white()], start = START, extra: Partial<Level> = {}) => {
  const w = setup(spawns, start, ground(spawns, extra), 0) as B;
  w.run(0.3);
  return w;
};

// ---------------------------------------------------------------- the player, led by hand
type Way = (t: number) => Vec3;
/** along a line of points at `speed`, then he stands at its end */
function along(pts: Vec3[], speed: number): Way {
  return (t) => {
    let left = t * speed;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      if (left <= d) return at(a.x + ((b.x - a.x) * left) / (d || 1), a.y + ((b.y - a.y) * left) / (d || 1), a.z + ((b.z - a.z) * left) / (d || 1));
      left -= d;
    }
    return { ...pts[pts.length - 1] };
  };
}
const lengthOf = (pts: Vec3[]) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.y - pts[i].y, p.z - pts[i].z), 0);
/** Leads the stub player for `s` seconds (alive all the while: his hearts are filled up again on every step). */
function lead(w: B, way: Way, s: number, o: { each?: (k: number) => void; input?: (q: Vec3) => InputState } = {}) {
  for (let k = 0; k < Math.round(s * 60); k++) {
    const q = way(k / 60), n = way((k + 1) / 60);
    w.player.health.hp = w.player.health.max;
    Object.assign(w.player.pos, q);
    Object.assign(w.player.vel, { x: (n.x - q.x) * 60, y: 0, z: (n.z - q.z) * 60 });
    w.step(o.input?.(q));
    o.each?.(k);
  }
}
const stay = (x: number, z: number, y = 0): Way => () => at(x, y, z);
/** his camera behind him, looking where he runs (standing: north), as the game's */
const behind = (w: B) => (q: Vec3): InputState => {
  const v = w.player.vel, a = Math.atan2(v.x, v.z), inp = scriptedInput([], [], [], a);
  inp.cameraPos = at(q.x - Math.sin(a) * 6.3, q.y + 2.6, q.z - Math.cos(a) * 6.3);
  inp.aimDir = at(Math.sin(a) * 0.99, -0.15, Math.cos(a) * 0.99);
  return inp;
};
/** one throw of his: `from`: where it was let go (nothing in the game says so on a hit yet; without it, where he stands counts) */
const throwAt = (w: B, h: B, damage: number, from?: Vec3): boolean =>
  deliverHit(w.ctx(), h, { ...makeHit(w.player, h, { kind: 'shuriken', damage, poiseDamage: 0, heavy: false, knockback: 0 }), ...(from ? { thrownFrom: from } : {}) } as B).applied;
/** hits on him by `h` from sim time `t0` on */
const cuts = (w: B, h: B, t0 = 0): number => w.events('hit', (e: B) => e.attackerId === h.id && e.targetId === w.player.id).filter((e: B) => e.time >= t0).length;
const springs = (w: B, g = 1): number => w.events('ambush', (e: B) => e.groupId === g).length;
const median = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];

describe('a pursuit tied to an area (ambush.pursueArea)', () => {
  // (a rule that leaked — a goal drawn into boxes that are not there, a clock run for a group without the field — would show a first
  // difference here. What this row can NOT show is a change to every group alike: for that its hash is printed; the same row run on the
  // commit before must print the same one for "no field")
  it('a. no field, the field on another group, a wrong field: 60 s of a running pursuit are the same step for step', () => {
    const OTHER = box3(-50, -1, 10, -30, 8, 50);
    const run = (mine: Box3[] | null, his: Box3[] | null) => {
      const two = spawn(201, at(-40, 0, 40), Math.PI, 'phantom', { groupId: 2, ambush: { at: at(-40, 0, 30), radius: 4, pursue: true, pursuePath: 'other', ...(his ? { pursueArea: his } : {}) } });
      const w = rig([white(mine), two]), h = w.phantoms[0], frames: string[] = [];
      const loop = [START, ...LANE, at(36, 0, 14), at(36, 0, 0), at(24, 0, 14)], T = lengthOf(loop) / 7;
      let pursued = 0;
      const go = along(loop, 7);
      // (he runs into the camp, then walks round in it, and hurts the white a little every 7 s)
      lead(w, (t) => (t < T ? go(t) : at(24 + Math.sin((t - T) * 0.8) * 5, 0, 14 - (1 - Math.cos((t - T) * 0.8)) * 5)), 60, {
        each: (k) => {
          if (k % 420 === 419) throwAt(w, h, 1);
          if (h.pursuingNow) pursued++;
          frames.push(`${traceOf([h])}|${h.seq}`);
        },
      });
      return { frames, log: JSON.stringify(w.log), pursued: pursued / 60, cuts: cuts(w, h) };
    };
    const none = run(null, null), other = run(null, [OTHER]), wrong = run([CLEARING, { min: at(40, -1, -18), max: at(-9, 8, 24) }], null);
    const hash = [...none.frames.join('\n'), ...none.log].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) | 0, 7);
    const first = (r: typeof none) => none.frames.findIndex((f, i) => f !== r.frames[i]);
    console.log(`[area] a. no field: pursued ${none.pursued.toFixed(1)} s, ${none.cuts} cuts, hash ${hash}; first difference with the field on another group ${first(other)}, with a wrong field ${first(wrong)}`);
    expect(none.pursued).toBeGreaterThan(50);
    expect(none.cuts).toBeGreaterThan(0);
    expect(first(other)).toBe(-1);
    expect(other.log).toBe(none.log);
    expect(first(wrong)).toBe(-1);
    expect(wrong.log).toBe(none.log);
  }, 300_000);

  // (without the rule: 42 m east is 18 m from the path, inside the 25 m corridor: 3 s out would end nothing, and an end would send him
  // home with the health he has)
  for (const inView of [false, true])
  it(`b. he runs from the clearing into the camp and stays: struck there; 2 s out and back: it goes on; 3 s out: over, home, whole (inView ${inView})`, () => {
    WHITE_ARRIVAL.inView = inView;
    const w = rig(), h = w.phantoms[0], way = [START, ...LANE, at(38, 0, 8)], input = behind(w);
    lead(w, along(way, 8.5), lengthOf(way) / 8.5, { input });
    const t0 = w.sim.time;
    lead(w, stay(38, 8), 12, { input });
    const inCamp = cuts(w, h, t0);
    lead(w, stay(42, 8), 2, { input });
    const after2 = h.pursuingNow, t1 = w.sim.time;
    lead(w, stay(38, 8), 11, { input }); // (its 10 s window is empty again)
    const again = cuts(w, h, t1);
    let hurt = false;
    lead(w, stay(38, 8), 12, { input, each: () => void (hurt ||= throwAt(w, h, 5)) });
    const low = h.health.hp;
    lead(w, stay(42, 8), 2.9, { input });
    const at29 = h.pursuingNow;
    lead(w, stay(42, 8), 0.3, { input });
    const over = !h.pursuingNow, whole = h.health.hp;
    lead(w, stay(42, 8), 2, { input });
    console.log(`[area] b (inView ${inView}). in the camp ${inCamp} cuts in 12 s; 2 s out: ${after2 ? 'goes on' : 'over'}, ${again} cuts after; hurt to ${low}; out 2.9 s ${at29 ? 'on' : 'over'}, 3.2 s ${over ? 'over' : 'on'}, health ${whole}, ${h.awareness()} at (${h.pos.x.toFixed(1)}, ${h.pos.z.toFixed(1)})`);
    expect(inCamp).toBeGreaterThan(0);
    expect(after2).toBe(true);
    expect(again).toBeGreaterThan(0);
    expect(low).toBeLessThan(h.health.max);
    expect(at29).toBe(true);
    expect(over).toBe(true);
    expect(whole).toBe(h.health.max);
    expect(h.awareness()).toBe('unaware');
    expect(Math.hypot(h.pos.x - POST.x, h.pos.z - POST.z)).toBeLessThan(0.1);
  }, 120_000);

  // (without the rule: the same runs with the field left out, below: places outside, beside a runner who keeps to the edge)
  it('c. 20 runs round the bend and along the edge: no arrival, no landing, no step of it outside', () => {
    const run = (seed: number, area: Box3[] | null) => {
      WHITE_ARRIVAL.inView = seed % 2 === 1;
      const r = new Rng(seed), e = r.range(0.2, 1.2), speed = r.range(6, 12.5);
      // round the inner corner (9, -18), along the camp's south, east and north edges, and back
      const loop = [START, at(0, 0, -42), at(9 - e, 0, -30), at(9 - e, 0, -18 + e), at(40 - e, 0, -18 + e), at(40 - e, 0, 24 - e), at(0, 0, 24 - e), at(-9 + e, 0, 0), at(-9 + e, 0, -30), START];
      const w = rig([white(area)]), h = w.phantoms[0], out = { arrivals: 0, landings: 0, steps: 0 };
      let arrivals = 0, landings = 0, was = 'none';
      w.sim.events.on('teleport', (ev: B) => {
        if (ev.phase !== 'appear' || ev.actorId !== h.id) return;
        arrivals++;
        if (!inside(ev.to)) out.arrivals++;
      });
      const go = along(loop, speed), T = lengthOf(loop) / speed;
      lead(w, (t) => go(t % T), 45, {
        input: behind(w),
        each: () => {
          if (was === 'leap' && h.seq !== 'leap') {
            landings++;
            if (!inside(h.pos)) out.landings++;
          }
          was = h.seq;
          if (h.seq !== 'gone' && h.seq !== 'limbo' && !inside(h.pos)) out.steps++;
        },
      });
      return { arrivals, landings, out };
    };
    const seeds = Array.from({ length: 20 }, (_, i) => i + 1);
    const sum = (l: ReturnType<typeof run>[]) => l.reduce((s, r) => ({ arrivals: s.arrivals + r.arrivals, landings: s.landings + r.landings, outA: s.outA + r.out.arrivals, outL: s.outL + r.out.landings, outS: s.outS + r.out.steps }), { arrivals: 0, landings: 0, outA: 0, outL: 0, outS: 0 });
    const on = sum(seeds.map((s) => run(s, AREA))), off = sum(seeds.map((s) => run(s, null)));
    const say = (x: typeof on) => `${x.arrivals} arrivals (${x.outA} outside), ${x.landings} landings (${x.outL}), ${x.outS} steps outside`;
    console.log(`[area] c. with the area: ${say(on)}; without: ${say(off)}`);
    expect(on.arrivals).toBeGreaterThan(20);
    expect(on.landings).toBeGreaterThan(20);
    expect([on.outA, on.outL, on.outS]).toEqual([0, 0, 0]);
    expect(off.outA + off.outL).toBeGreaterThan(0); // (or the runs never come near enough to the edge to say anything)
  }, 600_000);

  // (without the rule his hit wakes a leashed ambush: the second run)
  it('d. hit as it waits, from inside: the pursuit starts; without the field, a leashed ambush; a throw is judged by where it was let go', () => {
    const run = (area: Box3[] | null, stand: Vec3, from?: Vec3) => {
      const w = rig([white(area)], stand), h = w.phantoms[0], hit = throwAt(w, h, 4, from);
      lead(w, stay(stand.x, stand.z), 0.2);
      return { hit, pursues: h.pursuingNow as boolean, woke: h.awareness() !== 'unaware', springs: springs(w), hp: h.health.max - h.health.hp };
    };
    const OUT = at(-11, 0, -40);
    const r = { inside: run(AREA, START), noField: run(null, START), letGoInside: run(AREA, OUT, START), letGoOutside: run(AREA, START, OUT) };
    const say = (x: ReturnType<typeof run>) => (x.pursues ? 'pursuit' : x.woke ? 'leashed ambush' : 'waits');
    console.log(`[area] d. ${Object.entries(r).map(([k, x]) => `${k}: ${say(x)} (${x.springs} cue)`).join(', ')}`);
    expect(Object.values(r).every((x) => x.hit)).toBe(true);
    expect(say(r.inside)).toBe('pursuit');
    expect(r.inside.springs).toBe(1);
    expect(say(r.noField)).toBe('leashed ambush');
    expect(say(r.letGoInside)).toBe('pursuit');
    expect(say(r.letGoOutside)).toBe('waits');
    expect(r.letGoOutside.springs).toBe(0);
  });

  // (without the rule the first throw at the one that waits wakes a leashed ambush, and either is thrown at until it is dead or gone:
  // the run without the field is printed)
  it('e. 60 s of throwing from outside, at the one that waits and at the one that fights: ONE hit, and it stays away as long as he is outside; no pursuit started', () => {
    const OUT = at(-13, 0, -38), DMG = 8;
    const run = (area: Box3[] | null, fighting: boolean) => {
      // (`guardOnly`, as the guard of a find is: any other waiting white hears him run past, main #644)
      const w = rig([white(area, { ambush: { guardOnly: true } })]), h = w.phantoms[0];
      if (fighting) {
        lead(w, along([START, at(0, 0, -44), at(-8, 0, -40)], 8), 3);
        lead(w, along([at(-8, 0, -40), OUT], 8), 0.7);
      } else lead(w, along([START, at(-8, 0, -44), OUT], 8), 2.5);
      const woken = springs(w);
      let hits = 0, low = h.health.hp;
      lead(w, stay(OUT.x, OUT.z), 60, {
        each: (k) => {
          if (k % 15 === 0 && !h.dead && throwAt(w, h, DMG)) hits++;
          low = Math.min(low, h.health.hp);
        },
      });
      const gone = h.view().untargetable as boolean, wakes = springs(w) - woken;
      // (inside again: the one that waited is back at its post, hidden and whole)
      lead(w, stay(-8, -44), 0.2);
      return { woken, hits, low, gone, max: h.health.max as number, dead: h.dead as boolean, started: wakes, back: !h.view().untargetable && h.awareness() === 'unaware', hp: h.health.hp as number };
    };
    const rows = { waits: run(AREA, false), fights: run(AREA, true), 'waits, no field': run(null, false), 'fights, no field': run(null, true) };
    console.log(`[area] e. ${Object.entries(rows).map(([k, r]) => `${k}: ${r.hits} hits, lowest ${r.low} of ${r.max}${r.dead ? ', DEAD' : ''}, ${r.started} started`).join('; ')}`);
    expect(rows.waits.woken).toBe(0);
    expect(rows.fights.woken).toBe(1);
    for (const r of [rows.waits, rows.fights]) {
      expect(r.low).toBe(r.max - DMG);
      expect(r.gone, 'away to the end').toBe(true);
      expect(r.dead).toBe(false);
      expect(r.started).toBe(0);
    }
    expect(rows.waits.hits).toBe(1);
    expect([rows.waits.back, rows.waits.hp], 'he is inside: at its post, whole').toEqual([true, rows.waits.max]);
  }, 120_000);

  // (without the rule he is struck only by a strike that opens in his picture: in the ten runs where no place in it is ever free, never;
  // and one let through without its warning would be counted silent)
  it('f. his camera turned away from it from the clearing to the camp, 20 exits: struck in 16 or more, and every strike seen or warned of', () => {
    WHITE_ARRIVAL.inView = true;
    const run = (seed: number, noneInView: boolean) => {
      const r = new Rng(seed), speed = r.range(6.5, 12.5), side = r.range(-1.2, 1.2), way = [START, ...LANE].map((p) => at(p.x + side, 0, p.z));
      const w = rig(), h = w.phantoms[0], strikes: { k: number; seen: boolean }[] = [], said: boolean[] = [], seq: string[] = [];
      let a = 0, k = 0, inp = scriptedInput(), tOut = Infinity; // (tOut: when he is 12 m from the trigger's centre, on the path)
      const seen = (q: Vec3) => arrivalRank(w.sim.context(inp, FIXED_DT), w.player, q) !== null;
      // (the stub player publishes no camera: without this the white would go by his body, which looks north all the while)
      w.player.camera = () => ({ pos: { ...inp.cameraPos }, yaw: inp.cameraYaw });
      if (noneInView) {
        // (where it may ARRIVE only: its landing beside him is asked of appearFilter, and stays free)
        const own = h.placeFilter.bind(h);
        h.placeFilter = (...x: B[]) => ((g) => (q: Vec3) => g(q) && !seen(q))(own(...x));
      }
      w.sim.events.on('enemyTelegraph', (e: B) => void (e.enemyId === h.id && strikes.push({ k, seen: seen(e.pos) })));
      lead(w, along(way, speed), lengthOf(way) / speed + 10, {
        input: (q) => {
          // away from where it is (gone: from where it was), at 6 rad/s at most
          const want = Math.atan2(q.x - h.pos.x, q.z - h.pos.z), d = Math.atan2(Math.sin(want - a), Math.cos(want - a));
          a += Math.max(-0.1, Math.min(0.1, d));
          inp = scriptedInput([], [], [], a);
          inp.cameraPos = at(q.x - Math.sin(a) * 6.3, q.y + 2.6, q.z - Math.cos(a) * 6.3);
          inp.aimDir = at(Math.sin(a) * 0.99, -0.15, Math.cos(a) * 0.99);
          return inp;
        },
        each: () => {
          said.push(h.view().arrivesInView === true);
          seq.push(h.seq);
          if (tOut === Infinity && Math.hypot(w.player.pos.x - TRIGGER.x, w.player.pos.z - TRIGGER.z) > 12) tOut = w.sim.time;
          k++;
        },
      });
      let warned = 0, silent = 0;
      for (const s of strikes) {
        let end = s.k;
        while (end < seq.length && ['tell', 'leap', 'recover'].includes(seq[end])) end++;
        // (said from the step before its first warning until it is over)
        const told = s.k > 0 && said.slice(s.k - 1, end).every((v) => !v);
        if (!s.seen && told) warned++;
        if (!s.seen && !told) silent++;
      }
      return { struck: cuts(w, h) > 0, later: cuts(w, h, tOut) > 0, strikes: strikes.length, warned, silent };
    };
    const rows = Array.from({ length: 20 }, (_, i) => run(i + 1, i % 2 === 1));
    const struck = rows.filter((x) => x.struck).length, n = (k: 'strikes' | 'warned' | 'silent') => rows.reduce((s, x) => s + x[k], 0);
    console.log(`[area] f. struck in ${struck} of 20, on the path or in the camp in ${rows.filter((x) => x.later).length} (${rows.filter((x, i) => i % 2 === 1 && x.struck).length} of the 10 with no place in his picture); ${n('strikes')} strikes, ${n('warned')} out of his picture and warned of, ${n('silent')} silent`);
    expect(struck).toBeGreaterThanOrEqual(16);
    expect(n('warned')).toBeGreaterThan(0);
    expect(n('silent')).toBe(0);
  }, 600_000);

  // ---------------------------------------------------------------- fights of the real player (g, k)
  interface Bout { won: boolean; hearts: number; outside: number; thrown: number; fights: number }
  /** 60 s, or until one is dead. He fights as `fighterBot` does (sword and roll). `edge`: he steps `out` m over the west edge and back,
   *  every `period` s; `throws`: once each time he is out he throws. An end of the pursuit does not end his bout: he goes back to the
   *  trigger and begins the next. */
  function bout(seed: number, edge?: { out: number; period: number; throws?: boolean }): Bout {
    WHITE_ARRIVAL.inView = true; // (as the game will run it; put back after each row)
    const r = new Rng(seed * 31 + 7), s = white(AREA, { id: 101 + seed * 10 }), start = at(r.range(-1.5, 1.5), 0, -42 + r.range(-1.5, 1.5));
    const w = setupReal([s], start, ground([s]), 0) as B, p = w.player, h = w.phantoms[0], foes = [h];
    const eye = new GameEye(w.sim.physics, p, 0), bot = fighterBot({ eye, seed, physics: w.sim.physics, view: viewOf(foes), notice: onLaunch });
    let seen = 0, died = false, outside = 0, thrown = 0, threwIn = -1, steps = 0;
    w.sim.events.on('playerDied', () => void (died = true));
    const full = p.hp();
    for (; steps < 3600 && !died && !h.dead; steps++) {
      const t = steps / 60, waits = h.awareness() === 'unaware';
      // (one that waits is no foe: he must not cut it down unseen)
      const sense = senseFor(w.sim, p, waits ? [] : foes, w.log.slice(seen));
      seen = w.log.length;
      const own = bot.decide(sense);
      let inp = own;
      // (met again it lies in wait until he has left the trigger by 1 m: out of it to the south, and in again)
      const go = waits ? (springs(w) === 0 || Math.floor(t / 1.5) % 2 ? TRIGGER : at(0, 0, -48.5)) : null;
      if (go || (edge && !own?.pressed.dodge)) {
        inp ??= scriptedInput([], [], [], eye.cam.yaw);
        const half = edge ? Math.floor(t / (edge.period / 2)) : 0, isOut = half % 2 === 1;
        const to = go ?? at(isOut ? -9 - edge!.out : -8.5, 0, -40);
        const dx = to.x - p.pos.x, dz = to.z - p.pos.z, l = Math.hypot(dx, dz), m = Math.min(1, l / 0.3) / (l || 1), f = forwardFromYaw(inp.cameraYaw), q = rightFromYaw(inp.cameraYaw);
        inp.move = { x: (dx * q.x + dz * q.z) * m, y: (dx * f.x + dz * f.z) * m };
        for (const k of ['forward', 'back', 'left', 'right'] as const) inp.down[k] = false;
        if (edge?.throws && !go && isOut && half !== threwIn && !inside(p.pos) && sense.enemies.length) {
          const aim = sense.aim(sense.chest(sense.enemies[0]), [], ['throw']);
          // (the same step over the edge, seen from the camera that aims)
          const f2 = forwardFromYaw(aim.cameraYaw), q2 = rightFromYaw(aim.cameraYaw);
          aim.move = { x: (dx * q2.x + dz * q2.z) * m, y: (dx * f2.x + dz * f2.z) * m };
          inp = aim;
          threwIn = half;
          thrown++;
        }
      }
      if (!inside(p.pos)) outside++;
      w.step(eye.see(inp));
    }
    return { won: h.dead, hearts: died ? full : full - p.hp(), outside: outside / Math.max(1, steps), thrown, fights: springs(w) };
  }
  let clearing: Bout[] | null = null;
  const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
  /** the measure for g and k: the same player, in the clearing */
  const inClearing = () => (clearing ??= SEEDS.map((s) => bout(s)));
  const sayBouts = (l: Bout[]) => `${l.filter((b) => b.won).length} of ${l.length} won, median ${median(l.map((b) => b.hearts))} hearts lost, ${median(l.map((b) => b.fights))} fights, ${(median(l.map((b) => b.outside)) * 100).toFixed(0)}% of it outside`;

  // (without the rule the white follows him over the edge and is cut there; with the end by the area alone, a white sent home and met
  // again half dead would lose more often)
  it('g. a dancer at the edge (0.3 m out for 0.6 s, in and out), 20 bouts: no more wins and no fewer hearts lost than in the clearing', () => {
    const fair = inClearing(), dance = SEEDS.map((s) => bout(s, { out: 0.3, period: 1.2 }));
    console.log(`[area] g. in the clearing: ${sayBouts(fair)}; at the edge: ${sayBouts(dance)}`);
    expect(median(dance.map((b) => b.outside))).toBeGreaterThan(0.1); // (he does step out)
    expect(fair.filter((b) => b.won).length, 'the measure: he does win in the clearing').toBeGreaterThan(0);
    expect(dance.filter((b) => b.won).length).toBeLessThanOrEqual(fair.filter((b) => b.won).length);
    expect(median(dance.map((b) => b.hearts))).toBeGreaterThanOrEqual(median(fair.map((b) => b.hearts)));
  }, 900_000);

  // (without the rule: 47 m from its post a phased-out white is called home by its 30 m post distance, and it goes home hurt; one that
  // stood in his line with no answer would be hit by every throw)
  it('h. on a platform 12 m up with no place for it: he can hurt it at most once from there, over after 10 s, home, whole', () => {
    const w = rig([white()], START, { solids: [solid(box3(23.4, 0, 7.4, 24.6, 12, 8.6))] }), h = w.phantoms[0];
    const way = [START, at(0, 0, -12), at(20, 0, -6), at(22.5, 0, 8)];
    lead(w, along(way, 8.5), lengthOf(way) / 8.5);
    let hurt = false;
    lead(w, stay(22.5, 8), 12, { each: () => void (hurt ||= throwAt(w, h, 5)) });
    const low = h.health.hp, before = h.pursuingNow;
    const climb = [at(22.5, 0, 8), at(22.5, 12.05, 8), at(24, 12.05, 8)], T = lengthOf(climb) / 8;
    lead(w, along(climb, 8), T);
    let over = -1, untargetable = 0, tried = 0, hits = 0;
    // (he walks round close to the edge, and still has no line: it waits at the platform's foot, 1.5 m from the middle, where the platform
    //  hides it. So this row shows the end after 10 s and the whole health, not what a free line would do: that is noFreeKills' own rows)
    lead(w, (t) => at(24 + Math.cos(t * 2) * 0.45, 12.01, 8 + Math.sin(t * 2) * 0.45), 20, {
      each: (k) => {
        if (over < 0 && !h.pursuingNow) over = k / 60;
        if (over >= 0) return;
        if (h.view().untargetable) untargetable++;
        // (four throws a second, whenever the line from his chest to its body is free)
        const p = w.player.pos;
        if (k % 15 || !clearPath(w.ctx(), at(p.x, p.y + CHEST, p.z), h.bounds())) return;
        tried++;
        if (throwAt(w, h, 5)) hits++;
      },
    });
    console.log(`[area] h. hurt to ${low}; on top: ${tried} throws with a free line, ${hits} hits; untargetable for ${(untargetable / 60).toFixed(1)} s, over after ${over < 0 ? 'never' : over.toFixed(1)} s, health ${h.health.hp}, ${h.awareness()}`);
    expect(before).toBe(true);
    expect(low).toBeLessThan(h.health.max);
    expect(hits).toBeLessThanOrEqual(1);
    // (10 s from its first search that finds nothing: that may be a little before he stands on top, or a cooldown after)
    expect(over).toBeGreaterThan(8);
    expect(over).toBeLessThan(15);
    expect(h.health.hp).toBe(h.health.max);
    expect(h.awareness()).toBe('unaware');
    expect(Math.hypot(h.pos.x - POST.x, h.pos.z - POST.z)).toBeLessThan(0.1);
  }, 120_000);

  // (without the rule: no error for any of these)
  it('i. the validator: each wrong use reported and ignored at run time, a right one not', () => {
    const two = (a: Box3[] | null, b: Box3[] | null) => [white(a), white(b, { id: 102, post: at(3, 0, -36) })];
    const GAP = [box3(-9, -1, -50, 9, 8, -14), box3(-9, -1, -13.5, 40, 8, 24)];
    const cases: [string, EnemySpawn[], string | null][] = [
      ['right', [white()], null],
      ['right, two members', two(AREA, [CAMP, CLEARING]), null],
      ['no field', [white(null)], null],
      ['boxes that only touch', [white([box3(-9, -1, -50, 9, 8, -14), box3(-9, -1, -14, 40, 8, 24)])], null],
      ['without pursue', [white(AREA, { ambush: { pursue: undefined } })], 'does not pursue'],
      ['different boxes', two(AREA, [CLEARING, box3(-9, -1, -18, 41, 8, 24)]), 'do not all name the same'],
      ['one member without', two(AREA, null), 'do not all name the same'],
      ['empty', [white([])], 'empty pursueArea'],
      ['min above max', [white([...AREA, { min: at(5, 0, 5), max: at(4, 1, 6) }])], 'min above max'],
      ['post outside', [white(AREA, { post: at(-12, 0, -40) })], 'the post of'],
      ['trigger outside', [white(AREA, { ambush: { at: at(-10, 0, -40) } })], 'the trigger centre of'],
      ['path leaves it', [white([CLEARING, box3(-9, -1, -18, 20, 8, 24)])], 'leaves the pursueArea'],
      ['0.5 m gap on the path', [white(GAP)], 'leaves the pursueArea'],
    ];
    const said = cases.map(([name, spawns, want]) => {
      const errors = pursuitAuthoringErrors(ground(spawns)), w = rig(spawns);
      lead(w, stay(START.x, START.z), 0.1);
      return { name, want, errors, ignored: (w.phantoms as B[]).every((h) => h.area === null) };
    });
    console.log(`[area] i. ${said.map((s) => `${s.name}: ${s.errors.length ? s.errors.join(' / ') : 'nothing'}`).join('; ')}`);
    for (const s of said) {
      if (s.want === null) expect(s.errors, s.name).toEqual([]);
      else expect(s.errors.some((e) => e.includes(s.want!)), `${s.name}: ${s.errors.join(' / ')}`).toBe(true);
      expect(s.ignored, s.name).toBe(s.want !== null || s.name === 'no field');
    }
    // (the joins of a line of several paths count too: a gap between one path's end and the next one's start)
    const lvl = ground([white([box3(-9, -1, -50, 9, 8, -20), box3(-9, -1, -10, 40, 8, 24)], { ambush: { pursuePath: ['one', 'two'] } })]);
    lvl.paths = [{ id: 'one', points: [at(0, 0, -42), at(0, 0, -21)], width: 3, surface: 'earth' }, { id: 'two', points: [at(0, 0, -9), at(0, 0, 10)], width: 3, surface: 'earth' }];
    expect(pursuitAuthoringErrors(lvl).some((e) => e.includes('leaves the pursueArea'))).toBe(true);
  });

  // (without the rule, or with one that spoke to other groups: the white stays behind at the bend, or the camp's own begin fewer strikes
  // because a slot, a token or a let-go of his reaches them)
  it('j. the camp awake: the white strikes in it for 20 s, the bandits and the archer begin as many attacks as without him, nobody lets go', () => {
    // one group, as in the real camp: since #895 an archer doesn't shoot at somebody who is fighting another group
    const CAMPERS: EnemySpawn[] = [
      spawn(301, at(18, 0, 14), Math.PI, 'bandit', { groupId: 21 }),
      spawn(302, at(30, 0, 14), Math.PI, 'bandit', { groupId: 21 }),
      spawn(303, at(24, 0, 20), Math.PI, 'bandit', { groupId: 21 }),
      spawn(304, at(35, 0, 20), Math.PI, 'archer', { groupId: 21 }),
    ];
    const make = byClass({ blade: createNinja, phantom: createPhantom, bandit: createBandit, archer: createArcher });
    const run = (withHim: boolean) => {
      const spawns = [...(withHim ? [white()] : []), ...CAMPERS], sim = new Sim(ground(spawns)), log: B[] = [];
      sim.events.onAny((type, p) => log.push({ type, p, time: sim.time }));
      const player = new StubPlayer({ spawn: START, yaw: 0 });
      sim.add(player);
      const all = spawns.map((s) => make(s, sim.level, { shuriken: stubShuriken })) as B[];
      for (const a of all) sim.add(a);
      const h = withHim ? all[0] : null, camp = withHim ? all.slice(1) : all;
      const w = { sim, player, step: (i: InputState = scriptedInput()) => sim.step(i, FIXED_DT), events: (t: string, f: (p: B) => boolean) => log.filter((e) => e.type === t && f(e.p)) };
      const way = [START, at(0, 0, -12), at(24, 0, -6), at(24, 0, 10)];
      lead(w, along(way, 8.5), lengthOf(way) / 8.5);
      for (const a of camp) a.notice(sim.context(scriptedInput(), FIXED_DT), { ...player.pos }, 'group');
      const t0 = sim.time;
      let held = 0;
      lead(w, (t) => at(24 + Math.sin(t) * 1.5, 0, 10 + (1 - Math.cos(t)) * 1.5), 20, { each: () => void (h?.pursuingNow && held++) });
      const begun = camp.map((a) => w.events('enemyTelegraph', (e) => e.enemyId === a.id).filter((e) => e.time >= t0).length);
      return { begun, total: begun.reduce((s, n) => s + n, 0), awake: camp.filter((a) => a.awareness() === 'alert').length, held: held / 60, cuts: h ? cuts(w, h, t0) : 0 };
    };
    const alone = run(false), both = run(true);
    console.log(`[area] j. with him: ${both.begun.join(' + ')} attacks begun, ${both.awake} of 4 awake at the end, he strikes ${both.cuts} times and pursues ${both.held.toFixed(1)} s; without him: ${alone.begun.join(' + ')}, ${alone.awake} awake`);
    expect(both.cuts).toBeGreaterThan(0);
    expect(both.held).toBeCloseTo(20, 5);
    expect(alone.total).toBeGreaterThan(5);
    expect(both.begun.every((n) => n > 0)).toBe(true);
    expect(Math.abs(both.total - alone.total)).toBeLessThanOrEqual(alone.total / 3);
    expect(both.awake).toBeGreaterThanOrEqual(alone.awake);
  }, 120_000);

  // (without the healing at its post three such hits kill the one that waits: it never went home by an end, so nothing else heals it.
  // Counted here by the damage that landed: far more than it has)
  it('k. the trick at the edge while it WAITS: hit from outside, in, out, hit again, for 60 s: it never dies and never wakes', () => {
    const rows = [1, 2, 4].map((cycle) => {
      const w = rig([white()], at(-9.6, 0, -36)), h = w.phantoms[0];
      let hits = 0, threw = -1;
      lead(w, (t) => at(Math.floor(t / (cycle / 2)) % 2 ? -8.4 : -9.6, 0, -36), 60, {
        each: (k) => {
          const half = Math.floor((k + 1) / 60 / (cycle / 2));
          if (half % 2 === 0 && half !== threw && !inside(w.player.pos) && throwAt(w, h, 16)) hits++, (threw = half);
        },
      });
      return { cycle, hits, dealt: hits * 16, dead: h.dead as boolean, springs: springs(w), max: h.health.max as number };
    });
    console.log(`[area] k. it waits: ${rows.map((r) => `${r.cycle} s: ${r.hits} hits (${r.dealt} of ${r.max})${r.dead ? ', DEAD' : ''}, ${r.springs} woken`).join('; ')}`);
    for (const r of rows) {
      expect(r.dealt).toBeGreaterThan(r.max);
      expect(r.dead).toBe(false);
      expect(r.springs).toBe(0);
    }
  }, 120_000);

  // (without the rule he throws from outside at a white that stands there, or is met again each time he steps in, and it adds up)
  it('k. the trick at the edge while it FIGHTS, cycles of 1, 2 and 4 s: he wins no more often than one who fights in the clearing', () => {
    const fair = inClearing(), rows = [1, 2, 4].map((period) => ({ period, l: SEEDS.map((s) => bout(s, { out: 1, period, throws: true })) }));
    console.log(`[area] k. it fights: in the clearing ${sayBouts(fair)}; ${rows.map((r) => `${r.period} s: ${sayBouts(r.l)}, median ${median(r.l.map((b) => b.thrown))} thrown`).join('; ')}`);
    const won = (l: Bout[]) => l.filter((b) => b.won).length;
    expect(won(fair), 'the measure: he does win in the clearing').toBeGreaterThan(0);
    for (const r of rows) {
      expect(median(r.l.map((b) => b.thrown))).toBeGreaterThan(0);
      expect(won(r.l), `${r.period} s`).toBeLessThanOrEqual(won(fair));
    }
  }, 1_800_000);

  // (without "it knows whom it chases" a sprinter is out of its notice at the bend: its strike is called off, its whole cooldown starts
  // again, and only the 5 s clock ends it: about 12 s of peace. In the camp he walks a round of 6 m radius and his camera turns with him:
  // a clock that ran only from its being ready again would let 1.1 + 2.5 s more go by)
  it('l. 20 sprints out of the clearing into the camp: no 7 s without a strike begun or an arrival, in 18 or more', () => {
    WHITE_ARRIVAL.inView = true;
    const run = (seed: number) => {
      const r = new Rng(seed * 13), speed = r.range(8.5, 12.5), side = r.range(-1, 1), way = [START, ...LANE].map((p) => at(p.x + side, 0, p.z)), T = lengthOf(way) / speed;
      const w = rig(), h = w.phantoms[0], marks: number[] = [], input = behind(w);
      // (the stub player publishes no camera: without this the white would go by his body, which looks north all the while)
      let left = NaN, camp = NaN, inCamp = 0, inp = input(START);
      w.player.camera = () => ({ pos: { ...inp.cameraPos }, yaw: inp.cameraYaw });
      w.sim.events.on('enemyTelegraph', (e: B) => void (e.enemyId === h.id && marks.push(w.sim.time)));
      w.sim.events.on('teleport', (e: B) => void (e.phase === 'appear' && e.actorId === h.id && marks.push(w.sim.time)));
      const go = along(way, speed), turn = (t: number) => at(24 + side + Math.sin(t / 3) * 6, 0, 14 - (1 - Math.cos(t / 3)) * 6); // (2 m/s)
      lead(w, (t) => (t < T ? go(t) : turn(t - T)), T + 14, {
        input: (q) => (inp = input(q)),
        each: () => {
          if (Number.isNaN(left) && Math.hypot(w.player.pos.x - TRIGGER.x, w.player.pos.z - TRIGGER.z) > 6) left = w.sim.time;
          if (Number.isNaN(camp) && w.player.pos.z > -14) camp = w.sim.time;
          if (inside(h.pos, [CAMP]) && !h.view().untargetable) inCamp += FIXED_DT;
        },
      });
      const stops = [left, ...marks.filter((t) => t > left), w.sim.time];
      return { gap: Math.max(...stops.slice(1).map((t, i) => t - stops[i])), first: (marks.find((t) => t > camp) ?? Infinity) - camp, inCamp, on: h.pursuingNow as boolean };
    };
    const rows = Array.from({ length: 20 }, (_, i) => run(i + 1)), ok = rows.filter((x) => x.gap <= 7 && x.on).length;
    console.log(`[area] l. no gap over 7 s in ${ok} of 20; longest gap each: ${rows.map((x) => x.gap.toFixed(1)).join(' ')}; first strike or arrival after he is in the camp: ${rows.map((x) => x.first.toFixed(1)).join(' ')} s; the white stands in the camp ${rows.map((x) => x.inCamp.toFixed(0)).join(' ')} s of 14`);
    expect(ok).toBeGreaterThanOrEqual(18);
  }, 300_000);

  // (a pursuer that knew him hidden too would strike one who has earned his quiet)
  it('m. the same 20 with one who hides and sneaks out: it begins no strike once he has been hidden for 2 s, in 18 or more; seen again, it does', () => {
    WHITE_ARRIVAL.inView = true;
    const run = (seed: number) => {
      const r = new Rng(seed * 17), side = r.range(-1, 1), way = [START, ...LANE].map((p) => at(p.x + side, 0, p.z));
      const w = rig(), h = w.phantoms[0], own = w.player.stealth.bind(w.player), tells: number[] = [], input = behind(w), go = along(way, 8.5);
      w.sim.events.on('enemyTelegraph', (e: B) => void (e.enemyId === h.id && tells.push(w.sim.time)));
      lead(w, go, 2.5, { input }); // (out of the clearing)
      const from = w.sim.time, p0 = { ...w.player.pos };
      w.player.stealth = () => ({ ...own(), sneaking: true, hidden: true, noiseRadius: 0 });
      lead(w, along([p0, at(side, 0, -12), at(24 + side, 0, -6), at(24 + side, 0, 14)], 2.5), 20, { input });
      const to = w.sim.time, hidden = tells.filter((t) => t > from + 2 && t <= to).length;
      w.player.stealth = own;
      const p1 = { ...w.player.pos };
      lead(w, stay(p1.x, p1.z), 10, { input });
      return { hidden, seen: tells.filter((t) => t > to).length };
    };
    const rows = Array.from({ length: 20 }, (_, i) => run(i + 1));
    console.log(`[area] m. hidden 20 s: strikes begun ${rows.map((x) => x.hidden).join(' ')}; seen again 10 s: ${rows.map((x) => x.seen).join(' ')}`);
    expect(rows.filter((x) => x.hidden === 0).length).toBeGreaterThanOrEqual(18);
    expect(rows.filter((x) => x.seen > 0).length).toBeGreaterThanOrEqual(18);
  }, 300_000);

  // (without it he comes back to a white each time weaker by one hit)
  it('n. three rounds of hit, shrine, back again: whole at the start of each; after his death it keeps what it has; a barred gate\u2019s court over the area ends nothing', () => {
    const court = { id: 1, bar: [], court: box3(-60, -5, -60, 60, 30, 60), groups: [] }; // (as the maze's toll gate's lies over the real area)
    const run = (area: Box3[] | null) => {
      const w = rig([white(area)], START, { checkpoints: [{ id: 9, pos: at(30, 0, 14), shrine: true, name: 'test shrine' }], barredGates: [court] } as B), h = w.phantoms[0], start: number[] = [], after: number[] = [];
      let chased = true;
      for (let round = 0; round < 3; round++) {
        const back = [{ ...w.player.pos }, at(0, 0, -12), at(0, 0, -30), START];
        lead(w, along(back, 8.5), lengthOf(back) / 8.5 + 0.1);
        lead(w, along([START, TRIGGER], 6), 1.5);
        start.push(h.health.hp);
        let hurt = false;
        for (let k = 0; k < 600 && !hurt; k++) lead(w, stay(0, -42), 1 / 60, { each: () => void (hurt ||= throwAt(w, h, 6)) });
        after.push(h.health.hp);
        lead(w, along([at(0, 0, -42), at(0, 0, -12), at(20, 0, -4)], 8.5), 6.2);
        chased &&= h.pursuingNow;
        lead(w, along([at(20, 0, -4), at(28, 0, 13)], 8.5), 3);
        chased &&= !h.pursuingNow;
      }
      return { start, after, chased, max: h.health.max as number };
    };
    const r = run(AREA), old = run(null);
    // (his death)
    const w = rig(), h = w.phantoms[0];
    lead(w, along([START, TRIGGER], 6), 3);
    let hurt = false;
    lead(w, stay(0, -42), 8, { each: () => void (hurt ||= throwAt(w, h, 6)) });
    const low = h.health.hp;
    w.player.health.hp = 0;
    w.sim.events.emit('playerDied', { pos: { ...w.player.pos } });
    w.run(0.5);
    console.log(`[area] n. at the start of each round ${r.start.join(', ')} of ${r.max}, after his hit ${r.after.join(', ')}; without the field ${old.start.join(', ')}; after his death ${h.health.hp} of ${h.health.max} (was ${low})`);
    expect(r.chased, 'chased as far as the shrine, and no farther, every time').toBe(true);
    expect(r.start).toEqual([r.max, r.max, r.max]);
    expect(r.after.every((x) => x < r.max)).toBe(true);
    expect(old.start[2]).toBeLessThan(old.max);
    expect(low).toBeLessThan(h.health.max);
    expect(h.health.hp).toBe(low);
  }, 120_000);

  // (without it a light throw from a step outside swats away a leap that nothing light may stop)
  it('o. a light hit from outside in its leap: the leap goes on and strikes, then it is gone; a second one meanwhile does nothing; a heavy one stops it', () => {
    const run = (heavy: boolean) => {
      const w = rig(), h = w.phantoms[0], IN = at(-8.5, 0, -40), OUT = at(-9.5, 0, -40), swipes: number[] = [];
      w.sim.events.on('swipe', (e: B) => void (e.ownerId === h.id && swipes.push(w.sim.time)));
      lead(w, along([START, at(0, 0, -44), IN], 8), 3);
      for (let k = 0; k < 1800 && h.seq !== 'leap'; k++) lead(w, stay(IN.x, IN.z), 1 / 60);
      const was = h.seq, t0 = w.sim.time, hp0 = h.health.hp;
      Object.assign(w.player.pos, OUT);
      const hit = (d: number) => deliverHit(w.ctx(), h, { ...makeHit(w.player, h, { kind: 'shuriken', damage: d, poiseDamage: 0, heavy, knockback: 0 }), thrownFrom: OUT } as B).applied as boolean;
      const first = hit(4), second = hit(4), lost = hp0 - h.health.hp;
      lead(w, stay(OUT.x, OUT.z), 1);
      const struck = swipes.some((t) => t >= t0), gone = h.view().untargetable as boolean;
      lead(w, stay(OUT.x, OUT.z), 1);
      lead(w, stay(IN.x, IN.z), 6);
      return { was, first, second, lost, struck, gone, back: h.pursuingNow && !h.dead };
    };
    const light = run(false), hard = run(true);
    console.log(`[area] o. in its leap, from outside: a light hit ${JSON.stringify(light)}; a heavy one ${JSON.stringify(hard)}`);
    expect(light).toEqual({ was: 'leap', first: true, second: false, lost: 4, struck: true, gone: true, back: true });
    expect([hard.was, hard.first, hard.struck, hard.gone]).toEqual(['leap', true, false, true]);
  }, 60_000);

  it('the number: 5 s without a place in his picture', () => {
    expect(PHANTOM_AI.areaBlindAfter).toBe(5);
  });
});
