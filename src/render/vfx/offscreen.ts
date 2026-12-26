// Off-screen attack warnings. An enemy's wind-up is drawn in the world (the tell stroke), so one that starts behind the
// camera or past the screen's edge is invisible: the Shogun's echoes and his shadow-step cut, the Ronin's teleport cut
// and phantoms, an archer behind you. While an `enemyTelegraph` is live and its source is off screen, a small brush
// chevron sits on an ellipse inside the screen's edge, pointing toward it in the attack's colour, and fades as the
// tell ends. Nothing is drawn while the source is on screen, unless nothing of its warning can be seen there (`unseen`: a
// beam before her, and before the camera too): then the mark hangs at its place in the picture, over whatever hides it.
//
// - Live: the tell lasts while the attacker's view still shows it (`telegraph`), so an attack a hit cancels clears at
//   once (even between updates: no mark is ever raised), and a committed one (mechanics keep `telegraph` set) stays to
//   its blow; a charge's (`rush`) stays through the run, a leaper's through his leap (from his `landing` tell until it settles). So does a strike he has announced on the ground, whatever his pose shows, until that ends or is called off. One who is taken out of the game goes at once; only an attacker who never had a view falls back to the event's duration. The source is the attacker's live position (it follows a teleport).
// - Bearing: on the ground, relative to the camera's heading, so pitching the camera never turns "behind" into
//   "above". Behind is the bottom edge, ahead the top, left and right the sides. One steeply overhead is at the top.
// - Feints: no mark for an attacker with several exits open (it would single out the real one), like its tell.
// - None is ever missing: every live warning has a slot of its own (the pool grows; no new one pushes another out) and is
//   painted. No other sign tells of an attack from outside the picture.
// - Clutter: warnings within MERGE_ANGLE share one mark (a doubled chevron). MAX_MARKS are painted in full: whatever
//   strikes soonest (at the same moment, what flies at him before a blade); the rest quietly (one small, still chevron).
//   Marks keep clear of each other, so none hides another.
// - Clearance: each mark's PAINTED extent (its halo) keeps clear of the HUD's corners and the boss bar (the ellipse),
//   of the touch buttons (their live DOM rectangles, re-read twice a second) and of the player's own silhouette;
//   a mark that would touch one slides along the ellipse to the nearest free spot.
// No audio system exists yet, so there is no positional sound.
import * as T from 'three';
import { BODY_SIZE, type CharacterView, type GameEvents, type ProjectileView } from '../../core/contract';
import type { EventBus } from '../../core/events';
import { clamp } from '../../core/math';
import { PALETTE as P } from '../../core/palette';

type Ctx = CanvasRenderingContext2D;
type Kind = GameEvents['enemyTelegraph']['kind'];

const TELLS = 8;
/** Marks painted in full; any more are painted quietly, at QUIET of the size. */
export const MAX_MARKS = 4;
const QUIET = 0.68;
export const MERGE_ANGLE = 0.42;
const FADE_IN = 0.08;
/** Fade after the attacker's view drops the tell (the blow, or a cancel), and after a timed tell runs out. */
export const END_FADE = 0.16;
export const EXPIRE_FADE = 0.3;
/** How long past its published landing (s) a leap's mark waits for the landing's own event, which hit-stop can hold back. */
const AIR_SPARE = 0.5;
/** How long a mark in the picture outlasts the last frame on which nothing of her could be seen (s). */
const HOLD = 0.2;
/** Bridge a single clear frame at a post's edge, even at 30 Hz. */
const BALL_HOLD = 0.04;
/** The ways it may point at her place: down, from the left, from the right, up. */
const OVER = [Math.PI / 2, 0, Math.PI, -Math.PI / 2];
const CHEST = 1.2;
/** Half an arrow's thickness as it hits (m). */
const ARROW_R = 0.12;
/** A mark beats between this strength and full; a quiet one stands still at it (it is an attack's all the same, only one too many to be painted in full). No lower: what a player has to find is its weakest moment, and below that its ink edge is lost on
 *  pale rock, on snow and on ice (the lead, on a phone's pictures of all three). */
export const PULSE_LOW = 0.8;
const RECTS = 24;
/** Not an actor: the id of a mark to a landing spot. */
const SPOT = -2, VOLLEY = -3, FIRE_GAP = Math.PI / 9; // separate incoming directions over 20°

interface Tell { caster: boolean; blade: boolean; /** her arrow is in the air (its projectile, else -1): from 40 m it takes over a second to him, and the mark stays with it */ shot: number; /** s until it is with him */ eta: number; /** she draws again while it flies: one mark for both, the arrow's first; the new draw keeps its own time until then */ again: boolean; /** his view says so itself (`signHidden`): his warning runs and nothing of it can be read */ sign: boolean; nextKind: Kind; nextAge: number; nextDuration: number; /** meant for somebody else for now: kept, not painted */ aside: boolean; /** in the picture (its place there, px), and for how long yet its mark hangs there */ over: boolean; sx: number; sy: number; held: number; live: boolean; id: number; x: number; y: number; z: number; kind: Kind; age: number; duration: number; seen: boolean; ended: number; checked: boolean; /** s left at most of the leap it has become, and that landing's tell id */ air: number; landing: number; /** has he had a view since this began? */ viewed: boolean; /** where a thrown fire will land, not an attacker: whose it is, and that landing's tell id */ spot: boolean; owner: number; tell: number; angle: number; alpha: number; /** where on the edge it was last drawn (screen angle; NaN: nowhere yet) */ at: number }

/** The mark's chevron size (px) for a screen. */
export const markSize = (w: number, h: number) => clamp(Math.min(w, h) * 0.036, 13, 22);
// The painter's geometry, in units of the size: the chevron's back corners and tip, how much it grows with urgency,
// the halo's width, the second chevron's step for a merged mark, and the ink drop behind.
const BACK = 0.62, HALF = 0.72, TIP = 0.42, GROW = 0.25, HALO = 0.86, STEP = 0.62, DROP = 0.95, DROP_R = 0.16, DROP_GROW = 0.14;
/** The farthest any painted pixel of a mark reaches from its centre (px): at full urgency, for one or a doubled
 *  chevron. Computed from the painter's own geometry, so clearance tests the real halo. */
export function markReach(s: number, count = 2) {
  const g = 1 + GROW, n = Math.min(Math.max(count, 1), 2), halo = (HALO / 2) * s;
  let r = 0;
  for (let j = 0; j < n; j++) {
    const o = -j * STEP;
    r = Math.max(r, Math.hypot(o - BACK * g, HALF * g) * s + halo, Math.abs(o + TIP * g) * s + halo);
  }
  return Math.max(r, (DROP + STEP * (n - 1) + DROP_R + DROP_GROW) * s);
}
/** Whether a shot or a throw is meant for somebody else. No target in the view: for him. (A blow may hit whoever stands near.) */
export const elsewhere = (a: CharacterView, player: number | undefined) => typeof a.targetId === 'number' && player !== undefined && a.targetId !== player;
/** Which views publish their wind-up (`telegraph`): every enemy view type (every ninja class, every boss, the legacy
 *  shogun included). Only a tell whose actor has no view at all runs on the event's duration. */
const publishes = (a: CharacterView) => a.kind === 'ninja' || a.kind === 'shogun';

/** The ellipse the marks sit on: inside the screen's edge by the mark's own painted reach, clear of the HUD's top
 *  corners (health, dials, timer) and the boss bar at the foot. */
export function markEllipse(w: number, h: number) {
  if (w === ellipse.w && h === ellipse.h) return ellipse;
  const r = markReach(markSize(w, h), 2);
  const side = Math.max(14, w * 0.03) + r, top = Math.max(92, h * 0.15) + r * 0.5, bottom = Math.max(70, h * 0.13) + r;
  ellipse.w = w; ellipse.h = h; ellipse.cx = w / 2; ellipse.cy = (top + (h - bottom)) / 2; ellipse.rx = Math.max(30, w / 2 - side); ellipse.ry = Math.max(30, (h - bottom - top) / 2);
  return ellipse;
}
/** (one, reused: it only changes with the screen) */
const ellipse = { w: NaN, h: NaN, cx: 0, cy: 0, rx: 0, ry: 0 };

/** Thrown or shot at him: it flies on alone, so at the same moment its warning comes before a blade's. */
const flies = (k: Kind) => k === 'throw' || k === 'shoot' || k === 'fire';
/** What a strike announced on the ground alone is marked as. */
const STRIKES: Partial<Record<GameEvents['groundTell']['kind'], Kind>> = { cutWedge: 'slash', chain: 'slash', wispStrike: 'rush', rushLane: 'rush' };
/** The fastest a mark travels along the edge (rad/s): half way round in 0.15 s. Some direction always flips (straight overhead); it slides. */
const SLIDE = Math.PI / 0.15;
/** The shortest way round from screen angle `b` to `a` (−π..π), however many turns either has made. */
const round = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
/** How long until it strikes (s): the rest of the wind-up, or of the leap. */
const left = (t: Tell) => t.shot >= 0 ? t.eta : Math.max(0, t.air > 0 ? t.air - AIR_SPARE : t.duration - t.age);
/** Whether `a` matters more than `b`: a warning still live before one that fades, then the one that strikes sooner (they all run
 *  down together, so the order holds while they live), then what flies before a blade, then the older. */
const before = (a: Tell, b: Tell) => {
  // Projected blades take only the space and pulse slots left by the existing marks.
  if (a.blade !== b.blade) return !a.blade;
  if (a.ended < 0 !== b.ended < 0) return a.ended < 0;
  const d = left(a) - left(b); if (Math.abs(d) > 1e-6) return d < 0;
  return flies(a.kind) !== flies(b.kind) ? flies(a.kind) : a.age > b.age;
};
const newTell = (): Tell => ({ caster: false, blade: false, shot: -1, eta: 0, again: false, sign: false, nextKind: 'shoot', nextAge: 0, nextDuration: 0, aside: false, over: false, sx: 0, sy: 0, held: 0, live: false, id: -1, x: 0, y: 0, z: 0, kind: 'slash', age: 0, duration: 0, seen: false, ended: -1, checked: false, air: 0, landing: -1, viewed: false, spot: false, owner: -1, tell: -1, angle: 0, alpha: 0, at: NaN });
const newMark = () => ({ blade: false, caster: false, x: 0, y: 0, angle: 0, alpha: 0, urgency: 0, count: 0, color: P.enemyRed as string, quiet: false, reach: 0, over: false, sx: 0, sy: 0 });
/** How far past the ellipse a mark at `a` goes: in the lower half out towards the screen's corners, where the eye looks for it; above, the
 *  corners are the HUD's (his health, the dials, the clock). */
const outward = (a: number) => { const c = Math.cos(a), s = Math.sin(a); return s > 0 ? (c ** 4 + s ** 4) ** -0.25 : 1; };

const colour = (k: Kind) => (k === 'sweep' || k === 'slam' || k === 'thrust' ? P.gold : k === 'fire' ? '#e8481c' : P.enemyRed);

export class OffscreenTells {
  private tells: Tell[] = Array.from({ length: TELLS }, newTell);
  private order: Tell[] = [];
  // Later volleys have no wind-up. Keep their ids separately from the caster's
  // sign, which belongs only to the time he is gathering fire.
  private balls = new Map<number, { ids: number[]; flying: ProjectileView[]; marks: Tell[] }>();
  /** This frame's marks, the most important first (`shown` of them); the first MAX_MARKS are painted in full. Read by tests. */
  readonly marks = Array.from({ length: MAX_MARKS }, newMark);
  shown = 0;
  /** Rectangles the marks keep clear of (x0, y0, x1, y1): the touch buttons (DOM), then the player's silhouette. */
  private rects = new Float32Array(RECTS * 4);
  private domRects = 0;
  private domAge = Infinity;
  /** Reads the touch buttons' rectangles; replaceable in tests. Returns how many it wrote. */
  readButtons: (out: Float32Array, max: number) => number = readTouchButtons;
  /** An attacker whose mark must not show: mid-feint (several exits open), a mark would single out the real one. */
  hidden: (id: number) => boolean = () => false;
  /** An attacker in the picture of whose warning nothing can be seen: its mark hangs there. */
  unseen: (id: number) => boolean = () => false;
  bladeCovered: (id: number, eye: T.Vector3, player: CharacterView, sign: boolean) => boolean = (_, _eye, _player, sign) => sign;
  /** Whether the camera sees that point past everything solid: an arrow in the picture tells of itself only then. */
  sees: (x: number, y: number, z: number) => boolean = () => true;
  private v = new T.Vector3();
  private fwd = new T.Vector3();

  attach(bus: EventBus<GameEvents>) {
    const drop = (id: number) => { for (const t of this.tells) if (t.live && t.id === id && t.shot < 0) t.live = false; }; // (an arrow already in the air flies on without her)
    const open = (id: number, kind: Kind, pos: { x: number; y: number; z: number }, duration: number) => {
      let slot = this.tells.find(t => t.live && t.id === id); const fresh = !slot;
      if (slot && slot.shot >= 0) { slot.again = true; slot.nextKind = kind; slot.nextAge = 0; slot.nextDuration = Math.max(0.05, duration); return slot; } // (her last arrow is still in the air: it stays with that, then it is the new draw's)
      if (!slot) slot = this.tells.find(t => !t.live);
      if (!slot) this.tells.push(slot = newTell()); // (one per attacker at most: never pushes a live warning out)
      slot.caster = false; slot.live = true; slot.id = id; slot.kind = kind; slot.age = 0; slot.duration = Math.max(0.05, duration);
      slot.seen = false; slot.ended = -1; slot.checked = false; slot.air = 0; slot.landing = -1; slot.viewed = false; slot.held = 0; slot.aside = false; slot.spot = false; slot.shot = -1; slot.again = slot.sign = false; // (nothing of the last warning lives on in a new one)
      if (fresh) slot.at = NaN;
      slot.x = pos.x; slot.y = pos.y; slot.z = pos.z;
      return slot;
    };
    const settle = (owner: number, id: number) => { for (const g of this.strikes) if (g.left > 0 && g.owner === owner && g.id === id) g.left = 0; };
    // A thrown fire (the sorcerer's fan, the Shogun's bolts) comes down where nobody stands: a mark to that spot, until it burns there or is
    // called off. An upright phone shows hardly any of a fan's outer spots, and the small flames there warn only who sees them.
    const land = (e: GameEvents['groundTell']) => {
      let t = this.tells.find(q => !q.live); if (!t) this.tells.push(t = newTell());
      Object.assign(t, newTell(), { live: true, id: SPOT, spot: true, owner: e.ownerId, tell: e.tellId ?? -1, kind: 'fire', duration: Math.max(0.05, e.dangerStart ?? e.duration), seen: true, checked: true, x: e.a.x, y: e.a.y, z: e.a.z });
    };
    const landed = (owner: number, id: number) => { for (const t of this.tells) if (t.live && t.spot && t.owner === owner && t.tell === id && t.ended < 0) t.ended = 0; };
    // (he is down, or his leap was called off)
    const down = (id: number, landing: number) => { for (const t of this.tells) if (t.live && t.id === id && t.air > 0 && t.landing === landing) { t.air = 0; t.ended = 0; } };
    return [
      bus.on('enemyTelegraph', e => { open(e.enemyId, e.kind, e.pos, e.duration); }),
      bus.on('throw', e => {
        if (e.kind !== 'fireBolt') return;
        let volley = this.balls.get(e.ownerId);
        if (!volley) this.balls.set(e.ownerId, volley = { ids: [], flying: [], marks: [] });
        volley.ids.push(e.projectileId);
      }),
      // She has let go: the warning she drew under goes over to her arrow. (One meant for somebody else has none.)
      bus.on('throw', e => { if (e.kind !== 'arrow') return; for (const t of this.tells) if (t.live && t.id === e.ownerId && t.kind === 'shoot' && !t.aside && !t.spot) { t.shot = e.projectileId; t.eta = 0; t.again = false; t.ended = -1; t.seen = t.checked = true; } }),
      // He has leapt (his `telegraph` clears as he takes off): the mark holds from his announced landing until that settles.
      bus.on('groundTell', e => {
        if (e.kind !== 'landing') {
          if (e.kind === 'wispRise') return; // (where a wisp will rise: no strike)
          if (e.kind === 'fireDisc') land(e);
          let g = this.strikes.find(q => q.left <= 0); if (!g) this.strikes.push(g = { owner: 0, id: 0, left: 0 });
          g.owner = e.ownerId; g.id = e.tellId ?? -1; g.left = e.duration + (e.tellId === undefined ? 0 : AIR_SPARE);
          // Announced on the ground alone (her falling dragon): a mark of its own.
          if (!this.tells.some(t => t.live && t.id === e.ownerId && t.ended < 0)) open(e.ownerId, STRIKES[e.kind] ?? 'fire', e.a, e.dangerStart ?? e.duration);
          return;
        }
        const t = this.tells.find(q => q.live && q.id === e.ownerId) ?? open(e.ownerId, 'slam', e.a, e.dangerStart ?? e.duration);
        t.air = (e.dangerStart ?? e.duration) + AIR_SPARE; t.landing = e.tellId ?? -1; t.seen = true; t.ended = -1;
      }),
      bus.on('groundTellLit', e => { down(e.ownerId, e.tellId); landed(e.ownerId, e.tellId); }), bus.on('groundTellEnd', e => { down(e.ownerId, e.tellId); landed(e.ownerId, e.tellId); settle(e.ownerId, e.tellId); }), bus.on('groundTellCancel', e => { down(e.ownerId, e.tellId); landed(e.ownerId, e.tellId); settle(e.ownerId, e.tellId); }),
      // The knight plants before cutting. The swipe is the contact tick even on a miss.
      bus.on('swipe', e => {
        for (const t of this.tells) if (t.live && t.id === e.ownerId && t.kind === 'thrust' && t.ended < 0) t.ended = 0;
      }),
      bus.on('hit', e => { if (e.killed) drop(e.targetId); }),
      bus.on('assassinate', e => drop(e.targetId)),
      bus.on('playerDied', () => this.clear()),
      bus.on('playerRespawn', () => this.clear()),
      bus.on('playerReturned', () => this.clear()), // (water or a hazard set him back elsewhere, alive: nobody's attack follows him there)
      bus.on('runStart', () => this.clear()),
      bus.on('runEnd', () => this.clear()),
    ];
  }

  clear() { this.balls.clear(); for (const t of this.tells) t.live = false; for (const g of this.strikes) g.left = 0; this.shown = 0; }
  /** Strikes announced on the ground and not over yet, by their owner (`left`: s at most, should no end ever come). */
  private strikes: { owner: number; id: number; left: number }[] = [];
  private striking(owner: number) { for (const g of this.strikes) if (g.left > 0 && g.owner === owner) return true; return false; }

  /** Advance on sim time with this frame's views (the attacker's live tell state and position). */
  update(simDt: number, views: readonly CharacterView[], shots?: readonly ProjectileView[]) {
    this.lapse += simDt;
    for (const g of this.strikes) if (g.left > 0) g.left -= simDt;
    let him: number | undefined, me: CharacterView | undefined; for (let i = 0; i < views.length; i++) if (views[i].kind === 'player') { me = views[i]; him = me.id; break; }
    if (this.balls.size) this.followFire(views, shots, me);
    for (const t of this.tells) {
      if (!t.live || t.id === VOLLEY) continue;
      if (t.spot) { // (its thrower may fall meanwhile: it comes down all the same)
        if (t.ended >= 0) { if ((t.ended += simDt) > END_FADE) t.live = false; } else if ((t.age += simDt) > t.duration + (t.tell < 0 ? 0 : AIR_SPARE)) t.ended = 0;
        continue;
      }
      if (t.shot >= 0) { // with her arrow, whatever becomes of her, until that has landed, hit, been turned away or passed him: then gone at once
        t.age += simDt; if (t.again) t.nextAge += simDt; let q: ProjectileView | undefined; if (shots) for (let i = 0; i < shots.length; i++) if (shots[i].id === t.shot) { q = shots[i]; break; }
        if (q && me && !q.stuck) { // (one that flies is among the shots from its first picture on: missing, it is over, be it in the very step it was let go)
          const b = q.vel, speed = Math.hypot(b.x, b.y, b.z) || 1, half = me.height / 2, r = BODY_SIZE.player.radius;
          const on = ((me.pos.x - q.pos.x) * b.x + (me.pos.y + half - q.pos.y) * b.y + (me.pos.z - q.pos.z) * b.z) / speed;
          t.x = q.pos.x; t.y = q.pos.y - CHEST; t.z = q.pos.z; t.eta = Math.max(0, on / speed);
          if (on + (r * Math.abs(b.x) + half * Math.abs(b.y) + r * Math.abs(b.z)) / speed + ARROW_R > 0) continue; // (past him: past every part of him, for a steep one meets his feet long after his chest)
        }
        t.shot = -1; if (!t.again) { t.live = false; continue; }
        t.again = t.seen = false; t.kind = t.nextKind; t.age = t.nextAge - simDt; t.duration = t.nextDuration;
      }
      let a: CharacterView | undefined;
      for (let i = 0; i < views.length; i++) if (views[i].id === t.id) { a = views[i]; break; }
      if (a) {
        if (a.hp <= 0) { t.live = false; continue; }
        // The gathering ends immediately. A ground warning or a volley may still be live independently.
        const gathering = t.kind === 'fire' && a.telegraph === 'fire' && (a.ninjaClass === 'sorcerer' || a.ninjaClass === 'sorceress');
        if (t.caster && !gathering) {
          t.held = 0;
          if (!this.striking(t.id)) { t.live = false; continue; }
        }
        t.caster = gathering;
        // Whom it is meant for is decided while he draws. The warning lives on for as long: he may turn back, and says nothing new then. If it was
        // meant for somebody else as the draw ended, it goes with it: his view names nobody any more, and that must not make it one for him.
        if (t.ended < 0 && (publishes(a) ? !!a.telegraph : t.age + simDt < t.duration)) t.aside = flies(t.kind) && elsewhere(a, him);
        else if (t.aside) { t.live = false; continue; }
        t.x = a.pos.x; t.y = a.pos.y; t.z = a.pos.z; t.viewed = true;
        // The Ronin can still be lunging after his wind-up disappears.
        t.sign = !!a.signHidden;
        if (t.sign) { t.age += simDt; t.ended = -1; t.seen = t.checked = true; continue; }
      } else if (t.viewed) { t.live = false; continue; } // (he was there and is gone from the game: so is his strike)
      if (t.ended >= 0) {
        if ((t.ended += simDt) > (t.seen ? END_FADE : EXPIRE_FADE)) t.live = false;
        continue;
      }
      t.age += simDt;
      if (t.air > 0) { if ((t.air -= simDt) <= 0) t.ended = simDt; t.checked = true; continue; } // (in the air)
      if (a && publishes(a)) {
        if (a.telegraph) t.seen = true;
        // His pose no longer shows it, but the strike he announced on the ground is still coming.
        else if (this.striking(t.id)) { t.seen = t.checked = true; continue; }
        // Cancelled before any frame showed it (a hit between updates): it never gets a mark.
        else if (!t.seen) { t.live = false; continue; }
        // The view shows the tell's end (its blow, or a hit that cancelled it); a committed tell keeps `telegraph`. A charge is not over
        // as it starts: its mark stays for as long as he runs, or thrusts (the Hollow Ronin's dash): no lane on the ground says that he comes.
        else if (t.kind === 'thrust' && (a.anim === 'thrust' || (a.ninjaClass === 'heavy' && a.anim === 'attack'))) continue;
        else if (t.kind !== 'rush' || (a.anim !== 'rush' && a.anim !== 'thrust')) t.ended = simDt;
      } else if (t.age >= t.duration) {
        // A view that never publishes its wind-up (or no view): the event's own duration, fading from when it ran out.
        t.ended = t.age - t.duration;
      }
      t.checked = true;
    }
  }

  private followFire(views: readonly CharacterView[], shots?: readonly ProjectileView[], me?: CharacterView) {
    for (const [owner, volley] of this.balls) {
      // Only classify the new ids. 'fan' is his sky rain, with landing marks of
      // its own. A change of spell never reclassifies a bolt already in flight.
      const old = volley.flying.length;
      if (volley.ids.length > old) {
        let caster: CharacterView | undefined;
        for (const v of views) if (v.id === owner) { caster = v; break; }
        if (caster?.ninjaClass !== 'sorcerer' || caster.castPattern === 'fan' || elsewhere(caster, me?.id)) volley.ids.length = old;
      }
      let count = 0;
      if (me && shots) for (const id of volley.ids) {
        let q: ProjectileView | undefined;
        for (const s of shots) if (s.id === id) { q = s; break; }
        if (!q || q.stuck || q.owner !== 'enemy' || q.kind !== 'fireBolt') continue;
        const { pos, vel } = q, chest = me.pos.y + (me.height ?? BODY_SIZE.player.height) / 2;
        const closing = (me.pos.x-pos.x)*vel.x + (chest-pos.y)*vel.y + (me.pos.z-pos.z)*vel.z;
        if (!(closing > 0)) continue;
        volley.flying[count] = q;
        volley.ids[count++] = id;
      }
      volley.flying.length = volley.ids.length = count;
      if (!count) {
        for (const t of volley.marks) t.live = false;
        this.balls.delete(owner);
      }
    }
  }

  /** From his middle to a ball, squared (m²). */
  private distance(q: ProjectileView, player: CharacterView) {
    const v = this.v.copy(q.pos).sub(player.pos); v.y -= (player.height ?? BODY_SIZE.player.height)/2;
    return v.lengthSq();
  }
  private lapse = 0;
  /** Decide this frame's marks (no drawing). `dt`: s since the last frame's (by itself: the sim time gone by). */
  layout(w: number, h: number, camera: T.Camera, player: CharacterView | undefined, dt = this.lapse) {
    this.shown = 0; this.lapse = 0;
    if (!player || player.hp <= 0) return;
    const v = this.v;
    // Visibility belongs to this camera, not the simulation update. A visible
    // ball must not hide another coming from behind.
    for (const { marks, flying } of this.balls.values()) {
      // Nearest first, equals in the order they were thrown: a volley is a handful, and nearly in order already.
      for (let i = 1; i < flying.length; i++) {
        const q = flying[i], d = this.distance(q, player); let j = i;
        for (; j > 0 && this.distance(flying[j - 1], player) > d; j--) flying[j] = flying[j - 1];
        flying[j] = q;
      }
      let n = 0;
      for (const q of flying) {
        v.copy(q.pos).project(camera);
        const over = v.z >= -1 && v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1;
        if (!over) {
          const bearing = Math.atan2(q.pos.x-player.pos.x, q.pos.z-player.pos.z);
          let near = false;
          for (let i = 0; i < n && !near; i++) { const m = marks[i]; near = !m.over && Math.abs(round(bearing,Math.atan2(m.x-player.pos.x,m.z-player.pos.z))) <= FIRE_GAP; }
          if (near) continue;
        }
        // Keep the overlap with its projectile when distance order changes.
        let old = n; while (old < marks.length && marks[old].shot !== q.id) old++;
        if (old === marks.length) {
          const t = this.tells.find(s => !s.live) ?? newTell();
          if (!this.tells.includes(t)) this.tells.push(t);
          marks.push(Object.assign(t, newTell(), { id: VOLLEY, kind: 'fire', live: true, checked: true, age: 1, duration: 1 }));
        }
        const t = marks[old];
        marks[old] = marks[n];
        marks[n++] = t;
        t.over = over; t.sx = (v.x + 1) / 2 * w; t.sy = (1 - v.y) / 2 * h;
        t.at = NaN; t.shot = q.id; t.eta = Math.sqrt(this.distance(q, player)) / Math.hypot(q.vel.x,q.vel.y,q.vel.z);
        t.x = q.pos.x; t.y = q.pos.y - CHEST; t.z = q.pos.z;
      }
      while (marks.length > n) marks.pop()!.live = false;
    }
    // Camera heading on the ground (pitch-free): forward, and its right.
    camera.getWorldDirection(this.fwd); this.fwd.y = 0;
    if (this.fwd.lengthSq() < 1e-8) this.fwd.set(0, 0, -1);
    this.fwd.normalize();
    const fx = this.fwd.x, fz = this.fwd.z, rx = -fz, rz = fx;
    const { cx, cy, rx: ex, ry: ey } = markEllipse(w, h);
    const order = this.order; order.length = 0;
    for (const t of this.tells) {
      if (!t.live || !t.checked || t.aside || this.hidden(t.id)) { t.at = NaN; t.held = 0; continue; }
      if (t.id !== VOLLEY) {
        v.set(t.x, t.y + (t.spot ? 0.2 : CHEST), t.z).project(camera);
        t.over = v.z < 1 && v.x >= -1 && v.x <= 1 && v.y >= -1 && v.y <= 1;
      }
      const blade = !flies(t.kind) && t.ended < 0 && t.viewed;
      if (blade && t.sign && !this.bladeCovered(t.id, camera.position, player, true)) { t.held = 0; t.at = NaN; continue; }
      t.blade = t.over && blade && (t.sign || this.bladeCovered(t.id, camera.position, player, false));
      if (t.over) { // on screen: its own tell shows it (at a landing spot, the small flames), or the mark does (and stays a moment, for one who slips in and out of sight)
        t.at = NaN;
        // A blade has no afterglow. Re-evaluate cover on this picture alone.
        if (t.blade) t.held = HOLD;
        else if (!flies(t.kind)) { t.held = 0; continue; }
        else {
          const covered = t.shot >= 0 ? !this.sees(t.x, t.y + CHEST, t.z) : t.sign || this.unseen(t.id);
          t.held = covered ? (t.id === VOLLEY ? BALL_HOLD : HOLD) : t.caster ? 0 : t.held - dt;
          if (t.held <= 0) continue;
        }
        if (t.id !== VOLLEY) {
          t.sx = (v.x + 1) / 2 * w; v.set(t.x, t.y + 2.1, t.z).project(camera); t.sy = (1 - v.y) / 2 * h;
        }
      } else t.held = 0;
      const dx = t.x - player.pos.x, dz = t.z - player.pos.z;
      const side = dx * rx + dz * rz, ahead = dx * fx + dz * fz;
      // One steeply above him is up, one steeply below down: from 45° on his bearing gives way to that, so that overhead, where a step to
      // the side turns the bearing right round, it stands still.
      const flat = Math.hypot(side, ahead), rise = t.y - player.pos.y, steep = Math.abs(rise) / Math.max(flat, 1e-6), u = Math.min(1, Math.max(0, (steep - 1) / 1.5)), up = Math.abs(rise) < 1 ? 0 : u * u * (3 - 2 * u);
      const ax = flat > 1e-6 ? (1 - up) * side / flat : 0, ay = (flat > 1e-6 ? (1 - up) * -ahead / flat : 1 - up) - up * Math.sign(rise), angle = Math.atan2(ay, ax);
      const fadeIn = clamp(t.age / FADE_IN, 0, 1);
      const fadeOut = t.ended < 0 ? 1 : 1 - clamp(t.ended / (t.seen ? END_FADE : EXPIRE_FADE), 0, 1);
      t.alpha = t.sign || t.blade || t.caster ? 1 : fadeIn * fadeOut; // Keep the full pulse even on the first hidden frame.
      // A new mark is at once where it belongs; one already there slides.
      const most = SLIDE * dt; if (t.over) t.angle = Math.PI / 2; else t.angle = t.at = t.at === t.at ? round(t.at + clamp(round(angle, t.at), -most, most), 0) : angle;
      if (t.alpha <= 0) continue;
      let i = order.length; order.push(t);
      for (; i > 0 && before(t, order[i - 1]); i--) order[i] = order[i - 1];
      order[i] = t;
    }
    // The most important first: each takes a mark, or shares the one of a more important warning from nearly the same side.
    for (const t of order) {
      const urgency = clamp(t.age / t.duration, 0, 1);
      let k = this.marks[0], shared = false;
      for (let i = 0; i < this.shown && !shared; i++) {
        const m = this.marks[i]; if (m.over !== t.over || t.blade || m.blade || t.caster || m.caster) continue;
        if (t.over ? Math.hypot(m.sx - t.sx, m.sy - t.sy) < 1.5 * markSize(w, h) : Math.abs(round(m.angle, t.angle)) < (t.id === VOLLEY ? FIRE_GAP : MERGE_ANGLE)) { k = this.marks[i]; shared = true; }
      }
      if (shared) { k.count++; k.alpha = Math.max(k.alpha, t.alpha); k.urgency = Math.max(k.urgency, urgency); continue; }
      if (this.shown === this.marks.length) this.marks.push(newMark());
      k = this.marks[this.shown]; k.quiet = this.shown >= MAX_MARKS; this.shown++;
      k.blade = t.blade; k.caster = t.caster;
      k.angle = t.angle; k.alpha = t.alpha; k.urgency = urgency; k.count = 1; k.color = t.caster ? '#7a35ee' : colour(t.kind); k.over = t.over; k.sx = t.sx; k.sy = t.sy;
    }
    if (!this.shown) return;
    const rects = this.rects, n = this.keepOff(w, h, camera, player);
    for (let i = 0; i < this.shown; i++) {
      const k = this.marks[i];
      const reach = k.reach = k.quiet ? markReach(markSize(w, h) * QUIET, 1) : markReach(markSize(w, h), k.count);
      if (k.over) {
        // Over her place, pointing down at it; where a button or he is in the way, from one side, or from below. By the picture's edge, where
        // the health and the clock are, it stays on the ellipse and points outward.
        let done = false;
        for (let j = 0; j < 4 && !done; j++) {
          const a = OVER[j], x = k.sx - Math.cos(a) * reach, y = k.sy - Math.sin(a) * reach + (j ? 0.8 * reach : 0);
          if (((x - cx) / ex) ** 2 + ((y - cy) / ey) ** 2 > 1 || blocked(x, y, reach, rects, n)) continue;
          let taken = false;
          for (let j = 0; j < i; j++) {
            const other = this.marks[j];
            if ((k.blade || other.blade || k.caster || other.caster) && Math.hypot(other.x-x, other.y-y) < .85*(reach+other.reach)) { taken = true; break; }
          }
          if (taken) continue;
          k.x = x; k.y = y; k.angle = a; done = true;
        }
        if (done) continue;
        k.angle = Math.atan2(k.sy - cy, k.sx - cx);
      }
      // The nearest free spot along the ellipse (the mark's own bearing first, then either side of it): clear of the buttons and of him,
      // and of the more important marks — where there is no room for both, only of the former.
      let best = k.angle, found = false;
      for (let step = 0; step <= 126; step++) {
        const a = k.angle + (step % 2 ? 1 : -1) * Math.ceil(step / 2) * 0.05, x = cx + Math.cos(a) * ex * outward(a), y = cy + Math.sin(a) * ey * outward(a);
        if (blocked(x, y, reach, rects, n)) continue;
        if (!found) { best = a; found = true; }
        let taken = false;
        for (let j = 0; j < i && !taken; j++) { const o = this.marks[j]; taken = Math.hypot(o.x - x, o.y - y) < 0.85 * (reach + o.reach); }
        if (!taken) { best = a; break; }
      }
      k.x = cx + Math.cos(best) * ex * outward(best); k.y = cy + Math.sin(best) * ey * outward(best);
    }
  }

  private keepOff(w: number, h: number, camera: T.Camera, player: CharacterView) {
    // What to keep clear of: the touch buttons (re-read twice a second) and the player's silhouette on screen.
    let n = this.domRects; const rects = this.rects, v = this.v;
    v.set(player.pos.x, player.pos.y, player.pos.z).project(camera);
    const fx0 = (v.x + 1) / 2 * w, fy0 = (1 - v.y) / 2 * h, front = v.z < 1;
    v.set(player.pos.x, player.pos.y + (player.height ?? 1.75), player.pos.z).project(camera);
    if (front && v.z < 1 && n < RECTS) {
      const hx = (v.x + 1) / 2 * w, hy = (1 - v.y) / 2 * h, half = Math.max(18, Math.abs(fy0 - hy) * 0.32);
      rects[n * 4] = Math.min(fx0, hx) - half; rects[n * 4 + 1] = Math.min(fy0, hy) - 6;
      rects[n * 4 + 2] = Math.max(fx0, hx) + half; rects[n * 4 + 3] = Math.max(fy0, hy) + 6; n++;
    }
    return n;
  }
  /** A place for a sign that is no attack, pointing at `at`: over it where that is in the picture, else at the edge toward it; clear of the
   *  buttons, of him and of every attack mark of this frame. */
  spot(at: { x: number; y: number; z: number }, reach: number, w: number, h: number, camera: T.Camera, player: CharacterView) {
    const o = this.sign, { cx, cy, rx, ry } = markEllipse(w, h), n = this.keepOff(w, h, camera, player), v = this.v.set(at.x, at.y + 2.3, at.z).project(camera);
    if (v.z < 1 && Math.abs(v.x) < 0.94 && Math.abs(v.y) < 0.94) {
      const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h - reach;
      if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1 && this.freeSpot(x, y, reach, n)) { o.x = x; o.y = y; o.angle = Math.PI / 2; return o; }
    }
    return this.edgeSpot(at, reach, w, h, camera, player) ?? o;
  }
  /** Lower-priority signs yield rather than painting over a fully occupied edge. */
  edgeSpot(at: { x: number; y: number; z: number }, reach: number, w: number, h: number, camera: T.Camera, player: CharacterView) {
    const o = this.sign, { cx, cy, rx, ry } = markEllipse(w, h), n = this.keepOff(w, h, camera, player);
    camera.getWorldDirection(this.fwd); const l = Math.hypot(this.fwd.x, this.fwd.z) || 1, fx = this.fwd.x / l, fz = this.fwd.z / l, dx = at.x - player.pos.x, dz = at.z - player.pos.z;
    const angle = Math.atan2(-(dx * fx + dz * fz), -dx * fz + dz * fx); let a = angle;
    for (let step = 0; step <= 126; step++) {
      a = angle + (step % 2 ? 1 : -1) * Math.ceil(step / 2) * 0.05;
      const x = cx + Math.cos(a) * rx * outward(a), y = cy + Math.sin(a) * ry * outward(a);
      if (!this.freeSpot(x, y, reach, n)) continue;
      o.x = x; o.y = y; o.angle = angle; return o;
    }
    o.x = cx + Math.cos(angle) * rx * outward(angle); o.y = cy + Math.sin(angle) * ry * outward(angle); o.angle = angle;
    return undefined;
  }
  private freeSpot(x: number, y: number, reach: number, n: number) {
    if (blocked(x, y, reach, this.rects, n)) return false;
    for (let j = 0; j < this.shown; j++) {
      const k = this.marks[j]; if (Math.hypot(k.x - x, k.y - y) < reach + k.reach) return false;
    }
    return true;
  }
  private sign = { x: 0, y: 0, angle: 0 };

  draw(c: Ctx, w: number, h: number, time: number, camera: T.Camera, player: CharacterView | undefined, dt: number) {
    if ((this.domAge += dt) >= 0.5) { this.domAge = 0; this.domRects = this.readButtons(this.rects, RECTS - 1); }
    this.layout(w, h, camera, player, dt);
    if (!this.shown) return;
    const full = markSize(w, h);
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
    for (let i = 0; i < this.shown; i++) {
      const k = this.marks[i];
      const s = k.quiet ? full * QUIET : full, pulse = k.quiet ? PULSE_LOW : (1 + PULSE_LOW) / 2 + (1 - PULSE_LOW) / 2 * Math.sin(time * (7 + 11 * k.urgency));
      c.save(); c.translate(k.x, k.y); c.rotate(k.angle);
      const n = k.quiet ? 1 : Math.min(k.count, 2), g = k.quiet ? 1 : 1 + k.urgency * GROW;
      for (let j = 0; j < n; j++) {
        // A merged mark's second chevron sits inward of the first.
        const o = -j * s * STEP;
        c.beginPath(); c.moveTo(o - s * BACK * g, -s * HALF * g); c.lineTo(o + s * TIP * g, 0); c.lineTo(o - s * BACK * g, s * HALF * g);
        c.globalAlpha = k.alpha * pulse * 0.75; c.strokeStyle = P.paper; c.lineWidth = s * HALO; c.stroke();
        c.globalAlpha = k.alpha * pulse; c.strokeStyle = P.ink; c.lineWidth = s * 0.5; c.stroke();
        c.strokeStyle = k.color; c.lineWidth = s * 0.24; c.stroke();
      }
      if (k.quiet) { c.restore(); continue; } // (no drop of ink behind it)
      c.beginPath(); c.arc(-s * (DROP + STEP * (n - 1)), 0, s * (DROP_R + DROP_GROW * k.urgency), 0, Math.PI * 2);
      c.fillStyle = P.ink; c.fill();
      c.restore();
    }
    c.restore();
  }
}

function blocked(x: number, y: number, r: number, rects: Float32Array, n: number) {
  for (let i = 0; i < n; i++) {
    const x0 = rects[i * 4], y0 = rects[i * 4 + 1], x1 = rects[i * 4 + 2], y1 = rects[i * 4 + 3];
    const qx = Math.max(x0, Math.min(x, x1)), qy = Math.max(y0, Math.min(y, y1));
    if ((x - qx) ** 2 + (y - qy) ** 2 < r * r) return true;
  }
  return false;
}

/** The touch layer's buttons and hint, and the two menu buttons beside it (pause, whose word "Menu" hangs out of its own box, and full screen), as rectangles in CSS px (zero-size ones, hidden, are skipped). */
function readTouchButtons(out: Float32Array, max: number) {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return 0;
  let n = 0;
  const nodes = document.querySelectorAll('.rn-touch button, .rn-touch .touch-hint, .rn-touch-pause, .rn-touch-pause span, .rn-touch-fullscreen');
  for (let i = 0; i < nodes.length && n < max; i++) {
    const b = nodes[i].getBoundingClientRect();
    if (b.width < 1 || b.height < 1) continue;
    out[n * 4] = b.left - 4; out[n * 4 + 1] = b.top - 4; out[n * 4 + 2] = b.right + 4; out[n * 4 + 3] = b.bottom + 4; n++;
  }
  return n;
}
