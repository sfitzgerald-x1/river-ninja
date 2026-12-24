// THE DEN's PLACE beside the Dragon Empress's castle: the round glade at the end of the trail through her woods (empressWoods.ts). One
// great red maple stands in it, 27 m tall, with a roofed well at its foot; round them the wood is all green, so that its crown is seen
// from the road before her torii and from where the trail begins. The maples in that sight lane are taken out, and a summer one is planted for
// each elsewhere in the wood, where there is room; boulders in the lane or the trail's way go, and the autumn maples round the glade turn green.
//
// The place alone: the guardians, the levelled ground of the clearing and the well's rule come from others. No enemy, no ground change.
// Applied last of all late pieces, so no id built before it moves (the palace's, built after, do). OFF by default (`DEN_ON`): the level is then exactly as without it.
// Every plant draws from numbers of its own, so one more or fewer never shifts the others.
import type { Decor, Solid } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius } from '../trunks';
import { along, DEN_WAY_ON, EMPRESS_WOODS, EMPRESS_WOODS_TAG, empressGround, inCrownLane, inDirectWay, summerLook, summerTree } from './empressWoods';
import { heartWell } from './heartWell';
import { Parts } from './kit';
import type { JourneyCtx, LegStructures, SolidSpec } from './types';

type P2 = readonly [number, number];
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export const DEN_ON = { on: true };

export const DEN = {
  /** the great maple, in the glade's middle. `scale`: 27 m tall (a maple is `lane.maple` m at scale 1), its crown 9 m over the lane's
   *  line at the tree. `seed`: the old, thickest trunk of the three drawn. `r`: the bole with its root flare, a round he circles in a
   *  fight; `up`: over any jump, so its top is never reached; `under`: down into sloping ground, as every trunk here */
  tree: { at: EMPRESS_WOODS.glade.at as P2, scale: 27 / EMPRESS_WOODS.lane.maple, seed: 48, yaw: 0, r: 1.5, under: 0.6, up: 12, tag: 'den-maple' },
  /** the well at its foot (heartWell.ts), 4.5 m east of the trunk's middle: 1.85 m free between trunk and body (`HEART_WELL.gap`: the
   *  least). `yaw`: its open side to the trail's end */
  well: { at: [66.5, 248] as P2, yaw: -2.37 },
  /** two ordinary summer trees at the clearing's edge, for the berserker's rush to end against (the lead, 2026-12-22). `keep`: m from the
   *  great tree's middle to their bark, so that the ring round it stays free; `shift`: so far at most they give way to what stands there */
  rim: { at: [[48.5, 254.6], [58, 262.5]] as P2[], look: { scale: 1, seed: 48, yaw: 0 }, keep: 13.6, shift: 2.5 },
  /** a tree, not scrub: over this scale (the planted maples begin at 0.75, the legs' scrub ends at 0.45) */
  grown: 0.7,
  /** the lane: a maple within `near` m of the glade's middle stands under the great crown and hides nothing of it */
  lane: { near: 16 },
  /** boulders he would have to walk round (`trail`: m from its line to the stone's side) or that hide the crown; lower ones stay */
  boulder: { tall: 2, trail: 2.5 },
  /** half a clear box's side: a tree and its trunk share one middle (to 1 cm), and trees stand metres apart */
  clear: 0.3,
  /** a new tree for each one taken: rings `step` m apart round the old place, `far` m at most. Where the wood is too full for
   *  one there, none comes: it stays thick round the gap all the same (den.test.ts). Those taken out of the view through the torii find
   *  no place near it, for nothing may stand there: on seeds 1-6 the farthest went 45 m */
  again: { step: 0.5, far: 60 },
  /** round the great tree nothing else is red, up to the rocks under the thousand gates, whose autumn begins there */
  green: { r: 45, top: 40 },
  /** further trees in the open meadow: at most so many; candidates one to a square of `step` m; `space`: m to any other tree, wider than
   *  the wood's own 3.7, so that they fill gaps only; first within `path` m of the trail and the road, where he sees them */
  more: 40,
  meadow: { step: 2.2, space: 4.5, path: 25 },
} as const;

/** the decor kinds a clear with `trees` takes (apply.ts) */
const TREES = new Set<Decor['kind']>(['pine', 'maple', 'blossom', 'bamboo']);
const mid = (s: { box: Solid['box'] }): P2 => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];
const apart = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** `late`: the solids of the gates' wood and of the Empress's woods, which `ctx.ground` does not hold yet */
export function journeyDen(ctx: JourneyCtx, late: readonly SolidSpec[] = []): LegStructures {
  const D = DEN, W = EMPRESS_WOODS, T = D.tree.at;
  const P = new Parts(ctx.terrain, 2, 0);
  const h = (x: number, z: number) => P.hf.height(x, z);
  const round = ([x, z]: P2, r: number, y0: number, y1: number) => box3(x - r, y0, z - r, x + r, y1, z + r);

  // 1. the great tree (no `slideTop`: a solid tagged 'trunk' is never a place to stand nor a hold, whatever its width — the motor's `isTree`)
  const ty = h(...T);
  P.decor('maple', T[0], T[1], { y: ty, scale: D.tree.scale, seed: D.tree.seed, yaw: D.tree.yaw, tag: D.tree.tag });
  Object.assign(P.solid(round(T, D.tree.r, ty - D.tree.under, ty + D.tree.up), 'wood', { tag: 'trunk', shape: 'cylinder' }), { climbable: false, cameraTag: 'duel-tree' });

  // 2. the well
  heartWell(P, D.well.at, D.well.yaw);

  // what goes: the grown maples in the lane, the autumn ones round the great tree, the boulders
  const ground = ctx.ground;
  const place = (d: Decor): P2 => [d.pos.x, d.pos.z];
  const trunks = ground.solids.filter((s) => s.tag === 'trunk');
  const trunkOf = (d: Decor) => trunks.find((s) => apart(mid(s), place(d)) <= 0.01);
  const maples = ground.decor.filter((d) => d.kind === 'maple' && d.tag !== 'shrub' && d.scale > D.grown);
  const taken = maples.filter((d) => apart(place(d), T) > D.lane.near && (inCrownLane(h, d.pos.x, d.pos.y, d.pos.z, d.scale) || inDirectWay(d.pos.x, d.pos.z)));
  const outOfLane = new Set(taken);
  const autumn = maples.filter((d) => !outOfLane.has(d) && !d.tag?.includes('summer') && apart(place(d), T) < D.green.r && d.pos.y < D.green.top);
  // (a clear with `rocks` takes only solids tagged 'rock' that are cylinders: the round scenery boulders, never rock work)
  const stones = ground.solids.filter((s) => s.tag === 'rock' && s.shape === 'cylinder');
  const boulders = stones.filter((s) => {
    const [x, z] = mid(s), top = s.box.max.y;
    if (top - h(x, z) <= D.boulder.tall) return false;
    const r = Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) / 2;
    // (scale 0: the lane's own strip without a crown's width, and the stone's top as the height that reaches in)
    return along(W.trail.line, x, z) - r < D.boulder.trail || inCrownLane(h, x, top, z, 0);
  });

  // 3. out of the lane: a box round each middle that holds that one thing, smaller where another of its sort stands closer
  const lateTrunks = late.filter((s) => s.tag === 'trunk').map(mid);
  const treePlaces: P2[] = [...ground.decor.filter((d) => TREES.has(d.kind)).map(place), ...trunks.map(mid), ...lateTrunks];
  const stonePlaces = stones.map(mid);
  const clearOne = ([x, z]: P2, others: readonly P2[], rocks: boolean) => {
    let half: number = D.clear;
    // (within 2 cm: the thing itself, or its trunk)
    for (const [a, b] of others) {
      const d = Math.max(Math.abs(a - x), Math.abs(b - z));
      if (d > 0.02) half = Math.min(half, d * 0.9);
    }
    P.clear(x - half, z - half, x + half, z + half, { trees: !rocks, undergrowth: false, zones: false, rocks });
  };
  for (const d of [...taken, ...autumn]) clearOne(place(d), treePlaces, false);
  for (const s of boulders) clearOne(mid(s), stonePlaces, true);

  // 5. green around the one red: the same tree in its place, in the wood's summer look, on an equal trunk (as `fitTrunks` leaves it at the
  // build's end). Before 4 and 6: it stands where it stood, and they keep off it
  for (const d of autumn) {
    P.out.decor.push({ kind: d.kind, pos: { ...d.pos }, yaw: d.yaw, scale: d.scale, seed: d.seed, tag: EMPRESS_WOODS_TAG });
    const was = trunkOf(d);
    const r = trunkBaseRadius(d.kind, d.scale, d.seed, d.tag);
    if (!was || r === null) continue;
    const s = P.solid(round(place(d), r, was.box.min.y, h(...place(d)) + TRUNK_COLUMN_HEIGHT), 'wood', { tag: 'trunk', shape: 'cylinder' });
    s.climbable = false;
    if (was.slideTop) s.slideTop = true;
  }

  // (the two trees at the clearing's edge: on the nearest place to their own with room for a body on every side)
  const rim: { x: number; z: number }[] = [];
  for (const [x0, z0] of D.rim.at) {
    const r = trunkBaseRadius('maple', D.rim.look.scale, D.rim.look.seed) as number;
    const free = ([x, z]: P2) => apart([x, z], T) - r >= D.rim.keep && [...ground.solids, ...late].every(({ box: b }) => Math.max(b.min.x - x, x - b.max.x, b.min.z - z, z - b.max.z) >= r + W.tree.gap);
    const spots: P2[] = [];
    for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) spots.push([r3(x0 + i / 4), r3(z0 + j / 4)]);
    const at = spots.filter((q) => apart(q, [x0, z0]) <= D.rim.shift && free(q)).sort((a, b) => apart(a, [x0, z0]) - apart(b, [x0, z0]))[0];
    if (!at) continue;
    summerTree(P, ...at, D.rim.look);
    rim.push({ x: at[0], z: at[1] });
  }

  // 4. a summer tree for each maple taken, by the wood's own rules, on the nearest place that keeps them (what is taken stands in no way)
  const gone = new Set<Solid>([...taken.flatMap((d) => trunkOf(d) ?? []), ...boulders]);
  const G = empressGround({ ...ctx, ground: { ...ground, solids: ground.solids.filter((s) => !gone.has(s)) } }, [...late, ...P.out.solids]);
  const wood: P2[] = [...lateTrunks, ...rim.map((q): P2 => [q.x, q.z])];
  const again: { of: number; x: number; z: number; off: number }[] = [];
  const noPlace: number[] = [];
  for (const d of taken) {
    // (its numbers from its own place: another maple more or fewer changes none of them)
    const rng = new Rng((Math.imul(ctx.seed, 73856093) ^ Math.imul(Math.round(d.pos.x * 1000), 19349663) ^ Math.imul(Math.round(d.pos.z * 1000), 83492791)) >>> 0);
    const look = summerLook([rng.next(), rng.next(), rng.next()]), turn = rng.range(0, Math.PI * 2);
    let to: P2 | null = null;
    for (let m = 0; m < D.again.far && !to; m += D.again.step) {
      const n = Math.max(1, Math.ceil((Math.PI * 2 * m) / D.again.step));
      for (let k = 0; k < n && !to; k++) {
        const a = turn + (Math.PI * 2 * k) / n;
        const q: P2 = [r3(d.pos.x + m * Math.sin(a)), r3(d.pos.z + m * Math.cos(a))];
        if (wood.every((p) => apart(p, q) >= W.tree.space) && G.treeAt(...q) && G.treeFits(...q, look)) to = q;
      }
    }
    if (!to) { noPlace.push(d.id); continue; }
    summerTree(P, ...to, look);
    wood.push(to);
    again.push({ of: d.id, x: to[0], z: to[1], off: r3(apart(to, place(d))) });
  }

  // 6. more trees where the meadow is still open: each time the candidate with the most room round it, the paths' own first
  const others: P2[] = [
    T, ...wood, ...trunks.filter((s) => !gone.has(s)).map(mid),
    ...ground.decor.filter((d) => TREES.has(d.kind) && d.tag !== 'shrub' && !outOfLane.has(d)).map(place),
  ];
  const roomAt = (q: P2) => others.reduce((m, p) => Math.min(m, apart(p, q)), Infinity);
  const paths: readonly (readonly P2[])[] = [W.trail.line, ...W.road.lines];
  const rng = new Rng(ctx.seed * 6151 + 29);
  let open: { q: P2; look: ReturnType<typeof summerLook>; room: number; path: boolean }[] = [];
  for (let gz = G.whole.z0; gz < G.whole.z1; gz += D.meadow.step)
    for (let gx = G.whole.x0; gx < G.whole.x1; gx += D.meadow.step) {
      // (all five drawn for every candidate, whether it stands or not)
      const q: P2 = [r3(gx + rng.range(0, D.meadow.step)), r3(gz + rng.range(0, D.meadow.step))];
      const look = summerLook([rng.next(), rng.next(), rng.next()]);
      if (!G.inside(...q, 0.9)) continue;
      const room = roomAt(q);
      if (room < D.meadow.space || !G.treeAt(...q) || !G.treeFits(...q, look)) continue;
      open.push({ q, look, room, path: paths.some((l) => along(l, ...q) <= D.meadow.path) });
    }
  const more: { x: number; z: number; room: number }[] = [];
  while (more.length < D.more && open.length) {
    const best = open.reduce((a, b) => (a.path !== b.path ? (a.path ? a : b) : b.room > a.room ? b : a));
    summerTree(P, ...best.q, best.look);
    more.push({ x: best.q[0], z: best.q[1], room: r3(best.room) });
    open = open.map((c) => ({ ...c, room: Math.min(c.room, apart(c.q, best.q)) })).filter((c) => c.room >= D.meadow.space);
  }

  // 6b. subtle trodden-grass path (groups of 2-3 half-sunk flat stepping stones + narrow undergrowth clear, no road or lanterns) & extra bank cover (Captain 7585018d, bedc1ca1, b0f5ebf1)
  if (DEN_WAY_ON.on) {
    const wayRng = new Rng(ctx.seed * 8831 + 17);
    const trailPts: readonly P2[] = [...W.trail.line, [60, 245]];
    // Sample a continuous polyline with arc-length s, placing organic groups of 2-3 half-sunk stones (~1.05 m apart in a group, ~2.2 m gap between groups)
    const segs: { a: P2; b: P2; len: number; s0: number; nx: number; nz: number }[] = [];
    let total = 0;
    for (let i = 1; i < trailPts.length; i++) {
      const a = trailPts[i - 1], b = trailPts[i], len = apart(a, b);
      if (len < 1e-4) continue;
      segs.push({ a, b, len, s0: total, nx: -(b[1] - a[1]) / len, nz: (b[0] - a[0]) / len });
      total += len;
    }
    const atS = (s: number): P2 => {
      const seg = segs.find((g) => s <= g.s0 + g.len) ?? segs[segs.length - 1];
      const t = Math.max(0, Math.min(1, (s - seg.s0) / seg.len));
      const sway = Math.sin(s * 0.28) * 0.4;
      return [r3(seg.a[0] + (seg.b[0] - seg.a[0]) * t + seg.nx * sway), r3(seg.a[1] + (seg.b[1] - seg.a[1]) * t + seg.nz * sway)];
    };
    // Narrow trodden undergrowth clear every 1.8 m along the winding line
    for (let s = 1; s < total - 0.5; s += 1.8) {
      const [px, pz] = atS(s);
      P.clear(px - 1.3, pz - 1.3, px + 1.3, pz + 1.3, { trees: false, undergrowth: true, zones: false, rocks: false });
    }
    // Groups of 2-3 larger half-sunk flat stepping stones (decor only, no collision)
    let s = 1.5, grp = 0;
    while (s < total - 1.0) {
      const count = grp++ % 2 === 0 ? 3 : 2;
      for (let k = 0; k < count && s < total - 0.8; k++) {
        const [px, pz] = atS(s);
        const sx = r3(px + wayRng.range(-0.2, 0.2)), sz = r3(pz + wayRng.range(-0.2, 0.2));
        P.decor('rock', sx, sz, { y: h(sx, sz) - 0.14, scale: r3(wayRng.range(0.72, 0.95)), yaw: r3(wayRng.range(0, Math.PI * 2)), seed: Math.floor(wayRng.next() * 1e9), tag: 'den-way-stone' });
        s += wayRng.range(0.95, 1.2);
      }
      s += wayRng.range(1.9, 2.5);
    }
    // Loose riverside clusters of extra summer trees & dry-bank reeds along both banks (including nearer the river on the right side; outside sightline, glade, and trail reds)
    const reds: readonly P2[] = [[19, 201], [36.5, 218]];
    const bankSpots: readonly P2[] = [
      // left/west bank clusters
      [10, 206], [14, 212], [22, 217], [24, 223], [28, 229], [32, 234], [38, 239], [44, 243],
      // right/east bank clusters nearer the river
      [16, 195], [22, 199], [28, 205], [34, 208], [39, 212], [44, 217], [48, 223], [52, 228],
      [42, 203], [47, 208], [52, 214], [56, 220], [58, 226],
    ];
    for (const q of bankSpots) {
      const look = summerLook([wayRng.next(), wayRng.next(), wayRng.next()]);
      if (reds.some((r) => apart(q, r) < 4.5) || apart(q, T) < W.glade.r + 1.5 || inDirectWay(q[0], q[1], 0.6)) continue;
      if (G.inside(...q, 0.7) && roomAt(q) >= 2.9 && G.treeAt(...q) && G.treeFits(...q, look)) {
        summerTree(P, ...q, look);
        others.push(q);
      }
      // companion bank reeds strictly on dry bank (G.inside keeps off water)
      const rx = r3(q[0] + wayRng.range(-1.6, 1.6)), rz = r3(q[1] + wayRng.range(-1.6, 1.6));
      if (G.inside(rx, rz, 0.5) && !inDirectWay(rx, rz, 0.8) && apart([rx, rz], T) > W.glade.r + 1 && reds.every((r) => apart([rx, rz], r) > 3.5)) {
        P.decor('reeds', rx, rz, { y: h(rx, rz), scale: r3(wayRng.range(0.9, 1.35)), yaw: r3(wayRng.range(0, Math.PI * 2)), seed: Math.floor(wayRng.next() * 1e9), tag: 'den-bank-reeds' });
      }
    }
  }

  // 7. the record
  const named = (d: Decor) => { const t = trunkOf(d); return { id: d.id, ...(t ? { trunk: t.id } : {}), x: d.pos.x, z: d.pos.z }; };
  P.out.checks.den = {
    counts: { maples: taken.length, boulders: boulders.length, again: again.length, greened: autumn.length, more: more.length },
    maples: taken.map(named),
    boulders: boulders.map((s) => ({ id: s.id, x: r3(mid(s)[0]), z: r3(mid(s)[1]) })),
    again, noPlace, rim,
    greened: autumn.map(named),
    more,
  };
  return P.out;
}
