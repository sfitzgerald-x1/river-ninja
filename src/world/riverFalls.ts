// A RIVER IS SPLIT AT ITS FALLS: no water surface interpolates down a fall's face (the motor would swim or water-jump up
// it, and the renderer would draw a sloping sheet). A course record whose surface drops more steeply than `maxSlopeDeg`
// between two points is cut there: the upper REACH ends its half width before the lip (its round end cap — core clamps
// to the end points — reaching the lip, never past it), the lower reach starts at the foot in the pool, and one
// `Fall` record { lip, foot, dir, halfWidth, drop } describes the face. Consecutive steep segments are one fall.
import type { Fall, River } from '../core/contract';

export interface SplitRiver {
  reaches: River[];
  falls: Fall[];
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** The point at arc length `s` along points[from..] (forward) / points[..to] (backward), with its interpolated width and
 *  surface. */
function along(river: River, i0: number, i1: number, s: number): { x: number; y: number; w: number; sy: number; seg: number } {
  // walk from index i0 toward i1 (either direction) by s metres
  const step = i1 >= i0 ? 1 : -1;
  let left = s;
  for (let i = i0; i !== i1; i += step) {
    const a = river.points[i];
    const b = river.points[i + step];
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (left <= L || i + step === i1) {
      const t = L > 0 ? Math.min(1, left / L) : 0;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        w: river.widths[i] + (river.widths[i + step] - river.widths[i]) * t,
        sy: river.surfaceY[i] + (river.surfaceY[i + step] - river.surfaceY[i]) * t,
        seg: i,
      };
    }
    left -= L;
  }
  const p = river.points[i1];
  return { x: p.x, y: p.y, w: river.widths[i1], sy: river.surfaceY[i1], seg: i1 };
}

/**
 * Split `river` (points in flow order, surfaces never rising) at every run of segments steeper than `maxSlopeDeg`.
 * The reach above a fall is trimmed by its half width so its round end cap stops at the lip.
 */
export function splitAtFalls(river: River, maxSlopeDeg = 10): SplitRiver {
  const n = river.points.length;
  const steep: boolean[] = [];
  for (let k = 1; k < n; k++) {
    const a = river.points[k - 1];
    const b = river.points[k];
    const run = Math.hypot(b.x - a.x, b.y - a.y);
    const drop = river.surfaceY[k - 1] - river.surfaceY[k];
    steep.push((Math.atan2(Math.abs(drop), run) * 180) / Math.PI > maxSlopeDeg);
  }
  // runs of steep segments → [lipIndex, footIndex]
  const runs: [number, number][] = [];
  for (let k = 0; k < steep.length; k++) {
    if (!steep[k]) continue;
    let e = k;
    while (e + 1 < steep.length && steep[e + 1]) e++;
    runs.push([k, e + 1]);
    k = e;
  }
  if (!runs.length) return { reaches: [river], falls: [] };
  const reaches: River[] = [];
  const falls: Fall[] = [];
  let start = 0; // index where the current reach starts
  let startTrim = 0; // metres trimmed off its start
  const emit = (i0: number, trim0: number, i1: number, trim1: number) => {
    const pts: { x: number; y: number }[] = [];
    const widths: number[] = [];
    const surf: number[] = [];
    const a = trim0 > 0 ? along(river, i0, i1, trim0) : null;
    const b = trim1 > 0 ? along(river, i1, i0, trim1) : null;
    // the points strictly between the trimmed start (on segment a.seg → a.seg + 1) and the trimmed end (on segment
    // b.seg − 1 → b.seg, walked back from i1)
    const from = a ? a.seg + 1 : i0;
    if (a) {
      pts.push({ x: r3(a.x), y: r3(a.y) });
      widths.push(r3(a.w));
      surf.push(r3(a.sy));
    }
    for (let i = from; i <= (b ? b.seg - 1 : i1); i++) {
      pts.push(river.points[i]);
      widths.push(river.widths[i]);
      surf.push(river.surfaceY[i]);
    }
    if (b) {
      pts.push({ x: r3(b.x), y: r3(b.y) });
      widths.push(r3(b.w));
      surf.push(r3(b.sy));
    }
    if (pts.length >= 2) reaches.push({ points: pts, widths, surfaceY: surf, flow: river.flow });
  };
  for (const [lipI, footI] of runs) {
    const lip = river.points[lipI];
    const foot = river.points[footI];
    const hwU = river.widths[lipI] / 2;
    const hwL = river.widths[footI] / 2;
    emit(start, startTrim, lipI, hwU);
    const dx = foot.x - lip.x;
    const dz = foot.y - lip.y;
    const L = Math.hypot(dx, dz) || 1;
    falls.push({
      lip: { x: lip.x, y: river.surfaceY[lipI], z: lip.y },
      foot: { x: foot.x, y: river.surfaceY[footI], z: foot.y },
      dir: { x: r3(dx / L), z: r3(dz / L) },
      halfWidth: r3(Math.min(hwU, hwL)),
      drop: r3(river.surfaceY[lipI] - river.surfaceY[footI]),
    });
    // the pool's reach starts AT the foot: its round cap reaches back over the face's foot, where the ground stands far
    // above its surface (no water there), and the pool keeps its surface right up to the face
    start = footI;
    startTrim = 0;
    void hwL;
  }
  emit(start, startTrim, n - 1, 0);
  return { reaches, falls };
}
