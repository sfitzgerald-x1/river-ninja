// The journey's structure kit: World Art's hamlet pieces (#215, src/render/world/village.ts + hamlet.ts) as solids, to
// World Art's recipe (src/poc/world-art/journey.ts:50–63 and its answers to the journey coder, 2026-12-19):
//  - a HOUSE is a body (a home tag, wood) buried 0.13 m below its lowest corner, a 'porch' (1.36 × 0.28, wood) on the door
//    side, five 'village-roof' courses (roof, 0.38 m each; length + 1.7 − 0.56 j, depth (d + 1.6)(1 − 0.217 j)), one group;
//    the storehouse and the bell tower carry a 'village-front' decor at the body's centre instead of a porch;
//  - the barn is a 'storehouse'; the mill a house + a 'waterwheel' (0.86 × 3.8 × 3.8, axle through the short side);
//  - bridges are 'bridge' / wood, long side along travel; the washed-out bridge's stubs 'broken-bridge' / wood.
import { box3, type Box3 } from '../../core/math';
import type { DecorKind, SolidMaterial } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import type { BuildingCheck, LegStructures, SolidSpec } from './types';

export type Door = '+x' | '-x' | '+z' | '-z';
export const HOUSE = { bury: 0.13, porchDepth: 1.36, porchHeight: 0.28, course: 0.38, courses: 5, eaveLong: 1.7, eaveDeep: 1.6, shrinkLong: 0.56, shrinkDeep: 0.217 } as const;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const yawOfDoor: Record<Door, number> = { '+z': 0, '+x': Math.PI / 2, '-z': Math.PI, '-x': -Math.PI / 2 };

/** Collects a leg's parts on the final terrain. */
export class Parts {
  readonly hf: Heightfield;
  readonly out: LegStructures;
  private group: number;
  constructor(terrain: ConstructorParameters<typeof Heightfield>[0], leg: number, groupBase: number) {
    this.hf = new Heightfield(terrain);
    this.group = groupBase;
    this.out = { leg, solids: [], zones: [], decor: [], squads: [], checkpoints: [], paths: [], sections: [], routes: [], clear: [], checks: { buildings: [], fights: [], shrines: [], road: [], roadWidth: 3.6, roofLines: [], bridges: [], stones: [] } };
  }
  nextGroup(): number {
    return this.group++;
  }
  /** Lowest / highest terrain under a rect (corners, centre and a 1 m lattice). */
  range(x0: number, z0: number, x1: number, z1: number): { min: number; max: number } {
    let min = Infinity;
    let max = -Infinity;
    const nx = Math.max(1, Math.ceil(x1 - x0));
    const nz = Math.max(1, Math.ceil(z1 - z0));
    for (let i = 0; i <= nx; i++)
      for (let j = 0; j <= nz; j++) {
        const h = this.hf.height(x0 + ((x1 - x0) * i) / nx, z0 + ((z1 - z0) * j) / nz);
        if (h < min) min = h;
        if (h > max) max = h;
      }
    return { min, max };
  }
  solid(b: Box3, material: SolidMaterial, opts: { tag?: string; group?: number; shape?: 'cylinder'; key?: string } = {}): SolidSpec {
    const s: SolidSpec = { box: box3(r3(b.min.x), r3(b.min.y), r3(b.min.z), r3(b.max.x), r3(b.max.y), r3(b.max.z)), material };
    if (opts.tag) s.tag = opts.tag;
    if (opts.group !== undefined) s.group = opts.group;
    if (opts.shape) s.shape = opts.shape;
    if (opts.key) s.key = opts.key;
    this.out.solids.push(s);
    return s;
  }
  decor(kind: DecorKind, x: number, z: number, o: { y?: number; yaw?: number; scale?: number; tag?: string; seed?: number } = {}): void {
    const d: LegStructures['decor'][number] = { kind, pos: { x: r3(x), y: r3(o.y ?? this.hf.height(x, z)), z: r3(z) }, yaw: r3(o.yaw ?? 0), scale: o.scale ?? 1, seed: o.seed ?? Math.round(Math.abs(x * 7919 + z * 104729)) % 100000 };
    if (o.tag) d.tag = o.tag;
    this.out.decor.push(d);
  }
  clear(x0: number, z0: number, x1: number, z1: number, what: { trees?: boolean; undergrowth?: boolean; zones?: boolean; rocks?: boolean; outcrops?: boolean; gates?: boolean } = {}): void {
    this.out.clear.push({ box: box3(x0, -1e4, z0, x1, 1e4, z1), trees: what.trees ?? true, undergrowth: what.undergrowth ?? true, zones: what.zones ?? true, ...(what.rocks ? { rocks: true } : {}), ...(what.outcrops ? { outcrops: true } : {}), ...(what.gates ? { gates: true } : {}) });
  }

  /**
   * A hamlet house centred at (x, z): `w` along its door face, `d` deep, walls `h` tall above its highest corner; door
   * on `door`. Returns the body. Storehouse and bell tower: a front marker instead of a porch.
   */
  house(name: string, tag: string, x: number, z: number, w: number, d: number, h: number, door: Door): BuildingCheck {
    const H = HOUSE;
    const g = this.nextGroup();
    const alongZ = door === '+x' || door === '-x'; // the door face runs along z
    const sx = alongZ ? d : w;
    const sz = alongZ ? w : d;
    const x0 = x - sx / 2;
    const z0 = z - sz / 2;
    const gr = this.range(x0, z0, x0 + sx, z0 + sz);
    const top = gr.max + h;
    const body = this.solid(box3(x0, gr.min - H.bury, z0, x0 + sx, top, z0 + sz), 'wood', { tag, group: g, key: `${name}:body` });
    if (tag === 'storehouse' || tag === 'bell-tower') this.decor('house', x, z, { y: gr.max, yaw: yawOfDoor[door], tag: 'village-front' });
    else {
      const pw = w - 0.12;
      const sgn = door[0] === '+' ? 1 : -1;
      const off = (alongZ ? sx : sz) / 2 + H.porchDepth / 2;
      const px = alongZ ? x + sgn * off : x;
      const pz = alongZ ? z : z + sgn * off;
      const hx = alongZ ? H.porchDepth / 2 : pw / 2;
      const hz = alongZ ? pw / 2 : H.porchDepth / 2;
      const pg = this.range(px - hx, pz - hz, px + hx, pz + hz);
      this.solid(box3(px - hx, pg.min - H.bury, pz - hz, px + hx, gr.max + H.porchHeight, pz + hz), 'wood', { tag: 'porch', group: g, key: `${name}:porch` });
    }
    for (let j = 0; j < H.courses; j++) {
      const l = w + H.eaveLong - H.shrinkLong * j;
      const b = (d + H.eaveDeep) * (1 - j * H.shrinkDeep);
      const cx = alongZ ? b : l;
      const cz = alongZ ? l : b;
      this.solid(box3(x - cx / 2, top + H.course * j, z - cz / 2, x + cx / 2, top + H.course * (j + 1), z + cz / 2), 'roof', { tag: 'village-roof', group: g, key: `${name}:roof${j}` });
    }
    const check: BuildingCheck = { name, group: g, body: body.box };
    this.out.checks.buildings.push(check);
    // the footprint + eaves + 1.5 m: no trunk, no undergrowth, no grass zone
    const e = 0.85 + 1.5;
    this.clear(x0 - e, z0 - e, x0 + sx + e, z0 + sz + e);
    return check;
  }

  /** The top course of a house (for an archer's post): its centre at the top. */
  ridge(b: BuildingCheck): { x: number; y: number; z: number } {
    const top = this.out.solids.filter((s) => s.group === b.group && s.tag === 'village-roof').reduce((m, s) => (s.box.max.y > m.box.max.y ? s : m));
    return { x: (top.box.min.x + top.box.max.x) / 2, y: top.box.max.y, z: (top.box.min.z + top.box.max.z) / 2 };
  }

  /** A plank deck from (x0, z0) to (x1, z1) (axis-aligned: travel along x or z), `width` across, top rising y0 → y1. */
  deck(name: string, x0: number, z0: number, x1: number, z1: number, width: number, top: number, tag = 'bridge'): SolidSpec {
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const b = alongX ? box3(Math.min(x0, x1), top - 0.32, (z0 + z1) / 2 - width / 2, Math.max(x0, x1), top, (z0 + z1) / 2 + width / 2) : box3((x0 + x1) / 2 - width / 2, top - 0.32, Math.min(z0, z1), (x0 + x1) / 2 + width / 2, top, Math.max(z0, z1));
    this.clear(b.min.x - 1, b.min.z - 1, b.max.x + 1, b.max.z + 1, { undergrowth: true, trees: true, zones: true });
    const s = this.solid(b, 'wood', { tag, key: name });
    if (tag === 'bridge') this.out.checks.bridges.push({ name, box: s.box, axis: alongX ? 'x' : 'z' });
    return s;
  }
}

/** THE FALLEN BRIDGE's FIRST SPAN at a slot gorge's lip (the lead's ruling 2026-12-19: "the entry deck is flat to its lip,
 *  at both gorges" — the terrain's 2 m grid curves the lip down ≈ 1 m before it, and a sprint into the lip's last 1.5 m left
 *  the ground early and met the face in the air at ≈ 54°: a wall slide, not a run). A plank deck slab (`bridge-span`: World Art keeps `broken-bridge` for the snapped stubs alone — it drives their ends,
 *  post lookup and rope direction) over `z0…z1` between the two
 *  faces' runnable sides (inset 0.05 m: no plane shared with a face), its top `lift` over the deck: at the ENTRY the whole
 *  deck at + 0.01 (a run begun on the deck starts on the slab and crosses no edge — an edge under a run, 3 cm or 1 cm, ended runs that met it
 *  in gorgeStarts' face-start cells — and 1 cm
 *  keeps it off the terrain's plane: the deck's ground is level in places right to the lip); at the FAR lip + 0.03, the kit's
 *  offset (the far deck is level from its lip on leg 4). The gorge tests assert the terrain never reaches a piece's top.
 *  `around`: an existing stub's x-range to leave out (the slab becomes two strips beside it). Under it a STONE ABUTMENT closes
 *  the underside down into the pit's floor (inset 0.05–0.1 on every side, its top 0.04 into the slab: no shared plane) — no
 *  hollow and no new ledge over the pit (the overhang stays the broken stub's). */
export function fallenSpan(
  P: { solid: (b: Box3, m: SolidMaterial, o?: { tag?: string; key?: string }) => unknown },
  o: { x0: number; x1: number; z0: number; z1: number; y: number; floor: number; key: string; around?: { x0: number; x1: number }; lift?: number; abut?: { z0: number; z1: number } },
): { slab: Box3; pieces: Box3[]; abutment: Box3 } {
  const top = o.y + (o.lift ?? 0);
  const x0 = o.x0 + 0.05;
  const x1 = o.x1 - 0.05;
  const slab = box3(x0, top - 0.47, o.z0, x1, top, o.z1);
  const pieces = o.around
    ? [box3(x0, top - 0.47, o.z0, o.around.x0, top, o.z1), box3(o.around.x1, top - 0.47, o.z0, x1, top, o.z1)].filter((b) => b.max.x - b.min.x > 0.05)
    : [slab];
  pieces.forEach((b, i) => P.solid(b, 'wood', { tag: 'bridge-span', key: `gorge-span-${o.key}${pieces.length > 1 ? `-${i}` : ''}` }));
  const az = o.abut ?? { z0: o.z0, z1: o.z1 };
  const abutment = box3(o.x0 + 0.1, o.floor - 0.5, az.z0 + 0.05, o.x1 - 0.1, top - 0.43, az.z1 - 0.05);
  P.solid(abutment, 'stone', { tag: 'bridge-abutment', key: `gorge-abutment-${o.key}` });
  return { slab, pieces, abutment };
}
