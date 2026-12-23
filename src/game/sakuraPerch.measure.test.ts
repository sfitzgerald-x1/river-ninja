// THE FOOT OF THE HILLSIDE BY THE SAKURA MAZE'S KEEPERS: is it a perch? The route planner finds no way up to a strip of steep ground there
// (sakuraRows.measure.test.ts, row 5: slopes to about 31 degrees). A planner's "no way" is not yet a perch: the keeper may walk up all the same, or
// strike him from the foot. Here the real enemies and the real player answer, seed 1. One line a finding, `PERCH …`.
// MEASURE=1 (RUNS=20) npx vitest run <this file>
import { beforeAll, describe, expect, it } from 'vitest';
import type { Action, Actor, InputState, Level, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { clamp, dist3, distXZ, forwardFromYaw, rightFromYaw, Rng, yawOf, type Vec3 } from '../core/math';
import { bodyBox, PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { BANDIT_AI, R } from '../mechanics/bandit/bandit';
import { GRID, GroundPlanner } from '../mechanics/bandit/groundPath';
import { LIEUTENANT } from '../mechanics/bandit/lieutenant';
import { isUnstandableTop, onCapAt } from '../mechanics/shared/kinematics';
import { chestOf } from '../mechanics/shared/targeting';
import { COMBAT, HEAVY, MOVE } from '../mechanics/shared/tuning';
import { buildJourney } from '../world/ascent/journey';
import { CAVE_GROUND_ON } from '../world/caveGround';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';
import { HEAVY_STANDOFF, LIEUTENANT_STANDOFF } from './sakuraStandoff.testkit';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20), T = 600_000;
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
const most = (v: number[]) => v.reduce((a, b) => Math.max(a, b), 0);
const pt = (q: Vec3) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;

type XZ = { x: number; z: number };
/** what is read of a keeper beyond `Actor` (`besieged`, the lieutenant's own: whom he holds his guard toward) */
type Foe = Actor & { notice(c: unknown, at: Vec3, why: string): void; debug(): { action: string }; besieged?(): unknown };
type Held = { health: { hp: number; max: number } };

const ROW = {
  // --- the places: row 5's own numbers (`ROW` in sakuraRows.measure.test.ts) ---
  body: { r: 0.35, h: 1.7 }, slope: 45, wade: 0.8,
  perch: { reach: 26, grid: 0.75, up: 1, round: 3 },
  goalDy: 0.5,
  secs: 140,
  /** so many places are asked; flat ground: no steeper than `deg`, no higher than the place, the keeper walks to it; looked for within `reach` */
  most: 12, flat: { deg: 20, reach: 12, grid: 0.5 },
  /** m from him to the keeper at the start, the keeper on his own side */
  from: 6,
  /** `off`, `low`: m in plan, m down, from which he is put back. Pushed: hit within `hit` s, or a body within `near` m; else he slid */
  stand: { secs: 30, off: 0.5, low: 0.4, hit: 1, near: 1.2, still: 0.3, frozen: 5 },
  shoot: { secs: 60, ammo: 3, shift: 0.15 },
  /** `run`: m he starts from it, at least; `on`: he is on it; `still`: he has stayed (a braking man overshoots a little) */
  enter: { tries: 5, secs: 6, wait: 2, run: { walk: 1, sprint: 5, jump: 4 }, leap: [1.5, 4.5], on: 0.75, still: 1 },
} as const;
const GAITS = ['walk', 'sprint', 'jump'] as const;
type Gait = (typeof GAITS)[number];

const LIEUTENANT_IDS = S.camps.lieutenant.ids;
const KEEPERS = [
  // (his leash: farther from his post than this he does not go by himself; `taken`: the share of a shuriken's damage that reaches his health)
  { name: 'the heavy', id: S.heavy.id, r: HEAVY.radius as number, h: HEAVY.height as number, drop: GRID.maxRise as number, leash: HEAVY.guardLeash as number, taken: HEAVY.shurikenTaken as number, crews: [{ name: 'alone', ids: [S.heavy.id] }] },
  { name: 'the lieutenant', id: LIEUTENANT_IDS[0], r: R as number, h: LIEUTENANT.height as number, drop: BANDIT_AI.maxDrop as number, leash: Infinity, taken: 1, crews: [{ name: 'with his two men', ids: LIEUTENANT_IDS }, { name: 'alone', ids: [LIEUTENANT_IDS[0]] }] },
];
type Keeper = (typeof KEEPERS)[number];

describe.runIf(env.MEASURE === '1')("the sakura maze: the foot of the hillside, a perch over the keepers?", () => {
  let level: Level, physics: PhysicsWorld;
  beforeAll(() => {
    const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on];
    try {
      SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
      CAVE_GROUND_ON.on = false;
      level = buildJourney(1);
    } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on] = was; }
    physics = new PhysicsWorld(level);
  }, 300_000);
  const post = (id: number) => level.spawns.enemies.find((e) => e.id === id)!.pos;

  // ---------------------------------------------------------------- where he can stand, and where no way leads (as in sakuraRows.measure.test.ts)
  type Spot = Vec3 & { piece: string };
  const nameOf = (s: Solid) => `${s.id} ${s.tag ?? s.material}`, middle = ({ box: b }: Solid): XZ => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 });
  const feet = (x: number, z: number, r: number = ROW.body.r) => Math.max(physics.terrainHeight(x, z), ...[-0.9, 0.9].flatMap((a) => [-0.9, 0.9].map((b) => physics.terrainHeight(x + a * r, z + b * r))));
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
  const perches = (c: XZ): Spot[] => {
    const out: Spot[] = [], { reach, grid: step, up } = ROW.perch;
    const top = (s: Solid, x: number, z: number) => { const y = s.box.max.y; if (!isUnstandableTop(s) && y >= feet(x, z) && holds(x, y, z)) out.push({ x, y, z, piece: nameOf(s) }); };
    for (const { x, z } of grid(c, reach, step)) {
      const g = ground(x, z);
      if (g && g.y - lowRound(x, z) >= up) out.push({ ...g, piece: 'ground' });
      for (const s of physics.querySolids({ min: { x: x - 0.01, y: -1e4, z: z - 0.01 }, max: { x: x + 0.01, y: 1e4, z: z + 0.01 } })) top(s, x, z);
    }
    for (const s of level.solids) { const m = middle(s); if (Math.hypot(m.x - c.x, m.z - c.z) <= reach) top(s, m.x, m.z); }
    return out;
  };
  const cellOf = (q: XZ) => `${Math.round(q.x / GRID.cell)},${Math.round(q.z / GRID.cell)}`;
  const walker = (plan: GroundPlanner, from: Vec3) => {
    const known = new Map<string, 'way' | 'none' | 'limit'>();
    return (q: Vec3) => {
      const key = `${cellOf(q)},${q.y.toFixed(2)}`;
      let a = known.get(key);
      if (!a) { const r = plan.path(from, q, ROW.goalDy); known.set(key, (a = Array.isArray(r) ? 'way' : r === null ? 'none' : 'limit')); }
      return a;
    };
  };

  interface Place extends Spot { limit: boolean; /** the flat ground round it, nearest first */ flats: Vec3[]; /** m to the nearest the keeper walks to (Infinity: none within reach) */ flat: number; why: string }
  interface Found { list: Place[]; all: number; none: number; unasked: number; slopes: number[]; way: (q: Vec3) => 'way' | 'none' | 'limit' }
  const known = new Map<number, Found>();
  const placesOf = (k: Keeper): Found => {
    const had = known.get(k.id);
    if (had) return had;
    const from = post(k.id), way = walker(new GroundPlanner(physics, k.r, k.h, k.drop), from), spots = perches(from), end = Date.now() + ROW.secs * 1000, none: (Spot & { limit: boolean })[] = [], groups = new Map<string, Spot[]>();
    for (const q of spots) {
      const key = q.piece === 'ground' ? `ground ${cellOf(q)},${Math.round(q.y * 2)}` : q.piece, l = groups.get(key);
      if (l) l.push(q); else groups.set(key, [q]);
    }
    let unasked = 0;
    for (const group of groups.values()) {
      const m = { x: sum(group.map((q) => q.x)) / group.length, y: 0, z: sum(group.map((q) => q.z)) / group.length };
      const [mid, ...rest] = [...group].sort((a, b) => distXZ(a, m) - distXZ(b, m));
      for (const q of [mid, ...rest]) {
        if (Date.now() > end) { unasked++; continue; }
        const a = way(q);
        if (a !== 'way') none.push({ ...q, limit: a === 'limit' });
        else if (q === mid) break;
      }
    }
    const all: Place[] = none.map((q) => {
      const { deg, reach, grid: step } = ROW.flat;
      const flats = grid(q, reach, step).filter((g) => physics.terrain.slopeDeg(g.x, g.z) <= deg).map((g) => ground(g.x, g.z)).filter((g): g is Vec3 => !!g && g.y <= q.y).sort((a, b) => distXZ(a, q) - distXZ(b, q));
      const near = flats.find((g) => way(g) === 'way');
      return { ...q, flats, flat: near ? distXZ(near, q) : Infinity, why: 'spread' };
    });
    // (the highest, the farthest from flat ground, then always the one farthest from all chosen so far. A top's middle may be on the grid too: once)
    const list: Place[] = [], top = (l: Place[], score: (q: Place) => number) => l.reduce((a, b) => (score(b) > score(a) ? b : a));
    if (all.length) {
      const high = top(all, (q) => q.y), far = top(all, (q) => q.flat);
      high.why = 'the highest';
      far.why = far === high ? 'the highest and the farthest from flat ground' : 'the farthest from flat ground';
      list.push(...new Set([high, far]));
      for (let left = all; list.length < ROW.most; ) {
        left = left.filter((q) => list.every((p) => dist3(p, q) > 1e-6));
        if (!left.length) break;
        list.push(top(left, (q) => Math.min(...list.map((p) => distXZ(p, q)))));
      }
    }
    const r = { list, all: spots.length, none: none.length, unasked, slopes: none.filter((q) => q.piece === 'ground').map((q) => physics.terrain.slopeDeg(q.x, q.z)), way };
    known.set(k.id, r);
    return r;
  };

  // ---------------------------------------------------------------- the player and the men
  const yawTo = (a: XZ, b: XZ) => Math.atan2(b.x - a.x, b.z - a.z);
  const player = (sim: Sim, q: Vec3, yaw: number) => components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: { x: q.x, y: q.y + 0.01, z: q.z }, playerYaw: yaw } });
  type Player = ReturnType<typeof player>;
  const spawn = (sim: Sim, ids: readonly number[]) => {
    components.spawnSome(sim, level, level.spawns.enemies.filter((e) => ids.includes(e.id)));
    const men = ids.map((id) => sim.actors.find((a) => a.id === id) as unknown as Foe | undefined);
    if (men.some((m) => !m)) throw new Error(`not all of ${ids.join(', ')} are on the level`);
    return men as Foe[];
  };
  /** Free ground `ROW.from` m from the place on the keeper's side, one for each of `n` men. Where that lies beyond his leash: at its end, for farther
   *  out he would never be. Null: no room for them, they start at their posts */
  const sideOf = (k: Keeper, pl: Vec3, n: number): Vec3[] | null => {
    const { way } = placesOf(k), home = post(k.id), leash = k.leash - 0.5, base = Math.max(ROW.from, distXZ(pl, home) - leash), to = yawTo(pl, home), out: Vec3[] = [];
    for (const more of [0, 1, -1, 2, 3]) for (let i = 0; i <= 18 && out.length < n; i++) {
      const a = to + Math.ceil(i / 2) * (i % 2 ? 1 : -1) * (Math.PI / 18), x = pl.x + Math.sin(a) * (base + more), z = pl.z + Math.cos(a) * (base + more), y = feet(x, z, k.r), q = { x, y, z };
      if (distXZ(q, home) > leash || out.some((p) => distXZ(p, q) < 1.2) || !physics.isFree(bodyBox({ pos: { x, y: y + 0.002, z }, radius: k.r, height: k.h })) || way(q) !== 'way') continue;
      out.push(q);
    }
    return out.length < n ? null : out;
  };
  /** One step, so that they stand in their squad; then to their starts (null: they stay at their posts), and the game's own alarm */
  const rouse = (sim: Sim, p: Player, men: readonly Foe[], starts: readonly Vec3[] | null) => {
    sim.step(emptyInput(), FIXED_DT);
    if (starts) men.forEach((m, n) => Object.assign(m.pos, { ...starts[n], y: starts[n].y + 0.01 }));
    for (const m of men) m.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
  };
  /** his input with the crosshair on `q` */
  const aim = (p: Player, q: Vec3, pressed: Action[] = []): InputState => {
    const f = chestOf(p), d = { x: q.x - f.x, y: q.y - f.y, z: q.z - f.z }, l = Math.hypot(d.x, d.y, d.z) || 1, u = { x: d.x / l, y: d.y / l, z: d.z / l };
    const i = scriptedInput([], pressed, [], yawOf(u));
    i.cameraPos = { x: f.x - u.x * 0.5, y: f.y - u.y * 0.5, z: f.z - u.z * 0.5 }; i.aimDir = u; i.cameraPitch = Math.asin(clamp(u.y, -1, 1));
    return i;
  };
  /** where on him to aim: the first of nine points in the open (null: none) */
  const markOn = (p: Player, m: Foe): Vec3 | null => {
    const from = chestOf(p), b = m.bounds(), h = b.max.y - b.min.y, c = chestOf(m), d = Math.max(distXZ(m.pos, p.pos), 0.01), sx = (m.pos.z - p.pos.z) / d, sz = -(m.pos.x - p.pos.x) / d;
    const q = [0.6, 0.9, 0.2].flatMap((k) => [0, 0.25, -0.25].map((s) => ({ x: c.x + sx * s, y: b.min.y + h * k, z: c.z + sz * s }))).find((g) => physics.lineOfSight(from, g));
    if (!q) return null;
    // (past the auto range nothing corrects the shuriken's fall: he aims over him by it)
    const t = dist3(from, q) / COMBAT.shurikenSpeed - COMBAT.shurikenFlatTime;
    return { ...q, y: q.y + (d > COMBAT.throwAutoRange && t > 0 ? (COMBAT.shurikenGravity * t * t) / 2 : 0) };
  };

  // ---------------------------------------------------------------- 2: does he get hit there?
  const stand = (k: Keeper, ids: readonly number[], pl: Place) => {
    const { secs, off, low, hit, near, still } = ROW.stand, sim = new Sim(level), p = player(sim, pl, yawTo(pl, post(k.id))), men = spawn(sim, ids), him = men[0], hp = (p as unknown as Held).health;
    let his = 0, theirs = 0, first = -1, lastHit = -Infinity, swings = 0, swung = false, slides = 0, pushed = 0, stood = 0, steps = 0, siege = 0;
    const came = { d: Infinity, up: 0 }, rest = { at: { ...him.pos }, t: 0, most: 0 };
    rouse(sim, p, men, sideOf(k, pl, men.length));
    const t0 = sim.time, start = distXZ(him.pos, pl);
    sim.events.on('hit', (e) => {
      if (e.targetId !== p.id) return;
      lastHit = sim.time;
      if (e.attackerId !== k.id) { theirs++; return; }
      his++;
      if (first < 0) first = sim.time - t0;
    });
    sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === k.id) { swings++; swung = true; } });
    while (sim.time - t0 < secs) {
      hp.hp = hp.max;
      sim.step(emptyInput(), FIXED_DT);
      steps++;
      if (p.view().grounded) stood++;
      if (him.besieged?.()) siege += FIXED_DT;
      const d = distXZ(him.pos, p.pos);
      if (d < came.d) Object.assign(came, { d, up: p.pos.y - him.pos.y });
      if (swung || him.debug().action !== 'none' || distXZ(him.pos, rest.at) > still) Object.assign(rest, { at: { ...him.pos }, t: 0 }); else rest.t += FIXED_DT;
      swung = false;
      rest.most = Math.max(rest.most, rest.t);
      if (distXZ(p.pos, pl) <= off && p.pos.y >= pl.y - low) continue;
      if (sim.time - lastHit <= hit || men.some((m) => distXZ(m.pos, p.pos) < near)) pushed++; else slides++;
      Object.assign(p.pos, { x: pl.x, y: pl.y + 0.01, z: pl.z });
      Object.assign(p.vel, { x: 0, y: 0, z: 0 });
    }
    return { start, his, theirs, first, swings, slides, pushed, feet: stood / steps, siege, came, rest: rest.most };
  };

  // ---------------------------------------------------------------- 3: can he be killed for free?
  const shoot = (k: Keeper, ids: readonly number[], pl: Place, near: boolean, seed: number) => {
    const { secs, ammo, shift } = ROW.shoot, rng = new Rng(seed * 7919 + 17), kit = COMBAT as { shurikenMax: number }, had = kit.shurikenMax;
    kit.shurikenMax = ammo; // (the game's own is 5: read when he is made and as they come back)
    try {
      // (the enemies' dice hang on their ids: without a shift and a first throw of its own every run from one place would be the same)
      let at: Vec3 = pl;
      for (let n = 0; n < 8 && at === pl; n++) {
        const x = pl.x + rng.range(-shift, shift), z = pl.z + rng.range(-shift, shift), y = pl.piece === 'ground' ? feet(x, z) : pl.y;
        if (holds(x, y, z)) at = { x, y, z };
      }
      const sim = new Sim(level), p = player(sim, at, yawTo(at, post(k.id))), men = spawn(sim, ids), him = men[0];
      let throws = 0, hits = 0, bounced = 0, hearts = 0, lost = 0, hp = him.hp(), drift = 0;
      rouse(sim, p, men, near ? sideOf(k, pl, men.length) : null);
      const t0 = sim.time, start = distXZ(him.pos, at);
      let next = t0 + rng.range(0, 0.6);
      sim.events.on('throw', (e) => { if (e.ownerId === p.id) throws++; });
      sim.events.on('hit', (e) => { if (e.attackerId === p.id && e.targetId === k.id) hits++; });
      sim.events.on('deflect', (e) => { if (e.attackerId === p.id && e.targetId === k.id) bounced++; });
      // (counted as they go, both: what comes back by healing is lost all the same)
      sim.events.on('playerDamaged', (e) => { hearts += e.amount; });
      while (sim.time - t0 < secs && p.alive() && him.alive()) {
        const mark = sim.time >= next && p.hud().shuriken > 0 ? markOn(p, him) : null;
        if (mark) next = sim.time + COMBAT.throwCooldown + 0.02;
        sim.step(aim(p, mark ?? chestOf(him), mark ? ['throw'] : []), FIXED_DT);
        lost += Math.max(0, hp - Math.max(0, him.hp()));
        hp = Math.max(0, him.hp());
        if (!hearts) drift = Math.max(drift, distXZ(p.pos, at));
      }
      return { pl, seed, start, throws, hits, bounced, hearts, lost, max: him.maxHp(), fell: !him.alive(), died: !p.alive(), t: sim.time - t0, drift };
    } finally { kit.shurikenMax = had; }
  };

  // ---------------------------------------------------------------- 4: can he stand there at all in play?
  /** m he still runs once he lets go */
  const brake = (v: number) => { const run = Math.min(v, MOVE.runSpeed); return (run * run) / (2 * MOVE.groundDecel) + (v > run ? (v * v - run * run) / (2 * MOVE.sprintReleaseDecel) : 0); };
  /** flat ground at least `run` m from it, in sight of it, to which the keeper's way leads; else the nearest such ground */
  const startOf = (k: Keeper, pl: Place, run: number, rng: Rng): Vec3 | null => {
    const { way } = placesOf(k), sees = (q: Vec3) => physics.lineOfSight({ x: q.x, y: q.y + 1, z: q.z }, { x: pl.x, y: pl.y + 1, z: pl.z });
    const band = pl.flats.filter((q) => distXZ(q, pl) >= run && distXZ(q, pl) <= run + 2 && sees(q));
    for (let n = 0; n < 10 && band.length; n++) { const q = rng.pick(band); if (way(q) === 'way') return q; }
    return pl.flats.find((q) => sees(q) && way(q) === 'way') ?? pl.flats.find((q) => way(q) === 'way') ?? null;
  };
  const enter = (k: Keeper, pl: Place, gait: Gait, seed: number) => {
    const { secs, wait, run, leap, on: near, still } = ROW.enter, rng = new Rng(seed * 7919 + 17), from = startOf(k, pl, run[gait], rng);
    if (!from) return null;
    const sim = new Sim(level), p = player(sim, from, yawTo(from, pl)), jumpAt = rng.range(leap[0], leap[1]);
    let jumped = -1, free = -1, on = false;
    while (sim.time < (free < 0 ? secs : free + wait)) {
      const d = distXZ(p.pos, pl), stands = p.view().grounded;
      if (free < 0 && d <= (stands ? brake(Math.hypot(p.vel.x, p.vel.z)) + 0.1 : 0.5) && (gait !== 'jump' || jumped >= 0)) free = sim.time;
      let i = emptyInput();
      if (free < 0) {
        const press = gait === 'jump' && jumped < 0 && stands && d <= jumpAt;
        if (press) jumped = sim.time;
        i = scriptedInput(['forward', ...(gait === 'sprint' ? ['sprint' as Action] : []), ...(jumped >= 0 && sim.time - jumped < 0.25 ? ['jump' as Action] : [])], press ? ['jump'] : [], [], yawTo(p.pos, pl));
        if (gait === 'walk') i.move = { x: 0, y: 0.45 }; // (the stick half way: MOVE.walkSpeed)
      }
      sim.step(i, FIXED_DT);
      if (free >= 0 && p.view().grounded && distXZ(p.pos, pl) <= near && Math.abs(p.pos.y - pl.y) <= near) on = true;
    }
    return { on, stays: on && p.view().grounded && distXZ(p.pos, pl) <= still && p.pos.y >= pl.y - ROW.stand.off };
  };
  type Try = NonNullable<ReturnType<typeof enter>>;
  const entered = new Map<number, { pl: Place; by: { gait: Gait; r: Try[] }[]; /** he got onto it, and never stayed */ sheds: boolean }[]>();
  const entersOf = (k: Keeper) => {
    let r = entered.get(k.id);
    if (!r) {
      r = placesOf(k).list.map((pl, n) => {
        const by = GAITS.map((gait, g) => ({ gait, r: Array.from({ length: ROW.enter.tries }, (_, t) => enter(k, pl, gait, 401 + n * 100 + g * 10 + t)).filter((q): q is Try => !!q) })), all = by.flatMap((b) => b.r);
        return { pl, by, sheds: all.some((q) => q.on) && !all.some((q) => q.stays) };
      });
      entered.set(k.id, r);
    }
    return r;
  };

  /** One minute of a player who runs down to `lo` and jumps up to `hi` again and again, throwing all the while; he is healed */
  const updown = (k: Keeper, ids: readonly number[], hi: Vec3, lo: Vec3, seed: number) => {
    const rng = new Rng(seed * 7919 + 17), kit = COMBAT as { shurikenMax: number }, had = kit.shurikenMax;
    kit.shurikenMax = ROW.shoot.ammo;
    try {
      const sim = new Sim(level), p = player(sim, hi, yawTo(hi, post(k.id))), men = spawn(sim, ids), him = men[0], hp = (p as unknown as Held).health;
      let hits = 0, hurt = 0, lost = 0, above = 0, ups = 0, up = false, swings = 0;
      rouse(sim, p, men, sideOf(k, hi, men.length));
      const t0 = sim.time; let next = t0 + rng.range(0, 0.6);
      sim.events.on('hit', (e) => { if (e.attackerId === p.id && e.targetId === k.id) hits++; if (e.targetId === p.id) hurt++; });
      sim.events.on('enemyTelegraph', () => { swings++; });
      while (sim.time - t0 < 60 && him.alive()) {
        hp.hp = hp.max;
        const mark = sim.time >= next && p.hud().shuriken > 0 ? markOn(p, him) : null;
        if (mark) next = sim.time + COMBAT.throwCooldown + 0.02;
        const i = aim(p, mark ?? chestOf(him), mark ? ['throw'] : []), stands = p.view().grounded, goal = up ? hi : lo;
        if (stands && distXZ(p.pos, goal) < 0.45) { if (up) ups++; up = !up; }
        const g = up ? hi : lo, d = { x: g.x - p.pos.x, z: g.z - p.pos.z }, l = Math.max(1, Math.hypot(d.x, d.z)), R1 = rightFromYaw(i.cameraYaw), F1 = forwardFromYaw(i.cameraYaw);
        i.move = { x: (d.x * R1.x + d.z * R1.z) / l, y: (d.x * F1.x + d.z * F1.z) / l };
        if (up && stands && g.y - p.pos.y > 0.4 && distXZ(p.pos, g) < 3) i.pressed.jump = i.down.jump = true;
        const h0 = him.hp(), high = p.pos.y - him.pos.y > 1;
        sim.step(i, FIXED_DT);
        lost += Math.max(0, h0 - Math.max(0, him.hp())); if (high) above += Math.max(0, h0 - Math.max(0, him.hp()));
      }
      return { fell: !him.alive(), t: sim.time - t0, lost, above, hurt, swings, ups, hits };
    } finally { kit.shurikenMax = had; }
  };

  // ---------------------------------------------------------------- the rows
  for (const k of KEEPERS) describe(k.name, () => {
    const some = () => { const { list } = placesOf(k); expect(list.length, 'no place without a way: there is nothing to ask').toBeGreaterThan(0); return list; };

    it('1: the places', () => {
      const { list, all, none, unasked, slopes } = placesOf(k), from = post(k.id);
      console.log(`PERCH 1 ${k.name} | post ${pt(from)} | ${all} places, no way to ${none}${unasked ? `, NOT ASKED ${unasked}` : ''} | on the ground ${slopes.length}, ${slopes.length ? `${Math.min(...slopes).toFixed(0)} to ${most(slopes).toFixed(0)} degrees steep` : 'none'} | asked below: ${list.length}`);
      list.forEach((q, n) => console.log(`PERCH 1 ${k.name} | place ${n + 1}: ${pt(q)} ${q.piece}, ${q.why} | ${physics.terrain.slopeDeg(q.x, q.z).toFixed(0)} degrees, ${(q.y - from.y).toFixed(1)} m over his post, ${distXZ(q, from).toFixed(1)} m from it${distXZ(q, from) > k.leash ? ' (beyond his leash)' : ''}, flat ground ${q.flat < Infinity ? `${q.flat.toFixed(1)} m off` : `none within ${ROW.flat.reach} m`}${q.limit ? ', not proven' : ''}`));
      expect(unasked, `places not asked in ${ROW.secs} s`).toBe(0);
      some();
    }, T);

    it('2: does he get hit there?', () => {
      const list = some();
      for (const c of k.crews) {
        const r = list.map((pl) => stand(k, c.ids, pl)), { secs, frozen } = ROW.stand;
        r.forEach((q, n) => console.log(`PERCH 2 ${k.name} ${c.name} | place ${n + 1} ${pt(list[n])} | he starts ${q.start.toFixed(1)} m off | his hits ${q.his}${c.ids.length > 1 ? `, his men's ${q.theirs}` : ''}, his first ${q.first < 0 ? 'never' : `after ${q.first.toFixed(1)} s`}, swings ${q.swings} | nearest ${q.came.d.toFixed(1)} m, he ${q.came.up.toFixed(1)} m higher | stood still without swinging ${q.rest.toFixed(1)} s${q.rest > frozen ? ` (OVER ${frozen})` : ''}${q.siege ? `, guard held toward the perch ${q.siege.toFixed(1)} s` : ''} | slid off ${q.slides} times, pushed off ${q.pushed}, on his feet ${Math.round(q.feet * 100)} %`));
        console.log(`PERCH 2 ${k.name} ${c.name} | all ${r.length}, ${secs} s each: he hit him on ${r.filter((q) => q.his).length}, he or his men on ${r.filter((q) => q.his + q.theirs).length}; stood still over ${frozen} s on ${r.filter((q) => q.rest > frozen).length}; slides on ${r.filter((q) => q.slides).length}`);
      }
    }, T);

    it('3: can he be killed for free?', () => {
      // THE LEAD (2ed2db0f): a perch is a fault only if the player gains from it. Where the keeper strikes him it is ground like any other; where he
      // cannot, he may lose `FREE` before hits are turned (a stand-off), not more. (`could`: all he can throw in the time, every one a clean hit)
      // (32 for the lieutenant: three shurikens in hand and the first to refill, the Lead, 2026-12-23)
      const FREE = k.name === 'the lieutenant' ? LIEUTENANT_STANDOFF.lost : 24;
      const could = (ROW.shoot.ammo + Math.floor(ROW.shoot.secs / COMBAT.shurikenRegen)) * COMBAT.shurikenDamage * k.taken;
      const list = some(), sheds = new Set(entersOf(k).filter((e) => e.sheds).map((e) => e.pl)), bad: string[] = [];
      for (const c of k.crews) {
        // (by turns the keeper starts near him and at his own post, and at a place's next run the other way about)
        const r = Array.from({ length: RUNS }, (_, n) => shoot(k, c.ids, list[n % list.length], (n + Math.floor(n / list.length)) % 2 === 0, 601 + n));
        // (both strips are accepted by name on the figure alone: more than that is a fault there even if the player pays for it)
        const free = r.filter((q) => (k.id === S.heavy.id ? q.lost > HEAVY_STANDOFF.lost + 1e-6 : q.lost > FREE + 1e-6));
        list.forEach((pl, n) => {
          const l = r.filter((q) => q.pl === pl);
          if (l.length) console.log(`PERCH 3 ${k.name} ${c.name} | place ${n + 1} ${pt(pl)}${sheds.has(pl) ? ' NO PERCH, not asked' : ''} | ${l.length} runs (he starts ${l.map((q) => q.start.toFixed(1)).join(', ')} m off) | health he lost ${l.map((q) => Math.round(q.lost)).join(' ')} of ${l[0].max}, fell in ${l.filter((q) => q.fell).length} | hearts the player lost ${l.map((q) => q.hearts).join(' ')}, fell in ${l.filter((q) => q.died).length} | throws ${sum(l.map((q) => q.throws))}, hits ${sum(l.map((q) => q.hits))}, bounced ${sum(l.map((q) => q.bounced))} | faults ${free.filter((q) => q.pl === pl).length}`);
        });
        console.log(`PERCH 3 ${k.name} ${c.name} | all ${r.length} runs: he fell in ${r.filter((q) => q.fell).length}, the player in ${r.filter((q) => q.died).length}, no heart lost in ${r.filter((q) => !q.hearts).length} | most health lost ${Math.round(most(r.map((q) => q.lost)))} of ${Math.round(could)} he could at most${could <= FREE ? `, UNDER ${FREE}: NO FAULT IS POSSIBLE` : ''} | FAULTS ${free.length} | unhurt, the player moved ${most(r.map((q) => q.drift)).toFixed(1)} m at most`);
        bad.push(...free.filter((q) => !sheds.has(q.pl)).map((q) => `${k.name} ${c.name}, ${pt(q.pl)}, seed ${q.seed}, he starts ${q.start.toFixed(1)} m off: lost ${Math.round(q.lost)} of ${q.max} in ${q.t.toFixed(1)} s`));
        expect.soft(sum(r.map((q) => q.hits + q.bounced)), `${c.name}: no shuriken ever reached him: this shows nothing`).toBeGreaterThan(0);
      }
      expect(bad).toEqual([]);
    }, T);

    // AN OPEN FAULT, by name (the bandit coder, 2026-12-23): alone, against a player who jumps up and down the bank at (75.8, -167.9), he never swings; at three
    // of the other places he strikes him about half as often as on the flat, or less. Printed, not asked, until his change for it is in.
    if (k.name === 'the lieutenant') it('6: up and down', () => {
      const list = some();
      for (const c of k.crews) list.forEach((pl, n) => {
        const lo = pl.flats.find((q) => pl.y - q.y > 1.05 && distXZ(q, pl) < 5) ?? pl.flats[0], far = distXZ(lo, pl);
        const flat = pl.flats.find((q) => Math.abs(q.y - lo.y) < 0.35 && Math.abs(distXZ(q, lo) - far) < 0.6);
        for (const [what, hi] of [['the bank', pl], ['the same run on the flat', flat]] as const) {
          if (!hi) { console.log(`PERCH 6 ${c.name} | place ${n + 1} | ${what}: no such ground`); continue; }
          const r = Array.from({ length: 4 }, (_, i) => updown(k, c.ids, hi, lo, 901 + i));
          const m = (f: (q: (typeof r)[number]) => number) => r.map((q) => Math.round(f(q))).join(' ');
          console.log(`PERCH 6 ${c.name} | place ${n + 1} | ${what}, ${(hi.y - lo.y).toFixed(1)} m up, ${far.toFixed(1)} m off | he fell in ${r.filter((q) => q.fell).length} of 4 | health lost ${m((q) => q.lost)}, from above ${m((q) => q.above)} | the player was hit ${m((q) => q.hurt)}, swings ${m((q) => q.swings)} | ups ${m((q) => q.ups)} | s ${m((q) => q.t)}`);
        }
      });
    }, T);

    it('4: can he stand there at all in play?', () => {
      some();
      const r = entersOf(k);
      r.forEach(({ pl, by, sheds }, n) => {
        const all = by.flatMap((b) => b.r);
        console.log(`PERCH 4 ${k.name} | place ${n + 1} ${pt(pl)} | ${all.length ? by.map((b) => `${b.gait}: got onto it ${b.r.filter((q) => q.on).length}/${b.r.length}, still there after ${ROW.enter.wait} s ${b.r.filter((q) => q.stays).length}`).join(' | ') : `no flat ground within ${ROW.flat.reach} m to start from`}${sheds ? ' | NO PERCH: he never stays' : all.length && !all.some((q) => q.on) ? ' | he never got onto it (row 3 asks it all the same)' : ''}`);
      });
      console.log(`PERCH 4 ${k.name} | all ${r.length}: he can stay on ${r.filter((e) => e.by.some((b) => b.r.some((q) => q.stays))).length}, never stays on ${r.filter((e) => e.sheds).length}`);
      expect(r.length).toBe(placesOf(k).list.length);
    }, T);
  });
});
