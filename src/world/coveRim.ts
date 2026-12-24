// THE ROCKY LIP ABOVE THE HOLLOW RONIN's CEMETERY COVE (x -16..-2, z 522..538, floor ~54.3 m): raises a natural 3 m rock rim
// (>= 66.5 m) along the north rim (x -18..4, z 542..544) and east rim (x 0..4, z 526..542) so the user's 7.5 m mausoleum sits safely
// below both rims, easing gently down into the bamboo valley floor on the far side (z 546..548, x 6..8, <= 35 deg, no thin blade).
// Raise-only, rim vertices only (H >= 60 m — cove floor untouched), decor & trunks lifted with the raised ground.
import type { LevelBuilder } from './builder';

export const COVE_RIM_ON = { on: true };
export const COVE_RIM = {
  top: 66.5,
  rough: 0.4,
  minRim: 60.0,
  north: { x0: -18, x1: 4, crest: [542, 544], mid: 546, toe: 548 },
  east: { z0: 526, z1: 542, crest: [0, 2, 4], mid: 6, toe: 8 },
} as const;

/** Declared to the ground validators (`ReliefInfo.declared`) whenever `applyCoveRim` moves vertices. */
export const COVE_RIM_FACES = {
  kind: 'cliff' as const,
  name: "the rocky lip above the Hollow Ronin's cemetery cove",
  rect: { x0: -22, x1: 10, z0: 524, z1: 550 },
};

export const COVE_RIM_LAST: { cells: number; maxUp: number } = { cells: 0, maxUp: 0 };

const rough = (x: number, z: number) => 0.5 + 0.5 * Math.sin(x * 1.13 + z * 0.47) * Math.sin(z * 0.89 - x * 0.61 + 0.5);

export function applyCoveRim(b: LevelBuilder, journey: boolean): number {
  Object.assign(COVE_RIM_LAST, { cells: 0, maxUp: 0 });
  if (!COVE_RIM_ON.on || !journey) return 0;
  const R = COVE_RIM, t = b.terrain, cs = t.cellSize, H = t.heights;
  const at = (x: number, z: number) => Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
  const want = new Map<number, number>();
  const set = (x: number, z: number, y: number) => {
    const i = at(x, z);
    if (H[i] < R.minRim) return;
    if (y > (want.get(i) ?? -Infinity)) want.set(i, y);
  };
  for (let x = R.north.x0; x <= R.north.x1; x += cs) {
    for (const z of R.north.crest) set(x, z, R.top + R.rough * rough(x, z));
    set(x, R.north.mid, 65.2 + 0.2 * rough(x, R.north.mid));
    set(x, R.north.toe, 64.2);
  }
  for (let z = R.east.z0; z <= R.east.z1; z += cs) {
    for (const x of R.east.crest) set(x, z, R.top + R.rough * rough(x, z));
    set(R.east.mid, z, 65.0 + 0.2 * rough(R.east.mid, z));
    set(R.east.toe, z, 63.9);
  }
  for (const z of [544]) set(R.east.mid, z, 65.0 + 0.2 * rough(R.east.mid, z));
  for (const z of [544, 546]) set(R.east.toe, z, 63.9);
  for (const x of R.east.crest) set(x, 524, 65.0);

  const up = new Map<number, number>();
  let n = 0, maxUp = 0;
  for (const [i, target] of want) {
    if (target <= H[i] + 0.01) continue;
    const dy = target - H[i];
    up.set(i, dy);
    H[i] = target;
    if (t.paint && target >= 66.0) t.paint[i] = 2;
    maxUp = Math.max(maxUp, dy);
    n++;
  }
  const rose = (x: number, z: number) => {
    const u = (x - t.originX) / cs, v = (z - t.originZ) / cs, c = Math.floor(u), r = Math.floor(v), [fx, fz] = [u - c, v - r];
    const g = (dc: number, dr: number) => up.get((r + dr) * t.cols + c + dc) ?? 0;
    return (g(0, 0) * (1 - fx) + g(1, 0) * fx) * (1 - fz) + (g(0, 1) * (1 - fx) + g(1, 1) * fx) * fz;
  };
  for (const d of b.decor) {
    const dy = rose(d.pos.x, d.pos.z);
    if (dy > 0) d.pos.y += dy;
  }
  for (const s of b.solids) {
    if (s.tag !== 'trunk' && !(s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'))) continue;
    const dy = rose((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2);
    if (dy > 0) { s.box.min.y += dy; s.box.max.y += dy; }
  }
  Object.assign(COVE_RIM_LAST, { cells: n, maxUp });
  return n;
}
