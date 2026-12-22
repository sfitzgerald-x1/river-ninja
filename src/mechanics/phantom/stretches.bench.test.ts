// STRETCHES (test-only; the Mechanics Lead, 2026-12-22): the unit the user's shrine rule makes — from one shrine, or a mini-boss's fall
// (now a save), to the next shrine, begun at full hearts, hearts carried from fight to fight. A death takes the world back to the last save
// (the user, 2026-12-22), so every attempt is INDEPENDENT: a fresh level, player and combat kit each time; nothing carries over, a stealth
// kill's and a finisher's heal included. TWO KITS (the user, 2026-12-22: he starts with 4 hearts and 3 shurikens and FINDS up to three more of
// each; hearts by kill count are gone): NOTHING found, and HALF found. THE BAR (18:17, starting figures): with HALF the ORDINARY player
// succeeds in 6 to 8 attempts of 10 with 1 to 3 hearts left at the median, the DECENT one in at least 9 of 10; with NOTHING the ordinary
// one in at least 4 of 10, the decent one in at least 8. A clean attempt of the decent player takes at most 4 minutes.
// Grown from the summer coder's village test (villageFights.measure.test.ts, 2e294899) and the combat coder's fighter (combat/fighter.ts).
//
// THE GAME, as far as it is here: the real level (buildJourney(1)), the save applied the game's way (beaten forts open, their garrisons
// gone), the real player, enemies, gates and ink caches, the game's camera. No heart comes back by waiting
// (switched off below; one that comes back without a named cause stops the run). HE walks the game's main line (chainOf(chainOfLevel)), fights whoever has noticed him and is in his sight,
// and walks on when nobody is: he never looks for a fight. NOT here: a missed jump (the gap and the slot gorge are done by the walking
// bot's scripts).
//
// On GitHub (on-demand.yml passes no settings) a row is a small file in stretchrows/ that sets these and loads this one.
// Run: STRETCH=empress|opening|king1|king2 [ST_PLAYER=own|weak] [ST_KIT=half|nothing] [ST_N=40] [ST_FROM=1] [ST_MID=1 the shrine on the way heals and saves, 0 it is
//      not there] [ST_TRACE=1] npx vitest run --maxWorkers=1 --testTimeout=0 src/mechanics/phantom/stretches.bench.test.ts
import { describe, expect, it } from 'vitest';
import type { Actor, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import * as CAMERA from '../../core/camera';
import { GateController } from '../../core/gates';
import { scriptedInput } from '../../core/input';
import { Rng, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { Pickups } from '../../game/pickups';
import { components } from '../../game/registry';
import { healAtShrine, ShrineTracker, shrinesOf } from '../../game/resume';
import { applySaveToLevel } from '../../game/runSave';
import { chainOfLevel } from '../../world/ascent/closure';
import { buildJourney, JOURNEY_PARTS } from '../../world/ascent/journey';
import { LEG3_GORGE } from '../../world/journey/leg3';
import { LEG3_SLOT } from '../../world/relief';
import { chainAt, chainOf, type ChainPt } from '../../world/shrines';
import { decentBot, hintFor, withAbilities, withHeavyPlay, type BenchEvent, type BotSense } from '../combat/bench';
import { beforeBlow, everyStrike, fighterBot, GameEye, senseFor, viewOf } from '../combat/fighter';
import { DECENT, lagFrames, ORDINARY, type PlayerSettings, standardPlayer } from './standardPlayers.copy.testkit';
import { longJump, slotChain } from '../player/jumpkit';
import { HEALTH_RULES } from '../player/player';
import { COMBAT } from '../shared/tuning';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const env = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;

// NO HEART COMES BACK BY WAITING (the user, 2026-12-22: "only shrines, stealth kills, finishers and finds heal"): the game's switch is
// REWARD.regenByWaiting = false, which the player reads through HEALTH_RULES (copied from REWARD as the module loads: setting REWARD here
// would do nothing). A head without the switch: the wait before the first heart is made endless. Neither there: no run.
const RULES = HEALTH_RULES as unknown as Record<string, unknown>;
const NO_WAIT = 'regenByWaiting' in RULES ? 'off by regenByWaiting' : 'regenDelay' in RULES ? 'off by an endless regenDelay (this head has no regenByWaiting)' : null;
if (!NO_WAIT) throw new Error('hearts by waiting cannot be switched off on this head');
if ('regenByWaiting' in RULES) RULES.regenByWaiting = false;
else RULES.regenDelay = Infinity;

interface Stretch {
  title: string;
  /** a fort whose fall is the start (just inside its opened seal), a shrine, or the run's spawn */
  from: { fort: number } | { shrine: number } | 'spawn';
  to: number;
  /** a shrine on the way: ST_MID=1 heals him to full once and is where he resumes; 0: it is not there */
  mid?: number;
  groups: number[];
  /** hearts and shurikens, by what he has found so far */
  kits: Record<'nothing' | 'half', readonly [hearts: number, shurikens: number]>;
  powers: string[];
  beaten: number[];
}
const STRETCHES: Record<string, Stretch> = {
  empress: { title: "Empress's exit -> Gorge shrine", from: { fort: 2 }, to: 15, mid: 13, groups: [230, 231, 233, 232], kits: { nothing: [4, 3], half: [5, 4] }, powers: ['berserk', 'fire'], beaten: [1, 2] },
  opening: { title: 'start -> Sakura shrine', from: 'spawn', to: 1, groups: [14, 300, 15, 16, 1], kits: { nothing: [4, 3], half: [4, 3] }, powers: [], beaten: [] },
  king1: { title: "King's exit -> Hamlet shrine", from: { fort: 1 }, to: 8, groups: [3, 4, 200, 201], kits: { nothing: [4, 3], half: [5, 3] }, powers: ['berserk'], beaten: [1] },
  king2: { title: 'Hamlet shrine -> Spur shrine', from: { shrine: 8 }, to: 10, groups: [202, 203], kits: { nothing: [4, 3], half: [5, 3] }, powers: ['berserk'], beaten: [1] },
};
const NAME = env.STRETCH ?? '';
const MID = env.ST_MID !== '0';
const KIT = (env.ST_KIT ?? 'half') as 'nothing' | 'half';
if (KIT !== 'nothing' && KIT !== 'half') throw new Error(`no kit '${KIT}'`);

/** WHO PLAYS (a setting: the Lead's ordinary and decent players come as one frozen file). `lag`: frames his hands are late. */
/**
 * THE STRETCH PLAYERS (frozen by the Mechanics Lead, 2026-12-22 21:45, before any counted row; changed only by his word): the palace's
 * player with FOUR HABITS, the same for both and no others: he throws at an enemy the sword cannot reach (below: 3 s without getting
 * nearer); Berserk when two enemies are within 4 m; Fire at the nearest, 4 to 14 m off; a finisher when the game offers it. His roll
 * comes before all of them. NEVER: Phase in a fight, the heavy stroke, the charged circle, a stealth kill, a retreat, hiding.
 */
const withHabits = (set: PlayerSettings) => (o: Parameters<typeof standardPlayer>[1]): { decide(s: BotSense): InputState | null } => {
  const him = standardPlayer(set, o);
  let now: InputState | null = null;
  const powers = withAbilities(() => () => now!)(new Rng(o.seed));
  return {
    decide(s) {
      now = him.decide(s);
      const near = s.enemies.reduce<BotSense['enemies'][number] | null>((b, e) => (!b || s.dist(e) < s.dist(b) ? e : b), null);
      if (!near || !now || (now.pressed as B).dodge) return now;
      if (s.prompt === 'Finish') return s.aim(s.chest(near), [], ['attack']);
      return powers({ ...s, abilities: (s.abilities ?? []).filter((a) => a.id !== 'phase') });
    },
  };
};
interface Who { lag: (seed: number) => number; bot: Partial<Parameters<typeof fighterBot>[0]>; powers: boolean; make?: (o: Parameters<typeof standardPlayer>[1]) => { decide(s: BotSense): InputState | null } }
const PLAYERS: Record<string, Who> = {
  // NOT one of the Lead's two: the shared fighter's defaults (0.25 s to react, 1 strike in 5 missed), rolling before the blow of a long tell
  own: {
    lag: (seed) => seed % 4,
    powers: true,
    bot: { swords: withAbilities(withHeavyPlay(decentBot(hintFor()))), notice: (k) => (k.landsAt - k.shownAt > 0.7 ? beforeBlow(0.17)(k) : everyStrike(k)) },
  },
  // THE DECENT PLAYER, the palace bench's (7c6773c9, standardPlayers.testkit.ts): never throws, never uses a power, the heavy stroke or a
  // finisher, never answers an arrow. Not proven there yet: counted rows need ST_FROZEN=<the commit he is frozen at>
  decent: { lag: lagFrames, powers: true, bot: {}, make: (o) => standardPlayer(DECENT, o) },
  // THE TWO THE STRETCHES ARE JUDGED BY
  sdecent: { lag: lagFrames, powers: true, bot: {}, make: withHabits(DECENT) },
  sordinary: { lag: lagFrames, powers: true, bot: {}, make: withHabits(ORDINARY) },
  // the control: he answers 1 strike in 10, half a second late, and has no powers
  weak: { lag: () => 6, powers: false, bot: { miss: 0.9, swords: decentBot(), notice: (k) => ({ at: k.shownAt + 0.5, way: 'in' }) } },
};
const WHO_NAME = env.ST_PLAYER ?? 'own';
const WHO = PLAYERS[WHO_NAME];
if (!WHO) throw new Error(`no player '${WHO_NAME}'`);
if (WHO.make && !env.ST_FROZEN && env.ST_TRACE !== '1') throw new Error(`'${WHO_NAME}' is not frozen yet: ST_FROZEN=<commit>`);

let base: { L: Level; ch: ChainPt[]; gap: B } | null = null;
function journey(): { L: Level; ch: ChainPt[]; gap: B } {
  if (!base) {
    const L = buildJourney(1);
    base = { L, ch: chainOf(chainOfLevel(L) as { x: number; y: number; z: number }[]), gap: (JOURNEY_PARTS.get(L) as B)?.legs?.[0]?.checks?.gap ?? null };
  }
  return base;
}
/** metres along the main line of the place on it nearest to p, looking only from `lo` to `hi` */
function along(ch: ChainPt[], p: { x: number; z: number }, lo = -Infinity, hi = Infinity): number {
  let best = Infinity, at = Math.max(0, lo);
  for (let i = 0; i + 1 < ch.length; i++) {
    const a = ch[i], b = ch[i + 1];
    if (b.s < lo || a.s > hi) continue;
    const l = b.s - a.s || 1e-9;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (l * l)));
    const d = Math.hypot(p.x - a.x - (b.x - a.x) * t, p.z - a.z - (b.z - a.z) * t);
    if (d < best) (best = d), (at = a.s + l * t);
  }
  return at;
}
const mid = (b: { min: Vec3; max: Vec3 }): Vec3 => ({ x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 });

interface Plan { s0: number; s1: number; before: number[] }
function planOf(st: Stretch): Plan {
  const { L, ch } = journey();
  const shrine = (id: number) => {
    const c = L.checkpoints.find((q) => q.id === id && q.shrine);
    if (!c) throw new Error(`no shrine ${id} on this level`);
    return along(ch, c.pos);
  };
  const s0 = st.from === 'spawn' ? along(ch, L.spawns.player) : 'shrine' in st.from ? shrine(st.from.shrine) : along(ch, mid((L.forts.find((f) => f.id === (st.from as { fort: number }).fort) as B).seal[0])) - 6;
  const s1 = shrine(st.to);
  const mine = L.spawns.enemies.filter((e) => st.groups.includes(e.groupId as number));
  for (const g of st.groups) if (!mine.some((e) => e.groupId === g)) throw new Error(`no group ${g} on this level`);
  // everybody of an earlier fight is dead; so are the beaten forts' garrisons (applySaveToLevel)
  const before = L.spawns.enemies.filter((e) => !mine.includes(e) && along(ch, e.pos) < s0 + 1).map((e) => e.id);
  return { s0, s1, before };
}

interface Try {
  end: 'arrived' | 'died' | 'stuck' | 'timeout';
  secs: number;
  left: number;
  max: number;
  /** by group: his hearts and the time as its first member noticed him; hearts it took; whether all its members fell */
  fights: Record<string, { hearts: number; at: number; lost: number; cleared: boolean; woke: boolean }>;
  /** the group that struck the last blow */
  killer: string | null;
  by: Record<string, number>;
  other: number;
  killed: number[];
  spent: number[];
  midAt: number | null;
  midHealed: number;
  healed: number;
  healedBy: Record<string, number>;
  falls: number;
  powers: number;
  throws: number;
  finishers: number;
  s: number;
  where: string;
  farthest: number;
}

function attempt(st: Stretch, plan: Plan, seed: number): Try {
  const J = journey(), ch = J.ch;
  const L = structuredClone(J.L);
  const [HEARTS, SHURIKENS] = st.kits[KIT];
  (COMBAT as B).shurikenMax = SHURIKENS; // (read live by the player's combat: before he is made, so that his hand starts full)
  const forts = L.forts.filter((f) => st.beaten.includes(f.id));
  applySaveToLevel(L, { beaten: forts.map((f) => ({ fortId: f.id, boss: (L.spawns.enemies.find((e) => e.id === (f as B).bossSpawnId) as B)?.boss })) as B, killed: [...plan.before], spent: [] });
  if (st.mid !== undefined && !MID) L.checkpoints = L.checkpoints.filter((c) => c.id !== st.mid);
  // who is there: the stretch's own, and whoever stands up to 60 m past its end; never a boss
  L.spawns.enemies = L.spawns.enemies.filter((e) => e.kind !== 'shogun' && along(ch, e.pos) < plan.s1 + 60);
  const groupOf = new Map(L.spawns.enemies.map((e) => [e.id, e.groupId as number]));
  const ambush = new Set(L.spawns.enemies.filter((e) => (e as B).ambush).map((e) => e.id));
  const probe = new PhysicsWorld(L);
  const s0 = plan.s0;
  const a0 = chainAt(ch, s0);
  const yAt = (s: number) => { const k = ch.findIndex((q) => q.s >= s); return ch[k < 0 ? ch.length - 1 : k].y; };
  L.spawns.player = { x: a0.x, y: probe.groundHeight(a0.x, a0.z, yAt(s0) + 2).y + 0.02, z: a0.z };
  L.spawns.playerYaw = a0.yaw;

  const sim = new Sim(L, { activation: true });
  const gates = new GateController(sim);
  const player = components.createPlayer(sim, L) as B;
  if (WHO.powers) for (const p of st.powers) player.grantAbility(p);
  components.spawnSome(sim, L, L.spawns.enemies);
  const all = (sim.actors as Actor[]).filter((a) => a !== player);
  const eye = new GameEye(sim.physics, player, a0.yaw);
  // (the game's lens looks past slim trunks, #521: opt-in there, so here; GameEye calls the plain follow)
  const passes = (CAMERA as B).cameraPasses;
  if (passes) {
    const follow = eye.cam.follow.bind(eye.cam);
    (eye.cam as B).follow = (feet: Vec3, dt: number, ph: B, opts: B = {}) => follow(feet, dt, ph, { ...opts, passes });
  }
  const caches = Pickups.of(L);
  const shrines = new ShrineTracker(shrinesOf(L));
  const mineKilled = new Set<number>();
  const o: Try = { end: 'timeout', secs: 0, left: 0, max: 0, fights: {}, killer: null, by: {}, other: 0, killed: [], spent: [], midAt: null, midHealed: 0, healed: 0, healedBy: {}, falls: 0, powers: 0, throws: 0, finishers: 0, s: s0, where: '', farthest: 0 };
  let events: BenchEvent[] = [];
  let lastBy: string | null = null, hitNow = false;
  const nameOf = (id: number) => (groupOf.has(id) ? String(groupOf.get(id)) : '?');
  sim.events.onAny((type, p) => events.push({ type: type as never, p: p as unknown as Record<string, unknown>, time: sim.time }));
  sim.events.on('hit', (e: B) => {
    if (e.killed && e.attackerId === player.id) {
      mineKilled.add(e.targetId);
    }
    if (e.targetId === player.id && (e.damage ?? 0) > 0) (lastBy = nameOf(e.attackerId)), (hitNow = true);
  });
  sim.events.on('finisher', (e: B) => { if (e.attackerId === player.id) o.finishers++; });
  sim.events.on('pickup', (e: B) => o.spent.push(e.id));
  sim.events.on('abilityUsed', (e: B) => { if (e.ownerId === player.id) o.powers++; });
  const gone = (a: Actor) => a.hp() <= 0;
  const awake = (a: Actor) => !gone(a) && (a as B).awareness() !== 'unaware';
  const dist = (a: { x: number; z: number }) => Math.hypot(a.x - player.pos.x, a.z - player.pos.z);
  const chest = (p: Vec3) => ({ x: p.x, y: p.y + 1.1, z: p.z });
  const sees = (a: Actor) => sim.physics.lineOfSight(chest(player.pos), chest(a.pos));
  let hp = 0, arrived = false;
  const raw = sim.step.bind(sim);
  // ONE STEP OF THE GAME: every driver goes through it, the jump scripts too
  (sim as B).step = (i: InputState | null, dt: number) => {
    events = [];
    hitNow = false;
    const c = raw(eye.see(i), dt);
    gates.step();
    caches.step(player, sim.events);
    const now = player.hp();
    if (now < hp) {
      if (hitNow && lastBy) o.by[lastBy] = (o.by[lastBy] ?? 0) + hp - now;
      else o.other += hp - now; // (a fall, fire: nobody's blow)
      const f = hitNow && lastBy ? o.fights[lastBy] : null;
      if (f) f.lost += hp - now;
      if (now <= 0) o.killer = hitNow && lastBy ? lastBy : 'the ground';
    } else if (now > hp && hp > 0) {
      const why = events.find((e) => ['heal', 'pickup'].includes(e.type as string));
      if (!why) throw new Error(`a heart came back at ${sim.time.toFixed(1)} s with no cause: by waiting?`);
      const name = (why.type as string) === 'heal' ? String(why.p.source) : 'ink cache';
      o.healed += now - hp;
      o.healedBy[name] = (o.healedBy[name] ?? 0) + now - hp;
    }
    hp = now;
    for (const a of all) if (awake(a)) o.fights[nameOf(a.id)] ??= { hearts: now, at: +sim.time.toFixed(1), lost: 0, cleared: false, woke: true };
    const cp = shrines.step({ pos: player.pos, alive: player.alive(), grounded: player.view().grounded } as B, false);
    if (cp && cp.id === st.mid) {
      o.midAt = +sim.time.toFixed(1);
      o.midHealed = healAtShrine(player, sim.events as B); // (the game's own rule, #531)
      hp = player.hp();
    }
    if (cp && cp.id === st.to) arrived = true;
    return c;
  };
  player.health.max = player.health.hp = HEARTS;
  for (let k = 0; k < 10; k++) sim.step(null as B, FIXED_DT);
  player.health.hp = player.health.max;
  hp = player.hp();
  if (player.maxHp() !== HEARTS || player.hud().shuriken !== SHURIKENS) throw new Error(`he starts with ${player.maxHp()} hearts and ${player.hud().shuriken} shurikens, not ${HEARTS} and ${SHURIKENS}`);

  const given = { eye, seed, physics: sim.physics, view: viewOf(all) };
  const bot = WHO.make ? WHO.make({ ...given, heavies: new Set(all.filter((a) => (a as B).view().ninjaClass === 'heavy').map((a) => a.id)) }) : fighterBot({ ...given, ...WHO.bot });
  const lag = WHO.lag(seed);
  const queue: (InputState | null)[] = [];
  const say = (m: string) => { if (env.ST_TRACE === '1') console.log(`[trace] #${seed} ${sim.time.toFixed(1)} s, ${(o.s - plan.s0).toFixed(0)} m, ${player.hp()} hearts, (${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)}): ${m}`); };
  const go = (x: number, z: number, down: string[] = [], pressed: string[] = []) => scriptedInput(['forward', ...down] as B, pressed as B, [], Math.atan2(x - player.pos.x, z - player.pos.z));

  // THE TWO JUMPS of the main line, by the journey's walking bot (journeyWalk.test.ts)
  const E = LEG3_GORGE.faces.find((f) => f.side === LEG3_GORGE.entryFace)!.box, lip3 = LEG3_SLOT.deck.lip;
  const jumps: { name: string; s: number; run: Vec3; over: () => boolean; jump: () => void; done: boolean }[] = [];
  if (J.gap) {
    const G = J.gap, cx = (G.south.min.x + G.south.max.x) / 2;
    const run = { x: cx, y: G.south.max.y, z: G.south.max.z - 4 };
    jumps.push({ name: 'the gap', s: along(ch, run), run, done: false, over: () => player.pos.z > G.north.min.z - 0.1 && player.pos.y > G.north.max.y - 1, jump: () => void longJump(sim, player, { target: { x: (G.north.min.x + G.north.max.x) / 2, z: G.north.min.z + 2 }, rise: 0, onto: 'solid' } as B) });
  }
  {
    const run = { x: E.min.x - 3.5, y: 0, z: lip3 - 6.5 };
    jumps.push({ name: 'the slot gorge', s: along(ch, run), run, done: false, over: () => player.pos.z >= LEG3_SLOT.far.lip - 1.3 && player.view().grounded, jump: () => void slotChain(sim, player, { wall: { from: { x: E.min.x, z: lip3 - 2 }, to: { x: E.min.x, z: E.max.z } }, exchanges: 2 } as B) });
  }
  const mineJumps = jumps.filter((j) => j.s > s0 && j.s < plan.s1);

  const sawAt = new Map<number, number>(), leaveUntil = new Map<number, number>();
  let still = { x: player.pos.x, z: player.pos.z, t: 0 }, bestS = s0, bestAt = 0, throwAt = -9;
  let chase = { id: -1, d: Infinity, t: 0, since: 0 };
  let lastFoe = -1;
  while (sim.time < 420) {
    if (!player.alive()) { o.end = 'died'; break; }
    if (arrived) { o.end = 'arrived'; break; }
    for (const a of all) if (!gone(a) && sees(a)) sawAt.set(a.id, sim.time);
    // whom he fights: one who has noticed him, in his sight within the last second and near; or one in his way (never one in hiding)
    const foes = all.filter((a) => !gone(a) && sim.time - (sawAt.get(a.id) ?? -9) < 1 && (leaveUntil.get(a.id) ?? -1) < sim.time && (awake(a) ? dist(a.pos) < 26 : dist(a.pos) < 8 && !ambush.has(a.id)));
    const near = foes.reduce<Actor | null>((b, a) => (!b || dist(a.pos) < dist(b.pos) ? a : b), null);
    const s = senseFor(sim, player, foes, events);
    let input = bot.decide(s);
    if (near) {
      if (near.id !== lastFoe) { lastFoe = near.id; say(`fights ${near.id} of ${nameOf(near.id)} at ${dist(near.pos).toFixed(0)} m`); }
      if (chase.id !== near.id) chase = { id: near.id, d: dist(near.pos), t: sim.time, since: sim.time };
      else if (dist(near.pos) < chase.d - 1 || dist(near.pos) < 3.5) chase = { ...chase, d: Math.min(chase.d, dist(near.pos)), t: sim.time };
      const blocked = sim.time - chase.t;
      if (blocked > 3 && dist(near.pos) > 3.5) {
        // he cannot get to him (up on something, across something): he throws, and after 10 s leaves him and walks on
        if (sees(near) && dist(near.pos) < 24 && sim.time - throwAt > 0.45 && player.hud().shuriken > 0) (throwAt = sim.time), o.throws++, (input = s.aim(chest(near.pos), [], ['throw']));
        if (blocked > 10) { leaveUntil.set(near.id, sim.time + 15); say(`leaves ${near.id} of ${nameOf(near.id)}: out of reach`); chase = { id: -1, d: Infinity, t: sim.time, since: sim.time }; }
      }
    }
    o.s = along(ch, player.pos, o.s - 30, o.s + 30);
    if (!foes.length) {
      const j = mineJumps.find((q) => !q.done && o.s > q.s - 14);
      if (j) {
        if (j.over()) { j.done = true; continue; }
        if (dist(j.run) > 0.9) input = go(j.run.x, j.run.z);
        else if (all.some((a) => awake(a) && dist(a.pos) < 20 && (leaveUntil.get(a.id) ?? -1) < sim.time)) input = null; // (somebody is still after him: he waits for him)
        else {
          for (let k = 0; k < 12; k++) sim.step(null as B, FIXED_DT);
          j.jump();
          for (let k = 0; k < 30 && player.alive(); k++) sim.step(null as B, FIXED_DT);
          queue.length = 0;
          j.done = j.over();
          say(`${j.name}: ${j.done ? 'across' : 'FELL'}`);
          if (!j.done && ++o.falls > 6) { o.end = 'stuck'; break; }
          o.s = along(ch, player.pos);
          bestAt = sim.time;
          continue;
        }
      } else {
        const t = chainAt(ch, o.s + 3.5);
        input = go(t.x, t.z);
      }
    }
    // held up by something low: he hops, then tries to one side and the other
    if (Math.hypot(player.pos.x - still.x, player.pos.z - still.z) > 0.8 || foes.length) still = { x: player.pos.x, z: player.pos.z, t: sim.time };
    else if (sim.time - still.t > 1 && input && input.move.y > 0) {
      const k = Math.floor((sim.time - still.t) / 0.25), side = Math.floor(k / 12) % 3;
      input = { ...input, down: { ...input.down, jump: true }, pressed: { ...input.pressed, ...(k % 3 === 0 ? { jump: true } : {}) }, move: { x: side === 1 ? 0.7 : side === 2 ? -0.7 : 0, y: 1 } } as InputState;
      if (k === 4) say('held up');
    }
    queue.push(input);
    sim.step((queue.length > lag ? queue.shift()! : null) as B, FIXED_DT);
    if (o.s > bestS + 2 || foes.length) (bestS = Math.max(bestS, o.s)), (bestAt = sim.time);
    if (sim.time - bestAt > 40) { o.end = 'stuck'; break; }
  }
  if (!player.alive()) o.end = 'died';
  o.secs = +sim.time.toFixed(1);
  o.left = Math.max(0, player.hp());
  o.max = player.maxHp();
  o.killed = [...mineKilled];
  for (const g of new Set(groupOf.values())) {
    const f = o.fights[g], m = all.filter((a) => groupOf.get(a.id) === g);
    if (f) f.cleared = m.every(gone);
  }
  o.s = +(o.s - plan.s0).toFixed(0);
  o.where = `(${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)})`;
  o.farthest = +eye.farthest.toFixed(2);
  return o;
}

/** the charged circle: 20 to 30 damage by the user's decision (was 22 to 40). The Lead: real rows only on a head that has it (a trial may run) */
const CIRCLE = (COMBAT as B).spin as { damageMin: number; damageMax: number };
if (env.STRETCH && env.ST_TRACE !== '1' && !(CIRCLE.damageMin === 20 && CIRCLE.damageMax === 30)) throw new Error(`the charged circle does ${CIRCLE.damageMin} to ${CIRCLE.damageMax} on this head, not 20 to 30`);
const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN; };
const st = STRETCHES[NAME];
describe('stretches between shrines, measured', () => {
  (st ? it : it.skip)(`THE STRETCH ${NAME}`, () => {
    const n = Number(env.ST_N ?? 40), from = Number(env.ST_FROM ?? 1);
    const plan = planOf(st);
    const fs = (globalThis as B).process.getBuiltinModule('fs');
    const first: Try[] = [];
    for (let seed = from; seed < from + n; seed++) {
      const r = attempt(st, plan, seed);
      first.push(r);
      console.log(`[stretch run] ${JSON.stringify({ stretch: NAME, player: WHO_NAME, kit: KIT, mid: MID, seed, end: r.end, secs: r.secs, left: r.left, fights: r.fights, killer: r.killer, by: r.by, other: r.other, healedBy: r.healedBy, midAt: r.midAt, midHealed: r.midHealed, falls: r.falls, powers: r.powers, throws: r.throws, finishers: r.finishers, s: r.s, where: r.where, farthest: r.farthest })}`);
      if (env.ST_LOG) fs.appendFileSync(env.ST_LOG, JSON.stringify({ stretch: NAME, player: WHO_NAME, kit: KIT, mid: MID, seed, ...r }) + '\n');
    }
    const won = first.filter((r) => r.end === 'arrived'), times = won.map((r) => r.secs).sort((a, b) => a - b);
    const midName = st.mid === undefined ? '' : MID ? ` | shrine ${st.mid} on the way heals him once` : ` | WITHOUT shrine ${st.mid}`;
    console.log(`[stretch] ${NAME}: ${st.title}, ${(plan.s1 - plan.s0).toFixed(0)} m${midName} | commit ${env.ST_COMMIT ?? env.SHA ?? '?'} (main ${env.ST_BASE ?? '?'} + this bench) | camera: the game's${(CAMERA as B).cameraPasses ? ' with #521' : ' before #521'}, farthest ${Math.max(...first.map((r) => r.farthest)).toFixed(1)} m | hearts by waiting: ${NO_WAIT} | every attempt from a fresh level | kit '${KIT} found': ${st.kits[KIT][0]} hearts, ${st.kits[KIT][1]} shurikens (set here), none by kill count | charged circle ${CIRCLE.damageMin}-${CIRCLE.damageMax} | powers ${WHO.powers && st.powers.length ? st.powers.join(', ') : 'none'} | player '${WHO_NAME}'${WHO.make ? `, frozen at ${env.ST_FROZEN ?? 'NOTHING YET'}` : ''}`);
    console.log(`[stretch] attempts that succeed ${won.length} of ${n} (${((100 * won.length) / n).toFixed(0)}%) | hearts left in those: median ${med(won.map((r) => r.left))}, worst ${won.length ? Math.min(...won.map((r) => r.left)) : '-'} (of ${[...new Set(first.map((r) => r.max))].join('/')}) | ended ${['died', 'stuck', 'timeout'].map((e) => `${e} ${first.filter((r) => r.end === e).length}`).join(', ')} | time of those that succeed: median ${med(times).toFixed(0)} s, slowest ${times.length ? times[times.length - 1].toFixed(0) : '-'} s, over 4 minutes ${times.filter((t) => t > 240).length}`);
    console.log(`[stretch]   every success, s: ${times.map((t) => t.toFixed(0)).join(' ')}`);
    if (st.mid !== undefined && MID) console.log(`[stretch]   reached shrine ${st.mid} ${first.filter((r) => r.midAt !== null).length} of ${n}, and from it the end ${won.filter((r) => r.midAt !== null).length} of those`);
    console.log(`[stretch]   used, median an attempt: powers ${med(first.map((r) => r.powers))}, shurikens ${med(first.map((r) => r.throws))}, finishers ${med(first.map((r) => r.finishers))} | never: ${WHO.make ? 'Phase in a fight, the heavy stroke, the charged circle, a stealth kill, a retreat, hiding, answering an arrow' : 'see PLAYERS'}`);
    for (const g of st.groups) {
      const f = first.map((r) => r.fights[g]).filter(Boolean);
      console.log(`[stretch]   fight ${g}: noticed him in ${f.length} of ${n}; hearts as it began median ${med(f.map((q) => q.hearts))} (least ${f.length ? Math.min(...f.map((q) => q.hearts)) : '-'}); it took ${med(f.map((q) => q.lost))} (most ${f.length ? Math.max(...f.map((q) => q.lost)) : '-'}); walked past (never noticed him) ${first.filter((r) => r.end === 'arrived' && !r.fights[g]).length}, left alive ${first.filter((r) => r.end === 'arrived' && r.fights[g] && !r.fights[g].cleared).length}; deaths here ${first.filter((r) => r.killer === String(g)).length}`);
    }
    const others = first.flatMap((r) => Object.keys(r.fights).filter((g) => !st.groups.includes(+g)));
    console.log(`[stretch]   others woken: ${others.length ? [...new Set(others)].map((g) => `${g} (${others.filter((q) => q === g).length})`).join(', ') : 'nobody'}; hearts lost to no blow ${first.reduce((a, r) => a + r.other, 0)}, deaths to it ${first.filter((r) => r.killer === 'the ground').length}; healed on the way ${first.reduce((a, r) => a + r.healed, 0)} (${['finisher', 'assassination', 'ink cache'].map((k) => `${k} ${first.reduce((a, r) => a + (r.healedBy[k] ?? 0), 0)}`).join(', ')}), at the shrine ${first.reduce((a, r) => a + r.midHealed, 0)}; falls ${first.reduce((a, r) => a + r.falls, 0)}`);
    for (const [k, r] of first.entries()) if (r.end === 'stuck' || r.end === 'timeout') console.log(`[stretch]   #${from + k} ${r.end.toUpperCase()} after ${r.secs} s, ${r.s} m on, at ${r.where}`);
    // THE BENCH's own guards: a run that ends stuck is no result, and he had the hearts he should
    expect(first.filter((r) => r.end === 'stuck' || r.end === 'timeout').length, 'runs that ended stuck').toBe(0);
    expect(first.length).toBe(n);
  }, 18_000_000);
});
