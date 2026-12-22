// THE SUMMER MAZE's TWO BANDIT CAMPS and the ground each keeps to (summerWood.ts `camps[].ground`, `EnemySpawn.guardBox`; the design
// lead, 2026-12-22): who runs through is let go and never has more than three of the six behind him, and nobody is killed from outside
// without an answer. The real player on the built level; the thrower is the one of mechanics/bandit/guardBox.test.ts.
import { describe, expect, it } from 'vitest';
import type { Actor, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Rng, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { standable } from '../../mechanics/bandit/common';
import type { BenchEvent } from '../../mechanics/combat/bench';
import { beforeBlow, fighterBot, GameEye, senseFor, viewOf } from '../../mechanics/combat/fighter';
import { DENSE_FULL_DEPTH, denseDepth } from '../../mechanics/shared/growth';
import { BANDIT, COMBAT } from '../../mechanics/shared/tuning';
import { buildJourney } from '../ascent/journey';
import { FALLS_HILL_ON } from '../fallsHill';
import { RING_GROUND_ON } from '../ringGround';
import { TOWN_FIGHTS } from './summerFights';
import { TOWN_ROAD } from './summerRoad';
import { SUMMER_TOWN_ON } from './summerTown';
import { LEFT_PATH, SUMMER_WOOD, SUMMER_WOOD_ON } from './summerWood';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type XZ = readonly [number, number];
interface Camp { name: string; ids: readonly number[]; fire: XZ }
const CAMPS: readonly [Camp, Camp] = [
  { name: 'camp 1', ids: [2043, 2044, 2045], fire: SUMMER_WOOD.camps[0].fire },
  { name: 'camp 2', ids: [2040, 2041, 2042], fire: SUMMER_WOOD.camps[1].fire },
];
const SIX = CAMPS.flatMap((c) => c.ids);
const BRIDGE = [2046, 2047, 2048];
const MIN = 600_000;
const [R, TALL] = [0.35, 1.7];
/** from the edge a swing lands on a player this far outside: the blade and his half-width */
const REACH = BANDIT.swing.bladeReach + R;

/** the road outside the wall, and the right path up to the River shrine */
const OUT: readonly XZ[] = TOWN_ROAD.slice(0, TOWN_ROAD.findIndex(([x, z]) => x > -58 && z > 130));
const SHRINE: XZ = TOWN_FIGHTS.shrines.outside.at;
const THROUGH: readonly XZ[] = [...OUT.slice(0, OUT.findIndex(([, z]) => z > SHRINE[1] - 1)), SHRINE];

const levels = new Map<number, Level>();
/** each level is built once; every scene plays on a copy of it. The switches are read by the build alone */
function level(seed: number): Level {
  const have = levels.get(seed);
  if (have) return have;
  const switches: { on: boolean }[] = [SUMMER_TOWN_ON, SUMMER_WOOD_ON, FALLS_HILL_ON, RING_GROUND_ON];
  const were = switches.map((s) => s.on);
  try {
    for (const s of switches) s.on = true;
    const l = buildJourney(seed);
    levels.set(seed, l);
    return l;
  } finally {
    switches.forEach((s, k) => { s.on = were[k]; });
  }
}
const spawnOf = (l: Level, id: number) => l.spawns.enemies.find((e) => e.id === id)!;
const groundOf = (l: Level, c: Camp): Box3 => {
  const b = spawnOf(l, c.ids[0]).guardBox;
  if (!b) throw new Error(`${c.name} has no ground of its own`);
  return b;
};

/** m from (x, z) to the box; 0 inside */
const boxD = (x: number, z: number, b: Box3) => Math.hypot(Math.max(b.min.x - x, x - b.max.x, 0), Math.max(b.min.z - z, z - b.max.z, 0));
const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const xz = (p: { x: number; z: number }) => `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`;
const nearestOf = (pts: readonly XZ[], [x, z]: XZ) => pts.reduce((b, p, k) => (Math.hypot(p[0] - x, p[1] - z) < Math.hypot(pts[b][0] - x, pts[b][1] - z) ? k : b), 0);
/** a line every quarter of a metre or closer */
const fine = (pts: readonly XZ[]): XZ[] => pts.slice(1).flatMap(([bx, bz], k): XZ[] => {
  const [ax, az] = pts[k];
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25));
  return Array.from({ length: n }, (_, i): XZ => [ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n]);
});
/** the longest stretch of a path that runs outside the box but within `m` of its edge, m */
function beside(pts: readonly XZ[], b: Box3, m: number): number {
  let [run, most] = [0, 0];
  const p = fine(pts);
  for (let k = 1; k < p.length; k++) {
    const d = boxD(p[k][0], p[k][1], b);
    run = d > 0 && d <= m ? run + Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]) : 0;
    most = Math.max(most, run);
  }
  return most;
}
/** a man can stand at (x, z): dry, free, no steeper than 45° */
function standing(ph: PhysicsWorld, x: number, z: number): Vec3 | null {
  const th = (a: number, b: number) => ph.terrainHeight(a, b);
  if (ph.waterAt(x, z) || Math.hypot(th(x + 1, z) - th(x - 1, z), th(x, z + 1) - th(x, z - 1)) > 2) return null;
  return standable(ph, x, z, th(x, z), R, TALL);
}
const hand = (p: Vec3): Vec3 => ({ x: p.x, y: p.y + 1.2, z: p.z });
/** a body at `q` hidden from throws out of `from`: the bandit's own question (bandit.ts `hiddenFrom`) */
function hidden(ph: PhysicsWorld, from: Vec3, q: Vec3): boolean {
  const l = flat(from, q);
  if (l < 4) return false;
  for (const y of [0.3, 1, TALL - 0.05])
    for (const s of [-R, 0, R]) if (ph.lineOfSight(hand(from), { x: q.x + ((q.z - from.z) / l) * s, y: q.y + y, z: q.z - ((q.x - from.x) / l) * s })) return false;
  return true;
}

/** The real player at `from`, the game's camera behind him, the bandits `ids` at their posts; after every step it is noted who is
 *  awake (anything but unaware), who is off his ground, and how long each has been awake since the player left it. */
function stage(seed: number, ids: readonly number[], from: XZ, look: XZ) {
  const L = structuredClone(level(seed));
  const ph = new PhysicsWorld(L);
  L.spawns.player = { x: from[0], y: ph.groundHeight(from[0], from[1], ph.terrainHeight(from[0], from[1]) + 1).y, z: from[1] };
  L.spawns.playerYaw = Math.atan2(look[0] - from[0], look[1] - from[1]);
  const sim = new Sim(L, { activation: true });
  const player = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnSome(sim, L, L.spawns.enemies.filter((e) => ids.includes(e.id)));
  const foes = (sim.actors as Actor[]).filter((a) => ids.includes(a.id));
  if (foes.length !== ids.length) throw new Error(`${foes.length} of ${ids.length} bandits came`);
  const eye = new GameEye(sim.physics, player, L.spawns.playerYaw);
  let log: BenchEvent[] = [];
  sim.events.onAny((type, p) => { log.push({ type, p: p as unknown as Record<string, unknown>, time: sim.time }); });
  const swings: { id: number; t: number }[] = [];
  const count = { hits: 0, lost: 0, thrown: 0, landed: 0 };
  sim.events.on('enemyTelegraph', (e) => { swings.push({ id: e.enemyId, t: sim.time }); });
  sim.events.on('playerDamaged', (e) => { count.hits++; count.lost += e.amount; });
  sim.events.on('throw', (e) => { if (e.ownerId === player.id) count.thrown++; });
  sim.events.on('hit', (e) => { if (e.attackerId === player.id && e.kind === 'shuriken') count.landed++; });
  const two = groundOf(L, CAMPS[1]);
  const men = foes.map((a) => ({ a, id: a.id, box: spawnOf(L, a.id).guardBox!, inside: false, leftAt: NaN, stay: 0, woke: false, off: '' }));
  /** the most awake at once, and who; how near anybody of camp 1 came to camp 2's ground */
  const seen = { most: 0, who: '', toTwo: Infinity };
  const step = (i: InputState | null) => {
    sim.step(eye.see(i), FIXED_DT);
    const up: number[] = [];
    for (const m of men) {
      if (boxD(player.pos.x, player.pos.z, m.box) === 0) [m.inside, m.leftAt] = [true, NaN];
      else if (m.inside) [m.inside, m.leftAt] = [false, sim.time];
      if (!m.a.alive()) continue;
      if (boxD(m.a.pos.x, m.a.pos.z, m.box) > 0 && !m.off) m.off = `${m.id} off his ground at ${xz(m.a.pos)}, t ${sim.time.toFixed(2)}`;
      if (CAMPS[0].ids.includes(m.id)) seen.toTwo = Math.min(seen.toTwo, boxD(m.a.pos.x, m.a.pos.z, two));
      if (m.a.awareness() === 'unaware') continue;
      up.push(m.id);
      m.woke = true;
      if (!Number.isNaN(m.leftAt)) m.stay = Math.max(m.stay, sim.time - m.leftAt);
    }
    if (up.length > seen.most) [seen.most, seen.who] = [up.length, up.join('+')];
  };
  return {
    sim, player, foes, men, eye, swings, count, seen, step,
    heal: () => { player.health.hp = player.health.max; },
    off: () => men.map((m) => m.off).filter((t) => t),
    events: () => { const l = log; log = []; return l; },
  };
}
type Stage = ReturnType<typeof stage>;

/** forward toward (x, z), at his pace */
function toward(p: Vec3, x: number, z: number, pace: 'run' | 'sprint', t: number): InputState {
  const inp = emptyInput();
  inp.cameraYaw = Math.atan2(x - p.x, z - p.z);
  inp.move = { x: 0, y: 1 };
  inp.down.forward = true;
  if (pace === 'sprint') { inp.down.sprint = true; inp.held.sprint = t; }
  return inp;
}
/** he follows `pts`; false: he died, or was not there after 90 s */
function walk(s: Stage, pts: readonly XZ[], pace: 'run' | 'sprint', each: () => void = () => {}): boolean {
  let n = 0;
  for (const [x, z] of pts)
    while (Math.hypot(x - s.player.pos.x, z - s.player.pos.z) >= 1.6) {
      if (!s.player.alive() || ++n > 60 * 90) return false;
      s.step(toward(s.player.pos, x, z, pace, n * FIXED_DT));
      each();
    }
  return true;
}

/** b. one pass along the right path to the shrine, `delay` steps after the start; nobody is struck, nothing is dodged */
function pass(seed: number, pace: 'run' | 'sprint', delay: number) {
  const s = stage(seed, SIX, THROUGH[0], THROUGH[1]);
  for (let k = 0; k < delay; k++) s.step(null);
  const t0 = s.sim.time;
  const there = walk(s, THROUGH.slice(1), pace);
  const secs = s.sim.time - t0;
  for (let k = 0; k < 180; k++) s.step(null); // (whoever is still awake shows it)
  return { there, secs, hits: s.count.hits, most: s.seen.most, who: s.seen.who, toTwo: s.seen.toTwo, off: s.off(), men: s.men.map((m) => ({ id: m.id, woke: m.woke, stay: m.stay })) };
}

/** c, d. out of camp 1 at a run, 20 s halfway to camp 2, and back in to its fire. Kept alive: it is the bandits who are measured */
function between(seed: number) {
  const [one, two] = CAMPS.map((c) => groundOf(level(seed), c));
  const last = OUT.reduce((b, [x, z], k) => (boxD(x, z, one) === 0 ? k : b), 0);
  const first = OUT.findIndex(([x, z], k) => k > last && boxD(x, z, two) === 0);
  const half = (last + first) >> 1;
  const s = stage(seed, SIX, OUT[0], OUT[1]);
  const bad: string[] = [];
  if (!walk(s, OUT.slice(1, half + 1), 'run', s.heal)) bad.push(`he did not get halfway: he is at ${xz(s.player.pos)}`);
  const stood = { ...(s.player.pos as Vec3) };
  for (let k = 0; k < 20 * 60; k++) { s.step(null); s.heal(); }
  const mine = s.men.filter((m) => CAMPS[0].ids.includes(m.id));
  const stop = { stood, woke: mine.filter((m) => m.woke).map((m) => m.id), stays: mine.map((m) => m.stay), two: s.men.filter((m) => CAMPS[1].ids.includes(m.id) && m.woke).map((m) => m.id) };
  // back in, by the way he came
  const before = s.swings.length;
  let backAt = NaN;
  const again = new Set<number>();
  const note = () => {
    s.heal();
    if (Number.isNaN(backAt) && boxD(s.player.pos.x, s.player.pos.z, one) <= REACH) backAt = s.sim.time;
    if (!Number.isNaN(backAt)) for (const m of mine) if (m.a.awareness() === 'alert') again.add(m.id);
  };
  if (!walk(s, OUT.slice(nearestOf(OUT, CAMPS[0].fire), half).reverse(), 'run', note)) bad.push(`he did not get back to the fire: he is at ${xz(s.player.pos)}`);
  for (let k = 0; k < 15 * 60 && (again.size < mine.length || s.swings.length === before); k++) { s.step(null); note(); }
  return { ...stop, bad, back: { at: backAt, again: [...again].sort(), swing: s.swings.length > before ? s.swings[before].t : NaN }, off: s.off() };
}
const played = new Map<number, ReturnType<typeof between>>();
/** (c and d are one scene: played once, whoever asks first) */
const scene = (seed: number) => {
  if (!played.has(seed)) played.set(seed, between(seed));
  return played.get(seed)!;
};

interface Place { x: number; z: number; d: number; depth: number; marks: number; near: number }
/** Places to throw from, 1 to 16 m outside the ground: he can stand there and has a line to a post or the fire within his range; the best
 *  of each of 16 bearings first, then the best of the rest, 2.5 m apart. `deep`: only those in growth deeper than he sees out of. The
 *  game gives no number for that (growth stops no line): taken as the depth where its limits are whole. */
function places(seed: number, c: Camp, deep: boolean): Place[] {
  const l = level(seed);
  const ph = new PhysicsWorld(l);
  const b = groundOf(l, c);
  const marks: Vec3[] = [...c.ids.map((id) => { const p = spawnOf(l, id).pos; return { x: p.x, y: p.y + 1, z: p.z }; }), { x: c.fire[0], y: ph.terrainHeight(...c.fire) + 0.6, z: c.fire[1] }];
  const all: Place[] = [];
  for (let x = b.min.x - 16; x <= b.max.x + 16; x++)
    for (let z = b.min.z - 16; z <= b.max.z + 16; z++) {
      const d = boxD(x, z, b);
      if (d < 1 || d > 16) continue;
      const q = standing(ph, x, z);
      if (!q) continue;
      const depth = denseDepth({ level: l, physics: ph }, q);
      if ((depth > DENSE_FULL_DEPTH) !== deep) continue;
      const open = marks.filter((m) => flat(m, q) <= COMBAT.throwAutoRange && ph.lineOfSight(hand(q), m));
      if (open.length) all.push({ x, z, d, depth, marks: open.length, near: Math.min(...open.map((m) => flat(m, q))) });
    }
  all.sort((p, q) => q.marks - p.marks || p.near - q.near);
  const bearing = (p: Place) => Math.floor(((Math.atan2(p.x - (b.min.x + b.max.x) / 2, p.z - (b.min.z + b.max.z) / 2) + Math.PI) / (2 * Math.PI)) * 16) % 16;
  const picked: Place[] = [];
  for (const each of [true, false])
    for (const p of all) if (picked.length < 16 && picked.every((q) => flat(p, q) >= 2.5 && !(each && bearing(p) === bearing(q)))) picked.push(p);
  return picked;
}

/** e. he stands at `place` and throws at the nearest in sight as fast as his hand refills; knocked away he walks back to it. The seed
 *  moves his place by up to 0.4 m and his first throw by up to 2 s. */
function stand(seed: number, c: Camp, place: Place, k: number, seconds: number) {
  const rng = new Rng(0x6b0c + seed * 7919 + k * 131);
  const ph = new PhysicsWorld(level(seed));
  const b = groundOf(level(seed), c);
  const [jx, jz] = [place.x + rng.range(-0.4, 0.4), place.z + rng.range(-0.4, 0.4)];
  const at = standing(ph, jx, jz) && boxD(jx, jz, b) > 0 ? { x: jx, z: jz } : { x: place.x, z: place.z };
  const s = stage(seed, c.ids, [at.x, at.z], c.fire);
  const { sim, player, foes } = s;
  const full = foes.map((a) => a.hp());
  let next = rng.range(0, 2);
  for (let i = 0; i < seconds * 60; i++) {
    s.heal();
    const w = senseFor(sim, player, foes, []);
    const mark = w.enemies.filter((e) => sim.physics.lineOfSight(hand(player.pos), w.chest(e))).sort((p, q) => w.dist(p) - w.dist(q))[0];
    const go = !!mark && w.t >= next && w.ammo > 0;
    if (go) next = w.t + COMBAT.throwCooldown + 0.02;
    const aim: Vec3 = mark ? w.chest(mark) : { x: c.fire[0], y: player.pos.y + 1, z: c.fire[1] };
    const keys: string[] = [];
    if (flat(player.pos, at) > 0.3) {
      const a = Math.atan2(at.x - player.pos.x, at.z - player.pos.z) - Math.atan2(aim.x - player.pos.x, aim.z - player.pos.z);
      if (Math.abs(Math.cos(a)) > 0.38) keys.push(Math.cos(a) > 0 ? 'forward' : 'back');
      if (Math.abs(Math.sin(a)) > 0.38) keys.push(Math.sin(a) > 0 ? 'left' : 'right');
    }
    s.step(w.aim(aim, keys, go ? ['throw'] : []));
  }
  const fallen = foes.filter((a) => !a.alive());
  return {
    thrown: s.count.thrown, hits: s.count.landed, fallen: fallen.length,
    silent: fallen.filter((a) => !s.swings.some((q) => q.id === a.id)).map((a) => a.id),
    lost: Math.max(...foes.map((a, n) => full[n] - Math.max(0, a.hp()))),
    off: s.off(),
  };
}
type Stand = ReturnType<typeof stand>;
const sum = <T>(xs: readonly T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
const where = (p: Place) => `${xz(p)}, ${p.d.toFixed(1)} m outside, ${p.depth.toFixed(1)} m deep in growth`;
/** a short trial at each place: the one with the most hits (then the most health taken from one man) */
function best(seed: number, c: Camp, tried: readonly Place[], what: string): Place {
  const rows = tried.map((p) => ({ p, r: stand(seed, c, p, 0, 25) }));
  console.log(`CAMPS seed ${seed}, ${c.name}, ${what}: 25 s at each of ${rows.length} places, hits (most health lost by one): ${rows.map(({ p, r }) => `${xz(p)} ${r.hits} (${r.lost})`).join('; ')}`);
  return rows.reduce((a, q) => (q.r.hits > a.r.hits || (q.r.hits === a.r.hits && q.r.lost > a.r.lost) ? q : a)).p;
}

/** f. the shared fighter comes up the trail and fights the camp to the end, at the 4 hearts he starts a run with */
function fight(seed: number, c: Camp, k: number) {
  const near = nearestOf(OUT, c.fire);
  const s = stage(seed, c.ids, OUT[near - 12], OUT[near - 11]);
  const { sim, player, foes } = s;
  const bot = fighterBot({ eye: s.eye, seed: seed * 1000 + k, physics: sim.physics, view: viewOf(foes), notice: beforeBlow(), windupWithin: 5 });
  for (let i = 0; i < k * 11; i++) s.step(null);
  const t0 = sim.time;
  let [stuckAt, stuck] = [{ ...(player.pos as Vec3) }, 0];
  while (player.alive() && foes.some((a) => a.alive()) && sim.time - t0 < 120) {
    const up = foes.filter((a) => a.alive() && a.awareness() !== 'unaware');
    const events = s.events();
    const next = foes.filter((a) => a.alive()).reduce((a, b) => (flat(b.pos, player.pos) < flat(a.pos, player.pos) ? b : a));
    const i = up.length ? bot.decide(senseFor(sim, player, up, events)) : toward(player.pos, next.pos.x, next.pos.z, 'run', 0);
    if (flat(player.pos, stuckAt) > 0.5 || !i?.down.forward) [stuckAt, stuck] = [{ ...(player.pos as Vec3) }, 0];
    else if (++stuck > 60 && i) i.move = { x: stuck % 240 < 120 ? 0.9 : -0.9, y: 0.4 }; // (round a trunk)
    s.step(i);
  }
  return { end: !player.alive() ? 'died' : foes.some((a) => a.alive()) ? 'not over' : 'cleared', lost: s.count.lost, secs: sim.time - t0 };
}

for (const seed of [1, 8])
  describe(`the summer camps' own ground, seed ${seed}`, () => {
    it('a. where it lies', () => {
      const l = level(seed);
      const ph = new PhysicsWorld(l);
      const bad: string[] = [];
      expect(BRIDGE.map((id) => spawnOf(l, id).guardBox)).toEqual([undefined, undefined, undefined]);
      const stones = l.solids.filter((q) => q.tag === 'stepping-stone').map((q) => ({ x: (q.box.min.x + q.box.max.x) / 2, z: (q.box.min.z + q.box.max.z) / 2, r: (q.box.max.x - q.box.min.x) / 2 }))
        .filter((q) => q.z > SUMMER_WOOD.stones.z0 - 1 && LEFT_PATH.some(([x, z]) => Math.hypot(x - q.x, z - q.z) < 1));
      expect(stones.length).toBeGreaterThan(5);
      const trunks = l.solids.filter((q) => q.tag === 'trunk').map((q) => ({ x: (q.box.min.x + q.box.max.x) / 2, z: (q.box.min.z + q.box.max.z) / 2, r: (q.box.max.x - q.box.min.x) / 2 }));
      const Q = SUMMER_WOOD.quiet;
      const boxes = CAMPS.map((c) => groundOf(l, c));
      const gap = Math.hypot(Math.max(boxes[1].min.x - boxes[0].max.x, boxes[0].min.x - boxes[1].max.x, 0), Math.max(boxes[1].min.z - boxes[0].max.z, boxes[0].min.z - boxes[1].max.z, 0));
      if (gap < 16) bad.push(`${gap.toFixed(1)} m between the two`);
      for (const [n, c] of CAMPS.entries()) {
        const b = boxes[n];
        let room = Infinity;
        for (const id of c.ids) {
          const e = spawnOf(l, id);
          expect(e.guardBox, `${id}: his camp's ground`).toEqual(b);
          if (id !== c.ids[0]) expect(e.guardBox).not.toBe(b);
          room = Math.min(room, e.pos.x - b.min.x, b.max.x - e.pos.x, e.pos.z - b.min.z, b.max.z - e.pos.z);
          if (denseDepth({ level: l, physics: ph }, e.pos) > 0) bad.push(`${id} stands in the growth`);
          if (e.pos.y < b.min.y || e.pos.y > b.max.y) bad.push(`${id} is not between the box's floor and top`);
        }
        if (room < R) bad.push(`${c.name}: a post ${room.toFixed(2)} m from the edge`);
        const toStones = Math.min(...stones.map((q) => boxD(q.x, q.z, b) - q.r));
        if (toStones < 12) bad.push(`${c.name}: ${toStones.toFixed(1)} m to a stone`);
        // the left path's four: their posts, and the ground of the two who have some
        const rects = [Q.first.box, Q.second.box].map(([x0, z0, x1, z1]) => Math.hypot(Math.max(x0 - b.max.x, b.min.x - x1, 0), Math.max(z0 - b.max.z, b.min.z - z1, 0)));
        const toFour = Math.min(...rects, ...[Q.archer.at, Q.white.at, Q.white.trigger].map(([x, z]) => boxD(x, z, b)));
        if (toFour < 16) bad.push(`${c.name}: ${toFour.toFixed(1)} m to the left path's four`);
        const along = { right: beside(OUT, b, 3), left: beside(LEFT_PATH, b, 3) };
        for (const [side, m] of Object.entries(along)) if (m > 6) bad.push(`${c.name}: ${m.toFixed(1)} m of the ${side} path run just outside an edge`);
        // DEPTH: from any place round it that he can stand on, a place inside out of his throwing range, or three to hide in
        const cells: Vec3[] = [];
        let [dry, land] = [0, 0];
        for (let x = b.min.x; x <= b.max.x; x += 1.5) for (let z = b.min.z; z <= b.max.z; z += 1.5) {
          land++;
          const q = standing(ph, x, z);
          if (q) { dry++; cells.push(q); }
        }
        let [least, leastAt, fewest, fewestAt, round] = [Infinity, '', Infinity, '', 0];
        for (const out of [1, 3, 8]) for (let x = b.min.x - out; x <= b.max.x + out + 1e-6; x += 2) for (let z = b.min.z - out; z <= b.max.z + out + 1e-6; z += 2) {
          const d = boxD(x, z, b);
          if (d <= 0 || d < out - 2) continue; // (the ring alone)
          const q = standing(ph, x, z);
          if (!q) continue;
          round++;
          const away = Math.max(...cells.map((p) => flat(p, q)));
          const hides = cells.filter((p) => hidden(ph, q, p)).length;
          if (away < least) [least, leastAt] = [away, xz(q)];
          if (hides < fewest) [fewest, fewestAt] = [hides, xz(q)];
          if (away < 24 && hides < 3) bad.push(`${c.name}: from ${xz(q)} only ${away.toFixed(1)} m of depth and ${hides} places to hide`);
        }
        const inside = trunks.filter((q) => boxD(q.x, q.z, b) === 0);
        const mid = { x: sum(c.ids, (id) => spawnOf(l, id).pos.x) / 3, z: sum(c.ids, (id) => spawnOf(l, id).pos.z) / 3 };
        const within = (m: number) => inside.filter((q) => flat(q, mid) < m).length;
        console.log(`CAMPS seed ${seed}, ${c.name}: x ${b.min.x}..${b.max.x}, z ${b.min.z}..${b.max.z}, y ${b.min.y}..${b.max.y}; nearest post to an edge ${room.toFixed(1)} m; ${gap.toFixed(1)} m to the other; stones ${toStones.toFixed(1)} m, the left path's four ${toFour.toFixed(1)} m; just outside an edge: right path ${along.right.toFixed(1)} m, left ${along.left.toFixed(1)} m; ${Math.round((100 * dry) / land)} % of it a man can stand on`);
        console.log(`CAMPS seed ${seed}, ${c.name}, cover: ${inside.length} trunks inside (${inside.filter((q) => q.r >= 0.33).length} wide enough to hide a man alone), within 8 / 12 m of the middle ${xz(mid)} ${within(8)} / ${within(12)}; from ${round} places round it: least depth ${least.toFixed(1)} m from ${leastAt}, fewest places to hide ${fewest} from ${fewestAt}`);
        expect(round).toBeGreaterThan(12);
      }
      expect(bad).toEqual([]);
    }, MIN);

    for (const pace of ['run', 'sprint'] as const)
      it(`b. running through at a ${pace}`, () => {
        const xs = Array.from({ length: 20 }, (_, k) => pass(seed, pace, k * 23));
        const woke = SIX.map((id) => `${id} ${sum(xs, (x) => (x.men.find((m) => m.id === id)!.woke ? 1 : 0))}`).join(', ');
        const stays = SIX.map((id) => { const t = xs.map((x) => x.men.find((m) => m.id === id)!.stay); return `${id} ${(sum(t, (v) => v) / t.length).toFixed(2)} / ${Math.max(...t).toFixed(2)}`; }).join(', ');
        const worst = xs.reduce((a, x) => (x.most > a.most ? x : a));
        console.log(`CAMPS seed ${seed}, through at a ${pace}: there ${xs.filter((x) => x.there).length} of ${xs.length}, ${(sum(xs, (x) => x.secs) / xs.length).toFixed(1)} s; hits taken ${sum(xs, (x) => x.hits)}; awake at once, per pass ${xs.map((x) => x.most).join(' ')} (the most: ${worst.who || 'nobody'}); passes in which each woke: ${woke}`);
        console.log(`CAMPS seed ${seed}, through at a ${pace}: s awake after he had left their ground, mean / longest: ${stays}; camp 1 never nearer to camp 2's than ${Math.min(...xs.map((x) => x.toTwo)).toFixed(1)} m`);
        expect(xs.every((x) => x.there), 'he gets through').toBe(true);
        expect(worst.most, worst.who).toBeLessThanOrEqual(3);
        expect(Math.min(...xs.map((x) => x.toTwo))).toBeGreaterThanOrEqual(16);
        expect(xs.flatMap((x) => x.off)).toEqual([]);
      }, MIN);

    it('c. stopping between the camps', () => {
      const r = scene(seed);
      console.log(`CAMPS seed ${seed}, stopping at ${xz(r.stood)}: camp 1 awake ${r.woke.join('+') || 'nobody'}, let him go ${r.stays.map((t) => t.toFixed(2)).join(' / ')} s after he had crossed the edge; camp 2 awake: ${r.two.join('+') || 'nobody'}`);
      expect(r.bad).toEqual([]);
      expect(r.woke.length, 'camp 1 was after him').toBeGreaterThan(0);
      expect(Math.max(...r.stays)).toBeLessThan(2);
      expect(r.two).toEqual([]);
      expect(r.off).toEqual([]);
    }, MIN);

    it('d. coming back', () => {
      const r = scene(seed);
      console.log(`CAMPS seed ${seed}, back in: alert again ${r.back.again.join('+') || 'nobody'}; the first swing begins ${(r.back.swing - r.back.at).toFixed(2)} s after he is within reach`);
      expect(r.bad).toEqual([]);
      expect(r.back.again).toEqual([...CAMPS[0].ids]);
      expect(r.back.swing, 'they do fight him').not.toBeNaN();
      // (the event carries its own step's time, which is one behind the clock read after that step)
      expect(r.back.swing - r.back.at).toBeGreaterThanOrEqual(0.5 - 1.5 * FIXED_DT);
    }, MIN);

    for (const c of CAMPS)
      it(`e. THE MEASURE, ${c.name}: nobody falls to a thrower outside without having begun a swing`, () => {
        const kit = COMBAT as { shurikenMax: number };
        const had = kit.shurikenMax;
        kit.shurikenMax = 3;
        try {
          const open = places(seed, c, false);
          const deep = places(seed, c, true);
          // (too few in the open: the best of the deep ones make up the twelve)
          const tried = [...open, ...deep.slice(0, Math.max(0, 12 - open.length))];
          expect(tried.length).toBeGreaterThanOrEqual(12);
          const row = (what: string, p: Place, xs: Stand[]) =>
            console.log(`CAMPS seed ${seed}, ${c.name}, ${xs.length} stands of a minute ${what}, at ${where(p)}: fallen ${sum(xs, (r) => r.fallen)} of ${xs.length * 3}, without an answer ${sum(xs, (r) => r.silent.length)}; most health lost by one ${Math.max(...xs.map((r) => r.lost))} of ${BANDIT.hp}; throws ${sum(xs, (r) => r.thrown)}, hits ${sum(xs, (r) => r.hits)}`);
          const p = best(seed, c, tried, 'the places');
          const xs = Array.from({ length: 20 }, (_, k) => stand(seed, c, p, k + 1, 60));
          row('at the best place', p, xs);
          // for the record: out of growth deeper than he sees out of. Nothing in the game stops a throw there, so the number should be known
          if (deep.length) {
            const q = best(seed, c, deep.slice(0, 12), 'deep in the growth (record only)');
            row('deep in the growth (record only)', q, Array.from({ length: 3 }, (_, k) => stand(seed, c, q, k + 1, 60)));
          }
          expect(sum(xs, (r) => r.thrown)).toBeGreaterThan(0);
          expect(xs.flatMap((r) => r.off)).toEqual([]);
          expect(xs.flatMap((r) => r.silent), 'fallen without having begun a swing').toEqual([]);
        } finally {
          kit.shurikenMax = had;
        }
      }, MIN);

    it('f. a fight inside, for the record', () => {
      for (const c of CAMPS) {
        const xs = Array.from({ length: 10 }, (_, k) => fight(seed, c, k));
        console.log(`CAMPS seed ${seed}, the fighter against ${c.name}: cleared ${xs.filter((x) => x.end === 'cleared').length} of ${xs.length}, died ${xs.filter((x) => x.end === 'died').length}; ${xs.map((x) => `${x.end}, ${x.lost} hearts, ${x.secs.toFixed(0)} s`).join(' | ')}`);
      }
    }, MIN);
  });
