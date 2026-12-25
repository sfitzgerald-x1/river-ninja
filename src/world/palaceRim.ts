// THE SLOT GORGE's RIM, AND THE ROCK BEHIND THE UPPER WARD (the lead's rulings of 2026-12-22, the palace owner's and the combat coder's measurements;
// the palace's journey only, stretched coordinates). Both only RAISE ground; every face is rock, far too steep to stand on.
//
// (1) THE RIM. From the run-rocks (tops 86.5) he got up onto the gorge's rim by sprint, jump and double jump: three blocks of rock, flat at 88 – 91, higher
//  than every wall top round them. THE RULE: no ground he can stand on below 94.7 (the rocks' tops and the lead's 8.2) within 55 m of a run-rock.
//  The edge along the gorge stays as it is (x 50 in the west, x 60 in the east, z 878 at the east block's south end); behind it the rock rises
//  about 70° to 97 – 99.4 and is flat only up there. So he slides back INTO THE GORGE; the west block's other sides are sheer from its top down (they face
//  the hall's garden). The ridge south of the east block (x 68) is one line of vertices: it goes up as high. Not touched: the columns under the
//  rocks (x 52, x 58), the stair, the far deck. (Behind the rocks world construction lays a strip of rock, level with their tops, on this ground.)
//  A shelf at 92.5 (x 84 – 86, z 900 – 914) is lower than 94.7 and stays: it is the bed of the spring that falls into the east ward (`VALLEY_HEAD.spring`),
//  and 108 m of cliff stand between it and the rocks.
// (2) THE ROCK BEHIND THE UPPER WARD's NORTH-EAST CORNER had a notch, one vertex wide (x 60), into which he jumped from the court and stuck. Now a face
//  rises from the court's edge (z 954) 8 m a row to the mountain's own height, x 50 – 60: whatever comes down on it slides out into the court.
//  (Filling the notch alone moved it one column west; ended at z 976 it went on behind the face, x 60, to the map's edge. The map's last row, z 990, stays:
//  the far mountains join on there.)
export const PALACE_RIM_ON = { on: true };
export const PALACE_RIM = {
  /** higher than this a vertex is rim, not court or passage */
  rock: 84,
  /** the top: `y` and up to `vary` more; `step`: the rise behind the edge, m a cell */
  y: 97,
  vary: 2.4,
  step: 5.4,
  west: { x0: 42, x1: 50, z0: 862, z1: 914 },
  east: { x0: 60, x1: 70, z0: 878, z1: 898 },
  /** `up`: over the others' top; `into`: two points of the east block it carries on into (where the two met, a pocket 40 cm wide could be stood in) */
  ridge: { x: 68, z0: 836, z1: 878, up: 1, into: [[66, 878, 99], [66, 880, 97]] as [number, number, number][] },
  ward: { x0: 50, x1: 60, z: 954, z1: 988, floor: 78, rise: 4, like: 48 },
  /** the run-rocks' tops, the lead's height over them, and how far it holds */
  rocks: [{ x0: 51.8, x1: 53, z0: 864, z1: 916 }, { x0: 57, x1: 58.2, z0: 876, z1: 916 }],
  limit: 94.7,
  reach: 55,
};
type Grid = { heights: { [i: number]: number; length: number }; originX: number; originZ: number; cellSize: number; cols: number; rows: number };

/** may this vertex change (for the tests)? */
export function palaceRimVertex(x: number, z: number): boolean {
  const { west: W, east: E, ridge: R, ward: N } = PALACE_RIM;
  const within = (b: { x0: number; x1: number; z0: number; z1: number }) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;
  return PALACE_RIM_ON.on && ((within(W) && x < W.x1) || within(E) || (x === R.x && z >= R.z0 && z <= R.z1) || (x >= N.x0 && x <= N.x1 && z > N.z && z <= N.z1));
}

/** raises the ground in place; returns the vertices it changed */
export function shapePalaceRim(t: Grid, skipGorge = false): number[] {
  if (!PALACE_RIM_ON.on) return [];
  const P = PALACE_RIM;
  const cs = t.cellSize;
  const at = (x: number, z: number) => Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
  const was = Float64Array.from(t.heights as ArrayLike<number>);
  const h = (x: number, z: number) => was[at(x, z)];
  const rough = (x: number, z: number) => 0.5 + 0.5 * Math.sin(x * 0.9 + z * 0.31 + 0.7) * Math.sin(z * 0.47 - x * 0.23 + 1.1);
  const top = (x: number, z: number) => P.y + P.vary * rough(x, z);
  const changed: number[] = [];
  const raise = (x: number, z: number, y: number) => {
    const i = at(x, z);
    if (y <= was[i] + 0.01) return;
    if (t.heights[i] === was[i]) changed.push(i);
    t.heights[i] = y;
  };
  if (!skipGorge) {
    const W = P.west;
    for (let z = W.z0; z <= W.z1; z += cs)
      for (let x = W.x0; x < W.x1; x += cs) {
        if (h(x, z) <= P.rock) continue;
        const edge = h(W.x1, z);
        raise(x, z, edge > P.rock ? Math.min(top(x, z), Math.max(h(x, z), edge) + (P.step * (W.x1 - x)) / cs) : top(x, z));
      }
    const E = P.east;
    for (let z = E.z0; z <= E.z1; z += cs)
      for (let x = E.x0; x <= E.x1; x += cs) {
        if (h(x, z) <= P.rock || x === P.ridge.x && z <= P.ridge.z1) continue;
        let south = 0;
        while (south < 9 && h(x, z - (south + 1) * cs) > P.rock) south++;
        const d = Math.min((x - E.x0) / cs, south);
        if (d > 0) raise(x, z, Math.min(top(x, z), h(x, z) + P.step * d));
      }
    for (let z = P.ridge.z0; z <= P.ridge.z1; z += cs) if (h(P.ridge.x, z) > P.rock) raise(P.ridge.x, z, top(P.ridge.x, z) + P.ridge.up);
    for (const [x, z, y] of P.ridge.into) if (h(x, z) > P.rock) raise(x, z, y);
  }
  const N = P.ward;
  for (let z = N.z + cs; z <= N.z1; z += cs) for (let x = N.x0; x <= N.x1; x += cs) raise(x, z, Math.min(N.floor + N.rise * (z - N.z), h(N.like, z) - 1 + 1.2 * rough(x, z)));
  return changed;
}
