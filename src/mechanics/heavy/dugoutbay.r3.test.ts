// THE BLUE KNIGHT's BAY, row 3: THE EDGE DANCER AT THE GAP. First how far east the knight comes for a player who stands outside. Then a player who steps
// to and fro every 0.6 s, 1.75 to 2.4 m beyond that place, and swings whenever he is nearer than 2.15 m to it; against the same dancer and the same
// knight on flat open ground with no leash. He answers no warning: he only steps and swings.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import { Rng } from '../../core/math';
import { PLAYER, HEAVY } from '../shared/tuning';
import { bay, begin, type Bench, decent, DT, GAP, type Ground, med, ON, press, say, show, T, wayPoints, type XZ } from './dugoutbay.testkit';
import { flatLevel } from './testkit';

const SEEDS = 20;
const LIMIT = 60;
const NEAR = 1.75, FAR = 2.4, SWINGS = 2.15;
const EVERY = Math.round(0.6 / DT);
const apart = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);

/** he walks to `q` and stands there; far off (knocked away) he runs, round what is in the way */
function walks(b: Bench, home: () => XZ): (pressed?: 'attack') => void {
  let n = 0, field: Float64Array | null = null, goal: XZ | null = null;
  return (pressed) => {
    n++;
    const q = home(), d = apart(b.p.pos, q);
    let dir: XZ | null = d > 0.1 ? { x: q.x - b.p.pos.x, z: q.z - b.p.pos.z } : null;
    if (b.ground && d > 1.2) {
      if (!field || goal !== q || n % 12 === 0) (field = b.ground.field(q, null)), (goal = q);
      dir = b.ground.way(b.p.pos, q, field, null).dir;
    }
    b.step(press(b, dir, pressed ? [pressed] : [], [], d < 1.2));
  };
}

/** HOW FAR EAST HE COMES: a player with hearts enough stands outside for 12 s, at places 0.5 m apart along the way out */
function farthest(): { feet: XZ; any: XZ } {
  const { level, knight, ground } = bay();
  let feet: XZ = { x: -Infinity, z: 0 }, any = feet;
  for (const q of wayPoints(0.5)) {
    if (q.x < GAP.x1 + 1 || q.x > -41 || !ground.free(q.x, q.z)) continue;
    const b = begin({ level, knight, ground, at: q, awake: true, hearts: 99 });
    const go = walks(b, () => q);
    while (b.t() < 12 && b.p.alive()) go();
    say('r3', `a player at ${show(q)}, ${apart(q, knight.pos).toFixed(1)} m from his post: he comes to ${show(b.s.eastFeet)} on his feet, ${show(b.s.eastAny)} with his lunges; ${b.s.blows} blows, ${b.s.hearts} hearts${b.s.stuckKnight.length ? `; THE KNIGHT STUCK at ${b.s.stuckKnight[0]}` : ''}`);
    if (b.s.eastFeet.x > feet.x) feet = b.s.eastFeet;
    if (b.s.eastAny.x > any.x) any = b.s.eastAny;
  }
  return { feet, any };
}

interface Dance { seed: number; won: boolean; died: boolean; t: number; left: number; blows: number; lost: number; swings: number }
function dance(level: Level, knight: EnemySpawn, ground: Ground | null, line: XZ, near: XZ, far: XZ, seed: number): Dance {
  const rng = new Rng(0x0da2 + seed * 977);
  const at = { x: far.x + rng.range(-0.15, 0.15), z: far.z + rng.range(-0.15, 0.15) };
  const b = begin({ level, knight, ground, at, awake: true, hearts: 4 });
  const shift = rng.int(0, EVERY - 1);
  let n = 0, last = -99, swings = 0;
  const go = walks(b, () => (Math.floor((n + shift) / EVERY) % 2 ? near : far));
  while (b.t() < LIMIT && b.p.alive() && b.h.alive()) {
    n++;
    // (a press every 9 steps, as the other benches' players)
    const swing = apart(b.p.pos, line) < SWINGS && n - last >= 9;
    if (swing) (last = n), swings++;
    go(swing ? 'attack' : undefined);
  }
  return { seed, won: !b.h.alive(), died: !b.p.alive(), t: b.t(), left: b.p.alive() ? b.p.hp() : 0, blows: b.s.blows, lost: b.s.lost, swings };
}

function report(name: string, rs: readonly Dance[]): { wins: number; left: number } {
  const wins = rs.filter((r) => r.won).length, left = med(rs.map((r) => r.left));
  for (const r of rs) if (!r.won) say('r3', `${name}, seed ${r.seed}: ${r.died ? `died at ${r.t.toFixed(1)} s` : `no win in ${LIMIT} s, ${r.left} hearts left`}, the knight lost ${r.lost.toFixed(0)}, began ${r.blows} blows, ${r.swings} swings`);
  say('r3', `${name}: won ${wins} of ${rs.length}, died ${rs.filter((r) => r.died).length}, hearts left ${left} at the median (of 4), he began ${med(rs.map((r) => r.blows))} blows, lost ${med(rs.map((r) => r.lost)).toFixed(0)}, ${med(rs.map((r) => r.swings))} swings (medians)`);
  return { wins, left };
}

describe.runIf(ON)('the blue knight’s bay, row 3: the edge dancer at the gap', () => {
  it('the gap helps him no more than open ground', () => {
    const { level, knight, ground } = bay();
    const { feet, any } = farthest();
    say('r3', `THE FARTHEST: ${show(feet)} on his feet inside his leash (the dancer's line), ${show(any)} with a lunge; his leash ends at x ${(knight.pos.x + HEAVY.guardLeash).toFixed(1)}`);
    // the two ends of his steps: on the way out, from its place nearest the line on
    const way = wayPoints(0.02);
    const from = way.reduce((m, q, i) => (apart(q, feet) < apart(way[m], feet) ? i : m), 0);
    const beyond = (d: number) => way.slice(from).find((q) => apart(q, feet) >= d)!;
    const [near, far] = [beyond(NEAR), beyond(FAR)];
    say('r3', `he steps between ${show(near)} (${apart(near, feet).toFixed(2)} m) and ${show(far)} (${apart(far, feet).toFixed(2)} m)`);
    const seeds = Array.from({ length: SEEDS }, (_, i) => i + 1);
    const gap = report('at the gap', seeds.map((s) => dance(level, knight, ground, feet, near, far, s)));

    // THE OPEN: the same knight (his id too: his own pace and choices hang on it), not lying in wait, facing the line from as far
    const D = apart(knight.pos, feet), z0 = -20;
    const post = { x: 0, y: 0, z: z0 };
    const plain: EnemySpawn = { ...knight, pos: post, yaw: 0, ambush: undefined };
    const line = { x: 0, z: z0 + D };
    const leash = HEAVY as unknown as { guardLeash: number };
    const was = leash.guardLeash;
    leash.guardLeash = 1000;
    let open: { wins: number; left: number };
    try {
      say('r3', `the open: flat ground, no leash, the line ${D.toFixed(1)} m from his start`);
      open = report('in the open', seeds.map((s) => dance(flatLevel(), plain, null, line, { x: 0, z: line.z + NEAR }, { x: 0, z: line.z + FAR }, s)));
      // (what the decent player does there, to set the dancer's numbers beside)
      const ds = seeds.map((s) => {
        const b = begin({ level: flatLevel(), knight: plain, ground: null, at: { x: 0, z: line.z + FAR }, awake: true, hearts: PLAYER.hearts.start });
        const bot = decent(b, new Rng(0x7e57 + s * 977));
        while (b.t() < LIMIT && b.p.alive() && b.h.alive()) b.step(bot.act());
        return { won: !b.h.alive(), left: b.p.alive() ? b.p.hp() : 0 };
      });
      say('r3', `for comparison, no bar: the decent player in the open wins ${ds.filter((r) => r.won).length} of ${SEEDS}, hearts left ${med(ds.map((r) => r.left))} at the median`);
    } finally {
      leash.guardLeash = was;
    }
    say('r3', `the gap against the open: wins ${gap.wins} to ${open.wins}, hearts left ${gap.left} to ${open.left}`);
    expect(gap.wins, 'wins at the gap').toBeLessThanOrEqual(open.wins + 3);
    expect(gap.left, 'hearts left at the gap').toBeLessThanOrEqual(open.left + 0.5);
  }, T);
});
