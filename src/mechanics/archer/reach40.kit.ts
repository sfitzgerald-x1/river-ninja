// The bench of the 40 m bows' recorded fights: one encounter played with the old reach (30 / 34 m), the new one (40 / 44) and the new turn.
// Used by reach40.replay.test.ts (does a fight change?) and reach40.seeds.test.ts (does it get harder?). Tests only.
import { expect } from 'vitest';
import type { Actor, HitInfo, Level, SimContext } from '../../core/contract';
import { BODY_SIZE, FIXED_DT, moveDirWorld } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput, scriptedInput } from '../../core/input';
import { angleDiff, Rng, yawOf } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { alongYaw } from '../bandit/botkit';
import { fight } from '../bandit/bots';
import { decentBot, hintFor, skilledBot, type BenchEvent, type BotSense } from '../combat/bench';
import { chestOf } from '../shared/targeting';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI, ArcherActor } from './archer';
import { flightClear, solveShot } from './ballistics';

// (THE COUNTER-CHECK's BRANCH, never merged: archer.ts is main's own, which knows no other group's ground; the starting places still have to be
//  the package's, so its two functions stand here)
interface Ground { groupId: number; x: number; y: number; z: number; r: number }
const hunter = (L: Level, e: Level['spawns']['enemies'][number]): boolean => e.ambush?.hunt !== undefined && (L.hunts ?? []).some((h) => h.id === e.ambush!.hunt);
const otherGrounds = (L: Level, groupId: number): readonly Ground[] =>
  L.spawns.enemies.flatMap((e) => [
    ...[e.pos, ...(e.patrol ?? [])].map((q) => ({ groupId: e.groupId, x: q.x, y: q.y, z: q.z, r: 10 })),
    ...(e.ambush && !hunter(L, e) ? [{ groupId: e.groupId, ...e.ambush.at, r: Math.max(10, e.ambush.radius) }] : []),
  ]).filter((g) => g.groupId !== groupId);
const onGround = (list: readonly Ground[], q: { x: number; y: number; z: number }): boolean => list.some((g) => Math.abs(q.y - g.y) <= 16 && Math.hypot(q.x - g.x, q.z - g.z) <= g.r);

export type Variant = 'old' | 'reach' | 'both';
const VARIANTS: Variant[] = ['old', 'reach', 'both'];
const T = ARCHER as unknown as { maxRange: number; visionRangeAlert: number };
export const SHIPPED = { maxRange: T.maxRange, visionRangeAlert: T.visionRangeAlert };
const hitAsShipped = ArcherActor.prototype.receiveHit;
/** The numbers, and the turn (without it, a hit arrives as if it named no place it was thrown from). */
export function use(v: Variant): void {
  Object.assign(T, v === 'old' ? { maxRange: 30, visionRangeAlert: 34 } : SHIPPED);
  ArcherActor.prototype.receiveHit =
    v === 'both'
      ? hitAsShipped
      : function (this: ArcherActor, hit: HitInfo, ctx: SimContext) {
          const { thrownFrom: _dropped, ...rest } = hit as HitInfo & { thrownFrom?: unknown };
          return hitAsShipped.call(this, rest as HitInfo, ctx);
        };
}
/** Everything back as shipped (after each test). */
export function restore(): void {
  Object.assign(T, SHIPPED);
  ArcherActor.prototype.receiveHit = hitAsShipped;
}

const DEAD = new Set(['dead', 'assassinated', 'finished']);
const mix = (h: number, n: number): number => Math.imul(h ^ (Math.round(n * 1e4) | 0), 16777619) >>> 0;
export interface Run {
  /** One hash per step: every actor's place and life. */
  steps: number[];
  /** What the archers were doing on each step (only what a row prints). */
  note: string[];
  hits: number;
  arrowHits: number;
  /** Arrows loosed from beyond 30 m that hit him, one line each: who, from where, how long her draw was to be seen coming, whom he was fighting. */
  farHits: string[];
  /** How often he took the way out (STUCK), and the hits he took while he had moved less than STUCK.within in STUCK.for (arrows among them). */
  wayOut: number;
  stuckHits: number;
  stuckArrows: number;
  /** Called on every step, once somebody listens. */
  each?: () => void;
  /** Hearts lost, and how far from the archers he began (m). */
  lost: number;
  began: number;
  /** Draws begun, and those begun from farther than 30 m. */
  draws: number;
  far: number;
  /** Draws the rule of another group's ground refused (0 with the old reach: she never shot beyond 30 m). */
  refused: number;
  died: boolean;
}
const empty = (): Run => ({ steps: [], note: [], hits: 0, arrowHits: 0, farHits: [], wayOut: 0, stuckHits: 0, stuckArrows: 0, lost: 0, began: 0, draws: 0, far: 0, refused: 0, died: false });
type Shot = { shot: string; seen: boolean };
/** The widest he strayed (m): the diagonal of the box round his places. */
const span = (l: { x: number; z: number }[]) => (l.length ? Math.hypot(Math.max(...l.map((p) => p.x)) - Math.min(...l.map((p) => p.x)), Math.max(...l.map((p) => p.z)) - Math.min(...l.map((p) => p.z))) : 0);
function record(run: Run, actors: readonly Actor[], player: Actor): void {
  run.each?.();
  run.refused = actors.reduce((n, a) => n + 0 * a.id, 0);
  let h = 2166136261;
  for (const a of actors) {
    h = mix(h, a.id);
    h = mix(h, a.pos.x);
    h = mix(h, a.pos.y);
    h = mix(h, a.pos.z);
    h = mix(h, a.alive() ? 1 : 0);
  }
  run.steps.push(h);
  const c = chestOf(player);
  run.note.push(
    actors
      .filter((a): a is ArcherActor => a instanceof ArcherActor && a.alive())
      .map((a) => ({ a, d: Math.hypot(a.pos.x - c.x, a.pos.y + 1.35 - c.y, a.pos.z - c.z) }))
      .filter((x) => x.d < 60)
      .map(({ a, d }) => `#${a.id} ${d.toFixed(1)} m ${a.awareness()}${(a as unknown as Shot).seen ? ' sees him' : ''}${(a as unknown as Shot).shot !== 'none' ? ` ${(a as unknown as Shot).shot}` : ''}`)
      .join(', '),
  );
}
/** Her range to him as she takes it herself: from the BOW, which she holds out toward him, to his chest. (Measured from her body it is up to
 *  `bowForward` more, and the old bow seemed to draw from beyond 30 m.) */
function rangeOf(a: ArcherActor, c: { x: number; y: number; z: number }): number {
  const l = Math.hypot(c.x - a.pos.x, c.z - a.pos.z) || 1, k = ARCHER_AI.bowForward / l;
  return Math.hypot(a.pos.x + (c.x - a.pos.x) * k - c.x, a.pos.y + ARCHER_AI.bowHeight - c.y, a.pos.z + (c.z - a.pos.z) * k - c.z);
}
/** (a step of both between her decision and the event) */
const FAR = 30.2;
/** Count his hits and the archers' draws from the bus. */
function listen(run: Run, sim: { events: Sim['events']; actors: readonly Actor[] }, player: Actor): void {
  const time = () => run.steps.length * FIXED_DT;
  const drawn = new Map<number, number>(); // (by archer: when her last draw began)
  const trail: { x: number; z: number }[] = []; // (where he was at each hit's five seconds before: a bench player can be stuck)
  run.each = () => void trail.push({ x: player.pos.x, z: player.pos.z });
  const loosed = new Map<number, { d: number; warned: number }>(); // (…and her last arrow; she has one in the air at a time)
  sim.events.on('throw', (e) => {
    const a = e.kind === 'arrow' ? sim.actors.find((q) => q.id === e.ownerId) : undefined;
    if (!(a instanceof ArcherActor)) return;
    const c = chestOf(player);
    loosed.set(a.id, { d: rangeOf(a, c), warned: time() - (drawn.get(a.id) ?? time()) });
  });
  sim.events.on('hit', (e) => {
    if (e.targetId !== player.id || !(e.damage > 0)) return;
    run.hits++;
    const still = trail.length >= STUCK.for / FIXED_DT && span(trail.slice(-Math.round(STUCK.for / FIXED_DT))) < STUCK.within;
    if (still) run.stuckHits++;
    if (still && e.kind === 'enemyArrow') run.stuckArrows++;
    run.lost += e.damage;
    if (e.kind !== 'enemyArrow') return;
    run.arrowHits++;
    const l = loosed.get(e.attackerId);
    if (!l || l.d <= FAR) return;
    const near = sim.actors
      .filter((q) => q !== player && q.alive() && !(q instanceof ArcherActor) && q.view().awareness === 'alert')
      .map((q) => ({ q, d: Math.hypot(q.pos.x - player.pos.x, q.pos.y - player.pos.y, q.pos.z - player.pos.z) }))
      .filter((x) => x.d < 6)
      .sort((x, y) => x.d - y.d);
    run.farHits.push(`${time().toFixed(1)} s: archer ${e.attackerId} from ${l.d.toFixed(1)} m, drawn for ${l.warned.toFixed(2)} s, he at (${player.pos.x.toFixed(1)}, ${player.pos.z.toFixed(1)}), moved within ${span(trail.slice(-300)).toFixed(1)} m in the last 5 s, at him ${near.length ? near.map((x) => `${x.q.view().ninjaClass ?? x.q.view().kind} ${x.q.id} ${x.d.toFixed(1)} m`).join(', ') : 'nobody'}`);
  });
  sim.events.on('enemyTelegraph', (e) => {
    if (e.kind !== 'shoot') return;
    const a = sim.actors.find((q) => q.id === e.enemyId);
    if (!(a instanceof ArcherActor)) return;
    run.draws++;
    drawn.set(a.id, run.steps.length * FIXED_DT);
    const c = chestOf(player);
    if (rangeOf(a, c) > FAR) run.far++;
  });
}
export const changed: string[] = [];
export function compare(name: string, runs: Record<Variant, Run>): void {
  expect(runs.old.refused, `${name}: with the old reach the rule has nothing to refuse`).toBe(0);
  const says = (r: Run) => `${r.steps.length} steps, hits on him ${r.hits} (arrows ${r.arrowHits}), draws ${r.draws} (${r.far} from beyond 30 m, ${r.refused} refused on another group's ground)${r.died ? ', he died' : ''}`;
  for (const [was, is] of [['old', 'reach'], ['reach', 'both']] as [Variant, Variant][]) {
    const a = runs[was], b = runs[is];
    const n = Math.max(a.steps.length, b.steps.length);
    let k = 0;
    while (k < n && a.steps[k] === b.steps[k]) k++;
    if (k === n) {
      console.log(`[replay] ${name} ${was} -> ${is}: identical, ${says(a)}`);
      continue;
    }
    changed.push(`${name} (${is})`);
    // (what an archer did just before: a body shows a decision only some steps after it is taken)
    let j = k;
    while (j > 0 && a.note[j - 1] !== b.note[j - 1]) j--;
    console.log(`[replay] ${name} ${was} -> ${is}: CHANGED at ${(k * FIXED_DT).toFixed(2)} s | archers first differ at ${(j * FIXED_DT).toFixed(2)} s, ${was}: ${a.note[j] ?? 'over'} | ${is}: ${b.note[j] ?? 'over'} | ${was}: ${says(a)} | ${is}: ${says(b)}`);
  }
}

/** `decent`: the combat bench's average player, who also answers an archer's draw, by the same hand as the Hunt Bench's and the palace bench's: a
 *  roll across her line 0.75 s after it began (± 0.04; her aim froze at 0.65), the way he is going if he is; one draw in five he leaves unanswered.
 *  `replay`: the same without that. He answers no archer at all; so were the recorded fights played. `skilled`: rolls as an arrow reaches him. */
export type Player = 'decent' | 'replay' | 'skilled';
const ANSWER = { at: 0.75, spread: 0.04, miss: 0.2 };
/** THE WAY OUT (the lead, e2f41d9e, fixed before the 20 fights): this player runs straight at whom he has noticed, and stands at a wall for as long as
 *  it takes. If he has moved less than `within` m in `for` s while he wanted to go somewhere, he goes along the wall for `along` s, one way, and the
 *  next time the other. The same for both reaches; it knows nothing of archers, arrows or distance. Not for `replay`, who stays as recorded. */
const STUCK = { within: 1, for: 1.5, along: 1 };
type Vec = { x: number; y: number; z: number };
/** A place on foot 35 to 45 m from them, in the line of one of them: the `play`th of the five nearest to the way he would come (`way`, a yaw). */
function afar(sim: Sim, mine: readonly Actor[], c: Vec, way: number, play: number): Vec | null {
  const ph = sim.physics, out: { p: Vec; turn: number }[] = [];
  for (const d of [40, 37, 43])
    for (let k = 0; k < 72; k++) {
      const yaw = (k * Math.PI) / 36, x = c.x + d * Math.sin(yaw), z = c.z + d * Math.cos(yaw);
      if (ph.terrain.normal(x, z).y < 0.8) continue;
      const y = ph.terrainHeight(x, z), water = ph.waterAt(x, z);
      if (water && water.surfaceY > y) continue;
      if (!ph.isFree(bodyBox({ pos: { x, y: y + 0.05, z }, radius: BODY_SIZE.ninja.radius, height: BODY_SIZE.ninja.height }))) continue;
      if (!mine.some((a) => ph.lineOfSight({ x: a.pos.x, y: a.pos.y + 1.35, z: a.pos.z }, { x, y: y + 1.02, z }))) continue;
      out.push({ p: { x, y: y + 0.3, z }, turn: Math.abs(angleDiff(yaw, way)) });
    }
  out.sort((a, b) => a.turn - b.turn);
  return out.length ? out[(play - 1) % Math.min(5, out.length)].p : null;
}

/** ALARMED STARTS: the places on foot from which one of them has a legal shot at him from beyond 30 m: her arrow gets there, he is on no quiet ground
 *  and on no other group's (the conditions of src/poc/vfx/archerSign.test.ts). The `play`th of 20 spread over all of them. */
function shotAt(sim: Sim, L: ReturnType<typeof buildJourney>, mine: readonly Actor[], play: number): Vec | null {
  const ph = sim.physics, ctx = sim.context(emptyInput(), FIXED_DT), out: Vec[] = [];
  for (const m of mine) {
    const her = m as unknown as ArcherActor, others = otherGrounds(L, her.groupId);
    for (let k = 0; k < 72; k++)
      for (const d of [32, 35, 38]) {
        const yaw = (k * Math.PI) / 36, u = { x: Math.sin(yaw), z: Math.cos(yaw) }, x = her.pos.x + d * u.x, z = her.pos.z + d * u.z;
        if (ph.terrain.normal(x, z).y < 0.8) continue;
        const y = ph.terrainHeight(x, z), water = ph.waterAt(x, z), p = { x, y, z };
        if ((water && water.surfaceY > y) || her.inNoDrawZone(ctx, p) || onGround(others, p)) continue;
        if (!ph.isFree(bodyBox({ pos: { x, y: y + 0.05, z }, radius: BODY_SIZE.ninja.radius, height: BODY_SIZE.ninja.height }))) continue;
        const bow = { x: her.pos.x + u.x * ARCHER_AI.bowForward, y: her.pos.y + ARCHER_AI.bowHeight, z: her.pos.z + u.z * ARCHER_AI.bowForward }, chest = { x, y: y + 1.02, z };
        const range = Math.hypot(chest.x - bow.x, chest.y - bow.y, chest.z - bow.z), shot = solveShot(bow, chest);
        if (range > 30.5 && range < 39.5 && shot.reachable && ph.lineOfSight(bow, chest) && flightClear(ph, bow, shot.vel, shot.flight, 0)) out.push({ x, y: y + 0.3, z });
      }
  }
  return out.length ? out[Math.floor((((play - 1) % 20) * out.length) / 20)] : null;
}

/** `play`: the bot's own seed; `far`: he sets out 35 to 45 m from them, on foot and in the line of one of them, not from 18 m. `alarmed`: these
 *  archers know of him as he sets out (from afar nobody notices him before he is much nearer, and the long bow would have nothing to do). */
export function encounter(seed: number, g: number, play = seed, far = false, who: Player = 'replay', alarmed = false): Run {
  const run = empty();
  const L = buildJourney(seed);
  const sim = new Sim(L);
  const gates = new GateController(sim, { swing: true });
  const step = (i: ReturnType<typeof emptyInput>) => {
    sim.step(i, FIXED_DT);
    gates.step();
  };
  const player = components.createPlayer(sim, L) as unknown as Actor & {
    respawn(p: unknown, c: unknown): void;
    health: { hp: number; max: number };
    view(): never;
    hud(): { hp: number; shuriken: never; abilities?: never[]; prompt?: never };
  };
  components.spawnEnemies(sim, L);
  const all = sim.actors.filter((a) => a !== (player as Actor)) as (Actor & { groupId?: number; view(): { anim: string; awareness?: string } })[];
  const mine = all.filter((a) => a instanceof ArcherActor && a.groupId === g);
  const mean = (k: 'x' | 'y' | 'z') => mine.reduce((s, a) => s + a.pos[k], 0) / mine.length;
  const c = { x: mean('x'), y: mean('y'), z: mean('z') };
  const off = (p: { x: number; z: number }) => Math.hypot(p.x - c.x, p.z - c.z);
  const cp = L.checkpoints.map((k) => k.pos).filter((p) => off(p) > 15).sort((p, q) => off(p) - off(q))[0];
  // (18 m from her toward the nearest checkpoint, as the identity bench has always begun)
  const near = { x: c.x + ((cp.x - c.x) / off(cp)) * 18, y: Math.max(cp.y, c.y) + 4, z: c.z + ((cp.z - c.z) / off(cp)) * 18 };
  const from = (alarmed ? shotAt(sim, L, mine, play) : far ? afar(sim, mine, c, yawOf({ x: cp.x - c.x, y: 0, z: cp.z - c.z }), play) : null) ?? near;
  run.began = off(from);
  // (the skilled player has no dice of his own: he sets out a little later in every run, or 20 runs would be three)
  for (let k = 0; k < 10 + (who === 'skilled' ? (play - 1) * 11 : 0); k++) step(emptyInput());
  player.respawn({ x: from.x, y: sim.physics.groundHeight(from.x, from.z, from.y).y, z: from.z }, sim.context(emptyInput(), FIXED_DT));
  player.health.max = player.health.hp = 6;
  if (alarmed) for (const a of mine) (a as unknown as ArcherActor).notice(sim.context(emptyInput(), FIXED_DT), player.pos, 'group');
  const log: BenchEvent[] = [];
  sim.events.onAny((type, p) => log.push({ type: type as never, p: p as Record<string, unknown>, time: sim.time }));
  listen(run, sim, player);
  const bot = (who === 'skilled' ? skilledBot : decentBot)(hintFor())(new Rng(play * 101 + g));
  // (his answers to her draws: dice of their own, so that the rest of him plays as in `replay` until he first uses one)
  const dice = new Rng(play * 7919 + g);
  const rolls: { t: number; id: number }[] = [];
  let seen = log.length;
  const trail: { x: number; z: number }[] = [];
  let wanted = 0, aside = 0, side = play % 2 ? 1 : -1, wall = 0;
  /** What he does on this step: his own wish, or the way out. */
  const go = (i: ReturnType<typeof emptyInput>, rolling = false): void => {
    trail.push({ x: player.pos.x, z: player.pos.z });
    const d = moveDirWorld(i), n = Math.round(STUCK.for / FIXED_DT);
    wanted = Math.hypot(d.x, d.z) > 0.1 ? wanted + 1 : 0;
    if (who !== 'replay' && aside <= 0 && wanted >= n && trail.length >= n && span(trail.slice(-n)) < STUCK.within) {
      aside = Math.round(STUCK.along / FIXED_DT);
      wall = yawOf(d) + (side * Math.PI) / 2;
      side = -side;
      run.wayOut++;
    }
    if (aside > 0) {
      aside--;
      wanted = 0;
      if (!rolling) return step(alongYaw(player, wall, null, ['forward']));
    }
    step(i);
  };
  for (let k = 0; k < 75 / FIXED_DT && player.alive(); k++) {
    const events = log.slice(seen);
    seen = log.length;
    if (who === 'decent')
      for (const e of events)
        if (e.type === 'enemyTelegraph' && e.p.kind === 'shoot' && dice.next() >= ANSWER.miss) rolls.push({ t: e.time + ANSWER.at + (dice.next() * 2 - 1) * ANSWER.spread, id: e.p.enemyId as number });
    const foes = all.filter((a) => a.alive() && (a.view().awareness ?? 'unaware') !== 'unaware' && Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < 45);
    if (!foes.length) go(alongYaw(player, Math.atan2(c.x - player.pos.x, c.z - player.pos.z), null, ['forward', 'sprint']));
    else {
      const hud = player.hud();
      const sense = {
        t: sim.time, me: player.view(), hp: hud.hp, ammo: hud.shuriken, abilities: hud.abilities ?? [], prompt: hud.prompt ?? null,
        enemies: foes.map((e) => e.view()).filter((v) => !DEAD.has(v.anim)),
        projectiles: (sim.projectiles as unknown as { view(): { owner: string; stuck?: boolean } }[]).map((q) => q.view()).filter((v) => v.owner !== player.faction && !v.stuck),
        events,
        dist: (v: { pos: { x: number; z: number } }) => Math.hypot(v.pos.x - player.pos.x, v.pos.z - player.pos.z),
        chest: (v: { pos: { x: number; y: number; z: number } }) => ({ x: v.pos.x, y: v.pos.y + 1, z: v.pos.z }),
        aim: (target: { x: number; y: number; z: number }, down = [], pressed = [], released = []) => {
          const o = chestOf(player);
          const d = { x: target.x - o.x, y: target.y - o.y, z: target.z - o.z };
          const l = Math.hypot(d.x, d.y, d.z) || 1;
          const u = { x: d.x / l, y: d.y / l, z: d.z / l };
          const i = scriptedInput(down, pressed, released, yawOf(u));
          i.cameraPos = { x: o.x - u.x * 0.5, y: o.y - u.y * 0.5, z: o.z - u.z * 0.5 };
          i.aimDir = u;
          i.cameraPitch = Math.asin(Math.max(-1, Math.min(1, u.y)));
          return i;
        },
      };
      // (always asked, so that he keeps count of what he sees; the roll takes the place of what he would have done on this step)
      let input = bot(sense as unknown as BotSense), rolling = false;
      while (rolls.length && rolls[0].t < sim.time - 0.1) rolls.shift();
      if (rolls.length && rolls[0].t <= sim.time + 1e-9) {
        const her = all.find((a) => a.id === rolls[0].id);
        rolls.shift();
        if (her?.alive() && (her.view() as { telegraph?: string }).telegraph === 'shoot') {
          const l = Math.hypot(her.pos.x - player.pos.x, her.pos.z - player.pos.z) || 1;
          const right = -((her.pos.z - player.pos.z) / l) * player.vel.x + ((her.pos.x - player.pos.x) / l) * player.vel.z; // (his speed to the right as he faces her)
          input = sense.aim({ x: her.pos.x, y: her.pos.y + 1, z: her.pos.z }, [(Math.abs(right) > 1 ? right > 0 : dice.chance(0.5)) ? 'right' : 'left'] as never, ['dodge'] as never);
          rolling = true;
        }
      }
      go(input, rolling);
    }
    record(run, sim.actors, player);
  }
  run.died = !player.alive();
  return run;
}
export function kingFight(kind: 'decent' | 'skilled', seed: number): Run {
  const run = empty();
  let player: Actor | undefined;
  const r = fight(kind, seed, {
    camp: 'fort',
    onStep: (w) => {
      if (!player) {
        player = w.sim.actors.find((a) => a.faction === 'player')!;
        listen(run, w.sim, player);
      }
      record(run, w.sim.actors, player);
    },
  });
  run.died = r.died;
  return run;
}
export const thrice = (play: () => Run): Record<Variant, Run> => {
  const out = {} as Record<Variant, Run>;
  for (const v of VARIANTS) {
    use(v);
    out[v] = play();
  }
  return out;
};

const LIMIT = Number((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.REACH40_RUNS) || Infinity;
const median = (l: number[]) => {
  const s = [...l].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const sum = (l: Run[], k: 'draws' | 'far' | 'arrowHits' | 'lost') => l.reduce((n, r) => n + r[k], 0);

/** The first step on which two runs differ (−1: none). */
const parts = (a: Run, b: Run): number => {
  for (let i = 0; i < Math.max(a.steps.length, b.steps.length); i++) if (a.steps[i] !== b.steps[i]) return i;
  return -1;
};
export const whole = (r: Run): string => (r.steps.reduce((h, s) => mix(h, s), 2166136261) >>> 0).toString(16);
/** The same encounters with the old reach and with the new one (and its turn), printed run by run. THE KING's FORT (group 2) KEEPS ITS SHORT BOWS
 *  (Fort.shortBows; the lead, f827d2bd): there every fight is the same, step for step. (Its first 20 with the 40 m bow missed his bar, at most 2
 *  more deaths and half a heart at the median: 6 to 9, 10 to 17 and 2 to 4 of 20 died. The bar stays for the day the fort learns it.) */
export function pair(g: number, runs: number, far: boolean, who: Player, alarmed = false): void {
  const n = Math.min(runs, LIMIT), old: Run[] = [], now: Run[] = [];
  for (let k = 1; k <= n; k++) {
    const seed = ((k - 1) % 3) + 1; // (the journey's three seeds in turn; the player's own differs in every run)
    use('old');
    old.push(encounter(seed, g, k, far, who, alarmed));
    use('both');
    now.push(encounter(seed, g, k, far, who, alarmed));
  }
  const at = old.map((r) => r.began);
  const name = `${who}, group ${g}, begun ${Math.min(...at).toFixed(0)}-${Math.max(...at).toFixed(0)} m from them${alarmed ? ', the archers alarmed' : ''}`;
  // (THE LEAD: this first. Fewer than 10 of 20 fights with a draw from beyond 30 m, and the row says nothing about the long bow)
  if (g === 2) console.log(`[seeds] FAR DRAWS ${name}: in ${now.filter((r) => r.far > 0).length} of ${n} fights with the new reach`);
  const count = (l: Run[], k: 'wayOut' | 'stuckHits' | 'stuckArrows') => l.reduce((q, r) => q + r[k], 0);
  const say = (l: Run[]) => `died ${l.filter((r) => r.died).length} of ${n}, hearts lost ${sum(l, 'lost')} (median ${median(l.map((r) => r.lost))}), arrow hits ${sum(l, 'arrowHits')} (${l.reduce((q, r) => q + r.farHits.length, 0)} loosed from beyond 30 m), draws ${sum(l, 'draws')} (${sum(l, 'far')} from beyond 30 m); the way out ${count(l, 'wayOut')} times, hits while he had moved less than 1 m in 1.5 s ${count(l, 'stuckHits')} (arrows ${count(l, 'stuckArrows')})`;
  old.forEach((a, i) => {
    const b = now[i], one = (r: Run) => `${r.died ? `dies at ${(r.steps.length / 60).toFixed(0)} s` : 'lives'}, lost ${r.lost}, arrows ${r.arrowHits}, draws ${r.draws} (${r.far} far)`;
    console.log(`[seeds] ${name}, run ${i + 1}: old ${one(a)} | new ${one(b)}`);
    if (g === 2) console.log(`[seeds] HASH ${name}, run ${i + 1}: old ${a.steps.length} steps ${whole(a)} | new ${b.steps.length} steps ${whole(b)} | first step that differs: ${parts(a, b)}`);
    for (const h of b.farHits) console.log(`[seeds] FAR HIT ${name}, run ${i + 1}: ${h}`);
  });
  console.log(`[seeds] SUM ${name}: old ${say(old)} | new ${say(now)}`);
  // (soft: one that fails does not keep the others from being judged)
  expect.soft(sum(old, 'far'), 'the old bow never begins a draw from beyond 30 m').toBe(0);
  if (g === 2) old.forEach((a, i) => expect.soft(parts(a, now[i]), `run ${i + 1}: the same fight, step for step`).toBe(-1));
  if (g === 2 && n === 20 && who !== 'replay') { // (who answers no archer is no measure of a warning)
    expect.soft(now.filter((r) => r.died).length - old.filter((r) => r.died).length, 'more deaths').toBeLessThanOrEqual(2);
    expect.soft(median(now.map((r) => r.lost)) - median(old.map((r) => r.lost)), 'more hearts at the median').toBeLessThanOrEqual(0.5);
  }
}
