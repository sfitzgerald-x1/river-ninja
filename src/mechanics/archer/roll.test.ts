// A ROLL ON HER WARNING WORKS, WHICHEVER WAY HE ROLLS. The real player (real key presses, his camera on her as a player holds it)
// against a real archer on flat ground. A roll begun during her draw breaks her lead: she shoots at the place where he began it, and
// past his side if he rolls toward her or away. Without a roll in a draw nothing may differ, step for step (ArcherActor.rollBreaksLead:
// the switch for these tests). Every row is printed (`[roll]`) before anything of its test is asserted.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Action, type InputState } from '../../core/contract';
import { distXZ, Rng, type Vec3 } from '../../core/math';
import { yawToward } from '../shared/targeting';
import { ARCHER } from '../shared/tuning';
import { longForm } from '../../world/journey/mode';
import { ARCHER_AI, type ArcherActor } from './archer';
import { ARROW, solveShot } from './ballistics';
import { arena, archerSpawn, at, bladeSpawn, flatLevel, type Arena } from './testkit';

const PI = Math.PI;
const T = { timeout: 900_000 };
/** (nothing writes to it: one level for every arena) */
const LEVEL = flatLevel();
const pct = (h: number, n: number) => `${h}/${n} (${Math.round((100 * h) / Math.max(1, n))} %)`;

type Gait = 'stand' | 'stroll' | 'run' | 'sprint';
const GAITS: Gait[] = ['stand', 'stroll', 'run', 'sprint'];
type Way = 'on' | 'back' | 'left' | 'right' | 'toward' | 'away';
const WAYS: Way[] = ['on', 'back', 'left', 'right', 'toward', 'away'];
const DISTANCES = [7, 12, 15, 25, 30, 35, 39.5];
const MOMENTS = [0.33, 0.6, 0.75, 0.85];
const OPPOSITE: Partial<Record<Action, Action>> = { left: 'right', right: 'left', forward: 'back', back: 'forward' };
/** The keys of a roll, his camera on her. */
const keysOf = (way: Way, heading: Action[]): Action[] =>
  way === 'on' ? heading : way === 'back' ? heading.map((k) => OPPOSITE[k]!) : way === 'toward' ? ['forward'] : way === 'away' ? ['back'] : [way];
/** The ways he may be going: across her line; at the middle distances slantwise too (nearer he would run into her, farther out of her sight). */
const headings = (d: number): Action[][] => (d >= 15 && d <= 30 ? [['left'], ['right'], ['left', 'forward'], ['right', 'forward'], ['left', 'back'], ['right', 'back']] : [['left'], ['right']]);

const healed = (w: Arena): void => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
const struck = (w: Arena, id: unknown): boolean => w.events('projectileImpact', (p) => p.projectileId === id && p.onEntity === true).length > 0;
function moving(w: Arena, gait: Gait, keys: Action[], pressed: Action[] = [], released: Action[] = []): InputState {
  const i = w.input(gait === 'sprint' ? [...keys, 'sprint'] : keys, pressed, released);
  if (gait === 'stroll') i.move = { x: i.move.x * 0.45, y: i.move.y * 0.45 };
  return i;
}
function pin(a: { pos: Vec3; vel?: Vec3 }, x: number, z: number): void {
  a.pos.x = x;
  a.pos.z = z;
  if (a.vel) a.vel.x = a.vel.z = 0;
}

interface Plan {
  id: number;
  d: number;
  gait: Gait;
  heading: Action[];
  /** The roll: this long (s) after her draw began. */
  roll?: { t: number; way: Way };
  /** Turns round every 0.5 s. */
  zigzag?: boolean;
  /** false: without the rule. */
  change?: boolean;
}
interface Shot {
  time: number;
  vel: Vec3;
  hit: boolean;
}
/**
 * ONE ARROW, in a fresh arena. Until her draw begins she keeps the distance named from him (so that it is that distance, whatever
 * his gait); from then on she stands where she is. A string: she loosed none, and why.
 */
function shoot(o: Plan): Shot | string {
  const d = o.d + 0.02; // (a hair more: at under 7 m she runs)
  const w = arena([archerSpawn(o.id, at(0, 0, d), PI, { watch: [at(0, 1.2, 0)] })], at(0, 0, 0), { level: LEVEL });
  const a = w.archers[0];
  a.rollBreaksLead = o.change ?? true;
  w.run(0.1);
  w.alertAll();
  let drawAt: number | null = null;
  let place = { x: 0, z: d };
  let keys = o.heading;
  let rolled = false;
  let letGo = false;
  const input = (t: number): InputState => {
    if (drawAt === null) {
      drawAt = a.drawStartedAt();
      place = drawAt === null ? { x: w.player.pos.x, z: w.player.pos.z + d } : { x: a.pos.x, z: a.pos.z };
    }
    pin(a, place.x, place.z);
    w.setCamera(yawToward(w.player.pos, a.pos));
    if (o.roll && !rolled && drawAt !== null && t >= drawAt + o.roll.t - 1e-9) {
      rolled = letGo = true;
      keys = keysOf(o.roll.way, o.heading); // (and he goes on that way at his gait)
      return moving(w, o.gait, keys, ['dodge']);
    }
    const up: Action[] = letGo ? ['dodge'] : [];
    letGo = false;
    if (o.gait === 'stand') return w.input([], [], up);
    return moving(w, o.gait, o.zigzag && Math.floor(t / 0.5) % 2 ? o.heading.map((k) => OPPOSITE[k]!) : keys, [], up);
  };
  w.run(8, input, () => {
    const r = w.releases()[0];
    if (r) return w.sim.time > r.time + ARCHER.arrowLife || w.events('projectileImpact', (p) => p.projectileId === r.p.projectileId).length > 0;
    return drawAt !== null && a.drawStartedAt() === null; // (called off)
  });
  const r = w.releases()[0];
  if (!r) return drawAt === null ? 'no draw' : (Object.entries(a.aborts).find(([, n]) => n > 0)?.[0] ?? 'nothing');
  return { time: r.time, vel: { ...(r.p.vel as Vec3) }, hit: struck(w, r.p.projectileId) };
}

describe('a roll on her warning', () => {
  it('dodges the arrow in at least 9 of 10, whichever way he rolls, at every distance', T, () => {
    let id = 1000;
    const cell = (d: number, way: Way, moments: readonly (readonly [number, number])[], seeds: number, change = true) => {
      const rng = new Rng(d * 7919 + WAYS.indexOf(way) * 131 + moments.length);
      const c = { n: 0, missed: 0, none: [] as string[], hits: [] as string[] };
      for (const gait of GAITS)
        for (const [lo, hi] of moments)
          for (let s = 0; s < seeds; s++) {
            const t = rng.range(lo, hi);
            const heading = rng.pick(headings(d));
            const r = shoot({ id: id++, d, gait, heading, roll: { t, way }, change });
            const what = `${gait} ${heading.join('+')} ${t.toFixed(2)} s`;
            if (typeof r === 'string') c.none.push(`${what}: ${r}`);
            else {
              c.n++;
              if (r.hit) c.hits.push(what);
              else c.missed++;
            }
          }
      return c;
    };
    const exact = MOMENTS.map((t) => [t, t] as const);
    const cells: { name: string; n: number; share: number }[] = [];
    for (const d of DISTANCES) {
      const row: string[] = [];
      for (const way of WAYS) {
        const c = cell(d, way, exact, 2);
        cells.push({ name: `${way} at ${d} m`, n: c.n, share: c.missed / Math.max(1, c.n) });
        row.push(`${way} ${pct(c.missed, c.n)}`);
        if (c.hits.length) console.log(`[roll]   hit, ${way} at ${d} m: ${c.hits.join(' · ')}`);
        if (c.none.length) console.log(`[roll]   no arrow, ${way} at ${d} m: ${c.none.join(' · ')}`);
      }
      const old = cell(d, 'on', exact, 2, false);
      console.log(`[roll] missed him at ${d} m: ${row.join(' · ')} | before the rule, on: ${pct(old.missed, old.n)}`);
    }
    // (printed, not judged: a roll in the last moment before she lets go)
    const last = [[ARCHER.drawTelegraph - 0.1, ARCHER.drawTelegraph - 0.02]] as const;
    for (const d of DISTANCES) {
      const row = WAYS.map((way) => {
        const c = cell(d, way, last, 1);
        return `${way} ${c.missed}/${c.n}`;
      });
      console.log(`[roll] 0.02 to 0.1 s before the release, at ${d} m: ${row.join(' · ')}`);
    }
    for (const c of cells) {
      expect(c.n, `${c.name}: arrows`).toBeGreaterThanOrEqual(20);
      expect(c.share, `${c.name}: the share that misses`).toBeGreaterThanOrEqual(0.9);
    }
  });

  it('who does not roll is shot at exactly as before, arrow by arrow', T, () => {
    const N = 40;
    const rows: { name: string; now: (Shot | string)[]; before: (Shot | string)[] }[] = [];
    const who: { name: string; gait: Gait; zigzag?: boolean }[] = [
      { name: 'runs across', gait: 'run' },
      { name: 'sprints across', gait: 'sprint' },
      { name: 'strolls', gait: 'stroll' },
      { name: 'stands', gait: 'stand' },
      { name: 'zig-zags', gait: 'run', zigzag: true },
    ];
    const hits = (l: (Shot | string)[]) => l.filter((s) => typeof s !== 'string' && s.hit).length;
    const loosed = (l: (Shot | string)[]) => l.filter((s) => typeof s !== 'string').length;
    for (const o of who)
      for (const d of [12, 25, 39.5]) {
        const all = (change: boolean) => Array.from({ length: N }, (_, k) => shoot({ id: 4000 + k, d, gait: o.gait, zigzag: o.zigzag, heading: [k % 2 ? 'left' : 'right'], change }));
        const r = { name: `${o.name} at ${d} m`, now: all(true), before: all(false) };
        rows.push(r);
        console.log(`[roll] no roll, ${r.name}: hit ${pct(hits(r.now), loosed(r.now))} · before ${pct(hits(r.before), loosed(r.before))}`);
      }
    for (const r of rows) {
      expect(loosed(r.now), `${r.name}: arrows`).toBe(N);
      expect(r.now, r.name).toEqual(r.before);
    }
  });
});

interface Loosed {
  by: ArcherActor;
  time: number;
  /** When the arrow is over the point she aimed at. */
  lands: number;
  window: { from: number; to: number };
}
/** `seconds` of a player who runs to and fro before the archers standing at `posts` and rolls on every warning, some way or other. */
function roller(posts: Vec3[], seconds: number, seed: number, change: boolean, turn = 5) {
  const w = arena(posts.map((p, k) => archerSpawn(6000 + seed * 10 + k, p, PI, { watch: [at(0, 1.2, 0)] })), at(0, 0, 0), { level: LEVEL });
  for (const a of w.archers) a.rollBreaksLead = change;
  w.run(0.1);
  w.alertAll();
  const warnings = () => w.events('enemyTelegraph', (p) => p.kind === 'shoot');
  let warned = 0;
  let dir = 1;
  let letGo = false;
  let presses: { at: number; radial: boolean; side: Action; archer: ArcherActor }[] = [];
  const arrows: Loosed[] = [];
  /** (printed) the rolls he made: when, from where, which way (+x), and the way he runs before and after it. */
  const made: { at: number; from: Vec3; way: string; ran: number }[] = [];
  const struckAt: string[] = [];
  /** How far from where he began his last roll each arrow struck him (m). */
  const struckFar: number[] = [];
  w.sim.events.on('hit', (e) => {
    if (e.targetId !== w.player.id || e.kind !== 'enemyArrow') return;
    const q = made[made.length - 1], p = w.player.pos;
    struckFar.push(q ? distXZ(p, q.from) : Infinity);
    struckAt.push(q ? `${q.way} while running ${q.ran > 0 ? '+x' : '-x'}, struck ${(w.sim.time - q.at).toFixed(2)} s after it began, ${distXZ(p, q.from).toFixed(2)} m from where he began it, now running ${dir > 0 ? '+x' : '-x'}` : 'no roll yet');
  });
  const input = (t: number): InputState => {
    w.archers.forEach((a, k) => pin(a, posts[k].x, posts[k].z));
    w.setCamera(0);
    const p = w.player.pos;
    if (p.x * dir > turn) dir = -dir;
    const due = presses.find((q) => t >= q.at - 1e-9);
    if (due) {
      presses = presses.filter((q) => q !== due);
      letGo = true;
      w.setCamera(yawToward(p, due.archer.pos));
      made.push({ at: w.sim.time, from: { ...p }, way: due.radial ? (p.z > 0 ? 'rolled away from her' : 'rolled toward her') : due.side === 'left' ? 'rolled +x' : 'rolled -x', ran: dir });
      // (toward her or away: the one that brings him back to his line)
      return w.input([due.radial ? (p.z > 0 ? 'back' : 'forward') : due.side], ['dodge']);
    }
    const i = w.input([dir > 0 ? 'left' : 'right'], [], letGo ? ['dodge'] : []);
    letGo = false;
    return i;
  };
  w.run(seconds, input, () => {
    healed(w);
    if (w.archers.some((a) => a.awareness() !== 'alert')) w.alertAll();
    for (const e of warnings().slice(warned)) {
      // (seeded by the warning's number: the same plan with the rule and without)
      const rng = new Rng(seed * 6151 + warned++ * 97);
      presses.push({ at: e.time + rng.range(0.33, 0.85), radial: rng.chance(0.4), side: rng.chance(0.5) ? 'left' : 'right', archer: w.archers.find((a) => a.id === e.p.enemyId)! });
    }
    for (const r of w.releases().slice(arrows.length)) {
      const by = w.archers.find((a) => a.id === r.p.ownerId)!;
      const v = r.p.vel as Vec3;
      arrows.push({ by, time: r.time, lands: r.time + distXZ(r.p.pos as Vec3, by.debug().predicted!) / Math.hypot(v.x, v.z), window: by.landingWindows()[0] });
    }
  });
  const stats = w.archers.reduce((s, a) => ({ reaimed: s.reaimed + a.rollStats.reaimed, kept: s.kept + a.rollStats.kept, calledOff: s.calledOff + a.rollStats.calledOff }), { reaimed: 0, kept: 0, calledOff: 0 });
  const aborts = w.archers.map((a) => Object.entries(a.aborts).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(', ') || 'none').join(' | ');
  return { arrows, stats, aborts, warned, rolls: w.events('dodge', (p) => p.id === w.player.id).length, hits: w.arrowHits().length, struckAt, struckFar };
}

describe('it is no switch', () => {
  it('a minute of rolls on every warning: no fewer arrows than without the rule, no draw called off by it', T, () => {
    const rows: { name: string; now: ReturnType<typeof roller>; before: ReturnType<typeof roller> }[] = [];
    for (const d of [15, 30])
      for (const seed of [1, 2, 3]) {
        const r = { name: `at ${d} m, seed ${seed}`, now: roller([at(0, 0, d)], 60, seed, true), before: roller([at(0, 0, d)], 60, seed, false) };
        rows.push(r);
        console.log(`[roll] a minute ${r.name}: ${r.now.arrows.length} arrows in ${r.now.warned} draws, ${r.now.rolls} rolls, ${r.now.hits} hits (called off by the rule ${r.now.stats.calledOff}; aborts: ${r.now.aborts}) · before ${r.before.arrows.length} in ${r.before.warned}, ${r.before.hits} hits (aborts: ${r.before.aborts})`);
        for (const [when, q] of [['now', r.now], ['before', r.before]] as const) for (const h of q.struckAt) console.log(`[roll]   a minute ${r.name}, ${when}, a hit: ${h}`);
      }
    for (const r of rows) {
      expect(r.now.stats.reaimed, `${r.name}: he did roll`).toBeGreaterThan(5);
      expect(r.now.arrows.length, r.name).toBeGreaterThanOrEqual(r.before.arrows.length);
      expect(r.now.stats.calledOff, r.name).toBe(0);
    }
  });

  it('two archers of one squad, 12 m apart, at the same roller: their arrows still land shotSpacing apart', T, () => {
    const rows = [1, 2, 3].map((seed) => {
      const r = roller([at(-6, 0, 25), at(6, 0, 25)], 90, seed, true);
      let lands = Infinity;
      let booked = Infinity;
      for (let k = 1; k < r.arrows.length; k++) {
        const [a, b] = [r.arrows[k - 1], r.arrows[k]];
        if (a.by === b.by) continue;
        lands = Math.min(lands, Math.abs(b.lands - a.lands));
        booked = Math.min(booked, Math.max(b.window.from - a.window.to, a.window.from - b.window.to));
      }
      console.log(`[roll] two archers, seed ${seed}: ${r.arrows.length} arrows, ${r.rolls} rolls, turned to his place ${r.stats.reaimed}, kept ${r.stats.kept}, called off ${r.stats.calledOff} (aborts: ${r.aborts}); nearest landings ${lands.toFixed(2)} s apart, windows ${booked.toFixed(2)} s`);
      return { r, lands, booked };
    });
    for (const { r, lands, booked } of rows) {
      expect(new Set(r.arrows.map((a) => a.by)).size, 'both shot').toBe(2);
      expect(r.stats.reaimed).toBeGreaterThan(5);
      expect(lands).toBeLessThan(Infinity);
      expect(lands).toBeGreaterThanOrEqual(ARCHER.shotSpacing - 1e-6);
      expect(booked).toBeGreaterThanOrEqual(ARCHER.shotSpacing - 1e-6);
    }
  });
});

/** One arrow at a man who rolls once and then goes his own way. She stands at +z; `deg`: the roll's way, 0 toward her, 90 to +x, 180 away. */
interface Then {
  id: number;
  d: number;
  /** How he runs across her before it: +1 / -1 along x, 0 he stands. */
  ran: number;
  t: number;
  deg: number;
  /** World direction (x, z) he goes on in, or null: he stops. */
  then: [number, number] | null;
  sprint?: boolean;
  change?: boolean;
  /** Another arrow of her squad lands from here (sim time) on. */
  other?: number;
  /** A blade of another group, held half way between her and the place he rolled from (far off until he rolls). */
  ally?: boolean;
}
function rollThen(o: Then) {
  const w = arena([archerSpawn(o.id, at(0, 0, o.d), PI, { watch: [at(0, 1.2, 0)] }), ...(o.ally ? [bladeSpawn(o.id + 1, at(-40, 0, 40), 0, { groupId: 2 })] : [])], at(-8 * o.ran, 0, 0), { level: LEVEL });
  const a = w.archers[0];
  a.rollBreaksLead = o.change ?? true;
  w.run(0.1);
  if (o.ally) a.notice(w.ctx(), { ...w.player.pos }, 'group'); // (her alone)
  else w.alertAll();
  let drawAt: number | null = null;
  let her = { x: 0, z: o.d };
  let aim: Vec3 | null = null;
  let rolled = false;
  let up = false;
  let from: Vec3 | null = null;
  let win: { from: number; to: number } | undefined;
  let other = o.other;
  const go = (x: number, z: number, pressed: Action[], released: Action[], sprint = false): InputState => {
    const i = w.input(sprint ? ['sprint'] : [], pressed, released);
    i.move = { x: -x, y: z }; // (his camera looks along +z)
    return i;
  };
  w.run(8, (t) => {
    if (drawAt === null) {
      drawAt = a.drawStartedAt();
      her = drawAt === null ? { x: w.player.pos.x, z: w.player.pos.z + o.d } : { x: a.pos.x, z: a.pos.z };
      if (drawAt !== null && other !== undefined) {
        (a as unknown as { book: { reserve(id: number, from: number, to: number): void } }).book.reserve(99_999, other, other + 0.3);
        other = undefined;
      }
    }
    pin(a, her.x, her.z);
    if (o.ally) {
      const f = from as Vec3 | null;
      pin(w.blades[0], f ? (f.x + her.x) / 2 : -40, f ? (f.z + her.z) / 2 : 40);
    }
    w.setCamera(0);
    const released: Action[] = up ? ['dodge'] : [];
    up = false;
    if (!rolled && drawAt !== null && t >= drawAt + o.t - 1e-9) {
      rolled = up = true;
      from = { ...w.player.pos };
      const q = (o.deg * PI) / 180;
      return go(Math.sin(q), Math.cos(q), ['dodge'], released);
    }
    if (!rolled) return go(o.ran, 0, [], released);
    return o.then ? go(o.then[0], o.then[1], [], released, o.sprint) : go(0, 0, [], released);
  }, () => {
    win ??= a.drawStartedAt() !== null ? a.landingWindows()[0] : undefined;
    const r = w.releases()[0];
    if (r) aim ??= a.debug().predicted;
    if (r) return w.sim.time > r.time + ARCHER.arrowLife || w.events('projectileImpact', (p) => p.projectileId === r.p.projectileId).length > 0;
    return drawAt !== null && a.drawStartedAt() === null;
  });
  const r = w.releases()[0];
  const why = Object.entries(a.aborts).find(([, n]) => n > 0)?.[0] ?? 'nothing';
  const start = from as Vec3 | null;
  const aimed = aim as Vec3 | null;
  return { end: !r ? why : struck(w, r.p.projectileId) ? 'hit' : 'missed', win, far: start ? distXZ(w.player.pos, start) : 0, aside: start && aimed ? distXZ(aimed, start) : 0 };
}

describe("what he does after the roll (Sol's read of f94f2a52)", () => {
  const AI = ARCHER_AI as unknown as { rollRanMin: number };
  const tally = (l: { end: string }[]) => {
    const n = new Map<string, number>();
    for (const q of l) n.set(q.end, (n.get(q.end) ?? 0) + 1);
    return [...n].sort((p, q) => q[1] - p[1]).map(([k, c]) => `${k} ${c}`).join(', ');
  };

  it('he rolls toward her or away and runs on as he ran before it: the arrow passes on the side he came from', T, () => {
    let id = 20_000;
    const play = (turns: boolean) =>
      [12, 15, 25, 30].flatMap((d) => [0, 180].flatMap((deg) => [1, -1].flatMap((ran) => [0.33, 0.45, 0.6, 0.75, 0.85].map((t) => rollThen({ id: id++, d, ran, t, deg, then: [turns ? -ran : ran, 0] })))));
    const on = play(false);
    const back = play(true);
    const kept = AI.rollRanMin;
    AI.rollRanMin = Infinity; // (the control: the side by the roll alone, as it was)
    let before: typeof on;
    try {
      before = play(false);
    } finally {
      AI.rollRanMin = kept;
    }
    console.log(`[roll] toward or away, then on as he ran: ${tally(on)} of ${on.length} | the side by the roll alone: ${tally(before)} | (printed) he turns round after it: ${tally(back)}`);
    expect(on.filter((q) => q.end === 'missed').length).toBeGreaterThanOrEqual(0.9 * on.length);
    expect(back.filter((q) => q.end === 'missed').length, 'even turning round').toBeGreaterThanOrEqual(0.9 * back.length);
  });

  it('he runs across, rolls away and runs on, 27 deg off her line: missed, as without the rule (at 25 deg she hit him 4.7 m past the place he left)', T, () => {
    const one = (ran: 1 | -1) => rollThen({ id: 23598, d: 12, ran, t: 0.71, deg: 180, then: [ran, 0], sprint: true }).end;
    const ends = [one(1), one(-1)];
    console.log(`[roll] rolls away 27 deg off her line and runs on: ${ends.join(', ')}`);
    expect(ends).toEqual(['missed', 'missed']);
  });

  it('he sprints on the way he rolled, toward her or slantwise past her: it misses, and she does not lose sight of him over it', T, () => {
    let id = 21_000;
    const bad: string[] = [];
    let all = 0;
    let missed = 0;
    for (const d of [7.02, 8.5, 10, 12, 15, 20]) {
      const row: string[] = [];
      for (const deg of [0, 12, 24, 40, 60, 90]) {
        const one = [0.17, 0.25, 0.33, 0.5, 0.6, 0.75].flatMap((t) => [1, -1].map((s) => {
          const q = (deg * s * PI) / 180;
          const plan = { d, ran: 0, t, deg: deg * s, then: [Math.sin(q), Math.cos(q)] as [number, number], sprint: true };
          return { t, now: rollThen({ ...plan, id: id++ }), off: rollThen({ ...plan, id: id++, change: false }) };
        }));
        const hits = one.filter((q) => q.now.end === 'hit').map((q) => q.t);
        row.push(`${deg}°: ${tally(one.map((q) => q.now))}${hits.length ? ` (hit when he rolled at ${[...new Set(hits)].join(', ')} s)` : ''}, without the rule ${tally(one.map((q) => q.off))}`);
        for (const q of one) {
          if (q.now.end !== 'hit' && q.now.end !== 'missed' && q.off.end === 'missed') bad.push(`${d} m, ${deg}°, ${q.t} s: ${q.now.end}, without the rule she shoots and misses`);
          if (d >= 10) {
            all++;
            if (q.now.end !== 'hit') missed++;
          }
        }
      }
      console.log(`[roll] rolls and sprints on, from ${d} m: ${row.join(' · ')}`);
    }
    for (const b of bad) console.log(`[roll]   CALLED OFF ${b}`);
    console.log(`[roll] from 10 m and farther: ${missed} of ${all} do not hit him`);
    expect(missed).toBeGreaterThanOrEqual(0.9 * all);
    expect(bad).toEqual([]);
  });

  it('another arrow lands close by: the roll calls no draw off whose first aim would miss him, whether he stops after it or runs on', T, () => {
    let id = 22_000;
    const lost: string[] = [];
    const fair: string[] = [];
    const ends: string[] = [];
    let n = 0;
    const q = (60 * PI) / 180;
    for (const t of [0.5, 0.75]) {
      const one = id++; // (the same archer in all of them: her draw begins on the same step)
      const plan = { id: one, d: 12, ran: 0, t, deg: 60 };
      const free = rollThen({ ...plan, then: null }).win!;
      for (let k = 0; k <= 12; k++) {
        const other = free.to + 0.74 + 0.01 * k;
        const now = rollThen({ ...plan, then: null, other });
        const stops = rollThen({ ...plan, then: null, other, change: false });
        const runs = rollThen({ ...plan, then: [Math.sin(q), Math.cos(q)], other, change: false });
        n++;
        const what = `${t} s, ${(other - free.to).toFixed(2)}: ${now.end} / ${stops.end}, ${runs.end}`;
        ends.push(what);
        if (now.end !== 'missed' && stops.end === 'missed') (runs.end === 'hit' ? fair : lost).push(what);
      }
    }
    console.log(`[roll]   (roll at, the other arrow behind: with the rule / without it if he stops, if he runs on) ${ends.join(' · ')}`);
    console.log(`[roll] another arrow 0.74 to 0.86 s behind hers: ${lost.length} of ${n} draws lost to the rule though the first aim would miss him either way${lost.length ? `: ${lost.join('; ')}` : ''}; ${fair.length} called off because it would strike him if he ran on${fair.length ? `: ${fair.join('; ')}` : ''}`);
    expect(lost).toEqual([]);
  });
});

describe('an ally in the new line', () => {
  /** She at 25 m, a blade of another group (unaware, its back to him) held at `ally()`; he rolls 0.75 s into the draw. */
  function withAlly(id: number, gait: Gait, way: Way, ally: (rolledAt: Vec3 | null) => { x: number; z: number }) {
    const w = arena([archerSpawn(id, at(0, 0, 25), PI, { watch: [at(0, 1.2, 0)] }), bladeSpawn(id + 1, at(-40, 0, 40), 0, { groupId: 2 })], at(gait === 'stand' ? 0 : -8, 0, 0), { level: LEVEL });
    const a = w.archers[0];
    w.run(0.1);
    a.notice(w.ctx(), { ...w.player.pos }, 'group'); // (her alone)
    let from: Vec3 | null = null;
    let letGo = false;
    let drawn = false;
    let clear: boolean | null = null;
    const heading: Action[] = ['left']; // (camera yaw 0: +x)
    w.run(8, (t) => {
      const s = a.drawStartedAt();
      if (s !== null) drawn = true;
      const press = from === null && s !== null && t >= s + 0.75 - 1e-9;
      if (press) from = { ...w.player.pos };
      pin(a, 0, 25);
      const p = ally(from);
      pin(w.blades[0], p.x, p.z);
      const keys = from ? keysOf(way, heading) : heading;
      if (press) {
        letGo = true;
        return w.input(keys, ['dodge']);
      }
      const up: Action[] = letGo ? ['dodge'] : [];
      letGo = false;
      return gait === 'stand' ? w.input([], [], up) : moving(w, gait, keys, [], up);
    }, () => {
      const r = w.releases()[0];
      if (r && clear === null) {
        const bow = r.p.pos as Vec3;
        clear = !a.friendOnPath(w.ctx(), bow, solveShot(bow, a.debug().predicted!));
      }
      return r !== undefined || (drawn && a.drawStartedAt() === null);
    });
    return { a, clear: clear as boolean | null, predicted: a.debug().predicted, stats: a.rollStats, aborts: a.aborts };
  }
  /** Half way between her and the place he rolled from; far off until he rolls. */
  const between = (rolledAt: Vec3 | null) => (rolledAt ? { x: rolledAt.x / 2, z: (rolledAt.z + 25) / 2 } : { x: -40, z: 40 });

  it('she does not shoot him: the other side, the old aim if it cannot catch the roll, else no arrow', T, () => {
    const seeds = [0, 1, 2, 3, 4, 5];
    const on = seeds.map((s) => withAlly(8000 + s * 10, 'run', 'on', between));
    const back = seeds.map((s) => withAlly(8100 + s * 10, 'run', 'back', between));
    // (1.1 m beside the line to him: free of the straight shot, in the way of the one past that side)
    const beside = seeds.map((s) => ({ side: s % 2 ? 1 : -1, r: withAlly(8200 + s * 10, 'stand', 'toward', () => ({ x: (s % 2 ? 1 : -1) * 1.1, z: 12.5 })) }));
    const row = (name: string, l: ReturnType<typeof withAlly>[]) =>
      console.log(`[roll] an ally in the line, ${name}: ${l.map((r) => `${r.clear === null ? 'no arrow' : r.clear ? 'clear of him' : 'THROUGH HIM'} (turned ${r.stats.reaimed}, kept ${r.stats.kept}, off ${r.stats.calledOff})`).join(' · ')}`);
    row('he rolls on', on);
    row('he rolls back', back);
    row('he rolls toward her, the ally beside the line', beside.map((b) => b.r));
    for (const r of [...on, ...back, ...beside.map((b) => b.r)]) expect(r.clear).not.toBe(false);
    for (const r of [...on, ...back]) {
      expect(r.stats.reaimed + r.stats.kept, 'loosed clear of him').toBe(1);
      expect(r.clear, 'and loosed').toBe(true);
    }
    for (const { side, r } of beside) {
      expect(r.stats.reaimed).toBe(1);
      expect(r.clear).toBe(true);
      expect(r.predicted!.x * side, 'past his other side').toBeLessThan(0);
    }
  });
});

describe('nobody rolls', () => {
  it('60 s of a fight with two archers and a blade: step for step the same', T, () => {
    const play = (change: boolean) => {
      const w = arena([archerSpawn(9001, at(-8, 0, 22), PI), archerSpawn(9002, at(8, 0, 22), PI), bladeSpawn(9003, at(0, 0, 12), PI)], at(0, 0, 0), { level: LEVEL });
      for (const a of w.archers) a.rollBreaksLead = change;
      w.run(0.1);
      w.alertAll();
      const rng = new Rng(4711);
      let keys: Action[] = [];
      let until = 0;
      const steps: string[] = [];
      // (he runs, sprints, turns, stops and jumps; no blows: the archers are to live and shoot for the whole minute)
      w.run(60, (t) => {
        const pressed: Action[] = [];
        if (t >= until) {
          until = t + rng.range(0.3, 1.2);
          const p = w.player.pos;
          const x: Action = Math.abs(p.x) > 12 ? (p.x > 0 ? 'right' : 'left') : rng.pick<Action>(['left', 'right']);
          const z: Action = Math.abs(p.z) > 12 ? (p.z > 0 ? 'back' : 'forward') : rng.pick<Action>(['forward', 'back']);
          keys = rng.pick<Action[]>([[x], [x], [z], [x, z], [x, 'sprint'], [x, z, 'sprint'], []]);
          if (rng.chance(0.2)) pressed.push('jump');
        }
        return w.input(keys, pressed);
      }, () => {
        healed(w);
        steps.push([w.player, ...w.enemies].map((a) => {
          const v = a.view();
          return `${v.pos.x},${v.pos.y},${v.pos.z},${v.yaw},${v.anim},${v.hp},${v.aim ? `${v.aim.x},${v.aim.y},${v.aim.z}` : '-'}`;
        }).join(';') + `|${w.kit.projectiles().map((p) => `${p.view().pos.x},${p.view().pos.y},${p.view().pos.z}`).join(';')}`);
      });
      return { steps, arrows: w.releases().length, hits: w.arrowHits().length, rolls: w.events('dodge', (p) => p.id === w.player.id).length };
    };
    const now = play(true);
    const before = play(false);
    const differs = now.steps.findIndex((s, k) => s !== before.steps[k]);
    console.log(`[roll] nobody rolls: ${now.steps.length} steps, ${now.arrows} arrows, ${now.hits} hits, ${now.rolls} rolls · before ${before.arrows} arrows, ${before.hits} hits · first step that differs: ${differs < 0 ? 'none' : `${differs} (${(differs * FIXED_DT).toFixed(2)} s)`}`);
    expect(now.steps.length).toBe(before.steps.length);
    expect(now.rolls).toBe(0);
    expect(now.arrows).toBeGreaterThan(5);
    expect(differs).toBe(-1);
  });
});

describe.runIf(longForm())('how often a roll fails, by distance (the captain, 4379cf48; long form)', () => {
  it('200 rolls and more at each distance, with the rule and without: he turns round every 10 m, or runs 40 m each way', { timeout: 3_600_000 }, () => {
    for (const turn of [5, 20])
      for (const d of [15, 20, 25, 30, 35, 39.5]) {
        const sum = (change: boolean) => {
          let rolls = 0, hits = 0, near = 0, arrows = 0, least = 0;
          for (let seed = 101; seed <= 114; seed++) {
            const r = roller([at(0, 0, d)], 60, seed, change, turn);
            rolls += r.rolls;
            hits += r.hits;
            arrows += r.arrows.length;
            near += r.struckFar.filter((f) => f <= 1.5).length;
            least = Math.max(least, r.hits);
          }
          return { rolls, hits, near, arrows, least };
        };
        const now = sum(true), before = sum(false);
        const say = (q: typeof now) => `${q.hits} hits in ${q.rolls} rolls (${((100 * q.hits) / Math.max(1, q.rolls)).toFixed(1)} %), ${q.near} of them within 1.5 m of where he began it, ${q.arrows} arrows, at most ${q.least} in one fight`;
        console.log(`[roll-far] ${d} m, he turns round every ${2 * turn} m: with the rule ${say(now)} | without ${say(before)}`);
        expect(now.rolls).toBeGreaterThanOrEqual(200);
      }
  });
});

describe('it asks where he can be, not at what angle he rolled', () => {
  const dirOf = (deg: number): [number, number] => [Math.sin((deg * PI) / 180), Math.cos((deg * PI) / 180)];
  const back = (deg: number): [number, number] => [-dirOf(deg)[0], -dirOf(deg)[1]];
  type End = ReturnType<typeof rollThen>;
  const shot = (q: End) => q.end === 'hit' || q.end === 'missed';
  const missedOf = (l: End[]) => pct(l.filter((q) => q.end === 'missed').length, l.filter(shot).length);
  const hitShare = (l: End[]) => l.filter((q) => q.end === 'hit').length / Math.max(1, l.filter(shot).length);

  it('matched shots, with the rule and without: from 10 m on 95 of 100 miss, and next to none is made worse', { timeout: 3_600_000 }, () => {
    const ds = [7.02, 8.5, 10, 12, 15, 20, 25, 30], ts = [0.15, 0.17, 0.25, 0.37, 0.55, 0.62, 0.71, 0.82], degs = [0, 12, 24, 26, 40, 60, 90, 120, 155, 180], rans = [0, 1, -1];
    let id = 30_000;
    const all: { d: number; what: string; now: End; off: End }[] = [];
    ds.forEach((d, i) => ts.forEach((t, j) => degs.forEach((deg, k) => rans.forEach((ran, l) => {
      const one = id++;
      if (!longForm() && (i + j + k + l) % 3) return; // (every third, of every kind alike)
      const plan = { id: one, d, ran, t, deg, then: (ran ? [ran, 0] : dirOf(deg)) as [number, number], sprint: true };
      all.push({ d, what: `id ${one}: ${d} m, ${t} s, ${deg}°, ran ${ran}`, now: rollThen(plan), off: rollThen({ ...plan, change: false }) });
    }))));
    const table = (l: typeof all) => {
      const n = new Map<string, number>();
      for (const q of l) n.set(`${q.now.end} / ${q.off.end}`, (n.get(`${q.now.end} / ${q.off.end}`) ?? 0) + 1);
      return [...n].sort((p, q) => q[1] - p[1]).map(([k, c]) => `${k} ${c}`).join(', ');
    };
    for (const d of ds) console.log(`[roll] matched at ${d} m (with the rule / without): ${table(all.filter((q) => q.d === d))}`);
    const far = all.filter((q) => q.d >= 10);
    const worse = (l: typeof all) => l.filter((q) => q.now.end === 'hit' && q.off.end === 'missed');
    for (const q of worse(all)) console.log(`[roll]   hit / missed: ${q.what}, ${q.now.far.toFixed(2)} m from where he rolled`);
    for (const q of all) if (!shot(q.now) && q.off.end === 'missed') console.log(`[roll]   called off (${q.now.end}) / missed: ${q.what}`);
    console.log(`[roll] matched, all ${all.length}: ${table(all)} | from 10 m on, ${far.length}: ${table(far)}; missed ${missedOf(far.map((q) => q.now))}, without the rule ${missedOf(far.map((q) => q.off))}; made worse ${worse(far).length}`);
    expect(far.filter((q) => shot(q.now)).length, 'arrows').toBeGreaterThan(0.8 * far.length);
    expect(hitShare(far.map((q) => q.now))).toBeLessThanOrEqual(0.05);
    expect(worse(far).length, 'hit / missed').toBeLessThanOrEqual(5);
  });

  it("the review's two kept aims: an ally in the new lane, another arrow close behind", T, () => {
    const ally = rollThen({ id: 26207, d: 12, ran: 0, t: 0.5, deg: 90, then: [1, 0], sprint: true, ally: true });
    const plan = { id: 24155, d: 25, ran: 0, t: 0.55, deg: 60 };
    const free = rollThen({ ...plan, then: null }).win!;
    const other = rollThen({ ...plan, then: dirOf(60), sprint: true, other: free.to + 0.81 });
    console.log(`[roll] 26207, an ally in the lane: ${ally.end}, aimed ${ally.aside.toFixed(2)} m from where he rolled · 24155, another arrow 0.81 s behind: ${other.end}, aimed ${other.aside.toFixed(2)} m from it`);
    expect(ally.end).not.toBe('hit');
    expect(other.end).not.toBe('hit');
  });

  it('he turns back: rolls against his run and goes on as he came, or rolls and runs straight back', T, () => {
    let id = 33_000;
    const pair = (plan: Omit<Then, 'id' | 'change'>) => {
      const one = id++;
      return { now: rollThen({ ...plan, id: one }), off: rollThen({ ...plan, id: one, change: false }) };
    };
    const say = (name: string, l: ReturnType<typeof pair>[]) => console.log(`[roll] ${name}: missed ${missedOf(l.map((q) => q.now))}, without the rule ${missedOf(l.map((q) => q.off))}`);
    const against: ReturnType<typeof pair>[] = [];
    for (const d of [15, 25, 30, 35]) {
      const l = [1, -1].flatMap((ran) => [0.33, 0.5, 0.62, 0.71, 0.85].flatMap((t) => [false, true].map((sprint) => pair({ d, ran, t, deg: -90 * ran, then: [ran, 0], sprint }))));
      say(`rolls against his run and goes on as he came, at ${d} m`, l);
      against.push(...l);
    }
    say('rolls against his run and goes on as he came, all', against);
    const straight: ReturnType<typeof pair>[] = [];
    for (const sprint of [false, true]) {
      const l = [12, 15, 25, 30, 35].flatMap((d) => [0, 60, 90, 120, 180].flatMap((deg) => [0, 1, -1].flatMap((ran) => (longForm() ? [0.33, 0.5, 0.62, 0.71, 0.85] : [0.33, 0.62, 0.85]).map((t) => pair({ d, ran, t, deg, then: back(deg), sprint })))));
      say(`rolls and ${sprint ? 'sprints' : 'runs'} straight back`, l);
      straight.push(...l);
    }
    say('rolls and goes straight back, all', straight);
    expect(against.filter((q) => shot(q.now)).length, 'arrows').toBeGreaterThan(0.9 * against.length);
    expect(straight.filter((q) => shot(q.now)).length, 'arrows').toBeGreaterThan(0.9 * straight.length);
    expect(hitShare(against.map((q) => q.now)), 'against his run').toBeLessThanOrEqual(0.1);
    expect(hitShare(straight.map((q) => q.now)), 'straight back').toBeLessThanOrEqual(0.09);
  });

  it('a bow of 60 m: whatever he does after the roll, 9 of 10 miss', T, () => {
    const A = ARCHER as unknown as { maxRange: number; visionRangeAlert: number; arrowLife: number };
    const was = { maxRange: A.maxRange, visionRangeAlert: A.visionRangeAlert, arrowLife: A.arrowLife }, life = ARROW.life;
    const cells: { name: string; l: End[] }[] = [];
    try {
      Object.assign(A, { maxRange: 60, visionRangeAlert: 64, arrowLife: 2.2 });
      ARROW.life = 2.2; // (it copied the life when it was loaded)
      let id = 36_000;
      const after: { name: string; then: (deg: number, ran: number) => [number, number] | null; sprint?: boolean }[] = [
        { name: 'stops', then: () => null },
        { name: 'runs on', then: (deg) => dirOf(deg) },
        { name: 'sprints on', then: (deg) => dirOf(deg), sprint: true },
        { name: 'runs on as he came', then: (_, ran) => [ran, 0] },
        { name: 'runs back', then: (deg) => back(deg) },
      ];
      // (0.1 m inside her reach: it is taken from the bow, which she holds out toward him)
      for (const d of [45, 59.9])
        for (const g of after) {
          const l = [0, 60, 90, 180, -90, -120].flatMap((deg) => [0.33, 0.6, 0.75, 0.85].flatMap((t) => [1, -1].map((ran) => rollThen({ id: id++, d, ran, t, deg, then: g.then(deg, ran), sprint: g.sprint }))));
          const off = l.filter(shot).map((q) => q.aside).sort((p, q) => p - q);
          const m = (k: number) => `${(off[Math.floor(k * (off.length - 1))] ?? 0).toFixed(1)} m`;
          cells.push({ name: `${g.name}, ${d} m`, l });
          console.log(`[roll] a bow of 60 m, at ${d} m, he ${g.name}: missed ${missedOf(l)} of ${l.length}; she aims beside the place he left by ${m(0.5)} (median), ${m(0.9)} (9 of 10), ${m(1)} (at most)`);
        }
    } finally {
      Object.assign(A, was);
      ARROW.life = life;
    }
    for (const c of cells) {
      expect(c.l.filter(shot).length, `${c.name}: arrows`).toBeGreaterThan(0.9 * c.l.length);
      expect(hitShare(c.l), `${c.name}: hit`).toBeLessThanOrEqual(0.1);
    }
  });
});
