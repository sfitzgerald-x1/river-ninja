// THE RIM OF A QUIET PLACE (HUNT_QUIET; the Mechanics Lead): stepping over it on every warning, and out again to strike, is no better than a
// roll: he is struck at least as often per warning. Were an open strike void in there, the rim would be a switch he could flip at every attack.
// The REAL player lives 0.2 m outside the rim and answers in one of four ways, on the same fields. Rates are compared, never totals: where he
// is decides how many warnings he gets (none opens until he has been out for 4 s).
import { afterEach, describe, expect, it } from 'vitest';
import type { Hunt } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { PHANTOM } from '../shared/tuning';
import { HUNT_WAVES } from './hunt';
import { at, huntField, huntWorldReal } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Quiet = NonNullable<Hunt['quiet']>;
type Way = 'N' | 'R' | 'S' | 'S1';
type Press = 'dodge' | 'attack' | null;
/** runs a way, the seconds counted in each, and the seconds he stands there before they count (the warnings laid for his run up are over) */
const SEEDS = 20, LIVE = 60, SETTLE = 9;
const REACTS = [0.25, 0.45], DEEP = { S: 3, S1: 1.5 };
const T = 300_000, W0 = { ...HUNT_WAVES };
afterEach(() => {
  Object.assign(HUNT_WAVES, W0);
});
const RIM = 10, PLACE: Quiet = [{ pos: at(0, 0, 0), radius: RIM }], SPOT = { x: 0, z: -RIM - 0.2 };
const within = (q: { x: number; z: number }) => Math.hypot(q.x, q.z) <= RIM;
/** a warning to its cut; its leap and its reach (m); how near a hunter must be for his sword (its 2.1 m, its step of at most 1.6 m) */
const CUT = PHANTOM.appearTell + PHANTOM.leapTime, REACH = PHANTOM.leapSpeedMax * PHANTOM.leapTime + PHANTOM.strikeRadius, SWORD = 3.4;
/** he looks out of the place (−z) */
const OUT = Math.PI, HP = 1e6;

/** One hunter near his way up, so that it always hears him; the other, called by the hunt, on any side of the place. */
const posts = (k: number) => {
  const on = (deg: number, r: number) => at(Math.sin((deg * Math.PI) / 180) * r, 0, -Math.cos((deg * Math.PI) / 180) * r);
  return [on((k % 2 ? -1 : 1) * (12 + (k % 7) * 2), 18 + (k % 4)), on(40 + (k * 280) / (SEEDS - 1), 13 + (k % 5))];
};

interface Warning {
  t: number; by: number; x: number; z: number;
  /** its place at most REACH from him as it opened; he inside the place then; his distance from his spot then */
  near: boolean; heIn: boolean; off: number;
  /** the time of its cut (NaN: none fell), the hunter's distance from him then, he in a roll's i-frames then */
  cut: number; gap: number; safe: boolean;
  hit: boolean; hitIn: boolean; answered: boolean;
}

function play(way: Way, react: number, k: number) {
  Object.assign(HUNT_WAVES, { wave: 1e9 }); // (one endless wave: no lull keeps the hunters off)
  const f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: posts(k) });
  f.hunt.quiet = PLACE;
  const w = huntWorldReal(f.level, at(0, 0, -30), 0, { activation: k % 2 === 0 }) as B, p = w.player, sim = w.sim;
  // (nobody dies: hits are counted by their events, never read off the health)
  for (const a of [p, ...w.hunters]) Object.assign(a.health, { hp: HP, max: HP });

  const all: Warning[] = [];
  let from = Infinity, rolls = 0, sword = 0, swordIn = 0, inside = 0, steps = 0, stray = 0;
  const counts = () => sim.time >= from && sim.time < from + LIVE;
  const last = (by: number) => {
    for (let i = all.length - 1; i >= 0; i--) if (all[i].by === by) return sim.time - all[i].t < CUT + 0.1 ? all[i] : undefined;
    return undefined;
  };
  sim.events.on('enemyTelegraph', (e: B) =>
    all.push({
      t: sim.time, by: e.enemyId, x: e.pos.x, z: e.pos.z, near: Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) <= REACH, heIn: within(p.pos),
      off: Math.hypot(p.pos.x - SPOT.x, p.pos.z - SPOT.z), cut: NaN, gap: NaN, safe: false, hit: false, hitIn: false, answered: false,
    }));
  sim.events.on('swipe', (e: B) => {
    const q = e.ownerId === p.id ? undefined : last(e.ownerId);
    if (q) Object.assign(q, { cut: sim.time, gap: Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z), safe: p.motor.dodgeInvulnerable });
  });
  sim.events.on('hit', (e: B) => {
    if (e.attackerId === p.id) {
      if (counts()) sword++, within(p.pos) && swordIn++;
    } else if (e.targetId === p.id) {
      const q = last(e.attackerId);
      if (q) Object.assign(q, { hit: true, hitIn: within(p.pos) });
      else if (counts()) stray++;
    }
  });
  sim.events.on('dodge', (e: B) => e.id === p.id && counts() && rolls++);

  // HIS INPUT, made anew each step: a direction on the ground becomes the stick, turned by where he looks
  let yaw = OUT, sx = 0, sz = 0, press: Press = null, letGo = false;
  const stick = (x: number, z: number, m: number) => {
    const l = Math.hypot(x, z) || 1;
    (sx = (x / l) * m), (sz = (z / l) * m);
  };
  /** to (x, z): the run, eased (the stick's own speeds) so that he stops there and not beyond it */
  const go = (x: number, z: number, round: boolean) => {
    let dx = x - p.pos.x, dz = z - p.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.03) return;
    (dx /= d), (dz /= d);
    if (round) for (const h of w.hunters) {
      if (!h.alive() || h.noBodyContact || h.noPlayerContact) continue;
      const hx = h.pos.x - p.pos.x, hz = h.pos.z - p.pos.z, hd = Math.hypot(hx, hz);
      if (hd > 1.2 || hd < 1e-6 || (hx * dx + hz * dz) / hd < 0.5) continue;
      if (Math.hypot(h.pos.x - x, h.pos.z - z) < 0.85 && !within(p.pos)) return; // (it stands on his spot: he waits beside it)
      // round it, by the side that leads away from the place
      const c = Math.cos(1.1), n = Math.sin(1.1), a = { x: dx * c - dz * n, z: dx * n + dz * c }, b = { x: dx * c + dz * n, z: -dx * n + dz * c };
      const o = a.x * p.pos.x + a.z * p.pos.z > b.x * p.pos.x + b.z * p.pos.z ? a : b;
      return stick(o.x, o.z, 0.6);
    }
    stick(dx, dz, d > 0.18 ? Math.min(1, Math.sqrt(100 * d) / 8.5) : 0.45);
  };
  const byId = new Map<number, B>(w.hunters.map((h: B) => [h.id, h]));
  let swung = -Infinity;

  /** what he does on this step (he has lived there for SETTLE s) */
  const answer = (t: number) => {
    // The warnings still open that can reach him, the one that cuts first in front. A second one waits its turn: he rolls for it once the first
    // has cut (at once, if its own `react` is past); inside, he stays in until both have cut.
    // (all warnings last equally long, so the order they opened in is the order they cut in)
    let q: Warning | undefined, done: Warning | undefined;
    for (let i = Math.max(0, all.length - 6); i < all.length; i++) {
      const e = all[i];
      if (!e.near || e.t < from) continue;
      if (!Number.isNaN(e.cut) || t > e.t + CUT + 0.05) done = e;
      else q ??= e;
    }
    const due = !!q && t >= q.t + react - 1e-9;
    if (way === 'R') {
      if (q && due) {
        if (q.answered) return; // (rolling, or up again and waiting for the cut before he walks back)
        q.answered = true;
        // along the rim (at a right angle to the line from the place's middle, so always outside it), away from the hunter's mark
        let x = -p.pos.z, z = p.pos.x;
        if ((q.x - p.pos.x) * x + (q.z - p.pos.z) * z > 0) (x = -x), (z = -z);
        stick(x, z, 1);
        press = 'dodge';
        return;
      }
    } else if (way !== 'N') {
      if (q && due) {
        // straight in, on the line to the place's middle, no deeper than DEEP; there he stands until it has cut
        const r = Math.hypot(p.pos.x, p.pos.z) || 1, to = RIM - DEEP[way];
        return go((p.pos.x / r) * to, (p.pos.z / r) * to, false);
      }
      // out again: his sword, from outside only, while the hunter recovers and is within reach (he does not run after it)
      const foe = done && !Number.isNaN(done.cut) && t < done.cut + PHANTOM.recover ? byId.get(done.by) : null;
      if (foe?.alive() && Math.hypot(p.pos.x, p.pos.z) > RIM + 0.05 && Math.hypot(foe.pos.x - p.pos.x, foe.pos.z - p.pos.z) <= SWORD) {
        yaw = Math.atan2(foe.pos.x - p.pos.x, foe.pos.z - p.pos.z);
        if (t - swung >= 0.3) (press = 'attack'), (swung = t); // (the stick at rest: the plain swing, not one of the stick's strokes)
        return;
      }
    }
    go(SPOT.x, SPOT.z, true); // (a hit has thrown him off it, or his answer has taken him away)
  };

  for (let i = 0; i < (12 + SETTLE + LIVE + 1) * 60 && sim.time < from + LIVE + 1; i++) {
    const t = sim.time;
    (yaw = OUT), (sx = sz = 0), (press = null as Press); // (its whole type: `answer` sets it)
    if (t >= from) answer(t);
    else go(SPOT.x, SPOT.z, true);
    const inp = scriptedInput([], press ? [press] : [], letGo ? ['attack'] : [], yaw) as B;
    letGo = press === 'attack'; // (a click: let go on the next step, never a charge)
    const s = Math.sin(yaw), c = Math.cos(yaw);
    inp.move = { x: sz * s - sx * c, y: sx * s + sz * c };
    inp.cameraPos = at(p.pos.x - s * 4, p.pos.y + 2.2, p.pos.z - c * 4);
    w.step(inp);
    if (from === Infinity && Math.hypot(p.pos.x - SPOT.x, p.pos.z - SPOT.z) < 0.1) from = sim.time + SETTLE;
    if (counts()) steps++, within(p.pos) && inside++;
  }
  const near = all.filter((e) => e.near && e.t >= from && e.t < from + LIVE);
  return { near, opened: all.filter((e) => e.heIn).length, rolls, sword, swordIn, inside, steps, stray, far: all.filter((e) => !e.near && e.hit && e.t >= from).length, both: new Set(near.map((e) => e.by)).size === 2 };
}

/** all the runs of one way at one react, together */
function runs(way: Way, react: number) {
  const r = Array.from({ length: SEEDS }, (_, k) => play(way, react, k));
  const sum = (g: (q: (typeof r)[0]) => number) => r.reduce((n, q) => n + g(q), 0);
  const near = r.flatMap((q) => q.near), cuts = near.filter((e) => !Number.isNaN(e.cut)), hits = near.filter((e) => e.hit).length;
  const o = { way, react, warnings: near.length, hits, per10: near.length ? (10 * hits) / near.length : NaN, opened: sum((q) => q.opened), fewest: Math.min(...r.map((q) => q.near.length)) };
  const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN).toFixed(2);
  console.log(
    `[rim] ${way}${way === 'N' ? '' : ` react ${react}`}: ${o.warnings} warnings that could reach him (${(o.warnings / SEEDS).toFixed(1)} a run, fewest ${o.fewest}); hits on him ${hits}, per 10 warnings ${o.per10.toFixed(2)}; ` +
    `his sword hit ${sum((q) => q.sword)} (${sum((q) => q.swordIn)} from inside); inside ${((100 * sum((q) => q.inside)) / sum((q) => q.steps)).toFixed(1)} % of the time, hit in there ${near.filter((e) => e.hitIn).length}; opened with him inside ${o.opened} ` +
    `| ${cuts.length} cuts fell, the hunter ${mean(cuts.map((e) => e.gap))} m from him; he was ${mean(near.map((e) => e.off))} m off his spot as they opened (within 0.1 m: ${near.filter((e) => e.off <= 0.1).length}); ` +
    `${sum((q) => q.rolls)} rolls, ${cuts.filter((e) => e.safe).length} cuts in their i-frames; both hunters warned him in ${r.filter((q) => q.both).length} of ${SEEDS} runs; hits by a warning out of reach ${sum((q) => q.far)}, by none ${sum((q) => q.stray)}`,
  );
  return o;
}
type Runs = ReturnType<typeof runs>;
/** played once, read by both rows (N never answers: one set serves both reacts) */
let played: { n: Runs; sets: { react: number; R: Runs; S: Runs; S1: Runs }[] } | null = null;
const field = () => {
  if (played) return played;
  const n = runs('N', 0), sets = REACTS.map((react) => ({ react, R: runs('R', react), S: runs('S', react), S1: runs('S1', react) }));
  for (const q of sets) console.log(`[rim] react ${q.react}: hits per 10 warnings: roll ${q.R.per10.toFixed(2)}, in 3 m ${q.S.per10.toFixed(2)} (${(q.S.per10 - q.R.per10).toFixed(2)} more), in 1.5 m ${q.S1.per10.toFixed(2)} (${(q.S1.per10 - q.R.per10).toFixed(2)} more); nothing ${n.per10.toFixed(2)}`);
  return (played = { n, sets });
};

describe('THE RIM OF A QUIET PLACE', () => {
  it('the field: one who does nothing is struck, every way is warned often enough, no warning opens with him inside', () => {
    const { n, sets } = field();
    expect(n.per10).toBeGreaterThanOrEqual(6);
    for (const q of [n, ...sets.map((e) => e.R)]) expect(q.warnings / SEEDS, `${q.way} ${q.react}: warnings a run`).toBeGreaterThanOrEqual(8);
    // (the hunt withdraws while he is inside and for 4 s after: fewer for these two; the print says how many)
    for (const q of sets.flatMap((e) => [e.S, e.S1])) expect(q.warnings / SEEDS, `${q.way} ${q.react}: warnings a run`).toBeGreaterThanOrEqual(3);
    for (const q of [n, ...sets.flatMap((e) => [e.R, e.S, e.S1])]) expect(q.opened, `${q.way} ${q.react}: opened with him inside`).toBe(0);
  }, T);

  // THE QUESTION. Were an open strike void in there, or called off as he steps in, he would be struck there less often than a roll lets him be.
  it.each(REACTS.map((react, i) => [react, i] as [number, number]))('stepping in on every warning, %s s after it opens, is struck at least as often per warning as a roll', (_react, i) => {
    const { R, S, S1 } = field().sets[i];
    expect(S.per10, 'in as deep as he gets, at most 3 m').toBeGreaterThanOrEqual(R.per10);
    expect(S1.per10, 'in 1.5 m').toBeGreaterThanOrEqual(R.per10);
  }, T);
});
