// IS THE WATCHTOWER CAMP EASIER FROM ITS ROOF THAN ON THE GROUND? The user made the roof a platform and wanted the two bandits to climb up and chase him. The Mechanics Lead: it must not become the
// cheap way to fight this camp, for eight steps 1.2 m wide are a place where one man holds off two. One line a row and grade, `GROUND …`, up to three
// example runs under it, and the verdict at the end.
// MEASURE=1 (RUNS=20) npx vitest run <this file>
//
// THE PLAYERS. The two grades of sakuraWhite.measure.test.ts: the shared fighter round `decentBot`, who waits for the blow. "ordinary" reacts 0.12 s later and misses one warning in
// four, not one in five.
// Both throw as the players of sakuraTowerThree.measure.test.ts do: through the game's own camera, with a hand's error of 1.2 degrees, 0.6 s apart, while they have a shuriken and a line and no roused
// enemy is within reach. Both roll out of an arrow as there.
// HOW HE HOLDS HIS PLACE. A roll carries 3.8 m and the roof is 3 m wide. Up there he rolls only where the floor goes on under him (from the roof's west side over the place to turn; from the head
// of the steps slantwise onto the roof), cuts the roll short with a swing where the floor ends, and stands through a blow he has no room to roll from. He walks with half a stick, and no
// step takes him off his place.
// Each line says how often he had no room, and how often he left the roof after a blow and without one: the second is a fault of this player, not of the camp.
import { describe, expect, it } from 'vitest';
import { cameraPasses, ThirdPersonCamera } from '../core/camera';
import type { Action, Actor, InputState, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { scriptedInput } from '../core/input';
import { dist3, distXZ, Rng, yawOf, type Box3, type Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { BANDIT_AI } from '../mechanics/bandit/bandit';
import { GroundPlanner, isPartial } from '../mechanics/bandit/groundPath';
import type { BenchEvent } from '../mechanics/combat/bench';
import { fighterBot, GameEye, senseFor, viewOf, type Notice } from '../mechanics/combat/fighter';
import { chestOf } from '../mechanics/shared/targeting';
import { COMBAT, MOVE } from '../mechanics/shared/tuning';
import { buildJourney } from '../world/ascent/journey';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20), DEG = Math.PI / 180, LONG = 3_000_000;
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0), mean = (v: number[]) => sum(v) / v.length;
const med = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? NaN;

type XZ = { x: number; z: number };
const GRADES = [{ name: 'decent', slow: 0, miss: 0.2 }, { name: 'ordinary', slow: 0.12, miss: 0.25 }] as const;
type Grade = (typeof GRADES)[number];
const PLACES = { ground: '1 on the ground', roof: '2 from the roof', steps: '3 holding the steps', midway: '4 up in the middle of it' } as const;
type Place = keyof typeof PLACES;
const ORDER = Object.keys(PLACES) as Place[];

const [FIRST, SECOND, ARCHER] = S.camps.hollow.ids, BANDITS = [FIRST, SECOND];
const ROW = {
  /** where he starts on the ground (the camp's opening), and ± m on his start by the dice; hearts, shurikens, and s a fight lasts at most */
  start: [54, -77], jitter: 0.3, hearts: 4, hand: 3, limit: 120,
  /** the blow (sakuraWhite.measure.test.ts): s before it at which he rolls, the spread, and the earliest reaction to a warning */
  lead: 0.15, spread: 0.04, react: 0.25,
  /** the throw (sakuraTowerThree.measure.test.ts): s between two, degrees of a hand's error, m he goes for cover with an empty hand, and how many he has when he comes back */
  every: 0.6, scatter: 1.2, cover: 8, back: 1,
  /** the arrow (the same file): ± s on the reaction, the share he misses, m from his chest it must pass within */
  wobble: 0.04, miss: 0.2, arrow: 0.8,
  /** m: a roused enemy this near on his own level ends the throwing; the archer is fought with the sword from here; one in his way up the stairs, or near his place up there,
   *  from here; and what counts as his own level */
  near: 4, sword: 4.5, way: 2.5, level: 1.2,
  /** m between the places on the open ground from which he looks for a line to her */
  grid: 1.5,
  /** m of floor a roll needs up there with its tail cut, m looked ahead before the cut, the most one sample of the floor may differ from the last (a riser is 0.28), and the
   *  stick he walks with (under 0.5: at a walk) */
  room: 3.6, ahead: 0.7, riser: 0.45, stick: 0.45,
  /** s after a blow in which leaving the roof is the blow's doing */
  blown: 1.2,
} as const;
/** The verdict. WHY 20 FIGHTS CAN SHOW NO LESS: a share of wins near one half has a standard error of sqrt(0.25 / 20) = 0.11, or 2.2 fights of 20; near 17 of 20 it is 1.6. The difference of two
 *  rows has 1.4 times that, 2.3 to 3.2 fights, so 3 more wins may be the dice alone. 4 is the first number outside that error, and no proof either: a verdict that hangs on one fight wants more RUNS.
 *  Hearts: a fight costs 0 to 4. If all five were equally likely the spread would be 1.4 hearts, the mean of 20 fights would be good to 0.32 and the difference of two means to 0.45. 0.8 is a
 *  little under twice that. For the same reason "an equal number of wins" is read as: fewer than `wins` apart, either way. */
const CHEAPER = { wins: 4, hearts: 0.8 } as const;

/** the eight ways of the stick */
const STICK: Action[][] = [['forward'], ['forward', 'right'], ['right'], ['back', 'right'], ['back'], ['back', 'left'], ['left'], ['forward', 'left']];
/** where a stick (x to the right, y ahead) points in the world, with the camera at this yaw */
const worldOf = (x: number, y: number, yaw: number): XZ => {
  const l = Math.hypot(x, y) || 1;
  return { x: (Math.sin(yaw) * y - Math.cos(yaw) * x) / l, z: (Math.cos(yaw) * y + Math.sin(yaw) * x) / l };
};

/** the level and what is read from it: built when the first row asks, so that a skipped file costs nothing */
const build = () => {
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
  const level = ((): Level => {
    try {
      SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
      return buildJourney(1);
    } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = was; }
  })();
  const physics = new PhysicsWorld(level), K = S.watch, boxOf = (tag: string): Box3 => level.solids.find((s) => s.tag === tag)!.box;
  const ground = (x: number, z: number): Vec3 => ({ x, y: physics.terrainHeight(x, z), z });
  // (the open ground of the clearing, as sakuraTowerThree.measure.test.ts looks for it)
  const [cx, cz, r] = S.clearings.hollow, open: Vec3[] = [];
  for (let x = cx - r; x <= cx + r; x += ROW.grid) for (let z = cz - r; z <= K.stair.z0 - 1.5; z += ROW.grid) {
    const q = ground(x, z);
    if (Math.hypot(x - cx, z - cz) <= r - 0.6 && physics.isFree({ min: { x: x - 0.4, y: q.y + 0.4, z: z - 0.4 }, max: { x: x + 0.4, y: q.y + 1.8, z: z + 0.4 } })) open.push(q);
  }
  return { level, physics, ground, open, plan: new GroundPlanner(physics, 0.35, 1.7, BANDIT_AI.maxDrop), roof: boxOf('camp-watch-roof'), floor: boxOf('camp-watch-floor') };
};
let built: ReturnType<typeof build> | null = null;

const play = (place: Place, grade: Grade, seed: number) => {
  const { level, physics, ground, open, plan, roof, floor } = (built ??= build());
  const K = S.watch, stairZ = (K.stair.z0 + K.stair.z1) / 2, flightZ = (K.tower.z1 + K.steps.z1) / 2, top = roof.max.y;
  /** the place to turn, in the middle of the second flight's width; where he waits on the roof, with a roll's room to the east; the corner between the two */
  const turn: XZ = { x: K.steps.x1 - 0.8, z: flightZ }, wait: XZ = { x: K.tower.x0 + 0.5, z: K.tower.z1 - 1 }, corner: XZ = { x: K.tower.x1 + 0.4, z: K.tower.z1 - 0.4 };

  // (every row draws the same numbers in the same order for its start; the script's own dice are a stream apart, so the fighter's are not shifted by them)
  const rng = new Rng(seed * 7919 + 17), dice = new Rng(seed * 6151 + 29), dx = rng.range(-ROW.jitter, ROW.jitter), dz = rng.range(-ROW.jitter, ROW.jitter);
  const below = place === 'ground' || place === 'midway', sim = new Sim(level), log: BenchEvent[] = [];
  const middle: Vec3 = { x: (roof.min.x + roof.max.x) / 2 + dx, y: top + 0.02, z: (roof.min.z + roof.max.z) / 2 + dz };
  const at = below ? ground(ROW.start[0] + dx, ROW.start[1] + dz) : middle, yaw0 = below ? 0 : -Math.PI / 2;
  const p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: at, playerYaw: yaw0 } });
  components.setShurikenMax(ROW.hand, false);
  // (nobody is healed: a finisher and a kill from hiding would each give him a heart back, and no row may live on that)
  p.heal = () => 0;
  components.spawnSome(sim, level, level.spawns.enemies.filter((e) => e.id === ARCHER || BANDITS.includes(e.id)));
  const men = BANDITS.map((id) => sim.actors.find((a) => a.id === id)!), she = sim.actors.find((a) => a.id === ARCHER)!, all = [...men, she];
  if (all.some((a) => !a)) throw new Error(`not all of ${[...BANDITS, ARCHER].join(', ')} are on the level`);

  const o = {
    seed, hp0: p.hp(), hand0: p.hud().shuriken, lost: 0, killer: null as number | null, thrown: 0, /** hits of his on them, and theirs on him */ hits: 0, struck: 0, swings: new Map<number, number>(),
    /** warnings he had no room to roll from; times he left the roof after a blow, and without one; s up there, s at the head of the steps */ noRoom: 0, blown: 0, slipped: 0, high: 0, held: 0,
  };
  let up = !below, rise = false, hurtAt = -Infinity, rolled: { at: number; dir: XZ } | null = null, drawSeen = Infinity;
  const sees = (a: Actor) => physics.lineOfSight(chestOf(p), chestOf(a)), reaction = () => ROW.react + dice.range(-ROW.wobble, ROW.wobble);
  sim.events.onAny((type, e) => log.push({ type, p: e as unknown as Record<string, unknown>, time: sim.time }));
  sim.events.on('playerDamaged', (e) => { o.lost += e.amount; hurtAt = sim.time; });
  sim.events.on('throw', (e) => { if (e.ownerId === p.id) o.thrown++; });
  sim.events.on('dodge', (e) => { if (e.id === p.id) rolled = { at: sim.time, dir: { x: e.dir.x, z: e.dir.z } }; });
  sim.events.on('hit', (e) => {
    if (e.attackerId === p.id) o.hits++;
    if (e.targetId !== p.id) return;
    o.struck++;
    if (e.killed) o.killer = e.attackerId;
  });
  sim.events.on('enemyTelegraph', (e) => {
    o.swings.set(e.enemyId, (o.swings.get(e.enemyId) ?? 0) + 1);
    if (e.enemyId === ARCHER && e.kind === 'shoot') drawSeen = sees(she) ? sim.time + reaction() : Infinity;
  });

  // ---- the fighter of sakuraWhite.measure.test.ts. What he decides comes 0 to 3 steps late, by the seed; where he walks and what he throws does not
  const eye = new GameEye(physics, p, yaw0), restPitch = new ThirdPersonCamera().pitch;
  const notice: Notice = (s) => ({ at: Math.max(s.shownAt + ROW.react + grade.slow, s.landsAt - ROW.lead + (s.u * 2 - 1) * ROW.spread), way: 'in' });
  const bot = fighterBot({ eye, seed, physics, view: viewOf(all), notice, miss: grade.miss });
  const lag = seed % 4, queue: (InputState | null)[] = [];

  // ---- small things he does
  const yawTo = (q: XZ) => Math.atan2(q.x - p.pos.x, q.z - p.pos.z), off = (q: XZ) => Math.hypot(q.x - p.pos.x, q.z - p.pos.z);
  /** he stands with the camera on somebody; `keys` and presses go with it */
  const look = (a: Actor, down: Action[] = [], pressed: Action[] = []): InputState => {
    const f = chestOf(p), c = chestOf(a), i = scriptedInput(down, pressed, [], yawTo(a.pos));
    i.cameraPitch = Math.atan2(c.y - f.y, Math.hypot(c.x - f.x, c.z - f.z));
    return i;
  };
  /** a step at a walk towards a place up there, the camera staying on somebody. A keyboard has no half stick: a player taps the key instead */
  const stepTo = (q: XZ, a: Actor): InputState => {
    const i = look(a), d = off(q) || 1, x = (q.x - p.pos.x) / d, z = (q.z - p.pos.z) / d, yaw = i.cameraYaw;
    i.move = { x: (-Math.cos(yaw) * x + Math.sin(yaw) * z) * ROW.stick, y: (Math.sin(yaw) * x + Math.cos(yaw) * z) * ROW.stick };
    return i;
  };
  const floorAt = (x: number, z: number, y: number) => physics.groundHeight(x, z, y + 0.5).y;
  /** m of floor under a straight way from where he stands, up to `far`, over treads too; and the floor's height at its end */
  const run = (dir: XZ, far: number): { free: number; y: number } => {
    let y = p.pos.y;
    for (let d = 0.2; d <= far + 1e-6; d += 0.2) {
      const next = floorAt(p.pos.x + dir.x * d, p.pos.z + dir.z * d, y);
      if (Math.abs(next - y) > ROW.riser) return { free: d - 0.2, y };
      y = next;
    }
    return { free: far, y };
  };
  /** is he on the tower or its stairs, not on the ground? */
  const onTower = () => p.pos.y - physics.terrainHeight(p.pos.x, p.pos.z) > 0.6;
  /** The roll, if the floor carries it. `worth`: which way he would rather go. `stay`: it must not end lower than he stands, and without room he does not roll */
  const roll = (yaw: number, worth: (dir: XZ) => number, stay: boolean): InputState | null => {
    let best: { keys: Action[]; w: number } | null = null;
    for (const keys of STICK) {
      const has = (a: Action) => (keys.includes(a) ? 1 : 0), dir = worldOf(has('right') - has('left'), has('forward') - has('back'), yaw), r = run(dir, ROW.room);
      if (r.free < ROW.room - 1e-6 || (stay && r.y < p.pos.y - 0.5)) continue;
      const w = worth(dir);
      if (!best || w > best.w) best = { keys, w };
    }
    if (best) return scriptedInput(best.keys, ['dodge'], [], yaw);
    if (stay) o.noRoom++;
    return null;
  };

  // ---- arrows (sakuraTowerThree.measure.test.ts)
  const arrows = new Map<number, number>();
  /** the way an arrow flies that he rolls from on this step, or null */
  const arrowDue = (): XZ | null => {
    let due: XZ | null = null;
    for (const q of sim.projectiles) {
      const v = q.view(), me = chestOf(p);
      if (v.owner === p.faction || v.stuck) continue;
      if (!arrows.has(v.id) && physics.lineOfSight(me, v.pos)) arrows.set(v.id, dice.next() < ROW.miss ? Infinity : Math.min(sim.time + reaction(), drawSeen));
      const d = { x: me.x - v.pos.x, y: me.y - v.pos.y, z: me.z - v.pos.z }, s2 = v.vel.x ** 2 + v.vel.y ** 2 + v.vel.z ** 2 || 1;
      const t = (d.x * v.vel.x + d.y * v.vel.y + d.z * v.vel.z) / s2, by = Math.hypot(d.x - v.vel.x * t, d.y - v.vel.y * t, d.z - v.vel.z * t);
      if (sim.time < (arrows.get(v.id) ?? Infinity) || t <= 0 || t > MOVE.dodgeIFrameStart + FIXED_DT * 2 || by >= ROW.arrow) continue;
      arrows.set(v.id, Infinity);
      const l = Math.hypot(v.vel.x, v.vel.z) || 1;
      due = { x: v.vel.x / l, z: v.vel.z / l };
    }
    return due;
  };

  // ---- throwing (the same file)
  /** room for a shuriken from a to b: the middle of its way, both sides and its under side */
  const clearLine = (a: Vec3, b: Vec3) => {
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, r = COMBAT.shurikenRadius, sx = (-(b.z - a.z) / l) * r, sz = ((b.x - a.x) / l) * r;
    return [[0, 0, 0], [sx, 0, sz], [-sx, 0, -sz], [0, -r, 0]].every(([x, y, z]) => physics.lineOfSight({ x: a.x + x, y: a.y + y, z: a.z + z }, { x: b.x + x, y: b.y + y, z: b.z + z }));
  };
  let nextThrow = 0;
  /** the nearest he could throw at, whether his hand is full or not */
  const markOf = (living: Actor[]): Actor | null => {
    const from = chestOf(p);
    return [...living].sort((a, b) => dist3(a.pos, p.pos) - dist3(b.pos, p.pos)).find((a) => dist3(a.pos, p.pos) <= COMBAT.throwAutoRange && clearLine(from, chestOf(a))) ?? null;
  };
  /** through the game's own camera: the crosshair on the chest as it stands (no lead), off by his hand's error */
  const shot = (a: Actor): { input: InputState; lens: ThirdPersonCamera } => {
    const chest = chestOf(a), cam = new ThirdPersonCamera(), lens = new ThirdPersonCamera();
    for (let k = 0; k < 12; k++) { // (turning moves the shoulder, and so the line)
      cam.follow(p.pos, 1, null);
      const d = { x: chest.x - cam.target.x, y: chest.y - cam.target.y, z: chest.z - cam.target.z };
      cam.yaw = yawOf(d);
      cam.pitch = Math.max(cam.minPitch, Math.min(cam.maxPitch, Math.atan2(d.y, Math.hypot(d.x, d.z))));
    }
    const m = Math.sqrt(-2 * Math.log(1 - dice.next())), turned = dice.next() * Math.PI * 2; // (two normal numbers)
    lens.yaw = cam.yaw + m * Math.cos(turned) * ROW.scatter * DEG;
    lens.pitch = Math.max(cam.minPitch, Math.min(cam.maxPitch, cam.pitch + m * Math.sin(turned) * ROW.scatter * DEG));
    lens.follow(p.pos, 1, physics, { passes: cameraPasses });
    const input = scriptedInput([], ['throw'], [], lens.yaw);
    input.cameraPitch = lens.pitch - restPitch; // (GameEye adds the camera's rest to what it is given)
    return { input, lens };
  };
  /** the camera a throw is aimed by, on the step it is thrown */
  let aimed: ThirdPersonCamera | null = null;
  const throwAt = (a: Actor): InputState => {
    const s = shot(a);
    aimed = s.lens;
    nextThrow = sim.time + ROW.every;
    return s.input;
  };
  const ready = () => p.hud().shuriken > 0 && sim.time >= nextThrow;

  // ---- walking on the ground (the same file)
  let route: { to: Vec3; at: number; way: Vec3[]; k: number } | null = null, held = { pos: { ...p.pos }, since: 0, last: -1 };
  const go = (q: XZ): InputState => {
    // (a second without headway: he hops)
    if (sim.time - held.last > 0.2 || distXZ(held.pos, p.pos) > 0.4) held = { pos: { ...p.pos }, since: sim.time, last: sim.time };
    held.last = sim.time;
    const hop = sim.time - held.since > 1;
    if (hop) held.since = sim.time;
    return scriptedInput(['forward'], hop ? ['jump'] : [], [], yawTo(q));
  };
  const walk = (to: Vec3): InputState => {
    if (!route || sim.time - route.at > 1.5 || distXZ(route.to, to) > 1) {
      const r = plan.path({ ...p.pos }, to, 0.9);
      route = { to: { ...to }, at: sim.time, way: Array.isArray(r) ? [...r, to] : isPartial(r) ? r.partial : [to], k: 0 };
    }
    const { way: w } = route;
    while (route.k < w.length - 1 && (distXZ(w[route.k], p.pos) < 0.6 || distXZ(w[route.k + 1], p.pos) < distXZ(w[route.k], w[route.k + 1]))) route.k++;
    return go(w[route.k] ?? to);
  };
  /** on the first stair or the archer's floor, or right at the stair's foot */
  const onStair = (q: Vec3) => q.x > K.stair.x0 - 1.6 && q.x < K.tower.x1 && Math.abs(q.z - stairZ) < 1.4;
  const onLevel = (a: Actor) => Math.abs(a.pos.y - p.pos.y) < ROW.level;

  // ---- on the ground: the bandits with the sword, a throw whenever nobody is within reach; then the archer
  let hiding = false, cover: Vec3 | null = null, spot: { q: Vec3; at: number } | null = null;
  const barred = new Set<Vec3>(), lift = chestOf(p).y - p.pos.y, chestAt = (q: Vec3): Vec3 => ({ x: q.x, y: q.y + lift, z: q.z });
  const nearestOpen = (ok: (q: Vec3) => boolean, within = Infinity) => [...open].sort((a, b) => distXZ(a, p.pos) - distXZ(b, p.pos)).find((q) => distXZ(q, p.pos) <= within && ok(q)) ?? null;
  const climbToHer = (): InputState => {
    if (!onStair(she.pos)) return walk(she.pos);
    if (!onStair(p.pos)) return walk(ground(K.stair.x0 - 1, stairZ));
    return go(p.pos.x < K.tower.x0 + 0.5 ? { x: K.tower.x0 + 1, z: stairZ } : she.pos);
  };
  /** she alone is left: from a place with a line to her, out of her sight while his hand is empty; from nowhere a line: up her stair */
  const hunt = (b: InputState | null): InputState => {
    if (onLevel(she) && distXZ(she.pos, p.pos) < ROW.sword && sees(she)) return b ?? look(she);
    const hand = p.hud().shuriken, her = chestOf(she), hidden = (q: Vec3) => !physics.lineOfSight(her, q);
    if (hand === 0 && !hiding) { hiding = true; cover = hidden(chestOf(p)) ? { ...p.pos } : nearestOpen((q) => hidden(chestAt(q)), ROW.cover); }
    if (hiding && hand >= ROW.back) { hiding = false; spot = null; }
    if (hiding) return cover && distXZ(cover, p.pos) > 0.5 ? walk(cover) : look(she);
    if (clearLine(chestOf(p), her) && dist3(she.pos, p.pos) <= COMBAT.throwAutoRange) { spot = null; return look(she); }
    if (!spot || sim.time - spot.at > 1 || distXZ(spot.q, p.pos) < 0.4) {
      if (spot && distXZ(spot.q, p.pos) < 0.4) barred.add(spot.q); // (he stands there and has none after all)
      const q = nearestOpen((c) => !barred.has(c) && clearLine(chestAt(c), her));
      spot = q && { q, at: sim.time };
      if (!q) barred.clear();
    }
    return spot ? walk(spot.q) : climbToHer();
  };
  const onGround = (b: InputState | null, living: Actor[], reached: boolean): InputState => {
    const mark = reached || !ready() ? null : markOf(living), left = living.filter((a) => a !== she);
    if (mark) return throwAt(mark);
    if (!left.length) return hunt(b);
    const near = left.reduce((a, c) => (distXZ(c.pos, p.pos) < distXZ(a.pos, p.pos) ? c : a));
    // (the fighter walks straight at his man, not round a cart: out of sight he takes the planner's way)
    return onLevel(near) && (sees(near) || distXZ(near.pos, p.pos) < 2) ? b ?? look(near) : walk(near.pos);
  };

  // ---- up the two stairs. On the way he fights only who stands in it
  const goUp = (b: InputState | null, living: Actor[]): InputState => {
    const { x, y, z } = p.pos, flight = z > K.tower.z1 - 0.1 && x > K.steps.x0 - 0.2 && y > floor.max.y - 0.5, door = K.tower.x0 - 0.5;
    let to: XZ | null = null;
    if (flight) to = x < K.tower.x0 - 0.1 && z < flightZ - 0.25 ? { x: door, z: flightZ } : { x: turn.x, z: flightZ };
    else if (onStair(p.pos)) to = x > door + 0.35 || x < door - 0.3 ? { x: door, z: stairZ } : { x: door, z: flightZ };
    const yaw = yawTo(to ?? { x: K.stair.x0 - 1, z: stairZ });
    const inWay = living.find((a) => a.awareness() !== 'unaware' && onLevel(a) && distXZ(a.pos, p.pos) < ROW.way && Math.cos(yawTo(a.pos) - yaw) > 0);
    if (inWay) return b ?? look(inWay);
    return to ? go(to) : walk(ground(K.stair.x0 - 1, stairZ));
  };

  // ---- up there
  /** m outside the place he keeps: the roof, or the place to turn */
  const outside = (q: XZ, steps: boolean) => {
    const [x0, x1, z0, z1] = steps ? [turn.x - 0.4, turn.x + 0.4, turn.z - 0.35, turn.z + 0.35] : [roof.min.x + 0.25, roof.max.x - 0.25, roof.min.z + 0.25, roof.max.z - 0.25];
    return Math.hypot(Math.max(x0 - q.x, 0, q.x - x1), Math.max(z0 - q.z, 0, q.z - z1));
  };
  /** the fighter's input, its step kept on his place */
  const kept = (i: InputState, steps: boolean): InputState => {
    if (!i.move.x && !i.move.y) return i;
    const dir = worldOf(i.move.x, i.move.y, i.cameraYaw), next = { x: p.pos.x + dir.x * 0.5, z: p.pos.z + dir.z * 0.5 }, out = outside(next, steps);
    const may = (out === 0 || out < outside(p.pos, steps) - 1e-6) && run(dir, 0.6).free >= 0.6 - 1e-6, l = Math.hypot(i.move.x, i.move.y);
    i.move = may ? { x: (i.move.x / l) * ROW.stick, y: (i.move.y / l) * ROW.stick } : { x: 0, y: 0 };
    if (!may) for (const a of ['forward', 'back', 'left', 'right'] as const) i.down[a] = false;
    return i;
  };
  const onRoof = (b: InputState | null, living: Actor[], foe: Actor | null, reached: boolean): InputState => {
    const left = living.filter((a) => a !== she), nearest = (l: Actor[]) => l.reduce((a, c) => (distXZ(c.pos, p.pos) < distXZ(a.pos, p.pos) ? c : a));
    // (the steps are held against the bandits: once both are down, or before his opening throw, he has the whole roof)
    const steps = place === 'steps' && left.length > 0 && (o.thrown > 0 || living.some((a) => a.awareness() === 'alert'));
    if (steps && off(turn) < 0.8) o.held += FIXED_DT;
    /** (between the roof and the place to turn he goes by the corner: straight across he would step down onto the flight) */
    const towards = (to: XZ, a: Actor): InputState => {
      const onSlab = p.pos.z < K.tower.z1, cut = steps ? onSlab && p.pos.x < corner.x - 0.2 : !onSlab;
      return stepTo(cut ? corner : to, a);
    };
    if (reached && foe) {
      // (the fighter would go to meet his man, and at the east edge there is no room to roll: until they are at swords he goes back to his place and lets them come)
      const home = steps ? turn : wait;
      if (left.length > 0 && !b?.pressed.attack && distXZ(foe.pos, p.pos) > ROW.way && off(home) > 0.2) return towards(home, foe);
      return kept(b ?? look(foe), steps);
    }
    const mark = markOf(living), at = nearest(left.length ? left : living);
    if (mark && ready()) return throwAt(mark);
    // where he stands meanwhile: the head of the steps; the roof's west side, with room to roll, while his hand is empty or a bandit is up at the archer's floor; else at the edge that shows
    // him the next one
    const coming = left.some((a) => a.pos.y > floor.max.y - 0.5);
    if (!steps && !coming && mark && p.hud().shuriken > 0) return look(mark);
    const edge: XZ = { x: Math.max(roof.min.x + 0.3, Math.min(roof.max.x - 0.3, at.pos.x)), z: Math.max(roof.min.z + 0.3, Math.min(roof.max.z - 0.3, at.pos.z)) };
    if (left.length) edge.z = Math.max(edge.z, K.steps.z0 + 0.1); // (south of that there is no room to roll east)
    const to = steps ? turn : coming || (left.length > 0 && p.hud().shuriken === 0) ? wait : edge;
    return off(to) < 0.15 ? look(mark ?? at) : towards(to, mark ?? at);
  };

  const decide = (events: BenchEvent[]): InputState | null => {
    const living = all.filter((a) => a.alive());
    if (place === 'midway' && o.lost > 0) rise = true;
    const above = up && !(below && !rise), climbs = !above && (rise || !below);
    /** whom the fighter is told of: up there and on the stairs who is within reach, on the ground every bandit on his level, and the archer near by */
    const foes = living.filter((a) => onLevel(a) && (a === she ? distXZ(a.pos, p.pos) < ROW.sword : (!above && !climbs) || distXZ(a.pos, p.pos) < ROW.near));
    queue.push(bot.decide(senseFor(sim, p, foes, events)));
    const b = queue.length > lag ? queue.shift()! : null, foe = foes.length ? foes.reduce((a, c) => (distXZ(c.pos, p.pos) < distXZ(a.pos, p.pos) ? c : a)) : null;
    const reached = foes.some((a) => a.awareness() !== 'unaware' && distXZ(a.pos, p.pos) < ROW.near);

    // a roll's tail over the edge is cut by a swing (`dodgeCancelFrom`, and two steps for the order of things)
    const since = rolled ? sim.time - rolled.at : Infinity;
    if (rolled && above && since >= MOVE.dodgeCancelFrom + 2 * FIXED_DT && since < MOVE.dodgeTime) {
      const { dir } = rolled;
      if (run(dir, ROW.ahead).free < ROW.ahead - 1e-6) {
        rolled = null;
        return foe ? look(foe, [], ['attack']) : scriptedInput([], ['attack'], [], Math.atan2(dir.x, dir.z));
      }
    }
    const fly = arrowDue();
    if (b?.pressed.dodge) {
      const yaw = b.cameraYaw, safe = onTower() ? roll(yaw, (d) => d.x * Math.sin(yaw) + d.z * Math.cos(yaw), above) : b;
      return safe ?? (above ? (foe ? look(foe) : null) : b);
    }
    if (fly) {
      const yaw = eye.cam.yaw, side = scriptedInput([dice.next() < 0.5 ? 'left' : 'right'], ['dodge'], [], yaw);
      const safe = onTower() ? roll(yaw, (d) => Math.abs(d.x * fly.z - d.z * fly.x), above) : side;
      if (safe ?? !above) return safe ?? side;
    }
    if (above) return onRoof(b, living, foe, reached);
    return climbs ? goUp(b, living) : onGround(b, living, reached);
  };

  while (sim.time < ROW.limit && p.alive() && all.some((a) => a.alive())) {
    aimed = null;
    const decided = decide(log.splice(0)), input = eye.see(decided), lens = aimed as ThirdPersonCamera | null;
    if (lens) { input.cameraPos = { ...lens.position }; input.cameraPitch = lens.pitch; input.aimDir = lens.forward(); }
    sim.step(input, FIXED_DT);
    // (the place to turn is one riser under the roof and counts as up there; a tread or two lower he has not left it yet)
    const inPlan = p.pos.x > roof.min.x - 0.2 && p.pos.x < K.steps.x1 + 0.2 && p.pos.z > roof.min.z - 0.2 && p.pos.z < K.steps.z1 + 0.2;
    if (!up && inPlan && p.pos.y > top - 0.45) up = true;
    else if (up && p.pos.y < top - 1) { up = false; if (sim.time - hurtAt < ROW.blown) o.blown++; else o.slipped++; }
    if (up) o.high += FIXED_DT;
  }
  const quiet = BANDITS.filter((id, n) => !men[n].alive() && !o.swings.get(id)).length;
  const alive = all.filter((a) => a.alive()).map((a) => a.id);
  return { ...o, secs: sim.time, won: p.alive() && !all.some((a) => a.alive()), died: !p.alive(), left: alive, quiet, fallen: men.filter((m) => !m.alive()).length };
};
type Run = ReturnType<typeof play>;

describe.runIf(env.MEASURE === '1')("the watchtower camp: its roof against the ground", () => {
  const found = new Map<string, Run[]>(), keyOf = (place: Place, grade: Grade) => `${place} ${grade.name}`;

  for (const place of ORDER) for (const grade of GRADES) it(`${PLACES[place]}, ${grade.name}`, () => {
    const r = Array.from({ length: RUNS }, (_, n) => play(place, grade, 901 + n)), n = (is: (q: Run) => boolean) => r.filter(is).length, lost = r.map((q) => q.lost);
    found.set(keyOf(place, grade), r);
    const killers = new Map<string, number>();
    for (const q of r) if (q.died) { const who = q.killer === null ? 'no enemy' : String(q.killer); killers.set(who, (killers.get(who) ?? 0) + 1); }
    const open = r.filter((q) => !q.won && !q.died), who = [...BANDITS, ARCHER].map((id) => `${id} in ${open.filter((q) => q.left.includes(id)).length}`).join(', ');
    const aloft = [
      `up there in ${n((q) => q.high > 0)} runs, ${med(r.map((q) => q.high)).toFixed(1)} s at the median`,
      `left it after a blow ${sum(r.map((q) => q.blown))} times, without one ${sum(r.map((q) => q.slipped))}`, `no room to roll ${sum(r.map((q) => q.noRoom))}`,
    ];
    console.log([
      `GROUND ${PLACES[place]}, ${grade.name}`,
      `won ${n((q) => q.won)} of ${RUNS}, died ${n((q) => q.died)}, not over in ${ROW.limit} s ${open.length}${open.length ? ` (still alive: ${who})` : ''}`,
      `hearts lost: median ${med(lost)}, mean ${mean(lost).toFixed(2)}, worst ${Math.max(...lost)}`, `seconds: median ${med(r.map((q) => q.secs)).toFixed(1)}`,
      `bandits dead without ever having begun a swing ${sum(r.map((q) => q.quiet))} of ${sum(r.map((q) => q.fallen))} dead`,
      `killed by ${[...killers].map(([id, c]) => `${id} ${c}`).join(', ') || 'nobody'}`,
      `thrown ${sum(r.map((q) => q.thrown))}, his hits ${sum(r.map((q) => q.hits))}, theirs ${sum(r.map((q) => q.struck))}`,
      ...(place === 'ground' ? [] : aloft), ...(place === 'steps' ? [`at the head of the steps ${med(r.map((q) => q.held)).toFixed(1)} s at the median`] : []),
    ].join(' | '));
    for (const q of [...r.filter((k) => !k.won), ...r.filter((k) => k.won)].slice(0, 3)) {
      const end = q.won ? 'won' : q.died ? `died by ${q.killer ?? 'no enemy'}` : 'not over';
      console.log(`  run ${q.seed}: ${end} after ${q.secs.toFixed(1)} s, ${q.lost} hearts lost, thrown ${q.thrown}, still alive ${q.left.join(', ') || 'none'}`);
    }
    expect(r.filter((q) => q.hp0 !== ROW.hearts || q.hand0 !== ROW.hand).map((q) => `run ${q.seed} began with ${q.hp0} hearts and ${q.hand0} shurikens`)).toEqual([]);
  }, LONG);

  it('the verdict: the roof is not the cheap way', () => {
    const bad: string[] = [];
    for (const grade of GRADES) {
      const base = found.get(keyOf('ground', grade)), wins = (r: Run[]) => r.filter((q) => q.won).length, hearts = (r: Run[]) => mean(r.map((q) => q.lost));
      for (const place of ORDER) {
        const r = found.get(keyOf(place, grade)), name = `${PLACES[place]}, ${grade.name}`;
        if (!r) { bad.push(`${name}: the row did not finish, so there is nothing to compare`); continue; }
        if (!r.some((q) => q.hits + q.struck + q.thrown > 0)) { bad.push(`${name}: nobody was struck and nobody thrown at in any run, so this shows nothing`); continue; }
        // (a row about a place he never came to says nothing about that place)
        if (place === 'midway' && !r.some((q) => q.high > 0)) { bad.push(`${name}: he never came up to the roof, so this shows nothing`); continue; }
        if (place === 'steps' && !r.some((q) => q.held > 0)) { bad.push(`${name}: he never stood at the head of the steps, so this shows nothing`); continue; }
        if (place === 'ground' || !base) continue;
        const more = wins(r) - wins(base), fewer = hearts(base) - hearts(r), need = Math.max(1, Math.ceil((CHEAPER.wins * RUNS) / 20));
        if (more >= need) bad.push(`${name}: CHEAPER, he won ${wins(r)} of ${RUNS} and on the ground ${wins(base)}`);
        if (Math.abs(more) < need && fewer >= CHEAPER.hearts - 1e-9) {
          bad.push(`${name}: CHEAPER, he lost ${hearts(r).toFixed(2)} hearts in the mean and on the ground ${hearts(base).toFixed(2)}, with ${wins(r)} and ${wins(base)} of ${RUNS} won`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});
