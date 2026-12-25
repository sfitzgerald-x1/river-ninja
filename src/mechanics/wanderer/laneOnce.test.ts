// THE SAME LANE, WITH AND WITHOUT THE SHORTCUTS. For each lane `laneTo` finds out once what lies round it (wanderer.ts `roundWay`); the reference is the same code
// given a `Round` that knows nothing, so that every point is asked about growth, thickets and all the level's water. Lane and length must be the same to the
// last bit, in a real fight and from 200 places on the journey; and `combat` plans a lane only when it is read, once a step.
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type Actor, type Level, type SimContext, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, distXZ, forwardFromYaw, Rng, type Box3, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { arena, flatLevel, solid } from '../archer/testkit';
import { GameEye, senseFor } from '../combat/fighter';
import { prepareNav } from '../enemies';
import { onGround } from '../shared/battle';
import { denseDepth } from '../shared/growth';
import { yawToward } from '../shared/targeting';
import { strafe } from '../sorcerer/bots';
import { WANDERER as W, WANDERER_AI as AI } from './tuning';
import { isWanderer, WandererActor } from './wanderer';

type Lane = { yaw: number; length: number } | null;
type Round = { x0: number; x1: number; z0: number; z1: number; grown: boolean; thicket: boolean; wet?: null; shallowTo: number };
/** What is read and written of him here. */
interface Him extends Actor {
  laneTo(ctx: SimContext, at: Vec3): Lane;
  roundWay(ctx: SimContext, yaw: number, want: number, side?: number): Round;
  planLane(ctx: SimContext, yaw: number, want: number, maxDrop: number, o?: Round): number;
  choose(ctx: SimContext, at: Vec3, d: number, partners: Him[], asked: { lane?: Lane }): 'draw' | 'cut' | null;
  combat(ctx: SimContext): void;
}
const TODAY = WandererActor.prototype as unknown as Him; // (his functions, whatever a row has put into him)
/** THE REFERENCE's: growth and thickets possible everywhere, no point known to be shallow, water asked of the whole level. */
const knowsNothing = (): Round => ({ x0: -Infinity, x1: Infinity, z0: -Infinity, z1: Infinity, grown: true, thicket: true, wet: null, shallowTo: -Infinity });
const beside = (him: Him, own: object): Him => Object.assign(Object.create(him) as Him, own); // (in his state: what is written to it does not reach him)
/** bare: lanes with neither growth nor thicket near · shallow: with a stretch in which growth was not asked for · kept: read again after `choose`
 *  · stopped: ways that end short, growth not asked for on a part of them */
const tally = () => ({ found: 0, none: 0, bare: 0, shallow: 0, kept: 0, planned: 0, stopped: 0 });
type Tally = ReturnType<typeof tally>;
function same(what: string, plain: Lane, is: Lane): void {
  for (const k of ['yaw', 'length'] as const) if (!Object.is(plain?.[k], is?.[k])) expect.fail(`${what}: ${k} ${plain?.[k]} without the shortcuts, ${is?.[k]} with them`);
}
/** His lane to `at`, planned both ways; today's answer. */
function lane(what: string, t: Tally, him: Him, own: { pos?: Vec3 }, ctx: SimContext, at: Vec3): Lane {
  const rounds: Round[] = [];
  const now = beside(him, own);
  now.roundWay = (...a) => (rounds.push(TODAY.roundWay.apply(now, a)), rounds[rounds.length - 1]);
  const is = TODAY.laneTo.call(now, ctx, at);
  same(what, TODAY.laneTo.call(beside(him, { ...own, roundWay: knowsNothing }), ctx, at), is);
  t[is ? 'found' : 'none']++;
  if (rounds.some((o) => !o.grown && !o.thicket)) t.bare++;
  if (rounds.some((o) => o.shallowTo > 0)) t.shallow++;
  return is;
}
/** Every lane he plans by himself is planned both ways, and so is the one of `choose` whenever `combat` reads it again. */
function watch(him: Him, t: Tally): void {
  him.laneTo = (ctx, at) => (t.planned++, lane(`${ctx.time.toFixed(3)} s, his own`, t, him, {}, ctx, at));
  him.choose = (ctx, at, d, partners, asked) => {
    const chosen = TODAY.choose.call(him, ctx, at, d, partners, asked);
    const kept = asked.lane;
    if (kept !== undefined) Object.defineProperty(asked, 'lane', { get: () => (t.kept++, same(`${ctx.time.toFixed(3)} s, the lane kept`, lane('planned again', t, him, {}, ctx, at), kept), kept) });
    return chosen;
  };
}
const [GROUP, SECONDS, EACH, WAY] = [271, 10, 40, 8];
const RANGES = [6, 2, 8, 5, 2, 9]; // m from him the player makes for in turn: under the sword, and where a draw begins
type Hearts = Actor & { health?: { hp: number; max: number } };
let L: Level, sim: Sim, him: Him, player: Hearts;
beforeAll(() => {
  const made = buildJourney(1);
  L = { ...made, spawns: { ...made.spawns, enemies: structuredClone(made.spawns.enemies.filter((e) => e.groupId === GROUP)) } };
  sim = new Sim(L);
  const [ph, post, ground] = [sim.physics, L.spawns.enemies.find((e) => e.class === 'wanderer')!.pos, L.battles!.find((b) => b.groupId === GROUP)!.ground!];
  // the player begins at a free, dry, level place some m from his post, on the battle's ground and in his sight
  const at = (x: number, z: number): Vec3 => ({ x, y: ph.terrainHeight(x, z) + 0.05, z });
  const ring = Array.from({ length: 48 }, (_, i) => forwardFromYaw((i * Math.PI) / 24));
  const start = [7, 8, 6, 9, 5, 10].flatMap((r) => ring.map((f) => at(post.x + f.x * r, post.z + f.z * r))).find((p) => onGround(ground, p.x, p.z) && !ph.waterAt(p.x, p.z) && Math.abs(p.y - ph.terrainHeight(post.x, post.z)) < 2 && ph.isFree(bodyBox({ pos: p, ...BODY_SIZE.player }))
    && ph.lineOfSight({ ...p, y: p.y + 1.5 }, { ...post, y: ph.terrainHeight(post.x, post.z) + 1.2 }))!;
  Object.assign(L.spawns, { player: start, playerYaw: yawToward(start, post) });
  player = components.createPlayer(sim, L) as unknown as Hearts;
  components.spawnEnemies(sim, L); prepareNav(ph);
  him = sim.actors.find(isWanderer) as unknown as Him;
}, 120_000);

describe('the lane he plans is the one he would plan without the shortcuts', () => {
  it('on every step of a fight of 10 s with a player who runs, strikes and dodges round him', () => {
    const [eye, t] = [new GameEye(sim.physics, player, L.spawns.playerYaw), tally()];
    watch(him, tally());
    let last = { ...player.pos };
    for (let step = 0; step < SECONDS / FIXED_DT; step++) {
      for (const a of sim.actors as Hearts[]) if (a.health && a.alive()) a.health.hp = a === player ? (a.health.max = 99) : a.health.max;
      const turn = Math.floor((step * FIXED_DT) / 2);
      const [side, range] = [forwardFromYaw(((turn * 3) % 8) * (Math.PI / 4)), RANGES[turn % RANGES.length]];
      if (distXZ(player.pos, last) > 3) eye.cam.snap(player.pos, eye.cam.yaw); // (put back or thrown: the camera goes with him)
      last = { ...player.pos };
      const pressed = step % 95 === 60 ? ['dodge'] : step % 24 === 0 && distXZ(player.pos, him.pos) < 2.6 ? ['attack'] : [];
      const to = Math.atan2(him.pos.x + side.x * range - player.pos.x, him.pos.z + side.z * range - player.pos.z);
      const input = eye.see(strafe(senseFor(sim, player, [him], []), { ...him.pos, y: him.pos.y + 1 }, to, [], pressed));
      if (step === 1) for (const e of sim.actors) (e as unknown as { notice?: (ctx: SimContext, at: Vec3, why: 'group') => void }).notice?.(sim.context(input, FIXED_DT), { ...player.pos }, 'group');
      sim.step(input, FIXED_DT);
      lane(`${sim.time.toFixed(3)} s, anew`, t, him, {}, sim.context(input, FIXED_DT), player.pos);
    }
    expect(him.alive(), 'he lives').toBe(true);
    expect(t.found, 'he found lanes').toBeGreaterThan(0);
  }, 60_000);

  it('from 200 places in the reeds and thickets, at the water, on decks and beside gates', () => {
    const [ph, rng, t, lay] = [sim.physics, new Rng(GROUP), tally(), { growth: 0, thicket: 0, water: 0 }];
    const gates = [...L.forts.flatMap((f) => (f.gate ? [f.gate] : [])), ...(L.barredGates ?? []).flatMap((g) => g.bar)];
    ph.setDynamicSolids(gates.map((box, i): Solid => ({ id: 900_000 + i, box, material: 'wood', tag: 'gate' }))); // (shut, as the game sets them)
    const ctx = sim.step(emptyInput(), FIXED_DT); // (he knows his ground from his first step on)
    const on = (x: number, z: number, y = ph.terrainHeight(x, z) + 1.5): Vec3 => ({ x, y: ph.groundHeight(x, z, y).y, z });
    const near = (p: { x: number; z: number }, r: number): Vec3 => on(p.x + rng.range(-r, r), p.z + rng.range(-r, r));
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
      if (denseDepth(ctx, pos) > 0) lay.growth++;
      if (ph.inZone(bodyBox({ pos, radius: W.radius, height: W.height }), 'thicket')) lay.thicket++;
      if (ph.waterAt(pos.x, pos.z)) lay.water++;
      const [f, m] = [forwardFromYaw(rng.range(-Math.PI, Math.PI)), rng.range(1.5, W.draw.maxRange + 0.5)];
      lane(`${kind} ${i}, at (${pos.x}, ${pos.y}, ${pos.z})`, t, him, { pos }, ctx, { x: pos.x + f.x * m, y: pos.y, z: pos.z + f.z * m });
      // (the way alone as well: his leaps, steps and dodges read it without the lane's second look at the growth)
      for (let k = 0; k < 8; k++) {
        const [now, yaw] = [beside(him, { pos }), (k * Math.PI) / 4];
        const o = TODAY.roundWay.call(now, ctx, yaw, WAY);
        const [is, plain] = [TODAY.planLane.call(now, ctx, yaw, WAY, AI.laneDrop, o), TODAY.planLane.call(now, ctx, yaw, WAY, AI.laneDrop, knowsNothing())];
        if (!Object.is(is, plain)) expect.fail(`${kind} ${i}, the way along ${yaw}: ${plain} m without the shortcuts, ${is} m with them`);
        if (o.shallowTo > 0 && is < WAY) t.stopped++;
      }
    }
    for (const [what, n] of Object.entries({ found: t.found, none: t.none, bare: t.bare, shallow: t.shallow, stopped: t.stopped, ...lay })) expect(n, what).toBeGreaterThan(0);
  }, 60_000);

  it('no lane is planned while his next attack is not due and he owes no answer; when it is read, one on that step', () => {
    const wall = solid(box3(-4, 0, -1.2, 4, 3, -0.8)); // (close behind the player: he cannot get past him)
    for (const [free, solids] of [[true, []], [false, [wall]]] as [boolean, Solid[]][]) {
      const w = arena([{ id: 50, kind: 'ninja', class: 'wanderer', pos: { x: 0, y: 0, z: 6 }, yaw: Math.PI, groupId: 5 }], { x: 0, y: 0, z: 0 }, { level: flatLevel(solids) });
      w.alertAll();
      w.run(0.1);
      const [ronin, t] = [w.enemies[0] as unknown as Him, tally()];
      watch(ronin, t);
      // (seen: `choose` plans the lane and begins nothing, since the player does not look; not seen: it plans none, and `holdForDraw` has to)
      for (const seen of [true, false]) for (const due of [false, true]) {
        const before = t.planned;
        Object.assign(ronin, { pos: { x: 0, y: 0, z: 6 }, seen, decideIn: due ? FIXED_DT : 5, answer: false, drawsInARow: 0, inView: false, unseenFor: 0, grounded: true, hop: null });
        ronin.combat(w.ctx());
        expect(t.planned - before, `lane ${free ? 'free' : 'shut'}, ${seen ? 'seen' : 'not seen'}, ${due ? 'due' : 'not due'}`).toBe(due ? 1 : 0);
      }
      expect(t.kept, 'the lane of the choice was used again').toBeGreaterThan(0);
      expect(t[free ? 'none' : 'found'], 'the wall decides').toBe(0);
    }
  });
});
