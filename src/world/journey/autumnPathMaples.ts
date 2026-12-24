// ONLY AUTUMN TREES ALONG THE THOUSAND GATES' PATHS (the user, looking from the stream: "keep it fall trees over/near the gates, these
// pines are fine on the side, but not along the path"). The pines of the gates' wood and the far bank (decor tag 'gates-wood') within
// `AUTUMN_PATH_MAPLES_RADIUS` of a walkable path of leg 3 or of a torii, and those in the view from the stream up to the gates, become
// autumn maples; further out they stay as the dark background.
//
// IN PLACE: only `kind` and `seed` of the decor item change. Its trunk's solid, and so every way over and round it, stays as it is; the new
// seed therefore draws a trunk of the old one's thickness (`trunkVariantIndex`: the column's radius goes by it).
import { trunkVariantIndex } from '../trunks';
import type { PostStretchJob } from '../ascent/journey';
import { DEN } from './den';

export const AUTUMN_PATH_MAPLES_ON = { on: true };
/** no pine this near a path's line or a gate's middle (m, in plan) */
export const AUTUMN_PATH_MAPLES_RADIUS = 15;
/** leg 3's walkable paths, both ways of the fork, by `LevelPath.id` (an id may stand twice: the stream bridge's earth and its boards) */
export const AUTUMN_PATH_IDS: ReadonlySet<string> = new Set([
  'thousand-gates', 'thousand-gates-paving', 'stream-bridge', 'waystation-road',
  'switchback-1', 'hairpin-1', 'switchback-2', 'hairpin-2', 'switchback-3',
  'far-bank-trail', 'far-bank-end-1', 'far-bank-end-2', 'far-bank-end-3',
  'gates-fork-left', 'gates-fork-link', 'gates-fork-top', 'gates-fork-paving', 'fork-footbridge',
]);
/** leg 3 along z; the view from the stream: its bridge and the gates behind it, where no pine's crown may stand before them */
const LEG = { z0: 240, z1: 440 };
const VIEW = { x0: 24, x1: 56, z0: 322, z1: 366 };

type P2 = { x: number; z: number };
const inLeg = (p: P2) => p.z >= LEG.z0 && p.z <= LEG.z1;
const inView = (p: P2) => p.x >= VIEW.x0 && p.x <= VIEW.x1 && p.z >= VIEW.z0 && p.z <= VIEW.z1;
/** from `p` to the segment a – b, in plan */
const segD = (p: P2, a: P2, b: P2) => {
  const ex = b.x - a.x, ez = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(a.x + ex * t - p.x, a.z + ez * t - p.z);
};
/** the first seed from `seed` on that draws one of the wood's two maples (World Art's cultivar hash, as farBank.ts) on an equal trunk */
function mapleSeed(seed: number): number {
  const trunk = trunkVariantIndex(seed);
  let s = seed;
  while (((Math.imul(s ^ (s >>> 16), 0x45d9f3b) >>> 0) >>> 7) % 6 >= 2 || trunkVariantIndex(s) !== trunk) s++;
  return s;
}

export const autumnPathMaplesAfterStretch: PostStretchJob = (level) => {
  const lines = (level.paths ?? []).filter((p) => AUTUMN_PATH_IDS.has(p.id)).map((p) => p.points);
  const gates = level.decor.filter((d) => d.kind === 'torii' && inLeg(d.pos)).map((d) => d.pos);
  const R = AUTUMN_PATH_MAPLES_RADIUS;
  const near = (p: P2) => gates.some((g) => Math.hypot(g.x - p.x, g.z - p.z) <= R) || lines.some((l) => l.some((b, i) => i > 0 && segD(p, l[i - 1], b) <= R));
  const [tx, tz] = DEN.tree.at;
  for (const d of level.decor) {
    if (d.kind !== 'pine' || d.tag !== 'gates-wood' || !inLeg(d.pos)) continue;
    // (round the den's great tree nothing else is red: den.ts)
    if (Math.hypot(d.pos.x - tx, d.pos.z - tz) <= DEN.green.r) continue;
    if (!inView(d.pos) && !near(d.pos)) continue;
    d.kind = 'maple';
    d.seed = mapleSeed(d.seed);
  }
};
