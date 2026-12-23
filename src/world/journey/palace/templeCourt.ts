// THE TEMPLE's COURT, first build: SOLIDS ONLY, behind `PALACE_STAGES.templeCourt` (off). Stretched coordinates, seed 1. It takes the garden of
// still water out (its island, bridges and flights, the moat's steps, the slot gorge south of z 912) and puts a closed court in its place: from
// gate 3 up a covered way to a platform (73), down the entrance stair into the court (68), out by the gatehouse and up the great stair to the
// forecourt (78). The pagoda becomes the archers' tower. THE GROUND IS WORLD TERRAIN's (the level court, the pond, the great stair's cut):
// nothing here touches it, and every foundation is read from it.
//
// The last call of the palace's build, so no built id moves. The posts, the gate and the shrine at the end are lists only: nothing reads them yet.
//
// WHERE THE BUILT LEVEL DIFFERS FROM THE BRIEF, the built level was followed:
//  - the audience hall's east wall runs to z 869 (not 853), then the stair tower S3 to z 876: over z 853 … 866 the west wall is that wall raised
//    to 85, from z 876 a wall of its own. The drawbridge's doorway in it (z 854 … 858) is walled up, or the court would have a hole;
//  - the west wall ends at z 903, against the last stairwell's south wall: z 903.6 … 906 is that stairwell's inside;
//  - the east wall begins at z 833, the south wall's face (at 834 a gap 1 m wide stayed open);
//  - the covered way's north wall begins at x 5, not 4: x 4 … 5 is the head of the entrance stair.
import type { BarredGate, Level, Solid } from '../../../core/contract';
import { box3, yawOf, type Box3 } from '../../../core/math';
import { pagodaRoofs, SLIDE_TOP_MAX_WIDTH } from '../../slideTop';
import { STRETCH_OF } from '../../stretch';
import { COPING } from './copings';
import type { GarrisonPost } from './garrison';
import { GORGE_FILL, gorgeRocks } from './gorgeFill';
import { LADDER, PALACE_BY, PalaceBuilder } from './kit';

type Rect = { x0: number; z0: number; x1: number; z1: number };

export const TEMPLE_COURT = {
  floor: LADDER.floor,
  /** what the garden built goes inside this rect; the south wall walk's own flight (x −21 … −18) stays */
  cleared: { x0: -28, z0: 836.5, x1: 44, z1: 897 },
  keptFlight: { x0: -21.01, z0: 836.49, x1: -17.99, z1: 840 },
  /** the slot gorge goes south of `z`; only what stands inside this rect is leg 4's gorge */
  gorge: { x0: 50, z0: 840, x1: 62, z1: 912 },
  /** the forecourt gives up this much of its south end to the great stair */
  forecourt: { x0: -9, z0: 900, x1: 9, z1: 915 },
  way: { x0: 4, x1: 36, z0: 836.5, z1: 841, wall: 0.25, foot: 28, head: 14, ceiling: 77, top: 77.3, northFrom: 5 },
  platform: { x0: -6, z0: 836.5, x1: 6, z1: 841, top: 73 },
  entrance: { x0: -5, x1: 5, z0: 841, z1: 849 },
  stepDown: { x0: -8.5, x1: -6, z0: 836, z1: 838.5, foot: LADDER.deck },
  gatehouse: { x0: -9, z0: 895, x1: 9, z1: 900, top: 79, open: [-5, 5] as [number, number], head: 76.5 },
  inner: { z0: 897, z1: 898, top: 79, west: [-28, -9] as [number, number], east: [9, 44] as [number, number] },
  great: { x0: -8, x1: 8, z0: 900, z1: 915, top: 78, wallTop: 81 },
  /** the hall's wall is raised over `raised`, its old doorway closed over `door`; a wall of its own over `own` */
  west: { top: 85, hall: [-29, -28] as [number, number], raised: [853, 866] as [number, number], door: { z0: 854, z1: 858, head: 73 }, own: { x0: -29.5, z0: 876, x1: -28, z1: 903 } },
  east: { x0: 43, z0: 833, x1: 44, z1: 868, top: 84 },
  barracks: { x0: 26, z0: 850, x1: 42, z1: 878, top: 73.5, door: { z0: 862, z1: 866, head: 71, deep: 0.3 } },
  drum: { x0: 28, z0: 881, x1: 36, z1: 889, top: 76, inset: 1 },
  storehouse: { x0: 37, z0: 881, x1: 42, z1: 893, top: 73.5 },
  stable: { x0: -27, z0: 868, x1: -22, z1: 892, top: 73.5 },
  /** a roof's slide-off strips lie on the body, this thick */
  eave: 0.3,
  tower: {
    wall: 0.3,
    door: { z0: 847.4, z1: 850, high: 3 },
    deckNorth: 855,
    stair: { x0: -22.62, x1: -20.1, z0: 845.2, z1: 851.6, steps: 17 },
    posts: { xs: [-21.9, -12.1], zs: [844.5, 852.5], half: 0.25 },
    rail: { thick: 0.2, high: 1.3, gap: [-17.4, -15.4] as [number, number] },
  },
} as const;

/** a flight as built, for the tests: from `foot` to `top` */
export interface CourtStair { name: string; foot: number; top: number; steps: Solid[] }
export interface TempleCourtBuilt {
  added: Solid[];
  /** pieces that stood before and were changed in place */
  changed: Solid[];
  /** ids of the solids taken out */
  removed: number[];
  stairs: CourtStair[];
  /** a new solid's id → the wall, stair or building it belongs to */
  partOf: Map<number, string>;
}
export const TEMPLE_COURT_OF = new WeakMap<Level, TempleCourtBuilt>();

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const mid = (b: Box3) => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 });
const within = (b: Box3, r: Rect) => { const c = mid(b); return c.x > r.x0 && c.x < r.x1 && c.z > r.z0 && c.z < r.z1; };

/** every solid matching `pred` goes (ids left unused), recorded as the kit records its own */
function removeSolids(level: Level, pred: (s: Solid) => boolean): number[] {
  const rec = STRETCH_OF.get(level), gone: number[] = [];
  for (let i = level.solids.length - 1; i >= 0; i--) {
    const s = level.solids[i];
    if (!pred(s)) continue;
    level.solids.splice(i, 1);
    gone.push(s.id);
    if (rec) (rec.replaced ??= []).push({ kind: 'solid', id: s.id, by: PALACE_BY, removed: true });
  }
  return gone;
}

const GARDEN_TAGS = new Set(['bridge', 'lake-bridge', 'walk-stair', 'moat-landing', 'rock']);
const GORGE_TAGS = new Set(['temple-step', 'run-rock', GORGE_FILL.tag, 'bridge-span', 'bridge-abutment', 'broken-bridge', 'broken-bridge-post']);

/** What goes: by tag and place. */
function clearSite(level: Level, b: PalaceBuilder, changed: Solid[]): number[] {
  const T = TEMPLE_COURT, G = T.gorge, F = T.forecourt, gone: number[] = [];
  const reshape = (s: Solid, box: Box3) => { b.reshape(s, box); changed.push(s); };
  // THE GARDEN: its bridges, flights and rocks, the snow cherry with its trunk. (The island is ground.)
  const cherry = level.decor.find((d) => d.tag === 'snow-sakura');
  gone.push(...removeSolids(level, (s) => {
    if (!within(s.box, T.cleared)) return false;
    if (s.tag === 'trunk') { const c = mid(s.box); return !!cherry && Math.hypot(c.x - cherry.pos.x, c.z - cherry.pos.z) < 0.05; }
    return GARDEN_TAGS.has(s.tag ?? '') && !(s.tag === 'walk-stair' && within(s.box, T.keptFlight));
  }));
  b.removeDecor((d) => d === cherry);
  // THE WALL WALK's PARAPET opens at the new steps' foot: the two merlons that stood in it and before it
  const D = T.stepDown;
  gone.push(...removeSolids(level, (s) => s.tag === 'merlon' && s.box.max.z > D.z0 && s.box.min.z < D.z1 && s.box.max.x > D.x0 - 1 && s.box.min.x < D.x1));
  // THE SLOT GORGE south of z 912: its stair, its run-walls and their fill, the entry deck's planks; what runs on north of it is cut there
  const rocks = gorgeRocks(level) ?? [];
  for (const s of level.solids)
    if ((rocks.includes(s) || s.tag === GORGE_FILL.tag) && s.box.min.z < G.z1 && s.box.max.z > G.z1)
      reshape(s, box3(s.box.min.x, s.box.min.y, G.z1, s.box.max.x, s.box.max.y, s.box.max.z));
  gone.push(...removeSolids(level, (s) => GORGE_TAGS.has(s.tag ?? '') && s.box.max.z <= G.z1 && within(s.box, G)));
  // (the kick cues hung on the run-walls)
  b.removeDecor((d) => d.kind === 'routeMarker' && d.pos.x > G.x0 && d.pos.x < G.x1 && d.pos.z > G.z0 && d.pos.z < G.z1);
  // THE FORECOURT: the stones and the fallen lintel whole; the south wall and the dry garden's two long kerbs only between x −9 and 9
  gone.push(...removeSolids(level, (s) => (s.tag === 'garden-stone' || s.tag === 'forecourt-lintel') && within(s.box, F)));
  for (const s of level.solids.filter((q) => (q.tag === 'temple-wall' || q.tag === 'garden-kerb') && q.box.min.x < F.x0 && q.box.max.x > F.x1 && q.box.min.z >= F.z0 && q.box.max.z <= F.z1)) {
    const B = s.box;
    // (a kerb's ends rest on the floor laid beside the stair's walls: `beside`)
    const y0 = s.tag === 'garden-kerb' ? T.great.top : B.min.y;
    b.solid(box3(F.x1, y0, B.min.z, B.max.x, B.max.y, B.max.z), s.material, s.tag!, { ...(s.slideTop ? { slideTop: true } : {}), ...(s.group !== undefined ? { group: s.group } : {}), ...(s.leg !== undefined ? { leg: s.leg } : {}) });
    reshape(s, box3(B.min.x, y0, B.min.z, F.x0, B.max.y, B.max.z));
  }
  return gone;
}

/** a closing wall with the palace's coping: its last 0.3 m slides off, its faces stay what they are; `from`: it stands on another wall */
function wall(b: PalaceBuilder, x0: number, z0: number, x1: number, z1: number, top: number, from?: number): void {
  const cut = r3(top - COPING.high);
  if (from === undefined) b.block(x0, z0, x1, z1, cut, 'stone', 'court-wall');
  else b.slab(x0, from, z0, x1, cut, z1, 'stone', 'court-wall');
  b.solid(box3(x0, cut, z0, x1, top, z1), 'stone', COPING.tag, { slideTop: true });
}

/** a roof that sheds: strips of at most the slide-off fence's width, side by side at one height, each the roof's whole length */
function roof(b: PalaceBuilder, r: Rect, y0: number, top: number, along: 'x' | 'z'): void {
  const [a, w] = along === 'x' ? [r.z0, r.z1 - r.z0] : [r.x0, r.x1 - r.x0];
  const n = Math.ceil(w / SLIDE_TOP_MAX_WIDTH - 1e-9);
  for (let i = 0; i < n; i++) {
    const s0 = r3(a + (w * i) / n), s1 = r3(a + (w * (i + 1)) / n);
    b.solid(along === 'x' ? box3(r.x0, y0, s0, r.x1, top, s1) : box3(s0, y0, r.z0, s1, top, r.z1), 'roof', 'court-roof', { slideTop: true });
  }
}

export function buildTempleCourt(level: Level): TempleCourtBuilt {
  const T = TEMPLE_COURT, fl = T.floor;
  // (made before anything goes: its fresh ids start past every id there was)
  const b = new PalaceBuilder(level);
  const changed: Solid[] = [], stairs: CourtStair[] = [], partOf = new Map<number, string>();
  /** all `make` builds belongs to one wall, stair or building */
  const part = (name: string, make: () => void) => {
    const n = b.added.length;
    make();
    for (const s of b.added.slice(n)) partOf.set(s.id, name);
  };
  const stair = (name: string, dir: '+x' | '-x' | '+z' | '-z', a0: number, a1: number, w0: number, w1: number, top: number, foot: number) =>
    part(name, () => stairs.push({ name, foot, top, steps: b.stair(dir, a0, a1, w0, w1, top, 'court-stair', foot) }));

  let removed: number[] = [];
  part('forecourt remains', () => { removed = clearSite(level, b, changed); });
  // (nothing natural against the new buildings; the closing walls and the gatehouse clear their own ground, as every palace wall does)
  for (const r of [T.way, T.platform, T.barracks, T.drum, T.storehouse, T.stable]) b.clearAround(r.x0, r.z0, r.x1, r.z1, 1, 1.5);

  // ------------------------------------------------------------------------------------ the way in: covered way, platform, stairs
  const P = T.platform, W = T.way, t = W.wall, in0 = W.z0 + t, in1 = W.z1 - t;
  part('platform', () => b.block(P.x0, P.z0, P.x1, P.z1, P.top, 'stone', 'court-platform'));
  part('covered way floor', () => b.block(P.x1, in0, W.head, in1, P.top, 'stone', 'court-platform'));
  stair('covered way stair', '-x', W.head, W.foot, in0, in1, P.top, b.low(W.foot - 0.4, in0, W.foot, in1));
  part('covered way', () => {
    const w = (x0: number, z0: number, x1: number, z1: number) => b.block(x0, z0, x1, z1, W.ceiling, 'plaster', 'covered-way-wall');
    // (on the platform its walls stand on the platform's top; along gate 3's gatehouse, x 28 … 36, the gatehouse is its south side)
    b.slab(W.x0, P.top, W.z0, P.x1, W.ceiling, in0, 'plaster', 'covered-way-wall');
    w(P.x1, W.z0, W.foot, in0);
    b.slab(W.northFrom, P.top, in1, P.x1, W.ceiling, W.z1, 'plaster', 'covered-way-wall');
    w(P.x1, in1, W.x1, W.z1);
    w(W.x1 - t, W.z0, W.x1, in1);
    roof(b, W, W.ceiling, W.top, 'x');
  });
  const En = T.entrance, Sd = T.stepDown;
  stair('entrance stair', '-z', En.z0, En.z1, En.x0, En.x1, P.top, b.low(En.x0, En.z1 - 0.4, En.x1, En.z1));
  // (it rises east against the platform; he leaves its foot to the south, onto the wall walk's deck)
  stair('step down', '+x', Sd.x0, Sd.x1, Sd.z0, Sd.z1, P.top, Sd.foot);

  // ------------------------------------------------------------------------------------ the way out: gatehouse, great stair
  const G = T.gatehouse, Gr = T.great, Fc = T.forecourt;
  part('gatehouse', () => {
    const cut = r3(G.top - T.eave);
    b.block(G.x0, G.z0, G.open[0], G.z1, cut, 'stone', 'gatehouse');
    b.block(G.open[1], G.z0, G.x1, G.z1, cut, 'stone', 'gatehouse');
    b.slab(G.open[0], G.head, G.z0, G.open[1], cut, G.z1, 'stone', 'lintel');
    // (the great stair's cut begins under it: its passage has a floor of its own)
    b.block(G.open[0], G.z0, G.open[1], G.z1, fl, 'stone', 'door-sill');
    roof(b, G, cut, G.top, 'x');
  });
  stair('great stair', '+z', Gr.z0, Gr.z1, Gr.x0, Gr.x1, Gr.top, fl);
  part('great stair west wall', () => wall(b, Fc.x0, Gr.z0, Gr.x0, Gr.z1, Gr.wallTop));
  part('great stair east wall', () => wall(b, Gr.x1, Gr.z0, Fc.x1, Gr.z1, Gr.wallTop));
  // THE FORECOURT's FLOOR ROUND THE CUT: the ground's grid is 2 m, so a cut to x ±9 and z 915 falls away from x ±10 and z 916: a crack 1 m wide and
  // up to 10 m deep beside the walls and behind the top step. Floor at 78 over it (flush with the ground wherever that is whole)
  const cell = 1, south = 906.6;
  part('beside the great stair', () => {
    b.block(Fc.x0, Gr.z1, Fc.x1, Gr.z1 + cell, Gr.top, 'stone', 'forecourt-floor');
    for (const [x0, x1] of [[Fc.x0 - cell, Fc.x0], [Fc.x1, Fc.x1 + cell]]) b.block(x0, south, x1, Gr.z1 + cell, Gr.top, 'stone', 'forecourt-floor');
    // the dry garden's side kerbs would stand 0.8 m from the walls, the west screen 0.5 m: both gaps filled, level with the piece
    for (const [x0, x1] of [[Fc.x0 - 0.8, Fc.x0], [Fc.x1, Fc.x1 + 0.8]]) b.slab(x0, Gr.top, 907.2, x1, Gr.top + 0.3, 910.8, 'stone', 'garden-kerb');
    b.solid(box3(Fc.x0 - 0.5, Gr.top, 913.2, Fc.x0, 81.5, 913.8), 'stone', 'forecourt-screen', { slideTop: true });
  });

  // ------------------------------------------------------------------------------------ the closing walls
  const I = T.inner, We = T.west, Ea = T.east;
  part('inner wall west', () => wall(b, I.west[0], I.z0, I.west[1], I.z1, I.top));
  part('inner wall east', () => {
    // (into the rock: on until the ground stands over it)
    let x1 = I.east[1];
    while (x1 < 52 && b.low(x1, I.z0, x1 + 1, I.z1) < I.top - 0.5) x1 += 1;
    wall(b, I.east[0], I.z0, x1, I.z1, I.top);
  });
  part('west wall', () => {
    const [hx0, hx1] = We.hall, D = We.door, hall = LADDER.barrierPagoda + 1; // (82: `GARDEN.hall.over`)
    b.slab(hx0, fl, D.z0, hx1, D.head, D.z1, 'stone', 'court-wall');
    wall(b, hx0, We.raised[0], hx1, We.raised[1], We.top, hall);
    wall(b, We.own.x0, We.own.z0, We.own.x1, We.own.z1, We.top);
  });
  part('east wall', () => {
    let z1: number = Ea.z1;
    while (z1 < 880 && b.low(Ea.x0, z1, Ea.x1, z1 + 1) < Ea.top - 0.5) z1 += 1;
    wall(b, Ea.x0, Ea.z0, Ea.x1, z1, Ea.top);
  });

  // ------------------------------------------------------------------------------------ the buildings: closed blocks under shedding roofs
  const Ba = T.barracks, Dr = T.drum;
  part('barracks', () => {
    const cut = r3(Ba.top - T.eave), d = Ba.door, x = Ba.x0 + d.deep, m = (d.z0 + d.z1) / 2;
    b.block(x, Ba.z0, Ba.x1, Ba.z1, cut, 'plaster', 'court-barracks');
    b.block(Ba.x0, Ba.z0, x, d.z0, cut, 'plaster', 'court-barracks');
    b.block(Ba.x0, d.z1, x, Ba.z1, cut, 'plaster', 'court-barracks');
    b.slab(Ba.x0, d.head, d.z0, x, cut, d.z1, 'plaster', 'court-barracks');
    // (the double door's two shut leaves, flush with the face: no ledge)
    b.block(Ba.x0, d.z0, x, m, d.head, 'wood', 'court-door');
    b.block(Ba.x0, m, x, d.z1, d.head, 'wood', 'court-door');
    roof(b, Ba, cut, Ba.top, 'z');
  });
  part('drum tower', () => {
    const cut = r3(Dr.top - T.eave), i = Dr.inset;
    b.block(Dr.x0 + i, Dr.z0 + i, Dr.x1 - i, Dr.z1 - i, cut, 'wood', 'court-drum-tower');
    roof(b, Dr, cut, Dr.top, 'x');
  });
  for (const [name, r] of [['storehouse', T.storehouse], ['stable', T.stable]] as const)
    part(name, () => {
      const cut = r3(r.top - T.eave);
      b.block(r.x0, r.z0, r.x1, r.z1, cut, 'plaster', `court-${name}`);
      roof(b, r, cut, r.top, 'z');
    });

  part('pagoda', () => buildTower(level, b, changed, stairs));
  for (const s of stairs) for (const q of s.steps) partOf.set(q.id, s.name);

  // (what was drawn on the ground where a new piece stands now, two of the garden's lanterns among it; the pagoda is drawn from its own middle)
  b.removeDecor((d) => d.kind !== 'pagoda' && b.added.some((s) => d.pos.x > s.box.min.x && d.pos.x < s.box.max.x && d.pos.z > s.box.min.z && d.pos.z < s.box.max.z && d.pos.y > s.box.min.y - 0.01 && d.pos.y < s.box.max.y - 0.05));

  const built: TempleCourtBuilt = { added: b.added, changed, removed, stairs, partOf };
  TEMPLE_COURT_OF.set(level, built);
  return built;
}

/** THE ARCHERS' TOWER: the pagoda's ground storey hollowed out, its first roof a deck with a railing, its second storey open between four posts. The
 *  first piece of each keeps its id. `pagodaRoofs` counts the pieces of tag `pagoda` and material `roof` (six, or the slide-off fence no longer
 *  knows the roofs above): so the deck's other pieces carry a tag of their own. */
function buildTower(level: Level, b: PalaceBuilder, changed: Solid[], stairs: CourtStair[]): void {
  const T = TEMPLE_COURT.tower, fl = TEMPLE_COURT.floor;
  const roofs = pagodaRoofs(level), storeys = level.solids.filter((s) => s.tag === 'pagoda' && s.material === 'wood').sort((p, q) => p.box.min.y - q.box.min.y);
  if (roofs.length !== 6 || storeys.length < 2) throw new Error(`the temple's court: the pagoda has ${storeys.length} storeys and ${roofs.length} roofs`);
  const reshape = (s: Solid, box: Box3) => { b.reshape(s, box); changed.push(s); };
  const { min: a, max: c } = storeys[0].box, t = T.wall, d = T.door, S = T.stair;
  const x0 = r3(a.x + t), x1 = r3(c.x - t), z0 = r3(a.z + t), z1 = r3(c.z - t);
  const wood = (box: Box3) => b.solid(box, 'wood', 'pagoda');
  // the ground storey's walls, the door in the east one
  reshape(storeys[0], box3(a.x, a.y, a.z, x0, c.y, c.z));
  wood(box3(x1, a.y, a.z, c.x, c.y, d.z0));
  wood(box3(x1, a.y, d.z1, c.x, c.y, c.z));
  wood(box3(x1, fl + d.high, d.z0, c.x, c.y, d.z1));
  wood(box3(x0, a.y, a.z, x1, c.y, z0));
  wood(box3(x0, a.y, z1, x1, c.y, c.z));
  // the deck, open over the whole flight
  const R = roofs[0].box, top = R.max.y, N = T.deckNorth;
  const deck = (dx0: number, dz0: number, dx1: number, dz1: number) => b.solid(box3(dx0, R.min.y, dz0, dx1, top, dz1), 'roof', 'pagoda-deck');
  const rx0 = R.min.x, rx1 = R.max.x, rz0 = R.min.z, ry0 = R.min.y;
  reshape(roofs[0], box3(S.x1, ry0, rz0, rx1, top, N));
  deck(rx0, rz0, S.x0, N);
  deck(S.x0, rz0, S.x1, S.z0);
  deck(S.x0, S.z1, S.x1, N);
  // the flight, rising south: `steps` even risers (the kit's stair chooses its own number, 16 here)
  const steps: Solid[] = [], run = (S.z1 - S.z0) / S.steps;
  for (let k = 0; k < S.steps; k++) {
    const end = r3(S.z1 - run * k);
    steps.push(b.solid(box3(S.x0, b.low(S.x0, S.z0, S.x1, end) - 0.6, S.z0, S.x1, k === S.steps - 1 ? top : r3(fl + ((top - fl) * (k + 1)) / S.steps), end), 'wood', 'court-stair'));
  }
  stairs.push({ name: 'pagoda stair', foot: fl, top, steps });
  // the second storey: four posts up to the second roof
  const y1 = roofs[1].box.min.y, h = T.posts.half;
  let first = true;
  for (const x of T.posts.xs)
    for (const z of T.posts.zs) {
      const box = box3(x - h, top, z - h, x + h, y1, z + h);
      if (first) reshape(storeys[1], box);
      else b.solid(box, 'wood', 'pagoda');
      first = false;
    }
  // the railings: round the deck's edge with one gap in the south; round the opening, open at the flight's head
  const q = T.rail.thick, rail = (ax0: number, az0: number, ax1: number, az1: number) => b.solid(box3(r3(ax0), top, r3(az0), r3(ax1), r3(top + T.rail.high), r3(az1)), 'wood', 'pagoda-rail', { slideTop: true });
  rail(rx0, rz0, T.rail.gap[0], rz0 + q);
  rail(T.rail.gap[1], rz0, rx1, rz0 + q);
  rail(rx0, N - q, rx1, N);
  rail(rx0, rz0 + q, rx0 + q, N - q);
  rail(rx1 - q, rz0 + q, rx1, N - q);
  rail(S.x0 - q, S.z0, S.x0, S.z1);
  rail(S.x1, S.z0, S.x1 + q, S.z1);
  rail(S.x0 - q, S.z1, S.x1 + q, S.z1 + q);
}

// ---------------------------------------------------------------------------------------------- LISTS ONLY: nothing reads them yet
/** The court's floor. */
export const COURT_SPACE = { x0: -28, z0: 842, x1: 43, z1: 895, floor: 68 };

/** THE COURT's GATE, for `placeGates` later. Number 4 is still the drawbridge's (`PALACE_GATES`, G5): that record goes when this one comes, or
 *  `gateStands` throws. */
export const COURT_GATE: BarredGate = {
  id: 4,
  look: 'portcullis',
  bar: [box3(-5, 68, 895.2, 5, 76.5, 895.7)],
  court: box3(COURT_SPACE.x0, COURT_SPACE.floor - 0.5, COURT_SPACE.z0, COURT_SPACE.x1, COURT_SPACE.floor + 3, COURT_SPACE.z1),
  groups: [530, 531, 532],
};

/** they face the foot of the entrance stair, where he comes in (the brief gives no facings) */
const facing = (x: number, z: number) => r3(yawOf({ x: 0 - x, y: 0, z: 849 - z }));
const post = (id: number, group: number, cls: GarrisonPost['class'], x: number, y: number, z: number, walk?: true): GarrisonPost => ({ id, space: 'K5', group, class: cls, at: [x, y, z], yaw: facing(x, z), ...(walk ? { walk } : {}) });

/** THE COURT's EIGHT (ids 3080 … 3087 and groups 530 … 532 are used nowhere else in `src`). */
export const COURT_POSTS: readonly GarrisonPost[] = [
  // 530 — the ronin's stand-in, on the pond
  post(3080, 530, 'wanderer', -9, 67.7, 881),
  // 531 — the berserker before the barracks' door, a red either side
  post(3081, 531, 'berserker', 24, 68, 864),
  post(3082, 531, 'blade', 21.4, 68, 858.8),
  post(3083, 531, 'blade', 21.4, 68, 869.2),
  // 532 — the tower's deck: the BLUE KNIGHT's STAND-IN (his class is not on main yet: a heavy holds his place) and three archers
  post(3084, 532, 'heavy', -14, 72.77, 850.6, true),
  post(3085, 532, 'archer', -10.5, 72.77, 853.5, true),
  post(3086, 532, 'archer', -13.2, 72.77, 853.3, true),
  post(3087, 532, 'archer', -17.7, 72.77, 852.2, true),
];

/** the resume point at the head of the covered way's stair (the shrines themselves are not decided) */
export const ENTRANCE_SHRINE = { x: 14, y: 73, z: 839 };
