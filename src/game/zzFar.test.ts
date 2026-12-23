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
import { canSee } from '../mechanics/shared/perception';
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
/** PROOF ONLY: which bandits this commit holds (GitHub sets no switches) */
const OLD: boolean = false;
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

describe("the sakura maze: the edge of the bandits' ground", () => {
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

  // THE FAR THROWER: one minute, three shurikens as fast as they refill, from where no bandit can see him
  const AI = BANDIT_AI as any, KIT = COMBAT as { shurikenMax: number };
  const MODES: [string, boolean, boolean][] = OLD ? [['main', false, false]] : [['place only', true, false], ['cap only', false, true], ['both', true, true]];
  const middle = (g: Ground) => ({ x: sum(g.ids.map((id) => post(id).x)) / g.ids.length, z: sum(g.ids.map((id) => post(id).z)) / g.ids.length });
  const mark = (id: number) => ({ ...post(id), y: post(id).y + (spawnOf(id).rest === 'sit' ? BANDIT_AI.seatedHeight : ROW.body.h) * 0.6 });
  /** places with a line to a post, `a` to `b` m from EVERY post, the most posts first, 6 m apart */
  const farPlaces = (g: Ground, a: number, b: number, n: number) => {
    const c = middle(g), all: { q: Vec3; posts: number }[] = [];
    for (let x = c.x - b - 5; x <= c.x + b + 5; x += 1.5) for (let z = c.z - b - 5; z <= c.z + b + 5; z += 1.5) {
      const ds = g.ids.map((id) => offTo({ x, z }, post(id)));
      if (Math.min(...ds) < a || Math.max(...ds) > b) continue;
      const q = ground(x, z); if (!q) continue;
      const posts = g.ids.filter((id) => physics.lineOfSight({ ...q, y: q.y + ROW.body.h * 0.6 }, mark(id))).length;
      if (posts) all.push({ q, posts });
    }
    all.sort((p, q) => q.posts - p.posts); const list: Vec3[] = [];
    for (const { q } of all) if (list.length < n && list.every((p) => distXZ(p, q) >= 6)) list.push(q);
    return { list, all: all.length };
  };
  /** `foe`: he throws at this one only */
  const minute = (g: Ground, pl: Vec3, seed: number, secs: number, foe?: number, stopWhenSeen = false) => {
    const rng = new Rng(seed * 7919 + 17), sim = new Sim(level); let at = pl;
    for (let k = 0; k < 8 && at === pl; k++) { const x = pl.x + rng.range(-0.25, 0.25), z = pl.z + rng.range(-0.25, 0.25), y = feet(x, z); if (holds(x, y, z)) at = { x, y, z }; }
    const p = player(sim, at, yawTo(at, middle(g))), men = spawn(sim, g.ids) as any[], hp0 = p.hp();
    const st = new Map(men.map((m) => [m.id, { unseen: 0, most: 0, saw: false, near: Infinity, dead: false, silent: false, first: 0 }]));
    let next = rng.range(0.1, 1.2), throws = 0, turned = 0, tells = 0, empty = 0, look: Vec3 = { ...middle(g), y: at.y + 1 }, m0: { m: Man; q: Vec3 } | null = null, t1 = -1;
    sim.events.on('throw', (e) => { if (e.ownerId === p.id) { throws++; if (t1 < 0) t1 = sim.time; } });
    sim.events.on('deflect', () => { turned++; });
    sim.events.on('enemyTelegraph', (e) => { tells++; const m = men.find((q) => q.id === e.enemyId); if (m && distXZ(m.pos, p.pos) > 5) empty++; });
    while (sim.time < secs && p.alive() && men.some((m) => m.alive())) {
      const aimAt = men.filter((m) => foe === undefined || m.id === foe), hold = stopWhenSeen && [...st.values()].some((q) => q.saw);
      const go = !hold && sim.time >= next && p.hud().shuriken > 0;
      if (go) m0 = bestMark(p, aimAt as Man[]);
      if (go && m0) { next = sim.time + COMBAT.throwCooldown + 0.02; look = m0.q; } else if (m0?.m.alive()) look = chestOf(m0.m);
      const hp = men.map((m) => m.hp());
      sim.step(aim(p, look, go && m0 ? ['throw'] : []), FIXED_DT);
      men.forEach((m, i) => {
        const q = st.get(m.id)!; if (q.dead) return;
        const c = sim.context(scriptedInput([], [], [], 0), FIXED_DT);
        const sees = m.alive() && p.alive() && m.awareness() === 'alert' && canSee(c, m, p as never, { range: BANDIT_AI.visionRangeAlert, halfAngleDeg: 180, upDeg: BANDIT_AI.alertUpDeg, downDeg: 60, eyeHeight: BANDIT_AI.eyeHeight }).seen;
        const lost = hp[i] - m.hp();
        if (t1 >= 0 && sim.time - t1 < 2) q.first += lost;
        q.unseen += lost; q.most = Math.max(q.most, q.unseen);
        if (sees) { q.saw = true; q.unseen = 0; }
        q.near = Math.min(q.near, distXZ(m.pos, p.pos));
        if (!m.alive()) { q.dead = true; q.silent = !q.saw; }
      });
    }
    return { at, throws, turned, tells, empty, lost: hp0 - Math.max(0, p.hp()), died: !p.alive(), men: men.map((m) => ({ id: m.id, ...st.get(m.id)!, end: m.pos })) };
  };
  const say = (name: string, r: ReturnType<typeof minute>[]) => {
    const all = r.flatMap((q) => q.men);
    console.log(`FAR ${name}: fell ${all.filter((m) => m.dead).length} of ${all.length}, WITHOUT HAVING SEEN HIM ${all.filter((m) => m.silent).length} | most lost unseen ${most(all.map((m) => m.most))}, over 24: ${all.filter((m) => m.most > 24).length} | saw him ${all.filter((m) => m.saw).length} | nearest median ${med(all.map((m) => m.near)).toFixed(1)} m | first 2 s cost ${(sum(all.map((m) => m.first)) / r.length).toFixed(1)} a stand | throws ${sum(r.map((q) => q.throws))}, turned ${sum(r.map((q) => q.turned))}, swings ${sum(r.map((q) => q.tells))} (far from him ${sum(r.map((q) => q.empty))}) | hearts he lost ${sum(r.map((q) => q.lost))}, died ${r.filter((q) => q.died).length}`);
  };
  it('FAR', () => {
    const had = KIT.shurikenMax; KIT.shurikenMax = 3;
    try {
      for (const g of GROUNDS) {
        const { list, all } = farPlaces(g, 28, 40, 5);
        console.log(`FAR ${g.name}: ${all} places 28 to 40 m from every post with a line to one; ${list.map((q) => `${pt(q)}`).join(' ')}`);
        const behind = g.ids.flatMap((id) => { const e = spawnOf(id), out: { id: number; q: Vec3 }[] = [], yaw = e.yaw ?? 0;
          for (const d of [12, 10, 15, 11, 14, 13]) for (const a of [0, 0.2, -0.2, 0.4, -0.4]) { if (out.length >= 3) break; const q = ground(e.pos.x - Math.sin(yaw + a) * d, e.pos.z - Math.cos(yaw + a) * d); if (q && physics.lineOfSight({ ...q, y: q.y + ROW.body.h * 0.6 }, mark(id))) out.push({ id, q }); }
          return out; });
        for (const [name, tells, cap] of MODES) {
          if (!OLD) { AI.throwTellsWhere = tells; AI.unseenCap = cap; }
          if (list.length) say(`${name}, ${g.name}, 28 to 40 m`, seeds((n) => minute(g, list[n % list.length], n, 60), 0));
          if (behind.length) say(`${name}, ${g.name}, 10 to 15 m behind one, throwing until seen`, seeds((n) => { const b = behind[n % behind.length]; return minute(g, b.q, n, 15, b.id, true); }, 0));
          else console.log(`FAR ${g.name}: no place 10 to 15 m behind a post with a line`);
        }
      }
    } finally { KIT.shurikenMax = had; if (!OLD) { AI.throwTellsWhere = AI.unseenCap = true; } }
  }, 3_000_000);
});
