// THE POND's COBBLESTONE ARCH BRIDGES (the user: "this bridge could be better, it should be arched with cobblestone"
// and "hmm lets make sure this stylistically matches the bridge from the otherside"):
// a matching pair of 16 m stone arches on both sides of the sakura pond island — north (group 2003, z -32..-16) and
// south (group 2002, z -60..-44), each 3.0 m clear walking width, 1.32 m sine rise in 40 treads (max step 10.8 cm)
// with a 0.8 m level threshold on the island side, real parabolic vault underneath, solid abutments at the outer 2.4 m
// each end, low 0.35 m stone parapets (0.55 m high) and four 0.50 m corner posts (0.90 m high), all slide-off.
// All new solids use negative ids so no other solid id moves anywhere else.
import type { Level, Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';

export const POND_CROSSING_ON = { on: true };
export const POND_SOUTH_ON = { on: true };

export const POND_CROSSING = {
  /** the first deck tread's id; treads count down from here (-2320..-2327 belong to bridgePosts.ts) */
  firstId: -2300,
  /** negative id block for treads past -2319, parapets, and posts (clear of -2320..-2327) */
  extraFirstId: -2400,
  /** the stones' and the landing's group in ascent/build.ts: shared by every piece of the north bridge */
  group: 2003,
  /** tags read by World Art's cobbleBridge renderer */
  tag: 'pond-slab',
  parapetTag: 'pond-parapet',
  postTag: 'pond-post',
  /** m: clear walking width between the parapets */
  width: 3,
  /** span along z, south bank to north bank (16.0 m, both banks at y = 21.00) */
  z0: -32,
  z1: -16,
  bankY: 21,
  /** m: sine crown rise at mid-span (max step 10.8 cm <= 11 cm) */
  crown: 1.32,
  /** m: level island-side threshold (2 treads at bankY) so downhill sprinting off the island settles on flat stone */
  southFlat: 0.8,
  /** number of deck treads (0.40 m each) */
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
  /** m: old stepping stones are sunk this far below the pond bed (19.50 -> 19.45) */
  stoneSink: 0.05,
  /** m between ground samples */
  sample: 0.2,
} as const;

/** Mirror twin for the south pond bridge (group 2002, z -60..-44, level threshold on the north/island side). */
export const POND_SOUTH = {
  firstId: -2550,
  group: 2002,
  z0: -60,
  z1: -44,
  crown: 1.25,
  southFlat: 0.8,
  northFlat: 0.8,
} as const;

/** what was laid on the north bridge */
export const POND_CROSSING_OF = new WeakMap<Level, { ids: number[]; deckIds: number[]; boxes: Box3[]; archSpan: [number, number] }>();
/** what was laid on the south bridge */
export const POND_SOUTH_OF = new WeakMap<Level, { ids: number[]; deckIds: number[]; boxes: Box3[]; archSpan: [number, number]; removedIds: number[] }>();

const BY = 'the pond crossing';
const BY_SOUTH = 'the south pond bridge';
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

interface SpanSpec {
  z0: number;
  z1: number;
  crown?: number;
  southFlat?: number;
  northFlat?: number;
}

function deckY(span: SpanSpec, z: number): number {
  const C = POND_CROSSING;
  const a = span.z0 + (span.southFlat ?? 0);
  const b = span.z1 - (span.northFlat ?? 0);
  if (z <= a || z >= b) return C.bankY;
  const u = Math.max(0, Math.min(1, (z - a) / (b - a)));
  return r3(C.bankY + (span.crown ?? C.crown) * Math.sin(Math.PI * u));
}

function soffitY(span: SpanSpec, z: number): number | null {
  const C = POND_CROSSING;
  const zMid = (span.z0 + span.z1) / 2;
  const d = (z - zMid) / C.archHalf;
  if (Math.abs(d) >= 1) return null;
  return r3(C.archBase + C.archRise * (1 - d * d));
}

/** north deck walking height at z in [z0, z1] */
export const pondDeckY = (z: number): number => deckY(POND_CROSSING, z);
/** south deck walking height at z in [-60, -44] */
export const pondSouthDeckY = (z: number): number => deckY(POND_SOUTH, z);
/** north arch soffit height at z (null outside the open vault) */
export const pondSoffitY = (z: number): number | null => soffitY(POND_CROSSING, z);
/** south arch soffit height at z (null outside the open vault) */
export const pondSouthSoffitY = (z: number): number | null => soffitY(POND_SOUTH, z);

/** the stones, south to north, and the landing behind them */
export function pondStones(level: Level): { stones: Solid[]; landing: Solid } {
  const of = (tag: string) => level.solids.filter((s) => s.group === POND_CROSSING.group && s.tag === tag);
  const stones = of('stepping-stone').sort((a, b) => a.box.min.z - b.box.min.z);
  const landings = of('temple-step');
  if (stones.length !== 4 || landings.length !== 1) throw new Error(`pond crossing: ${stones.length} stepping stones and ${landings.length} landings in group ${POND_CROSSING.group}, not 4 and 1`);
  return { stones, landing: landings[0] };
}

function buildArch(level: Level, x: number, span: SpanSpec): { deck: Box3[]; parapets: Box3[]; posts: Box3[]; foot: number } {
  const C = POND_CROSSING;
  const [x0, x1] = [r3(x - C.width / 2), r3(x + C.width / 2)];
  const hf = new Heightfield(level.terrain);
  const [n, m] = [Math.ceil((C.width + 2 * C.post.side) / C.sample), Math.ceil((span.z1 - span.z0) / C.sample)];
  let low = Infinity;
  for (let i = 0; i <= n; i++)
    for (let k = 0; k <= m; k++)
      low = Math.min(low, hf.height(x0 - C.post.side + ((C.width + 2 * C.post.side) * i) / n, span.z0 + ((span.z1 - span.z0) * k) / m));
  const foot = r3(low - C.sink);
  const step = (span.z1 - span.z0) / C.treads;

  const deck: Box3[] = [];
  const parapets: Box3[] = [];
  const postS0 = span.z0;
  const postS1 = r3(span.z0 + C.post.side);
  const postN0 = r3(span.z1 - C.post.side);
  const postN1 = span.z1;

  for (let i = 0; i < C.treads; i++) {
    const a = r3(span.z0 + i * step);
    const b = r3(span.z0 + (i + 1) * step);
    const zm = (a + b) / 2;
    const top = deckY(span, zm);
    const sa = soffitY(span, a);
    const sb = soffitY(span, b);
    const bottom = sa !== null && sb !== null ? Math.min(sa, sb) : foot;
    deck.push(box3(x0, bottom, a, x1, top, b));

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

  return { deck, parapets, posts, foot };
}

export const pondCrossingAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  if (!stretch) return;
  const C = POND_CROSSING;
  const mid = (s: Solid, k: 'x' | 'z') => (s.box.min[k] + s.box.max[k]) / 2;

  if (POND_CROSSING_ON.on) {
    const { stones, landing } = pondStones(level);
    const x = r3(stones.reduce((sum, s) => sum + mid(s, 'x'), 0) / stones.length);
    const { deck, parapets, posts, foot } = buildArch(level, x, C);
    const [x0, x1] = [r3(x - C.width / 2), r3(x + C.width / 2)];

    landing.box = box3(x0, foot, C.z1, x1, C.bankY, landing.box.max.z);
    const hf = new Heightfield(level.terrain);
    for (const st of stones) {
      const bed = hf.height(mid(st, 'x'), mid(st, 'z'));
      const top = r3(bed - C.stoneSink);
      st.box = box3(st.box.min.x, Math.min(st.box.min.y, r3(top - 0.3)), st.box.min.z, st.box.max.x, top, st.box.max.z);
    }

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
  }

  if (POND_SOUTH_ON.on) {
    const old = level.solids.filter((s) => s.group === POND_SOUTH.group);
    if (old.length === 0) return;
    const decks = old.filter((s) => s.tag === 'bridge');
    const x = r3(decks.reduce((sum, s) => sum + mid(s, 'x'), 0) / decks.length);
    const { deck, parapets, posts } = buildArch(level, x, POND_SOUTH);
    const at = level.solids.indexOf(old[0]);
    const oldSet = new Set(old);
    const removedIds = old.map((s) => s.id);

    let nextId = POND_SOUTH.firstId;
    const taken = new Set(level.solids.map((s) => s.id));
    const laidDeck: Solid[] = deck.map((box) => ({ box, material: 'stone', tag: C.tag, group: POND_SOUTH.group, id: nextId--, leg: 2 }));
    const laidParapets: Solid[] = parapets.map((box) => ({ box, material: 'stone', tag: C.parapetTag, group: POND_SOUTH.group, id: nextId--, leg: 2, slideTop: true }));
    const laidPosts: Solid[] = posts.map((box) => ({ box, material: 'stone', tag: C.postTag, group: POND_SOUTH.group, id: nextId--, leg: 2, slideTop: true }));
    const laid = [...laidDeck, ...laidParapets, ...laidPosts];
    for (const s of old) (stretch.replaced ??= []).push({ kind: 'solid', id: s.id, by: BY_SOUTH, removed: true });
    for (const s of laid) {
      if (taken.has(s.id)) throw new Error(`south pond bridge: solid id ${s.id} is taken`);
      (stretch.replaced ??= []).push({ kind: 'solid', id: s.id, by: BY_SOUTH, added: true });
    }
    level.solids = level.solids.filter((s) => !oldSet.has(s));
    level.solids.splice(at, 0, ...laid);
    const zMid = (POND_SOUTH.z0 + POND_SOUTH.z1) / 2;
    POND_SOUTH_OF.set(level, {
      ids: laid.map((s) => s.id),
      deckIds: laidDeck.map((s) => s.id),
      boxes: deck,
      archSpan: [r3(zMid - C.archHalf), r3(zMid + C.archHalf)],
      removedIds,
    });
  }
};
