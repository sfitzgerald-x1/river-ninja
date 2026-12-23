// THE FORK IN THE THOUSAND GATES (leg 3's late structure; the user, 2026-12-22: "there should be a split path in the gates that lets
// you hit this route, we should also add a progression gate in front of the parkour challenge ... that requires clearning the ronin on
// the left path AND a blue armored knight on the right path to open").
//
// Where the gates' road bends right, the LEFT PATH goes straight on: three gates open there, so the last one he walks through frames
// it. It crosses the river on stepping stones and meets the far bank's own trail (farBank.ts). The RIGHT PATH is the road as it was.
import type { Level } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { TORII } from '../ascent/kit';
import { Parts } from './kit';
import { LEG3 } from './leg3';
import { smoothWay } from './smoothWay';
import type { JourneyCtx, LegStructures } from './types';

type XZ = [number, number];
/** on or off (one feature: off, the journey is as before it) */
export const GATES_FORK_ON = { on: true };

export const GATES_FORK = {
  /** the left path, from the road's bend to the far bank's trail; straight on from the road's last stretch before the bend */
  left: { width: 3.2, line: [[20.6, 285], [27, 288.9], [34, 292.2], [44, 295], [58, 296], [70, 296], [75, 292.5], [80, 286.4]] as XZ[] },
  /** THE LINK halfway: from the ronin's ground over the river's stones (z 346: `linkStones`) into the red tunnel and to
   *  its shrine, across the waystation's square, which the run on the gate tops leaves free of gates (gateTops.ts) */
  link: { width: 2.6, line: [[90, 343.5], [84, 343.5], [79, 344.5], [73.4, 345.8], [64.5, 346], [57, 349.5], [50.5, 357], [46.16, 359.65], [44.3, 360.55]] as XZ[], lanterns: [7.5, 29, 41] },
  /** THE FOOTBRIDGE over the river 14 m above its fall, where the far bank's trail comes back; then up to the road, where both paths meet */
  bridge: { x0: 74.2, x1: 90.4, z: 416.5, width: 3.2, walk: 2.8 },
  /** the one tree of the far bank's wood in the bridge's mouth: half a metre beside the straight line out of the wood onto the deck, and before its north
   *  rail as he sees it from the wood's edge (the captain, 2026-12-23) */
  mouthTree: [92.2, 414.8] as XZ,
  /** its red rails, to the measure of the stream bridge's (World Art's drawing): the rail's line from the deck's middle, its top over the
   *  deck, half its thickness, how far short of the deck's ends. Their tops are slide-off: at 0.93 m he would vault them into the river.
   *  Their tag is their own, `fork-rail`: the drawing leaves out leg 3's `bridge-rail`s, which it draws with the stream bridge (`gateBridge`) */
  rail: { v: 1.61, top: 0.933, r: 0.15, end: 0.12 },
  top: { width: 3.2, line: [[74.2, 416.5], [73.4, 420.5], [69.5, 424.4], [64, 425.8], [60, 426]] as XZ[] },
  /** THE VIEW ACROSS from the knight's clearing to the maples on the far bank: the bushes and the few trunks standing on this line go, `half` m either
   *  side (none to two trunks of the gates' wood a seed; those beside it hide the other keeper's ground) */
  view: { from: [34, 313.8], to: [64, 325.4], half: 0.4 } as { from: XZ; to: XZ; half: number },
  /** the three gates of the tunnel that stand across it (centres in this box) */
  gates: { x0: 21.9, z0: 286.2, x1: 23.8, z1: 290.4 },
  /** no trunk within `trees` m of the line, no undergrowth within `under` m */
  /** (`rocks`: the terrain's loose boulders by their middles; on seed 2 one stood in the link) */
  clear: { trees: 3.4, under: 2, rocks: 2.6 },
  /** (as close as the old lines' 1.5 m: at 2.4 m he dropped between two at a sprint and hung against the next) */
  stones: { z: 296, every: 1.5, r: 0.6 },
  /** THE LINK's STONES. The terrain lays old ones there on some seeds only (seed 1: four, about 3 m apart): these fill what is missing, so
   *  that he runs across without a jump on every seed. `r`, `top` (over the water): as the fork's others. Middle to middle: `every` is
   *  aimed at, `most` never passed (the rule is 1.6 m; 1 cm kept for rounding), two new ones no nearer than `least`. `old`: clear of an old
   *  stone's edge (the rule: 0.1 m). `side`: how far off the link's line a stone may stand, new or counted on. `past`: how far past the
   *  water's edge an end stone's middle may stand. `lip`: an old stone ending this near the water's edge needs no other (he is 0.7 m wide) */
  linkStones: { r: 0.6, top: 0.25, every: 1.4, most: 1.59, least: 1.25, old: 0.11, side: 0.8, past: 1.2, lip: 0.25 },
  /** lanterns in pairs, one on each side of a path: how far along, how far off the line */
  lanterns: { left: [7.5, 14.5, 22, 30], off: 2.6 },
  /** the road's stone paving runs this far into the left path, up to one red gate of its own: from inside the tunnel it reads as a second way in */
  entry: { paved: 11, gate: 10.5, lantern: 4.2 },
  /** red maple scrub (drawn only) at the left path's mouth: the camera looks down the tunnel, so what glows at its end must be low.
   *  [metres along, metres off the line (+: his left), size] */
  glow: [[12.5, 3.5, 1.15], [15, 4.2, 1.3], [18, 3.7, 1.2], [21, 4.4, 1.3], [12.8, -3.6, 1.2], [15.2, -3.4, 1.3], [17, -4.6, 1.35], [19.5, -3.8, 1.25], [22, -4.6, 1.3], [25, -3.9, 1.2]] as [number, number, number][],
} as const;

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export function journeyGatesFork(ctx: JourneyCtx): LegStructures {
  const F = GATES_FORK;
  const P = new Parts(ctx.terrain, 3, 0);
  const phys = new PhysicsWorld({ terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  const th = (x: number, z: number) => P.hf.height(x, z);
  // ------------------------------------------------------------------------------------------------ the three ways
  const none = { trees: false, undergrowth: false, zones: false };
  const clear = (x: number, z: number, r: number, what: Parameters<Parts['clear']>[4]) => P.clear(x - r, z - r, x + r, z + r, { ...none, ...what });
  const way = (id: string, points: readonly XZ[], width: number) => {
    const l = smoothWay(points);
    P.out.paths.push({ id, points: l.map(([x, z]) => ({ x: r3(x), y: r3(th(x, z)), z: r3(z) })), width, surface: 'earth' });
    for (const [x, z] of l) {
      clear(x, z, F.clear.trees, { trees: true });
      clear(x, z, F.clear.under, { undergrowth: true });
      clear(x, z, F.clear.rocks, { rocks: true });
    }
    return l;
  };
  const line = way('gates-fork-left', F.left.line, F.left.width);
  const link = way('gates-fork-link', F.link.line, F.link.width);
  way('gates-fork-top', F.top.line, F.top.width);
  clear(F.mouthTree[0], F.mouthTree[1], 0.5, { trees: true });
  P.out.checks.road = line.map(([x, z]) => ({ x, y: th(x, z), z }));
  for (let t = 0; t <= 1.0001; t += 1 / 92) clear(F.view.from[0] + (F.view.to[0] - F.view.from[0]) * t, F.view.from[1] + (F.view.to[1] - F.view.from[1]) * t, F.view.half, { trees: true });
  P.clear(F.gates.x0, F.gates.z0, F.gates.x1, F.gates.z1, { ...none, gates: true });
  // ------------------------------------------------------------------------------------------------ the lanterns
  /** the point `m` metres along a way (the left path), and its direction there */
  const along = (m: number, way: readonly (readonly [number, number])[] = line) => {
    let s = 0;
    for (let i = 1; ; i++) {
      const [a, b] = [way[i - 1], way[i]];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (m <= s + L || i === way.length - 1) return { x: a[0] + ((b[0] - a[0]) * (m - s)) / L, z: a[1] + ((b[1] - a[1]) * (m - s)) / L, ex: (b[0] - a[0]) / L, ez: (b[1] - a[1]) / L };
      s += L;
    }
  };
  for (const q of [...F.lanterns.left.map((m) => along(m)), ...F.link.lanterns.map((m) => along(m, link))]) {
    for (const side of [-1, 1]) {
      const [x, z] = [r3(q.x + q.ez * side * F.lanterns.off), r3(q.z - q.ex * side * F.lanterns.off)];
      if (![[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]].some(([dx, dz]) => phys.waterAt(x + dx, z + dz))) P.decor('stoneLantern', x, z, { yaw: r3(Math.atan2(q.ex, q.ez)) });
    }
  }
  {
    // (one more on his left right at the opening; on his right there runs the road)
    const q = along(F.entry.lantern);
    P.decor('stoneLantern', r3(q.x + q.ez * F.lanterns.off), r3(q.z - q.ex * F.lanterns.off), { yaw: r3(Math.atan2(q.ex, q.ez)) });
  }
  F.glow.forEach(([m, off, scale], i) => {
    const q = along(m);
    P.decor('maple', r3(q.x + q.ez * off), r3(q.z - q.ex * off), { yaw: r3((i * 2.4) % 6.283), scale, tag: 'shrub' });
  });
  // ------------------------------------------------------------------------------------------------ the way in: the paving, one red gate
  const paved: XZ[] = [];
  for (let m = 0; m <= F.entry.paved; m += 1) paved.push([along(m).x, along(m).z]);
  P.out.paths.push({ id: 'gates-fork-paving', points: paved.map(([x, z]) => ({ x: r3(x), y: r3(th(x, z)), z: r3(z) })), width: 2.6, surface: 'stone' });
  {
    const q = along(F.entry.gate);
    const yaw = Math.atan2(q.ex, q.ez);
    const sc = LEG3.gate.scale;
    P.decor('torii', q.x, q.z, { yaw, scale: sc, tag: 'tunnel' });
    const r = (TORII.postD * sc) / 2;
    for (const side of [-1, 1]) {
      const [x, z] = [q.x + Math.cos(yaw) * side * TORII.postX * sc, q.z - Math.sin(yaw) * side * TORII.postX * sc];
      const g = P.range(x - r, z - r, x + r, z + r);
      // (nobody can rest on its posts' tops: they stand within a throw of the knight's ground)
      Object.assign(P.solid(box3(x - r, g.min - 0.6, z - r, x + r, g.max + TORII.postH * sc, z + r), 'wood', { tag: 'torii-post', shape: 'cylinder' }), { climbable: false, slideTop: true });
    }
  }
  // ------------------------------------------------------------------------------------------------ the river's stones
  const S = F.stones;
  const spots: number[] = [];
  for (let x = 54; x <= 76; x += S.every) spots.push(r3(x));
  const wet = spots.map((x) => phys.waterAt(x, S.z));
  const [first, last] = [wet.findIndex((w) => !!w), wet.map((w) => !!w).lastIndexOf(true)];
  const boxes = [];
  if (first >= 0) {
    const surf = Math.max(...wet.flatMap((w) => (w ? [w.surfaceY] : [])));
    for (let i = Math.max(0, first - 1); i <= Math.min(spots.length - 1, last + 1); i++) {
      const x = spots[i];
      const g = P.range(x - S.r, S.z - S.r, x + S.r, S.z + S.r);
      boxes.push(P.solid(box3(x - S.r, g.min - 0.4, S.z - S.r, x + S.r, Math.max(surf + 0.25, g.max + 0.15), S.z + S.r), 'rock', { tag: 'stepping-stone', shape: 'cylinder', key: `fork-stone-${i}` }).box);
    }
  }
  P.out.checks.stones.push({ name: "the fork's stones", boxes });
  // ------------------------------------------------------------------------------------------------ the footbridge
  {
    const B = F.bridge;
    const top = r3(Math.max(th(B.x0, B.z), th(B.x1, B.z)) + 0.05);
    P.deck('fork-footbridge', B.x0, B.z, B.x1, B.z, B.width, top);
    P.out.paths.push({ id: 'fork-footbridge', points: [{ x: B.x1, y: top, z: B.z }, { x: B.x0, y: top, z: B.z }], width: B.walk, surface: 'boards' });
    const R = F.rail;
    for (const side of [-1, 1])
      Object.assign(P.solid(box3(B.x0 + R.end, top - 0.32, B.z + side * R.v - R.r, B.x1 - R.end, r3(top + R.top), B.z + side * R.v + R.r), 'wood', { tag: 'fork-rail' }), { climbable: false, slideTop: true });
  }
  // ------------------------------------------------------------------------------------------------ the link's stones
  // (last of the fork's solids: none of its others takes a new id)
  /** the row from bank to bank, old stones and new, in order along the link; the new ones are built */
  function linkStones(): Box3[] {
    const K = F.linkStones;
    const STEP = 0.1;
    const at = (s: number, v: number) => { const q = along(s, link); return { x: q.x + q.ez * v, z: q.z - q.ex * v }; };
    /** the water's surface across a stone's width at `s` m along the link (null: dry) */
    const surface = (s: number) => {
      const ys = [-1, -0.5, 0, 0.5, 1].flatMap((k) => { const q = at(s, k * K.r); const w = phys.waterAt(q.x, q.z); return w ? [w.surfaceY] : []; });
      return ys.length ? Math.max(...ys) : null;
    };
    const length = link.slice(1).reduce((m, q, i) => m + Math.hypot(q[0] - link[i][0], q[1] - link[i][1]), 0);
    const steps = Array.from({ length: Math.floor(length / STEP) + 1 }, (_, i) => i * STEP);
    const water = steps.flatMap((s) => { const y = surface(s); return y === null ? [] : [{ s, y }]; });
    if (!water.length) return [];
    /** the first dry step on either side */
    const [a, b] = [water[0].s - STEP, water[water.length - 1].s + STEP];
    type Spot = { s: number; v: number; x: number; z: number; r: number; old?: Box3 };
    const old: Spot[] = ctx.ground.solids.filter((q) => q.tag === 'stepping-stone').map((q) => {
      const [x, z] = [(q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2];
      let [s, v] = [0, Infinity];
      for (const t of steps) { const p = at(t, 0); const d = Math.hypot(p.x - x, p.z - z); if (d < v) [s, v] = [t, d]; }
      return { s, v, x, z, r: Math.max(q.box.max.x - q.box.min.x, q.box.max.z - q.box.min.z) / 2, old: q.box };
    }).filter((q) => q.v < 3 && q.s > a - 2 && q.s < b + 2);
    // every place a stone can stand (new ones on a 0.1 m lattice), then the cheapest row through them: few new stones, near the line, evenly
    // apart. A gap over `most` costs more than any row without one, so it stands only where nothing fits (the test then says so)
    const spots = old.filter((q) => q.v <= K.side);
    const wide = Math.round(K.side / STEP);
    for (let s = a - K.past; s <= b + K.past + 1e-6; s += STEP)
      for (let k = -wide; k <= wide; k++) {
        const q = at(s, k * STEP);
        if (old.every((o) => Math.hypot(o.x - q.x, o.z - q.z) >= o.r + K.r + K.old)) spots.push({ s, v: k * STEP, ...q, r: K.r });
      }
    spots.sort((p, q) => p.s - q.s);
    const own = (q: Spot) => (q.old ? 0 : 1 + 1.5 * q.v * q.v);
    /** what it costs to end the row here, `past` m past the water's edge (+: on the bank) */
    const end = (q: Spot, past: number) => (q.old ? (past + q.r >= -K.lip ? 0 : Infinity) : past >= -1e-6 ? 0.3 * past : Infinity);
    const cost: number[] = [];
    const from: number[] = [];
    let last = -1;
    let least = Infinity;
    spots.forEach((q, i) => {
      cost[i] = end(q, a - q.s) + own(q);
      from[i] = -1;
      for (let j = i - 1; j >= 0 && q.s - spots[j].s <= 3.6; j--) {
        const p = spots[j];
        // (0.7 m further along at least: the one after next can never touch this one)
        if (q.s - p.s < 0.7) continue;
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        if (!p.old && !q.old && d < K.least) continue;
        const c = cost[j] + own(q) + (d <= K.most ? 0.2 * (d - K.every) ** 2 : 50 * d);
        if (c < cost[i]) [cost[i], from[i]] = [c, j];
      }
      const whole = cost[i] + end(q, q.s - b);
      if (whole < least) [least, last] = [whole, i];
    });
    const row: Spot[] = [];
    for (let i = last; i >= 0; i = from[i]) row.unshift(spots[i]);
    return row.map((q, i) => {
      if (q.old) return box3(q.old.min.x, q.old.min.y, q.old.min.z, q.old.max.x, q.old.max.y, q.old.max.z);
      const top = water.reduce((m, w) => (Math.abs(w.s - q.s) < Math.abs(m.s - q.s) ? w : m)).y + K.top;
      const g = P.range(q.x - K.r, q.z - K.r, q.x + K.r, q.z + K.r);
      return P.solid(box3(q.x - K.r, Math.min(g.min, top) - 0.4, q.z - K.r, q.x + K.r, top, q.z + K.r), 'rock', { tag: 'stepping-stone', shape: 'cylinder', key: `link-stone-${i}` }).box;
    });
  }
  // (none of these clears takes a zone: the far bank's slow ground is laid clear of them, farBank.ts)
  for (const c of P.out.clear) c.zones = false;
  P.out.checks.stones.push({ name: "the link's stones", boxes: linkStones() });
  return P.out;
}
