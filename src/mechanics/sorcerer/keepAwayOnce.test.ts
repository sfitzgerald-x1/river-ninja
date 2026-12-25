// THE SAME WAY, WITH AND WITHOUT THE SHORTCUTS. `takeWay` asks what lies round him once for all 16 bearings (flight.ts `Ground.round`) and leaves out a way that
// cannot win; `plainWay` below walks every bearing in its order and asks the world itself for each point. The way, its length, what he keeps and what
// `Ground.far` remembers must be the same to the last bit, in a real fight and from 200 places on the journey.
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type Actor, type Level, type SimContext, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { distXZ, forwardFromYaw, Rng, type Box3, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { GameEye, senseFor } from '../combat/fighter';
import { prepareNav } from '../enemies';
import { onGround } from '../shared/battle';
import { denseDepth } from '../shared/growth';
import { strafe } from './bots';
import { Ground } from './flight';
import { isSorcerer, SORCERER_AI } from './sorcerer';
import { CLOSE, SORCERER } from './spells';

type Way = { x: number; z: number };
/** What is read and written of him here. */
interface Him extends Actor {
  ground: Ground | null;
  heading: Way | null; wish: Way;
  takeWay(ctx: SimContext, P: Vec3, d: number, speed: number): void;
  sees(ctx: SimContext, x: number, z: number, P: Vec3): boolean;
  crowd(ctx: SimContext, x: number, z: number): number;
  go(dir: Way | null, speed: number): void;
}
/** THE REFERENCE: every bearing in its order, today's cost for each way, the first of the least wins. */
function plainWay(him: Him, ctx: SimContext, P: Vec3, d: number, speed: number): void {
  const [G, S, from] = [him.ground!, SORCERER.close ? CLOSE : SORCERER, him.pos];
  const here = G.top(ctx, from.x, from.z);
  const cost = (x: number, z: number): number => {
    const q = Math.hypot(x - P.x, z - P.z);
    const off = q < S.keepMin ? (S.keepMin - q) * 3 : q > S.keepMax ? (q - S.keepMax) * 2 : 0;
    return off + (him.sees(ctx, x, z, P) ? 0 : 8) + (G.bank(ctx, x, z) ? 8 + 2 * (G.top(ctx, x, z) - here) : 0) + him.crowd(ctx, x, z) * 1.5;
  };
  let best: Way | null = null, least = Infinity;
  for (let i = 0; i < SORCERER_AI.bearings; i++) {
    const f = forwardFromYaw((i / SORCERER_AI.bearings) * Math.PI * 2);
    const len = G.reach(ctx, from, f, SORCERER_AI.look);
    if (len < 0.8) continue;
    const [x, z] = [from.x + f.x * len, from.z + f.z * len];
    const turn = him.heading ? (1 - (him.heading.x * f.x + him.heading.z * f.z)) * 1.5 : 0;
    const c = cost(x, z) + (Math.hypot(x - P.x, z - P.z) < SORCERER_AI.tooClose ? 10 : 0) + turn;
    if (c >= least) continue;
    [least, best] = [c, { x: f.x, z: f.z }];
  }
  if (best && (G.bank(ctx, from.x, from.z) || d < S.keepMin - 1 || least < cost(from.x, from.z) - 0.3)) him.go(best, speed);
  else him.go(null, 0);
}
type Far = Map<number, boolean>;
/** The same ground with `far` for its memory; `walked`: each way it is asked for, and how far that went. */
function twin(g: Ground, far: Far) {
  const walked: (Way & { len: number })[] = [];
  const ground: Ground = Object.assign(Object.create(Ground.prototype), g, { far });
  ground.reach = (ctx, from, dir, want) => {
    walked.push({ x: dir.x, z: dir.z, len: Ground.prototype.reach.call(ground, ctx, from, dir, want) });
    return walked[walked.length - 1].len;
  };
  return { ground, walked };
}
const same = (what: string, plain: unknown, is: unknown): void => void (Object.is(plain, is) || expect.fail(`${what}: ${String(plain)} without the shortcuts, ${String(is)} with them`));
const tally = () => ({ asked: 0, found: 0, none: 0, leftOut: 0 });
/** One choice, made both ways by another of him in the same state. `far` is left as today's code leaves it. */
function ask(what: string, t: ReturnType<typeof tally>, him: Him, own: { pos?: Vec3 }, g: Ground, far: Far, ctx: SimContext, P: Vec3): void {
  const farPlain = new Map(far);
  const [a, b] = [twin(g, farPlain), twin(g, far)];
  const [plain, now] = [a, b].map((q): Him => Object.assign(Object.create(him) as Him, own, { ground: q.ground, planAt: -Infinity }));
  plainWay(plain, ctx, P, distXZ(plain.pos, P), SORCERER.fly);
  now.takeWay(ctx, P, distXZ(now.pos, P), SORCERER.fly);
  for (const h of ['heading', 'wish'] as const) for (const k of ['x', 'z'] as const) same(`${what}: his ${h}, ${k}`, plain[h]?.[k], now[h]?.[k]);
  for (const w of b.walked) same(`${what}: m along (${w.x}, ${w.z})`, a.walked.find((q) => q.x === w.x && q.z === w.z)?.len, w.len);
  same(`${what}: square metres remembered`, farPlain.size, far.size);
  for (const [k, v] of farPlain) same(`${what}: square metre ${k}`, v, far.get(k));
  t.asked++;
  t.leftOut += a.walked.length - b.walked.length;
  t[now.heading ? 'found' : 'none']++;
}
const [GROUP, SECONDS, EACH] = [271, 10, 40];
let L: Level, sim: Sim, him: Him, player: Actor & { health: { hp: number; max: number } };
beforeAll(() => {
  const made = buildJourney(1);
  L = { ...made, spawns: { ...made.spawns, enemies: structuredClone(made.spawns.enemies.filter((e) => e.groupId === GROUP)) } };
  sim = new Sim(L);
  const [ph, post, ground] = [sim.physics, L.spawns.enemies.find((e) => e.class === 'sorcerer')!.pos, L.battles!.find((b) => b.groupId === GROUP)!.ground!];
  // the player begins at a free, dry, level place some m from his post, on the battle's ground and in his sight
  const at = (x: number, z: number): Vec3 => ({ x, y: ph.terrainHeight(x, z) + 0.05, z });
  const ring = Array.from({ length: 48 }, (_, i) => forwardFromYaw((i * Math.PI) / 24));
  const start = [9, 8, 10, 7, 12, 6].flatMap((r) => ring.map((f) => at(post.x + f.x * r, post.z + f.z * r))).find((p) => onGround(ground, p.x, p.z) && !ph.waterAt(p.x, p.z)
    && Math.abs(p.y - ph.terrainHeight(post.x, post.z)) < 2 && ph.isFree(bodyBox({ pos: p, ...BODY_SIZE.player })) && ph.lineOfSight({ ...p, y: p.y + 1.5 }, { ...post, y: ph.terrainHeight(post.x, post.z) + SORCERER.height + 1 }))!;
  Object.assign(L.spawns, { player: start, playerYaw: Math.atan2(post.x - start.x, post.z - start.z) });
  player = components.createPlayer(sim, L) as unknown as typeof player;
  components.spawnEnemies(sim, L); prepareNav(ph);
  him = sim.actors.find(isSorcerer) as unknown as Him;
}, 120_000);

describe('the way he takes is the one he would take without the shortcuts', () => {
  it('on every step of a fight of 10 s with a player who presses him from changing sides', () => {
    const [eye, t, far] = [new GameEye(sim.physics, player, L.spawns.playerYaw), tally(), new Map() as Far];
    let last = { ...player.pos };
    for (let step = 0; step < SECONDS / FIXED_DT; step++) {
      player.health.hp = player.health.max = 99;
      const side = forwardFromYaw(((Math.floor((step * FIXED_DT) / 2.5) * 3) % 8) * (Math.PI / 4));
      if (distXZ(player.pos, last) > 3) eye.cam.snap(player.pos, eye.cam.yaw); // (put back or thrown: the camera goes with him)
      last = { ...player.pos };
      const to = Math.atan2(him.pos.x + side.x * 2.5 - player.pos.x, him.pos.z + side.z * 2.5 - player.pos.z);
      const input = eye.see(strafe(senseFor(sim, player, [him], []), { ...him.pos, y: him.pos.y + 1 }, to));
      if (step === 1) for (const e of sim.actors) (e as unknown as { notice?: (ctx: SimContext, at: Vec3, why: 'group') => void }).notice?.(sim.context(input, FIXED_DT), { ...player.pos }, 'group');
      sim.step(input, FIXED_DT);
      if (him.ground) ask(`${sim.time.toFixed(3)} s`, t, him, {}, him.ground, far, sim.context(input, FIXED_DT), player.pos);
    }
    expect(him.alive(), 'he lives').toBe(true);
    expect(t.asked, 'asked on every step').toBeGreaterThan(SECONDS / FIXED_DT - 5);
    expect(t.found, 'he found ways').toBeGreaterThan(0);
  }, 60_000);
  it('from 200 places in the reeds and thickets, at the water, on decks and beside gates', () => {
    const [ph, rng, t, lay, ctx] = [sim.physics, new Rng(GROUP), tally(), { growth: 0, thicket: 0, water: 0 }, sim.context(emptyInput(), FIXED_DT)];
    const gates = [...L.forts.flatMap((f) => (f.gate ? [f.gate] : [])), ...(L.barredGates ?? []).flatMap((g) => g.bar)];
    ph.setDynamicSolids(gates.map((box, i): Solid => ({ id: 900_000 + i, box, material: 'wood', tag: 'gate' }))); // (shut, as the game sets them)
    const on = (x: number, z: number, y = ph.terrainHeight(x, z) + 1.5): Vec3 => ({ x, y: ph.groundHeight(x, z, y).y, z });
    const near = (p: Way, r: number): Vec3 => on(p.x + rng.range(-r, r), p.z + rng.range(-r, r));
    const inside = (b: Box3, y?: number): Vec3 => on(rng.range(b.min.x, b.max.x), rng.range(b.min.z, b.max.z), y);
    const trails = [...(L.hunts ?? []).filter((h) => h.denseOffTrail), ...(L.growths ?? [])].flatMap((g) => (L.paths ?? []).filter((p) => g.trails.includes(p.id))).flatMap((p) => p.points);
    const [thickets, banks] = [L.zones.filter((q) => q.kind === 'thicket'), L.rivers.flatMap((r) => r.points.map((p, i) => ({ x: p.x, z: p.y, half: r.widths[i] / 2 })))];
    const decks = L.solids.filter((q) => q.tag === 'bridge' && !q.slideTop && q.box.max.x - q.box.min.x > 1 && q.box.max.z - q.box.min.z > 1);
    const kinds: Record<string, () => Vec3> = {
      reeds: () => near(rng.pick(trails), 7), thicket: () => inside(rng.pick(thickets).box), water: () => ((b) => near(b, b.half + 3))(rng.pick(banks)),
      deck: () => ((b) => inside(b, b.max.y + 0.1))(rng.pick(decks).box), gate: () => ((b) => near(b.min, 5))(rng.pick(gates)),
    };
    for (const [kind, place] of Object.entries(kinds)) for (let i = 0; i < EACH; i++) {
      const pos = place();
      lay.growth += +(denseDepth(ctx, pos) > 0);
      lay.thicket += +ph.inZone(bodyBox({ pos, ...BODY_SIZE.ninja }), 'thicket');
      lay.water += +!!ph.waterAt(pos.x, pos.z);
      const deckY = kind === 'deck' && rng.chance(0.5) ? pos.y : null;
      const g = Object.assign(new Ground(L, near(pos, 8)), { deckY, homeward: rng.chance(0.2), afoot: rng.chance(0.2), head: rng.chance(0.2) ? 6 : null });
      const [far, others]: [Far, object[]] = [new Map(), rng.chance(0.3) ? [{ alive: () => true, retired: false, pos: near(pos, 6) }] : []];
      for (const go of ['first', 'again']) { // (only on ground he knows already may a way be left out)
        const [f, m] = [forwardFromYaw(rng.range(-Math.PI, Math.PI)), rng.range(1, 16)];
        const own = { pos, deckY, others, act: 'none', highMode: false, footing: pos.y, heading: rng.chance(0.5) ? null : forwardFromYaw(rng.range(-Math.PI, Math.PI)) };
        ask(`${kind} ${i}, ${go}, at (${pos.x}, ${pos.y}, ${pos.z})`, t, him, own, g, far, ctx, { x: pos.x + f.x * m, y: pos.y, z: pos.z + f.z * m });
      }
    }
    for (const [what, n] of Object.entries({ ...t, ...lay })) expect(n, what).toBeGreaterThan(0);
  }, 60_000);
});
