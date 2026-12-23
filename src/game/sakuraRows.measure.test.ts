// THE SAKURA MAZE'S ROWS THE MECHANICS LEAD ASKED FOR: no fight follows him into the next one, the platform camp can be passed, and the
// keepers' ground holds (no perch over them, headroom, room for the lieutenant's men behind him). One line a row, `ROWS …`.
// MEASURE=1 (RUNS=20) (BOXES=1) npx vitest run <this file>
import { beforeAll, describe, expect, it } from 'vitest';
import type { Actor, InputState, Level, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { distXZ, Rng, yawOf, type Vec3 } from '../core/math';
import { bodyBox, PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { BANDIT_AI, R } from '../mechanics/bandit/bandit';
import { GRID, GroundPlanner } from '../mechanics/bandit/groundPath';
import { LIEUTENANT } from '../mechanics/bandit/lieutenant';
import { decentBot, hintFor, type BenchEvent, type BotSense } from '../mechanics/combat/bench';
import { isUnstandableTop, onCapAt } from '../mechanics/shared/kinematics';
import { chestOf } from '../mechanics/shared/targeting';
import { HEAVY, MOVE } from '../mechanics/shared/tuning';
import { buildJourney } from '../world/ascent/journey';
import { CAVE_GROUND_ON } from '../world/caveGround';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON, sakuraTrail } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';
import { onStandoff } from './sakuraStandoff.testkit';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20), DEAD = new Set(['dead', 'assassinated']);
const med = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? NaN;
const seeds = <T>(run: (seed: number) => T, from: number) => Array.from({ length: RUNS }, (_, n) => run(from + n));

type P2 = readonly [number, number];
type XZ = { x: number; z: number };
const FORD = [109, 110, 111], HOLLOW = S.camps.hollow.ids, LIEUTENANT_ID = S.camps.lieutenant.ids[0];

const ROW = {
  /** m: this near the next post is in the next fight */
  next: 16,
  /** s he stands there */
  wait: 10,
  /** the player's body, the steepest ground he stands on (degrees), and the water he no longer stands in (contract, `River`) */
  body: { r: 0.35, h: 1.7 }, slope: 45, wade: 0.8,
  /** a perch: within `reach` in plan, on a grid of `grid`, `up` over the ground within `round` of it (or on a solid) */
  perch: { reach: 26, grid: 0.75, up: 1, round: 3 },
  /** m between his feet and the floor the way ends on (as sakuraTower.test.ts asks): under `perch.up`, or the foot of a perch would do */
  goalDy: 0.5,
  /** s the planner may take for one keeper: what it has not been asked by then fails the row, it is not passed over */
  secs: 140,
  head: { reach: 9, grid: 0.5, free: 1.9, /** the part of him that decides whether he gets there at all */ low: 1.2 },
  line: { ways: 24, off: [3, 6, 10, 16], behind: 1.5, clear: 0.6 },
};

describe.runIf(env.MEASURE === '1')("the sakura maze: the Mechanics Lead's rows", () => {
  let level: Level, physics: PhysicsWorld;
  const trail = sakuraTrail();
  // (not at collection: whoever leaves MEASURE off does not pay for a level)
  beforeAll(() => {
    const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on];
    try {
      SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
      CAVE_GROUND_ON.on = false;
      level = buildJourney(1);
    } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on] = was; }
    physics = new PhysicsWorld(level);
  }, 300_000);
  const spawnOf = (id: number) => level.spawns.enemies.find((e) => e.id === id)!, post = (id: number) => spawnOf(id).pos;

  // ---------------------------------------------------------------- he goes by
  const off = (p: P2, q: XZ) => Math.hypot(p[0] - q.x, p[1] - q.z);
  const nearest = (line: readonly P2[], q: XZ, from = 0) => line.reduce((b, p, i) => (i >= from && off(p, q) < off(line[b], q) ? i : b), from);
  /** the first place on the line from `from` on that is within `r` of `q`; never so near: the nearest */
  const shortOf = (line: readonly P2[], q: XZ, r: number, from: number) => { const k = line.findIndex((p, i) => i >= from && off(p, q) <= r); return k < 0 ? nearest(line, q, from) : k; };
  /** `m` metres on along the line from `k` (back, if negative) */
  const along = (line: readonly P2[], k: number, m: number) => {
    const d = Math.sign(m);
    for (let left = Math.abs(m); left > 0 && line[k + d]; k += d) left -= Math.hypot(line[k + d][0] - line[k][0], line[k + d][1] - line[k][1]);
    return k;
  };
  const player = (sim: Sim, p: P2, rng: Rng, yaw: number) => {
    const x = p[0] + rng.range(-0.8, 0.8), z = p[1] + rng.range(-0.8, 0.8);
    return components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: { x, y: sim.physics.groundHeight(x, z).y, z }, playerYaw: yaw } });
  };
  const spawn = (sim: Sim, ids: readonly number[]) => components.spawnSome(sim, level, level.spawns.enemies.filter((e) => ids.includes(e.id)));

  interface Walk { ids: readonly number[]; line: readonly P2[]; from: number; to: number; gait: 'sprint' | 'run'; dodges: boolean; /** how near to this do they come? */ ground?: XZ }
  /** He follows the line and never strikes; at its end he stands ROW.wait seconds. `dodges`: he rolls out of a stroke he sees coming (sakuraPast's `past`). */
  const past = ({ ids, line, from, to, gait, dodges, ground }: Walk, seed: number) => {
    const rng = new Rng(seed * 7919 + 17), sim = new Sim(level), log: { id: number; hits: number; react: number; him: XZ }[] = [];
    const p = player(sim, line[from], rng, Math.atan2(line[from + 1][0] - line[from][0], line[from + 1][1] - line[from][1]));
    sim.events.on('enemyTelegraph', (e) => { log.push({ id: e.enemyId, hits: sim.time + e.duration, react: sim.time + 0.25 + rng.range(-0.04, 0.04), him: { x: p.pos.x, z: p.pos.z } }); });
    spawn(sim, ids);
    const hp0 = p.hp(), lost = () => hp0 - Math.max(0, p.hp()), men = () => sim.actors.filter((a) => ids.includes(a.id)), noticed = new Set<number>(), lead = MOVE.dodgeIFrameStart + FIXED_DT * 2;
    let k = from, waited = 0, onWay = -1, came = Infinity;
    for (let t = 0; t < 90 && p.alive() && waited < ROW.wait; t += FIXED_DT) {
      while (k < to && off(line[k], p.pos) < 2) k++;
      const there = k >= to && (onWay >= 0 || off(line[to], p.pos) < 2);
      if (there) { waited += FIXED_DT; if (onWay < 0) onWay = lost(); }
      for (const a of men()) {
        if (a.awareness() !== 'unaware') noticed.add(a.id);
        if (ground && a.alive()) came = Math.min(came, off([a.pos.x, a.pos.z], ground));
      }
      const blow = dodges && log.some((q) => sim.time >= q.react && q.hits - sim.time <= lead && q.hits > sim.time && men().some((a) => a.id === q.id && distXZ(a.pos, p.pos) < 4.5));
      const yaw = Math.atan2(line[k][0] - p.pos.x, line[k][1] - p.pos.z);
      const i: InputState = there && !blow ? emptyInput() : scriptedInput(gait === 'sprint' ? ['forward', 'sprint'] : ['forward'], blow ? ['dodge'] : [], [], yaw);
      sim.step(i, FIXED_DT);
    }
    return {
      there: onWay >= 0, stood: waited >= ROW.wait, died: !p.alive(), lost: onWay < 0 ? lost() : onWay, all: lost(), noticed: [...noticed], came, log,
      hunted: men().filter((a) => a.alive() && a.awareness() === 'alert' && distXZ(a.pos, p.pos) < ROW.next).map((a) => a.id),
    };
  };
  type Past = ReturnType<typeof past>;
  const count = (r: Past[], is: (q: Past) => boolean) => `${r.filter(is).length}/${r.length}`;
  const went = (r: Past[]) => `arrived ${count(r, (q) => q.there)}, died ${count(r, (q) => q.died)}`;

  // THE ENEMIES READ `guardBox` ONLY ONCE THEIR CODERS' CHANGES ARE IN (bandits do not yet): until then they follow him and this row fails.
  // BOXES=1 asks it.
  it.runIf(env.BOXES === '1')("1: the ford's three do not follow him to the heavy", () => {
    // (the maze's own trail begins on the ford's far bank, past the three: he comes down the bamboo road, as he does in the game)
    const line: P2[] = [...level.paths!.find((q) => q.id === 'grove')!.points.filter((q) => q.z > -245 && q.z < trail[0][1] - 1).map((q) => [q.x, q.z] as const), ...trail];
    const heavy = post(S.heavy.id), to = shortOf(line, heavy, 12, line.length - trail.length), text: string[] = [], bad: string[] = [];
    for (const gait of ['run', 'sprint'] as const) {
      const r = seeds((n) => past({ ids: FORD, line, from: 0, to, gait, dodges: false, ground: heavy }, n), 501);
      text.push(`${gait}: ${went(r)}, they noticed him in ${count(r, (q) => q.noticed.length > 0)}, within ${ROW.next} m in ${count(r, (q) => q.came < ROW.next)}, nearest each time ${r.map((q) => q.came.toFixed(1)).join(' ')}`);
      if (r.some((q) => q.came < ROW.next)) bad.push(`${gait}: they came`);
      if (!r.some((q) => q.stood)) bad.push(`${gait}: he never stood out his wait, so this shows nothing`);
    }
    console.log(`ROWS 1 the ford's three and the heavy's post | ${text.join(' | ')}`);
    expect(bad).toEqual([]);
  }, 3_000_000);

  /** He fights `ids` from the road, where their ambush springs, to the end (sakuraPast's `joins`). */
  const fight = (ids: readonly number[], seed: number) => {
    const rng = new Rng(seed * 7919 + 17), sim = new Sim(level), log: BenchEvent[] = [], first = spawnOf(ids[0]), at = first.ambush?.at ?? first.pos;
    sim.events.onAny((type, p) => log.push({ type, p: p as unknown as Record<string, unknown>, time: sim.time }));
    const p = player(sim, [at.x, at.z], rng, Math.atan2(first.pos.x - at.x, first.pos.z - at.z));
    spawn(sim, ids);
    const bot = decentBot(hintFor())(rng), hp0 = p.hp(), men = () => sim.actors.filter((q) => ids.includes(q.id));
    let seen = 0, t = 0;
    for (; t < 120 && p.alive() && men().some((q) => q.alive()); t += FIXED_DT) {
      const hud = p.hud(), events = log.slice(seen);
      seen = log.length;
      const sense: BotSense = {
        t: sim.time, me: p.view(), hp: hud.hp, ammo: hud.shuriken, abilities: hud.abilities ?? [], prompt: hud.prompt, events,
        enemies: men().map((q) => q.view()).filter((v) => !DEAD.has(v.anim)),
        projectiles: sim.projectiles.map((q) => q.view()).filter((v) => v.owner !== p.faction && !v.stuck),
        dist: (v) => distXZ(v.pos, p.pos), chest: (v) => ({ x: v.pos.x, y: v.pos.y + 1, z: v.pos.z }),
        aim: (q, down = [], pressed = [], released = []) => {
          const f = chestOf(p as unknown as Actor), d = { x: q.x - f.x, y: q.y - f.y, z: q.z - f.z }, l = Math.hypot(d.x, d.y, d.z) || 1, u = { x: d.x / l, y: d.y / l, z: d.z / l };
          const i = scriptedInput(down as never, pressed as never, released as never, yawOf(u));
          i.cameraPos = { x: f.x - u.x * 0.5, y: f.y - u.y * 0.5, z: f.z - u.z * 0.5 }; i.aimDir = u; i.cameraPitch = Math.asin(Math.max(-1, Math.min(1, u.y)));
          return i;
        },
      };
      sim.step(bot(sense), FIXED_DT);
    }
    const won = !men().some((q) => q.alive());
    return { won, ended: won || !p.alive(), t, lost: hp0 - Math.max(0, p.hp()) };
  };
  // (whether the boxes change the fight cannot be asked here, without the old code: this line is for laying beside the other tree's)
  it('2: the fight at the ford', () => {
    const r = seeds((n) => fight(FORD, n), 701);
    console.log(`ROWS 2 the fight at the ford | won ${r.filter((q) => q.won).length}/${RUNS} | hearts lost: median ${med(r.map((q) => q.lost))}, worst ${Math.max(...r.map((q) => q.lost))} | length: median ${med(r.map((q) => q.t)).toFixed(1)} s, longest ${Math.max(...r.map((q) => q.t)).toFixed(1)} s | not over in 120 s: ${r.filter((q) => !q.ended).length}`);
    expect(r.filter((q) => !q.ended)).toHaveLength(0);
  }, 3_000_000);

  it("3: the heavy begins nothing on the lieutenant's ground", () => {
    const heavy = post(S.heavy.id), his = post(LIEUTENANT_ID), from = shortOf(trail, heavy, 24, 0), to = shortOf(trail, his, 6, nearest(trail, heavy));
    const r = seeds((n) => past({ ids: [S.heavy.id], line: trail, from, to, gait: 'sprint', dodges: false, ground: his }, n), 501);
    const there = r.map((q) => q.log.filter((e) => e.id === S.heavy.id && off([e.him.x, e.him.z], his) <= 12).length);
    console.log(`ROWS 3 the heavy and the lieutenant's ground | he stops ${off(trail[to], his).toFixed(1)} m from the post | ${went(r)} | attacks begun with him within 12 m of it: ${there.reduce((a, b) => a + b, 0)}, in ${there.filter((n) => n > 0).length}/${RUNS} (all the way: ${r.reduce((a, q) => a + q.log.length, 0)}) | the heavy's nearest to it: ${Math.min(...r.map((q) => q.came)).toFixed(1)} m`);
    expect(r.some((q) => q.stood), 'he never stood out his wait: this shows nothing').toBe(true);
    expect(there.filter((n) => n > 0)).toEqual([]);
  }, 3_000_000);

  it('4: the platform camp is passable', () => {
    const [x, z] = S.watch.opening, by = nearest(trail, { x, z }), from = along(trail, by, -25), to = along(trail, by, 25), text: string[] = [], bad: string[] = [];
    for (const gait of ['sprint', 'run'] as const) for (const dodges of [false, true]) {
      const name = `${gait}${dodges ? ', dodges' : ', never dodges'}`, r = seeds((n) => past({ ids: HOLLOW, line: trail, from, to, gait, dodges }, n), 501), median = med(r.map((q) => q.lost));
      text.push(`${name}: ${went(r)}, hearts lost on the way: median ${median}, worst ${Math.max(...r.map((q) => q.lost))} (with the wait ${med(r.map((q) => q.all))}, ${Math.max(...r.map((q) => q.all))}), noticed by ${HOLLOW.map((id) => `${id} in ${count(r, (q) => q.noticed.includes(id))}`).join(', ')}, still hunted in ${count(r, (q) => q.hunted.length > 0)}`);
      if (median > (dodges ? 0 : 1)) bad.push(`${name}: median lost ${median}`);
      if (r.some((q) => !q.stood)) bad.push(`${name}: stood out his wait in ${count(r, (q) => q.stood)}`);
      if (r.some((q) => q.hunted.length)) bad.push(`${name}: after ${ROW.wait} s still alert within ${ROW.next} m: ${[...new Set(r.flatMap((q) => q.hunted))].join(', ')}`);
    }
    console.log(`ROWS 4 past the platform camp | ${text.join(' | ')}`);
    expect(bad).toEqual([]);
  }, 3_000_000);

  // ---------------------------------------------------------------- the keepers' ground
  type Place = Vec3 & { piece: string };
  const nameOf = (s: Solid) => `${s.id} ${s.tag ?? s.material}`, middle = ({ box: b }: Solid): XZ => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 });
  /** feet of a body at rest on the ground here (`PhysicsWorld.isFree` takes the same five points) */
  const feet = (x: number, z: number, r = ROW.body.r) => Math.max(physics.terrainHeight(x, z), ...[-0.9, 0.9].flatMap((a) => [-0.9, 0.9].map((b) => physics.terrainHeight(x + a * r, z + b * r))));
  /** a player's body has room here, stands (a cap under any part of him sheds him) and does not swim */
  const holds = (x: number, y: number, z: number) => {
    const { r, h } = ROW.body, w = physics.waterAt(x, z);
    return !(w && w.surfaceY - y > ROW.wade) && physics.isFree(bodyBox({ pos: { x, y: y + 0.002, z }, radius: r, height: h })) && !onCapAt(physics, x, y, z, r, h);
  };
  const ground = (x: number, z: number): Vec3 | null => { const y = feet(x, z); return physics.terrain.slopeDeg(x, z) < ROW.slope && holds(x, y, z) ? { x, y, z } : null; };
  const grid = (c: XZ, reach: number, step: number): XZ[] => {
    const n = Math.floor(reach / step), out: XZ[] = [];
    for (let i = -n; i <= n; i++) for (let k = -n; k <= n; k++) if (Math.hypot(i, k) * step <= reach) out.push({ x: c.x + i * step, z: c.z + k * step });
    return out;
  };
  const lowRound = (x: number, z: number) => Math.min(...grid({ x, z }, ROW.perch.round, 1).map((q) => physics.terrainHeight(q.x, q.z)));

  /** every place round `c` where a player stands over it: banks, and the tops of solids */
  const perches = (c: XZ): Place[] => {
    const out: Place[] = [], { reach, grid: step, up } = ROW.perch;
    const top = (s: Solid, x: number, z: number) => { const y = s.box.max.y; if (!isUnstandableTop(s) && y >= feet(x, z) && holds(x, y, z)) out.push({ x, y, z, piece: nameOf(s) }); };
    for (const { x, z } of grid(c, reach, step)) {
      const g = ground(x, z);
      if (g && g.y - lowRound(x, z) >= up) out.push({ ...g, piece: 'ground' });
      for (const s of physics.querySolids({ min: { x: x - 0.01, y: -1e4, z: z - 0.01 }, max: { x: x + 0.01, y: 1e4, z: z + 0.01 } })) top(s, x, z);
    }
    // (and the middle of each: a top narrower than the grid would slip through it)
    for (const s of level.solids) { const m = middle(s); if (Math.hypot(m.x - c.x, m.z - c.z) <= reach) top(s, m.x, m.z); }
    return out;
  };
  const split = <T>(list: readonly T[], key: (q: T) => string) => { const m = new Map<string, T[]>(); for (const q of list) { const k = key(q), l = m.get(k); if (l) l.push(q); else m.set(k, [q]); } return m; };
  const cellOf = (q: XZ) => `${Math.round(q.x / GRID.cell)},${Math.round(q.z / GRID.cell)}`;
  /** the keeper's way on foot from his post: found, none (proven), or none within the planner's limits. One answer serves every place in the same
   *  planner cell at the same height: the search looks at nothing else of its goal */
  const walker = (plan: GroundPlanner, from: Vec3) => {
    const known = new Map<string, 'way' | 'none' | 'limit'>();
    return (q: Vec3) => {
      const key = `${cellOf(q)},${q.y.toFixed(2)}`;
      let a = known.get(key);
      if (!a) { const r = plan.path(from, q, ROW.goalDy); known.set(key, (a = Array.isArray(r) ? 'way' : r === null ? 'none' : 'limit')); }
      return a;
    };
  };

  it('5: no perch over a keeper', () => {
    // (the heavy walks no planner of his own. His drop: what he climbs over a cell, the same ways both ways; his step down, 0.45 m, is a rule for
    // edges and would forbid him every bank he walks)
    const keepers = [
      { name: 'the lieutenant', id: LIEUTENANT_ID, plan: new GroundPlanner(physics, R, LIEUTENANT.height, BANDIT_AI.maxDrop) },
      { name: 'the heavy', id: S.heavy.id, plan: new GroundPlanner(physics, HEAVY.radius, HEAVY.height, GRID.maxRise) },
    ];
    const text: string[] = [], bad: string[] = [];
    for (const { name, id, plan } of keepers) {
      const from = post(id), way = walker(plan, from), places = perches(from), none: (Place & { limit: boolean })[] = [], end = Date.now() + ROW.secs * 1000;
      let unasked = 0, named = 0;
      // (a solid is asked at its middle first. The ground is no one piece: one good place on it would answer for a bank across the valley. It is
      // asked by the planner's own cells, half a metre of height each, and reported as one)
      for (const group of split(places, (q) => (q.piece === 'ground' ? `ground ${cellOf(q)},${Math.round(q.y * 2)}` : q.piece)).values()) {
        const m = { x: group.reduce((a, q) => a + q.x, 0) / group.length, z: group.reduce((a, q) => a + q.z, 0) / group.length };
        const [mid, ...rest] = [...group].sort((a, b) => distXZ({ ...a }, { ...m, y: 0 }) - distXZ({ ...b }, { ...m, y: 0 }));
        for (const q of [mid, ...rest]) {
          if (Date.now() > end) { unasked++; continue; }
          const a = way(q);
          if (a !== 'way' && id === S.heavy.id && q.piece === 'ground' && onStandoff(q)) named++; // (a stand-off, accepted by name: sakuraStandoff.testkit.ts)
          else if (a !== 'way') none.push({ ...q, limit: a === 'limit' });
          else if (q === mid) break;
        }
      }
      const found = [...split(none, (q) => q.piece)].map(([piece, l]) => {
        const q = l.reduce((a, b) => (b.y > a.y ? b : a)), limits = l.filter((p) => p.limit).length;
        return `${piece}: ${l.length} places, highest (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)}), ${(q.y - from.y).toFixed(1)} m over his post, ${(q.y - lowRound(q.x, q.z)).toFixed(1)} m over the ground round it${limits ? `, ${limits} not proven` : ''}`;
      });
      text.push(`${name}: ${places.length} places on ${new Set(places.map((q) => q.piece)).size} pieces, no way to ${none.length}${named ? ` and to ${named} of the accepted stand-off` : ''}${unasked ? `, NOT ASKED ${unasked}` : ''}${found.length ? `: ${found.join('; ')}` : ''}`);
      bad.push(...found.map((f) => `${name}: ${f}`));
      if (unasked) bad.push(`${name}: ${unasked} places not asked in ${ROW.secs} s`);
      if (!places.length) bad.push(`${name}: no place found at all`);
    }
    console.log(`ROWS 5 no perch over a keeper | ${text.join(' | ')}`);
    expect(bad).toEqual([]);
  }, 600_000);

  it("6: headroom on the lieutenant's ground", () => {
    // (a planner for his whole height would call a place under a low beam no way, and nothing would be left to find: his lower half walks)
    const { reach, grid: step, free, low } = ROW.head, from = post(LIEUTENANT_ID), way = walker(new GroundPlanner(physics, R, low, BANDIT_AI.maxDrop), from), tight: string[] = [];
    let walked = 0;
    for (const { x, z } of grid(from, reach, step)) {
      const y = feet(x, z, R), room = (to: number) => physics.isFree(bodyBox({ pos: { x, y: y + MOVE.stepHeight, z }, radius: R, height: to - MOVE.stepHeight }));
      if (!room(low) || way({ x, y, z }) !== 'way') continue;
      walked++;
      if (!room(free)) tight.push(`(${x.toFixed(1)}, ${z.toFixed(1)})`);
    }
    console.log(`ROWS 6 headroom | ${walked} places he walks to within ${reach} m of his post | under ${free.toFixed(2)} m: ${tight.length}${tight.length ? `: ${tight.join(' ')}` : ''}`);
    expect(walked).toBeGreaterThan(100);
    expect(tight).toEqual([]);
  }, 600_000);

  it("7: the lieutenant's men have their line behind him", () => {
    const { ways, off: far, behind, clear } = ROW.line, him = post(LIEUTENANT_ID);
    /** what is wrong with the place behind him, seen from this bearing (null: nothing) */
    const fault = (a: number): string | null => {
      const x = him.x - Math.sin(a) * behind, z = him.z - Math.cos(a) * behind, y = feet(x, z);
      const by = physics.querySolids({ min: { x: x - clear, y: y + 0.05, z: z - clear }, max: { x: x + clear, y: y + ROW.body.h, z: z + clear } }).find((s) => {
        const b = s.box, m = middle(s);
        return (s.shape === 'cylinder' ? Math.hypot(m.x - x, m.z - z) - (b.max.x - b.min.x) / 2 : Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z))) < clear;
      });
      return by ? nameOf(by) : ground(x, z) ? null : 'no free ground';
    };
    const deg = (a: number) => Math.round(((a * 180) / Math.PI + 360) % 360), bad: string[] = [];
    let stood = 0;
    for (let k = 0; k < ways; k++) {
      const a = (k * 2 * Math.PI) / ways, from = far.filter((d) => ground(him.x + Math.sin(a) * d, him.z + Math.cos(a) * d)), f = from.length ? fault(a) : null;
      stood += from.length;
      if (f) bad.push(`${deg(a)}° (the ground, ${from.join(', ')} m off): ${f}`);
    }
    // (from a top only the bearing is new: the place behind him is the same from any height)
    const tops = split(perches(him).filter((q) => q.piece !== 'ground' && distXZ(q, him) > 0.5), (q) => q.piece);
    for (const [piece, l] of tops) {
      const f = l.map((q) => Math.atan2(q.x - him.x, q.z - him.z)).map((a) => [deg(a), fault(a)] as const).filter(([, w]) => w);
      if (f.length) bad.push(`${[...new Set(f.map(([d]) => d))].join(', ')}° (${piece}): ${[...new Set(f.map(([, w]) => w))].join(', ')}`);
    }
    console.log(`ROWS 7 his men's line | ${stood} of ${ways * far.length} places on the ground and ${tops.size} tops to stand on | fail: ${bad.length ? bad.join('; ') : 'none'} (0° is +Z, 90° +X)`);
    expect(stood).toBeGreaterThan(0);
    expect(bad).toEqual([]);
  }, 600_000);
});
