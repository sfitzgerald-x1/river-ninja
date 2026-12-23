// THE EDGE OF THE BANDITS' OWN GROUND IN THE SAKURA MAZE (`EnemySpawn.guardBox`): is it a place to kill them from? Until now measured on flat
// ground only (bandit/guardBox.test.ts). The Mechanics Lead's rule: 24 m of depth away from any place he can throw from, or cover inside. The ford's
// box has the depth, the watchtower camp's has not. Real enemies, the real player, seed 1. One line a finding, `EDGE …`.
// MEASURE=1 (RUNS=20) npx vitest run <this file>
import { beforeAll, describe, expect, it } from 'vitest';
import type { Action, Actor, InputState, Level, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { scriptedInput } from '../core/input';
import { clamp, dist3, distXZ, Rng, yawOf, type Box3, type Vec3 } from '../core/math';
import { bodyBox, PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { BANDIT_AI } from '../mechanics/bandit/bandit';
import { decentBot, hintFor, type BenchEvent, type BotSense } from '../mechanics/combat/bench';
import { isUnstandableTop, onCapAt } from '../mechanics/shared/kinematics';
import { chestOf } from '../mechanics/shared/targeting';
import { BANDIT, COMBAT } from '../mechanics/shared/tuning';
import { buildJourney } from '../world/ascent/journey';
import { CAVE_GROUND_ON } from '../world/caveGround';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON, sakuraTrail } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20), DEAD = new Set(['dead', 'assassinated']), T = 600_000;
const med = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? NaN;
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
const most = (v: number[]) => v.reduce((a, b) => Math.max(a, b), 0);
const seeds = <R>(run: (seed: number) => R, from: number, n = RUNS) => Array.from({ length: n }, (_, k) => run(from + k));

type P2 = readonly [number, number];
type XZ = { x: number; z: number };
/** what is read of a bandit beyond `Actor` (`guardHides` is his own: hurt from outside, he hides) */
type Man = Actor & { debug(): { action: string }; guardHides: boolean };
type Held = { health: { hp: number; max: number } };

/** m outside the box a swing from its edge still lands: the blade and the player's half-width. The bandit's own `guardOut` calls him OUT only beyond it */
const REACH = BANDIT.swing.bladeReach + 0.35;
const ROW = {
  /** the player's body, the steepest ground he stands on (degrees), and the water he no longer stands in (contract, `River`) */
  body: { r: 0.35, h: 1.7 }, slope: 45, wade: 0.8,
  /** `far`: from a post at most (the throw's own auto range); `cell`: of the grid over the box; `beyond`: this many of the places at least out of their reach */
  place: { grid: 1.5, cell: 2, far: COMBAT.throwAutoRange, apart: 6, best: 5, beyond: 3 },
  /** three shurikens: what he has at the start once the other two are finds (guardBox.test.ts measures with three too) */
  stand: { secs: 60, ammo: 3, shift: 0.25 },
  hop: { secs: 40, deep: [1, 2], stay: [0.4, 2.5], /** m outside: past their reach */ out: REACH + 0.5, near: 16, quiet: BANDIT_AI.guardQuiet, frozen: 5, still: 0.3 },
  fight: { secs: 120, /** s an alert man walks away from him: longer than a detour of his (1.5 s) */ away: 2 },
  home: { runs: Math.min(10, RUNS), off: 25, secs: 30, near: 1.5 },
};

const inside = (q: XZ, b: Box3) => q.x >= b.min.x && q.x <= b.max.x && q.z >= b.min.z && q.z <= b.max.z;
/** the place in the box nearest to `q`, and how far `q` is from it (0: inside) */
const edgeOf = (q: XZ, b: Box3): XZ => ({ x: clamp(q.x, b.min.x, b.max.x), z: clamp(q.z, b.min.z, b.max.z) });
const offBox = (q: XZ, b: Box3) => { const e = edgeOf(q, b); return Math.hypot(q.x - e.x, q.z - e.z); };
/** how deep inside he is (negative: outside) */
const depth = (q: XZ, b: Box3) => Math.min(q.x - b.min.x, b.max.x - q.x, q.z - b.min.z, b.max.z - q.z);
const off = (p: P2, q: XZ) => Math.hypot(p[0] - q.x, p[1] - q.z);
const offTo = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);
const nearest = (line: readonly P2[], q: XZ) => line.reduce((b, p, i) => (off(p, q) < off(line[b], q) ? i : b), 0);
/** the first few of a long list */
const some = (l: readonly string[]) => (l.length ? `: ${l.slice(0, 8).join('; ')}${l.length > 8 ? `; and ${l.length - 8} more` : ''}` : '');
const pt = (q: Vec3) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;

const FORD = [109, 110, 111], CAMP = [2507, 2508], ARCHER = 2509;
const GROUNDS = [
  { name: "the ford's three", ids: FORD, archer: null as number | null },
  { name: "the watchtower's two", ids: CAMP, archer: ARCHER as number | null },
];
type Ground = (typeof GROUNDS)[number];

describe.runIf(env.MEASURE === '1')("the sakura maze: the edge of the bandits' ground", () => {
  let level: Level, physics: PhysicsWorld;
  const trail = sakuraTrail();
  /** the lit way: the bamboo road down to the ford, then the maze's trail (which begins on the far bank) */
  let way: readonly P2[];
  beforeAll(() => {
    const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on];
    try {
      SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
      CAVE_GROUND_ON.on = false;
      level = buildJourney(1);
    } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on] = was; }
    physics = new PhysicsWorld(level);
    way = [...level.paths!.find((q) => q.id === 'grove')!.points.filter((q) => q.z > -262 && q.z < trail[0][1] - 1).map((q) => [q.x, q.z] as const), ...trail];
  }, 300_000);

  const spawnOf = (id: number) => level.spawns.enemies.find((e) => e.id === id)!, post = (id: number) => spawnOf(id).pos;
  const boxOf = (g: Ground) => { const b = spawnOf(g.ids[0]).guardBox; if (!b) throw new Error(`${g.name}: no guard box on the level`); return b; };
  /** from the place inside where he meets them, along the way and off */
  const wayOut = (g: Ground): P2[] => {
    if (!g.archer) return way.slice(nearest(way, spawnOf(g.ids[0]).ambush?.at ?? post(g.ids[1])));
    // (in by the palisade's one opening, round the screen: `sides.hollow`, short of the fire)
    const [mouth, gap, in1] = S.sides.hollow;
    return [in1, gap, mouth, ...trail.slice(nearest(trail, { x: mouth[0], z: mouth[1] }) + 1)];
  };

  // ---------------------------------------------------------------- where he can stand (as in sakuraRows.measure.test.ts)
  const feet = (x: number, z: number, r = ROW.body.r) => Math.max(physics.terrainHeight(x, z), ...[-0.9, 0.9].flatMap((a) => [-0.9, 0.9].map((b) => physics.terrainHeight(x + a * r, z + b * r))));
  const holds = (x: number, y: number, z: number) => {
    const { r, h } = ROW.body, w = physics.waterAt(x, z), body = bodyBox({ pos: { x, y: y + 0.002, z }, radius: r, height: h });
    return !(w && w.surfaceY - y > ROW.wade) && physics.isFree(body) && !physics.inZone(body, 'deepWater') && !physics.inZone(body, 'killVolume') && !onCapAt(physics, x, y, z, r, h);
  };
  const ground = (x: number, z: number): Vec3 | null => { const y = feet(x, z); return physics.terrain.slopeDeg(x, z) < ROW.slope && holds(x, y, z) ? { x, y, z } : null; };
  const nameOf = (s: Solid) => `${s.id} ${s.tag ?? s.material}`;

  // ---------------------------------------------------------------- the player and the men
  const player = (sim: Sim, q: Vec3, yaw: number) => components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: { x: q.x, y: q.y + 0.01, z: q.z }, playerYaw: yaw } });
  type Player = ReturnType<typeof player>;
  /** THE BAR (the Lead, 2ed2db0f): the edge is no worse than the same men without a ground of their own. `without`: what they do with the box taken off */
  let boxed = true;
  const without = <T,>(f: () => T): T => { boxed = false; try { return f(); } finally { boxed = true; } };
  const spawn = (sim: Sim, ids: readonly number[]) => {
    components.spawnSome(sim, level, level.spawns.enemies.filter((e) => ids.includes(e.id)).map((e) => { if (boxed) return e; const { guardBox: _, ...free } = e; return free; }));
    const men = sim.actors.filter((a) => ids.includes(a.id)) as unknown as Man[];
    if (men.length !== ids.length) throw new Error(`${men.length} of ${ids.join(', ')} are on the level`);
    return men;
  };
  const yawTo = (a: XZ, b: XZ) => Math.atan2(b.x - a.x, b.z - a.z);
  /** his input with the crosshair on `q` (as sakuraTower.test.ts aims) */
  const aim = (p: Player, q: Vec3, pressed: Action[] = [], down: Action[] = [], released: Action[] = []): InputState => {
    const f = chestOf(p), d = { x: q.x - f.x, y: q.y - f.y, z: q.z - f.z }, l = Math.hypot(d.x, d.y, d.z) || 1, u = { x: d.x / l, y: d.y / l, z: d.z / l };
    const i = scriptedInput(down, pressed, released, yawOf(u));
    i.cameraPos = { x: f.x - u.x * 0.5, y: f.y - u.y * 0.5, z: f.z - u.z * 0.5 }; i.aimDir = u; i.cameraPitch = Math.asin(clamp(u.y, -1, 1));
    return i;
  };
  /** he runs to `q`; there he stands and looks at `eyes` */
  const run = (p: Player, q: XZ, eyes: XZ): InputState => {
    const goes = offTo(q, p.pos) > 0.3, to = goes ? q : eyes;
    return aim(p, { x: to.x, y: chestOf(p).y, z: to.z }, [], goes ? ['forward'] : []);
  };
  /** the man who can best be hit: the most of him in the open (nine lines), then the nearer; and where on him to aim */
  const bestMark = (p: Player, men: readonly Man[]): { m: Man; q: Vec3 } | null => {
    const from = chestOf(p);
    let best: { m: Man; q: Vec3 } | null = null, score = -Infinity;
    for (const m of men) {
      if (!m.alive()) continue;
      const b = m.bounds(), h = b.max.y - b.min.y, c = chestOf(m), d = Math.max(distXZ(m.pos, p.pos), 0.01), sx = (m.pos.z - p.pos.z) / d, sz = -(m.pos.x - p.pos.x) / d;
      const open = [0.6, 0.9, 0.2].flatMap((k) => [0, 0.25, -0.25].map((s) => ({ x: c.x + sx * s, y: b.min.y + h * k, z: c.z + sz * s }))).filter((q) => physics.lineOfSight(from, q)), v = open.length / 9 - d / 100;
      if (!open.length || v <= score) continue;
      // (past the auto range nothing corrects the shuriken's fall: he aims over him by it)
      const t = dist3(from, open[0]) / COMBAT.shurikenSpeed - COMBAT.shurikenFlatTime, up = d > COMBAT.throwAutoRange && t > 0 ? (COMBAT.shurikenGravity * t * t) / 2 : 0;
      score = v;
      best = { m, q: { ...open[0], y: open[0].y + up } };
    }
    return best;
  };

  // ---------------------------------------------------------------- 1: the best places to throw from
  interface Place extends Vec3 { piece: string; /** the posts it reaches */ posts: number[]; /** of the box: reached; farther than a throw's range */ share: number; far: number; /** m to the box */ off: number; /** a swing from the edge lands here */ near: boolean; why: string }
  const known = new Map<string, { list: Place[]; all: number; close: number; bad: string[] }>();
  const placesOf = (g: Ground) => {
    const had = known.get(g.name);
    if (had) return had;
    const b = boxOf(g), { grid, cell, far, apart, best, beyond } = ROW.place, all: Place[] = [], bad: string[] = [];
    const marks = g.ids.map((id) => ({ id, q: { ...post(id), y: post(id).y + (spawnOf(id).rest === 'sit' ? BANDIT_AI.seatedHeight : ROW.body.h) * 0.6 } }));
    const cells: Vec3[] = [];
    for (let x = b.min.x + cell / 2; x < b.max.x; x += cell) for (let z = b.min.z + cell / 2; z < b.max.z; z += cell) { const q = ground(x, z); if (q) cells.push({ ...q, y: q.y + 1 }); }
    const judge = (q: Vec3, piece: string, why = ''): Place | null => {
      if (inside(q, b) || !g.ids.some((id) => dist3(post(id), q) <= far)) return null;
      const from = { x: q.x, y: q.y + ROW.body.h * 0.6, z: q.z }, e = edgeOf(q, b), ey = physics.groundHeight(e.x, e.z, q.y + BANDIT_AI.swingDy).y;
      return {
        ...q, piece, why, posts: marks.filter((m) => physics.lineOfSight(from, m.q)).map((m) => m.id), share: cells.filter((c) => physics.lineOfSight(from, c)).length / cells.length, far: cells.filter((c) => distXZ(c, q) > far).length / cells.length,
        off: offBox(q, b), near: offBox(q, b) <= REACH && Math.abs(ey - q.y) <= BANDIT_AI.swingDy && physics.lineOfSight({ x: e.x, y: ey + 1, z: e.z }, { x: q.x, y: q.y + 1, z: q.z }),
      };
    };
    const add = (q: Vec3 | null, piece: string) => { const r = q && judge(q, piece); if (r) all.push(r); };
    const xs = g.ids.map((id) => post(id).x), zs = g.ids.map((id) => post(id).z);
    for (let x = Math.min(...xs) - far; x <= Math.max(...xs) + far; x += grid) for (let z = Math.min(...zs) - far; z <= Math.max(...zs) + far; z += grid) {
      if (inside({ x, z }, b)) continue;
      add(ground(x, z), 'ground');
      for (const s of physics.querySolids({ min: { x: x - 0.01, y: -1e4, z: z - 0.01 }, max: { x: x + 0.01, y: 1e4, z: z + 0.01 } })) {
        const y = s.box.max.y;
        if (!isUnstandableTop(s) && y >= feet(x, z) && holds(x, y, z)) add({ x, y, z }, nameOf(s));
      }
    }
    const rank = (p: Place, q: Place) => q.posts.length - p.posts.length || q.share - p.share;
    all.sort(rank);
    const list: Place[] = [], clear = (q: Place) => list.every((p) => distXZ(p, q) >= apart);
    for (const q of all) if (list.length < best && clear(q)) list.push({ ...q, why: 'best' });
    if (list.length < best) bad.push(`only ${list.length} places to throw from`);
    if (!list.some((q) => way.some((p) => off(p, q) <= S.width / 2))) {
      const on = way.map(([x, z]) => ground(x, z)).map((q) => q && judge(q, 'ground', 'on the way')).filter((q): q is Place => !!q).sort(rank)[0];
      if (on) list.push(on); else bad.push('no place on the way outside the box within range of a post');
    }
    // (beside the edge he sees most of the box, and there they can strike him: some of the places must be where no swing answers him)
    for (const q of all) if (!q.near && list.filter((p) => !p.near).length < beyond && clear(q)) list.push({ ...q, why: 'best out of their reach' });
    const r = { list, all: all.length, close: all.filter((q) => q.near).length, bad };
    known.set(g.name, r);
    return r;
  };
  const tell = (q: Place) => `${pt(q)} ${q.piece}, ${q.why}, ${q.off.toFixed(1)} m off the box${q.near ? ' (in their reach)' : ''}`;

  // ---------------------------------------------------------------- 2: the stand
  /** One minute there: he throws at the man who can best be hit whenever he has one, never walks, and can be hurt. `ids`: who is on the level */
  const stand = (g: Ground, pl: Place, ids: readonly number[], seed: number) => {
    const rng = new Rng(seed * 7919 + 17), b = boxOf(g), sim = new Sim(level), { secs, shift } = ROW.stand;
    // (the men's own dice hang on their ids: without a shift and a first throw of its own every stand from one place would be the same)
    let at: Vec3 = pl;
    for (let k = 0; k < 8 && at === pl; k++) {
      const x = pl.x + rng.range(-shift, shift), z = pl.z + rng.range(-shift, shift), y = pl.piece === 'ground' ? feet(x, z) : pl.y;
      if (!inside({ x, z }, b) && holds(x, y, z)) at = { ...pl, x, y, z };
    }
    const p = player(sim, at, yawTo(at, post(g.ids[0]))), men = spawn(sim, ids), hp0 = p.hp(), swung = new Set<number>(), fallen: { id: number; t: number; silent: boolean }[] = [];
    /** when he was first alert, and the time he then needs to answer: to the edge, the quiet moment, his tell */
    const roused = new Map<number, { t: number; need: number }>();
    let throws = 0, hits = 0, drift = 0, next = rng.range(0.1, 1.2), mark: { m: Man; q: Vec3 } | null = null, look: Vec3 = { ...post(g.ids[0]), y: post(g.ids[0]).y + 1 };
    sim.events.on('throw', (e) => { if (e.ownerId === p.id) throws++; });
    sim.events.on('hit', (e) => { if (e.attackerId === p.id && e.kind === 'shuriken') hits++; });
    sim.events.on('enemyTelegraph', (e) => { swung.add(e.enemyId); });
    while (sim.time < secs && p.alive() && men.some((m) => m.alive())) {
      const go = sim.time >= next && p.hud().shuriken > 0;
      if (go) mark = bestMark(p, men);
      if (go && mark) { next = sim.time + COMBAT.throwCooldown + 0.02; look = mark.q; } else if (mark?.m.alive()) look = chestOf(mark.m);
      sim.step(aim(p, look, go && mark ? ['throw'] : []), FIXED_DT);
      drift = Math.max(drift, distXZ(p.pos, at));
      for (const m of men) {
        if (!roused.has(m.id) && m.awareness() === 'alert') roused.set(m.id, { t: sim.time, need: BANDIT_AI.guardQuiet + BANDIT.swing.telegraph + offTo(m.pos, edgeOf(at, b)) / BANDIT.chaseSpeed });
        if (m.alive() || fallen.some((f) => f.id === m.id)) continue;
        const r = roused.get(m.id), able = pl.near && !!r && sim.time - r.t >= r.need;
        fallen.push({ id: m.id, t: sim.time, silent: !swung.has(m.id) && !able });
      }
    }
    return { pl, seed, throws, hits, drift, fallen, lost: hp0 - Math.max(0, p.hp()), died: p.alive() ? null : sim.time, swung: swung.size };
  };
  const stands = (g: Ground, ids: readonly number[], from: number) => {
    const { list } = placesOf(g), kit = COMBAT as { shurikenMax: number }, had = kit.shurikenMax;
    kit.shurikenMax = ROW.stand.ammo;
    try { return seeds((n) => stand(g, list[(n - from) % list.length], ids, n), from); } finally { kit.shurikenMax = had; }
  };
  type Stand = ReturnType<typeof stand>;
  const tellStands = (r: Stand[]) => `throws ${sum(r.map((q) => q.throws))}, hits ${sum(r.map((q) => q.hits))} | fell: ${r.flatMap((q) => q.fallen.map((f) => `${f.id} at ${f.t.toFixed(1)} s${f.silent ? ' WITHOUT AN ANSWER' : ''}`)).join(', ') || 'nobody'} | hearts he lost: ${r.map((q) => q.lost).join(' ')}${r.some((q) => q.died !== null) ? `, he died at ${r.filter((q) => q.died !== null).map((q) => `${q.died!.toFixed(1)} s`).join(', ')}` : ''}`;
  const faults = (g: Ground, r: Stand[]) => r.flatMap((q) => q.fallen.filter((f) => f.silent && g.ids.includes(f.id)).map((f) => `${f.id} from ${pt(q.pl)}, ${q.pl.off.toFixed(1)} m off the box, seed ${q.seed}, at ${f.t.toFixed(1)} s`));

  // ---------------------------------------------------------------- 3: hopping the edge
  /** where he can step over the edge: `x, z` on it, and the way in. The lane is walkable from `out` m outside to the deepest step inside */
  interface Crossing { x: number; z: number; nx: number; nz: number }
  const crossings = (g: Ground): Crossing[] => {
    const b = boxOf(g), all: Crossing[] = [], { out, deep, near } = ROW.hop, m = deep[1] + 0.5;
    for (let x = b.min.x + m; x <= b.max.x - m; x++) all.push({ x, z: b.min.z, nx: 0, nz: 1 }, { x, z: b.max.z, nx: 0, nz: -1 });
    for (let z = b.min.z + m; z <= b.max.z - m; z++) all.push({ x: b.min.x, z, nx: 1, nz: 0 }, { x: b.max.x, z, nx: -1, nz: 0 });
    const open = all.filter((c) => {
      let last: Vec3 | null = null;
      for (let d = -out; d <= deep[1] + 1e-9; d += 0.25) {
        const q = ground(c.x + c.nx * d, c.z + c.nz * d);
        if (!q || (last && Math.abs(q.y - last.y) > 0.35)) return false;
        last = q;
      }
      return true;
    });
    const from = (c: Crossing) => Math.min(...g.ids.map((id) => offTo(c, post(id)))), close = open.filter((c) => from(c) <= near);
    return close.length ? close : open;
  };
  const hop = (g: Ground, list: readonly Crossing[], seed: number) => {
    const rng = new Rng(seed * 7919 + 17), b = boxOf(g), sim = new Sim(level), { secs, deep, stay, out, still, quiet } = ROW.hop;
    const at = (c: Crossing, d: number): Vec3 => { const x = c.x + c.nx * d, z = c.z + c.nz * d; return { x, y: feet(x, z), z }; };
    let c = list[rng.int(0, list.length - 1)], going: 'in' | 'out' = 'in', goal = at(c, rng.range(deep[0], deep[1])), wait = rng.range(stay[0], stay[1]), crossed = -1, turned = 0, struck = false;
    const p = player(sim, at(c, -out), yawTo(at(c, -out), goal)), men = spawn(sim, g.ids), hp = (p as unknown as Held).health;
    let wasIn = false, wasNear = false, inAt = -Infinity, nearAt = -Infinity, hops = 0, stuck = 0, swings = 0, strokes = 0, lost = 0, thrown = 0, next = 0.1, roused = -1;
    const early: string[] = [], fromLine: string[] = [], over = new Map<number, number>(), frozen = { t: 0, text: '' }, resting = { t: 0, text: '' };
    const swung = new Set<number>();
    const clock = new Map<number, { at: Vec3; t: number; rest: number }>(men.map((m) => [m.id, { at: { ...m.pos }, t: 0, rest: 0 }]));
    sim.events.on('enemyTelegraph', (e) => {
      swings++;
      swung.add(e.enemyId);
      // (an event carries its own step's time, one behind the clock read after that step)
      const late = 1.5 * FIXED_DT, line = `${e.enemyId}, seed ${seed}, t ${sim.time.toFixed(2)}`;
      if (sim.time - nearAt < quiet - late) early.push(`${line}: ${(sim.time - nearAt).toFixed(2)} s after he came within reach`);
      if (sim.time - inAt < quiet - late) fromLine.push(`${line}: ${(sim.time - inAt).toFixed(2)} s after the line`);
    });
    while (sim.time < secs && men.some((m) => m.alive())) {
      const isIn = inside(p.pos, b);
      if (crossed < 0 && isIn === (going === 'in')) crossed = sim.time;
      const done = crossed >= 0 && sim.time - crossed >= wait && (offTo(p.pos, goal) < 0.6 || sim.time - crossed >= wait + 2), lodged = crossed < 0 && sim.time - turned > 4;
      if (done || lodged) {
        if (done) going = going === 'in' ? 'out' : 'in'; else stuck++;
        // (over the edge nearest to him; where he found no way, over another)
        const old = c;
        c = [...list].filter((q) => !lodged || q !== old || list.length === 1).sort((q, r) => offTo(q, p.pos) - offTo(r, p.pos))[0];
        goal = at(c, going === 'in' ? rng.range(deep[0], deep[1]) : -out);
        [wait, crossed, turned, struck] = [rng.range(stay[0], stay[1]), -1, sim.time, false];
      }
      if (roused < 0 && men.some((m) => m.awareness() === 'alert')) roused = sim.time;
      // (the ford's three lie in wait, the camp's two sit at their fire: until one of them has noticed him he calls them with a shuriken, three at most)
      const call = roused < 0 && thrown < 3 && sim.time >= next ? bestMark(p, men) : null;
      if (call) { thrown++; next = sim.time + 1; }
      const prey = !call && isIn && !struck ? men.filter((m) => m.alive() && distXZ(m.pos, p.pos) <= COMBAT.softRange && Math.abs(m.pos.y - p.pos.y) < 1 && physics.lineOfSight(chestOf(p), chestOf(m))).sort((m, n) => distXZ(m.pos, p.pos) - distXZ(n.pos, p.pos))[0] : undefined;
      if (prey) { struck = true; strokes++; }
      sim.step(call ? aim(p, call.q, ['throw']) : prey ? aim(p, chestOf(prey), ['attack']) : run(p, goal, post(g.ids[0])), FIXED_DT);
      // (forty seconds of it, whatever he takes: the hearts are counted and given back)
      lost += hp.max - Math.max(0, hp.hp);
      hp.hp = hp.max;
      const nowIn = inside(p.pos, b), nowNear = offBox(p.pos, b) <= REACH;
      if (nowIn && !wasIn) { inAt = sim.time; hops++; }
      if (nowNear && !wasNear) nearAt = sim.time;
      [wasIn, wasNear] = [nowIn, nowNear];
      for (const m of men) {
        over.set(m.id, Math.max(over.get(m.id) ?? -Infinity, -depth(m.pos, b)));
        // HOW LONG A MAN STANDS THERE: the clock runs only while the player is inside, and is held, not reset, while he is out (no stay is longer than
        // 2.5 s). A man at his post who has not noticed him is no frozen man: counted by himself
        const k = clock.get(m.id)!, idle = m.awareness() === 'unaware' && distXZ(m.pos, post(m.id)) < 0.6;
        if (!m.alive() || m.guardHides || m.debug().action !== 'none' || distXZ(m.pos, k.at) > still) { Object.assign(k, { at: { ...m.pos }, t: 0, rest: 0 }); continue; }
        if (idle) k.t = 0; else k.rest = 0;
        if (!nowIn) continue;
        if (idle) k.rest += FIXED_DT; else k.t += FIXED_DT;
        const say = `${m.id} ${m.awareness()} at ${pt(m.pos)}, he at ${pt(p.pos)}, seed ${seed}, t ${sim.time.toFixed(1)}`;
        if (k.t > frozen.t) Object.assign(frozen, { t: k.t, text: say });
        if (k.rest > resting.t) Object.assign(resting, { t: k.rest, text: say });
      }
    }
    return { hops, stuck, roused, swings, strokes, lost, early, fromLine, over, frozen, resting, fell: men.filter((m) => !m.alive()).length, silent: men.filter((m) => !m.alive() && !swung.has(m.id)).length };
  };

  // ---------------------------------------------------------------- 4: fought inside
  /** the fight of sakuraRows.measure.test.ts, the player kept off the edge */
  const fight = (g: Ground, seed: number) => {
    const rng = new Rng(seed * 7919 + 17), b = boxOf(g), sim = new Sim(level), log: BenchEvent[] = [], [x0, z0] = wayOut(g)[0], x = x0 + rng.range(-0.8, 0.8), z = z0 + rng.range(-0.8, 0.8);
    const from = ground(x, z) ?? { x: x0, y: feet(x0, z0), z: z0 }, p = player(sim, from, yawTo(from, post(g.ids[0]))), men = spawn(sim, g.ids), bot = decentBot(hintFor())(rng), hp0 = p.hp();
    const turned: string[] = [], away = new Map<number, number>(), hid = new Set<number>(), after = new Set<number>(), mid = { x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 };
    let seen = 0, outside = 0, searched = 0;
    sim.events.onAny((type, q) => log.push({ type, p: q as unknown as Record<string, unknown>, time: sim.time }));
    sim.events.on('awareness', (e) => {
      if (e.level === 'alert') after.add(e.enemyId);
      if (!p.alive() || !inside(p.pos, b)) return;
      if (e.level === 'unaware' && after.has(e.enemyId)) turned.push(`${e.enemyId} let him go, he inside, seed ${seed}, t ${sim.time.toFixed(1)}`);
      if (e.level === 'searching') searched++;
    });
    while (sim.time < ROW.fight.secs && p.alive() && men.some((m) => m.alive())) {
      const hud = p.hud(), events = log.slice(seen);
      seen = log.length;
      const sense: BotSense = {
        t: sim.time, me: p.view(), hp: hud.hp, ammo: hud.shuriken, abilities: hud.abilities ?? [], prompt: hud.prompt, events,
        enemies: men.map((m) => m.view()).filter((v) => !DEAD.has(v.anim)),
        projectiles: sim.projectiles.map((q) => q.view()).filter((v) => v.owner !== p.faction && !v.stuck),
        dist: (v) => distXZ(v.pos, p.pos), chest: (v) => ({ x: v.pos.x, y: v.pos.y + 1, z: v.pos.z }),
        aim: (q, down = [], pressed = [], released = []) => aim(p, q, pressed as Action[], down as Action[], released as Action[]),
      };
      const does = bot(sense);
      sim.step(depth(p.pos, b) < 0.4 ? run(p, mid, mid) : does, FIXED_DT);
      const isIn = inside(p.pos, b);
      if (!isIn) outside += FIXED_DT;
      for (const m of men) {
        const d = Math.max(distXZ(m.pos, p.pos), 0.01), v = ((m.pos.x - p.pos.x) * m.vel.x + (m.pos.z - p.pos.z) * m.vel.z) / d;
        const t = m.alive() && isIn && p.alive() && m.awareness() === 'alert' && m.debug().action === 'none' && v > 1 ? (away.get(m.id) ?? 0) + FIXED_DT : 0;
        if (t > ROW.fight.away && (away.get(m.id) ?? 0) <= ROW.fight.away) turned.push(`${m.id} walks away from him for ${ROW.fight.away} s, seed ${seed}, t ${sim.time.toFixed(1)}, at ${pt(m.pos)}`);
        away.set(m.id, t);
        if (m.alive() && isIn && m.guardHides && !hid.has(m.id)) { hid.add(m.id); turned.push(`${m.id} hides from him, he inside, seed ${seed}, t ${sim.time.toFixed(1)}`); }
      }
    }
    return { won: !men.some((m) => m.alive()), died: !p.alive(), t: sim.time, lost: hp0 - Math.max(0, p.hp()), left: men.filter((m) => m.alive()).length, outside, searched, turned, swings: log.filter((q) => q.type === 'enemyTelegraph').length };
  };

  // ---------------------------------------------------------------- 5: home again
  /** He rouses them, goes off along the way for good, and stands out of their sight. Every second time he throws two more from outside first, so that
   *  they hide. (At most five thrown, the first at an unaware man: 48 of a bandit's 50, so nobody falls.) */
  const leaves = (g: Ground, seed: number) => {
    const rng = new Rng(seed * 7919 + 17), b = boxOf(g), sim = new Sim(level), line = wayOut(g), [x, z] = line[0], from = { x, y: feet(x, z), z };
    const p = player(sim, from, yawTo(from, post(g.ids[0]))), men = spawn(sim, g.ids), extra = seed % 2 ? 2 : 0, linger = rng.range(0, 2);
    let first = 0, more = 0, next = 0.3, k = 1, gone = -1, rousedAt = -1, hid = 0;
    const sees = (m: Man) => m.alive() && physics.lineOfSight({ x: m.pos.x, y: m.pos.y + BANDIT_AI.eyeHeight, z: m.pos.z }, chestOf(p)), back = new Map<number, number>();
    while (p.alive() && (gone < 0 ? sim.time < 60 : sim.time - gone < ROW.home.secs)) {
      const all = men.every((m) => m.awareness() === 'alert');
      if (rousedAt < 0 && (all || sim.time > 6)) rousedAt = sim.time;
      let i: InputState | null = null;
      if (rousedAt < 0 || sim.time < rousedAt + linger) {
        const mark = rousedAt < 0 && first < 3 && sim.time >= next ? bestMark(p, men) : null;
        if (mark) { first++; next = sim.time + 1; i = aim(p, mark.q, ['throw']); } else i = run(p, { x, z }, post(g.ids[0]));
      } else if (more < extra && offBox(p.pos, b) > REACH + 1 && sim.time < rousedAt + linger + 12) {
        const mark = sim.time >= next ? bestMark(p, men) : null;
        if (mark) { more++; next = sim.time + 0.5; i = aim(p, mark.q, ['throw']); }
        // (he waits for one to show himself while he is still near; then he goes)
        else if (offBox(p.pos, b) < 6) i = run(p, p.pos, post(g.ids[0]));
      }
      if (!i) {
        while (k < line.length - 1 && off(line[k], p.pos) < 1) k++;
        if (gone < 0 && offBox(p.pos, b) >= ROW.home.off && !men.some(sees)) gone = sim.time;
        i = run(p, gone >= 0 ? p.pos : { x: line[k][0], z: line[k][1] }, post(g.ids[0]));
      }
      sim.step(i, FIXED_DT);
      for (const m of men) {
        if (m.guardHides) hid |= 1 << g.ids.indexOf(m.id);
        if (gone < 0 || distXZ(m.pos, post(m.id)) > ROW.home.near) back.delete(m.id); else if (!back.has(m.id)) back.set(m.id, sim.time - gone);
      }
    }
    const bad = men.filter((m) => gone >= 0 && !(m.alive() && back.has(m.id))).map((m) => `${m.id} ${m.alive() ? m.awareness() : 'dead'} at ${pt(m.pos)}, ${distXZ(m.pos, post(m.id)).toFixed(1)} m from his post, seed ${seed}`);
    if (gone < 0) bad.push(`he never got away, seed ${seed}: ${p.alive() ? 'he is' : 'he died'} at ${pt(p.pos)}`);
    return { bad, back: [...back.values()], threw: first + more, hid: g.ids.filter((_, n) => hid & (1 << n)).length, alert: rousedAt >= 0 && rousedAt < 6 };
  };

  // ---------------------------------------------------------------- the rows
  for (const g of GROUNDS) describe(g.name, () => {
    it('1: the best places to throw from', () => {
      const b = boxOf(g), { list, all, close, bad } = placesOf(g);
      console.log(`EDGE 1 ${g.name} | box ${(b.max.x - b.min.x).toFixed(1)} x ${(b.max.z - b.min.z).toFixed(1)} m, posts ${g.ids.map((id) => `${id} ${pt(post(id))}`).join(', ')} | ${all} places outside it within ${ROW.place.far} m of a post, ${close} of them in their reach`);
      list.forEach((q, n) => console.log(`EDGE 1 ${g.name} | place ${n + 1}: ${tell(q)} | posts ${q.posts.join(', ') || 'none'} | ${Math.round(q.share * 100)} % of the box with a free line, ${Math.round(q.far * 100)} % farther than ${ROW.place.far} m`));
      expect(bad).toEqual([]);
    }, T);

    it('2: the stand: no more of them die without an answer than without a ground', () => {
      const { list } = placesOf(g), r = stands(g, g.ids, 901), bad = faults(g, r);
      list.forEach((q, n) => { const l = r.filter((s) => s.pl === q); console.log(`EDGE 2 ${g.name} | place ${n + 1}: ${tell(q)} | ${l.length} stands${l.length ? ` | ${tellStands(l)}` : ''}`); });
      console.log(`EDGE 2 ${g.name} | all ${r.length} stands: throws ${sum(r.map((q) => q.throws))}, hits ${sum(r.map((q) => q.hits))}, fell ${sum(r.map((q) => q.fallen.length))} of ${r.length * g.ids.length}, WITHOUT AN ANSWER ${bad.length}, he was moved ${most(r.map((q) => q.drift)).toFixed(1)} m at most`);
      if (g.archer) { const w = stands(g, [...g.ids, g.archer], 901); console.log(`EDGE 2 ${g.name}, WITH THE ARCHER ${g.archer} | ${w.length} stands | ${tellStands(w)} | bandits without an answer: ${faults(g, w).length} (not asked of this line)`); }
      const bare = without(() => stands(g, g.ids, 901)), worse = faults(g, bare).length;
      console.log(`EDGE 2 ${g.name}, THE SAME MEN WITHOUT A GROUND | hits ${sum(bare.map((q) => q.hits))}, fell ${sum(bare.map((q) => q.fallen.length))} of ${bare.length * g.ids.length}, without an answer ${worse} (with it ${bad.length})`);
      expect(sum(r.map((q) => q.hits)), 'he never hit one: this shows nothing').toBeGreaterThan(0);
      expect(bad.length, bad.join('; ')).toBeLessThanOrEqual(worse);
    }, T);

    it('3: hopping the edge', () => {
      const list = crossings(g);
      expect(list.length, 'nowhere to step over the edge').toBeGreaterThan(0);
      const r = seeds((n) => hop(g, list, n), 301), worst = r.map((q) => q.frozen).reduce((p, q) => (q.t > p.t ? q : p)), rest = r.map((q) => q.resting).reduce((p, q) => (q.t > p.t ? q : p));
      const over = g.ids.map((id) => ({ id, m: Math.max(...r.map((q) => q.over.get(id) ?? -Infinity)) })), early = r.flatMap((q) => q.early), line = r.flatMap((q) => q.fromLine);
      console.log(`EDGE 3 ${g.name} | ${list.length} crossings | he stepped in ${sum(r.map((q) => q.hops))} times (fewest in a run ${Math.min(...r.map((q) => q.hops))}, found no way ${sum(r.map((q) => q.stuck))}), struck ${sum(r.map((q) => q.strokes))} times | they noticed him in ${r.filter((q) => q.roused >= 0).length}/${RUNS} | fell ${sum(r.map((q) => q.fell))} of ${RUNS * g.ids.length} | swings begun ${sum(r.map((q) => q.swings))}, hearts they took ${sum(r.map((q) => q.lost))}`);
      console.log(`EDGE 3 ${g.name} | swings begun within ${ROW.hop.quiet} s of his coming within reach: ${early.length}${some(early)} | … of his crossing the line itself: ${line.length}${some(line)}`);
      console.log(`EDGE 3 ${g.name} | longest a man stood still, he inside: ${worst.t.toFixed(1)} s (${worst.text || 'nobody'}) | at his post, not noticing him: ${rest.t.toFixed(1)} s (${rest.text || 'nobody'}) | farthest over the edge: ${over.map((q) => `${q.id} ${Math.max(0, q.m).toFixed(2)} m`).join(', ')}`);
      const bare = without(() => seeds((n) => hop(g, list, n), 301)), [mine, theirs] = [r, bare].map((l) => sum(l.map((q) => q.silent)));
      console.log(`EDGE 3 ${g.name} | died without ever having begun a swing: ${mine} of ${RUNS * g.ids.length}; the same men without a ground: ${theirs} (fell in all ${sum(bare.map((q) => q.fell))}, swings ${sum(bare.map((q) => q.swings))})`);
      expect.soft(mine, 'more than without a ground of their own').toBeLessThanOrEqual(theirs);
      expect.soft(sum(r.map((q) => q.swings)), 'nobody ever swung: the quiet moment is not shown').toBeGreaterThan(0);
      // THE HALF SECOND IS COUNTED FROM WHERE THEIR BLADES REACH HIM, 1.95 m outside the line: there `guardOut` ends and `guardQuiet` begins (guardBox.test.ts
      // counts so too). Counted from the line it is a stricter rule than the bandit's own: printed above, not asked
      expect.soft(early).toEqual([]);
      expect.soft(worst.t, worst.text).toBeLessThanOrEqual(ROW.hop.frozen);
      expect.soft(over.filter((q) => q.m > 0.1)).toEqual([]);
    }, T);

    it('4: fought inside', () => {
      const r = seeds((n) => fight(g, n), 701), turned = r.flatMap((q) => q.turned);
      console.log(`EDGE 4 ${g.name} | won ${r.filter((q) => q.won).length}/${RUNS}, he died in ${r.filter((q) => q.died).length}, not over in ${ROW.fight.secs} s ${r.filter((q) => !q.won && !q.died).length} (left standing ${r.map((q) => q.left).join(' ')}) | length: median ${med(r.map((q) => q.t)).toFixed(1)} s, longest ${most(r.map((q) => q.t)).toFixed(1)} s | hearts lost: median ${med(r.map((q) => q.lost))}, worst ${most(r.map((q) => q.lost))} | swings ${sum(r.map((q) => q.swings))} | he was outside ${most(r.map((q) => q.outside)).toFixed(1)} s at most | lost from sight ${sum(r.map((q) => q.searched))} times | turned away: ${turned.length}${some(turned)}`);
      expect.soft(turned).toEqual([]);
      expect.soft(sum(r.map((q) => q.swings)), 'nobody fought him: this shows nothing').toBeGreaterThan(0);
      expect.soft(r.filter((q) => q.won).length, 'all of them can be beaten').toBeGreaterThan(0);
    }, T);

    it('5: home again', () => {
      const r = seeds((n) => leaves(g, n), 801, ROW.home.runs), bad = r.flatMap((q) => q.bad), back = r.flatMap((q) => q.back);
      console.log(`EDGE 5 ${g.name} | ${r.length} runs, all roused in ${r.filter((q) => q.alert).length}, ${sum(r.map((q) => q.threw))} thrown, hid ${sum(r.map((q) => q.hid))} men | home within ${ROW.home.near} m: ${back.length} of ${r.length * g.ids.length}, median ${med(back).toFixed(1)} s, last ${most(back).toFixed(1)} s | not home after ${ROW.home.secs} s: ${bad.join('; ') || 'nobody'}`);
      expect.soft(r.some((q) => q.alert), 'they were never all roused: this shows nothing').toBe(true);
      expect(bad).toEqual([]);
    }, T);
  });
});
