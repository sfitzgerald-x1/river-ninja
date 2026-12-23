// THE GORGE (the user: the river above the cliff "can only be crossed with a jump plus Phase, over a broken bridge"; the lead's
// and the forest owner's rules, 2026-12-22): the lower river runs on through the cliff, 12 – 13 m under the raised ground, to the
// fortress's outer wall, where the upper river falls into it from under the water gate. Boundary water over its whole floor
// returns a body, unhurt, to the last firm ground it stood on: no way to wade it, swim up it or climb out.
//
// ITS RIMS ARE SET HERE, not left to the terrain's noise: the same on every seed. West x 58 all along. East, by row:
//   beside the climb, 90 (32 m): no launch there — THE KNIFE stands on that rim, sheer both sides, out of reach from the climb;
//   the bridge's site, 102 (44 m): the bridge's own gap is narrower (its halves, 8 m each, are its run-up);
//   north of it, 104 (46 m).
// A run-up, a jump, a double jump, a dash, both Phase steps and two floats of the spin carry 31 … 39.4 m (the movement audit).
//
// ORDER: after THE LIFT (`northLift.ts`: this takes its fall at the cliff away again), before the hunt (`newValley.ts`).
import type { Fall, Level, River } from '../core/contract';
import { smoothstep } from '../core/math';
import { Heightfield } from '../core/terrain';
import { NORTH_LIFT, NORTH_LIFT_OF } from './northLift';
import type { StretchRecord } from './stretch';

export const VALLEY_GORGE = {
  on: true,
  tag: 'valley gorge',
  /** the rows it is cut on: the cliff's own … the last one south of the fortress wall's face (z 749) */
  z0: 658,
  z1: 748,
  bed: 60,
  /** the rims' columns: the last vertices at the raised ground's height; the faces are the one 2 m cell inside them */
  west: 58,
  east: [[658, 90], [686, 102], [712, 104]] as [number, number][],
  /** the straight stretch for the broken bridge (its halves, its pier and every length between them: `forestBridges.ts`) */
  bridge: { z: 691, z0: 686, z1: 710 },
  /** THE NEAR BANK, LOWER THAN THE FAR ONE (the user: the far side stands higher, so the crossing needs Phase; the captain: lower
   *  the near one): `drop` m, one number — the bridge's own, the climb ends that much lower and is gentler for it. Whole from the
   *  rim to x1, eased into the hillside by x2; whole from the climb's top to z1, eased by z2 to the fortress wall's foot.
   *  (≤ 3.7: its rim then still stands 9.5 m over the water) */
  near: { drop: 0, x1: 116, x2: 130, z1: 732, z2: 746 },
  /** THE LEVEL PAD on the near bank, round (110, 690): cut into the hillside at the bank's own height, the hill behind it a face. It is the
   *  approach to the broken bridge, played and approved as it is (first cut for a shrine, which by the user's rule never came) */
  pad: { on: true, x0: 106, x1: 114, z0: 686, z1: 694, y: 74.8 },
  /** the banks at the broken bridge's two ends, flat for its run-up (the lower deck's height + the lift): `flat` m back from the
   *  rim, then down or up to the ground as it is over `ease` m */
  bank: { y: 74.8, z0: 686, z1: 694, flat: 6, ease: 4 },
  /** the knife between the gorge and the climb's opening: [x, y], rows z0 … z1 (≥ 9.5 m over the climb's top and its ledges; and
   *  thicker than a Phase step on open ground, 6 m, as high as a jump from the climb takes him) */
  knife: { z1: 684, at: [[90, 84], [92, 87], [94, 90], [96, 86]] as [number, number][] },
  /** the fortress wall's pieces over the cut (their feet stood at 73 – 74 in the old ground) go on down to this height, in place;
   *  the water gate's slab does not: the river falls from under it */
  footing: { y: 57, tags: ['curtain', 'curtain-tower'] },
  /** its CAP STONE: however sharp a crest is, the ground's normal is level on its very line (central differences), so a body that
   *  got there would stand: a slide-off cap (`Solid.slideTop`, ≤ 1.5 m wide) lies along it, over the ground on both sides */
  cap: { x0: 93.15, x1: 94.6, y0: 87, y1: 90.6, z0: 657.6, z1: 685, tag: 'gorge-cap' },
  /** the upper river's lip: under the water gate, on the first row behind the wall's face */
  lip: 750,
  /** THE CREVICE between the west face and the fortress tower at x 60 narrows to a body's width: one that fell in hung there over
   *  the water for 30 s (the movement audit). A rib of the gorge's rock fills it, flush with the tower's front, from x0 (the rock
   *  face's crest: `valleyRock.ts`), so no gap and no ledge is left on either side. Its top is no step up to the wall's (92): two slide-off
   *  stones, front to back, each at most 1.5 m deep: the back one as high as the crest's stones, the front one lower, so he comes off it
   *  into the gorge (the lead, 2026-12-22: nothing to stand on or hang from less than 8.2 m under the wall's top) */
  rib: { x0: 54.7, tops: [88.2, 89.7], tag: 'gorge-rib' },
  /** THE RIVER's MOUTH, before the cut: the return begins here, in a box of its own. A body touches it (0.35 m) on the last row that is waded (z 656:
   *  `valleyRiver.ts`), so between the two there is no water only he can stand in. Its top is the water's surface, so nobody on either bank
   *  touches it (one who runs over the water there meets the gorge's own a step further on) */
  mouth: { z: 656.35, tag: 'valley gorge mouth' },
  /** the zone's top, m OVER the water: a sprinter runs on the surface and never touches a zone under it (`boundaryZoneProblems`,
   *  `water.ts`: ≥ 0.5) */
  over: 0.55,
};

export type ValleyGorgeRecord = { edited: number[]; removed: number[]; standing: string[]; footed: number[]; water: number; zones: number[] };
export const VALLEY_GORGE_OF = new WeakMap<Level, ValleyGorgeRecord>();

export const gorgeEast = (z: number): number => {
  let x = VALLEY_GORGE.east[0][1];
  for (const [z0, e] of VALLEY_GORGE.east) if (z >= z0 - 1e-6) x = e;
  return x;
};
/** in the gorge, rim to rim */
export const inGorge = (x: number, z: number): boolean => VALLEY_GORGE.on && z > VALLEY_GORGE.z0 - 1 && z < VALLEY_GORGE.z1 + 1 && x > VALLEY_GORGE.west && x < gorgeEast(z);

export function valleyGorge(level: Level, rec?: StretchRecord): void {
  const G = VALLEY_GORGE;
  if (!G.on || !NORTH_LIFT.on || !NORTH_LIFT_OF.has(level) || VALLEY_GORGE_OF.has(level)) return;
  const t = level.terrain;
  const cs = t.cellSize;
  const H = t.heights;
  const C = t.cols;
  const col = (x: number) => Math.round((x - t.originX) / cs);
  const row = (z: number) => Math.round((z - t.originZ) / cs);
  const natural = (s: Level['solids'][number]) => s.tag === 'trunk' || (s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'));
  const edited = new Set<number>();
  const set = (x: number, z: number, y: number) => {
    const i = row(z) * C + col(x);
    if (H[i] !== y) (H[i] = y), edited.add(i);
  };
  // (1) THE CUT, and the knife on its east rim beside the climb
  for (let z = G.z0; z <= G.z1; z += cs) {
    for (let x = G.west + cs; x < gorgeEast(z) - 1e-6; x += cs) set(x, z, G.bed);
    if (z <= G.knife.z1) for (const [x, y] of G.knife.at) set(x, z, y);
  }
  const was = new Heightfield({ ...t, heights: Array.from(H) });
  // (1a) THE NEAR BANK, and the climb up to it
  const V = G.near;
  if (V.drop > 0) {
    const K = NORTH_LIFT.climb;
    for (let z = K.z0; z <= V.z2; z += cs)
      for (let x = K.x0; x <= V.x2; x += cs) {
        const onClimb = z <= K.z1 + 1e-6 && x <= K.x1 + 1e-6;
        if (!onClimb && z > K.z1 && x < gorgeEast(z) - 1e-6) continue;
        const w = onClimb
          ? (z - K.z0) / (K.z1 - K.z0)
          : (1 - smoothstep(V.x1, V.x2, x)) * (1 - smoothstep(V.z1, V.z2, z)) * smoothstep(K.z1 - 10, K.z1 + 2, z);
        if (w > 0) set(x, z, H[row(z) * C + col(x)] - V.drop * w);
      }
  }
  if (G.pad.on) for (let z = G.pad.z0; z <= G.pad.z1; z += cs) for (let x = G.pad.x0; x <= G.pad.x1; x += cs) set(x, z, G.pad.y - V.drop);
  // (1b) THE BRIDGE's BANKS
  const B = G.bank;
  const onBank = (x: number, z: number) => z > B.z0 - 2 && z < B.z1 + 2 && ((x <= G.west && x > G.west - B.flat - B.ease) || (x >= gorgeEast(z) && x < gorgeEast(z) + B.flat + B.ease));
  for (let z = B.z0; z <= B.z1; z += cs)
    for (const [rim, dir] of [[G.west, -1], [gorgeEast(z), 1]])
      for (let d = 0; d < B.flat + B.ease; d += cs) {
        const x = rim + dir * d;
        const y = H[row(z) * C + col(x)];
        const top = dir > 0 ? B.y - V.drop : B.y;
        set(x, z, d <= B.flat ? top : y + (top - y) * (1 - (d - B.flat) / B.ease));
      }
  // (what grows there stands on it)
  const now = new Heightfield(t);
  const onPad = (x: number, z: number) => G.pad.on && x > G.pad.x0 - 2 && x < G.pad.x1 + 2 && z > G.pad.z0 - 2 && z < G.pad.z1 + 2;
  const onNear = (x: number, z: number) => onPad(x, z) || V.drop > 0 && z > NORTH_LIFT.climb.z0 && z < V.z2 && x > NORTH_LIFT.climb.x0 && x < V.x2 && !inGorge(x, z);
  const by = (x: number, z: number) => now.height(x, z) - was.height(x, z);
  for (const d of level.decor) if (onBank(d.pos.x, d.pos.z) || onNear(d.pos.x, d.pos.z)) d.pos.y += by(d.pos.x, d.pos.z);
  for (const q of level.solids) {
    const b = q.box;
    const [x, z] = [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2];
    if (!natural(q) || !onNear(x, z)) continue;
    const dy = by(x, z);
    (b.min.y += dy), (b.max.y += dy);
  }
  if (t.paint) {
    const hf = new Heightfield(t);
    for (let z = G.z0 - cs; z <= G.z1 + cs; z += cs)
      for (let x = G.west - cs; x <= gorgeEast(z) + 4 * cs; x += cs) {
        const i = row(z) * C + col(x);
        if (edited.has(i) || edited.has(i - 1) || edited.has(i + 1) || edited.has(i - C) || edited.has(i + C)) if (hf.slopeDeg(x, z) > 35) t.paint[i] = 2;
      }
  }

  // (2) THE WATER: the lift's fall at the cliff goes; the lower reach fills the gorge; the upper one ends under the water gate
  const falls = level.falls ?? [];
  const old = falls.find((f) => Math.abs(f.lip.z - NORTH_LIFT.z) < 0.01);
  if (!old) throw new Error('the gorge: no fall on the cliff');
  const last = <T>(a: T[]) => a[a.length - 1];
  const up = level.rivers.find((r) => Math.abs(last(r.surfaceY) - old.lip.y) < 0.01 && Math.hypot(last(r.points).x - old.lip.x, last(r.points).y - old.lip.z) < 12);
  const low = level.rivers.find((r) => Math.abs(r.surfaceY[0] - old.foot.y) < 0.01 && Math.hypot(r.points[0].x - old.foot.x, r.points[0].y - old.foot.z) < 12);
  if (!up || !low) throw new Error('the gorge: the river on either side of the cliff not found');
  const water = low.surfaceY[0];
  type P = { x: number; z: number; w: number; s: number };
  const read = (r: River): P[] => r.points.map((p, k) => ({ x: p.x, z: p.y, w: r.widths[k], s: r.surfaceY[k] }));
  const make = (r: River, q: P[]): River => ({ ...r, points: q.map((p) => ({ x: p.x, y: p.z })), widths: q.map((p) => p.w), surfaceY: q.map((p) => p.s) });
  const at = (q: P[], z: number): P => {
    for (let i = 1; i < q.length; i++) {
      const [a, b] = [q[i - 1], q[i]];
      if ((a.z - z) * (b.z - z) > 0 || a.z === b.z) continue;
      const f = (z - a.z) / (b.z - a.z);
      return { x: a.x + (b.x - a.x) * f, z, w: a.w + (b.w - a.w) * f, s: a.s + (b.s - a.s) * f };
    }
    throw new Error(`the gorge: the river does not pass z ${z}`);
  };
  const U = read(up);
  const lip = at(U, G.lip);
  const hw = lip.w / 2;
  const end = at(U, G.lip + hw);
  // (THE GORGE's OWN RIVER RECORD, one straight stretch as wide as the gorge at its widest, rim to rim under the faces: a river's
  // edge is measured from the nearest stretch of its middle line, so any change of width or bend — or the narrow lower reach joined
  // to it — left the floor dry beside it. Where the gorge is narrower the rest lies under the banks. The lower reach, as it was,
  // meets it end to end at the mouth, at one level)
  const across = gorgeEast(G.z1) - G.west;
  const mid = G.west + across / 2;
  const mouth = G.z0 - 1.4;
  const gorge = make(low, [G.z1 - 1, mouth].map((z) => ({ x: mid, z, w: across, s: water })));
  const L = read(low);
  const lower = make(low, [{ ...L[0], z: mouth }, ...L.filter((p) => p.z < mouth - 1)]);
  level.rivers = level.rivers.flatMap((r) => (r === up ? [make(r, [...U.filter((p) => p.z > end.z + 0.5), end])] : r === low ? [gorge, lower] : [r]));
  const footZ = G.lip - 1.53;
  const fall: Fall = { ...old, lip: { x: lip.x, y: end.s, z: G.lip }, foot: { x: lip.x, y: water, z: footZ }, halfWidth: hw, drop: end.s - water };
  level.falls = falls.map((f) => (f === old ? fall : f));

  // (3) BOUNDARY WATER over the whole floor, from just inside the cliff's line to the wall
  const replaced = rec ? (rec.replaced ??= []) : [];
  const step = 'the gorge';
  const zones: number[] = [];
  const steps = [...G.east.map(([z]) => z), G.z1 + 1];
  let id = Math.max(0, ...level.zones.map((z) => z.id));
  for (let k = 0; k + 1 < steps.length; k++) {
    const z0 = k === 0 ? G.z0 + 1 : steps[k] - 1;
    const z1 = k + 2 === steps.length ? steps[k + 1] : steps[k + 1] - 1;
    level.zones.push({ leg: 4, id: ++id, kind: 'deepWater', box: { min: { x: G.west + 1, y: G.bed - 3, z: z0 }, max: { x: gorgeEast(steps[k]) - 1, y: water + G.over, z: z1 } }, tag: G.tag });
    zones.push(id);
    replaced.push({ kind: 'zone', id, by: step, added: true });
  }
  level.zones.push({ leg: 4, id: ++id, kind: 'deepWater', box: { min: { x: G.west + 1, y: G.bed - 3, z: G.mouth.z }, max: { x: gorgeEast(G.z0) - 1, y: water, z: G.z0 + 1 } }, tag: G.mouth.tag });
  zones.push(id);
  replaced.push({ kind: 'zone', id, by: step, added: true });

  // (3b) THE FORTRESS WALL's FEET, down into the water: the same solids, only their undersides
  const footed: number[] = [];
  for (const s of level.solids) {
    const b = s.box;
    if (!G.footing.tags.includes(s.tag ?? '') || b.max.x < G.west || b.min.x > gorgeEast(G.z1) || b.max.z < G.z1 - 4 || b.min.z > G.z1 + 4 || b.min.y <= G.footing.y) continue;
    b.min.y = G.footing.y;
    footed.push(s.id);
    replaced.push({ kind: 'solid', id: s.id, by: step });
  }
  for (const s of level.solids.filter((q) => footed.includes(q.id) && q.tag === 'curtain-tower' && q.box.min.x > G.west && q.box.min.x < G.west + cs + 0.5)) {
    // (the back stone takes the next id, as the one rib did; the front one an unused id, so nothing built after it is renumbered)
    const used = new Set(level.solids.map((q) => q.id));
    let spare = 1;
    while (used.has(spare)) spare++;
    const [z0, z1] = [s.box.min.z, G.z1 + 1];
    const n = G.rib.tops.length;
    // (each runs 20 cm on under the next: no seam between them)
    G.rib.tops.forEach((y, k) => {
      const sid = k === n - 1 ? Math.max(...used) + 1 : spare;
      level.solids.push({ leg: 4, id: sid, box: { min: { x: G.rib.x0, y: G.footing.y, z: z0 + ((z1 - z0) * k) / n }, max: { x: s.box.min.x, y, z: Math.min(z1, z0 + ((z1 - z0) * (k + 1)) / n + 0.2) } }, material: 'rock', tag: G.rib.tag, slideTop: true });
      replaced.push({ kind: 'solid', id: sid, by: step, added: true });
    });
  }

  // (4) WHAT STOOD THERE: trunks, rocks and decor go; what is built is reported, never moved (the wall and its towers stand)
  const on = (x: number, z: number, m: number) => z > G.z0 - 1 - m && z < G.z1 + 1 + m && x > G.west - m && x < (z <= G.knife.z1 + 1 ? G.knife.at[G.knife.at.length - 1][0] + 1 : gorgeEast(z)) + m;
  const removed: number[] = [];
  const standing: string[] = [];
  level.solids = level.solids.filter((s) => {
    const b = s.box;
    if (!on((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2, 0)) return true;
    // (and the old river's stepping-stone ford, z 704 on seeds 9, 11 and 12: it would hang over the water, a way across)
    if (natural(s) || s.tag === 'stepping-stone') return removed.push(s.id), replaced.push({ kind: 'solid', id: s.id, by: step, removed: true }), false;
    standing.push(`${s.tag ?? s.material} #${s.id}`);
    return true;
  });
  level.decor = level.decor.filter((d) => !on(d.pos.x, d.pos.z, 0) || (replaced.push({ kind: 'decor', id: d.id, by: step, removed: true }), false));
  // (4b) THE KNIFE's CAP STONE
  {
    const c = G.cap;
    const sid = level.solids.reduce((m, s) => Math.max(m, s.id), 0) + 1;
    level.solids.push({ leg: 4, id: sid, box: { min: { x: c.x0, y: c.y0, z: c.z0 }, max: { x: c.x1, y: c.y1, z: c.z1 } }, material: 'rock', tag: c.tag, slideTop: true });
    replaced.push({ kind: 'solid', id: sid, by: step, added: true });
  }
  for (const e of level.spawns.enemies) if (on(e.pos.x, e.pos.z, 0)) standing.push(`enemy at (${e.pos.x.toFixed(0)}, ${e.pos.z.toFixed(0)})`);
  VALLEY_GORGE_OF.set(level, { edited: [...edited], removed, standing, footed, water, zones });
}
