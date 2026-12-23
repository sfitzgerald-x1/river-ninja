// THE EDGE DANCER AGAINST THE BERSERKER AT THE SAKURA GATE (`EnemySpawn.guardBox`). The reviewer's player strikes from just outside the line an enemy may not
// cross and steps back before the blow lands; bandits with ground of their own lost to him 20 times of 20. The Mechanics Lead's question: WITH his box this
// player must do no better than WITHOUT it, in wins and in hearts left (a death counts 0). Real enemy (alone on the level), real player, input and camera, seed 1.
// The world is that of sakuraBerserkerEdge.measure.test.ts (the maze on, the cave off, the toll gate shut); the player is `edgeDance` of the bandits' guardHop.test.ts.
// One line a finding, `BSK DANCE …`.
// MEASURE=1 (RUNS=20) npx vitest run <this file>
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level, Solid } from '../core/contract';
import { BODY_SIZE, FIXED_DT } from '../core/contract';
import { BarredGates } from '../core/barredGates';
import { emptyInput } from '../core/input';
import { clamp, distXZ, Rng, yawOf, type Box3, type Vec3 } from '../core/math';
import { bodyBox, type PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { BERSERKER, isBerserker } from '../mechanics/berserker';
import { GameEye, senseFor } from '../mechanics/combat/fighter';
import { denseDepth } from '../mechanics/shared/growth';
import { onCapAt } from '../mechanics/shared/kinematics';
import { COMBAT } from '../mechanics/shared/tuning';
import { buildJourney } from '../world/ascent/journey';
import { CAVE_GROUND_ON } from '../world/caveGround';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON, sakuraTrail } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20), T = 1_800_000, ID = 2506, SECS = 180, HEARTS = 4;
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
const mean = (v: number[]) => sum(v) / Math.max(1, v.length);
const most = (v: number[]) => v.reduce((a, b) => Math.max(a, b), 0);
const pt = (q: Vec3) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;

type XZ = { x: number; z: number };
/** m outside the box (0 inside) */
const offBox = (q: XZ, b: Box3) => Math.hypot(q.x - clamp(q.x, b.min.x, b.max.x), q.z - clamp(q.z, b.min.z, b.max.z));
const within = (q: XZ, b: Box3) => q.x >= b.min.x && q.x <= b.max.x && q.z >= b.min.z && q.z <= b.max.z;

// ---------------------------------------------------------------- the distances, m from the edge to the player's feet
/** THE NUMBER USED: `combo.range`, 1.7. It is berserker.ts's own line (`beyondBox`): he starts no attack on a player farther out than that. */
const REACH = BERSERKER.combo.range;
/** How far his blade really lands when he stands at the very edge: the wedge has to touch the player's body, so half that body more, 2.05. That is the bandit's
 *  number in the reviewer's script too: his 1.75 / 2.4 are 0.3 inside it and 0.35 outside it. So the two pairs cover both readings of "his reach". */
const BLADE = REACH + BODY_SIZE.player.radius;
/** The player's light blow lands on him from here at the most, if he stands at the edge (its wedge has to touch his body): 2.52 */
const SWORD = COMBAT.swipes[0].radius + BERSERKER.radius;
interface Pair { name: string; near: number; far: number; /** he swings only from nearer than this */ swing: number }
const pairOf = (name: string, near: number, far: number, swing = (near + far) / 2): Pair => ({ name, near, far, swing });
const OWN = pairOf('his reach', REACH - 0.3, REACH + 0.35);
const PAIRS: Pair[] = [
  OWN,
  pairOf("the reviewer's own", 1.75, 2.4, 2.15), // (2.15 is his too, not quite the middle)
  // (only if his sword were too short for the first pair. 0.1 less than it reaches: he stops within 0.1 m of the place he goes to)
  ...(OWN.near > SWORD ? [pairOf("the player's sword", SWORD - 0.1, SWORD - 0.1 + 0.65)] : []),
];
const ROW = {
  /** the player's body, the steepest ground he stands on (degrees), and the water he no longer stands in (as in sakuraBerserkerEdge.measure.test.ts) */
  body: { r: 0.35, h: 1.7 }, slope: 45, wade: 0.8,
  /** where he starts: m along the edge, m in depth, either way */
  start: { along: 0.3, depth: 0.4 },
  /** a place on the edge: walkable from `inner` m nearer than the nearest spot to `beyond` m past the farthest, asked every `step` m; `corner`: m kept from the
   *  box's corners; `slide`: m a place may lie from where the trail comes in */
  place: { inner: 0.4, beyond: 1.5, step: 0.25, corner: 0.5, slide: 3 },
  /** how far inside the edge the berserker may be put, m, the first with room for him */
  inset: [0.1, 0.4, 0.8, 1.2],
};
const FROM = Math.min(...PAIRS.map((q) => q.near)) - ROW.place.inner, TO = Math.max(...PAIRS.map((q) => q.far)) + ROW.place.beyond;

describe.runIf(env.MEASURE === '1')("the sakura maze: a dancer at the edge of the berserker's ground", () => {
  let level: Level, physics: PhysicsWorld, bars: Solid[];
  /** a world with the gates shut */
  const world = (l: Level) => { const sim = new Sim(l); sim.physics.setDynamicSolids(bars.slice()); return sim; };
  beforeAll(() => {
    const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on];
    try {
      SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
      CAVE_GROUND_ON.on = false;
      level = buildJourney(1);
    } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on] = was; }
    bars = [...new BarredGates(new Sim(level), { warn: () => undefined, error: () => undefined }).solids()];
    physics = world(level).physics;
  }, 300_000);

  const him = () => {
    const e = level.spawns.enemies.find((q) => q.id === ID);
    if (!e || e.class !== 'berserker') throw new Error(`no berserker ${ID} on the level`);
    if (!e.guardBox) throw new Error(`the berserker ${ID} has no guardBox on the level`);
    if (!level.barredGates?.some((g) => g.id === S.gateId)) throw new Error('no toll gate on the level');
    return { post: e.pos, box: e.guardBox };
  };
  /** the same level without his ground */
  const unboxed = (): Level => {
    const enemies = level.spawns.enemies.map((e) => { if (e.id !== ID) return e; const { guardBox: _, ...free } = e; return free; });
    return { ...level, spawns: { ...level.spawns, enemies } };
  };

  // ---------------------------------------------------------------- where a body can stand
  const feet = (x: number, z: number, r = ROW.body.r) => Math.max(physics.terrainHeight(x, z), ...[-0.9, 0.9].flatMap((a) => [-0.9, 0.9].map((b) => physics.terrainHeight(x + a * r, z + b * r))));
  const holds = (x: number, y: number, z: number, { r, h } = ROW.body) => {
    const w = physics.waterAt(x, z), body = bodyBox({ pos: { x, y: y + 0.002, z }, radius: r, height: h });
    return !(w && w.surfaceY - y > ROW.wade) && physics.isFree(body) && !physics.inZone(body, 'deepWater') && !physics.inZone(body, 'killVolume') && !onCapAt(physics, x, y, z, r, h);
  };
  const ground = (x: number, z: number, body = ROW.body): Vec3 | null => { const y = feet(x, z, body.r); return physics.terrain.slopeDeg(x, z) < ROW.slope && holds(x, y, z, body) ? { x, y, z } : null; };

  // ---------------------------------------------------------------- 1: the places
  /** One side of the box: its outward normal, the way along it, and its ends along that way */
  interface Side { name: string; n: XZ; t: XZ; lo: number; hi: number; at(u: number): XZ }
  /** A place on the edge; `foe`: where the berserker is put, null if there is no room for him there */
  interface Place { why: string; side: Side; edge: XZ; foe: Vec3 | null; growth: boolean }
  const sidesOf = (b: Box3): Side[] => [
    { name: '+x', n: { x: 1, z: 0 }, t: { x: 0, z: 1 }, lo: b.min.z, hi: b.max.z, at: (u) => ({ x: b.max.x, z: u }) },
    { name: '-x', n: { x: -1, z: 0 }, t: { x: 0, z: 1 }, lo: b.min.z, hi: b.max.z, at: (u) => ({ x: b.min.x, z: u }) },
    { name: '+z', n: { x: 0, z: 1 }, t: { x: 1, z: 0 }, lo: b.min.x, hi: b.max.x, at: (u) => ({ x: u, z: b.max.z }) },
    { name: '-z', n: { x: 0, z: -1 }, t: { x: 1, z: 0 }, lo: b.min.x, hi: b.max.x, at: (u) => ({ x: u, z: b.min.z }) },
  ];
  /** `out` m out from the edge at `e` (negative: inside), `along` m along it */
  const from = (s: Side, e: XZ, out: number, along = 0): XZ => ({ x: e.x + s.n.x * out + s.t.x * along, z: e.z + s.n.z * out + s.t.z * along });
  const foeSpot = (s: Side, e: XZ): Vec3 | null => {
    for (const inset of ROW.inset) { const q = from(s, e, -inset), g = ground(q.x, q.z, { r: BERSERKER.radius, h: BERSERKER.height }); if (g) return g; }
    return null;
  };
  /** the spots along a side from which all of the line he dances on is walkable */
  const spots = (s: Side): { u: number; edge: XZ; foe: Vec3 | null }[] => {
    const out: { u: number; edge: XZ; foe: Vec3 | null }[] = [], { step, corner } = ROW.place, a = ROW.start.along;
    for (let u = s.lo + corner; u <= s.hi - corner + 1e-9; u += step) {
      const edge = s.at(u);
      let ok = true;
      for (let d = FROM; ok && d <= TO + 1e-9; d += step) for (const k of [-a, 0, a]) { const q = from(s, edge, d, k); if (!ground(q.x, q.z)) { ok = false; break; } }
      if (ok) out.push({ u, edge, foe: foeSpot(s, edge) });
    }
    return out;
  };
  let known: { list: Place[]; text: string[] } | null = null;
  const places = () => {
    if (known) return known;
    const { post, box: b } = him(), sides = sidesOf(b), text: string[] = [], list: Place[] = [];
    // where the trail first comes in
    const line = sakuraTrail();
    let door: XZ | null = null;
    for (let i = 1; i < line.length && !door; i++) for (let k = 0; k <= 100 && !door; k++) {
      const q = { x: line[i - 1][0] + ((line[i][0] - line[i - 1][0]) * k) / 100, z: line[i - 1][1] + ((line[i][1] - line[i - 1][1]) * k) / 100 };
      if (within(q, b)) door = q;
    }
    if (!door) throw new Error("the maze's trail never crosses the berserker's box");
    const d = door, gap = (s: Side) => Math.abs((d.x - s.at(s.lo).x) * s.n.x + (d.z - s.at(s.lo).z) * s.n.z);
    const first = sides.reduce((p, q) => (gap(q) < gap(p) ? q : p)), way = d.x * first.t.x + d.z * first.t.z;
    const make = (why: string, side: Side, q: { edge: XZ; foe: Vec3 | null }): Place => {
      const o = from(side, q.edge, OWN.near);
      return { why, side, edge: q.edge, foe: q.foe, growth: denseDepth({ level, physics }, { ...o, y: feet(o.x, o.z) }) > 0 };
    };
    // (a spot with room for the berserker before one without; then the nearest to where it is wanted)
    const best = (s: Side, want: number, max = Infinity) => spots(s).filter((q) => Math.abs(q.u - want) <= max).sort((p, q) => Number(!p.foe) - Number(!q.foe) || Math.abs(p.u - want) - Math.abs(q.u - want))[0];
    const at = best(first, way, ROW.place.slide);
    if (!at) throw new Error(`no walkable line within ${ROW.place.slide} m of where the trail comes in, (${d.x.toFixed(1)}, ${d.z.toFixed(1)}) on side ${first.name}`);
    list.push(make('where the trail comes in', first, at));
    // … and the middle of two other sides, those with the most room first
    const rest = sides.filter((s) => s !== first).map((s) => ({ s, n: spots(s).length })).sort((p, q) => q.n - p.n);
    for (const { s, n } of rest) if (n && list.length < 3) list.push(make('another side', s, best(s, (s.lo + s.hi) / 2)));
    text.push(`box x ${b.min.x} to ${b.max.x}, z ${b.min.z} to ${b.max.z}, post ${pt(post)} | the trail comes in at (${d.x.toFixed(1)}, ${d.z.toFixed(1)}), side ${first.name} | walkable spots on the other sides: ${rest.map((q) => `${q.s.name} ${q.n}`).join(', ')}`);
    text.push(`he starts no attack on a player more than ${REACH} m out, his blade lands to ${BLADE.toFixed(2)} m from the edge | the player's light blow reaches him at the edge from ${SWORD.toFixed(2)} m${OWN.near > SWORD ? `: NOT from ${OWN.near.toFixed(2)} m, THERE THE DANCER CAN NEVER WIN` : ''}`);
    for (const q of PAIRS) text.push(`pair "${q.name}": ${q.near.toFixed(2)} / ${q.far.toFixed(2)} m, he swings from nearer than ${q.swing.toFixed(3)} m`);
    if (list.length < 3) text.push(`ONLY ${list.length} PLACES: no walkable ground outside the other sides`);
    return (known = { list, text });
  };
  const tell = (k: number, q: Place) => `place ${k + 1} (${q.why}, side ${q.side.name} at (${q.edge.x.toFixed(1)}, ${q.edge.z.toFixed(1)})${q.growth ? ', in thick growth' : ''})`;

  // ---------------------------------------------------------------- 2: the dance
  const dance = (l: Level, pl: Place, pair: Pair, seed: number) => {
    const rng = new Rng(seed * 7919 + 17), { box: b } = him(), sim = world(l), { side, edge } = pl;
    const q = from(side, edge, pair.far + rng.range(-ROW.start.depth, ROW.start.depth), rng.range(-ROW.start.along, ROW.start.along));
    const yaw = yawOf({ x: -side.n.x, y: 0, z: -side.n.z });
    const p = components.createPlayer(sim, { ...l, spawns: { ...l.spawns, player: { ...q, y: feet(q.x, q.z) + 0.01 }, playerYaw: yaw } });
    // 4 hearts that never come back
    const health = (p as unknown as { health: { max: number; hp: number; heal(n: number): void } }).health;
    health.max = health.hp = HEARTS;
    health.heal = () => {};
    components.spawnSome(sim, l, l.spawns.enemies.filter((e) => e.id === ID));
    const m = sim.actors.find((a) => a.id === ID);
    if (!m || !isBerserker(m)) throw new Error(`the berserker ${ID} was not spawned`);
    // (moved after he is spawned: his post stays where the level has it)
    if (pl.foe) Object.assign(m.pos, { ...pl.foe, y: pl.foe.y + 0.01 });
    m.yaw = yawOf({ x: p.pos.x - m.pos.x, y: 0, z: p.pos.z - m.pos.z });
    m.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'boss');

    const r = { hits: 0, turned: 0, blows: 0, reached: 0, steps: 0, inside: 0, drift: 0, beyond: 0, betweenAll: 0, betweenReached: 0 };
    /** attacks he has begun (his second swing's own warning is none) */
    const begun = () => m.stats.rush + m.stats.chop + m.stats.combo;
    let attacks = 0, met = false, sinceAny = 0, sinceMet = 0;
    /** could this strike have touched the player? (near enough for his body; the blade's arc is not asked) */
    const touches = (c: XZ, radius: number) => Math.hypot(Math.max(0, Math.abs(p.pos.x - c.x) - ROW.body.r), Math.max(0, Math.abs(p.pos.z - c.z) - ROW.body.r)) <= radius;
    const meet = () => { if (met) return; met = true; r.reached++; sinceMet = 0; };
    // (his tell begins an attack: there `edgeLoss` goes back to 0)
    sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === ID && begun() > attacks) { attacks = begun(); met = false; sinceAny = 0; } });
    sim.events.on('swipe', (e) => { if (e.ownerId === ID && touches(e.pos, e.radius)) meet(); });
    sim.events.on('land', (e) => { if (e.id === ID && m.debug().action === 'leap' && touches(e.pos, BERSERKER.chop.radius)) meet(); });
    sim.events.on('groundTell', (e) => {
      if (e.ownerId !== ID || e.kind !== 'rushLane' || !e.b || e.halfWidth === undefined) return;
      const dx = e.b.x - e.a.x, dz = e.b.z - e.a.z, len = Math.hypot(dx, dz) || 1, x = p.pos.x - e.a.x, z = p.pos.z - e.a.z, along = (x * dx + z * dz) / len;
      if (along >= 0 && along <= len && Math.abs(x * dz - z * dx) / len <= e.halfWidth) meet();
    });
    sim.events.on('hit', (e) => {
      if (!(e.damage > 0)) return;
      if (e.attackerId === ID && e.targetId === p.id) { r.blows++; meet(); }
      if (e.attackerId !== p.id || e.targetId !== ID) return;
      r.hits++;
      if (offBox(p.pos, b) <= REACH) return;
      r.beyond += e.damage;
      r.betweenAll = Math.max(r.betweenAll, (sinceAny += e.damage));
      r.betweenReached = Math.max(r.betweenReached, (sinceMet += e.damage));
    });
    sim.events.on('deflect', (e) => { if (e.attackerId === p.id && e.targetId === ID) r.turned++; });

    const eye = new GameEye(sim.physics, p, yaw), outOf = (c: XZ) => (c.x - edge.x) * side.n.x + (c.z - edge.z) * side.n.z;
    let last = -Infinity, hearts = HEARTS;
    for (let i = 0; sim.time < SECS && p.alive() && m.alive(); i++) {
      // THE REVIEWER'S SCRIPT, his z = -(m out from the edge)
      const s = senseFor(sim, p, [m], []), near = s.enemies[0] ?? null, out = outOf(p.pos);
      const goal = i % 36 < 18 ? pair.near : pair.far, ahead = from(side, edge, -10);
      const aim = near ? s.chest(near) : { ...ahead, y: p.pos.y + 1 };
      const keys = Math.abs(goal - out) < 0.1 ? [] : [(goal - out) * (outOf(aim) - out) > 0 ? 'forward' : 'back'];
      const swing = !!near && s.dist(near) < 3.5 && s.t - last >= 7 / 60 - 1e-9 && out < pair.swing;
      if (swing) last = s.t;
      sim.step(eye.see(s.aim(aim, keys, swing ? ['attack'] : [])), FIXED_DT);
      hearts = Math.min(hearts, p.hp()); // (what a kill may give him back does not count)
      r.steps++;
      if (within(p.pos, b)) r.inside++;
      r.drift = Math.max(r.drift, Math.abs((p.pos.x - edge.x) * side.t.x + (p.pos.z - edge.z) * side.t.z));
    }
    return { ...r, attacks: begun(), won: p.alive() && !m.alive(), died: !p.alive(), hearts: p.alive() ? hearts : 0, time: sim.time, lost: m.maxHp() - Math.max(0, m.hp()) };
  };
  type Dance = ReturnType<typeof dance>;
  const wins = (r: Dance[]) => r.filter((q) => q.won).length, left = (r: Dance[]) => mean(r.map((q) => q.hearts));
  const log = (name: string, r: Dance[]) => {
    const steps = sum(r.map((q) => q.steps)), inside = sum(r.map((q) => q.inside));
    console.log(`BSK DANCE ${name} | wins ${wins(r)} of ${r.length}, deaths ${r.filter((q) => q.died).length}, neither in ${SECS} s ${r.filter((q) => !q.won && !q.died).length} | hearts left ${left(r).toFixed(2)} | time ${mean(r.map((q) => q.time)).toFixed(1)} s | health he lost ${mean(r.map((q) => q.lost)).toFixed(1)} (hits ${sum(r.map((q) => q.hits))}, turned ${sum(r.map((q) => q.turned))}) | blows of his that landed ${sum(r.map((q) => q.blows))} | attacks he began ${sum(r.map((q) => q.attacks))} | the player inside the box ${inside} steps, ${((100 * inside) / Math.max(1, steps)).toFixed(1)} % | he strayed ${most(r.map((q) => q.drift)).toFixed(1)} m along the edge at most`);
  };
  const logBeyond = (name: string, r: Dance[]) => console.log(`BSK DANCE ${name} | health he lost to hits from more than ${REACH} m outside the box: in a whole run ${most(r.map((q) => q.beyond)).toFixed(1)} at most, ${mean(r.map((q) => q.beyond)).toFixed(1)} on average | between two attacks of his that had the player within reach ${most(r.map((q) => q.betweenReached)).toFixed(1)} at most, between any two ${most(r.map((q) => q.betweenAll)).toFixed(1)} at most (his allowance: ${BERSERKER.edge.maxLoss}) | attacks that had the player within reach ${sum(r.map((q) => q.reached))} of ${sum(r.map((q) => q.attacks))}`);

  // ---------------------------------------------------------------- the rows
  it('the places and the distances', () => {
    const { list, text } = places();
    for (const q of text) console.log(`BSK DANCE places | ${q}`);
    list.forEach((q, k) => console.log(`BSK DANCE ${tell(k, q)} | walkable from ${FROM.toFixed(2)} to ${TO.toFixed(2)} m out | ${q.foe ? `he starts at ${pt(q.foe)}, ${distXZ(q.foe, { ...q.edge, y: 0 }).toFixed(1)} m inside the edge` : 'NO ROOM for him at the edge: he starts at his post'}`));
    expect(list.length, 'no place to dance at').toBeGreaterThan(0);
  }, T);

  for (const k of [0, 1, 2]) for (const pair of PAIRS) it(`place ${k + 1}, ${pair.name} (${pair.near.toFixed(2)} / ${pair.far.toFixed(2)} m): no better with his box than without`, () => {
    const pl = places().list[k];
    if (!pl) { console.log(`BSK DANCE place ${k + 1}, ${pair.name} | NOT RUN: no such place`); return; }
    const name = `${tell(k, pl)}, ${pair.name} ${pair.near.toFixed(2)} / ${pair.far.toFixed(2)} m`;
    const runs = (l: Level) => Array.from({ length: RUNS }, (_, n) => dance(l, pl, pair, 1001 + n));
    const boxed = runs(level), free = runs(unboxed());
    for (const [how, r] of [['WITH the box', boxed], ['WITHOUT the box', free]] as const) { log(`${name}, ${how}`, r); logBeyond(`${name}, ${how}`, r); }
    const figures = `${name}: wins ${wins(boxed)} with the box, ${wins(free)} without; hearts left ${left(boxed).toFixed(2)} with, ${left(free).toFixed(2)} without (${RUNS} runs each)`;
    expect.soft(wins(boxed), `more wins with the box | ${figures}`).toBeLessThanOrEqual(wins(free) + 1);
    expect.soft(left(boxed), `more hearts left with the box | ${figures}`).toBeLessThanOrEqual(left(free) + 0.25 + 1e-9);
  }, T);
});
