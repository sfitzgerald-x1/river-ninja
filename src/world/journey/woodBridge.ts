// THE WOODEN BRIDGES: one builder for every plank bridge that gets an arch, railings and corner posts (the captain; the woods artist's concept).
// A bridge is one `WoodBridgeSpec`. The solids only: World Art draws them, and finds every piece in `level.solids` by `group` and `tag`, so a
// level read back from a file is drawn like a built one (nothing is kept beside the level).
// The flat deck the leg built is found by `match`: its box gives the ends, the width and the height on each seed. It keeps its id and its place in the
// list. For an arch it is sunk under the bed, out of everybody's way; a level bridge (`rise` 0) keeps it as it is, and nothing new comes under it.
// Railings and posts stand OUTSIDE the walked width, which stays what it was (old railings that stood in it, `oldRails`, are taken out), and nobody can
// stand on one or hold on to it (`Solid.slideTop`), but on a bridge whose spec says `openEdge`.
// The new pieces' ids are their own, below 0, and they lie beside the old deck in the list, not at its end: no other id moves, and the palace's coping
// stays the level's last solid (as for the pond's slabs, ./pondCrossing.ts).
import type { LegId, Level, Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { BANDIT_MOAT_ON } from '../banditMoat';
import type { StretchRecord } from '../stretch';

export const WOOD_BRIDGE_ON = { on: true };
export const WOOD_BRIDGE_TAGS = { deck: 'wood-bridge-deck', rail: 'wood-bridge-rail', post: 'wood-bridge-post', lamp: 'wood-bridge-lamp' } as const;

/** a corner: the end at the lower ('lo') or higher ('hi') coordinate along the bridge, on the side of the lower (-) or higher (+) one across it */
export type WoodBridgeCorner = 'lo-' | 'lo+' | 'hi-' | 'hi+';
export interface WoodBridgeSpec {
  name: string;
  leg: LegId;
  /** its pieces' own group: no other solid may have it */
  group: number;
  /** the first piece's id, below 0; the others count down from it */
  firstId: number;
  /** how many ids from `firstId` down are this bridge's own; no two bridges' blocks meet */
  ids: number;
  /** the way it is walked */
  axis: 'z' | 'x';
  /** finds the flat deck the leg built: exactly one solid */
  match: (s: Solid) => boolean;
  /** finds the old railings that stand in the walked width: they are taken out of the level. Left out: there are none */
  oldRails?: (s: Solid) => boolean;
  /** m: the crown over the ends. 0: level, the old deck stays as it is */
  rise: number;
  /** m: about how long a tread is (the span is divided evenly) */
  tread: number;
  /** m: `height` over the tread beside it */
  rail: { width: number; height: number } | null;
  /** m: square, `side` wide; the heights are over the deck's end */
  posts: { side: number; lampHeight: number; capHeight: number; lampCorners: readonly WoodBridgeCorner[] } | null;
  /** its railings, posts and lamps may be climbed and stood on. Left out: they shed him */
  openEdge?: true;
  /** m: stop the low end's railings and posts this far short of the deck's end (clears adjacent gatehouse opening checks) */
  insetLo?: number;
  /** m: stop the high end's railings and posts this far short of the deck's end (leaves a flat dry bank landing open for side access) */
  insetHi?: number;
}

/** the hamlet's bridge over the mill brook, on the lane (leg2.ts, 'brook-bridge') */
export const HAMLET_BROOK_BRIDGE: WoodBridgeSpec = {
  name: 'the hamlet brook bridge',
  leg: 2,
  group: 2601,
  firstId: -3000,
  ids: 100,
  axis: 'z',
  match: (s) => {
    const [x, z] = [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];
    return s.leg === 2 && s.tag === 'bridge' && x >= 30 && x <= 42 && z >= 114 && z <= 128;
  },
  rise: 0.38,
  tread: 0.35,
  rail: { width: 0.3, height: 0.64 },
  // (the low post at the south end's -x corner: a stone lantern stands there already)
  posts: { side: 0.34, lampHeight: 1.55, capHeight: 1.1, lampCorners: ['lo+', 'hi-'] },
  openEdge: true,
};
/** the bridge over the river to the Bandit King's gatehouse (ascent/arena1.ts, `bridge`: 13.0 x 3.2 m, its top at y 6.02). LEVEL, and nothing new under
 *  it (the bandit coder): his men walk the bank below, with a hand's breadth over their heads (mechanics/bandit/lowRoof.test.ts). Its old railings stood
 *  0.15 m inside each edge of the deck; the new ones stand outside, so the whole 3.2 m are free */
// Stays shut (no openEdge): guards Gate 21 (10.5 m) & King's wall — Movement Audit flew 0.01 m alone / -1.27 m above Gate 21 beside a launched red (< 3.6 m bar).
export const KING_FORT_BRIDGE: WoodBridgeSpec = {
  name: "the Bandit King's fort bridge",
  leg: 1,
  group: 2602,
  firstId: -2850,
  ids: 50,
  axis: 'x',
  match: (s) => s.group === 2001 && s.tag === 'bridge',
  oldRails: (s) => s.group === 2001 && s.tag === 'beam',
  rise: 0,
  tread: 0.4,
  rail: { width: 0.15, height: 0.64 },
  // (the lamps at the river's east end, where he comes from; at the west end the fort gatehouse stands right beside the deck)
  posts: { side: 0.3, lampHeight: 1.55, capHeight: 0.98, lampCorners: ['hi-', 'hi+'] },
  // (insetLo 0.2 m clears Fort 1's FORT_OPENINGS passage probe out to x 16.05; insetHi 1.0 m leaves the east dry bank apron at x 28..29 open for kingWade.test.ts)
  insetLo: 0.2,
  insetHi: 1.0,
};
/** the bridge over the river before the Dragon Empress's gate (leg2.ts, 'court-bridge': about 13.3 x 4.0 m, its top at y 28.78) */
// Opened (openEdge: true, Lead 6885d181): Movement Audit green flight 5.89 m alone / 5.87 m beside launched red under her 42.0 m gatehouse lintel (0/10,000 over, control 5/6).
export const EMPRESS_COURT_BRIDGE: WoodBridgeSpec = {
  openEdge: true,
  name: "the Empress's court bridge",
  leg: 2,
  group: 2603,
  firstId: -2700,
  ids: 150, // (about 33 treads, 64 pieces of railing and 4 posts: just over 100)
  axis: 'z',
  match: (s) => {
    const [x, z] = [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];
    return s.leg === 2 && s.tag === 'bridge' && x >= -24 && x <= -16 && z >= 198 && z <= 210;
  },
  rise: 0.45,
  tread: 0.4,
  rail: { width: 0.3, height: 0.64 },
  posts: { side: 0.34, lampHeight: 1.55, capHeight: 1.1, lampCorners: ['lo-', 'lo+', 'hi-', 'hi+'] },
};
/** the snowy valley's brook bridge (leg4.ts: about 6.3 x 3.0 m, its top at y 65.92) */
export const SNOW_BROOK_BRIDGE: WoodBridgeSpec = {
  name: 'the snow brook bridge',
  leg: 4,
  group: 2604,
  firstId: -2900,
  ids: 100,
  axis: 'z',
  // (by its place: the hunters' forest has plank bridges of leg 4 too, all east of x 56)
  match: (s) => {
    const [x, z] = [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];
    return s.leg === 4 && s.tag === 'bridge' && x >= -6 && x <= 8 && z >= 616 && z <= 632;
  },
  rise: 0.38,
  tread: 0.35,
  rail: { width: 0.3, height: 0.64 },
  posts: { side: 0.34, lampHeight: 1.55, capHeight: 1.1, lampCorners: ['lo+', 'hi-'] },
  openEdge: true,
};
export const WOOD_BRIDGES: readonly WoodBridgeSpec[] = [HAMLET_BROOK_BRIDGE, KING_FORT_BRIDGE, EMPRESS_COURT_BRIDGE, SNOW_BROOK_BRIDGE];
/** Bridges active under the current switches: the Bandit King's fort bridge is laid only when the moat is on (Mechanics Lead c7543e8f). */
export const activeWoodBridges = (): readonly WoodBridgeSpec[] => WOOD_BRIDGES.filter((b) => b !== KING_FORT_BRIDGE || BANDIT_MOAT_ON.on);

/** m: a piece that stands in the ground goes this far under the lowest ground below it, so no foot shows and nobody gets in under it */
const FOOT = 0.4;
/** m: the old deck's top, under the lowest ground below it: deeper than any new foot there, so that no two faces share a plane */
const SUNK = 0.6;
/** m between the ground's samples (its cells are 2 m) */
const SAMPLE = 0.1;
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** `n` even parts of a … b, the ends exact */
const parts = (a: number, b: number, n: number): [number, number][] => {
  const at = (i: number) => (i === 0 ? a : i === n ? b : r3(a + ((b - a) * i) / n));
  return Array.from({ length: n }, (_, i) => [at(i), at(i + 1)]);
};

/** the new pieces of one bridge, in the order of their ids: the deck (an arch's), the railings, the posts; and where an arch's old deck goes, sunk */
function design(spec: WoodBridgeSpec, old: Box3, hf: Heightfield): { pieces: { box: Box3; tag: string }[]; sink: (b: Box3) => Box3 } {
  // (u runs along the bridge, v across it)
  const alongX = spec.axis === 'x';
  const uv = ({ min, max }: Box3): [number, number, number, number] => (alongX ? [min.x, max.x, min.z, max.z] : [min.z, max.z, min.x, max.x]);
  const [u0, u1, v0, v1] = uv(old);
  const end = old.max.y;
  const make = (ua: number, ub: number, va: number, vb: number, y0: number, y1: number): Box3 => (alongX ? box3(ua, y0, va, ub, y1, vb) : box3(va, y0, ua, vb, y1, ub));
  const lowest = (ua: number, ub: number, va: number, vb: number): number => {
    const [n, m] = [Math.ceil((ub - ua) / SAMPLE), Math.ceil((vb - va) / SAMPLE)];
    let low = Infinity;
    for (let i = 0; i <= n; i++)
      for (let k = 0; k <= m; k++) {
        const [u, v] = [ua + ((ub - ua) * i) / n, va + ((vb - va) * k) / m];
        low = Math.min(low, alongX ? hf.height(u, v) : hf.height(v, u));
      }
    return low;
  };
  const foot = (ua: number, ub: number, va: number, vb: number): number => r3(lowest(ua, ub, va, vb) - FOOT);

  // THE DECK. The first and the last tread lie exactly at the old deck's height, so stepping on is what it was; a sine keeps every step under
  // rise * pi / (treads - 1). An arch is closed down to the bed: the room under it is too low for a body and would only catch one.
  // A level bridge has the old deck itself for its one tread: nothing is laid
  const arched = spec.rise > 0;
  const n = arched ? Math.max(3, Math.round((u1 - u0) / spec.tread)) : 1;
  const treads = parts(u0, u1, n).map(([a, b], i) => ({ a, b, top: arched ? r3(end + spec.rise * Math.sin((Math.PI * i) / (n - 1))) : end }));
  const pieces: { box: Box3; tag: string }[] = arched ? treads.map(({ a, b, top }) => ({ box: make(a, b, v0, v1, foot(a, b, v0, v1), top), tag: WOOD_BRIDGE_TAGS.deck })) : [];

  // (outside the deck's edges, their inner faces in line with them: he slides past the joint of post and railing)
  const outside = (side: '-' | '+', width: number): [number, number] => (side === '-' ? [v0 - width, v0] : [v1, v1 + width]);
  const { rail, posts } = spec;
  const loU = r3(u0 + (spec.insetLo ?? 0)), hiU = r3(u1 - (spec.insetHi ?? 0));
  if (rail) {
    // (from post to post; a piece stands over the highest tread beside it)
    const from = loU + (posts?.side ?? 0), to = hiU - (posts?.side ?? 0);
    if (to <= from) throw new Error(`${spec.name}: no room for a railing between its posts`);
    for (const side of ['-', '+'] as const) {
      const [va, vb] = outside(side, rail.width);
      for (const [a, b] of parts(from, to, arched ? Math.max(1, Math.round((to - from) / spec.tread)) : 1)) {
        const beside = Math.max(...treads.filter((t) => t.b > a + 1e-6 && t.a < b - 1e-6).map((t) => t.top));
        pieces.push({ box: make(a, b, va, vb, arched ? foot(a, b, va, vb) : old.min.y, r3(beside + rail.height)), tag: WOOD_BRIDGE_TAGS.rail });
      }
    }
  }
  if (posts)
    for (const corner of ['lo-', 'lo+', 'hi-', 'hi+'] as const) {
      const [a, b] = corner.startsWith('lo') ? [loU, loU + posts.side] : [hiU - posts.side, hiU];
      const [va, vb] = outside(corner.endsWith('-') ? '-' : '+', posts.side);
      const lamp = posts.lampCorners.includes(corner);
      pieces.push({ box: make(a, b, va, vb, foot(a, b, va, vb), r3(end + (lamp ? posts.lampHeight : posts.capHeight))), tag: lamp ? WOOD_BRIDGE_TAGS.lamp : WOOD_BRIDGE_TAGS.post });
    }

  const sink = (b: Box3): Box3 => {
    const [ua, ub, va, vb] = uv(b);
    const top = r3(lowest(ua, ub, va, vb) - SUNK);
    return make(ua, ub, va, vb, r3(top - (b.max.y - b.min.y)), top);
  };
  return { pieces, sink };
}

export const woodBridgesAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  // (without the stretch, as the pond's crossing does: the game always builds with it, and that level is the one the recorded checksums are of)
  if (!WOOD_BRIDGE_ON.on || !stretch) return;
  const hf = new Heightfield(level.terrain);
  for (const spec of activeWoodBridges()) layBridge(level, spec, hf, (stretch.replaced ??= []));
};

function layBridge(level: Level, spec: WoodBridgeSpec, hf: Heightfield, replaced: NonNullable<StretchRecord['replaced']>): void {
  const found = level.solids.filter(spec.match);
  if (found.length !== 1) throw new Error(`${spec.name}: ${found.length} flat decks match, not 1`);
  if (level.solids.some((s) => s.group === spec.group)) throw new Error(`${spec.name}: solid group ${spec.group} is taken`);
  const old = found[0];
  const rails = spec.oldRails ? level.solids.filter(spec.oldRails) : [];
  if (spec.oldRails && !rails.length) throw new Error(`${spec.name}: its old railings are not in the level`);
  const { pieces, sink } = design(spec, old.box, hf);
  if (pieces.length > spec.ids) throw new Error(`${spec.name}: ${pieces.length} pieces, more than its ${spec.ids} ids`);
  const taken = new Set(level.solids.map((s) => s.id));
  const laid = pieces.map(({ box, tag }, i): Solid => ({ id: spec.firstId - i, leg: spec.leg, box, material: 'wood', tag, group: spec.group, ...(tag === WOOD_BRIDGE_TAGS.deck || spec.openEdge ? {} : { slideTop: true }) }));
  for (const s of laid) if (taken.has(s.id)) throw new Error(`${spec.name}: solid id ${s.id} is taken`);
  // (new records with new boxes: the leg's own checks hold the old box and go on describing the crossing as it was laid out)
  const sunk = spec.rise > 0 ? [old] : [];
  for (const s of sunk) level.solids[level.solids.indexOf(s)] = { ...s, box: sink(s.box) };
  const gone = new Set(rails);
  if (gone.size) level.solids = level.solids.filter((s) => !gone.has(s));
  level.solids.splice(level.solids.findIndex((s) => s.id === old.id) + 1, 0, ...laid);
  replaced.push(...sunk.map((s) => ({ kind: 'solid' as const, id: s.id, by: spec.name })), ...rails.map((s) => ({ kind: 'solid' as const, id: s.id, by: spec.name, removed: true })), ...laid.map((s) => ({ kind: 'solid' as const, id: s.id, by: spec.name, added: true })));
}
