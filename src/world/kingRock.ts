// THE FLAT ROCK NORTH OF THE BANDIT KING's ROAD, CUT BACK FROM HIS FORT (the Mechanics Lead and the captain, 2026-12-23; journey only).
// The rock beside the temple stairs, x -28 to -12, 17.6 to 19 m high, is one step from the ground behind the King's shut seal. Its front edge stood 16 m
// from the fort's parapet (y 13), and the real player came to 1.38 m under it: nobody got up, but 3 m is the least beside a way past a living boss.
//
// ITS FRONT CORNER GOES, down to the road's level: the nearest place to stand is then 22 m and more from the parapet, on every seed. Not raised instead:
// a higher front would stand before the red sun in the view from inside the fort. The pillar of rock beside the stairs, x -34 to -30, stays but for one corner
// (`trim`), and so do the road and the bandits' posts on it. The rock's edge wanders from seed to seed, so what goes is whatever stands over `rock` inside the box.
// WHAT IS LEFT HAS TO READ AS GROWN ROCK from the road (the pictures of 0c4d4a6b did not: a ruled back wall, a notch down to a low place nobody saw
// before, and bare rock paint beside the old moss): `back` and `corner` dig three vertices more, so the wall steps in and out; `crest` closes the notch with a
// ridge that falls from the pillar; and the faces keep the paint the old cliff had. Nothing of it brings rock nearer to the fort.
// A LATE edit (`deferLateTerrain`): nothing outside its own cells changes.
import type { LevelBuilder } from './builder';

export const KING_ROCK_ON = { on: true };
export const KING_ROCK = {
  /** the vertices it may lower, edges included */
  box: { x0: -28, x1: -12, z0: -108, z1: -98 },
  /** ... and these behind it [x, z] */
  back: [[-24, -96], [-22, -96]] as [number, number][],
  /** ... and this one at the rock's east end, only where nothing stands east of it: between two rocks it would be a cleft to hang in */
  corner: [-16, -96] as [number, number],
  /** the ridge beside the pillar, raised to at least this [x, z, y], where there is rock */
  crest: [[-30, -96, 19.8], [-28, -96, 19.6], [-26, -96, 19.4], [-28, -94, 18.6]] as [number, number, number][],
  /** ... and the pillar's corner over it, lowered to at most this [x, z, y]: with the ridge at 20.6 and the corner at 23.3 three vertices were blades, one
   *  cell thick and falling away on both sides (`terrainRibs`, relief.journey.test.ts) */
  trim: [[-30, -98, 21.4]] as [number, number, number][],
  /** THE RIM: wherever the rock stands beside low ground, it stands at least `over` higher than that ground. An enemy can be lured along its foot: off a
   *  bandit, who only stands there, the player's feet come 6.8 m up, off one he can launch 7.3; 3.6 m is the least beside a way past a living boss (the Mechanics
   *  Lead, 2026-12-23).
   *  `low`: what counts as low ground. The box ends before the pillar and the stairs in the west. Only ever higher */
  rim: { x0: -30, x1: -6, z0: -106, z1: -70, over: 10.4, low: 10.5 },
  /** higher than this is rock */
  rock: 12,
  /** the new ground: the road's (6.0) and a little more, rising towards the new face */
  floor: 6.3,
  rise: 0.12,
  rough: 0.5,
};
/** Its rock, declared to the ground's validators (`ReliefInfo.declared`), a cell round every vertex it may move: steeper than 70 degrees on purpose. */
export const KING_ROCK_FACES = { kind: 'cliff' as const, name: "the rock north of the Bandit King's road, cut back", rect: { x0: -32, x1: -10, z0: -110, z1: -92 } };
const rough = (x: number, z: number) => 0.5 + 0.5 * Math.sin(x * 0.71 + z * 0.37 + 1.3) * Math.sin(z * 0.53 - x * 0.29 + 0.4);

/** What `clearEditedCells` (relief.ts) does: passed in, so this file reads nothing of the relief's. */
type ClearEdited = (b: LevelBuilder, changed: Uint8Array, before: ArrayLike<number>) => { decor: number; solids: { id: number; tag: string; at: [number, number, number] }[]; structures: number[] };
/** The last build's edit (for the tests). */
export const KING_ROCK_LAST: { cells: number; points: number[]; cleared: ReturnType<ClearEdited> | null } = { cells: 0, points: [], cleared: null };

/** The rim, after the cut has cleared its own cells: the rock's edge goes up, and what grows on it goes up with it, or it would stand bare. */
function raiseRim(b: LevelBuilder, points: number[]): void {
  const { rim, rock } = KING_ROCK, t = b.terrain, cs = t.cellSize, up = new Map<number, number>();
  for (let z = rim.z0; z <= rim.z1; z += cs)
    for (let x = rim.x0; x <= rim.x1; x += cs) {
      const i = Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs), want = kingRockRim(t, i);
      if (t.heights[i] <= rock || want <= t.heights[i] + 0.05) continue;
      up.set(i, want - t.heights[i]);
      t.heights[i] = want;
      if (!points.includes(i)) points.push(i);
    }
  // (by how much the ground rose at a place)
  const rose = (x: number, z: number) => {
    const u = (x - t.originX) / cs, v = (z - t.originZ) / cs, c = Math.floor(u), r = Math.floor(v), [fx, fz] = [u - c, v - r];
    const at = (dc: number, dr: number) => up.get((r + dr) * t.cols + c + dc) ?? 0;
    return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fz) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fz;
  };
  for (const d of b.decor) d.pos.y += rose(d.pos.x, d.pos.z);
  for (const s of b.solids) {
    if (s.tag !== 'trunk' && !(s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'))) continue;
    const dy = rose((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2);
    s.box.min.y += dy;
    s.box.max.y += dy;
  }
}

/** How high the rock at a vertex has to stand over the low ground beside it (the eight around it); -Infinity where there is none. */
export function kingRockRim(t: { cols: number; heights: ArrayLike<number> }, i: number): number {
  let want = -Infinity;
  for (const r of [-t.cols, 0, t.cols]) for (const c of [-1, 0, 1]) if (t.heights[i + r + c] < KING_ROCK.rim.low) want = Math.max(want, t.heights[i + r + c] + KING_ROCK.rim.over);
  return want;
}

export function applyKingRock(b: LevelBuilder, king: boolean, clear: ClearEdited): number {
  Object.assign(KING_ROCK_LAST, { cells: 0, points: [], cleared: null });
  if (!KING_ROCK_ON.on || !king) return 0;
  const { box, rock, floor, rise } = KING_ROCK;
  const t = b.terrain, cs = t.cellSize, before = Float64Array.from(t.heights), changed = new Uint8Array(t.cols * t.rows);
  const at = (x: number, z: number) => Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
  const points: number[] = [];
  const dig = (x: number, z: number) => {
    const i = at(x, z);
    if (before[i] <= rock) return;
    t.heights[i] = floor + rise * Math.max(0, z - box.z0 - 4) + KING_ROCK.rough * rough(x, z);
    changed[i] = 1;
    points.push(i);
    // (the ground in front of it, as the road's shoulder is painted; the faces behind keep the old cliff's)
    if (t.paint) t.paint[i] = t.paint[at(x, box.z0 - cs)];
  };
  for (let z = box.z0; z <= box.z1; z += cs) for (let x = box.x0; x <= box.x1; x += cs) dig(x, z);
  for (const [x, z] of KING_ROCK.back) dig(x, z);
  const [ex, ez] = KING_ROCK.corner;
  if (before[at(ex + cs, ez)] <= rock) dig(ex, ez);
  for (const [x, z, y] of KING_ROCK.crest) {
    const i = at(x, z);
    if (before[i] <= rock || before[i] >= y) continue;
    t.heights[i] = y;
    changed[i] = 1;
    points.push(i);
  }
  for (const [x, z, y] of KING_ROCK.trim) {
    const i = at(x, z);
    if (before[i] <= y) continue;
    t.heights[i] = y;
    changed[i] = 1;
    points.push(i);
  }
  const cleared = clear(b, changed, before);
  raiseRim(b, points);
  Object.assign(KING_ROCK_LAST, { cells: points.length, points, cleared });
  return points.length;
}

/** The least step the renderer sets stones on (`escarpments`: 70 degrees over a cell of 2 m). */
const SCARP = 5.5;
/** THE NEW FACES FOR THE RENDERER: `terrain.arenaEdges` is the only place it sets the mossy stones, and the relief lists the old front there. Every step
 *  between a vertex this edit moved and a neighbour, lip first, that `listed` does not have yet. Drawing only. For the level built last. */
export function kingRockEdges(t: { cols: number; heights: ArrayLike<number> }, listed: number[]): number[] {
  const have = new Set<string>(), out: number[] = [];
  for (let k = 0; k < listed.length; k += 2) have.add(`${listed[k]} ${listed[k + 1]}`);
  for (const i of KING_ROCK_LAST.points)
    for (const j of [i - 1, i + 1, i - t.cols, i + t.cols]) {
      const [lip, foot] = t.heights[i] > t.heights[j] ? [i, j] : [j, i];
      if (t.heights[lip] - t.heights[foot] < SCARP || have.has(`${lip} ${foot}`)) continue;
      have.add(`${lip} ${foot}`);
      out.push(lip, foot);
    }
  return out;
}
