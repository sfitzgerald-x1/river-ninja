// THE POND's COBBLESTONE ARCH BRIDGE (the user: "this bridge could be better, it should be arched with cobblestone"):
// a 16 m stone arch between the sakura pond island (z -32) and the forest gate bank (z -16), 3.0 m clear walking width,
// 1.38 m sine rise in 40 treads (max step 0.108 m), real parabolic vault underneath, solid abutments at the outer 2.4 m
// each end, low 0.35 m stone parapets (0.55 m high) and four 0.50 m corner posts (0.90 m high), all slide-off.
// Only added (negative ids) or reshaped in place (the four old stepping stones sunk below the bed, the wide landing
// narrowed to flush bridge width, all keeping their ids and group 2003), so no solid id moves anywhere else.
import type { Level, Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';

export const POND_CROSSING_ON = { on: true };
export const POND_CROSSING = {
  /** the first deck tread's id; treads count down from here (-2300 … -2339? wait: -2320..-2327 belong to bridgePosts.ts!) */
  firstId: -2300,
  /** negative id block for treads past -2319, parapets, and posts (well clear of -2320..-2327 used by bridgePosts.ts) */
  extraFirstId: -2400,
  /** the stones' and the landing's group in ascent/build.ts: shared by every piece of the bridge */
  group: 2003,
  /** tags read by World Art's pondBridge renderer */
  tag: 'pond-slab',
  parapetTag: 'pond-parapet',
  postTag: 'pond-post',
  /** m: clear walking width between the parapets */
  width: 3,
  /** span along z, south bank to north bank (16.0 m, both banks at y = 21.00) */
  z0: -32,
  z1: -16,
  bankY: 21,
  /** m: sine crown rise at mid-span (z = -24 → apex y = 22.38) */
  crown: 1.32,
  /** m: level south threshold (2 treads at bankY) so downhill sprinting off the island settles on flat stone before the first rising step */
  southFlat: 0.8,
  /** number of deck treads (0.40 m each → max step 0.1083 m ≤ 0.11 m) */
  treads: 40,
  /** parabolic vault opening: soffit(z) = archBase + archRise * (1 - ((z - zMid) / archHalf)^2) for |z - zMid| < archHalf */
  archHalf: 5.6,
  archBase: 19.96,
  archRise: 1.85,
  /** low stone parapets outside the 3.0 m deck, and 4 corner posts (all slideTop: true) */
  parapet: { thick: 0.35, h: 0.55 },
  post: { side: 0.5, h: 0.9 },
  /** m: solid abutments and posts extend this far below the lowest bed under the bridge */
  sink: 0.4,
  /** m: old stepping stones are sunk this far below the pond bed (19.50 → 19.45) */
  stoneSink: 0.05,
  /** m between ground samples */
  sample: 0.2,
} as const;

/** what was laid: the bridge's added ids and deck boxes, south to north, plus parapet/post ids */
export const POND_CROSSING_OF = new WeakMap<Level, { ids: number[]; deckIds: number[]; boxes: Box3[]; archSpan: [number, number] }>();

const BY = 'the pond crossing';
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** deck walking height at z ∈ [z0, z1] */
export function pondDeckY(z: number): number {
  const C = POND_CROSSING;
  const zStart = C.z0 + C.southFlat;
  if (z <= zStart) return C.bankY;
  const u = Math.max(0, Math.min(1, (z - zStart) / (C.z1 - zStart)));
  return r3(C.bankY + C.crown * Math.sin(Math.PI * u));
}

/** arch soffit height at z (returns null outside the open vault, where solid stone abutments reach the bed) */
export function pondSoffitY(z: number): number | null {
  const C = POND_CROSSING;
  const zMid = (C.z0 + C.z1) / 2;
  const d = (z - zMid) / C.archHalf;
  if (Math.abs(d) >= 1) return null;
  return r3(C.archBase + C.archRise * (1 - d * d));
}

/** the stones, south to north, and the landing behind them */
export function pondStones(level: Level): { stones: Solid[]; landing: Solid } {
  const of = (tag: string) => level.solids.filter((s) => s.group === POND_CROSSING.group && s.tag === tag);
  const stones = of('stepping-stone').sort((a, b) => a.box.min.z - b.box.min.z);
  const landings = of('temple-step');
  if (stones.length !== 4 || landings.length !== 1) throw new Error(`pond crossing: ${stones.length} stepping stones and ${landings.length} landings in group ${POND_CROSSING.group}, not 4 and 1`);
  return { stones, landing: landings[0] };
}

function buildBridge(level: Level): { deck: Box3[]; parapets: Box3[]; posts: Box3[]; foot: number; x: number } {
  const C = POND_CROSSING;
  const { stones } = pondStones(level);
  const mid = (s: Solid, k: 'x' | 'z') => (s.box.min[k] + s.box.max[k]) / 2;
  const x = r3(stones.reduce((sum, s) => sum + mid(s, 'x'), 0) / stones.length);
  const [x0, x1] = [r3(x - C.width / 2), r3(x + C.width / 2)];
  const hf = new Heightfield(level.terrain);
  const [n, m] = [Math.ceil((C.width + 2 * C.post.side) / C.sample), Math.ceil((C.z1 - C.z0) / C.sample)];
  let low = Infinity;
  for (let i = 0; i <= n; i++)
    for (let k = 0; k <= m; k++)
      low = Math.min(low, hf.height(x0 - C.post.side + ((C.width + 2 * C.post.side) * i) / n, C.z0 + ((C.z1 - C.z0) * k) / m));
  const foot = r3(low - C.sink);
  const step = (C.z1 - C.z0) / C.treads;

  const deck: Box3[] = [];
  const parapets: Box3[] = [];
  const postS0 = C.z0;
  const postS1 = r3(C.z0 + C.post.side);
  const postN0 = r3(C.z1 - C.post.side);
  const postN1 = C.z1;

  for (let i = 0; i < C.treads; i++) {
    const a = r3(C.z0 + i * step);
    const b = r3(C.z0 + (i + 1) * step);
    const zm = (a + b) / 2;
    const top = pondDeckY(zm);
    // (solid abutment whenever either edge is outside the vault opening; otherwise parabolic vault soffit at the lower edge)
    const sa = pondSoffitY(a);
    const sb = pondSoffitY(b);
    const bottom = sa !== null && sb !== null ? Math.min(sa, sb) : foot;
    deck.push(box3(x0, bottom, a, x1, top, b));

    // parapets: same density and bottom as treads, clipped to stay clear of the four end posts
    const pa = Math.max(a, postS1);
    const pb = Math.min(b, postN0);
    if (pb - pa > 1e-3) {
      const pTop = r3(top + C.parapet.h);
      parapets.push(box3(r3(x0 - C.parapet.thick), bottom, pa, x0, pTop, pb));
      parapets.push(box3(x1, bottom, pa, r3(x1 + C.parapet.thick), pTop, pb));
    }
  }

  const postTop = r3(C.bankY + C.post.h);
  const posts: Box3[] = [
    box3(r3(x0 - C.post.side), foot, postS0, x0, postTop, postS1),
    box3(x1, foot, postS0, r3(x1 + C.post.side), postTop, postS1),
    box3(r3(x0 - C.post.side), foot, postN0, x0, postTop, postN1),
    box3(x1, foot, postN0, r3(x1 + C.post.side), postTop, postN1),
  ];

  return { deck, parapets, posts, foot, x };
}

export const pondCrossingAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  // (without the stretch, as the palace does: the game always builds with it, and that level is the one the recorded checksums are of)
  if (!POND_CROSSING_ON.on || !stretch) return;
  const C = POND_CROSSING;
  const { stones, landing } = pondStones(level);
  const { deck, parapets, posts, foot, x } = buildBridge(level);
  const [x0, x1] = [r3(x - C.width / 2), r3(x + C.width / 2)];

  // reshape the north landing in place to flush bridge width (keeping id 214 and group 2003, zero id shift)
  landing.box = box3(x0, foot, C.z1, x1, C.bankY, landing.box.max.z);
  // sink the four old stepping stones below the pond bed in place (keeping their ids and group 2003)
  const hf = new Heightfield(level.terrain);
  for (const st of stones) {
    const bed = hf.height((st.box.min.x + st.box.max.x) / 2, (st.box.min.z + st.box.max.z) / 2);
    const top = r3(bed - C.stoneSink);
    st.box = box3(st.box.min.x, Math.min(st.box.min.y, r3(top - 0.3)), st.box.min.z, st.box.max.x, top, st.box.max.z);
  }

  // allocate negative ids: -2300..-2319 (20 ids) then -2400 downward, clear of bridgePosts.ts (-2320..-2327)
  let nextDeck = C.firstId;
  let nextExtra = C.extraFirstId;
  const alloc = (): number => (nextDeck > -2320 ? nextDeck-- : nextExtra--);

  const taken = new Set(level.solids.map((s) => s.id));
  const laidDeck: Solid[] = deck.map((box) => ({ box, material: 'stone', tag: C.tag, group: C.group, id: alloc(), leg: 2 }));
  const laidParapets: Solid[] = parapets.map((box) => ({ box, material: 'stone', tag: C.parapetTag, group: C.group, id: alloc(), leg: 2, slideTop: true }));
  const laidPosts: Solid[] = posts.map((box) => ({ box, material: 'stone', tag: C.postTag, group: C.group, id: alloc(), leg: 2, slideTop: true }));
  const laid = [...laidDeck, ...laidParapets, ...laidPosts];
  for (const s of [...stones, landing]) (stretch.replaced ??= []).push({ kind: 'solid', id: s.id, by: BY });
  for (const s of laid) {
    if (taken.has(s.id)) throw new Error(`pond crossing: solid id ${s.id} is taken`);
    (stretch.replaced ??= []).push({ kind: 'solid', id: s.id, by: BY, added: true });
  }
  level.solids.splice(level.solids.indexOf(landing) + 1, 0, ...laid);
  const zMid = (C.z0 + C.z1) / 2;
  POND_CROSSING_OF.set(level, {
    ids: laid.map((s) => s.id),
    deckIds: laidDeck.map((s) => s.id),
    boxes: deck,
    archSpan: [r3(zMid - C.archHalf), r3(zMid + C.archHalf)],
  });
};
