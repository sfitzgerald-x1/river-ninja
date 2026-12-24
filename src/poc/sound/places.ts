// Where each scene plays. Nothing here is a coordinate: every place is found on the finished level by a rule, the same every
// time, and the physics is asked whether he can stand there and run on. Candidates are sorted by a stated measure (`score`)
// and the first that passes every check is taken. Nothing found = null: the scene's button says so.
import { createFooting } from '../../audio/ground';
import type { Level, LevelPath, PathSurface, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { boxesOverlap, box3, forwardFromYaw, inflateBox, yawOf, type Box3, type Vec3 } from '../../core/math';
import type { Body, PhysicsWorld } from '../../core/physics';
import { snowAt } from '../../core/snow';
import { validReturnPose } from '../../game/resume';
import { denseDepth } from '../../mechanics/shared/growth';

export type Ground = 'earth' | 'wood' | 'stone' | 'snow' | 'water' | 'grass';
export type PlaceKey = 'earth' | 'wood' | 'stone' | 'snow' | 'water' | 'level' | 'open' | 'drop' | 'trunk' | 'wall';
export interface Place {
  pos: Vec3;
  yaw: number;
  /** m he can run straight on from `pos` (0: he stands) */
  length: number;
  /** what he throws at: a point on the solid's face */
  target?: Vec3;
  solid?: Solid;
  /** m he falls */
  fall?: number;
  /** for the test's line and the report */
  where: string;
}
export type Places = Record<PlaceKey, Place | null>;

/** m/s, as the player's motor has them: a run, a wade, and how fast he falls */
export const RUN = 8.5;
export const WADE = 5.1;
const FALL_G = 43;
const R = 0.35;
const H = 1.8;
/** m, chest over feet */
export const CHEST = 1.08;

interface Candidate { start: Vec3; yaw: number; length: number; score: number; where: string }

const flat = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z);
const at = (p: Vec3, yaw: number, d: number, side = 0): Vec3 => ({ x: p.x + Math.sin(yaw) * d - Math.cos(yaw) * side, y: p.y, z: p.z + Math.cos(yaw) * d + Math.sin(yaw) * side });
const bodyAt = (p: Vec3, r: number, from: number, to: number): Box3 => box3(p.x - r, p.y + from, p.z - r, p.x + r, p.y + to, p.z + r);

export class PlaceFinder {
  private readonly paved: LevelPath[];
  /** gates and seals are drawn shut here but nothing makes them solid: he must not run through one */
  private readonly shut: Box3[];

  constructor(private readonly level: Level, private readonly ph: PhysicsWorld) {
    this.paved = (level.paths ?? []).filter((p) => p.surface === 'stone');
    this.shut = [...(level.barredGates ?? []).flatMap((g) => g.bar), ...level.forts.flatMap((f) => [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])])].map((b) => inflateBox(b, 0.5));
  }

  /** Is (p) on the paint of a paved way? `margin` m wider than it is drawn (negative: well inside). */
  onPaving(p: Vec3, margin = 0): boolean {
    for (const path of this.paved) {
      const half = path.width / 2 + margin;
      for (let i = 0; i + 1 < path.points.length; i++) {
        const a = path.points[i], b = path.points[i + 1];
        const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2)) : 0;
        if (Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t) <= half && Math.abs(p.y - a.y - (b.y - a.y) * t) < 2) return true;
      }
    }
    return false;
  }

  /** What is under his feet at `p`, in the order the motor asks (water, tall grass, the solid), then paving and snow on the
   *  bare ground, which the motor only calls 'terrain'. */
  groundAt(p: Vec3): Ground {
    const w = this.ph.waterAt(p.x, p.z);
    if (w && w.surfaceY >= p.y - 0.05) return 'water';
    if (this.ph.inZone(bodyAt(p, R, 0, H), 'grass')) return 'grass';
    const s = this.ph.groundHeight(p.x, p.z, p.y + 0.3).solid;
    if (s) return s.material === 'wood' || s.material === 'bamboo' ? 'wood' : s.material === 'earth' ? 'earth' : 'stone';
    if (this.onPaving(p)) return 'stone';
    return snowAt(this.level, p.y) >= 0.5 ? 'snow' : 'earth';
  }

  /** A body run along the line at `speed`: does it stay on its feet, on `ground` all the way, touch nothing and arrive?
   *  `tall`: m that must be free over the ground (a jump). */
  private runs(start: Vec3, yaw: number, length: number, ground: Ground, speed: number, tall = 2.2): boolean {
    const f = forwardFromYaw(yaw);
    const body: Body = { pos: { ...start }, vel: { x: 0, y: 0, z: 0 }, radius: R, height: H };
    let grounded = true, next = 0;
    const steps = Math.ceil(length / (speed * FIXED_DT));
    for (let k = 0; k <= steps; k++) {
      const gone = flat(start, body.pos);
      if (gone >= next) {
        next += 0.5;
        if (this.groundAt(body.pos) !== ground || !this.clear(body.pos, tall, ground)) return false;
      }
      body.vel.x = f.x * speed;
      body.vel.z = f.z * speed;
      body.vel.y = 0;
      const c = this.ph.moveAndCollide(body, FIXED_DT, { wasGrounded: grounded, stepHeight: 0.4, snapDown: 0.3 });
      grounded = c.grounded;
      if (!grounded || c.walls.length || c.capStop) return false;
    }
    return flat(start, body.pos) > length - 0.5;
  }

  /** Room round him at `p`: nothing at shoulder height, no growth that slows him, no shut gate, no hazard; and the ground is
   *  plainly of its kind (an earth path well off the paving and below the snow line, a paved way not under snow). */
  private clear(p: Vec3, tall: number, ground: Ground): boolean {
    if (this.ph.querySolids(bodyAt(p, 0.6, 0.6, tall)).length) return false;
    if (denseDepth({ level: this.level, physics: this.ph }, p) > 0) return false;
    const b = bodyAt(p, 1, -0.5, H);
    if (this.ph.inZone(b, 'deepWater') || this.ph.inZone(b, 'killVolume') || this.shut.some((s) => boxesOverlap(s, b))) return false;
    if (ground === 'earth') return snowAt(this.level, p.y) === 0 && !this.onPaving(p, 0.5);
    if (ground === 'stone') return snowAt(this.level, p.y) === 0 && (this.onPaving(p, -0.2) || !!this.ph.groundHeight(p.x, p.z, p.y + 0.3).solid);
    if (ground === 'snow') return !this.onPaving(p, 0.5);
    return true;
  }

  /** The straight pieces of the paths with this surface: chords that leave the drawn line by at most 0.6 m.
   *  Score: its length (at most `max`), less `level` for each m between its highest and lowest point. */
  private straights(surface: PathSurface, only: (p: LevelPath) => boolean, min: number, max: number, level: number): Candidate[] {
    const out: Candidate[] = [];
    for (const path of this.level.paths ?? []) {
      if (path.surface !== surface || !only(path)) continue;
      const pts = resample(path.points);
      const dev = Math.min(0.6, Math.max(0.2, path.width / 2 - 0.6));
      for (let i = 0; i < pts.length; i++) {
        let best = -1;
        for (let j = i + 1; j < pts.length; j++) {
          const l = flat(pts[i], pts[j]);
          if (l > max) break;
          if (off(pts, i, j) > dev) break;
          if (l >= min) best = j;
        }
        if (best < 0) continue;
        const a = pts[i], b = pts[best];
        const ys = pts.slice(i, best + 1).map((p) => p.y);
        const length = flat(a, b), rise = Math.max(...ys) - Math.min(...ys);
        out.push({ start: a, yaw: yawOf({ x: b.x - a.x, y: 0, z: b.z - a.z }), length, score: length - rise * level, where: `path '${path.id}'` });
      }
    }
    return out;
  }

  /** The long flat tops of one material, each along its middle: decks and floors no path names. */
  private tops(material: 'wood' | 'stone', min: number, max: number): Candidate[] {
    const out: Candidate[] = [];
    for (const s of this.level.solids) {
      if (s.material !== material || !footing(s)) continue;
      const { min: a, max: b } = s.box, dx = b.x - a.x, dz = b.z - a.z;
      const long = Math.max(dx, dz) - 1.4;
      if (long < min || Math.min(dx, dz) < 2) continue;
      const length = Math.min(long, max), alongX = dx >= dz;
      const start = { x: alongX ? a.x + 0.7 : (a.x + b.x) / 2, y: b.y, z: alongX ? (a.z + b.z) / 2 : a.z + 0.7 };
      out.push({ start, yaw: alongX ? Math.PI / 2 : 0, length, score: length - 5, where: `top of solid ${s.id} '${s.tag ?? material}'` }); // (-5: a way that is drawn as one comes first)
    }
    return out;
  }

  /** The best lane that passes. */
  private lane(list: Candidate[], ground: Ground, tall?: number): Place | null {
    for (const c of ranked(list)) {
      const pos = validReturnPose(this.ph, c.start);
      if (pos && Math.abs(pos.y - c.start.y) < 1 && this.runs(pos, c.yaw, c.length, ground, RUN, tall)) return { pos, yaw: c.yaw, length: c.length, where: c.where };
    }
    return null;
  }

  earth = (): Place | null => this.lane(this.straights('earth', () => true, 14, 26, 1), 'earth');
  stone = (): Place | null => this.lane([...this.straights('stone', () => true, 14, 26, 1), ...this.tops('stone', 14, 26)], 'stone');
  /** 14 m of boards; only if the level has none, 11 m, which still takes six steps and more. */
  wood = (): Place | null => {
    // (not a bridge that is wood in the level and laid in stone slabs in the picture)
    const footing = createFooting(this.level), planks = (c: Candidate): boolean => footing('wood', c.start.x, c.start.y, c.start.z) === 'wood';
    // a bridge first: a floor of wood is hard to see as one
    for (const list of [this.straights('boards', () => true, 14, 26, 1), this.straights('boards', () => true, 11, 26, 1), this.tops('wood', 11, 26)]) {
      const p = this.lane(list.filter(planks), 'wood');
      if (p) return p;
    }
    return null;
  };
  snow = (): Place | null => this.lane(this.straights('earth', (p) => p.id.startsWith('forest-trail-'), 14, 26, 1).map((c) => ({ ...c, score: c.score + 20 * snowAt(this.level, c.start.y) })), 'snow');
  /** Earth for a jump and two rolls: 20 m, and level comes before long (a landing downhill is a harder one), 4.5 m of air over it. */
  flat = (): Place | null => this.lane(this.straights('earth', () => true, 20, 24, 20), 'earth', 4.5);

  /** Room for a fight: on an earth path, 10 m straight on, nothing within 3 m of him or of a spot 3 m ahead, and dry all round, also where he steps back to. The flattest. */
  open = (): Place | null => {
    const list = this.straights('earth', () => true, 10, 12, 1).map((c) => {
      const ys: number[] = [];
      for (let d = -3; d <= 9; d += 2) for (const side of [-3, 0, 3]) { const q = at(c.start, c.yaw, d, side); ys.push(this.ph.terrainHeight(q.x, q.z)); }
      return { ...c, score: -(Math.max(...ys) - Math.min(...ys)) };
    });
    for (const c of ranked(list)) {
      if (c.score < -2.5) break;
      const pos = validReturnPose(this.ph, c.start);
      if (!pos) continue;
      const free = [0, 3, 6].every((d) => { const q = at(pos, c.yaw, d); const y = this.ph.terrainHeight(q.x, q.z); return !this.ph.querySolids(box3(q.x - 3, y + 0.7, q.z - 3, q.x + 3, y + 3, q.z + 3)).length; });
      const dry = [-9, -7.5, -6, -4.5, -3, -1.5, 0, 1.5, 3, 4.5, 6].every((d) => [-3, -1.5, 0, 1.5, 3].every((side) => { const q = at(pos, c.yaw, d, side); return !this.ph.waterAt(q.x, q.z); }));
      if (free && dry && this.runs(pos, c.yaw, c.length, 'earth', RUN)) return { pos, yaw: c.yaw, length: c.length, where: c.where };
    }
    return null;
  };

  /** Along the rivers, downstream, on five lines across each: 8 to 16 m with 0.2 to 0.65 m of water all the way, 0.75 at most half a
   *  metre to the side. (8 m at his wading speed are six steps.) The longest, then the one nearest to 0.4 m. */
  water = (): Place | null => {
    const ok = (p: Vec3, yaw: number): Vec3 | null => {
      const w = this.ph.waterAt(p.x, p.z);
      if (!w || w.depth < 0.2 || w.depth > 0.65) return null;
      for (const side of [-0.5, 0.5]) { const q = at(p, yaw, 0, side); if ((this.ph.waterAt(q.x, q.z)?.depth ?? 0) > 0.75) return null; }
      return { x: p.x, y: w.surfaceY - w.depth, z: p.z };
    };
    const list: Candidate[] = [];
    this.level.rivers.forEach((r, n) => {
      for (let i = 0; i + 1 < r.points.length; i++) {
        const a = r.points[i], b = r.points[i + 1], l = Math.hypot(b.x - a.x, b.y - a.y);
        if (l < 0.01) continue;
        const yaw = Math.atan2(b.x - a.x, b.y - a.y); // (Vec2.y holds z)
        for (let s = 0; s < l; s += 3) for (const across of [-0.42, -0.3, 0, 0.3, 0.42]) {
          const start = at({ x: a.x + ((b.x - a.x) * s) / l, y: 0, z: a.y + ((b.y - a.y) * s) / l }, yaw, 0, across * r.widths[i]);
          let length = -1, miss = 0, first: Vec3 | null = null;
          for (let d = 0; d <= 16; d++) {
            const q = ok(at(start, yaw, d), yaw);
            if (!q) break;
            first ??= q;
            length = d;
            miss += Math.abs(this.ph.waterAt(q.x, q.z)!.depth - 0.4);
          }
          if (first && length >= 8) list.push({ start: first, yaw, length, score: length - (miss / (length + 1)) * 5, where: `river ${n}` });
        }
      }
    });
    for (const c of ranked(list)) {
      const pos = { ...c.start, y: this.stand(c.start, c.start.y + 0.5) };
      if (this.ph.isFree(bodyAt(pos, R, 0.01, H)) && this.runs(pos, c.yaw, c.length, 'water', WADE)) return { pos, yaw: c.yaw, length: c.length, where: c.where };
    }
    return null;
  };

  /** The height a body rests at: the highest ground under its footprint. */
  private stand(p: Vec3, from: number): number {
    let y = -Infinity;
    for (const [dx, dz] of [[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]]) y = Math.max(y, this.ph.groundHeight(p.x + dx * R * 0.9, p.z + dz * R * 0.9, from).y);
    return y + 0.001;
  }

  /** Off the edge of a top: from 2.5 m behind the middle of each side, a body runs out, falls 7 to 9 m touching nothing, lands on dry
   *  ground and runs 3 m on. The nearest to 8 m; a roof only when nothing else serves.
   *  None where it snows: built tops are drawn white there, and his steps on them do not know it yet. */
  drop = (): Place | null => {
    const list: (Candidate & { s: Solid })[] = [];
    for (const s of this.level.solids) {
      if (!footing(s) || snowAt(this.level, s.box.max.y) > 0) continue;
      const { min: a, max: b } = s.box, cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2;
      if (Math.min(b.x - a.x, b.z - a.z) < 1.6) continue;
      for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const deep = nx ? b.x - a.x : b.z - a.z, back = Math.min(2.5, deep - 0.6);
        const edge = { x: nx ? (nx > 0 ? b.x : a.x) : cx, y: b.y, z: nz ? (nz > 0 ? b.z : a.z) : cz };
        const low = this.ph.groundHeight(edge.x + nx * 4.5, edge.z + nz * 4.5, b.y + 0.3).y;
        const fall = b.y - low;
        if (fall < 6.5 || fall > 9.5) continue;
        list.push({ s, start: { x: edge.x - nx * back, y: b.y, z: edge.z - nz * back }, yaw: Math.atan2(nx, nz), length: 0, score: -Math.abs(fall - 8) - (s.material === 'roof' ? 5 : 0), where: `off solid ${s.id} '${s.tag ?? s.material}'` });
      }
    }
    for (const c of ranked(list)) {
      const pos = validReturnPose(this.ph, c.start);
      if (!pos || Math.abs(pos.y - c.start.y) > 0.1) continue;
      const land = this.leaps(pos, c.yaw);
      if (land && land.fall >= 7 && land.fall <= 9) return { pos, yaw: c.yaw, length: land.length, fall: land.fall, solid: c.s, where: c.where };
    }
    return null;
  };

  private leaps(start: Vec3, yaw: number): { length: number; fall: number } | null {
    const f = forwardFromYaw(yaw);
    const body: Body = { pos: { ...start }, vel: { x: 0, y: 0, z: 0 }, radius: R, height: H };
    let grounded = true, fell = false, landed = Infinity, fall = 0;
    for (let k = 0; k < 240; k++) {
      body.vel.x = f.x * RUN;
      body.vel.z = f.z * RUN;
      body.vel.y = grounded ? 0 : body.vel.y - FALL_G * FIXED_DT;
      const c = this.ph.moveAndCollide(body, FIXED_DT, { wasGrounded: grounded, stepHeight: 0.4, snapDown: 0.3 });
      if (c.walls.length || c.capStop) return null;
      if (!c.grounded && fell && landed < Infinity) return null; // (one fall, not a flight of steps)
      if (!c.grounded) fell = true;
      if (c.grounded && !grounded && landed === Infinity) {
        landed = flat(start, body.pos);
        fall = start.y - body.pos.y;
        const g = this.groundAt(body.pos);
        if (g === 'water' || g === 'grass' || !this.clear(body.pos, 2.2, 'wood')) return null;
      }
      grounded = c.grounded;
      if (flat(start, body.pos) > landed + 3) return { length: landed + 3, fall };
    }
    return null;
  }

  /** A solid to throw at: he stands on a path and 5 to 9 m off is one of the right stuff that reaches from the ground to over his head,
   *  with a free line from his chest. Score: how wide it is (at most 1.5 m), less its distance from 7 m; `more` adds to it. */
  private mark(is: (s: Solid) => boolean, more: (s: Solid) => number): Place | null {
    const list: (Candidate & { s: Solid; aim: Vec3 })[] = [];
    for (const path of this.level.paths ?? []) {
      if (path.surface === 'stairs') continue;
      const pts = resample(path.points);
      for (let i = 0; i < pts.length; i += 4) {
        const p = pts[i];
        for (const s of this.ph.querySolids(box3(p.x - 9, p.y + 0.8, p.z - 9, p.x + 9, p.y + 1.4, p.z + 9))) {
          if (!is(s)) continue;
          const { min: a, max: b } = s.box;
          if (a.y > p.y + 0.5 || b.y < p.y + 2.2) continue;
          // (the nearest point of a wall, a little in from its corner; the middle of a trunk)
          const near = (v: number, lo: number, hi: number): number => { const e = Math.min(0.5, (hi - lo) / 2); return Math.max(lo + e, Math.min(hi - e, v)); };
          const aim = { x: near(p.x, a.x, b.x), y: p.y + CHEST, z: near(p.z, a.z, b.z) };
          const d = flat(p, aim), wide = Math.max(b.x - a.x, b.z - a.z);
          if (d < 5 || d > 9 || wide < 0.35) continue;
          list.push({ s, aim, start: p, yaw: yawOf({ x: aim.x - p.x, y: 0, z: aim.z - p.z }), length: 0, score: Math.min(1.5, wide) - Math.abs(d - 7) * 0.3 + more(s), where: `solid ${s.id} '${s.tag ?? s.material}' from path '${path.id}'` });
        }
      }
    }
    for (const c of ranked(list)) {
      const pos = validReturnPose(this.ph, c.start);
      if (!pos || !this.clear(pos, 2.2, 'wood')) continue;
      const chest = { x: pos.x, y: pos.y + CHEST, z: pos.z };
      const aim = { ...c.aim, y: chest.y };
      const hit = this.ph.raycast(chest, aim);
      if (!hit || hit.solid !== c.s) continue;
      // (a star has a width: the two lines beside the middle one must reach it too)
      const beside = [-0.12, 0.12].every((v) => this.ph.raycast(at(chest, c.yaw, 0, v), at(aim, c.yaw, 0, v))?.solid === c.s);
      if (beside) return { pos, yaw: c.yaw, length: 0, target: hit.point, solid: c.s, where: c.where };
    }
    return null;
  }

  trunk = (): Place | null => this.mark((s) => s.material === 'wood' && WOODEN.test(s.tag ?? ''), () => 0);
  /** a built wall before a rock */
  wall = (): Place | null => this.mark((s) => (s.material === 'stone' || s.material === 'rock') && s.tag !== 'ward', (s) => (/wall/.test(s.tag ?? '') ? 1 : 0));

  find(key: PlaceKey): Place | null {
    return key === 'level' ? this.flat() : this[key]();
  }
}

export const PLACE_KEYS: readonly PlaceKey[] = ['earth', 'wood', 'stone', 'snow', 'water', 'level', 'open', 'drop', 'trunk', 'wall'];
const WOODEN = /trunk|post|pillar|gate/;

/** May anybody stand on it? */
const footing = (s: Solid): boolean => !s.slideTop && s.tag !== 'trunk' && s.tag !== 'ward' && s.material !== 'vine' && s.shape !== 'cylinder';

/** Best first; equals keep the level's own order, so the choice is the same every time. */
const ranked = <T extends Candidate>(list: T[]): T[] => list.map((c, i) => ({ c, i })).sort((a, b) => b.c.score - a.c.score || a.i - b.i).map((x) => x.c);

/** A point every metre along the line, and its end. */
function resample(points: readonly Vec3[]): Vec3[] {
  const out: Vec3[] = [];
  let carry = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i], b = points[i + 1], l = flat(a, b);
    if (l < 1e-6) continue;
    let s = carry;
    for (; s < l; s += 1) out.push({ x: a.x + ((b.x - a.x) * s) / l, y: a.y + ((b.y - a.y) * s) / l, z: a.z + ((b.z - a.z) * s) / l });
    carry = s - l;
  }
  if (points.length) out.push({ ...points[points.length - 1] });
  return out;
}

/** m by which the points between i and j leave the straight line from one to the other, at most. */
function off(pts: readonly Vec3[], i: number, j: number): number {
  const a = pts[i], b = pts[j], l = flat(a, b);
  if (l < 1e-6) return Infinity;
  let most = 0;
  for (let k = i + 1; k < j; k++) most = Math.max(most, Math.abs((pts[k].x - a.x) * (b.z - a.z) - (pts[k].z - a.z) * (b.x - a.x)) / l);
  return most;
}
