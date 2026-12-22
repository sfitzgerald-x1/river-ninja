// THE WALLED VILLAGE's FIGHTS, PLAYED (test tool of villageFights.measure.test.ts): the level the rows play on, the player who plays
// them (combat/fighter.ts, the game's chase camera, one strike in five missed), his ways on foot and over the roofs, and one attempt.
// Every place is read from TOWN_FIGHTS, TOWN_ROAD, SUMMER_TOWN or the built level: when the village moves, he moves with it.
import type { Actor, InputState, Level } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Box3, Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { Pickups } from '../../game/pickups';
import { components } from '../../game/registry';
import { GroundPlanner } from '../../mechanics/bandit/groundPath';
import { BERSERKER } from '../../mechanics/berserker';
import type { BenchEvent } from '../../mechanics/combat/bench';
import { beforeBlow, fighterBot, GameEye, senseFor, viewOf, type Notice } from '../../mechanics/combat/fighter';
import { COMBAT } from '../../mechanics/shared/tuning';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { FALLS_HILL_ON } from '../fallsHill';
import { RING_GROUND_ON } from '../ringGround';
import { TOWN_FIGHTS } from './summerFights';
import { TOWN_ROAD } from './summerRoad';
import { SUMMER_TOWN, SUMMER_TOWN_ON } from './summerTown';
import { SUMMER_WOOD_ON } from './summerWood';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
interface XZ { x: number; z: number }
const F = TOWN_FIGHTS;

export type Fight = 'bridge' | 'camp' | 'squad' | 'duel';
/** in the order he meets them */
export const FIGHTS: readonly Fight[] = ['bridge', 'camp', 'squad', 'duel'];
export const OF: Readonly<Record<number, Fight>> = { 2046: 'bridge', 2047: 'bridge', 2048: 'bridge', 2020: 'camp', 2021: 'camp', 2022: 'camp', 2023: 'camp', 2005: 'squad', 2007: 'squad', 2008: 'squad', 2010: 'squad', 2024: 'duel' };
const CAMP_ARCHER = F.camp.archer.id;
const ROOF_ARCHER = 2008;
const ARCHERS: readonly number[] = [CAMP_ARCHER, ROOF_ARCHER];

export interface Kit { hearts: number; shurikens: number }
export const kitName = (k: Kit) => `${k.hearts}+${k.shurikens}`;

/** Who plays. `lag`: frames his hands are late; `later`: up to so many seconds more before each answer; `miss`: strikes he does not
 *  answer at all (none given: the shared fighter's one in five). */
export interface Player { name: string; lag(seed: number): number; later: number; miss?: number }
/** the shared fighter as he is */
export const DECENT: Player = { name: 'decent', lag: (seed) => seed % 4, later: 0 };
/** PROVISIONAL: nobody has agreed what an ordinary player is. The same fighter with slower hands (4 to 7 frames, not 0 to 3), up to
 *  0.12 s more before each answer, and one warning in three missed. Printed, never judged */
export const ORDINARY: Player = { name: 'ordinary (PROVISIONAL)', lag: (seed) => 4 + (seed % 4), later: 0.12, miss: 0.35 };

// ---------------------------------------------------------------------------------------------------------------- the level
const SWITCHES = [SUMMER_TOWN_ON, SUMMER_WOOD_ON, FALLS_HILL_ON, RING_GROUND_ON];
const WERE = SWITCHES.map((s) => s.on);
const SHUT_WAS = [...SUMMER_TOWN.shut];
const AMMO = COMBAT as unknown as { shurikenMax: number };
const AMMO_WAS = AMMO.shurikenMax;
/** `afterAll`: the switches, the gates and the shurikens as they were */
export function restore(): void {
  SWITCHES.forEach((s, k) => { s.on = WERE[k]; });
  SUMMER_TOWN.shut.clear();
  for (const g of SHUT_WAS) SUMMER_TOWN.shut.add(g);
  AMMO.shurikenMax = AMMO_WAS;
}

interface Roof { eave: Box3; ridge: Box3 }
interface Village { level: Level; ground: PhysicsWorld; from: Roof; hers: Roof }
let built: Village | null = null;
/** Seed 1, the seed the game ships: built once, every attempt plays on a copy. */
export function village(): Village {
  if (built) return built;
  for (const s of SWITCHES) s.on = true;
  SUMMER_TOWN.shut.clear();
  SUMMER_TOWN.shut.add('exit'); // (the way out is barred while they live; the way in stands open)
  const level = buildJourney(1);
  // the roofs on the way up to the squad's archer: the house she stands on, and the one before it in leg 2's own roof line
  const checks = JOURNEY_PARTS.get(level)!.legs.find((q) => q.leg === 2)!.checks;
  const line = checks.roofLines.find((q) => q.archerOn)!;
  const roof = (name: string): Roof => {
    const b = checks.buildings.find((q) => q.name === name)!.body;
    const mid = (q: Box3) => ({ x: (q.min.x + q.max.x) / 2, z: (q.min.z + q.max.z) / 2 });
    const courses = level.solids.filter((s) => s.tag === 'village-roof' && Math.hypot(mid(s.box).x - mid(b).x, mid(s.box).z - mid(b).z) < 0.01).sort((p, q) => p.box.max.y - q.box.max.y);
    if (!courses.length || courses.some((s) => s.slideTop)) throw new Error(`the roof of ${name} is gone, or nobody can stand on it`);
    return { eave: courses[0].box, ridge: courses[courses.length - 1].box };
  };
  const at = line.houses.indexOf(line.archerOn!);
  return (built = { level, ground: new PhysicsWorld(level), from: roof(line.houses[at - 1]), hers: roof(line.archerOn!) });
}

/** A fresh copy: everybody of the village alive, the cache full. Only what the row leaves out is taken away (and the journey's other
 *  enemies, who are none of the village's). */
export function freshLevel(without: readonly Fight[] = []): Level {
  const l = structuredClone(village().level);
  l.spawns.enemies = l.spawns.enemies.filter((e) => OF[e.id] && !without.includes(OF[e.id]));
  const want = Object.values(OF).filter((f) => !without.includes(f)).length;
  if (l.spawns.enemies.length !== want) throw new Error(`the village has ${l.spawns.enemies.length} enemies, not ${want}`);
  return l;
}

// ---------------------------------------------------------------------------------------------------------------- the road
const ROAD: readonly XZ[] = TOWN_ROAD.map(([x, z]) => ({ x, z }));
const far = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);
const xz = (p: readonly [number, number]): XZ => ({ x: p[0], z: p[1] });
const nearest = (p: XZ, lo = 0, hi = ROAD.length - 1): number => { let b = lo; for (let k = lo; k <= hi; k++) if (far(ROAD[k], p) < far(ROAD[b], p)) b = k; return b; };
const SHRINE = xz(F.shrines.outside.at);
const CACHE = xz(F.cache.at);
const after = (from: number, what: string, test: (q: XZ) => boolean): number => {
  const k = ROAD.findIndex((q, i) => i > from && test(q));
  if (k < 0) throw new Error(`the road has no end of ${what}`);
  return k;
};
/** the road's point just past each fight: he goes no farther while one of it lives */
const PAST = ((): Record<Fight, number> => {
  const bridge = after(nearest(SHRINE), 'the bridge guard', (q) => q.x > SUMMER_TOWN.bridge.x0);
  const camp = after(bridge, 'the camp', (q) => q.x > -32 && q.z < F.camp.fire[1] - 6);
  const squad = after(camp, 'the squad', (q) => q.x > 20 && q.z > F.bridgeGuard.at[1] + 5);
  return { bridge, camp, squad, duel: after(squad, 'the duel', (q) => q.x < F.duel.at[0] + 8) };
})();

/** Where a fight played alone begins: on the road between it and the one before, as far from both as the road gets. */
function startOf(l: Level, f: Fight): number {
  const before = FIGHTS[FIGHTS.indexOf(f) - 1];
  const posts = (g: Fight): XZ[] => l.spawns.enemies.filter((e) => OF[e.id] === g).flatMap((e) => [e.pos, ...(e.patrol ?? [])]);
  const [a, b] = [posts(before), posts(f)];
  let [best, d] = [PAST[before], 0];
  for (let k = PAST[before] - 6; k < PAST[f]; k++) {
    const q = Math.min(...[...a, ...b].map((p) => far(p, ROAD[k])));
    if (q > d) [best, d] = [k, q];
  }
  return best;
}

/** HIS WAY ON FOOT: straight on while nothing is in between, else round it by the enemies' own ground planner (it only walks: no jump,
 *  no climb, no water deeper than his knees). No way found: straight on, and the jumps of `play` help him. */
class Feet {
  private readonly planner: GroundPlanner;
  private way: Vec3[] = [];
  private goal: XZ = { x: NaN, z: NaN };
  private next = -1;
  constructor(private readonly ph: PhysicsWorld) { this.planner = new GroundPlanner(ph, BODY_SIZE.player.radius, BODY_SIZE.player.height, 2.5, 0.6); }
  private clear(a: Vec3, b: Vec3): boolean {
    const l = far(a, b);
    if (l < 0.5) return true;
    const [sx, sz] = [((b.z - a.z) / l) * 0.3, (-(b.x - a.x) / l) * 0.3];
    for (const s of [-1, 1]) for (const h of [0.6, 1.4]) if (!this.ph.lineOfSight({ x: a.x + sx * s, y: a.y + h, z: a.z + sz * s }, { x: b.x + sx * s, y: b.y + h, z: b.z + sz * s })) return false;
    for (let d = 1; d < l; d++) {
      const [x, z] = [a.x + ((b.x - a.x) * d) / l, a.z + ((b.z - a.z) * d) / l];
      const w = this.ph.waterAt(x, z);
      if (w && w.surfaceY > this.ph.groundHeight(x, z, Math.max(a.y, b.y) + 0.5).y + 0.6) return false;
    }
    return true;
  }
  toward(from: Vec3, to: XZ, t: number): XZ {
    const goal: Vec3 = { x: to.x, y: this.ph.groundHeight(to.x, to.z, from.y + 1).y, z: to.z };
    if (this.clear(from, goal)) { this.way = []; this.next = -1; return to; }
    if (t >= this.next || far(this.goal, to) > 1.5) {
      const r = this.planner.path(from, goal);
      this.way = Array.isArray(r) ? r : [];
      this.goal = { x: to.x, z: to.z };
      this.next = t + 2;
    }
    while (this.way.length && far(this.way[0], from) < 0.7) this.way.shift();
    return this.way[0] ?? to;
  }
}

/** The way up to the squad's archer, as leg 2 was built: from the square onto the thatched house from its door side, over its ridge, and
 *  from its far end across onto hers. (Neither is one of the three new houses, whose roofs shed him.) */
interface Step extends Vec3 { jump: boolean }
function roofWay(): Step[] {
  const { from: a, hers: b, ground } = village();
  const z = (a.eave.min.z + a.eave.max.z) / 2;
  const g = (x: number): Step => ({ x, y: ground.groundHeight(x, z, a.eave.min.y - 0.5).y, z, jump: false });
  return [
    g(a.eave.max.x + 7.6), g(a.eave.max.x + 2.6),
    { x: a.ridge.max.x, y: a.ridge.max.y, z, jump: true },
    { x: a.ridge.max.x + 1.1, y: a.ridge.max.y - 0.76, z: a.eave.max.z - 1.7, jump: false }, // (down its slope to the eaves' end)
    { x: b.ridge.min.x, y: b.ridge.max.y - 0.4, z: b.eave.min.z + 2.35, jump: true },
  ];
}

// ---------------------------------------------------------------------------------------------------------------- one attempt
export interface Attempt {
  seed: number;
  end: 'cleared' | 'died' | 'stuck';
  secs: number;
  /** the fight he was in when it ended (of the one who struck him down, if he died) */
  at: Fight;
  /** who struck last, where he was, who still lived */
  by: string;
  where: string;
  /** s since he last got anywhere (`stuck` at 60) */
  idle: number;
  lost: Record<Fight, number>;
  leftAt: Partial<Record<Fight, number>>;
  /** hearts left at the end */
  left: number;
  /** 'id' → blows that took a heart */
  hits: Record<string, number>;
  /** 'id in fight': awake while another fight was on */
  woke: string[];
  most: { n: number; who: string };
  /** the berserker awake together with one of the camp: who */
  withCamp: string;
  assassinations: number;
  thrown: number;
  cache: boolean;
  archers: Record<number, string>;
}
export interface Plan { fights: readonly Fight[]; without?: readonly Fight[]; kit: Kit; player: Player }

/** s without getting anywhere: the tool is stuck */
const STUCK = 60;

export function play(plan: Plan, seed: number, trace = false): Attempt {
  const { kit, player: who } = plan;
  const l = freshLevel(plan.without);
  const fromShrine = plan.fights[0] === 'bridge';
  const first = fromShrine ? nearest(SHRINE) : startOf(l, plan.fights[0]);
  const start = fromShrine ? SHRINE : ROAD[first];
  l.spawns.player = { x: start.x, y: village().ground.groundHeight(start.x, start.z, 26).y, z: start.z };
  const on = ROAD[first + (fromShrine ? 4 : 1)];
  l.spawns.playerYaw = Math.atan2(on.x - start.x, on.z - start.z);

  AMMO.shurikenMax = kit.shurikens; // (read as he is made, and as they come back)
  const sim = new Sim(l, { activation: true });
  const player = components.createPlayer(sim, l) as unknown as Actor & B;
  player.health.max = player.health.hp = kit.hearts;
  player.grantAbility('berserk');
  if (player.hud().shuriken !== kit.shurikens) throw new Error(`he has ${player.hud().shuriken} shurikens, not ${kit.shurikens}`);
  components.spawnSome(sim, l, l.spawns.enemies);
  const all = sim.actors.filter((a) => OF[a.id]);
  const eye = new GameEye(sim.physics, player, l.spawns.playerYaw);
  const caches = Pickups.of(l);
  const feet = new Feet(sim.physics);
  const roofs = roofWay();

  const o: Attempt = { seed, end: 'stuck', secs: 0, at: plan.fights[0], by: '', where: '', idle: 0, lost: { bridge: 0, camp: 0, squad: 0, duel: 0 }, leftAt: {}, left: kit.hearts, hits: {}, woke: [], most: { n: 0, who: '' }, withCamp: '', assassinations: 0, thrown: 0, cache: false, archers: {} };
  const say = (m: string) => { if (trace) console.log(`VFT ${seed} ${sim.time.toFixed(2)} (${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)}) ${m}`); };
  const log: BenchEvent[] = [];
  sim.events.onAny((type, p) => void log.push({ type, p: p as unknown as Record<string, unknown>, time: sim.time }));
  const step = (i: InputState | null) => { sim.step(eye.see(i), FIXED_DT); caches.step(player, sim.events); };

  const gone = (a: Actor) => a.hp() <= 0;
  const awake = (a: Actor) => !gone(a) && a.awareness() !== 'unaware';
  const dist = (p: XZ) => far(p, player.pos);
  const chest = (p: Vec3): Vec3 => ({ x: p.x, y: p.y + 1.1, z: p.z });
  const sees = (a: Actor) => sim.physics.lineOfSight(chest(player.pos), chest(a.pos));

  // his answers: a wind-up as it starts; of the berserker's blows the cut through, the chop and the rush aside, each before it lands
  const aside = beforeBlow(0.15, 'left');
  const through = beforeBlow();
  const answer: Notice = (k) => {
    const v = all.find((a) => a.id === k.id)?.view();
    if (v?.ninjaClass !== 'berserker') return { at: k.shownAt + 0.25 + (k.u * 2 - 1) * 0.04, way: 'in' };
    if (v.telegraph === 'slash') return through(k);
    if (v.telegraph !== 'rush' && v.anim !== 'rush') return aside(k);
    const d = Math.max(0, far(k.enemy.pos, k.him.pos) - 0.9);
    return { at: Math.max(k.shownAt + 0.25, Math.max(k.t, k.shownAt + BERSERKER.rush.telegraph) + d / BERSERKER.rush.speed - 0.15 + (k.u * 2 - 1) * 0.04), way: 'left' };
  };
  const bot = fighterBot({
    eye, seed, physics: sim.physics, view: viewOf(all), miss: who.miss,
    windupWithin: (v) => (v.ninjaClass === 'berserker' ? 12 : 3.2),
    blowAt: ({ view, shownAt, duration, distance }) => shownAt + duration + (view.telegraph === 'slam' && view.ninjaClass === 'berserker' ? BERSERKER.chop.flight : view.telegraph === 'rush' ? Math.max(0, distance - 0.9) / BERSERKER.rush.speed : 0),
    // (`later`: another share of it for every strike, drawn from the strike's own number)
    notice: (k) => { const a = answer(k); return a && { ...a, at: a.at + who.later * ((k.u * 97) % 1) }; },
  });
  const lag = who.lag(seed);
  const queue: (InputState | null)[] = [];

  const go = (p: XZ, more: string[] = [], pressed: string[] = []) => scriptedInput(['forward', ...more] as never, pressed as never, [], Math.atan2(p.x - player.pos.x, p.z - player.pos.z));
  const walk = (p: XZ) => go(feet.toward(player.pos, p, sim.time));
  const sawAt = new Map<number, number>();
  const upFor: Record<number, number> = {};
  let [seen, stage, wp, lowest, roof, falls] = [0, 0, first, first, 0, 0];
  let [farthest, farRoof] = [first, 0]; // (how far he has come: only news counts as getting anywhere)
  let [jumpAt, throwAt, rageAt, cacheFor, movedOn] = [-9, -9, -9, 0, 0];
  let [raged, swept] = [false, false];
  let last: Fight | null = null;
  const held = { x: player.pos.x, z: player.pos.z, t: 0 };
  /** a jump press every 0.32 s: the jump, the double jump, the ledge */
  const press = (): string[] => { if (sim.time - jumpAt <= 0.32) return []; jumpAt = sim.time; return ['jump']; };

  const run = (): void => {
    for (let k = 0; k < 10; k++) step(null);
    movedOn = held.t = sim.time;
    for (;;) {
      const events = log.slice(seen);
      seen = log.length;
      const f = plan.fights[stage];
      o.at = f;
      for (const e of events) {
        const q = e.p as B;
        if (e.type === 'playerDamaged') {
          const b = events.find((x) => x.type === 'hit' && x.p.targetId === player.id && (x.p.damage as number) > 0)?.p as B;
          const id = b ? String(b.attackerId) : 'the level';
          o.hits[id] = (o.hits[id] ?? 0) + 1;
          last = (b && OF[b.attackerId as number]) || f;
          o.lost[last as Fight] += q.amount;
          o.by = b ? `${b.attackerId} (${b.kind})` : 'the level';
          say(`hit by ${o.by}, ${player.hp()} left`);
        } else if (e.type === 'hit' && q.attackerId === player.id && q.damage > 0) {
          movedOn = sim.time;
          if (q.killed) say(`kills ${q.targetId} (${q.kind})`);
        } else if (e.type === 'assassinate' && q.attackerId === player.id) o.assassinations++;
        else if (e.type === 'throw' && q.ownerId === player.id) o.thrown++;
        else if (e.type === 'pickup' && q.id === F.cache.id) { o.cache = true; movedOn = sim.time; say('takes the ink cache'); }
      }
      // who is awake, on every step
      const up = all.filter(awake);
      if (up.length > o.most.n) o.most = { n: up.length, who: up.map((a) => a.id).join('+') };
      for (const a of up) {
        const g = OF[a.id];
        if (g !== f && !o.woke.includes(`${a.id} in ${f}`)) { o.woke.push(`${a.id} in ${f}`); say(`${a.id} of the ${g} wakes during the ${f}, ${dist(a.pos).toFixed(0)} m off`); }
        if (o.leftAt[g] === undefined) { o.leftAt[g] = player.hp(); say(`${g} wakes (${a.id}); ${player.hp()} hearts`); }
      }
      if (!o.withCamp && up.some((a) => a.id === F.duel.id) && up.some((a) => OF[a.id] === 'camp')) o.withCamp = up.map((a) => a.id).join('+');
      if (!player.alive()) { o.end = 'died'; o.at = last ?? f; return; }

      const mine = all.filter((a) => OF[a.id] === f && !gone(a));
      if (!mine.length) {
        movedOn = sim.time;
        lowest = Math.max(first, PAST[f] - 6);
        swept = false;
        if (++stage >= plan.fights.length) { o.end = 'cleared'; return; }
        say(`the ${f} is over`);
        continue;
      }
      if (sim.time - movedOn > STUCK) { o.end = 'stuck'; return; }

      // who he fights: awake on the ground (or close by), and in his sight within the last second; an archer once he stands beside her
      for (const a of all) if (!gone(a) && sees(a)) sawAt.set(a.id, sim.time);
      const beside = (a: Actor) => Math.abs(a.pos.y - player.pos.y) < 1.2 && dist(a.pos) < 4;
      const foes = all.filter((a) => !gone(a) && sim.time - (sawAt.get(a.id) ?? -9) < 1 && (ARCHERS.includes(a.id) ? beside(a) : awake(a) || dist(a.pos) < 8));
      const s = senseFor(sim, player, foes, events);
      let input = bot.decide(s);
      const him = foes.find((a) => a.id === F.duel.id);
      raged ||= !!s.abilities?.some((q) => q.id === 'berserk' && (q.active ?? 0) > 0);
      if (!raged && him && dist(him.pos) < 3 && sim.time - rageAt > 0.3) { rageAt = sim.time; input = scriptedInput([], ['ability1'] as never, [], eye.cam.yaw); say('Berserk'); }

      const ground = mine.filter((a) => !ARCHERS.includes(a.id));
      const archer = mine.find((a) => ARCHERS.includes(a.id));
      if (!input && !foes.length) {
        const near = ground.filter(sees).sort((a, b) => dist(a.pos) - dist(b.pos))[0];
        // the cache: he sees it from the road, and goes for it only when he is hurt and nobody is on him
        if (f === 'duel' && !o.cache && player.hp() < kit.hearts && cacheFor < 12 && dist(CACHE) < 14) { cacheFor += FIXED_DT; input = walk(CACHE); }
        else if (near && dist(near.pos) < 26) input = walk(near.pos);
        else if (!ground.length && archer) input = climb(archer, s.aim);
        else {
          // the road: on to the next point; if he comes past the fight's own stretch, back to whoever of it is left
          if (dist(ROAD[wp]) > 6) wp = nearest(player.pos, lowest, PAST[f]);
          while (wp < PAST[f] && dist(ROAD[wp]) < 1.5) wp++;
          if (wp > farthest) { farthest = wp; movedOn = sim.time; }
          if (wp >= PAST[f] && dist(ROAD[wp]) < 1.5) swept = true;
          const lost = swept ? [...ground].sort((a, b) => dist(a.pos) - dist(b.pos))[0] : undefined;
          input = walk(lost ? lost.pos : ROAD[wp]);
        }
      }

      // held up: he means to go on and has not moved for a second. With a foe in reach he stands and fights: that is not it
      const nearFoe = foes.length ? Math.min(...foes.map((a) => dist(a.pos))) : Infinity;
      if (dist(held) > 0.8 || nearFoe < 4) Object.assign(held, { x: player.pos.x, z: player.pos.z, t: sim.time });
      else if (sim.time - held.t > 1 && input && input.move.y > 0) {
        if (foes.length) input = walk(foes.reduce((a, b) => (dist(b.pos) < dist(a.pos) ? b : a)).pos);
        const k = Math.floor((sim.time - held.t) / 0.25);
        const side = Math.floor(k / 12) % 3;
        const p = press();
        input = { ...input, down: { ...input.down, jump: true }, pressed: { ...input.pressed, ...(p.length ? { jump: true } : {}) }, move: { x: side === 1 ? 0.7 : side === 2 ? -0.7 : 0, y: 1 } };
        if (k === 4 && p.length) say('held up: jumps');
      }
      queue.push(input);
      step(queue.length > lag ? queue.shift()! : null);
    }
  };

  /** The last of a fight is its archer: up to her, or (after three falls, or 25 s of trying) shurikens from where he sees her. */
  function climb(a: Actor, aim: (p: Vec3, down?: string[], pressed?: string[]) => InputState): InputState {
    const secs = (upFor[a.id] = (upFor[a.id] ?? 0) + FIXED_DT);
    const over = a.pos.y - player.pos.y;
    const { from: h, hers } = village();
    if (secs > 25 || falls > 2) {
      o.archers[a.id] = 'thrown at';
      const spot = a.id === CAMP_ARCHER ? xz(F.camp.fire) : { x: hers.eave.max.x + 8, z: a.pos.z - 5 };
      if (!sees(a) || dist(a.pos) > 22) return walk(spot);
      const can = sim.time - throwAt > 0.4 && player.hud().shuriken > 0;
      if (can) throwAt = sim.time;
      return aim(chest(a.pos), [], can ? ['throw'] : []);
    }
    if (a.id === CAMP_ARCHER) {
      // onto her stand: run at it and jump, twice; the ledge does the rest
      o.archers[a.id] = 'climbed to';
      return over > 0.8 && dist(a.pos) < 3.2 ? go(a.pos, ['jump'], press()) : walk(a.pos);
    }
    o.archers[a.id] = 'by the roofs';
    if (a.pos.y < hers.eave.min.y - 0.5) return walk(a.pos); // (she is down on the ground herself)
    if (roof >= 3 && player.pos.y < h.eave.min.y - 1) { roof = 0; falls++; say('falls off the roofs'); }
    if (roof < roofs.length && dist(roofs[roof]) < 1.3 && player.pos.y > roofs[roof].y - 1.5) roof++;
    if (roof > farRoof) { farRoof = roof; movedOn = sim.time; say(`roofs: ${roof} of ${roofs.length}`); }
    if (roof >= roofs.length) return go(a.pos);
    const t = roofs[roof];
    if (!t.jump) return roof < 2 ? walk(t) : go(t);
    return go(t, ['jump'], dist(t) < 6.5 ? press() : []);
  }

  try {
    run();
  } catch (e) {
    // (the camera guard, a missing method: a fault of the tool, never a death; it must not take the other attempts with it)
    o.end = 'stuck';
    o.by = `THE TOOL BROKE: ${(e as Error).message}`;
  }
  o.secs = sim.time;
  o.left = Math.max(0, player.hp());
  o.idle = sim.time - movedOn;
  o.where = `(${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)}); alive ${all.filter((a) => !gone(a)).map((a) => a.id).join(',') || 'none'}`;
  return o;
}
