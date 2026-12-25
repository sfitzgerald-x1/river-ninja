import type { LowFire } from './lowFire';
import type { DeckAt, FireDeck } from './fireDeck';
import * as T from 'three';
import { clamp, type Vec3 } from '../../core/math';
import type { FireZoneView, GroundSampler } from '../../core/contract';
import { Batch, ROUND, Stamp } from './ink';
import type { BurstMask, CoverReach } from './cover';
import type { Flame } from './sorcerer';

const tau = 2 * Math.PI;
const ink = new T.Color('#1b1315'), smoke = new T.Color('#391b22'), bone = new T.Color('#fff8df');
/** A fixed value in [0, 1) for `n`. */
const fixed = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
const scarlet = new T.Color('#d21e0a'), orange = new T.Color('#ff6721'), ember = new T.Color('#ffce59');
// Fire keeps the game's palette (scarlet, orange, gold ember; the user kept the ink-stroke shapes but reverted the
// colour change), drawn as brushed tongues with an ink edge; ash in dry ink.
const fireInk = new T.Color('#1d1214'), ash = new T.Color('#2a1d1f');
/** Harmless residue: grey ink and ash, never orange (orange means it burns); a catching patch's deep red. */
const cinder = new T.Color('#232023'), catchRed = new T.Color('#8a1e14');
/** Seconds a burnt-out patch leaves its grey scorch (harmless). */
export const AFTERGLOW = 1.2;
/** The slam's ink and rim stroke widths, and how far the ribbon shader swells a stroke of width `w`
 * past its scale (its loaded wave: `load·w·wave·0.038`, wave up to 1.44). */
const shockInk = 0.34, shockRim = 0.07;
export const swell = (w: number) => 1 + Math.abs(w) * 1.44 * 0.038;
/** The Dragon Empress's right palm on her held cast pose, as Characters measured it in her frame: local x −0.407
 * (her right), y 1.549, z +0.368 (forward); local +x is (cos, 0, −sin) and +z is (sin, 0, cos) for her yaw. */
export function empressPalm(pos: Vec3, yaw: number, out: T.Vector3) {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  out.set(pos.x - 0.407 * c + 0.368 * s, pos.y + 1.549, pos.z + 0.407 * s + 0.368 * c);
  return out;
}
const vermilion = new T.Color('#ff3d12');
const blue = new T.Color('#285cbc'), ice = new T.Color('#62e4ff'), steel = new T.Color('#19304c');
/** The Hollow Ronin's spirit body: slate-grey ink with a cold indigo depth, under his blue wisps. */
const slate = new T.Color('#4a5a70'), wraith = new T.Color('#1a2233'), frost = new T.Color('#b8e6f2');
const bronze = new T.Color('#e48b40');
/** The Shogun's palette: black lacquer and restrained gold leaf. */
const lacquer = new T.Color('#0b0a0c'), leaf = new T.Color('#e2b24c'), paleLeaf = new T.Color('#fff0c2');
/** The hot heart of his fire, and the bright gold of his countdowns. */
const heart = new T.Color('#ffc23d'), brightLeaf = new T.Color('#ffc94a');
const x = new T.Vector3(1, 0, 0), y = new T.Vector3(0, 1, 0), z = new T.Vector3(0, 0, 1);
/** Berserk's eruption: its spray count, its gravity, and the half-width (radians) of the wedge kept clear toward the foe. */
export const rageSpray = 64;
const rageGravity = 14, rageGap = 0.5;
/** A stable 0..1 hash, so each fleck of a burst follows its own arc on the burst's own clock. */
function hash(i: number, k: number, seed: number) { const v = Math.sin(i * 12.9898 + k * 78.233 + seed * 3.17) * 43758.5453; return v - Math.floor(v); }
function wrapAngle(a: number) { return a - tau * Math.round(a / tau); }
const unit = (v: number) => Math.max(0, Math.min(1, v));
/** The slant of the stroke `anew` pulls (rad), and a fixed scatter for its drops. */
const ANEW_LEAN = 0.62;
const some = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };

/** Reuse the four VFX streams. A tell never competes with fading cosmetic particles
 * for a stroke slot. Embers and curls are deterministic at a given simulation time. */
/** The mechanics' own lit test for a patch with a grace (src/mechanics/shared/fire.ts: lit once time + 1e-9 >= born + grace):
 *  painted lit exactly when it can hurt. */
export const LIT_EPS = 1e-9;
/** Seconds of a patch's grace left — 0 exactly when the mechanics count it lit. Their own `lit` (FireZoneView.lit, the
 *  predicate that admits its damage) when the snapshot carries it, read as-is; else the same test on its age. */
export const catchingLeft = (patch: Pick<FireZoneView, 'dangerStart' | 'age' | 'lit'>) => {
  const ds = patch.dangerStart ?? 0;
  if (patch.lit !== undefined) return patch.lit ? 0 : Math.max(2 * LIT_EPS, ds - patch.age);
  return patch.age + LIT_EPS >= ds ? 0 : ds - patch.age;
};

/** An enemy's patch burns in at most this many places (a 2.2 m one has 97). */
const SPOTS = 160;
/** Room that is kept for the small flames where fire will land or lies (the greater fires, drawn before them, leave it free): what will hurt must be seen. */
export const SMALL_FLAMES = 2400;
/** An enemy's fire that cannot hurt for now flares up again this long before it can (s; the Lead's rule). */
const REKINDLE = 0.5;
/** A thrown fire that will not burn after all: its small flames go out within this (s). Without word of its landing they do so this long
 *  after it was due. */
const PUT_OUT = 0.2, LOST = 0.25;
/** Of the small flames of a bolt's mark one stands within this (m) of every place on it: a body is 0.7 m wide. */
const CLOSE = 0.3;
/** The flames it adds stand so far inside a mark's edge, and so far from where a streak begins, for there the bolt still flies its highest (m). */
const RIM = 0.06, HEAD = 0.2;
/** One that hits and sets nothing alight (`burns: false`): its flames leap up once and are gone within this (s), over water in a breath of steam. */
const FLARE = 0.32;

export class Encounters {
  private eye = new T.Vector3(); private right = new T.Vector3(); private up = new T.Vector3();
  private axis = new T.Vector3(); private side = new T.Vector3(); private cross = new T.Vector3();
  private p = new T.Vector3(); private center = new T.Vector3(); private w = new T.Vector3();
  /** Live enemy tells this frame (their bodies' centres and half-heights): area flames fade where they would cover one. */
  readonly tells = Array.from({ length: 8 }, () => new T.Vector3());
  readonly tellSize = new Float32Array(8);
  tellCount = 0;
  private ndc = new T.Vector3(); private ndcTell = new T.Vector3(); private edge = new T.Vector3();
  /** How much of a camera-facing puff at `p` (`size` across) may show: dimmed where it stands in front of a live enemy
   *  tell on screen, so a big burst never hides an attack about to land. */
  private clearOfTells(p: T.Vector3, size: number) {
    if (!this.tellCount) return 1;
    const a = this.ndc.copy(p).project(this.camera), ra = this.radiusOnScreen(p, size * 0.5, a);
    for (let i = 0; i < this.tellCount; i++) {
      const tell = this.tells[i], b = this.ndcTell.copy(tell).project(this.camera);
      if (a.z >= b.z) continue; // behind the tell
      const rb = this.radiusOnScreen(tell, this.tellSize[i], b);
      if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 < (ra + rb) ** 2) return 0.15;
    }
    return 1;
  }
  /** A world radius at `p` in NDC units (vertical), given p's NDC `at`. */
  private radiusOnScreen(p: T.Vector3, r: number, at: T.Vector3) {
    const e = this.edge.copy(p).addScaledVector(this.up, r).project(this.camera);
    return Math.abs(e.y - at.y);
  }
  private scale = new T.Vector3(); private m = new T.Matrix4(); private t = 0;
  private q = new T.Quaternion(); private rot = new T.Quaternion();
  private spine = Array.from({ length: 16 }, () => new T.Vector3());
  /** Live patches; `catching`: seconds left of its grace (`dangerStart`: it cannot hurt yet); `hurt`: how high it hurts
   *  (low fire is drawn no taller); `cool`: seconds left of a burnt-out patch's harmless grey scorch. */
  private zones = Array.from({ length: 24 }, () => Encounters.zone());
  private static zone() {
    return { id: 0, pos: new T.Vector3(), normal: new T.Vector3(), radius: 0, remaining: 0, friendly: false, fresh: false, cold: false, catching: 0, hurt: Infinity, cool: 0, owner: undefined as number | undefined, tint: undefined as Flame | undefined, bolt: false, deckY: undefined as number | undefined, deck: undefined as FireDeck, places: undefined as readonly number[] | undefined, bare: false, struck: false, wet: false, laid: 0, from: new T.Vector3(), side: 0, core: 0, spots: new Float32Array(4 * SPOTS), count: 0 };
  }
  constructor(private camera: T.PerspectiveCamera, private stamps: Batch, private ribbons: Batch, private decals: Batch) {}

  begin(time: number) {
    this.t = time;
    this.eye.copy(z).applyQuaternion(this.camera.quaternion);
    this.right.copy(x).applyQuaternion(this.camera.quaternion);
    this.up.copy(y).applyQuaternion(this.camera.quaternion);
  }
  clear() { this.wiped.clear(); for (const zone of this.zones) { if (zone.remaining > 0) this.wiped.add(zone.id); zone.remaining = zone.cool = 0; } for (const d of this.discs) d.remaining = d.cool = 0; this.pressed.count = 0; }
  extinguish(id: number) {
    for (const zone of this.zones) if (zone.id === id && zone.remaining > 0) this.burnOut(zone);
  }
  /** A patch stops hurting: an enemy's leaves its grey scorch a moment (harmless, and reading so). */
  private burnOut(zone: (typeof this.zones)[number]) {
    zone.remaining = 0; zone.cool = zone.friendly ? 0 : AFTERGLOW;
  }
  ignite(id: number, pos: Vec3, radius: number, duration: number, friendly: boolean, sample?: GroundSampler, dangerStart = 0, hurtHeight?: number, owner?: number, tint?: Flame, deckY?: number) {
    // Its own slot if live; else a free one (a burnt-out scorch only when nothing is free); else the pool GROWS: a live
    // patch is never overwritten (every patch that can hurt is painted). It only grows, so it allocates rarely.
    type Zone = (typeof this.zones)[number];
    let own: Zone | undefined, free: Zone | undefined, scorch: Zone | undefined;
    for (const z of this.zones) {
      if (z.remaining > 0) { if (z.id === id) { own = z; break; } continue; }
      if (z.cool <= 0) free ??= z; else scorch ??= z;
    }
    let slot = own ?? free ?? scorch;
    if (!slot) { slot = Encounters.zone(); this.zones.push(slot); }
    const ground = sample?.(pos.x, pos.z, pos.y);
    slot.id = id; slot.remaining = duration; slot.radius = radius; slot.friendly = friendly;
    slot.pos.copy(pos); slot.normal.copy(ground?.normal ?? y); slot.fresh = true;
    slot.catching = Math.max(0, dangerStart); slot.hurt = hurtHeight !== undefined && hurtHeight > 0 ? hurtHeight : Infinity; slot.cool = 0; slot.owner = owner; slot.tint = tint; slot.deckY = deckY; this.lay(slot, sample);
  }
  /** Where plants must lie flat this frame so that the flames can be seen (the captain): every place an enemy's fire will land or burns, `a`, and the
   *  strip it comes in over, from `b` (else `b` = `a`). World Art bends them (groundCover.ts, `scene.userData.pressed`). The nearest to him, at most
   *  `FLAT`; its records are used again. Empty at once when all is wiped (a respawn, a run's end and start). */
  static readonly FLAT = 24;
  /** So near the player's feet (m) a mark counts here: where its bolt harms him, and the step that takes him out of it. */
  static readonly AT_FEET = 2;
  /** Is the mark at his feet hidden from the camera by something solid? A crate at his back does it, higher than his chest: then neither his feet nor any
   *  flame about them is seen, and he would be hit without a warning (the Lead's row in the stables' yard). While `on`, whatever stands between the camera
   *  and `at` (the middle of what is hidden) may open for it: `scene.userData.hiddenMark`, the same object always, anew every frame. */
  readonly hidden = { on: false, at: { x: 0, y: 0, z: 0 } }; private readonly foot = { x: 0, y: 0, z: 0 };
  /** `sees`: past everything solid, the crate that has opened too, so that it does not shut again for being open. It goes by the mark's places and not by its
   *  flames, which come and go. A mark of which enough can be seen anyway opens nothing. */
  conceal(me: Vec3 | undefined, sees: (at: Vec3) => boolean) {
    const out = this.hidden, at = out.at; out.on = false; if (!me) return; let most = 0;
    for (const d of this.discs) {
      if (d.remaining <= 0 || !d.bolt || !d.tint) continue; let shut = 0, open = 0, x = 0, y = 0, z = 0;
      for (let k = 0; k < d.count; k++) {
        const f = this.foot; f.x = d.spots[4 * k]; f.z = d.spots[4 * k + 2]; const floor = d.spots[4 * k + 1]; f.y = floor + 0.12;
        if (Math.hypot(f.x - me.x, f.z - me.z) > Encounters.AT_FEET || Math.abs(floor - me.y) > 1.5) continue;
        if (sees(f)) open++; else { shut++; x += f.x; y += floor; z += f.z; }
      }
      if (shut > most && (shut > open || open < 8)) { most = shut; out.on = true; at.x = x / shut; at.y = y / shut; at.z = z / shut; }
    }
  }
  readonly pressed: { count: number; list: { a: T.Vector3; b: T.Vector3; radius: number; strength: number }[] } = { count: 0, list: [] };
  private readonly flat: (typeof this.zones)[number][] = [];
  /** The patches that were there when all was wiped: handed in once more (a frozen last frame), they must not press the plants down again (Sol). */
  private readonly wiped = new Set<number>();
  press(near?: Vec3) {
    const flat = this.flat, out = this.pressed; flat.length = 0; for (const z of this.zones) if (z.remaining > 0 && !z.friendly && !this.wiped.has(z.id)) flat.push(z); for (const d of this.discs) if (d.remaining > 0) flat.push(d);
    if (flat.length > Encounters.FLAT && near) flat.sort((p, q) => (p.pos.x - near.x) ** 2 + (p.pos.z - near.z) ** 2 - (q.pos.x - near.x) ** 2 - (q.pos.z - near.z) ** 2);
    out.count = Math.min(Encounters.FLAT, flat.length);
    for (let i = 0; i < out.count; i++) { const z = flat[i], o = out.list[i] ??= { a: new T.Vector3(), b: new T.Vector3(), radius: 0, strength: 0 }; o.a.copy(z.pos); o.b.copy(z.side > 0 ? z.from : z.pos); o.radius = Math.max(z.radius, z.side); o.strength = 1; }
  }
  /** Where a thrown fire will land and burn (`fireDisc`), each in its own slot until it does. The BOLT hits whoever it touches there, on water
   *  too, whether its place takes fire afterwards or not: so its flames stand wherever its thrower says it does (`places`). The patch it leaves is a fire, and lies as one. */
  private discs: (typeof this.zones)[number][] = [];
  announce(owner: number, tellId: number, pos: Vec3, radius: number, left: number, sample?: GroundSampler, tint?: Flame, burns = true, from?: Vec3, side = 0, places?: readonly number[]) {
    if (!(radius > 0) || !(left > 0)) return;
    let d = this.discs.find(q => q.remaining <= 0 && q.cool <= 0); if (!d) this.discs.push(d = Encounters.zone());
    d.id = tellId; d.owner = owner; d.pos.copy(pos); d.normal.copy(sample?.(pos.x, pos.z, pos.y)?.normal ?? y); d.radius = radius; d.catching = left; d.remaining = left + LOST; d.cool = 0; d.friendly = false; d.tint = tint; d.bare = !burns; d.bolt = true; d.places = places; d.struck = false; d.side = from && side > 0 ? side : 0; if (from) d.from.copy(from); this.lay(d, sample);
  }
  /** Its thrower's rule has fewer places for it now (a gate has shut): the flames go from all the others at once. */
  narrow(owner: number, tellId: number, places: readonly number[], sample?: GroundSampler) { for (const d of this.discs) if (d.remaining > 0 && d.owner === owner && d.id === tellId) { d.places = places; this.lay(d, sample); } }
  /** It has landed (its patch goes on from here), or it will not burn (`off`: its flames go out). */
  settle(owner: number, tellId: number, off = false) { for (const d of this.discs) if (d.remaining > 0 && d.owner === owner && d.id === tellId) { d.remaining = 0; if (off) d.cool = PUT_OUT; else if (d.bare) { d.struck = true; d.cool = FLARE; } } }
  private landings(dt: number) {
    for (const d of this.discs) {
      if (d.remaining > 0) { d.remaining -= dt; d.catching = Math.max(1e-3, d.catching - dt); if (d.remaining > 0) this.kindling(d, d.catching); else d.cool = PUT_OUT; }
      else if (d.cool > 0 && (d.cool -= dt) > 0) { if (d.struck) this.flare(d, 1 - d.cool / FLARE); else this.kindling(d, d.catching, d.cool / PUT_OUT); }
    }
  }
  /** It has hit, and nothing burns there (`k` 0..1 through it): the small flames leap up once and go out. No flame of a burning patch, at no moment. */
  private flare(d: (typeof this.zones)[number], k: number) {
    const up = Math.sin(Math.PI * Math.min(1, 0.35 + 0.65 * k)), a = (1 - k) ** 1.5, seed = d.pos.x * 3.7 + d.pos.z * 5.3;
    for (let i = 0; i < d.core; i += 2) {
      const o = 4 * i, f = fixed(i * 5 + seed); this.p.set(d.spots[o], d.spots[o + 1] + 0.1 + (0.25 + 0.5 * f) * k, d.spots[o + 2]);
      if (d.tint) this.tongue(this.p, (0.16 + 0.12 * f) * (1 - 0.5 * k), (0.34 + 0.3 * f) * up, a, d.spots[o + 1]); else this.brush(this.p, Stamp.Bead, (0.16 + 0.12 * f) * (1 - 0.5 * k), (0.34 + 0.3 * f) * up, 0, i % 4 ? orange : ember, a);
    }
    if (d.tint) this.tongues(d.tint);
    if (d.wet) for (let i = 0; i < 5 && d.core; i++) { const o = 4 * Math.floor(d.core * fixed(seed + i)), f = fixed(seed + i * 3); this.p.set(d.spots[o], d.spots[o + 1] + 0.2 + (0.5 + 0.6 * f) * k, d.spots[o + 2]); this.brush(this.p, Stamp.Mist, 0.5 + 0.7 * k, 0.6 + 0.8 * k, 0, bone, 0.5 * Math.sin(Math.PI * Math.min(1, 0.15 + k))); }
  }
  /** `held`: the seconds until an owner's fire can hurt again (0: it can now). `tintOf`: whose fire a patch is, for one first met in a
   *  snapshot (its event names its owner; the view does not). */
  hazards(dt: number, snapshots?: readonly FireZoneView[], sample?: GroundSampler, held?: (owner: number) => number, tintOf?: (id: number) => Flame | undefined) {
    // A complete snapshot wins over elapsed-time estimates and missing events.
    // Keep sampled normals for stationary patches rather than raycasting per frame.
    if (snapshots) {
      for (const zone of this.zones) zone.fresh = false;
      for (const patch of snapshots) {
        let cached = false;
        for (const zone of this.zones) {
          if (zone.remaining <= 0 || zone.id !== patch.id || zone.pos.distanceToSquared(patch.pos) > 1e-6) continue;
          if (zone.radius !== patch.radius || zone.deckY !== patch.deckY) {
            zone.radius = patch.radius; zone.deckY = patch.deckY; this.lay(zone, sample);
          }
          zone.remaining = patch.duration - patch.age;
          zone.friendly = patch.faction === 'player'; zone.fresh = true; cached = true;
          zone.catching = catchingLeft(patch);
          zone.hurt = patch.hurtHeight !== undefined && patch.hurtHeight > 0 ? patch.hurtHeight : Infinity;
          break;
        }
        if (!cached) {
          this.ignite(patch.id, patch.pos, patch.radius, patch.duration - patch.age, patch.faction === 'player', sample,
            catchingLeft(patch), patch.hurtHeight, undefined, tintOf?.(patch.id), patch.deckY);
        }
      }
      for (const zone of this.zones) if (!zone.fresh && zone.remaining > 0) this.burnOut(zone);
      for (const id of this.wiped) { let there = false; for (const q of snapshots) if (q.id === id) { there = true; break; } if (!there) this.wiped.delete(id); }
    }
    const now = this.solids?.() ?? 0; for (const z of this.zones) if (z.remaining > 0 && z.laid !== now) this.lay(z, sample); for (const d of this.discs) if (d.remaining > 0 && d.laid !== now) this.lay(d, sample);
    // Only what warns with small flames takes room among the strokes: ground that burns already is drawn elsewhere (lowFire.ts). Each spot has the
    // same part of it; what the small ones leave over goes to the others.
    const asks = this.asks; asks.length = 0; for (const z of this.zones) if (z.remaining > 0 && !z.friendly && Math.max(z.catching, held && z.owner !== undefined ? held(z.owner) : 0) > LIT_EPS) asks.push(Encounters.shows(z)); for (const d of this.discs) if (d.remaining > 0 || d.cool > 0) asks.push(Encounters.shows(d));
    let room = SMALL_FLAMES, left = asks.length, wanted = 0; this.most = Infinity; for (let i = 0; i < asks.length; i++) wanted += asks[i]; if (wanted > room) { asks.sort((a, b) => a - b); for (const n of asks) { const part = Math.floor(room / left); if (n > part) { this.most = Math.max(1, part); break; } room -= n; left--; } }
    this.landings(dt); let active = 0;
    for (const zone of this.zones) { if (zone.remaining > 0) active++; zone.cold = zone.catching - (zone.fresh ? 0 : dt) > LIT_EPS || (!!held && zone.owner !== undefined && held(zone.owner) > LIT_EPS); }
    for (const zone of this.zones) {
      if (zone.remaining <= 0) {
        // Burnt out: its harmless grey scorch, fading.
        if (zone.cool > 0) { zone.cool -= dt; if (zone.cool > 0) this.scorch(zone.pos, zone.radius, zone.normal, zone.cool / AFTERGLOW); }
        continue;
      }
      if (!zone.fresh) { zone.remaining -= dt; zone.catching = Math.max(0, zone.catching - dt); }
      zone.fresh = false;
      if (zone.remaining <= 0) { this.burnOut(zone); continue; }
      if (zone.friendly) { if (zone.catching > LIT_EPS) this.catching(zone.pos, zone.radius, zone.normal); else this.fire(zone.pos, zone.radius, zone.normal, zone.remaining, active > 4, zone.hurt); continue; }
      const still = held && zone.owner !== undefined ? held(zone.owner) : 0, left = Math.max(zone.catching, still);
      if (zone.catching <= LIT_EPS && still > REKINDLE) this.smoulder(zone); // (it has burnt, and will again: nothing hurts for now)
      else if (left > LIT_EPS) this.kindling(zone, left); else this.burning(zone, active > 4);
    }
  }
  private depth(p: T.Vector3) { return this.eye.dot(this.camera.position) - this.eye.dot(p); }
  private brush(p: T.Vector3, tile: Stamp, width: number, h: number, angle: number, color: T.Color, opacity = 1, heel = 0) {
    const d = this.depth(p);
    if (d < 0.36 || opacity <= 0) return;
    const zoom = Math.max(this.camera.projectionMatrix.elements[0], this.camera.projectionMatrix.elements[5]);
    const limit = unit(0.84 * d / (Math.max(width, h) * zoom));
    this.q.copy(this.camera.quaternion).multiply(this.rot.setFromAxisAngle(z, angle));
    this.m.compose(p, this.q, this.scale.set(width * limit, h * limit, 1));
    this.stamps.add(this.m, color, opacity * unit((d - 0.36) / 1.1), tile, heel);
  }
  private ring(p: T.Vector3, r: number, normal: T.Vector3, axis: T.Vector3, angle: number, arc: number, width: number, color: T.Color, alpha = 1, lift = 0.04) {
    this.cross.crossVectors(normal, axis).normalize();
    this.m.makeBasis(axis, this.cross, normal).scale(this.scale.set(r, r, lift)).setPosition(p);
    this.ribbons.add(this.m, color, alpha, angle, arc, width);
  }
  /** A brushed tongue of fire: its ink edge, laid a little to one side like a loaded brush, then the game's scarlet,
   *  orange and gold-ember tongues inside it (the warm core). */
  private flame(p: T.Vector3, h: number, twist: number, alpha: number) {
    this.w.copy(p).addScaledVector(this.right, 0.09 * h);
    this.brush(this.w, Stamp.Rise, h * 0.96, h * 1.12, twist + 0.08, fireInk, alpha * 0.85);
    this.brush(p, Stamp.Rise, h * 0.86, h, twist, scarlet, alpha);
    this.w.copy(p).addScaledVector(this.right, -0.07 * h); this.w.y -= h * 0.079;
    this.brush(this.w, Stamp.Rise, h * 0.51, h * 0.78, twist - 0.13, orange, alpha);
    this.brush(this.w, Stamp.Rise, h * 0.31, h * 0.45, twist + 0.1, ember, alpha);
  }

  /** A fine continuous hot rim is the exact damage radius. The heavier loaded
   * stroke and windblown vermilion tongues sit inside it, not outside. */
  fire(pos: Vec3, r: number, normal: Vec3, remaining: number, sparse = false, hurt = Infinity) {
    if (remaining <= 0 || r <= 0) return;
    const n = this.axis.copy(normal).normalize();
    const a = this.side.copy(x).projectOnPlane(n).normalize();
    const center = this.center.copy(pos).addScaledVector(n, 0.067);
    // Full heat for as long as it hurts (it never looks cooler, or safer, than it is); then its grey scorch.
    const t = this.t, heat = 1;
    this.ring(center, r, n, a, 0, tau, 0.11, ink);
    this.ring(center, r * 0.972, n, a, t, tau, 0.23, steel, 1, 0.09);
    this.ring(center, r * 0.993, n, a, 1.3 - t * 1.6, tau, 0.072, ice, 1, 0.085);
    this.ring(center, r * 0.74, n, a, t * 1.7, 5.6, 0.56, scarlet, 0.72, 0.06);
    const b = this.cross.crossVectors(n, a);
    // The glow on the scorched ground, and a splash of soot over it.
    this.m.makeBasis(a, b, n).scale(this.scale.set(2.12 * r, 2.12 * r, 1)).setPosition(center);
    this.decals.add(this.m, steel, 0.72, Stamp.Mist);
    this.m.makeBasis(b, a, n).scale(this.scale.set(1.9 * r, 1.9 * r, 1)).setPosition(center);
    this.decals.add(this.m, smoke, 0.7, Stamp.Spill);
    // A few flicks swirling with the patch's edge (not a fence of equal tongues): fewer, of varied heights, each
    // leaning along the circle as the camera sees it.
    const count = Math.min(sparse ? 6 : 12, Math.ceil(5 * r + 4));
    const ar = a.dot(this.right), br = b.dot(this.right);
    for (let i = 0; i < count; i++) {
      const th = i * 2.39996 + 0.09 * Math.sin(i + t * 2);
      const phase = (0.88 * t + i * 0.607) % 1;
      const dist = r * (i % 3 ? 0.78 + 0.08 * Math.sin(i * 7) : 0.6 * (i % 7) / 7);
      const tall = 0.55 + 0.45 * ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
      // Low fire looks low: no tongue taller than the patch hurts (a player must believe he can jump it).
      const h = Math.min((0.34 + (0.5 + 0.22 * Math.sin(i)) * Math.sin(Math.PI * phase)) * heat * (0.6 + 0.7 * tall), hurt * 0.95);
      const p = this.p.copy(center).addScaledVector(a, dist * Math.cos(th)).addScaledVector(b, dist * Math.sin(th));
      p.y += h * 0.41;
      const lean = -0.95 * (-Math.sin(th) * ar + Math.cos(th) * br) + 0.12 * Math.sin(th + t * 3);
      this.flame(p, h * 0.74, lean, 0.71);
      p.y += 1.5 * phase; p.x += phase * phase * 0.55;
      if (sparse) continue;
      // Ash, not smoke puffs: dry flecks of ink drifting up and fading.
      if (i % 2) this.brush(p, Stamp.Brush, 0.22 + 0.2 * phase, 0.06, th * 3, ash, 0.7 * (1 - phase));
      this.brush(p, Stamp.Brush, 0.048 + phase * 0.15, 0.052, 1.2 + 0.28 * Math.sin(i), i % 2 ? ember : ink, 1 - phase);
    }
  }
  /** The flame over his open palm (his picture): a round white-hearted belly and a tail that snakes up off it. `power`
   *  0..1 is its size: a pilot light, to a head-high plume at the end of his charge. */
  palmFlame(at: Vec3, power: number, f: Flame) {
    if (power <= 0) return;
    const t = this.t, s = 0.2 + 0.42 * power, root = this.center.copy(at);
    for (let i = 3; i >= 1; i--) { // (the tail first, the belly over it)
      const k = i / 3, sway = Math.sin(t * 5.5 - i * 1.5) * 0.34 * s * k;
      this.p.copy(root).addScaledVector(this.right, sway); this.p.y += s * (0.3 + 1.15 * i * (0.45 + 0.3 * power));
      const h = s * (1.25 - 0.27 * i);
      this.brush(this.p, Stamp.Rise, h * 0.74, h * 1.35, -sway * 1.6, fireInk, 0.8);
      this.brush(this.p, Stamp.Rise, h * 0.64, h * 1.24, -sway * 1.6, f.edge, 1); // (the rim round every tongue: black fire must show in shade)
      if (i < 3) this.brush(this.p, Stamp.Rise, h * 0.36, h * 0.84, -sway * 1.6, f.body, 1);
    }
    const breathe = 1 + 0.07 * Math.sin(t * 13);
    this.p.copy(root); this.p.y += s * 0.28;
    this.brush(this.p, Stamp.Bead, s * 1.42 * breathe, s * 1.5, 0, fireInk, 0.9);
    this.brush(this.p, Stamp.Bead, s * 1.24 * breathe, s * 1.32, 0, f.edge, 1);
    this.brush(this.p, Stamp.Bead, s * 0.92 * breathe, s * 1.0, 0, f.body, 1);
    this.p.y -= s * 0.12;
    this.brush(this.p, Stamp.Bead, s * 0.6, s * 0.64, 0, f.heart, 1);
  }
  /** His bolt: a small ball of his fire, white at its heart, a short tail of it curling behind. */
  sorcererBolt(pos: Vec3, vel: Vec3, f: Flame) {
    const dir = this.axis.copy(vel), hanging = dir.lengthSq() < .04;
    if (hanging) dir.set(0, -1, 0); else dir.normalize();
    const angle = Math.atan2(dir.dot(this.up), dir.dot(this.right)) - Math.PI / 2;
    // Heat rises even when looking straight down the flight path.
    const phase = this.t * 17 + pos.x * 1.3 + pos.z * 0.4;
    const back = Math.PI + angle, face = Math.abs(dir.dot(this.eye));
    const lean = Math.atan2(Math.sin(back), Math.cos(back) + face ** 5 * 1.3);
    for (let i = hanging ? 2 : 5; i >= 1; i--) {
      const s = Math.sin(phase + i * 1.6), u = i / 5;
      const p = this.p.copy(pos).addScaledVector(dir, -u * 0.85);
      p.y += u * u * (0.32 + 0.46 * face); p.addScaledVector(this.right, s * u * 0.09);
      if (i > 2) this.brush(p, Stamp.Mist, 0.65, 0.8, s, smoke, 0.55);
      this.brush(p, Stamp.Rise, 0.48 - u * 0.34, 0.62 - u * 0.34, lean + 0.32 * s, f.spark, 1 - u * 0.74);
      if (i > 2) this.brush(p.addScaledVector(this.right, s * 0.24), Stamp.Orb, 0.061, 0.115, s, f.small, 0.95);
    }
    this.p.copy(pos);
    // ProjectileView carries no radius. The Sorcerer's fireBolt hits at 0.25 m.
    const flick = Math.sin(phase) * 0.24;
    this.brush(this.p, Stamp.Orb, 0.5, 0.5, lean, f.body);
    this.brush(this.p, Stamp.Orb, 0.47, 0.47, lean + flick, f.edge);
    for (let i = -1; i <= 1; i++) {
      const p = this.p.copy(pos).addScaledVector(dir, -0.17);
      p.y += 0.18 * face; p.addScaledVector(this.right, i * 0.105 * face);
      this.brush(p, Stamp.Rise, 0.27, 0.56 + 0.12 * Math.sin(phase + i), lean + i * 0.48 + flick, i ? f.spark : f.small);
    }
    this.p.copy(pos);
    this.brush(this.p, Stamp.Orb, 0.36, 0.39, lean - flick, f.spark);
    this.brush(this.p, Stamp.Orb, 0.21, 0.32 + flick * 0.2, lean + flick, f.heart);
  }
  /** Held up by nothing: a few dry strokes of ink turning slowly under his feet while he hovers. No ring on the ground: a
   *  ring there would read as a place that hurts. */
  hoverWisps(pos: Vec3, f: Flame) {
    for (let i = 0; i < 5; i++) {
      const a = i * tau / 5 + this.t * 1.7, r = 0.34 + 0.05 * Math.sin(this.t * 3 + i);
      this.p.set(pos.x + r * Math.cos(a), pos.y - 0.1 - 0.05 * (i % 3), pos.z + r * Math.sin(a));
      this.brush(this.p, Stamp.Brush, 0.5, 0.075, 0.25 * Math.sin(a), i % 2 ? ink : f.edge, 0.75);
    }
  }
  /** Struck out of his cast and whirled about in the air (`k` 0..1 through it): loops of ink and his fire's rim thrown round
   *  him, opening and thinning as he steadies, and shreds of the broken flame spinning off. The player earned this moment. */
  tumble(pos: Vec3, height: number, k: number, f: Flame) {
    const mid = this.center.copy(pos); mid.y += height * 0.5;
    const open = 0.55 + 0.75 * unit(k * 1.4), fade = unit(2.4 * (1 - k)), spin = this.t * 15;
    for (let i = 0; i < 3; i++) {
      // Three loops, each on its own tilted plane through him.
      const a = 0.9 * (i - 1) + spin * 0.08, n = this.axis.copy(this.eye).addScaledVector(this.up, 1.1 * Math.cos(a)).addScaledVector(this.right, 0.9 * Math.sin(a)).normalize();
      const along = this.side.copy(this.right).projectOnPlane(n).normalize(), r = height * open * (0.5 + 0.13 * i);
      this.ring(mid, r, n, along, spin + i * 2.1, 3.9 - 1.6 * k, 0.24, ink, fade);
      this.ring(mid, r * 1.03, n, along, spin + 0.2 + i * 2.1, 3.3 - 1.6 * k, 0.09, f.edge, fade);
    }
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4 + spin * 0.5, r = height * (0.35 + 0.9 * k) * (0.8 + 0.2 * Math.sin(i * 5));
      this.p.copy(mid).addScaledVector(this.right, r * Math.cos(a)).addScaledVector(this.up, r * 0.8 * Math.sin(a) - 0.6 * k * k);
      this.brush(this.p, Stamp.Rise, 0.26, 0.42, a, f.edge, fade);
      this.brush(this.p, Stamp.Rise, 0.15, 0.28, a, f.body, fade);
    }
  }
  /** Whether this spot lies well inside another patch of an enemy's: no edge is shown there. `hot`: only one that burns now counts, not one
   *  that is catching or held (a fire's rim is not hidden by a fire that is not there). */
  private within(x: number, z: number, self: Vec3, inset = -1, hot = false) {
    for (const q of this.zones) if (q.remaining > 0 && !q.friendly && !(hot && q.cold) && (q.pos.x - self.x) ** 2 + (q.pos.z - self.z) ** 2 > 0.01 && (q.pos.x - x) ** 2 + (q.pos.z - z) ** 2 < (inset < 0 ? q.radius * 0.93 : Math.max(0, q.radius - inset)) ** 2) return true;
    return false;
  }
  /** The low flames of the enemies' patches go here (set by the effects). */
  low?: LowFire;
  deckAt?: DeckAt;
  /** How far a straight line from `from` to `to` runs before something solid (0..1), and the water's surface at a point (NaN: none): set by
   *  the effects; without them nothing shelters and all is dry. */
  clearTo?: (from: Vec3, to: Vec3) => number;
  water?: (x: number, z: number) => number;
  /** The most small flames a spot may show this frame (Infinity: all of them), and how many each asks for. */
  private most = Infinity; private readonly asks: number[] = [];
  private static shows(z: { count: number; spots: Float32Array; tint?: Flame }) { let n = 0; for (let k = 0; k < z.count; k++) if (z.spots[4 * k + 3] < 0 || k % 2 === 0) n++; return z.tint ? 3 * n : n; }
  /** Changes whenever a gate, a seal or a ward opens or shuts: his fire asks its cover on every step, so its places are found anew then. */
  solids?: () => number;
  /** Where an enemy's patch burns, found once as it is lit: a row of places along its rim and a field of them within, each on its own ground.
   *  None beyond a wall as seen from its middle, none on water, none where the ground lies out of its reach.
   *  Its small flames stand there first, then its fire: no flame, no harm. */
  private lay(zone: (typeof this.zones)[number], sample?: GroundSampler) {
    zone.count = 0; zone.wet = false; zone.laid = this.solids?.() ?? 0; if (zone.friendly) return;
    const c = zone.pos, r = zone.radius, seed = c.x * 3.1 + c.z * 7.7, rim = Math.ceil(tau * r * 3.4), field = Math.ceil(Math.PI * r * r * 4.2), rays = this.rays, n = rays.length;
    // (cover as his fire asks it, from its middle to his feet, 0.5 m over both: for one who stands there and for one as high over it as it still
    // burns, in a jump or on something low; and level up there, for close behind a low wall he is seen over it the steeper)
    const top = 0.5 + Math.min(zone.hurt, 1.8), way = (x: number, z: number, from: number, to: number) => this.clearTo!({ x: c.x, y: c.y + from, z: c.z }, { x, y: c.y + to, z });
    if (zone.bolt) rays.fill(r); else for (let q = 0; q < n; q++) { const th = tau * q / n, x = c.x + r * Math.cos(th), z = c.z + r * Math.sin(th); let t = 1; if (this.clearTo && (t = way(x, z, 0.5, 0.5)) < 1) t = Math.max(t, way(x, z, 0.5, top), way(x, z, top, top)); rays[q] = r * t; }
    // (one that lies on something burns whoever jumps up beside it, too: its flames stand on the ground there. Her low fire lies on the ground itself)
    const under = zone.hurt < 1.8 ? 0.6 : 1.9;
    const deck = zone.deck = zone.bolt ? undefined : this.deckAt?.(c, r, zone.deckY);
    for (let i = 0; i < rim + field && zone.count < SPOTS; i++) {
      const s = i * 13 + seed, edge = i < rim, th = (edge ? tau * (i + 0.15 + 0.7 * fixed(s)) / rim : i * 2.39996 + fixed(s)) % tau, d = edge ? r : Math.max(0, r - 0.25) * Math.sqrt((i - rim + 0.5) / field), q = Math.floor(th / tau * n) % n;
      if (d > Math.max(rays[q], rays[(q + 1) % n]) + 1e-6) continue;
      let px = c.x + d * Math.cos(th), pz = c.z + d * Math.sin(th), py: number;
      if (zone.bolt) { py = this.stands(zone, px, pz, sample); if (Number.isNaN(py)) continue; px = this.spot.x; pz = this.spot.z; }
      else if (deck) { py = deck.height(px, pz); if (!Number.isFinite(py)) continue; }
      else { py = sample?.(px, pz, c.y)?.y ?? c.y; if ((this.water?.(px, pz) ?? NaN) > py + 0.05 || py < c.y - under || py > c.y + 1.8) continue; }
      const k = 4 * zone.count++; zone.spots[k] = px; zone.spots[k + 1] = py; zone.spots[k + 2] = pz; zone.spots[k + 3] = edge ? i : -1 - i;
    }
    zone.core = zone.count; if (zone.side > 0) this.slant(zone, sample); if (zone.bolt) this.close(zone, sample);
  }
  /** What he stands on at (`px`, `pz`) of a bolt's mark, NaN where it does not harm him. That is decided once, by the rule of the hit itself, and comes as
   *  `places` (contract.ts); nothing of it is worked out here. Without them the whole mark counts, on the ground or on the water over it.
   *  `spot` = where its flame stands: there, if places lie all round it; else, at any edge of them, on the nearest place itself. So none ever stands past
   *  what harms, behind a gate's thin leaf for one (Sol), and none on a place that has one. */
  private readonly spot = { x: 0, z: 0 };
  private stands(zone: (typeof this.zones)[number], px: number, pz: number, sample?: GroundSampler) {
    const at = zone.places, w = this.water?.(px, pz) ?? NaN; let y = NaN;
    this.spot.x = px; this.spot.z = pz;
    if (at) {
      let best = 0.15 ** 2, near = -1, round = 0;
      for (let k = 0; k + 2 < at.length; k += 3) {
        const dx = at[k] - px, dz = at[k + 2] - pz, d = dx * dx + dz * dz; if (d > 0.3 ** 2) continue;
        round |= 1 << ((dx > 0 ? 1 : 0) + (dz > 0 ? 2 : 0)); if (d <= best) { best = d; near = k; }
      }
      if (near < 0) return NaN; y = at[near + 1];
      if (round !== 15) {
        const x = this.spot.x = at[near], z = this.spot.z = at[near + 2];
        for (let q = 0; q < zone.count; q++) if ((zone.spots[4 * q] - x) ** 2 + (zone.spots[4 * q + 2] - z) ** 2 < 0.03 ** 2) return NaN;
      }
      if (Math.abs(w - y) < 0.05) zone.wet = true; return y;
    }
    y = sample?.(px, pz, zone.pos.y)?.y ?? zone.pos.y; if (w > y + 0.05) { zone.wet = true; y = w; } return y;
  }
  /** A bolt comes in at a slant and hits whoever stands under its last metres: the same small flames, from under the place where it is down to his
   *  head (`from`) to where it lands, strewn over the whole width that it hits. Fewer there and more toward the landing, which says where it comes
   *  from; no row and no edge of them, so that it never looks like a line. They go as it lands: nothing burns there. */
  private slant(zone: (typeof this.zones)[number], sample?: GroundSampler) {
    const a = zone.from, c = zone.pos, dx = c.x - a.x, dz = c.z - a.z, len = Math.hypot(dx, dz); if (len < 0.3) return;
    const ux = dx / len, uz = dz / len, seed = a.x * 5.3 + a.z * 2.9, n = Math.ceil(2 * zone.side * len * 3.2);
    for (let i = 0; i < n && zone.count < SPOTS; i++) {
      const q = (i + 0.15 + 0.7 * fixed(i * 7 + seed)) / n, k = Math.sqrt(1 + 3 * q) - 1, off = zone.side * 0.94 * (2 * ((i * 0.61803 + fixed(seed)) % 1) - 1), px = a.x + dx * k - uz * off, pz = a.z + dz * k + ux * off;
      if ((px - c.x) ** 2 + (pz - c.z) ** 2 < (0.9 * zone.radius) ** 2) continue; // (the disc's own are there)
      const py = this.stands(zone, px, pz, sample); if (Number.isNaN(py)) continue;
      const o = 4 * zone.count++; zone.spots[o] = this.spot.x; zone.spots[o + 1] = py; zone.spots[o + 2] = this.spot.z; zone.spots[o + 3] = -1 - i;
    }
  }
  /** Nobody on it stands beside the flames: wherever a body could stand on the mark of a bolt without touching one (none within `CLOSE`, at the landing a
   *  third less), another is added, a little off its place so that they never stand in rows (the Lead: no gap wider than his body). */
  private close(zone: (typeof this.zones)[number], sample?: GroundSampler) {
    const c = zone.pos, a = zone.from, span = zone.side > 0 ? Math.hypot(c.x - a.x, c.z - a.z) : 0, long = span > 0.3 ? span : 0, ux = long > 0 ? (c.x - a.x) / long : 0, uz = long > 0 ? (c.z - a.z) / long : 1, r = zone.radius, side = Math.max(r, zone.side), seed = c.x * 2.3 + c.z * 4.1, at = zone.places; let n = 0;
    // (none on its very edge or past it: the bolt only just grazes whoever stands there. The places keep clear of it themselves)
    const inside = (x: number, z: number): [number, number] => {
      if (at) return [x, z];
      const d = Math.hypot(x - c.x, z - c.z), u = (x - a.x) * ux + (z - a.z) * uz, v = (z - a.z) * ux - (x - a.x) * uz, w = zone.side - RIM;
      if (d <= r - RIM || (long > 0 && u >= HEAD && u <= long && Math.abs(v) <= w)) return [x, z];
      if (long === 0 || d < r + RIM) return [c.x + (x - c.x) * (r - RIM) / d, c.z + (z - c.z) * (r - RIM) / d];
      const on = clamp(u, HEAD, long), to = clamp(v, -w, w); return [a.x + ux * on - uz * to, a.z + uz * on + ux * to];
    };
    const place = (px: number, pz: number) => {
      const k = long > 0 ? unit(1 - Math.hypot(px - c.x, pz - c.z) / long) : 1, lim = (CLOSE * (1 - k / 3)) ** 2; n++;
      for (let q = 0; q < zone.count; q++) if ((zone.spots[4 * q + 3] < 0 || q % 2 === 0) && (zone.spots[4 * q] - px) ** 2 + (zone.spots[4 * q + 2] - pz) ** 2 < lim) return; // (of those on the rim every other one is shown)
      const off = 0.1 * (fixed(n * 3 + seed) - 0.5); let [x, z] = inside(px + off * ux, pz + off * uz), py = this.stands(zone, x, z, sample); if (Number.isNaN(py)) { [x, z] = inside(px, pz); py = this.stands(zone, x, z, sample); } if (Number.isNaN(py) || zone.count >= SPOTS) return;
      const o = 4 * zone.count++; zone.spots[o] = this.spot.x; zone.spots[o + 1] = py; zone.spots[o + 2] = this.spot.z; zone.spots[o + 3] = -500 - n;
    };
    if (at) { for (let k = at.length - 3; k >= 0; k -= 3) place(at[k], at[k + 2]); return; }
    for (let u = long + 0.94 * r; u > -0.01; u -= 0.1) for (let v = -0.94 * side; v <= 0.95 * side; v += 0.94 * side / 6) { const over = u - long; if (over * over + v * v < (0.94 * r) ** 2 || (over <= 0 && Math.abs(v) <= 0.95 * zone.side)) place((long > 0 ? a.x + ux * u : c.x + ux * u) - uz * v, (long > 0 ? a.z + uz * u : c.z + uz * u) + ux * v); }
  }
  private rays = new Float64Array(48); private readonly deeper = new T.Color();
  /** The stone under an enemy's patch: scorched, and `hot` (0..1) with what burns on it. */
  private scorched(zone: (typeof this.zones)[number], hot: number) {
    if (zone.deck) return; // A single uncut decal would hang over the lip.
    const n = this.axis.copy(zone.normal).normalize(), a = this.side.copy(x).projectOnPlane(n).normalize(), b = this.cross.crossVectors(n, a), r = zone.radius, center = this.center.copy(zone.pos).addScaledVector(n, 0.067);
    if (hot > 0) { this.m.makeBasis(a, b, n).scale(this.scale.set(2 * r, 2 * r, 1)).setPosition(center); this.decals.add(this.m, zone.tint?.edge ?? scarlet, 0.72 * hot, Stamp.Mist); }
    const size = (zone.tint ? 2.25 : 1.9) * r;
    this.m.makeBasis(b, a, n).scale(this.scale.set(size, size, 1)).setPosition(center); this.decals.add(this.m, smoke, zone.tint ? 0.94 : 0.7, Stamp.Spill);
  }
  /** An enemy's burning patch: a field of flames (lowFire.ts), the higher ones along its rim — where patches overlap, along the rim of them
   *  all — and low ones within. His pools reverse this: a low rim and taller, windblown tips above the hot centre. */
  private burning(zone: (typeof this.zones)[number], sparse: boolean) {
    this.scorched(zone, 1);
    const tall = Math.min(1.05, zone.hurt * 0.95), c = zone.pos;
    for (let k = 0; k < zone.count; k++) {
      const o = 4 * k, i = zone.spots[o + 3], edge = i >= 0, s = (edge ? i : -1 - i) * 13 + c.x * 3.1 + c.z * 7.7;
      // Thin after sampling cover. Keep the warning, small marks and other casters intact.
      if (zone.tint && zone.radius > 1 && i % (edge ? 4 : 3) !== 0) continue;
      const w = zone.tint ? 0.43 + 0.19 * fixed(s + 4) : 0.3 + 0.34 * fixed(s + 4); let px = zone.spots[o], pz = zone.spots[o + 2];
      if (edge) { // (in by as much of its own half width as reaches over the rim from here)
        const dx = (px - c.x) / zone.radius, dz = (pz - c.z) / zone.radius, d = Math.min(zone.radius, 0.04 + 0.47 * w * Math.abs(dx * this.right.x + dz * this.right.z) + 0.14 * fixed(s + 1)); px -= dx * d; pz -= dz * d;
        if (this.within(px, pz, c, 0.3, true)) continue; // (another patch burns there: no rim)
      }
      const py = zone.deck ? zone.deck.height(px, pz) : zone.spots[o + 1];
      if (!Number.isFinite(py)) continue; // rim pulled in behind a post
      const middle = edge ? 0 : unit(1 - Math.hypot(px - c.x, pz - c.z) / zone.radius);
      const h = zone.tint ? 0.5 + 0.5 * middle + 0.1 * fixed(s + 3) : 1.08 * tall * (edge ? 0.48 + 0.52 * fixed(s + 3) ** 1.2 : 0.32 + 0.36 * fixed(s + 3));
      const rx = px - c.x, rz = pz - c.z, far = Math.hypot(rx, rz) || 1, side = (rx * this.right.x + rz * this.right.z) / far, room = Math.max(0, zone.radius - far) / Math.max(1e-3, Math.abs(side)); // (nothing of it drawn past the patch)
      this.low?.add(px, py + 0.035, pz, s, w, h, h * (zone.tint ? (0.32 + 0.07 * Math.sin(this.t * 4)) * (0.8 * this.right.x + 0.6 * this.right.z) : 0.6 * (fixed(s + 5) - 0.5)), side < 0 ? room : 99, side > 0 ? room : 99, zone.tint);
    }
  }
  /** An enemy's patch about to burn (`left`: s until it does): small flames break out all over it, wherever it will burn, and light the stone
   *  unevenly; nothing is drawn round it. */
  private kindling(zone: (typeof this.zones)[number], left: number, fade = 1) {
    const n = this.axis.copy(zone.normal).normalize(), a = this.side.copy(x).projectOnPlane(n).normalize(), b = this.cross.crossVectors(n, a), t = this.t, near = 1 - Math.min(1, left / 0.5), r = zone.radius, seed = zone.pos.x * 3.7 + zone.pos.z * 5.3;
    // The light of what is about to burn, on the stone: hers and the Shogun's, as approved. Under a sorcerer's there is none, the small flames warn alone.
    for (let i = 0; i < 5 && zone.count && !zone.tint; i++) {
      const o = 4 * Math.floor(zone.count * fixed(seed + i)), w = r * (0.8 + 0.35 * fixed(seed + i + 3)), live = 0.72 + 0.28 * Math.sin(t * (7 + 4 * fixed(i + seed)) + i * 2), pull = Math.max(0, 1 - 0.45 * w / r);
      this.p.set(zone.pos.x + (zone.spots[o] - zone.pos.x) * pull, zone.spots[o + 1] + 0.05, zone.pos.z + (zone.spots[o + 2] - zone.pos.z) * pull);
      this.m.makeBasis(a, b, n).scale(this.scale.set(w, w * 0.8, 1)).setPosition(this.p); this.decals.add(this.m, i % 2 ? orange : vermilion, (0.5 + 0.35 * near) * live * fade, Stamp.Mist);
    }
    let shown = 0; const part = this.most === Infinity ? 1 : Math.min(1, this.most / Math.max(1, Encounters.shows(zone)));
    for (let k = 0; k < zone.count; k++) {
      const o = 4 * k, edge = zone.spots[o + 3] >= 0; if (edge && k % 2) continue;
      const j = shown++; if (part < 1 && Math.floor((j + 1) * part + 1e-9) === Math.floor(j * part + 1e-9)) continue; // (more at once than there is room for: each keeps its part, all over it)
      const life = t * (0.9 + 0.7 * fixed(k + seed)) + fixed(k * 3 + seed), c = Math.floor(life), u = life - c, h = k * 5 + (c % 53) * 0.61 + seed, size = (zone.tint ? 1.35 : 1) * (0.1 + 0.07 * fixed(h + 3)) * (1 - 0.5 * u) * (0.85 + 0.35 * near), pull = edge && !zone.places ? 1 - (0.1 + 0.12 * fixed(h + 1)) / r : 1; // (a sorcerer's places keep off the edge themselves: drawn inward, a flame could cross a gate that shut between them)
      const p = this.p.set(zone.pos.x + (zone.spots[o] - zone.pos.x) * pull, zone.spots[o + 1] + 0.06 + 0.3 * u ** 1.5, zone.pos.z + (zone.spots[o + 2] - zone.pos.z) * pull);
      if (zone.deck) {
        const floor = zone.deck.height(p.x, p.z); if (!Number.isFinite(floor)) continue;
        p.y = floor + 0.06 + 0.3 * u ** 1.5;
      }
      if (edge && this.within(p.x, p.z, zone.pos)) continue; // (only along the rim of them all)
      // (his outer bolts land far off to the side: from 9 m off the camera on, all of it at 16, his small flames stand taller and in a deeper colour, so
      // that they are found as easily as those at the player's feet. On the same feet, and no wider: none leaves its place)
      const far = zone.tint ? unit((this.depth(p) - 9) / 7) : 0, tall = size * (1.7 + 2 * u), come = Math.min(1, u * 14);
      if (zone.tint) { p.y += 0.7 * tall * far; this.tongue(p, size * 1.5, tall * (1 + 1.4 * far), come * Math.min(1, 3.2 * (1 - u)) * fade, zone.spots[o + 1]); }
      else this.brush(p, Stamp.Bead, size * 1.5, tall, 0, u < 0.45 ? ember : orange, come * (1 - u) ** 0.8 * fade);
    }
    if (zone.tint) this.tongues(zone.tint);
  }
  /** One small flame of his, `w` wide and `h` high, to be painted with the others of its place by `tongues`. What of it would lie under the `floor`
   *  is not cut off by the ground (a straight edge, seen from near): its tip stays where it is, and it ends whole and round on the floor. */
  private tongue(p: Vec3, w: number, h: number, alpha: number, floor: number) { const tip = p.y + h / 2; if (tip - h < floor) { h = Math.max(0.02, tip - floor); p.y = tip - h / 2; } if (6 * this.lit + 6 > this.lick.length) return; const o = 6 * this.lit++, q = this.lick; q[o] = p.x; q[o + 1] = p.y; q[o + 2] = p.z; q[o + 3] = w; q[o + 4] = h; q[o + 5] = alpha; }
  private readonly lick = new Float64Array(6 * SPOTS); private lit = 0;
  /** His small flames look as his bolt does, so that they are found as easily, on snow as on a path (the captain): ink round a deep violet body, a small
   *  light heart low in it. All the ink first, so that flames which touch stand in one outline and none blackens its neighbour. */
  private tongues(f: Flame) {
    const q = this.lick, body = this.deeper.copy(f.spark).lerp(f.edge, 0.85);
    for (let layer = 0; layer < 3; layer++) for (let i = 0; i < this.lit; i++) {
      const o = 6 * i, w = q[o + 3], h = q[o + 4], a = q[o + 5], p = this.p.set(q[o], q[o + 1], q[o + 2]);
      if (layer === 0) this.brush(p, Stamp.Bead, w * 1.06 + 0.012, h * 1.08 + 0.02, 0, fireInk, a, ROUND);
      else if (layer === 1) this.brush(p, Stamp.Bead, w * 0.82, h * 0.86, 0, body, a, ROUND);
      else { p.y -= 0.17 * h; this.brush(p, Stamp.Bead, w * 0.34, h * 0.36, 0, f.heart, a, ROUND); }
    }
    this.lit = 0;
  }
  /** It has burnt and will again, but nothing here hurts for now (its owner's opening): embers winking in the soot, and smoke. No flame. */
  private smoulder(zone: (typeof this.zones)[number]) {
    this.scorched(zone, 0); const t = this.t;
    for (let k = 0; k < zone.count; k += 3) {
      const o = 4 * k, s = k * 7 + zone.pos.x * 3.7, u = (t * 0.35 + fixed(s)) % 1, wink = 0.35 + 0.35 * Math.sin(t * (2 + 3 * fixed(s + 1)) + s);
      this.p.set(zone.spots[o], zone.spots[o + 1] + 0.05, zone.spots[o + 2]); this.brush(this.p, Stamp.Bead, 0.06, 0.045, 0, zone.tint?.edge ?? catchRed, wink);
      if (k % 9 === 0) { this.p.y += 0.2 + 0.9 * u; this.brush(this.p, Stamp.Mist, 0.4 + 0.5 * u, 0.5 + 0.5 * u, 0, smoke, 0.28 * Math.sin(Math.PI * u)); }
    }
  }
  /** A patch catching (its grace: it cannot hurt yet): a dark rim and a pulsing deep-red line on its edge, low embers
   *  winking in it. No tongues, no glow: not burning yet. */
  private catching(pos: Vec3, r: number, normal: Vec3) {
    const n = this.axis.copy(normal).normalize(), a = this.side.copy(x).projectOnPlane(n).normalize();
    const center = this.center.copy(pos).addScaledVector(n, 0.067), t = this.t, pulse = 0.6 + 0.4 * Math.sin(t * 14);
    this.ring(center, r, n, a, 0, tau, 0.11, ink);
    this.ring(center, r * 0.985, n, a, t * 0.8, tau, 0.08, catchRed, pulse, 0.08);
    const b = this.cross.crossVectors(n, a);
    for (let i = 0; i < 5; i++) {
      const th = i * 2.39996 + t * 0.7, d = r * (0.3 + 0.12 * i);
      const p = this.p.copy(center).addScaledVector(a, d * Math.cos(th)).addScaledVector(b, d * Math.sin(th)); p.y += 0.04;
      this.brush(p, Stamp.Bead, 0.07, 0.07, 0, ember, 0.5 + 0.5 * Math.sin(t * 9 + i * 2.1));
    }
  }
  /** A burnt-out patch's grey scorch and a little ash lifting off it, fading over `k` 1 → 0. Harmless, and reading so:
   *  grey ink, no rim, no orange. */
  private scorch(pos: Vec3, r: number, normal: Vec3, k: number) {
    const n = this.axis.copy(normal).normalize(), a = this.side.copy(x).projectOnPlane(n).normalize();
    const center = this.center.copy(pos).addScaledVector(n, 0.06), b = this.cross.crossVectors(n, a);
    this.m.makeBasis(b, a, n).scale(this.scale.set(1.9 * r, 1.9 * r, 1)).setPosition(center);
    this.decals.add(this.m, cinder, 0.8 * k, Stamp.Spill);
    for (let i = 0; i < 4; i++) {
      const th = i * 1.7 + 0.4, d = r * 0.5, rise = (1 - k) * 1.2 + 0.1 * i;
      const p = this.p.copy(center).addScaledVector(a, d * Math.cos(th)).addScaledVector(b, d * Math.sin(th)); p.y += rise;
      this.brush(p, Stamp.Brush, 0.16, 0.05, th * 3, ash, 0.6 * k);
    }
  }
  /** One flame-dragon stroke set along `spine[0..n)`, tail first, head last.
   * Budget: two layers per body segment (scarlet brush, gold core), a mane
   * tongue every third, and a 12-stamp head whose ink-backed muzzle and open
   * jaw carry the silhouette at combat range. Every stamp faces the camera. */
  private serpent(n: number, size: number, alpha: number) {
    const spine = this.spine, t = this.t;
    for (let i = 0; i < n - 1; i++) {
      const a = spine[i], b = spine[i + 1], s = (i + 0.5) / (n - 1);
      this.w.subVectors(b, a);
      const sx = this.w.dot(this.right), sy = this.w.dot(this.up), seen = Math.hypot(sx, sy);
      if (seen < 1e-5) continue;
      // Tapered at the tail, full behind the head. Overlap: the brush tile tapers at both ends.
      const girth = size * (0.05 + 0.22 * Math.sin(Math.PI * Math.min(1, s * 0.62 + 0.1)) ** 0.8);
      const angle = Math.atan2(sy, sx), len = seen * 2.2 + girth * 0.8;
      const p = this.p.lerpVectors(a, b, 0.5);
      this.brush(p, Stamp.Brush, len, girth, angle, i % 2 ? scarlet : orange, alpha);
      this.brush(p, Stamp.Brush, len * 0.8, girth * 0.38, angle + 0.04 * Math.sin(t * 9 + i), ember, alpha);
      if (i % 3 === 2 && s > 0.15 && s < 0.85) {
        // Mane: one tongue off the back, swept towards the tail.
        this.side.copy(this.up).multiplyScalar(Math.cos(angle)).addScaledVector(this.right, -Math.sin(angle));
        this.cross.copy(p).addScaledVector(this.side, girth * (0.4 + 0.15 * Math.sin(i * 2.3 + t * 7)));
        this.brush(this.cross, Stamp.Rise, girth * 0.6, girth * 1.5, angle + 0.62, scarlet, alpha);
      }
    }
    // Head, aimed along the last segment; `top` stays screen-up so the jaw opens downwards.
    const head = spine[n - 1];
    this.w.subVectors(head, spine[n - 2]);
    const angle = Math.atan2(this.w.dot(this.up), this.w.dot(this.right));
    const flip = Math.cos(angle) < 0 ? -1 : 1;
    // Its facing (this.axis) and screen-up (this.side), read by headPoint.
    this.axis.copy(this.right).multiplyScalar(Math.cos(angle)).addScaledVector(this.up, Math.sin(angle));
    this.side.copy(this.up).multiplyScalar(Math.cos(angle)).addScaledVector(this.right, -Math.sin(angle)).multiplyScalar(flip);
    const h = size * 0.58, gape = 0.42 + 0.1 * Math.sin(t * 6);
    this.headAt = head; this.headSize = h;
    const at = this.headPoint;
    const upper = angle + flip * 0.16, lower = angle - flip * gape;
    // Skull, then an ink-backed muzzle and lower jaw: a clear open V, not a glow.
    this.brush(at(-0.05, 0.04), Stamp.Brush, h * 0.85, h * 0.56, angle, scarlet, alpha);
    this.brush(at(0.6, 0.12), Stamp.Brush, h * 1.12, h * 0.36, upper, ink, alpha);
    this.brush(at(0.6, 0.12), Stamp.Brush, h * 1.0, h * 0.24, upper, orange, alpha);
    this.brush(at(0.42, -0.24), Stamp.Brush, h * 0.86, h * 0.24, lower, ink, alpha);
    this.brush(at(0.42, -0.24), Stamp.Brush, h * 0.76, h * 0.14, lower, scarlet, alpha);
    this.brush(at(0.08, 0.2), Stamp.Bead, h * 0.17, h * 0.13, angle, bone, alpha);
    // Two horns swept back over the skull.
    for (let k = 0; k < 2; k++) {
      const back = angle + Math.PI - flip * (0.5 + 0.35 * k);
      this.brush(at(-0.32 + 0.12 * k, 0.32 + 0.06 * k), Stamp.Rise, h * (0.3 - 0.08 * k), h * (1.05 - 0.25 * k),
        back - Math.PI / 2, k ? orange : scarlet, alpha);
    }
    // Whiskers: one tendril each side, trailing back from the snout and curling.
    for (let side = -1; side <= 1; side += 2) {
      for (let k = 0; k < 2; k++) {
        const curl = angle + Math.PI + side * flip * (0.45 + 0.5 * k + 0.15 * Math.sin(t * 5 + k + side));
        this.brush(at(0.85 - 0.6 * k, side * (0.2 + 0.3 * k) - 0.05), Stamp.Brush, h * 0.7, h * 0.055, curl, k ? scarlet : orange, alpha);
      }
    }
  }
  /** Dragon Empress cast: she levitates, a young dragon coils up from her raised
   * palm as the cast charges, embers ride an updraft past her robes and heat
   * shimmers on the ground below her. The dragon follows her live (raised) `pos`.
   * `power` is the cast envelope (0..1), continuous across rise and charge.
   * `arch` latches the side the dragon arches to (±1) for the whole cast; pass 0
   * to choose one. Returns the side used. */
  dragonCast(pos: Vec3, yaw: number, height: number, power: number, ground?: number, arch = 0) {
    const t = this.t;
    // Right palm as Characters measured it on the held cast pose, in her frame:
    // local x −0.407 (her right), y 1.549, z +0.368 (forward).
    // Local +x is (cos, 0, −sin) and +z is (sin, 0, cos) for this yaw.
    const palm = empressPalm(pos, yaw, this.center);
    const grow = 0.25 + 0.75 * unit(power * 1.4), n = 16;
    // An S rising from the palm and arching over, as in the reference: the body
    // climbs, then levels out so the head turns side-on and its open jaw reads in
    // profile. Drawn across the view so the coil never collapses into a column;
    // a slower sway in depth keeps it round.
    const rise = 0.35 + 1.3 * grow;
    // Arch away from her body: towards whichever side of the screen her palm is on
    // when the cast starts. Then hold it, so turning or mouse-look never flips a grown head.
    const side = arch || ((palm.x - pos.x) * this.right.x + (palm.z - pos.z) * this.right.z < 0 ? -1 : 1);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), wave = 1.5 * Math.PI * u - t * 2.2;
      const amp = (0.1 + 0.4 * u) * grow;
      const reach = side * 0.85 * grow * Math.max(0, u - 0.6) / 0.4;
      this.spine[i].copy(palm).addScaledVector(this.right, amp * Math.sin(wave) * (1 - u * 0.5) + reach)
        .addScaledVector(this.eye, 0.3 * amp * Math.cos(wave * 0.7));
      this.spine[i].y += rise * (1 - (1 - Math.min(1, u * 1.15)) ** 2);
    }
    // Flame licking up out of the palm itself.
    this.brush(palm, Stamp.Mist, 0.6, 0.6, t, orange, 0.45 * grow);
    this.flame(palm, 0.3 + 0.2 * grow, 0.1 * Math.sin(t * 7), 0.95);
    this.serpent(n, 1.0 + 0.6 * grow, unit(power * 6));
    // Updraft embers from the ground past her robes, and heat shimmering on the
    // ground below her (she hangs up to 2.5 m above it). `ground` defaults to her feet.
    const floor = Math.min(ground ?? pos.y, pos.y), lift = pos.y - floor, on = unit(power * 3);
    for (let i = 0; i < 10; i++) {
      const u = (t * (0.55 + 0.17 * Math.cos(i * 5)) + i * 0.618) % 1, a = i * 2.39996 + t * 0.6;
      const r = 0.45 + 0.22 * Math.sin(i * 3);
      this.p.set(pos.x + r * Math.cos(a), floor + u * (lift + height + 0.6), pos.z + r * Math.sin(a));
      this.brush(this.p, Stamp.Brush, 0.15 + 0.1 * (1 - u), 0.04, 1.57 + 0.4 * Math.sin(a * 3 + t * 4), i % 3 ? ember : orange, Math.sin(Math.PI * u) * on);
    }
    for (let i = 0; i < 5; i++) {
      const u = (t * 1.3 + i / 5) % 1;
      this.p.copy(pos).addScaledVector(this.right, (i - 2) * 0.17 + 0.05 * Math.sin(t * 9 + i * 2));
      this.p.y = floor + 0.08 + u * 0.8;
      this.brush(this.p, Stamp.Brush, 0.34, 0.024, 1.57 + 0.3 * Math.sin(t * 11 + i), i % 2 ? ink : orange, 0.42 * Math.sin(Math.PI * u) * on);
    }
    this.p.copy(pos); this.p.y = floor + 0.3;
    this.brush(this.p, Stamp.Mist, 1.5, 0.9, 0, orange, 0.28 * on);
    return side;
  }
  /** The serpent's head (its spine end) and size, for headPoint: no closure per frame. */
  private headAt = new T.Vector3(); private headSize = 1;
  /** A point on the serpent's head: `f` along its facing (this.axis), `u` up its screen-up (this.side), in head sizes. */
  private readonly headPoint = (f: number, u: number) =>
    this.cross.copy(this.headAt).addScaledVector(this.axis, f * this.headSize).addScaledVector(this.side, u * this.headSize);
  /** The meteor dive's arc (from, over a high point, to): set per call, read by diveAt. */
  private diveFrom: Vec3 = { x: 0, y: 0, z: 0 }; private diveTo: Vec3 = { x: 0, y: 0, z: 0 }; private diveTop = 0;
  private diveAt(u: number, out: T.Vector3) {
    const v = 1 - u, a = this.diveFrom, b = this.diveTo;
    return out.set(v * v * a.x + 2 * v * u * (0.55 * a.x + 0.45 * b.x) + u * u * b.x,
      v * v * a.y + 2 * v * u * this.diveTop + u * u * b.y,
      v * v * a.z + 2 * v * u * (0.55 * a.z + 0.45 * b.z) + u * u * b.z);
  }
  /** The Empress's meteor: her dragon diving from `from` (above her) onto `to` (the raised top) over its warning,
   *  `k` 0..1 — up over a high arc, then down, accelerating — its body trailing back along the arc and undulating.
   *  The fan bolts' dragon (the same head and body), scaled up. */
  meteorDragon(from: Vec3, to: Vec3, k: number) {
    const n = 14, t = this.t;
    this.diveFrom = from; this.diveTo = to; this.diveTop = Math.max(from.y, to.y) + 5;
    const head = 0.06 + 0.94 * Math.pow(Math.min(1, Math.max(0, k)), 1.5);
    // Undulate across the screen, perpendicular to the dive as the camera sees it.
    this.w.set(to.x - from.x, to.y - from.y, to.z - from.z);
    const sx = this.w.dot(this.right), sy = this.w.dot(this.up), seen = Math.hypot(sx, sy) || 1;
    this.side.copy(this.up).multiplyScalar(sx / seen).addScaledVector(this.right, -sy / seen);
    for (let i = 0; i < n; i++) {
      const back = (n - 1 - i) / (n - 1), u = Math.max(0, head - back * 0.3);
      this.diveAt(u, this.spine[i]).addScaledVector(this.side, Math.sin(t * 12 - back * 7) * 0.55 * back ** 0.8);
    }
    this.serpent(n, 2.7, 1);
  }
  /** Empress fire bolt: a darting dragon head leading a streaming flame body. */
  dragonBolt(pos: Vec3, vel: Vec3) {
    const dir = this.axis.copy(vel);
    if (dir.lengthSq() < 1e-8) dir.copy(this.right);
    dir.normalize();
    const sx = dir.dot(this.right), sy = dir.dot(this.up);
    const seen = Math.hypot(sx, sy) || 1;
    // Undulate across the screen, perpendicular to the flight, travelling to the tail.
    this.side.copy(this.up).multiplyScalar(sx / seen).addScaledVector(this.right, -sy / seen);
    const n = 10, t = this.t;
    for (let i = 0; i < n; i++) {
      const back = (n - 1 - i) / (n - 1);
      this.spine[i].copy(pos).addScaledVector(dir, -2.4 * back)
        .addScaledVector(this.side, Math.sin(t * 15 - back * 7.5) * 0.26 * back ** 0.8);
    }
    this.serpent(n, 1.25, 1);
  }
  levitate(pos: Vec3, height: number, power: number) {
    const t = this.t * 4, p = this.center.copy(pos).addScaledVector(this.eye, -0.38);
    p.y += height * 0.57;
    const r = 0.7 + power * 0.88;
    this.brush(p, Stamp.Mist, r * 3.5, r * 3.2, t * 0.2, orange, 0.88);
    this.ring(p, r, this.eye, this.right, t, 5.7, 0.25, scarlet);
    this.ring(p, r * 0.92, this.eye, this.right, 2 - t, 5.2, 0.1, ember);
    for (let i = 0; i < 10; i++) {
      const a = i * tau / 10 + t * 0.34;
      this.p.copy(p).addScaledVector(this.right, Math.cos(a) * r).addScaledVector(this.up, Math.sin(a) * r);
      this.flame(this.p, 0.46 + 0.5 * power, a - 0.64, 0.87);
    }
  }
  /**
   * Berserk's activation, all on one clock: its sim-time age. `phase` 'gather' (`k` 0..1 up to the +0.15 s peak):
   * ink drawn in, tightening on him. 'erupt' (`k` 0..1 over the 0.5 s after the peak, `since` seconds since it):
   * heavy ink flung out from his chest, brush-stroke shards torn outward from his feet, a scatter of dry-brush
   * fragments racing out across the floor, and a red-hot rim flaring round his silhouette. All ink, his scarf's
   * red only at the rim (the Bandit King's enrage is vermilion). Nothing on the floor joins up into a ring, since
   * Berserk deals no damage. `enemy` (the nearest foe's chest, if any): no ink is laid over him at chest height,
   * so the fight stays readable through the burst.
   */
  rageStart(pos: Vec3, height: number, normal: Vec3, along: Vec3, phase: 'gather' | 'erupt', k: number, since: number,
    seed: number, enemy?: Vec3) {
    const n = normal as T.Vector3, a = along as T.Vector3, side = this.side.crossVectors(n, a);
    const body = this.w.copy(pos).addScaledVector(this.eye, -0.3); body.y += height * 0.52;
    // The gap: the foe's direction round him on screen (from camera right toward camera up), kept clear of ink.
    let gap = NaN;
    if (enemy) {
      const dx = enemy.x - body.x, dy = enemy.y - body.y, dz = enemy.z - body.z;
      gap = Math.atan2(dx * this.up.x + dy * this.up.y + dz * this.up.z, dx * this.right.x + dy * this.right.y + dz * this.right.z);
    }
    const open = Number.isNaN(gap) ? 0 : rageGap, from = Number.isNaN(gap) ? seed : gap + open, sweep = tau - 2 * open;
    if (phase === 'gather') {
      const r = height * (1.6 - 1.0 * k);
      this.ring(body, r, this.eye, this.right, from, sweep * 0.8, -0.3, ink, 0.5 + 0.5 * k);
      this.ring(body, r * 0.9, this.eye, this.right, from + 0.2, sweep * 0.6, 0.06, scarlet, 0.6 * k);
      return;
    }
    const out = 1 - (1 - k) ** 3, fade = unit(1.6 * (1 - k)), shock = (1 - k) ** 2;
    this.center.copy(pos);
    // The floor: dry-brush fragments racing out, never closing into a boundary.
    for (let i = 0; i < 9; i++) {
      const r = (0.6 + 2.0 * out) * (0.9 + 0.2 * hash(i, 1, seed)), start = seed + i * tau / 9 + 0.25 * hash(i, 2, seed);
      this.ring(this.center, r, n, a, start, 0.22 + 0.24 * hash(i, 3, seed), -(0.05 + 0.1 * shock), ink, 0.85 * shock, 0.05);
    }
    for (let i = 0; i < 5; i++) {
      const start = seed * 3 + i * tau / 5 + 0.4 * hash(i, 4, seed);
      this.ring(this.center, (0.45 + 1.6 * out) * (0.92 + 0.12 * hash(i, 5, seed)), n, a, start, 0.3 + 0.25 * hash(i, 6, seed), 0.05, ink, shock * 0.8, 0.06);
    }
    // Shards: brush strokes torn outward from his feet along the floor.
    for (let i = 0; i < 10; i++) {
      const angle = seed * 5 + i * tau / 10 + 0.2 * Math.sin(i * 9), len = (0.5 + 0.5 * ((i * 7) % 3) / 2) * (0.4 + 1.4 * out);
      const dir = this.axis.copy(a).multiplyScalar(Math.cos(angle)).addScaledVector(side, Math.sin(angle));
      const mid = this.p.copy(pos).addScaledVector(dir, 0.3 + len / 2).addScaledVector(n, 0.04);
      this.cross.crossVectors(n, dir);
      this.m.makeBasis(dir, this.cross, n).scale(this.scale.set(len, 0.1 + 0.06 * (i % 2), 1)).setPosition(mid);
      this.decals.add(this.m, ink, fade, Stamp.Brush);
    }
    // The spray: heavy ink and a few drops of his red flung out from his chest, each on its own arc of the same clock.
    for (let i = 0; i < rageSpray; i++) {
      const life = 0.38 + 0.32 * hash(i, 7, seed); if (since >= life) continue;
      const heading = i * 2.39996 + 0.4 * (hash(i, 8, seed) - 0.5), speed = 5 + 5.5 * hash(i, 9, seed);
      const vy = 1.2 + 3 * hash(i, 10, seed), heavy = i % 4 === 0;
      const vx = Math.cos(heading) * speed, vz = Math.sin(heading) * speed, vyt = vy - rageGravity * since;
      const p = this.p.set(body.x + vx * since, body.y + vy * since - 0.5 * rageGravity * since * since, body.z + vz * since);
      if (this.cleared(p, body, gap)) continue;
      const d = this.depth(p); if (d < 0.65) continue;
      const fade = 1 - since / life, stretch = 2 + 2.2 * hash(i, 11, seed);
      const size = Math.min((heavy ? 0.14 + 0.12 * hash(i, 12, seed) : 0.06 + 0.08 * hash(i, 12, seed)) * (0.52 + 0.48 * fade), 0.12 * d / stretch);
      const screen = Math.atan2(vx * this.up.x + vyt * this.up.y + vz * this.up.z, vx * this.right.x + vyt * this.right.y + vz * this.right.z);
      this.brush(p, heavy ? Stamp.Spill : Stamp.Brush, size * stretch, size, screen, i % 7 ? ink : scarlet,
        unit(1.79 * fade) * T.MathUtils.smoothstep(d, 0.65, 3.5));
    }
    for (let i = 0; i < 10 && since < 0.5; i++) {
      const heading = i * tau / 10, p = this.p.set(body.x + Math.cos(heading) * 3.4 * since, body.y + 0.6 * since, body.z + Math.sin(heading) * 3.4 * since);
      if (this.cleared(p, body, gap)) continue;
      const size = (0.9 + 0.5 * hash(i, 13, seed)) * (0.72 + since / 0.5);
      this.brush(p, Stamp.Mist, size * 1.4, size, 0, ink, 0.49 * (1 - since / 0.5));
    }
    // The rim: red-hot round his silhouette, flaring at the peak and settling into the aura, open toward the foe.
    if (k < 0.5) {
      const flare = unit(2 * (0.5 - k)), r = height * (0.62 + 0.25 * out);
      this.ring(body, r, this.eye, this.right, from, sweep, -0.22, ink, flare);
      this.ring(body, r * 0.97, this.eye, this.right, from, sweep, 0.1, scarlet, flare);
      this.ring(body, r * 0.93, this.eye, this.right, from, sweep, 0.035, ember, flare);
    }
  }
  /** Is `p` in the clear wedge toward the foe round `body` (on screen, out from his chest)? */
  private cleared(p: T.Vector3, body: T.Vector3, gap: number) {
    if (Number.isNaN(gap)) return false;
    const dx = p.x - body.x, dy = p.y - body.y, dz = p.z - body.z;
    const sx = dx * this.right.x + dy * this.right.y + dz * this.right.z, sy = dx * this.up.x + dy * this.up.y + dz * this.up.z;
    if (sx * sx + sy * sy < 0.04) return false;
    return Math.abs(wrapAngle(Math.atan2(sy, sx) - gap)) < rageGap;
  }
  /** Berserk ending: the aura bursts once outward in ink and red and is gone, so the end of invincibility reads. */
  berserkEnd(pos: Vec3, height: number, t: number) {
    const p = this.center.copy(pos).addScaledVector(this.eye, -0.41); p.y += height * 0.52;
    const r = height * (0.6 + 0.6 * (1 - (1 - t) ** 3)), fade = unit(2 * (1 - t));
    this.ring(p, r, this.eye, this.right, 0.4, tau * 0.9, -0.3, ink, fade);
    this.ring(p, r * 1.02, this.eye, this.right, 0.5, tau * 0.85, 0.06, scarlet, fade);
  }
  /** An ability unlocked at a shrine bell: an ensō brushed round the player on the floor in ink with the
   * ability's colour as a hairline, and three strokes of that colour rising through it. */
  unlock(pos: Vec3, normal: Vec3, along: Vec3, t: number, dye: T.Color) {
    const draw = unit(t * 1.8), fade = unit(2.2 * (1 - t));
    const n = normal as T.Vector3, a = along as T.Vector3;
    this.center.copy(pos);
    this.ring(this.center, 2.2, n, a, 1.9, tau * 0.93 * draw, 0.4, ink, fade, 0.05);
    this.ring(this.center, 2.26, n, a, 1.9, tau * 0.93 * draw, 0.06, dye, fade, 0.06);
    for (let i = -1; i <= 1; i++) {
      const rise = unit(t * 2.5 - 0.3 - 0.15 * Math.abs(i));
      this.p.copy(pos).addScaledVector(this.right, i * 0.7).addScaledVector(this.eye, -0.3);
      this.p.y += 0.6 + 1.6 * rise;
      this.brush(this.p, Stamp.Brush, 1.2 * rise, 0.14, Math.PI / 2 + i * 0.25, ink, fade);
      this.brush(this.p, Stamp.Brush, 1.0 * rise, 0.05, Math.PI / 2 + i * 0.25, dye, fade);
    }
  }
  /** Two broken protective strokes behind the silhouette. Spatter accelerates
   * up and out of the loaded edges; nothing keeps emitting when the flag drops. */
  /** The sustained Berserk aura. `boost` ≥ 1 swells and darkens it (the activation peak settling back to 1). */
  berserk(pos: Vec3, height: number, boost = 1) {
    const p = this.center.copy(pos).addScaledVector(this.eye, -0.41);
    p.y += height * 0.52;
    if (this.depth(p) < 0.85) return;
    const t = this.t, r = height * (0.59 + 0.026 * Math.sin(t * 14)) * boost;
    // His enrage is ink first: a dark wash with his scarf's red only at the edges (the Bandit King's is vermilion).
    this.brush(p, Stamp.Mist, 3.4 * r, 3.2 * r, 0, ink, 0.55);
    for (let side = -1; side <= 1; side += 2) {
      const a = (side < 0 ? Math.PI : 0) + t * 3;
      this.ring(p, r, this.eye, this.right, a, 2.86, -0.34, ink);
      this.ring(p, r * 0.94, this.eye, this.right, a + 0.05, 2.82, -0.16, scarlet);
      this.ring(p, r * 0.85, this.eye, this.right, a + 0.12, 2.71, 0.046, ember);
    }
    for (let i = 0; i < 66; i++) {
      const u = (t * (1.76 + 0.46 * Math.cos(i)) + i * 0.618) % 1;
      const side = i % 2 ? 1 : -1, a = Math.sin(8 * i + t * 1.7);
      const reach = (0.6 + 0.21 * Math.cos(i * 3) + u * (0.36 + 0.42 * a * a)) * r;
      this.p.copy(p).addScaledVector(this.right, side * reach);
      this.p.y += (a * 0.77 - 0.53 + u * 1.57) * r;
      const size = (1 - u * 0.8) * r, alpha = unit(3 * (1 - u));
      if (!(i % 5)) this.brush(this.p, Stamp.Spill, size * 0.7, size * 0.81, a, ink, alpha * 0.89);
      this.brush(this.p, i % 3 ? Stamp.Brush : Stamp.Spill, size * (i % 3 ? 0.44 : 0.23),
        size * (0.12 + 0.065 * a), 1.57 - side * (0.39 + 0.28 * a), i % 4 < 2 ? ink : i % 7 ? scarlet : ember, alpha);
    }
  }
  /** The rig handles transparency. Sparse paired hairlines and drifting ink
   * curls keep its location legible even against dark stone or white fog. */
  veil(pos: Vec3, h: number) {
    const p = this.center.copy(pos); p.y += 0.5 * h;
    this.brush(p, Stamp.Mist, h, h * 1.62, 0, steel, 0.34);
    for (let i = 0; i < 22; i++) {
      const side = i % 2 ? -1 : 1, u = (this.t * 0.58 + i * 0.619) % 1;
      const a = u * 8.2 + side * this.t * 1.4, fade = Math.sin(u * Math.PI);
      const offset = (0.125 + 0.049 * Math.sin(a) + 0.058 * Math.cos(i * 2) - 0.43 * Math.max(0, u - 0.78)) * h;
      this.p.copy(pos).addScaledVector(this.right, side * offset).addScaledVector(this.eye, 0.18 * Math.cos(a));
      this.p.y += u * h * 1.18;
      this.brush(this.p, Stamp.Brush, h * 0.37, 0.052, 1.57 - side * Math.cos(a) * 0.32, steel, fade * 0.62);
      this.p.addScaledVector(this.right, side * 0.021);
      this.brush(this.p, Stamp.Brush, h * 0.23, 0.023, 1.57 - side * Math.cos(a) * 0.32, ice, fade * 0.91);
      if (i % 3 === 0) this.brush(this.p, Stamp.Mist, 0.69, 0.94, a, steel, fade * 0.38);
    }
  }
  /** The Ink Fire cast: a short loaded stroke of ink and his red pulled forward off the casting hand, with an ember
   * spark at its tip, over the 0.15 s before the bolt leaves it. */
  castFlick(hand: Vec3, dir: Vec3, t: number) {
    const a = this.p.copy(hand).project(this.camera), b = this.w.copy(hand).addScaledVector(dir as T.Vector3, 1).project(this.camera);
    const angle = Math.atan2(b.y - a.y, (b.x - a.x) * this.camera.aspect);
    const reach = 0.25 + 0.75 * unit(t * 2.5), fade = unit(2.5 * (1 - t));
    const mid = this.axis.copy(hand).addScaledVector(dir as T.Vector3, 0.35 * reach);
    this.brush(mid, Stamp.Mist, 0.9 * reach, 0.6, angle, ink, 0.5 * fade);
    this.brush(mid, Stamp.Brush, 0.9 * reach, 0.2, angle, ink, fade);
    this.brush(mid, Stamp.Brush, 0.75 * reach, 0.09, angle, scarlet, fade);
    this.p.copy(hand).addScaledVector(dir as T.Vector3, 0.7 * reach);
    this.brush(this.p, Stamp.Star, 0.45, 0.35, angle, ember, fade);
  }
  /** The player's Ink Fire bolt: an ink comet with his scarf's red flame and an ember head. */
  playerBolt(pos: Vec3, vel: Vec3) {
    const dir = this.axis.copy(vel).normalize();
    const angle = Math.atan2(dir.dot(this.up), dir.dot(this.right)) - Math.PI / 2;
    for (let i = 6; i >= 0; i--) {
      const p = this.p.copy(pos).addScaledVector(dir, -i * 0.18);
      const s = Math.sin(14 * this.t + i * 1.15); p.y += s * i * 0.016;
      this.brush(p, Stamp.Mist, 0.62, 0.6, i, ink, 0.9 - i * 0.1);
      this.brush(p, Stamp.Rise, 0.66 - i * 0.08, 0.95 - i * 0.09, angle + Math.PI + 0.3 * s, i > 3 ? ink : scarlet, 1 - i * 0.1);
    }
    this.brush(this.p, Stamp.Spill, 0.5, 0.5, this.t * 5, scarlet);
    this.brush(this.p, Stamp.Star, 0.7, 0.55, angle, ember);
  }
  fireball(pos: Vec3, vel: Vec3) {
    const dir = this.axis.copy(vel).normalize();
    const angle = Math.atan2(dir.dot(this.up), dir.dot(this.right)) - Math.PI / 2;
    for (let i = 7; i >= 0; i--) {
      const p = this.p.copy(pos).addScaledVector(dir, -i * 0.17);
      const s = Math.sin(14 * this.t + i * 1.15); p.y += s * i * 0.017;
      this.brush(p, Stamp.Mist, 0.75, 0.74, i, i > 2 ? ink : orange, 0.97 - i * 0.09);
      this.brush(p, Stamp.Rise, (0.74 - i * 0.09), 1 - i * 0.086, angle + Math.PI + 0.32 * s, i > 4 ? smoke : scarlet, 1 - i * 0.068);
    }
    this.brush(this.p, Stamp.Spill, 0.69, 0.69, this.t * 5, orange);
    this.brush(this.p, Stamp.Star, 0.91, 0.71, angle, bone);
  }
  /** A boss's opening right after a teleport: the seal over his head with a countdown arc. For the Hollow Ronin
   * (`floor` given: the floor under him and its normal) also a heavy dark brush ring laid on that floor, with a
   * frost countdown on it, and a frost flash racing out across it as the window opens (`opened` s ago), so the
   * window reads at a glance from chase-camera distance. `fraction` is the share of the window left; pass 1 when
   * the producer publishes no time left (a steady ring, never a guessed countdown). */
  exposed(pos: Vec3, height: number, fraction: number, floor?: { y: number; normal: Vec3 }, opened = Infinity, master = false) {
    const p = this.p.copy(pos); p.y += height + 0.35;
    const remaining = unit(fraction);
    // The Shogun's in lacquer and gold leaf; the Ronin's in his cold spirit colours.
    const wash = master ? lacquer : steel, seal = master ? leaf : ice;
    const dark = master ? lacquer : wraith, count = master ? leaf : ice, hair = master ? paleLeaf : frost;
    this.brush(p, Stamp.Mist, 1.42, 1.1, 0, wash, 0.84);
    this.brush(p, Stamp.Seal, 0.85, 0.85, -this.t * 2, wash);
    this.brush(p, Stamp.Seal, 0.72, 0.72, this.t, seal);
    for (let i = -1; i <= 1; i += 2) {
      this.brush(p, Stamp.Brush, 0.54, 0.11, i * 0.79, bone);
    }
    this.ring(p, 0.38, this.eye, this.right, 1.57, -tau * remaining, 0.088, bone);
    if (!floor) return;
    // On the floor's own plane: normal from the sampler, axis = +X laid onto it.
    const n = this.axis.copy(floor.normal as T.Vector3).normalize();
    const a = this.side.copy(x).projectOnPlane(n).normalize();
    const g = this.center.set(pos.x, floor.y, pos.z);
    const pulse = 0.85 + 0.15 * Math.sin(this.t * 10);
    this.ring(g, 1.3, n, a, 0, tau, 0.42, dark, 0.95, 0.05);
    // His gold countdown: a broad, fully opaque band of bright leaf on the lacquer, with a pale gold hairline.
    this.ring(g, 1.24, n, a, this.t * 0.6, tau * remaining, master ? 0.24 : 0.2, master ? brightLeaf : count, master ? 1 : pulse, 0.06);
    this.ring(g, 1.3, n, a, this.t * 0.6, tau * remaining, master ? 0.06 : 0.05, hair, 1, 0.065);
    if (opened < 0.35) {
      // The window opening: a frost (gold leaf) ring racing out from the dark one and fading.
      const k = opened / 0.35;
      this.ring(g, 1.3 + 0.8 * k, n, a, 0, tau, 0.12 * (1 - k) + 0.03, hair, 1 - k, 0.07);
    }
  }
  /** The Shogun's teleport: a cold steel wash and blue flame curls, pulled inwards as he goes; arrival reverses them. */
  spectral(pos: Vec3, strength: number, arriving: boolean) {
    const t = this.t * 5 * (arriving ? -1 : 1), p = this.center.copy(pos); p.y += 1.18;
    this.brush(p, Stamp.Mist, 2.78, 3.87, 0, steel, strength);
    this.brush(p, Stamp.Rift, 1.64, 3.54, 0.27, ice, strength);
    this.brush(p, Stamp.Brush, 3.3, 0.17, 1.84, bone, strength);
    for (let i = 0; i < 16; i++) {
      const angle = i * 2.4 + t, radius = strength * (0.63 + 0.19 * Math.cos(i));
      this.p.copy(pos); this.p.x += Math.sin(angle) * radius; this.p.z += Math.cos(angle) * radius;
      this.p.y += 0.42 + i * 0.114;
      this.brush(this.p, Stamp.Rise, 0.5, 1.26, -0.18 + 0.44 * Math.sin(angle), i % 3 ? blue : ice, 0.83 * strength);
    }
  }
  /** The same lacquer and gold as his shadow step, drawn into a low fold
   * over crossed knees, then unfurled at the gate. No cut or landing ring. */
  gardenWarp(pos: Vec3, t: number, arriving: boolean) {
    const gather = arriving ? 1 - t : t, veil = Math.sin(Math.PI * t);
    const height = (arriving ? 2.8 : 1.55) * (1 - 0.94 * gather ** 2), width = arriving ? 1.25 : 1.86;
    const p = this.center.copy(pos); p.y += height * 0.5;
    this.brush(p, Stamp.Mist, width * 1.65, height * 1.52, 0, lacquer, 0.8 * veil);
    this.brush(p, Stamp.Rift, width * (1.1 - 0.65 * gather), height * 1.26, 0, lacquer, veil);
    this.brush(p, Stamp.Rift, 0.11, height * 1.16, 0, leaf, veil);
    for (let i = 0; i < 14; i++) {
      const a = i * 2.4 + t, u = (i + 0.5) / 14;
      const r = width * (0.6 - 0.46 * gather) * (1 - 0.42 * u);
      this.p.copy(pos); this.p.x += Math.sin(a) * r; this.p.z += Math.cos(a) * r;
      this.p.y += height * (0.06 + 0.74 * u + 0.18 * (1 - gather));
      this.brush(this.p, Stamp.Rise, width * 0.34, height * 0.48, 0.32 * Math.sin(a), lacquer, 0.74 * veil);
      if (!(i % 2)) this.brush(this.p, Stamp.Bead, 0.065, 0.09, a, leaf, veil);
    }
  }
  /** The Shogun's shadow step: a black-lacquer rift with a thin gold-leaf seam, ink strands pulled into it as he
   * goes (thrown back out as he arrives) and a few gold flecks rising. The same portal as the Ronin's, mastered:
   * his colours, not the Ronin's. Drawn exactly where the mechanics open it. */
  masterPortal(pos: Vec3, strength: number, arriving: boolean) {
    const t = this.t * 5 * (arriving ? -1 : 1), p = this.center.copy(pos); p.y += 1.18;
    this.brush(p, Stamp.Mist, 2.2, 3.6, 0, lacquer, 0.85 * strength);
    this.brush(p, Stamp.Rift, 1.3, 3.5, 0.27, lacquer, strength);
    this.brush(p, Stamp.Rift, 0.16, 3.1, 0.25, leaf, strength);
    this.brush(p, Stamp.Brush, 2.4, 0.08, 1.84, leaf, 0.8 * strength);
    for (let i = 0; i < 8; i++) {
      const u = i / 8, angle = i * 2.4 + t * 0.6;
      const radius = strength * (0.3 + 0.55 * u);
      this.p.copy(pos); this.p.x += Math.sin(angle) * radius; this.p.z += Math.cos(angle) * radius;
      this.p.y += 0.3 + 2.2 * u;
      this.brush(this.p, Stamp.Brush, 1.0 - 0.4 * u, 0.1 + 0.05 * (i % 2), 1.2 + 0.5 * Math.sin(angle), lacquer, strength);
    }
    for (let i = 0; i < 4; i++) {
      const u = ((this.t * 0.8 + i * 0.27) % 1), angle = i * 1.9;
      this.p.copy(pos); this.p.x += Math.sin(angle) * 0.45; this.p.z += Math.cos(angle) * 0.45;
      this.p.y += 0.4 + 2.4 * u;
      this.brush(this.p, Stamp.Bead, 0.09, 0.09, 0, leaf, strength * unit(3 * (1 - u)));
    }
  }
  /** The Shogun's fire cast while he levitates: no blazing wreath, a master's restraint. A dark ink ring with a
   * gold-leaf hairline closing round his chest as the charge fills, and a few short gold flames licking off it. */
  masterCast(pos: Vec3, height: number, power: number) {
    const p = this.center.copy(pos).addScaledVector(this.eye, -0.3); p.y += height * 0.58;
    if (this.depth(p) < 0.6) return;
    const heat = unit(power), r = 0.75 + heat * 0.45, close = tau * (0.25 + 0.75 * heat);
    this.brush(p, Stamp.Mist, r * 2.6, r * 2.4, 0, lacquer, 0.5);
    this.ring(p, r, this.eye, this.right, 1.57, close, 0.2, lacquer, 1, 0.04);
    this.ring(p, r * 1.01, this.eye, this.right, 1.57, close, 0.035, leaf, 1, 0.05);
    for (let i = 0; i < 6; i++) {
      const a = 1.57 + close * (i + 0.5) / 6;
      this.p.copy(p).addScaledVector(this.right, Math.cos(a) * r).addScaledVector(this.up, Math.sin(a) * r);
      const h = 0.3 + 0.25 * heat + 0.08 * Math.sin(this.t * 13 + i * 2);
      this.brush(this.p, Stamp.Rise, h * 0.6, h, a - 1.57, i % 2 ? leaf : ember, 0.9);
    }
    // Fire incoming: a hot core held at his chest, in FRONT of him, gold at its heart and vermilion around it,
    // already plain early in the charge and swelling and flaring toward release. Heat on his body only: nothing
    // is painted on the ground, where there is no damage.
    const c = this.w.copy(pos).addScaledVector(this.eye, 0.45); c.y += height * 0.58; // +eye: towards the camera
    const size = 0.45 + 0.9 * heat, flicker = 0.9 + 0.1 * Math.sin(this.t * 23);
    this.brush(c, Stamp.Mist, size * 1.9, size * 1.7, 0, vermilion, (0.55 + 0.35 * heat) * flicker);
    for (let i = 0; i < 5; i++) {
      const a = Math.PI / 2 + (i - 2) * 0.45, h = size * (0.7 + 0.5 * heat) * (i === 2 ? 1.3 : 1) + 0.05 * Math.sin(this.t * 17 + i * 3);
      this.p.copy(c).addScaledVector(this.right, (i - 2) * size * 0.16); this.p.y += h * 0.25;
      this.brush(this.p, Stamp.Rise, h * 0.55, h, a - Math.PI / 2, i % 2 ? vermilion : orange, 0.95);
    }
    this.brush(c, Stamp.Mist, size * 0.95, size * 0.85, 0, heart, 0.95 * flicker);
    this.brush(c, Stamp.Star, size * (0.6 + 0.5 * heat), size * (0.5 + 0.4 * heat), this.t * 2, paleLeaf, 0.6 + 0.4 * heat);
  }
  /** A fire bolt the Shogun cast: a black ink comet with a gold-leaf flame at its head, not the common orange one. */
  masterBolt(pos: Vec3, vel: Vec3) {
    const dir = this.axis.copy(vel).normalize();
    const angle = Math.atan2(dir.dot(this.up), dir.dot(this.right)) - Math.PI / 2;
    for (let i = 5; i >= 0; i--) {
      const p = this.p.copy(pos).addScaledVector(dir, -i * 0.2);
      const s = Math.sin(14 * this.t + i * 1.15); p.y += s * i * 0.015;
      this.brush(p, Stamp.Mist, 0.6, 0.6, i, lacquer, 0.9 - i * 0.12);
      this.brush(p, Stamp.Rise, 0.62 - i * 0.08, 0.95 - i * 0.1, angle + Math.PI + 0.3 * s, i > 2 ? lacquer : leaf, 1 - i * 0.12);
    }
    this.brush(this.p, Stamp.Star, 0.7, 0.55, angle, paleLeaf);
  }
  /** A phase change of the Shogun's: a single ensō brushed round him on the floor (`t` 0..1 of its life), ink with
   * a gold-leaf hairline, and one vertical gold stroke rising behind him. Dignified, not an explosion. */
  flourish(pos: Vec3, normal: Vec3, along: Vec3, height: number, t: number) {
    const draw = unit(t * 2.2), fade = unit(2.5 * (1 - t));
    const n = normal as T.Vector3, a = along as T.Vector3;
    this.center.copy(pos);
    this.ring(this.center, 1.7, n, a, 1.2, tau * 0.94 * draw, 0.36, lacquer, fade, 0.05);
    this.ring(this.center, 1.74, n, a, 1.2, tau * 0.94 * draw, 0.035, leaf, fade, 0.06);
    // Beside him (on the camera's right), not hidden behind his body.
    const p = this.p.copy(pos).addScaledVector(this.eye, -0.2).addScaledVector(this.right, 0.75); p.y += height * (0.2 + 0.45 * draw);
    this.brush(p, Stamp.Brush, height * 0.9 * draw, 0.17, Math.PI / 2, leaf, 0.85 * fade);
    this.brush(p, Stamp.Brush, height * 0.8 * draw, 0.06, Math.PI / 2, paleLeaf, 0.85 * fade);
  }
  /** The Hollow Ronin's teleport: he comes apart into the same spirit ink as his body. Slate is the pigment: a
   * dark indigo wash, a broad slate rift and slate / indigo strands unravelling up and out as he goes (winding
   * back in as he arrives); cold colour is only a narrow frost seam down the rift and four small wisps. Drawn
   * exactly where the mechanics put the portal; every portal of his (feints included) takes this same path. */
  roninPortal(pos: Vec3, strength: number, arriving: boolean) {
    const t = this.t * 5 * (arriving ? -1 : 1), p = this.center.copy(pos); p.y += 1.18;
    this.brush(p, Stamp.Mist, 2.6, 3.8, 0, wraith, strength);
    this.brush(p, Stamp.Rift, 1.5, 3.6, 0.27, slate, strength);
    this.brush(p, Stamp.Rift, 0.22, 3.0, 0.25, frost, strength);
    this.brush(p, Stamp.Brush, 2.6, 0.12, 1.84, bone, 0.7 * strength);
    for (let i = 0; i < 12; i++) {
      const u = i / 12, angle = i * 2.4 + t * 0.6;
      const radius = strength * (0.35 + 0.6 * u);
      this.p.copy(pos); this.p.x += Math.sin(angle) * radius; this.p.z += Math.cos(angle) * radius;
      this.p.y += 0.3 + 2.3 * u;
      this.brush(this.p, Stamp.Brush, 1.15 - 0.45 * u, 0.12 + 0.06 * (i % 2), 1.2 + 0.5 * Math.sin(angle), i % 3 ? slate : wraith, strength);
    }
    for (let i = 0; i < 4; i++) {
      const angle = i * 2.4 + t, radius = strength * (0.5 + 0.15 * Math.cos(i));
      this.p.copy(pos); this.p.x += Math.sin(angle) * radius; this.p.z += Math.cos(angle) * radius;
      this.p.y += 0.8 + i * 0.4;
      this.brush(this.p, Stamp.Rise, 0.28, 0.75, -0.18 + 0.44 * Math.sin(angle), ice, 0.6 * strength);
    }
  }
  /** A boss slam's ground shock: a heavy ink ring racing out to `radius`, a bone-white rim,
   * radial cracks dragged out from the impact and dust puffs riding the front. Everything stays
   * inside `cover`'s reach per sector and inside `radius` at its RENDERED edge (the ribbon shader
   * swells a stroke past its scale by up to `swell(width)`), so the ink never claims ground the
   * blast cannot reach: no ring through a wall or a pillar, none past the hit's outer radius. */
  shock(pos: Vec3, normal: Vec3, along: Vec3, radius: number, t: number, seed: number, cover: CoverReach) {
    const n = normal as T.Vector3, a = along as T.Vector3;
    const spread = 1 - (1 - t) ** 3, fade = unit(1.5 * (1 - t));
    // The rendered edge stays a few centimetres inside the outer radius: a stroke's lift along a sloped
    // normal shifts it sideways in XZ by about that much.
    const front = Math.max(0.2, (radius - 0.06) * spread) / swell(shockInk); // ink scale; its rendered edge is `edge`
    const edge = front * swell(shockInk);
    const side = this.side.crossVectors(n, a);
    this.center.copy(pos);
    // The ring: one ribbon arc per run of sectors whose reach covers the rendered edge.
    const count = cover.sectors, w = cover.width;
    let dead = -1;
    for (let k = 0; k < count; k++) if (cover.reach[k] < edge) { dead = k; break; }
    if (dead < 0) {
      this.ring(this.center, front, n, a, seed, tau, -shockInk, ink, fade, 0.05);
      this.ring(this.center, front * 0.97, n, a, seed + 1, tau, shockRim, bone, fade, 0.06);
    } else {
      for (let step = 1, start = -1; step <= count; step++) {
        const k = (dead + step) % count, live = cover.reach[k] >= edge;
        if (live && start < 0) start = k;
        if (start >= 0 && (!live || step === count)) {
          const end = live ? k + 1 : k, arc = (((end - start) % count) + count) % count * w;
          this.ring(this.center, front, n, a, start * w, arc, -shockInk, ink, fade, 0.05);
          this.ring(this.center, front * 0.97, n, a, start * w, arc, shockRim, bone, fade, 0.06);
          start = -1;
        }
      }
    }
    for (let i = 0; i < 9; i++) {
      // Cracks: fixed angles per slam, reaching most of the way to the front, then drying; each one
      // stops short of the cover in its direction (and its neighbours', for its width).
      const angle = seed * 7 + i * tau / 9 + 0.25 * Math.sin(seed * 13 + i * 5);
      // A crack runs from 0.35 m out along `angle`, `width` wide: every point of it lies within its far end's
      // distance plus half its width, and within asin(half width / 0.35) of its angle.
      const width = 0.09 + 0.05 * (i % 3), half = Math.asin(Math.min(1, width / 2 / 0.35));
      const room = Math.min(cover.minReach(angle, half), edge) - 0.35 - width / 2;
      const len = Math.min(room, front * (0.55 + 0.3 * Math.sin(i * 3 + seed)) * unit(t * 5));
      if (len <= 0.05) continue;
      const dir = this.axis.copy(a).multiplyScalar(Math.cos(angle)).addScaledVector(side, Math.sin(angle));
      const mid = this.p.copy(pos).addScaledVector(dir, 0.35 + len / 2).addScaledVector(n, 0.04);
      this.cross.crossVectors(n, dir);
      this.m.makeBasis(dir, this.cross, n).scale(this.scale.set(len, width, 1)).setPosition(mid);
      this.decals.add(this.m, ink, unit(1.8 * (1 - t)), Stamp.Brush);
    }
    // Dust riding just behind the front. A puff is a camera-facing quad: every point of it lies within its
    // half-diagonal of its centre, so that disc (mapped into the plane) must fit inside the reach of every
    // direction it spans; a puff that would cross a shadow shrinks to fit, or is left out.
    for (let i = 0; i < 8; i++) {
      const angle = seed * 3 + i * tau / 8;
      const r = Math.max(0, edge - 0.5);
      this.p.copy(pos).addScaledVector(a, r * Math.cos(angle)).addScaledVector(side, r * Math.sin(angle));
      this.p.addScaledVector(n, 0.3 + 0.3 * t);
      const uv = cover.map(this.p.x, this.p.z), rc = Math.hypot(uv.u, uv.v), theta = Math.atan2(uv.v, uv.u);
      let w = 0.8 + 0.5 * t, h = 0.6 + 0.4 * t;
      const rho = Math.hypot(w, h) / 2 * cover.stretch;
      const fit = Math.min(1, (rho + Math.min(cover.room(theta, rc, rho), edge - rc - rho)) / rho);
      if (fit < 0.35) continue;
      w *= fit; h *= fit;
      this.brush(this.p, Stamp.Mist, w, h, angle, smoke, 0.55 * fade);
    }
  }
  /** The enraged King: broad vermilion bristles flaring up and out from beyond his shoulders, behind
   * him, each over a darker ink underlay so it reads against bright ground and sky. A few big strokes,
   * not mist, and none over his head or face, so his red eyes and his tells stay clear. */
  /** Whether a rage stroke at `at` (centre) and `reach` (half its length) would cross a weapon: within reach + 0.35 m
   *  of the blade segment when one is given, or on the weapon side (`clear`, a world direction) during a windup. */
  private onWeapon(at: T.Vector3, reach: number, center: T.Vector3, blade?: { grip: Vec3; tip: Vec3 } | null, clear?: T.Vector3 | null) {
    if (clear && (at.x - center.x) * clear.x + (at.z - center.z) * clear.z > 0) return true;
    if (!blade) return false;
    const ax = blade.tip.x - blade.grip.x, ay = blade.tip.y - blade.grip.y, az = blade.tip.z - blade.grip.z;
    const len2 = ax * ax + ay * ay + az * az || 1;
    const k = unit(((at.x - blade.grip.x) * ax + (at.y - blade.grip.y) * ay + (at.z - blade.grip.z) * az) / len2);
    const dx = at.x - blade.grip.x - ax * k, dy = at.y - blade.grip.y - ay * k, dz = at.z - blade.grip.z - az * k;
    return dx * dx + dy * dy + dz * dz < (reach + 0.35) ** 2;
  }
  /** `blade` / `clear`: keep every stroke off his sword (the Shogun's borrowed rage); the Bandit King passes neither. */
  rage(pos: Vec3, height: number, blade?: { grip: Vec3; tip: Vec3 } | null, clear?: T.Vector3 | null) {
    const p = this.center.copy(pos).addScaledVector(this.eye, -0.45);
    p.y += height * 0.6;
    if (this.depth(p) < 0.85) return;
    const t = this.t;
    for (let i = 0; i < 12; i++) {
      const side = i % 2 ? 1 : -1, rank = (i >> 1) / 5; // 0 low on the arm … 1 up at the shoulder top
      const u = (t * (1.1 + 0.25 * Math.cos(i * 2.3)) + i * 0.381) % 1; // each stroke's own flare cycle
      const flare = unit(4 * u) * unit(2.2 * (1 - u));
      const length = height * (0.26 + 0.14 * (1 - rank)) * (0.75 + 0.35 * flare);
      const width = height * (0.085 + 0.03 * ((i * 7) % 3) / 2);
      // Rooted just outside his shoulder silhouette, fanning from out-and-up (low) to steeply up (high).
      const lean = Math.PI / 2 - side * (1.05 - 0.7 * rank);
      const out = height * (0.36 + 0.05 * rank) + length * 0.5 * Math.abs(Math.cos(lean));
      this.p.copy(p).addScaledVector(this.right, side * out);
      this.p.y += height * (-0.14 + 0.24 * rank) + length * 0.5 * Math.sin(lean) + 0.03 * height * Math.sin(t * 9 + i);
      if ((blade || clear) && this.onWeapon(this.p, length * 0.5, p, blade, clear)) continue;
      this.brush(this.p, Stamp.Brush, length * 1.08, width * 1.35, lean, ink, 0.55 * flare);
      this.brush(this.p, Stamp.Brush, length, width, lean, vermilion, 0.95 * flare);
    }
  }
  /** The Shogun's borrowed rage streaming off him: red ink strokes rising from his body and thinning out above his head,
   *  each on its own cycle, all set behind his silhouette (the body in front hides them) and kept off his sword. */
  rageStream(pos: Vec3, height: number, blade?: { grip: Vec3; tip: Vec3 } | null, clear?: T.Vector3 | null) {
    const c = this.center.copy(pos).addScaledVector(this.eye, -0.5);
    if (this.depth(c) < 0.85) return;
    const t = this.t;
    for (let i = 0; i < 10; i++) {
      const u = (t * (0.7 + 0.13 * ((i * 5) % 4)) + i * 0.317) % 1; // its own climb, 0 at the waist … 1 gone above him
      const side = ((i * 7) % 10) / 10 * 2 - 1; // spread across his width
      const length = height * (0.16 + 0.12 * (1 - u)), width = height * 0.05 * (1 - 0.6 * u);
      this.p.copy(c).addScaledVector(this.right, side * height * 0.24);
      this.p.y += height * (0.35 + 0.95 * u) + 0.04 * height * Math.sin(t * 5 + i);
      if (this.onWeapon(this.p, length * 0.5, c, blade, clear)) continue;
      const fade = unit(5 * u) * (1 - u);
      this.brush(this.p, Stamp.Brush, length, width, Math.PI / 2 + 0.12 * side, vermilion, 0.9 * fade);
    }
  }
  /** The Empress's release: a short flame-ink flick from her palm to where her bolts actually start, drawn out
   * from the palm over the first quarter of its life and then drying. Purely visual: the bolts' own origin and
   * hit volumes are untouched. */
  handoff(from: Vec3, to: Vec3, t: number) {
    const reach = unit(t * 4), fade = unit(1.6 * (1 - t));
    // The drawn-out tip, then both ends on screen. The stroke is a camera-facing quad, so it is sized and placed
    // from the PROJECTED segment: centred where the two projected ends meet halfway, at the segment's middle
    // depth, and exactly as long on screen as the segment is: never past either end at an oblique angle.
    const tip = this.cross.copy(to).sub(from).multiplyScalar(reach).add(from);
    const a = this.p.copy(from).project(this.camera), b = this.w.copy(tip).project(this.camera);
    if (a.z > 1 || b.z > 1 || a.z < -1 || b.z < -1) return;
    const mid = this.axis.copy(from).add(tip).multiplyScalar(0.5);
    const depth = -mid.applyMatrix4(this.camera.matrixWorldInverse).z;
    if (depth <= 0) return;
    const half = Math.tan(T.MathUtils.degToRad(this.camera.fov) / 2) / this.camera.zoom;
    const dx = (b.x - a.x) * this.camera.aspect, dy = b.y - a.y;
    const len = depth * half * Math.hypot(dx, dy);
    if (len < 0.01) return;
    const angle = Math.atan2(dy, dx);
    mid.set((a.x + b.x) / 2 * depth * half * this.camera.aspect, (a.y + b.y) / 2 * depth * half, -depth).applyMatrix4(this.camera.matrixWorld);
    this.brush(mid, Stamp.Brush, len, 0.16, angle, scarlet, fade);
    this.brush(mid, Stamp.Brush, len * 0.92, 0.08, angle, orange, fade);
    this.brush(mid, Stamp.Brush, len * 0.75, 0.035, angle, ember, fade);
  }
  flyingCleaver(pos: Vec3, vel: Vec3) {
    const p = this.p.copy(pos);
    if (this.depth(p) < 0.63) return;
    const angle = Math.atan2(vel.y, vel.x) + this.t * 17;
    // Tumbling ink trail: three fading ghosts of the spinning blade, lagging along its flight.
    this.axis.copy(vel).normalize();
    for (let k = 3; k >= 1; k--) {
      this.w.copy(pos).addScaledVector(this.axis, -0.5 * k);
      this.ring(this.w, 0.41, this.eye, this.right, angle - 0.95 * k, 3.6, -0.3, ink, 0.5 / k);
    }
    p.copy(pos);
    this.ring(p, 0.41, this.eye, this.right, angle, 4.3, -0.35, ink);
    this.ring(p, 0.43, this.eye, this.right, angle, 3.92, 0.21, bronze);
    this.brush(p, Stamp.Star, 0.48, 0.54, angle, bone);
    this.axis.copy(vel).normalize(); p.addScaledVector(this.axis, -0.54);
    this.side.crossVectors(this.eye, this.axis).normalize();
    this.m.makeBasis(this.axis, this.side, this.eye).scale(this.scale.set(1.27, 0.28, 1)).setPosition(p);
    this.stamps.add(this.m, ink, 0.8, Stamp.Brush);
  }
  rush(from: Vec3, to: Vec3, alpha: number, enemy: boolean, master = false) {
    const axis = this.axis.subVectors(to, from), length = axis.length();
    if (length < 0.1) return;
    axis.normalize(); this.side.crossVectors(this.eye, axis);
    if (this.side.lengthSq() < 0.001) this.side.copy(this.right);
    else this.side.normalize();
    const p = this.center.copy(from).lerp(to, 0.5); p.y += enemy ? 0.62 : 0.81;
    for (let i = -2; i <= 2; i++) {
      this.p.copy(p).addScaledVector(this.side, 0.21 * i);
      this.m.makeBasis(axis, this.side, this.eye).scale(this.scale.set(length, i ? 0.11 : 0.82, 1)).setPosition(this.p);
      this.stamps.add(this.m, i < 1 ? ink : master ? leaf : enemy ? bronze : scarlet, alpha, Stamp.Brush);
    }
  }
  /** An airborne pressure front and radially thrown flames, not a fire patch. */
  /** `level` 1–3: a charged bolt's burst is heavier — bolder, darker rings and more, taller flames (level 3 adds an
   *  outer ink ring); every mark still only over hittable cells. */
  burst(pos: Vec3, r: number, t: number, mask: BurstMask, level = 1) {
    // The player's Ink Fire burst, in his own colours (ink, his scarf's red, an ember hairline), and honest: every
    // ring arc, flame and the central flash is drawn only over cells of `mask` (sector × radius) where the burst
    // can hit a body, filled once at the burst from combat's own rule; gaps stay gaps.
    const spread = 1 - (1 - t) ** 4, alpha = unit(1.65 * (1 - t));
    const p = this.center.copy(pos); p.y += 0.09;
    const front = Math.max(0.15, (r - 0.06) * spread) / swell(0.18);
    const heavy = 1 + 0.35 * (level - 1), size = r / 3.5;
    this.maskRing(p, front, t * 2, -0.18 * heavy, ink, alpha, 0.19 * heavy, mask);
    this.maskRing(p, front * 0.98, t, 0.11 * heavy, scarlet, alpha, 0.24 * heavy, mask);
    this.maskRing(p, front, t, 0.04 * heavy, ember, alpha, 0.26 * heavy, mask);
    if (level >= 3) this.maskRing(p, front * 0.86, t * 3, -0.24, ink, alpha * 0.9, 0.42, mask);
    // The flash at its heart: only if the cells all round the centre are hittable out to its quad's corners
    // (half-diagonal 1.38 × `heart`).
    let heart = 1.6 * size * (0.85 + 0.15 * level);
    while (heart > 0.15 && !mask.clearSpan(0, Math.PI, 0, heart * 1.38)) heart -= mask.dr / 1.38;
    if (heart > 0.15) {
      const clear = level >= 2 ? this.clearOfTells(p, heart * 2) : 1;
      this.brush(p, Stamp.Mist, heart * 2, heart * 1.9, t, smoke, alpha * 0.8 * clear);
      this.brush(p, Stamp.Star, heart * 1.6, heart * 1.2, t, ember, unit(1.35 - 3 * t) * clear);
    }
    for (let i = 0, flames = 21 + 9 * (level - 1); i < flames; i++) {
      const angle = i * 2.39996, d = front * (0.62 + Math.cos(i * 11) * 0.23);
      // Charged flames run wider, not much taller (a level-3 burst must not wall off the fight behind it).
      let h = ((1 - t) * (1.28 + Math.cos(6 + i * 7) * 0.51) + 0.32) * Math.min(1.1, Math.sqrt(size)) * (0.95 + 0.05 * level);
      this.p.copy(p); this.p.x += d * Math.cos(angle); this.p.z -= d * Math.sin(angle);
      this.p.y += 0.24 * h + t * Math.cos(i * 3);
      // A flame is a camera-facing puff about h across: it shrinks to fit inside hittable cells, or is left out.
      const uv = mask.map(this.p.x, this.p.z), rc = Math.hypot(uv.u, uv.v), theta = Math.atan2(uv.v, uv.u);
      const rho = h * 0.75, fit = mask.fit(theta, rc, rho) / rho;
      if (fit < 0.3) continue;
      h *= fit;
      const clear = level >= 2 ? this.clearOfTells(this.p, h) : 1, a = alpha * clear;
      // A brushed tongue: its ink edge, then the scarlet tongue and its ember core.
      const lean = -0.9 * Math.sin(angle);
      this.w.copy(this.p).addScaledVector(this.right, 0.09 * h);
      this.brush(this.w, Stamp.Rise, h * 0.96, h * 1.12, lean + 0.08, fireInk, a * 0.85);
      this.brush(this.p, Stamp.Rise, h * 0.8, h, lean, i % 3 ? scarlet : ink, a);
      this.brush(this.p, Stamp.Rise, h * 0.4, h * 0.55, lean, ember, a);
    }
  }
  /** A flat ring (basis X, up × X) at radius `r`, drawn only over sectors whose cells cover its whole rendered
   * band, from its inner edge `r·(1 − |width|)` to its swollen outer edge `r·swell(width)`. */
  private maskRing(c: T.Vector3, r: number, start: number, width: number, color: T.Color, alpha: number, lift: number, mask: BurstMask) {
    const r0 = r * (1 - Math.abs(width)), r1 = r * swell(width), count = mask.sectors, w = mask.width;
    let dead = -1;
    for (let k = 0; k < count; k++) if (!mask.clear(k, r0, r1)) { dead = k; break; }
    if (dead < 0) { this.ring(c, r, y as T.Vector3, x as T.Vector3, start, tau, width, color, alpha, lift); return; }
    for (let step = 1, from = -1; step <= count; step++) {
      const k = (dead + step) % count, live = mask.clear(k, r0, r1);
      if (live && from < 0) from = k;
      if (from >= 0 && (!live || step === count)) {
        const end = live ? k + 1 : k, arc = (((end - from) % count) + count) % count * w;
        this.ring(c, r, y as T.Vector3, x as T.Vector3, from * w, arc, width, color, alpha, lift);
        from = -1;
      }
    }
  }
  step(pos: Vec3, dir: Vec3, t: number, arrival: boolean) {
    const a = Math.sin(Math.PI * Math.sqrt(t)), h = 3.02 * unit(t * 6);
    const p = this.center.copy(pos).addScaledVector(this.eye, arrival ? -0.4 : 0);
    p.y += h * 0.44;
    const axis = this.axis.copy(dir).normalize(), lean = -0.48 * axis.dot(this.right);
    this.brush(p, Stamp.Mist, 2.9 * a, h, 0, steel, a * 0.51);
    this.brush(p, Stamp.Rift, 1.47 * a, h, lean, ink, a);
    this.brush(p, Stamp.Brush, h * 1.06, 0.45 * a, 1.57 + lean, ink, a);
    this.brush(p, Stamp.Brush, h * 0.8, 0.12 * a, 1.57 + lean, ice, a);
    const length = Math.min(2.4, Math.hypot(dir.x, dir.y, dir.z) * 0.57) * a;
    if (length > 0.01) {
      this.side.crossVectors(this.eye, axis).normalize();
      if (this.side.lengthSq() < 0.01) this.side.copy(this.right);
      for (let i = -1; i <= 1; i++) {
        this.p.copy(pos).addScaledVector(axis, (arrival ? -1 : 1) * length * 0.5);
        this.p.y += 0.83 + i * 0.24;
        this.m.makeBasis(axis, this.side, this.eye).scale(this.scale.set(length, i ? 0.09 : 0.4, 1)).setPosition(this.p);
        this.stamps.add(this.m, i === 1 ? ice : ink, a, Stamp.Brush);
      }
    }
    this.p.copy(pos); this.p.y += 0.08;
    this.ring(this.p, 1.16 * (arrival ? 0.3 + t : 1 - t), y, x, t * 5, 5.6, 0.36, ink, a);
  }
  /** A battle starts over: whoever belongs at this post stands on it again. One broad stroke of a dry brush pulled up across the body, and a few
   *  drops off its end. Ink alone: ice blue is the white ninjas' step, and nothing of it lies on the ground. */
  anew(pos: Vec3, t: number) {
    const k = 1 - (1 - unit(t * 3.2)) ** 3, a = unit(2.6 * (1 - t)), lean = ANEW_LEAN, long = 3.3;
    this.brush(this.anewAt(pos, long * (k - 1) / 2, 0.08), Stamp.Brush, long * k, 1.12 * (1 - 0.35 * t), lean, bone, 0.5 * a);
    this.brush(this.anewAt(pos, long * (k - 1) / 2, 0), Stamp.Brush, long * k, 1.02 * (1 - 0.35 * t), lean, ink, a);
    this.brush(this.anewAt(pos, long * (0.8 * k - 1) / 2 - 0.1, -0.52), Stamp.Brush, long * 0.62 * k, 0.26, lean + 0.05, ink, 0.85 * a);
    for (let i = 0; i < 6; i++) { const q = unit((t - 0.16 - 0.02 * i) * 2.2), f = some(i * 7 + 3), g = some(i * 5 + 11); if (q > 0) this.brush(this.anewAt(pos, long / 2 + q * (0.35 + 0.8 * f), (g - 0.5) * 1.3 - 0.9 * q * q), Stamp.Bead, 0.1 + 0.13 * g, 0.08 + 0.09 * f, lean, ink, a * (1 - q)); }
  }
  /** `u` along that stroke and `v` across it, on the screen before the body at `pos`. */
  private anewAt(pos: Vec3, u: number, v: number) {
    const c = Math.cos(ANEW_LEAN), s = Math.sin(ANEW_LEAN);
    this.p.copy(pos).addScaledVector(this.eye, -0.45).addScaledVector(this.right, u * c - v * s); this.p.y += 0.95 + u * s + v * c; return this.p;
  }
  cleavers(pos: Vec3, yaw: number, height: number, t: number) {
    const a = this.axis.set(Math.sin(yaw), 0, Math.cos(yaw));
    const p = this.center.copy(pos); p.y += height * 0.55;
    const fade = unit(2 - 2 * t);
    for (let side = -1; side <= 1; side += 2) {
      const n = this.side.copy(y).applyAxisAngle(a, side * 0.51);
      const reach = (1 - (1 - t) ** 4) * side * 3.5;
      const r = 1.83 + 0.34 * t;
      this.ring(p, r, n, a, -1.81 * side, reach, -0.35, ink, fade);
      this.ring(p, r + 0.08, n, a, -1.76 * side, reach, 0.143, bronze, fade);
      this.ring(p, r + 0.12, n, a, -1.61 * side, reach, 0.05, bone, fade);
    }
  }
}
