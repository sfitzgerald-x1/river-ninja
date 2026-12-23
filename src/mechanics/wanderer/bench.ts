// Test-only: the ronin's measured fights with the combat coder's shared fighter (combat/fighter.ts: the game's camera, one
// reaction in five missed). Nothing in the game imports this file.
import type { AbilityId, CharacterView, EnemySpawn, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { arena, flatLevel, solid } from '../archer/testkit';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { decentBot, hintFor, spamBot, type BotMaker } from '../combat/bench';
import { beforeBlow, fighterBot, GameEye, senseFor, viewOf, type Notice } from '../combat/fighter';
import { BERSERK_RESPECT } from '../shared/berserkRespect';
import { findAssassinationTarget, inPicture, stealthOf } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { WANDERER, WANDERER_ROW, WandererActor } from './index';

/** His own clearing (12 × 16 m) with trunks at its edge. */
export function clearing(): Level {
  const trunk = (x: number, z: number) => solid(box3(x - 0.35, 0, z - 0.35, x + 0.35, 7, z + 0.35), 'wood', { tag: 'trunk', shape: 'cylinder' });
  const out = [];
  for (let z = -8; z <= 8; z += 2.5) out.push(trunk(-6.4, z), trunk(6.4, z + 1));
  for (let x = -5; x <= 5; x += 2.5) out.push(trunk(x, -8.6), trunk(x + 1, 8.6));
  return flatLevel(out);
}

/** Is his word on the list of shared/berserkRespect.ts, as the game has it? */
export const WORD = BERSERK_RESPECT.classes.has('wanderer');
/** Puts it on or takes it off, for every ronin made from now on. A test puts WORD back after itself. */
export function setWord(on: boolean): void {
  const list = BERSERK_RESPECT.classes as Set<string>;
  if (on) list.add('wanderer');
  else list.delete('wanderer');
}

/** The heavy button into a raised guard (what the key hint teaches); everything else is `inner`'s. */
export const guardBreaker =
  (inner: BotMaker): BotMaker =>
  (rng) => {
    const bot = inner(rng);
    return (s) => {
      const i = bot(s);
      const near = s.enemies.reduce<CharacterView | null>((b, e) => (!b || s.dist(e) < s.dist(b) ? e : b), null);
      const pr = i.pressed as Record<string, boolean>;
      if (near && pr.attack && near.guard === 'deflect') {
        pr.attack = i.down.attack = false;
        pr.heavy = i.down.heavy = true;
      }
      return i;
    };
  };

/** 'runner' / 'sprinter': straight away from him, never looking back. 'turner': runs off for 1.5 s, turns, punishes his arrival as a
 *  reader does, and runs off again. 'phase': reads him, and whenever Phase is ready vanishes, gets behind him and cuts. 'phaseWait': vanishes and waits behind him
 *  to assassinate him once he has given up. */
export type Fighter = 'reader' | 'lights' | 'masher' | 'heavies' | 'runner' | 'phase' | 'phaseWait' | 'never' | 'sprinter' | 'turner';
/** Nothing but heavy strokes, never a dodge: the other button to mash. */
const heavyMash: BotMaker = (rng) => {
  const bot = spamBot(rng);
  return (s) => {
    const i = bot(s);
    const pr = i.pressed as Record<string, boolean>;
    if (pr.attack) {
      pr.attack = i.down.attack = false;
      pr.heavy = i.down.heavy = true;
    }
    return i;
  };
};
export interface FightOptions {
  seed: number;
  scene: 'alone' | 'reds' | 'reds only';
  hearts: number;
  /** hearts already lost at the start */
  down?: number;
  /** shurikens in hand at the start (default: all he can carry); they come back with time, as in the game */
  shurikens?: number;
  powers?: AbilityId[];
  /** Berserk (5 s invincible, attacks twice as fast): as soon as it is ready beside him, or only into an opening of his */
  berserk?: 'ready' | 'opening';
  /** Fire taps: whenever ready; into his openings; at his braced front; or from range while backing away (nothing else) */
  fire?: 'ready' | 'opening' | 'braced' | 'range';
  /** s after the flash on his blade (his line fixed) at which the player acts; ± 0.04. Default 0.25, as with the lane */
  react?: number;
  /** who 'phase': the stroke that ends each Phase, from where, and Fire thrown right after it */
  phase?: { verb: 'heavy' | 'attack' | 'ability2'; from: 'front' | 'behind'; thenFire?: boolean };
  who: Fighter;
  /** his word on the Berserk list for this fight (default: as the game has it) */
  word?: boolean;
  /** his own ground (EnemySpawn.ground; default: none, 30 m round his post) */
  ground?: Box3[];
  hp: number;
  slash: number;
  way?: Parameters<typeof beforeBlow>[1];
  seconds?: number;
}
/** One Berserk of the player's, from its first step to its last (or his death). */
export interface RageRow {
  /** he was at full health as it began */
  full: boolean;
  killed: boolean;
  /** what it cost him, as a share of his FULL health */
  cost: number;
}
export interface FightRow {
  rages: RageRow[];
  /** While Berserk ran: s he was out of the player's picture in one go, at most (his chest, the game's 60 degrees at 16:9) */
  unseen: number;
  /** Steps of the fight off his ground; attacks he began while Berserk ran or less than 0.5 s after it */
  offGround: number;
  early: number;
  won: boolean;
  died: boolean;
  time: number;
  lost: number;
  /** hearts left at the end (0: he died) */
  left: number;
  blocks: number;
  /** of the player's blows that met him, the share he blocked */
  blockRate: number;
  breaks: number;
  heavies: number;
  draws: number;
  /** draws whose opening was hit at least once */
  punished: number;
  drawHits: number;
  cuts: number;
  thrown: number;
  thrownHits: number;
  openings: number[];
  /** his first attack of the fight, and when it began (s) */
  /** from full health: what the first guard break and its whole stagger took, as a share of his health */
  firstBreak: number;
  /** Fire thrown, and what Fire took from him */
  fires: number;
  fireHurt: number;
  /** hearts the ronin took, and the others */
  byHim: number;
  byOthers: number;
  /** the player still lived 20 s in (or had won) */
  alive20: boolean;
  first: 'draw' | 'cut' | 'throw' | 'none';
  firstAt: number;
}

export function fight(o: FightOptions): FightRow {
  const was = BERSERK_RESPECT.classes.has('wanderer');
  setWord(o.word ?? was);
  try {
    return duel(o);
  } finally {
    setWord(was);
  }
}
function duel(o: FightOptions): FightRow {
  Object.assign(WANDERER_ROW, { hp: o.hp, drawDamage: o.slash });
  const turn = o.seed * 2.399963;
  const jitter = { x: Math.sin(turn) * 1.5, z: Math.cos(turn) };
  const start: Vec3 = { x: jitter.x, y: 0.01, z: -5.5 };
  const S = (id: number, cls: 'wanderer' | 'blade', x: number, z: number): EnemySpawn => ({ id, kind: 'ninja', class: cls, pos: { x, y: 0, z }, yaw: Math.PI, groupId: 9, ...(cls === 'wanderer' && o.ground ? { ground: o.ground } : {}) });
  // (an enemy's id decides his random choices: a fresh one every fight, or a whole row opens the same way)
  const id = 100 + o.seed * 7;
  const w = arena(o.scene === 'reds only' ? [S(id, 'wanderer', 0, 70), S(id + 1, 'blade', -3, 4.5), S(id + 2, 'blade', 3, 4.5)] : o.scene === 'alone' ? [S(id, 'wanderer', 0, 5 + jitter.z)] : [S(id, 'wanderer', 0, 6), S(id + 1, 'blade', -3, 4.5), S(id + 2, 'blade', 3, 4.5)], start, { level: o.who === 'runner' || o.who === 'sprinter' || o.who === 'turner' ? flatLevel() : clearing() });
  const health = (w.player as unknown as { health: { hp: number; max: number } }).health;
  health.max = o.hearts;
  health.hp = o.hearts - (o.down ?? 0);
  const begin = health.hp;
  for (const a of o.powers ?? []) w.player.grantAbility?.(a);
  const r = w.enemies[0] as WandererActor;
  w.run(0.1);
  w.alertAll();
  if (o.scene === 'reds only') r.retire(w.ctx()); // (the baseline: he is out of it)
  // (after the first steps: being placed in the level may fill his hand)
  if (o.shurikens !== undefined) (w.player as unknown as { combat: { ammo: number } }).combat.ammo = o.shurikens;
  const eye = new GameEye(w.sim.physics, w.player, 0);
  // the cut: he waits for the blow. The draw: he answers the LANE, which shows once his line is fixed, 0.25 s ± 0.04 later —
  // not a guess from where the settle began (he keeps walking meanwhile, so the blade arrives sooner than that)
  const cut = beforeBlow(0.15, 'in');
  const notice: Notice = o.who === 'masher' || o.who === 'heavies' || o.who === 'never' ? () => null : (k) => (rushing(k.id) ? { at: k.shownAt + WANDERER.draw.lockAt + (o.react ?? 0.25) + (k.u * 2 - 1) * 0.04, way: o.way ?? 'left' } : cut(k));
  const rushing = (id: number) => id === r.id && (r.debug().action === 'drawTell' || r.debug().action === 'lunge');
  const swords = o.who === 'masher' ? spamBot : o.who === 'heavies' ? heavyMash : o.who === 'never' ? guardBreaker(spamBot) : o.who === 'lights' ? decentBot(hintFor()) : guardBreaker(decentBot(hintFor()));
  const bot = fighterBot({
    eye, seed: o.seed, physics: w.sim.physics, view: viewOf(w.enemies), notice, swords,
    windupWithin: (v) => (v.ninjaClass === 'wanderer' && v.telegraph === 'rush' ? 12 : 3.2),
    blowAt: (k) => (k.view.telegraph === 'rush' ? k.shownAt + k.duration + (k.distance - 1) / 26 : k.shownAt + k.duration),
  });
  const row: FightRow = { rages: [], unseen: 0, offGround: 0, early: 0, won: false, died: false, time: 0, lost: 0, left: 0, blocks: 0, blockRate: 0, breaks: 0, heavies: 0, draws: 0, punished: 0, drawHits: 0, cuts: 0, thrown: 0, thrownHits: 0, openings: [], first: 'none', firstAt: NaN, firstBreak: NaN, alive20: true, byHim: 0, byOthers: 0, fires: 0, fireHurt: 0 };
  // the Phase routes: at once, then as soon as it is ready again (10 s after it ends)
  let phaseAt = 0;
  let wasPhased = false;
  let tick = 0;
  let fireUntil = 0;
  let lastFire = -Infinity;
  const unseen = (): InputState | null => {
    if (o.who !== 'phase' && o.who !== 'phaseWait') return null;
    tick++;
    const p = w.player;
    const on = stealthOf(p).phased === true;
    const now = w.sim.time - t0;
    if (wasPhased && !on) {
      phaseAt = now + 10.05;
      fireUntil = o.phase?.thenFire ? now + 1.7 : 0;
    }
    wasPhased = on;
    const f = { x: Math.sin(r.yaw), z: Math.cos(r.yaw) };
    const dx = p.pos.x - r.pos.x;
    const dz = p.pos.z - r.pos.z;
    const face = yawToward(p.pos, r.pos);
    if (!on && now < fireUntil && !r.attacking()) return scriptedInput([], tick % 8 === 0 ? ['ability2'] : [], [], face);
    if (!on) return now >= phaseAt && !r.attacking() && Math.hypot(dx, dz) > 2 ? scriptedInput([], tick % 10 === 0 ? ['ability3'] : [], [], face) : null;
    if (o.phase?.from === 'front') {
      const close = o.phase.verb === 'ability2' ? 7 : 1.7;
      if (Math.hypot(dx, dz) > close) return scriptedInput(['forward'], [], [], face);
      return tick % 6 === 0 ? scriptedInput([o.phase.verb], [o.phase.verb], [], face) : scriptedInput([], [], [], face);
    }
    const back = -(dx * f.x + dz * f.z);
    const side = dx * f.z - dz * f.x >= 0 ? 1 : -1;
    if (back > 0.8 && Math.hypot(dx, dz) < 1.8) {
      const strike = o.who === 'phase' || findAssassinationTarget(w.ctx(), p)?.target === r;
      const verb = o.who === 'phase' ? (o.phase?.verb ?? 'heavy') : 'attack';
      return strike && tick % 6 === 0 ? scriptedInput([verb], [verb], [], face) : scriptedInput([], [], [], face);
    }
    const g = back > 0.5 ? { x: r.pos.x - f.x * 1.3, z: r.pos.z - f.z * 1.3 } : { x: r.pos.x + f.z * side * 2.6 - f.x * 1.5, z: r.pos.z - f.x * side * 2.6 - f.z * 1.5 };
    return scriptedInput(['forward'], [], [], Math.atan2(g.x - p.pos.x, g.z - p.pos.z));
  };
  let breakFrom = -1;
  let seen = w.log.length;
  let landed = 0;
  let hitThisOpening = false;
  let hpBefore = r.hp();
  const t0 = w.sim.time;
  let turnedAt = -Infinity;
  let offAt = 0;
  let punishedThen = 0;
  let rage: { hp: number; full: boolean } | null = null;
  let rageEnd = -Infinity;
  let hid = 0;
  const begun = () => r.stats.draws + r.stats.cuts + r.stats.throws;
  const his = r as unknown as { offGround(c: unknown, q: Vec3): boolean };
  const away = Math.atan2(start.x, start.z - 5); // a runner's heading: from where they all stood, kept
  while (w.sim.time - t0 < (o.seconds ?? 90)) {
    const events = w.log.slice(seen);
    seen = w.log.length;
    for (const e of events) {
      const p = e.p as { targetId?: number; attackerId?: number; kind?: string; guard?: boolean; damage?: number; ownerId?: number; style?: string };
      if (e.type === 'swipe' && p.ownerId === w.player.id && p.style === 'heavy') row.heavies++;
      if (e.type === 'hit' && p.targetId === r.id) {
        landed++;
        if (p.kind === 'fire') row.fireHurt += p.damage ?? 0;
        if (r.debug().action === 'spent' && !hitThisOpening) {
          hitThisOpening = true;
          row.punished++;
        }
      }
      if (e.type === 'hit' && p.targetId === w.player.id) row[p.attackerId === r.id ? 'byHim' : 'byOthers'] += p.damage ?? 0;
      if (e.type === 'hit' && p.targetId === w.player.id && p.attackerId === r.id && (p.damage ?? 0) > 0) {
        if (p.kind === 'enemyRush') row.drawHits++;
        if (p.kind === 'enemyShuriken') row.thrownHits++;
      }
    }
    if (r.debug().action !== 'spent') hitThisOpening = false;
    if (row.first === 'none') {
      const a = r.debug().action;
      if (a === 'drawTell' || a === 'cutTell' || a === 'throwTell') {
        row.first = a === 'drawTell' ? 'draw' : a === 'cutTell' ? 'cut' : 'throw';
        row.firstAt = w.sim.time - t0;
      }
    }
    if (breakFrom < 0 && r.debug().action === 'stagger') breakFrom = hpBefore;
    if (breakFrom >= 0 && Number.isNaN(row.firstBreak) && r.debug().action !== 'stagger') row.firstBreak = (breakFrom - r.hp()) / r.maxHp();
    hpBefore = r.hp();
    if (!w.player.alive()) {
      row.died = true;
      row.alive20 = w.sim.time - t0 >= 20;
      break;
    }
    if (w.enemies.every((e) => !e.alive())) {
      row.won = true;
      break;
    }
    // the recovery of his cut keeps the 'attack' pose; to the player's eye it is a recovery
    const sense = senseFor(w.sim, w.player, w.enemies, events);
    sense.enemies = sense.enemies.map((v) => (v.ninjaClass === 'wanderer' && v.attackPhase === 'recovery' ? { ...v, anim: 'recover' as const } : v));
    let act = o.who === 'runner' ? scriptedInput(['forward'], [], [], away) : o.who === 'sprinter' ? scriptedInput(['forward', 'sprint'], [], [], away) : (unseen() ?? bot.decide(sense));
    if (o.who === 'turner') {
      const now = w.sim.time - t0;
      if (offAt >= 0) {
        // off, away from him (round toward the middle when the ground ends)
        const p = w.player.pos;
        const out = Math.hypot(p.x, p.z) > 24 ? Math.atan2(-p.x, -p.z) : yawToward(r.pos, p);
        act = scriptedInput(['forward'], [], [], out);
        if (now - offAt >= 1.5) {
          offAt = -1;
          turnedAt = now;
          punishedThen = landed;
        }
      } else if ((landed >= punishedThen + 2 && !r.attacking()) || now - turnedAt > 6) offAt = now;
    }
    // (a player who reads him does not run on into a draw he sees being settled: he stands, and rolls out of the lane)
    if (act && (o.who === 'reader' || o.who === 'lights' || (o.who === 'turner' && offAt < 0) || (o.who.startsWith('phase') && !stealthOf(w.player).phased)) && r.debug().action === 'drawTell' && !act.pressed.dodge) {
      act.move = { x: 0, y: 0 };
      act.down.forward = act.down.attack = act.down.heavy = act.pressed.attack = act.pressed.heavy = false;
    }
    if (act && (o.berserk || o.fire)) {
      const d = Math.hypot(r.pos.x - w.player.pos.x, r.pos.z - w.player.pos.z);
      const face = yawToward(w.player.pos, r.pos);
      const ab = (id: AbilityId) => sense.abilities?.find((a) => a.id === id);
      const now = w.sim.time - t0;
      const b = ab('berserk');
      const press = (a: 'ability1' | 'ability2') => void (act!.pressed[a] = act!.down[a] = true);
      if (o.berserk && b?.unlocked && b.cooldown <= 1e-6 && !(b.active && b.active > 0) && (o.berserk === 'ready' ? d < 5 : r.isOpen() && d < 3)) press('ability1');
      if (o.fire === 'range') {
        const back = scriptedInput(d < 14 ? ['forward'] : [], [], [], d < 14 ? face + Math.PI : face);
        Object.assign(act, back);
        if (now - lastFire > 0.45 && d >= 6) act.cameraYaw = face; // (turns to throw)
      }
      const when = o.fire === 'ready' || o.fire === 'range' ? d < 24 && (o.fire !== 'range' || d >= 6) : o.fire === 'opening' ? r.isOpen() : o.fire === 'braced' ? r.view().stance === 'planted' && r.guard() === 'deflect' : false;
      if (o.fire && when && (ab('fire')?.charges ?? 0) >= 1 && now - lastFire > 0.55) {
        lastFire = now;
        row.fires++;
        press('ability2');
        act.pressed.attack = act.down.attack = act.pressed.heavy = act.down.heavy = false;
      }
    }
    const input = eye.see(act);
    const hpWas = r.hp();
    const attacks = begun();
    w.sim.step(input, FIXED_DT);
    // what one Berserk does to him
    const on = w.player.view().berserk === true;
    if (on && !rage && r.alive()) rage = { hp: hpWas, full: hpWas >= r.maxHp() };
    if (rage && (!on || !r.alive())) {
      row.rages.push({ full: rage.full, killed: !r.alive(), cost: (rage.hp - Math.max(0, r.hp())) / r.maxHp() });
      rage = null;
      rageEnd = w.sim.time;
    }
    if (begun() > attacks && (on || w.sim.time - rageEnd < 0.5 - 1e-6)) row.early++;
    const c = w.sim.context({ ...input, fovY: Math.PI / 3, aspect: 16 / 9 }, FIXED_DT);
    hid = on && r.alive() && !inPicture(c, { x: r.pos.x, y: r.pos.y + 1.2, z: r.pos.z }) ? hid + FIXED_DT : 0;
    row.unseen = Math.max(row.unseen, hid);
    if (r.alive() && his.offGround(c, r.pos)) row.offGround++;
  }
  row.time = w.sim.time - t0;
  row.lost = begin - Math.max(0, w.player.hp());
  row.left = row.died ? 0 : Math.max(0, w.player.hp());
  row.blocks = r.stats.blocks;
  row.blockRate = r.stats.blocks / Math.max(1, r.stats.blocks + landed);
  row.breaks = r.stats.breaks;
  row.draws = r.stats.draws;
  row.cuts = r.stats.cuts;
  row.thrown = r.stats.throws;
  row.openings = r.stats.openings;
  return row;
}

const at = (xs: number[], q: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))] : NaN);
export function summary(name: string, rows: FightRow[]): string {
  const n = rows.length;
  const sum = (f: (r: FightRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  const per = (f: (r: FightRow) => number) => (sum(f) / n).toFixed(1);
  const times = rows.filter((r) => r.won).map((r) => r.time);
  const open = rows.flatMap((r) => r.openings);
  const br = rows.map((r) => r.firstBreak).filter(Number.isFinite);
  return `${name.padEnd(44)} deaths ${sum((r) => +r.died)}/${n} won ${sum((r) => +r.won)} · lost median ${at(rows.map((r) => r.lost), 0.5)} worst ${at(rows.map((r) => r.lost), 1)} · win time median ${at(times, 0.5).toFixed(1)} (${at(times, 0.1).toFixed(0)}–${at(times, 0.9).toFixed(0)}, worst ${at(times, 1).toFixed(0)}) s · hearts by him ${per((r) => r.byHim)} others ${per((r) => r.byOthers)} · alive at 20 s ${sum((r) => +r.alive20)}/${n} · first break takes ${(100 * at(br, 0.5)).toFixed(0)} % (p90 ${(100 * at(br, 0.9)).toFixed(0)}) · draws median ${at(rows.map((r) => r.draws), 0.5)} · per fight: draws ${per((r) => r.draws)} (hit him ${per((r) => r.drawHits)}, punished ${per((r) => r.punished)}) cuts ${per((r) => r.cuts)} blocks ${per((r) => r.blocks)} = ${((100 * sum((r) => r.blockRate)) / n).toFixed(0)} % breaks ${per((r) => r.breaks)} heavies ${per((r) => r.heavies)} throws ${per((r) => r.thrown)} (landed ${per((r) => r.thrownHits)}) · openings median ${at(open, 0.5).toFixed(2)} s (${at(open, 0.1).toFixed(2)}–${at(open, 0.9).toFixed(2)}) · opens with ${(['draw', 'cut', 'throw', 'none'] as const).map((k) => [k, rows.filter((r) => r.first === k).length] as const).filter(([, c]) => c).map(([k, c]) => `${k} ${c}`).join(', ')} at ${at(rows.map((r) => r.firstAt).filter(Number.isFinite), 0.5).toFixed(1)} s`;
}

// ---------------------------------------------------------------- one Berserk, from its first step to its last
export type FuryStroke = 'lights' | 'heavies' | 'mix' | 'spin' | 'sprint' | 'drop' | 'fire' | 'all';
export interface FuryRow {
  hurt: number;
  parried: number;
  landed: number;
  /** m, the farthest he got from where the Berserk found him; and 5 s after it ended */
  strayed: number;
  after: number;
  /** s from the end to his next warning (NaN: none within 6 s) */
  next: number;
  /** s, the longest he stood pinned */
  pinned: number;
  began: number;
  /** between the end and his next warning: s he stood still (< 0.4 m/s) in one go, and the share of steps he moved */
  idle: number;
  moving: number;
  /** … and why he had not begun yet, by steps: d too short for a draw and too long for a cut, no lane, not on screen */
  why: Record<string, number>;
}
/** A player on him for a whole Berserk: always running at him, always swinging. */
export function fury(seed: number, stroke: FuryStroke, ground: 'open' | 'clearing' | 'wall' | 'corner' | 'opening'): FuryRow {
  Object.assign(WANDERER_ROW, { hp: 110, drawDamage: 1 });
  const level = ground === 'open' || ground === 'opening' ? flatLevel() : ground === 'clearing' ? clearing() : flatLevel(ground === 'wall' ? [solid(box3(-12, 0, 1.2, 12, 5, 2))] : [solid(box3(-12, 0, 1.2, 12, 5, 2)), solid(box3(1.2, 0, -12, 2, 5, 2))]);
  const turn = seed * 2.399963;
  const w = arena([{ id: 100 + seed * 7, kind: 'ninja', class: 'wanderer', pos: { x: 0, y: 0, z: 0 }, yaw: Math.PI, groupId: 9 }], { x: Math.sin(turn) * 0.8, y: 0.01, z: (ground === 'opening' ? -7 : -3.6) - (seed % 4) * 0.4 }, { level });
  const r = w.enemies[0] as WandererActor;
  const health = (w.player as unknown as { health: { hp: number; max: number } }).health;
  health.hp = health.max = ground === 'opening' ? 99 : 6;
  for (const a of ['berserk', 'fire'] as const) w.player.grantAbility?.(a);
  w.run(0.1);
  w.alertAll();
  const eye = new GameEye(w.sim.physics, w.player, 0);
  const row: FuryRow = { hurt: 0, parried: 0, landed: 0, strayed: 0, after: NaN, next: NaN, pinned: 0, began: NaN, idle: 0, moving: NaN, why: {} };
  let stood = 0;
  let moved = 0;
  let count = 0;
  let home: Vec3 | null = null;
  let hp = 0;
  let ended = NaN;
  let still = 0;
  let k = 0;
  let aside = false;
  let last = { ...r.pos };
  const t0 = w.sim.time;
  while (w.sim.time - t0 < 25 && r.alive()) {
    k++;
    const on = w.player.view().berserk === true;
    const now = w.sim.time;
    if (on && !home) {
      home = { ...r.pos };
      hp = r.hp();
      row.began = now - t0;
    }
    if (home && !on && Number.isNaN(ended)) {
      ended = now;
      row.hurt = hp - r.hp();
    }
    if (home && on) {
      row.strayed = Math.max(row.strayed, Math.hypot(r.pos.x - home.x, r.pos.z - home.z));
      still = Math.hypot(r.pos.x - last.x, r.pos.z - last.z) < 0.4 ? still + FIXED_DT : ((last = { ...r.pos }), 0);
      row.pinned = Math.max(row.pinned, still);
    }
    if (!Number.isNaN(ended)) {
      if (Number.isNaN(row.next) && r.debug().action.endsWith('Tell')) row.next = now - ended;
      if (Number.isNaN(row.next)) {
        const go = Math.hypot(r.vel.x, r.vel.z) >= 0.4;
        stood = go ? 0 : stood + FIXED_DT;
        row.idle = Math.max(row.idle, stood);
        count++;
        if (go) moved++;
        row.moving = moved / count;
        if (now - ended > 0.9) {
          const q = r as unknown as { laneTo(c: unknown, a: Vec3): unknown; wholeInView(c: unknown): boolean };
          const gap = Math.hypot(r.pos.x - w.player.pos.x, r.pos.z - w.player.pos.z);
          const c = w.ctx();
          const y = r.debug().action !== 'none' ? r.debug().action : gap < WANDERER.draw.minRange && gap > WANDERER.cut.start ? 'between the two ranges' : !q.laneTo(c, w.player.pos) ? 'no lane' : !q.wholeInView(c) ? 'not on screen' : 'other';
          row.why[y] = (row.why[y] ?? 0) + 1;
        }
      }
      if (now - ended >= 5) {
        row.after = Math.hypot(r.pos.x - home!.x, r.pos.z - home!.z);
        break;
      }
    }
    const d = Math.hypot(r.pos.x - w.player.pos.x, r.pos.z - w.player.pos.z);
    const face = yawToward(w.player.pos, r.pos);
    let i = scriptedInput([], [], [], face);
    // 'opening': he steps out of the draw (put aside), and presses Berserk at the back that is turned to him
    if (!home && ground === 'opening' && !aside && r.debug().action === 'lunge') {
      aside = true;
      w.player.pos.x += Math.cos(r.yaw) * 2.6;
      w.player.pos.z -= Math.sin(r.yaw) * 2.6;
    }
    if (!home && ground === 'opening' && !r.isOpen()) {
      if (r.debug().action === 'none') aside = false;
    } else if (!home) i = scriptedInput([], k % (ground === 'opening' ? 2 : 10) === 0 ? ['ability1'] : [], [], face);
    else if (on) {
      const s = stroke === 'all' ? (['heavies', 'lights', 'fire', 'heavies', 'spin'] as const)[Math.floor((now - t0) / 0.7 + seed) % 5] : stroke;
      const near = d < (s === 'heavies' ? 2.6 : 2.2);
      const tap = (a: 'attack' | 'heavy' | 'ability2', every: number) => scriptedInput(d > 1.4 ? ['forward', ...(s === 'sprint' ? ['sprint' as never] : [])] : [], k % every === 0 ? [a] : [], [], face);
      if (s === 'lights') i = tap('attack', near ? 5 : 1e9);
      else if (s === 'heavies') i = tap('heavy', near ? 5 : 1e9);
      else if (s === 'mix') i = tap(Math.floor(k / 30) % 2 ? 'heavy' : 'attack', near ? 5 : 1e9);
      else if (s === 'sprint') i = tap('attack', d < 3.2 ? 6 : 1e9);
      else if (s === 'fire') i = tap('ability2', 5);
      else if (s === 'drop') i = scriptedInput(['forward'], [...(w.player.view().grounded !== false && k % 12 === 0 ? ['jump' as const] : []), ...(k % 12 === 9 ? ['attack' as const] : [])], [], face);
      else if (s === 'spin') {
        const c = k % 50; // held for a charge, let go
        i = scriptedInput([...(d > 1.4 ? ['forward' as const] : []), ...(c < 40 ? ['attack' as const] : [])], c === 0 ? ['attack'] : [], c === 40 ? ['attack'] : [], face);
      }
    }
    const seen = w.log.length;
    w.sim.step(eye.see(i), FIXED_DT);
    if (home && on)
      for (const e of w.log.slice(seen)) {
        const p = e.p as { targetId?: number; damage?: number };
        if (p.targetId !== r.id) continue;
        if (e.type === 'deflect') row.parried++;
        if (e.type === 'hit' && (p.damage ?? 0) > 0) row.landed++;
      }
  }
  if (!r.alive()) row.hurt = Math.max(row.hurt, hp);
  return row;
}
export function furySummary(name: string, rows: FuryRow[]): string {
  const m = (f: (r: FuryRow) => number, q: number) => at(rows.map(f).filter(Number.isFinite), q);
  return `${name.padEnd(22)} hurt ${m((r) => r.hurt, 0.5).toFixed(0)} (worst ${m((r) => r.hurt, 1).toFixed(0)}) · landed ${m((r) => r.landed, 0.5)} (worst ${m((r) => r.landed, 1)}), none in ${rows.filter((r) => r.landed === 0).length}/${rows.length} · parried ${m((r) => r.parried, 0.5)} · strayed at most ${m((r) => r.strayed, 1).toFixed(1)} m, 5 s after ${m((r) => r.after, 1).toFixed(1)} m · stood ${m((r) => r.pinned, 1).toFixed(1)} s at most · next warning ${m((r) => r.next, 0).toFixed(1)}–${m((r) => r.next, 1).toFixed(1)} s, none in ${rows.filter((r) => !Number.isFinite(r.next)).length}, later than 2 s: ${rows.filter((r) => !(r.next <= 2)).map((r) => `${r.next.toFixed(1)} s (moving ${(100 * r.moving).toFixed(0)} %, stood ${r.idle.toFixed(1)} s; ${Object.entries(r.why).map(([k, v]) => `${k} ${(v / 60).toFixed(1)} s`).join(', ')})`).join(' | ') || 'none'} · 40 or more in ${rows.filter((r) => r.hurt >= 40).length} · landed on average ${(rows.reduce((a, r) => a + r.landed, 0) / rows.length).toFixed(1)} · Berserk not seen in ${rows.filter((r) => !Number.isFinite(r.began)).length}`;
}
