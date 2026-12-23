// NO NOTCH ONE GRID STEP WIDE in a late edit's rock, and no gutter where it meets the hill behind: a vertex whose two opposite neighbours both
// stand well over it is the bottom of a V, and a body sliding down jams in it (or cannot walk out). It is raised to just under the lower of
// the two. NOR A DIP AT THE FOOT: beside a wall the ground is not lower than one step further out, or he is held against the wall. Only within two steps of the edit's own ground, as it was before this pass (behind a lip the gutter lies
// a step further up): it never creeps on along the hillside.
type Grid = { originX: number; originZ: number; cellSize: number; cols: number; rows: number };
/** how much higher both neighbours stand (m over one grid step; √2 of it over a diagonal), and how far under them the filled vertex stays */
const NOTCH = { deep: 1.5, under: 0.3, /** a dip at a wall's foot */ dip: 0.12, wall: Math.tan(Math.PI / 3) };
export function closeNotches(H: { [i: number]: number; length: number }, g: Grid, changed: Uint8Array, may: (x: number, z: number) => boolean): number {
  const { cols: C, rows: R, cellSize: cs } = g;
  const own = Uint8Array.from(changed);
  for (let r = 1; r < R - 1; r++) for (let c = 1; c < C - 1; c++) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (changed[(r + a) * C + c + b]) own[r * C + c] = 1;
  const axes = [[1, 1], [C, 1], [C + 1, Math.SQRT2], [C - 1, Math.SQRT2]] as const;
  let n = 0;
  for (let pass = 0; pass < 8; pass++) {
    const rise: [number, number][] = [];
    for (let r = 1; r < R - 1; r++)
      for (let c = 1; c < C - 1; c++) {
        const i = r * C + c;
        let to = -Infinity;
        for (const [o, l] of axes) {
          if (!own[i] && !own[i - o] && !own[i + o]) continue;
          const low = Math.min(H[i - o], H[i + o]);
          if (low - H[i] > NOTCH.deep * l) to = Math.max(to, low - NOTCH.under);
          else if (low - H[i] > NOTCH.dip && Math.max(H[i - o], H[i + o]) - H[i] > NOTCH.wall * cs * l) to = Math.max(to, low + 0.05);
        }
        if (to > H[i] && may(g.originX + c * cs, g.originZ + r * cs)) rise.push([i, to]);
      }
    if (!rise.length) break;
    for (const [i, y] of rise) (H[i] = y), (changed[i] = 1), n++;
  }
  return n;
}

type Box = { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
/** NO TREE OR LOOSE ROCK a body's width from the foot of the edit's rock: he slides down the face and jams between the two. The ground under such
 *  a one is touched (6 cm), so that `clearEditedCells` takes it away with those standing on the edit itself. Returns their ids. */
export function crowded(solids: readonly { id: number; box: Box; tag?: string; material: string }[], H: { [i: number]: number; length: number }, g: Grid, changed: Uint8Array, may: (x: number, z: number) => boolean, room = 1.5): number[] {
  const { cols: C, rows: R, cellSize: cs } = g;
  const out: number[] = [];
  const rise = Math.tan(Math.PI / 3) * cs;
  for (const s of solids) {
    if (!(s.tag === 'trunk' || (s.material === 'rock' && (s.tag === undefined || s.tag === 'rock')))) continue;
    const { min, max } = s.box;
    const c0 = Math.max(0, Math.floor((min.x - room - g.originX) / cs));
    const c1 = Math.min(C - 2, Math.floor((max.x + room - g.originX) / cs));
    const r0 = Math.max(0, Math.floor((min.z - room - g.originZ) / cs));
    const r1 = Math.min(R - 2, Math.floor((max.z + room - g.originZ) / cs));
    let beside = false;
    let on = false;
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const v = [r * C + c, r * C + c + 1, (r + 1) * C + c, (r + 1) * C + c + 1];
        if (!v.some((i) => changed[i])) continue;
        const h = v.map((i) => H[i]);
        if (Math.max(...h) - Math.min(...h) > rise) beside = true;
        const [x, z] = [g.originX + c * cs, g.originZ + r * cs];
        if (max.x >= x && min.x <= x + cs && max.z >= z && min.z <= z + cs) on = true;
      }
    if (!beside || on) continue;
    const i = Math.round(((min.z + max.z) / 2 - g.originZ) / cs - 0.5) * C + Math.round(((min.x + max.x) / 2 - g.originX) / cs - 0.5);
    if (!may(g.originX + (i % C) * cs, g.originZ + Math.floor(i / C) * cs)) continue;
    H[i] += 0.06;
    changed[i] = 1;
    out.push(s.id);
  }
  return out;
}
