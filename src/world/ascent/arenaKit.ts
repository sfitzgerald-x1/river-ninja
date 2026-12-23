// THE ARENA KIT (shared; the world coder's): the types, helpers and constants every arena module builds with. The four
// boss arenas of the ascent are arena1.ts … arena4.ts (one writer each); arenas.ts is their index and dispatcher.
// The four boss arenas of the ascent, each a `Fort` record (bounds, courtyard = the fight floor, entrances, the boss,
// `gate` = the ENTRANCE door, closed while the boss is engaged; `seal` = the exit door + the seal where the way on
// crosses its first shelf step, solid until the boss falls; `shrine` = where the bell appears) plus what its boss needs
// (plan §11.4): the Bandit King's charge lanes ending in walls and his henchmen's vault gaps; the Dragon Empress's
// kick-pillars and reflecting channel (fire cannot burn in it) and her heavy guards' level posts; the Hollow Ronin's
// open graveyard with a standing wall pair and no dead ends; the Shogun's great hall with two pillar rows, 2 m beams at
// 5 m under the ceiling and wide doors.
//
// BOUNDARIES (plan §11.2a, stage 1.1b): the HARD line is the terrain step with its stair cut and the `Fort.seal` doors —
// nothing standable within 18 m of it; the rest of the perimeter is SOFT (a 3–4 m palisade, court walls, the river bank,
// broken shrine walls): leaving over it is allowed, the boss's leash resets the fight. Inside the pad every reachable top
// is cover (≤ 0.6 m), a boss-usable deck (≤ 4.5 m) or a perimeter wall top (≤ 4 m); kick pairs are the gaps between two
// deck blocks.
import type { EnemySpawn, Fort, Level, Solid, SolidMaterial } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import type { LevelBuilder } from '../builder';
import { rectXZ } from '../terrain';
import type { AscentLayout, AscentStop, BossId, PlannedClass } from './layout';

/** A clear strip the Bandit King charges along, ending in a solid wall (x0…x1, z0…z1; `axis` its length). */
export interface ChargeLane {
  rect: { x0: number; z0: number; x1: number; z1: number };
  axis: 'x' | 'z';
  /** The end the charge hits (+1: the high end of the axis, −1: the low end). */
  end: 1 | -1;
}

export interface ArenaInfo {
  stop: string;
  fortId: number;
  boss: BossId;
  floorY: number;
  /** The stop's pad (x/z), as the layout built from declares it; moved with the level (`moveArenas`), so no validator goes back
   *  to a layout the level has left. */
  pad?: { x0: number; z0: number; x1: number; z1: number };
  /** Radius of the largest clear circle the floor must hold (m). */
  clearRadius: number;
  chargeLanes: ChargeLane[];
  /** The kick pairs (two facing plain faces 2.5–4 m apart): the lane between them and its long axis. */
  kickPairs: { lane: { x0: number; z0: number; x1: number; z1: number }; axis: 'x' | 'z' }[];
  /** The entrance and the exit of the path through the arena (x, z). */
  entry: [number, number];
  exit: [number, number] | null;
  /**
   * The SEAL on the way on: a door box where the exit path crosses the relief's first step beyond the arena (the shelf
   * round an arena is open ground, so the pad-edge door alone can be walked round). Closed until the boss falls — needs
   * the contract (proposed `Fort.seal`); validated with it closed.
   */
  seal: Box3 | null;
  /** The SOFT line: the perimeter wall rects (x/z, ≤ 4 m tall) — leaving over them is allowed (the boss's leash resets). */
  perimeter: { x0: number; z0: number; x1: number; z1: number }[];
  /** The decks (raised boss-usable tops 2.6–4.5 m, ≥ 2 × 2 m; the kick pairs' blocks are decks too). */
  decks: number[];
  /** A roofed arena (the hall): its pillar rows run to the ceiling. */
  roofed: boolean;
  /** The OPEN fort (A1, the King's ruined fort; the user: "you leave only by winning" does NOT apply here — he chases):
   *  no `Fort.gate`; its wall-walks and towers are ruled perches, checked by `fortProblems` instead of the soft caps. */
  open?: boolean;
}


/**
 * THE BOUNDARY RULING (plan §11.2a): the HARD line is the way on — the terrain's step with its stair cut and the
 * Fort.seal door at the stair's foot; the rest of an arena's perimeter is SOFT: a 3–4 m palisade / court wall / bank
 * the player may leave over (the boss's leash resets). Inside, every reachable top is cover (≤ 0.6 m), a boss-usable
 * deck (≤ 4.5 m, ≥ 2 × 2 m, 3 m headroom) or a perimeter wall top (≤ 4 m). Kick pairs are the gaps between two deck
 * blocks (faces ≥ 1.2 m wide, 2.5–4 m apart, DECK_H tall).
 */
export const SOFT_H = 3.5;
/** The henchmen's vault points in A1's palisade (his module vaults a 3.2 m palisade). */
export const VAULT_H = 3.2;
export const DECK_H = 4.2;
/** Doors: 4 m (a perimeter top is ≤ 4 m). */
export const DOOR_H = 4;
export function softWall(b: LevelBuilder, r: { x0: number; z0: number; x1: number; z1: number }, floorY: number, h: number, material: SolidMaterial, tag: string, group: number, out: { x0: number; z0: number; x1: number; z1: number }[]): void {
  b.grounded(rectXZ(r.x0, r.z0, r.x1, r.z1), Math.round((floorY + h) * 1000) / 1000, material, { tag, group });
  out.push(r);
}
/** A deck block (a boss-usable top DECK_H m over the floor). */
export function deck(b: LevelBuilder, r: { x0: number; z0: number; x1: number; z1: number }, floorY: number, material: SolidMaterial, tag: string, group: number, out: number[], h = DECK_H): void {
  out.push(b.grounded(rectXZ(r.x0, r.z0, r.x1, r.z1), Math.round((floorY + h) * 1000) / 1000, material, { tag, group }).id);
}

export const ARENAS: ArenaInfo[] = [];
/** Each built level's arenas (validators read these, not the module's last build). */
export const ARENAS_OF = new WeakMap<Level, ArenaInfo[]>();
/** The same by level identity across copies (its name and seed: a test's mutated clone keeps them). */
const ARENAS_BY_KEY = new Map<string, ArenaInfo[]>();
export const levelKey = (l: Level): string => `${l.name}#${l.backdrop.seed}`;
export function keepArenas(l: Level, a: ArenaInfo[]): void {
  ARENAS_OF.set(l, a);
  ARENAS_BY_KEY.set(levelKey(l), a);
}
/**
 * THE ARENAS MOVED WITH THEIR LEVEL (Sol on #481, finding 4): the stretch moves the level's own records, and these side records
 * stayed where the layout had put them (A4's entry at z 835 with his doors at 935). Every place an arena names moves by ONE dz, its
 * block's, as its solids did; an arena whose places would move by different amounts is an error, never a silent tear. Fresh objects:
 * the records of the last build are not touched. The seal is the fort's own box when the fort has one (already moved with the level).
 */
export function moveArenas(l: Level, dz: (z: number) => number): void {
  keepArenas(
    l,
    arenasOf(l).map((a) => {
      const d = dz(a.entry[1]);
      const own = (l.forts.find((f) => f.id === a.fortId)?.seal ?? []).find((s) => s === a.seal);
      const zs = [a.entry[1], ...(a.exit ? [a.exit[1]] : []), ...[...a.kickPairs.map((k) => k.lane), ...a.chargeLanes.map((c) => c.rect), ...a.perimeter, ...(a.pad ? [a.pad] : [])].flatMap((r) => [r.z0 + 1e-6, r.z1 - 1e-6])];
      const torn = zs.find((z) => dz(z) !== d);
      if (torn !== undefined) throw new Error(`arena ${a.stop}: its records lie across a cut (z ${torn} moves ${dz(torn)}, its entry ${d})`);
      const r = <R extends { z0: number; z1: number }>(q: R): R => ({ ...q, z0: q.z0 + d, z1: q.z1 + d });
      return {
        ...a,
        entry: [a.entry[0], a.entry[1] + d] as [number, number],
        exit: a.exit ? ([a.exit[0], a.exit[1] + d] as [number, number]) : null,
        kickPairs: a.kickPairs.map((k) => ({ ...k, lane: r(k.lane) })),
        chargeLanes: a.chargeLanes.map((c) => ({ ...c, rect: r(c.rect) })),
        perimeter: a.perimeter.map(r),
        ...(a.pad ? { pad: r(a.pad) } : {}),
        seal: own ?? (a.seal ? { min: { ...a.seal.min, z: a.seal.min.z + d }, max: { ...a.seal.max, z: a.seal.max.z + d } } : null),
      };
    }),
  );
}
/** THE GROUND NORTH OF `z` WENT UP by `dy` (the new valley's lift, `northLift.ts`): the floor heights the records keep as plain numbers go up with
 *  it, or every rule reads the Shogun's hall 12 m under its floor. An arena on both sides of the line is an error. Fresh objects, as in `moveArenas`;
 *  the seal is the fort's own box when the fort has one (already lifted with the level). */
export function liftArenas(l: Level, z: number, dy: number): void {
  keepArenas(
    l,
    arenasOf(l).map((a) => {
      const zs = [a.entry[1], ...(a.exit ? [a.exit[1]] : []), ...[...a.kickPairs.map((k) => k.lane), ...a.chargeLanes.map((c) => c.rect), ...a.perimeter, ...(a.pad ? [a.pad] : [])].flatMap((r) => [r.z0 + 1e-6, r.z1 - 1e-6])];
      const up = a.entry[1] >= z;
      const torn = zs.find((q) => q >= z !== up);
      if (torn !== undefined) throw new Error(`arena ${a.stop}: its records lie across the lift's line at z ${z} (z ${torn})`);
      if (!up) return a;
      const own = l.forts.some((f) => f.id === a.fortId && a.seal && f.seal?.includes(a.seal));
      const seal = a.seal && !own ? { min: { ...a.seal.min, y: a.seal.min.y + dy }, max: { ...a.seal.max, y: a.seal.max.y + dy } } : a.seal;
      return { ...a, floorY: a.floorY + dy, seal };
    }),
  );
}
/** The arenas of a level built by buildAscent (or of a copy of one). */
export const arenasOf = (l: Level): ArenaInfo[] => ARENAS_OF.get(l) ?? ARENAS_BY_KEY.get(levelKey(l)) ?? [];

/** Boss actor ids: 900 + order. */
export const BOSS_IDS: Record<BossId, number> = { banditKing: 900, dragonEmpress: 901, hollowRonin: 902, shogun: 903 };

/** A spawn's boss (contract `EnemySpawn.boss`). */
export function setBoss(e: EnemySpawn, boss: BossId): void {
  e.boss = boss;
}
export const bossOf = (e: EnemySpawn): BossId | undefined => e.boss;

/** A spawn's class (contract NinjaClass, incl. 'bandit'). */
export function setClass(e: EnemySpawn, cls: PlannedClass): void {
  e.class = cls;
}
export const classOfSpawn = (e: EnemySpawn): string => e.class ?? 'blade';

/** One door leaf of an arena gate (the captain's #219 contract shape: `Fort.gateLeaves`): its hinge post's centre on the
 *  gate's plane at the floor, its width (hinge → free edge) and height, and the yaw (0 = +Z) from the hinge to the free
 *  edge when SHUT (in the plane, toward the opening's middle) and when OPEN (swung 90° INTO the arena). */
export interface GateLeaf {
  hinge: { x: number; y: number; z: number };
  width: number;
  height: number;
  openYaw: number;
  shutYaw: number;
}
/** A Fort carrying its gate's leaves (extra properties until the captain's #219 adds the fields). */
export type FortWithLeaves = Fort & { gateLeaves?: GateLeaf[]; gateCloseTime?: number };
/** The leaves' closing time (s): the swing, non-solid until it ends. */
export const GATE_CLOSE_TIME = 0.9;
/** The two leaves of a gate box (thin across its plane, long across the opening), hinged at the opening's two jambs on
 *  its arena-side face, each half the opening wide, swinging INTO the arena (the courtyard's side). */
export function gateLeavesOf(gate: Box3, court: Box3): GateLeaf[] {
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const thinX = gate.max.x - gate.min.x < gate.max.z - gate.min.z;
  const mid = thinX ? (gate.min.x + gate.max.x) / 2 : (gate.min.z + gate.max.z) / 2;
  const [a0, a1] = thinX ? [gate.min.z, gate.max.z] : [gate.min.x, gate.max.x];
  const inward = Math.sign((thinX ? (court.min.x + court.max.x) / 2 : (court.min.z + court.max.z) / 2) - mid) || 1;
  // the leaves hang on the opening's ARENA-SIDE face (swung open they lie along the jambs' inner ends, clear of the walls)
  const plane = thinX ? (inward > 0 ? gate.max.x : gate.min.x) : inward > 0 ? gate.max.z : gate.min.z;
  const w = (a1 - a0) / 2;
  const yawOf = (dx: number, dz: number) => r3(Math.atan2(dx, dz));
  const open = thinX ? yawOf(inward, 0) : yawOf(0, inward);
  return [a0, a1].map((a, k) => {
    const dir = k === 0 ? 1 : -1; // toward the opening's middle
    return {
      hinge: thinX ? { x: r3(plane), y: r3(gate.min.y), z: r3(a) } : { x: r3(a), y: r3(gate.min.y), z: r3(plane) },
      width: r3(w),
      height: r3(gate.max.y - gate.min.y),
      shutYaw: thinX ? yawOf(0, dir) : yawOf(dir, 0),
      openYaw: open,
    };
  });
}

export const fortRecord = (b: LevelBuilder, id: number, name: string, court: { x0: number; z0: number; x1: number; z1: number }, floorY: number, entrances: Box3[], bossId: number, gate: Box3 | undefined, extra: Box3[] = [], seal: Box3[] = [], shrine?: { x: number; z: number }): Fort => {
  const ys = [floorY - 1, floorY + 12];
  let bounds = box3(court.x0 - 1, ys[0], court.z0 - 1, court.x1 + 1, ys[1], court.z1 + 1);
  for (const e of extra) bounds = box3(Math.min(bounds.min.x, e.min.x), Math.min(bounds.min.y, e.min.y), Math.min(bounds.min.z, e.min.z), Math.max(bounds.max.x, e.max.x), Math.max(bounds.max.y, e.max.y), Math.max(bounds.max.z, e.max.z));
  const f: Fort = { id, name, bounds, courtyard: box3(court.x0, floorY - 0.5, court.z0, court.x1, floorY + 8, court.z1), entrances, bossSpawnId: bossId };
  if (gate) {
    f.gate = gate;
    const g = f as FortWithLeaves;
    g.gateLeaves = gateLeavesOf(gate, f.courtyard);
    g.gateCloseTime = GATE_CLOSE_TIME;
  }
  if (seal.length) f.seal = seal;
  if (shrine) {
    f.shrine = { x: shrine.x, y: Math.round((floorY + 0.02) * 1000) / 1000, z: shrine.z };
    // the bell's stand: a stone lantern (tag 'shrine-bell') facing the arena's centre, no collider
    b.decorAt('stoneLantern', shrine.x, shrine.z, { yaw: Math.round(Math.atan2((court.x0 + court.x1) / 2 - shrine.x, (court.z0 + court.z1) / 2 - shrine.z) * 1000) / 1000, tag: 'shrine-bell' });
  }
  b.forts.push(f);
  b.zone('fortInterior', box3(court.x0, floorY - 0.5, court.z0, court.x1, floorY + 8, court.z1), name);
  return f;
};

export const bossSpawn = (b: LevelBuilder, boss: BossId, fortId: number, x: number, z: number, yaw: number, floorY: number): EnemySpawn => {
  const e = b.shogun(BOSS_IDS[boss], 90 + fortId, fortId, x, z, yaw);
  e.pos = b.feet(x, z, 0.85, floorY + 1); // the floor under him, never a roof over him
  setBoss(e, boss);
  return e;
};

/** The temple cliff's group (leg 4's approach, build.ts): a sheer DRESSED-STONE face with its one vine strand — a built
 *  face, not a boulder (material 'stone': the round-rock pass would split it into cylinders and nudge its skin off the vine). */
export const TEMPLE_CLIFF_GROUP = 1206;

/** An arena's place on the layout being built (step S, the lead 10:27): every arena module builds from its frame. */
export interface ArenaFrame {
  /** The arena's stop on the layout being built: pad, centre, floor y (`stop.y`). */
  stop: AscentStop;
  /** Its translation from TODAY's layout: a point (x, y, z) of today's arena stands at (x + dx, y + dy, z + dz). Today: 0.
   *  No yaw: layouts only translate arenas. */
  dx: number;
  dy: number;
  dz: number;
  /** The relief's way-on seal for this arena on this layout (null: none). */
  seal: Box3 | null;
  /** The whole layout being built (paths, groups, bells, closeQuarters): read only. */
  layout: AscentLayout;
}
/** One arena's builder: writes its solids, zones, decor, spawns and gate leaves into `b`, registers its `ArenaInfo`
 *  once, returns its Fort. */
export type ArenaBuild = (b: LevelBuilder, frame: ArenaFrame) => FortWithLeaves;
/** Record an arena's design data (charge lanes, kick pairs, decks, perimeter, entry / exit, seal) for the validators. */
export function registerArena(info: ArenaInfo): void {
  ARENAS.push(info);
}
/** STEP S: a module still written in today's absolute coordinates builds only on today's frame (its conversion to
 *  stop-relative points is the parallel step); anything else is refused loudly rather than built in the wrong place. */
export function todayOnly(frame: ArenaFrame, what: string): void {
  if (frame.dx !== 0 || frame.dy !== 0 || frame.dz !== 0) throw new Error(`${what}: still in today's absolute coordinates — it cannot be built at offset (${frame.dx}, ${frame.dy}, ${frame.dz}) until it is made stop-relative`);
}

// ---- the WARD and the ENTRANCE GATEHOUSE (the journey coder's helpers, 41f34cf, lifted for arenas 2 and 3)
/** A gatehouse post's width either side of the door. */
export const GATEHOUSE_POST = 2;
/** THE WARD (`Fort.wards`; the user: you leave a boss fight only by winning or dying): four slabs 0.4 m thick just
 *  OUTSIDE the fort's `bounds` — west and east the full length plus the corners, north and south butt-jointed between
 *  them (no overlaps) — from the floor − 3 to the floor + 14, covering every fallen gap and the open exit. A slab is split
 *  round each `opening` (the gate, closed by its gatehouse) along the side it crosses. `floorAt(x, z)` (optional: the
 *  ground or a water bed under the slab's line, e.g. a channel running out under it) takes a slab's bottom down to 0.5 m
 *  under the lowest ground along it when that is below the floor − 3 (nothing swims under a ward). */
export function wardsOf(bounds: Box3, floorY: number, openings: Box3[] = [], floorAt?: (x: number, z: number) => number): Box3[] {
  const T = 0.4;
  const y0 = Math.round((floorY - 3) * 1000) / 1000;
  const y1 = Math.round((floorY + 14) * 1000) / 1000;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const { min: lo, max: hi } = bounds;
  const sides: { box: Box3; axis: 'x' | 'z' }[] = [
    { box: box3(lo.x - T, y0, lo.z - T, lo.x, y1, hi.z + T), axis: 'z' }, // west (+ corners)
    { box: box3(hi.x, y0, lo.z - T, hi.x + T, y1, hi.z + T), axis: 'z' }, // east (+ corners)
    { box: box3(lo.x, y0, lo.z - T, hi.x, y1, lo.z), axis: 'x' }, // south (between)
    { box: box3(lo.x, y0, hi.z, hi.x, y1, hi.z + T), axis: 'x' }, // north (between)
  ];
  const out: Box3[] = [];
  for (const side of sides) {
    const { axis } = side;
    let box = side.box;
    if (floorAt) {
      // the lowest ground along the slab's centre line, every 0.5 m
      const [a0, a1] = axis === 'x' ? [box.min.x, box.max.x] : [box.min.z, box.max.z];
      const mid = axis === 'x' ? (box.min.z + box.max.z) / 2 : (box.min.x + box.max.x) / 2;
      let low = Infinity;
      for (let t = a0; t <= a1 + 1e-6; t += 0.5) low = Math.min(low, axis === 'x' ? floorAt(t, mid) : floorAt(mid, t));
      if (low - 0.5 < box.min.y) box = box3(box.min.x, r3(low - 0.5), box.min.z, box.max.x, box.max.y, box.max.z);
    }
    // the openings crossing this slab (within 1.5 m of its plane), as spans along its long axis
    const near = (o: Box3) =>
      axis === 'x' ? o.max.z >= box.min.z - 1.5 && o.min.z <= box.max.z + 1.5 && o.max.x > box.min.x && o.min.x < box.max.x : o.max.x >= box.min.x - 1.5 && o.min.x <= box.max.x + 1.5 && o.max.z > box.min.z && o.min.z < box.max.z;
    const spans = openings.filter(near).map((o) => (axis === 'x' ? [o.min.x, o.max.x] : [o.min.z, o.max.z]) as [number, number]).sort((a, b) => a[0] - b[0]);
    let at = axis === 'x' ? box.min.x : box.min.z;
    const end = axis === 'x' ? box.max.x : box.max.z;
    const piece = (a: number, b: number) => {
      if (b - a < 1e-6) return;
      out.push(axis === 'x' ? box3(r3(a), box.min.y, box.min.z, r3(b), box.max.y, box.max.z) : box3(box.min.x, box.min.y, r3(a), box.max.x, box.max.y, r3(b)));
    };
    for (const [a, b] of spans) {
      piece(at, Math.max(at, a));
      at = Math.max(at, b);
    }
    piece(at, end);
  }
  return out;
}

/** THE ENTRANCE GATEHOUSE: a post either side of the gate (2 m wide) and a capped LINTEL over it from the door's top to
 *  `top` (the lip rule's height), through the wall and 0.4 m beyond the door's outer face (the ward's plane) — the shut
 *  door has no top to stand on, and the ward's split round the gate meets the posts. `court` (optional: the arena's
 *  courtyard) names the inside: there the posts stop FLUSH with the door's inner face, where the gate's leaves hang and
 *  swing in (`gateLeavesOf`); without it they also run 0.4 m beyond the inner face. Returns [post, post, lintel]. */
/** The entrance gatehouse's footprints (as `entranceGatehouse` places them): the two posts' rects and the lintel's box. */
export function gatehouseLayout(gate: Box3, top: number, court?: Box3): { posts: [ReturnType<typeof rectXZ>, ReturnType<typeof rectXZ>]; lintel: Box3; top: number } {
  const thinX = gate.max.x - gate.min.x < gate.max.z - gate.min.z;
  const POST = GATEHOUSE_POST;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const lo = thinX ? gate.min.x : gate.min.z;
  const hi = thinX ? gate.max.x : gate.max.z;
  const mid = (lo + hi) / 2;
  const inward = court ? Math.sign((thinX ? (court.min.x + court.max.x) / 2 : (court.min.z + court.max.z) / 2) - mid) || 1 : 0;
  const d0 = inward < 0 ? lo : lo - 0.4;
  const d1 = inward > 0 ? hi : hi + 0.4;
  const [a0, a1] = thinX ? [gate.min.z, gate.max.z] : [gate.min.x, gate.max.x];
  const rect = (s0: number, s1: number) => (thinX ? rectXZ(d0, s0, d1, s1) : rectXZ(s0, d0, s1, d1));
  const lintel = thinX ? box3(d0, gate.max.y, a0, d1, r3(top), a1) : box3(a0, gate.max.y, d0, a1, r3(top), d1);
  return { posts: [rect(a0 - POST, a0), rect(a1, a1 + POST)], lintel, top: r3(top) };
}

/** The entrance gatehouse as STRUCTURE SPECS (for a journey late structure — the fortress's G0): the same three boxes as
 *  `entranceGatehouse(…, late = true)` makes, the posts grounded 0.6 m under the lowest terrain under them (`groundMin`). */
export function gatehouseSpecs(gate: Box3, top: number, group: number, groundMin: (x0: number, z0: number, x1: number, z1: number) => number, court?: Box3): { box: Box3; material: 'stone'; tag: string; group: number; key: string }[] {
  const L = gatehouseLayout(gate, top, court);
  const g = (rc: ReturnType<typeof rectXZ>) => box3(rc.x0, Math.min(groundMin(rc.x0, rc.z0, rc.x1, rc.z1), L.top) - 0.6, rc.z0, rc.x1, L.top, rc.z1);
  return [
    { box: g(L.posts[0]), material: 'stone', tag: 'gatehouse', group, key: 'gatehouse-post-0' },
    { box: g(L.posts[1]), material: 'stone', tag: 'gatehouse', group, key: 'gatehouse-post-1' },
    { box: L.lintel, material: 'stone', tag: 'gatehouse-lintel', group, key: 'gatehouse-lintel' },
  ];
}

export function entranceGatehouse(b: LevelBuilder, gate: Box3, floorY: number, top: number, group: number, court?: Box3, late = false): Solid[] {
  const thinX = gate.max.x - gate.min.x < gate.max.z - gate.min.z;
  const POST = GATEHOUSE_POST;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  // through the wall: 0.4 m beyond the door's outer face (the ward's plane); on the inside flush with its inner face when
  // the court is known (the leaves' hinge line), else 0.4 m beyond it too
  const lo = thinX ? gate.min.x : gate.min.z;
  const hi = thinX ? gate.max.x : gate.max.z;
  const mid = (lo + hi) / 2;
  const inward = court ? Math.sign((thinX ? (court.min.x + court.max.x) / 2 : (court.min.z + court.max.z) / 2) - mid) || 1 : 0;
  const d0 = inward < 0 ? lo : lo - 0.4;
  const d1 = inward > 0 ? hi : hi + 0.4;
  const [a0, a1] = thinX ? [gate.min.z, gate.max.z] : [gate.min.x, gate.max.x];
  const rect = (s0: number, s1: number) => (thinX ? rectXZ(d0, s0, d1, s1) : rectXZ(s0, d0, s1, d1));
  const lb = thinX ? box3(d0, gate.max.y, a0, d1, r3(top), a1) : box3(a0, gate.max.y, d0, a1, r3(top), d1);
  void floorY;
  if (late) {
    // (`late`: appended after every other solid of the level — `LATE_SOLIDS` — so adding a gatehouse to an arena that had
    // none renumbers nothing: the renderer seeds meshes from solid ids; the boxes exactly as `grounded` / `solid` make them)
    const g = (rc: ReturnType<typeof rect>) => box3(rc.x0, Math.min(b.terrainRange(rc).min, r3(top)) - 0.6, rc.z0, rc.x1, r3(top), rc.z1);
    const out = [
      { box: g(rect(a0 - POST, a0)), material: 'stone' as const, tag: 'gatehouse', group, rank: 1 },
      { box: g(rect(a1, a1 + POST)), material: 'stone' as const, tag: 'gatehouse', group, rank: 1 },
      { box: lb, material: 'stone' as const, tag: 'gatehouse-lintel', group, rank: 1 },
    ];
    LATE_SOLIDS.push(...out);
    return out.map((q) => ({ id: -1, box: q.box, material: q.material, tag: q.tag, group: q.group }));
  }
  const postA = b.grounded(rect(a0 - POST, a0), r3(top), 'stone', { tag: 'gatehouse', group });
  const postB = b.grounded(rect(a1, a1 + POST), r3(top), 'stone', { tag: 'gatehouse', group });
  const lintel = b.solid(lb, 'stone', { tag: 'gatehouse-lintel', group });
  return [postA, postB, lintel];
}

/** A CLOSED COURT (the thin journey's end, the lead's condition ii): an arena that is not built yet stands as its pad's
 *  perimeter walled 8 m high with its entrance gate SHUT under a gatehouse — the road ends visibly at a closed door, with
 *  no boss, no seal, nothing inside. `gate` is the entrance's box (as the arena module places it). */
/** Solids an arena adds AFTER every other solid of the level (appended at the end of the build, ids past every existing
 *  one), so that adding them renumbers nothing: the renderer seeds meshes from solid ids (the reviewer, on the Shogun's
 *  braziers). Reset per build. */
export const LATE_SOLIDS: { box: Box3; material: SolidMaterial; tag: string; group: number; rank?: number; onId?: (id: number) => void }[] = [];
/** (appended by rank, then in the order added: rank 0 = the Shogun's braziers, already on main; rank 1 = the Empress's
 *  gatehouse, after them — each later addition takes a higher rank, so what is on main keeps its ids) */

/** A builder used on its own (an arena's test, a POC page): add the pending LATE solids to it and clear the list. */
export function flushLate(b: LevelBuilder): void {
  for (const q of [...LATE_SOLIDS].sort((u, v) => (u.rank ?? 0) - (v.rank ?? 0))) {
    const s = b.solid(q.box, q.material, { tag: q.tag, group: q.group }); // (not inside `onId?.(…)`: an optional call skips its argument)
    q.onId?.(s.id);
  }
  LATE_SOLIDS.length = 0;
}

export function closedCourt(b: LevelBuilder, frame: ArenaFrame, gate: Box3, group: number): void {
  const P = frame.stop.pad!;
  const y = frame.stop.y;
  const H = 8;
  const T = 0.6;
  const w = (x0: number, z0: number, x1: number, z1: number) => {
    if (x1 - x0 > 1e-6 && z1 - z0 > 1e-6) b.grounded(rectXZ(x0, z0, x1, z1), Math.round((y + H) * 1000) / 1000, 'stone', { tag: 'closed-court', group });
  };
  // the south wall split round the gate (and its gatehouse posts: 2 m either side), the other three whole
  const thinX = gate.max.x - gate.min.x < gate.max.z - gate.min.z;
  if (thinX) throw new Error('closedCourt: gates across x only');
  w(P.x0, P.z0, gate.min.x - 2, P.z0 + T);
  w(gate.max.x + 2, P.z0, P.x1, P.z0 + T);
  w(P.x0, P.z1 - T, P.x1, P.z1);
  w(P.x0, P.z0 + T, P.x0 + T, P.z1 - T);
  w(P.x1 - T, P.z0 + T, P.x1, P.z1 - T);
  b.solid(gate, 'wood', { tag: 'gate-shut', group });
  entranceGatehouse(b, gate, y, y + H + 1, group);
}
