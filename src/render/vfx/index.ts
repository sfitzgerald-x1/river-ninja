import { EntranceWind, type Slider } from './entranceWind';
import * as T from 'three';
import { CalledMark } from './calledMark';
import { BreathAura } from './breathAura';
import { BladeCover } from './bladeCover';
import { elsewhere, OffscreenTells } from './offscreen';
import { WellLights } from './wells';
import type { BattleView, BossId, CharacterView, FireZoneView, GameEvents, GroundSampler, HitKind, Level, ProjectileView, ScreenProjector, Solid, VfxSystem } from '../../core/contract';
import type { EventBus } from '../../core/events';
import { clamp, forwardFromYaw, rightFromYaw, Rng, type Box3, type Vec3 } from '../../core/math';
import { PALETTE as P } from '../../core/palette';
import { crescent, finisher, glint, mark, cutFlick, portalFlick } from './brush';
import { Batch, FlashWindows, ROUND, Stamp } from './ink';
import { SpeedLines, rush } from './rush';
import { Encounters, empressPalm, SMALL_FLAMES } from './encounters';
import { PortalWarnings } from './portals';
import { MeteorTell, METEOR_IMPACT } from './meteor';
import { END_FAILSAFE, FireTell } from './fireTell';
import { LowFire } from './lowFire';
import { fireDeck } from './fireDeck';
import { FireRain } from './fireRain';
import { RainMarks } from './rainMarks';
import { FireCages } from './fireCage';
import { CutMarks } from './cutMarks';
import { HuntMarks } from './huntMarks';
import { remember } from './recent';
import { clearWhites, noteBodies, noteWhite, silent, WHITE_AMBUSH } from './whiteAmbush';
import { WISP_STAMPS, WispTells } from './wispTells';
import { across, bowOf, drawsBow, type FarSign, farness, flashes, paintSign, signHeight, swell } from './farSign';
import { PeonySpells, maple as autumnFan, crimson as peony, silver as peonyLight } from './peony';
import { SakuraCrest } from './sakuraCrest';
import { WaveTrack } from './sakuraWave';
import { crookOf, cssOf, type Flame, flameOf, handFlame, isSorcerer, isTumbling, palmOf, type ChargeLight, chargeSize, paintCharge, staffLight, TUMBLE } from './sorcerer';
import { HidingSigns } from './hidingSigns';
import { GateNudge } from './gateNudge';
import { cutLife, MasterSwipe } from './masterSwipe';
import { Pollen, Snow, gardenContact, type GardenField } from './snow';
import { GateDust, GatePuff } from './barredGate';
import { GateHeal, HealPuff } from './gateHeal';
import { Wards } from './ward';
import { snowAt } from '../../core/snow';
import { PhysicsWorld } from '../../core/physics';
import { BurstMask, CoverReach } from './cover';
import { EnemySwipes, enemyCutLife } from './enemySwipes';
import { forestWeight } from '../ink/forest';

/** World Art's forest snow weight (src/render/ink/forest.ts `forestWeight`): 0..1, 1 where its own snow fully replaces the stock flakes. */
export type ForestWeight = (scene: T.Scene | undefined, player: Vec3 | undefined, camera: T.Camera) => number;

const scuffStride = 1.1;

/** Valley-wide pollen: quiet enough not to compete with combat embers on dark scenery
 * (about 270 motes). The study and authored pockets may go up to 1. */
const POLLEN_VALLEY = 0.3;

// InkHud draws later. Keep the warning's full footprint above the centre
// prompt and the wider boss bar, without changing its horizontal bearing.
function warningY(w: number, h: number, x: number, y: number, halfWidth: number, below: number) {
  const offset = Math.abs(x - w / 2) - halfWidth;
  const reserve = offset < Math.min(w * 0.49, 172) ? 160 : offset < Math.min(365, w * 0.43) ? 90 : 0;
  return reserve ? Math.min(y, h - Math.min(0.46 * h, reserve + below)) : y;
}

function inFrame(p: ReturnType<ScreenProjector>, w: number, h: number) {
  return p.visible && p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h;
}

// Slash commitment belongs to the blade, not the other classes that share its slash pose.
const commitFrac = 0.25; // Fallback until enemy views supply telegraphCommitted.
function isBlade(a: CharacterView) {
  return a.kind === 'ninja' && (a.ninjaClass ?? 'blade') === 'blade';
}
function bladeWindup(a: CharacterView) {
  return isBlade(a) && a.anim === 'windup' && a.telegraph === 'slash';
}
function committed(a: CharacterView) {
  return a.telegraphCommitted ?? a.animProgress >= commitFrac;
}

/** A Shogun bolt's landing mark is recomputed when its heading turns past this (cos 3°) or its speed changes by 10 %. */
const REAIM_COS = Math.cos(3 * Math.PI / 180);
const tau = 2 * Math.PI;
const unit = (x: number) => clamp(x, 0, 1);
const up = new T.Vector3(0, 1, 0), right = new T.Vector3(1, 0, 0), front = new T.Vector3(0, 0, 1);
/** The ink swipe of a safety return (`playerReturned`): the spawn's entrance, shortened (s). */
export const RETURN_SWIPE = 0.45;
/** The owner a safety return's stroke and flecks carry (no actor id is negative), so a death can end exactly them. */
const RETURN_OWNER = -7;
const violetSmoke = new T.Color('#812fc2'), lilac = new T.Color('#f3cbff');
const ink = new T.Color('#0d0e12'), red = new T.Color(P.enemyRed), gold = new T.Color(P.gold);
/** The last smoke of a bolt that went out on him. */
const wisp = new T.Color('#d9d0ec');
const paper = new T.Color('#fff9e3'), blue = new T.Color(P.washDeep), mist = new T.Color(P.washLight);
const pink = new T.Color('#ff3926'), spectral = new T.Color('#69dafa'), ember = new T.Color('#ff8121');
const indigo = new T.Color('#102d68'), cobalt = new T.Color('#2d85dc');
/** Bare armour: the dull grey of a blow that lands through plate. */
const steel = new T.Color('#8a96a3'); const paleSteel = new T.Color('#c8d0d8');
/** Spirit ink: the Hollow Ronin's cold blue-grey cuts and his phantoms' blinks. */
const jade = new T.Color('#1c8f86'), frost = new T.Color('#b8e6f2'), coldInk = new T.Color('#2b3a50');
/** Marks a Hollow Ronin portal stroke (slate spirit ink), as `spectral` marks the Shogun's. */
const roninInk = new T.Color('#4a5a70');
/** The Shogun's gold leaf: marks his cuts, portals and bolts, and edges them. */
const masterGold = new T.Color('#e2b24c');
/** The Shogun's black lacquer plates. */
const lacquer = new T.Color('#0e0b0a');
/** Seconds into the Shogun's kneel when his cracked plates come off (Characters' detach frame). */
const SHATTER_DELAY = 0.2;
/** Where his cracked plates leave him at that frame, metres from his feet facing +Z (+X his left), with the way
 *  each flies: chest plate forward, right and left sode out to the sides, the snapped crescent out and forward. */
const PLATES: readonly (readonly [number, number, number, number, number, number])[] = [
  [0.01, 0.96, 0.37, 0, 0.5, 1], [-0.56, 1.32, 0.21, -1, 0.45, 0], [0.58, 1.32, 0.19, 1, 0.45, 0], [0.37, 1.98, 0.53, 1, 0.35, 0.4],
];
/** His mask at that frame: the impact flash and the ink burst centre there. */
const MASK = [0, 1.34, 0.34] as const;
/** Berserk's activation: its peak (the Characters' brace frame) and the whole beat, in sim seconds. */
const ragePeak = 0.15, rageStartLife = 0.65;
/** Slack at the peak: a sim clock summed tick by tick lands at 0.14999999999999947 on the brace tick, not 0.15. */
const rageEps = 1e-6;
/** Body checks per frame for all Ink Fire burst masks together: 10 radial steps of a 96-sector mask, shared
 * round-robin (three bursts at once each keep up with their expanding fronts within ~100 ms). */
const burstChecksPerFrame = 10 * 2 * 96;
/** Room in the stamps for several casters' fire at once: a full buffer drops strokes, and what will hurt must be seen. The rings and lanes have
 *  `GREAT_FIRES` between them (two rings of 8 m whole; more are thinned evenly, each keeping its part), the places where fire lands their own. */
const GREAT_FIRES = 5200, WARNING_STAMPS = GREAT_FIRES + SMALL_FLAMES;
type Type = 'violetWarp' | 'sealOut' | 'gateIn' | 'gutter' | 'enemySwipe' | 'shatter' | 'roar' | 'cutHit' | 'inkHit' | 'siphon' | 'guard' | 'slam' | 'handoff' | 'flourish' | 'rageEnd' | 'rageStart' | 'unlock' | 'fallDust' | 'rush' | 'burst' | 'stepIn' | 'stepOut' | 'anew' | 'dive' | 'impact' | 'window' | 'spawn' | 'crush' | 'swipe' | 'spin' | 'charge' | 'tell' | 'mark' | 'dodge' | 'wave' | 'trail' | 'flash' | 'spill' | 'skid' | 'wake' | 'vanish' | 'appear';
/** Cleanups that must wait until the frame carrying their step is drawn (a hit's own frame is always drawn, death or not):
 *  queued while a frame's sim steps run (events), made due when that frame is drawn, run at the next frame's start. The
 *  loop batches several fixed steps per render frame, so a hit in step 1 and a death, disengage or defeat in step 2 would
 *  otherwise clear the hit's own paint before its frame. Two sets swapped, never allocated per frame. */
const dropMeteor = (m: MeteorTell) => { m.active = false; };
/** A windup ending in one of these was broken or abandoned, not struck: its cue is not held (see tellKeep). */
const BROKEN_WINDUP: ReadonlySet<string> = new Set(['hurt', 'stagger', 'fall', 'knockdown', 'stun', 'idle', 'walk', 'run', 'sprint', 'dodge']);
/** An attack's own ending without contact (a missed dash, a leap's landing, a handoff into a portal, whose cut marks carry
 *  the danger): its cue is dropped (see tellKeep). */
const ATTACK_OVER: ReadonlySet<string> = new Set(['recover', 'land', 'portal']);
/** Released kinds: their windup's end IS the release (the projectile or the cast carries the danger from there). */
const RELEASE: ReadonlySet<string> = new Set(['throw', 'shoot', 'fire']);
/** The longest a striking cue (a dash, a leap) is kept past its duration with no resolution seen (fail-safe only). */
const STRIKE_CAP = 1.5;
const dropTell = (w: FireTell) => { w.remaining = 0; };
const dropStroke = (s: Stroke) => { s.life = 0; };
class AfterFrame<T> {
  private queued = new Set<T>(); private due = new Set<T>();
  add(x: T) { this.queued.add(x); }
  /** That frame is drawn: what was queued before it is due at the next frame's start. */
  drawn() { const d = this.due; d.clear(); this.due = this.queued; this.queued = d; }
  run(fn: (x: T) => void) { if (this.due.size) for (const x of this.due) fn(x); this.due.clear(); }
  clear() { this.queued.clear(); this.due.clear(); }
}

class Stroke {
  type: Type = 'wave';
  portalId = 0;
  /** A pooled resource index (an Ink Fire burst's line-of-sight mask). */
  slot = 0;
  /** The sim time of the event that started it, when the host stamps events (NaN = age by frame time instead). */
  born = NaN;
  swipeTime = NaN;
  cut?: 'sprint' | 'slide' | 'ordinary' | GameEvents['swipe']['style'];
  slash?: 'pending' | 'hit' | 'observed';
  life = 0; age = 0; id = 0; radius = 1; arc = 0; power = 0; count = 0;
  /** An announced landing's ring ('dive'): held by its tell's events, never a clock (`portalId` its tellId, `power` its
   *  warning span); `litAt` the sim time it lit (NaN until then). */
  held = false; litAt = NaN;
  /** A telegraph cue held through the frame carrying its strike: the sim time of that frame (NaN: not held). */
  struckAt = NaN;
  /** A telegraph cue's kind (its enemyTelegraph): drawn as it after the view stops telegraphing, while it strikes. */
  tellKind = '';
  pos = new T.Vector3(); normal = new T.Vector3(); dir = new T.Vector3(); from = new T.Vector3();
  color = ink;
}
const ghostPose = [
  // Tucked head, curved back, folded legs and scarf tails. Overlap their wet cores.
  [0.29, 0.83, 0, -0.57, 0.62, 0.57], [-0.04, 0.64, 0, -0.4, 1.03, 0.82],
  [-0.47, 0.97, 0, -0.08, 1.64, 0.12], [-0.16, 0.45, 0.13, 0.7, 1.02, 0.48],
  [0.11, 0.34, -0.08, -0.1, 0.83, 0.39], [-0.42, 0.27, 0, 0.27, 1.04, 0.24],
  [-0.6, 0.57, 0.06, 0.16, 1.76, 0.19], [-0.52, 0.87, -0.09, -0.14, 1.53, 0.06],
];
/** Kicked-up earth, and the shade of kicked-up snow. */
const maple = [new T.Color('#9f4522'), new T.Color('#d57a23')], blossom = [new T.Color('#ef9fa5'), new T.Color('#ffe1da')];
const earth = new T.Color('#6d5133'), snowShade = new T.Color('#9db0c4'), snowLight = new T.Color('#f5fbff');
class Fleck {
  pos = new T.Vector3(); vel = new T.Vector3();
  life = 0; age = 0; size = 0; stretch = 0; gravity = 0; rotation = 0; tilt = 0;
  color = ink; tile = Stamp.Bead; depthGuard = false; glow = false; playerAttack = false;
  litter = false; // Rise and Bead share an atlas index; only leaves and petals turn as flat stamps.
  /** The actor whose effect spawned it, when it must go when that actor's fight ends; else -1. */
  owner = -1;
}

/** Four bounded instance streams; solid pigment and translucent edges have separate passes. */
/** Seconds a boss's disengage must hold before his fight's effects end (a boss flapping at a doorway re-engages first). */
export const DISENGAGE_HOLD = 1;

export class InkVfx implements VfxSystem {
  private encounters?: Encounters;
  private masterSwipe?: MasterSwipe;
  private warnings = Array.from({ length: 4 }, () => new FireTell());
  private launched = new Set<number>();
  private boss?: BossId;
  private bossActor = -1;
  private exposedAt?: number;
  private exposureProgress = 0;
  /** Berserk's activation screen accent, 1 at its peak, gone in a quarter second of sim time. */
  private rage = 0;
  /** Berserk's activation camera kick (trauma), from the same stroke age. */
  private rageKick = 0;
  /** The host's event clock (see `attach`). */
  private eventTime?: () => number;
  private foe = new T.Vector3();
  /** The longest the current opening has been seen to have left (s), when the mechanics publish it. */
  private exposedSpan = 0;
  private floorNormal = new T.Vector3(0, 1, 0);
  private floorAt = { y: 0, normal: this.floorNormal as Vec3 };
  /** Enemy spawn id → its squad (groupId), and the squads the Hollow Ronin leads, from the level's spawns. */
  private squads = new Map<number, number>();
  private roninSquads = new Set<number>();
  private stepper = -1;
  private veiled = -1;
  private rushing = false;
  private bossFoot = new T.Vector3();
  // The Bandit King: his leap's landing ring radius, ground scuffs along a charge, and his enrage
  // (phase 3: below a third of his health he charges twice in a row).
  /** Bandit King leaps in the air: their landing-ring radius by owner, consumed by that landing. */
  private leaps = new Map<number, number>();
  private slamCover = new CoverReach();
  /** The player's Ink Fire bursts: each pooled burst keeps its own line-of-sight mask (casts are 0.5 s apart, but a
   * long shot and a short one can land together). */
  private burstCovers = Array.from({ length: 4 }, () => new BurstMask());
  private groundOut: { y: number; solid: Solid | null } = { y: 0, solid: null };
  private burstSlot = 0;
  /** Body checks left this frame for every burst fill together (about 0.8 ms on A1). */
  private burstBudget = 0;
  /** Live physics for line of sight (the game's), or one built once from the level; none on bare study pages. */
  private physics?: PhysicsWorld;
  private ownPhysics?: PhysicsWorld;
  private losFrom = { x: 0, y: 0, z: 0 }; private losTo = { x: 0, y: 0, z: 0 }; private burstAt = { x: 0, y: 0, z: 0 };
  private raging = false;
  private scuff = 0; private scuffSide = 1;
  private enraged = -1;
  /** Owner tag for particles spawned next (a boss's debris, cleared when that fight ends). */
  private tagOwner = -1;
  /** Between `runEnd` and the next `runStart`: the results screen. Frozen projectile snapshots are ignored. */
  private ended = false;
  /** Fire bolts by projectile id and thrower: the player's Ink Fire, the Empress's dragon, or any other enemy's comet. */
  private fireBolts = new Map<number, 'player' | 'empress' | 'master' | 'sorcerer' | 'enemy'>();
  /** Patches lit by a sorcerer, by id: noted from their event (it names its owner), so they stay his after he falls. */
  private sorcererZones = new Set<number>();
  /** When each sorcerer was last struck out of the air's calm (render time), while he tumbles. */
  private tumbling = new Map<number, number>();
  private tintOf = (id: number) => (this.sorcererZones.has(id) ? flameOf(this.scene) : undefined);
  /** The Empress's live cast: its envelope so far (never shrinks within a cast) and the latched arch side. */
  private cast = { peak: 0, side: 0 };
  private ribbons?: Batch;
  private stamps?: Batch;
  private decals?: Batch;
  /** Wisp arrivals and charge paths only; sword hit areas aren't projected. */
  private cutDecals?: Batch;
  /** The Hollow Ronin's marked cuts ('cutWedge' ground tells). */
  readonly cutMarks = new CutMarks();
  /** The wisps' tells: where one will rise, and a charge's path. */
  readonly wispTells = new WispTells();
  /** The hunt's ground warnings drawn over the canes (the 2D overlay): see huntMarks.ts. */
  readonly huntMarks = new HuntMarks();
  private actorFn = (id: number) => this.actor(id);
  private cueCtx?: CanvasRenderingContext2D; private cueW = 0; private cueH = 0;
  private cutCueFn = (middle: Vec3, committed: boolean) => this.portalCue(this.cueCtx!, this.cueW, this.cueH, middle, 1, committed ? 'cutRed' : 'cut');
  private arrivalCueFn = (owner: number, spot: Vec3) => {
    for (const k of this.strokes) if (k.life && k.type === 'appear' && k.id === owner) return; // (its portal draws it)
    this.p.set(spot.x, spot.y + 1.05, spot.z);
    this.portalCue(this.cueCtx!, this.cueW, this.cueH, this.p, 1, 'portal');
  };
  private lowFire?: LowFire;
  private rain?: FireRain;
  private rainMarks?: RainMarks;
  // Only the garden owns these batches; the journey never builds a rack or live lists.
  private events?: EventBus<GameEvents>;
  private wind?: {
    detach?: () => void;
    warm?: ReturnType<typeof EntranceWind.prepare>;
    gusts: Set<EntranceWind>;
    slides: Map<number, EntranceWind | null>; // null: spent, even if the final pose is held
    claimed: Set<number>;
    skipped: boolean;
    sliding: boolean;
    cuts: number;
  };
  private attachWind() {
    const wind = this.wind, bus = this.events;
    if (!wind || !bus) return;
    wind.detach?.();
    const begin = bus.on('bossEntrance', () => { this.stopWind(); wind.skipped = false; });
    const cue = bus.on('bossEntranceCue', e => {
      if (e.cue === 'skipped') { this.stopWind(); wind.skipped = true; }
      if (wind.skipped || !this.scene || this.camera?.userData.cinematic !== true) return;
      if (e.id === 'garden-ronin' && e.cue === 'slide') wind.sliding = true;
      if ((e.cue === 'swipe' && (e.id === 'garden-samurai' || e.id === 'garden-ronin')) ||
          (e.cue === 'wave' && e.id === 'garden-sorceress')) {
        // Warm blade cuts low first, then Ash high as their slides cross.
        const high = e.id === 'garden-ronin' && wind.cuts++ === 1;
        wind.gusts.add(EntranceWind.start(this.scene, e, wind.warm?.pool, this.level?.solids, high));
      }
    });
    wind.detach = () => { begin(); cue(); };
  }
  private stopWind() {
    const wind = this.wind;
    if (!wind) return;
    wind.cuts = 0; wind.sliding = false;
    wind.claimed.clear();
    for (const spray of wind.slides.values()) spray?.release();
    wind.slides.clear();
    for (const gust of wind.gusts) gust.release();
    wind.gusts.clear();
  }
  private cages?: FireCages;
  private readonly deckAt = (at: Vec3, radius: number, deckY?: number) =>
    deckY === undefined ? undefined : fireDeck(this.physics ?? this.levelPhysics(), at, radius, deckY);
  private readonly cageGround = (x: number, z: number, y: number) =>
    (this.physics ?? this.levelPhysics())?.terrainHeight(x, z) ?? this.sample?.(x, z, y).y ?? y;
  /** The door line's push (`gateNudge`): ink chevrons under a pushed body's feet, sweeping it inward. */
  readonly gateNudge = new GateNudge();
  private readonly hiding = new HidingSigns();
  /** Bound once: a mark whose caster has fallen lifts off. */
  private readonly casterDown = (id: number) => { const a = this.actor(id); return !!a && a.hp <= 0; };
  private drops?: Batch;
  private sample?: GroundSampler;
  private breath?: BreathAura;
  private snow?: Snow;
  private pollen?: Pollen;
  private weatherTime?: number;
  /** Next frame only: snow and pollen follow the scenery through entrances, not the frozen fight. */
  setWeatherTime(time: number) { this.weatherTime = time; }
  private pollenOverride?: number;
  private scene?: T.Scene;
  private level?: Pick<Level, 'backdrop'> & Partial<Pick<Level, 'rivers' | 'solids' | 'forts' | 'spawns'>>;
  private snowOverride?: number;
  private previousTime?: number;
  private lines = new SpeedLines();
  private travel = new T.Vector3();
  private lastSpeed = 0;
  private wasRunning = false;
  private skidCooldown = 0;
  private skimDistance = 0;
  private skimStep = new T.Vector3();
  private stepActor = -1;
  private waterPairs = Array.from({ length: 8 }, () => ({ pos: new T.Vector3(), id: 0, size: 0 }));
  private pairCount = 0;
  private player?: CharacterView;
  private dropped = new Stroke();
  /** Encounter ends, her fire tells' clears and her meteors' drops, each deferred past the frame carrying its step. */
  private endsAfter = new AfterFrame<number>();
  private warningsAfter = new AfterFrame<number>();
  private meteorsAfter = new AfterFrame<MeteorTell>();
  private litAfter = new AfterFrame<FireTell>();
  private strokesAfter = new AfterFrame<Stroke>();
  private tellsAfter = new AfterFrame<Stroke>();
  /** Her fan's last volley (the fire bolts she threw on one event tick), and its release cue's target marker. */
  private fanVolley = { at: NaN, owner: -1, ids: [] as number[] };
  /** Its target markers, each bound to its own volley (a later cue never moves or clears one). */
  private fanMarkers = Array.from({ length: 4 }, () => ({ active: false, owner: -1, born: 0, pos: new T.Vector3(), ids: [] as number[] }));
  /** The fan's target marker: steady (a fixed size, a small pulse that never tracks the time left), at his spot on the
   *  ground, while any bolt of its volley is still in flight (gone: landed, cut or expired); 4 s at most. */
  private drawFanMarker(time: number, projectiles?: readonly ProjectileView[]) {
    for (const m of this.fanMarkers) {
      if (!m.active) continue;
      const age = time - m.born;
      let alive = false;
      if (projectiles) { for (const shot of projectiles) if (!shot.stuck && m.ids.includes(shot.id)) { alive = true; break; } }
      else for (const id of m.ids) if (this.fireBolts.has(id)) { alive = true; break; }
      if ((!alive && age > 0.05) || age > 4) { m.active = false; continue; }
      this.p.copy(m.pos); this.p.y += 0.35;
      this.glint(this.p, 1.1 * (1 + 0.06 * Math.sin(time * 9)), ember);
    }
  }
  private readonly peonySpells = new PeonySpells();
  private readonly wave = new WaveTrack();
  private crest?: SakuraCrest;
  private camera?: T.PerspectiveCamera;
  private towardEye = new T.Vector3();
  private portalZoom = 1;
  private portals = new PortalWarnings();
  private feintOpen = false;
  private views: readonly CharacterView[] = [];
  private projectiles?: readonly ProjectileView[];
  private off: (() => void)[] = [];
  private strokes = Array.from({length: 80}, () => new Stroke());
  // At most five marks per stroke (the knight), plus the Shogun's blade.
  // Extra capacity, not carved out of the existing ring, dodge and spark budget.
  private readonly flashSlots = 5 * (this.strokes.length + 1);
  private readonly flashWindows = new FlashWindows(this.flashSlots);
  private readonly pendingFlashes: Stroke[] = [];
  private masterFlash?: CharacterView;
  private enemySwipes?: EnemySwipes;
  private flecks = Array.from({length: 640}, () => new Fleck());
  private head = 0; private next = 0;
  private rand = new Rng(8421);
  private offset = new T.Vector3();
  private trauma = 0; private perfect = 0; private damage = 0; private finish = 0;
  private vignette?: CanvasGradient;
  private redVignette?: CanvasGradient;
  // Scratch storage. Basis matrices, billboard axes and camera position are local to this instance.
  private m = new T.Matrix4(); private scale = new T.Vector3(); private tangent = new T.Vector3();
  private horizontal = new T.Vector3();
  private p = new T.Vector3(); private v = new T.Vector3(); private q = new T.Quaternion();
  /** Barred gates lifting: the ink dust off their bars. */
  private gateDust = new GateDust();
  /** The full heal at the Shogun's doors: ink rising off the basin, the lamps' flare. */
  private gateHeal = new GateHeal();
  private readonly healPuff = (x: number, y: number, z: number, kind: HealPuff, strength: number) => {
    const r = this.rand, v = this.v.set(x, y, z);
    if (kind === HealPuff.Ember) {
      const f = this.particle(v, Stamp.Bead, ember, r.range(0.03, 0.06), r.range(0.6, 1.1));
      f.vel.set(r.range(-0.7, 0.7), r.range(0.5, 1.8), r.range(-0.7, 0.7)); f.gravity = 0.6; f.stretch = r.range(1.2, 2.2);
    } else if (kind === HealPuff.Strand) {
      // A soft column of ink, wide and slow: tallest at first.
      const f = this.particle(v, r.next() < 0.5 ? Stamp.Mist : Stamp.Brush, ink, r.range(0.35, 0.7) * (0.5 + 0.5 * strength), r.range(0.8, 1.3));
      f.vel.set(r.range(-0.15, 0.15), r.range(1.5, 2.6) * (0.55 + 0.45 * strength), r.range(-0.15, 0.15)); f.stretch = 1.9;
    } else {
      // Beads of ink: flung low off the rim at the splash, then lifting off the water with the strands.
      const f = this.particle(v, Stamp.Bead, ink, r.range(0.03, 0.08), kind === HealPuff.Splash ? r.range(0.3, 0.55) : r.range(0.7, 1.2)), out = kind === HealPuff.Splash ? 0.9 : 0.35;
      f.vel.set(r.range(-out, out), kind === HealPuff.Splash ? r.range(1.2, 2.4) : r.range(1.6, 3.2), r.range(-out, out)); f.gravity = kind === HealPuff.Splash ? 9 : 1.2; f.stretch = r.range(1.3, 2.6);
    }
  };
  /** A lamp's flare: a star just in front of it (a loose particle would be a solid ball, not a light). */
  private readonly healFlare = (x: number, y: number, z: number, strength: number) => {
    const p = this.p.set(x, y, z);
    this.v.subVectors(this.camera!.position, p).normalize(); p.addScaledVector(this.v, 0.45);
    this.glint(p, 2.6 * strength, gold);
  };
  /** One puff of a lifting bar's dust (made once: no closure per frame). */
  private readonly gatePuff = (x: number, y: number, z: number, kind: GatePuff, strength: number) => {
    const r = this.rand, v = this.v.set(x, y, z);
    if (kind === GatePuff.Top) {
      // Flecks of ink knocked off its top, falling.
      for (let i = 0; i < 2; i++) {
        const f = this.particle(v, Stamp.Bead, ink, r.range(0.03, 0.07), r.range(0.5, 0.9));
        f.vel.set(r.range(-0.6, 0.6), r.range(0.2, 1.2), r.range(-0.6, 0.6)); f.gravity = 9; f.stretch = r.range(1.1, 2.2);
      }
      return;
    }
    // Dust off its foot: soft paper-and-ink mist rolling out low (the burst thick, the trickle thinning, the settle slow).
    const size = kind === GatePuff.Burst ? r.range(0.7, 1.25) : kind === GatePuff.Settle ? r.range(0.8, 1.3) : r.range(0.35, 0.65) * (0.4 + 0.6 * strength);
    const f = this.particle(v, Stamp.Mist, r.next() < 0.62 ? paper : ink, size, kind === GatePuff.Settle ? r.range(0.9, 1.3) : r.range(0.6, 1));
    const out = kind === GatePuff.Burst ? 1.3 : kind === GatePuff.Settle ? 0.5 : 0.35;
    f.vel.set(r.range(-out, out), kind === GatePuff.Settle ? r.range(0.05, 0.25) : r.range(0.2, 0.8), r.range(-out, out)); f.gravity = 0.2; f.stretch = 1.4;
    if (kind === GatePuff.Burst && r.next() < 0.5) {
      const g = this.particle(v, Stamp.Bead, ink, r.range(0.03, 0.06), r.range(0.3, 0.6));
      g.vel.set(r.range(-2, 2), r.range(0.6, 2), r.range(-2, 2)); g.gravity = 9; g.stretch = r.range(1.2, 2.6);
    }
  };
  private w = new T.Vector3(); private side = new T.Vector3();
  private roll = new T.Quaternion();

  setGroundSampler(sample: GroundSampler) { this.sample = sample; this.huntMarks.setGroundSampler(sample); }
  /** The level's snow line (Backdrop.snow): falling snow follows snowAt(level, player height). */
  /** The live physics (the game passes `sim.physics`): area effects are drawn only where their damage reaches. */
  setPhysics(physics: PhysicsWorld) { this.physics = physics; }
  /** A glimpse between stalks and trunks, but never through a building. */
  private readonly groveCover = (s: Solid) => s.tag === 'trunk' || s.tag === 'bamboo' || s.cameraTag === 'fades';
  private readonly groveSight = (from: Vec3, to: Vec3) => !(this.physics ?? this.levelPhysics())?.raycast(from, to, this.groveCover);
  /** How far from `from` to `to` nothing solid stands in the way (0..1): what fire is sheltered from. */
  private readonly clearTo = (from: Vec3, to: Vec3) => (this.physics ?? this.levelPhysics())?.raycast(from, to)?.t ?? 1;
  /** Seconds until this enemy's own fire can hurt again (her openings; 0: it can now). */
  private readonly fireHeld = (id: number) => this.actor(id)?.fireHeldFor ?? 0;
  /** The water surface's height at x/z (NaN on dry ground): a fire tell crossing water lies on it. Cast time only. */
  private readonly waterSurface = (x: number, z: number) => (this.physics ?? this.ownPhysics)?.waterAt(x, z)?.surfaceY ?? NaN;
  /** The world renderer's drawn overhead cover (roofs and their eaves): snow never falls under these either. */
  setWeatherCover(cover: readonly Box3[], snowOnSurface?: (x: number, y: number, z: number) => boolean) {
    this.weatherCover = cover; this.snow?.roof?.setCover(cover);
    this.snowOnSurface = snowOnSurface;
    if (snowOnSurface) this.wells.setSurface(snowOnSurface, this.sample);
  }
  private garden?: GardenField;
  setGardenSeasons(field?: GardenField) {
    this.garden = field;
    // The async court builds snow tracks after setWeatherCover. Refresh before warm-up, even for a restored open well.
    if (this.snowOnSurface) this.wells.setSurface(this.snowOnSurface, this.sample);
    this.snow?.setGarden(field);
    this.pollen?.setGarden(field);
  }
  private snowOnSurface?: (x: number, y: number, z: number) => boolean;
  private weatherCover: readonly Box3[] = [];
  /** The visible surface under a ward, from the ground sampler (sampled once per ward column when the level is set). */
  private readonly wardGround = (x: number, z: number, fromY: number) => this.sample ? this.sample(x, z, fromY)?.y : undefined;
  setLevel(level: Pick<Level, 'backdrop'> & Partial<Pick<Level, 'rivers' | 'solids' | 'forts' | 'spawns' | 'barredGates' | 'battles' | 'decor'>>) {
    if (level.solids !== this.level?.solids || !this.wind) {
      this.stopWind(); this.wind?.detach?.(); this.wind?.warm?.dispose();
      this.wind = level.solids?.some(s => s.tag === 'summer-tower')
        ? { gusts: new Set(), slides: new Map(), claimed: new Set(), cuts: 0, skipped: false, sliding: false } : undefined;
      this.attachWind();
    }
    this.breath?.clear();
    if (this.scene) this.scene.userData.fireCharge = undefined;
    this.level = level; this.ownPhysics = undefined; this.wells.setLevel(level, y => snowAt(level, y));
    this.gateDust.clear(); this.gateDust.setGates(level.barredGates);
    this.gateHeal.clear(); this.gateHeal.setSolids(level.solids);
    this.squads.clear(); this.roninSquads.clear(); this.called.setTrees(level.decor);
    for (const e of level.spawns?.enemies ?? []) {
      this.squads.set(e.id, e.groupId);
      if (e.boss === 'hollowRonin') this.roninSquads.add(e.groupId);
    }
    clearWhites();
    for (const e of level.spawns?.enemies ?? []) if (e.class === 'phantom' && !this.roninSquads.has(e.groupId)) noteWhite(e.id, true);
    this.wards?.setLevel(level.forts ?? [], level.spawns?.enemies ?? [], (level.solids ?? []).map(o => o.box), this.wardGround);
  }
  /** Boss wards along the arena edges (fire for the Empress, an ink veil for the Ronin), raised with the gate. */
  wards?: Wards;
  /** Study pages: force a snow intensity 0..1, or undefined to follow the level again. */
  private rakeGravel() {
    const data = this.scene?.userData;
    if (data) data.gravelReset = (data.gravelReset ?? 0) + 1;
  }

  setSnowIntensity(intensity?: number) { this.snowOverride = intensity; }
  /** World Art's forest (its own one-pass snow inside the bamboo forest): 0..1 where that snow takes over, read every
   *  frame. The stock flakes fade by (1 − weight) so nothing falls twice; outside the forest (0, or no hook) they are
   *  unchanged, as are the snow line, the roof exclusion and the pollen (which follows the altitude snow, not this). */
  setForestWeight(weight: ForestWeight | undefined = forestWeight) { this.forestWeight = weight; }
  private forestWeight?: ForestWeight = forestWeight; // (0 wherever World Art registers no forest weather)
  /** This frame's STOCK falling snow, 0..1: the altitude snow less what the forest's own snow takes over. */
  get stockSnowIntensity() {
    const snow = this.snowIntensity;
    if (!(snow > 0) || !this.forestWeight || !this.camera) return snow;
    const w = this.forestWeight(this.scene, this.player?.pos, this.camera);
    return Number.isFinite(w) ? snow * (1 - clamp(w, 0, 1)) : snow;
  }
  /** Study pages: force the low-valley pollen 0..1, or undefined to follow the level again. */
  setPollenIntensity(intensity?: number) { this.pollenOverride = intensity; }
  /** Pollen hangs in the air below the snow line and thins out as the snow comes in. */
  get pollenIntensity() {
    if (this.pollenOverride !== undefined) return clamp(this.pollenOverride, 0, 1);
    return this.level ? POLLEN_VALLEY * (1 - this.snowIntensity) : 0;
  }
  /** This frame's falling-snow intensity, 0..1. */
  get snowIntensity() {
    if (this.snowOverride !== undefined) return clamp(this.snowOverride, 0, 1);
    if (!this.level) return 0;
    // The player's live view, alive or not (the motion cache clears on death); the camera only without one.
    let y = this.camera?.position.y ?? -Infinity;
    for (const v of this.views) if (v.kind === 'player') { y = v.pos.y; break; }
    return snowAt(this.level, y);
  }
  init(scene: T.Scene, camera: T.PerspectiveCamera) {
    this.stopWind();
    this.drops?.dispose(); this.decals?.dispose(); this.cutDecals?.dispose(); this.stamps?.dispose(); this.ribbons?.dispose(); this.camera = camera;
    this.breath?.dispose();
    this.breath = new BreathAura(scene, typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);
    this.snow?.dispose(); this.snow = new Snow(scene); this.scene = scene; this.snow.roof?.setCover(this.weatherCover);
    this.enemySwipes?.dispose(); this.enemySwipes = new EnemySwipes(scene, camera, this.strokes.length);
    this.pollen?.dispose(); this.pollen = new Pollen(scene);
    this.setGardenSeasons(this.garden);
    this.wards?.dispose(); this.wards = new Wards(scene); this.wells.init(scene);
    this.masterSwipe?.dispose(); this.masterSwipe = undefined;
    if (this.level) this.wards.setLevel(this.level.forts ?? [], this.level.spawns?.enemies ?? [], (this.level.solids ?? []).map(o => o.box), this.wardGround);
    this.lines.init();
    this.stamps = new Batch(scene, this.flecks.length + 6 * this.strokes.length + WARNING_STAMPS + this.flashSlots, 'stamps');
    this.ribbons = new Batch(scene, 8 * this.strokes.length, 'ribbons', this.stamps, this.flashWindows);
    this.decals = new Batch(scene, 3 * this.strokes.length, 'decals', this.stamps);
    this.cutDecals = new Batch(scene, WISP_STAMPS, 'decals', this.stamps); this.cutDecals.mesh.name = 'Ink cut marks';
    this.drops = new Batch(scene, this.flecks.length, 'drops', this.stamps, this.flashWindows);
    this.encounters = new Encounters(camera, this.stamps, this.ribbons, this.decals);
    this.rain = new FireRain(camera, this.stamps, this.decals);
    this.rainMarks?.dispose(); this.rainMarks = undefined;
    scene.userData.pressed = this.encounters.pressed; scene.userData.hiddenMark = this.encounters.hidden; this.encounters.deckAt = this.deckAt; this.encounters.clearTo = this.clearTo; this.encounters.water = this.waterSurface; this.encounters.solids = () => (this.physics ?? this.ownPhysics)?.dynamicVersion?.() ?? 0;
    this.wave.clear(); this.crest?.dispose(); this.crest = undefined;
    this.cages?.dispose(); this.cages = new FireCages(scene);
    this.lowFire?.dispose(); this.lowFire = this.encounters.low = new LowFire(scene); for (const w of this.warnings) w.low = this.lowFire;
  }
  dispose() {
    for (const unsub of this.off) unsub();
    this.off.length = 0; this.clear(); this.lines.dispose(); this.wells.dispose(); this.flashWindows.dispose();
    this.wind?.detach?.(); this.wind?.warm?.dispose(); this.wind = undefined; this.events = undefined;
    this.breath?.dispose(); this.breath = undefined;
    this.enemySwipes?.dispose(); this.enemySwipes = undefined;
    this.drops?.dispose(); this.decals?.dispose(); this.cutDecals?.dispose(); this.stamps?.dispose(); this.ribbons?.dispose(); this.snow?.dispose(); this.pollen?.dispose(); this.wards?.dispose(); this.wards = undefined;
    this.cages?.dispose(); this.cages = undefined;
    this.lowFire?.dispose(); this.lowFire = undefined; this.rain = undefined;
    this.rainMarks?.dispose(); this.rainMarks = undefined;
    this.encounters = this.drops = this.decals = this.stamps = this.ribbons = this.camera = this.sample = undefined;
    this.masterSwipe?.dispose(); this.masterSwipe = undefined;
    this.snow = this.pollen = undefined; this.scene = undefined; this.garden = undefined;
  }
  /** Edge marks for enemy wind-ups whose source is off screen (see offscreen.ts). */
  readonly offscreen = (() => {
    const o = new OffscreenTells(), blades = new BladeCover();
    o.bladeCovered = (id, eye, player, sign) => {
      const actor = this.actor(id), physics = this.physics ?? this.levelPhysics();
      return actor && physics ? blades.covered(physics, eye, actor, player, sign) : sign;
    };
    o.hidden = id => this.portals.multiple(id) || silent(id); o.unseen = id => this.noSign.has(id); // (`silent` keeps a mark away on purpose, `unseen` puts one where nothing else warns: the first goes before)
    o.sees = (x, y, z) => { const physics = this.physics ?? this.levelPhysics(), to = this.losTo; to.x = x; to.y = y; to.z = z; return !physics || !this.camera || physics.lineOfSight(this.camera.position, to); };
    return o;
  })();
  /** The lights of the battles' wells (wells.ts). */
  readonly wells = new WellLights();
  /** How every battle stands, each frame from the first one after a load. */
  setBattles(list: readonly BattleView[]) { this.wells.setBattles(list); }
  private readonly heart: Vec3 = { x: 0, y: 0, z: 0 };
  /** A gate has called its guards, and he does not see them (see calledMark.ts). */
  readonly called = (() => { const m = new CalledMark(); m.groupOf = id => this.squads.get(id); return m; })();
  private readonly calledSight = (a: Vec3, b: Vec3) => (this.physics ?? this.levelPhysics())?.lineOfSight(a, b) ?? true;
  private frameDt = 0;
  /** The Empress's meteors in flight (two at most at once). */
  private meteors = [new MeteorTell(), new MeteorTell()];
  /** A held disengage (see 'bossDisengaged'): the boss, and the sim time it was announced. */
  private pendingEnd = -1; private pendingAt = 0;
  private clear() {
    this.breath?.clear();
    this.stopWind();
    this.farSigns.length = this.charges.length = this.glints = this.bows = 0;
    this.peonySpells.clear();
    this.wave.clear(); this.crest?.dispose(); this.crest = undefined;
    this.gateDust.clear(); this.gateHeal.clear();
    this.endsAfter.clear(); this.warningsAfter.clear(); this.meteorsAfter.clear(); this.litAfter.clear(); this.strokesAfter.clear(); this.tellsAfter.clear();
    for (const m of this.fanMarkers) m.active = false; this.fanVolley.ids.length = 0;
    for (const m of this.meteors) m.active = false;
    this.pendingEnd = -1;
    for (const b of this.boltMarks) b.id = -1;
    this.offscreen.clear(); this.called.clear();
    this.encounters?.clear();
    this.wards?.clear(); this.masterSwipe?.clear();
    this.launched.clear();
    this.enemySwipes?.clear();
    this.cages?.clear();
    for (const warning of this.warnings) warning.remaining = 0;
    this.cutMarks.clear(); this.wispTells.clear(); this.hiding.clear(); this.gateNudge.clear(); this.huntMarks.clear();
    this.boss = undefined; this.bossActor = this.stepper = this.veiled = this.enraged = -1; this.exposedAt = undefined;
    this.masterRaging = false; this.struckAt.clear();
    this.cracked = this.roarPending = false; this.shatterAt = undefined;
    this.leaps.clear(); this.scuff = 0; this.rage = 0;
    this.rainMarks?.clear();
    this.rain?.clear(); this.fireBolts.clear(); this.sorcererZones.clear(); this.tumbling.clear(); this.aloft.clear(); this.resetCast(); this.portals.clear(); this.rushing = this.feintOpen = false;
    this.views = []; this.previousTime = this.projectiles = undefined;
    this.clearMotion();
    for (const f of this.flecks) f.life = 0;
    for (const s of this.strokes) s.life = 0;
    this.held.length = 0; this.parried.clear();
    this.chargers.clear();
    this.trauma = this.damage = this.finish = this.perfect = 0; this.offset.setScalar(0);
    if (this.ribbons && this.stamps && this.decals && this.drops) {
      this.ribbons.empty(); this.stamps.empty(); this.decals.empty(); this.drops.empty();
      this.cutDecals?.empty();
    }
  }
  private actor(id: number) {
    for (let i = 0; i < this.views.length; i++) if (this.views[i].id === id) return this.views[i];
  }
  private cancel(type: Type, id: number, portalId?: number) {
    for (const s of this.strokes) {
      if (s.type === type && s.id === id && (portalId === undefined || s.portalId === portalId)) s.life = 0;
    }
  }
  private closePortal(id: number, portalId = 0) {
    this.cancel('appear', id, portalId); this.cancel('vanish', id, portalId);
  }
  private stroke(type: Type, pos: Vec3, life: number, id = -1) {
    // A fresh attack warning outranks an awareness mark, but prefer cosmetics first.
    let slot = -1, markSlot = -1;
    for (let i = 0; i < this.strokes.length; i++) {
      const j = (this.next + i) % this.strokes.length, old = this.strokes[j];
      if (!old.life) { slot = j; break; }
      if (markSlot < 0 && old.type === 'mark') markSlot = j;
      if (slot < 0 && old.type !== 'charge' && old.type !== 'tell' && old.type !== 'mark' && old.type !== 'appear'
          && old.type !== 'spawn' && old.type !== 'dive' && old.type !== 'window') slot = j;
    }
    if (slot < 0 && (type === 'appear' || type === 'spawn' || type === 'dive' || type === 'window')) slot = markSlot;
    const s = slot < 0 ? this.dropped : this.strokes[slot];
    if (slot >= 0) this.next = (slot + 1) % this.strokes.length;
    s.type = type; s.life = life; s.age = s.count = s.power = s.arc = 0; s.radius = 1; s.color = ink; s.id = id;
    s.slash = s.cut = undefined; s.portalId = 0; s.born = NaN; s.held = false; s.litAt = NaN; s.struckAt = NaN; s.tellKind = '';
    s.pos.copy(pos); s.normal.copy(up); s.dir.copy(right);
    return s;
  }
  private particle(pos: Vec3, tile: Stamp, color: T.Color, size: number, life: number) {
    const f = this.flecks[this.head]; this.head = (this.head + 1) % this.flecks.length;
    f.pos.copy(pos); f.vel.setScalar(0); f.age = 0; f.life = life; f.tile = tile; f.color = color; f.size = size;
    f.rotation = this.rand.next() * tau; f.stretch = 1; f.gravity = 0; f.depthGuard = false; f.glow = false; f.litter = false; f.owner = this.tagOwner;
    f.playerAttack = this.ribbons?.playerAttack ?? false;
    return f;
  }
  /** `open`: the spray stays on the open side of the surface `dir` is the normal of (it never flies into, or
   * straddles, the wall or floor it came off). */
  private scatter(pos: Vec3, dir: Vec3, count: number, speed: number, size: number, color: T.Color, tile = Stamp.Bead, depthGuard = false, open = false) {
    const rand = this.rand;
    for (let i = 0; i < count; i++) {
      const f = this.particle(pos, tile, color, size * (0.19 + rand.next() ** 2), rand.range(0.21, 0.56));
      f.depthGuard = depthGuard;
      f.vel.set(rand.range(-1, 1), rand.range(-0.42, 1.1), rand.range(-1, 1)).addScaledVector(dir, rand.range(0.2, 1.8));
      f.vel.multiplyScalar(speed * rand.range(0.26, 1));
      if (open) {
        const k = f.vel.x * dir.x + f.vel.y * dir.y + f.vel.z * dir.z;
        if (k < 0) f.vel.addScaledVector(dir as T.Vector3, -2 * k);
        // Start a full half-extent off the surface (stretched tiles reach further).
        f.pos.addScaledVector(dir as T.Vector3, f.size * (tile === Stamp.Mist ? 1.4 : 3.6));
      }
      f.stretch = tile === Stamp.Mist ? 1.4 : tile === Stamp.Spark ? 9 : rand.range(1.15, 3.52);
      f.gravity = tile === Stamp.Mist ? 0.2 : 9;
    }
  }
  // The shared VFX contract exposes no rig. Roll a compact cluster of strokes along the path.
  private ghost(s: Stroke) {
    const yaw = Math.atan2(s.dir.z, s.dir.x);
    for (let j = 0; j < ghostPose.length; j++) {
      const [x, y, z, angle, length, width] = ghostPose[j];
      const spin = j === 2 || j >= 6 ? 0 : -s.age * 6;
      this.p.set(x, y - 0.61, z).applyAxisAngle(front, spin);
      this.p.y += 0.61;
      this.p.applyAxisAngle(up, -yaw).add(s.pos);
      const f = this.particle(this.p, Stamp.Ghost, j === 2 ? red : ink, width, 0.29);
      f.rotation = yaw; f.stretch = length; f.tilt = angle + spin;
    }
  }
  private shake(trauma: number) { this.trauma = unit(Math.max(trauma, this.trauma)); }
  shakeOffset() { return this.offset; }

  private ground(s: Stroke, lift: number, nearY = s.pos.y) {
    const support = this.sample?.(s.pos.x, s.pos.z, nearY);
    if (support) {
      s.normal.copy(support.normal).normalize();
      s.dir.copy(Math.abs(s.normal.x) < 0.9 ? right : front).projectOnPlane(s.normal).normalize();
      // Spills start at hit height; rings already have an authoritative event origin.
      if (s.type === 'spill') s.pos.y = support.y;
    }
    // Sample the contact once, before the decal is lifted off the deck.
    if (s.type === 'skid' && this.snowOnSurface?.(s.pos.x, support?.y ?? nearY, s.pos.z)) s.color = snowShade;
    s.pos.addScaledVector(s.normal, lift);
  }
  private hit(e: GameEvents['hit']) {
    const actor = this.actor(e.targetId);
    if (e.killed) {
      this.cages?.clear(e.targetId);
      this.warningsAfter.add(e.targetId); // (her fire may have hurt in an earlier step of this frame: drawn first)
      this.clearMasterSwipe(e.targetId);
      this.cancel('mark', e.targetId); this.cancel('tell', e.targetId); this.cancel('charge', e.targetId);
      this.cancel('appear', e.targetId); this.cancel('vanish', e.targetId);
      this.cancel('window', e.targetId); this.endLandings(e.targetId);
    } else {
      // Both events can precede the first render. The previous frame's actor view
      // can't say whether this hit broke the attack; resolve it on the next view.
      for (const s of this.strokes) {
        if (s.life && s.id === e.targetId && s.slash === 'pending') s.slash = 'hit';
      }
    }
    const color = actor?.kind === 'shogun' ? gold : actor?.kind === 'player' || e.targetId === 1 ? ink : red;
    if (e.armoured) { this.armoured(e, color); return; }
    const power = e.killed ? 1.65 : e.heavy ? 1.3 : 1;
    this.v.copy(e.dir).normalize();
    const juggle = this.launched.has(e.targetId) || (e.kind !== 'launcher' && actor?.anim === 'launched');
    if (e.kind === 'heavy' || e.kind === 'launcher' || juggle) {
      const mark = this.stroke('cutHit', e.pos, juggle ? 0.19 : 0.32, e.targetId);
      mark.power = juggle ? 0.52 : e.kind === 'heavy' ? 1.36 : 0.89;
      mark.cut = e.kind === 'heavy' ? 'heavy' : undefined;
      if (juggle) {
        // Keep the body legible rather than stacking a full ground splash per hit.
        this.scatter(e.pos, up, 17, 2.6, 0.09, color, Stamp.Bead, true);
        this.scatter(e.pos, this.v, 6, 3.4, 0.12, ink, Stamp.Brush, true);
        this.shake(0.23); return;
      }
    }
    // The brush mark of the blow itself: one loaded stroke dragged across the line of the
    // hit, bristles splitting off its tail, over a wet bloom of the target's pigment. Only for
    // ordinary hits: heavy, launcher, heavy-flagged, heavy-attacker, armour and assassination
    // hits have their own marks.
    const own = e.kind === 'heavy' || e.kind === 'launcher' || e.kind === 'assassination' || e.heavy
      || color === gold || this.actor(e.attackerId)?.ninjaClass === 'heavy';
    if (!own) this.inkMark(e, power, color);
    this.scatter(e.pos, this.v, 78 * power, 6 * power, 0.103 * power, color);
    this.scatter(e.pos, this.v, 14, 3.4, 0.054, ink);
    this.scatter(e.pos, this.v, 16, 4.3, 0.21, color, Stamp.Brush);
    this.scatter(e.pos, this.v, 9, 2.9, 0.62, color, Stamp.Mist);
    if (e.kind === 'sprintSlash') {
      // Low fan thrown forwards along the shove, not back at the attacker.
      this.v.set(-e.dir.x, 0, -e.dir.z).normalize();
      this.kick(actor?.pos ?? e.pos, this.v, 1.46);
    } else if (e.kind === 'legSweep' && !e.killed) {
      // Hits precede the new view: wait for a real fall, not a heavy's stagger.
      this.stroke('fallDust', e.pos, 0.16, e.targetId);
    }
    if (this.actor(e.attackerId)?.ninjaClass === 'heavy') {
      const splash = this.stroke('crush', e.pos, 0.32);
      splash.arc = this.horizontal.dot(this.v) < 0 ? 0.55 : -0.55;
      this.scatter(e.pos, this.v, 26, 5.7, 0.16, indigo, Stamp.Brush, true);
      this.scatter(e.pos, this.v, 18, 4.4, 0.118, cobalt, Stamp.Shard, true);
      this.shake(0.62);
    }
    if (color === gold) this.sparks(e.pos, this.v);
    // Only stamp a known supporting surface. Midair hits have no reliable ground Y in GameEvents.
    if (actor?.grounded) {
      const s = this.stroke('spill', this.sample ? e.pos : actor.pos, 3.4);
      this.ground(s, 0.018, actor.pos.y);
      s.color = color; s.radius = 1.42 * power; s.arc = this.rand.next() * tau;
    }
    this.shake(0.4 * power);
  }
  /**
   * A blow stopped by a guard (the heavy's front armour): an unmistakable clang. A big ink burst at the contact with a
   * steel glint, sparks and shards flung back along the recoil, and a short metallic streak thrown back toward the
   * attacker. A thrown weapon (its trail just ended) visibly ricochets off: a spinning blade glancing away.
   */
  private guard(e: GameEvents['deflect'], thrown?: 'shuriken' | 'fire') {
    const back = this.v;
    if (e.dir) back.set(-e.dir.x, -e.dir.y, -e.dir.z); else back.set(0, 0, 0);
    if (back.lengthSq() < 1e-6) back.copy(up); else back.normalize();
    // On his armour, not inside him: melee contact is body-centred.
    const at = this.onArmour(e.targetId, e.pos, back);
    const s = this.stroke('guard', at, 0.38, e.targetId);
    s.dir.copy(back); s.power = thrown ? 1 : 0; s.arc = this.rand.next() * tau;
    // A ring of struck steel standing across the blow, flung out from the plate.
    const ring = this.stroke('wave', at, 0.3); ring.color = paper; ring.radius = 1.35; ring.power = 0.8;
    ring.normal.copy(back); ring.dir.copy(Math.abs(back.y) < 0.9 ? up : right).projectOnPlane(back).normalize(); ring.arc = s.arc;
    this.scatter(at, back, 44, 7.8, 0.1, paper, Stamp.Spark);
    this.scatter(at, back, 26, 6.2, 0.085, cobalt, Stamp.Spark);
    this.scatter(at, back, 14, 4, 0.13, ink, Stamp.Shard);
    if (thrown === 'shuriken') {
      // The blade glances off: up and away from the plate, tumbling.
      const blade = this.particle(at, Stamp.Shard, ink, 0.16, 0.62);
      blade.vel.copy(back).multiplyScalar(4.2); blade.vel.y += 4.5; blade.vel.x += this.rand.range(-1.5, 1.5);
      blade.gravity = 14; blade.stretch = 2.6;
      this.scatter(at, back, 10, 7.5, 0.05, paper, Stamp.Spark);
    } else if (thrown === 'fire') {
      // The bolt splashes off the plate: its flame thrown back and up in a short fan.
      this.v.copy(back); this.v.y += 0.6;
      // 22 flecks: with the clang's 84, six Fire deflects in one frame fit the 640-fleck pool (636).
      this.scatter(at, this.v, 14, 5.5, 0.14, ember, Stamp.Brush, true);
      this.scatter(at, this.v, 8, 4.2, 0.11, red, Stamp.Brush, true);
    }
    this.shake(0.34);
  }
  /**
   * A blow that lands through armour (`hit.armoured`): a small, dull spark, steel grey not the target's pigment, no
   * brush mark and no spill, so a front hit on plate reads at once against a clean flank or back hit's full burst.
   * 'heavy' (× 0.25, his wind-up and swing) is smaller and duller still than 'light' (× 0.6, his recovery).
   */
  private armoured(e: GameEvents['hit'], color: T.Color) {
    const heavy = e.armoured === 'heavy', back = this.v.set(-e.dir.x, -e.dir.y, -e.dir.z);
    if (back.lengthSq() < 1e-6) back.copy(up); else back.normalize();
    const at = this.onArmour(e.targetId, e.pos, back);
    const flash = this.stroke('flash', at, heavy ? 0.18 : 0.22);
    flash.color = steel; flash.radius = heavy ? 1.1 : 1.45;
    // A small, dim ring of the same struck plate as the guard's clang: the family reads, the size says "through".
    const ring = this.stroke('wave', at, heavy ? 0.22 : 0.26); ring.color = heavy ? paleSteel : paper;
    ring.radius = heavy ? 0.75 : 1.0; ring.power = heavy ? 0.45 : 0.6; // an ink edge, so it reads on blue plate
    ring.normal.copy(back); ring.dir.copy(Math.abs(back.y) < 0.9 ? up : right).projectOnPlane(back).normalize();
    ring.arc = this.rand.next() * tau;
    this.scatter(at, back, heavy ? 12 : 20, heavy ? 3.8 : 4.6, 0.065, steel, Stamp.Spark);
    if (!heavy) this.scatter(at, back, 8, 4.2, 0.05, paper, Stamp.Spark);
    // A little of the body's ink still gets through.
    this.scatter(at, this.v.copy(e.dir).normalize(), heavy ? 5 : 12, heavy ? 1.8 : 2.6, heavy ? 0.05 : 0.07, color);
    this.shake(heavy ? 0.1 : 0.18);
  }
  /** Where a blow at `pos` meets the armour of actor `id`: out from his body axis along `toward` (back at the attacker)
   *  to his radius, at the blow's height. Unknown actors keep `pos`. Writes and returns `this.armourAt`. */
  private onArmour(id: number, pos: Vec3, toward: T.Vector3) {
    const a = this.actor(id), out = this.armourAt.copy(pos as T.Vector3);
    if (!a) return out;
    const hx = toward.x, hz = toward.z, h = Math.hypot(hx, hz);
    const r = (a.radius ?? 0.45) + 0.08;
    if (h < 1e-4) return out;
    out.x = a.pos.x + hx / h * r; out.z = a.pos.z + hz / h * r;
    out.y = clamp(pos.y, a.pos.y + a.height * 0.35, a.pos.y + a.height * 0.85);
    return out;
  }
  private armourAt = new T.Vector3();
  private endTrail(id: number) {
    for (const s of this.strokes) {
      if (s.life && s.type === 'trail' && s.id === id) {
        s.life = 0;
        return s.power > 0;
      }
    }
    return false;
  }
  /** Blows on the ronin's guard this frame, until his view says whether he parried them; his last parry (by actor), and how far its sparks are. */
  private held: { e: GameEvents['deflect']; thrown?: 'shuriken' | 'fire' }[] = [];
  private parried = new Map<number, { seq: number; at: number; n: number }>();
  /** A parry (`CharacterView.parry`): sparks off the outer third of his blade, thrown to the side he turns the blow to, for as long
   *  as the steel slides (0.08 s). Nothing else: the flash along the edge and the ink stroke are the characters'. A blow he only
   *  held on his guard knocks as on anyone's. */
  private parries(views: readonly CharacterView[], time: number) {
    for (const v of views) {
      if (v.ninjaClass !== 'wanderer') continue;
      let was = this.parried.get(v.id);
      if (!v.parry || v.hp <= 0) { if (was) this.parried.delete(v.id); continue; }
      if (was?.seq !== v.parry.seq) {
        this.parried.set(v.id, was = { seq: v.parry.seq, at: time, n: 0 });
        for (let i = this.held.length; i--;) if (this.held[i].e.targetId === v.id) this.held.splice(i, 1);
      }
      for (; was.n < 3 && time - was.at >= was.n * 0.04 - 1e-6; was.n++) this.parrySparks(v, was.n > 0);
    }
    for (const h of this.held) {
      // (`by` says how a star was turned away, as the fight decided it on contact. The pose at the end of the frame does not: a second blow in the same
      //  frame may have ended it (Sol). Without it, it met armour or a battle's edge: the burst, "hopeless")
      if (h.thrown === 'shuriken' && h.e.by) this.starSpark(h.e, h.e.by === 'parry'); else this.guard(h.e, h.thrown);
    }
    this.held.length = 0;
  }
  private parrySparks(v: CharacterView, more: boolean) {
    const blade = (this.scene?.userData.weaponTips as Map<number, { grip: T.Vector3; tip: T.Vector3 }> | undefined)?.get(v.id), side = v.parry!.side;
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), k = side === 'high' ? 0 : side === 'right' ? 1.7 : -1.7, out = rightFromYaw(v.yaw);
    const at = blade ? new T.Vector3().lerpVectors(blade.grip, blade.tip, 0.72) : new T.Vector3(v.pos.x + fx * 0.6, v.pos.y + v.height * 0.72, v.pos.z + fz * 0.6);
    const dir = new T.Vector3(out.x * k + fx * 0.45, side === 'high' ? 1.9 : 0.5, out.z * k + fz * 0.45);
    this.glowing(at, dir, more ? 9 : 26, 5.2, 0.075, jade, 2 / 3); // (finer than the cleavers')
  }
  /** A star he has evaded: his own move says so, this is its accent. A short glint and a few fine sparks along the star's way, and the star itself
   *  tumbling on past him; no ring, no shards, no ink, so it is neither armour struck nor a hit. The red one's parry strikes it off his blade where
   *  they meet (`weaponTips`' `contact`). From afar it is larger, so that it is still seen, yet never so large that it hides his move;
   *  and there (from 12 m on, wholly from 22) it is no gold glint, which a camp fire beside him swallows, but a slanting white stroke edged in ink, that
   *  stays twice as long: no fire of the level has that shape or colour (the Lead). */
  private starSpark(e: GameEvents['deflect'], parry: boolean) {
    const blade = parry ? (this.scene?.userData.weaponTips as Map<number, { grip: T.Vector3; tip: T.Vector3; contact?: T.Vector3 }> | undefined)?.get(e.targetId) : undefined;
    const at = blade?.contact?.clone() ?? new T.Vector3(e.pos.x, e.pos.y, e.pos.z); // (his pose already over: where the star met him, not wherever his blade is by now)
    const eye = this.camera?.position, m = eye ? at.distanceTo(eye) : 0, k = clamp(m / 10, 1, 3.4) ** 0.6, far = clamp((m - 12) / 10, 0, 1), light = far ? gold.clone().lerp(paper, far) : gold, d = e.dir, on = new T.Vector3(d?.x ?? 0, 0, d?.z ?? 0); if (on.lengthSq() > 1e-6) on.normalize();
    // (off a blade it springs back and to the side, past one who gave way it flies on)
    const side = this.rand.next() < 0.5 ? -1 : 1, way = parry ? new T.Vector3(-0.5 * on.x + side * on.z, 0.7, -0.5 * on.z - side * on.x) : new T.Vector3(on.x, 0.35, on.z);
    const glint = this.stroke('flash', at, 0.22 + 0.22 * far); glint.color = light; glint.radius = (parry ? 1.3 : 1.15) * k; if (far) { glint.power = 2; glint.arc = far; }
    this.glowing(at, way, parry ? 16 : 12, 4.6 * Math.sqrt(k), 0.09 * k, light, 0.8);
    const star = this.particle(at, Stamp.Shard, ink, 0.13 * Math.sqrt(k), 0.5); star.vel.copy(way).multiplyScalar(parry ? 4 : 6.5); star.vel.y += 1.6; star.gravity = 13; star.stretch = 2.2;
  }
  /** Whoever winds up to charge with two cleavers (the berserker, the Bandit King), by actor: the last pose seen, and sparks owed. */
  private chargers = new Map<number, { anim: string; owed: number; dirt: number }>();
  /** Which way a dragged tip's sparks fly (they come every frame of the wind-up). */
  private readonly sparkWay = new T.Vector3();
  /** Their steel says it, not paint on the ground. The berserker drags his tips over it as he winds up: sparks off whichever tip
   *  touches, more and more. And as either of them starts to run (his line is fixed on that step) the two clash in front of him: one
   *  hard burst and a white flash. From the blades as drawn (`scene.userData.cleaverTips`); without them, nothing. */
  private cleavers(views: readonly CharacterView[], simDt: number, time: number) {
    const map = this.scene?.userData.cleaverTips as Map<number, { left: T.Vector3; right: T.Vector3 }> | undefined;
    for (const v of views) {
      const berserker = v.ninjaClass === 'berserker'; if (!berserker && v.boss !== 'banditKing') continue;
      let c = this.chargers.get(v.id); if (!c) this.chargers.set(v.id, c = { anim: v.anim, owed: 0, dirt: 0 });
      const was = c.anim, tips = v.hp > 0 && v.presence !== 0 ? map?.get(v.id) : undefined; c.anim = v.anim; if (!tips) { c.owed = c.dirt = 0; continue; }
      const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), p = v.animProgress ?? 0;
      if (berserker && v.anim === 'windup' && v.telegraph === 'rush' && p <= 0.75) { // (from the moment a tip is down: the sooner the second sign, the better)
        const k = clamp((p - 0.25) / 0.5, 0, 1); c.owed += simDt * (40 + 80 * k); const n = Math.floor(c.owed); c.owed -= n; c.dirt += simDt * (18 + 22 * k); const clods = Math.floor(c.dirt); c.dirt -= clods;
        if (n || clods) for (let side = 0; side < 2; side++) {
          const tip = side ? tips.right : tips.left, y = this.sample?.(tip.x, tip.z, tip.y)?.y; if (y === undefined || Math.abs(tip.y - y) > 0.09) continue;
          this.glowing(tip, this.sparkWay.set(-fx * 1.1, 0.55, -fz * 1.1), n, 3.4 + 1.6 * k, 0.085, ember);
          this.dug(tip, y, -fx, -fz, clods);
        }
      } else c.owed = c.dirt = 0;
      if (v.anim === 'rush' && was === 'windup') {
        const at = new T.Vector3().lerpVectors(tips.left, tips.right, 0.5), s = this.stroke('flash', at, 0.07, v.id); s.color = ember; s.born = time; // (drawn whole on its first frame, however long that was)
        s.radius = (berserker ? 2.8 : 3.6) * clamp(this.depth(at) / 8, 1, 2.2); // (the brightest thing in the picture, from fifteen metres too)
        this.glowing(at, new T.Vector3(fx * 0.5, 0.7, fz * 0.5), berserker ? 38 : 52, berserker ? 6 : 7, 0.08, ember);
      }
    }
  }
  /** What a dragged tip kicks up behind it: a little earth, or snow where it lies. It falls back and is gone; nothing stays on the ground. */
  private dug(tip: T.Vector3, ground: number, x: number, z: number, n: number) {
    if (!n) return;
    const snow = this.snowOnSurface?.(tip.x, ground, tip.z) ?? (!!this.level && snowAt(this.level, ground) > 0.2), r = this.rand;
    for (let i = 0; i < n; i++) {
      const puff = snow || i % 3 === 0, f = this.particle(tip, puff ? Stamp.Mist : Stamp.Bead, snow ? (i % 2 ? snowShade : paper) : earth, puff ? r.range(0.16, 0.34) : r.range(0.03, 0.06), r.range(0.24, 0.42));
      f.pos.y = ground + 0.05; f.vel.set(x * r.range(1.2, 3.2) + r.range(-0.8, 0.8), r.range(1.1, 2.6), z * r.range(1.2, 3.2) + r.range(-0.8, 0.8)); f.stretch = puff ? 1.3 : r.range(1.1, 1.8); f.gravity = puff ? 4 : 11;
    }
  }
  /** Bright sparks: white streaks edged in `edge`, drawn flat (the ink pass outlines solid flecks, and black swallows thin bright ones). */
  private glowing(at: Vec3, dir: Vec3, n: number, speed: number, size: number, edge: T.Color, scale = 1) {
    const from = this.head; this.scatter(at, dir, n, speed, size, edge, Stamp.Spark);
    for (let i = 0; i < n; i++) { const f = this.flecks[(from + i) % this.flecks.length]; f.glow = true; f.stretch = scale; }
  }
  /** A bolt that met him where no mark had told him of it: it does no harm, and goes out on him like a candle blown out. We see him from behind, and
   *  what goes out before his chest is hidden by himself: so its flame parts round him. To his left and his right a small flame of it flickers, shrinks
   *  and is a pale wisp of smoke, with a thin line of ink round it (else it is lost on snow), and a few sparks rise. Nothing is thrown off him, no splash, no red, no shake: it must not look like a
   *  hit, nor like a bolt that goes through him (the captain). */
  private readonly head3 = new T.Vector3();
  private boltOut(pos: Vec3) {
    const f = flameOf(this.scene), at = new T.Vector3(pos.x, pos.y, pos.z), out = new T.Vector3(1, 0, 0), he = this.player, eye = this.camera?.position;
    if (he && eye && Math.hypot(pos.x - he.pos.x, pos.z - he.pos.z) < 1.5) {
      const near = new T.Vector3(eye.x - he.pos.x, 0, eye.z - he.pos.z); if (near.lengthSq() > 1e-6) near.normalize(); out.set(near.z, 0, -near.x);
      at.set(he.pos.x, clamp(pos.y, he.pos.y + 0.55 * he.height, he.pos.y + 0.9 * he.height), he.pos.z).addScaledVector(near, 0.5);
    }
    const s = this.stroke('gutter', at, 0.6, he?.id ?? -1); s.dir.copy(out);
    for (const side of [-1, 1]) {
      const p = at.clone().addScaledVector(out, 0.42 * side), from = this.head; this.glowing(p, up, 4, 0.7, 0.075, f.edge, 0.7);
      for (let i = 0; i < 4; i++) { const q = this.flecks[(from + i) % this.flecks.length]; q.vel.y = Math.abs(q.vel.y) + 0.5; q.gravity = -0.8; } // (they drift up)
    }
  }
  private sparks(pos: Vec3, dir: Vec3) {
    const s = this.stroke('flash', pos, 0.23); s.color = gold; s.radius = 1.4;
    this.scatter(pos, dir, 22, 5.1, 0.056, gold, Stamp.Spark);
    this.scatter(pos, dir, 10, 4.9, 0.041, paper, Stamp.Spark);
    return s;
  }
  private dust(pos: Vec3, scale: number, water = false, ring = true) {
    const power = clamp(scale, 0.31, 2);
    const color = water ? blue : ink;
    if (ring) {
      const s = this.stroke('wave', pos, water ? 0.57 : 0.39); s.pos.y += 0.032;
      s.color = color; s.radius = power * 1.16; s.arc = this.rand.next() * tau;
    }
    this.scatter(pos, up, 10 * power, 0.7 * power, 0.64 * power, water ? mist : ink, Stamp.Mist);
    this.scatter(pos, up, 16 * power, (water ? 3.5 : 1.6) * power, 0.064 * power, color);
    if (water) {
      this.scatter(pos, up, 48, 4.4, 0.073, paper);
      this.scatter(pos, up, 14, 2.6, 0.57, blue, Stamp.Mist);
      // Uneven plumes with a trail of increasingly dilute beads at the foot of each one.
      for (let i = 0; i < 13; i++) {
        this.v.copy(right).applyAxisAngle(up, i * 2.4 + this.rand.range(-0.47, 0.47));
        this.p.copy(this.v).multiplyScalar(0.18 * power).add(pos);
        const speed = this.rand.range(2.5, 5.45) * power, rise = this.rand.range(3.4, 7.9);
        for (let j = 0; j < 7; j++) {
          const t = 1 - j / 8;
          const f = this.particle(this.p, j === 0 ? Stamp.Bead : j % 2 ? Stamp.Brush : Stamp.Mist, j % 3 || j === 0 ? blue : paper,
            j === 0 ? 0.078 : j % 2 ? this.rand.range(0.063, 0.114) : 0.57 - 0.11 * t, this.rand.range(0.28, 0.51));
          f.vel.copy(this.v).multiplyScalar(speed * t).applyAxisAngle(up, this.rand.range(-0.14, 0.14));
          f.vel.y = rise * t; f.stretch = this.rand.range(1.1, 2.9); f.gravity = 15;
        }
      }
    }
  }

  // Only the runner stirs the garden. Water, raised platforms and bare ice take no litter.
  private stir(pos: Vec3, count: number) {
    if (!this.garden) return;
    const { x, y, z } = pos, season = gardenContact(this.garden, x, z);
    if (!season || this.waterSurface(x, z) >= y - .02) return;
    const snow = season === 3;
    if (snow ? !this.snowOnSurface?.(x, y, z) : this.physics?.groundHeight(x, z, y + .2).solid) return;
    const colors = season === 1 ? maple : blossom, r = this.rand;
    for (let i = 0; i < count; i++) {
      const f = this.particle(pos, snow ? Stamp.Mist : Stamp.Rise, snow ? (i % 2 ? snowShade : paper) : colors[i % 2],
        snow ? .44 : season === 1 ? .18 : .125, snow ? .32 : .54);
      f.pos.y += .06;
      f.vel.set(r.range(-1.4, 1.4), r.range(1.2, 2), r.range(-1.4, 1.4));
      f.gravity = 6; f.depthGuard = true; f.litter = !snow;
    }
  }

  // A low fan receding from the heel. The character rig owns the tiny toe-local accents.
  private kick(pos: Vec3, dir: Vec3, power: number, air = false, dust = ink) {
    const r = this.rand;
    for (let i = 0; i < 23 * power; i++) {
      const fog = i % 4 === 0;
      const size = fog ? r.range(0.98, 1.42) : r.range(0.025, 0.084);
      const f = this.particle(pos, fog ? Stamp.Mist : i % 3 ? Stamp.Bead : Stamp.Brush,
        dust === snowShade ? (i % 3 ? snowLight : snowShade) : i % 5 === 0 ? paper : ink, size * power, r.range(0.2, 0.37));
      const side = (i % 2 ? -1 : 1) * r.range(0.4, 2.9) * power;
      f.pos.addScaledVector(dir, -r.range(0.11, 0.47)); f.pos.y += air ? 0.57 : 0.08;
      f.vel.copy(dir).multiplyScalar(-r.range(1.4, 5.4) * power);
      f.vel.x += dir.z * side; f.vel.z -= dir.x * side;
      f.vel.y = air ? r.range(-2.6, 2.6) : r.range(0.8, 3.3) * power;
      f.stretch = fog ? 1.42 : r.range(1.5, 4.9); f.gravity = air || fog ? 2 : 14;
    }
  }
  private clearMotion() {
    this.lines.clear(); this.player = undefined; this.stepActor = -1; this.pairCount = 0;
    this.lastSpeed = this.skidCooldown = this.skimDistance = 0;
    this.wasRunning = false;
  }
  private motion(dt: number) {
    let player: CharacterView | undefined;
    for (let i = 0; i < this.views.length; i++) {
      if (this.views[i].kind === 'player') { player = this.views[i]; break; }
    }
    // A footstep and its paired splash can arrive in the same render as water
    // entry. Only the new view knows whether to replace that pair with a wake.
    for (let i = 0; i < this.pairCount; i++) {
      const pair = this.waterPairs[i];
      if (player?.id !== pair.id || player.anim !== 'waterSkim') this.dust(pair.pos, pair.size, true);
    }
    this.stepActor = -1; this.pairCount = 0;
    if (!player || player.hp <= 0) { this.clearMotion(); return; }
    this.player = player;
    const { vel, pos, anim, grounded } = player;
    const speed = Math.hypot(vel.x, vel.z);
    this.lines.update(player, speed, dt, this.camera!);
    if (!dt) return;
    this.skidCooldown -= dt;
    // Measure braking along the previous heading, not just the change in speed:
    // a hard cut can preserve most of the magnitude. Don't count airborne moves or rolls.
    const running = grounded && (anim === 'run' || anim === 'sprint');
    const braking = this.lastSpeed - this.travel.dot(vel) > 34 * dt;
    if (this.wasRunning && grounded && this.skidCooldown <= 0 && this.lastSpeed >= 8 &&
        (anim === 'skid' || (braking && (running || anim === 'walk' || anim === 'idle')))) {
      const s = this.stroke('skid', pos, 0.54);
      this.ground(s, 0.04); s.dir.copy(this.travel).projectOnPlane(s.normal).normalize();
      s.radius = this.lastSpeed * 0.19;
      this.kick(pos, this.travel, 1.17, false, s.color);
      this.skidCooldown = 0.24;
    }
    this.travel.set(vel.x, 0, vel.z).normalize();
    if (grounded && anim === 'sprint' && speed >= 9 && this.lastSpeed < 9) this.kick(pos, this.travel, 1.13);
    if (anim === 'waterSkim' && speed > 0) {
      // Deposit pairs by distance, including any skipped by a slow frame. No frame-rate-dependent spray.
      this.skimDistance += speed * Math.min(dt, 0.1);
      while (this.skimDistance >= 0.44) {
        this.skimDistance -= 0.44;
        this.p.copy(pos).addScaledVector(this.travel, -this.skimDistance - 0.15);
        this.wake(this.p);
      }
    } else this.skimDistance = 0;
    this.lastSpeed = speed; this.wasRunning = running;
  }
  private wake(pos: Vec3) {
    for (let side = -1; side <= 1; side += 2) {
      const s = this.stroke('wake', pos, this.rand.range(0.22, 0.37));
      s.dir.copy(this.travel).negate().applyAxisAngle(up, side * this.rand.range(0.19, 0.63));
      s.pos.y += 0.052;
      s.power = side * this.rand.range(0.63, 1.2);
      s.radius = this.rand.range(0.68, 1.54);
      for (let i = 0; i < 5; i++) {
        const f = this.particle(pos, i === 0 ? Stamp.Brush : Stamp.Bead, i % 2 ? blue : paper,
          this.rand.range(0.036, 0.084), this.rand.range(0.16, 0.32));
        f.pos.addScaledVector(s.dir, 0.24);
        f.vel.copy(s.dir).applyAxisAngle(up, side * this.rand.range(0.3, 0.96)).multiplyScalar(this.rand.range(2.2, 5.6));
        f.vel.y = this.rand.range(1.4, 5.3); f.stretch = this.rand.range(1.6, 4.6); f.gravity = 22;
      }
    }
  }
  private land(e: GameEvents['land']) {
    const leap = this.leaps.get(e.id);
    // An announced landing lays its shock at its lit event: none here (never drawn twice), and no ordinary landing ring.
    if (leap !== undefined && this.landing(e.id)) { this.leaps.delete(e.id); return; }
    if (leap !== undefined) {
      // Only the Bandit King's own leap slams, with that leap's radius; a hop down (impact 10) just lands.
      this.leaps.delete(e.id);
      if (e.impact >= 12) {
        this.slamAt(e.pos, leap, e.id);
        // The shock's own dust replaces the ordinary landing ring and puffs, which would ignore cover.
        return;
      }
    }
    const pace = this.player?.id === e.id ? rush(this.lastSpeed) : 0;
    const power = clamp(e.impact / 10 + pace * 0.32, 0.31, 2);
    this.dust(e.pos, power, false, false);
    if (this.player?.id === e.id) this.stir(e.pos, 5);
    const s = this.stroke('wave', e.pos, 0.4);
    this.ground(s, 0.056); s.arc = this.rand.next() * tau;
    s.radius = 1.28 * power; s.power = unit((power - 0.6) * 1.4);
    if (s.power) {
      for (let i = 0; i < 33 * s.power; i++) {
        this.v.copy(s.dir).applyAxisAngle(s.normal, i * 2.4);
        const f = this.particle(s.pos, i % 4 ? Stamp.Bead : Stamp.Brush, ink, this.rand.range(0.033, 0.088), 0.32);
        f.pos.addScaledVector(this.v, 0.21);
        f.vel.copy(this.v).multiplyScalar(power * this.rand.range(3, 8)).addScaledVector(s.normal, this.rand.range(1.3, 3.4));
        f.stretch = this.rand.range(1.6, 3.8); f.gravity = 18;
      }
    }
  }
  private dropImpact(e: GameEvents['dropImpact']) {
    this.cancel('dive', e.ownerId);
    const high = unit(e.height / 9);
    const s = this.stroke('impact', e.pos, (e.hit ? 0.39 : 0.23) + 0.16 * high, e.ownerId);
    this.ground(s, 0.055); s.arc = this.rand.next() * tau;
    // A miss stays low and dry. No scarlet shock front or hit glint.
    s.color = e.hit ? red : ink;
    s.radius = e.radius * (e.hit ? 1 : 0.44 + 0.16 * high);
    s.power = (0.35 + 0.65 * high) * (e.hit ? 1 : 0.48);
    this.shake(0.18 + 0.42 * s.power);
    for (let i = 0; i < 15 + 64 * s.power; i++) {
      this.v.copy(s.dir).applyAxisAngle(s.normal, i * 2.4);
      const color = e.hit && i % 4 === 0 ? red : ink;
      const f = this.particle(s.pos, i % 3 ? Stamp.Bead : Stamp.Brush, color, this.rand.range(0.036, 0.118), 0.4);
      f.pos.addScaledVector(this.v, 0.32); f.stretch = this.rand.range(1.7, 4.3);
      f.vel.copy(this.v).multiplyScalar(s.radius * this.rand.range(1.6, 4.2));
      f.vel.addScaledVector(s.normal, this.rand.range(1, 3) + s.power * 4); f.gravity = 24; f.depthGuard = true;
    }
    this.scatter(s.pos, s.normal, 12, 0.53 + 0.49 * s.power, 0.85, ink, Stamp.Mist, true);
  }
  private swipe(e: GameEvents['swipe'] & { kind?: string }) {
    this.cancel('window', e.ownerId);
    const life = e.style === 'heavy' ? 0.46 : e.air || e.comboIndex === 2 ? 0.39 : 0.33;
    const s = this.stroke('swipe', e.pos, life, e.ownerId);
    s.swipeTime = this.eventTime?.() ?? NaN;
    const owner = this.actor(e.ownerId);
    if (owner && owner.kind !== 'player' && !this.master(e.ownerId)) s.type = 'enemySwipe';
    s.from.copy(e.pos);
    s.cut = e.style ?? (e.kind === 'slide' || e.kind === 'sprint' ? e.kind : undefined);
    s.normal.copy(e.planeNormal).normalize();
    if (s.normal.lengthSq() < 0.01) s.normal.copy(up);
    s.dir.copy(e.dir).projectOnPlane(s.normal);
    if (s.dir.lengthSq() < 0.0001) s.dir.copy(Math.abs(s.normal.x) < 0.9 ? right : front).projectOnPlane(s.normal);
    s.dir.normalize(); s.arc = e.arc * (e.comboIndex % 2 ? -1 : 1); s.radius = e.radius;
    s.power = e.air ? 1.23 : e.comboIndex === 2 ? 1.16 : 1;
    if (e.timed) { s.color = gold; s.power *= 1.16; }
    else if (this.spirit(e.ownerId)) s.color = frost; // the Hollow Ronin's and his phantoms' cold katana
    else if (this.master(e.ownerId)) {
      s.color = masterGold; s.life = cutLife; s.born = this.eventTime?.() ?? NaN;
      return;
    }
    if (s.cut === 'wide') s.power = 0.61;
    if (s.cut === 'heavy' || s.cut === 'launcher') {
      const rising = s.cut === 'launcher';
      s.power = rising ? 1.1 : 1.84;
      // The event defines the plane. A launcher always sweeps upwards,
      // a heavy downwards, regardless of which combo slot it replaces.
      if (Math.abs(s.normal.y) > 0.95) s.normal.crossVectors(s.dir, up).normalize();
      const vertical = this.tangent.crossVectors(s.normal, s.dir).y;
      if ((vertical * s.arc > 0) !== rising) s.arc *= -1;
    }
  }
  /**
   * Draw states the load-time GPU warm-up must include (src/perf/warmup.ts `variants`, passed by the game): the enemy
   * and Shogun tip trails join the scene only on their first cut / the Shogun's first appearance, so their programs
   * compiled mid-run (perf, 2026-12-21: on leg 3's first enemy cut and at the route's end). The enemy batch joins the
   * scene for one warm draw, then leaves (restore copes with a partial apply); the Shogun's trail is created for good.
   */
  warmVariants(): { name: string; apply(): void; restore(): void }[] {
    const undo: (() => void)[] = [];
    return [
      {
        name: 'tip trails',
        apply: () => {
          if (this.enemySwipes) undo.push(this.enemySwipes.warmIn());
          if (this.breath) undo.push(this.breath.warmIn());
          // Share this post-target draw; no extra scene pass or live entrance cue.
          if (this.wind && this.scene) {
            const { group } = this.wind.warm ??= EntranceWind.prepare(this.level?.solids ?? []);
            undo.push(() => group.removeFromParent());
            this.scene.add(group);
          }
          // the Shogun's trail is created now for good (hidden; without a master blade it draws nothing, as before): a
          // temporary one disposed after the warm draw would release its program, and the real one compile it again
          if (!this.masterSwipe && this.scene) this.masterSwipe = new MasterSwipe(this.scene);
        },
        restore: () => {
          for (const u of undo.splice(0)) u();
        },
      },
    ];
  }
  private drawMasterSwipe(s: Stroke, t: number) {
    if (this.masterSwipe?.draw(s.id, this.camera!, s.pos, s.radius, s.age, !s.count)) { s.count = 1; return; }
    if (s.count) { s.life = 0; return; } // lost the rig mid-cut: never substitute a different trajectory
    // Greybox / event-only hosts: a thin, translucent tail on the emitted plane. Allow 1% for
    // the ribbon shader's wave swell (≤ .038 × 1.44 × .044) and the small out-of-plane lift.
    const head = s.arc * 0.5 * unit(s.age / 0.11), span = s.arc * 0.42 * (1 - t);
    this.arc(s, s.radius * 0.985, head - span, span, 0.044, 0.076, 0.34 * (1 - t), ink);
    this.arc(s, s.radius * 0.99, head - span, span, 0.012, 0.028, 0.42 * (1 - t), masterGold);
    if (s.age < 0.075) {
      this.p.copy(s.pos).addScaledVector(s.dir, s.radius - 0.16);
      this.billboard(this.p, Stamp.Star, 0.22, 0.22, 0, masterGold, 1 - s.age / 0.075);
    }
  }
  /**
   * Where the Ink Fire burst at `at` (the damage origin, as reported) can hurt, cell by cell (sector × radial step).
   * Combat hits a body whose box touches its 3.5 m sphere when any of four points on that body has a clear line
   * from the origin (targetsInSphere → clearPath). Here a standard body (0.6 m wide, 1.7 m tall, standing on the
   * highest support up to 1.5 m above the origin) is judged by that same rule at every radial step out to 3.5 m on
   * every sector edge ray and centre ray; a cell is set only when all three of its rays hit at both its ends. No
   * early stop, so a gap (nothing near, a terrace further out) stays a gap. Once per burst, no allocation.
   */
  private burstReach(mask: BurstMask, at: Vec3, radius = 3.5) {
    if (!(this.physics ?? this.levelPhysics())) { mask.open(at, radius); return; }
    mask.start(at, radius); // filled outward as the front needs it (burstFill), a few radial samples per frame
  }
  /**
   * Judge every live burst's mask outward within the frame's shared budget, ROUND-ROBIN by radial step: each turn
   * gives one step (all rays) to the burst furthest behind its expanding front, so three bursts landing together
   * all show their inner rings at once and keep up together, and a catch-up frame never spikes.
   */
  private burstFillAll(simDt: number) {
    const physics = this.physics ?? this.levelPhysics();
    if (!physics) return;
    for (;;) {
      let pick: Stroke | undefined, lag = -Infinity;
      for (const s of this.strokes) {
        if (s.type !== 'burst' || !s.life) continue;
        const mask = this.burstCovers[s.slot];
        if (mask.next > mask.steps) continue;
        const t = unit((s.age + simDt) / s.life), want = Math.ceil(s.radius * (1 - (1 - t) ** 4) / mask.dr) + 2;
        const behind = want - mask.next;
        if (behind >= 0 && behind > lag) { lag = behind; pick = s; }
      }
      if (!pick) return;
      const mask = this.burstCovers[pick.slot], cost = 2 * mask.sectors;
      if (this.burstBudget < cost) return;
      this.burstBudget -= cost;
      this.burstStep(physics, mask);
    }
  }
  /** Judge radial sample `mask.next` on every ray of `mask`. */
  private burstStep(physics: PhysicsWorld, mask: BurstMask) {
    const at = this.burstAt; at.x = mask.cx; at.y = mask.cy; at.z = mask.cz;
    this.losFrom.x = at.x; this.losFrom.y = at.y; this.losFrom.z = at.z;
    const n2 = 2 * mask.sectors, half = mask.width / 2, j = mask.next, r = j * mask.dr;
    if (j === 0) {
      if (this.bodyHit(physics, at, at.x, at.z, mask.radius)) for (let q = 0; q < n2; q++) mask.rays[q] |= 1;
    } else {
      for (let q = 0; q < n2; q++) {
        const a = q * half;
        if (this.bodyHit(physics, at, at.x + Math.cos(a) * r, at.z - Math.sin(a) * r, mask.radius)) mask.rays[q] |= 1 << j;
      }
    }
    mask.next = j + 1;
    mask.settle();
  }
  /**
   * Is the spot (x, z) one the burst can hurt, for the ring drawn there? Every standable layer in that column
   * whose body would touch the 3.5 m sphere is judged (a deck over a floor is two layers; a layer counts only if a
   * 1.7 m body fits under the one above it), and the spot is lit only if ALL of them are hittable: the ring is one
   * plane and cannot show which layer it means, so it never claims a layer combat would miss.
   */
  private bodyHit(physics: PhysicsWorld, at: Vec3, x: number, z: number, R = 3.5) {
    let fromY = at.y + R, ceiling = Infinity, any = false;
    for (let layer = 0; layer < 4; layer++) {
      const support = physics.groundHeight(x, z, fromY, this.groundOut), g = support.y, solid = support.solid;
      const below = g + 1.7 < at.y - R; // this layer and everything under it is out of the sphere's reach
      if (below) return any;
      if (ceiling - g >= 1.7) {
        const qx = clamp(at.x, x - 0.3, x + 0.3), qy = clamp(at.y, g, g + 1.7), qz = clamp(at.z, z - 0.3, z + 0.3);
        if (Math.hypot(qx - at.x, qy - at.y, qz - at.z) <= R) {
          any = true;
          if (!this.layerHit(physics, at, x, z, g)) return false;
        }
      }
      if (!solid) return any; // the terrain: nothing below it
      ceiling = solid.box.min.y; fromY = ceiling - 1e-3;
    }
    // Four supports deep and still not at the ground or out of reach: an unexamined layer could be one combat
    // misses, so fail CLOSED (dark) rather than claim it.
    return false;
  }
  /** combat's clearPath for a standard body standing at (x, g, z): any of its four points in clear sight. */
  private layerHit(physics: PhysicsWorld, at: Vec3, x: number, z: number, g: number) {
    const to = this.losTo;
    for (let j = 0; j < 4; j++) {
      to.x = j === 3 ? clamp(at.x, x - 0.25, x + 0.25) : x;
      to.z = j === 3 ? clamp(at.z, z - 0.25, z + 0.25) : z;
      to.y = j === 0 ? g + 0.85 : j === 1 ? g + 1.55 : j === 2 ? g + 0.35 : clamp(at.y, g + 0.15, g + 1.55);
      if (physics.lineOfSight(this.losFrom, to)) return true;
    }
    return false;
  }
  /** Whether the camera sees a cut mark's floor point (a clear sight line to just above it, past solids and terrain):
   *  its numeral chip, drawn over everything on the screen overlay, is shown only then. No physics: always. */
  private readonly chipSeen = (p: { x: number; y: number; z: number }) => {
    const physics = this.physics ?? this.levelPhysics(), cam = this.camera;
    if (!physics || !cam) return true;
    this.losFrom.x = cam.position.x; this.losFrom.y = cam.position.y; this.losFrom.z = cam.position.z;
    this.losTo.x = p.x; this.losTo.y = p.y + 0.3; this.losTo.z = p.z;
    return physics.lineOfSight(this.losFrom, this.losTo);
  };
  private levelPhysics() {
    const level = this.level as Level | undefined;
    if (!level?.terrain || !level.solids) return undefined;
    return (this.ownPhysics ??= new PhysicsWorld(level));
  }
  /** Berserk's activation stroke: gathering until the +0.15 s peak, then the eruption once, then its rings settle. */
  private rageStart(s: Stroke) {
    // One clock: everything here, the spray, the screen accent and the kick, follows the stroke's sim-time age.
    const who = this.actor(s.id);
    const at = who?.pos ?? s.pos, height = who?.height ?? 1.7;
    const foe = this.nearestFoe(who);
    if (s.age < ragePeak - rageEps) {
      this.encounters!.rageStart(at, height, s.normal, s.dir, 'gather', s.age / ragePeak, 0, s.arc, foe);
      return;
    }
    const since = Math.max(0, s.age - ragePeak);
    this.rage = unit(1 - since / 0.25);
    this.rageKick = 0.5 * unit(1 - since / 0.4);
    this.encounters!.rageStart(at, height, s.normal, s.dir, 'erupt', unit(since / (rageStartLife - ragePeak)), since, s.arc, foe);
  }
  /** The chest of the nearest living foe within 10 m of `who`, or undefined. */
  private nearestFoe(who: CharacterView | undefined) {
    if (!who) return undefined;
    let best: CharacterView | undefined, d2 = 100;
    for (const v of this.views) {
      if (v.hp <= 0 || v.kind === 'player' || v.id === who.id) continue;
      const d = (v.pos.x - who.pos.x) ** 2 + (v.pos.z - who.pos.z) ** 2;
      if (d < d2) { d2 = d; best = v; }
    }
    if (!best) return undefined;
    this.foe.set(best.pos.x, best.pos.y + best.height * 0.75, best.pos.z);
    return this.foe;
  }
  /** The sustained aura's size during the activation: swelling to 1.3× at the peak, settling to 1× 0.5 s later. */
  private rageBoost(id: number, time: number, simDt: number) {
    for (const s of this.strokes) {
      if (!s.life || s.type !== 'rageStart' || s.id !== id) continue;
      // This frame's age (the strokes age later in the update): from the event stamp when there is one.
      const age = Number.isNaN(s.born) ? s.age + simDt : Math.max(0, time - s.born);
      return age < ragePeak - rageEps ? 0.8 + 0.5 * (age / ragePeak) : 1 + 0.3 * unit(1 - Math.max(0, age - ragePeak) / 0.5);
    }
    return 1;
  }
  /** The Shogun (the run's final master): his cuts, rush, fire and shadow step are black lacquer and gold leaf. */
  private master(id: number) {
    return (this.actor(id)?.boss ?? (id === this.bossActor ? this.boss : undefined)) === 'shogun';
  }
  /** The Hollow Ronin, or one of the phantoms fighting beside him: their cuts and blinks are spirit ink. */
  private spirit(id: number) {
    const a = this.actor(id);
    if ((a?.boss ?? (id === this.bossActor ? this.boss : undefined)) === 'hollowRonin') return true;
    if (a?.ninjaClass !== 'phantom') return false;
    // A phantom of HIS squad (same groupId as his spawn in the level). Without the level's spawns (study pages),
    // fall back to "his fight is on".
    const squad = this.squads.get(id);
    return squad !== undefined ? this.roninSquads.has(squad) : this.boss === 'hollowRonin';
  }
  // Throws and impacts may share a render tick, and producers reuse snapshot
  // arrays. Store only the thrower class by projectile id, not a borrowed view.
  /** Sorcerers off the ground as last drawn: when he dies he falls, and lands in a puff of dust (he sends no `land`). */
  private aloft = new Set<number>();
  /** One sorcerer: the fire over his palm, what holds him up, his cast broken by a shuriken, and his fall. */
  /** This frame's signs of attackers far off (farSign.ts), painted by `drawScreen`. */
  /** `gap`: how far beside its place it stands (a part of the picture's height). */
  private farSigns: (FarSign & { gap?: number })[] = [];
  private charges: ChargeLight[] = [];
  /** (their records, used again from frame to frame) */
  private readonly chargePool: ChargeLight[] = []; private readonly glintPool: (FarSign & { gap?: number })[] = []; private glints = 0;
  private readonly bowPool: FarSign[] = []; private bows = 0;
  /** The light in his staff's crook: a violet glow that fills as he charges; as the spell is about to come, a pale star flashes in it. Near by it
   *  stays small, for he casts at a player at his feet too, and neither may be hidden; at a distance the star keeps its size on the screen (up
   *  to 60 m), so that it warns where he himself is a few pixels tall. */
  private crookLight(v: CharacterView, crook: Readonly<Vec3>, f: Flame, time: number) {
    const light = staffLight(v); if (!light) return;
    const { glow, now } = light, at = this.p.set(crook.x, crook.y, crook.z), d = this.depth(at); if (d < 0.4) return;
    const storm = v.castPattern === 'fan' ? 1.65 : 1;
    const zoom = this.camera!.projectionMatrix.elements[5], near = Math.min(1, across(0.3, d, zoom)), afar = storm * Math.min(3.2, Math.max(1, d / 9)), beat = now ? 1 + 0.16 * Math.sin(time * 26) : 1 + 0.06 * Math.sin(time * 7), core = near * afar * (0.045 + 0.16 * glow ** 1.15) * beat; // (from 9 m on it grows with the distance, so that from 15 m too he sees how far the charge is: a spark at first, unmistakable when full)
    const mist = near * afar * (0.22 + 0.68 * glow ** 1.4); this.billboard(at, Stamp.Mist, mist, mist, 0, f.edge, 0.35 + 0.35 * glow);
    // Wisps drawn in from round the crook: it is being filled.
    for (let i = 0; i < 4; i++) {
      const u = (time * (0.9 + 0.5 * glow) + i / 4) % 1, a = i * 1.7 + time * 2.2 + 2.6 * u, r = near * afar * 0.42 * (1 - u), size = near * afar * 0.12 * Math.sin(Math.PI * u) * (0.6 + 0.6 * glow);
      this.v.copy(at).addScaledVector(this.horizontal, r * Math.cos(a)); this.v.y += r * Math.sin(a); this.billboard(this.v, Stamp.Rise, size, size * 1.6, a, f.spark, 0.9);
    }
    this.billboard(at, Stamp.Bead, core * 1.7, core * 1.7, 0, f.edge, 1); this.billboard(at, Stamp.Bead, core, core, 0, f.heart, 1);
    // From afar the ink line that the finished picture gets round the crook hides it: there it burns on the layer over the picture too (paintCharge).
    const over = Math.min(1, Math.max(0, (d - 4) / 3)), seen = over > 0 && this.inSight(at, v), hue = seen ? cssOf(f) : undefined;
    if (now && !elsewhere(v, this.player?.id)) this.checkSign(v, at, over, seen);
    if (hue) { const q = this.chargePool[this.charges.length] ??= { x: 0, y: 0, z: 0, size: 0, full: 0, edge: '', glow: '', heart: '' }; q.x = crook.x; q.y = crook.y; q.z = crook.z; q.size = over * storm * chargeSize(glow, d) * beat; q.full = glow; q.edge = hue.edge; q.glow = hue.spark; q.heart = hue.heart; this.charges.push(q); }
    if (!now) return;
    const star = (1 - over) * near * (0.42 + 0.2 * glow) * beat;
    if (star > 0) { this.billboard(at, Stamp.Star, star * 1.22, star * 1.22, 0, ink, 0.85); this.billboard(at, Stamp.Star, star, star, 0, f.edge, 1); this.billboard(at, Stamp.Star, star * 0.62, star * 0.62, 0, f.heart, 1); }
    // The spell is coming: the glint stands beside the ball, wherever that burns (its `gap`: past the ball's edge), and tells the last part of his charge from the rest of it.
    if (hue) { const q = this.glintPool[this.glints++] ??= { x: 0, y: 0, z: 0, share: 0, color: '', heart: '' }; q.x = crook.x; q.y = crook.y; q.z = crook.z; q.gap = 0.42 * storm * chargeSize(glow, d) / 720; q.share = over * swell(glow) * (1 + 0.08 * Math.sin(time * 26)); q.color = hue.spark; q.heart = hue.heart; q.flash = over * flashes(glow); this.farSigns.push(q); }
  }
  private drawSorcerer(v: CharacterView, time: number) {
    if (!v.grounded) this.aloft.add(v.id); else if (this.aloft.delete(v.id) && v.presence !== 0) {
      // Come down over water, he lies on its surface (his own rule: deeper than 0.3 m): a splash, not dust.
      const w = (this.physics ?? this.levelPhysics())?.waterAt(v.pos.x, v.pos.z), wet = !!w && w.depth > 0.3 && Math.abs(v.pos.y - w.surfaceY) < 0.2; this.dust(v.pos, wet ? 1.3 : 1.05, wet);
    }
    const tumbles = isTumbling(v) && v.presence !== 0;
    if (!tumbles) this.tumbling.delete(v.id);
    if (v.hp <= 0 || v.presence === 0) return;
    // Summer's lone caster: the descent itself isn't an opening. Only at his low spot
    // replace all three lights with the existing crossed seal, without the boss's floor wash.
    if (v.exposed && v.castPhase === 'land') {
      if (!v.hidden && this.inSight(this.p.copy(v.pos).setY(v.pos.y + v.height + 0.35), v)) this.encounters!.strikeSeal(v.pos, v.height);
      return;
    }
    const fx = this.encounters!, f = flameOf(this.scene), palm = palmOf(this.scene, v, this.w);
    if (tumbles) {
      let at = this.tumbling.get(v.id);
      if (at === undefined) {
        // The flame in his hand bursts.
        this.tumbling.set(v.id, at = time);
        this.scatter(palm, up, 26, 4.6, 0.15, f.spark, Stamp.Brush, true);
        this.scatter(palm, up, 14, 3.4, 0.09, ink, Stamp.Bead, true);
      }
      fx.tumble(v.pos, v.height, unit((time - at) / TUMBLE), f);
      return;
    }
    // (with his staff in hand the fire is there, not on his palm)
    const crook = crookOf(this.scene, v);
    if (crook) this.crookLight(v, crook, f, time);
    else {
      if (v.telegraph === 'fire' && !elsewhere(v, this.player?.id)) this.checkSign(v, palm);
      fx.palmFlame(palm, handFlame(v), f);
    }
    if (!v.grounded) fx.hoverWisps(v.pos, f);
  }
  private rememberFire(id: number, kind: 'player' | 'empress' | 'master' | 'sorcerer' | 'enemy') {
    if (!this.fireBolts.has(id) && this.fireBolts.size >= 64) this.fireBolts.delete(this.fireBolts.keys().next().value!);
    this.fireBolts.set(id, kind);
  }
  /**
   * `eventTime` (optional): the sim time of the event being delivered, the same clock the characters age poses
   * from. With it, event-started beats such as Berserk's activation age from their own event, not from the frame.
   */
  attach(bus: EventBus<GameEvents>, eventTime?: () => number) {
    this.eventTime = eventTime;
    for (const unsub of this.off) unsub();
    this.clear();
    this.events = bus;
    this.attachWind();
    this.off = [
      ...this.offscreen.attach(bus), ...this.wells.attach(bus, () => this.eventTime?.() ?? this.previousTime ?? 0),
      // A battle starts over while he lives: one swipe of ink at each post, as whoever belongs there stands on it again.
      bus.on('battleReset', e => {
        this.rakeGravel();
        for (const at of e.posts) this.stroke('anew', at, 0.6);
      }),
      ...this.called.attach(bus),
      bus.on('runStart', () => { this.clear(); this.huntMarks.reset(); this.ended = false; }),
      bus.on('runEnd', () => { this.clear(); this.ended = true; }),
      // The boss ward rises over the gate's swing and is released when the gate opens again.
      bus.on('gate', e => this.wards?.gate(e.fortId, e.closed, e.closeIn, e.seal, this.eventTime?.() ?? this.previousTime ?? 0)),
      bus.on('bossEngaged', e => {
        // A hold that ran out before this event (between renders) has ended first: it is not cancelled.
        if (this.pendingEnd >= 0 && (this.eventTime?.() ?? this.previousTime ?? 0) - this.pendingAt >= DISENGAGE_HOLD - 1e-9) {
          const id = this.pendingEnd; this.pendingEnd = -1; this.endsAfter.add(id);
        }
        // A boss flapping at a doorway (engaged / disengaged every half second): his fight never ended and his held tells
        // stay, but he may have started over (the King re-engages at full health): his phase marks go.
        if (this.pendingEnd === e.enemyId) {
          this.pendingEnd = -1;
          if (this.enraged === e.enemyId) this.enraged = -1;
          this.cancel('flourish', e.enemyId);
          return;
        }
        if (this.pendingEnd >= 0) { this.endsAfter.add(this.pendingEnd); this.pendingEnd = -1; }
        this.boss = e.boss; this.bossActor = e.enemyId; this.exposedAt = undefined;
        this.rushing = false; this.bossFoot.setScalar(NaN);
      }),
      bus.on('bossPhase', e => {
        if (e.boss === 'banditKing' && e.phase >= 3) this.enraged = e.enemyId;
        const actor = this.actor(e.enemyId);
        if ((e.boss ?? actor?.boss) === 'shogun' && e.phase >= 2 && actor) {
          // A dignified flourish: an ensō round him and one gold stroke, under a second.
          this.cancel('flourish', e.enemyId);
          const s = this.stroke('flourish', actor.pos, 0.9, e.enemyId);
          this.ground(s, 0.05); s.radius = actor.height;
        }
      }),
      // A disengage of the current boss ends his fight's effects only once it has held DISENGAGE_HOLD s (a flap re-engages
      // first, and his fire ring or portal mid-cast is not cut); a defeat ends them at once.
      bus.on('bossDisengaged', e => {
        // Her meteor is cleared at once by the mechanics on disengage: its mark, dive, impact and burn go now (the hold
        // below is for the fight's other marks, and the HUD's bar and card).
        // (After the frame carrying this step is drawn: an earlier step of the same frame may have been its lethal burn.)
        for (const m of this.meteors) if (m.active && m.owner === e.enemyId) this.meteorsAfter.add(m);
        if (e.enemyId !== this.bossActor) { this.endsAfter.add(e.enemyId); return; }
        // Stamped on the sim clock (the event's own time), the same clock `update` measures the hold on: a pause freezes it.
        if (this.pendingEnd !== e.enemyId) { this.pendingEnd = e.enemyId; this.pendingAt = this.eventTime?.() ?? this.previousTime ?? 0; }
      }),
      bus.on('bossDefeated', e => { if (this.pendingEnd === e.enemyId) this.pendingEnd = -1; this.endsAfter.add(e.enemyId); }),
      // The player's death ends every encounter at once (no hold): no boss tell stays on screen through the death beat.
      // (The shrine resume, a run's start and its end clear everything: see playerRespawn, runStart, runEnd.)
      bus.on('playerDied', () => {
        // A safety return still drawing ends with him: its swipe and its splash (the respawn draws its own entrance).
        this.cancel('spawn', RETURN_OWNER);
        for (const f of this.flecks) if (f.owner === RETURN_OWNER) f.life = 0;
        this.hiding.clear(); this.gateNudge.clear(); // the door line's push ends with him: nothing waits under the death beat
        // Her encounter ends with him — but AFTER the frame carrying his death is drawn: the step that killed him (its
        // hit, a meteor's last burn, a ring's close, their groundTellEnd — all on that one step, after this event) is
        // drawn on that frame, death or not; nothing of it is dropped before. Gone from the next frame.
        const pending = this.pendingEnd; this.pendingEnd = -1;
        if (pending >= 0) this.endsAfter.add(pending);
        if (this.bossActor >= 0) this.endsAfter.add(this.bossActor);
      }),
      bus.on('hunt', e => this.huntMarks.hunt(e)),
      bus.on('groundTellMove', e => this.cages?.move(e)),
      bus.on('groundTell', e => {
        if (e.kind === 'fireCage') { this.cages?.start(e); return; }
        // A leaper's announced landing (the Bandit King's chop leap).
        if (e.kind === 'landing') { this.landingTell(e); return; }
        if (e.kind === 'meteor') {
          // Her meteor: its own slots (the mark, the dive and the impact), never a fire tell's.
          let slot = this.meteors[0];
          for (const m of this.meteors) if (!m.active) { slot = m; break; } else if (m.start < slot.start) slot = m;
          slot.begin(e, this.eventTime?.() ?? this.previousTime ?? 0);
          return;
        }
        if (e.kind === 'cutWedge') { this.cutMarks.start(e, this.previousTime ?? 0, this.sample); return; }
        if (e.kind === 'fireDisc') { this.encounters?.announce(e.ownerId, e.tellId ?? -1, e.a, e.radius ?? 0, e.dangerStart ?? e.duration, this.sample, isSorcerer(this.actor(e.ownerId)) ? flameOf(this.scene) : undefined, e.burns !== false, e.b, e.halfWidth, e.places); return; }
        // Only fire takes a fire-tell slot: any other kind (the wisps' 'wispRise' / 'wispStrike', drawn later) is ignored
        // here, so it never takes or resets a live fire warning's slot.
        if (this.wispTells.start(e, this.eventTime?.() ?? this.previousTime ?? 0, this.sample)) return;
        if (e.kind !== 'fireLine' && e.kind !== 'fireRing') return;
        let slot = this.warnings[0];
        for (const w of this.warnings) if (w.remaining < slot.remaining) slot = w;
        // A live warning is never overwritten (a camp may hold several casters): the pool grows, so it allocates rarely.
        if (slot.remaining > 0) { this.warnings.push(slot = new FireTell()); slot.low = this.lowFire; }
        slot.start(e, this.sample, e.kind === 'fireLine' && this.master(e.ownerId), this.waterSurface, this.clearTo,
          isSorcerer(this.actor(e.ownerId)) ? flameOf(this.scene) : undefined,
          e.kind === 'fireRing' ? this.deckAt(e.a, (e.radius ?? 0) + (e.halfWidth ?? 0), e.deckY) : undefined);
      }),
      // A cancelled tell (her cast broken or refused, a called-off meteor): a fire tell fades out harmless (no flash, no
      // further lit rendering, even if it had started to light) and a meteor is called off.
      bus.on('groundTellPlaces', e => this.encounters?.narrow(e.ownerId, e.tellId, e.places, this.sample)),
      bus.on('groundTellCancel', e => {
        this.cages?.end(e);
        const t = this.eventTime?.() ?? this.previousTime ?? 0;
        // Authoritative whenever it arrives (#409): never inferred from the tell's age.
        for (const w of this.warnings) if (w.remaining && w.owner === e.ownerId && w.tellId === e.tellId) w.drop(t, true);
        this.encounters?.settle(e.ownerId, e.tellId, true);
        for (const m of this.meteors) if (m.active && m.owner === e.ownerId && m.tellId === e.tellId) m.active = false;
        this.cutMarks.cancel(e.ownerId, e.tellId); // (the Ronin's decoys at his cut, an aborted portal: gone, never lit)
        const ring = this.landing(e.ownerId, e.tellId);
        if (ring) { ring.life = 0; if (ring.litAt === ring.litAt) this.cancel('slam', e.ownerId); }
        this.wispTells.cancel(e.ownerId, e.tellId, t);
        // Its strike will never resolve (no lit, no swipe, no hit): its owner's held telegraph cue goes with it, on this
        // frame (Sol on #464: a blocked wisp's rush cue stayed up 483 ms after its cancel) — unless the owner still has a
        // tell that can strike (the Ronin's feint: his decoys cancelled, his real mark cuts).
        if (!this.tellPending(e.ownerId)) for (const k of this.strokes) if (k.life && k.type === 'tell' && k.id === e.ownerId) k.life = 0;
      }),
      // ...and is painted until its owner's end (the step it can no longer hurt), never expired by a clock.
      bus.on('groundTellEnd', e => {
        this.cages?.end(e);
        for (const w of this.warnings) if (w.remaining && w.owner === e.ownerId && w.tellId === e.tellId) w.ended();
        this.encounters?.settle(e.ownerId, e.tellId);
        for (const m of this.meteors) if (m.active && m.owner === e.ownerId && m.tellId === e.tellId) m.ended();
        this.cutMarks.ended(e.ownerId, e.tellId); this.wispTells.ended(e.ownerId, e.tellId);
        const ring = this.landing(e.ownerId, e.tellId);
        if (ring) this.strokesAfter.add(ring); // (drawn on the frame carrying its last step; gone from the next)
      }),
      // An announced tell (`litEvent`) lights on its owner's event, the tick its danger starts, never on a clock.
      bus.on('groundTellLit', e => {
        this.cages?.light(e);
        const t = this.eventTime?.() ?? this.previousTime ?? 0;
        for (const w of this.warnings) if (w.remaining && w.owner === e.ownerId && w.tellId === e.tellId) w.lit(t, e.a, e.b, (this.actor(e.ownerId)?.boss ?? (e.ownerId === this.bossActor ? this.boss : undefined)) === 'dragonEmpress'); // (a line's ends as it really lights; her ring alone asks for live cover)
        for (const m of this.meteors) if (m.active && m.owner === e.ownerId && m.tellId === e.tellId) m.lit(t);
        this.cutMarks.light(e.ownerId, e.tellId, t); this.wispTells.light(e.ownerId, e.tellId, t);
        const ring = this.landing(e.ownerId, e.tellId);
        if (ring && ring.litAt !== ring.litAt) {
          // His landing: his ink shock starts (harmless aftermath).
          ring.litAt = t;
          this.slamAt(ring.pos, ring.radius, e.ownerId);
        }
      }),
      bus.on('fireZone', e => {
        const his = isSorcerer(this.actor(e.ownerId)); // (ids are not reused within a run)
        if (his) this.sorcererZones.add(e.id);
        this.encounters?.ignite(e.id, e.pos, e.radius, e.duration, e.faction === 'player', this.sample, e.dangerStart, e.hurtHeight, e.ownerId, this.tintOf(e.id), e.deckY);
        // Its burst of embers only when it burns at once (a patch with a grace is drawn catching, not yet burning).
        if (!his && !(e.dangerStart! > 0)) this.scatter(e.pos, up, 18, 3.5, 0.15, ember, Stamp.Brush, true);
      }),
      bus.on('fireZoneEnd', e => { this.encounters?.extinguish(e.id); this.sorcererZones.delete(e.id); }),
      bus.on('hidingSign', e => this.hiding.push(e, this.eventTime?.() ?? this.previousTime ?? 0)),
      bus.on('gateNudge', e => this.gateNudge.push(e, this.eventTime?.() ?? this.previousTime ?? 0)),
      // A barred gate lifting (live only): the ink dust it shakes loose along its bar, over its liftIn. A restored one: none.
      bus.on('barredGate', e => this.gateDust.begin(e, this.eventTime?.() ?? this.previousTime ?? 0)),
      bus.on('gateHeal', e => this.gateHeal.begin(e, this.eventTime?.() ?? this.previousTime ?? 0)),
      bus.on('abilityUnlocked', e => {
        const dye = e.id === 'phase' ? spectral : e.id === 'berserk' ? gold : ember;
        // (at the boss as he falls: the player has his power from this step on)
        const bloom = this.stroke('unlock', e.pos, 1.2), floor = this.sample?.(e.pos.x, e.pos.z, e.pos.y);
        if (floor) bloom.pos.y = floor.y; // (a boss may fall in the air)
        this.ground(bloom, 0.07); bloom.color = dye;
        this.scatter(e.pos, up, 54, 3.4, 0.14, dye, Stamp.Brush, true);
        this.scatter(e.pos, up, 34, 2.7, 0.057, ink, Stamp.Bead, true);
      }),
      bus.on('abilityUsed', e => {
        if (e.ownerId === this.bossActor || this.actor(e.ownerId)?.kind === 'shogun') return;
        if (e.id === 'berserk') {
          // The activation: ink gathers in, then erupts at +0.15 s (the Characters' brace / chest-flare frame).
          this.cancel('rageStart', e.ownerId);
          const s = this.stroke('rageStart', e.pos, rageStartLife, e.ownerId);
          const stamp = this.eventTime?.();
          if (stamp !== undefined && Number.isFinite(stamp)) s.born = stamp;
          this.ground(s, 0.05); s.arc = this.rand.next() * tau;
        } else if (e.id === 'phase') this.stepper = e.ownerId;
      }),
      // A wisp's charge called off before its cut can hurt (a shuriken or a kill in its windup or dash): its warning fades.
      bus.on('playerSpawn', e => {
        this.cancel('spawn', -1);
        const s = this.stroke('spawn', e.pos, e.duration);
        this.ground(s, 0.035);
        s.dir.copy(forwardFromYaw(e.yaw));
      }),
      // A safety return (deep water, a hazard, wedged in geometry): the spawn's ink swipe at the safe spot, shorter, so he sees
      // why he moved — and a small splash of ink where he stood (his last view), when that is somewhere else.
      bus.on('playerReturned', e => {
        for (const v of this.views) {
          if (v.kind !== 'player') continue;
          const dx = v.pos.x - e.pos.x, dz = v.pos.z - e.pos.z;
          if (dx * dx + dz * dz > 1) {
            this.p.set(v.pos.x, v.pos.y + 0.9, v.pos.z);
            this.tagOwner = RETURN_OWNER; this.scatter(this.p, up, 14, 2.2, 0.09, ink, Stamp.Brush, true); this.tagOwner = -1;
          }
          break;
        }
        this.cancel('spawn', -1); this.cancel('spawn', RETURN_OWNER);
        const s = this.stroke('spawn', e.pos, RETURN_SWIPE, RETURN_OWNER);
        this.ground(s, 0.035);
      }),
      bus.on('teleport', e => {
        if (e.entrance === 'seatedShogun') {
          this.cancel('sealOut', e.actorId); this.cancel('gateIn', e.actorId);
          // Scene strokes use render dt, not the frozen battle clock. Never open a
          // combat portal (arrival eye, warning paint and impact burst).
          const arrive = e.phase === 'appear';
          if (e.duration > 0) this.stroke(arrive ? 'gateIn' : 'sealOut', arrive ? e.to : e.from, e.duration, e.actorId);
          return;
        }
        if (this.actor(e.actorId)?.ninjaClass === 'sorceress') {
          if (e.phase === 'vanish') {
            this.cancel('tell', e.actorId); this.cancel('mark', e.actorId);
            this.peonySpells.slip(e, this.eventTime?.() ?? this.previousTime ?? 0, this.actor(e.actorId)?.sorceressSeason === 'autumn');
          }
          return;
        }
        // A hunter's marked arrival during a hunt: its spot drawn over the canes; its vanish withdraws it.
        if (e.phase === 'appear') this.huntMarks.appear(e, (this.actor(e.actorId)?.ninjaClass ?? 'phantom') === 'phantom');
        else this.huntMarks.withdraw(e.actorId);
        // An echo he summoned (`summonedBy`) that is struck and vanishes in the same tick dissolves in a burst of ink.
        if (e.phase === 'vanish') {
          const echo = this.actor(e.actorId), struck = this.struckAt.get(e.actorId);
          const at = this.eventTime?.() ?? this.previousTime ?? 0;
          if (echo?.summonedBy !== undefined && struck !== undefined && Math.abs(at - struck) < 0.04) this.dissolve(e.from, echo.height);
        }
        if (isSorcerer(this.actor(e.actorId))) {
          // Both ends start on the hit. 'appear' is the midpoint, not a second portal.
          if (e.phase === 'vanish') {
            this.cancel('tell', e.actorId); this.cancel('mark', e.actorId); this.cancel('violetWarp', e.actorId);
            if (e.duration > 0) {
              const warp = this.stroke('violetWarp', e.from, Math.min(.44, 2 * e.duration), e.actorId);
              warp.dir.copy(e.to); warp.born = this.eventTime?.() ?? this.previousTime ?? 0;
            }
          }
          return;
        }
        if (!this.portals.teleport(e)) return;
        if (e.phase === 'vanish') this.cancel('appear', e.actorId);
        this.cancel('mark', e.actorId);
        if (e.phase === 'vanish' || e.portalId !== undefined) this.cancel('tell', e.actorId);
        this.closePortal(e.actorId, e.portalId);
        const pos = e.phase === 'appear' ? e.to : e.from;
        const actor = this.actor(e.actorId);
        if (actor?.kind === 'player' || e.actorId === this.stepper) {
          const s = this.stroke(e.phase === 'appear' ? 'stepIn' : 'stepOut', pos, Math.max(0.37, e.duration), e.actorId);
          s.dir.subVectors(e.to, e.from);
          this.v.copy(s.dir).normalize().multiplyScalar(e.phase === 'appear' ? -0.5 : 0.5); this.v.y += 0.85;
          this.scatter(pos, this.v, 35, 2.8, 0.09, ink, Stamp.Brush, true); return;
        }
        const s = this.stroke(e.phase, pos, Math.max(0.01, e.duration), e.actorId);
        s.portalId = e.portalId ?? 0;
        if (this.master(e.actorId)) s.color = masterGold;
        else if ((actor?.boss ?? (e.actorId === this.bossActor ? this.boss : undefined)) === 'hollowRonin') s.color = roninInk;
        else if (actor?.kind === 'shogun' || e.actorId === this.bossActor) s.color = spectral;
        else if (this.spirit(e.actorId)) s.color = frost; // the Ronin's phantoms blink in his cold ink
        s.pos.y += 1.05;
      }),
      bus.on('teleportCancelled', e => {
        this.cancel('sealOut', e.actorId); this.cancel('gateIn', e.actorId);
        this.huntMarks.withdraw(e.actorId); // (withdrawn on the step the hunt withdraws it)
        this.cancel('violetWarp', e.actorId);
        this.portals.cancel(e);
        this.closePortal(e.actorId, e.portalId);
        this.peonySpells.cancelSlip(e.actorId);
        // A cancelled portal takes its own mark with it, whatever the reason (a feint's fake, or 'blocked' / 'moved' /
        // 'phase' / 'hit'): never another portal's (absent portalId = the actor's single portal, 0).
        this.cutMarks.clear(e.actorId, e.portalId ?? 0, true); // (a lit mark ends on its own groundTellEnd)
        if (e.reason === 'feint') return;
        this.cancel('tell', e.actorId);
        this.cancel('stepIn', e.actorId); this.cancel('stepOut', e.actorId);
      }),
      bus.on('dropStart', e => {
        // An announced landing already holds his streak (the tell came first on this tick): it is not drawn twice.
        const held = this.landing(e.ownerId);
        if (held) { held.from.copy(e.from); this.leaps.set(e.ownerId, held.radius); return; }
        this.cancel('window', e.ownerId); this.cancel('dive', e.ownerId);
        const s = this.stroke('dive', e.to, e.duration, e.ownerId);
        this.ground(s, 0.057); s.from.copy(e.from); s.radius = e.radius;
        if ((this.actor(e.ownerId)?.boss ?? (e.ownerId === this.bossActor ? this.boss : undefined)) === 'banditKing') this.leaps.set(e.ownerId, e.radius);
      }),
      bus.on('dropImpact', e => this.dropImpact(e)),
      bus.on('swipeWindow', e => {
        this.cancel('window', e.ownerId); this.stroke('window', up, e.duration, e.ownerId);
      }),
      bus.on('swipe', e => {
        // An enemy's swipe is published on its hurting tick: its telegraph's cue is drawn through this frame, then gone.
        this.resolveTells(e.ownerId); this.huntMarks.struck(e.ownerId);
        this.swipe(e);
      }),
      bus.on('chargeStart', e => {
        this.cancel('window', e.ownerId);
        this.cancel('charge', e.ownerId); this.stroke('charge', e.pos, Infinity, e.ownerId);
      }),
      bus.on('chargeRelease', e => {
        this.cancel('charge', e.ownerId);
        this.breath?.releaseWave(e);
        const s = this.stroke('spin', e.pos, 0.41 + 0.11 * e.charge, e.ownerId);
        this.ground(s, 0.09); s.radius = e.radius; s.power = unit(e.charge);
        this.dust(s.pos, 1.52, false, false); this.shake(0.39 + s.power * 0.27);
      }),
      bus.on('hit', e => {
        this.resolveTells(e.attackerId); this.huntMarks.struck(e.attackerId);
        const at = this.eventTime?.() ?? this.previousTime ?? 0;
        remember(this.struckAt, e.targetId, at, at, 1); // (read within 0.04 s of the hit)
        this.hit(e);
      }),
      bus.on('deflect', e => {
        this.resolveTells(e.attackerId); // (its contact: a guarded or dodged strike has resolved too)
        this.huntMarks.struck(e.attackerId);
        if (e.guard) {
          // What met the guard is `kind` alone (#246; read optionally until the contract has it): a thrown shuriken or
          // Fire ricochets, anything else (a sword, or no kind) only clangs. No trail is touched here: the projectile's
          // own projectileImpact retires its trail.
          const kind = (e as { kind?: HitKind }).kind;
          const thrown = kind === 'shuriken' || kind === 'fire' ? kind : undefined;
          // The straw-hat ronin turns blows aside with his blade: whether this was a parry stands in this frame's view (`parries`).
          // A star struck off a red one's blade (`by`, star-guard.md) sparks where this frame's blade is, so it waits for the frame as well.
          if (kind === 'shuriken' || this.actor(e.targetId)?.ninjaClass === 'wanderer') this.held.push({ e: { ...e, pos: { ...e.pos }, ...(e.dir ? { dir: { ...e.dir } } : {}) }, thrown });
          else this.guard(e, thrown);
          return;
        }
        const arrow = this.endTrail(e.targetId);
        const flash = this.sparks(e.pos, up);
        if (arrow) flash.power = 1;
      }),
      bus.on('jump', e => {
        this.dust(e.pos, e.kind === 'double' ? 1.13 : 0.71);
        if (e.kind === 'ground' && this.player?.id === e.id) this.stir(e.pos, 3);
      }),
      bus.on('land', e => this.land(e)),
      bus.on('splash', e => {
        if (this.stepActor !== -1 && this.skimStep.x === e.pos.x && this.skimStep.z === e.pos.z
            && this.pairCount < this.waterPairs.length) {
          const pair = this.waterPairs[this.pairCount++];
          pair.pos.copy(e.pos); pair.size = e.size; pair.id = this.stepActor;
        } else this.dust(e.pos, e.size, true); // unpaired entry splash
        this.stepActor = -1;
      }),
      bus.on('footstep', e => {
        if (e.surface === 'water' && (!this.player || this.player.id === e.id)) {
          this.stepActor = e.id; this.skimStep.copy(e.pos); return;
        }
        if (this.player?.id === e.id) {
          if (e.run) this.stir(e.pos, 2);
          if (this.wasRunning && this.lastSpeed > 8.5) {
            this.kick(e.pos, this.travel, 0.52 + 0.22 * rush(this.lastSpeed)); return;
          }
        }
        this.dust(e.pos, e.run ? 0.46 : 0.31, e.surface === 'water', false);
      }),
      bus.on('wallContact', e => {
        if (e.id === this.bossActor && (this.rushing || this.actor(e.id)?.anim === 'rush')) {
          // A charging boss into a wall: a burst of splinters and plaster dust off the face he hit.
          this.tagOwner = e.id;
          this.scatter(e.pos, e.normal, 44, 5.6, 0.12, ink, Stamp.Shard);
          this.scatter(e.pos, e.normal, 16, 3.2, 0.06, paper, Stamp.Shard);
          this.scatter(e.pos, e.normal, 7, 1.6, 0.95, ink, Stamp.Mist);
          this.tagOwner = -1;
          const s = this.stroke('flash', e.pos, 0.3, e.id); s.color = ink; s.radius = 1.7;
          return;
        }
        this.scatter(e.pos, e.normal, 14, 2.2, 0.075, ink, Stamp.Shard);
      }),
      bus.on('dodge', e => {
        this.cancel('window', e.id);
        const dust = !e.air && this.snowOnSurface?.(e.pos.x, e.pos.y, e.pos.z) ? snowShade : ink;
        this.kick(e.pos, e.dir, 1.32, e.air, dust);
        if (!e.air && this.player?.id === e.id) this.stir(e.pos, 4);
        const s = this.stroke('dodge', e.pos, 0.22, e.id); s.dir.copy(e.dir); s.power = e.air ? 1 : 0; s.color = dust;
      }),
      bus.on('perfectDodge', e => {
        this.perfect = 1; const s = this.stroke('flash', e.pos, 0.28); s.pos.y += 0.85; s.color = pink;
      }),
      bus.on('throw', e => {
        this.resolveTells(e.ownerId); // (a throw, a shot, a cast released: the projectile carries the danger from here)
        if (e.kind === 'fireBolt') {
          const player = this.player ? this.player.id === e.ownerId : e.ownerId !== this.bossActor && this.actor(e.ownerId)?.kind !== 'shogun';
          // Classify by the actual thrower: the Shogun throws enemy fire bolts too.
          const thrower = this.actor(e.ownerId), empress = !player && thrower?.boss === 'dragonEmpress';
          this.rememberFire(e.projectileId, player ? 'player' : empress ? 'empress' : isSorcerer(thrower) ? 'sorcerer' : !player && this.master(e.ownerId) ? 'master' : 'enemy');
          // Only the storm leaves his staff upward. Remember the id through hang and fall.
          if (thrower && isSorcerer(thrower) && e.vel.y > .5) {
            this.rain?.launch(e.projectileId, crookOf(this.scene, thrower) ?? e.pos, this.eventTime?.() ?? this.previousTime ?? 0);
          }
          if (empress) {
            // Her fan bolts start ~60 cm off her offering palm: tie the release to the hand with one flick
            // (a fan's bolts share one origin and one flick).
            this.cancel('handoff', e.ownerId);
            // (her volley this tick: a fan's release cue follows it on the same tick)
            const now = this.eventTime?.() ?? this.previousTime ?? 0, v = this.fanVolley;
            if (v.owner !== e.ownerId || Math.abs(v.at - now) > 1e-6) { v.ids.length = 0; v.at = now; v.owner = e.ownerId; }
            if (v.ids.length < 16) v.ids.push(e.projectileId);
            const s = this.stroke('handoff', e.pos, 0.22, e.ownerId);
            empressPalm(thrower.pos, thrower.yaw ?? 0, s.from);
          }
          if (player && this.breath?.launch(e.projectileId, e.pos, e.vel) === 3) this.shake(.29);
          return;
        }
        this.fireBolts.delete(e.projectileId);
        if (e.kind === 'cleaver' || e.kind === 'light') return;
        const arrow = e.kind === 'arrow' || (!e.kind && this.actor(e.ownerId)?.ninjaClass === 'archer');
        const s = this.stroke('trail', e.pos, arrow ? 1.6 : 0.84, e.projectileId);
        s.dir.copy(e.vel); s.power = Number(arrow);
      }),
      bus.on('projectileImpact', e => {
        // Only a rain bolt splashes; ordinary sinking bolts become the patch without a fizz.
        this.rain?.hit(e.projectileId, e.pos, !e.onEntity && !e.harmless && e.normal.y > .25);
        if (!e.onEntity && this.fireBolts.get(e.projectileId) === 'sorcerer') {
          this.fireBolts.delete(e.projectileId); this.endTrail(e.projectileId); return;
        }
        if (e.harmless) { this.fireBolts.delete(e.projectileId); this.endTrail(e.projectileId); this.boltOut(e.pos); return; }
        const fire = this.fireBolts.get(e.projectileId);
        if (fire !== undefined) {
          this.fireBolts.delete(e.projectileId);
          // Player Fire has a 3.5 m push radius, never a persistent floor hazard.
          if (fire === 'player') {
            // A charged bolt (level 2, 3) bursts wider and heavier; combat publishes its radius and its cover-clipped
            // reach per sector, and the flame is drawn only to it. Without them: the 3.5 m burst, judged here.
            const level = e.level ?? 1, radius = e.radius ?? 3.5;
            const burst = this.stroke('burst', e.pos, 0.42 + 0.08 * (level - 1)); burst.radius = radius; burst.power = level;
            burst.slot = this.burstSlot; this.burstSlot = (this.burstSlot + 1) % this.burstCovers.length;
            const mask = this.burstCovers[burst.slot];
            const charged = e.level !== undefined || e.radius !== undefined || e.reach !== undefined;
            if (e.reach && e.reach.length >= 4) mask.fromReach(e.pos, radius, e.reach);
            else this.burstReach(mask, e.pos, radius);
            if (level >= 3) this.shake(0.5);
            // A published burst draws nothing outside its footprint: no free spray (its ink is the masked flame).
            if (charged) return;
          }
          this.scatter(e.pos, e.normal, 23, 3.7, 0.12, fire === 'player' ? red : fire === 'sorcerer' ? flameOf(this.scene).spark : ember, Stamp.Brush, true, true);
          this.scatter(e.pos, e.normal, 6, 1.1, 0.8, ink, Stamp.Mist, true, true);
          return;
        }
        if (this.endTrail(e.projectileId)) {
          if (!e.onEntity) {
            this.scatter(e.pos, e.normal, 6, 0.82, 0.59, ink, Stamp.Mist);
            this.scatter(e.pos, e.normal, 12, 2.2, 0.061, ink);
          }
          return;
        }
        this.scatter(e.pos, e.normal, 13, 2.9, 0.087, ink, Stamp.Shard);
        if (!e.onEntity) this.sparks(e.pos, e.normal);
      }),
      // A kill's ink spill: ink drawn up out of the body and into the player (the HUD ticks the charges it gave).
      bus.on('inkSpill', e => {
        if (e.fire + e.phase + e.berserk <= 0) return;
        const s = this.stroke('siphon', e.pos, 0.62); s.power = e.tier; s.arc = this.rand.next() * tau;
        this.scatter(e.pos, up, 10, 1.6, 0.09, ink, Stamp.Bead, true);
      }),
      // A finisher (combat accepted the execution): the screen's finish accent and a red-ink spray.
      bus.on('finisher', e => {
        this.finish = 1; this.shake(0.55);
        this.scatter(e.pos, up, 30, 4.6, 0.15, red, Stamp.Brush, true); this.scatter(e.pos, up, 18, 3.4, 0.1, ink);
      }),
      bus.on('assassinate', e => {
        this.finish = 1; this.shake(0.68);
        this.scatter(e.pos, up, 36, 5, 0.17, red); this.scatter(e.pos, up, 22, 3.6, 0.11, ink);
      }),
      bus.on('awareness', e => {
        this.cancel('mark', e.enemyId);
        if (e.level !== 'unaware') {
          const s = this.stroke('mark', e.pos, 1.32, e.enemyId);
          s.pos.y += 1.96; s.power = e.level === 'alert' ? 1 : 0;
        }
      }),
      bus.on('enemyTelegraph', e => {
        this.huntMarks.telegraph(e, this.eventTime?.() ?? this.previousTime ?? 0); // (when a hunter's strike cuts)
        // Her fan's release cue (at his spot; its duration is the flight to a body standing still there, NOT the impact:
        // running at the bolts meets them sooner — the Lead's ruling: the warning is the wind-up + the bolts' visible
        // flight). Not a tell on her body: a steady target marker there, BOUND TO ITS VOLLEY — pinned until that volley's
        // own bolts land or are gone, never growing toward that time; a later cue never moves or clears it. Known by the
        // volley alone: the cue on the tick she threw her fire bolts (her charge cues — castPattern 'fan' through her
        // whole wind-up — and her line and ring cues throw none).
        if (e.kind === 'fire') {
          const caster = this.actor(e.enemyId), now = this.eventTime?.() ?? this.previousTime ?? 0, v = this.fanVolley;
          if (caster?.boss === 'dragonEmpress' && v.owner === e.enemyId && Math.abs(v.at - now) <= 1e-6 && v.ids.length > 0) {
            let m = this.fanMarkers[0];
            for (const k of this.fanMarkers) if (!k.active) { m = k; break; } else if (k.born < m.born) m = k;
            m.active = true; m.owner = e.enemyId; m.born = now; m.pos.set(e.pos.x, e.pos.y, e.pos.z);
            m.ids.length = 0; for (const id of v.ids) m.ids.push(id);
            v.ids.length = 0; // (this volley is now its marker's)
            return;
          }
        }
        this.cancel('tell', e.enemyId);
        if (!(e.duration > 0)) return; // (a broken cast says so with a tell of no length: nothing to show)
        const s = this.stroke('tell', e.pos, e.duration, e.enemyId);
        s.tellKind = e.kind;
        if (e.kind === 'slash') s.slash = 'pending';
        s.color = e.kind === 'sweep' || e.kind === 'slam' || e.kind === 'thrust' ? gold : pink;
        s.power = Number(e.kind !== 'slash' && s.color === pink);
      }),
      bus.on('playerDamaged', () => { this.damage = 1; }),
      bus.on('shake', e => this.shake(e.trauma)),
      bus.on('playerRespawn', () => { this.rakeGravel(); this.clear(); }),
    ];
  }

  private billboard(p: T.Vector3, tile: Stamp, w: number, h: number, angle: number, color: T.Color, alpha: number, heel = 0) {
    this.q.copy(this.camera!.quaternion).multiply(this.roll.setFromAxisAngle(front, angle));
    this.m.compose(p, this.q, this.scale.set(w, h, 1));
    this.stamps!.add(this.m, color, alpha, tile, heel);
  }
  private glint(p: T.Vector3, size: number, color: T.Color) {
    this.billboard(p, Stamp.Star, size, size, 0, color, 1);
    this.billboard(p, Stamp.Star, size * 0.63, size * 0.61, 0, paper, 1);
  }
  /** Bows and spells with no visible warning this frame get the same mark as at the picture's edge. */
  private readonly noSign = new Set<number>();
  /** Whether the player could be hit from there: he, or the camera, sees `at` or the attacker himself past everything solid. (Plants stop no arrow and
   *  no spell; and a staff that reaches into a wall beside him hides nothing.)
   *  EITHER of the two is enough, and that is meant (the captain, on Sol's note): where a beam or a corner stands before the camera alone, he himself is
   *  still in her line, and whoever can be hit is warned. So the sign may lie over that beam. Only where both views are blocked is there none: then the mark stands in for it (`noSign`). */
  private inSight(at: T.Vector3, v: CharacterView) {
    const physics = this.physics ?? this.levelPhysics(), who = this.player; if (!physics || !who) return true;
    const from = this.losFrom, to = this.losTo; from.x = who.pos.x; from.y = who.pos.y + who.height * 0.7; from.z = who.pos.z; to.x = at.x; to.y = at.y; to.z = at.z; if (physics.lineOfSight(from, to)) return true;
    to.x = v.pos.x; to.y = v.pos.y + v.height * 0.6; to.z = v.pos.z; if (physics.lineOfSight(from, to)) return true;
    return this.cameraSees(at, v);
  }
  /** Whether the camera sees a point past everything solid. No physics: always. */
  private readonly cameraClear = (at: Vec3) => { const physics = this.physics ?? this.levelPhysics(), cam = this.camera; if (!physics || !cam) return true; const from = this.losFrom; from.x = cam.position.x; from.y = cam.position.y; from.z = cam.position.z; return physics.lineOfSight(from, at); };
  /** Whether the camera sees the attacker or the weapon past everything solid; `framed`: and that part of him is in the picture. */
  private cameraSees(at: T.Vector3, v: CharacterView, framed = false) {
    const physics = this.physics ?? this.levelPhysics(); if (!physics) return true;
    const from = this.losFrom, to = this.losTo, cam = this.camera!.position; from.x = cam.x; from.y = cam.y; from.z = cam.z;
    to.x = v.pos.x; to.y = v.pos.y + v.height * 0.6; to.z = v.pos.z; if ((!framed || this.framed(to)) && physics.lineOfSight(from, to)) return true;
    to.x = at.x; to.y = at.y; to.z = at.z; return (!framed || this.framed(to)) && physics.lineOfSight(from, to); // (over a low wall the camera may see the weapon alone)
  }
  private framed(p: Vec3) { const e = this.seen.set(p.x, p.y, p.z).project(this.camera!); return e.z < 1 && Math.abs(e.x) < 0.98 && Math.abs(e.y) < 0.98; }
  private readonly seen = new T.Vector3();
  /** A readable overlay warns by itself. Otherwise the camera must see the weapon or the attacker. */
  private checkSign(v: CharacterView, at: T.Vector3, overlay = 0, seen = false) {
    if (!(overlay > 0.5 ? seen && this.framed(at) : this.cameraSees(at, v, true))) this.noSign.add(v.id);
  }
  /** A drawn bow at a distance (see farSign.ts). */
  private bowSigns(views: readonly CharacterView[], time: number) {
    for (const v of views) {
      if (!drawsBow(v) || elsewhere(v, this.player?.id)) continue;
      // For every shot drawn at him there is a warning he can see (the captain, on Sol's beam): out here the glint; near by, where that is not
      // there yet, she herself, if the camera sees her; and where neither can be seen, the mark.
      const at = bowOf(v, this.p), k = farness(this.depth(at)), glint = k > 0 && this.inSight(at, v);
      this.checkSign(v, at, k, glint);
      if (!glint) continue;
      const q = this.bowPool[this.bows++] ??= { x: 0, y: 0, z: 0, bow: true, share: 0, color: P.enemyRed, heart: P.eyeWhite, flash: 0 };
      q.x = at.x; q.y = at.y; q.z = at.z; q.share = Math.min(1, 2 * k) * 1.4 * swell(v.animProgress) * (1 + 0.06 * Math.sin(time * 19 + v.id)); q.flash = k * flashes(v.animProgress);
      this.farSigns.push(q);
    }
  }
  private arc(s: Stroke, radius: number, start: number, sweep: number, width: number,
              lift: number, alpha: number, color: T.Color, y = 0, normal = s.normal, dir = s.dir, wet = false) {
    this.tangent.crossVectors(normal, dir);
    this.m.makeBasis(dir, this.tangent, normal).scale(this.scale.set(radius, radius, lift));
    this.m.setPosition(s.pos.x + s.normal.x * y, s.pos.y + s.normal.y * y, s.pos.z + s.normal.z * y);
    this.ribbons!.add(this.m, color, alpha, start, sweep, wet ? -width : width);
  }
  // The chase camera may be inside a portal. Use eye depth, not radial distance:
  // a particle at the near plane can cover the frame even far off-axis.
  private depth(pos: T.Vector3) {
    return this.towardEye.dot(this.camera!.position) - this.towardEye.dot(pos);
  }
  /** A rising brush and vermilion seal. Split the loaded stroke behind the
   * emerging silhouette, then pinch shut just as the scarf unfurls. */
  private entrance(s: Stroke, t: number) {
    const reach = 1 - (1 - unit(t / 0.24)) ** 2;
    const snap = T.MathUtils.smoothstep(t, 0.78, 1);
    const split = T.MathUtils.smoothstep(t, 0.18, 0.68), part = split * (1 - snap);
    // Paint the heel across the actual slope so the cut meets the ground in a
    // spray of ink, not a hard horizontal line where the plane hits terrain.
    const p = this.p.copy(s.pos);
    this.v.copy(this.horizontal).projectOnPlane(s.normal).normalize();
    this.tangent.crossVectors(s.normal, this.v);
    const pool = reach * (1 - snap);
    p.addScaledVector(this.tangent, 0.43);
    this.m.makeBasis(this.v, this.tangent, s.normal).scale(this.scale.set(4.89 * pool, 3.3 * pool, 1)).setPosition(p);
    this.decals!.add(this.m, ink, pool, Stamp.Spill);
    this.m.makeBasis(this.v, this.tangent, s.normal).scale(this.scale.set(3.7 * pool, 1.45 * pool, 1)).setPosition(p);
    this.decals!.add(this.m, ink, pool, Stamp.Brush);
    // Keep the plane behind the body even when orbiting during the reveal.
    p.copy(s.pos).addScaledVector(this.towardEye, -0.47);
    p.y += 1.77;
    const scale = unit(0.46 * this.depth(p) / this.portalZoom);
    const seal = scale * (2.1 + 1.12 * reach + t * 0.34);
    const vermilion = unit(6 * t) * (1 - T.MathUtils.smoothstep(t, 0.5, 0.83));
    this.billboard(p, Stamp.Mist, seal, seal, 0, paper, 0.71 * vermilion);
    this.billboard(p, Stamp.Seal, seal, seal, 0.87 - 2.1 * t, red, vermilion);
    const length = scale * 3.46 * reach * (1 - snap * snap);
    const width = scale * (1.61 - 0.79 * part) * (1 - snap);
    const opacity = unit((1 - t) * 8) * reach;
    for (let side = -1; side <= 1; side += 2) {
      p.copy(s.pos).addScaledVector(this.towardEye, -0.47);
      p.addScaledVector(this.horizontal, scale * (side * 0.77 * part + 0.18 * (1 - reach)));
      p.y += length * 0.465;
      const angle = 0.12 - side * (0.04 + 0.18 * part);
      this.billboard(p, Stamp.Rise, width, length, angle, ink, opacity);
      p.addScaledVector(this.horizontal, -side * width * 0.15);
      this.billboard(p, Stamp.Rise, width * 0.27, length * 0.95, angle, red, vermilion);
    }
    // Throw ink from the advancing tip, then from the two edges as they close.
    const count = Math.floor(reach * 32 + split * 18 + snap * 42);
    while (s.count < count) {
      const i = s.count++, side = i % 2 ? 1 : -1;
      const f = this.particle(s.pos, i % 4 ? Stamp.Bead : Stamp.Brush, i % 5 ? ink : red,
        this.rand.range(0.032, 0.112), this.rand.range(0.38, 0.77));
      f.depthGuard = true;
      f.pos.y += (i < 32 ? i / 32 : this.rand.next()) * 2.64;
      f.pos.addScaledVector(this.horizontal, side * (0.15 + part * 0.67));
      f.vel.copy(this.horizontal).multiplyScalar(side * this.rand.range(0.54, 3.2));
      f.vel.addScaledVector(s.dir, this.rand.range(-0.7, 1.3));
      f.vel.y += this.rand.range(0.24, 2.57); f.stretch = this.rand.range(1.3, 3.8); f.gravity = 5;
    }
  }
  private portal(s: Stroke, t: number) {
    const opening = s.type === 'appear';
    if (opening && silent(s.id)) return; // (no rift: only its puff of ink as it arrives, portalBurst)
    if (s.color === spectral || s.color === roninInk || s.color === masterGold) {
      this.p.copy(s.pos); this.p.y -= 1.05;
      const strength = opening ? 0.45 + 0.55 * t : 1 - t * t;
      if (s.color === roninInk) this.encounters!.roninPortal(this.p, strength, opening);
      else if (s.color === masterGold) this.encounters!.masterPortal(this.p, strength, opening);
      else this.encounters!.spectral(this.p, strength, opening);
      return;
    }
    // The seam faces the camera, the whirl at its foot stays in the world. Even a steep
    // overhead view sees the full cut. Draw from the crown down, then snap the exit shut.
    const reach = 1 - (1 - unit(t * (opening ? 5 : 2.6))) ** 3;
    const pressure = opening ? 0.36 + 0.67 * t ** 2 : unit((1 - t) * 4) * (0.38 + 0.5 * reach);
    const p = this.p.copy(s.pos);
    p.y += (1 - reach) * 1.26;
    p.addScaledVector(this.horizontal, (1 - reach) * 0.43);
    const depth = this.depth(p), alpha = T.MathUtils.smoothstep(depth, 0.65, 4.2);
    const cold = s.color === frost, body = cold ? coldInk : ink;
    // Limit the cut to half the shorter viewport dimension. The 2D eye stays legible
    // independently of this fade; don't stack six layers of paint over the player.
    const scale = unit(depth / (2.93 * this.portalZoom));
    const len = 2.93 * reach * scale, width = 1.67 * pressure * scale;
    this.billboard(p, Stamp.Mist, width * 1.93, len * 1.23, -0.24, body, 0.61 * alpha);
    this.billboard(p, Stamp.Rift, width * 1.13, len * 1.025, -0.24, paper, 0.87 * alpha);
    this.billboard(p, Stamp.Rift, width, len, -0.24, body, alpha);
    this.billboard(p, Stamp.Brush, len * 0.91, width * 0.53, 1.29, body, alpha);
    if (opening) {
      this.billboard(p, Stamp.Rift, width * 0.31, len * 0.87, -0.25, cold ? spectral : pink, alpha);
      this.billboard(p, Stamp.Brush, len * 0.72, width * 0.07, 1.31, paper, alpha);
    }
    const ring = pressure * T.MathUtils.smoothstep(this.depth(s.pos), 1.45, 3.6);
    this.arc(s, 0.19 + pressure * 0.74, t * 5, tau * reach, 0.39, 0.16, ring, body, -1);
    this.arc(s, 0.22 + pressure * 0.84, t * 6 + 2, 4.5 * reach, 0.11, 0.14, ring, body, -0.95);
    // Pull in flecks on disappearance; spit them out of the growing tear on return.
    while (s.count < t * 63) {
      const i = s.count++, side = i % 2 ? -1 : 1;
      const f = this.particle(p, i % 4 ? Stamp.Bead : Stamp.Brush, opening && i % 5 === 0 ? (cold ? spectral : red) : body,
        this.rand.range(0.028, 0.085), this.rand.range(0.14, 0.32));
      f.depthGuard = true;
      f.pos.addScaledVector(this.horizontal, side * (opening ? 0.14 : this.rand.range(0.45, 0.95)));
      f.pos.y += this.rand.range(-0.95, 0.98) * reach;
      f.vel.copy(this.horizontal).multiplyScalar(side * (opening ? 1 : -1) * this.rand.range(1.35, 3.8));
      f.vel.y = this.rand.range(0.5, 3.6); f.gravity = 4; f.stretch = this.rand.range(1.6, 3.4);
    }
  }
  private portalBurst(s: Stroke) {
    if (s.color === masterGold) {
      this.scatter(s.pos, up, 22, 2.4, 0.09, ink, Stamp.Brush, true);
      this.scatter(s.pos, up, 8, 2.2, 0.05, masterGold, Stamp.Bead, true);
      this.scatter(s.pos, up, 6, 1.1, 0.8, ink, Stamp.Mist, true);
    } else if (s.color === roninInk) {
      this.scatter(s.pos, up, 24, 2.4, 0.095, coldInk, Stamp.Brush, true);
      this.scatter(s.pos, up, 6, 2.7, 0.07, spectral, Stamp.Brush, true);
      this.scatter(s.pos, up, 8, 1.1, 0.84, indigo, Stamp.Mist, true);
    } else if (s.color === spectral) {
      this.scatter(s.pos, up, 28, 2.7, 0.091, spectral, Stamp.Brush, true);
      this.scatter(s.pos, up, 8, 1.1, 0.84, indigo, Stamp.Mist, true);
    } else if (s.type === 'vanish') {
      this.scatter(s.pos, up, 26, 1.46, 0.082, s.color === frost ? coldInk : ink, Stamp.Bead, true);
    } else {
      const dir = this.v.copy(front);
      if (this.player) dir.subVectors(this.player.pos, s.pos).setY(0).normalize();
      const cold = s.color === frost;
      this.scatter(s.pos, dir, 39, 5.16, 0.19, cold ? coldInk : ink, Stamp.Brush, true);
      if (!silent(s.id)) this.scatter(s.pos, dir, 16, 4.8, 0.085, cold ? spectral : red, Stamp.Bead, true);
      this.scatter(s.pos, dir, 11, 1.45, 0.96, cold ? coldInk : ink, Stamp.Mist, true);
    }
  }
  private strikeLabel(c: CanvasRenderingContext2D, w: number, h: number, x: number, y: number) {
    // The shared projector accepts 20% overscan. Keep even the italic overhang
    // and dark outline inside the viewport, not just the text's centre.
    const size = clamp(h / 41, 14, 24), span = Math.min(size * 6, Math.max(1, w - 16));
    const margin = Math.min(w / 2, span / 2 + 8);
    x = clamp(x, margin, w - margin);
    const below = size * 0.4 + 5;
    y = clamp(warningY(w, h, x, y, margin, below), size + 6, h - below);
    c.save(); c.textAlign = 'center'; c.font = `italic bold ${size}px Georgia, serif`;
    c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = '#162446'; c.fillStyle = '#b6f4ff';
    c.strokeText('Strike now', x, y, span); c.fillText('Strike now', x, y, span); c.restore();
  }
  private portalCue(c: CanvasRenderingContext2D, w: number, h: number, pos: Vec3, t: number, mode: 'portal' | 'spectral' | 'master' | 'strike' | 'cut' | 'cutRed') {
    const camera = this.camera!;
    const p = this.p.copy(pos).applyMatrix4(camera.matrixWorldInverse);
    const scale = clamp(Math.min(w / 1120, h / 660), 0.59, 1.4);
    // Use signed camera coordinates, not a divided projection: points behind us would
    // otherwise point left when they are actually on the player's right, and vice versa.
    const x = p.x * camera.projectionMatrix.elements[0], y = -p.y * camera.projectionMatrix.elements[5];
    const cut = mode === 'cut' || mode === 'cutRed';
    if (mode !== 'strike' && !cut && p.z < -camera.near && Math.abs(x) < -p.z * 0.96 && Math.abs(y) < -p.z * 0.94) {
      // The small eye shines even through occluding foliage. The cut itself is depth-tested.
      const eye = scale * (11 + 11 * t * t + 9 * unit((3 + p.z) / 2));
      const px = w * (1 - x / p.z) * 0.5, py = h * (1 - y / p.z) * 0.5;
      const radius = eye * 1.12 + 4;
      glint(c, px, warningY(w, h, px, py, radius, radius), eye, mode === 'spectral' ? '#69dafa' : mode === 'master' ? '#e2b24c' : P.scarfRed);
      return;
    }
    // Preserve elevation across the camera plane. Only turn down once the
    // distance behind the eye dominates the target's vertical displacement.
    const dx = x * w, elevation = Math.max(0.001, Math.abs(p.y));
    const rear = T.MathUtils.smoothstep(p.z, elevation, 2 * elevation);
    let dy = (y * (1 - rear) + p.z * rear) * h;
    if (Math.abs(dx) + Math.abs(dy) < 1e-5) dy = 1; // at the eye: use rear, never the centre
    const inset = Math.min((cut ? 104 : 27) * scale, w / 4, h / 4); // (a cut's fan sits inside the hunter's arrow)
    const d = Math.max(Math.abs(dx) / (w / 2 - inset), Math.abs(dy) / (h / 2 - inset));
    const px = w / 2 + dx / d;
    let py = h / 2 + dy / d;
    if (px < 290 * scale) py = Math.max(111 * scale, py);
    py = warningY(w, h, px, py, 70 * scale, 12 * scale);
    if (mode === 'strike') {
      // Keep the arrow and its caption together below the ability dials / timer.
      if (px < 295 * scale) py = Math.max(py, Math.min(h * 0.48, 185 * scale + 26));
      else if (px > w - 263 * scale) py = Math.max(py, Math.min(h * 0.48, 80 * scale + 22));
    }
    if (cut) { cutFlick(c, px, py, Math.atan2(dy, dx), scale, mode === 'cutRed'); return; }
    portalFlick(c, px, py, Math.atan2(dy, dx), t, scale, mode !== 'portal' && mode !== 'master');
    if (mode === 'strike') {
      const side = Math.abs(dx) > Math.abs(dy);
      const inset = 68 * scale;
      this.strikeLabel(c, w, h, side ? px - Math.sign(dx) * (inset + clamp(h / 41, 14, 24) * 3) : px,
        py + (side ? 5 : -Math.sign(dy) * (inset + 12)));
    }
  }
  private dive(s: Stroke, t: number) {
    const actor = this.actor(s.id);
    if (s.held) {
      // An announced landing, ended only by its events. Once he is down his ink shock shows it (`slamAt`).
      if (s.litAt === s.litAt) return;
      t = Math.min(1, s.age / s.power);
    } else if (actor && (actor.hp <= 0 || actor.anim === 'hurt' || actor.anim === 'dropLand')) { s.life = 0; return; }
    // The player's own dive: two broken brush pulls mark its reach on the landing plane. No enemy marks the ground he comes down on
    // (the user: "remove this from all enemies"): his body in the air shows it, and the streak behind him.
    if (s.id === this.player?.id) {
      const r = s.radius, turn = t * 3.2;
      this.arc(s, r, turn, tau, 0.12, 0.04, 0.91, ink);
      this.arc(s, r, turn + 2.9, 5.7, 0.04, 0.04, 0.91, paper, 0.014);
      this.arc(s, r * (0.48 + t * 0.48), turn + 1.8, 5.8, 0.16, 0.06, 1, red, 0.022);
    }
    const head = this.p.copy(s.from).lerp(s.pos, t);
    if (actor) head.copy(actor.pos);
    head.y += 0.67;
    const depth = this.depth(head);
    if (depth < 0.65) return;
    // Pull a dry brush behind the actual feet; never draw a stripe through the
    // near plane on a steep camera. The ring remains readable straight down.
    const axis = this.v.subVectors(s.from, head); axis.y += 1.24;
    const length = Math.min(axis.length() * 1.37, 4.8, depth * 0.78);
    axis.normalize(); this.tangent.crossVectors(this.towardEye, axis).normalize();
    head.addScaledVector(axis, 0.46 * length).addScaledVector(this.towardEye, -0.35);
    // Split the pull into two dry ink hairs and a red core. Leave space for the scarf.
    for (let side = -1; side <= 1; side += 2) {
      head.addScaledVector(this.tangent, 0.34 * side);
      this.m.makeBasis(axis, this.tangent, this.towardEye).scale(this.scale.set(length * (1 + 0.12 * side), 0.18, 1)).setPosition(head);
      this.stamps!.add(this.m, ink, 0.95, Stamp.Brush);
      head.addScaledVector(this.tangent, -0.34 * side);
    }
    this.m.makeBasis(axis, this.tangent, this.towardEye).scale(this.scale.set(length, 0.81, 1)).setPosition(head);
    this.stamps!.add(this.m, ink, 0.92, Stamp.Brush);
    head.addScaledVector(this.tangent, 0.13);
    this.m.makeBasis(axis, this.tangent, this.towardEye).scale(this.scale.set(length * 0.95, 0.24, 1)).setPosition(head);
    this.stamps!.add(this.m, red, 1, Stamp.Brush);
    while (s.count < t * 34) {
      const f = this.particle(head, Stamp.Brush, s.count++ % 5 ? ink : red, this.rand.range(0.03, 0.085), 0.24);
      f.pos.addScaledVector(axis, this.rand.range(-0.43, 0.39) * length).addScaledVector(this.tangent, this.rand.range(-0.54, 0.54));
      f.vel.copy(axis).multiplyScalar(this.rand.range(1.2, 4.4)).addScaledVector(this.tangent, this.rand.range(-1.5, 1.5));
      f.depthGuard = true; f.stretch = 3.1;
    }
  }
  private rushTrail(s: Stroke, fade: number) {
    const actor = this.actor(s.id);
    if (!actor || actor.hp <= 0 || actor.anim !== 'rush') { s.life = 0; return; }
    const distance = s.from.distanceTo(actor.pos);
    // Pull ink back only over ground already crossed. Clipping or a cancelled
    // rush can never leave an attack stripe all the way to an unreachable goal.
    if (distance > 0.01 && distance < 5) {
      this.v.subVectors(actor.pos, s.from).normalize();
      const stride = 0.49;
      for (let i = stride - s.power; i <= distance; i += stride) {
        this.p.copy(s.from).addScaledVector(this.v, i);
        this.scatter(this.p, up, 4, 2.5, 0.05, ink, Stamp.Bead, true);
        // Two flanking plumes remain visible even charging straight into the camera.
        for (let flank = -1; flank <= 1; flank += 2) {
          this.tangent.crossVectors(up, this.v).normalize().multiplyScalar(flank);
          this.p.copy(s.from).addScaledVector(this.v, i).addScaledVector(this.tangent, 0.48);
          this.p.y += 0.13; this.tangent.y = 0.48;
          this.scatter(this.p, this.tangent, 5, 1.84, 1.21, ink, Stamp.Mist, true);
          this.scatter(this.p, this.tangent, 4, 2.1, 0.083, this.master(actor.id) ? masterGold : gold, Stamp.Brush, true);
        }
      }
      s.power = (distance + s.power) % stride;
      s.from.copy(actor.pos);
    }
    this.p.copy(s.pos).sub(actor.pos).clampLength(0, 4.8).add(actor.pos);
    this.encounters!.rush(this.p, actor.pos, unit(fade * 2), true, this.master(actor.id));
  }
  /** The spear and retreat smear have a physical axis, not a projected
   * heading. Turn only the flat of the brush toward the camera. */
  private straightCut(s: Stroke, t: number) {
    const back = s.cut === 'back';
    const reach = 1 - (1 - unit(t * (back ? 1.7 : 3.8))) ** 3;
    const end = back ? -1.85 * reach : s.radius * reach;
    const root = back ? -0.06 : s.radius * (0.08 + 0.69 * t * t);
    const span = Math.abs(end - root), fade = unit(2 - t * 2);
    const p = this.p.copy(s.pos).addScaledVector(s.dir, (root + end) * 0.5);
    this.tangent.crossVectors(this.towardEye, s.dir);
    if (this.tangent.lengthSq() < 0.001) this.tangent.copy(s.normal);
    this.tangent.normalize(); this.v.crossVectors(s.dir, this.tangent);
    this.m.makeBasis(s.dir, this.tangent, this.v).scale(this.scale.set(span * 1.09, back ? 0.71 : 0.36, 1)).setPosition(p);
    this.stamps!.add(this.m, ink, fade * (back ? 0.75 : 1), Stamp.Brush);
    this.m.scale(this.scale.set(1.01, 0.27, 1));
    this.stamps!.add(this.m, back ? red : paper, fade, Stamp.Brush);
    if (!back) {
      p.copy(s.pos).addScaledVector(s.dir, end);
      const flash = Math.min(0.47 * fade, Math.max(0, this.depth(p) * 0.4));
      this.billboard(p, Stamp.Star, flash, flash, t, gold, fade);
      while (s.count < reach * 16) {
        p.copy(s.pos).addScaledVector(s.dir, s.radius * ++s.count / 16);
        const f = this.particle(p, Stamp.Bead, ink, 0.046, 0.16);
        f.vel.copy(s.dir).multiplyScalar(0.74).addScaledVector(this.tangent, this.rand.range(-0.65, 0.65));
      }
    }
  }

  private inkMark(e: GameEvents['hit'], power: number, color: T.Color) {
    // Coalesce: a fresh mark replaces any recent one nearby, so a flurry stays one stroke
    // and foreground hits never mask the next attacker.
    for (const old of this.strokes) {
      if (old.life && old.type === 'inkHit' && (old.id === e.targetId || old.pos.distanceToSquared(e.pos) < 2.25)) old.life = 0;
    }
    const mark = this.stroke('inkHit', e.pos, e.killed ? 0.38 : 0.3, e.targetId);
    mark.dir.copy(e.dir).normalize(); mark.power = power; mark.color = color;
    mark.arc = (this.rand.next() - 0.5) * 0.7;
    mark.normal.x = Math.PI / 4 + mark.arc; // the last good screen angle of the blow
  }
  /** A calligraphic hit mark: the stroke lands in the first third of its life,
   * then dries out (narrows and fades) while the wet bloom spreads beneath it. */
  private inkHit(s: Stroke, t: number) {
    const fade = 1 - t;
    const p = s.from.copy(s.pos).addScaledVector(this.towardEye, Math.min(0.5, Math.max(0, this.depth(s.pos) * 0.12)));
    const depth = this.depth(p);
    if (depth < 0.6) return;
    // The largest quad (the full stroke, 3.3 r) spans at most a third of the shorter
    // screen side: its projected size is 3.3 r · zoom / (2 · depth) of that side.
    const r = Math.min(0.62 * s.power, depth * 2 / (3 * 3.3 * this.portalZoom));
    // Screen angle of the blow, projected at the impact: perspective matters for hits
    // aimed into the screen off-centre. Keep the last good angle when it points at the eye.
    const camera = this.camera!;
    const a = this.v.copy(s.pos).project(camera), b = this.tangent.copy(s.pos).addScaledVector(s.dir, 0.5).project(camera);
    const dx = (b.x - a.x) * camera.aspect, dy = b.y - a.y;
    if (dx * dx + dy * dy > 1e-6 && a.z < 1 && b.z < 1) s.normal.x = Math.atan2(dy, dx) + s.arc;
    // The brush (long axis local x) cuts across the blow.
    // Brush and Mist only: Rift and Spill stay reserved for armour seals and heavy splashes.
    const across = s.normal.x + Math.PI / 2;
    const sweep = 1 - (1 - Math.min(1, t * 3)) ** 3, dry = 0.55 + 0.45 * fade;
    this.billboard(p, Stamp.Mist, r * (1.7 + 1.3 * t), r * (1.4 + 1.1 * t), s.arc * 4, s.color, 0.5 * fade);
    this.billboard(p, Stamp.Brush, r * 3.3 * sweep, r * 0.72 * dry, across, ink, unit(fade * 1.7));
    if (s.color !== ink) this.billboard(p, Stamp.Brush, r * 2.7 * sweep, r * 0.34 * dry, across, s.color, unit(fade * 1.4));
  }
  private cutHit(s: Stroke, t: number) {
    const target = this.actor(s.id), fade = 1 - t;
    // Impact is at the chest centre; bring the short-lived seal out of the armour.
    const p = s.from.copy(s.pos).addScaledVector(this.towardEye, Math.min(0.64, Math.max(0, this.depth(s.pos) * 0.16)));
    const r = Math.min(0.56 * s.power * (1 - fade ** 5), Math.max(0, this.depth(p) * 0.32 / this.portalZoom));
    if (r <= 0) return;
    this.billboard(p, Stamp.Spill, r * 3.4, r * 2.82, 0.28, ink, fade);
    this.billboard(p, Stamp.Spill, r * 1.84, r * 1.53, -0.28, red, fade);
    if (s.cut !== 'heavy') return;
    if (!s.count) {
      s.count = 1;
      s.arc = Number(target?.ninjaClass === 'heavy' || target?.boss === 'banditKing' ||
        (s.id === this.bossActor && this.boss === 'banditKing'));
      if (s.arc) this.scatter(p, up, 15, 3.8, 0.141, gold, Stamp.Shard, true);
    }
    if (!s.arc) return;
    // The pierced seal flies apart at the diagonal fracture. Keep it facing
    // the viewer even if the armour itself has already turned away.
    const width = r * 0.84;
    this.v.copy(up).applyQuaternion(this.camera!.quaternion);
    for (let side = -1; side <= 1; side += 2) {
      this.p.copy(p).addScaledVector(this.horizontal, side * t * r).addScaledVector(this.v, -side * t * r * 0.35);
      const start = (side === 1 ? -1.0 : Math.PI - 1.0) + t * side * 0.36;
      this.m.makeBasis(this.horizontal, this.v, this.towardEye).scale(this.scale.set(width, width, 0.1)).setPosition(this.p);
      this.ribbons!.add(this.m, ink, unit(fade * 2), start, 2.85, -0.52);
      this.m.scale(this.scale.set(0.94, 0.94, 1));
      this.ribbons!.add(this.m, gold, unit(fade * 2), start, 2.85, -0.27);
    }
    this.billboard(p, Stamp.Rift, r * 0.61, r * 2.83, 0.48, paper, fade);
  }

  private drawStroke(s: Stroke, time: number, dt: number, tell?: CharacterView) {
    const t = s.age / s.life, fade = 1 - t, p = this.p;
    switch (s.type) {
      case 'violetWarp': {
        // Smoke blows out at his old position. At the new one the wisps corkscrew
        // inwards around an empty silhouette, never a burning line on the ground.
        for (let end = 0; end < 2; end++) {
          const arrival = end === 1;
          const u = arrival ? 1 - t : Math.min(1, t * 1.45);
          const alpha = arrival ? unit((t + .04) * 5) * unit(fade * 5) : 1 - u * u;
          if (!alpha) continue;
          for (let i = 0; i < 12; i++) {
            const a = i * 2.4 + t * 2.8;
            const r = .28 + (arrival ? 1.18 : 1.5 + .67 * Math.sin(i * 5)) * u;
            p.copy(arrival ? s.dir : s.pos).addScaledVector(this.horizontal, Math.cos(a) * r);
            p.y += .95 + Math.sin(a) * r * .78 + .35 * t;
            const size = .85 + .26 * Math.cos(i * 4);
            if (!arrival) this.billboard(p, Stamp.Mist, 2.2, 1.7, a, ink, alpha * .65);
            this.billboard(p, Stamp.Mist, size * 1.75, size * 1.55, a, violetSmoke, alpha);
            const tilt = .48 * Math.cos(a + t * 7);
            this.billboard(p, Stamp.Rise, size * .44, size * .74, tilt, lilac, alpha);
            this.billboard(p, Stamp.Rise, size * .34, size * .65, tilt, ink, alpha);
          }
        }
        break;
      }
      case 'rush': this.rushTrail(s, fade); break;
      case 'burst': this.encounters!.burst(s.pos, s.radius, t, this.burstCovers[s.slot], s.power || 1); break;
      case 'rageEnd': {
        const who = this.actor(s.id);
        if (who) this.encounters!.berserkEnd(who.pos, who.height, t);
        break;
      }
      case 'unlock': this.encounters!.unlock(s.pos, s.normal, s.dir, t, s.color); break;
      case 'rageStart': this.rageStart(s); break;
      case 'stepIn': case 'stepOut': this.encounters!.step(s.pos, s.dir, t, s.type === 'stepIn'); break;
      case 'anew': this.encounters!.anew(s.pos, t); break;
      case 'dive': this.dive(s, t); break;
      case 'impact': {
        const r = s.radius * (1 - 0.84 * fade ** 4), lift = s.power * fade;
        this.arc(s, r, s.arc, tau, 0.16 + 0.2 * s.power, lift * 0.55, fade, ink, 0, s.normal, s.dir, true);
        this.arc(s, r * 1.06, s.arc + 3, tau, 0.065, lift * 0.17, fade, ink);
        if (s.color === red) {
          this.arc(s, r * 0.94, s.arc + 2, 5.9, 0.17, lift, fade, red, 0.04);
          this.arc(s, r, s.arc + 1, 5.2, 0.068, lift * 1.2, fade, paper, 0.075);
        }
        break;
      }
      case 'window': {
        const a = this.actor(s.id);
        if (!a || a.hp <= 0 || a.anim === 'hurt' || a.anim === 'dodge' || a.anim === 'airDash') { s.life = 0; break; }
        // Always on the player's sword side in screen space, distinct from the crimson enemy tell.
        p.copy(a.pos).addScaledVector(this.horizontal, 0.54).addScaledVector(this.towardEye, 0.38);
        p.y += a.height * 0.6;
        const span = Math.min(0.97 + 0.65 * Math.sin(Math.PI * t), Math.max(0, this.depth(p) * 0.52 / this.portalZoom));
        this.billboard(p, Stamp.Star, span * 1.24, span, 0, ink, 1);
        this.glint(p, span, gold);
        this.billboard(p, Stamp.Brush, span * 1.5, span * 0.053, 0.13, paper, 1);
        break;
      }
      case 'spawn': if (s.id === RETURN_OWNER) this.tagOwner = RETURN_OWNER; this.entrance(s, t); this.tagOwner = -1; break;
      case 'sealOut': case 'gateIn': this.encounters!.gardenWarp(s.pos, t, s.type === 'gateIn'); break;
      case 'appear': case 'vanish': this.portal(s, t); break;
      case 'crush': {
        const size = Math.min(1.45 + 3.51 * (1 - fade ** 4), Math.max(0, 1.18 * this.depth(s.pos) / this.portalZoom));
        this.billboard(s.pos, Stamp.Spill, size, size * 0.81, s.arc, indigo, fade);
        this.billboard(s.pos, Stamp.Brush, size, 0.54 * fade, s.arc, cobalt, fade);
        this.billboard(s.pos, Stamp.Brush, size * 0.85, 0.19 * fade, s.arc, paper, fade);
        break;
      }
      case 'fallDust': {
        const victim = this.actor(s.id);
        if (victim?.anim === 'knockdown') {
          this.dust(victim.pos, 1.34);
          this.scatter(victim.pos, up, 14, 2.35, 0.16, ink, Stamp.Brush);
          s.life = 0;
        }
        break;
      }
      case 'cutHit': this.cutHit(s, t); break;
      case 'inkHit': this.inkHit(s, t); break;
      case 'handoff': this.encounters!.handoff(s.from, s.pos, t); break;
      case 'flourish': {
        // It belongs to him: it stays round him if he moves during the roar's last moments, on the floor it was
        // laid on (never lifted into the air with a levitation).
        const master = this.actor(s.id);
        if (master) { s.pos.x = master.pos.x; s.pos.z = master.pos.z; }
        this.encounters!.flourish(s.pos, s.normal, s.dir, s.radius, t);
        break;
      }
      case 'slam': this.encounters!.shock(s.pos, s.normal, s.dir, s.radius, t, s.arc, this.slamCover); break;
      case 'swipe': {
        if (s.color === masterGold) { this.drawMasterSwipe(s, t); break; }
        if (s.cut === 'thrust') { this.straightCut(s, t); break; }
        if (s.cut === 'back') this.straightCut(s, t);
        const owner = this.actor(s.id);
        // Resolve against the incoming animation, never the event-time cached pose.
        s.cut ??= owner?.anim === 'slideAttack' ? 'slide' : owner?.anim === 'sprintAttack' ? 'sprint' : 'ordinary';
        const low = s.cut === 'slide';
        if (owner && (low || s.cut === 'sprint')) {
          if (s.count === 0) {
            s.from.y = owner.pos.y;
            if (low) {
              const skid = this.stroke('skid', owner.pos, 0.49);
              this.ground(skid, 0.04); skid.radius = 2.3;
              skid.dir.copy(s.dir).projectOnPlane(skid.normal).normalize();
              // Both brushes start on the same slope. Only their origins diverge.
              s.normal.copy(skid.normal); s.dir.copy(skid.dir);
              this.kick(owner.pos, skid.dir, 1.03, false, skid.color);
            }
          }
          if (owner.anim === (low ? 'slideAttack' : 'sprintAttack')) {
            s.pos.copy(owner.pos);
            if (low) s.pos.addScaledVector(s.normal, 0.21);
            else s.pos.y += 0.85;
          }
          if (!low) {
            p.copy(s.pos); p.y -= 0.85;
            this.v.copy(s.from).addScaledVector(s.dir, -0.91);
            this.encounters!.rush(this.v, p, unit(1.8 * fade), false);
          }
        }
        const heavy = s.cut === 'heavy';
        const reach = 1 - 0.5 * (1 - unit(s.age / (heavy ? 0.145 : 0.087))) ** 3;
        const tail = unit((t - 0.4) / 0.62) ** 2;
        const start = s.arc * (tail - 0.5), span = s.arc * (reach - tail);
        const radius = s.radius * (0.9 + 0.13 * reach);
        const a = unit(2.12 * fade), lift = low ? 0.16 : 0.8 * s.power;
        // A spirit cut (the Hollow Ronin's) is cold blue-grey ink with a frost edge, not the player's black.
        const cold = s.color === frost, body = cold ? coldInk : ink;
        // One saturated crescent, a split dry tail, and a hair of paper against dark foliage.
        this.arc(s, radius, start, span, 0.4 * s.power, lift, a, body, 0, s.normal, s.dir, true);
        if (heavy) {
          this.arc(s, radius * 0.84, start, span, 0.59, 0.82, a, body, 0.024, s.normal, s.dir, true);
          this.arc(s, radius * 1.04, start + span * 0.06, span * 0.93, 0.095, 0.16, a, cold ? spectral : red, 0, s.normal, s.dir, true);
        }
        const timed = s.color === gold;
        this.arc(s, radius * (timed ? 1.09 : 1.02), start - span * 0.06, span * 0.97, timed ? 0.11 : 0.058, 0.11, a, low ? red : s.color, -0.08);
        if (timed) this.arc(s, radius * 1.045, start + span * 0.16, span * 0.95, 0.055, 0.1, a, gold, 0.18);
        this.arc(s, radius * 1.01, start + span * 0.07, span * 0.9, 0.058, 0.09, a, paper, -0.14);
        this.arc(s, radius * 0.86, start - span * 0.12, span, 0.34, lift * 1.29, fade * 0.57, body, 0.07);
        // Emit along the newly traversed portion, independent of frame rate.
        const beads = heavy ? 64 : 42;
        while (s.count < beads * reach) {
          const angle = s.arc * (s.count / beads - 0.5);
          p.copy(s.dir).applyAxisAngle(s.normal, angle);
          this.v.copy(s.pos).addScaledVector(p, s.radius * this.rand.range(0.72, 1.02));
          const fog = s.count++ % 4 === 0;
          const f = this.particle(this.v, fog ? Stamp.Mist : Stamp.Bead, cold ? coldInk : ink, fog ? 0.82 : this.rand.range(0.021, 0.091), this.rand.range(0.15, 0.39));
          f.vel.copy(p).multiplyScalar(this.rand.range(0.1, 1.91)).addScaledVector(s.normal, this.rand.range(-1.3, 1.45));
          f.stretch = fog ? 1 : 2.2;
        }
        break;
      }
      case 'spin': {
        const a = unit(fade * 1.78), r = s.radius * (1 - 0.5 * fade ** 7), phase = 9 * t;
        const crest = (0.49 + s.power * 0.82) * (1 - t * t);
        this.arc(s, r, phase, tau + 0.11, 0.26 + 0.15 * s.power, crest, a, ink, crest * 0.4);
        this.arc(s, r * 1.04, phase + 3.1, tau, 0.095, 0.24, a, ink, 0.08);
        for (let i = 0; i < 5; i++) {
          this.arc(s, r * (0.91 + 0.025 * Math.sin(i * 8)), phase + i * 1.29, 0.68 + 0.12 * i,
            0.025 + i * 0.007, 0.08, a, paper, crest * (0.46 + 0.033 * i));
        }
        // A second calligraphic pull runs vertically through the centre of the flat shock front.
        this.v.crossVectors(s.dir, s.normal).multiplyScalar(0.89)
          .addScaledVector(s.dir, 0.38).addScaledVector(s.normal, 0.26).normalize();
        p.crossVectors(s.normal, this.v).normalize();
        this.arc(s, r * 0.59, phase - 1.4, 5.42, 0.28, 0.14, a * 0.91, ink, 0.95, this.v, p);
        while (s.count < 86 * unit(t * 4)) {
          p.copy(s.dir).applyAxisAngle(s.normal, s.count++ * 2.4);
          this.v.copy(s.pos).addScaledVector(p, r * this.rand.range(0.84, 1.08));
          const f = this.particle(this.v, Stamp.Bead, ink, this.rand.range(0.04, 0.13), this.rand.range(0.28, 0.72));
          f.vel.copy(p).multiplyScalar(this.rand.range(1.3, 3.8)).addScaledVector(s.normal, this.rand.range(1.6, 6.8));
          f.gravity = 18; f.stretch = this.rand.range(1.3, 3.1);
          if (s.count % 3 === 0) {
            const dust = this.particle(this.v, Stamp.Mist, s.count % 2 ? paper : ink, this.rand.range(0.8, 1.64), 0.62);
            dust.vel.copy(p).multiplyScalar(1.9).addScaledVector(s.normal, this.rand.range(0.6, 2.6));
            dust.gravity = 3; dust.stretch = 1.45;
          }
        }
        break;
      }
      case 'charge': {
        const a = time * 4, r = 1.25 - s.power * 0.45;
        this.arc(s, r, a, 5.73, 0.29, 0.3, 0.87, ink, 0.12);
        this.arc(s, r * 1.08, -a, 5.5, 0.14, 0.32, 1, red, 0.16);
        p.copy(s.pos).addScaledVector(this.horizontal, 0.42); p.y += 1.06;
        this.glint(p, 0.58 + s.power * 0.75, pink);
        while (s.count < s.age * 34) {
          this.v.copy(right).applyAxisAngle(up, s.count++ * 2.4);
          p.copy(s.pos).addScaledVector(this.v, r * 1.33); p.y += this.rand.range(0.1, 1.18);
          const f = this.particle(p, Stamp.Brush, ink, 0.083, 0.41);
          f.vel.copy(this.v).multiplyScalar(-r * 3); f.stretch = 3;
        }
        break;
      }
      case 'trail': {
        // Follow the tip through ballistic drop. Standalone event-only studies extrapolate.
        let shot: ProjectileView | undefined;
        if (this.projectiles) {
          for (let i = 0; i < this.projectiles.length; i++) {
            const candidate = this.projectiles[i];
            if (candidate.id === s.id) { shot = candidate; break; }
          }
          if (!shot || shot.stuck) { s.life = 0; break; }
          s.power = Number(shot.kind === 'arrow');
          if (!s.power && s.age >= s.life) { s.life = 0; break; }
          s.dir.copy(shot.vel);
        }
        const tail = Math.min(s.power ? Math.min(0.085, 1.45 / Math.max(1, s.dir.length())) : 0.048, s.age * 0.5);
        if (shot) p.copy(shot.pos).addScaledVector(s.dir, -tail);
        else p.copy(s.pos).addScaledVector(s.dir, s.age - tail);
        this.tangent.subVectors(this.camera!.position, p).cross(s.dir).normalize();
        this.m.makeBasis(s.dir, this.tangent, front).scale(this.scale.set(tail * 2, s.power ? 0.071 : 0.115, 1)).setPosition(p);
        this.stamps!.add(this.m, ink, s.power ? 1 : unit(fade * 3), Stamp.Brush);
        break;
      }
      case 'tell': {
        // No actor-anchored telegraph can single out the real exit mid-feint.
        if (s.id === this.bossActor && this.feintOpen) break;
        const kind = tell?.ninjaClass;
        const tk = tell?.telegraph ?? s.tellKind; // (while it strikes, the view no longer telegraphs: its own kind)
        // The straw-hat ronin's slash: his blade alone tells, no glint and nothing on the ground (the user: "make his telegraph on
        // the sword unique"). His thrown shuriken is told as anyone's.
        if (tk === 'rush' && (kind as string | undefined) === 'wanderer') break;
        if (tell && (tk === 'rush' || tk === 'fire')) {
          const span = 0.9 + t * t * 1.2;
          // (The two with cleavers show it in their steel, see `cleavers`: a glint beside that would outshine it.)
          if (tk === 'fire' && tell.ninjaClass === 'sorceress') break;
          if (tk === 'fire' && isSorcerer(tell) && crookOf(this.scene, tell)) break; // (his staff's light says it)
          if (tk === 'fire' || !(tell.ninjaClass === 'berserker' || tell.boss === 'banditKing')) this.glint(p.copy(s.pos), span, tk === 'fire' ? (isSorcerer(tell) ? flameOf(this.scene).spark : ember) : pink);
          // (No mark in front of him: where he will run, his body shows. The user: "remove this from all enemies, I dont like it
          // aesthetically". `rushLane` and `rushAim` are read by the bots alone.)
          break;
        }
        // (and on through its strike, held by tellKeep: the snapped seal stays, it does not turn into a glint)
        if (tell && ((bladeWindup(tell) && committed(tell)) || (s.count && isBlade(tell) && !bladeWindup(tell)))) {
          // Snap a split sumi circle around the glint. One compact mark, no detached particles.
          if (!s.count) { s.count = 1; s.arc = t; }
          const snap = (1 - unit((t - s.arc) / 0.16)) ** 2;
          const diameter = Math.min(0.58 + snap * 0.27, Math.max(0, this.depth(s.pos) * 0.29 / this.portalZoom));
          this.billboard(s.pos, Stamp.Seal, diameter, diameter, 0.36 * snap, ink, 1);
          this.billboard(s.pos, Stamp.Seal, diameter * 0.81, diameter * 0.81, Math.PI, pink, 1);
          this.glint(s.pos, diameter * (1.08 + 0.68 * t * t), pink);
          break;
        }
        if (kind === 'heavy') {
          // Two cold edges, wide enough to read separately at the fort gate.
          const span = Math.min(1.67 + 2.35 * t * t, Math.max(0, 0.75 * this.depth(s.pos) / this.portalZoom));
          this.billboard(s.pos, Stamp.Star, span * 1.19, span * 0.83, 0.18, indigo, 1);
          this.billboard(s.pos, Stamp.Star, span, span * 0.67, 0.18, cobalt, 1);
          this.billboard(s.pos, Stamp.Star, span * 0.85, span * 0.54, 0.18, paper, 1);
          for (let side = -1; side <= 1; side += 2) {
            p.copy(s.pos); p.y += span * 0.022 * side;
            this.billboard(p, Stamp.Brush, span * 0.75, span * 0.06, 0.03, paper, 0.95);
          }
          break;
        }
        const draw = s.power && kind === 'archer';
        const size = draw ? 2.07 : s.color === gold ? 1.92 : 1.36;
        // Keep the same star, a little broader against the white maze now that it warns alone.
        const cap = kind === 'phantom' ? Math.max(0, (tk === 'leap' ? 0.43 : 0.37) * this.depth(s.pos) / this.portalZoom) : Infinity;
        const near = draw ? 1 - farness(this.depth(s.pos)) : 1; if (near <= 0) break; // (at a distance: `bowSigns`)
        this.glint(s.pos, near * Math.min(cap, size * (0.59 + t * t + Math.sin(15 * t) * 0.08)), s.color);
        if (draw) this.billboard(s.pos, Stamp.Brush, near * size * (0.5 + t), 0.054, -0.19, paper, 0.92);
        break;
      }
      case 'siphon': {
        // Beads of ink lifting off the body and streaming into the player's chest along a rising arc.
        const to = this.player, from = s.pos;
        if (!to) break;
        const tx = to.pos.x, ty = to.pos.y + to.height * 0.55, tz = to.pos.z;
        for (let i = 0; i < 9; i++) {
          const u = unit(t * 1.7 - i * 0.07);
          if (u <= 0 || u >= 1) continue;
          const arc = Math.sin(Math.PI * u) * (0.9 + 0.15 * Math.sin(s.arc + i));
          this.p.set(from.x + (tx - from.x) * u, from.y + 0.6 + (ty - from.y - 0.6) * u + arc, from.z + (tz - from.z) * u);
          const size = 0.34 * (1 - 0.45 * u) * (1 + 0.15 * s.power);
          this.billboard(this.p, Stamp.Spill, size, size, s.arc + i, ink, 0.9 * (1 - u * u));
          if (i % 3 === 0) this.billboard(this.p, Stamp.Spill, size * 0.5, size * 0.5, s.arc - i, red, 0.8 * (1 - u));
        }
        break;
      }
      case 'guard': {
        // The clang: an ink burst at the contact, a steel glint, and a metallic streak thrown back to the attacker.
        const burst = 0.55 + 0.75 * t;
        this.billboard(s.pos, Stamp.Spill, 1.5 * burst, 1.3 * burst, s.arc, ink, 0.92 * fade);
        this.glint(s.pos, 3.4 * fade, cobalt);
        this.glint(s.pos, 1.9 * fade * fade, paper);
        this.tangent.set(0, 1, 0).applyQuaternion(this.camera!.quaternion);
        const angle = Math.atan2(s.dir.dot(this.tangent), s.dir.dot(this.horizontal));
        this.p.copy(s.pos).addScaledVector(s.dir, 0.3 + 0.7 * t);
        this.billboard(this.p, Stamp.Brush, 1.3 * (1 - 0.35 * t), 0.13 * fade, angle, ink, fade);
        this.billboard(this.p, Stamp.Brush, 1.15 * (1 - 0.35 * t), 0.06 * fade, angle, cobalt, fade);
        this.billboard(this.p, Stamp.Brush, 0.9 * (1 - 0.35 * t), 0.022 * fade, angle, paper, fade);
        break;
      }
      case 'gutter': {
        const f = flameOf(this.scene), k = Math.max(0, 1 - t / 0.5) ** 0.7 * (0.86 + 0.14 * Math.sin(41 * t)), r = clamp((t - 0.12) / 0.88, 0, 1), gone = Math.min(1, 2.2 * (1 - r));
        for (let side = -1; side <= 1; side += 2) {
          const at = this.head3.copy(s.pos).addScaledVector(s.dir, side * (0.5 + 0.1 * t));
          for (let i = 0; i < 4 && r > 0; i++) {
            const sway = Math.sin(7 * t + 1.4 * i + side) * 0.05 * (i + 1), w = (0.3 - 0.035 * i) * (0.7 + 0.6 * r), a = gone * (1 - 0.12 * i); this.p.copy(at).addScaledVector(s.dir, sway); this.p.y += 0.06 + (0.12 + 0.75 * r) * (0.35 + 0.42 * i);
            this.billboard(this.p, Stamp.Rise, w * 1.3, w * 2.2, -3 * sway, ink, 0.85 * a); this.billboard(this.p, Stamp.Rise, w * 0.96, w * 1.75, -3 * sway, wisp, a);
          }
          if (k > 0.05) { const w = 0.34 * (0.35 + 0.65 * k), h = 0.7 * k; this.p.copy(at); this.billboard(this.p, Stamp.Bead, w * 1.16, h * 1.12, 0, ink, 1, ROUND); this.billboard(this.p, Stamp.Bead, w * 0.92, h * 0.92, 0, f.edge, 1, ROUND); this.p.y -= 0.14 * h; this.billboard(this.p, Stamp.Bead, w * 0.45, h * 0.45, 0, f.heart, 1, ROUND); }
        }
        break;
      }
      case 'flash':
        if (s.power === 2) { // (an evaded star, from afar)
          const long = 1.12 * s.radius, wide = s.arc * Math.min(1, 1.6 * fade);
          // (its ink is a full stroke of its own, along its lower side: on snow and before a pale sky that is what is seen, on dark ground the light)
          const q = this.p.copy(s.pos); q.y -= 0.055 * long; this.billboard(q, Stamp.Brush, 1.12 * long, 0.16 * long * wide, 0.42, ink, wide); this.billboard(s.pos, Stamp.Brush, long, 0.095 * long * wide, 0.42, paper, wide);
        } else if (s.power) {
          this.billboard(s.pos, Stamp.Brush, 1.84 - fade, 0.26 * fade, 0.91, ink, fade);
          this.billboard(s.pos, Stamp.Brush, 1.62 - fade, 0.08 * fade, 0.78, paper, fade);
        }
        this.glint(s.pos, s.radius * fade, s.color); break;
      case 'shatter': {
        // The ground shockwave of the armour break: a wet ink ring with a gold hairline, racing out and gone.
        const r = s.radius * (1 - fade ** 3);
        if (t < 0.4) {
          // The impact: an ink burst and a gold-leaf flare off his chest.
          const k = t / 0.4, size = 1.3 + 2.8 * k;
          this.p.copy(s.pos).addScaledVector(up, MASK[1]);
          this.billboard(this.p, Stamp.Spill, size, size * 0.82, s.arc, ink, (1 - k) * 0.85);
          this.billboard(this.p, Stamp.Star, size * 0.8, size * 0.8, s.arc + 1, masterGold, 1 - k);
        }
        this.arc(s, r, s.arc, tau, 0.05 + 0.3 * fade, 0.06, fade, ink, 0.03, s.normal, s.dir, true);
        this.arc(s, r * 1.04, s.arc + 1.3, tau, 0.06, 0.05, fade, masterGold, 0.035);
        break;
      }
      case 'roar': {
        // His roar: three rings of ink pushed out from his head, facing the camera, one after another.
        for (let j = 0; j < 3; j++) {
          const k = unit(t * 1.5 - j * 0.2);
          if (k <= 0 || k >= 1) continue;
          this.arc(s, 0.35 + 2.2 * k, s.arc + j * 2.1, tau * 0.78, 0.04 + 0.16 * (1 - k), 0, (1 - k) * 0.9, j === 1 ? masterGold : ink, 0, this.towardEye, this.horizontal);
        }
        break;
      }
      case 'wave': {
        this.arc(s, s.radius * (1 - fade ** 3), s.arc, tau, 0.23, 0.055, fade * 0.78, s.color);
        if (s.power) {
          const r = s.radius * (1 - fade ** 4);
          this.arc(s, r, s.arc + 2.6, tau, 0.21, 0.24, s.power * fade, ink, 0.025, s.normal, s.dir, true);
          this.arc(s, r * 1.11, s.arc, tau, 0.09, 0.07, s.power * fade, ink);
        }
        if (s.color === blue) this.arc(s, s.radius * t * 1.32, -s.arc, tau, 0.15, 0.03, fade, paper, 0.02);
        break;
      }
      case 'wake':
      case 'skid': {
        // On snow the existing kick carries the powder; don't overprint the trough with ink.
        if (s.color === snowShade) break;
        const wet = s.type === 'wake';
        this.tangent.crossVectors(s.normal, s.dir);
        const length = s.radius * (wet ? 0.62 + t * 1.05 : 0.54 + 0.46 * unit(t * 4));
        for (let i = 0; i < (wet ? 2 : 3); i++) {
          p.copy(s.pos).addScaledVector(s.dir, length * (wet ? 0.52 : -0.24));
          // The ripples spread sideways as they recede, breaking into different lengths of foam.
          p.addScaledVector(this.tangent, wet ? s.power * (0.08 + t * 1.14 + i * 0.13) : (i - 1) * 0.21);
          const width = wet ? 0.14 + 0.11 * i : i === 1 ? 0.47 : 0.16;
          const color = wet ? (i ? paper : blue) : ink;
          this.m.makeBasis(s.dir, this.tangent, s.normal).scale(this.scale.set(length * (1 - 0.18 * i), width, 1)).setPosition(p);
          this.decals!.add(this.m, color, fade * (wet ? 0.76 : 0.96), Stamp.Brush);
        }
        break;
      }
      case 'spill': {
        p.copy(s.dir).applyAxisAngle(s.normal, s.arc);
        this.tangent.crossVectors(s.normal, p);
        const r = s.radius * (0.48 + unit(t * 17) * 0.52);
        this.m.makeBasis(p, this.tangent, s.normal).scale(this.scale.set(r, r * 0.84, 1)).setPosition(s.pos);
        this.decals!.add(this.m, s.color, 0.84 * fade, Stamp.Spill); break;
      }
      case 'dodge': {
        const actor = this.actor(s.id);
        if (dt && s.count < s.age * 25) {
          s.count++;
          this.ghost(s);
          this.scatter(s.pos, s.dir, 4, 1.2, 0.067, s.color, Stamp.Brush);
        }
        if (actor) s.pos.copy(actor.pos); else s.pos.addScaledVector(s.dir, dt * 10);
        break;
      }
    }
  }

  /** His live announced landing (optionally the one with `tellId`). */
  private landing(owner: number, tellId?: number): Stroke | undefined {
    for (const s of this.strokes) if (s.life && s.held && s.type === 'dive' && s.id === owner && (tellId === undefined || s.portalId === tellId)) return s;
    return undefined;
  }
  /** An announced landing (`groundTell` kind 'landing'), held from its tell to its end, never by a clock: the streak behind his body
   *  in the air, and at its lit event the ink shock at `a`. dropStart's, if it came first, is adopted. */
  private landingTell(e: GameEvents['groundTell']) {
    let s: Stroke | undefined;
    for (const k of this.strokes) if (k.life && k.type === 'dive' && k.id === e.ownerId && !k.held) { s = k; break; }
    if (!s) { s = this.stroke('dive', e.a, Infinity, e.ownerId); s.from.copy(this.actor(e.ownerId)?.pos ?? e.a); }
    s.pos.copy(e.a); // (its published centre: the ring's sections each find the floor under them, see arc)
    s.life = Infinity; s.held = true; s.age = 0; s.litAt = NaN;
    s.radius = e.radius ?? s.radius; s.power = Math.max(0.05, e.dangerStart ?? 0.6); s.portalId = e.tellId ?? -1;
    if ((this.actor(e.ownerId)?.boss ?? (e.ownerId === this.bossActor ? this.boss : undefined)) === 'banditKing') this.leaps.set(e.ownerId, s.radius);
  }
  /** His landings end: a lit one (it may have hurt on a step of this frame) after this frame is drawn, a warning now. */
  private endLandings(id: number) {
    for (const s of this.strokes) if (s.life && s.type === 'dive' && s.id === id) { if (s.held && s.litAt === s.litAt) this.strokesAfter.add(s); else s.life = 0; }
  }
  /** His slam's ink shock: its ring, cracks and dust over `radius`, stopping short of cover (computed once). */
  private slamAt(pos: Vec3, radius: number, id: number) {
    this.cancel('slam', id);
    const slam = this.stroke('slam', pos, 0.55, id);
    this.ground(slam, 0.05); slam.radius = radius; slam.arc = this.rand.next() * tau;
    // Cover per sector, once: the shock ring, cracks and dust stop short of walls and pillars.
    this.side.crossVectors(slam.normal, slam.dir);
    this.slamCover.compute(this.level, slam.pos, radius, slam.dir, this.side);
  }
  /** The Lead's hold for an ordinary telegraph (no lit or end event): its cue is drawn until its strike RESOLVES, through
   *  the frame carrying that, then gone (`tellsAfter`). Resolving, by kind:
   *   - melee (slash, sweep, slam, thrust — their active windows too): its owner's `swipe` or contact (`hit`/`deflect`);
   *   - travel (rush, leap — a dash lands after its windup): its contact (`hit`/`deflect`, e.g. `enemyRush`);
   *   - release (throw, shoot, fire): the release — its owner's `throw`, or its windup ending (when due; early: called
   *     off) — the projectile or the cast carries the danger from there;
   *  and for every kind, the attack ending without contact (into recover / land / idle / moving) drops it, as does a
   *  break (hurt, stagger, fall, stun) or its owner's death before contact. While its view still WINDS UP (a lagging
   *  strike), the fallback keeps it through the frame carrying a tick past its duration; while it STRIKES with no
   *  resolution seen, it is kept at most STRIKE_CAP past its duration. */
  /** `windupOver`: its live blade windup (telegraph and pose) was seen and is gone — over, whatever pose lingers. */
  private tellKeep(s: Stroke, actor: CharacterView | undefined, span: number, windupOver = false): boolean {
    if (s.struckAt === s.struckAt) return true; // resolved: drawn through its frame, then the queue drops it
    if (!actor || actor.hp <= 0) return false; // its owner gone or dead before contact
    if (!windupOver && (actor.telegraph || actor.anim === 'windup' || actor.anim === 'bowDraw')) return s.age - span <= s.life + 1 / 60 + 1e-6;
    // (a blade's windup over yet its pose still 'windup' a frame: a projectile broke it, unless it was due)
    if (windupOver && actor.anim === 'windup' && s.age < s.life - Math.max(span, 1 / 60) - 1 / 60 - 1e-6) return false;
    if (BROKEN_WINDUP.has(actor.anim) || ATTACK_OVER.has(actor.anim)) return false; // broken, or ended without contact
    // Its windup is over. A release (throw, shoot, fire) is out now: drawn on this frame if it was due, else called off.
    if (RELEASE.has(s.tellKind)) {
      if (s.age < s.life - Math.max(span, 1 / 60) - 1 / 60 - 1e-6) return false;
      this.resolveTell(s);
      return true;
    }
    return s.age <= s.life + STRIKE_CAP; // melee / travel striking (a swing's active window, a dash, a leap): until it resolves
  }
  /** Whether `owner` still has an announced ground tell that can strike (live and not cancelled). */
  private tellPending(owner: number) {
    for (const w of this.warnings) if (w.remaining && w.owner === owner && !w.dropped) return true;
    for (const m of this.meteors) if (m.active && m.owner === owner) return true;
    if (this.landing(owner)) return true; // (a leaper's held landing)
    return this.cutMarks.pending(owner) || this.wispTells.pending(owner);
  }
  /** The tells of `owner` whose strike has resolved (a contact, its swipe, its release). */
  private resolveTells(owner: number) {
    for (const k of this.strokes) if (k.life && k.type === 'tell' && k.id === owner) this.resolveTell(k);
  }
  /** Its strike has resolved (its owner's swipe, its windup over): drawn on this frame, gone from the next. */
  private resolveTell(s: Stroke) {
    if (s.struckAt === s.struckAt) return;
    s.struckAt = Infinity; this.tellsAfter.add(s);
  }
  private framesDrawn() { this.huntMarks.drawn(); this.endsAfter.drawn(); this.warningsAfter.drawn(); this.meteorsAfter.drawn(); this.litAfter.drawn(); this.strokesAfter.drawn(); this.tellsAfter.drawn(); }
  private endEncounterFn = (id: number) => this.endEncounter(id);
  private clearWarningsFn = (id: number) => this.clearWarnings(id);
  private clearWarnings(id: number) {
    for (const w of this.warnings) if (w.owner === id) w.remaining = 0;
    this.cutMarks.clear(id);
  }
  private clearMasterSwipe(id: number) {
    if (!this.master(id)) return;
    this.cancel('swipe', id); this.masterSwipe?.clear();
  }
  private endEncounter(id: number) {
    for (const m of this.fanMarkers) if (m.owner === id) m.active = false;
    for (const m of this.meteors) if (m.owner === id) m.active = false;
    this.cancel('enemySwipe', id);
    this.clearWarnings(id);
    this.portals.end(id);
    this.clearMasterSwipe(id);
    if (id !== this.bossActor) return;
    this.cancel('rush', id); this.cancel('appear', id); this.cancel('vanish', id); this.cancel('tell', id);
    this.boss = undefined; this.bossActor = -1; this.exposedAt = undefined;
    this.cracked = this.roarPending = false; this.shatterAt = undefined;
    this.cancel('shatter', id); this.cancel('roar', id);
    if (this.enraged === id) this.enraged = -1;
    this.masterRaging = false;
    // The fight's own marks go with it: his slam, charge scuffs, wall flash and tagged debris.
    this.cancel('slam', id); this.cancel('skid', id); this.cancel('flash', id); this.cancel('flourish', id); this.leaps.delete(id);
    this.cancel('dive', id);
    for (const f of this.flecks) if (f.owner === id) f.life = 0;
  }
  private resetCast() { this.cast.peak = 0; this.cast.side = 0; }
  /** When each actor was last struck (sim time), for an echo struck and gone on the same tick. Ids are reused, not grown. */
  private struckAt = new Map<number, number>();
  /** A struck echo of the Shogun dissolving: an ink splash where it stood, its ink and pale shreds lifting away. */
  private dissolve(pos: Vec3, height: number) {
    const at = this.w.set(pos.x, pos.y + height * 0.55, pos.z);
    const s = this.stroke('crush', at, 0.42); s.arc = this.rand.next() * tau;
    this.scatter(at, up, 30, 3.2, 0.42, ink, Stamp.Bead);
    this.scatter(at, up, 14, 2.6, 0.3, paper, Stamp.Brush);
    this.scatter(at, up, 6, 2.2, 0.22, masterGold, Stamp.Shard);
    for (let i = this.head - 50; i < this.head; i++) {
      const f = this.flecks[(i + this.flecks.length) % this.flecks.length];
      if (f.life > f.age) f.gravity = -1.6; // they lift and drift, not fall: the echo unmade
    }
  }
  /** The Shogun's borrowed rage (the Bandit King's power): red ink streaming up off him while `enragedT` lasts, then a
   *  stagger burst when it ends. `masterRaging` is his last frame's state. */
  private masterRaging = false;
  private rageBurst(a: CharacterView) {
    const at = this.w.set(a.pos.x, a.pos.y + a.height * 0.6, a.pos.z);
    this.tagOwner = a.id;
    const flash = this.stroke('flash', at, 0.24, a.id); flash.radius = 2.2; flash.color = red; flash.power = 1;
    this.scatter(at, up, 28, 7, 0.5, red, Stamp.Bead);
    this.scatter(at, up, 22, 6, 0.55, ink, Stamp.Brush);
    this.tagOwner = -1;
    this.shake(0.35);
  }
  private weaponSide = new T.Vector3();
  /** Characters' published blade of the Shogun this frame (scene.userData.masterBlade), if it is his and current. */
  private masterBlade(id: number) {
    const b = (this.scene?.userData as { masterBlade?: { id: number; time: number; grip: Vec3; tip: Vec3 } } | undefined)?.masterBlade;
    return b && b.id === id && Math.abs(b.time - (this.previousTime ?? b.time)) < 0.1 ? b : null;
  }
  private fanDir = new T.Vector3();
  private bladeAt = new T.Vector3();
  /** The 3-pip finisher's own tell (`heavyCut`, the cut that ends a vanish string in which an echo swung): a held glint
   *  that runs his katana from hilt to tip, gold under paper, pulsing slowly, so the heavier blow reads before it lands.
   *  On the published blade (Characters' `masterBlade`), else above his sword hand. */
  private heavyGlint(a: CharacterView, time: number) {
    const blade = this.masterBlade(a.id), pulse = 0.85 + 0.15 * Math.sin(time * 11);
    if (blade) {
      for (let i = 0; i < 3; i++) {
        const k = 0.3 + 0.25 * i;
        this.bladeAt.set(blade.grip.x + (blade.tip.x - blade.grip.x) * k, blade.grip.y + (blade.tip.y - blade.grip.y) * k, blade.grip.z + (blade.tip.z - blade.grip.z) * k);
        this.billboard(this.bladeAt, Stamp.Star, 0.36 * pulse, 0.36 * pulse, k * 2, paper, 0.95);
      }
      this.bladeAt.set(blade.tip.x, blade.tip.y, blade.tip.z);
    } else this.bladeAt.set(a.pos.x - Math.cos(a.yaw) * 0.45, a.pos.y + a.height * 0.82, a.pos.z + Math.sin(a.yaw) * 0.45);
    this.billboard(this.bladeAt, Stamp.Star, 1.35 * pulse, 1.35 * pulse, time * 0.6, masterGold, 1);
    this.billboard(this.bladeAt, Stamp.Star, 0.7 * pulse, 0.7 * pulse, -time * 0.6, paper, 1);
  }
  /** The master's bolts in flight: where each one's straight path meets the floor or a solid (found once, at first
   *  sight; bodies ignored, like his cast reach), and how long it flies there. */
  private boltMarks = Array.from({ length: 8 }, () => ({ id: -1, seen: false, flight: 0, p: new T.Vector3(), n: new T.Vector3(), dir: new T.Vector3(), speed: 0 }));
  private boltFrom = new T.Vector3(); private boltU = new T.Vector3(); private boltW = new T.Vector3();
  /** His bolt's landing tell: a closing ink ring with a gold hairline on the surface it will strike, its ember heart
   *  swelling as the bolt arrives; gone when it lands. An aim point, not an area. */
  private boltLanding(shot: ProjectileView) {
    const speed = Math.hypot(shot.vel.x, shot.vel.y, shot.vel.z);
    let slot: (typeof this.boltMarks)[number] | undefined;
    for (const b of this.boltMarks) if (b.id === shot.id) { slot = b; break; }
    const heading = this.boltFrom.set(shot.vel.x, shot.vel.y, shot.vel.z).divideScalar(Math.max(speed, 1e-6));
    // Re-aimed under the same id (a deflection, a redirect): its old mark is wrong; mark it again from here.
    const turned = !!slot && (slot.dir.dot(heading) < REAIM_COS || Math.abs(speed - slot.speed) > 0.1 * slot.speed);
    if (!slot || turned) {
      const physics = this.physics ?? this.levelPhysics();
      if (!physics) return;
      if (!slot) { for (const b of this.boltMarks) if (b.id < 0) { slot = b; break; } }
      if (!slot) return;
      slot.id = shot.id; slot.flight = 0; slot.dir.copy(heading); slot.speed = speed;
      // Only as far as it flies before it expires (`lifeLeft`); a bolt whose life isn't published, or that runs out
      // first, marks nothing.
      const left = shot.lifeLeft !== undefined && Number.isFinite(shot.lifeLeft) ? Math.min(3, shot.lifeLeft) : 0;
      const to = this.losTo; to.x = shot.pos.x + shot.vel.x * left; to.y = shot.pos.y + shot.vel.y * left; to.z = shot.pos.z + shot.vel.z * left;
      const hit = left > 0 && speed >= 1 ? physics.raycast(shot.pos, to) : null;
      if (hit) { slot.p.set(hit.point.x, hit.point.y, hit.point.z); slot.n.set(hit.normal.x, hit.normal.y, hit.normal.z).normalize(); slot.flight = hit.t * left; }
    }
    slot.seen = true;
    if (!(slot.flight > 0) || speed < 1) return;
    // Past its mark (it went through, or was deflected): nothing left to warn of.
    if ((slot.p.x - shot.pos.x) * shot.vel.x + (slot.p.y - shot.pos.y) * shot.vel.y + (slot.p.z - shot.pos.z) * shot.vel.z <= 0) return;
    const eta = this.boltFrom.set(shot.pos.x, shot.pos.y, shot.pos.z).distanceTo(slot.p) / speed, k = unit(1 - eta / slot.flight);
    // Every frame, not only when marked: a bolt that can no longer get there before it expires (slowed, or its life
    // not published) shows no ring.
    if (!(shot.lifeLeft !== undefined && Number.isFinite(shot.lifeLeft) && eta <= shot.lifeLeft)) return;
    const n = slot.n;
    this.boltU.set(n.y, -n.x, 0); if (this.boltU.lengthSq() < 0.01) this.boltU.set(0, n.z, -n.y);
    this.boltU.normalize(); this.boltW.crossVectors(n, this.boltU);
    const r = 1.05 - 0.5 * k, pieces = 12;
    for (let i = 0; i < pieces; i++) {
      const t = (i + 0.5) / pieces * tau, c = Math.cos(t), sn = Math.sin(t);
      this.p.copy(slot.p).addScaledVector(n, 0.05).addScaledVector(this.boltU, c * r).addScaledVector(this.boltW, sn * r);
      this.fanDir.copy(this.boltU).multiplyScalar(-sn).addScaledVector(this.boltW, c); this.tangent.crossVectors(n, this.fanDir);
      this.m.makeBasis(this.fanDir, this.tangent, n).scale(this.scale.set(r * 0.56, 0.24, 1)).setPosition(this.p);
      this.decals!.add(this.m, ink, 0.75 + 0.25 * k, Stamp.Brush);
      this.m.makeBasis(this.fanDir, this.tangent, n).scale(this.scale.set(r * 0.5, 0.07, 1)).setPosition(this.p);
      this.decals!.add(this.m, masterGold, 0.8 + 0.2 * k, Stamp.Brush);
    }
    this.p.copy(slot.p).addScaledVector(n, 0.06);
    this.m.makeBasis(this.boltU, this.boltW, n).scale(this.scale.set(0.2 + 0.35 * k, 0.2 + 0.35 * k, 1)).setPosition(this.p);
    this.decals!.add(this.m, ember, 0.5 + 0.5 * k, Stamp.Bead);
  }
  /** His five-bolt fan (the Empress's power) while he charges it: five brushed rays across the floor, 60° wide around
   *  the line the volley will be fired along (`castAim`, else his facing), each out to where its bolt meets the floor
   *  (`castReach`; without it a short 2 m direction tell only), laid piece by piece on the sampled floor so it follows
   *  slopes. Growing with the charge; a tell on the floor only. */
  private fanTell(a: CharacterView) {
    const k = unit(a.castT ?? 0), aim = a.castAim ?? a.yaw, reaches = a.castReach;
    for (let i = 0; i < 5; i++) {
      // Bolt i from his left to his right (yaw grows toward his left), each to its own reach: a ray that a pillar blocks
      // stops at the pillar (the player's cover).
      const yaw = aim + (2 - i) * (Math.PI / 12), dx = Math.sin(yaw), dz = Math.cos(yaw);
      const r = reaches?.[i];
      const reach = r !== undefined && Number.isFinite(r) ? Math.max(0, r) : 2;
      if (reach < 0.7) continue;
      const pieces = Math.max(1, Math.min(12, Math.ceil((reach - 0.6) / 1.1)));
      const step = (reach - 0.6) * (0.35 + 0.65 * k) / pieces;
      for (let j = 0; j < pieces; j++) {
        const d = 0.6 + step * (j + 0.5), x = a.pos.x + dx * d, z = a.pos.z + dz * d;
        // Copy the sample at once (a sampler may reuse its result). From well above him: he floats, the floor climbs.
        const g = this.sample?.(x, z, a.pos.y + 4);
        const y = g?.y ?? a.pos.y;
        this.v.set(g?.normal.x ?? 0, g?.normal.y ?? 1, g?.normal.z ?? 0);
        this.fanDir.set(dx, 0, dz).projectOnPlane(this.v).normalize();
        this.tangent.crossVectors(this.v, this.fanDir);
        this.p.set(x, y, z).addScaledVector(this.v, 0.05);
        const fade = 1 - 0.35 * (j / pieces);
        this.m.makeBasis(this.fanDir, this.tangent, this.v).scale(this.scale.set(step * 1.12, 0.3, 1)).setPosition(this.p);
        this.decals!.add(this.m, ink, (0.45 + 0.45 * k) * fade, Stamp.Brush);
        this.m.makeBasis(this.fanDir, this.tangent, this.v).scale(this.scale.set(step * 1.05, 0.08, 1)).setPosition(this.p);
        this.decals!.add(this.m, masterGold, (0.5 + 0.5 * k) * fade, Stamp.Brush);
      }
    }
  }
  /** The Shogun's armour break (`armourCracked` flips true): lacquer and gold plate shards and an ink burst off him,
   *  a heavy flash and a ground shockwave; then, as he rises from the 2.5 s kneel, his roar. Nothing of his can land
   *  in that kneel, so none of it is a tell: it is all on him or along the floor, and gone in under a second. */
  private shatter(a: CharacterView) {
    const cy = Math.cos(a.yaw), sy = Math.sin(a.yaw);
    const local = (x: number, y: number, z: number, out: T.Vector3) => out.set(x * cy + z * sy, y, -x * sy + z * cy);
    const chest = local(MASK[0], MASK[1], MASK[2], this.w).add(a.pos);
    this.tagOwner = a.id;
    const ring = this.stroke('shatter', a.pos, 0.75, a.id); this.ground(ring, 0.04); ring.radius = 3.4; ring.arc = this.rand.next() * tau;
    ring.power = a.height;
    const flash = this.stroke('flash', chest, 0.3, a.id); flash.radius = 3.4; flash.color = masterGold; flash.power = 1;
    // Debris off each plate as it detaches, along its own outward direction (Characters' measured kneel pose).
    for (const [x, y, z, dx, dy, dz] of PLATES) {
      local(x, y, z, this.p).add(a.pos); local(dx, dy, dz, this.v);
      this.scatter(this.p, this.v, 8, 9, 0.62, lacquer, Stamp.Shard);
      this.scatter(this.p, this.v, 4, 8, 0.46, masterGold, Stamp.Shard);
      this.scatter(this.p, this.v, 9, 6, 0.6, ink, Stamp.Bead);
    }
    this.tagOwner = -1;
    this.shake(0.75);
  }
  private cracked = false;
  private shatterAt?: number;
  private roarPending = false;
  private armourBreak(a: CharacterView, time: number) {
    if (!a.armourCracked || a.hp <= 0) {
      this.cracked = this.roarPending = false; this.shatterAt = undefined;
      return;
    }
    if (!this.cracked) {
      this.cracked = this.roarPending = true;
      // His rule: his warnings are gone before the first cracked frame. A tell of his already LIT (past its published
      // warning) may have hurt on an earlier step of this frame: it is drawn on this frame and gone from the next (a hit's
      // own frame is always drawn). Telegraphs, and tells published without a warning phase, go now.
      for (const w of this.warnings) if (w.remaining && w.owner === a.id) { if (w.litAt(time)) this.litAfter.add(w); else w.remaining = 0; }
      this.cutMarks.clear(a.id);
      this.cancel('tell', a.id);
      this.shatterAt = time + SHATTER_DELAY;
    }
    // His first 'alerted' after the break is the roar and push. A paused or extended kneel never cues it early.
    if (this.roarPending && a.anim === 'alerted') {
      this.roarPending = false; this.shatterAt = undefined;
      const head = this.w.set(a.pos.x, a.pos.y + a.height * 0.86, a.pos.z);
      this.stroke('roar', head, 0.9, a.id); this.shake(0.4);
    } else if (this.shatterAt !== undefined && time >= this.shatterAt) {
      this.shatterAt = undefined; this.shatter(a);
    }
  }
  private bossPaint(time: number, simDt: number, a: CharacterView | undefined) {
    const fx = this.encounters!;
    if (this.bossActor < 0) return;
    this.feintOpen = this.portals.multiple(this.bossActor);
    if (this.feintOpen || !a || a.hp <= 0 || !a.exposed) this.exposedAt = undefined;
    if (this.feintOpen) return;
    if (!a || a.hp <= 0) return;
    if (a.anim === 'rush' && !this.rushing) {
      const from = Number.isFinite(this.bossFoot.x) ? this.bossFoot : a.pos;
      const s = this.stroke('rush', from, 1.2, a.id); s.from.copy(from);
      this.scuff = 0;
    }
    if (a.anim === 'rush' && (a.boss ?? this.boss) === 'banditKing' && Number.isFinite(this.bossFoot.x)) {
      // Heavy feet tearing the ground: a scuff and a dust kick every 1.1 m of his charge, at the exact
      // point each 1.1 m is crossed (several per render at low frame rates). A jump of over 6 m in one
      // render is a teleport or a respawn, not a stride.
      this.v.subVectors(a.pos, this.bossFoot).setY(0);
      const step = this.v.length();
      if (step > 1e-4 && step < 6) {
        this.v.divideScalar(step);
        let next = scuffStride - this.scuff, marks = 0;
        for (; next <= step && marks < 8; next += scuffStride, marks++) {
          this.scuffSide = -this.scuffSide;
          this.w.lerpVectors(this.bossFoot, a.pos, next / step);
          const skid = this.stroke('skid', this.w, 0.6, a.id);
          skid.pos.x += this.v.z * 0.32 * this.scuffSide; skid.pos.z -= this.v.x * 0.32 * this.scuffSide;
          this.ground(skid, 0.04); skid.radius = 1.5;
          skid.dir.copy(this.v).projectOnPlane(skid.normal).normalize();
          this.tagOwner = a.id; this.kick(skid.pos, this.v, 0.75, false, skid.color); this.tagOwner = -1;
        }
        this.scuff = (this.scuff + step - marks * scuffStride) % scuffStride;
      }
    }
    this.rushing = a.anim === 'rush'; this.bossFoot.copy(a.pos);
    const master = (a.boss ?? this.boss) === 'shogun';
    const raging = (a.enragedT ?? 0) > 0;
    if (master && raging) {
      // Nothing of the rage may cross his hands, hilt or blade: strokes near his published blade are dropped, and in a
      // windup (without one) the whole weapon side (his right) is kept clear.
      const blade = this.masterBlade(a.id), windup = a.attackPhase === 'startup' || a.attackPhase === 'active';
      const clear = !blade && windup ? this.weaponSide.set(Math.cos(a.yaw), 0, -Math.sin(a.yaw)).multiplyScalar(-1) : null;
      fx.rage(a.pos, a.height, blade, clear);
      fx.rageStream(a.pos, a.height, blade, clear);
    } else if (a.id === this.enraged || raging) fx.rage(a.pos, a.height);
    if (master) {
      if (!raging && this.masterRaging) this.rageBurst(a); // rage spent: the stagger burst
      this.masterRaging = raging;
      if (a.castPattern === 'fan' && a.castPhase === 'charge') this.fanTell(a);
      if (a.heavyCut && a.hp > 0 && !a.hidden && a.presence !== 0) this.masterFlash = a;
    }
    if (a.exposed) {
      const opening = this.exposedAt === undefined;
      this.exposedAt ??= time;
      const ronin = (a.boss ?? this.boss) === 'hollowRonin', master = (a.boss ?? this.boss) === 'shogun';
      // The time left, when the mechanics publish it: the countdown drains from that, over the longest stretch the
      // window has been seen to have (a recovery can extend it). Unknown for the Ronin: a steady ring, never a guess.
      const left = a.exposedLeft;
      if (left !== undefined && Number.isFinite(left)) {
        if (opening || left > this.exposedSpan) this.exposedSpan = Math.max(left, 1e-3);
        this.exposureProgress = 1 - unit(left / this.exposedSpan);
      } else if (ronin || master) this.exposureProgress = 0;
      else this.exposureProgress = unit((time - this.exposedAt) / ((a.boss ?? this.boss) === 'shogun' ? 0.7 : 0.9));
      let floor: { y: number; normal: Vec3 } | undefined;
      if (ronin || master) {
        // Copy the sample at once (a sampler may reuse its result object).
        const g = this.sample?.(a.pos.x, a.pos.z, a.pos.y);
        this.floorNormal.set(g?.normal.x ?? 0, g?.normal.y ?? 1, g?.normal.z ?? 0);
        this.floorAt.y = g?.y ?? a.pos.y; floor = this.floorAt;
      }
      fx.exposed(a.pos, a.height, 1 - this.exposureProgress, floor, time - this.exposedAt, master);
    }
    if (a.telegraph === 'fire') {
      if ((a.boss ?? this.boss) === 'dragonEmpress') {
        // Read the envelope from her live state, not from events: her line and ring
        // releases also emit 'fire' telegraphs, and a chained phase-2 cast charges
        // again with none. Rise (0.4 of the 1.6 s cast) reports animProgress with
        // charge 0; charge, including a chained follow-up with no rise, reports
        // charge 0..1. Other casters fall back to animProgress. Never shrink
        // within a cast: animProgress restarts at the rise → charge switch.
        const cast = this.cast;
        const envelope = a.charge > 0 ? 0.25 + 0.75 * unit(a.charge)
          : a.anim === 'levitate' ? 0.25 * unit(a.animProgress) : unit(a.animProgress);
        cast.peak = Math.max(cast.peak, envelope);
        // She levitates: the actor pos rises 2.5 m. Shimmer on the ground beneath it.
        const ground = this.sample?.(a.pos.x, a.pos.z, a.pos.y)?.y;
        cast.side = fx.dragonCast(a.pos, a.yaw, a.height, unit(cast.peak), ground, cast.side);
      }
      else if ((a.boss ?? this.boss) === 'shogun') fx.masterCast(a.pos, a.height, unit(a.animProgress));
      else fx.levitate(a.pos, a.height, unit(a.animProgress));
    } else this.resetCast(); // the fire tell ended: release, cast pose, stagger or death
    if ((a.boss ?? this.boss) === 'banditKing' && (a.anim === 'attack' || a.anim === 'sweep' || a.anim === 'slam' || a.anim === 'thrust')) {
      fx.cleavers(a.pos, a.yaw, a.height, unit(a.animProgress));
    }
  }
  update(dt: number, views: readonly CharacterView[], time: number, projectiles?: readonly ProjectileView[], fireZones?: readonly FireZoneView[]) {
    const weatherTime = this.weatherTime ?? time;
    this.weatherTime = undefined;
    this.burstBudget = burstChecksPerFrame;
    // The cleanups queued before the last drawn frame: that frame showed their step; from this one, gone.
    this.endsAfter.run(this.endEncounterFn); this.warningsAfter.run(this.clearWarningsFn);
    this.meteorsAfter.run(dropMeteor); this.litAfter.run(dropTell); this.strokesAfter.run(dropStroke); this.tellsAfter.run(dropStroke);
    this.huntMarks.update();
    // The results screen keeps passing the last frozen snapshots: nothing in flight is drawn again, and no ground burns there again (Sol on 082f6d16).
    if (this.ended) projectiles = fireZones = undefined;
    this.views = views; this.projectiles = projectiles;
    noteBodies(views);
    if (WHITE_AMBUSH.on) for (const v of views) noteWhite(v.id, v.ninjaClass === 'phantom' && v.summonedBy === undefined && !this.spirit(v.id));
    this.huntMarks.follow(this.actorFn);
    const simDt = Math.max(0, this.previousTime === undefined ? Math.min(dt, time) : time - this.previousTime);
    this.previousTime = time;
    const wind = this.wind;
    if (wind && (wind.sliding || wind.gusts.size)) {
      // Entrance holds the simulation clock; frame time still runs unless paused.
      if (this.camera?.userData.cinematic !== true) {
        this.stopWind();
      } else if (this.scene && wind.sliding && !wind.skipped) {
        for (const v of views) {
          const s = (v as Slider).winterEntranceS;
          if (s === undefined || s < 0 || s > .95) continue;
          let spray = wind.slides.get(v.id);
          if (spray === null) continue;
          if (!spray) wind.slides.set(v.id, spray = EntranceWind.start(this.scene, { id: 'slide', pos: v.pos }, wind.warm?.pool));
          spray.slide(v,s);
        }
        for (const [id,spray] of wind.slides) if (spray && !spray.advance(dt)) {
          spray.release(); wind.slides.set(id, null);
        }
      }
      for (const gust of wind.gusts) if (!gust.advance(dt, views, wind.claimed)) {
        gust.release(); wind.gusts.delete(gust);
      }
    }
    // Stamped with the end of its step (the event clock); measured against the committed sim time of this render (the
    // HUD does the same): a 1 s hold holds through 60 ticks and ends on the 61st, in both.
    if (this.pendingEnd >= 0 && time - this.pendingAt >= DISENGAGE_HOLD - 1e-9) { const id = this.pendingEnd; this.pendingEnd = -1; this.endEncounter(id); }
    this.offscreen.update(simDt, views, projectiles); this.called.update(simDt, views, this.camera, this.calledSight); this.frameDt = dt;
    this.trauma = unit(this.trauma - dt * 2.63);
    // Handle the break before submitting any warning stamps or sampling this frame's camera kick.
    const boss = this.bossActor >= 0 ? this.actor(this.bossActor) : undefined;
    if (boss && (boss.armourCracked || this.cracked)) this.armourBreak(boss, time);
    this.offset.set(Math.sin(time * 105), Math.cos(time * 76) * 0.78, Math.sin(time * 61) * 0.45).multiplyScalar(0.23 * this.trauma ** 2);
    this.perfect = unit(this.perfect - dt * 2.6); this.damage = unit(this.damage - dt * 3.5); this.finish = unit(this.finish - dt * 2.58);
    this.rage = 0; this.rageKick = 0; // set again by a live activation stroke, on its own sim-time age
    if (!this.stamps || !this.ribbons || !this.decals || !this.drops || !this.camera) { this.framesDrawn(); return; }
    this.drops.mesh.count = this.decals.mesh.count = this.stamps.mesh.count = this.ribbons.mesh.count = 0;
    // Protect every possible five-stamp windup before even the first mist or fire batch.
    this.stamps.reserved = this.flashSlots;
    if (this.cutDecals) this.cutDecals.mesh.count = 0;
    // The game may have just moved or turned the camera (applyCamera sets only position and
    // quaternion). Projections such as the hit mark's read matrixWorldInverse: refresh it once.
    this.camera.updateMatrixWorld();
    this.horizontal.copy(right).applyQuaternion(this.camera.quaternion);
    this.towardEye.copy(front).applyQuaternion(this.camera.quaternion);
    const projection = this.camera.projectionMatrix.elements;
    this.portalZoom = Math.max(projection[0], projection[5]);
    if (this.ended) this.held.length = 0; else this.parries(views, time);
    if (!this.ended) this.cleavers(views, simDt, time);
    this.motion(simDt);
    // Falling snow by altitude; at zero intensity it is hidden and costs nothing.
    // Under a roof (the live physics' solids, else the level's) it never falls.
    const snow = this.stockSnowIntensity;
    this.snow?.update(snow, weatherTime, this.camera, this.scene?.fog, snow > 0 ? this.physics ?? this.levelPhysics() : undefined);
    let pollen = this.pollenIntensity;
    if (this.garden && this.pollenOverride === undefined) {
      const b = this.garden.bounds, { x, z } = this.camera.position;
      // Summer is above the snow line. Keep the stock valley count everywhere else.
      const edge = Math.min(x - b.x, z - b.y, b.x + 1 / b.z - x, b.y + 1 / b.w - z);
      pollen = Math.max(pollen, .16 * T.MathUtils.smoothstep(edge, 0, 6));
    }
    this.pollen?.update(pollen, weatherTime, this.camera, this.scene?.fog);
    const he = this.player; if (he) { this.heart.x = he.pos.x; this.heart.y = he.pos.y + 0.72 * he.height; this.heart.z = he.pos.z; } this.wells.update(time, he ? this.heart : undefined, he?.pos);
    this.wards?.update(time, this.player?.pos ?? null, views);
    if (!he || this.ended) this.wave.clear();
    let caster: CharacterView | undefined;
    if (he && !this.ended) for (const v of views) if (v.petalWave) { caster = v; break; }
    const wave = this.wave.sample(caster?.petalWave, simDt, caster?.sorceressSeason === 'autumn');
    if (wave && this.scene) this.crest ??= new SakuraCrest(this.scene);
    this.crest?.update(this.camera, he?.pos ?? this.heart, wave);
    if (this.gateDust.active) this.gateDust.step(time, this.rand, this.gatePuff);
    if (this.gateHeal.active) this.gateHeal.step(time, this.rand, this.healPuff);
    if (!this.masterSwipe && this.scene?.userData.masterBlade) this.masterSwipe = new MasterSwipe(this.scene);
    this.masterSwipe?.sample(time);
    this.encounters!.begin(time); this.farSigns.length = this.charges.length = this.glints = this.bows = 0;
    this.noSign.clear(); if (!this.ended) this.bowSigns(views, time);
    // Live enemy tells: area flames fade where they would cover one.
    const enc = this.encounters!; enc.tellCount = 0;
    for (const v of this.views) {
      if (enc.tellCount >= enc.tells.length) break;
      if (v.kind === 'player' || v.hp <= 0 || !v.telegraph || silent(v.id)) continue;
      enc.tells[enc.tellCount].set(v.pos.x, v.pos.y + v.height * 0.6, v.pos.z); enc.tellSize[enc.tellCount++] = v.height * 0.6;
    }
    let great = 0; for (const w of this.warnings) if (w.remaining) great += w.wants; const share = Math.min(1, GREAT_FIRES / Math.max(1, great)); this.stamps.held = SMALL_FLAMES;
    for (const w of this.warnings) {
      if (!w.remaining) continue;
      const caster = this.actor(w.owner); w.share = share;
      // A dead caster's warning goes now; a LIT tell may have hurt on an earlier step of this frame: drawn, then gone.
      if (caster && caster.hp <= 0) { if (w.litAt(time)) this.litAfter.add(w); else { w.remaining = 0; continue; } }
      // Fallback for a tell published without a `tellId` (so no `groundTellCancel` can name it): a warning whose cast was
      // broken in its windup (she staggers, falls or flinches out of it) never lights: it fades out, harmless.
      if (w.tellId < 0 && caster && w.warningAt(time) && (caster.anim === 'stagger' || caster.anim === 'fall' || caster.anim === 'hurt')) w.drop(time);
      w.draw(time, simDt, this.camera, this.stamps);
    }
    // Her meteors: the mark and the dragon's dive through the warning; at the blast, embers and a shake once, then the
    // impact; then the burning top is an ordinary fire zone.
    for (const m of this.meteors) {
      if (!m.active) continue;
      const k = m.progress(time), caster = this.actor(m.owner);
      if (k < 1) {
        if (caster && caster.hp <= 0) { m.active = false; continue; }
        if (k >= 0) { m.drawMark(time, k, this.camera, this.stamps); this.encounters?.meteorDragon(m.from, m.a, k); }
        continue;
      }
      const age = (k - 1) * m.duration;
      // A lit announced burn ends on its owner's event (drawn on that frame, dropped after), never on this clock: under
      // hit-stop its last burning step can come past its nominal burnFor. (A bounded fail-safe if the event never comes.)
      if (m.held ? !m.endSeen && age > m.after + END_FAILSAFE : age > m.after) { m.active = false; continue; }
      if (!m.impacted) {
        m.impacted = true;
        this.scatter(m.a, up, 28, 5.5, 0.22, ember, Stamp.Bead, true);
        this.shake(0.35);
      }
      // Then the struck top burns over exactly its box (the meteor emits no fireZone).
      m.drawBurn(age, time, this.camera, this.stamps);
      if (age <= METEOR_IMPACT) m.drawImpact(age, this.camera, this.stamps);
      if (m.endSeen) m.active = false; // (its end's own frame was drawn; the next is not)
    }
    this.cutMarks.update(time, this.casterDown);
    if (this.cutDecals) this.wispTells.draw(time, this.cutDecals, this.casterDown);
    if (this.decals) this.gateNudge.draw(time, this.views, this.decals);
    if (!this.ended) this.peonySpells.draw(this.stamps, this.camera, this.scene, views, projectiles, time);
    if (!this.ended) for (const v of this.views) {
      if (isSorcerer(v)) this.drawSorcerer(v, time);
      if (v.ninjaClass === 'sorceress' && v.telegraph === 'fire' && !elsewhere(v, he?.id)) {
        const ward = this.scene?.userData.sorceressWards?.get(v.id);
        this.checkSign(v, ward ? this.p.copy(ward.centre) : this.p.set(v.pos.x, v.pos.y + 1.1, v.pos.z));
      }
      // Distinguish the keeper from her balcony archers, never a warning over the duel.
      if (v.ninjaClass === 'sorceress' && v.stage === 'perch' && v.castPattern && v.hp > 0 && (v.presence ?? 1) > 0) {
        const at = this.p.set(v.pos.x, v.pos.y + 1.1, v.pos.z);
        const autumn = v.sorceressSeason === 'autumn';
        this.billboard(at, Stamp.Mist, 4.3, 4.8, 0, autumn ? autumnFan.crimson : peony, .95);
        this.billboard(at, Stamp.Mist, 2.6, 3.3, 1.7, autumn ? autumnFan.silver : peonyLight, .85);
      }
    }
    // Remember ids, not mutable snapshots: launch happens after hit dispatch.
    for (const id of this.launched) if (this.actor(id)?.anim !== 'launched') this.launched.delete(id);
    for (const a of views) if (a.anim === 'launched' && !this.launched.has(a.id)) {
      this.launched.add(a.id);
      this.p.copy(a.pos); this.p.y += 0.36;
      this.scatter(this.p, up, 34, 7.4, 0.115, ink, Stamp.Brush, true);
      this.scatter(this.p, up, 27, 6.4, 0.074, red, Stamp.Bead, true);
    }
    const player = this.player;
    if (player?.berserk && !player.phased) this.encounters!.berserk(player.pos, player.height, this.rageBoost(player.id, time, simDt));
    // Berserk's end reads: the aura bursts once and is gone (not on death: the death beat owns that moment).
    if (this.raging && player && !player.berserk && player.hp > 0) this.stroke('rageEnd', player.pos, 0.35, player.id);
    this.raging = !!player?.berserk;
    if (player?.phased) this.encounters!.veil(player.pos, player.height);
    else if (player && player.id === this.veiled) {
      // Trust the live transition: attacks, expiry and interruptions all break the veil.
      this.p.copy(player.pos); this.p.y += player.height * 0.52;
      this.scatter(this.p, up, 29, 2.9, 0.131, ink, Stamp.Brush, true);
      this.scatter(this.p, up, 13, 1.85, 0.079, spectral, Stamp.Bead, true);
      this.stroke('stepIn', player.pos, 0.27, player.id).dir.setScalar(0);
    }
    this.veiled = player?.phased ? player.id : -1;
    this.masterFlash = undefined;
    this.bossPaint(time, simDt, boss);
    this.stamps.held = 0; this.encounters!.hazards(simDt, fireZones, this.sample, this.fireHeld, this.tintOf); if (this.ended) this.encounters!.pressed.count = 0; else this.encounters!.press(this.player?.pos); this.encounters!.conceal(this.ended ? undefined : this.player?.pos, this.cameraClear);
    this.rain?.begin(time);
    const breath = this.breath!;
    const data = this.scene!.userData;
    if (this.ended || this.camera.userData.cinematic) breath.clear();
    else breath.begin(simDt, this.camera, player, data.fireCharge, data.breathPalm, this.sample);
    for (const b of this.boltMarks) b.seen = false;
    if (projectiles) for (const shot of projectiles) {
      if (shot.stuck) continue;
      if (shot.kind === 'fireBolt') {
        // A bolt seen only in a snapshot has no known thrower: it keeps the comet.
        let fire = this.fireBolts.get(shot.id);
        if (!fire) this.rememberFire(shot.id, fire = shot.owner === 'player' ? 'player' : 'enemy');
        if (fire === 'empress') this.encounters!.dragonBolt(shot.pos, shot.vel);
        else if (fire === 'master') { this.encounters!.masterBolt(shot.pos, shot.vel); this.boltLanding(shot); }
        else if (fire === 'sorcerer') {
          const f = flameOf(this.scene);
          this.rain?.trace(shot, f, player?.pos.y ?? 0);
          this.encounters!.sorcererBolt(shot.pos, shot.vel, f);
        }
        else if (fire === 'player') breath.bolt(shot, this.camera);
        else this.encounters!.fireball(shot.pos, shot.vel);
      } else if (shot.kind === 'cleaver') this.encounters!.flyingCleaver(shot.pos, shot.vel);
    }
    for (const b of this.boltMarks) if (b.id >= 0 && !b.seen) b.id = -1; // landed, cut or gone
    if (!this.ended && !this.camera.userData.cinematic && player) breath.swordFire(simDt, player, data.weaponTips?.get(player.id), this.sample, this.lowFire);
    breath.finish();
    this.rain?.finish(simDt, views, flameOf(this.scene), this.sample);
    if (!this.ended && this.scene) {
      if (!this.rainMarks) for (const v of views) if (v.rainMarks?.length) { this.rainMarks = new RainMarks(this.scene); break; }
      this.rainMarks?.update(views, this.sample, this.deckAt);
    }
    this.drawFanMarker(time, projectiles);
    this.enemySwipes!.begin(time, player);
    this.burstFillAll(simDt);
    this.flashWindows.count.value = this.pendingFlashes.length = 0;
    let attackInk = false;
    for (let i = 0; i < this.strokes.length; i++) {
      const s = this.strokes[i];
      if (!s.life) continue;
      // The event can precede the first posed frame. Resolve its owner against the current roster.
      if (s.type === 'swipe' || s.type === 'enemySwipe') {
        const owner = this.actor(s.id);
        if (owner && owner.kind !== 'player' && !this.master(s.id)) {
          s.type = 'enemySwipe'; s.life = enemyCutLife;
          s.age = Number.isNaN(s.swipeTime) ? s.age + simDt : Math.max(0, time - s.swipeTime);
          if (owner.hp <= 0 || owner.hidden || owner.presence === 0 || s.age >= s.life) s.life = 0;
          else this.enemySwipes!.draw(s, owner, this.spirit(s.id));
          continue;
        }
        if (s.type === 'enemySwipe') { s.life = 0; continue; }
      }
      const portal = s.type === 'appear' || s.type === 'vanish';
      // A first swipe may arrive before the first character snapshot identifies its owner.
      if (s.type === 'swipe' && !s.count && s.color !== masterGold && this.master(s.id)) {
        s.color = masterGold; s.life = cutLife;
      }
      const masterCut = s.type === 'swipe' && s.color === masterGold;
      const timed = masterCut || s.type === 'trail' || s.type === 'tell' || s.type === 'inkHit' || s.type === 'slam' || s.type === 'handoff' || s.type === 'flourish' || s.type === 'rageStart' || portal || s.type === 'spawn' || s.type === 'window' || s.type === 'dive'
        || s.type === 'rush' || s.type === 'burst' || s.type === 'stepIn' || s.type === 'stepOut' || s.type === 'anew' || s.type === 'fallDust';
      const actor = s.type === 'mark' || s.type === 'charge' || s.type === 'tell' ? this.actor(s.id) : undefined;
      // A render can span several sim ticks including the start event. Don't end the tell
      // a frame before the actual strike, or advance the seal during hit-stop.
      const liveBlade = s.type === 'tell' && actor && bladeWindup(actor);
      if (liveBlade) {
        s.slash = 'observed';
        s.age = unit(actor.animProgress) * s.life;
      } else {
        // A projectile can clear the slash before the cached windup pose updates.
        // A live slash above always wins, including immunity and committed attacks.
        const interrupted = s.slash === 'hit' && actor && isBlade(actor) && !actor.telegraph && !committed(actor);
        if (s.slash === 'observed' || interrupted) {
          // Its windup is over: the strike lands on this frame — the cue is drawn through it (the Lead's hold), then gone.
          if (interrupted || !this.tellKeep(s, actor, simDt, true)) { s.life = 0; continue; }
        }
        if (s.slash) s.slash = undefined; // allow legacy animation-only tells on subsequent frames
        // An event-stamped stroke ages from its own event's sim time, not the whole render interval: a Berserk that
        // fires on the last tick of a catch-up frame starts at age zero there, in step with the Characters' brace.
        if (!Number.isNaN(s.born)) s.age = Math.max(0, time - s.born);
        else s.age += timed ? simDt : dt;
      }
      // Resolve live shots against snapshots before applying any event-only timeout:
      // even a throw without a kind can turn out to be a long-flying arrow.
      if (s.age >= s.life && !liveBlade && !(s.type === 'trail' && projectiles) && !(s.type === 'tell' && this.tellKeep(s, actor, simDt))) {
        if (s.type === 'appear') this.portals.close(s.id, s.portalId);
        if (portal) this.portalBurst(s);
        if (s.type === 'spawn') { if (s.id === RETURN_OWNER) this.tagOwner = RETURN_OWNER; this.entrance(s, 1); this.tagOwner = -1; } // emit the last flecks even on a long frame
        s.life = 0; continue;
      }
      if (s.type === 'mark' || s.type === 'charge' || s.type === 'tell') {
        // Flinch immunity and armour can preserve an attack through a hit. Trust the current view.
        const held = s.type === 'tell' && s.struckAt === s.struckAt;
        if (s.type === 'tell' && !held && !actor?.telegraph && actor?.anim !== 'windup' && actor?.anim !== 'bowDraw' && !this.tellKeep(s, actor, simDt)) {
          s.life = 0; continue;
        }
        if ((actor && actor.hp <= 0 && !(s.type === 'tell' && held)) || (s.type === 'charge' && s.age > 0.1 && actor?.anim !== 'chargeWindup')) {
          s.life = 0; continue;
        }
        if (actor) {
          s.pos.copy(actor.pos); s.power = s.type === 'charge' ? actor.charge : s.power;
          if (s.type === 'mark') s.pos.y += actor.height + 0.28;
          if (s.type === 'tell') {
            s.pos.y += actor.height * 0.74;
            s.pos.addScaledVector(this.horizontal, -actor.height * 0.26);
            this.v.subVectors(this.camera.position, s.pos).normalize(); s.pos.addScaledVector(this.v, actor.height * 0.28);
          }
        }
      }
      if ((s.type === 'tell' || s.type === 'mark') && silent(s.id)) continue;
      // Player mist shares the air-stamp batch. Paint the flash after it,
      // retaining the original world position, depth test and strike frame.
      const cleavers = s.type === 'flash' && s.color === ember && s.id >= 0;
      if (s.type === 'tell' || cleavers) { this.pendingFlashes.push(s); continue; }
      // Each player cue owns its stroke's slots too; it never needs to
      // compete with ordinary ink even when the old budget is exhausted.
      if (s.type === 'window' || s.type === 'flash') this.stamps.reserved -= 5;
      this.ribbons.playerAttack = s.id === player?.id && (s.type === 'spin' || s.type === 'swipe' || s.type === 'charge');
      attackInk ||= this.ribbons.playerAttack;
      this.drawStroke(s, time, dt, actor);
      this.ribbons.playerAttack = false;
    }
    if (this.wispTells.count) for (const a of views) {
      if (a.ninjaClass === 'wisp' && a.maxHp === 3 && a.anim === 'attack' && a.animProgress === 4 / 16 &&
          a.hp > 0 && !a.hidden && a.presence !== 0 && this.wispTells.pending(a.id)) this.enemySwipes!.plantRake(a);
    }
    this.enemySwipes!.end();
    if (this.gateHeal.active) this.gateHeal.eachFlare(time, this.healFlare);
    if (this.rageKick > this.trauma) {
      // Berserk's kick, from its activation's own age: it holds through hit-stop with the rest of the eruption.
      this.offset.set(Math.sin(time * 105), Math.cos(time * 76) * 0.78, Math.sin(time * 61) * 0.45).multiplyScalar(0.23 * this.rageKick ** 2);
    }
    // Return unused slots to spray. Even direct writes to the instance stream
    // cannot keep the last slots if a warning needs them.
    this.stamps.reserved = 0;
    this.stamps.held = 5 * (this.pendingFlashes.length + Number(!!this.masterFlash));
    this.stamps.mesh.count = Math.min(this.stamps.mesh.count, this.stamps.capacity - this.stamps.held);
    for (let i = 0; i < this.flecks.length; i++) {
      const f = this.flecks[i]; if (!f.life) continue;
      f.age += dt;
      if (f.age >= f.life) { f.life = 0; continue; }
      const fade = 1 - f.age / f.life;
      this.drops.playerAttack = f.playerAttack;
      attackInk ||= f.playerAttack;
      if (f.tile === Stamp.Ghost) {
        this.q.setFromAxisAngle(up, -f.rotation).multiply(this.roll.setFromAxisAngle(front, f.tilt));
        this.m.compose(f.pos, this.q, this.scale.set(f.stretch, f.size, f.size));
        this.drops.add(this.m, f.color, 0.45 * fade, f.tile, f.tilt);
        continue;
      }
      f.pos.addScaledVector(f.vel, dt); f.pos.y -= f.gravity * dt * dt * 0.5; f.vel.y -= f.gravity * dt;
      // Re-evaluate each fragment after integration; a leap burst can cross the eye.
      const depth = f.depthGuard ? this.depth(f.pos) : Infinity;
      if (depth <= 0.65) continue;
      const visibility = f.depthGuard ? T.MathUtils.smoothstep(depth, 0.65, 3.5) : 1;
      const limit = f.depthGuard ? 0.12 * depth / (this.portalZoom * f.stretch) : Infinity;
      if (f.litter) {
        const a = f.rotation + f.age * 8;
        this.billboard(f.pos, f.tile, f.size * (.3 + .65 * Math.abs(Math.cos(a))), f.size, a, f.color, fade * visibility);
        continue;
      }
      if (f.tile === Stamp.Mist) {
        const size = Math.min(f.size * (1.72 - fade), limit * 2);
        this.billboard(f.pos, f.tile, size * f.stretch, size, f.rotation, f.color, 0.49 * fade * visibility);
        continue;
      }
      const size = Math.min(f.size * (0.52 + fade * 0.48), limit);
      this.v.copy(f.vel).normalize();
      if (f.glow) {
        // A spark: a white streak along its flight, its own colour round it, so it stands on snow and before dark canes alike.
        const len = (0.24 + 3.6 * f.size) * (0.45 + 0.55 * fade) * f.stretch, wide = (0.03 + 0.48 * f.size) * (0.4 + 0.6 * fade) * f.stretch;
        this.tangent.subVectors(this.camera.position, f.pos).cross(this.v).normalize();
        for (let k = 0; k < 2; k++) {
          this.m.makeBasis(this.v, this.tangent, this.towardEye).scale(this.scale.set(len * (k ? 1 : 1.25), wide * (k ? 1 : 2.4), 1)).setPosition(f.pos);
          this.stamps.add(this.m, k ? paper : f.color, unit(2.6 * fade) * (k ? 1 : 0.9), Stamp.Brush);
        }
        continue;
      }
      this.q.setFromUnitVectors(right, this.v).multiply(this.roll.setFromAxisAngle(right, f.rotation + f.age * 11));
      this.m.compose(f.pos, this.q, this.scale.set(size * f.stretch, size, size * (f.tile === Stamp.Shard ? 0.46 : 1)));
      const alpha = unit(1.79 * fade) * visibility;
      this.drops.add(this.m, f.color, f.color === blue || f.color === mist ? 0.72 * alpha : alpha, f.tile, f.rotation);
      if (f.tile === Stamp.Brush) {
        this.tangent.subVectors(this.camera.position, f.pos).cross(this.v).normalize();
        this.m.makeBasis(this.v, this.tangent, front).scale(this.scale.set(size * f.stretch * 2.1, size * 1.64, 1)).setPosition(f.pos);
        this.stamps.add(this.m, f.color, alpha * 0.69, Stamp.Brush);
      }
    }
    this.drops.playerAttack = false;
    this.stamps.held = 0;
    const first = this.stamps.mesh.count;
    for (const s of this.pendingFlashes) this.drawStroke(s, time, dt, this.actor(s.id));
    if (this.masterFlash) this.heavyGlint(this.masterFlash, time);
    if (attackInk) this.flashWindows.include(this.camera, this.stamps.mesh, first);
    if (this.hiding.active) this.hiding.draw(time, this.camera, this.stamps, this.decals);
    this.cages?.draw(time, this.cageGround, this.deckAt);
    this.decals.flush(); this.cutDecals?.flush(); this.stamps.flush(); this.ribbons.flush(); this.drops.flush(); this.lowFire?.flush(this.camera, time);
    this.framesDrawn(); // (the frame carrying their steps is drawn: they end before the next)
  }

  drawScreen(c: CanvasRenderingContext2D, w: number, h: number, _time: number, project: ScreenProjector) {
    // First overlay pass: beginOverlay resets the transform but not a previous scene's fade.
    // The shell applies this frame's intentional HUD fade *after* the screen warnings.
    c.globalAlpha = 1;
    // The entrance owns the picture. Hide combat overlays, but keep live warnings for handback.
    if (this.camera?.userData.cinematic) return;
    if (!this.vignette) {
      // Made once, on the first screen draw, so the first perfect dodge, hit or Berserk allocates nothing.
      this.vignette = c.createRadialGradient(0, 0, 0.53, 0, 0, 1.34);
      this.vignette.addColorStop(0, 'transparent'); this.vignette.addColorStop(1, P.ink);
      this.redVignette = c.createRadialGradient(0, 0, 0.65, 0, 0, 1.36);
      this.redVignette.addColorStop(0, 'rgba(180,10,10,0)'); this.redVignette.addColorStop(1, P.enemyRed);
    }
    if (this.hiding.active && this.camera) {
      this.hiding.eyes(c, w, h, this.camera, _time, this.groveSight);
    }
    if (this.camera) this.lines.draw(c, w, h, this.camera);
    for (const q of this.charges) { const p = project(q); if (p.visible) paintCharge(c, p.x, p.y, q.size * signHeight(w, h) / 720, q); }
    for (const q of this.farSigns) { const p = project(q); if (p.visible) { const tall = signHeight(w, h), off = (q.gap ?? 0) * tall; paintSign(c, p.x + 0.55 * off, p.y - 0.83 * off, q.share * tall, q.color, q.heart, q.flash, q.bow); } }
    // The Hollow Ronin's string marks: each cut's place, as a small numeral at its floor mark.
    this.cutMarks.drawScreen(c, this.previousTime ?? 0, project, this.chipSeen);
    if (this.camera) {
      let player: CharacterView | undefined;
      for (let i = 0; i < this.views.length; i++) if (this.views[i].kind === 'player') { player = this.views[i]; break; }
      this.offscreen.draw(c, w, h, _time, this.camera, player, this.frameDt); this.called.draw(c, w, h, this.camera, player, this.offscreen);
      if (player && this.hiding.active) this.hiding.edge(c, w, h, this.camera, _time, this.offscreen, player);
    }
    // The hunt's ground warnings, over the canes (and over every scene pass and post: this overlay is drawn last).
    if (this.huntMarks.active) this.huntMarks.draw(c, project, this.player, this.camera?.position); // (he draws in front of a mark beyond him)
    // A hunt arrival's screen cue (its eye in frame, its edge arrow off it) for its WHOLE warning (0.8 s): its portal's
    // stroke draws it for the portal's 0.5 s; after that, while the arrival is live, it is drawn here.
    if (this.huntMarks.active && this.camera) { this.cueCtx = c; this.cueW = w; this.cueH = h; this.huntMarks.eachArrival(this.arrivalCueFn); }
    // A hunter's cut out of frame that he could still run into: the cut's own fan at the screen's edge.
    if (this.huntMarks.active && this.camera && this.player) {
      this.cueCtx = c; this.cueW = w; this.cueH = h;
      this.huntMarks.eachHiddenCut(this.views, this.player.pos, this.previousTime ?? 0, w, h, project, this.cutCueFn);
    }
    for (let i = 0; i < this.strokes.length; i++) {
      const s = this.strokes[i]; if (!s.life) continue;
      if ((s.type === 'appear' || s.type === 'mark') && silent(s.id)) continue;
      if (s.type === 'appear' && this.camera && (s.id !== this.bossActor || this.exposedAt === undefined)) {
        this.portalCue(c, w, h, s.pos, s.age / s.life, s.color === masterGold ? 'master' : s.color === spectral || s.color === frost || s.color === roninInk ? 'spectral' : 'portal');
      }
      if (s.type !== 'mark' || (s.id === this.bossActor && this.feintOpen)) continue;
      const p = project(s.pos); if (!p.visible) continue;
      const scale = 1.22 + 0.48 * Math.sin(Math.PI * unit(s.age * 4.5));
      c.save(); c.translate(p.x, p.y - 16); c.scale(scale, scale);
      c.globalAlpha = unit((s.life - s.age) * 4); mark(c, !!s.power); c.restore();
    }
    // The Hollow Ronin's opening has no caption: the ring on the floor shows it (the user: "idk if the hollow ronin needs the ugly strike now cue").
    if (this.exposedAt !== undefined && this.boss !== 'hollowRonin') {
      const a = this.actor(this.bossActor);
      if (a?.exposed && a.hp > 0 && this.camera) {
        // The portal has usually already closed. Follow the live boss instead,
        // using the torso for bearings if the marker over its head is out of view.
        this.p.copy(a.pos); this.p.y += a.height + 0.35;
        let point = project(this.p);
        if (!inFrame(point, w, h)) {
          this.p.copy(a.pos); this.p.y += a.height * 0.5;
          point = project(this.p);
        }
        if (inFrame(point, w, h)) this.strikeLabel(c, w, h, point.x, point.y - clamp(h / 41, 14, 24) * 3);
        else this.portalCue(c, w, h, this.p, this.exposureProgress, 'strike');
      }
    }
    if (!this.perfect && !this.finish && !this.damage && !this.rage) return;
    c.save(); c.translate(w / 2, h / 2);
    if (this.rage) {
      // Berserk's activation hit: an ink vignette closing on the frame and two brush slashes across its edges,
      // his red inside them, for a quarter second.
      c.save(); c.scale(w * 0.5, h * 0.5);
      c.globalAlpha = 0.85 * this.rage; c.fillStyle = this.vignette!; c.fillRect(-1, -1, 2, 2);
      c.scale(0.01, 0.01);
      const grow = 1 - this.rage;
      crescent(c, 128, 2.4, 1.5 + 0.4 * grow, 30 * this.rage, P.ink, 77);
      crescent(c, 128, 5.55, 1.5 + 0.4 * grow, 30 * this.rage, P.ink, 91);
      c.globalAlpha = this.rage;
      crescent(c, 121, 2.5, 1.3 + 0.4 * grow, 5 * this.rage, P.scarfRed, 13);
      crescent(c, 121, 5.65, 1.3 + 0.4 * grow, 5 * this.rage, P.scarfRed, 29);
      c.restore();
    }
    if (this.perfect || this.damage) {
      c.save(); c.scale(w * 0.5, h * 0.5);
      c.globalAlpha = Math.max(this.perfect, this.damage * 0.72);
      c.fillStyle = this.perfect ? this.vignette : this.redVignette!;
      c.fillRect(-1, -1, 2, 2);
      if (this.perfect) {
        c.globalAlpha *= 0.85; c.scale(0.01, 0.01);
        crescent(c, 123, 0.5 - this.perfect * 0.7, tau, 31 * this.perfect, P.ink, 120);
      }
      c.restore();
    }
    if (this.finish) {
      const f = this.finish;
      c.rotate(-Math.atan2(h * 0.61, w));
      const span = Math.hypot(w, h * 0.61);
      c.translate(-span * 0.69, 0);
      c.globalAlpha = unit(f * 1.6);
      finisher(c, span * 1.4 * unit(0.6 + (1 - f) * 2.5), h * 0.115 * f);
    }
    c.restore();
  }
}
