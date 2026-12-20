// The Dragon Empress's meteor (groundTell kind 'meteor'): her answer to a player camping on a raised top. Over its
// `duration` (1 s) the top's footprint is marked with the fire tells' warning language — a torn ink border, ink seeping
// in from its edges, embers gathering, a gold flare just before impact — while her dragon dives from `from` onto `a`
// (drawn by Encounters.meteorDragon). At impact: a gold flash, flame bursting off the top and an ink splash. Then the
// burning top is an ordinary fireZone. The game's warm fire palette, in ink-stroke shapes.
import * as T from 'three';
import type { GameEvents } from '../../core/contract';
import { Stamp, type Batch } from './ink';

const soot = new T.Color('#240f17'), scarlet = new T.Color('#e3310b'), orange = new T.Color('#ff6721');
const gold = new T.Color('#ffbd42'), ember = new T.Color('#ffce59');
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const wob = (k: number, time: number) => 0.5 + 0.5 * Math.sin(hash(k) * 6.2832 + time * (0.6 + 0.8 * hash(k + 17)));
const ease = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
/** How far anything the mark lays on the top may reach past the footprint's edge (never more). */
export const METEOR_SLACK = 0.3;
/** Seconds the impact (flash, burst, splash) plays after the blast lands. */
export const METEOR_IMPACT = 0.6;
const up = new T.Vector3(0, 1, 0);

export class MeteorTell {
  owner = -1;
  active = false;
  /** The impact has been announced (the caller scatters embers and shakes once). */
  impacted = false;
  start = 0;
  duration = 1;
  readonly a = new T.Vector3();
  readonly from = new T.Vector3();
  private x0 = 0; private x1 = 0; private z0 = 0; private z1 = 0; private y = 0;
  private m = new T.Matrix4(); private p = new T.Vector3(); private scale = new T.Vector3();
  private along = new T.Vector3(); private across = new T.Vector3(); private tint = new T.Color();

  /** Take a meteor tell; false for anything else (or one with no footprint). */
  begin(e: GameEvents['groundTell'], now: number) {
    if (e.kind !== 'meteor' || !e.box || !(e.duration > 0)) return false;
    this.owner = e.ownerId; this.active = true; this.impacted = false;
    this.start = e.startTime ?? now; this.duration = e.duration;
    this.a.set(e.a.x, e.a.y, e.a.z);
    const f = e.from ?? { x: e.a.x, y: e.a.y + 12, z: e.a.z };
    this.from.set(f.x, f.y, f.z);
    this.x0 = e.box.min.x; this.x1 = e.box.max.x; this.z0 = e.box.min.z; this.z1 = e.box.max.z; this.y = e.box.max.y;
    return true;
  }
  /** Through the warning, 0..1; past 1 after the blast. */
  progress(time: number) { return (time - this.start) / this.duration; }

  /** The mark over the footprint, `k` 0..1 through the warning. */
  drawMark(time: number, k: number, camera: T.PerspectiveCamera, stamps: Batch) {
    const fill = ease(k * 1.05), flash = Math.max(0, k * 5 - 4), y = this.y + 0.05;
    const w = this.x1 - this.x0, d = this.z1 - this.z0, cx = (this.x0 + this.x1) / 2, cz = (this.z0 + this.z1) / 2;
    // A brightening at the heart of the top just before it lands.
    if (flash > 0) {
      this.p.set(cx, y + 0.01, cz);
      this.flat(1, 0, Math.max(w, d) * (0.5 + 0.5 * flash), Math.min(w, d) * (0.5 + 0.5 * flash));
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
        // Ink seeping in from the edge toward the middle, warming from scarlet to orange, gold as it lands.
        const reach = Math.min(w, d) / 2, seep = 0.96 * reach * Math.max(0.1, fill) * (0.8 + 0.2 * hash(key + 5));
        this.p.set(bx - ox * seep / 2, y - 0.004, bz - oz * seep / 2);
        this.band(q, seep);
        this.tint.copy(scarlet).lerp(orange, fill).lerp(gold, flash * 0.6);
        stamps.add(this.m, this.tint, 0.16 + 0.34 * fill + 0.25 * flash, Stamp.Stroke);
        // The gold accent exactly on the edge, brightening as it nears.
        this.p.set(bx, y + 0.006, bz);
        this.band(q, 0.07 + 0.14 * flash); stamps.add(this.m, gold, 0.45 + 0.5 * k, Stamp.Stroke);
        // A dry-brush tooth off the edge (0.1–0.26 m past it).
        this.tooth(bx, y + 0.003, bz, ox, oz, 0.1 + 0.16 * wob(key + 9, time), key, stamps);
        // Flame standing on the rim, growing as it builds (so the mark reads from the floor below, which cannot see
        // the top): a scarlet tongue, with a gold core just before it lands.
        const h = ((0.22 + 0.55 * fill) * (0.7 + 0.6 * hash(key + 13)) + 0.35 * flash) * (0.85 + 0.15 * Math.sin(time * 13 + key));
        this.p.set(bx + ox * 0.04, y + h * 0.42, bz + oz * 0.04);
        this.m.compose(this.p, camera.quaternion, this.scale.set(h * 0.42, h, 1));
        stamps.add(this.m, scarlet, 0.55 + 0.4 * fill, Stamp.Rise);
        if (flash > 0) {
          this.m.compose(this.p, camera.quaternion, this.scale.set(h * 0.2, h * 0.6, 1));
          stamps.add(this.m, gold, flash, Stamp.Rise);
        }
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
      this.p.set(cx + ux * w * 0.8, this.y + h * 0.45 + 0.6 * u, cz + uz * d * 0.8);
      this.m.compose(this.p, camera.quaternion, this.scale.set(h * 0.5, h, 1));
      stamps.add(this.m, i % 3 ? scarlet : orange, (1 - u) * 0.95, Stamp.Rise);
      this.m.compose(this.p, camera.quaternion, this.scale.set(h * 0.24, h * 0.55, 1));
      stamps.add(this.m, ember, (1 - u) * 0.9, Stamp.Rise);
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
