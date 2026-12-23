// THE GUARD OF A FIND (the Mechanics Lead; `ambush.pursueArea`): the white stands before a hidden shuriken. Whoever takes it wakes him, and
// whoever runs with it finds him ahead, twice before he is out of the camp. The ground is pursuearea.test.ts': the clearing with its lane,
// a bend, the camp. The find lies 1.7 m behind the white's post.
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn, type InputState, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, Rng, type Box3, type Vec3 } from '../../core/math';
import { denseDepth } from '../shared/growth';
import { PHANTOM } from '../shared/tuning';
import { arrivalRank, WHITE_ARRIVAL } from './appear';
import { createPhantom, PHANTOM_AI } from './phantom';
import { at, flatLevel, setup, spawn } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
afterEach(() => void Object.assign(WHITE_ARRIVAL, { inView: false, courts: false, marks: 0, onScreen: 0, fallbacks: 0, strikes: new Map(), kept: { lost: 0, waited: 0, noSpot: 0, leaves: 0 } }));

// ---------------------------------------------------------------- the ground and the player, as in pursuearea.test.ts
const AREA = [box3(-9, -1, -50, 9, 8, -14), box3(-9, -1, -18, 40, 8, 24)];
const LANE = [at(0, 0, -42), at(0, 0, -12), at(24, 0, -6), at(24, 0, 14)];
const TRIGGER = at(0, 0, -42), POST = at(0, 0, -36), START = at(0, 0, -48), FIND = at(0, 0, -34.3);
const white = (area: Box3[] | null = AREA, ambush: B = {}): EnemySpawn =>
  spawn(101, POST, Math.PI, 'phantom', { groupId: 1, ambush: { at: TRIGGER, radius: 4, pursue: true, pursuePath: 'lane', ...(area ? { pursueArea: area } : {}), ...ambush } });
const rig = (spawns: EnemySpawn[] = [white()], start = START, extra: Partial<Level> = {}): B => {
  const l = flatLevel(), level: Level = { ...l, paths: [{ id: 'lane', points: LANE, width: 3, surface: 'earth' }], spawns: { ...l.spawns, enemies: spawns }, ...extra };
  const w = setup(spawns, start, level, 0) as B;
  w.run(0.3);
  return w;
};
type Way = (t: number) => Vec3;
const lengthOf = (pts: Vec3[]) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.z - pts[i].z), 0);
/** along a line of points at `speed`, then he stands at its end */
function along(pts: Vec3[], speed: number): Way {
  return (t) => {
    let left = t * speed;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], d = Math.hypot(b.x - a.x, b.z - a.z);
      if (left <= d) return at(a.x + ((b.x - a.x) * left) / (d || 1), 0, a.z + ((b.z - a.z) * left) / (d || 1));
      left -= d;
    }
    return { ...pts[pts.length - 1] };
  };
}
const stay = (q: Vec3): Way => () => ({ ...q });
/** Leads the stub player for `s` seconds, whole all the while, his camera behind him looking where he runs (standing: north). It is given
 *  to the stub as the real player publishes it: without one the white would go by his body, which looks north whatever he does. */
function lead(w: B, way: Way, s: number, each?: (k: number) => void) {
  for (let k = 0; k < Math.round(s * 60); k++) {
    const q = way(k / 60), n = way((k + 1) / 60), v = at((n.x - q.x) * 60, 0, (n.z - q.z) * 60);
    w.player.health.hp = w.player.health.max;
    Object.assign(w.player.pos, q);
    Object.assign(w.player.vel, v);
    const a = Math.atan2(v.x, v.z), inp: InputState = scriptedInput([], [], [], a);
    inp.cameraPos = at(q.x - Math.sin(a) * 6.3, q.y + 2.6, q.z - Math.cos(a) * 6.3);
    inp.aimDir = at(Math.sin(a) * 0.99, -0.15, Math.cos(a) * 0.99);
    w.inp = inp;
    w.player.camera = () => ({ pos: { ...inp.cameraPos }, yaw: a });
    w.step(inp);
    each?.(k);
  }
}
const take = (w: B, pos: Vec3 = FIND) => w.sim.events.emit('findTaken', { id: 701, kind: 'shuriken', pos: { ...pos } });

// ---------------------------------------------------------------- the grab
/** He has woken the white, seen his first cut, gone round him to the find, and stands at it while the white's cooldown runs. */
function atTheFind(seed: number, extra: Partial<Level> = {}) {
  const r = new Rng(seed * 19), speed = r.range(11, 12.5), side = r.range(-0.4, 0.4), w = rig([white()], START, extra), h = w.phantoms[0], round = [TRIGGER, at(1.8, 0, -38), FIND];
  lead(w, along([START, TRIGGER], 6), 1);
  for (let k = 0; k < 1200 && h.seq !== 'recover'; k++) lead(w, stay(TRIGGER), 1 / 60);
  lead(w, along(round, 8), lengthOf(round) / 8 + r.range(0, 1));
  for (let k = 0; k < 120 && h.seq !== 'none'; k++) lead(w, stay(FIND), 1 / 60);
  return { r, w, h, speed, way: [FIND, at(side, 0, -12), at(24 + side, 0, -6), at(24 + side, 0, 14)], cooldown: h.debug().cooldown as number };
}
interface Strike { /** m he has run as its portal opens */ run: number; /** ahead of him, and in his picture */ ahead: boolean; seen: boolean; /** s from the portal to the cut (NaN: no cut) */ warned: number }
/** The strikes that begin in 4.5 s of sprinting with the find. */
function sprint(w: B, h: B, way: Vec3[], speed: number, cue: boolean): Strike[] {
  const out: Strike[] = [], t0 = w.sim.time;
  let opened = NaN;
  w.sim.events.on('enemyTelegraph', (e: B) => {
    if (e.enemyId !== h.id) return;
    const p = w.player, dot = (e.pos.x - p.pos.x) * p.vel.x + (e.pos.z - p.pos.z) * p.vel.z;
    opened = w.sim.time;
    out.push({ run: (opened - t0) * speed, ahead: dot > 0, seen: arrivalRank(w.sim.context(w.inp, FIXED_DT), p, e.pos) !== null, warned: NaN });
  });
  w.sim.events.on('swipe', (e: B) => void (e.ownerId === h.id && out.length && (out[out.length - 1].warned = w.sim.time - opened)));
  if (cue) take(w);
  lead(w, along(way, speed), 4.5);
  return out;
}
const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);

describe('the white who guards a find', () => {
  // (without the cue his cooldown runs on; without the led place he opens beside where he was; with the whole recovery the second strike
  // opens 10 m too late. The same 20 without `findTaken` are run too: none has its second strike in time)
  it('p. 20 grabs in his cooldown and a sprint down the lane: a strike begins ahead and in the picture before 24 m, another before 36 m', () => {
    WHITE_ARRIVAL.inView = true;
    const run = (seed: number, cue: boolean) => {
      const g = atTheFind(seed);
      return { cooldown: g.cooldown, speed: g.speed, strikes: sprint(g.w, g.h, g.way, g.speed, cue) };
    };
    const good = (s: Strike | undefined, by: number) => !!s && s.ahead && s.seen && s.run < by;
    const rows = SEEDS.map((n) => run(n, true)), none = SEEDS.map((n) => run(n, false));
    const say = (x: { strikes: Strike[] }, i: number) => { const s = x.strikes[i]; return s ? `${s.run.toFixed(1)}${s.ahead ? '' : ' BEHIND'}${s.seen ? '' : ' UNSEEN'}` : 'never'; };
    const warned = rows.flatMap((x) => x.strikes.map((s) => s.warned)).filter((t) => !Number.isNaN(t));
    // (and as a run through the clearing goes: straight past him to the find, mostly in the middle of his first strike, which is finished
    //  first. No bar is set for these: they are printed)
    const midway = SEEDS.map((seed) => {
      const r = new Rng(seed * 23), w = rig(), h = w.phantoms[0], speed = r.range(11, 12.5), inward = [START, TRIGGER, at(1.8, 0, -36), FIND];
      lead(w, along(inward, 8), lengthOf(inward) / 8);
      return { seq: h.seq as string, strikes: sprint(w, h, [FIND, ...LANE.slice(1)], speed, true) };
    });
    console.log(`[guard] p. m run as the strikes begin: ${rows.map((x) => `${say(x, 0)} / ${say(x, 1)}`).join(', ')}; first in time ${rows.filter((x) => good(x.strikes[0], 24)).length}, second ${rows.filter((x) => good(x.strikes[1], 36)).length} of 20; portal to cut ${warned.map((t) => t.toFixed(2)).join(' ')} s; without the cue second in time ${none.filter((x) => good(x.strikes[1], 36)).length}; grabbed on the run (no bar): ${midway.map((x) => `${x.seq} ${say(x, 0)} / ${say(x, 1)}`).join(', ')}`);
    expect(rows.every((x) => x.cooldown > 0), 'he was in his cooldown at every grab').toBe(true);
    expect(rows.filter((x) => good(x.strikes[0], 24)).length).toBeGreaterThanOrEqual(18);
    expect(rows.filter((x) => good(x.strikes[1], 36)).length).toBeGreaterThanOrEqual(18);
    expect(none.filter((x) => good(x.strikes[1], 36)).length).toBe(0);
    expect(warned.length).toBeGreaterThanOrEqual(36);
    expect(Math.min(...warned)).toBeGreaterThanOrEqual(0.79);
  }, 300_000);

  // (a short recovery for every runner's strike would take the opening from the one who stays to use it. The same 20 who run on are run
  // too: theirs is short, so the rule was on)
  it('p2. the same 20, but he passes through or round the white and stops within 4 m: the whole 1.1 s of recovery', () => {
    WHITE_ARRIVAL.inView = true;
    const run = (seed: number, stops: boolean) => {
      const { r, w, h, speed, way } = atTheFind(seed), go = along(way, speed), on = Math.round(r.range(3, 9)), aside = seed % 2 ? 1.2 : 0;
      let cut = -1, recovered = 0, far = 0, over = false, open = true;
      w.sim.events.on('swipe', (e: B) => void (e.ownerId === h.id && cut < 0 && (cut = 0)));
      take(w);
      for (let k = 0, t = 0; k < 420 && !over; k++) {
        const held = stops && cut >= on, x = (n: number) => aside * Math.min(1, Math.max(0, n) / on), t0 = t, c = cut;
        lead(w, (s) => { const n = held || !s ? 0 : 1, q = go(t0 + n / 60); return at(q.x + (c < 0 ? 0 : x(c + n)), 0, q.z); }, 1 / 60);
        if (!held) t += 1 / 60;
        if (cut < 0) continue;
        if (c >= 0) cut++;
        if (h.seq === 'recover') (recovered++, (open &&= !h.view().untargetable));
        else if (recovered) over = true;
        if (h.seq === 'recover' && held) far = Math.max(far, Math.hypot(w.player.pos.x - h.pos.x, w.player.pos.z - h.pos.z));
      }
      return { secs: recovered / 60, far, open };
    };
    const stay20 = SEEDS.map((n) => run(n, true)), on20 = SEEDS.map((n) => run(n, false));
    console.log(`[guard] p2. he stops ${stay20.map((x) => x.far.toFixed(1)).join(' ')} m from him: recovery ${stay20.map((x) => x.secs.toFixed(2)).join(' ')} s; he runs on: ${on20.map((x) => x.secs.toFixed(2)).join(' ')} s`);
    for (const x of stay20) {
      expect(x.open, 'hittable on every step of it').toBe(true);
      expect(x.far).toBeGreaterThan(0);
      expect(x.far).toBeLessThanOrEqual(4);
      expect(x.secs).toBeGreaterThanOrEqual(PHANTOM.recover - 0.02);
    }
    for (const x of on20) {
      expect(x.secs).toBeGreaterThanOrEqual(PHANTOM_AI.areaRunRecover - 0.02);
      expect(x.secs).toBeLessThan(0.5);
    }
  }, 300_000);

  // (the Lead: whoever stays has the whole opening, in the clearing too. He runs a small round there, so the white bars his way, and he
  // stops as the first cut has fallen: a short recovery for everyone who had been running would show here)
  it('p2b. the same in the clearing: he runs a small round, the first cut falls, he stops within 4 m: the whole 1.1 s, hittable on every step', () => {
    WHITE_ARRIVAL.inView = true;
    const run = (seed: number) => {
      const { r, w, h } = atTheFind(seed), on = Math.round(r.range(2, 6)), round = (t: number) => at(Math.sin((t * 9) / 2) * 2, 0, -36.3 + Math.cos((t * 9) / 2) * 2);
      let cut = -1, t = 0, steps = 0, far = 0, open = true;
      w.sim.events.on('swipe', (e: B) => void (e.ownerId === h.id && cut < 0 && (cut = 0)));
      take(w);
      for (let k = 0; k < 600 && !(steps && h.seq !== 'recover'); k++) {
        const held = cut >= on, t0 = t;
        lead(w, (s) => round(held ? t0 : t0 + s), 1 / 60);
        if (!held) t += 1 / 60;
        if (cut >= 0) cut++;
        if (cut < 0 || h.seq !== 'recover') continue;
        steps++;
        open &&= !h.view().untargetable;
        if (held) far = Math.max(far, Math.hypot(w.player.pos.x - h.pos.x, w.player.pos.z - h.pos.z));
      }
      return { secs: steps / 60, far, open };
    };
    const rows = SEEDS.slice(0, 10).map(run);
    console.log(`[guard] p2b. in the clearing: recovery ${rows.map((x) => x.secs.toFixed(2)).join(' ')} s, he stands ${rows.map((x) => x.far.toFixed(1)).join(' ')} m off`);
    for (const x of rows) {
      expect(x.far).toBeGreaterThan(0);
      expect(x.far).toBeLessThanOrEqual(4);
      expect(x.secs).toBeGreaterThanOrEqual(PHANTOM.recover - 0.02);
      expect(x.open).toBe(true);
    }
  }, 120_000);

  // (the Lead: one who changes his mind inside those 0.3 s must not find the white out of reach for longer than ever)
  it('p3. he runs past and turns back inside the first 0.3 s: from the vanish to the next portal no more than the ordinary 0.85 s', () => {
    WHITE_ARRIVAL.inView = true;
    const run = (seed: number) => {
      const { r, w, h, speed, way } = atTheFind(seed), go = along(way, speed), back = Math.round(r.range(3, 17));
      let cut = -1, t = 0, from = NaN, gone = NaN;
      w.sim.events.on('swipe', (e: B) => void (e.ownerId === h.id && cut < 0 && (cut = 0)));
      w.sim.events.on('teleport', (e: B) => void (e.phase === 'vanish' && e.actorId === h.id && cut >= 0 && Number.isNaN(from) && (from = w.sim.time)));
      w.sim.events.on('enemyTelegraph', (e: B) => void (e.enemyId === h.id && !Number.isNaN(from) && Number.isNaN(gone) && (gone = w.sim.time - from)));
      take(w);
      for (let k = 0; k < 600 && Number.isNaN(gone); k++) {
        const d = cut >= back ? -1 : 1, t0 = t;
        lead(w, (s) => go(Math.max(0, t0 + d * s)), 1 / 60);
        t = Math.max(0, t + d / 60);
        if (cut >= 0) cut++;
      }
      return { back, gone };
    };
    const rows = SEEDS.map(run);
    console.log(`[guard] p3. turned back after ${rows.map((x) => (x.back / 60).toFixed(2)).join(' ')} s; from the vanish to the next portal ${rows.map((x) => x.gone.toFixed(2)).join(' ')} s`);
    for (const x of rows) expect(x.gone).toBeLessThanOrEqual(PHANTOM.vanishTime + PHANTOM.unseenTime + 0.05);
  }, 120_000);

  // (without the rule he stays passive for as long as the player stands beside him: the run with no find taken. A find outside his boxes, a
  // group without the field and one whose `armAfter` still lives do not answer either)
  it('t. he waits and counts as found, the player 1.5 m behind him: the find taken, he rises', () => {
    WHITE_ARRIVAL.inView = true;
    const HERE = at(0, 0, -34.5);
    const run = (find: Vec3 | null, spawns = [white()]) => {
      const w = rig(spawns, HERE), h = w.phantoms[0];
      lead(w, stay(HERE), 1);
      const before = h.awareness() as string, found = h.found as boolean, t0 = w.sim.time;
      if (find) take(w, find);
      lead(w, stay(HERE), 0.1);
      const woke = h.awareness() !== 'unaware', pursues = h.pursuingNow as boolean;
      lead(w, stay(HERE), 3);
      const times = (type: string, f: (p: B) => boolean) => w.events(type, f).filter((e: B) => e.time >= t0 - 1e-9).map((e: B) => e.time - t0);
      return { before, found, woke, pursues, cues: times('ambush', (e) => e.groupId === 1).length, vanish: times('teleport', (e) => e.phase === 'vanish' && e.actorId === h.id)[0] ?? NaN, tell: times('enemyTelegraph', (e) => e.enemyId === h.id)[0] ?? NaN };
    };
    const taken = run(FIND), others = {
      'nothing taken': run(null),
      'a find outside': run(at(-20, 0, -36)),
      'no field': run(FIND, [white(null)]),
      'armAfter alive': run(FIND, [white(AREA, { armAfter: [9] }), spawn(301, at(30, 0, 14), Math.PI, 'blade', { groupId: 9 })]),
    };
    console.log(`[guard] t. found, ${taken.before}; the find taken: ${taken.woke ? 'rises' : 'stays'}, ${taken.cues} cue, vanishes after ${taken.vanish.toFixed(2)} s, his strike begins after ${taken.tell.toFixed(2)} s; ${Object.entries(others).map(([k, x]) => `${k}: ${x.woke ? 'RISES' : 'stays'}`).join(', ')}`);
    expect([taken.before, taken.found]).toEqual(['unaware', true]);
    expect([taken.woke, taken.pursues, taken.cues]).toEqual([true, true, 1]);
    // (the contract: no strike within 0.8 s of the cue)
    expect(taken.tell).toBeGreaterThanOrEqual(PHANTOM_AI.ambushNoStrike);
    for (const [k, x] of Object.entries(others)) {
      expect([x.before, x.found], k).toEqual(['unaware', true]);
      expect([x.woke, x.cues], k).toEqual([false, 0]);
    }
  }, 60_000);

  // (the Mechanics Lead: he opened his strike among the cherries' sprays, 1.8 m beside a path that is open to 1.9 m, and only its flash was
  // seen. Without the rule places at the very edge of the open ground show here)
  it('w. growth round the lane, the clearing and the camp: every strike of 20 sprints opens at least 0.9 m inside the open ground', () => {
    WHITE_ARRIVAL.inView = true;
    const growths = [{ id: 1, bounds: [[-30, -70], [60, -70], [60, 50], [-30, 50]].map(([x, z]) => ({ x, z })), trails: ['lane'], trailHalf: 1.9, clearings: [{ pos: at(0, 0, -40), radius: 7.5 }, { pos: at(24, 0, 12), radius: 8 }] }];
    let off = 0; // (marks called off because he was standing there as its body turned solid: a flash and nothing after it)
    const opened: Vec3[] = [], runs = SEEDS.map((n) => {
      const g = atTheFind(n, { growths });
      g.w.sim.events.on('enemyTelegraph', (e: B) => void (e.enemyId === g.h.id && opened.push({ ...e.pos })));
      g.w.sim.events.on('teleportCancelled', (e: B) => void (e.actorId === g.h.id && e.reason === 'blocked' && off++));
      return sprint(g.w, g.h, g.way, g.speed, true);
    });
    const w = rig([white()], START, { growths }), ctx = w.ctx(), ring = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8);
    const inside = (q: Vec3) => [0.3, 0.6, 0.85].every((e) => ring.every((a) => denseDepth(ctx, at(q.x + Math.sin(a) * e, 0, q.z + Math.cos(a) * e)) === 0));
    const good = opened.filter(inside).length, two = runs.filter((s) => s.length >= 2).length;
    console.log(`[guard] w. ${opened.length} strikes, ${good} of them 0.85 m or more inside the open ground; two or more in ${two} of 20 sprints; ${off} called off before his feet`);
    expect(denseDepth(ctx, at(3, 0, -20)), 'there is growth beside the lane').toBeGreaterThan(0);
    expect(good).toBe(opened.length);
    expect(off).toBe(0);
    expect(two).toBeGreaterThanOrEqual(18);
  }, 300_000);

  // (the Mechanics Lead: a mark taken back is no free opening and no false alarm he pays for. He steps onto it on purpose, before its body
  // is solid. Without the vanish and the time out of sight in between, the next could open at once)
  it('y. a mark is called off because he stands on it: nothing follows it for at least 0.5 s', () => {
    WHITE_ARRIVAL.inView = true;
    const gaps = SEEDS.map((n) => {
      const g = atTheFind(n), base = along(g.way, g.speed);
      let mark = null as Vec3 | null, off = NaN, next = NaN, here: Vec3 = { ...FIND };
      const follows = (id: number) => void (id === g.h.id && !Number.isNaN(off) && Number.isNaN(next) && (next = g.w.sim.time - off));
      g.w.sim.events.on('enemyTelegraph', (e: B) => { follows(e.enemyId); if (e.enemyId === g.h.id) mark ??= { ...e.pos }; });
      g.w.sim.events.on('swipe', (e: B) => follows(e.ownerId));
      g.w.sim.events.on('teleportCancelled', (e: B) => { if (e.actorId === g.h.id && e.reason === 'blocked' && Number.isNaN(off)) off = g.w.sim.time; });
      take(g.w);
      // (a step of more than 6 m counts as a respawn: he goes there in steps of 5)
      const been: Vec3[] = []; // (`lead` asks for a place twice)
      lead(g.w, (t) => {
        for (const k = Math.round(t * 60); been.length <= k; ) {
          const to = mark ?? base(been.length / 60), d = Math.hypot(to.x - here.x, to.z - here.z), f = d > 5 ? 5 / d : 1;
          been.push((here = at(here.x + (to.x - here.x) * f, 0, here.z + (to.z - here.z) * f)));
        }
        return { ...been[Math.round(t * 60)] };
      }, 7);
      return { off, next };
    });
    const called = gaps.filter((x) => !Number.isNaN(x.off)), after = called.filter((x) => !Number.isNaN(x.next)).map((x) => x.next);
    console.log(`[guard] y. called off ${called.length} of 20; the next mark or cut ${after.length ? Math.min(...after).toFixed(2) : '-'} s later at the soonest (${after.length})`);
    expect(called.length).toBeGreaterThanOrEqual(15);
    expect(after.length).toBeGreaterThanOrEqual(10);
    expect(Math.min(...after)).toBeGreaterThanOrEqual(0.5);
  }, 300_000);

  // (the captain and Perf: his search ahead of a runner is the dearest one, and it has its step alone. With the ordinary budget of two a
  //  step the others' fall on the same one)
  it('z. he bars the way while five other whites want to search on every step: nobody searches on his step, and all are served', () => {
    WHITE_ARRIVAL.inView = true;
    let his = 0, shared = 0, theirs = 0, empty = 0;
    for (const n of SEEDS) {
      const g = atTheFind(n), r = new Rng(n * 53), others: B[] = [];
      for (let k = 0; k < 5; k++) {
        const o: B = createPhantom(spawn(801 + k, at(r.range(4, 9), 0, r.range(-30, -10)), 0, 'phantom', { groupId: 80 + k }), g.w.sim.level, {} as B);
        g.w.sim.add(o);
        others.push(o);
      }
      lead(g.w, stay(FIND), 1 / 30);
      // (they ask on every step: no place is ever good enough for them, and nothing else holds them back)
      const ask = (o: B) => { o.nextTry = o.tries = o.untilVanish = 0; o.fallback = false; if (o.aware !== 'alert') o.notice(g.w.ctx(), { ...g.w.player.pos }, 'group'); };
      for (const o of others) {
        Object.assign(o, { placeFilter: () => () => false, startGapOk: () => true, lockFree: () => true, cooling: () => false, inReach: () => true, tryGroundLeap: () => {} });
        ask(o);
      }
      let ahead = false;
      const own = g.h.barSearch.bind(g.h);
      g.h.barSearch = (...x: B[]) => { ahead = true; const got = own(...x); if (!got) empty++; return got; };
      const count = () => others.map((o) => o.debug().searches as number).reduce((q, v) => q + v, 0);
      let was = count();
      take(g.w);
      lead(g.w, along(g.way, g.speed), 4.5, () => {
        const now = count();
        if (ahead) { his++; if (now > was) shared++; }
        theirs += now - was;
        was = now;
        ahead = false;
        for (const o of others) ask(o);
      });
    }
    console.log(`[guard] z. his searches ahead ${his} (nothing found in ${empty}), another white on the same step ${shared}; the others searched ${theirs} times`);
    expect(his).toBeGreaterThanOrEqual(20);
    expect(theirs).toBeGreaterThanOrEqual(5000); // (two on nearly every step)
    expect(shared).toBe(0);
  }, 300_000);

  // (the captain: on for him, off for every other white, whose fights were measured without it. Without the first half his strikes differ
  // with the switch off; a rule for all whites would show in the second)
  it('v. the switch for all whites off: he arrives in the picture all the same, strike for strike; a white without the field never says so', () => {
    const sprints = (on: boolean) => {
      WHITE_ARRIVAL.inView = on;
      return SEEDS.slice(0, 6).map((n) => { const g = atTheFind(n); return sprint(g.w, g.h, g.way, g.speed, true); });
    };
    const says = (area: Box3[] | null) => {
      WHITE_ARRIVAL.inView = false;
      const w = rig([white(area)]), h = w.phantoms[0];
      let steps = 0;
      const t0 = w.sim.time;
      lead(w, along([START, TRIGGER], 6), 14, () => void (steps += h.view().arrivesInView === true ? 1 : 0));
      return { steps, strikes: w.events('enemyTelegraph', (e: B) => e.enemyId === h.id).filter((e: B) => e.time >= t0).length };
    };
    const off = sprints(false), on = sprints(true), guard = says(AREA), other = says(null);
    console.log(`[guard] v. switch off: ${off.flat().length} strikes, ${off.flat().filter((s) => s.seen).length} in the picture, on: ${on.flat().length}; says so on ${guard.steps} steps (${guard.strikes} strikes), one without the field on ${other.steps} (${other.strikes})`);
    expect(off.flat().length).toBeGreaterThan(6);
    expect(off).toEqual(on);
    expect(guard.steps).toBeGreaterThan(0);
    expect(other.strikes).toBeGreaterThan(0);
    expect(other.steps).toBe(0);
  }, 120_000);

  it('u. the numbers', () => {
    const A = PHANTOM_AI;
    console.log(`[guard] u. lead ${A.areaLeadCap} m, short recovery ${A.areaRunRecover} s past ${A.areaRunPast} m, blind after ${A.areaBlindAfter} s`);
    expect([A.areaOpen, A.areaSolidClear]).toEqual([0.9, 1.2]);
    expect([A.areaBlindAfter, A.areaLeadCap, A.areaRunRecover, A.areaRunPast, A.areaPathNear, A.areaCrossDeg, A.areaBesideDeg, A.leadMinSpeed, A.leadCap, PHANTOM.vanishTime, PHANTOM.unseenTime, PHANTOM.appearTell, PHANTOM.leapTime, PHANTOM.recover]).toEqual([5, 22, 0.3, 4, 4, 80, 70, 8.5, 14, 0.35, 0.5, 0.5, 0.3, 1.1]);
  });
});
