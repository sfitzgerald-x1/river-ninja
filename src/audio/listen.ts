// Which event makes which sound. No Web Audio, no DOM: it reads the event and the level and changes neither.
import type { BossId, CharacterView, GameEvents, HitKind, Level, NinjaClass, Solid, SurfaceKind } from '../core/contract';
import type { Box3, Vec3 } from '../core/math';
import type { PhysicsWorld, WaterHit } from '../core/physics';
import { createFooting, type Footing, type SnowOn } from './ground';
import { Rustle } from './rustle';
import { SOUNDS, dB, type SoundName } from './sounds';

/** One sound to play. The listener reuses a single object: read it before the next event. */
export interface Cue {
  name: SoundName;
  x: number;
  y: number;
  z: number;
  /** The same sound of the same owner plays once within a few milliseconds. */
  owner: number;
  /** At the player's own body: no distance loss, hardly any pan. */
  own: boolean;
  /** Factor, not dB. */
  gain: number;
  speed: number;
  /** s from now until it starts. */
  after: number;
}

export const LISTENED = [
  'footstep', 'dodge', 'jump', 'land', 'swipe', 'chargeRelease', 'hit', 'deflect', 'throw', 'projectileImpact',
  'enemyTelegraph', 'barredGate', 'barredGateShut', 'gate', 'abilityUsed', 'teleport',
] as const satisfies readonly (keyof GameEvents)[];
export type Listened = (typeof LISTENED)[number];

const STEP: Record<Footing, SoundName> = { earth: 'step-earth', wood: 'step-wood', stone: 'step-stone', snow: 'step-snow', water: 'step-water' };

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

/** The announced blows that cost him two hearts or more; every other one is light. The kind alone does not tell: a berserker's
 *  'slam' costs one heart, the King's two. Read from src/mechanics (shared/tuning.ts, and each class); a new class must be sorted here. */
const HEAVY: Record<NinjaClass | BossId | 'oldShogun' | 'stranger', readonly Tell[]> = {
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
const TOO_LATE = 0.05; // s: so short a warning calls one off (0) or says "now" (one step). Nobody could answer it

const SOFT = 5; // m/s: slower landings are only a step
const HARD = 13;
const RING = 64; // thrown blades remembered: more than are ever in the air
const PROBE = 0.3; // m either side of an impact
// dB, all against his own step at a run
const WALK = -4;
const SNEAK = -8;
const OTHERS = -3;
const THREAT = 8; // the heavy samurai and the bosses
const UNSEEN = -5; // a kill from behind, against an ordinary blow
const WET = 0.05; // m: water counts up to so far under his feet, as in the player's motor (groundTick)
const LIFT = 0.2; // m: he is drawn between two steps of the simulation, so a stair may lie a little over his feet

/** The player's feet that touched down in this frame, as the character renderer posed them (the source of the footprints in the snow). `landing`: both feet after a fall. */
export interface FootDown {
  landing: boolean;
}
/** As much of the player's view as his steps need. */
export type Walker = Pick<CharacterView, 'pos' | 'anim' | 'motorAnim'>;

export interface Listener {
  hear<K extends Listened>(type: K, e: GameEvents[K]): Cue | null;
  /** Every frame, before `tread`. `feet`: the frame says which feet touched down, if any. From the first such frame on, his own `footstep` events are silent, but over water. */
  look(me: Walker | undefined, feet: boolean): void;
  /** One foot of his has touched down: the step, by what he stands on now. */
  tread(me: Walker): Cue | null;
  /** Every frame that is not paused: he brushes through plants */
  brush(me: Walker): Cue | null;
}

export function createListener(o: { level: Level; physics: Pick<PhysicsWorld, 'raycast'> & Partial<Pick<PhysicsWorld, 'waterAt' | 'groundHeight'>>; playerId: () => number; growth?: (pos: Vec3) => number; overWater?: () => boolean; snowOn?: SnowOn; all?: boolean }): Listener {
  const footing = createFooting(o.level, o.snowOn);
  const rustle = new Rustle(o.level, o.growth);
  const struck = createFooting(o.level); // a star goes through the snow and rings on what is under it
  const out: Cue = { name: 'step-earth', x: 0, y: 0, z: 0, owner: 0, own: false, gain: 1, speed: 1, after: 0 };
  const ids = new Float64Array(RING).fill(NaN);
  const throwers = new Float64Array(RING);
  let next = 0;
  let told = false; // his steps come from his feet
  let skims = false; // as last drawn
  let sneaks = false;
  const water: Partial<WaterHit> = {};
  const under: { y: number; solid: Solid | null } = { y: 0, solid: null };
  const from: Vec3 = { x: 0, y: 0, z: 0 };
  const to: Vec3 = { x: 0, y: 0, z: 0 };

  const cue = (name: SoundName, pos: Vec3, owner: number, own: boolean, db = 0, speed = 1): Cue => {
    out.name = name;
    out.x = pos.x;
    out.y = pos.y;
    out.z = pos.z;
    out.owner = owner;
    out.own = own;
    out.gain = dB(db);
    out.speed = speed;
    out.after = 0;
    return out;
  };
  const threatens = (id: number): boolean => {
    for (const s of o.level.spawns.enemies) if (s.id === id) return s.kind !== 'ninja' || s.class === 'heavy';
    return false;
  };
  const isHeavy = (id: number, kind: Tell, duration: number): boolean => {
    for (const s of o.level.spawns.enemies) {
      if (s.id !== id) continue;
      const who = s.kind === 'ninja' ? (s.class ?? 'blade') : (s.boss ?? 'oldShogun');
      if (who === 'oldShogun' && kind === 'slam') return duration <= SLAM_IN_RAGE;
      if (who === 'sorceress') return kind === 'fire' && Math.abs(duration - WAVE_WARNS) < 1e-6;
      return HEAVY[who].includes(kind);
    }
    return HEAVY.stranger.includes(kind);
  };
  const closing = new Set<number>(); // forts whose gate swings shut or is shut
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
      return cue(STEP[on], e.pos, e.id, own, slow + (own ? 0 : threatens(e.id) ? THREAT : OTHERS));
    },
    dodge: (e) => (e.air ? null : cue('roll', e.pos, e.id, e.id === o.playerId())),
    jump: (e) => cue('jump', e.pos, e.id, e.id === o.playerId(), 0, e.kind === 'double' || e.kind === 'wall' ? 1.12 : 1),
    land(e) {
      if (!(e.impact >= SOFT)) return null;
      const own = e.id === o.playerId();
      if (e.impact > HARD) return cue('land-hard', e.pos, e.id, own);
      return cue('land-soft', e.pos, e.id, own, -8 * (1 - (e.impact - SOFT) / (HARD - SOFT)));
    },
    swipe(e) {
      const big = e.style === 'heavy' || e.style === 'wide' || e.style === 'launcher' || threatens(e.ownerId);
      return cue(big ? 'sword-swish-heavy' : 'sword-swish', e.pos, e.ownerId, e.ownerId === o.playerId(), 0, !big && e.air ? 1.06 : 1);
    },
    // (the spin says no `swipe`: this is its only sound in the air)
    chargeRelease: (e) => cue('sword-swish-heavy', e.pos, e.ownerId, e.ownerId === o.playerId()),
    hit(e) {
      const how = HIT[e.kind];
      if (how === 'none') return null;
      const me = o.playerId();
      const unseen = e.kind === 'assassination'; // (sent as heavy; but a ninja's kill from behind is quiet)
      const big = !unseen && (e.heavy || e.kind === 'spin');
      // a star that strikes far away is heard from there, though it is his
      return cue(big ? 'hit-body-heavy' : 'hit-body', e.pos, e.attackerId, e.targetId === me || (how === 'near' && e.attackerId === me), unseen ? UNSEEN : !big && e.killed ? 2 : 0);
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
      if (e.kind !== undefined && e.kind !== 'shuriken' && e.kind !== 'kunai') return null;
      ids[next] = e.projectileId;
      throwers[next] = e.ownerId;
      next = (next + 1) % RING;
      return cue('shuriken-throw', e.pos, e.ownerId, e.ownerId === o.playerId());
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
      return cue(STEP[foot], pos, owner, false, 4);
    },
    enemyTelegraph: (e) => (e.duration > TOO_LATE ? cue(isHeavy(e.enemyId, e.kind, e.duration) ? 'warn-heavy' : 'warn-light', e.pos, e.enemyId, false) : null),
    barredGate(e) {
      barred.delete(e.gateId);
      return e.restored ? null : cue('bar-lift', e.pos, e.gateId, false);
    },
    barredGateShut(e) {
      if (e.state === 'shutting') return null; // it may still ease back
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
      if (e.id === 'berserk') return cue('berserk-start', e.pos, e.ownerId, true);
      if (e.id === 'fire') return cue('breath-out', e.pos, e.ownerId, true);
      return e.to ? null : cue('phase-still', e.pos, e.ownerId, true); // (a step says `teleport` as well)
    },
    teleport(e) {
      if (e.actorId !== o.playerId()) return null;
      if (e.phase === 'vanish') return cue('phase-out', e.from, e.actorId, false);
      const c = cue('phase-in', e.to, e.actorId, true);
      c.after = e.duration; // both are said at once; he is there when it is over
      return c;
    },
  };

  return {
    hear(type, e) {
      const c = hears[type](e);
      return c && (o.all || SOUNDS[c.name].game) ? c : null;
    },
    look(me, feet) {
      const anim = me && (me.motorAnim ?? me.anim);
      skims = anim === 'waterSkim';
      sneaks = anim === 'sneak';
      if (feet) told = true;
    },
    brush(me) {
      if (!rustle.step(me.pos)) return null;
      const anim = me.motorAnim ?? me.anim;
      return cue('rustle', me.pos, o.playerId(), true, anim === 'sneak' ? SNEAK : anim === 'walk' ? WALK : 0);
    },
    tread(me) {
      const anim = me.motorAnim ?? me.anim;
      if (anim === 'waterSkim') return null; // there his events count
      const { x, y, z } = me.pos;
      const w = o.physics.waterAt?.(x, z, water);
      let surface: SurfaceKind = 'terrain';
      if (w && w.surfaceY >= y - WET) surface = 'water';
      else surface = o.physics.groundHeight?.(x, z, y + LIFT, under).solid?.material ?? 'terrain';
      const on = footing(surface, x, y, z);
      return cue(STEP[on], me.pos, o.playerId(), true, anim === 'sneak' ? SNEAK : anim === 'walk' ? WALK : 0);
    },
  };
}
