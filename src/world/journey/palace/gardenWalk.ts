// SPRING's WALK IN TWO STAGES (the user: "it should run deeper into the garden, and have layers, a mid and high tier. (not overhead, just two stages)"): two lower arms
// among the cherries, joined at the seal's end, and between them the high stage, whose middle piece is a platform round the great cherry. Every place comes from
// `gardenPlan.ts` (`tiers`) and is read when the garden is built, never while the modules load.
//
// Part of `buildTempleCourt`, called from there; the files import each other, so nothing of templeCourt.ts may be read here while the module loads.
//
// THE BERSERKER RUNS UNDER IT (`lane`): whatever reaches down to the ground, and every edge that hangs lower than his head room, keeps out of his lane. That
// decides where the piers stand: `walkLayout` finds the places, the build and the tests read them there.
import { box3 } from '../../../core/math';
import { GARDEN_PLAN, type P2, type Rect } from './gardenPlan';
import { SCENE_PARTS } from './gardenScenes';
import { r3, type Site } from './templeCourt';

/** What the plan leaves to the building. */
export const WALK_PARTS = {
  /** the lane is free up to here over the floor: nothing that hangs lower may be in it */
  laneAir: 2.6,
  /** a pier and the beams' ends on it keep this far from those of the next one, and a pier from every other solid on the ground: from 0.5 to 1 m he gets wedged in, and the little
   *  bridge's planks jut out a few cm beside its line */
  clear: 1.1,
  /** where a pier can't stand under the middle of its gap, the gap moves along the edge with it, by `step` up to `most` */
  slide: { step: 0.25, most: 1.25 },
  /** between two beams' ends that lead up side by side: neither is over his head as he jumps to the other */
  aside: 0.2,
  /** a deck with no neighbour to lean on needs so many */
  piers: 2,
  /** the pond's bank falls off softly this far round its edge: from down there the first beam's end is too high */
  bank: 1,
  /** the great cherry's trunk where it goes through the high stage */
  trunk: 'cherry-walk-trunk',
  /** an open tread reaches this far under the next one, so that no light shows between them */
  lap: 0.1,
} as const;

export type Stage = 'mid' | 'high';
type Side = 'x0' | 'x1' | 'z0' | 'z1';
/** an edge of deck number `deck` (in the plan's list) that nothing on its own floor joins on to, from `a` to `b` along it, on the line `at` */
export interface WalkEdge { deck: number; on: Stage; side: Side; at: number; a: number; b: number }
/** an edge he catches */
export interface WalkGrip { box: Rect; top: number }
/** `grips`: the way up its outer side, the lowest first; none where the pier only carries, as all those of the high stage */
export interface WalkPier { deck: number; on: Stage; side: Side; box: Rect; grips: WalkGrip[] }
export interface WalkRail { edge: WalkEdge; bars: [from: number, to: number][] }

const EPS = 1e-6;
const SIDES: readonly Side[] = ['x0', 'x1', 'z0', 'z1'];
const alongX = (side: Side): boolean => side[0] === 'z';
/** the piece of ground beside an edge, from u0 to u1 along it, `inward` m under the deck and `outward` m before it */
function beside({ side, at }: Pick<WalkEdge, 'side' | 'at'>, u0: number, u1: number, inward: number, outward: number): Rect {
  const [w0, w1] = side[1] === '0' ? [at - outward, at + inward] : [at - inward, at + outward];
  return alongX(side) ? { x0: r3(u0), z0: r3(w0), x1: r3(u1), z1: r3(w1) } : { x0: r3(w0), z0: r3(u0), x1: r3(w1), z1: r3(u1) };
}
const apart = (p: Rect, q: Rect): number => Math.hypot(Math.max(q.x0 - p.x1, p.x0 - q.x1, 0), Math.max(q.z0 - p.z1, p.z0 - q.z1, 0));
const overlap = (p: Rect, q: Rect): boolean => p.x0 < q.x1 - EPS && q.x0 < p.x1 - EPS && p.z0 < q.z1 - EPS && q.z0 < p.z1 - EPS;
/** how near a line comes to a rect, looked at every 0.1 m of it (less than 1 mm off) */
export function lineApart(r: Rect, line: readonly P2[]): number {
  let near = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.1));
    for (let k = 0; k <= n; k++) { const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n; near = Math.min(near, apart(r, { x0: x, z0: z, x1: x, z1: z })); }
  }
  return near;
}

/** THE OPEN EDGES, each floor by itself: every side of every deck, less what another deck of its floor or a stair's end joins on to. A deck of the other floor
 *  and a stair's long side join nothing: he would fall there. */
export function walkEdges(): WalkEdge[] {
  const { decks, stairs } = GARDEN_PLAN.tiers, out: WalkEdge[] = [];
  const ends = stairs.flatMap(({ rect: r, rises, to }) => {
    const [foot, head] = rises === '+x' ? [r.x0, r.x1] : [r.x1, r.x0], at = (on: Stage, x: number) => ({ on, x, z0: r.z0, z1: r.z1 });
    return to === 'high' ? [at('mid', foot), at('high', head)] : [at('mid', head)];
  });
  decks.forEach(({ on, rect: d }, deck) => {
    for (const side of SIDES) {
      const at = d[side], X = alongX(side), [u0, u1] = X ? [d.x0, d.x1] : [d.z0, d.z1];
      const cuts = decks.filter((q, i) => i !== deck && q.on === on && (X ? q.rect.z0 <= at + EPS && q.rect.z1 >= at - EPS : q.rect.x0 <= at + EPS && q.rect.x1 >= at - EPS))
        .map(({ rect: q }): [number, number] => (X ? [q.x0, q.x1] : [q.z0, q.z1]));
      if (!X) for (const e of ends) if (e.on === on && Math.abs(e.x - at) < EPS) cuts.push([e.z0, e.z1]);
      let from: number = u0;
      for (const [a, b] of [...cuts.filter(([a, b]) => b > u0 + EPS && a < u1 - EPS).sort((p, q) => p[0] - q[0]), [u1, u1]]) {
        if (a - from > 0.3) out.push({ deck, on, side, at, a: from, b: Math.min(a, u1) });
        from = Math.max(from, b);
      }
    }
  });
  return out;
}

/** WHERE THE RAILS' BARS AND THE PIERS STAND. First a pier under every other gap, with the way up on it; then every deck that has fewer than `piers` gets more, under
 *  its other gaps and at last under the bars. What fits nowhere is left out.
 *  UNDER THE HIGH STAGE NOBODY CLIMBS: with the walk's archers down nobody began anything at him on nine of its ten edges for 30 s (measured 24 Dec, the real spring group), so they are gone (the Mechanics Lead and
 *  the Captain). Its piers stand where they stood, and its two stairs are the way up. `once`: with the edges, as they were: only the tests ask for that */
export function walkLayout(once = false): { rails: WalkRail[]; piers: WalkPier[] } {
  const G = GARDEN_PLAN, W = G.tiers, K = SCENE_PARTS, Q = WALK_PARTS, E = K.edge, P = K.pier, edges = walkEdges(), piers: WalkPier[] = [];
  const grounded = [...W.stairs.filter((s) => s.to === 'mid').map((s) => s.rect), G.border.bridge];
  const ways: [readonly P2[], number][] = [[G.path, G.pathWide], ...G.sidePaths.map((line): [readonly P2[], number] => [line, G.sidePathWide])];
  const roomy = (r: Rect) => piers.every((p) => [p.box, ...p.grips.map((q) => q.box)].every((q) => apart(r, q) >= Q.clear));
  const inLane = (r: Rect) => lineApart(r, G.lane.line) < G.lane.half;
  const stands = (r: Rect) => !inLane(r) && ways.every(([line, wide]) => lineApart(r, line) >= wide / 2) && roomy(r) && grounded.every((q) => apart(r, q) >= Q.clear);
  const wet = (r: Rect) => { const S = G.shallow, x = Math.max(r.x0, Math.min(S.x, r.x1)), z = Math.max(r.z0, Math.min(S.z, r.z1)); return Math.hypot((x - S.x) / (S.rx + Q.bank), (z - S.z) / (S.rz + Q.bank)) < 1; };
  const hangs = ({ box, top }: WalkGrip) => !(inLane(box) && top - E.thick < G.floor + Q.laneAir) && !wet(box) && roomy(box) && ![...W.decks, ...W.stairs].some((q) => overlap(box, q.rect));

  const shifts = [0];
  for (let s: number = Q.slide.step; s <= Q.slide.most + EPS; s += Q.slide.step) shifts.push(s, -s);
  /** a pier at `m` along the edge or as near to it as it can stand; returns where its gap is then. With `climb` a place that has room for the way up goes before every other */
  const seat = (e: WalkEdge, m: number, climb: boolean): number | null => {
    const rise = W[e.on] - G.floor, n = Math.ceil((rise - E.up) / E.up - EPS), wide = E.wide + Q.aside;
    for (const up of climb ? [true, false] : [false])
      for (const s of shifts)
        for (const dir of up && n > 1 ? [1, -1] : [1]) {
          // (the last beam's end lies under the gap, the one before it beside it: the pier stands between the two and carries both)
          const u = m + s, c = up && n > 1 ? u + (dir * wide) / 2 : u;
          if (c - P.wide / 2 < e.a - EPS || c + P.wide / 2 > e.b + EPS) continue;
          const box = beside(e, c - P.wide / 2, c + P.wide / 2, P.deep, 0);
          const grips = up ? Array.from({ length: n }, (_, i): WalkGrip => { const v = u + ((n - 1 - i) % 2) * dir * wide; return { box: beside(e, v - E.wide / 2, v + E.wide / 2, 0, E.deep), top: r3(G.floor + E.up + ((rise - E.up) * i) / n) }; }) : [];
          if (!stands(box) || !grips.every(hangs)) continue;
          piers.push({ deck: e.deck, on: e.on, side: e.side, box, grips });
          return u;
        }
    return null;
  };

  const runs = edges.map((e) => {
    // (a bar along z ends before the corner where one along x stands, and one along x a little before the foot of the open steps: it would make a slot with their third tread)
    const taken = (u: number) => (alongX(e.side)
      ? e.on === 'mid' && W.stairs.some(({ rect: q, rises, to }) => to === 'high' && Math.abs((rises === '+x' ? q.x0 : q.x1) - u) < EPS && q.z0 <= e.at + EPS && q.z1 >= e.at - EPS)
      : edges.some((q) => q.deck === e.deck && alongX(q.side) && Math.abs(q.at - u) < EPS && q.a <= e.at + EPS && q.b >= e.at - EPS));
    const u0 = r3(e.a + (taken(e.a) ? W.rail.thick : 0)), u1 = r3(e.b - (taken(e.b) ? W.rail.thick : 0)), long = u1 - u0;
    const n = Math.max(1, Math.round((long + K.gap) / (K.bar + K.gap))), bar = (long - K.gap * (n - 1)) / n;
    const gaps = Array.from({ length: n - 1 }, (_, i) => u0 + (i + 1) * bar + i * K.gap + K.gap / 2);
    const bars = () => Array.from({ length: n }, (_, i): [number, number] => [r3(i ? gaps[i - 1] + K.gap / 2 : u0), r3(i < n - 1 ? gaps[i] - K.gap / 2 : u1)]);
    return { e, gaps, bars };
  });
  for (const { e, gaps } of runs) for (let i = 0; i < gaps.length; i += 2) gaps[i] = seat(e, gaps[i], true) ?? gaps[i];
  W.decks.forEach((_, deck) => {
    const mine = runs.filter((r) => r.e.deck === deck), few = () => piers.filter((p) => p.deck === deck).length < Q.piers;
    for (const { e, gaps } of mine) for (let i = 1; i < gaps.length; i += 2) if (few()) gaps[i] = seat(e, gaps[i], true) ?? gaps[i];
    for (const { e, bars } of mine) for (const [from, to] of bars()) if (few()) seat(e, (from + to) / 2, false);
  });
  return { rails: runs.map(({ e, bars }) => ({ edge: e, bars: bars() })), piers: piers.map((p) => (p.on === 'high' && !once ? { ...p, grips: [] } : p)) };
}

/** a deck in pieces round the hole, or whole where the hole is none of its own */
function roundHole(d: Rect): Rect[] {
  const h = GARDEN_PLAN.tiers.hole;
  if (!overlap(d, h)) return [d];
  return [{ ...d, x1: h.x0 }, { ...d, x0: h.x1 }, { x0: h.x0, z0: d.z0, x1: h.x1, z1: h.z0 }, { x0: h.x0, z0: h.z1, x1: h.x1, z1: d.z1 }];
}

export function gardenWalk(S: Site): void {
  const { b } = S, G = GARDEN_PLAN, W = G.tiers, K = SCENE_PARTS, T = K.path, { thick: t, high } = W.rail, h = W.hole;
  const base = (r: Rect) => r3(b.low(r.x0, r.z0, r.x1, r.z1) - 0.6);
  const clear = (r: Rect) => b.clearAround(r.x0, r.z0, r.x1, r.z1, 0.5, 0.5);
  for (const { on, rect } of W.decks) {
    clear(rect);
    for (const r of roundHole(rect)) b.solid(box3(r.x0, r3(W[on] - W.thick), r.z0, r.x1, W[on], r.z1), 'wood', T.deck);
  }

  // THE GREAT CHERRY's TRUNK goes on through the hole: over the tree's own column, which every tree here has, one more piece up past his head on the high stage, or he would leap across the hole through the
  // drawn wood. Its top sheds him
  const cx = (h.x0 + h.x1) / 2, cz = (h.z0 + h.z1) / 2, q = 0.55;
  b.solid(box3(r3(cx - q), r3(G.floor + G.trunk), r3(cz - q), r3(cx + q), r3(W.high + 2.2), r3(cz + q)), 'wood', WALK_PARTS.trunk, { shape: 'cylinder', slideTop: true });

  for (const { name, rect: r, rises, to } of W.stairs) {
    clear(r);
    // (from the ground it is one solid mass; from stage to stage only treads, for the lane runs under them)
    const open = to === 'high', foot = open ? W.mid : G.floor, top = W[to], n = Math.ceil((top - foot) / K.riser - EPS), long = r.x1 - r.x0, run = long / n, y0 = open ? 0 : base(r);
    const steps = Array.from({ length: n }, (_, k) => {
      const y = k === n - 1 ? top : r3(foot + ((top - foot) * (k + 1)) / n), u0 = run * k, u1 = open ? Math.min(long, u0 + run + WALK_PARTS.lap) : long;
      const [x0, x1] = rises === '+x' ? [r.x0 + u0, r.x0 + u1] : [r.x1 - u1, r.x1 - u0];
      return b.solid(box3(r3(x0), open ? r3(y - W.thick) : y0, r.z0, r3(x1), y, r.z1), 'wood', 'court-stair');
    });
    S.stairs.push({ name, foot, top, steps });
  }

  const { rails, piers } = walkLayout();
  const bar = (r: Rect, floor: number) => b.solid(box3(r.x0, floor, r.z0, r.x1, r3(floor + high), r.z1), 'wood', T.rail, { slideTop: true });
  for (const { edge, bars } of rails) for (const [from, to] of bars) bar(beside(edge, from, to, t, 0), W[edge.on]);
  // (round the hole on the deck, so that the hole keeps its size)
  for (const r of [{ x0: h.x0 - t, z0: h.z0 - t, x1: h.x1 + t, z1: h.z0 }, { x0: h.x0 - t, z0: h.z1, x1: h.x1 + t, z1: h.z1 + t }, { x0: h.x0 - t, z0: h.z0, x1: h.x0, z1: h.z1 }, { x0: h.x1, z0: h.z0, x1: h.x1 + t, z1: h.z1 }])
    bar({ x0: r3(r.x0), z0: r3(r.z0), x1: r3(r.x1), z1: r3(r.z1) }, W.high);

  for (const { on, box: r, grips } of piers) {
    b.solid(box3(r.x0, base(r), r.z0, r.x1, r3(W[on] - W.thick), r.z1), 'wood', T.pier);
    for (const { box: q, top } of grips) b.solid(box3(q.x0, r3(top - K.edge.thick), q.z0, q.x1, top, q.z1), 'wood', K.edge.tag);
  }
}
