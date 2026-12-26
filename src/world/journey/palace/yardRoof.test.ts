// THE STABLE's ROOF IN THE DRILL YARD IS NO PERCH (the Mechanics Lead, 2026-12-26): twelve of the 36 can never follow him up there, and the gate waits for all of them.
// Its top is pitched towards the yard and sheds him. The real player on the built level, from the floor, the ramp and both walks, in 24 directions with seven kinds of jump.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Action } from '../../../core/contract';
import { box3, type Vec3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { createPlayer } from '../../../mechanics/player';
import { inp } from '../../../mechanics/player/testkit';
import { onGround } from '../../../mechanics/shared/battle';
import { buildJourney } from '../../ascent/journey';
import { DRILL_YARD } from './drillYard';
import { YARD_GROUP, yardGround } from './drillYardBattle';

const T = { timeout: 1_800_000 };
/** s from his first touch of the roof until he stands on the battle's ground again; `REST`: s he may stand on one spot of it meanwhile */
const OFF = 3, REST = 0.5;
const L = buildJourney(1), S = DRILL_YARD.stable, POSTS = L.spawns.enemies.filter((e) => e.groupId === YARD_GROUP);
const show = (p: Vec3): string => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;

type Spot = [x: number, z: number, under: number];
const FROM: Record<string, Spot[]> = {
  'the floor, east of it': [798, 801, 804, 807, 810, 813].flatMap((z) => [-33.2, -31, -28].map((x): Spot => [x, z, 81])),
  'the floor, south of it': [[-38.5, 816.4, 81], [-37, 816.4, 81], [-35, 816.4, 81], [-35, 818, 81]],
  'the ramp beside it': [792.4, 793.4, 794.4, 795.4, 796.4].flatMap((z) => [-36.4, -35.2].map((x): Spot => [x, z, 83.4])),
  'the north walk': [-36.2, -34, -31, -28].flatMap((x) => [789.6, 791.3].map((z): Spot => [x, z, 83.4])),
  'the south walk': [[-30.3, 820.3, 83.4], [-30.3, 819, 83.4], [-28, 819, 83.4], [-25, 819, 83.4]],
};
/** the steps at which he presses jump, and whether he sprints */
const WAYS: [string, Action[], number[]][] = [
  ['one jump', ['forward'], [8]], ['two jumps', ['forward'], [8, 22]], ['two jumps, the second late', ['forward'], [8, 34]],
  ['sprint, one jump', ['forward', 'sprint'], [30]], ['sprint, two jumps', ['forward', 'sprint'], [30, 48]], ['sprint, two jumps late', ['forward', 'sprint'], [45, 66]], ['sprint at once, two jumps', ['forward', 'sprint'], [12, 30]],
];

const ROUND = [...Array(24).keys()].map((d) => d * 15);
/** ALONG THE WALL BEHIND THE STABLE (its face looks east): from the south he runs at it northwards, from the north southwards */
const WALL_FROM: Record<string, [Spot[], number[]]> = {
  'a wall-run from the south': [[817, 818.5, 820, 821.5].flatMap((z) => [-38.6, -37.4, -36, -34.5].map((x): Spot => [x, z, 81])), [195, 205, 215, 225, 240, 255, 270]],
  'a wall-run from the north': [[789.6, 791.3, 792.4, 793.4, 794.4, 795.4, 796.4].flatMap((z) => [[-38.6, 81], [-36.4, 83.4], [-35.2, 83.4]].map(([x, u]): Spot => [x, z, u])), [345, 335, 325, 315, 300, 285, 270]],
};
const WALL_WAYS: typeof WAYS = [6, 12, 20, 30].flatMap((a): typeof WAYS => [[`sprint, jump at step ${a}`, ['forward', 'sprint'], [a]], [`sprint, jumps at steps ${a} and ${a + 26}`, ['forward', 'sprint'], [a, a + 26]]]);
const ROWS: [string, [string, Spot[], number[]][], typeof WAYS, boolean][] = [
  ['jumping up from everywhere round it', Object.entries(FROM).map(([n, q]) => [n, q, ROUND]), WAYS, false],
  ['off a wall-run along the wall behind it', Object.entries(WALL_FROM).map(([n, [q, a]]) => [n, q, a]), WALL_WAYS, true],
];

describe('the stable’s roof in the drill yard', () => {
  for (const [how, from, ways, wall] of ROWS) it(`${how}: he never comes to rest on it, hands off or running on, and is back on the battle’s ground in time, on nobody’s post and in no wall`, T, () => {
    const sim = new Sim(L), ph = sim.physics, p = createPlayer({ spawn: { x: -30, y: 80.1, z: 806 }, yaw: 0 });
    sim.add(p);
    const over = (): boolean => p.pos.x > S.x0 - 0.3 && p.pos.x < S.x1 + 0.3 && p.pos.z > S.z0 - 0.3 && p.pos.z < S.z1 + 0.3;
    // (his feet on it, whether it holds him or sheds him: a top that sheds never counts as ground)
    const floor = ph.groundHeight(-31, 806, 81).y;
    const onIt = (): boolean => {
      if (!over() || p.pos.y < floor + 1.5) return false;
      const g = [[0, 0], [-0.3, 0], [0.3, 0], [0, -0.3], [0, 0.3]].map(([a, b]) => ph.groundHeight(p.pos.x + a, p.pos.z + b, p.pos.y + 0.3)).filter((q) => q.solid?.tag === 'stable-roof');
      return g.some((q) => Math.abs(p.pos.y - q.y) < 0.12);
    };
    const bad: string[] = [], lines: string[] = [];
    let touched = 0; // (in the wall's row: only what came off a wall-run)
    for (const [name, spots, angles] of from) {
      let tries = 0, up = 0, runs = 0, upRun = 0, longest = 0, still = 0;
      for (const [x, z, under] of spots) {
        const g = ph.groundHeight(x, z, under);
        if (!ph.isFree(box3(x - 0.36, g.y + 0.06, z - 0.36, x + 0.36, g.y + 1.75, z + 0.36))) continue;
        for (const deg of angles) for (const [way, down, at] of ways) for (const after of ['hands off', 'running on'] as const) {
          const yaw = (deg * Math.PI) / 180;
          p.respawn({ x, y: g.y + 0.02, z }, sim.context(inp({ yaw }), FIXED_DT));
          tries++;
          let ran = false, since = -1, spot: Vec3 = { ...p.pos }, stood = 0, done = false;
          for (let k = 0; k < 200 + OFF / FIXED_DT && !done; k++) {
            const press = at.includes(k), hold = press || at.some((q) => k > q && k < q + 10);
            const go = since >= 0 && after === 'hands off' ? inp({ yaw }) : inp({ down: hold && since < 0 ? [...down, 'jump'] : down, pressed: press && since < 0 ? ['jump'] : [], yaw });
            sim.step(go, FIXED_DT);
            if (since < 0) {
              if (!ran && p.motor.mode === 'wallRun') { ran = true; runs++; }
              if (onIt()) { since = k; up++; if (ran) upRun++; if (ran || !wall) touched++; spot = { ...p.pos }; }
              else if (k > 200) done = true;
              continue;
            }
            const t = (k - since) * FIXED_DT;
            if (onIt() && Math.hypot(p.pos.x - spot.x, p.pos.y - spot.y, p.pos.z - spot.z) < 0.05) stood += FIXED_DT;
            else { stood = 0; spot = { ...p.pos }; }
            still = Math.max(still, stood);
            if (stood > REST) { bad.push(`${name} (${x}, ${z}), ${way}, ${deg} degrees, ${after}: rests at ${show(p.pos)}`); done = true; }
            else if (p.motor.grounded && !onIt() && p.pos.y < floor + 3.2) {
              longest = Math.max(longest, t);
              if (!onGround(yardGround(), p.pos.x, p.pos.z)) bad.push(`${name} (${x}, ${z}), ${way}, ${deg} degrees, ${after}: comes down off the battle's ground at ${show(p.pos)}`);
              if (!ph.isFree(box3(p.pos.x - 0.3, p.pos.y + 0.1, p.pos.z - 0.3, p.pos.x + 0.3, p.pos.y + 1.6, p.pos.z + 0.3))) bad.push(`${name} (${x}, ${z}), ${way}, ${deg} degrees, ${after}: comes down in a solid at ${show(p.pos)}`);
              if (after === 'hands off') for (const e of POSTS) if (Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) < 0.9) bad.push(`${name} (${x}, ${z}), ${way}: comes down on ${e.id}'s post at ${show(p.pos)}`);
              done = true;
            } else if (t > OFF) { bad.push(`${name} (${x}, ${z}), ${way}, ${deg} degrees, ${after}: ${OFF} s later still at ${show(p.pos)}`); done = true; }
          }
        }
      }
      lines.push(`${name}: on the roof in ${up} of ${tries} tries (${runs} with a wall-run, ${upRun} of them up there), off it after ${longest.toFixed(2)} s at most, on one spot ${still.toFixed(2)} s at most`);
    }
    for (const l of lines) console.log(`YARD ROOF ${l}`);
    console.log(`YARD ROOF faults ${bad.length}${bad.length ? `: ${bad.slice(0, 5).join(' | ')}` : ''}`);
    expect(touched, 'he does get up there: else this row proves nothing').toBeGreaterThan(wall ? 20 : 50);
    expect(bad.slice(0, 10)).toEqual([]);
  });
});
