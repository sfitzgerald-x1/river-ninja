// A WOODEN LOOKOUT: an open deck on four posts, a ladder up one side, rails, and a small roof. One building block for every place that wants one
// (first: the guard tower by the red gates, gateTower.ts). The `lookout-*` tags and sizes are agreed with the gates' artist: change them together.
//
// Under the deck he walks freely between the posts. The OPEN SIDE is the one he jumps from: no rail there, and the roof ends short of it.
// Only the ladder is climbed; nobody rests on a rail or on the roof.
import { box3, type Box3 } from '../../core/math';
import type { Parts } from './kit';
import type { SolidSpec } from './types';

export type LookoutSide = '+x' | '-x' | '+z' | '-z';

export interface LookoutSpec {
  /** the deck's middle (x, z) */
  at: readonly [number, number];
  /** half the deck's width */
  half: number;
  /** the deck's top over the ground at its middle */
  height: number;
  ladderSide: LookoutSide;
  /** the side he jumps from */
  openSide: LookoutSide;
  /** default: true */
  roof?: boolean;
}

export const LOOKOUT = {
  /** `inset`: a post's middle, in from both edges of its corner; `foot`: how deep it stands in the ground */
  post: { size: 0.24, inset: 0.18, foot: 0.5 },
  deck: { thick: 0.22 },
  /** it stands against the deck's edge, outside it */
  ladder: { wide: 0.7, deep: 0.14, foot: 0.2 },
  /** `gap`: left free at the ladder */
  rail: { thick: 0.14, high: 0.7, gap: 0.9 },
  /** `over`: its underside over the deck; `inset`: how far it ends short of the open side; `post`: the two that carry it */
  roof: { thick: 0.3, over: 2.35, inset: 0.65, post: 0.16 },
} as const;

const SIDES: readonly LookoutSide[] = ['+x', '-x', '+z', '-z'];
const alongX = (side: LookoutSide) => side[1] === 'z';
const signOf = (side: LookoutSide) => (side[0] === '+' ? 1 : -1);

/** Builds it into `P`. Trees and undergrowth are the caller's to clear. */
export function woodenLookout(P: Parts, spec: LookoutSpec): { deckTop: number; deck: Box3 } {
  const { at: [cx, cz], half, height, ladderSide, openSide } = spec;
  const K = LOOKOUT;
  const deckTop = P.hf.height(cx, cz) + height;
  const deckBottom = deckTop - K.deck.thick;

  const add = (b: Box3, tag: string, flags: Pick<SolidSpec, 'climbable' | 'slideTop'> = {}): SolidSpec => Object.assign(P.solid(b, 'wood', { tag }), flags);
  /** a box at one side: `from`…`to` along it, `inner`…`outer` m out from the deck's middle */
  const atSide = (side: LookoutSide, from: number, to: number, inner: number, outer: number, y0: number, y1: number): Box3 => {
    const s = signOf(side);
    const [lo, hi] = [Math.min(s * inner, s * outer), Math.max(s * inner, s * outer)];
    return alongX(side) ? box3(cx + from, y0, cz + lo, cx + to, y1, cz + hi) : box3(cx + lo, y0, cz + from, cx + hi, y1, cz + to);
  };
  const lowest = (b: Box3) => P.range(b.min.x, b.min.z, b.max.x, b.max.z).min;

  const deck = add(box3(cx - half, deckBottom, cz - half, cx + half, deckTop, cz + half), 'lookout-deck').box;

  const corner = half - K.post.inset;
  const corners = [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
  const post = (sx: number, sz: number, size: number, y0: number, y1: number): Box3 => {
    const [x, z, h] = [cx + sx * corner, cz + sz * corner, size / 2];
    return box3(x - h, y0, z - h, x + h, y1, z + h);
  };
  for (const [sx, sz] of corners) {
    const b = post(sx, sz, K.post.size, deckBottom, deckBottom);
    b.min.y = lowest(b) - K.post.foot;
    add(b, 'lookout-post', { climbable: false });
  }

  const ladder = atSide(ladderSide, -K.ladder.wide / 2, K.ladder.wide / 2, half, half + K.ladder.deep, deckTop, deckTop);
  ladder.min.y = lowest(ladder) - K.ladder.foot;
  add(ladder, 'lookout-ladder', { climbable: true });

  for (const side of SIDES) {
    if (side === openSide) continue;
    // (the rails along x take the corners; those along z end at them, but where the open side has no rail to meet)
    const end = (s: 1 | -1) => s * (alongX(side) || openSide === (s > 0 ? '+z' : '-z') ? half : half - K.rail.thick);
    const g = K.rail.gap / 2;
    const runs: [number, number][] = side === ladderSide ? [[end(-1), -g], [g, end(1)]] : [[end(-1), end(1)]];
    for (const [from, to] of runs)
      if (to > from) add(atSide(side, from, to, half - K.rail.thick, half, deckTop, deckTop + K.rail.high), 'lookout-rail', { climbable: false, slideTop: true });
  }

  if (spec.roof !== false) {
    const R = K.roof;
    const under = deckTop + R.over;
    const edge = (side: LookoutSide) => signOf(side) * (side === openSide ? half - R.inset : half);
    add(box3(cx + edge('-x'), under, cz + edge('-z'), cx + edge('+x'), under + R.thick, cz + edge('+z')), 'lookout-roof', { climbable: false, slideTop: true });
    // (carried at the two corners away from the open side)
    for (const [sx, sz] of corners)
      if ((alongX(openSide) ? sz : sx) !== signOf(openSide)) add(post(sx, sz, R.post, deckTop, under), 'lookout-post', { climbable: false });
  }
  return { deckTop, deck };
}
