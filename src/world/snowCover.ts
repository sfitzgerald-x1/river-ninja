// THE COVER ROCKS: five on the open snow above the cliff, two below it beside shrine 2 (the forest owner's order, drawn by the
// trail coder; the Movement Audit and the lead). Two hide someone — a blue warrior from the gorge's crossing, the stables' shrine from that warrior — the rest are cover
// for coming up behind the camps. The two below hide shrine 2 from the ronins at their posts. (Numbers 1 and 4 of the first list hid the ronin, who left the upper level.) NOBODY STANDS ON ONE: each turned rock is cut into strips under
// 1 m deep, set side by side with no gap, every top slide-off (narrow enough for the fence, `slideTop.ts`) and dropping toward
// both ends. Runs after THE LIFT (`newValley.ts`); heights are read from the finished ground. Not tagged 'rock' (the hunters'
// forest clears those).
import type { Level } from '../core/contract';
import { box3 } from '../core/math';
import { Heightfield } from '../core/terrain';
import { NORTH_LIFT_OF } from './northLift';
import type { StretchRecord } from './stretch';

export interface CoverRock { n: number; x: number; z: number; long: number; wide: number; turn: number; high: number; /** how much lower its two end strips are, m (0.35) */ end?: number; why: string }
export const SNOW_COVER = {
  by: 'the snow cover',
  tag: 'snow-crag',
  /** the deepest a strip may be, m */
  strip: 0.85,
  /** (x, z: its middle; `turn`: its long side, degrees from +x toward +z; `high`: over the ground at its middle) */
  rocks: [
    // (drawn at (20, 674.5), 2.8 m: from there the deck's higher eyes looked over it. Here the ground is higher and its edge keeps
    //  3 m from the trail's middle; the place is the trail coder's)
    { n: 2, x: 17.5, z: 674, long: 4.8, wide: 2.4, turn: 90, high: 3, end: 0.15, why: 'hides the blue warrior from the crossing' },
    { n: 3, x: 4.4, z: 675.7, long: 3.2, wide: 1.8, turn: 34, high: 2.8, why: "hides the stables' shrine from the blue warrior" },
    { n: 5, x: 12, z: 662, long: 4, wide: 3, turn: 0, high: 2.2, why: 'cover round the blue warrior' },
    { n: 6, x: -19, z: 676, long: 4.4, wide: 3, turn: 80, high: 2.4, why: 'cover before camp 4' },
    { n: 7, x: -41.5, z: 668, long: 4, wide: 3, turn: 30, high: 2.2, why: 'cover behind camp 4' },
    { n: 8, x: -19, z: 638.5, long: 4, wide: 2.4, turn: 90, high: 2.8, why: 'hides shrine 2 from the ronin at (-37.8, 633.7)' },
    { n: 9, x: -9, z: 635, long: 4, wide: 2.4, turn: 0, high: 2.8, why: 'hides shrine 2 from the ronin at (0.5, 622)' },
  ] as CoverRock[],
};
export const SNOW_COVER_OF = new WeakMap<Level, Map<number, number[]>>();

/** the turned rock as strips across the axis its long side lies nearer to, each inside the drawn rectangle: [x0, z0, x1, z1] */
export function coverStrips(r: CoverRock, deep = SNOW_COVER.strip): [number, number, number, number][] {
  const a = (r.turn * Math.PI) / 180;
  const u = { x: Math.cos(a), z: Math.sin(a) };
  const alongX = Math.abs(u.x) >= Math.abs(u.z);
  const half = (Math.abs(alongX ? u.x : u.z) * r.long) / 2; // (its middle line's half length along that axis: the corners past it stay out)
  const n = Math.max(1, Math.ceil((2 * half) / deep));
  // the rectangle's reach across the axis at `s` along it
  const across = (s: number): [number, number] => {
    let [lo, hi] = [-Infinity, Infinity];
    for (const [dir, lim] of [[u, r.long / 2], [{ x: -u.z, z: u.x }, r.wide / 2]] as const) {
      const [m, k] = alongX ? [dir.x, dir.z] : [dir.z, dir.x];
      if (Math.abs(k) < 1e-9) continue;
      const [p, q] = [(-lim - s * m) / k, (lim - s * m) / k];
      lo = Math.max(lo, Math.min(p, q));
      hi = Math.min(hi, Math.max(p, q));
    }
    return [lo, hi];
  };
  const out: [number, number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const [s0, s1] = [-half + (2 * half * i) / n, -half + (2 * half * (i + 1)) / n];
    const [a0, b0] = across(s0);
    const [a1, b1] = across(s1);
    const [lo, hi] = [Math.max(a0, a1), Math.min(b0, b1)];
    if (hi - lo < 0.4) continue;
    out.push(alongX ? [r.x + s0, r.z + lo, r.x + s1, r.z + hi] : [r.x + lo, r.z + s0, r.x + hi, r.z + s1]);
  }
  return out;
}

export function snowCover(level: Level, stretch?: StretchRecord): void {
  if (!stretch?.cuts.length || !NORTH_LIFT_OF.get(level)) return;
  const hf = new Heightfield(level.terrain);
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  let next = Math.max(0, ...level.solids.map((q) => q.id), ...(stretch.replaced ?? []).filter((q) => q.kind === 'solid').map((q) => Number(q.id))) + 1;
  // (each rock its own group: World Art draws a group as one rock)
  let group = Math.max(0, ...level.solids.map((q) => q.group ?? 0));
  const ids = new Map<number, number[]>();
  for (const r of SNOW_COVER.rocks) {
    const strips = coverStrips(r);
    const top = hf.height(r.x, r.z) + r.high;
    const own: number[] = [];
    group++;
    strips.forEach(([x0, z0, x1, z1], i) => {
      let low = Infinity;
      for (let x = x0; x <= x1 + 1e-9; x += 0.2) for (let z = z0; z <= z1 + 1e-9; z += 0.2) low = Math.min(low, hf.height(x, z));
      // (a ragged ridge: each strip a little under the next toward the ends, the two end strips lower still)
      const from = Math.abs(i - (strips.length - 1) / 2);
      const end = i === 0 || i === strips.length - 1 ? (r.end ?? 0.35) : 0;
      const id = next++;
      level.solids.push({ leg: 4, id, box: box3(r3(x0), r3(low - 0.6), r3(z0), r3(x1), r3(top - 0.06 * from - end), r3(z1)), material: 'rock', tag: SNOW_COVER.tag, group, slideTop: true });
      (stretch.replaced ??= []).push({ kind: 'solid', id, by: SNOW_COVER.by, added: true });
      own.push(id);
    });
    ids.set(r.n, own);
  }
  SNOW_COVER_OF.set(level, ids);
}
