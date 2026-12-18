// Parametric fort: climbable walls with a gate and lintel, corner towers with roofs, wall-walks, a roofed gallery,
// a flat courtyard arena, the Fort record, its 'fortInterior' / 'shadow' zones and the shogun spawn.
// The caller flattens the terrain first (see `fortPadRect`): the whole footprint + margin must sit at `groundY`.
import type { Fort } from '../core/contract';
import { box3, type Box3 } from '../core/math';
import type { LevelBuilder } from './builder';
import { VINE_WIDTH, vinedBlock, type Side } from './structures';
import { rectXZ, type RectXZ } from './terrain';

export interface FortOpts {
  id: number;
  name: string;
  centre: { x: number; z: number };
  /** Facing; only 0 (axis-aligned) is supported — sides are named by `gate`. */
  yaw?: 0;
  /** Outer size (x, z) in meters. */
  size: { x: number; z: number };
  /** Flat ground height of the courtyard. */
  groundY: number;
  wallHeight: number;
  wallThickness?: number;
  /** Corner towers (size, extra height above the wall). */
  towers?: { size: number; extra: number } | false;
  /**
   * Tower roofs: 'walkable' (default) = a 0.4 m slab inset 1 m from every face, leaving a 1 m walkway round the tower top
   * that a climber mantles onto (then steps onto the roof); 'eaves' = a 0.6 m slab overhanging every face by 0.6 m (its
   * top is out of reach from the tower face — the rooftop rules reject it).
   */
  towerRoof?: 'eaves' | 'walkable';
  /**
   * SHEER walls: dressed stone that cannot be climbed (the declared vine routes are the only way up from outside). Default:
   * rough, climbable stone.
   */
  sheer?: boolean;
  /** Gate side, width and height. */
  gate: { side: Side; width?: number; height?: number };
  /** Inner wall-walks on these sides (top 1.1 m below the wall top: the wall becomes a parapet). */
  wallWalks?: Side[];
  /** Roofed gallery along the inside of this side (pillars + roof, 'shadow' underneath). */
  gallery?: Side;
  /** Shogun spawn: actor id, group id, facing yaw. */
  boss: { id: number; groupId: number; yaw: number };
  /**
   * Designed vine routes: ONE flush vine strand (VINE_WIDTH) up the middle of a tower's outer face — the only way up
   * that sheer plaster face. Towers without one are not climbable at all.
   */
  towerVines?: { corner: ['x0' | 'x1', 'z0' | 'z1']; side: Side; /** Along the face (z for ±x faces, x for ±z): default mid-face. */ at?: number }[];
  /** Extra entrance boxes (e.g. a roof hatch) beyond the gate and wall tops. */
  extraEntrances?: Box3[];
}

/** Rectangle the terrain must be flat over (footprint + towers + margin). */
export function fortPadRect(o: FortOpts, margin = 8): RectXZ {
  const tw = o.towers === false ? 0 : (o.towers?.size ?? 6) / 2 + 0.6;
  const m = margin + tw;
  return rectXZ(o.centre.x - o.size.x / 2 - m, o.centre.z - o.size.z / 2 - m, o.centre.x + o.size.x / 2 + m, o.centre.z + o.size.z / 2 + m);
}

export interface FortResult {
  fort: Fort;
  /** Outer wall rectangle. */
  outer: RectXZ;
  /** Courtyard (inside the walls). */
  inner: RectXZ;
  /** Centre of the gate opening on the outside face. */
  gateOutside: { x: number; z: number };
  wallTop: number;
}

export function fort(b: LevelBuilder, o: FortOpts): FortResult {
  const t = o.wallThickness ?? 1.5;
  const g = o.groundY;
  const H = g + o.wallHeight;
  const sink = 0.6;
  const x0 = o.centre.x - o.size.x / 2;
  const x1 = o.centre.x + o.size.x / 2;
  const z0 = o.centre.z - o.size.z / 2;
  const z1 = o.centre.z + o.size.z / 2;
  const grp = o.id;
  const firstSolid = b.solids.length;
  const wallOpts = { tag: 'fort-wall', climbable: !o.sheer, group: grp } as const;
  const gw = o.gate.width ?? 4.5;
  const gh = o.gate.height ?? 4.2;

  // --- walls (the gate side is split around the opening, with a lintel above it)
  const sideRect: Record<Side, RectXZ> = {
    '-z': rectXZ(x0, z0, x1, z0 + t),
    '+z': rectXZ(x0, z1 - t, x1, z1),
    '-x': rectXZ(x0, z0 + t, x0 + t, z1 - t),
    '+x': rectXZ(x1 - t, z0 + t, x1, z1 - t),
  };
  let gateBox: Box3 = box3(0, 0, 0, 0, 0, 0);
  let gateOutside = { x: o.centre.x, z: z0 };
  for (const side of ['-z', '+z', '-x', '+x'] as Side[]) {
    const r = sideRect[side];
    if (side !== o.gate.side) {
      b.solid(box3(r.x0, g - sink, r.z0, r.x1, H, r.z1), 'stone', wallOpts);
      continue;
    }
    const alongX = side === '-z' || side === '+z';
    const mid = alongX ? o.centre.x : o.centre.z;
    const a = [mid - gw / 2, mid + gw / 2];
    const parts: RectXZ[] = alongX ? [rectXZ(r.x0, r.z0, a[0], r.z1), rectXZ(a[1], r.z0, r.x1, r.z1)] : [rectXZ(r.x0, r.z0, r.x1, a[0]), rectXZ(r.x0, a[1], r.x1, r.z1)];
    for (const p of parts) b.solid(box3(p.x0, g - sink, p.z0, p.x1, H, p.z1), 'stone', wallOpts);
    const op = alongX ? rectXZ(a[0], r.z0, a[1], r.z1) : rectXZ(r.x0, a[0], r.x1, a[1]);
    b.solid(box3(op.x0, g + gh, op.z0, op.x1, H, op.z1), 'wood', { tag: 'gate', group: grp });
    gateBox = box3(op.x0, g, op.z0, op.x1, g + gh, op.z1);
    // gatehouse roof over the wall top, overhanging both faces
    const ov = 1.4;
    const roof = alongX ? box3(a[0] - 1.5, H, r.z0 - ov, a[1] + 1.5, H + 0.5, r.z1 + ov) : box3(r.x0 - ov, H, a[0] - 1.5, r.x1 + ov, H + 0.5, a[1] + 1.5);
    b.solid(roof, 'roof', { tag: 'roof', group: grp });
    b.zone('shadow', box3(roof.min.x, g - 0.3, roof.min.z, roof.max.x, g + gh, roof.max.z), 'gate');
    gateOutside =
      side === '-z' ? { x: mid, z: z0 } : side === '+z' ? { x: mid, z: z1 } : side === '-x' ? { x: x0, z: mid } : { x: x1, z: mid };
  }

  // --- corner towers (centred on the corners) with roofs
  const towers = o.towers === false ? null : (o.towers ?? { size: 6, extra: 4 });
  if (towers) {
    const h = towers.size / 2;
    for (const [cx, cz] of [
      [x0, z0],
      [x1, z0],
      [x0, z1],
      [x1, z1],
    ]) {
      const tr = rectXZ(cx - h, cz - h, cx + h, cz + h);
      // plaster towers are sheer (NOT climbable); a declared route gets ONE flush vine strand up the middle of an outer
      // face (the tower is partitioned so the strand IS the face there: nothing projects, the climb ends at the top)
      const top = H + towers.extra;
      const key = [cx === x0 ? 'x0' : 'x1', cz === z0 ? 'z0' : 'z1'].join();
      const vines = (o.towerVines ?? [])
        .filter((v) => v.corner.join() === key)
        .map((v) => {
          const mid = v.at ?? (v.side === '-x' || v.side === '+x' ? cz : cx);
          return { side: v.side, a0: mid - VINE_WIDTH / 2, a1: mid + VINE_WIDTH / 2 };
        });
      vinedBlock(b, tr, top, 'plaster', { tag: 'tower', climbable: false, group: grp }, vines);
      if (o.towerRoof !== 'eaves') b.solid(box3(tr.x0 + 1, top, tr.z0 + 1, tr.x1 - 1, top + 0.4, tr.z1 - 1), 'roof', { tag: 'roof', group: grp });
      else b.solid(box3(tr.x0 - 0.6, top, tr.z0 - 0.6, tr.x1 + 0.6, top + 0.6, tr.z1 + 0.6), 'roof', { tag: 'roof', group: grp });
    }
  }
  const tIn = towers ? towers.size / 2 + 1 : 0; // keep inner structures clear of towers + their roofs

  // --- wall-walks: a ledge along the inside face, top 1.1 m below the wall top
  for (const side of o.wallWalks ?? []) {
    const wy = H - 1.1;
    const d = 2;
    const r =
      side === '-z'
        ? rectXZ(x0 + tIn, z0 + t, x1 - tIn, z0 + t + d)
        : side === '+z'
          ? rectXZ(x0 + tIn, z1 - t - d, x1 - tIn, z1 - t)
          : side === '-x'
            ? rectXZ(x0 + t, z0 + tIn, x0 + t + d, z1 - tIn)
            : rectXZ(x1 - t - d, z0 + tIn, x1 - t, z1 - tIn);
    b.solid(box3(r.x0, wy - 0.35, r.z0, r.x1, wy, r.z1), 'wood', { tag: 'ledge', group: grp });
  }

  // --- roofed gallery: pillars + roof slab along one inside wall, shadow underneath
  if (o.gallery) {
    const depth = 4;
    const roofY = g + 4.6;
    const s = o.gallery;
    const span = s === '-z' || s === '+z' ? [x0 + tIn + 0.9, x1 - tIn - 0.9] : [z0 + tIn + 0.9, z1 - tIn - 0.9];
    const inner = s === '-z' ? z0 + t : s === '+z' ? z1 - t : s === '-x' ? x0 + t : x1 - t;
    const dir = s === '-z' || s === '-x' ? 1 : -1;
    const front = inner + dir * depth;
    const rr = s === '-z' || s === '+z' ? rectXZ(span[0], Math.min(inner, front), span[1], Math.max(inner, front)) : rectXZ(Math.min(inner, front), span[0], Math.max(inner, front), span[1]);
    b.solid(box3(rr.x0, roofY, rr.z0, rr.x1, roofY + 0.45, rr.z1), 'roof', { tag: 'roof', group: grp });
    const n = Math.max(2, Math.round((span[1] - span[0]) / 6));
    for (let i = 0; i <= n; i++) {
      const a = span[0] + 0.3 + ((span[1] - span[0] - 0.6) * i) / n;
      const p = s === '-z' || s === '+z' ? rectXZ(a - 0.3, front - dir * 0.6 - 0.3, a + 0.3, front - dir * 0.6 + 0.3) : rectXZ(front - dir * 0.6 - 0.3, a - 0.3, front - dir * 0.6 + 0.3, a + 0.3);
      b.grounded(p, roofY, 'wood', { tag: 'pillar', group: grp, shape: 'cylinder' });
    }
    b.zone('shadow', box3(rr.x0, g - 0.3, rr.z0, rr.x1, roofY, rr.z1), `fort-${o.id}-gallery`);
  }

  // --- courtyard, zones, boss
  const inner = rectXZ(x0 + t, z0 + t, x1 - t, z1 - t);
  const courtyard = box3(inner.x0, g - 0.5, inner.z0, inner.x1, H + 4, inner.z1);
  b.zone('fortInterior', courtyard, `fort-${o.id}`);
  const boss = b.shogun(o.boss.id, o.boss.groupId, o.id, o.centre.x, o.centre.z, o.boss.yaw);

  // --- entrances: the gate opening, and the wall tops between the towers
  const entrances: Box3[] = [gateBox];
  const e = 0.05;
  const wt = (r: RectXZ, alongX: boolean): Box3 =>
    alongX ? box3(r.x0 + tIn, H + e, r.z0, r.x1 - tIn, H + 2, r.z1) : box3(r.x0, H + e, r.z0 + tIn - t, r.x1, H + 2, r.z1 - tIn + t);
  for (const side of ['-z', '+z', '-x', '+x'] as Side[]) {
    if (side === o.gate.side) continue;
    entrances.push(wt(sideRect[side], side === '-z' || side === '+z'));
  }
  entrances.push(...(o.extraEntrances ?? []));

  // bounds = union of the courtyard and every solid this fort emitted
  const bounds = box3(courtyard.min.x, courtyard.min.y, courtyard.min.z, courtyard.max.x, courtyard.max.y, courtyard.max.z);
  for (const s of b.solids.slice(firstSolid)) {
    for (const k of ['x', 'y', 'z'] as const) {
      bounds.min[k] = Math.min(bounds.min[k], s.box.min[k]);
      bounds.max[k] = Math.max(bounds.max[k], s.box.max[k]);
    }
  }
  // the door box (Fort.gate): exactly the gate opening — full width, threshold to lintel, the wall's thickness
  const f: Fort = { id: o.id, name: o.name, bounds, courtyard, entrances, bossSpawnId: boss.id, gate: box3(gateBox.min.x, gateBox.min.y, gateBox.min.z, gateBox.max.x, gateBox.max.y, gateBox.max.z) };
  b.forts.push(f);
  return { fort: f, outer: rectXZ(x0, z0, x1, z1), inner, gateOutside, wallTop: H };
}
