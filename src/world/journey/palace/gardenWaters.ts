// THE GARDEN's RUNNING WATER IS ONE WATER (the user, 24 Dec: "Coi pond has strange collision with the river, we should fix this"): summer's stream with its koi basin and the river's second arm with its end
// pool have one outline, one surface and one bed. The ground is cut by it and the water is drawn by it; nobody lays the four pieces over one another again. (The frozen lake is ground, and spring's
// small lake in the north touches none of them.) Every measure comes from `gardenPlan.ts`, in metres as built.
import { GARDEN_PLAN, type P2, type Rect } from './gardenPlan';

/** where the stream comes into the river's arm: on the arm's middle line */
const MOUTH: P2 = [72, 862];
/** how softly two pieces run into one another: their banks meet in a curve about so wide, in m */
const BLEND = 2.4;
/** how far around a pool the water comes to rest, in m */
const CALM = 3;

/** a course without corners: every corner cut twice over, its two ends kept */
function rounded(line: readonly P2[]): P2[] {
  let out: P2[] = line.map(([x, z]) => [x, z]);
  for (let n = 0; n < 3; n++) {
    const next: P2[] = [out[0]];
    for (let i = 0; i + 1 < out.length; i++) {
      const [ax, az] = out[i], [bx, bz] = out[i + 1];
      if (i > 0) next.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25]);
      if (i + 2 < out.length) next.push([ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
    }
    next.push(out[out.length - 1]);
    out = next;
  }
  return out;
}
const STREAM = rounded([...GARDEN_PLAN.stream.line, MOUTH]), ARM = rounded(GARDEN_PLAN.border.line);

function toCourse(line: readonly P2[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i], dx = line[i + 1][0] - ax, dz = line[i + 1][1] - az, t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return best;
}
/** about how far outside an oval a point lies; inside it less than nothing */
function toOval(q: { x: number; z: number; rx: number; rz: number }, x: number, z: number): number {
  const u = (x - q.x) / q.rx, v = (z - q.z) / q.rz, k = Math.hypot(u, v);
  return k < 1e-6 ? -Math.min(q.rx, q.rz) : (k * (k - 1)) / Math.hypot(u / q.rx, v / q.rz);
}
const joined = (a: number, b: number): number => {
  const h = Math.max(0, BLEND - Math.abs(a - b));
  return Math.min(a, b) - (h * h) / (4 * BLEND);
};

/** HOW FAR A POINT LIES FROM THE BANK, in m: less than nothing in the water, more on land. One rounded line round stream, basin, arm and end pool */
export function waterEdge(x: number, z: number): number {
  const { stream: S, border: B } = GARDEN_PLAN;
  return joined(joined(toCourse(STREAM, x, z) - S.wide / 2, toOval(S.basin, x, z)), joined(toCourse(ARM, x, z) - B.wide / 2, toOval(B.pool, x, z)));
}
/** HOW CALM THE WATER IS: 1 in the koi basin and in the end pool, 0 where it flows, and softly from one to the other */
export function waterCalm(x: number, z: number): number {
  const d = Math.min(toOval(GARDEN_PLAN.stream.basin, x, z), toOval(GARDEN_PLAN.border.pool, x, z)), t = Math.min(1, Math.max(0, 1 - d / CALM));
  return t * t * (3 - 2 * t);
}
/** all of it lies in here, its banks too */
export const WATER_BOX: Rect = { x0: 40, z0: 833, x1: 112, z1: 868 };
