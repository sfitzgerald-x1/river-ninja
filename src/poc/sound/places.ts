// Where each scene plays. Nothing here is a coordinate: every place is found on the finished level by a rule, the same every
// time, and the physics is asked whether he can stand there and run on. Candidates are sorted by a stated measure (`score`)
// and the first that passes every check is taken. Nothing found = null: the scene's button says so.
import { createFooting } from '../../audio/ground';
import { Rustle } from '../../audio/rustle';
import { STRETCHES, Seasons, farLeft, windLeft, type Stretch } from '../../audio/seasons';
import { hides } from './hides';
import type { BarredGate, Checkpoint, EnemySpawn, Fort, Level, LevelPath, PathSurface, River, SimContext, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { angleDiff, boxContains, boxesOverlap, box3, forwardFromYaw, inflateBox, yawOf, type Box3, type Vec3 } from '../../core/math';
import type { Body, PhysicsWorld } from '../../core/physics';
import { snowAt } from '../../core/snow';
import { shrineInReach, validReturnPose } from '../../game/resume';
import { denseDepth, denseShare, denseSpeed } from '../../mechanics/shared/growth';
import { inShrineQuiet } from '../../mechanics/shared/shrineQuiet';
import { MOVE } from '../../mechanics/shared/tuning';
import { Fire } from '../../mechanics/sorcerer/spells';

export type Ground = 'earth' | 'wood' | 'stone' | 'snow' | 'water' | 'grass';
/** What a way must be under his feet: `dry` = anything but water, `growth` = bare earth or grass, thick or not. */
type Want = Ground | 'dry' | 'growth' | 'any';
export type PlaceKey = 'earth' | 'wood' | 'stone' | 'stone-clear' | 'snow' | 'water' | 'skim' | 'dense' | 'brush' | 'level' | 'open' | 'drop' | 'trunk' | 'wall' | 'blast' | 'river' | 'waterfall' | 'campfire' | 'height' | 'bars' | 'fort' | 'range' | 'duel' | 'cage' | 'wave' | 'shrine' | 'court' | 'stream' | 'bamboo' | 'leaves' | 'charge' | SeasonKey | KnightKey;
/** in the middle of a season's leg, under the open sky */
export type SeasonKey = 'spring' | 'summer' | 'village' | 'autumn';
/** where the knight comes at him over this ground */
export type KnightKey = 'knight-earth' | 'knight-stone' | 'knight-wood';
export interface Place {
  pos: Vec3;
  yaw: number;
  /** m he can run straight on from `pos` (0: he stands) */
  length: number;
  /** s until he is there, where one speed does not say it */
  takes?: number;
  /** what he throws at: a point on the solid's face */
  target?: Vec3;
  solid?: Solid;
  /** what he walks up to: the bank, the fall's foot, the fire */
  goal?: Vec3;
  /** the gate before him */
  barred?: BarredGate;
  fort?: Fort;
  /** the shrine he walks up to */
  shrine?: Checkpoint;
  /** who stands before him, at his own post */
  boss?: EnemySpawn;
  /** where the enemy who comes at him begins, `length` m off, and for how many m from there he walks on the ground the scene is about */
  foe?: Vec3;
  on?: number;
  /** m he falls */
  fall?: number;
  /** for the test's line and the report */
  where: string;
}
export type Places = Record<PlaceKey, Place | null>;

/** m/s, as the player's motor has them: a run, a wade, and how fast he falls */
export const RUN = 8.5;
export const WADE = 5.1;
/** the stick at 0.6 (under 0.5 he creeps along at less than 2 m/s) */
export const WALK = 0.6 * RUN;
export const SPRINT = 12.5;
const FALL_G = 43;
const DEG = Math.PI / 180;
const R = 0.35;
const H = 1.8;
/** m, chest over feet */
export const CHEST = 1.08;

interface Candidate { start: Vec3; yaw: number; length: number; score: number; where: string; /** its other end */ end?: Vec3 }

const flat = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z);
const at = (p: Vec3, yaw: number, d: number, side = 0): Vec3 => ({ x: p.x + Math.sin(yaw) * d - Math.cos(yaw) * side, y: p.y, z: p.z + Math.cos(yaw) * d + Math.sin(yaw) * side });
const bodyAt = (p: Vec3, r: number, from: number, to: number): Box3 => box3(p.x - r, p.y + from, p.z - r, p.x + r, p.y + to, p.z + r);

export class PlaceFinder {
  private readonly paved: LevelPath[];
  /** gates and seals are drawn shut here but nothing makes them solid: he must not run through one */
  private readonly shut: Box3[];
  /** the level's own enemies, kept from before `emptyLevel` */
  readonly roster: readonly EnemySpawn[];

  constructor(private readonly level: Level, private readonly ph: PhysicsWorld) {
    this.roster = level.spawns.enemies;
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

  private fits(p: Vec3, want: Want): boolean {
    if (want === 'any') return true;
    const here = this.groundAt(p);
    return want === 'dry' ? here !== 'water' : want === 'growth' ? here === 'earth' || here === 'grass' : here === want;
  }

  /** A body run along the line at `speed`: does it stay on its feet, on `ground` all the way (or on what `ground` says for so many m from the
   *  start), touch nothing and arrive? `tall`: m that must be free over the ground (a jump). */
  private runs(start: Vec3, yaw: number, length: number, ground: Want | ((gone: number) => Want), speed: number, tall = 2.2): boolean {
    return !!this.arrives(start, yaw, length, ground, speed, tall);
  }
  /** … and where? */
  private arrives(start: Vec3, yaw: number, length: number, ground: Want | ((gone: number) => Want), speed: number, tall: number): Vec3 | null {
    const f = forwardFromYaw(yaw);
    const body: Body = { pos: { ...start }, vel: { x: 0, y: 0, z: 0 }, radius: R, height: H };
    let grounded = true, next = 0;
    const steps = Math.ceil(length / (speed * FIXED_DT));
    for (let k = 0; k <= steps; k++) {
      const gone = flat(start, body.pos);
      if (gone >= next) {
        next += 0.5;
        const want = typeof ground === 'function' ? ground(gone) : ground;
        if (!this.fits(body.pos, want) || !this.clear(body.pos, tall, want)) return null;
      }
      body.vel.x = f.x * speed;
      body.vel.z = f.z * speed;
      body.vel.y = 0;
      const c = this.ph.moveAndCollide(body, FIXED_DT, { wasGrounded: grounded, stepHeight: 0.4, snapDown: 0.3 });
      grounded = c.grounded;
      if (!grounded || c.walls.length || c.capStop) return null;
    }
    return flat(start, body.pos) > length - 0.5 ? body.pos : null;
  }

  /** Room round him at `p`: nothing at shoulder height, no growth that slows him (unless it is wanted), no shut gate, no hazard; and the ground is
   *  plainly of its kind (an earth path well off the paving and below the snow line, a paved way not under snow). */
  private clear(p: Vec3, tall: number, ground: Want): boolean {
    if (this.ph.querySolids(bodyAt(p, 0.6, 0.6, tall)).length) return false;
    if (ground !== 'growth' && denseDepth({ level: this.level, physics: this.ph }, p) > 0) return false;
    const b = bodyAt(p, 1, -0.5, H);
    if (this.ph.inZone(b, 'deepWater') || this.ph.inZone(b, 'killVolume') || this.shut.some((s) => boxesOverlap(s, b))) return false;
    if (ground === 'earth' || ground === 'growth') return snowAt(this.level, p.y) === 0 && !this.onPaving(p, 0.5);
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
        out.push({ start: a, end: b, yaw: yawOf({ x: b.x - a.x, y: 0, z: b.z - a.z }), length, score: length - rise * level, where: `path '${path.id}'` });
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
      const end = alongX ? { ...start, x: start.x + length } : { ...start, z: start.z + length };
      out.push({ start, end, yaw: alongX ? Math.PI / 2 : 0, length, score: length - 5, where: `top of solid ${s.id} '${s.tag ?? material}'` }); // (-5: a way that is drawn as one comes first)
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
  /** without the thousand gates: their posts would hide whoever stands before him */
  stoneClear = (): Place | null => this.lane([...this.straights('stone', () => true, 8, 26, 1), ...this.tops('stone', 8, 26)].filter((c) => !c.where.includes('thousand-gates')), 'stone');
  /** 14 m of boards; only if the level has none, 11 m, which still takes six steps and more. */
  wood = (): Place | null => {
    const planks = this.planks();
    // a bridge first: a floor of wood is hard to see as one
    for (const list of [this.straights('boards', () => true, 14, 26, 1), this.straights('boards', () => true, 11, 26, 1), this.tops('wood', 11, 26)]) {
      const p = this.lane(list.filter(planks), 'wood');
      if (p) return p;
    }
    return null;
  };
  /** Not a bridge that is wood in the level and laid in stone slabs in the picture. */
  private planks(): (c: Candidate) => boolean {
    const footing = createFooting(this.level);
    return (c) => footing('wood', c.start.x, c.start.y, c.start.z) === 'wood';
  }

  /** Where the knight comes at him from 17.5 m off: beyond the 16.1 m to which a knight's leash lets him strike (HEAVY.guardLeash and
   *  engageDistance), so that he walks up and announces nothing. Only if there is no such place: from 15.5 m, where he comes to 7 m before
   *  he thrusts. He begins at either end of a straight piece of this ground and has 11 m of it before him (or 8 m); from there on to the
   *  player any dry ground will do. The two see each other. The most level first, a way that is drawn as one before a floor. */
  private approach(ground: 'earth' | 'stone' | 'wood', lists: Candidate[][]): Place | null {
    for (const length of [17.5, 15.5]) for (const on of [11, 8]) for (const list of lists) {
      const ends = list.filter((c) => c.length >= on + 1.5 && snowAt(this.level, c.start.y) === 0).flatMap((c) => [c, { ...c, start: c.end!, yaw: c.yaw + Math.PI }]);
      for (const c of ranked(ends)) {
        // (a metre in from its end: at the very edge his first step would still fall on the ground beside it)
        const foe = validReturnPose(this.ph, this.onGround(at(c.start, c.yaw, 1)));
        if (!foe || Math.abs(foe.y - c.start.y) > 1) continue;
        const there = this.arrives(foe, c.yaw, length, (gone) => (gone <= on ? ground : 'dry'), RUN, 2.4), pos = there && validReturnPose(this.ph, there);
        if (!there || !pos || Math.abs(pos.y - there.y) > 0.3) continue;
        if (!this.ph.lineOfSight({ ...foe, y: foe.y + 1.8 }, { ...pos, y: pos.y + CHEST })) continue;
        return { pos, yaw: yawOf({ x: foe.x - pos.x, y: 0, z: foe.z - pos.z }), length: flat(foe, pos), foe, on, where: `${c.where}, the first ${on} m of his way on ${ground}` };
      }
    }
    return null;
  }
  /** A straight piece, by how level it is: a longer one is no better here. */
  private levels(surface: PathSurface): Candidate[] {
    return this.straights(surface, () => true, 8.5, 18, 1).map((c) => ({ ...c, score: c.score - c.length }));
  }
  private knightWood = (): Place | null => {
    const planks = this.planks();
    return this.approach('wood', [this.levels('boards').filter(planks), this.tops('wood', 8.5, 18).filter(planks)]);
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

  /** Where nobody holds his fire: archers draw at no one who is 15 m from a resume shrine or on a hunt's ground, and no cage of fire stands so near a
   *  shrine either. */
  private fightable(p: Vec3, far: number): boolean {
    if (inShrineQuiet(this.level, p, far)) return false;
    return !(this.level.hunts ?? []).some(({ bounds: b }) => b.length > 0 && p.x > Math.min(...b.map((q) => q.x)) - far && p.x < Math.max(...b.map((q) => q.x)) + far && p.z > Math.min(...b.map((q) => q.z)) - far && p.z < Math.max(...b.map((q) => q.z)) + far);
  }

  /** For an archer: a lane as `level` has it, where she may draw, and 3 m to his right to step aside, once he has run up to her a little. */
  range = (): Place | null => this.aside(3.5);
  /** The same for one who runs at him from afar, while he stands where he is and steps aside from there. */
  charge = (): Place | null => this.aside(0);
  private aside(gone: number): Place | null {
    for (const c of ranked(this.straights('earth', () => true, 20, 24, 20).filter((l) => this.fightable(l.start, 20)))) {
      const p = this.lane([c], 'earth');
      if (p && this.runs(this.onGround(at(p.pos, p.yaw, gone)), p.yaw - Math.PI / 2, 3, 'dry', RUN)) return p;
    }
    return null;
  }

  /** Before one who casts: beside an earth path, open ground 14 m ahead and 6.5 m to his right, dry and free of growth, and nothing between the
   *  camera and one who hovers 3 m up. `back`: m he can run away, too. `cage`: a circle of fire may stand where he is and up to 5 m to his left, by
   *  the sorcerer's own rule. The most level. */
  private hover(o: { back?: number; cage?: true } = {}): Place | null {
    const list: Candidate[] = [];
    for (const path of this.level.paths ?? []) {
      if (path.surface !== 'earth') continue;
      const pts = resample(path.points);
      for (let i = 0; i < pts.length; i += 3) {
        if (!this.fightable(pts[i], 27)) continue; // (the circle's 5.9 m, 15 m from there to a shrine, and the way it goes with him)
        for (let a = 0; a < 8; a++) {
          const yaw = a * 45 * DEG, ys: number[] = [];
          for (const d of [-6, 0, 5, 10, 14]) for (const side of [-6, 0, 6]) { const q = at(pts[i], yaw, d, side); ys.push(this.ph.terrainHeight(q.x, q.z)); }
          const score = -(Math.max(...ys) - Math.min(...ys));
          if (score >= -4) list.push({ start: pts[i], yaw, length: 14, score, where: `path '${path.id}'` });
        }
      }
    }
    const fire = new Fire(-1), ctx = { level: this.level, physics: this.ph, time: 0 } as SimContext;
    for (const c of ranked(list)) {
      const pos = validReturnPose(this.ph, c.start);
      if (!pos || Math.abs(pos.y - c.start.y) > 0.5) continue;
      const eye = { ...at(pos, c.yaw, -6), y: pos.y + CHEST };
      const free = [10, 12, 14].every((d) => [3, 5.2].every((up) => { const q = at(pos, c.yaw, d); return this.ph.lineOfSight(eye, { ...q, y: this.ph.terrainHeight(q.x, q.z) + up }); }));
      if (!free || !this.runs(pos, c.yaw, c.length, 'dry', RUN) || !this.runs(pos, c.yaw - Math.PI / 2, 6.5, 'dry', RUN)) continue;
      if (o.back && !this.runs(pos, c.yaw + Math.PI, o.back, 'dry', RUN)) continue;
      if (o.cage && ![0, -2.5, -5].every((side) => fire.cageStands(ctx, this.onGround(at(pos, c.yaw, 0, side)), 0))) continue;
      return { pos, yaw: c.yaw, length: c.length, where: c.where };
    }
    return null;
  }
  duel = (): Place | null => this.hover();
  cage = (): Place | null => this.hover({ cage: true });
  /** (he runs from it: it goes 20 m from 2 m before her, and he has a second's start) */
  wave = (): Place | null => this.hover({ back: 15 });

  /** The water's edge on both sides of every river that is `wide` m wide there, each `step` m along it: the first dry point out from the middle. */
  private *banks(step: number, wide: number): Generator<{ n: number; river: River; i: number; out: number; edge: Vec3 }> {
    for (const [n, river] of this.level.rivers.entries())
      for (let i = 0; i + 1 < river.points.length; i++) {
        const a = river.points[i], b = river.points[i + 1], l = Math.hypot(b.x - a.x, b.y - a.y);
        if (l < 0.01 || river.widths[i] < wide) continue;
        const along = Math.atan2(b.x - a.x, b.y - a.y); // (Vec2.y holds z)
        for (let d = 0; d < l; d += step) for (const side of [-1, 1]) {
          const mid = { x: a.x + ((b.x - a.x) * d) / l, y: 0, z: a.y + ((b.y - a.y) * d) / l }, out = along + (side * Math.PI) / 2;
          let wet = -1;
          for (let q = 0; q <= river.widths[i]; q += 0.25) { const p = at(mid, out, q); if (this.ph.waterAt(p.x, p.z)) wet = q; else break; }
          if (wet >= 0) yield { n, river, i, out, edge: at(mid, out, wet + 0.25) };
        }
      }
  }

  /** From 5 m of dry bank into a river, straight across or slanting down to 15 degrees along it, and 9 to 13 m on through water he wades:
   *  0.12 to 0.65 m of it from 2 m in, 0.75 at most half a metre to the side. The longest, then the one nearest to 0.4 m. */
  water = (): Place | null => {
    const DRY = 5, list: (Candidate & { wet: number })[] = [];
    for (const { n, out, edge } of this.banks(4, 3)) for (const slant of [0, 30, -30, 50, -50, 65, -65, 75, -75]) {
      const yaw = out + Math.PI + slant * DEG, start = this.onGround(at(edge, yaw, -DRY));
      if (this.ph.waterAt(start.x, start.z)) continue;
      let last = 0, miss = 0;
      for (let d = 1; d <= 14; d++) {
        const q = at(edge, yaw, d), w = this.ph.waterAt(q.x, q.z);
        if (d >= 2 && (!w || w.depth < 0.12)) break; // (slanting, the first metre may still be bank)
        if (w && w.depth > 0.65) break;
        if ([-0.5, 0.5].some((side) => { const b = at(q, yaw, 0, side); return (this.ph.waterAt(b.x, b.z)?.depth ?? 0) > 0.75; })) break;
        last = d;
        miss += Math.abs((w?.depth ?? 0) - 0.4);
      }
      const wet = last - 1; // (a metre to stop in)
      if (wet >= 9) list.push({ start, yaw, wet, length: DRY + wet, score: wet - (miss / last) * 5, where: `into river ${n}` });
    }
    for (const c of ranked(list)) {
      const pos = validReturnPose(this.ph, c.start);
      if (!pos || Math.abs(pos.y - c.start.y) > 1) continue;
      // (he comes down the bank at a run and goes on at a wade)
      const ground = (gone: number): Want => (gone < DRY - 0.5 ? 'dry' : gone < DRY + 2 ? 'any' : 'water');
      if (this.runs(pos, c.yaw, DRY - 0.5, 'dry', RUN) && this.runs(pos, c.yaw, c.length, ground, WADE)) return { pos, yaw: c.yaw, length: c.length, takes: DRY / RUN + c.wet / WADE, where: c.where };
    }
    return null;
  };

  /** Over a river at a sprint: 7 m of free, dry way in, 7 to 12 m of water (his speed carries him some 15), 5 m of dry way out. Both banks are
   *  low, nothing stands in the water or over it, no zone sends him back, and its surface is even enough to run on. The widest water first. */
  skim = (): Place | null => {
    const IN = 7, OUT = 5, list: (Candidate & { edge: Vec3; far: number })[] = [];
    for (const { n, out, edge } of this.banks(4, 5)) for (const slant of [0, 25, -25, 45, -45, 60, -60]) {
      const yaw = out + Math.PI + slant * DEG, start = this.onGround(at(edge, yaw, -IN));
      if (this.ph.waterAt(start.x, start.z)) continue;
      let first = -1, far = -1, surface = 0;
      for (let d = 0; d <= 13; d += 0.5) {
        const q = at(edge, yaw, d), w = this.ph.waterAt(q.x, q.z);
        if (w && first < 0) {
          first = d;
          if (this.onGround(edge).y - w.surfaceY > 0.5) break;
        }
        if (w) surface = w.surfaceY;
        else if (first >= 0) { far = d; break; }
        else if (d >= 1) break;
      }
      if (far - first < 7 || far - first > 12 || far < 0) continue;
      if (this.onGround(at(edge, yaw, far)).y - surface > 0.35) continue;
      list.push({ start, yaw, edge, far, length: IN + far + OUT, score: far - first - Math.abs(start.y - surface), where: `over river ${n}, ${(far - first).toFixed(1)} m of water` });
    }
    for (const c of ranked(list)) {
      const pos = validReturnPose(this.ph, c.start), land = validReturnPose(this.ph, this.onGround(at(c.edge, c.yaw, c.far + 0.5)));
      if (!pos || !land || Math.abs(pos.y - c.start.y) > 1 || !this.runs(pos, c.yaw, IN - 0.5, 'dry', SPRINT) || !this.runs(land, c.yaw, OUT - 0.5, 'dry', SPRINT)) continue;
      // (11.5 m/s: with the start, and what the water takes)
      if (this.bears(c.edge, c.yaw, c.far)) return { pos, yaw: c.yaw, length: c.length, takes: (IN + c.far + 2) / 11.5, where: c.where };
    }
    return null;
  };

  /** Is the water's surface free and even along the first `length` m from `edge`? */
  private bears(edge: Vec3, yaw: number, length: number): boolean {
    let was: number | null = null;
    for (let d = 0; d < length; d += 0.5) {
      const q = at(edge, yaw, d), w = this.ph.waterAt(q.x, q.z);
      if (!w) continue; // (still the bank)
      const p = { ...q, y: w.surfaceY };
      if (was !== null && Math.abs(p.y - was) > 0.05) return false;
      was = p.y;
      if (!this.clear(p, 2.2, 'any') || !this.ph.isFree(bodyAt(p, R + 0.1, 0.02, H))) return false;
    }
    return true;
  }

  /** From an earth path 15 m straight through growth that hides him, but does not slow him: no thick growth, bare earth, and not all of it at one end. */
  brush = (): Place | null => {
    const LONG = 15, list: Candidate[] = [], ctx = { level: this.level, physics: this.ph };
    const rustle = new Rustle(this.level, (p) => hides(ctx, p));
    for (const path of this.level.paths ?? []) {
      if (path.surface !== 'earth') continue;
      const pts = resample(path.points);
      for (let i = 0; i < pts.length; i += 4) for (let a = 0; a < 12; a++) {
        const yaw = a * 30 * DEG, half = [0, 0], ys: number[] = [];
        let free = true;
        rustle.step(at(pts[i], yaw, -50));
        for (let d = 0; d <= LONG && free; d += 0.15) {
          const p = this.onGround(at(pts[i], yaw, d));
          ys.push(p.y);
          if (rustle.step(p)) half[d < LONG / 2 ? 0 : 1]++;
          free = denseDepth(ctx, p) === 0;
        }
        if (free && Math.min(...half) >= 3) list.push({ start: pts[i], yaw, length: LONG, score: half[0] + half[1] - (Math.max(...ys) - Math.min(...ys)), where: `beside path '${path.id}', ${half[0] + half[1]} rustles` });
      }
    }
    for (const c of ranked(list)) {
      const pos = validReturnPose(this.ph, c.start);
      if (pos && Math.abs(pos.y - c.start.y) < 1 && this.runs(pos, c.yaw, c.length, 'growth', RUN)) return { pos, yaw: c.yaw, length: c.length, where: c.where };
    }
    return null;
  };

  /** Off a path, over 2 to 8 m of open ground and straight on into dense growth, 3.3 s at the speed it leaves him: on bare earth, no trunk in his
   *  way, and on average at least 0.6 of its whole brake. Where it slows him most, then the most level. Every kind of growth that
   *  mechanics/shared/growth.ts knows counts. */
  dense = (): Place | null => {
    const TIME = 3.3, list: (Candidate & { takes: number })[] = [], ctx = { level: this.level, physics: this.ph };
    const depth = (p: Vec3): number => denseDepth(ctx, this.onGround(p));
    for (const path of this.level.paths ?? []) {
      if (path.surface === 'stairs') continue;
      const pts = resample(path.points);
      for (let i = 0; i < pts.length; i += 4) {
        if (depth(pts[i]) > 0) continue;
        for (let a = 0; a < 12; a++) {
          const yaw = a * 30 * DEG;
          let entry = 1;
          while (entry <= 8 && depth(at(pts[i], yaw, entry)) === 0) entry++;
          if (entry < 2 || entry > 8) continue;
          let d = entry, time = 0, share = 0, n = 0;
          for (; time < TIME; d += 0.5) {
            const deep = depth(at(pts[i], yaw, d));
            if (deep <= 0) break;
            time += 0.5 / denseSpeed(RUN, MOVE.dense.run, deep);
            share += denseShare(deep);
            n++;
          }
          if (time < TIME || share / n < 0.6) continue;
          const end = this.onGround(at(pts[i], yaw, d));
          // (2 m more: the growth takes his speed off little by little)
          list.push({ start: pts[i], yaw, length: d + 2, takes: entry / RUN + TIME, score: (share / n) * 10 - Math.abs(end.y - pts[i].y) * 0.5, where: `growth beside path '${path.id}', ${((share / n) * 100).toFixed(0)} % of its brake` });
        }
      }
    }
    for (const c of ranked(list)) {
      const pos = validReturnPose(this.ph, c.start);
      if (pos && Math.abs(pos.y - c.start.y) < 1 && this.runs(pos, c.yaw, c.length, 'growth', RUN)) return { pos, yaw: c.yaw, length: c.length, takes: c.takes, where: c.where };
    }
    return null;
  };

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

  /** A solid to throw at: he stands on a path and 5 to 9 m off (`o`) is one of the right stuff that reaches from the ground to over his head,
   *  with a free line from his chest. Score: how wide it is (at most 1.5 m), less its distance from 7 m; `more` adds to it. */
  private mark(is: (s: Solid) => boolean, more: (s: Solid) => number, o: Throw = STAR): Place | null {
    const list: (Candidate & { s: Solid; aim: Vec3 })[] = [];
    for (const path of this.level.paths ?? []) {
      if (path.surface === 'stairs') continue;
      const pts = resample(path.points);
      for (let i = 0; i < pts.length; i += 4) {
        const p = pts[i];
        for (const s of this.ph.querySolids(box3(p.x - o.to, p.y + 0.8, p.z - o.to, p.x + o.to, p.y + 1.4, p.z + o.to))) {
          if (!is(s)) continue;
          const { min: a, max: b } = s.box;
          if (a.y > p.y + 0.5 || b.y < p.y + 2.2) continue;
          // (the nearest point of a wall, a little in from its corner; the middle of a trunk)
          const near = (v: number, lo: number, hi: number): number => { const e = Math.min(0.5, (hi - lo) / 2); return Math.max(lo + e, Math.min(hi - e, v)); };
          const aim = { x: near(p.x, a.x, b.x), y: p.y + CHEST, z: near(p.z, a.z, b.z) };
          const d = flat(p, aim), wide = Math.max(b.x - a.x, b.z - a.z);
          if (d < o.from || d > o.to || wide < 0.35) continue;
          list.push({ s, aim, start: p, yaw: yawOf({ x: aim.x - p.x, y: 0, z: aim.z - p.z }), length: 0, score: Math.min(1.5, wide) - Math.abs(d - o.best) * 0.3 + more(s), where: `solid ${s.id} '${s.tag ?? s.material}' from path '${path.id}'` });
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
      // (what flies has a width: the lines beside the middle one must reach it too)
      const beside = o.beside.every(([v, up]) => this.ph.raycast({ ...at(chest, c.yaw, 0, v), y: chest.y + up }, { ...at(aim, c.yaw, 0, v), y: aim.y + up })?.solid === c.s);
      if (beside) return { pos, yaw: c.yaw, length: 0, target: hit.point, solid: c.s, where: c.where };
    }
    return null;
  }

  trunk = (): Place | null => this.mark((s) => s.material === 'wood' && WOODEN.test(s.tag ?? ''), () => 0);
  /** a built wall before a rock */
  wall = (): Place | null => this.mark(STONY, WALLS_FIRST);

  /** A rock or a built wall 11 to 14 m off, with room for the bolt all the way: it is wider than a star. */
  blast = (): Place | null => this.mark(STONY, WALLS_FIRST, { from: 11, to: 14, best: 12, beside: [[-0.35, 0], [0.35, 0], [0, -0.35], [0, 0.35]] });

  /** The best way of the list that is free and dry from end to end. */
  private way(list: (Candidate & { goal: Vec3 })[], speed: number, sees: (pos: Vec3, c: Candidate) => boolean = () => true): Place | null {
    for (const c of ranked(list)) {
      const pos = validReturnPose(this.ph, c.start);
      if (pos && Math.abs(pos.y - c.start.y) < 1 && sees(pos, c) && this.runs(pos, c.yaw, c.length, 'dry', speed)) return { pos, yaw: c.yaw, length: c.length, goal: c.goal, where: c.where };
    }
    return null;
  }
  private onGround(p: Vec3): Vec3 {
    return { ...p, y: this.ph.terrainHeight(p.x, p.z) };
  }

  /** Straight at a stream that flows and is at most 4.2 m wide, from 18 m to 1.2 m before its water. The narrowest, most level and quietest
   *  first; none by a waterfall. */
  stream = (): Place | null => {
    const list: (Candidate & { goal: Vec3 })[] = [];
    for (const { n, river, i, out, edge } of this.banks(4, 0)) {
      if (!(river.flow > 0) || river.widths[i] > 4.2) continue;
      const bank = this.onGround(edge), end = this.onGround(at(bank, out, 1.2)), start = this.onGround(at(bank, out, 18));
      if (end.y - river.surfaceY[i] > 1.5 || (this.level.falls ?? []).some((f) => flat(f.foot, bank) < 60)) continue;
      list.push({ start, yaw: out + Math.PI, length: 16.8, goal: bank, score: -river.widths[i] + river.flow * 2 - Math.abs(start.y - end.y) - this.fallsAt(bank) * 50, where: `stream ${n}, ${river.widths[i].toFixed(1)} m wide` });
    }
    return this.way(list, WALK);
  };

  /** Straight at a river, from 25 m to 1.2 m before its water. The wide and level ones first; none by a waterfall, which would drown it. */
  river = (): Place | null => {
    const list: (Candidate & { goal: Vec3 })[] = [];
    for (const { n, river, i, out, edge } of this.banks(8, 5)) {
      const bank = this.onGround(edge), end = this.onGround(at(bank, out, 1.2)), start = this.onGround(at(bank, out, 25));
      if (end.y - river.surfaceY[i] > 1.5 || (this.level.falls ?? []).some((f) => flat(f.foot, bank) < 60)) continue;
      list.push({ start, yaw: out + Math.PI, length: 23.8, goal: bank, score: Math.min(14, river.widths[i]) - Math.abs(start.y - end.y), where: `river ${n}` });
    }
    return this.way(list, WALK);
  };

  /** Up to a waterfall from below, 49 m (or 44 m) to 15 m, heading at most 24 degrees past its foot, the falling water in free view at the
   *  start, half way and at the end. The highest falls first, and the straightest way. */
  waterfall = (): Place | null => {
    const list: (Candidate & { goal: Vec3; sheet: Vec3 })[] = [], seasons = new Seasons(this.level.paths, undefined, this.level.solids);
    for (const [n, f] of (this.level.falls ?? []).entries()) {
      if (f.drop < 3 || farLeft(seasons.weights(f.foot.x, f.foot.z)) < 1) continue; // (in the snow it is not heard from afar)
      const down = Math.atan2(f.dir.x, f.dir.z), sheet = { ...at(f.foot, down, 1), y: f.foot.y + f.drop * 0.6 };
      for (let a = -75; a <= 75; a += 15) for (const turn of [0, -12, 12, -24, 24]) for (const length of [35, 30]) {
        const out = down + a * DEG, heading = out + turn * DEG;
        const start = this.onGround(at(at(f.foot, out, 15), heading, length));
        list.push({ start, yaw: heading + Math.PI, length, goal: f.foot, sheet, score: Math.min(12, f.drop) - Math.abs(a) / 30 - Math.abs(turn) / 12 - (length < 35 ? 2 : 0), where: `fall ${n}, ${f.drop.toFixed(1)} m high` });
      }
    }
    return this.way(list, RUN, (pos, c) => [0, 0.5, 1].every((t) => {
      const q = this.onGround(at(pos, c.yaw, c.length * t));
      return !this.ph.raycast({ ...q, y: q.y + 2 }, (c as Candidate & { sheet: Vec3 }).sheet);
    }));
  };

  /** Up to a camp fire on the ground, 14 m to 2 m, from the side where the ground is most level. */
  campfire = (): Place | null => {
    const list: (Candidate & { goal: Vec3 })[] = [];
    for (const d of this.level.decor) {
      if (d.kind !== 'campfire' || d.tag === 'brazier') continue;
      for (let a = 0; a < 24; a++) {
        const out = (a / 24) * 2 * Math.PI, start = this.onGround(at(d.pos, out, 14));
        list.push({ start, yaw: out + Math.PI, length: 12, goal: d.pos, score: -Math.abs(start.y - d.pos.y), where: `camp fire ${d.id}` });
      }
    }
    return this.way(list, WALK);
  };

  /** How much of a waterfall is heard at `p`: 0 from 120 m on (as far as the far one reaches), 1 at its foot. */
  private fallsAt(p: Vec3): number {
    return (this.level.falls ?? []).reduce((most, f) => Math.max(most, 1 - flat(f.foot, p) / 120), 0);
  }
  /** The same of the water that flows nearest: 0 from 24 m off its bank on, 1 on it. */
  private flowsAt(p: Vec3): number {
    let most = 0;
    for (const r of this.level.rivers) {
      if (!(r.flow > 0)) continue;
      for (let i = 0; i + 1 < r.points.length; i++) {
        const a = r.points[i], b = r.points[i + 1], dx = b.x - a.x, dz = b.y - a.y, l2 = dx * dx + dz * dz; // (Vec2.y holds z)
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.y) * dz) / l2)) : 0;
        const d = Math.hypot(p.x - a.x - dx * t, p.z - a.y - dz * t) - (r.widths[i] + (r.widths[i + 1] - r.widths[i]) * t) / 2;
        most = Math.max(most, 1 - Math.max(0, d) / 24);
      }
    }
    return most;
  }

  /** 4 to 8 m along a path under the open sky, where within 24 m of both its ends stand at least `least` trees of the one sort and fewer of the
   *  other, and no torii he would walk under. Low before high (snow); then where that sort is most among itself, also 48 m around, as the wind
   *  counts them, and no water drowns the wind; then the level ones. */
  private grove(sort: 'bamboo' | 'leaves', least: number, dryOnly: boolean): Place | null {
    const canes: Vec3[] = [], trees: Vec3[] = [];
    for (const { kind, pos } of this.level.decor) {
      if (kind === 'bamboo') canes.push(pos);
      else if (kind === 'blossom' || kind === 'maple' || kind === 'pine') trees.push(pos);
    }
    const torii = this.level.decor.filter((d) => d.kind === 'torii').map((d) => d.pos);
    const [mine, others] = sort === 'bamboo' ? [canes, trees] : [trees, canes];
    const near = (l: readonly Vec3[], p: Vec3, r: number): number => {
      let n = 0;
      for (const q of l) if ((q.x - p.x) ** 2 + (q.z - p.z) ** 2 <= r * r) n++;
      return n;
    };
    const list: Candidate[] = [], seasons = new Seasons(this.level.paths, undefined, this.level.solids);
    for (const surface of ['earth', 'stone', 'boards'] as const) for (const c of this.straights(surface, () => true, 4, 8, 1)) {
      if (windLeft(seasons.weights(c.start.x, c.start.z)) === 0) continue; // (there the season has no wind)
      const end = this.onGround(at(c.start, c.yaw, c.length)), snow = Math.max(snowAt(this.level, c.start.y), snowAt(this.level, end.y));
      if (dryOnly && snow > 0) continue;
      const n = Math.min(near(mine, c.start, 24), near(mine, end, 24));
      if (n < least || [c.start, end].some((p) => near(others, p, 24) >= near(mine, p, 24))) continue;
      if (near(torii, c.start, 6) || near(torii, end, 6)) continue;
      const wide = near(mine, end, 48), share = wide / (wide + near(others, end, 48));
      list.push({ ...c, score: -100 * snow + 20 * share - 15 * this.fallsAt(end) - 15 * this.flowsAt(end) + Math.min(40, n) / 10 + c.score / 4, where: `${c.where}, ${n} of ${sort} around` });
    }
    for (const c of ranked(list)) {
      const pos = validReturnPose(this.ph, c.start);
      if (!pos || Math.abs(pos.y - c.start.y) > 1) continue;
      const end = this.onGround(at(pos, c.yaw, c.length));
      const sky = [pos, end].every((p) => !this.ph.raycast({ ...p, y: p.y + 1.7 }, { ...p, y: p.y + 25 }));
      if (sky && this.runs(pos, c.yaw, c.length, 'dry', WALK)) return { pos, yaw: c.yaw, length: c.length, where: c.where };
    }
    return null;
  }
  bamboo = (): Place | null => this.grove('bamboo', 10, false);
  /** below the snow line */
  leaves = (): Place | null => this.grove('leaves', 6, true);
  /** A few level steps on a path where this stretch of the year is heard alone, the sky over both ends of them. */
  private season(stretch: Stretch): Place | null {
    const seasons = new Seasons(this.level.paths, undefined, this.level.solids), n = STRETCHES.indexOf(stretch);
    const alone = (p: Vec3): boolean => seasons.weights(p.x, p.z)[n] === 1;
    for (const c of ranked(this.straights('earth', () => true, 4, 8, 1).filter((l) => alone(l.start)))) {
      const pos = validReturnPose(this.ph, c.start);
      if (!pos || Math.abs(pos.y - c.start.y) > 1) continue;
      const ends = [pos, this.onGround(at(pos, c.yaw, c.length))];
      const sky = ends.every((p) => alone(p) && !this.ph.raycast({ ...p, y: p.y + 1.7 }, { ...p, y: p.y + 25 }));
      if (sky && this.runs(pos, c.yaw, c.length, 'dry', WALK)) return { pos, yaw: c.yaw, length: c.length, where: c.where };
    }
    return null;
  }
  spring = (): Place | null => this.season('spring');
  summer = (): Place | null => this.season('summer');
  village = (): Place | null => this.season('village');
  autumn = (): Place | null => this.season('autumn');
  /** Up to a resume shrine, from 12 m to 2.5 m (or 3 m), where it is well in reach by the game's own rule; the start lies in none of its
   *  zones. The most level way. */
  shrine = (): Place | null => {
    const list: (Candidate & { goal: Vec3 })[] = [], shrines = this.level.checkpoints.filter((c) => c.shrine);
    for (const c of shrines) for (const end of [2.5, 3]) for (let a = 0; a < 24; a++) {
      const out = (a / 24) * 2 * Math.PI, start = this.onGround(at(c.pos, out, 12));
      list.push({ start, yaw: out + Math.PI, length: 12 - end, goal: c.pos, score: -Math.abs(start.y - c.pos.y) - end, where: `shrine ${c.id} '${c.name ?? ''}'` });
    }
    const of = (goal: Vec3): Checkpoint => shrines.find((c) => c.pos === goal)!;
    // (he may stop half a metre early)
    const p = this.way(list, WALK, (pos, c) => {
      const s = of((c as Candidate & { goal: Vec3 }).goal);
      return !(s.activateZones ?? []).some((b) => boxContains(b, pos)) && shrineInReach(this.onGround(at(pos, c.yaw, c.length - 0.5)), s, this.ph);
    });
    return p && { ...p, shrine: of(p.goal!) };
  };

  /** A high edge up to 20 m beside a path, for one who climbs: on the paths' own level nothing on the journey looks down into a valley. 3 to
   *  9 m on, the ground breaks off; from there he sees 80 m over 100 degrees, and the sky over him. First a place with 20 m under him, 8 m
   *  and 20 m farther out, then 12. Of those above the snow line before below it, then the one with the shortest climb over its path. */
  height = (): Place | null => {
    const list: Candidate[] = [], asked = new Set<string>(), land = (x: number, z: number): number => this.ph.terrainHeight(x, z);
    for (const path of this.level.paths ?? []) {
      if (path.surface === 'stairs') continue;
      const pts = resample(path.points);
      for (let i = 0; i < pts.length; i += 3) for (let dx = -20; dx <= 20; dx += 5) for (let dz = -20; dz <= 20; dz += 5) {
        const x = Math.round((pts[i].x + dx) / 5) * 5, z = Math.round((pts[i].z + dz) / 5) * 5;
        if (asked.has(`${x},${z}`)) continue;
        asked.add(`${x},${z}`);
        const y = land(x, z), climb = y - pts[i].y;
        // (a quick look first: does the land lie 12 m lower anywhere 20 m around?)
        if (climb < -3 || ![0, 1, 2, 3, 4, 5, 6, 7].some((a) => y - land(x + Math.sin(a * 45 * DEG) * 20, z + Math.cos(a * 45 * DEG) * 20) > 12)) continue;
        list.push({ start: { x, y, z }, yaw: 0, length: 0, score: (snowAt(this.level, y) > 0 ? 1000 : 0) - Math.abs(climb), where: `${climb.toFixed(0)} m over path '${path.id}'` });
      }
    }
    for (const deep of [20, 12]) for (const c of ranked(list)) {
      const pos = validReturnPose(this.ph, c.start);
      if (!pos) continue;
      let best: { yaw: number; length: number; low: number } | null = null;
      for (let a = 0; a < 16; a++) {
        const yaw = (a / 16) * 2 * Math.PI, ground = (d: number): number => { const q = at(pos, yaw, d); return this.ph.groundHeight(q.x, q.z, pos.y + 1).y; };
        let edge = 0;
        while (edge <= 9.5 && ground(edge) - ground(edge + 1.5) <= 1.2) edge += 0.5;
        const length = edge - 0.5, low = Math.max(ground(edge + 8), ground(edge + 20));
        if (edge > 9.5 || length < 3 || pos.y - low < deep || (best && low >= best.low)) continue;
        const eye = { ...at(pos, yaw, length), y: ground(length) + 1.7 };
        const wide = [-50, -25, 0, 25, 50].every((v) => !this.ph.raycast(eye, at(eye, yaw + v * DEG, 80)));
        if (wide && !this.ph.raycast(eye, { ...eye, y: eye.y + 25 }) && this.runs(pos, yaw, length, 'dry', WALK)) best = { yaw, length, low };
      }
      if (best) return { pos, yaw: best.yaw, length: best.length, where: `${c.where}, ${(pos.y - best.low).toFixed(0)} m above the land` };
    }
    return null;
  };

  /** Straight before the middle of a gate, `m` from it on the side `side` (+1: where x or z grows), looking at it; nothing between. */
  private before(gate: Box3, side: number, m: number): { pos: Vec3; yaw: number } | null {
    const mid = middle(gate), alongX = gate.max.x - gate.min.x < gate.max.z - gate.min.z; // (its thin way is the way through)
    const pos = validReturnPose(this.ph, { x: mid.x + (alongX ? side * m : 0), y: gate.min.y + 0.2, z: mid.z + (alongX ? 0 : side * m) });
    if (!pos || Math.abs(pos.y - gate.min.y) > 1.5 || !this.clear(pos, 2.2, 'wood')) return null;
    const chest = { ...pos, y: pos.y + CHEST };
    return this.ph.raycast(chest, { ...mid, y: chest.y }) ? null : { pos, yaw: yawOf({ x: mid.x - pos.x, y: 0, z: mid.z - pos.z }) };
  }

  /** A barred gate that gatekeepers hold, the widest first: 5.5 to 9.5 m before it, on the side its court lies if that is free. (Only their
   *  gate needs nothing but their fall; the others also ask how the court's floor hangs together.) */
  bars = (): Place | null => {
    // (not the temple garden's, the only grille with keepers: it falls and lifts with sounds of its own, listen.ts)
    const gates = (this.level.barredGates ?? []).filter((g) => g.keepers && !g.shutsBehind && g.look !== 'portcullis' && g.bar.length).map((g) => ({ g, box: around(g.bar) }));
    const width = (b: Box3): number => Math.max(b.max.x - b.min.x, b.max.z - b.min.z);
    for (const { g, box } of gates.sort((a, b) => width(b.box) - width(a.box) || a.g.id - b.g.id)) {
      const inner = inward(box, g.court);
      for (const side of [inner, -inner]) for (const m of [6.5, 7.5, 5.5, 8.5, 9.5]) {
        const p = this.before(box, side, m);
        if (p) return { ...p, length: 0, barred: g, where: `barred gate ${g.id}` };
      }
    }
    return null;
  };

  /** Inside a boss's fort, 6 to 10 m from its open gate and looking at it. The boss whose post is farthest from the gate, so that he stays
   *  out of it; no fort with a barred gate at its door, whose bars would stand in the picture. */
  fort = (): Place | null => {
    const forts = this.level.forts.flatMap((f) => {
      const boss = this.roster.find((e) => e.id === f.bossSpawnId);
      if (!f.gate || !boss || (this.level.barredGates ?? []).some((g) => g.bar.some((b) => boxesOverlap(b, inflateBox(f.gate!, 10))))) return [];
      return [{ f, gate: f.gate, far: flat(boss.pos, middle(f.gate)) }];
    });
    for (const { f, gate } of forts.sort((a, b) => b.far - a.far || a.f.id - b.f.id)) {
      const court = f.sealInside ?? f.courtyard;
      for (const m of [8, 9, 7, 10, 6]) {
        const p = this.before(gate, inward(gate, court), m);
        if (p && p.pos.x > court.min.x && p.pos.x < court.max.x && p.pos.z > court.min.z && p.pos.z < court.max.z) return { ...p, length: 0, fort: f, where: `fort ${f.id} '${f.name}'` };
      }
    }
    return null;
  };

  /** In the Bandit King's court, 7.5 to 8.5 m from his post and looking at him: too far for his flurry, too near for his cleaver
   *  (BANDIT_KING.cleaverThrow.minRange). Nothing between them, also seen from the camera; 6.5 m free to his right, within the court. The
   *  nearest to where the King looks, so that he need not turn round first. */
  court = (): Place | null => {
    const list: (Candidate & { boss: EnemySpawn; court: Box3 })[] = [];
    for (const f of this.level.forts) {
      const boss = this.roster.find((e) => e.id === f.bossSpawnId);
      if (boss?.boss !== 'banditKing') continue;
      for (const m of [8, 8.5, 7.5]) for (let a = 0; a < 24; a++) {
        const out = (a / 24) * 2 * Math.PI, start = at(boss.pos, out, m);
        list.push({ start, yaw: out + Math.PI, length: 0, boss, court: inflateBox(f.courtyard, -1), score: -Math.abs(angleDiff(boss.yaw, out)) - Math.abs(m - 8) * 0.2, where: `before the King, spawn ${boss.id}, in fort ${f.id}` });
      }
    }
    const within = (b: Box3, p: Vec3): boolean => p.x > b.min.x && p.x < b.max.x && p.z > b.min.z && p.z < b.max.z;
    for (const c of ranked(list)) {
      const pos = validReturnPose(this.ph, c.start), right = c.yaw - Math.PI / 2;
      if (!pos || Math.abs(pos.y - c.boss.pos.y) > 0.5 || !this.clear(pos, 2.2, 'dry')) continue;
      if (!within(c.court, pos) || !within(c.court, at(pos, right, 6.5))) continue;
      const his = { ...c.boss.pos, y: c.boss.pos.y + 1.6 };
      if (this.ph.raycast({ ...pos, y: pos.y + 1.6 }, his) || this.ph.raycast({ ...at(pos, c.yaw + 0.35, -5), y: pos.y + 2.4 }, his)) continue;
      if (this.runs(pos, right, 6.5, 'dry', RUN)) return { pos, yaw: c.yaw, length: 0, goal: c.boss.pos, boss: c.boss, where: c.where };
    }
    return null;
  };

  find(key: PlaceKey): Place | null {
    switch (key) {
      case 'level': return this.flat();
      case 'knight-earth': return this.approach('earth', [this.levels('earth')]);
      // (not through the thousand gates: a post of theirs would stand before the camera and hide him)
      case 'stone-clear': return this.stoneClear();
      case 'knight-stone': return this.approach('stone', [this.levels('stone').filter((c) => !c.where.includes('thousand-gates')), this.tops('stone', 8.5, 18)]);
      case 'knight-wood': return this.knightWood();
      default: return this[key]();
    }
  }
}

export const PLACE_KEYS: readonly PlaceKey[] = ['earth', 'wood', 'stone', 'stone-clear', 'snow', 'water', 'skim', 'dense', 'brush', 'level', 'open', 'drop', 'trunk', 'wall', 'blast', 'river', 'waterfall', 'campfire', 'height', 'bars', 'fort', 'range', 'duel', 'cage', 'wave', 'shrine', 'court', 'stream', 'bamboo', 'leaves', 'charge', 'spring', 'summer', 'village', 'autumn', 'knight-earth', 'knight-stone', 'knight-wood'];
const WOODEN = /trunk|post|pillar|gate/;

/** m from him to the mark, and the lines beside the middle one: m to the side, m up. */
interface Throw { from: number; to: number; best: number; beside: readonly (readonly [number, number])[] }
const STAR: Throw = { from: 5, to: 9, best: 7, beside: [[-0.12, 0], [0.12, 0]] };
const STONY = (s: Solid): boolean => (s.material === 'stone' || s.material === 'rock') && s.tag !== 'ward';
const WALLS_FIRST = (s: Solid): number => (/wall/.test(s.tag ?? '') ? 1 : 0);

const middle = (b: Box3): Vec3 => ({ x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 });
const around = (l: readonly Box3[]): Box3 => box3(Math.min(...l.map((b) => b.min.x)), Math.min(...l.map((b) => b.min.y)), Math.min(...l.map((b) => b.min.z)), Math.max(...l.map((b) => b.max.x)), Math.max(...l.map((b) => b.max.y)), Math.max(...l.map((b) => b.max.z)));
/** On which side of the gate the court lies, along the way through it. */
function inward(gate: Box3, court: Box3): 1 | -1 {
  const g = middle(gate), c = middle(court);
  return (gate.max.x - gate.min.x < gate.max.z - gate.min.z ? c.x - g.x : c.z - g.z) >= 0 ? 1 : -1;
}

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
