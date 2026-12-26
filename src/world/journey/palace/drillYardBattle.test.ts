// THE DRILL YARD's 23 (drillYardBattle.ts) on the built level: the gate counts them, the shrine before them is a rest, and nobody can stay on the stable's roof.
import { describe, expect, it } from 'vitest';
import { BarredGates, courtFloor, memberIds } from '../../../core/barredGates';
import { FIXED_DT, type Action, type Actor } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { Rng, box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { HeartBattles } from '../../../game/battles';
import { components } from '../../../game/registry';
import { resumePoint, shrinesOf } from '../../../game/resume';
import { GRID, gentlePlanner } from '../../../mechanics/bandit/groundPath';
import { createPlayer, type Player } from '../../../mechanics/player';
import { inp } from '../../../mechanics/player/testkit';
import { onGround } from '../../../mechanics/shared/battle';
import { deliverHit, makeHit } from '../../../mechanics/shared/damage';
import type { EnemyActor } from '../../../mechanics/shared/enemy';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { DRILL_YARD } from './drillYard';
import { YARD_BLOCKS, YARD_GROUP, yardGround } from './drillYardBattle';

const T = { timeout: 300_000 };
type Foe = Actor & { groupId?: number; notice(ctx: unknown, at: Vec3, why: string): void };
const L = buildJourney(1), BUILT = L, POSTS = L.spawns.enemies.filter((e) => e.groupId === YARD_GROUP), YARD = POSTS, gate2 = L.barredGates!.find((g) => g.id === 2)!;
const cp = shrinesOf(L).find((c) => c.id === 22)!, pt = resumePoint(L, cp.id, { pos: cp.pos, yaw: 0 });
const show = (p: Vec3): string => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;

function world(at: Vec3, yaw: number) {
  const L = structuredClone(BUILT);
  L.spawns.player = { ...at };
  L.spawns.playerYaw = yaw;
  const sim = new Sim(L, { activation: true }), player = components.createPlayer(sim, L) as unknown as Player;
  const gates = new BarredGates(sim, { opened: [1, 11], warn: () => undefined });
  components.spawnSome(sim, L, L.spawns.enemies.filter((e) => e.groupId === YARD_GROUP));
  const raw = sim.step.bind(sim);
  sim.step = (input, dt) => { const c = raw(input, dt); player.health.hp = player.health.max; gates.step(); return c; };
  const still = () => {
    const i = emptyInput(), y = player.view().yaw, p = player.pos;
    i.cameraYaw = y;
    i.cameraPos = { x: p.x - 5 * Math.sin(y), y: p.y + 2.2, z: p.z - 5 * Math.cos(y) };
    i.aimDir = { x: Math.sin(y), y: 0, z: Math.cos(y) };
    return i;
  };
  const wait = (s: number, until?: () => boolean): boolean => { for (let n = Math.round(s / FIXED_DT); n > 0 && !until?.(); n--) sim.step(still(), FIXED_DT); return until?.() ?? true; };
  const foes = (): Foe[] => (sim.actors as unknown as Foe[]).filter((a) => a.groupId === YARD_GROUP && a.hp() > 0);
  return { sim, player, gates, wait, foes, ctx: () => sim.context(emptyInput(), FIXED_DT) };
}

/** s from his first touch of the roof until he stands on the battle's ground again; `REST`: s he may stand on one spot of it meanwhile */
const OFF = 3, REST = 0.5;
const S = DRILL_YARD.stable;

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

const ROUND = [...Array(12).keys()].map((d) => d * 30);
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

describe('the drill yard, one battle of 23', () => {
  it('the yard’s gate counts all 23 and nobody else, and names the drill yard; its door on the walk goes with it', T, () => {
    for (const id of [2, 13]) {
      const g = L.barredGates!.find((q) => q.id === id)!;
      expect([...memberIds(L, g)].sort()).toEqual(YARD.map((e) => e.id).sort());
      expect(g.courtName).toBe('the drill yard');
    }
    expect(L.spawns.enemies.filter((e) => e.groupId === 502)).toEqual([]);
  });

  it('the first blow wakes all 23, whichever block it falls on', T, () => {
    for (const { men: { ids } } of Object.values(YARD_BLOCKS)) {
      const level = { ...structuredClone(L), battles: L.battles!.filter((b) => b.groupId === YARD_GROUP) }, sim = new Sim(level, { activation: true });
      const spawn = (es: typeof POSTS) => components.spawnSome(sim, level, es), battles = new HeartBattles(level, null, { sim, spawn }), p = components.createPlayer(sim, level) as unknown as Player;
      spawn(level.spawns.enemies.filter((e) => e.groupId === YARD_GROUP));
      const ctx = () => sim.context(emptyInput(), FIXED_DT), men = () => sim.actors.filter((a): a is EnemyActor => a.faction === 'enemy'), step = () => { sim.time += FIXED_DT; battles.step(ctx()); };
      p.teleport({ x: 27, y: sim.physics.groundHeight(27, 803, cp.pos.y + 1).y, z: 803 }, ctx(), 0);
      step();
      expect([men().length, men().filter((a) => a.awareness() !== 'unaware').length]).toEqual([23, 0]);
      const one = men().find((a) => a.id === ids[0])!;
      expect(deliverHit(ctx(), one, makeHit(p, one, { kind: 'shuriken', damage: 4, knockback: 0 })).applied, `${one.id} is struck`).toBe(true);
      step();
      expect(men().filter((a) => a.awareness() !== 'alert').map((a) => a.id), `struck: ${one.id}`).toEqual([]);
    }
  });

  // (their planner looks at a place every 1.5 m: a stair he walks can fall between two of them, and who stood below one ran 166 m round)
  it('every way up onto the walks is known to their planner, down and up, for bodies of 0.35, 0.4, 0.45 and 0.5 m', T, () => {
    const { w1, w2 } = DRILL_YARD, ph = new PhysicsWorld(L), mid = ([a, b]: readonly [number, number]): number => (a + b) / 2, z1 = mid([w1.z0, w1.z1]), z2 = mid([w2.z0, w2.z1]), floor = POSTS[0].pos.y, bad: string[] = [];
    const ways: [x: number, up: number, down: number][] = [[mid(w1.ramp), z1, w1.z1 + 7], ...w1.stairs.map((x): [number, number, number] => [x, z1, w1.z1 + 6]), [w2.ramp, z2, w2.z0 - 7.5], [w2.stair, z2, w2.z0 - 5.9]];
    for (const radius of [0.35, 0.4, 0.45, 0.5]) {
      const plan = gentlePlanner(ph, radius, 1.7, GRID.maxRise, false, 1, true);
      for (const [x, zUp, zDown] of ways) {
        const up = { x, y: ph.groundHeight(x, zUp, floor + 4).y, z: zUp }, down = { x, y: ph.groundHeight(x, zDown, floor + 1).y, z: zDown };
        expect(up.y - down.y, `x ${x}: from the walk to the floor`).toBeGreaterThan(2);
        for (const [a, b] of [[up, down], [down, up]]) {
          const way = plan.path(a, b, 1), pts = Array.isArray(way) ? [a, ...way] : [], len = pts.slice(1).reduce((n, q, k) => n + Math.hypot(q.x - pts[k].x, q.z - pts[k].z), 0);
          if (!pts.length || len > 2 * Math.abs(zUp - zDown)) bad.push(`x ${x}, radius ${radius}, ${a === up ? 'down' : 'up'}: ${pts.length ? `${len.toFixed(1)} m` : 'no way'}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('the groups stand apart: four archers on the floor, each before a round target; 20 m between the groups’ middles, 18 m to the shrine, and on foot to everybody', T, () => {
    const ph = new PhysicsWorld(L), y = cp.pos.y, ways = courtFloor(ph, gate2.court), door = ways({ x: 28, y: ph.groundHeight(28, 798, y + 1).y, z: 798 }), of = (ids: number[]) => POSTS.filter((e) => ids.includes(e.id));
    const { A, C, D } = YARD_BLOCKS, groups = [of([A.leader.id]), of(A.men.ids), of(C.men.ids), of(D.men.ids)].map((g) => ({ n: g.length, x: g.reduce((a, e) => a + e.pos.x, 0) / g.length, z: g.reduce((a, e) => a + e.pos.z, 0) / g.length }));
    expect(groups.map((g) => g.n)).toEqual([1, 4, 8, 8]);
    for (const [i, a] of groups.entries()) for (const b of groups.slice(0, i)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(20);
    for (const { id, pos: p } of POSTS) {
      expect(Math.hypot(p.x - cp.pos.x, p.z - cp.pos.z), `${id}: m to the shrine`).toBeGreaterThanOrEqual(18);
      expect(ph.isFree(box3(p.x - 0.42, p.y + 0.06, p.z - 0.42, p.x + 0.42, p.y + 1.8, p.z + 0.42)), `${id} in a solid`).toBe(true);
      expect([...ways(p)].some((k) => door.has(k)), `on foot to ${id}`).toBe(true);
    }
    const targets = L.solids.filter((s) => s.tag === 'drill-post').map((s) => (s.box.min.x + s.box.max.x) / 2).sort((a, b) => a - b).filter((_, i) => i % 2 === 0);
    expect(of(A.men.ids).map((e) => +e.pos.x.toFixed(2))).toEqual(targets.map((x) => +x.toFixed(2)));
  });

  it('the shrine before it is a rest: he sprints in from the rooms’ last hall, up the stair and through the sanmon, stands 10 s and wanders 10 s within 3 m, and nobody of the 23 notices him, 10 of 10', T, () => {
    const told: string[] = [], low = new Sim(structuredClone(L)).physics.groundHeight(18, 784, cp.pos.y + 1).y;
    for (let n = 0; n < 10; n++) {
      const w = world({ x: 18, y: low + 0.02, z: 784 }, pt.yaw), seen = () => w.foes().filter((a) => a.awareness() !== 'unaware'), until = () => (seen().length ? 'seen' : null);
      expect(w.foes().length).toBe(23);
      w.wait(0.5 + n * 0.9);
      const step = w.sim.step.bind(w.sim), rng = new Rng(0x5e17 + n * 977);
      w.sim.step = (given, dt) => { const i = given ?? emptyInput(); return step({ ...i, down: { ...i.down, sprint: true }, held: { ...i.held, sprint: 1 } }, dt); };
      const r = driveRoute(w.sim, w.player, [{ x: 18, z: 784 }, { x: 27, z: 783.5 }, { x: 28, z: 785 }, { x: 28, z: 789 }, { x: 29 + (n % 4) * 0.5, z: 796.5 }], { legTimeout: 8, arrive: 0.5, onStep: until });
      w.sim.step = step;
      w.wait(10, () => seen().length > 0);
      const t0 = w.sim.time;
      while (!seen().length && w.sim.time - t0 < 10) {
        const a = rng.next() * 2 * Math.PI, d = 3 * Math.sqrt(rng.next());
        driveRoute(w.sim, w.player, [{ x: w.player.pos.x, z: w.player.pos.z }, { x: cp.pos.x + d * Math.sin(a), z: cp.pos.z + d * Math.cos(a) }], { legTimeout: 1.5, arrive: 0.4, onStep: until });
      }
      if (seen().length) told.push(`run ${n}: he at ${show(w.player.pos)}, by ${seen().map((a) => a.id).join(', ')}`);
      else if (r.failure) told.push(`run ${n}: he does not get there: ${r.failure}`);
    }
    expect(told).toEqual([]);
  });

  it('after the alarm nobody begins anything at him on the doorstep: neither by the shrine nor in the sanmon', T, () => {
    for (const [x, z] of [[30, 797], [28, 793]]) {
      const w = world({ x: 14, y: cp.pos.y + 0.02, z: 806 }, 0), begun: string[] = [], y = w.sim.physics.groundHeight(x, z, cp.pos.y + 1).y;
      w.sim.events.on('enemyTelegraph', (e) => void begun.push(`${e.enemyId} at ${(w.sim.time).toFixed(1)} s`));
      w.wait(0.5);
      for (const a of w.foes()) a.notice(w.ctx(), { ...w.player.pos }, 'group');
      expect(w.wait(20, () => begun.length > 2), 'they fight him in the yard').toBe(true);
      begun.length = 0;
      // (put back each step: what was in the air may knock him off it)
      for (let k = 0; k < 9 / FIXED_DT; k++) { if (k === 0 || Math.hypot(w.player.pos.x - x, w.player.pos.z - z) > 0.5) w.player.respawn({ x, y: y + 0.02, z }, w.ctx()); w.wait(FIXED_DT); }
      expect(begun, `begun at him at (${x}, ${z})`).toEqual([]);
    }
  });

  for (const [how, from, ways, wall] of ROWS) it(`the stable’s roof, ${how}: he never comes to rest on it, hands off or running on, and is back on the battle’s ground in time, on nobody’s post and in no wall`, T, () => {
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
