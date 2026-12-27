// THE OLD STONE MAUSOLEUM in the cove north of the Hollow Ronin's cemetery (the user, of its picture: "yeah, make it even larger with a wraith
// in front of it"): 12 m wide, 7.5 m tall, on a raised terrace with a porch, a broad stair, two blue stone lanterns and four small gravestones.
// THE SOLIDS ONLY: the artist draws it, and the paved way from the cemetery wall's opening, from these records. Nobody is posted here yet: the
// wraith's place and the fight's ground are constants for the Ronin's coder.
// THE RULINGS (the Arena Audit and the Mechanics Lead):
//  - walls, roof, porch, pillars, lanterns and stones are all `slideTop`: no parkour on any of them (the named exception to "walls can be run
//    along": the tomb would be a way up the cliff and out of the cove), and nobody rests on one. Only the terrace and the stair are floors;
//  - the roof is a stepped gable of four strips, each 1.5 m deep: `SLIDE_TOP_MAX_WIDTH`, so no entry in the allowlist;
//  - the tomb is sunk into the north cliff, z 536.0 to 542.0: no slot behind it;
//  - cleared with 0 enemies within 40 m, before the wraith: RE-FLY IT once the wraith is placed.
// Their ids are their own, below 0, and they lie beside the cemetery's wall in the list, not at its end (as ./bridgePosts.ts): no other id moves
// and the level's last solid stays the last. What grows in the cove goes, a tree together with its trunk: a trunk alone would be an unseen pillar.
import type { DecorKind, EnemySpawn, Level, Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';

type XZ = readonly [x: number, z: number];

export const MAUSOLEUM_ON = { on: true };
export const MAUSOLEUM = {
  /** the first piece's id; the others count down from it, to -2359 (-2300 … -2307 are the pond's slabs, -2320 … -2327 the bridges' posts) */
  firstId: -2340,
  /** right after the cemetery's own, 400 (solids group) */
  group: 401,
  /** dedicated enemy group for the mausoleum's standalone 3-life wraith (no company, isolated from Hollow Ronin 400) */
  wraithGroup: 4010,
  /** unique enemy id for the mausoleum's standalone 3-life wraith */
  wraithId: 4010,
  leg: 3,
  by: 'the mausoleum',
  centreX: -9,
  /** where the floor's height is taken (`baseY`, about 54.3): every height of the tomb and the terrace counts from it */
  base: { x: -9, z: 536 },
  /** the tomb and its roof: abutting strips from the front eave back into the cliff; `tops`: m over baseY (eave, slope, ridge, rear slope) */
  body: { x0: -15, x1: -3, z0: 536, strip: 1.5, tops: [5.5, 6.2, 6.9, 7.5], bury: 0.6, tag: 'mausoleum-body' },
  /** the eave before the door, y0 … y1 m over baseY: over 3 m of headroom above the terrace */
  porch: { x0: -12, x1: -6, z0: 534.5, z1: 536, y0: 4.3, y1: 5.2, tag: 'mausoleum-porch' },
  /** from `sink` m under the terrace's top to `top` m over baseY, 0.1 m into the eave */
  pillar: { at: [[-11.2, 534.8], [-6.8, 534.8]] as readonly XZ[], size: 0.64, sink: 0.3, top: 4.4, tag: 'mausoleum-pillar' },
  /** a floor; `top`: m over baseY */
  terrace: { x0: -15.3, x1: -2.7, z0: 532.5, z1: 536, top: 1.08, bury: 0.6, tag: 'mausoleum-terrace' },
  /** six treads up to the terrace, which is the seventh rise: about 0.22 m each. `maxRise`: under the 0.4 m a body steps up */
  stair: { x0: -11.6, x1: -6.4, z0: 530.34, treads: 6, depth: 0.36, bury: 0.4, maxRise: 0.38, tag: 'mausoleum-stair' },
  /** round; `top`: m over the ground at its middle */
  lantern: { at: [[-12.8, 530.7], [-5.2, 530.7]] as readonly XZ[], r: 0.46, top: 1.9, bury: 0.3, tag: 'mausoleum-lantern' },
  /** two on the west side, two on the east; `top`: m over the ground at its middle */
  stone: { at: [[-12.8, 525.8], [-12.5, 523.6], [-4, 525.8], [-3.8, 523.6]] as readonly XZ[], size: [0.44, 0.62] as XZ, top: 0.85, bury: 0.3, tag: 'mausoleum-stone' },
  /** where the wraith is to stand: on the terrace, before the door (its height: `MAUSOLEUM_OF`) */
  wraith: { x: -9, z: 533.8 },
  /** the ground of its fight */
  coveGround: { x0: -15, x1: -3, z0: 522, z1: 536 },
  /** what grows in here goes */
  clear: { x0: -16, x1: -2, z0: 522, z1: 542.5 },
  /** m between the ground's samples (its cells are 2 m) */
  sample: 0.2,
};
/** what was built: the ids in order (body, porch, pillars, terrace, stair, lanterns, stones), the floor's and the ridge's height, the wraith's feet */
export const MAUSOLEUM_OF = new WeakMap<Level, { ids: number[]; terraceY: number; ridgeY: number; wraith: { x: number; y: number; z: number } }>();

const GROWTH = new Set<DecorKind>(['bamboo', 'grass', 'reeds', 'rock', 'pine', 'maple', 'blossom']);
const TREES = new Set<DecorKind>(['pine', 'maple', 'blossom']);
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

type Piece = Omit<Solid, 'id' | 'leg' | 'group' | 'material'>;

function pieces(hf: Heightfield): { list: Piece[]; terraceY: number; ridgeY: number } {
  const M = MAUSOLEUM;
  const lowest = (x0: number, z0: number, x1: number, z1: number): number => {
    const [n, m] = [Math.ceil((x1 - x0) / M.sample), Math.ceil((z1 - z0) / M.sample)];
    let low = Infinity;
    for (let i = 0; i <= n; i++) for (let k = 0; k <= m; k++) low = Math.min(low, hf.height(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * k) / m));
    return low;
  };
  /** a box that stands `bury` m deep in the lowest ground under it */
  const sunk = (x0: number, z0: number, x1: number, z1: number, top: number, bury: number): Box3 => box3(r3(x0), r3(lowest(x0, z0, x1, z1) - bury), r3(z0), r3(x1), r3(top), r3(z1));

  const baseY = hf.height(M.base.x, M.base.z);
  const terraceY = r3(baseY + M.terrace.top);
  const { body: B, porch: P, pillar: C, terrace: T, stair: S, lantern: L, stone: G } = M;

  const foot = hf.height(M.centreX, S.z0);
  const rise = (terraceY - foot) / (S.treads + 1);
  if (!(rise > 0 && rise <= S.maxRise)) throw new Error(`mausoleum: the stair would rise ${rise.toFixed(2)} m a step, from ${foot.toFixed(2)} to ${terraceY} (0 to ${S.maxRise} m)`);

  const list: Piece[] = [
    ...B.tops.map((top, i): Piece => ({ box: sunk(B.x0, B.z0 + i * B.strip, B.x1, B.z0 + (i + 1) * B.strip, baseY + top, B.bury), tag: B.tag, slideTop: true })),
    { box: box3(P.x0, r3(baseY + P.y0), P.z0, P.x1, r3(baseY + P.y1), P.z1), tag: P.tag, slideTop: true },
    ...C.at.map(([x, z]): Piece => {
      const h = C.size / 2;
      return { box: box3(r3(x - h), r3(terraceY - C.sink), r3(z - h), r3(x + h), r3(baseY + C.top), r3(z + h)), tag: C.tag, slideTop: true, cameraTag: 'fades' };
    }),
    { box: sunk(T.x0, T.z0, T.x1, T.z1, terraceY, T.bury), tag: T.tag },
    ...Array.from({ length: S.treads }, (_, i): Piece => ({ box: sunk(S.x0, S.z0 + i * S.depth, S.x1, S.z0 + (i + 1) * S.depth, foot + (i + 1) * rise, S.bury), tag: S.tag })),
    ...L.at.map(([x, z]): Piece => ({ box: sunk(x - L.r, z - L.r, x + L.r, z + L.r, hf.height(x, z) + L.top, L.bury), shape: 'cylinder', tag: L.tag, slideTop: true, cameraTag: 'fades' })),
    ...G.at.map(([x, z]): Piece => {
      const [hx, hz] = [G.size[0] / 2, G.size[1] / 2];
      return { box: sunk(x - hx, z - hz, x + hx, z + hz, hf.height(x, z) + G.top, G.bury), tag: G.tag, slideTop: true };
    }),
  ];
  return { list, terraceY, ridgeY: r3(baseY + Math.max(...B.tops)) };
}

export const mausoleumAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  if (!MAUSOLEUM_ON.on || !stretch) return;
  const tags = level.solids.map((s) => s.tag);
  const beside = tags.includes('cemetery-wall') ? tags.lastIndexOf('cemetery-wall') : tags.lastIndexOf('haka');
  if (beside < 0) return; // (a level without the cemetery has no mausoleum either)
  const M = MAUSOLEUM;
  const hf = new Heightfield(level.terrain);
  const { list, terraceY, ridgeY } = pieces(hf);
  const replaced = (stretch.replaced ??= []);

  const taken = new Set(level.solids.map((s) => s.id));
  const built = list.map((p, i): Solid => ({ id: M.firstId - i, leg: M.leg as Solid['leg'], material: 'stone', group: M.group, ...p }));
  for (const { id } of built) {
    if (taken.has(id)) throw new Error(`mausoleum: solid id ${id} is taken`);
    replaced.push({ kind: 'solid', id, by: M.by, added: true });
  }
  level.solids.splice(beside + 1, 0, ...built);

  // WHAT GROWS THERE GOES, each tree with its trunk (the one solid centred on it)
  const { x0, x1, z0, z1 } = M.clear;
  const gone = new Set(level.decor.filter((d) => GROWTH.has(d.kind) && d.pos.x >= x0 && d.pos.x <= x1 && d.pos.z >= z0 && d.pos.z <= z1));
  const trees = [...gone].filter((d) => TREES.has(d.kind));
  const felled = new Set(level.solids.filter(({ tag, box: { min, max } }) => tag === 'trunk' && trees.some((d) => Math.hypot((min.x + max.x) / 2 - d.pos.x, (min.z + max.z) / 2 - d.pos.z) <= 0.02)));
  for (const d of gone) replaced.push({ kind: 'decor', id: d.id, by: M.by, removed: true });
  for (const s of felled) replaced.push({ kind: 'solid', id: s.id, by: M.by, removed: true });
  if (gone.size) level.decor = level.decor.filter((d) => !gone.has(d));
  if (felled.size) level.solids = level.solids.filter((s) => !felled.has(s));

  const wraithPos = { x: M.wraith.x, y: terraceY, z: M.wraith.z };
  if (level.spawns.enemies.some((e) => e.id === M.wraithId)) throw new Error(`mausoleum: enemy id ${M.wraithId} is taken`);
  const { x0: gx0, x1: gx1, z0: gz0, z1: gz1 } = M.coveGround;
  const wraithSpawn: EnemySpawn = {
    id: M.wraithId,
    leg: M.leg as EnemySpawn['leg'],
    kind: 'ninja',
    class: 'wisp',
    pos: { ...wraithPos },
    yaw: Math.PI,
    groupId: M.wraithGroup,
    ground: [box3(gx0, r3(terraceY - 6), gz0, gx1, r3(terraceY + 8), gz1)],
    patrol: [
      { x: -11.5, y: r3(hf.height(-11.5, 526.2)), z: 526.2 },
      { x: -6.5, y: r3(hf.height(-6.5, 526.2)), z: 526.2 },
      { ...wraithPos },
    ],
  };
  level.spawns.enemies.push(wraithSpawn);
  replaced.push({ kind: 'enemy', id: M.wraithId, by: M.by, added: true });

  MAUSOLEUM_OF.set(level, { ids: built.map((s) => s.id), terraceY, ridgeY, wraith: wraithPos });
};
