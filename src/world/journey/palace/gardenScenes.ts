// THE GARDEN's TWO SCENES TO FIGHT ON (the user, 2026-12-24): spring's "raised path terrace so you are fighting amongst the tree tops and below", and summer's
// "ruined tower to fight inside of and on top of". Every place comes from `gardenPlan.ts` and is read when the garden is built, never while the modules load.
//
// Part of `buildTempleCourt`, called from there; the two files import each other, so nothing of templeCourt.ts may be read here while the module loads.
//
// THE CAMERA DECIDES THE SHAPES: it stands 6.5 m behind him. So nothing under the path or under the ruin's upper floor is lower than 4.1 m, no rail is higher than
// 0.7 m, and the ruin is open on the side toward the garden's middle and has no roof over its western half.
import { box3 } from '../../../core/math';
import type { Solid } from '../../../core/contract';
import { GARDEN_PLAN, type Rect } from './gardenPlan';
import { flight, r3, type Site } from './templeCourt';

export const SCENE_PARTS = {
  path: { deck: 'cherry-walk', rail: 'cherry-walk-rail', pier: 'cherry-walk-pier' },
  ruin: { wall: 'summer-ruin', floor: 'summer-ruin-floor', rubble: 'summer-ruin-rubble' },
  /** a rail's bars and the gaps to leap from between them */
  bar: 3.5, gap: 1.5,
  /** a step of every stair here is 0.25 m high and 0.41 to 0.43 m deep: the blue knight and the bandits follow him up and down them */
  riser: 0.25,
  /** a pier under a gap in the rail. Its face is no way up (the user: "you shouldnt be able to climb a sheer wall with no edges"): the EDGE on its outer side is */
  pier: { wide: 1.4, deep: 0.8 },
  /** AN EDGE HE JUMPS TO AND CATCHES (`level-rules.md`, 1): 0.8 m deep and 1.2 m wide or more, never more than 3 m over the one before it. `up`: the first one's top over the floor; under it everybody
   *  walks through upright (the blue knight is 2.05 m tall) */
  edge: { tag: 'garden-ledge', deep: 0.8, wide: 1.2, thick: 0.3, up: 2.7, most: 3 },
} as const;

type Side = 'x0' | 'x1' | 'z0' | 'z1';
/** An edge of the raised path that nothing joins on to, from `a` to `b` along it, on the line `at`; `side`: which side of its piece it is */
export interface OpenEdge { side: Side; at: number; a: number; b: number }

/** THE PATH's OPEN EDGES: every side of every piece, less what another piece, a stair or the walk over the berserker's gate joins on to. */
export function openEdges(): OpenEdge[] {
  const { decks, stairs, door } = GARDEN_PLAN.walk, joins: readonly Rect[] = [...decks, ...stairs.map((s) => s.rect), door], out: OpenEdge[] = [];
  for (const d of decks)
    for (const side of ['x0', 'x1', 'z0', 'z1'] as Side[]) {
      const at = d[side], alongX = side[0] === 'z', [u0, u1] = alongX ? [d.x0, d.x1] : [d.z0, d.z1];
      const cuts = joins.filter((q) => q !== d && (alongX ? q.z0 <= at + 1e-6 && q.z1 >= at - 1e-6 : q.x0 <= at + 1e-6 && q.x1 >= at - 1e-6))
        .map((q): [number, number] => (alongX ? [q.x0, q.x1] : [q.z0, q.z1])).filter(([a, b]) => b > u0 + 1e-6 && a < u1 - 1e-6).sort((p, q) => p[0] - q[0]);
      let from = u0;
      for (const [a, b] of [...cuts, [u1, u1] as [number, number]]) {
        if (a - from > 0.3) out.push({ side, at, a: from, b: Math.min(a, u1) });
        from = Math.max(from, b);
      }
    }
  return out;
}

/** a flight that rises toward −x, as `flight` builds the other ways */
function flightWest(S: Site, r: Rect, n: number, foot: number, top: number, y0: number): Solid[] {
  const run = (r.x1 - r.x0) / n;
  return Array.from({ length: n }, (_, k) => S.b.solid(box3(r.x0, y0, r.z0, r3(r.x1 - run * k), k === n - 1 ? top : r3(foot + ((top - foot) * (k + 1)) / n), r.z1), 'wood', 'court-stair'));
}

// ---------------------------------------------------------------------------------------------- spring
/** THE RAISED PATH through the cherry crowns: a zigzag walk of planks, level, joined to the walk over the berserker's gate. */
function raisedPath(S: Site): void {
  const { b } = S, W = GARDEN_PLAN.walk, K = SCENE_PARTS, foot = GARDEN_PLAN.floor, under = r3(W.top - W.thick);
  for (const r of W.decks) {
    b.clearAround(r.x0, r.z0, r.x1, r.z1, 0.5, 0.5);
    b.solid(box3(r.x0, under, r.z0, r.x1, W.top, r.z1), 'wood', K.path.deck);
  }
  for (const { name, rect: r, rises } of W.stairs) {
    b.clearAround(r.x0, r.z0, r.x1, r.z1, 0.5, 0.5);
    const n = Math.ceil((W.top - foot) / SCENE_PARTS.riser - 1e-9), y0 = r3(b.low(r.x0, r.z0, r.x1, r.z1) - 0.6);
    S.stairs.push({ name, foot, top: W.top, steps: rises === '+x' ? flight(S, r, '+x', n, foot, W.top, y0, 'wood') : flightWest(S, r, n, foot, W.top, y0) });
  }
  for (const { side, at, a, b: end } of openEdges()) {
    const alongX = side[0] === 'z', low = side[1] === '0', t = W.rail.thick;
    // (the bars along z end before the corners, where the ones along x stand)
    const u0 = alongX ? a : r3(a + t), u1 = alongX ? end : r3(end - t), long = u1 - u0, n = Math.max(1, Math.round((long + K.gap) / (K.bar + K.gap))), bar = (long - K.gap * (n - 1)) / n;
    const strip = (from: number, to: number, deep: number, y0: number, y1: number, material: Solid['material'], tag: string, slideTop?: boolean) => {
      const [w0, w1] = low ? [at, r3(at + deep)] : [r3(at - deep), at];
      b.solid(alongX ? box3(r3(from), y0, w0, r3(to), y1, w1) : box3(w0, y0, r3(from), w1, y1, r3(to)), material, tag, slideTop ? { slideTop } : {});
    };
    for (let i = 0; i < n; i++) strip(u0 + i * (bar + K.gap), u0 + i * (bar + K.gap) + bar, t, W.top, r3(W.top + W.rail.high), 'wood', K.path.rail, true);
    // A PIER UNDER EVERY OTHER GAP: it carries the path, and he climbs it
    for (let i = 0; i + 1 < n; i += 2) {
      const m = u0 + (i + 1) * bar + i * K.gap + K.gap / 2, P = K.pier, [w0, w1] = low ? [at, at + P.deep] : [at - P.deep, at];
      const y0 = r3((alongX ? b.low(m - P.wide / 2, w0, m + P.wide / 2, w1) : b.low(w0, m - P.wide / 2, w1, m + P.wide / 2)) - 0.6);
      strip(m - P.wide / 2, m + P.wide / 2, P.deep, y0, under, 'wood', K.path.pier); // (drawn as paired posts on a stone foot)
      // (the beam's end sticks out of the pier under the gap: from the ground onto it, from it onto the deck)
      const E = K.edge, top = r3(foot + E.up), [e0, e1] = low ? [r3(at - E.deep), at] : [at, r3(at + E.deep)], l0 = r3(m - E.wide / 2), l1 = r3(m + E.wide / 2);
      b.solid(alongX ? box3(l0, r3(top - E.thick), e0, l1, top, e1) : box3(e0, r3(top - E.thick), l0, e1, top, l1), 'wood', E.tag);
    }
  }
}

// ---------------------------------------------------------------------------------------------- summer
/** one box of the ruin's ring wall */
export interface RuinPiece extends Rect { top: number }
/** THE RUIN's RING WALL, a row of boxes for every metre along z. Nothing stands in the breach, and where the rubble comes up the upper floor runs out over the wall. */
export function ruinWall(): RuinPiece[] {
  const { at: [cx, cz], r: R, wall, breach, floor: F, high, ragged } = GARDEN_PLAN.ruin, inner = R - wall, out: RuinPiece[] = [];
  const half = (r: number, m: number) => Math.sqrt(Math.max(0, r * r - m * m)), foot = GARDEN_PLAN.floor;
  const put = (x0: number, x1: number, m: number) => {
    const a = (Math.atan2(m, (x0 + x1) / 2) * 180) / Math.PI, angle = a < 0 ? a + 360 : a, d = Math.abs(((angle - high.at + 540) % 360) - 180);
    if (angle > breach[0] && angle < breach[1]) return;
    const top = r3(foot + high.top - (high.top - high.low) * Math.min(1, d / high.fall) + ragged[out.length % ragged.length]);
    out.push({ x0: r3(cx + x0), z0: r3(cz + m - 0.5), x1: r3(cx + x1), z1: r3(cz + m + 0.5), top });
  };
  for (let m = -(R - 0.5); m <= R - 0.5 + 1e-9; m++) {
    const o = half(R, m), i = half(inner, m), stop = m > 0 && Math.abs(m) >= inner - 0.5 ? Math.min(o, F.x0 - cx) : o;
    if (Math.abs(m) >= inner - 0.5) put(m > 0 ? Math.max(-o, Math.cos((breach[0] * Math.PI) / 180) * R) : -o, stop, m); // (the two ends of the ring: across)
    else { put(-o, -i, m); put(i, o, m); }
  }
  return out;
}

/** BROKEN STONES THAT STICK OUT OF THE RING WALL, a stair of edges from the ground to its top on each of `ruin.climbs` (degrees; 0 or 270: a side where the wall runs straight enough). Each stands a step
 *  beside the one before it, so that none is over his head as he jumps. */
export function ruinEdges(): { box: Rect; top: number }[] {
  const { at: [cx, cz], r: R, wall, climbs } = GARDEN_PLAN.ruin, E = SCENE_PARTS.edge, foot = GARDEN_PLAN.floor, W = ruinWall(), out: { box: Rect; top: number }[] = [];
  for (const angle of climbs) {
    const east = angle === 0, side = (u: number) => W.filter((w) => (east ? w.x0 > cx && w.z0 < u + E.wide / 2 - 1e-6 && w.z1 > u - E.wide / 2 + 1e-6 : w.z0 < cz - R + wall && w.x0 < u + 1e-6 && w.x1 > u - 1e-6));
    const mid = east ? cz : cx, high = Math.max(...side(mid).map((w) => w.top)) - foot, n = Math.ceil((high - E.up) / E.most - 1e-9);
    for (let i = 0; i <= n - 1 + 1e-9; i++) {
      const u = mid + (i % 2 ? 1 : -1) * (E.wide / 2 + 0.2), at = side(u), top = r3(foot + E.up + ((high - E.up) * i) / n);
      if (east) out.push({ top, box: { x0: r3(Math.min(...at.map((w) => w.x1)) - 0.3), z0: r3(u - E.wide / 2), x1: r3(Math.max(...at.map((w) => w.x1)) + E.deep), z1: r3(u + E.wide / 2) } });
      else out.push({ top, box: { x0: r3(u - E.wide / 2), z0: r3(cz - R - E.deep), x1: r3(u + E.wide / 2), z1: r3(cz - R + 0.3) } });
    }
  }
  return out;
}

/** Its upper floor lies over the eastern half only; the stair rises along the back wall, the rubble from the north. */
function ruin(S: Site): void {
  const { b } = S, Q = GARDEN_PLAN.ruin, { at: [cx, cz], r: R, wall, floor: F, stair: T, rubble: U } = Q, K = SCENE_PARTS.ruin, foot = GARDEN_PLAN.floor, inner = R - wall;
  b.clearAround(cx - R, cz - R, cx + R, cz + R, 1, 1);
  for (const w of ruinWall()) b.solid(box3(w.x0, r3(b.low(w.x0, w.z0, w.x1, w.z1) - 0.6), w.z0, w.x1, w.top, w.z1), 'stone', K.wall);
  for (let m = -(R - 0.5); m <= R - 0.5 + 1e-9; m++) {
    const z0 = r3(cz + m - 0.5), z1 = r3(cz + m + 0.5), across = Math.abs(m) >= inner - 0.5;
    if (across && m < 0) continue;
    // (over the wall's north end the floor is solid down to the ground: the rubble leans on it)
    if (across) { const x1 = r3(Math.max(U.x1, cx + (z1 > U.z0 + 1e-6 ? 0 : Math.sqrt(R * R - m * m)))); b.solid(box3(F.x0, r3(b.low(F.x0, z0, x1, z1) - 0.6), z0, x1, F.top, z1), 'stone', K.floor); continue; }
    const x0 = z0 >= T.z0 - 1e-6 && z1 <= T.z1 + 1e-6 ? T.x1 : F.x0, x1 = r3(cx + Math.sqrt(inner * inner - m * m));
    if (x1 - x0 > 0.2) b.slab(x0, r3(F.top - F.thick), z0, x1, F.top, z1, 'stone', K.floor);
  }
  const n = Math.ceil((F.top - foot) / SCENE_PARTS.riser - 1e-9), base = (r: Rect) => r3(b.low(r.x0, r.z0, r.x1, r.z1) - 0.6);
  S.stairs.push({ name: "the ruin's stair", foot, top: F.top, steps: flight(S, T, '+x', n, foot, F.top, base(T), 'stone') });
  b.clearAround(U.x0, U.z0, U.x1, U.z1, 1, 1);
  const rubble = flight(S, U, '-z', n, foot, F.top, base(U), 'stone');
  for (const s of rubble) s.tag = K.rubble;
  for (const { box: q, top } of ruinEdges()) b.solid(box3(q.x0, r3(top - SCENE_PARTS.edge.thick), q.z0, q.x1, top, q.z1), 'stone', SCENE_PARTS.edge.tag);
  // (fallen stones, solid to the ground: one inside before the upper floor's broken edge)
  const f = Q.fallen;
  b.solid(box3(f.x0, r3(b.low(f.x0, f.z0, f.x1, f.z1) - 0.6), f.z0, f.x1, r3(foot + f.high), f.z1), 'stone', SCENE_PARTS.edge.tag);
  S.stairs.push({ name: "the ruin's rubble", foot, top: F.top, steps: rubble });
}

// ---------------------------------------------------------------------------------------------- autumn
/** THE PAGODA's STEPPING STONES: two blocks beside its balcony, from the ground onto them, from them over its railing (`GARDEN_PLAN.pagodaSteps`). */
function pagodaSteps(S: Site): void {
  const { b } = S, { high, at } = GARDEN_PLAN.pagodaSteps;
  for (const q of at) {
    b.clearAround(q.x0, q.z0, q.x1, q.z1, 0.5, 0.5);
    b.solid(box3(q.x0, r3(b.low(q.x0, q.z0, q.x1, q.z1) - 0.6), q.z0, q.x1, r3(GARDEN_PLAN.floor + high), q.z1), 'stone', SCENE_PARTS.edge.tag);
  }
}

// ---------------------------------------------------------------------------------------------- the build
export function gardenScenes(S: Site): void {
  raisedPath(S);
  ruin(S);
  pagodaSteps(S);
}
