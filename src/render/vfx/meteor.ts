// The Dragon Empress's meteor (groundTell kind 'meteor'): her answer to a player camping on a raised top. Over its
// `duration` (1 s) the top's footprint is marked with the fire tells' warning language — a torn ink border, ink seeping
// in from its edges, embers gathering, a gold flare just before impact — while her dragon dives from `from` onto `a`
// (drawn by Encounters.meteorDragon). At impact: a gold flash, flame bursting off the top and an ink splash. Then the
// struck top burns over EXACTLY its box for `burnFor` s (no fireZone: a disc would burn outside the marked top). The
// game's warm fire palette, in ink-stroke shapes.
import * as T from 'three';
import type { GameEvents } from '../../core/contract';
import { Stamp, type Batch } from './ink';

const soot = new T.Color('#240f17'), scarlet = new T.Color('#e3310b'), orange = new T.Color('#ff6721');
const gold = new T.Color('#ffbd42'), ember = new T.Color('#ffce59');
/** A catching top's deep red (not yet burning: never the fire's orange). */
const catchRed = new T.Color('#8a1e14'), warnRed = new T.Color('#7a1d14');
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const wob = (k: number, time: number) => 0.5 + 0.5 * Math.sin(hash(k) * 6.2832 + time * (0.6 + 0.8 * hash(k + 17)));
const ease = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
/** How far anything the mark lays on the top may reach past the footprint's edge (never more). */
export const METEOR_SLACK = 0.3;
/** Seconds the impact (flash, burst, splash) plays after the blast lands. */
export const METEOR_IMPACT = 0.6;
/** Seconds after the blast before the struck top can burn a body (the Lead: a fixed 0.5 s grace): drawn catching. */
export const METEOR_BURN_GRACE = 0.5;
const up = new T.Vector3(0, 1, 0);

export class MeteorTell {
  owner = -1;
  /** Its tell's id (`groundTellCancel` names it), or -1. */
  tellId = -1;
  active = false;
  /** `litEvent`: its blast waits for its owner's `groundTellLit` (never the clock), and lands on it. */
  announced = false; litSeen = false;
  /** Its owner's `groundTellEnd`: its burn can no longer hurt (drawn on the frame carrying it, dropped after). */
  endSeen = false;
  /** A lit announced burn is held at full strength until its end event — never faded on a clock while it can hurt. */
  get held() { return this.announced && this.litSeen; }
  ended() { if (this.held) this.endSeen = true; }
  /** The impact has been announced (the caller scatters embers and shakes once). */
  impacted = false;
  start = 0;
  duration = 1;
  /** Seconds the struck top burns after the blast (over exactly its box). */
  burnFor = 0;
  /** How high its burn hurts (`hurtHeight`: low fire on the top's surface; its tongues stand no taller). The impact stays
   *  tall. */
  hurtHeight = Infinity;
  readonly a = new T.Vector3();
  readonly from = new T.Vector3();
  private x0 = 0; private x1 = 0; private z0 = 0; private z1 = 0; private y = 0;
  private m = new T.Matrix4(); private p = new T.Vector3(); private scale = new T.Vector3();
  private along = new T.Vector3(); private across = new T.Vector3(); private tint = new T.Color();

  /** Take a meteor tell; false for anything else (or one with no footprint). */
  begin(e: GameEvents['groundTell'], now: number) {
    if (e.kind !== 'meteor' || !e.box || !(e.duration > 0)) return false;
    this.owner = e.ownerId; this.active = true; this.impacted = false;
    this.tellId = e.tellId ?? -1;
    this.announced = !!e.litEvent && this.tellId >= 0; this.litSeen = false; this.endSeen = false;
    this.start = e.startTime ?? now; this.duration = e.duration; this.burnFor = Math.max(0, e.burnFor ?? 0);
    this.hurtHeight = e.hurtHeight !== undefined && e.hurtHeight > 0 ? e.hurtHeight : Infinity;
    this.a.set(e.a.x, e.a.y, e.a.z);
    const f = e.from ?? { x: e.a.x, y: e.a.y + 12, z: e.a.z };
    this.from.set(f.x, f.y, f.z);
    this.x0 = e.box.min.x; this.x1 = e.box.max.x; this.z0 = e.box.min.z; this.z1 = e.box.max.z; this.y = e.box.max.y;
    return true;
  }
  /** Through the warning, 0..1; past 1 after the blast. */
  progress(time: number) {
    const k = (time - this.start) / this.duration;
    // Announced: held just short of the blast until its event; once it arrives, the blast has landed.
    return this.announced ? (this.litSeen ? Math.max(k, 1) : Math.min(k, 0.999)) : k;
  }
  /** Its owner's `groundTellLit`: the blast lands now (late, the burn after it starts late by as much). */
  lit(time: number) {
    if (!this.announced || this.litSeen || !this.active) return;
    this.litSeen = true;
    this.start = time - this.duration;
  }

  /** The mark over the footprint, `k` 0..1 through the warning. */
  drawMark(time: number, k: number, camera: T.PerspectiveCamera, stamps: Batch) {
    const fill = ease(k * 1.05), flash = Math.max(0, k * 5 - 4), y = this.y + 0.05;
    const w = this.x1 - this.x0, d = this.z1 - this.z0, cx = (this.x0 + this.x1) / 2, cz = (this.z0 + this.z1) / 2;
    // A brightening at the heart of the top just before it lands.
    if (flash > 0) {
      // Box-aligned, each axis scaled to the box (never a disc wider than its short side).
      this.p.set(cx, y + 0.01, cz);
      this.flat(1, 0, w * (0.5 + 0.5 * flash), d * (0.5 + 0.5 * flash));
      stamps.add(this.m, gold, 0.35 * flash, Stamp.Mist);
    }
    // Each side: its border in segments of at most 1.6 m.
    for (let side = 0; side < 4; side++) {
      const alongX = side % 2 === 0, len = alongX ? w : d;
      const ox = alongX ? 0 : side === 1 ? 1 : -1, oz = alongX ? (side === 0 ? -1 : 1) : 0; // the way out of this side
      const ex = alongX ? cx : side === 1 ? this.x1 : this.x0, ez = alongX ? (side === 0 ? this.z0 : this.z1) : cz;
      const n = Math.max(1, Math.ceil(len / 1.6)), seg = len / n;
      for (let s = 0; s < n; s++) {
        const key = side * 31 + s;
        // Overlap the neighbours (feathered ends cross-fade), but run at most 0.08 m past a corner.
        const u0 = Math.max(-0.08, s * seg - 0.11 * seg), u1 = Math.min(len + 0.08, (s + 1) * seg + 0.11 * seg);
        const u = (u0 + u1) / 2 - len / 2, q = u1 - u0;
        const bx = alongX ? ex + u : ex, bz = alongX ? ez : ez + u;
        this.along.set(alongX ? 1 : 0, 0, alongX ? 0 : 1);
        // The torn ink border: centred near the edge, wandering 0.1 m either way (its outer reach ≤ 0.27 m).
        const bw = 0.34, shift = 0.1 * (2 * wob(key, time) - 1);
        this.p.set(bx + ox * shift, y, bz + oz * shift);
        this.band(q, bw); stamps.add(this.m, soot, 1, Stamp.Stroke);
        // Oxblood ink seeping in from the edge toward the middle (a warning is never the fire's orange), gold as it lands.
        const reach = Math.min(w, d) / 2, seep = 0.96 * reach * Math.max(0.1, fill) * (0.8 + 0.2 * hash(key + 5));
        this.p.set(bx - ox * seep / 2, y - 0.004, bz - oz * seep / 2);
        this.band(q, seep);
        this.tint.copy(warnRed).lerp(scarlet, 0.3 * fill).lerp(gold, flash * 0.7);
        stamps.add(this.m, this.tint, 0.16 + 0.34 * fill + 0.25 * flash, Stamp.Stroke);
        // The gold accent exactly on the edge, brightening as it nears.
        this.p.set(bx, y + 0.006, bz);
        this.band(q, 0.07 + 0.14 * flash); stamps.add(this.m, gold, 0.45 + 0.5 * k, Stamp.Stroke);
        // A dry-brush tooth off the edge (0.1–0.26 m past it).
        this.tooth(bx, y + 0.003, bz, ox, oz, 0.1 + 0.16 * wob(key + 9, time), key, stamps);
        // Flame standing on the rim, growing as it builds (so the mark reads from the floor below, which cannot see
        // the top): a scarlet tongue, with a gold core just before it lands.
        // In early (by 0.2 s it already stands half a metre), then growing with the seep.
        const early = ease(k * 3), h = ((0.3 + 0.35 * early + 0.4 * fill) * (0.7 + 0.6 * hash(key + 13)) + 0.35 * flash)
          * (0.85 + 0.15 * Math.sin(time * 13 + key));
        this.tongue(bx + ox * 0.04, y, bz + oz * 0.04, h * 0.42, h, METEOR_SLACK, camera);
        // (Deep red, not the fire's scarlet, and no gold core: a marker that reads from the floor, not a flame.)
        stamps.add(this.m, catchRed, 0.6 + 0.35 * Math.max(early, fill), Stamp.Rise);
      }
    }
    // Embers gathering: drifting in from the edges toward the middle, rising a little, brightening.
    for (let e = 0; e < 10; e++) {
      const appear = 0.05 + 0.5 * hash(e + 40), a = (k - appear) / (1 - appear);
      if (a <= 0) continue;
      const ux = hash(e + 50) - 0.5, uz = hash(e + 60) - 0.5, pull = 1 - 0.75 * a;
      this.p.set(cx + ux * w * pull, y + 0.06 + 0.35 * a, cz + uz * d * pull);
      const size = 0.09 + 0.07 * a + 0.12 * flash;
      this.m.compose(this.p, camera.quaternion, this.scale.set(size, size, 1));
      stamps.add(this.m, ember, 0.5 + 0.45 * a, Stamp.Bead);
    }
  }

  /** The impact, `age` s after the blast landed (0..METEOR_IMPACT). */
  drawImpact(age: number, camera: T.PerspectiveCamera, stamps: Batch) {
    const u = age / METEOR_IMPACT, w = this.x1 - this.x0, d = this.z1 - this.z0, cx = (this.x0 + this.x1) / 2, cz = (this.z0 + this.z1) / 2;
    // The ink splash where it struck (within the footprint).
    this.p.set(cx, this.y + 0.04, cz);
    this.flat(1, 0, w * (0.7 + 0.25 * u), d * (0.7 + 0.25 * u)); stamps.add(this.m, soot, 0.8 * (1 - u), Stamp.Spill);
    // Flame bursting off the top: tongues rising and fading.
    for (let i = 0; i < 9; i++) {
      const ux = hash(i + 70) - 0.5, uz = hash(i + 80) - 0.5, h = (1.1 + 0.9 * hash(i + 90)) * (0.6 + 0.6 * u);
      const tx = cx + ux * w * 0.8, tz = cz + uz * d * 0.8, base = this.y + 0.6 * u;
      this.tongue(tx, base, tz, h * 0.5, h, 0.1, camera); stamps.add(this.m, i % 3 ? scarlet : orange, (1 - u) * 0.95, Stamp.Rise);
      this.tongue(tx, base, tz, h * 0.24, h * 0.55, 0.1, camera); stamps.add(this.m, ember, (1 - u) * 0.9, Stamp.Rise);
    }
    // The flash: a gold star over the top, opening and gone in a third of a second.
    const f = Math.max(0, 1 - age / 0.32);
    if (f > 0) {
      this.p.set(this.a.x, this.a.y + 1, this.a.z);
      const s = 2.4 + 3 * (1 - f);
      this.m.compose(this.p, camera.quaternion, this.scale.set(s, s, 1));
      stamps.add(this.m, gold, f, Stamp.Star);
    }
  }

  /** How long it plays after the blast: its impact, or its burn if that is longer. */
  get after() { return Math.max(METEOR_IMPACT, this.burnFor); }

  /** The struck top burning over exactly its box, `age` s after the blast (0..burnFor): an ink edge on its rim (at most
   *  0.1 m past it), a warm wash laid in rows across it (a rectangle, not a disc), flickering tongues with ember cores
   *  spread over it, and embers rising. Fades in under the impact, out over its last 0.6 s. */
  drawBurn(age: number, time: number, camera: T.PerspectiveCamera, stamps: Batch) {
    // (held: burning at full strength past its nominal burnFor until its end event; else faded out on the clock)
    if (!this.held && !(age < this.burnFor)) return;
    if (!(this.burnFor > 0)) return;
    const w = this.x1 - this.x0, d = this.z1 - this.z0, cx = (this.x0 + this.x1) / 2, cz = (this.z0 + this.z1) / 2, y = this.y + 0.04;
    if (age < METEOR_BURN_GRACE) {
      // Catching (its grace: it cannot burn a body yet): a dark rim, a pulsing deep-red line just inside it, embers
      // winking on the top. No warm wash, no tongues: not burning yet.
      const pulse = 0.6 + 0.4 * Math.sin(time * 14);
      this.rim(y + 0.004, 0.2, 0, soot, 0.9, stamps);
      this.rim(y + 0.008, 0.08, 0.16, catchRed, pulse, stamps);
      for (let e = 0; e < 6; e++) {
        this.p.set(this.x0 + 0.2 + (w - 0.4) * hash(e + 150), y + 0.05, this.z0 + 0.2 + (d - 0.4) * hash(e + 160));
        this.m.compose(this.p, camera.quaternion, this.scale.set(0.08, 0.08, 1));
        stamps.add(this.m, ember, 0.5 + 0.5 * Math.sin(time * 9 + e * 2.1), Stamp.Bead);
      }
      return;
    }
    const alpha = Math.min(1, (age - METEOR_BURN_GRACE) / 0.25) * (this.held ? 1 : Math.min(1, (this.burnFor - age) / 0.6));
    const longX = w >= d, len = longX ? w : d, span = longX ? d : w;
    // The warm wash, in rows across the box's short side, inset 0.1 m.
    const rows = Math.max(1, Math.ceil(len / 1.5)), row = len / rows;
    for (let r = 0; r < rows; r++) {
      const u = -len / 2 + (r + 0.5) * row;
      this.p.set(longX ? cx + u : cx, y, longX ? cz : cz + u);
      this.along.set(longX ? 0 : 1, 0, longX ? 1 : 0); this.band(Math.max(0.2, span - 0.2), row * 1.1);
      stamps.add(this.m, r % 2 ? scarlet : orange, 0.42 * alpha, Stamp.Stroke);
    }
    // The ink edge on the rim: each side in segments of at most 1.6 m, a 0.2 m band centred on the edge.
    this.rim(y + 0.004, 0.2, 0, soot, 0.9 * alpha, stamps);
    // Tongues over the top: about one per 1.5 m², at most 24, jittered in a grid inset 0.2 m, each flickering.
    const nx = Math.max(1, Math.min(6, Math.round(w / 1.25))), nz = Math.max(1, Math.min(4, Math.round(d / 1.25)));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const key = i * 7 + j * 13;
      const fx = (i + 0.2 + 0.6 * hash(key + 1)) / nx, fz = (j + 0.2 + 0.6 * hash(key + 2)) / nz;
      const flick = 0.75 + 0.25 * Math.sin(time * (9 + 4 * hash(key + 3)) + key);
      // Low fire looks low: no tongue taller than the burn hurts (a player must believe he can jump it).
      const h = Math.min((0.55 + 0.6 * hash(key + 4)) * flick, this.hurtHeight * 0.95);
      const tx = this.x0 + 0.2 + (w - 0.4) * fx, tz = this.z0 + 0.2 + (d - 0.4) * fz;
      this.tongue(tx, y, tz, h * 0.5, h, 0.1, camera); stamps.add(this.m, (i + j) % 3 ? scarlet : orange, 0.92 * alpha, Stamp.Rise);
      this.tongue(tx, y - h * 0.12, tz, h * 0.22, h * 0.5, 0.1, camera); stamps.add(this.m, ember, 0.85 * alpha, Stamp.Rise);
    }
    // Embers rising off it, on a loop.
    for (let e = 0; e < 8; e++) {
      const phase = (time * 0.7 + hash(e + 120)) % 1;
      this.p.set(this.x0 + w * hash(e + 130), y + 0.2 + 2.2 * phase, this.z0 + d * hash(e + 140));
      const size = 0.08 * (1 - phase) + 0.03;
      this.m.compose(this.p, camera.quaternion, this.scale.set(size, size, 1));
      stamps.add(this.m, ember, alpha * (1 - phase), Stamp.Bead);
    }
  }

  /** Bands along the top's four edges, each side in segments of at most 1.6 m: `width` wide, centred `inset` m inside
   *  the edge (0: on it). */
  private rim(y: number, width: number, inset: number, color: T.Color, alpha: number, stamps: Batch) {
    const w = this.x1 - this.x0, d = this.z1 - this.z0, cx = (this.x0 + this.x1) / 2, cz = (this.z0 + this.z1) / 2;
    for (let side = 0; side < 4; side++) {
      const alongX = side % 2 === 0, sl = (alongX ? w : d) - 2 * inset;
      if (sl <= 0.05) continue;
      const ex = alongX ? cx : side === 1 ? this.x1 - inset : this.x0 + inset, ez = alongX ? (side === 0 ? this.z0 + inset : this.z1 - inset) : cz;
      const n = Math.max(1, Math.ceil(sl / 1.6)), seg = sl / n;
      for (let k = 0; k < n; k++) {
        const u0 = Math.max(0, k * seg - 0.08 * seg), u1 = Math.min(sl, (k + 1) * seg + 0.08 * seg), u = (u0 + u1) / 2 - sl / 2;
        this.p.set(alongX ? ex + u : ex, y, alongX ? ez : ez + u);
        this.along.set(alongX ? 1 : 0, 0, alongX ? 0 : 1); this.band(u1 - u0, width);
        stamps.add(this.m, color, alpha, Stamp.Stroke);
      }
    }
  }
  /** A camera-facing tongue `w` × `h` standing at (x, y, z), composed into `this.m` so that its WHOLE painted quad, at
   *  this camera's angle, stays over the box within `slack` (XZ): moved in from the edges, and shrunk if the box is
   *  too narrow for it. */
  private tongue(x: number, y: number, z: number, w: number, h: number, slack: number, camera: T.PerspectiveCamera) {
    const e = camera.matrixWorld.elements; // columns: right (0..2), up (4..6)
    const rx = Math.abs(e[0]), rz = Math.abs(e[2]), ux = Math.abs(e[4]), uz = Math.abs(e[6]);
    // The quad's half extents in X and Z (its right and up axes' XZ parts), and the room the box allows.
    const ex = rx * w / 2 + ux * h / 2, ez = rz * w / 2 + uz * h / 2;
    // Per axis, slack ÷ √2: at a corner both axes may overshoot at once, and their diagonal stays within the slack.
    slack *= Math.SQRT1_2;
    let s = 1;
    if (ex > 0) s = Math.min(s, ((this.x1 - this.x0) / 2 + slack) / ex);
    if (ez > 0) s = Math.min(s, ((this.z1 - this.z0) / 2 + slack) / ez);
    const hx = ex * s, hz = ez * s, sh = h * s;
    this.p.set(Math.min(Math.max(x, this.x0 - slack + hx), this.x1 + slack - hx), y + sh * 0.42,
      Math.min(Math.max(z, this.z0 - slack + hz), this.z1 + slack - hz));
    this.m.compose(this.p, camera.quaternion, this.scale.set(w * s, sh, 1));
  }
  /** A band along `this.along` (horizontal), `len` long and `width` wide, laid flat at `this.p`. */
  private band(len: number, width: number) {
    this.across.crossVectors(up, this.along).normalize();
    this.m.makeBasis(this.along, this.across, up).scale(this.scale.set(len, width, 1)).setPosition(this.p);
  }
  /** A flat stamp at `this.p` along (ax, az), `sx` × `sz`. */
  private flat(ax: number, az: number, sx: number, sz: number) {
    this.along.set(ax, 0, az); this.band(sx, sz);
  }
  /** A dry-brush tooth on the edge at (x, y, z) leaning off the way out (dx, dz): its farthest painted corner reaches
   *  exactly `reach` past the edge. */
  private tooth(x: number, y: number, z: number, dx: number, dz: number, reach: number, k: number, stamps: Batch) {
    const th = 0.9 * (hash(k + 0.5) - 0.5), len = 0.2 + 0.12 * hash(k + 3.5), w = 0.075;
    const c = Math.cos(th), s = Math.sin(th);
    const off = reach - (len / 2) * Math.abs(c) - (w / 2) * Math.abs(s);
    this.p.set(x + dx * off, y, z + dz * off);
    this.along.set(dx * c - dz * s, 0, dx * s + dz * c); this.band(len, w);
    stamps.add(this.m, soot, 0.85, Stamp.Brush);
  }
}
