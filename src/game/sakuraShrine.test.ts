// THE FORT SHRINE BEHIND THE SAKURA MAZE'S GATE: 1.5 m from the gate's wall (rule: 3) and 4.15 m from the nearest place on the barred side
// (rule: 5, shrineBarriers.ts). The Mechanics Lead allows both by name, because off the path a player would run past it. These proofs take the
// distances' place: where a resume puts him, that it arms from the bridge's side only, that nothing by it is a step or a slot, and its quiet.
// (5: the real player by the shut gate; 6: dry ground, and the river beside it.)
import { describe, expect, it } from 'vitest';
import { BarredGates } from '../core/barredGates';
import type { Actor, EnemySpawn, InputState, Level, Solid } from '../core/contract';
import { BODY_SIZE, CROUCH_HEIGHT, FIXED_DT } from '../core/contract';
import { GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import { angleDiff, norm3, Rng, sub3, yawOf, type Box3, type Vec3 } from '../core/math';
import type { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { ArcherActor } from '../mechanics/archer/archer';
import { BANDIT_AI, H as BANDIT_H, R as BANDIT_R } from '../mechanics/bandit/bandit';
import { GRID, GroundPlanner } from '../mechanics/bandit/groundPath';
import { KING_AI } from '../mechanics/bandit/king';
import { LIEUTENANT } from '../mechanics/bandit/lieutenant';
import { BERSERKER, BERSERKER_AI } from '../mechanics/berserker';
import { STEER } from '../mechanics/enemies/steer';
import { inp } from '../mechanics/player/testkit';
import { canSee } from '../mechanics/shared/perception';
import { chestOf, pickThrowTarget } from '../mechanics/shared/targeting';
import { ARCHER, BANDIT_KING, COMBAT, HEAVY, MOVE, NINJA, RETURN_POSE } from '../mechanics/shared/tuning';
import { buildJourney } from '../world/ascent/journey';
import { KING_WALL, SAKURA_MAZE as S, SAKURA_MAZE_ON } from '../world/journey/sakuraMaze';
import { realPlayer, REST_TICKS } from '../world/realTries.testkit';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { SHRINE } from '../world/shrines';
import { components } from './registry';
import { BossFights, previousShrinePos, resolveResumePose, resumePlayer, resumePoint, resumePointsOf, SHRINE_CHEST, SHRINE_HEAD, SHRINE_RADIUS, ShrineTracker, validReturnPose } from './resume';

const SEEDS = [1, 2, 3], T = { timeout: 600_000 };
/** half his width, his height, a step (the body starts above it, or the next tread would be in the way) */
const R = 0.35, TALL = 1.7, STEP = 0.45;
/** the grid (m) */
const CELL = 0.25;

const levels = new Map<number, Level>();
const journey = (seed: number): Level => {
  const had = levels.get(seed);
  if (had) return had;
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
  SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
  try {
    const level = buildJourney(seed);
    levels.set(seed, level);
    return level;
  } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = was; }
};
const shrineOf = (level: Level) => level.checkpoints.find((c) => c.shrine && c.name === 'Fort shrine')!;
const gateOf = (level: Level) => level.barredGates!.find((g) => g.id === S.gateId)!;
/** the masonry the toll gate stands in: its own, and the King's wall on it and beside it */
const wallsOf = (level: Level): Solid[] => level.solids.filter((s) => s.tag === 'sakura-toll-wall' || s.tag === 'king-wall');

/** The level as main.ts wires its gates: bars and seals in one list. Open: nobody is in the sim, so `restore` lifts every barred gate. */
function world(level: Level, open: boolean): Sim {
  const sim = new Sim(level), barred = new BarredGates(sim, { opened: [] });
  const seals = new GateController(sim, { swing: true, extraSolids: () => barred.solids() });
  barred.composeWith(() => seals.refresh());
  if (open) barred.restore();
  expect(barred.isOpen(S.gateId)).toBe(open);
  return sim;
}
/** the pose a resume at the shrine finds, as the game asks for it: once when it is armed, and again with that pose stored */
function resumePose(level: Level, ph: PhysicsWorld): { pos: Vec3; yaw: number; source: string } {
  const run = { pos: level.spawns.player, yaw: level.spawns.playerYaw }, pt = resumePoint(level, shrineOf(level).id, run), before = previousShrinePos(level, pt.shrineId);
  const armed = resolveResumePose(ph, pt, null, run.pos, before), back = resolveResumePose(ph, pt, armed.pos, run.pos, before);
  return { pos: back.pos, yaw: pt.yaw, source: `${armed.source}, then ${back.source}` };
}

const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
/** metres in plan from a box, and between two */
const boxD = (b: Box3, p: { x: number; z: number }) => Math.hypot(Math.max(b.min.x - p.x, 0, p.x - b.max.x), Math.max(b.min.z - p.z, 0, p.z - b.max.z));
const boxesD = (a: Box3, b: Box3) => Math.hypot(Math.max(a.min.x - b.max.x, 0, b.min.x - a.max.x), Math.max(a.min.z - b.max.z, 0, b.min.z - a.max.z));
const bodyAt = (p: Vec3, h = TALL, from = 0): Box3 => ({ min: { x: p.x - R, y: p.y + from, z: p.z - R }, max: { x: p.x + R, y: p.y + h, z: p.z + R } });
const where = (p: Vec3) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const steps = (a: number, b: number): number[] => Array.from({ length: Math.floor((b - a) / CELL + 1e-6) + 1 }, (_, i) => a + i * CELL);
const some = (list: readonly string[], n = 6) => (list.length ? `${list.length}: ${list.slice(0, n).join('; ')}` : 'none');

describe('1. where he is put back', () => {
  for (const seed of SEEDS)
    for (const open of [false, true])
      it(`seed ${seed}, the gate ${open ? 'open' : 'shut'}: on the ground before the bridge, clear of the gate, looking over the bridge`, T, () => {
        const level = journey(seed), cp = shrineOf(level), sim = world(level, open), ph = sim.physics, c = cp.pos, [bar] = gateOf(level).bar;
        const arms = (pos: Vec3) => new ShrineTracker(resumePointsOf(level), ph).step({ pos, alive: true, grounded: true }, false)?.id === cp.id;
        // (every place he can stand in its reach and its zones, and 20 of them, spread over the whole list)
        const area = [...(cp.activateZones ?? []), { min: { x: c.x - SHRINE_RADIUS, y: 0, z: c.z - SHRINE_RADIUS }, max: { x: c.x + SHRINE_RADIUS, y: 0, z: c.z + SHRINE_RADIUS } }];
        const reach: Vec3[] = [];
        for (const x of steps(Math.min(...area.map((b) => b.min.x)), Math.max(...area.map((b) => b.max.x))))
          for (const z of steps(Math.min(...area.map((b) => b.min.z)), Math.max(...area.map((b) => b.max.z)))) {
            const q = validReturnPose(ph, { x, y: c.y, z });
            if (q && arms(q)) reach.push(q);
          }
        expect(reach.length).toBeGreaterThan(40);
        const from = Array.from({ length: 20 }, (_, k) => reach[Math.floor(((k + 0.5) * reach.length) / 20)]);

        const real = seed === 1 ? realPlayer(sim, { ...c }) : null, faults: string[] = [], seen = new Map<string, number>();
        let [returned, moved, clear] = [0, 0, Infinity];
        sim.events.on('playerReturned', () => returned++);
        for (const q of from) {
          if (real) {
            // (he stands there himself, and arms it)
            real.p.respawn(q, sim.context(emptyInput(), FIXED_DT));
            for (let i = 0; i < 20; i++) sim.step(inp({ yaw: 0 }), FIXED_DT);
            const got = new ShrineTracker(resumePointsOf(level), ph).step({ pos: real.p.pos, alive: real.p.alive(), grounded: real.p.view().grounded }, false);
            if (got?.id !== cp.id) faults.push(`the real player at ${where(real.p.pos)} does not arm it`);
          }
          const { pos, yaw, source } = resumePose(level, ph), at = `${where(pos)} (${source})`, body = bodyAt(pos), g = ph.groundHeight(pos.x, pos.z, pos.y + 0.3);
          seen.set(at, (seen.get(at) ?? 0) + 1);
          // (the bank slopes there, and the highest corner of his feet carries him: up to a hand over the ground at their middle. That he stands and stays, the two seconds below tell)
          if (Math.abs(pos.y - g.y) > 0.15 || g.solid) faults.push(`${at}: not on the ground (${g.solid ? `on ${g.solid.tag} ${g.solid.id}` : `${(pos.y - g.y).toFixed(2)} m over it`})`);
          if (!(body.max.x < bar.min.x)) faults.push(`${at}: not on the bridge's side of the bar`);
          // (in plan, whatever the height; the bar's place counts with the gate open too)
          const near = Math.min(boxesD(body, bar), ...wallsOf(level).map((s) => boxesD(body, s.box)));
          clear = Math.min(clear, near);
          if (near < 0.5) faults.push(`${at}: ${near.toFixed(2)} m clear of the gate (≥ 0.5)`);
          const off = (Math.abs(angleDiff(yaw, -Math.PI / 2)) * 180) / Math.PI;
          if (off > 45) faults.push(`${at}: looks ${off.toFixed(0)}° off the way to the bridge`);
          if (!real) continue;
          resumePlayer(real.p, pos, sim.context(emptyInput(), FIXED_DT));
          for (let i = 0; i < 2 / FIXED_DT; i++) {
            sim.step(inp({ yaw }), FIXED_DT);
            moved = Math.max(moved, Math.hypot(real.p.pos.x - pos.x, real.p.pos.y - pos.y, real.p.pos.z - pos.z));
          }
          if (!real.p.view().grounded) faults.push(`${at}: after 2 s he is not on his feet, at ${where(real.p.pos)}`);
        }
        console.log(`SHRINE 1 seed ${seed}, gate ${open ? 'open' : 'shut'}: armed from 20 of ${reach.length} places, put back to ${[...seen].map(([k, n]) => `${k} × ${n}`).join(', ')}, ${clear.toFixed(2)} m clear of gate and bar${real ? `; in 2 s he moves ${moved.toFixed(3)} m at most, returned ${returned}` : ''}; faults ${some(faults)}`);
        expect(faults).toEqual([]);
        expect(moved).toBeLessThanOrEqual(0.2);
        expect(returned).toBe(0);
      });
});

describe('2. only from this side', () => {
  it.each(SEEDS)('seed %i: from no place on the maze’s side of the shut bar does it arm', (seed) => {
    const level = journey(seed), cp = shrineOf(level), { physics: ph } = world(level, false), c = cp.pos, gate = gateOf(level), [bar] = gate.bar, zones = cp.activateZones ?? [];
    /** the places among these columns where a body has room, upright or crouched, on every floor there; whence it arms */
    const look = (xs: number[], zs: number[]) => {
      const out = { places: 0, near: Infinity, inside: 0, arms: [] as string[] };
      for (const x of xs) for (const z of zs)
        for (let y0 = c.y + 8, k = 0; k < 12; k++) {
          const g = ph.groundHeight(x, z, y0), q = { x, y: g.y, z };
          if (g.y < c.y - 8) break;
          if (!g.solid?.slideTop && (ph.isFree(bodyAt(q, TALL, STEP)) || ph.isFree(bodyAt(q, CROUCH_HEIGHT, STEP)))) {
            out.places++;
            out.near = Math.min(out.near, flat(q, c));
            if (flat(q, c) <= SHRINE_RADIUS) out.inside++;
            if (new ShrineTracker([cp], ph).step({ pos: q, alive: true, grounded: true }, false)) out.arms.push(where(q));
          }
          if (!g.solid) break; // (the terrain: nothing under it)
          y0 = Math.min(g.y, g.solid.box.min.y) - 0.01;
        }
      return out;
    };
    // (the grid, and the places where he leans on the bar, on the masonry and in the gateway's corners: the nearest there are)
    const lean = R + 1e-3, z0 = Math.min(c.z - SHRINE_RADIUS, ...zones.map((b) => b.min.z)) - 1, z1 = Math.max(c.z + SHRINE_RADIUS, ...zones.map((b) => b.max.z)) + 1;
    const zs = [...steps(z0, z1), S.toll.open[0] + lean, S.toll.open[1] - lean], x0 = bar.max.x + lean, x1 = Math.max(c.x + SHRINE_RADIUS, ...zones.map((b) => b.max.x)) + 2;
    const maze = look([...steps(x0, x1), 32 + KING_WALL.thick / 2 + lean, S.toll.x1 + lean], zs), own = look(steps(c.x - 2, bar.min.x - lean), zs);
    console.log(`SHRINE 2 seed ${seed}: maze's side ${maze.places} places, the nearest ${maze.near.toFixed(2)} m off, ${maze.inside} within ${SHRINE_RADIUS} m, arms from ${some(maze.arms)}; the bridge's side for comparison: ${own.places} places, arms from ${own.arms.length}`);
    expect(maze.places).toBeGreaterThan(50);
    expect(own.arms.length).toBeGreaterThan(50);
    expect(maze.arms).toEqual([]);
  }, T.timeout);
});

describe('3. no step to the wall, no slot', () => {
  it.each(SEEDS)('seed %i: every solid top by it is a slide-off top or 8.2 m under the wall’s', (seed) => {
    const level = journey(seed), c = shrineOf(level).pos, walls = wallsOf(level);
    const by = level.solids.filter((s) => boxD(s.box, c) <= 2 + 1e-6), drawn = [...level.decor.filter((d) => flat(d.pos, c) <= 2).map((d) => `${d.tag ?? d.kind} ${d.id}`), ...(level.drawn ?? []).filter((d) => boxD(d.box, c) <= 2).map((d) => `${d.kind} ${d.id}`)];
    /** THE WALL'S TOP at a piece of it: that of the highest piece on it. (The gate's masonry has shoulders at 12.4 under the wall it carries: slide-off, no
     *  top to get over by. Printed apart, for it is the lowest number there is) */
    const topOf = (w: Solid) => Math.max(...walls.filter((q) => boxD(q.box, { x: (w.box.min.x + w.box.max.x) / 2, z: (w.box.min.z + w.box.max.z) / 2 }) === 0).map((q) => q.box.max.y));
    const faults: string[] = [], text = by.map((s) => {
      const name = `${s.tag ?? s.material} ${s.id}, top ${s.box.max.y.toFixed(2)}`;
      if (s.slideTop) return `${name}, slide-off`;
      const near = walls.filter((w) => boxesD(w.box, s.box) <= 8), left = Math.min(...near.map(topOf)) - s.box.max.y, shoulder = Math.min(...near.map((w) => w.box.max.y)) - s.box.max.y;
      if (left < KING_WALL.over) faults.push(`${name}: the wall is only ${left.toFixed(2)} m over it`);
      return `${name}, ${left.toFixed(2)} m under the wall's top (${shoulder.toFixed(2)} under its lowest shoulder)`;
    });
    console.log(`SHRINE 3 seed ${seed}, solids within 2 m: ${text.join(' | ') || 'none'}; drawn only, no solid of their own: ${drawn.join(', ') || 'none'}; faults ${some(faults)}`);
    expect(by.some((s) => s.tag === 'sakura-toll-wall'), 'the gate’s wall is found').toBe(true);
    expect(faults).toEqual([]);
  }, T.timeout);

  it('the real player let go all over the strip between shrine and wall is never held, never put back, and ends on the ground', T, () => {
    const level = journey(1), sim = world(level, false), ph = sim.physics, { p } = realPlayer(sim), c = resumePose(level, ph).pos;
    // (the shrine is where he stands and its lantern: 1 m round both, and on to the wall's face, which stands back beside the gate's masonry)
    const spots = [c, ...level.decor.filter((d) => d.tag === SHRINE.markerTag && flat(d.pos, c) < 4).map((d) => d.pos)], xs = spots.map((q) => q.x), zs = spots.map((q) => q.z);
    const strip = { x0: Math.min(...xs) - 1, x1: 32 - KING_WALL.thick / 2 - R, z0: Math.min(...zs) - 1, z1: Math.max(...zs) + 1 };
    // (by his footprint: on the railing's edge his middle hangs beside it)
    const planks = level.solids.filter((q) => q.tag === 'bridge' || q.tag === 'beam');
    const onBridge = (q: Vec3) => planks.some(({ box: b }) => Math.abs(q.y - b.max.y) < 0.1 && q.x > b.min.x - R && q.x < b.max.x + R && q.z > b.min.z - R && q.z < b.max.z + R);
    const back: string[] = [], faults: string[] = [], WAYS = ['no input', 'sprinting', 'attacking'];
    sim.events.on('playerReturned', (e) => back.push(`${e.reason} to ${where(e.pos)}`));
    let [drops, unplaced, gone, highest, turn] = [0, 0, 0, -Infinity, 0];
    steps(strip.x0, strip.x1).forEach((x, i) => steps(strip.z0, strip.z1).forEach((z, j) => {
      const under = Math.max(...[[0, 0], [R, R], [R, -R], [-R, R], [-R, -R]].map(([a, b]) => ph.groundHeight(x + a * 0.9, z + b * 0.9, c.y + 2.5).y));
      [0.3, 1, 2].forEach((h, n) => {
        const start = { x, y: under + h, z };
        if (!ph.isFree(bodyAt(start, TALL + 0.1))) { unplaced++; return; } // (in the wall)
        // (the ways turn along the grid as well as with the height, so each height gets all three)
        const way = (i + j + n) % 3, yaw = (turn++ % 8) * (Math.PI / 4), what = `${WAYS[way]}${way ? ` ${((yaw * 180) / Math.PI).toFixed(0)}°` : ''} from ${h} m over ${where({ x, y: under, z })}`;
        // (stood at the shrine first; then long enough in the air that no jump off the ground is left to him, and no placement: he falls)
        p.respawn(c, sim.context(emptyInput(), FIXED_DT));
        for (let k = 0; k < 10; k++) sim.step(emptyInput(), FIXED_DT);
        Object.assign(p.pos, start, { y: start.y + 12 });
        for (let k = 0; k < 15; k++) sim.step(emptyInput(), FIXED_DT);
        Object.assign(p.pos, start);
        Object.assign(p.vel, { x: 0, y: 0, z: 0 });
        back.length = 0;
        drops++;
        let spot: Vec3 = start, still = 0, rest = 0, left = false;
        for (let k = 0; k < 240 && rest < 15; k++) {
          const keys = way > 0 && k < 150, tap = k % 18; // (2.5 s, then he lets go and comes to rest)
          sim.step(!keys ? inp({ yaw }) : way === 1 ? inp({ down: ['forward', 'sprint'], held: { sprint: 1 }, yaw }) : inp({ down: tap < 2 ? ['forward', 'attack'] : ['forward'], pressed: tap === 0 ? ['attack'] : [], released: tap === 2 ? ['attack'] : [], yaw }), FIXED_DT);
          const q = p.pos;
          if (back.length) { faults.push(`${what}: put back, ${back[0]}`); break; }
          if (p.body.grounded || Math.hypot(q.x - spot.x, q.y - spot.y, q.z - spot.z) >= 0.03) (spot = { ...q }), (still = 0);
          else if (++still >= REST_TICKS) { faults.push(`${what}: HELD at ${where(q)}, ${p.body.mode}`); break; }
          // (well out of the strip: he got away, and what he does out there, the river's bank for one, is no part of this)
          if (Math.max(strip.x0 - q.x, q.x - strip.x1, strip.z0 - q.z, q.z - strip.z1) > 1.5) {
            left = true;
            // (up the bank or onto the bridge is no climb: only what is no ground to walk on, or high over it)
            const g = ph.groundHeight(q.x, q.z, q.y + 0.3);
            if (q.y > start.y + 0.3 && !onBridge(q) && (g.solid?.slideTop || q.y - g.y > 1.2)) faults.push(`${what}: leaves it higher than he came, at ${where(q)}`);
            break;
          }
          rest = !keys && p.body.grounded ? rest + 1 : 0;
        }
        if (left) { gone++; return; }
        // (on the bridge's deck or its railing he is on the bridge, whatever the river's bed lies under it)
        const over = onBridge(p.pos) ? 0 : p.pos.y - ph.terrainHeight(p.pos.x, p.pos.z);
        highest = Math.max(highest, over);
        if (over > 1.2) faults.push(`${what}: ends ${over.toFixed(2)} m over the ground at ${where(p.pos)}, ${p.body.mode}`);
      });
    }));
    console.log(`SHRINE 3 seed 1, let go over x ${strip.x0.toFixed(2)}…${strip.x1.toFixed(2)}, z ${strip.z0.toFixed(2)}…${strip.z1.toFixed(2)}: ${drops} drops (${unplaced} starts in the wall), ${gone} run out of the strip, the others end ${highest.toFixed(2)} m over the ground at most; faults ${some(faults)}`);
    expect(drops).toBeGreaterThan(200);
    expect(faults).toEqual([]);
  });
});

describe('4. its quiet', () => {
  /** m: enemies whose lines are looked at; at whom throws are tried; who might come by himself */
  const LOOK = 40, THROW = 30, ROUND = 60;
  /** the fort's archer on the gatehouse: what is hers is reported and fails by her name, apart from all others */
  const HER = 115;
  /** TWO LINES ACCEPTED BY NAME (the Mechanics Lead 9ba34a7c), each no nearer than this (m): the archer 113 on the fort's tower and the bandit 116 beyond the bridge. By sakuraShrineQuiet.measure.test.ts
   *  neither grows suspicious in 20 rests of a minute, and roused they give up after 3.1 s without a draw, nobody nearer than 29.7 m. With the 40 m bow that row runs again: then the no-draw zone holds 113 */
  const FAR = new Map([[113, 32], [116, 30]]);
  /** m round the shrine within which she may begin no draw at him */
  const SAFE = 5;
  const cls = (e: EnemySpawn) => e.boss ?? e.class ?? (e.kind === 'shogun' ? 'shogun' : 'blade');
  const MAZE = new Set([...Object.values(S.camps).flatMap((q) => q.ids), S.heavy.id, /* the ford's three */ 109, 110, 111]);
  type Awake = Actor & { notice(c: unknown, at: Vec3, why: string): void };
  const actorOf = (sim: Sim, id: number) => sim.actors.find((a) => a.id === id) as Awake;
  const ground = (ph: PhysicsWorld, x: number, z: number, y: number): Vec3 => ({ x, y: ph.groundHeight(x, z, y + 2.5).y, z });
  /** from the gate to the shrine and on to the bridge's first metre (its deck ends at x 29); round the corner of the gate's masonry */
  const wayBy = (c: Vec3): [number, number][] => [[33, -145], [29.8, -145], [c.x, c.z], [29.6, -145], [28, -145]];

  for (const seed of SEEDS)
    // (the gate opens when its keepers have fallen: with it open they are not there)
    for (const open of [false, true])
      it(`seed ${seed}, the gate ${open ? 'open, its keepers gone' : 'shut'}: nobody has a line to him at the shrine or where he is put back`, T, () => {
        const level = journey(seed), sim = world(level, open), ph = sim.physics, { pos: c, yaw } = resumePose(level, ph), { p } = realPlayer(sim, { ...c });
        for (let i = 0; i < 30; i++) sim.step(inp({ yaw }), FIXED_DT);
        // the shrine itself, and what the first row collects: where a resume puts him, the gate shut and open
        const poses = [...new Map([shrineOf(level).pos, ...[false, true].map((o) => resumePose(level, world(level, o).physics).pos)].map((q) => [where(q), q])).values()];
        // (put in only now, and never stepped: each stands at his post)
        const gone = open ? gateOf(level).only! : [], standsOf = (e: EnemySpawn) => [e.pos, ...(e.patrol ?? [])].filter((q) => flat(q, c) <= LOOK), posts = level.spawns.enemies.filter((e) => !gone.includes(e.id) && standsOf(e).length);
        components.spawnSome(sim, level, posts);
        const ctx = sim.context(emptyInput(), FIXED_DT);
        /** (one who sits gets up: never lower than a standing man's eye) */
        const eyeAt = (a: Actor, at: Vec3): Vec3 => ({ x: at.x, y: at.y + Math.max(a.bounds().max.y - a.pos.y - 0.15, SHRINE.eye), z: at.z });
        const parts = (q: Vec3) => [['chest', { ...q, y: q.y + SHRINE_CHEST }], ['head', { ...q, y: q.y + SHRINE_HEAD }]] as const;

        const lines: string[] = [], sights: string[] = [], hits: string[] = [], hers: string[] = [], archers: string[] = [], throws: string[] = [], her: string[] = [];
        for (const e of posts) {
          const d = flat(e.pos, c), a = actorOf(sim, e.id), name = `${e.id} ${cls(e)} ${d.toFixed(1)} m`, mine = e.id === HER;
          let [lined, merlon] = [false, -Infinity];
          for (const at of standsOf(e)) for (const q of poses) for (const [part, to] of parts(q)) {
            const eye = eyeAt(a, at);
            if (!ph.lineOfSight(eye, to)) continue;
            lined = true;
            // (over her own floor: how high the line passes 1 m before her)
            merlon = Math.max(merlon, eye.y + (to.y - eye.y) / Math.max(1, flat(eye, to)) - at.y);
            (mine ? hers : lines).push(`${name}, from ${where(eye)} to his ${part} at ${where(to)}`);
          }
          if (mine) {
            const eye = eyeAt(a, e.pos), pts = wayBy(c), seen: string[] = [];
            for (let i = 1; i < pts.length; i++) {
              const [[x0, z0], [x1, z1]] = [pts[i - 1], pts[i]], n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / CELL);
              for (let k = 0; k < n; k++) {
                const q = ground(ph, x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n, c.y);
                if (parts(q).some(([, to]) => ph.lineOfSight(eye, to))) seen.push(`${where(q)} ${flat(q, c).toFixed(1)} m from it`);
              }
            }
            her.push(lined ? `a merlon 1 m before her closes every one of her lines from ${merlon.toFixed(2)} m over her floor up` : 'no line to the shrine', `from the gate to the bridge she sees him at ${some(seen, 40)}`);
          }
          if (d <= THROW) {
            // THE OTHER WAY: from his chest to theirs, the crosshair on them; the game's own pick says whether it finds them (up to COMBAT.throwAutoRange)
            const from = p.body.center(), to = chestOf(a), w = norm3(sub3(to, from)), cameraPos = { x: from.x - w.x * 5, y: from.y - w.y * 5 + 0.8, z: from.z - w.z * 5 };
            const picked = pickThrowTarget({ ...ctx, actors: [p, a] }, p, from, { cameraPos, aimDir: norm3(sub3(to, cameraPos)) }) === a, free = ph.lineOfSight(from, to);
            throws.push(`${name} ${free ? 'FREE' : 'no line'}${picked ? ', the game aims at him' : ''}`);
            // (a fault only at one who has a line to him too)
            if (lined && (free || picked)) (mine ? hers : hits).push(`${name}, a throw from the shrine`);
          }
          if (!(a instanceof ArcherActor)) continue;
          // HER OWN SIGHT (archer.ts `perceive`), whichever way she looks: unaware 16 m, 32 on a route she watches; alert 34. (It counts his shins too)
          const watched = (e.watch ?? []).some((q) => flat(q, c) <= ARCHER.watchRadius), unaware = watched ? ARCHER.watchRange : NINJA.visionRange;
          const sees = (range: number) => canSee(ctx, { pos: e.pos, yaw: yawOf(sub3(c, e.pos)) }, p, { range, halfAngleDeg: NINJA.visionHalfAngleDeg, upDeg: NINJA.visionUpDeg, downDeg: ARCHER.visionDownDeg, eyeHeight: NINJA.eyeHeight }).seen;
          const how = sees(unaware) ? `SEES HIM unaware (${unaware} m)` : sees(ARCHER.visionRangeAlert) ? `SEES HIM once alert (${ARCHER.visionRangeAlert} m)` : 'does not see him';
          archers.push(`${name} ${how}${a.inNoDrawZone(ctx, p.pos) ? ', holds her fire there' : ''}`);
          if (how.startsWith('SEES')) (mine ? hers : sights).push(`${name} ${how}`);
        }
        console.log(`SHRINE 4 seed ${seed}, gate ${open ? 'open' : 'shut'}, ${poses.map(where).join(' and ')}: ${posts.length} enemies within ${LOOK} m, lines ${some(lines, 20)} | ${HER}: ${some(hers)}; ${her.join('; ') || 'not there'} | archers: ${archers.join('; ') || 'none'} | a throw (it finds its target up to ${COMBAT.throwAutoRange} m) at: ${throws.join('; ') || 'nobody'}`);
        // (soft: one that fails hides none of the others)
        // (each entry begins with the enemy's number, his class and his distance)
        const other = (l: string) => { const [id, , d] = l.split(' '); return !(Number(d) >= (FAR.get(Number(id)) ?? Infinity)); };
        expect.soft(lines.filter(other), 'a line to him').toEqual([]);
        expect.soft(sights.filter(other), 'an archer’s own sight').toEqual([]);
        expect.soft(hits, 'a free throw from the shrine').toEqual([]);
        expect.soft(hers, `the archer ${HER} on the gatehouse`).toEqual([]);
      });

  it(`the archer ${HER} begins no draw at him within ${SAFE} m of the shrine: 20 walks from the open gate to it and on to the bridge`, T, () => {
    const level = journey(1), c = shrineOf(level).pos, e = level.spawns.enemies.find((q) => q.id === HER)!, draws: number[] = [], faults: string[] = [], woke: Record<string, number> = {};
    let [arrived, zone] = [0, false];
    for (let n = 0; n < 20; n++) {
      // (in every other walk she has been roused before he comes: unaware she might only be looking elsewhere)
      const rng = new Rng(6001 + n), roused = n % 2 === 1, sim = world(level, true), way = wayBy(c).map(([x, z], i): [number, number] => (i === 2 ? [x, z] : [x, z + rng.range(-0.4, 0.4)])), { p } = realPlayer(sim, ground(sim.physics, ...way[0], c.y));
      components.spawnSome(sim, level, [e]);
      const her = actorOf(sim, HER) as Awake & ArcherActor, levels = new Set<string>();
      sim.events.on('enemyTelegraph', (q) => {
        if (q.enemyId !== HER) return;
        const d = flat(p.pos, c);
        draws.push(d);
        if (d <= SAFE) faults.push(`walk ${n}${roused ? ', roused' : ''}: with him at ${where(p.pos)}, ${d.toFixed(1)} m from it`);
      });
      sim.step(inp({ yaw: -Math.PI / 2 }), FIXED_DT);
      if (roused) her.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'boss');
      let k = 1;
      for (let i = 0; i < 20 / FIXED_DT && k < way.length; i++) {
        const [x, z] = way[k];
        if (Math.hypot(x - p.pos.x, z - p.pos.z) < 0.3) { k++; continue; }
        sim.step(inp({ move: { x: 0, y: 0.45 }, yaw: Math.atan2(x - p.pos.x, z - p.pos.z) }), FIXED_DT); // (the stick half way: he walks)
        levels.add(her.awareness());
      }
      if (k === way.length) arrived++;
      zone ||= her.inNoDrawZone(sim.context(emptyInput(), FIXED_DT), c);
      for (const l of levels) woke[l] = (woke[l] ?? 0) + 1;
    }
    console.log(`SHRINE 4 the archer ${HER} and the walker: arrived ${arrived}/20; she was ${Object.entries(woke).map(([l, n]) => `${l} in ${n}`).join(', ')}; draws begun ${draws.length}${draws.length ? `, him ${Math.min(...draws).toFixed(1)} m from the shrine at the nearest` : ''}; the shrine is ${zone ? '' : 'NOT '}in her no-draw zone; within ${SAFE} m ${some(faults)}`);
    expect(arrived).toBe(20);
    expect(faults).toEqual([]);
  });

  /** each one's own body, drop and wading, as his own code plans his ways. (The heavy plans none: his drop is what he climbs over a cell. Nor do blades
   *  and archers, who steer, hop and climb: for them "none" means none on foot) */
  const bodyOf = (e: EnemySpawn): [radius: number, height: number, drop: number, wade?: number] => {
    switch (cls(e)) {
      case 'heavy': return [HEAVY.radius, HEAVY.height, GRID.maxRise];
      case 'lieutenant': return [BANDIT_R, LIEUTENANT.height, BANDIT_AI.maxDrop];
      case 'berserker': return [BERSERKER.radius, BERSERKER.height, BERSERKER_AI.maxDrop, BERSERKER_AI.wade];
      case 'bandit': return [BANDIT_R, BANDIT_H, BANDIT_AI.maxDrop];
      case 'banditKing': return [BANDIT_KING.radius, BANDIT_KING.height, BANDIT_KING.walkMaxDrop, BANDIT_KING.pursuit.wadeDepth];
      default: return [BODY_SIZE.ninja.radius, BODY_SIZE.ninja.height, STEER.maxDrop];
    }
  };
  /** … ending on a floor within half a metre of `to`'s height */
  const wayFor = (ph: PhysicsWorld, e: EnemySpawn, to: Vec3): 'a way' | 'none' | 'not proven' => {
    const r = new GroundPlanner(ph, ...bodyOf(e)).path(e.pos, to, 0.5);
    return Array.isArray(r) ? 'a way' : r === null ? 'none' : 'not proven';
  };

  it.each(SEEDS)('seed %i, the gate shut: no keeper and nobody else of the maze has a way on foot to it', (seed) => {
    const level = journey(seed), ph = world(level, false).physics, c = resumePose(level, ph).pos, ids = gateOf(level).only!, before = ground(ph, S.toll.x1 + 1.5, -145, c.y), text: string[] = [], faults: string[] = [], walkers: string[] = [];
    expect([...ids].sort((a, b) => a - b)).toEqual([112, 2500, 2506]);
    for (const e of level.spawns.enemies) {
      if (!MAZE.has(e.id) && flat(e.pos, c) > ROUND) continue;
      const how = wayFor(ph, e, c), name = `${e.id} ${cls(e)}`;
      // (the King's men are his own fight: listed, no fault)
      if (!MAZE.has(e.id)) { walkers.push(`${name} ${how}`); continue; }
      // (and to the gate's other face: a planner that found no way there either would prove nothing)
      const there = wayFor(ph, e, before);
      text.push(`${name} ${how}${ids.includes(e.id) ? ' (KEEPER)' : ''}, to the gate ${there}`);
      if (how !== 'none') faults.push(`${name}: ${how}`);
      if (e.id === 2506) expect.soft(there, 'the berserker walks to the gate').toBe('a way');
    }
    console.log(`SHRINE 4 seed ${seed}, ways on foot to it: ${text.join('; ')} | beyond the maze, within ${ROUND} m: ${walkers.join('; ') || 'nobody'}; faults ${some(faults)}`);
    expect(text).toHaveLength(MAZE.size);
    expect(faults).toEqual([]);
  }, T.timeout);

  it.each(SEEDS)('seed %i: he stands at it for 20 s, everyone within 60 m alive at his post: nobody is alerted, nobody comes', (seed) => {
    const level = journey(seed), sim = world(level, false), { pos: c, yaw } = resumePose(level, sim.physics), { p } = realPlayer(sim, { ...c });
    components.spawnSome(sim, level, level.spawns.enemies.filter((e) => flat(e.pos, c) <= ROUND));
    const men = sim.actors.filter((a) => a !== p), alerted = new Map<number, string>(), near = new Map<number, number>();
    for (let i = 0; i < 20 / FIXED_DT; i++) {
      sim.step(inp({ yaw }), FIXED_DT);
      for (const a of men) {
        const d = flat(a.pos, p.pos);
        near.set(a.id, Math.min(near.get(a.id) ?? Infinity, d));
        if (a.awareness() === 'alert' && !alerted.has(a.id)) alerted.set(a.id, `${a.id} after ${sim.time.toFixed(1)} s, ${d.toFixed(1)} m off`);
      }
    }
    const came = [...near].filter(([, d]) => d < 10).map(([id, d]) => `${id} to ${d.toFixed(1)} m`), [who, least] = [...near].reduce((a, b) => (b[1] < a[1] ? b : a));
    console.log(`SHRINE 4 seed ${seed}, 20 s at it with ${men.length} enemies round him: alerted ${some([...alerted.values()])}; within 10 m ${some(came)}; the nearest ${who}, ${least.toFixed(1)} m; he has ${p.hp()} of ${p.maxHp()} hearts`);
    expect(men.length).toBeGreaterThan(5);
    expect.soft([...alerted.values()], 'alerted').toEqual([]);
    expect.soft(came, 'within 10 m').toEqual([]);
  }, T.timeout);

  it('the berserker 2506, roused at the shut gate, does nothing to him through it, nor to gate, wall and shrine: 20 tries of 15 s', T, () => {
    const level = journey(1), c = resumePose(level, world(level, false).physics).pos, e = level.spawns.enemies.find((q) => q.id === 2506)!, faults: string[] = [], text: string[] = [];
    const lantern = level.decor.find((d) => d.tag === SHRINE.markerTag && flat(d.pos, c) < 4)!, fixed = () => JSON.stringify([shrineOf(level).pos, lantern.pos, wallsOf(level).map((s) => s.box)]), stood = fixed();
    /** a sim with the gate stepped as main.ts steps it, and him at `at` once he has come to rest. (The palace's gates lift in it, their keepers not being
     *  there: only the solids within 20 m of the shrine are compared) */
    const start = (at: Vec3) => {
      const sim = new Sim(level), barred = new BarredGates(sim, { opened: [] }), seals = new GateController(sim, { swing: true, extraSolids: () => barred.solids() }), { p } = realPlayer(sim, { ...at });
      barred.composeWith(() => seals.refresh());
      components.spawnSome(sim, level, [e]);
      const step = () => { sim.step(inp({ yaw: Math.PI / 2 }), FIXED_DT); barred.step(); };
      const bars = () => JSON.stringify(sim.physics.dynamicSolids().filter((s) => boxD(s.box, c) <= 20).map((s) => [s.id, s.box]));
      return { sim, p, step, bars, speed: () => Math.hypot(p.vel.x, p.vel.y, p.vel.z) };
    };
    // the shrine; the King's wall south of the gate; the gate's masonry on either side. His middle 0.5 m from the face
    const ph = world(level, false).physics, face = (z: number): Vec3 => {
      const y = c.y + 1, hit = ph.raycast({ x: c.x, y, z }, { x: c.x + 6, y, z });
      expect(['king-wall', 'sakura-toll-wall'], `the wall at z ${z}`).toContain(hit?.solid?.tag);
      return ground(ph, hit!.point.x - 0.5, z, c.y);
    };
    let [rushes, all] = [0, 0];
    for (const [name, at] of [['the shrine', c], ['the King’s wall', face(-151.7)], ['the masonry by the shrine', face(-148.2)], ['the masonry beyond the gate', face(-141.8)]] as const) {
      expect(ph.isFree(bodyAt(at, TALL, STEP)), `room at ${where(at)}`).toBe(true);
      let [own, fastest, ran, others, walls] = [0, 0, 0, 0, 0];
      for (let n = 0; n < 5; n++) {
        const w = start(at), { sim, p } = w, what = `${name}, try ${n}`, him = actorOf(sim, e.id), rng = new Rng(8001 + n);
        w.step();
        // (his own post first, then anywhere on the open ground before the gate)
        for (let k = 0; n > 0 && k < 200; k++) {
          const q = ground(sim.physics, rng.range(35.3, 41), rng.range(-148, -142), e.pos.y);
          if (!sim.physics.isFree({ min: { x: q.x - 0.5, y: q.y + STEP, z: q.z - 0.5 }, max: { x: q.x + 0.5, y: q.y + 2, z: q.z + 0.5 } })) continue;
          Object.assign(him.pos, q);
          break;
        }
        // (what his own standing does to his speed: measured before he is roused)
        for (let k = 0; k < 60; k++) { w.step(); if (k >= 30) own = Math.max(own, w.speed()); }
        const feet = { ...p.pos }, hp = p.hp(), bars = w.bars();
        if (!bars.includes(JSON.stringify(gateOf(level).bar[0]))) faults.push(`${what}: the bar is not there to begin with`);
        sim.events.on('hit', (h) => { if (h.targetId === p.id) faults.push(`${what}: HIT by ${h.attackerId}, ${h.kind}`); });
        sim.events.on('enemyTelegraph', (q) => { if (q.enemyId === e.id) { if (q.kind === 'rush') ran++; else others++; } });
        sim.events.on('wallContact', (q) => { if (q.id === e.id) walls++; });
        let [moved, changed] = [0, false];
        for (let k = 0; k < 15 / FIXED_DT; k++) {
          // (awake all the time: he is told again as soon as he has lost him)
          if (him.awareness() !== 'alert') him.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'boss');
          w.step();
          moved = Math.max(moved, Math.hypot(p.pos.x - feet.x, p.pos.y - feet.y, p.pos.z - feet.z));
          fastest = Math.max(fastest, w.speed());
          changed ||= w.bars() !== bars;
        }
        if (moved > 0.05) faults.push(`${what}: he is moved ${moved.toFixed(2)} m`);
        if (p.hp() !== hp) faults.push(`${what}: ${hp} hearts, then ${p.hp()}`);
        if (changed) faults.push(`${what}: the bars change`);
        if (fixed() !== stood) faults.push(`${what}: wall or shrine is not where it was`);
        if (!him.alive()) faults.push(`${what}: the berserker does not live to the end`);
      }
      if (fastest > own + 0.01) faults.push(`${name}: KNOCKED, ${fastest.toFixed(2)} m/s (by himself ${own.toFixed(2)})`);
      rushes += ran;
      all += others;
      text.push(`${name} ${where(at)}: ${ran} rushes, ${others} other attacks, ${walls} times into something hard, his speed ${fastest.toFixed(3)} m/s (by himself ${own.toFixed(3)})`);
    }
    console.log(`SHRINE 4 the berserker at the shut gate, 5 tries each: ${text.join(' | ')}; ${rushes ? `${rushes} rushes in all` : 'HE NEVER RUSHES'}, ${all} other attacks; faults ${some(faults)}`);
    expect(faults).toEqual([]);
  });
});

/** THE HARDEST BLOW IN THE GAME: the Bandit King's charge (king.ts), 14 m/s down his lane and 4 aside, 14.6 in all, and 4.2 up. (The next: the
 *  Dragon Empress's meteor 14, the shogun's thrust 13, the heavy's shove 12; the player's own fire is not thrown at him) */
const BLOW = { flat: Math.hypot(KING_AI.chargeKnockback, 4), up: KING_AI.chargeKnockback * KING_AI.chargeLift };

/** The real player and the game's own tracker, stepped as main.ts does: after each step of the sim, with his feet, on his feet or not, in a boss
 *  fight or not. `side`: 1 the maze's, -1 the bridge's. */
function watcher(level: Level, side: 1 | -1) {
  const sim = world(level, false), ph = sim.physics, { p } = realPlayer(sim), cp = shrineOf(level), [bar] = gateOf(level).bar, fights = new BossFights();
  const out = { near: Infinity, at: '', zone: Infinity, armed: 0, faults: [] as string[] };
  let tracker = new ShrineTracker(resumePointsOf(level), ph), what = '', got = false;
  return {
    sim, ph, p, out,
    /** a new try: a new tracker, so that every try can arm it */
    fresh(name: string, at?: Vec3) {
      (what = name), (got = false);
      tracker = new ShrineTracker(resumePointsOf(level), ph);
      if (at) p.respawn(at, sim.context(emptyInput(), FIXED_DT));
    },
    step(input: InputState = emptyInput()) {
      sim.step(input, FIXED_DT);
      const d = flat(p.pos, cp.pos), fight = fights.inFight(p.pos, level.forts, () => true);
      if (d < out.near) (out.near = d), (out.at = `${where(p.pos)}, ${what}`);
      out.zone = Math.min(out.zone, ...(cp.activateZones ?? []).map((b) => boxD(b, p.pos)));
      if (fight) out.faults.push(`${what}: in a boss fight at ${where(p.pos)}, where nothing arms`);
      // (the King's wall steps out to the east south of the gate, z -157.2: on his side one may run on along it, to x 36.7)
      const [east, west] = p.pos.z < -157.2 ? [38.2, 36.8] : [bar.max.x, bar.min.x];
      if (side > 0 ? p.pos.x < east : p.pos.x > west) out.faults.push(`${what}: through the shut gate, at ${where(p.pos)}`);
      if (tracker.step({ pos: p.pos, alive: p.alive(), grounded: p.view().grounded }, fight)?.id !== cp.id || got) return;
      got = true;
      out.armed++;
      if (side > 0) out.faults.push(`${what}: IT IS HIS, from ${where(p.pos)}, ${d.toFixed(2)} m off`);
    },
  };
}

const KINDS = ['pressed', 'jumping', 'sprinting', 'thrown'] as const;
interface Try { kind: (typeof KINDS)[number]; what: string; from: Vec3; ticks: number; input: (k: number) => InputState; /** struck on this tick, thrown this way (a unit vector) */ blow?: { on: number; x: number; z: number } }

/** Every try on one side of the gate: the other side's are the same, mirrored in the bar. */
function tries(level: Level, ph: PhysicsWorld, side: 1 | -1): { list: Try[]; blocked: string[] } {
  const c = shrineOf(level).pos, [bar] = gateOf(level).bar, face = side > 0 ? bar.max.x : bar.min.x, lean = R + 1e-3, [open0, open1] = S.toll.open, [wall0, wall1] = S.toll.wall;
  const list: Try[] = [], blocked: string[] = [], tenths = (a: number, b: number) => Array.from({ length: Math.floor((b - a) / 0.1 + 1e-6) + 1 }, (_, i) => a + i * 0.1);
  const stand = (x: number, z: number): Vec3 => ({ x, y: ph.groundHeight(x, z, c.y + 2.5).y, z });
  const free = (q: Vec3) => ph.isFree(bodyAt(q, TALL, STEP));
  /** his middle where he leans on whatever bars the way at this z: the bar, or the wall beside it */
  const against = (z: number): number => { let x = face + side * lean; for (let k = 0; k < 60 && !free(stand(x, z)); k++) x += side * 0.05; return x; };
  const add = (t: Omit<Try, 'from'>, x: number, z: number) => { const from = stand(x, z); if (free(from)) list.push({ ...t, from }); else blocked.push(`${t.what} at ${where(from)}`); };
  const to = (-side * Math.PI) / 2; // (toward the bar)
  const z0 = c.z - SHRINE_RADIUS - 1, z1 = wall1 + 1;

  // (a) pressed against bar and wall, every 0.1 m along both, and against the gateway's two cheeks
  for (const z of tenths(z0, z1)) add({ kind: 'pressed', what: `pressed at z ${z.toFixed(1)}`, ticks: 25, input: () => inp({ down: ['forward'], yaw: to }) }, against(z) + side * 0.05, z);
  for (const m of tenths(lean, side > 0 ? S.toll.x1 - face : face - S.toll.x0)) for (const [z, yaw] of [[open0 + lean + 0.05, Math.PI], [open1 - lean - 0.05, 0]]) add({ kind: 'pressed', what: `pressed on the cheek ${m.toFixed(1)} m from the bar`, ticks: 25, input: () => inp({ down: ['forward'], yaw }) }, face + side * m, z);

  // (b) jumping there, single and double, off the wall's foot and with a run-up
  for (const z of [...steps(z0, z1), open0 + lean]) for (const back of [0.05, 1.5]) for (const twice of [false, true]) {
    const up = back > 1 ? 6 : 1, again = twice ? up + 14 : -1;
    add({ kind: 'jumping', what: `${twice ? 'double' : 'single'} jump from ${back} m at z ${z.toFixed(2)}`, ticks: 90, input: (k) => inp({ down: k >= up && k < up + 40 && k !== again - 1 ? ['forward', 'jump'] : ['forward'], pressed: k === up || k === again ? ['jump'] : [], yaw: to }) }, against(z) + side * back, z);
  }

  // (c) sprinting along the bar, the gate's masonry (across the gateway) and the King's wall, both ways, ten runs each, leaning in by 0 … 27°
  for (const [name, a, b] of [['the bar', open0 + lean + 0.05, open1 - lean - 0.05], ['the masonry', wall0 + 0.1, wall1 - 0.1], ['the King’s wall', z0 - 2, wall0 - lean - 0.05]] as const)
    for (const north of [true, false]) for (let n = 0; n < 10; n++) {
      const tilt = (n * 3 * Math.PI) / 180, yaw = north ? -side * tilt : Math.PI + side * tilt, z = north ? a : b;
      add({ kind: 'sprinting', what: `sprint along ${name} to the ${north ? 'north' : 'south'}, ${n * 3}° in`, ticks: 90, input: (k) => inp({ down: ['forward', 'sprint'], pressed: k === 0 ? ['sprint'] : [], held: { sprint: 1 }, yaw }) }, against(z) + side * 0.02, z);
    }

  // (d) thrown by the hardest blow, his body's edge 1, 2 and 3 m from the bar: straight at it, and at its end by the shrine
  for (const off of [1, 2, 3]) for (const z of [open0 + lean + 0.05, -146, -145.5, -145, -144.5, -144, open1 - lean - 0.05]) for (const air of [false, true]) for (const straight of [true, false]) {
    const dx = -side * off, dz = straight ? 0 : open0 + lean - z, l = Math.hypot(dx, dz), on = air ? 14 : 3;
    add({ kind: 'thrown', what: `thrown ${straight ? 'straight' : 'at its near end'} from ${off} m ${air ? 'in the air' : 'on the ground'} at z ${z.toFixed(2)}`, ticks: on + 80, input: (k) => (air && k < on ? inp({ down: ['jump'], pressed: k === 0 ? ['jump'] : [], yaw: to }) : inp({ yaw: to })), blow: { on, x: dx / l, z: dz / l } }, face + side * (lean + off), z);
  }
  return { list, blocked };
}

describe('5. the real player saves on the bridge’s side of the shut gate only', () => {
  it.each(SEEDS)('seed %i: pressed, jumping, sprinting and thrown against it on the maze’s side it is never his; the same on the bridge’s side is', (seed) => {
    const level = journey(seed), [bar] = gateOf(level).bar;
    for (const side of [1, -1] as const) {
      const w = watcher(level, side), { p, ph, out } = w, { list, blocked } = tries(level, ph, side), text: string[] = [], reached = side > 0 ? bar.max.x + R : bar.min.x - R;
      let doubles = 0, top = 0;
      w.sim.events.on('jump', (e) => { if (e.kind === 'double') doubles++; });
      for (const kind of KINDS) {
        const mine = list.filter((t) => t.kind === kind), before = out.armed;
        let [touched, airborne, atBar] = [0, 0, 0];
        for (const t of mine) {
          w.fresh(t.what, t.from);
          for (let k = 0; k < 10; k++) w.step();
          let [touch, flew, bars] = [false, false, false];
          for (let k = 0; k < t.ticks; k++) {
            if (t.blow?.on === k) {
              flew = !p.view().grounded;
              const hit = p.receiveHit({ attackerId: -1, kind: 'enemyRush', damage: 1, knockback: { x: t.blow.x * BLOW.flat, y: BLOW.up, z: t.blow.z * BLOW.flat }, pos: { ...p.pos }, heavy: true }, w.sim.context(emptyInput(), FIXED_DT));
              if (!hit.applied) out.faults.push(`${t.what}: the blow does not land`);
            }
            w.step(t.input(k));
            if (kind === 'jumping') flew ||= !p.view().grounded;
            if (kind === 'sprinting') top = Math.max(top, Math.hypot(p.vel.x, p.vel.z));
            // (3 cm nearer he would be in it)
            touch ||= !!ph.querySolids({ min: { x: p.pos.x - R - 0.03, y: p.pos.y + STEP, z: p.pos.z - R - 0.03 }, max: { x: p.pos.x + R + 0.03, y: p.pos.y + TALL, z: p.pos.z + R + 0.03 } }).length;
            bars ||= Math.abs(p.pos.x - reached) < 0.05;
          }
          touched += +touch;
          airborne += +flew;
          atBar += +bars;
        }
        text.push(`${kind} ${mine.length} (${touched} touch it, ${atBar} the bar${airborne ? `, ${airborne} in the air` : ''}), his after ${out.armed - before}`);
        // (the tries are what they say, or they prove nothing. Soft: the numbers below are printed all the same)
        expect.soft(touched, `${kind}: against bar or wall`).toBeGreaterThan(mine.length * 0.9);
        expect.soft(atBar, `${kind}: against the bar`).toBeGreaterThan(kind === 'thrown' ? mine.length * 0.9 : 10);
        if (kind === 'jumping') expect.soft(airborne).toBeGreaterThan(mine.length * 0.9);
        if (kind === 'thrown') expect.soft(airborne, 'half of them struck in the air').toBe(mine.length / 2);
        if (side < 0) expect.soft(out.armed - before, `${kind}: the same steps on the bridge’s side`).toBeGreaterThan(0);
      }
      console.log(`SHRINE 5 seed ${seed}, the ${side > 0 ? 'maze' : 'bridge'}’s side: ${text.join('; ')}; double jumps ${doubles}, top speed ${top.toFixed(1)} m/s, the blow ${BLOW.flat.toFixed(1)} m/s and ${BLOW.up.toFixed(1)} up; least distance ${out.near.toFixed(3)} m (its reach ${SHRINE_RADIUS}) at ${out.at}; ${out.zone.toFixed(2)} m from its zone; no room to start ${some(blocked)}; faults ${some(out.faults)}`);
      expect(blocked.length).toBeLessThan(list.length * 0.05);
      expect(doubles).toBeGreaterThan(20);
      expect(top).toBeGreaterThan(6);
      expect(out.faults).toEqual([]);
      if (side > 0) {
        expect(out.armed).toBe(0);
        expect(out.near).toBeGreaterThan(SHRINE_RADIUS);
      }
    }
  }, T.timeout);

  it.each(SEEDS)('seed %i: struck by the berserker 2506 himself and driven against the bar, neither', (seed) => {
    const level = journey(seed), [bar] = gateOf(level).bar, e = level.spawns.enemies.find((q) => q.id === 2506)!, text: string[] = [], faults: string[] = [];
    let [driven, near] = [0, Infinity];
    // (before the gate, 4.8 … 5.5 m from his post: his rush needs 4.5, and never crosses the ground 3 m round the shrine)
    for (const [dx, dz] of [[-4.8, 0.3], [-4.8, 0.8], [-5.4, 0.3], [-5.4, 0.8]]) {
      const w = watcher(level, 1), { p, sim, ph, out } = w, x = e.pos.x + dx, z = e.pos.z + dz, yaw = Math.atan2(-dx, -dz), hits: string[] = [];
      w.fresh(`waiting for him at (${x.toFixed(1)}, ${z.toFixed(1)})`, { x, y: ph.groundHeight(x, z, e.pos.y + 1.5).y, z });
      components.spawnSome(sim, level, [e]);
      const him = sim.actors.find((a) => a.id === e.id) as unknown as { notice(c: unknown, at: object, why: string): void };
      sim.events.on('hit', (h) => { if (h.attackerId === e.id && h.targetId === p.id) hits.push(h.kind); });
      w.step(inp({ yaw }));
      him.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'boss');
      let [after, west] = [0, Infinity];
      for (let k = 0; k < 12 / FIXED_DT && after < 2 / FIXED_DT; k++) {
        w.step(inp({ yaw }));
        if (!hits.length) continue;
        after++;
        west = Math.min(west, p.pos.x);
      }
      const at = west < bar.max.x + R + 0.05;
      driven += +at;
      near = Math.min(near, out.near);
      faults.push(...out.faults);
      text.push(`from ${where({ x, y: e.pos.y, z })}: ${hits.join(', ') || 'no hit in 12 s'}${hits.length ? `, ${at ? 'against the bar' : `to x ${west.toFixed(2)}`}` : ''}`);
    }
    console.log(`SHRINE 5 seed ${seed}, the berserker: ${text.join(' | ')}; least distance ${near.toFixed(3)} m (its reach ${SHRINE_RADIUS}); faults ${some(faults)}`);
    expect(driven, 'one real hit drives him against the bar').toBeGreaterThan(0);
    expect(faults).toEqual([]);
    expect(near).toBeGreaterThan(SHRINE_RADIUS);
  }, T.timeout);
});

describe('6. dry ground', () => {
  /** he stands in water there (by the same margin a return pose keeps) */
  const wet = (ph: PhysicsWorld, q: Vec3) => { const w = ph.waterAt(q.x, q.z); return !!w && q.y <= w.surfaceY + RETURN_POSE.dryAbove; };

  it.each(SEEDS)('seed %i: he is put back on level ground 1 m and more from the water, and arms it from dry places only', (seed) => {
    const level = journey(seed), cp = shrineOf(level), c = cp.pos, faults: string[] = [], text: string[] = [];
    for (const open of [false, true]) {
      const ph = world(level, open).physics, { pos } = resumePose(level, ph), body = bodyAt(pos);
      let edge = Infinity;
      for (let x = pos.x - 8; x <= pos.x + 8; x += 0.1) for (let z = pos.z - 8; z <= pos.z + 8; z += 0.1) if (ph.waterAt(x, z)) edge = Math.min(edge, boxD(body, { x, z }));
      const slope = Math.max(...[[0, 0], [R, R], [R, -R], [-R, R], [-R, -R]].map(([a, b]) => (Math.acos(Math.min(1, ph.terrain.normal(pos.x + a, pos.z + b).y)) * 180) / Math.PI));
      text.push(`gate ${open ? 'open' : 'shut'}: put back to ${where(pos)}, his edge ${edge === Infinity ? 'over 7' : edge.toFixed(2)} m from the water, slope ${slope.toFixed(1)}°`);
      if (wet(ph, pos)) faults.push(`${where(pos)}: put back into water`);
      if (edge < 1) faults.push(`${where(pos)}: ${edge.toFixed(2)} m from the water (≥ 1)`);
      // (gentle enough to stand on without sliding: row 1 puts the real player there and he does not move)
      if (slope >= 30) faults.push(`${where(pos)}: on a slope of ${slope.toFixed(1)}° (< 30)`);
    }
    // every place on the bridge's side that arms it, on every floor there: all he can stand at, in water too (a valid RETURN pose is always dry, so
    // those of row 1 would prove nothing)
    const { physics: ph } = world(level, false), [bar] = gateOf(level).bar, zones = cp.activateZones ?? [];
    let [arms, least] = [0, Infinity];
    for (const x of steps(Math.min(c.x - SHRINE_RADIUS, ...zones.map((b) => b.min.x)), bar.min.x - R - 1e-3))
      for (const z of steps(Math.min(c.z - SHRINE_RADIUS, ...zones.map((b) => b.min.z)), Math.max(c.z + SHRINE_RADIUS, ...zones.map((b) => b.max.z))))
        for (let y0 = c.y + 8, k = 0; k < 12; k++) {
          const g = ph.groundHeight(x, z, y0), q = { x, y: g.y, z };
          if (g.y < c.y - 8) break;
          if (!g.solid?.slideTop && (ph.isFree(bodyAt(q, TALL, STEP)) || ph.isFree(bodyAt(q, CROUCH_HEIGHT, STEP))) && new ShrineTracker([cp], ph).step({ pos: q, alive: true, grounded: true }, false)) {
            arms++;
            const w = ph.waterAt(x, z);
            if (w) least = Math.min(least, q.y - w.surfaceY);
            if (wet(ph, q)) faults.push(`${where(q)}: arms it standing in water, ${(w!.surfaceY - q.y).toFixed(2)} m deep`);
          }
          if (!g.solid) break; // (the terrain: nothing under it)
          y0 = Math.min(g.y, g.solid.box.min.y) - 0.01;
        }
    console.log(`SHRINE 6 seed ${seed}: ${text.join('; ')}; it arms from ${arms} places${least === Infinity ? ', none of them over water' : `, the lowest over water ${least.toFixed(2)} m above it`}; faults ${some(faults)}`);
    expect(arms).toBeGreaterThan(50);
    expect(faults).toEqual([]);
  }, T.timeout);

  it.each(SEEDS)('seed %i: how deep the river is beside it; and if it carries him, he comes out on the shrine’s bank', (seed) => {
    const level = journey(seed), c = shrineOf(level).pos, w = watcher(level, -1), { p, ph, sim, out } = w, [bar] = gateOf(level).bar, start = resumePose(level, ph).pos;
    let [deepest, at, wetPlaces, zone] = [0, '', 0, false];
    for (const x of steps(c.x - 8, bar.min.x)) for (const z of steps(c.z - 8, c.z + 8)) {
      const river = flat({ x, z }, c) <= 8 ? ph.waterAt(x, z) : null;
      if (!river) continue;
      wetPlaces++;
      const bed = { x, y: ph.terrainHeight(x, z), z };
      if (river.depth > deepest) (deepest = river.depth), (at = where(bed));
      zone ||= ph.inZone(bodyAt(bed), 'deepWater');
    }
    // (from MOVE.shallowDepth on he swims; a deepWater zone puts him back)
    const deep = deepest >= MOVE.shallowDepth || zone;
    console.log(`SHRINE 6 seed ${seed}, the river within 8 m: ${wetPlaces} wet places, ${deepest.toFixed(2)} m deep at most${at ? `, at ${at}` : ''}, ${zone ? 'a zone puts him back' : 'no zone'}: ${deep ? 'DEEP' : `he wades (he swims from ${MOVE.shallowDepth} m on): no runs needed`}`);
    expect(wetPlaces, 'the river is found').toBeGreaterThan(0);
    if (!deep) return;

    /** the shrine's bank at this z: dry, and no water between there and the shrine's own x */
    const onBank = (q: Vec3) => { for (let x = c.x; x > q.x; x -= 0.1) if (ph.waterAt(x, q.z)) return false; return !wet(ph, q); };
    const faults: string[] = [], ends: string[] = [], back: Vec3[] = [];
    let entered = 0;
    sim.events.on('playerReturned', (e) => back.push({ ...e.pos }));
    for (let n = 0; n < 20; n++) {
      const sprint = n % 2 === 1, yaw = -Math.PI / 2 + ((n - 9.5) * 5 * Math.PI) / 180, what = `${sprint ? 'sprinting' : 'walking'} in at ${((yaw * 180) / Math.PI).toFixed(0)}°`;
      w.fresh(what, start);
      back.length = 0;
      for (let k = 0; k < 10; k++) w.step();
      // (in, until he swims or the game takes him back; he walks at half stick)
      let inside = false;
      for (let k = 0; k < 6 / FIXED_DT && !inside && !back.length; k++) {
        w.step(sprint ? inp({ down: ['forward', 'sprint'], pressed: k === 0 ? ['sprint'] : [], held: { sprint: 1 }, yaw }) : inp({ move: { x: 0, y: 0.4 }, yaw }));
        inside = p.body.mode === 'swim';
      }
      if (!inside && !back.length) { faults.push(`${what}: he never gets into deep water, he is at ${where(p.pos)}`); continue; }
      entered++;
      // (and out again, toward the shrine, with a jump every half second)
      let home = false;
      for (let k = 0; k < 20 / FIXED_DT && !home && !back.length; k++) {
        const tap = k % 30;
        w.step(inp({ down: tap < 15 ? ['forward', 'jump'] : ['forward'], pressed: tap === 0 ? ['jump'] : [], yaw: yawOf(sub3(c, p.pos)) }));
        home = p.view().grounded && onBank(p.pos);
      }
      if (back.length ? !onBank(back[0]) || back[0].x > bar.min.x : !home) faults.push(`${what}: ${back.length ? `the game puts him back to ${where(back[0])}` : `after 20 s he is at ${where(p.pos)}, ${p.body.mode}`}, not on the shrine’s bank`);
      ends.push(`${back.length ? 'put back to' : 'out at'} ${where(back[0] ?? p.pos)}`);
    }
    console.log(`SHRINE 6 seed ${seed}, into the river: ${entered} of 20 get in; ${some(ends, 20)}; faults ${some([...faults, ...out.faults])}`);
    expect([...faults, ...out.faults]).toEqual([]);
    expect(entered).toBe(20);
  }, T.timeout);
});
