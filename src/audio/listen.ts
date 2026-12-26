// Which event makes which sound. No Web Audio, no DOM: it reads the event and the level and changes neither.
import type { BossId, CharacterView, GameEvents, HitKind, Level, NinjaClass, ProjectileView, Solid, SurfaceKind } from '../core/contract';
import type { Box3, Vec3 } from '../core/math';
import type { PhysicsWorld, WaterHit } from '../core/physics';
import { createFooting, type Footing, type SnowOn, type Winter } from './ground';
import { Rustle } from './rustle';
import { CIRCLE, SOUNDS, dB, type SoundName } from './sounds';

/** One sound to play. The listener reuses its objects: read it before the next event. */
export interface Cue {
  name: SoundName;
  x: number;
  y: number;
  z: number;
  owner: number;
  /** Made by the player, wherever it sounds: his sounds and other people's never stand in for each other. Left out: as `own`. */
  his?: boolean;
  /** At the player's own body: no distance loss, hardly any pan. */
  own: boolean;
  /** It moves to there while it sounds (no nearer and no farther to the ear, but from one side to the other). */
  to?: { x: number; z: number };
  /** Factor, not dB. */
  gain: number;
  speed: number;
  /** s from now until it starts. */
  after: number;
  /** s from now at which it is to be over, whichever take is played: it begins inside the take, or later. */
  ends?: number;
  /** s from now at which the thud inside the take is to fall (`Sound.thud`), at whatever pitch: it begins inside the take, or later. */
  falls?: number;
}

export const LISTENED = [
  'footstep', 'dodge', 'jump', 'land', 'swipe', 'chargeRelease', 'hit', 'deflect', 'throw', 'projectileImpact',
  'enemyTelegraph', 'bossEntranceCue', 'awareness', 'battleReset', 'playerRespawn', 'barredGate', 'barredGateShut', 'gate', 'gardenDoor', 'hidingSign', 'abilityUsed', 'teleport', 'teleportCancelled',
  'groundTell', 'groundTellMove', 'groundTellLit', 'checkpoint', 'heal', 'bossPhase',
] as const satisfies readonly (keyof GameEvents)[];
export type Listened = (typeof LISTENED)[number];

/** Who comes in with an entrance that is heard, by its id, and what each of its moments sounds of. `owner`: of its sounds, below every actor's and every star's (-1 - his id). */
const ENTRANCES: Readonly<Record<string, { owner: number; /** his number in the garden's battle */ him?: number; cues: Partial<Record<GameEvents['bossEntranceCue']['cue'], SoundName>> }>> = {
  'garden-berserker': { owner: -2_000_001, him: 3081, cues: { leap: 'butcher-leap', land: 'butcher-land', roar: 'butcher-roar' } }, // (and nothing at 'scrape': right after his shout it was heard as an animal's)
  'garden-samurai': { owner: -2_000_002, him: 3110, cues: { run: 'tower-run', draw: 'tower-unsheathe', roar: 'tower-roar' } }, // (nor at 'swipe', in the same moment as his)
  'garden-ronin': { owner: -2_000_003, cues: { slide: 'winter-slide', swipe: 'winter-cut' } }, // (two of them, one after the other)
  'garden-sorceress': { owner: -2_000_004, cues: { wave: 'petal-wave' } },
  'garden-shogun-opening': { owner: -2_000_005, cues: { grunt: 'shogun-hmm' } }, // (he raises his head on the seal)
};

/** Who has shouted as he came in does not do it once more as he goes for the player. */
const HAS_SHOUTED: ReadonlySet<number | undefined> = new Set(Object.values(ENTRANCES).filter((e) => e.cues.roar).map((e) => e.him));

/** The temple's gate eases into the ground as it is drawn: at this share of its fall it stands there for the eye. */
const LANDS = 0.9;
/** … and as it lifts, it is up for the eye. */
const RISEN = 0.95;

/** The temple garden's gates, by their group. */
const GARDEN: Record<GameEvents['gardenDoor']['group'], { open: SoundName; shut: SoundName; rattle?: SoundName }> = {
  1: { open: 'garden-spring-open', shut: 'garden-spring-shut', rattle: 'garden-spring-rattle' },
  2: { open: 'garden-summer-open', shut: 'garden-summer-shut' },
  3: { open: 'garden-autumn-open', shut: 'garden-autumn-shut' },
  4: { open: 'garden-winter-open', shut: 'garden-winter-shut' },
};
/** Less its group: the owner of a garden gate's sounds. No actor has a negative id, and no thrower's star (-1 - his id) comes so low. */
const GARDEN_OWNER = -1_000_000;
/** Where ninjas gather in the garden, and what is heard there. From trees and bamboo birds fly up, `BIRDS` s after the sign begins (as they are drawn). */
const HIDING: Readonly<Record<string, SoundName | undefined>> = { wood: 'hide-wood', bamboo: 'hide-bamboo', sand: 'hide-sand', ice: 'hide-ice', bridge: 'hide-bridge', wall: 'hide-wall' };
const BIRDS = 0.23;
const UNDER_WALL = 8; // m round the place where they come out
/** Less its number: the owner of a hiding place's sounds. */
const HIDING_OWNER = GARDEN_OWNER - 100;

const STEP: Record<Footing, SoundName> = { earth: 'step-earth', wood: 'step-wood', stone: 'step-stone', snow: 'step-snow', water: 'step-water' };
/** How he sets his foot down while he sneaks: made softer already */
const SOFTLY: Record<Exclude<Footing, 'water'>, SoundName> = { earth: 'sneak-earth', wood: 'sneak-wood', stone: 'sneak-stone', snow: 'sneak-snow' };

/** A knight in armour. (On snow and in water: as everybody.) */
const ARMOURED: Partial<Record<Footing, SoundName>> = { earth: 'heavy-step-earth', wood: 'heavy-step-wood', stone: 'heavy-step-stone' };

/** Every kind of hit: 'near' = a blade or a body at arm's length, 'thrown' = a blade that flew, 'none' = no sound yet. A new kind must be sorted here. */
const HIT: Record<HitKind, 'near' | 'thrown' | 'none'> = {
  swipe: 'near',
  spin: 'near',
  assassination: 'near',
  drop: 'near',
  rush: 'near',
  sprintSlash: 'near',
  legSweep: 'near',
  heavy: 'near',
  launcher: 'near',
  finisher: 'near',
  enemySlash: 'near',
  enemyRush: 'near',
  shogunHeavy: 'near',
  shuriken: 'thrown',
  enemyShuriken: 'thrown',
  enemyArrow: 'thrown',
  fire: 'none',
  enemyFire: 'none',
  hazard: 'none',
};

type Tell = GameEvents['enemyTelegraph']['kind'];

type Who = NinjaClass | BossId | 'oldShogun' | 'stranger';

/** The announced blows that cost him two hearts or more; every other one is light. The kind alone does not tell: a berserker's
 *  'slam' costs one heart, the King's two. Read from src/mechanics (shared/tuning.ts, and each class); a new class must be sorted here. */
const HEAVY: Record<Who, readonly Tell[]> = {
  blade: [],
  archer: [],
  phantom: [],
  bandit: [],
  wisp: [],
  berserker: [],
  wanderer: [],
  lieutenant: [], // his reaping 'sweep' too
  sorcerer: [],
  sorceress: ['fire'], // only her wave: see WAVE_WARNS
  heavy: ['slam', 'sweep', 'thrust'], // (his 'slash' is the riposte: one)
  banditKing: ['rush', 'slam'],
  dragonEmpress: [],
  hollowRonin: ['leap', 'rush'], // two and three (the later cuts of a string: one)
  shogun: ['slash', 'rush', 'leap'], // (his cut at one who is above him, a 'slash' as well: one)
  oldShogun: ['thrust', 'slam'], // the slam: see SLAM_IN_RAGE
  // Not in the level's list: henchmen, wisps and echoes that join a fight. All their blows cost one, and none has these three names.
  stranger: ['slam', 'sweep', 'thrust'],
};
/** s. The old Shogun's slam costs one heart, and two in his last phase. There he announces it for a shorter time: 0.72 s, before that 0.9 s. */
export const SLAM_IN_RAGE = 0.8;
/** s. The sorceress announces every spell as 'fire'. Her wave costs two hearts and is announced for just so long; her burst (0.8 s) and her
 *  lights (1.2 s, less when a warp sets them back) cost one. */
export const WAVE_WARNS = 1;
/** Who roars as he goes for the player */
const ROAR: Partial<Record<Who, SoundName>> = { berserker: 'berserker-roar', heavy: 'heavy-roar' };
/** dB on the warp's own level, for everybody else's: a little over a warning to the ear. A white ninja's begins in the moment he appears, and 6 dB under it the user heard no warp at
 *  all (25 December); without its wood he wanted it "slightly" louder (26 December). They share no place: a warning is steel, over 2 kHz, a warp is air, under it. */
export const WARPS = 16.5;
/** … and for his own step: it is told apart from what is round him, and stays softer than anybody else's. */
export const OWN_WARP = 6;
/** A knight's landing (m he fell). By himself he walks off no ledge, and nothing throws him up: he falls only in his leaps on summer's tower in the temple
 *  garden, 1.2 m onto a higher platform and some 4.7 m onto a lower one. From the first to the second it gets `HARDER` dB louder, and is under every warning even then. */
const FELL = 0.5, LOW = 1.2, HIGH = 4.7, HARDER = 5;
const STRUCK = 0.08; // s from the frame in which a knight's blade is seen to come down to its thud: it cuts for 0.12 s
const CASTING = 8; // sorcerers who have begun a spell and may sink down after it
const RAISED = 8; // knights with the blade over the head at a time
/** What an enemy's swing sounds of: the weapon in his hand. A new class must be sorted here. */
const SWING: Record<Who, SoundName> = {
  blade: 'foe-swing',
  archer: 'foe-swing',
  phantom: 'foe-swing',
  bandit: 'foe-swing',
  wisp: 'foe-swing',
  wanderer: 'foe-swing-long',
  lieutenant: 'foe-swing-long',
  sorcerer: 'foe-swing-long', // his staff
  sorceress: 'foe-swing-long', // (she strikes with nothing so far)
  heavy: 'foe-swing-heavy',
  berserker: 'foe-swing-heavy',
  banditKing: 'foe-swing-heavy',
  dragonEmpress: 'foe-swing-long',
  hollowRonin: 'foe-swing-long',
  shogun: 'foe-swing-long',
  oldShogun: 'foe-swing-long',
  stranger: 'foe-swing',
};
const TOO_LATE = 0.05; // s: so short a warning calls one off (0) or says "now" (one step). Nobody could answer it

const SOFT = 5; // m/s: slower landings are only a step
const HARD = 13;
const RING = 64; // thrown blades remembered: more than are ever in the air
const TELLS = 16; // fires announced and not yet lit: a caster has one at a time
const CLOSE = 3; // m from his chest: an arrow that passes no farther off is heard
const CHEST = 1.08; // m over his feet
const PROBE = 0.3; // m either side of an impact
// dB, all against his own step at a run
const WALK = -4;
const SNEAK = -8; // in water; on dry ground he has steps of his own for it
const OTHERS = -3;
const THREAT = 8; // the heavy samurai and the bosses
const UNSEEN = -5; // a kill from behind, against an ordinary blow
/** dB, for the noise of a fight, his own and the enemies' alike. (The user, 25 December, of the louder mix: "but tone down combat noises a touch".) Warnings,
 *  shouts, warps and spells are none: they tell him something, and stand out the better. Nor is a blow that lands on him, though it is the same recording. */
export const FIGHT = -3;
export const NOISE: ReadonlySet<SoundName> = new Set<SoundName>(['sword-swish', 'sword-swish-heavy', 'hit-body', 'hit-body-heavy', 'blade-on-blade', 'shuriken-throw', 'shuriken-wood', 'shuriken-stone', 'foe-swing', 'foe-swing-long', 'foe-swing-heavy', 'foe-overhead']);
const WET = 0.05; // m: water counts up to so far under his feet, as in the player's motor (groundTick)
const LIFT = 0.2; // m: he is drawn between two steps of the simulation, so a stair may lie a little over his feet

/** A foot that touched down in this frame, as the character renderer posed it (the source of the footprints in the snow). `landing`: both feet after a fall.
 *  `x`, `z`: where; the player's steps do not ask for it. */
export interface FootDown {
  landing: boolean;
  /** m he fell, with `landing`. */
  drop?: number;
  x?: number;
  z?: number;
}
/** As much of the player's view as his steps need. */
export type Walker = Pick<CharacterView, 'pos' | 'anim' | 'motorAnim'>;
/** An actor as he is drawn in this frame. */
export type Seen = (id: number) => (Pick<CharacterView, 'pos' | 'anim'> & Partial<Pick<CharacterView, 'castPhase' | 'castT' | 'kind' | 'ninjaClass' | 'boss'>>) | undefined;

export interface Listener {
  hear<K extends Listened>(type: K, e: GameEvents[K]): Cue | null;
  /** What else the last event makes, one at a time; null: no more. */
  next(): Cue | null;
  /** Whose announced sounds (`calledOff`) the last event ends: ask before its own are played. Null: nobody's. */
  over(): number | null;
  /** … and is he dead? That ends his roar too, which his own next warning only turns down. */
  dies(): boolean;
  /** Every frame, before `tread`. `feet`: the frame says which feet touched down, if any. From the first such frame on, his own `footstep` events are silent, but over water. */
  look(me: Walker | undefined, feet: boolean): void;
  /** One foot of his has touched down: the step, by what he stands on now. */
  tread(me: Walker): Cue | null;
  /** Every frame that is not paused, until it says null: a knight's blade is seen to come down from above. No event tells of it, nor of a blow that was stopped. */
  strike(): Cue | null;
  /** A foot of this one has touched down: the step of a knight, whose events tell of none; null for everybody else. */
  stamp(id: number, foot: FootDown): Cue | null;
  /** Every frame that is not paused: he brushes through plants */
  brush(me: Walker): Cue | null;
  /** Every frame that is not paused, for each projectile drawn in it: an enemy's arrow has just flown past him */
  pass(p: ProjectileView, me: Pick<Walker, 'pos'>): Cue | null;
}

export function createListener(o: { level: Level; physics: Pick<PhysicsWorld, 'raycast'> & Partial<Pick<PhysicsWorld, 'waterAt' | 'groundHeight'>>; playerId: () => number; hides?: (pos: Vec3) => boolean; overWater?: () => boolean; snowOn?: SnowOn; winter?: Winter; seen?: Seen; quiet?: () => boolean; all?: boolean }): Listener {
  const footing = createFooting(o.level, o.snowOn, o.winter);
  const rustle = new Rustle(o.level, o.hides);
  const struck = createFooting(o.level); // a star goes through the snow and rings on what is under it
  const out: Cue = { name: 'step-earth', x: 0, y: 0, z: 0, owner: 0, his: false, own: false, gain: 1, speed: 1, after: 0, ends: undefined, falls: undefined };
  const ids = new Float64Array(RING).fill(NaN);
  const throwers = new Float64Array(RING);
  let next = 0;
  // what else an event makes: one more at most (the petal wave, his cry)
  const more: Cue = { ...out };
  let another = false;
  let ended: number | null = null;
  let fell = false;
  const roared = new Set<number>(); // who has roared in this fight
  let rushes: number | undefined; // who rushes in, in his entrance: his steps are in its sound
  const raised = new Float64Array(RAISED).fill(NaN); // knights who have announced the blow from above and are not yet seen to strike
  const casting = new Float64Array(CASTING).fill(NaN);
  let nextRaised = 0;
  const boot: GameEvents['footstep'] = { id: 0, pos: { x: 0, y: 0, z: 0 }, run: false, surface: 'terrain' };
  // fires announced and not yet lit
  const tells = Array.from({ length: TELLS }, () => ({ owner: NaN, id: NaN, name: 'fire-ring' as SoundName, at: { x: 0, y: 0, z: 0 } }));
  let nextTell = 0;
  // arrows: where each was when last seen to move, and from his chest; `near`: its nearest since it last came closer (Infinity: it has not)
  const arrows = Array.from({ length: RING }, () => ({ id: NaN, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, near: Infinity, spot: { x: 0, y: 0, z: 0 }, done: false }));
  let nextArrow = 0;
  let told = false; // his steps come from his feet
  let skims = false; // as last drawn
  let sneaks = false;
  const water: Partial<WaterHit> = {};
  const under: { y: number; solid: Solid | null } = { y: 0, solid: null };
  const from: Vec3 = { x: 0, y: 0, z: 0 };
  const to: Vec3 = { x: 0, y: 0, z: 0 };

  /** (a star that strikes has its own owner, see `projectileImpact`, and is still his) */
  const isHis = (owner: number): boolean => owner === o.playerId() || owner === -1 - o.playerId();
  const cue = (name: SoundName, pos: Vec3, owner: number, own: boolean, db = 0, speed = 1): Cue => {
    out.name = name;
    out.x = pos.x;
    out.y = pos.y;
    out.z = pos.z;
    out.owner = owner;
    out.his = isHis(owner);
    out.own = own;
    out.gain = dB(NOISE.has(name) ? db + FIGHT : db);
    out.speed = speed;
    out.after = 0;
    out.ends = undefined;
    out.falls = undefined;
    return out;
  };
  /** A warning that is over when the announced time is. */
  const until = (name: SoundName, e: GameEvents['enemyTelegraph']): Cue => {
    const c = cue(name, e.pos, e.enemyId, false);
    c.ends = e.duration;
    return c;
  };
  /** One more sound of the same event. */
  const also = (name: SoundName, pos: Vec3, owner: number, own: boolean, after = 0, db = 0, speed = 1): void => {
    another = true;
    more.name = name;
    more.x = pos.x;
    more.y = pos.y;
    more.z = pos.z;
    more.owner = owner;
    more.his = isHis(owner);
    more.own = own;
    more.falls = undefined;
    more.gain = dB(NOISE.has(name) ? db + FIGHT : db);
    more.speed = speed;
    more.after = after;
  };
  const who = (id: number): Who => {
    for (const s of o.level.spawns.enemies) if (s.id === id) return s.kind === 'ninja' ? (s.class ?? 'blade') : (s.boss ?? 'oldShogun');
    // (who joins in the course of a battle is not in the level's list: he is what he is drawn as)
    const him = o.seen?.(id);
    if (him?.kind === 'ninja') return him.ninjaClass ?? 'blade';
    if (him?.kind === 'shogun') return him.boss ?? 'oldShogun';
    return 'stranger';
  };
  /** No blow from above is awaited of him any more. */
  const lower = (id: number): void => {
    for (let i = 0; i < RAISED; i++) if (raised[i] === id) raised[i] = NaN;
  };
  /** What lies under a foot there. */
  const surfaceAt = (x: number, y: number, z: number): SurfaceKind => {
    const w = o.physics.waterAt?.(x, z, water);
    if (w && w.surfaceY >= y - WET) return 'water';
    return o.physics.groundHeight?.(x, z, y + LIFT, under).solid?.material ?? 'terrain';
  };
  const tellOf = (owner: number, id: number | undefined): (typeof tells)[number] | null => {
    for (const t of tells) if (t.owner === owner && t.id === id) return t;
    return null;
  };
  const threatens = (id: number): boolean => {
    for (const s of o.level.spawns.enemies) if (s.id === id) return s.kind !== 'ninja' || s.class === 'heavy';
    return false;
  };
  const isHeavy = (by: Who, kind: Tell, duration: number): boolean => {
    if (by === 'oldShogun' && kind === 'slam') return duration <= SLAM_IN_RAGE;
    if (by === 'sorceress') return kind === 'fire' && Math.abs(duration - WAVE_WARNS) < 1e-6;
    return HEAVY[by].includes(kind);
  };
  // where he was in the last picture: a `heal` names no place
  const seat: Vec3 = { x: 0, y: 0, z: 0 };
  let seated = false;
  // where the Bandit King last was: a `bossPhase` names no place either
  const king: Vec3 = { x: 0, y: 0, z: 0 };
  let kingId = NaN;
  const sawKing = (id: number, pos: Vec3): void => {
    kingId = id;
    king.x = pos.x;
    king.y = pos.y;
    king.z = pos.z;
  };
  const closing = new Set<number>(); // forts whose gate swings shut or is shut
  /** The temple's gate, at the garden's head: the only grille that keepers hold. */
  const temple = (id: number): boolean => (o.level.barredGates ?? []).some((g) => g.id === id && g.look === 'portcullis' && !!g.keepers);
  const places: string[] = []; // the garden's hiding places, in the order in which they were first told of
  /** Below which walls they are about to come down, by their number above: until the first of them has landed. */
  const walls = new Map<number, Vec3>();
  const barred = new Set<number>(); // gates that have shut behind him
  const middle: Vec3 = { x: 0, y: 0, z: 0 };
  const centre = (b: Box3): Vec3 => {
    middle.x = (b.min.x + b.max.x) / 2;
    middle.y = (b.min.y + b.max.y) / 2;
    middle.z = (b.min.z + b.max.z) / 2;
    return middle;
  };

  const hears: { [K in Listened]: (e: GameEvents[K]) => Cue | null } = {
    footstep(e) {
      const own = e.id === o.playerId();
      // (over water no foot is reported. He is asked now, not by the last drawn view: many steps of the simulation may lie between two pictures)
      if (own && e.surface === 'water' && (o.overWater?.() ?? skims)) return cue('step-skim', e.pos, e.id, true);
      if (own && told) return null;
      const slow = e.run ? 0 : own && sneaks ? SNEAK : WALK;
      const on = footing(e.surface, e.pos.x, e.pos.y, e.pos.z);
      if (own && sneaks && !e.run && on !== 'water') return cue(SOFTLY[on], e.pos, e.id, true);
      const plate = !own && who(e.id) === 'heavy' ? ARMOURED[on] : undefined;
      if (plate) return cue(plate, e.pos, e.id, false);
      return cue(STEP[on], e.pos, e.id, own, slow + (own ? 0 : threatens(e.id) ? THREAT : OTHERS));
    },
    dodge: (e) => (e.air ? null : cue('roll', e.pos, e.id, e.id === o.playerId())),
    jump: (e) => cue('jump', e.pos, e.id, e.id === o.playerId(), 0, e.kind === 'double' || e.kind === 'wall' ? 1.12 : 1),
    land(e) {
      // (from the wall they come down together: one sound for all of them, as the first one lands)
      if (e.id !== o.playerId()) for (const [n, foot] of walls) {
        if (Math.hypot(e.pos.x - foot.x, e.pos.z - foot.z) > UNDER_WALL || Math.abs(e.pos.y - foot.y) > 3) continue;
        walls.delete(n);
        return cue('hide-wall-land', e.pos, HIDING_OWNER - n, false);
      }
      if (!(e.impact >= SOFT)) return null;
      const own = e.id === o.playerId();
      if (e.impact > HARD) return cue('land-hard', e.pos, e.id, own);
      return cue('land-soft', e.pos, e.id, own, -8 * (1 - (e.impact - SOFT) / (HARD - SOFT)));
    },
    swipe(e) {
      if (e.ownerId !== o.playerId()) return cue(SWING[who(e.ownerId)], e.pos, e.ownerId, false);
      const big = e.style === 'heavy' || e.style === 'wide' || e.style === 'launcher';
      return cue(big ? 'sword-swish-heavy' : 'sword-swish', e.pos, e.ownerId, true, 0, !big && e.air ? 1.06 : 1);
    },
    // (the spin says no `swipe`: this is its only sound in the air)
    chargeRelease(e) {
      const own = e.ownerId === o.playerId();
      if (e.fireLevel) also(CIRCLE.blast, e.pos, e.ownerId, own, 0, (e.fireLevel - 3) * 2, 1.12 - 0.06 * e.fireLevel);
      return cue('sword-swish-heavy', e.pos, e.ownerId, own);
    },
    hit(e) {
      if (e.killed) {
        ended = e.targetId;
        fell = true;
        lower(e.targetId); // (he is still drawn striking if it was in that very step)
      }
      if (who(e.targetId) === 'banditKing') sawKing(e.targetId, e.pos); // (the blow that takes him over a threshold comes just before his `bossPhase`)
      const how = HIT[e.kind];
      if (how === 'none') return null;
      const me = o.playerId();
      const unseen = e.kind === 'assassination'; // (sent as heavy; but a ninja's kill from behind is quiet)
      const big = !unseen && (e.heavy || e.kind === 'spin');
      // a star that strikes far away is heard from there, though it is his
      return cue(big ? 'hit-body-heavy' : 'hit-body', e.pos, e.attackerId, e.targetId === me || (how === 'near' && e.attackerId === me), (unseen ? UNSEEN : !big && e.killed ? 2 : 0) - (e.targetId === me ? FIGHT : 0));
    },
    deflect(e) {
      // `guard` is also set on a star he rolled or stepped away from, so `by` is asked first
      if (e.by !== undefined && e.by !== 'guard' && e.by !== 'parry') return null;
      if (e.kind !== undefined && HIT[e.kind] === 'none') return null; // fire on a guard does not ring
      // no kind, no guard: the sword cut a thrown weapon out of the air
      const cut = e.kind === undefined && !e.guard && e.by === undefined;
      // (every guard and all armour says `guard`: without it the blow, or the star, met i-frames or a body in Berserk, and no steel)
      if (!cut && !e.guard && e.by === undefined) return null;
      const thrown = cut || (e.kind !== undefined && HIT[e.kind] === 'thrown');
      const me = o.playerId();
      return cue('blade-on-blade', e.pos, e.attackerId, e.attackerId === me && (cut || !thrown), thrown ? -5 : 0, thrown ? 1.25 : 1);
    },
    throw(e) {
      const own = e.ownerId === o.playerId();
      if (e.kind === 'arrow') return cue('bow-release', e.pos, e.ownerId, own);
      if (e.kind === 'light') return cue('light-throw', e.pos, e.ownerId, own);
      if (e.kind === 'fireBolt') return own ? null : cue('fireball', e.pos, e.ownerId, false); // (his own is the breath: `abilityUsed`)
      if (e.kind !== undefined && e.kind !== 'shuriken' && e.kind !== 'kunai') return null;
      ids[next] = e.projectileId;
      throwers[next] = e.ownerId;
      next = (next + 1) % RING;
      return cue('shuriken-throw', e.pos, e.ownerId, own);
    },
    projectileImpact(e) {
      // only the burst of Dragon's Breath has a level, also on a body
      if (e.level !== undefined) return cue('breath-burst', e.pos, e.projectileId, false, (e.level - 3) * 2, 1.12 - 0.06 * e.level);
      if (e.onEntity) return null; // the body makes a `hit` or a `deflect`
      const i = ids.indexOf(e.projectileId);
      if (i < 0) return null;
      const { pos, normal } = e;
      from.x = pos.x + normal.x * PROBE;
      from.y = pos.y + normal.y * PROBE;
      from.z = pos.z + normal.z * PROBE;
      to.x = pos.x - normal.x * PROBE;
      to.y = pos.y - normal.y * PROBE;
      to.z = pos.z - normal.z * PROBE;
      const ray = o.physics.raycast(from, to);
      const foot = !ray ? 'stone' : struck(ray.solid ? ray.solid.material : 'terrain', pos.x, pos.y, pos.z);
      // the star is not its thrower: his own step in the same moment must not swallow it
      const owner = -1 - throwers[i];
      if (foot === 'wood') return cue('shuriken-wood', pos, owner, false);
      if (foot === 'stone') return cue('shuriken-stone', pos, owner, false);
      return cue(STEP[foot], pos, owner, false, 4 + FIGHT);
    },
    enemyTelegraph(e) {
      ended = e.enemyId; // called off, struck "now" or replaced: what he announced before is over in each case
      const by = who(e.enemyId);
      lower(e.enemyId);
      if (by === 'banditKing') sawKing(e.enemyId, e.pos);
      if (!(e.duration > TOO_LATE)) return null;
      const big = isHeavy(by, e.kind, e.duration);
      // ONE warning, and who has one of his own has no other beside it
      if (by === 'wanderer' && (e.kind === 'rush' || e.kind === 'slash')) return until('ronin-draw', e);
      if (by === 'archer' && e.kind === 'shoot') return cue('bow-draw', e.pos, e.enemyId, false);
      if (by === 'sorceress' && big) {
        also('petal-wave', e.pos, e.enemyId, false, e.duration);
        return until('petal-swell', e);
      }
      if (by === 'heavy' && e.kind === 'slam') {
        raised[nextRaised] = e.enemyId;
        nextRaised = (nextRaised + 1) % RAISED;
      }
      if (e.kind === 'fire' && by === 'sorcerer' && !casting.includes(e.enemyId)) {
        const free = casting.findIndex((id) => Number.isNaN(id));
        if (free >= 0) casting[free] = e.enemyId;
      }
      if (e.kind === 'fire') return until(by === 'sorceress' ? 'cast-light' : 'cast-charge', e);
      return cue(big ? 'warn-heavy' : 'warn-light', e.pos, e.enemyId, false);
    },
    // the moment he first goes for the player: once in a fight, and again only when it begins anew
    awareness(e) {
      if (e.level !== 'alert' || roared.has(e.enemyId) || HAS_SHOUTED.has(e.enemyId) || o.quiet?.()) return null;
      const roar = ROAR[who(e.enemyId)];
      if (!roar) return null;
      roared.add(e.enemyId);
      return cue(roar, e.pos, e.enemyId, false);
    },
    battleReset(e) {
      for (const s of o.level.spawns.enemies) if (s.groupId === e.groupId) roared.delete(s.id);
      for (const id of roared) if (!o.level.spawns.enemies.some((s) => s.id === id)) roared.delete(id); // (who had joined comes anew)
      return null;
    },
    playerRespawn() {
      walls.clear();
      roared.clear();
      casting.fill(NaN);
      rushes = undefined;
      return null;
    },
    groundTell(e) {
      if (e.kind === 'wispRise') return cue('phase-in', e.a, e.ownerId, false, WARPS); // (a ghost comes out of the ground: it says no `teleport`)
      if ((e.kind !== 'fireRing' && e.kind !== 'fireCage') || e.tellId === undefined) return null;
      const t = tells[nextTell];
      nextTell = (nextTell + 1) % TELLS;
      t.owner = e.ownerId;
      t.id = e.tellId;
      t.name = e.kind === 'fireRing' ? 'fire-ring' : 'fire-rain';
      t.at.x = e.a.x;
      t.at.y = e.a.y;
      t.at.z = e.a.z;
      return null;
    },
    // (the cage follows him until it lights)
    groundTellMove(e) {
      const t = tellOf(e.ownerId, e.tellId);
      if (t) {
        t.at.x = e.a.x;
        t.at.y = e.a.y;
        t.at.z = e.a.z;
      }
      return null;
    },
    groundTellLit(e) {
      const t = tellOf(e.ownerId, e.tellId);
      if (!t) return null;
      t.owner = NaN; // once
      return cue(t.name, t.at, e.ownerId, false);
    },
    bossEntranceCue(e) {
      const his = ENTRANCES[e.id];
      if (!his) return null;
      rushes = e.cue === 'run' ? his.him : undefined;
      if (e.cue === 'skipped') ended = his.owner; // (whatever of it still sounds fades with the picture)
      const name = his.cues[e.cue];
      if (!name) return null;
      const c = cue(name, e.pos, his.owner, false);
      c.ends = e.seconds;
      return c;
    },
    // ('waiting': somebody comes out in so many seconds, and until then it rattles; at 'shut' the thud of 'closing' is falling)
    gardenDoor(e) {
      const owner = GARDEN_OWNER - e.group;
      if (e.state === 'open') {
        ended = owner; // (if it was shutting: it does not shut after all; and it rattles no more)
        return cue(GARDEN[e.group].open, e.pos, owner, false);
      }
      const rattle = GARDEN[e.group].rattle;
      if (e.state === 'waiting' && rattle && e.seconds) {
        const c = cue(rattle, e.pos, owner, false);
        c.falls = e.seconds;
        return c;
      }
      if (e.state !== 'closing') return null;
      const c = cue(GARDEN[e.group].shut, e.pos, owner, false);
      c.falls = e.seconds;
      return c;
    },
    hidingSign(e) {
      const name = HIDING[e.sign];
      if (!name || !(e.seconds > 0)) return null;
      let n = places.indexOf(e.hideId);
      if (n < 0) n = places.push(e.hideId) - 1;
      // (on the bridge they run from the one point to the other)
      const at = name === 'hide-bridge' ? { x: (e.at.x + e.exit.x) / 2, y: (e.at.y + e.exit.y) / 2, z: (e.at.z + e.exit.z) / 2 } : e.at;
      const c = cue(name, at, HIDING_OWNER - n, false);
      c.falls = e.seconds;
      if (name === 'hide-wall') walls.set(n, { ...e.exit });
      if (e.sign === 'wood' || e.sign === 'bamboo') also('hide-wings', at, HIDING_OWNER - n, false, BIRDS);
      return c;
    },
    barredGate(e) {
      barred.delete(e.gateId);
      if (e.restored) return null;
      if (!temple(e.gateId)) return cue('bar-lift', e.pos, e.gateId, false);
      const c = cue('garden-temple-lift', e.pos, e.gateId, false); // (the garden is won: heard from the seal and from the lake)
      c.falls = e.liftIn * RISEN;
      return c;
    },
    barredGateShut(e) {
      if (e.state === 'shutting') {
        // One that shuts behind him may still ease back, and is heard once it is shut. The temple's, in the garden's opening, falls.
        if (!e.shutIn || e.restored || !temple(e.gateId)) return null;
        const c = cue('garden-temple-shut', e.pos, e.gateId, false);
        c.falls = e.shutIn * LANDS;
        return c;
      }
      if (e.state === 'shut') {
        barred.add(e.gateId);
        return e.restored ? null : cue('bar-shut', e.pos, e.gateId, false);
      }
      // 'open' again, as he was shut out: a bar lifts, if it was down
      return barred.delete(e.gateId) && !e.restored ? cue('bar-lift', e.pos, e.gateId, false) : null;
    },
    gate(e) {
      const swings = !e.closed && e.closeIn !== undefined;
      if (swings || e.closed) closing.add(e.fortId);
      else if (!closing.delete(e.fortId)) return null; // it stood open; so it does when the exit's seal goes, right after its opening
      const box = o.level.forts.find((f) => f.id === e.fortId)?.gate;
      return box ? cue(swings ? 'gate-swing' : e.closed ? 'gate-shut' : 'gate-open', centre(box), e.fortId, false) : null;
    },
    abilityUsed(e) {
      if (e.ownerId !== o.playerId()) return null;
      if (e.id === 'berserk') {
        also('cry-player', e.pos, e.ownerId, true);
        return cue('berserk-start', e.pos, e.ownerId, true);
      }
      if (e.id === 'fire') {
        if (e.circle) return null; // (nothing leaves him: `chargeRelease` has its blast)
        const charges = e.level ?? 1;
        return cue('breath-out', e.pos, e.ownerId, true, (charges - 3) * 2, 1.15 - 0.05 * charges);
      }
      return e.to ? null : cue('phase-still', e.pos, e.ownerId, true); // (a step says `teleport` as well)
    },
    teleport(e) {
      // everybody is heard at both ends: where he vanishes, when it is still quiet, and where he appears
      const his = e.actorId === o.playerId();
      if (e.phase === 'vanish') {
        const c = cue('phase-out', e.from, e.actorId, false, his ? OWN_WARP : WARPS);
        c.his = his;
        return c;
      }
      if (!his) return cue('phase-in', e.to, e.actorId, false, WARPS);
      const c = cue('phase-in', e.to, e.actorId, true, OWN_WARP);
      c.after = e.duration; // both are said at once; he is there when it is over
      return c;
    },
    teleportCancelled: () => null, // (only one that is not heard yet is taken back: `createAudio`)
    // A shrine. So far the player says `checkpoint` only of the plain ones, which nobody sees: they are silent. What the game says of a shrine
    // is the `heal` of its first reach, if he was hurt. Should it say both one day, they are one sound (the same owner in the same moment).
    checkpoint: (e) => (o.level.checkpoints.some((c) => c.id === e.id && c.shrine) ? cue('shrine', e.pos, o.playerId(), false) : null),
    heal(e) {
      if (e.source !== 'shrine' || !seated) return null;
      let at: Vec3 | null = null;
      let best = Infinity;
      for (const c of o.level.checkpoints) {
        const d = c.shrine ? Math.hypot(c.pos.x - seat.x, c.pos.y - seat.y, c.pos.z - seat.z) : Infinity;
        if (d >= best) continue;
        best = d;
        at = c.pos;
      }
      return at && cue('shrine', at, o.playerId(), false);
    },
    bossPhase(e) {
      if (e.boss !== 'banditKing' || e.phase < 2) return null;
      const at = e.enemyId === kingId ? king : o.level.spawns.enemies.find((s) => s.id === e.enemyId)?.pos;
      return at ? cue('cry-king', at, e.enemyId, false) : null;
    },
  };

  return {
    hear(type, e) {
      another = false;
      ended = null;
      fell = false;
      const c = hears[type](e);
      return c && (o.all || SOUNDS[c.name].game) ? c : null;
    },
    next() {
      if (!another) return null;
      another = false;
      return o.all || SOUNDS[more.name].game ? more : null;
    },
    over: () => ended,
    dies: () => fell,
    look(me, feet) {
      const anim = me && (me.motorAnim ?? me.anim);
      skims = anim === 'waterSkim';
      sneaks = anim === 'sneak';
      if (me) {
        seated = true;
        seat.x = me.pos.x;
        seat.y = me.pos.y;
        seat.z = me.pos.z;
      }
      if (feet) told = true;
    },
    strike() {
      for (let i = 0; i < CASTING; i++) {
        if (Number.isNaN(casting[i])) continue;
        const him = o.seen?.(casting[i]);
        if (him && !(him.castPhase === 'land' && (him.castT ?? 0) > 0)) continue; // (on his way down it does not run yet)
        const id = casting[i];
        casting[i] = NaN; // once after each cast
        if (him) return cue('cast-sink', him.pos, id, false);
      }
      for (let i = 0; i < RAISED; i++) {
        const id = raised[i];
        if (Number.isNaN(id)) continue;
        const him = o.seen?.(id);
        if (him?.anim === 'windup') continue;
        raised[i] = NaN; // he strikes, or was stopped, or is gone
        if (him?.anim !== 'slam') continue;
        const c = cue('foe-overhead', him.pos, id, false);
        c.falls = STRUCK;
        return c;
      }
      return null;
    },
    stamp(id, foot) {
      // (the renderer reports a landing of everybody who is put into the world, too: he has not fallen)
      if ((foot.landing && !((foot.drop ?? 0) >= FELL)) || id === rushes || id === o.playerId() || who(id) !== 'heavy') return null;
      const him = o.seen?.(id);
      if (!him) return null;
      const { pos } = boot;
      boot.id = id;
      pos.x = foot.x ?? him.pos.x;
      pos.y = him.pos.y;
      pos.z = foot.z ?? him.pos.z;
      boot.surface = surfaceAt(pos.x, pos.y, pos.z);
      const step = hears.footstep(boot);
      if (step && foot.landing) step.gain *= dB(FIGHT + HARDER * Math.min(1, Math.max(0, ((foot.drop ?? 0) - LOW) / (HIGH - LOW)))); // (it is a fight's noise, as a step is not)
      return step;
    },
    brush(me) {
      if (!rustle.step(me.pos)) return null;
      const anim = me.motorAnim ?? me.anim;
      return cue(anim === 'sneak' ? 'rustle-sneak' : 'rustle', me.pos, o.playerId(), true, anim === 'walk' ? WALK : 0);
    },
    pass(p, me) {
      if (p.kind !== 'arrow' || p.owner !== 'enemy') return null;
      const { x, y, z } = p.pos;
      const dx = x - me.pos.x, dy = y - me.pos.y - CHEST, dz = z - me.pos.z;
      let a: (typeof arrows)[number] | null = null;
      for (const q of arrows) if (q.id === p.id) a = q;
      if (!a) {
        if (p.stuck) return null; // (one that has flown before he came)
        a = arrows[nextArrow];
        nextArrow = (nextArrow + 1) % RING;
        a.id = p.id;
        a.near = Infinity;
        a.done = false;
      } else if (a.done || (a.x === x && a.y === y && a.z === z)) return null; // (between two steps of the simulation only he is drawn moving)
      else {
        // at 34 m/s it covers a metre and more between two pictures: its nearest lies somewhere on that way
        const mx = dx - a.dx, my = dy - a.dy, mz = dz - a.dz, l2 = mx * mx + my * my + mz * mz;
        const t = l2 > 0 ? Math.min(1, Math.max(0, -(a.dx * mx + a.dy * my + a.dz * mz) / l2)) : 0;
        if (t > 0) {
          a.near = Math.hypot(a.dx + mx * t, a.dy + my * t, a.dz + mz * t);
          a.spot.x = a.x + (x - a.x) * t;
          a.spot.y = a.y + (y - a.y) * t;
          a.spot.z = a.z + (z - a.z) * t;
        }
        if (t < 1) {
          a.done = a.near <= CLOSE;
          a.near = a.done ? a.near : Infinity;
        }
      }
      a.x = x;
      a.y = y;
      a.z = z;
      a.dx = dx;
      a.dy = dy;
      a.dz = dz;
      return a.done ? cue('arrow-pass', a.spot, p.id, false) : null;
    },
    tread(me) {
      const anim = me.motorAnim ?? me.anim;
      if (anim === 'waterSkim') return null; // there his events count
      const { x, y, z } = me.pos;
      const on = footing(surfaceAt(x, y, z), x, y, z);
      if (anim === 'sneak' && on !== 'water') return cue(SOFTLY[on], me.pos, o.playerId(), true);
      return cue(STEP[on], me.pos, o.playerId(), true, anim === 'sneak' ? SNEAK : anim === 'walk' ? WALK : 0);
    },
  };
}
