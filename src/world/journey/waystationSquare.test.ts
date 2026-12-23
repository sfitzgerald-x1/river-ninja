// THE WAYSTATION SQUARE's PROPS (./waystationSquare.ts), on their own: what is placed, where, and what it keeps clear of.
// Distances are from each piece's whole footprint, not from its centre.
import { describe, expect, it } from 'vitest';
import { terrainFromFn } from '../../core/terrain';
import { DECOR_SIZE } from '../metrics';
import { Parts } from './kit';
import { addWaystationSquareProps } from './waystationSquare';
import { addWaystationHouses } from './waystationVillage';

type XZ = [number, number];
interface Rect { x0: number; z0: number; x1: number; z1: number }
interface Piece extends Rect { name: string; tag?: string }

const FIRE: XZ = [48.5, 384.5];
const PATROL: XZ[] = [[50, 392], [58, 393]];
const SEATED: XZ[] = [[45.5, 392.3]];
const ROAD: XZ[] = [[46, 364], [49, 372], [54, 382], [58, 392]];
const ROAD_HALF = 1.8;
/** the washing as drawn: a 3.2 m beam, the cloth ≈ 0.1 m to each side (render/world/hamlet.ts `washing`) */
const RACK = { half: 1.6, thick: 0.1 };

const parts = (fn: (x: number, z: number) => number = () => 43.5) => new Parts(terrainFromFn(20, 350, 2, 31, 31, fn), 3, 1);
function build(fn?: (x: number, z: number) => number): Parts {
  const P = parts(fn);
  addWaystationSquareProps(P, (x, z) => P.hf.height(x, z));
  return P;
}

const around = (x: number, z: number, hx: number, hz: number): Rect => ({ x0: x - hx, z0: z - hz, x1: x + hx, z1: z + hz });
function pieces(P: Parts): Piece[] {
  const solids = P.out.solids.map(({ box: b, tag }) => ({ name: `${tag} (${b.min.x}, ${b.min.z})`, tag, x0: b.min.x, z0: b.min.z, x1: b.max.x, z1: b.max.z }));
  const decor = P.out.decor.map((d) => {
    const c = Math.abs(Math.cos(d.yaw));
    const s = Math.abs(Math.sin(d.yaw));
    const r = (DECOR_SIZE[d.kind].w / 2) * d.scale;
    const [hx, hz] = d.kind === 'fence' ? [RACK.half * c + RACK.thick * s, RACK.half * s + RACK.thick * c] : [r, r];
    return { name: `${d.tag} (${d.pos.x}, ${d.pos.z})`, tag: d.tag, ...around(d.pos.x, d.pos.z, hx, hz) };
  });
  return [...solids, ...decor];
}

const toPoint = (r: Rect, [x, z]: XZ) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
/** from a footprint to a line of points, sampled every ≤ 1 cm */
function toLine(r: Rect, pts: XZ[]): number {
  let d = toPoint(r, pts[0]);
  for (let k = 1; k < pts.length; k++) {
    const [[ax, az], [bx, bz]] = [pts[k - 1], pts[k]];
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.01);
    for (let i = 1; i <= n; i++) d = Math.min(d, toPoint(r, [ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n]));
  }
  return d;
}
const overlap = (a: Rect, b: Rect) => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
const tooNear = (ps: Piece[], limit: number, dist: (p: Piece) => number) => ps.filter((p) => dist(p) < limit).map((p) => `${p.name}: ${dist(p).toFixed(2)} m (≥ ${limit})`);

const P = build();
const all = pieces(P);
const props = all.filter((p) => p.tag !== 'seat');
const solids = (tag: string) => P.out.solids.filter((s) => s.tag === tag);
const size = (s: Parts['out']['solids'][number]) => ({ x: s.box.max.x - s.box.min.x, z: s.box.max.z - s.box.min.z, top: s.box.max.y - 43.5 });
const mid = (s: Parts['out']['solids'][number]): XZ => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];
const off = ([x, z]: XZ, [ax, az]: XZ) => Math.hypot(x - ax, z - az);

describe('the Waystation square: what is placed', () => {
  it('nothing but the listed pieces', () => {
    const count: Record<string, number> = {};
    for (const p of all) count[p.tag ?? '-'] = (count[p.tag ?? '-'] ?? 0) + 1;
    expect(count).toEqual({ seat: 4, 'waystation-firewood': 1, 'waystation-cart': 1, crate: 2, barrel: 1, laundry: 2, 'village-lamp': 1, 'waystation-basket': 2, 'waystation-jar': 2 });
  });

  it('four wooden seat logs on the 2.1 m ring, each along the axis nearest to its tangent', () => {
    const seats = solids('seat');
    expect(seats).toHaveLength(4);
    [35, 130, 215, 310].forEach((deg, i) => {
      const a = (deg * Math.PI) / 180;
      const s = seats[i];
      const q = size(s);
      expect(s.material).toBe('wood');
      expect(off(mid(s), [FIRE[0] + 2.1 * Math.cos(a), FIRE[1] + 2.1 * Math.sin(a)]), `seat ${deg}°`).toBeLessThan(0.002);
      expect(Math.max(q.x, q.z)).toBeCloseTo(1.15, 2);
      expect(Math.min(q.x, q.z)).toBeCloseTo(0.42, 2);
      expect(q.top).toBeCloseTo(0.4, 2);
      // the tangent is (−sin, cos): the long side takes its greater part
      expect(q.x > q.z, `seat ${deg}°: long along x`).toBe(Math.abs(Math.sin(a)) > Math.abs(Math.cos(a)));
    });
  });

  it('the firewood and the handcart: wood, their sizes and places', () => {
    for (const [tag, at, long, deep] of [['waystation-firewood', [41.5, 388.2], 1.8, 0.8], ['waystation-cart', [54.8, 376.8], 2.2, 1.2]] as [string, XZ, number, number][]) {
      const [s] = solids(tag);
      const q = size(s);
      expect(s.material).toBe('wood');
      expect(off(mid(s), at), tag).toBeLessThan(0.002);
      expect(Math.max(q.x, q.z)).toBeCloseTo(long, 2);
      expect(Math.min(q.x, q.z)).toBeCloseTo(deep, 2);
      expect(q.top).toBeCloseTo(1.05, 2);
    }
  });

  it('a crate and the round barrel by the storehouse, a crate by the woods-store', () => {
    const near = (at: XZ) => [...solids('crate'), ...solids('barrel')].filter((s) => off(mid(s), at) <= 1).map((s) => s.tag);
    expect(near([41.7, 392.8])).toEqual(['crate', 'barrel']);
    expect(near([56.6, 383.6])).toEqual(['crate']);
    expect(solids('barrel')[0].shape).toBe('cylinder');
  });

  it('the racks, the lantern, the baskets and jars', () => {
    const at = (kind: string) => P.out.decor.filter((d) => d.kind === kind).map((d) => [d.pos.x, d.pos.z]);
    expect(at('fence')).toEqual([[37.5, 368], [44.8, 396.5]]);
    expect(at('stoneLantern')).toEqual([[53.5, 388]]);
    expect(at('rock')).toEqual([[43.8, 375.5], [41.7, 389.6], [54.6, 367.5], [47.5, 393.5]]);
    for (const d of P.out.decor.filter((q) => q.kind === 'rock')) expect(d.scale).toBe(0.34);
  });
});

describe('the Waystation square: what is kept clear', () => {
  it('every piece but the seats is ≥ 4.0 m from the campfire', () => {
    expect(tooNear(props, 4.0, (p) => toPoint(p, FIRE))).toEqual([]);
  });
  it("every piece but the seats is ≥ 1.0 m from K2's patrol and its seated blade", () => {
    expect(tooNear(props, 1.0, (p) => toLine(p, PATROL))).toEqual([]);
    expect(tooNear(props, 1.0, (p) => toLine(p, SEATED))).toEqual([]);
  });
  it('every piece, the seats too, is off waystation-road', () => {
    expect(tooNear(all, ROAD_HALF, (p) => toLine(p, ROAD))).toEqual([]);
  });
  it('the control: a 0.8 m crate at (56.6, 383.6) itself, or the cart parked across, stands on the road', () => {
    expect(toLine(around(56.6, 383.6, 0.4, 0.4), ROAD)).toBeLessThan(ROAD_HALF);
    expect(toLine(around(54.8, 376.8, 1.1, 0.6), ROAD)).toBeLessThan(ROAD_HALF);
  });

  it('no piece stands in another', () => {
    const hits = all.flatMap((a, i) => all.slice(i + 1).filter((b) => overlap(a, b)).map((b) => `${a.name} in ${b.name}`));
    expect(hits).toEqual([]);
  });

  it("no piece stands in the walls or porch of the seven houses", () => {
    // (four as leg3.ts builds them, three as waystationVillage.ts does)
    const H = parts();
    H.house('tea house', 'teahouse', 38, 377, 12, 8, 3.7, '+x');
    H.house('storehouse', 'storehouse', 38, 390.5, 7, 6, 4.2, '+x');
    H.house('cottage A', 'farm-thatch', 59, 368.7, 6, 5, 3.65, '-x');
    H.house('cottage B', 'farm-tile', 32.6, 369.3, 5, 6, 3.65, '+x');
    addWaystationHouses(H);
    const walls = pieces(H).filter((p) => p.tag !== 'village-roof' && p.tag !== 'village-front');
    expect(walls).toHaveLength(11); // seven bodies, four porches (the storehouse, the woods-store and the west shed have none)
    expect(all.flatMap((a) => walls.filter((w) => overlap(a, w)).map((w) => `${a.name} in ${w.name}`))).toEqual([]);
  });
});

describe('the Waystation square: on the ground', () => {
  it('on a slope no solid floats or sinks, and every decor piece stands at grade', () => {
    const slope = (x: number, z: number) => 43.5 + 0.06 * (x - 48) - 0.04 * (z - 384);
    const S = build(slope);
    expect(S.out.solids).toHaveLength(P.out.solids.length);
    S.out.solids.forEach((s, i) => {
      const { min, max } = s.box;
      const g = [slope(min.x, min.z), slope(max.x, min.z), slope(min.x, max.z), slope(max.x, max.z)];
      expect(min.y, `${s.tag}: its foot`).toBeLessThan(Math.min(...g));
      expect(max.y - Math.max(...g), `${s.tag}: its height`).toBeCloseTo(size(P.out.solids[i]).top, 2);
    });
    for (const d of S.out.decor) expect(d.pos.y, d.tag).toBeCloseTo(slope(d.pos.x, d.pos.z), 2);
  });
});
