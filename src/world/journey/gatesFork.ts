// THE FORK IN THE THOUSAND GATES (leg 3's late structure; the user, 2026-12-22: "there should be a split path in the gates that lets
// you hit this route, we should also add a progression gate in front of the parkour challenge ... that requires clearning the ronin on
// the left path AND a blue armored knight on the right path to open").
//
// Where the gates' road bends right, the LEFT PATH goes straight on: three gates open there, so the last one he walks through frames
// it. It crosses the river on stepping stones and meets the far bank's own trail (farBank.ts). The RIGHT PATH is the road as it was.
// With the Watch (watchTower.ts) the left path crosses further up, over the terrain's own stepping stones; its line is WATCH.left.
import type { Level } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { TORII } from '../ascent/kit';
import { Parts } from './kit';
import { LEG3 } from './leg3';
import { smoothWay } from './smoothWay';
import type { JourneyCtx, LegStructures } from './types';
import { WATCH, WATCH_ON } from './watchTower';

type XZ = [number, number];
/** on or off (one feature: off, the journey is as before it) */
export const GATES_FORK_ON = { on: true };

export const GATES_FORK = {
  /** the left path, from the road's bend to the far bank's trail; straight on from the road's last stretch before the bend */
  left: { width: 3.2, line: [[20.6, 285], [27, 288.9], [34, 292.2], [44, 295], [58, 296], [70, 296], [75, 292.5], [80, 286.4]] as XZ[] },
  /** THE LINK halfway: from the ronin's ground over the old stepping stones (z 346) into the red tunnel and to
   *  its shrine, through the opening where the run on the gate tops leaves its sixth gate out (gateTops.ts) */
  link: { width: 2.6, line: [[90, 343.5], [84, 343.5], [79, 344.5], [73.4, 345.8], [64.5, 346], [57, 349.5], [50.5, 357], [46.16, 359.65], [44.3, 360.55]] as XZ[], lanterns: [7.5, 29, 41] },
  /** THE FOOTBRIDGE over the river 14 m above its fall, where the far bank's trail comes back; then up to the road, where both paths meet */
  bridge: { x0: 74.2, x1: 90.4, z: 416.5, width: 3.2, walk: 2.8 },
  /** its red rails, to the measure of the stream bridge's (World Art's drawing): the rail's line from the deck's middle, its top over the
   *  deck, half its thickness, how far short of the deck's ends. Their tops are slide-off: at 0.93 m he would vault them into the river.
   *  Their tag is their own, `fork-rail`: the drawing leaves out leg 3's `bridge-rail`s, which it draws with the stream bridge (`gateBridge`) */
  rail: { v: 1.61, top: 0.933, r: 0.15, end: 0.12 },
  top: { width: 3.2, line: [[74.2, 416.5], [73.4, 420.5], [69.5, 424.4], [64, 425.8], [60, 426]] as XZ[] },
  /** THE VIEW ACROSS from the knight's clearing to the maples on the far bank: the bushes standing on this line go, `half` m either side
   *  (on the shipped seed no trunk is that near it; the trunks beside it hide the other keeper's ground) */
  view: { from: [34, 313.8], to: [64, 325.4], half: 0.4 } as { from: XZ; to: XZ; half: number },
  /** the three gates of the tunnel that stand across it (centres in this box) */
  gates: { x0: 21.9, z0: 286.2, x1: 23.8, z1: 290.4 },
  /** no trunk within `trees` m of the line, no undergrowth within `under` m */
  clear: { trees: 3.4, under: 2 },
  /** (as close as the old lines' 1.5 m: at 2.4 m he dropped between two at a sprint and hung against the next) */
  stones: { z: 296, every: 1.5, r: 0.6 },
  /** lanterns in pairs, one on each side of a path: how far along, how far off the line */
  lanterns: { left: [7.5, 14.5, 22, 30], off: 2.6 },
  /** m: so far along, the left path is the same with the Watch and without it */
  mouth: 25,
  /** the road's stone paving runs this far into the left path, up to one red gate of its own: from inside the tunnel it reads as a second way in */
  entry: { paved: 11, gate: 10.5, lantern: 4.2 },
  /** red maple scrub (drawn only) at the left path's mouth: the camera looks down the tunnel, so what glows at its end must be low.
   *  [metres along, metres off the line (+: his left), size] */
  glow: [[12.5, 3.5, 1.15], [15, 4.2, 1.3], [18, 3.7, 1.2], [21, 4.4, 1.3], [12.8, -3.6, 1.2], [15.2, -3.4, 1.3], [17, -4.6, 1.35], [19.5, -3.8, 1.25], [22, -4.6, 1.3], [25, -3.9, 1.2]] as [number, number, number][],
} as const;

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** THE CROSSING WITH THE WATCH: the terrain's old stones stay; new ones stand only in the gaps between them and beside them, on to the dry
 *  bank. Returns all of them in order across the river */
function watchStones(ctx: JourneyCtx, P: Parts, phys: PhysicsWorld): Box3[] {
  const W = WATCH.stones;
  const S = GATES_FORK.stones;
  const at = (b: Box3) => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2, top: b.max.y });
  const boxes = ctx.ground.solids
    .filter((q) => q.tag === 'stepping-stone')
    .map((q) => q.box)
    .filter((b) => at(b).x > W.x0 && at(b).x < W.x1 && Math.abs(at(b).z - W.z) < W.off);
  let n = 0;
  const put = (x: number, z: number, top: number) => {
    const g = P.range(x - S.r, z - S.r, x + S.r, z + S.r);
    const box = P.solid(box3(x - S.r, Math.min(g.min, top) - 0.4, z - S.r, x + S.r, top, z + S.r), 'rock', { tag: 'stepping-stone', shape: 'cylinder', key: `fork-stone-${n++}` }).box;
    boxes.push(box);
    return at(box);
  };
  if (!boxes.length) {
    // (a seed whose terrain laid none here: the row starts in the middle of the water)
    const x = (W.x0 + W.x1) / 2;
    const w = phys.waterAt(x, W.z);
    if (!w) return boxes;
    put(x, W.z, w.surfaceY + 0.25);
  }
  const old = boxes.map(at).sort((a, b) => a.x - b.x);
  for (let i = 1; i < old.length; i++) {
    const [a, b] = [old[i - 1], old[i]];
    const parts = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / W.most - 1e-6);
    for (let k = 1; k < parts; k++) put(a.x + ((b.x - a.x) * k) / parts, a.z + ((b.z - a.z) * k) / parts, a.top + ((b.top - a.top) * k) / parts);
  }
  for (const [end, dir] of [[old[0], -1], [old[old.length - 1], 1]] as const)
    for (let x = end.x + dir * S.every; x > W.x0 - 4 && x < W.x1 + 4; x += dir * S.every) {
      const wet = !!phys.waterAt(x, W.z);
      // (dry ground as high as the stones needs none)
      if (!wet && P.hf.height(x, W.z) >= end.top - 0.1) break;
      put(x, W.z, end.top);
      if (!wet) break;
    }
  return boxes.sort((a, b) => at(a).x - at(b).x);
}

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
    }
    return l;
  };
  const line = way('gates-fork-left', WATCH_ON.on ? WATCH.left : F.left.line, F.left.width);
  const link = way('gates-fork-link', F.link.line, F.link.width);
  way('gates-fork-top', F.top.line, F.top.width);
  P.out.checks.road = line.map(([x, z]) => ({ x, y: th(x, z), z }));
  for (let t = 0; t <= 1.0001; t += 1 / 92) clear(F.view.from[0] + (F.view.to[0] - F.view.from[0]) * t, F.view.from[1] + (F.view.to[1] - F.view.from[1]) * t, F.view.half, { trees: true });
  P.clear(F.gates.x0, F.gates.z0, F.gates.x1, F.gates.z1, { ...none, gates: true });
  // ------------------------------------------------------------------------------------------------ the lanterns
  // (its first metres are laid out on the line as it is without the Watch: nothing at the mouth moves by even a millimetre)
  const mouth = WATCH_ON.on ? smoothWay(F.left.line) : line;
  /** the point `m` metres along a way (the left path's mouth), and its direction there */
  const along = (m: number, way: readonly (readonly [number, number])[] = mouth) => {
    let s = 0;
    for (let i = 1; ; i++) {
      const [a, b] = [way[i - 1], way[i]];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (m <= s + L || i === way.length - 1) return { x: a[0] + ((b[0] - a[0]) * (m - s)) / L, z: a[1] + ((b[1] - a[1]) * (m - s)) / L, ex: (b[0] - a[0]) / L, ez: (b[1] - a[1]) / L };
      s += L;
    }
  };
  for (const q of [...F.lanterns.left.map((m) => along(m, m > F.mouth ? line : mouth)), ...F.link.lanterns.map((m) => along(m, link))]) {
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
  const boxes: Box3[] = [];
  if (WATCH_ON.on) boxes.push(...watchStones(ctx, P, phys));
  const spots: number[] = [];
  if (!WATCH_ON.on) for (let x = 54; x <= 76; x += S.every) spots.push(r3(x));
  const wet = spots.map((x) => phys.waterAt(x, S.z));
  const [first, last] = [wet.findIndex((w) => !!w), wet.map((w) => !!w).lastIndexOf(true)];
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
  // (none of these clears takes a zone: the far bank's slow ground is laid clear of them, farBank.ts)
  for (const c of P.out.clear) c.zones = false;
  return P.out;
}
