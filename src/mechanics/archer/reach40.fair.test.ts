// THE 40 m BOW: IS IT FAIR? The real player on flat ground against one posted lookout at 15, 25, 30, 35 and 39.5 m, 40 arrows a
// cell. (a) The share of arrows that hit a player who stands, walks, runs or sprints across her line, measured as feel.test.ts
// measures the figures quoted at ARCHER.leadSpeedCap (a fresh arena per shot, the first arrow, the same offsets and seeds), so
// that the numbers compare. (b) The share dodged by a DECENT and an ORDINARY player, who walk and answer her warning with a
// sideways roll. (c) The arrow's flight time and the height of its arc.
//
// She is HELD on her spot: a lookout may shuffle 2.5 m on her post toward her band, and the cell's distance would not be the
// distance. (Her bow is 0.45 m in front of her: at 40 m she shoots from 39.55 m.)
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, type Action, type InputState } from '../../core/contract';
import { Rng } from '../../core/math';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI } from './archer';
import { flightPath, solveShot } from './ballistics';
import { arena, archerSpawn, at, type Arena } from './testkit';

const PI = Math.PI;
const T = { timeout: 900_000 };
// (the last one 39.5: he crosses her line up to 3 m to either side and rolls 4 m on; from 40 m that is out of her reach, and she gets too few shots)
const DISTANCES = [15, 25, 30, 35, 39.5];
const SHOTS = 40;
const pct = (h: number, n: number) => `${h}/${n} (${Math.round((100 * h) / Math.max(1, n))} %)`;

function posted(id: number, d: number, x0: number): Arena {
  return arena([archerSpawn(id, at(0, 0, d), PI, { watch: [at(0, 1.2, 0)] })], at(x0, 0, 0));
}
function hold(w: Arena, d: number): void {
  const a = w.archers[0];
  a.pos.x = 0;
  a.pos.z = d;
  a.vel.x = 0;
  a.vel.z = 0;
}
const struck = (w: Arena, projectileId: unknown) => w.events('projectileImpact', (p) => p.projectileId === projectileId && p.onEntity === true).length > 0;

type Mode = 'stand' | 'walk' | 'run' | 'sprint';
const SPEED: Record<Mode, number> = { stand: 0, walk: 3.5, run: 8.5, sprint: 12.5 };

/** One shot at a player crossing her line (feel.test.ts `crossing`, with a posted lookout held at `d`): did the first arrow hit? */
function crossing(d: number, mode: Mode, seed: number): boolean | null {
  const rng = new Rng(seed * 7919 + 13);
  const dir = rng.chance(0.5) ? 1 : -1;
  const w = posted(500 + seed, d, -dir * SPEED[mode] * rng.range(0.9, 1.5));
  w.run(0.1);
  w.alertAll();
  const delay = rng.range(0, 0.4);
  const key: Action = dir > 0 ? 'left' : 'right'; // camera yaw 0: right = −x
  // (6 s, not feel's 3: at 40 m he starts out of her range and she draws only as he comes into it)
  w.run(
    6,
    (t) => {
      hold(w, d);
      if (mode === 'stand' || t < 0.1 + delay) return w.input();
      const i = w.input(mode === 'sprint' ? [key, 'sprint'] : [key]);
      if (mode === 'walk') i.move = { x: dir > 0 ? -0.45 : 0.45, y: 0 };
      return i;
    },
    () => w.releases().length > 0 && w.sim.time > w.releases()[0].time + ARCHER.arrowLife,
  );
  return w.releases().length ? struck(w, w.releases()[0].p.projectileId) : null;
}

interface Bot {
  name: string;
  /** He answers `answers` of every `of` warnings (which ones: seeded)… */
  answers: number;
  of: number;
  /** …with a roll pressed this long (s) before the release. */
  lead: readonly [number, number];
}
const DECENT: Bot = { name: 'decent', answers: 4, of: 5, lead: [0.1, 0.25] };
const ORDINARY: Bot = { name: 'ordinary', answers: 1, of: 2, lead: [0, 0.4] };

/**
 * SHOTS arrows at one player who walks to and fro across her line and rolls sideways on her warning. He turns round only while
 * nothing is drawn or in the air, so that the roll is all he dodges with. Healed every step: every arrow counts the same.
 */
function dodging(d: number, bot: Bot, seed: number, runs = false) {
  const rng = new Rng(seed * 6151 + d * 31 + bot.of);
  const w = posted(700 + seed, d, 0);
  w.run(0.1);
  w.alertAll();
  let dir = rng.chance(0.5) ? 1 : -1; // +1: toward +x ('left' at camera yaw 0)
  let block: boolean[] = [];
  let warned = 0;
  let pressAt = Infinity;
  let rollDir = 1;
  let letGo = false;
  let answeredNow = false;
  let along = false;
  const went: boolean[] = []; // per arrow: he rolled on the way he was going already
  const answered: boolean[] = []; // per arrow loosed
  const warnings = () => w.events('enemyTelegraph', (p) => p.kind === 'shoot');
  const input = (t: number): InputState => {
    hold(w, d);
    if (t >= pressAt - 1e-9) {
      pressAt = Infinity;
      dir = rollDir; // (he walks on the way he rolled)
      letGo = true;
      return w.input([dir > 0 ? 'left' : 'right'], ['dodge']);
    }
    const last = w.releases().at(-1);
    const quiet = w.archers[0].debug().shot !== 'draw' && (!last || t > last.time + ARCHER.arrowLife);
    if (quiet) w.player.pos.z = 0; // (every arrow that hits pushes him away from her: back on his line, or he drifts out of the distance named)
    if (quiet && w.player.pos.x * dir > 3) dir = -dir;
    const i = w.input([dir > 0 ? 'left' : 'right'], [], letGo ? ['dodge'] : []);
    letGo = false;
    if (!runs) i.move = { x: dir > 0 ? -0.45 : 0.45, y: 0 };
    return i;
  };
  w.run(SHOTS * 20, input, () => { // (at 40 m a roll takes him out of her range for a while)
    (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
    // (a roll at 40 m takes him out of her range: she gives him up after a while, and at that distance never notices him again by herself)
    if (w.archers[0].awareness() !== 'alert') w.alertAll();
    const all = warnings();
    if (all.length > warned) {
      warned = all.length;
      if (!block.length) {
        // the next `of` warnings: `answers` of them answered, in a seeded order
        const plan = Array.from({ length: bot.of }, (_, k) => k < bot.answers);
        while (plan.length) block.push(plan.splice(rng.int(0, plan.length - 1), 1)[0]);
      }
      answeredNow = block.shift()!;
      rollDir = rng.chance(0.5) ? 1 : -1;
      along = rollDir === dir;
      pressAt = answeredNow ? all[all.length - 1].time + ARCHER.drawTelegraph - rng.range(bot.lead[0], bot.lead[1]) : Infinity;
    }
    if (w.releases().length > answered.length) {
      answered.push(answeredNow);
      went.push(along);
    }
    return w.releases().length >= SHOTS && w.sim.time > w.releases()[SHOTS - 1].time + ARCHER.arrowLife;
  });
  const hit = w.releases().slice(0, SHOTS).map((e) => struck(w, e.p.projectileId));
  const of = (rolled: boolean) => hit.filter((_, k) => answered[k] === rolled);
  const missed = (h: boolean[]) => h.filter((x) => !x).length;
  const way = (on: boolean) => hit.filter((_, k) => answered[k] && went[k] === on);
  return { on: { n: way(true).length, dodged: missed(way(true)) }, back: { n: way(false).length, dodged: missed(way(false)) }, shots: hit.length, warned, dodged: missed(hit), rolled: { n: of(true).length, dodged: missed(of(true)) }, walked: { n: of(false).length, dodged: missed(of(false)) } };
}

describe('the 40 m bow: fair at that range', () => {
  it('the share of arrows that hit a player crossing her line: stands, walks, runs, sprints (printed)', T, () => {
    for (const mode of ['stand', 'walk', 'run', 'sprint'] as Mode[]) {
      const cells: string[] = [];
      for (const d of DISTANCES) {
        const shots = Array.from({ length: SHOTS }, (_, s) => crossing(d, mode, s));
        const hits = shots.filter((s) => s === true).length;
        cells.push(`${d} m ${pct(hits, SHOTS)}`);
        expect(shots.filter((s) => s === null), `${mode} at ${d} m: every run gave an arrow`).toHaveLength(0);
      }
      console.log(`[reach40-fair] hit, ${mode.padEnd(6)} (${mode === 'walk' ? 'a slow walk, stick 0.45' : `${SPEED[mode]} m/s`}): ${cells.join(' · ')}`);
    }
  });

  // (THE BARS, four shots in five and three in five, are the frozen decent and ordinary players' of the Hunt Bench, who play whole fights. Here a
  //  warning not answered is a hit, by construction: at a slow walk the share dodged is just the share answered. What this row holds is that the
  //  ANSWER works at any distance.)
  it('a sideways roll on her warning dodges the arrow at every distance up to 40 m, in at least 19 of 20', T, () => {
    const share = new Map<string, number>();
    const full: [string, number][] = [];
    for (const bot of [DECENT, ORDINARY])
      for (const d of DISTANCES) {
        const r = dodging(d, bot, 1);
        share.set(`${bot.name} at ${d} m`, r.rolled.dodged / Math.max(1, r.rolled.n));
        console.log(`[reach40-fair] ${bot.name.padEnd(8)} at ${d} m: dodged ${pct(r.dodged, r.shots)} · rolled ${pct(r.rolled.dodged, r.rolled.n)} · only walked ${pct(r.walked.dodged, r.walked.n)} · ${r.warned} warnings`);
        full.push([`${bot.name} at ${d} m`, r.shots]);
      }
    // THE SAME PLAYERS RUNNING between the shots: a roll on the way he runs already is worth as much as one back (roll.test.ts has the whole table)
    const running: { name: string; n: number; dodged: number }[] = [];
    for (const bot of [DECENT, ORDINARY]) {
      const on = { name: `${bot.name} running, rolled on`, n: 0, dodged: 0 };
      const back = { name: `${bot.name} running, rolled back`, n: 0, dodged: 0 };
      for (const d of DISTANCES) {
        const r = dodging(d, bot, 2, true);
        console.log(`[reach40-fair] ${bot.name.padEnd(8)} RUNNING at ${d} m: dodged ${pct(r.dodged, r.shots)} · rolled on ${pct(r.on.dodged, r.on.n)} · rolled back ${pct(r.back.dodged, r.back.n)} · only ran ${pct(r.walked.dodged, r.walked.n)}`);
        on.n += r.on.n;
        on.dodged += r.on.dodged;
        back.n += r.back.n;
        back.dodged += r.back.dodged;
      }
      running.push(on, back);
    }
    // (after the whole table is printed)
    for (const [name, n] of full) expect(n, `${name}: the cell is full`).toBe(SHOTS);
    for (const [name, r] of share) expect(r, `${name}: of the arrows he rolled at, the share dodged`).toBeGreaterThanOrEqual(0.95);
    for (const r of running) expect(r.dodged / Math.max(1, r.n), `${r.name}: the share dodged, all distances (${r.n} arrows)`).toBeGreaterThanOrEqual(0.9);
  });

  it("the arrow's flight time and arc, and a 3 m ceiling 5 m in front of her (printed)", T, () => {
    for (const d of DISTANCES) {
      // level ground, a player who stands: from the bow to his chest
      const bow = at(0, ARCHER_AI.bowHeight, 0);
      const shot = solveShot(bow, at(0, BODY_SIZE.player.height * 0.6, d - ARCHER_AI.bowForward));
      const path = flightPath(bow, shot.vel, shot.flight);
      const peak = path.reduce((m, p) => (p.y > m.y ? p : m));
      const k = path.findIndex((p) => p.z >= 5);
      const s = (5 - path[k - 1].z) / (path[k].z - path[k - 1].z);
      const at5 = path[k - 1].y + (path[k].y - path[k - 1].y) * s;
      const under = (y: number) => (y + ARCHER.arrowRadius < 3 ? 'clears it' : 'STRIKES it');
      console.log(`[reach40-fair] arc at ${d} m: flight ${shot.flight.toFixed(2)} s, launched ${((shot.pitch * 180) / PI).toFixed(1)}° up, highest ${peak.y.toFixed(2)} m over the ground (${(peak.y - bow.y).toFixed(2)} m over the bow, ${peak.z.toFixed(1)} m out) · 3 m ceiling 5 m in front of her: ${at5.toFixed(2)} m there, ${under(at5)}; one that runs on over the whole flight: ${under(peak.y)}`);
      expect(shot.reachable, `${d} m is within the arrow's life`).toBe(true);
    }
  });
});
