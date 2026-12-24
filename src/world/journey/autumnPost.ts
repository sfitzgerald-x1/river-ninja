// THE ARCHER's OUTPOST ON THE AUTUMN SLOPE (leg 3), the second with the 60 m bow: she stands on a wooden lookout on the hillside behind the gates, 50 m
// west of two blades on the road at the thousand gates' last torii. Kill the two unseen and she never learns of it; fight them in the open and she joins in
// after a second (`ARCHER_AI.outpostCallDelay`), from farther off than an ordinary bow reaches. Up to her: the ladder, at her back.
//
// A post-stretch job (all of it lies south of every cut). The lookout's pieces bring ids of their own, below 0, and lie beside leg 3's other solids in the list,
// not at its end: no other solid's id moves, and the palace's coping stays the last solid (as ./switchbackWoods.ts). The trees on the lookout's ground and
// in the line from it to the outpost are taken out; their ids stay unused.
import type { Decor, EnemySpawn, Level, Solid } from '../../core/contract';
import { box3, yawOf, type Box3, type Vec3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';

type XZ = readonly [number, number];
/** on or off (one feature: off, the journey is as before it) */
export const AUTUMN_POST_ON = { on: true };

/** The enemies' ids and their group are FIXED: a save names its dead by them. Never count them up or derive them */
export const AUTUMN_POST = {
  group: 275,
  /** the first piece's id; the others count down from it (the block is kept free to `lastId`). -2850 … -2899 are the King's fort bridge's (./woodBridge.ts) */
  firstId: -3500,
  lastId: -3549,
  /** the lookout: its deck's top over the ground at its middle, half its side (m); the deck is open toward the outpost, the ladder is behind her */
  tower: { at: [-10, 352] as XZ, height: 3.2, half: 1.4, openSide: '+x', ladderSide: '-x' } as const,
  archer: 2270,
  /** the two on the road, 50 m from her. Her line to each runs through the middle of a gap between the torii's west posts, over 0.4 m from their bark: at
   *  (40, 350) the post at (36.48, 350.32) hides the man from her, at (40, 352) the next one is 0.1 m off the line */
  blades: [{ id: 2271, at: [40, 352.4] as XZ }, { id: 2272, at: [40, 349.4] as XZ }],
  /** the preview's start, on the road south of the stream: 25 m from the nearer blade (unaware, he sees 16 m), who looks this way */
  start: { id: 'leg3-autumn-post', name: "Leg 3: the archer's outpost", at: [28, 327] as XZ },
  /** m: no tree or undergrowth this near the lookout; no tree this near her lines to the two */
  clear: 0.9,
  lane: 1.5,
} as const;

export interface AutumnPostRecord {
  /** the lookout's pieces */
  solids: number[];
  /** the deck's top (y) */
  deck: number;
  /** what was taken out: tree trunks, and plants */
  trunks: number[];
  plants: number[];
  /** solids other than trees that touch the lookout: there should be none (autumnPost.test.ts) */
  touching: string[];
}
/** what was built (for the tests) */
export const AUTUMN_POST_OF = new WeakMap<Level, AutumnPostRecord>();

const BY = "the autumn slope's archer outpost";
const r3 = (v: number): number => Math.round(v * 1000) / 1000;
/** from `p` to the segment a – b, in plan */
function segD([x, z]: XZ, [ax, az]: XZ, [bx, bz]: XZ): number {
  const [ex, ez] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(ax + ex * t - x, az + ez * t - z);
}

/** THE LOOKOUT, open to +x, its ladder on -x: a deck on four posts, a rail along each side between. `deck`: its top; `low`: the lowest ground under a box */
function lookout(deck: number, low: (x0: number, z0: number, x1: number, z1: number) => number): Pick<Solid, 'box' | 'tag' | 'climbable' | 'slideTop'>[] {
  const { at: [x, z], half: H } = AUTUMN_POST.tower;
  const [thick, post, foot, rail] = [0.3, 0.28, 0.4, { h: 0.9, w: 0.12 }];
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box3 => box3(r3(x0), r3(y0), r3(z0), r3(x1), r3(y1), r3(z1));
  const out: ReturnType<typeof lookout> = [{ box: box(x - H, deck - thick, z - H, x + H, deck, z + H), tag: 'lookout-deck' }];
  for (const x0 of [x - H, x + H - post])
    for (const z0 of [z - H, z + H - post]) out.push({ box: box(x0, low(x0, z0, x0 + post, z0 + post) - foot, z0, x0 + post, deck - thick, z0 + post), tag: 'lookout-post' });
  // (the ladder ends level with the deck, flush with its edge: he climbs or grabs the edge and walks on)
  const [lx, lz] = [x - H - 0.14, 0.4];
  out.push({ box: box(lx, low(lx, z - lz, x - H, z + lz) - foot, z - lz, x - H, deck, z + lz), tag: 'lookout-ladder', climbable: true });
  // (nobody stands or holds on to a rail: the way up is the ladder's side, or the open one)
  for (const z0 of [z - H, z + H - rail.w]) out.push({ box: box(x - H, deck, z0, x + H, deck + rail.h, z0 + rail.w), tag: 'lookout-rail', slideTop: true });
  return out;
}

export const autumnPostAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  if (!AUTUMN_POST_ON.on) return;
  const A = AUTUMN_POST;
  const { at: [tx, tz], half, height } = A.tower;
  const hf = new Heightfield(level.terrain);
  // (the GROUND, not what stands on it: over the road here lie the gates' solid top beams)
  const on = ([x, z]: XZ): Vec3 => ({ x, y: r3(hf.height(x, z)), z });
  const low = (x0: number, z0: number, x1: number, z1: number): number => Math.min(...[x0, (x0 + x1) / 2, x1].flatMap((x) => [z0, (z0 + z1) / 2, z1].map((z) => hf.height(x, z))));
  const deck = r3(hf.height(tx, tz) + height);
  const rec: AutumnPostRecord = { solids: [], deck, trunks: [], plants: [], touching: [] };
  const replaced = stretch ? (stretch.replaced ??= []) : [];

  // THE GROUND CLEARED: everything that grows round the lookout, and the trees in her lines to the outpost (a trunk goes with its tree)
  const round = ([x, z]: XZ, r = 0) => Math.hypot(Math.max(0, Math.abs(x - tx) - half), Math.max(0, Math.abs(z - tz) - half)) < A.clear + r;
  const inLane = (p: XZ) => A.blades.some((b) => segD(p, [tx, tz], b.at) < A.lane);
  const middle = ({ box: { min, max } }: Solid): XZ => [(min.x + max.x) / 2, (min.z + max.z) / 2];
  const trunks = level.solids.filter((s) => s.tag === 'trunk' && (round(middle(s), (s.box.max.x - s.box.min.x) / 2) || inLane(middle(s))));
  const GROWS: ReadonlySet<Decor['kind']> = new Set<Decor['kind']>(['maple', 'pine', 'bamboo', 'grass']);
  const plants = level.decor.filter((d) => {
    if (!GROWS.has(d.kind)) return false;
    const p: XZ = [d.pos.x, d.pos.z];
    const tree = d.kind !== 'grass' && d.tag !== 'shrub';
    return round(p) || (tree && (inLane(p) || trunks.some((s) => Math.hypot(middle(s)[0] - p[0], middle(s)[1] - p[1]) < 0.05)));
  });
  const [goneSolids, gonePlants] = [new Set(trunks), new Set(plants)];
  level.solids = level.solids.filter((s) => !goneSolids.has(s));
  level.decor = level.decor.filter((d) => !gonePlants.has(d));
  for (const s of trunks) (rec.trunks.push(s.id), replaced.push({ kind: 'solid', id: s.id, by: BY, removed: true }));
  for (const d of plants) (rec.plants.push(d.id), replaced.push({ kind: 'decor', id: d.id, by: BY, removed: true }));

  // THE LOOKOUT
  const pieces = lookout(deck, low).map((p, i): Solid => ({ id: A.firstId - i, leg: 3, material: 'wood', ...p }));
  const taken = new Set(level.solids.map((s) => s.id));
  for (const s of pieces) {
    if (taken.has(s.id) || s.id < A.lastId) throw new Error(`${BY}: solid id ${s.id} is taken or past the block's end`);
    rec.solids.push(s.id);
    replaced.push({ kind: 'solid', id: s.id, by: BY, added: true });
  }
  const meets = (a: Box3, b: Box3) => a.min.x < b.max.x && a.max.x > b.min.x && a.min.y < b.max.y && a.max.y > b.min.y && a.min.z < b.max.z && a.max.z > b.min.z;
  rec.touching = level.solids.filter((s) => pieces.some((p) => meets(p.box, s.box))).map((s) => `#${s.id} ${s.tag ?? s.material}`);
  const last = level.solids.map((s) => s.leg === 3).lastIndexOf(true);
  level.solids.splice(last < 0 ? level.solids.length : last + 1, 0, ...pieces);

  // THE THREE
  const facing = ([x, z]: XZ, [a, b]: XZ) => r3(yawOf({ x: a - x, y: 0, z: b - z }));
  const spawns: EnemySpawn[] = [
    { id: A.archer, leg: 3, kind: 'ninja', class: 'archer', pos: { x: tx, y: deck, z: tz }, yaw: facing([tx, tz], [40, 351]), groupId: A.group },
    ...A.blades.map((b): EnemySpawn => ({ id: b.id, leg: 3, kind: 'ninja', class: 'blade', pos: on(b.at), yaw: facing(b.at, A.start.at), groupId: A.group })),
  ];
  for (const e of spawns) {
    if (level.spawns.enemies.some((q) => q.id === e.id)) throw new Error(`${BY}: enemy id ${e.id} is taken`);
    replaced.push({ kind: 'enemy', id: e.id, by: BY, added: true });
  }
  if (level.spawns.enemies.some((q) => q.groupId === A.group)) throw new Error(`${BY}: group ${A.group} is taken`);
  level.spawns.enemies.push(...spawns);

  // THE PREVIEW's START, looking up the road at the two (`skip`: the Bandit King and the Empress lie behind it, as for leg 3's others)
  (level.sections ??= []).push({ id: A.start.id, name: A.start.name, pos: on(A.start.at), yaw: facing(A.start.at, [40, 350.9]), skip: 2 });
  AUTUMN_POST_OF.set(level, rec);
};
