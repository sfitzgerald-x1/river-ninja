// THE ROCK FACE BY THE LANDING (the user: "Rock face because you have the imposing fortress wall right there"; the forest owner's
// line, 2026-12-22): on the gorge's far side a ridge of the gorge's own stone keeps him from walking straight off the bridge into
// the stables' yard or along the rim to the fortress. Two runs, 10 m from foot to foot, one shape:
//   the south face, centred on (58, 703) → (12, 684): its west end is open on purpose, the trail goes round it to the road;
//   along the gorge, on the very rim (no strip beside it), north to the fortress wall and closed on its face (z 749): its last
//   raised row lies inside the wall, so no notch opens between them.
// PROFILE, on the 2 m grid, the same from both sides: sheer to 83.2, on up at 53° (past the 50.7 he stands on), the last
// step to 89.3 at 60°: beside a cap stone the ground must be too steep half a pace uphill as well (`realStandable`'s lip rule: at 53°
// a strip 15 cm wide held him). Thicker than
// a Phase step in the open (6 m) as high as he gets from the landing — square through it: on the diagonal run every step from row
// to row takes a metre off (four raised rows left 4.8 m), so it has five, the fifth on the landing's side.
// ITS CREST: the ground's normal is level on the very line of any crest (central differences), so he would stand there: a row of
// slide-off CAP STONES (`Solid.slideTop`) lies along it, over the ground on both sides, and more fill the hollows where the two
// runs meet.
//
// ORDER: after the gorge (`newValley.ts`), before the stables (which take the houses off its line) and the hunt.
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { NORTH_LIFT, NORTH_LIFT_OF } from './northLift';
import type { StretchRecord } from './stretch';
import { VALLEY_GORGE, VALLEY_GORGE_OF } from './valleyGorge';

export const VALLEY_ROCK = {
  on: true,
  south: { from: [58, 703] as [number, number], to: [12, 684] as [number, number] },
  north: 750,
  profile: [83.2, 85.9, 89.3, 85.9, 83.2] as readonly number[],
  /** (`corner`: the hollows' stones, x z: found by a search over the shape for every place the real player could stand. The third number: so much lower than
   *  the others. With all of them at one height a body on four stones in their middle had no way off but onto a stone as high as its own: the long one's only other way was its north end, and there stands the fortress wall) */
  corner: [[56.25, 704.5], [56.25, 699.25, 0.03], [54, 698], [49.5, 702.25], [56.75, 705.5], [53, 699], [53, 701], [55, 703, 0.03]] as [x: number, z: number, lower?: number][],
  cap: { half: 0.725, y0: 82, y1: 89.7, z1: 748.25, tag: 'rock-face-cap' },
  /** no natural boulder within `far` m before the face stands higher than `up` m under its crest (`valleyHeights.test`'s rule, 1 m over the lead's 8.5) */
  clear: { up: 9.5, far: 55 },
};

export type ValleyRockRecord = { edited: number[]; removed: number[]; standing: string[]; caps: number[] };
export const VALLEY_ROCK_OF = new WeakMap<Level, ValleyRockRecord>();

/** the south face's first raised row on a column (its foot is the row before) */
export const rockRow = (x: number): number => {
  const { from, to } = VALLEY_ROCK.south;
  return 2 * Math.floor((to[1] + ((x - to[0]) * (from[1] - to[1])) / (from[0] - to[0]) - 5) / 2 + 0.5);
};

export function valleyRock(level: Level, rec?: StretchRecord): void {
  const R = VALLEY_ROCK;
  if (!R.on || !NORTH_LIFT_OF.has(level) || !VALLEY_GORGE_OF.has(level) || VALLEY_ROCK_OF.has(level)) return;
  const t = level.terrain;
  const cs = t.cellSize;
  const H = t.heights;
  const at = (x: number, z: number) => Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
  const rim = VALLEY_GORGE.west;
  const P = R.profile;
  const top = P.indexOf(Math.max(...P));
  const edited = new Set<number>();
  const up = (x: number, z: number, y: number) => {
    const i = at(x, z);
    if (H[i] < y) (H[i] = y), edited.add(i);
  };
  // (1) THE GROUND (raise only): the south face by its columns, the run along the gorge by its rows from the rim in
  const crest: [number, number][] = [];
  for (let x = R.south.to[0]; x <= rim; x += cs) {
    P.forEach((y, k) => up(x, rockRow(x) + k * cs, y));
    crest.push([x, rockRow(x) + top * cs]);
  }
  const inX = rim - (P.length - 1 - top) * cs;
  for (let z = rockRow(rim); z <= R.north; z += cs) P.forEach((y, k) => up(rim - (P.length - 1 - k) * cs, z, y));
  if (t.paint) {
    const hf = new Heightfield(t);
    for (const i of edited) for (const j of [i, i - 1, i + 1, i - t.cols, i + t.cols]) if (hf.slopeDeg(t.originX + (j % t.cols) * cs, t.originZ + Math.floor(j / t.cols) * cs) > 35) t.paint[j] = 2;
  }

  // (2) WHAT STOOD THERE: trunks, rocks and decor go; what is built is reported (the stables' step takes the houses on this line)
  const replaced = rec ? (rec.replaced ??= []) : [];
  const by = 'the rock face';
  const on = (x: number, z: number) => {
    const c = Math.floor((x - t.originX) / cs);
    const r = Math.floor((z - t.originZ) / cs);
    return [0, 1, t.cols, t.cols + 1].some((o) => edited.has(r * t.cols + c + o));
  };
  const removed: number[] = [];
  const standing: string[] = [];
  // (A BOULDER BEFORE THE FACE goes too, when its top would leave less than `clear.up` to the crest within `clear.far`: he stands on it. The lift
  // carries the valley's natural rocks up here; on seeds 6 and 11 one beside the road, at (-19, 82) and (-19, 80.5), left 7.2 and 8.8 m)
  const step = (s: Level['solids'][number]) =>
    s.material === 'rock' && (s.tag === undefined || s.tag === 'rock') && s.box.min.z >= NORTH_LIFT.z && s.box.max.y > P[top] - R.clear.up &&
    crest.some(([x, z]) => s.box.min.z < z && Math.hypot(Math.max(s.box.min.x - x, 0, x - s.box.max.x), Math.max(0, z - s.box.max.z)) <= R.clear.far);
  level.solids = level.solids.filter((s) => {
    const { min, max } = s.box;
    let hit = step(s);
    for (let x = min.x; !hit && x <= max.x + 1e-6; x += Math.max(0.5, Math.min(1, max.x - min.x))) for (let z = min.z; !hit && z <= max.z + 1e-6; z += Math.max(0.5, Math.min(1, max.z - min.z))) hit = on(x, z);
    if (!hit) return true;
    if (s.tag === 'trunk' || (s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'))) return removed.push(s.id), replaced.push({ kind: 'solid', id: s.id, by, removed: true }), false;
    // (the gorge's rib beside the fortress tower: this face's crest runs up against it)
    if (s.tag !== VALLEY_GORGE.rib.tag) standing.push(`${s.tag ?? s.material} #${s.id}`);
    return true;
  });
  level.decor = level.decor.filter((d) => !on(d.pos.x, d.pos.z) || (replaced.push({ kind: 'decor', id: d.id, by, removed: true }), false));
  for (const e of level.spawns.enemies) if (on(e.pos.x, e.pos.z)) standing.push(`enemy at (${e.pos.x.toFixed(0)}, ${e.pos.z.toFixed(0)})`);

  // (3) THE CAP STONES: one along each straight run of the crest, small ones over the steps between them
  const w = R.cap.half;
  const caps: number[] = [];
  let id = level.solids.reduce((m, s) => Math.max(m, s.id), 0);
  const cap = (x0: number, z0: number, x1: number, z1: number, lower = 0) => {
    level.solids.push({ leg: 4, id: ++id, box: { min: { x: x0 - w, y: R.cap.y0, z: z0 - w }, max: { x: x1 + w, y: R.cap.y1 - lower, z: z1 + w } }, material: 'rock', tag: R.cap.tag, slideTop: true });
    caps.push(id);
    replaced.push({ kind: 'solid', id, by, added: true });
  };
  for (let i = 0; i < crest.length; ) {
    let j = i;
    while (j + 1 < crest.length && crest[j + 1][1] === crest[i][1]) j++;
    cap(crest[i][0], crest[i][1], crest[j][0], crest[j][1]);
    const [a, b] = [crest[j], crest[j + 1]];
    if (b) for (const f of [0.25, 0.5, 0.75]) cap(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f);
    i = j + 1;
  }
  cap(inX, crest[crest.length - 1][1], inX, R.cap.z1);
  for (const [x, z, lower] of R.corner) cap(x, z, x, z, lower);
  VALLEY_ROCK_OF.set(level, { edited: [...edited], removed, standing, caps });
}
