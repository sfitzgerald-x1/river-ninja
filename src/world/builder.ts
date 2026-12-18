// LevelBuilder: allocates ids and emits contract `Level` data on top of a finished terrain.
// Pure data, deterministic, imports only core.
import type { Backdrop, Checkpoint, Decor, DecorKind, EnemySpawn, Fort, Level, River, Solid, SolidMaterial, TerrainData, Zone, ZoneKind } from '../core/contract';
import type { Box3, Vec3 } from '../core/math';
import { box3, boxesOverlap } from '../core/math';
import { Heightfield } from '../core/terrain';
import { FEET_LIFT } from './metrics';
import type { RectXZ } from './terrain';

export interface SolidOpts {
  tag?: string;
  climbable?: boolean;
  group?: number;
}

export interface SquadMember {
  x: number;
  z: number;
  yaw: number;
  /** Patrol loop as x/z points (y is placed on the ground). */
  patrol?: [number, number][];
}

const CELL = 16;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export class LevelBuilder {
  readonly hf: Heightfield;
  readonly solids: Solid[] = [];
  readonly zones: Zone[] = [];
  readonly decor: Decor[] = [];
  readonly rivers: River[] = [];
  readonly enemies: EnemySpawn[] = [];
  readonly forts: Fort[] = [];
  readonly checkpoints: Checkpoint[] = [];
  player: Vec3 = { x: 0, y: 0, z: 0 };
  playerYaw = 0;
  private ids = { solid: 1, zone: 1, decor: 1, ninja: 100, checkpoint: 1 };
  private grid = new Map<number, Solid[]>();

  constructor(
    readonly name: string,
    readonly terrain: TerrainData,
  ) {
    this.hf = new Heightfield(terrain);
  }

  // ------------------------------------------------------------------ queries
  private key(cx: number, cz: number): number {
    return (cx + 4096) * 8192 + (cz + 4096);
  }

  /** Solids whose box overlaps `b`. */
  query(b: Box3): Solid[] {
    const out: Solid[] = [];
    const seen = new Set<number>();
    for (let cx = Math.floor(b.min.x / CELL); cx <= Math.floor(b.max.x / CELL); cx++)
      for (let cz = Math.floor(b.min.z / CELL); cz <= Math.floor(b.max.z / CELL); cz++)
        for (const s of this.grid.get(this.key(cx, cz)) ?? [])
          if (!seen.has(s.id) && boxesOverlap(s.box, b)) {
            seen.add(s.id);
            out.push(s);
          }
    return out;
  }

  /** Terrain height (bilinear). */
  th(x: number, z: number): number {
    return this.hf.height(x, z);
  }

  /**
   * Resting height for a body footprint of half-width `radius` at x/z: the highest of the terrain under the
   * footprint (centre + corners, as physics samples it) and any solid top at or below `fromY` under it.
   */
  groundAt(x: number, z: number, radius = 0, fromY = Infinity): number {
    const r = radius * 0.9;
    let best = this.th(x, z);
    if (r > 0) best = Math.max(best, this.th(x - r, z - r), this.th(x + r, z - r), this.th(x - r, z + r), this.th(x + r, z + r));
    const q = box3(x - Math.max(r, 0.01), -1e5, z - Math.max(r, 0.01), x + Math.max(r, 0.01), fromY, z + Math.max(r, 0.01));
    for (const s of this.query(q)) if (s.box.max.y <= fromY + 1e-3 && s.box.max.y > best) best = s.box.max.y;
    return best;
  }

  /** Feet position resting on the ground at x/z. */
  feet(x: number, z: number, radius = 0.35, fromY = Infinity): Vec3 {
    return { x: r3(x), y: r3(this.groundAt(x, z, radius, fromY) + FEET_LIFT), z: r3(z) };
  }

  /** Min / max terrain over an x/z rectangle: every grid vertex inside it plus edge samples every `step` m. */
  terrainRange(rect: RectXZ, step = 1): { min: number; max: number } {
    let min = Infinity;
    let max = -Infinity;
    const take = (h: number) => {
      if (h < min) min = h;
      if (h > max) max = h;
    };
    const d = this.terrain;
    const c0 = Math.max(0, Math.ceil((rect.x0 - d.originX) / d.cellSize - 1e-9));
    const c1 = Math.min(d.cols - 1, Math.floor((rect.x1 - d.originX) / d.cellSize + 1e-9));
    const r0 = Math.max(0, Math.ceil((rect.z0 - d.originZ) / d.cellSize - 1e-9));
    const r1 = Math.min(d.rows - 1, Math.floor((rect.z1 - d.originZ) / d.cellSize + 1e-9));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) take(d.heights[r * d.cols + c]);
    const nx = Math.max(1, Math.ceil((rect.x1 - rect.x0) / step));
    const nz = Math.max(1, Math.ceil((rect.z1 - rect.z0) / step));
    for (let i = 0; i <= nx; i++) {
      const x = rect.x0 + ((rect.x1 - rect.x0) * i) / nx;
      take(this.th(x, rect.z0));
      take(this.th(x, rect.z1));
    }
    for (let j = 0; j <= nz; j++) {
      const z = rect.z0 + ((rect.z1 - rect.z0) * j) / nz;
      take(this.th(rect.x0, z));
      take(this.th(rect.x1, z));
    }
    return { min, max };
  }

  /** True when no solid lies within `margin` (x/z) of the box. */
  clearOf(b: Box3, margin: number): boolean {
    return this.query(box3(b.min.x - margin, b.min.y - margin, b.min.z - margin, b.max.x + margin, b.max.y + margin, b.max.z + margin)).length === 0;
  }

  // ------------------------------------------------------------------ emitters
  solid(b: Box3, material: SolidMaterial, opts: SolidOpts = {}): Solid {
    const s: Solid = { id: this.ids.solid++, box: box3(r3(b.min.x), r3(b.min.y), r3(b.min.z), r3(b.max.x), r3(b.max.y), r3(b.max.z)), material };
    if (opts.climbable) s.climbable = true;
    if (opts.tag) s.tag = opts.tag;
    if (opts.group !== undefined) s.group = opts.group;
    this.solids.push(s);
    const bb = s.box;
    for (let cx = Math.floor(bb.min.x / CELL); cx <= Math.floor(bb.max.x / CELL); cx++)
      for (let cz = Math.floor(bb.min.z / CELL); cz <= Math.floor(bb.max.z / CELL); cz++) {
        const k = this.key(cx, cz);
        let arr = this.grid.get(k);
        if (!arr) this.grid.set(k, (arr = []));
        arr.push(s);
      }
    return s;
  }

  /**
   * A box standing on the terrain: from `sink` below the lowest terrain under its footprint up to `top`.
   * Use for cliffs, walls, houses, trunks, pillars.
   */
  grounded(rect: RectXZ, top: number, material: SolidMaterial, opts: SolidOpts = {}, sink = 0.6): Solid {
    const { min } = this.terrainRange(rect);
    return this.solid(box3(rect.x0, Math.min(min, top) - sink, rect.z0, rect.x1, top, rect.z1), material, opts);
  }

  zone(kind: ZoneKind, b: Box3, tag?: string): Zone {
    const z: Zone = { id: this.ids.zone++, kind, box: box3(r3(b.min.x), r3(b.min.y), r3(b.min.z), r3(b.max.x), r3(b.max.y), r3(b.max.z)) };
    if (tag) z.tag = tag;
    this.zones.push(z);
    return z;
  }

  /** Tall grass hide volume ≈ `height` m above the ground of `rect`. */
  grass(rect: RectXZ, height = 1.2, tag?: string): Zone {
    const { min, max } = this.terrainRange(rect);
    return this.zone('grass', box3(rect.x0, min - 0.05, rect.z0, rect.x1, max + height, rect.z1), tag);
  }

  decorAt(kind: DecorKind, x: number, z: number, opts: { yaw?: number; scale?: number; seed?: number; tag?: string; y?: number } = {}): Decor {
    const id = this.ids.decor++;
    const d: Decor = {
      id,
      kind,
      pos: { x: r3(x), y: r3(opts.y ?? this.groundAt(x, z)), z: r3(z) },
      yaw: r3(opts.yaw ?? 0),
      scale: r3(opts.scale ?? 1),
      seed: opts.seed ?? id * 7919,
    };
    if (opts.tag) d.tag = opts.tag;
    this.decor.push(d);
    return d;
  }

  river(r: River): void {
    this.rivers.push(r);
  }

  /** A squad of ninjas sharing `groupId`; ids are allocated from 100 upward. */
  squad(groupId: number, members: SquadMember[]): EnemySpawn[] {
    const out: EnemySpawn[] = [];
    for (const m of members) {
      const s: EnemySpawn = { id: this.ids.ninja++, kind: 'ninja', pos: this.feet(m.x, m.z), yaw: r3(m.yaw), groupId };
      if (m.patrol) s.patrol = m.patrol.map(([x, z]) => this.feet(x, z));
      this.enemies.push(s);
      out.push(s);
    }
    return out;
  }

  shogun(id: number, groupId: number, fortId: number, x: number, z: number, yaw: number): EnemySpawn {
    const s: EnemySpawn = { id, kind: 'shogun', pos: this.feet(x, z, 0.85), yaw: r3(yaw), groupId, fortId };
    this.enemies.push(s);
    return s;
  }

  checkpoint(x: number, z: number): Checkpoint {
    const c = { id: this.ids.checkpoint++, pos: this.feet(x, z) };
    this.checkpoints.push(c);
    return c;
  }

  playerStart(x: number, z: number, yaw: number): void {
    this.player = this.feet(x, z);
    this.playerYaw = yaw;
  }

  build(bounds: Box3, backdrop: Backdrop): Level {
    return {
      name: this.name,
      bounds,
      terrain: this.terrain,
      solids: this.solids,
      zones: this.zones,
      rivers: this.rivers,
      decor: this.decor,
      spawns: { player: this.player, playerYaw: this.playerYaw, enemies: this.enemies },
      forts: this.forts,
      checkpoints: this.checkpoints,
      backdrop,
    };
  }
}
