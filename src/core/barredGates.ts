// Barred gates (Level.barredGates; contract: BarredGate, GameEvents.barredGate). Owned by the captain.
// Each gate's bars are solid from load and lift once, for good, when its court has no COUNTED member left.
//
// COUNTED, BY IDENTITY: an authored spawn of one of the gate's `groups` (never a boss, his group or his escorts; never a
// runtime actor) that is in the sim and has hp left counts WHEREVER IT STANDS over the court's footprint: on the floor, on a
// wall-walk it followed him up to, in the air, between two portals. It reads hp(), not alive(): a vanished phantom, or a
// hidden one with no body yet, can't be seen or hit and still counts. A gate never opens for a player who steps up on a wall.
//
// LIFT: after LIFT_CLEAR_S in a row with nobody counted.
//
// NEVER SOFTLOCKED (user: "is there a chance that a gate could ever get softlocked by an enemy falling out of bounds?"), and
// never free for waiting. An enemy that dies or is removed fails the counted test at once. A living one is let go only after a
// time WITHOUT A BREAK in one of these (`lost`; every case logs a warning naming gate and member):
//   - FALLEN, for OUT_S: no ground under it (more than FALLEN_M beneath the terrain at its own spot, or no position at all).
//     A member standing at the bottom of a moat or a pit has not fallen: whites follow him down there;
//   - AWAY, for AWAY_S: outside the footprint (a deck or a doorway up to EDGE_M out, open to the court, still belongs), WITH NO
//     WAY BACK IN (`wayIn`), while the player is alive inside it, at any height. WHOEVER IS ALIVE AND CAN WALK TO THE
//     COURT'S OWN FLOOR HOLDS ITS GATES, however far away he is, however still he stands and however long: luring them out and
//     slipping back in wins nothing. The clock starts afresh when the player leaves, and the moment there
//     is a way back. An attack it began, or a hit it took or
//     dealt, holds it back for FIGHT_S; after AWAY_MAX_S out there without a break it is let go, fighting or not (an archer
//     nobody can reach would shoot at him for ever);
//   - OUT OF REACH, for OUT_S: in the floor band but off the court's reachable floor (`courtFloor`, a flood fill of slopes,
//     steps and easy hops, made once at load), or stuck with its mid-body inside a solid; never within FIGHT_S of an attack
//     it began or a hit it took or dealt. IN A CLOSED ROOM (`Battle.room`) height lets nobody go: its archers stand on towers and beams
//     nobody can walk up to, and its door waits for them all the same (one stuck inside a solid is still let go).
// For one that counts and that the player still can't get to (Mechanics Lead's rulings):
//   - STALLED: after STALL_ALERT_S of the player being alive in the court without progress (the members' total remaining hp
//     reaching a new low), THE COURT TURNS ON HIM: every counted member is alerted to his position through its own
//     `notice`, again every REALERT_S so hiding doesn't help. Only if a further STALL_OPEN_S passes without a fight, AND no
//     counted member stands on floor connected to his, does the gate open. (A heavy that returns to his post, or an
//     ambusher that never rises, can be walked up to and killed: he keeps it shut.) A fight is a hit a member took or dealt,
//     or an attack begun by one he can walk to, moat and walks included: one up on a roof that shoots and misses for ever holds
//     nothing. And
//     STALL_MAX_S after the first call the gate opens on those he can't walk to, whatever they have hit.
//     The clocks pause while he is dead or outside the court, and restart when he respawns. The last one also pauses while a
//     counted member is WITHDRAWN for want of a place to reach him: resting where they can't come never opens a gate.
//     Nor does it open while one outside can walk in, or one inside can walk to him. One BEYOND THE SEARCHED GROUND, of whom
//     nobody knows it, holds off AWAY but not this: the alert calls him, and who can come is back on known ground in time. One who
//     is not, STALL_OPEN_S after his call, is let go, whatever he has hit meanwhile.
//
// WHO CAN WALK IN: the ground WALK_M around the courts (with keepers: around each one's post, for him alone) is searched ONCE, at
// the load, with every bar down (`WalkAreas`). In play
// the areas on the two sides of each gate that is not barred just now are joined, whichever court it belongs to, and nothing is
// searched. One in the air flies back; one stuck in a solid can't; of one beyond the searched ground nothing is known.
// (The doors and seals of the boss arenas, `gates.ts`, are left out on purpose: the joining knows nothing of them.)
//
// THE GATES OF ONE COURT (the same box and groups: `mates`) LIFT ON THE SAME STEP: as soon as one is due, all are.
//
// A WAY IN THAT SHUTS BEHIND HIM (`shutsBehind`) stands open at first: `shut` says whether its bars are solid, `open` still
// means lifted for good. It shuts once he is well inside with every counted member in the court, opens again when he is shut
// out or comes back from a death, and lifts with the other gates of its court. Who counts is the rule above: while it stands open
// it is one more gate that is not barred.
//
// Bars are `slideTop` (nobody stands on one; a drawbridge's `bar` boxes are its raised deck, so it carries the flag exactly
// while raised) and tagged 'gate' with no `group`: the player's stuck-recovery never crosses one, and no fort claims it.
import type { Actor, BarredGate, GameEvents, Level, SimContext, Solid } from './contract';
import { CROUCH_HEIGHT, FIXED_DT, MAX_WALK_SLOPE_DEG } from './contract';
import { emptyInput } from './input';
import { boxesOverlap, type Box3, type Vec3 } from './math';
import type { PhysicsWorld } from './physics';
import type { Sim } from './sim';
import { FLOOR_SLACK, Joined, STEP, WALK_M, WalkAreas, WAYS_HOP } from './walkAreas';

/** Seconds in a row without a counted member before a gate lifts. */
export const LIFT_CLEAR_S = 1;
/** Seconds in a row a member must be off the reachable floor, or stuck inside a solid, before it stops counting. */
export const OUT_S = 5;
/** m outside the court's footprint where a member still counts as in it, if nothing solid stands between him and its edge: a
 *  wall-walk's deck, a doorway, a stair's foot. One thrown over the wall and pressed against its far side is outside. */
export const EDGE_M = 3;
/** Seconds in a row a living member who can't walk in must be outside the court's footprint before it stops counting. */
export const AWAY_S = 30;
/** The same, fighting or not. */
export const AWAY_MAX_S = 90;
/** m beneath the terrain at its own spot: it has fallen through the world. */
export const FALLEN_M = 3;
/** Seconds after an attack or a hit in which a member is fighting, and is never let go for being out of reach. */
export const FIGHT_S = 10;
/** Seconds the player is alive in the court without progress before its members are alerted to him. */
export const STALL_ALERT_S = 90;
/** Further seconds without progress, an attack or a hit before the gate opens. */
export const STALL_OPEN_S = 60;
/** The same, counted from the first alert, whatever the members he can't walk to have hit. */
export const STALL_MAX_S = 150;
/** How often the members are alerted again during those. */
export const REALERT_S = 10;
/** A keepers' gate (`BarredGate.keepers`): a keeper more than POST_M (m) off his post, on one spot without a fight for
 *  STRANDED_S, with no way on foot to it, is stranded. */
export const POST_M = 5;
/** m of free air under a body that stays on its spot: it flies, and whoever flies is never cut off from his post. */
const HOVER_M = 1;
export const STRANDED_S = 90;
/** A lost keeper is put back on his post this often running; still lost within SETTLED_S of coming back, or no room there,
 *  is a failed try. One without room has moved nobody, so it counts until he is home, or has left the spot where he was stuck
 *  and stands where he can walk there. */
export const PUT_BACK_TRIES = 2;
export const SETTLED_S = 10;
/** Default `BarredGate.liftTime`. */
export const LIFT_TIME_S = 1.2;
/** Default `BarredGate.shutTime` (a boss door's swing). */
export const SHUT_TIME_S = 0.9;
/** Seconds in a row the player is on the ground outside a court whose way in has shut before it opens to him again. */
export const OUTSIDE_S = 1;
/** A `quiet` court is alerted after this long without a kill, however he moves. */
export const QUIET_KILL_S = 240;
/** Feet this close to the floor (m) are on the ground, for a gate that shuts behind him. */
const GROUNDED = 0.15;
/** Actor ids from here up are runtime actors (Sim.nextId): never counted. */
const RUNTIME_ID = 10_000;
/** Bars' solid ids (GateController uses 900,000 and up). */
const FIRST_SOLID_ID = 910_000;
const EPS = 1e-9;
/** A stuck body that moves farther than this (m) isn't stuck. */
const STUCK_MOVE = 0.5;
/** A member's clock starts afresh when nobody has looked at it for this long (s). */
const LOOK_GAP_S = 0.5;
/** Reachable floor: grid (m), and one easy hop (a dais, a crate). */
const CELL = 0.3;
const HOP = 1.25;
/** `court.min.y` lies this far under the floor (contract). */
const COURT_BELOW = 0.5;
/** m under and over the floor band in which ways on foot are followed: down into a moat, up onto a wall-walk. */
const WAYS_M = 12;
/** The two sides of a bar: where across its width, m from its face (a body fits there), and how much farther out for the first
 *  footing (over the moat before a raised drawbridge). */
const ACROSS = [1 / 6, 1 / 3, 1 / 2, 2 / 3, 5 / 6];
const BESIDE_M = 0.35;
const FOOTING_M = 8;

export interface BarredGatesOptions {
  /** A saved run is being resumed: its lifted gates, open from construction. Unknown ids are ignored. Absent = a fresh run. */
  opened?: Iterable<number>;
  /** Where watchdog openings are reported. Default: console.warn. */
  warn?: (message: string) => void;
  /** A lost keeper (BarredGate.keepers): put a fresh one on his post and remove the lost one. `woken`: he had noticed the
   *  player or fought, so he comes back alert. False: there is no room for him. Absent = always false. */
  putBack?: (enemyId: number, woken: boolean) => boolean;
  /** (keepers) WHO HOLDS THIS GATE ALTHOUGH NONE OF ITS KEEPERS LIVES: ids, the one to be marked first; empty = nobody, its keepers alone decide. Asked in every
   *  step and in `restore`. The temple's garden: until its last season is won. */
  held?: (gateId: number) => readonly number[];
  /** (keepers) DOES HE WAIT AWAY FROM HIS POST ON PURPOSE? Then no time off it makes him lost (`stranded`). The garden's Lady: behind autumn's gate until autumn
   *  opens. Absent = nobody does. */
  waits?: (enemyId: number) => boolean;
  /** (shutsAtAlarm) Has the alarm gone off in this battle, and is it not won yet? Absent = never: such a gate then stays open. */
  alarm?: (groupId: number) => boolean;
  /** (keepers) Gates whose "open" in a save, or at the save point, is believed although a keeper stands there again. */
  staysOpen?: readonly number[];
  /** Where level faults (`barredGateProblems`) are reported at load. Default: console.error. */
  error?: (message: string) => void;
}

interface Gate {
  def: BarredGate;
  ids: ReadonlySet<number>;
  /** Its members fight in a closed room (contract: `Battle.room`): whoever is in the court counts, up on a beam or a tower too. */
  room: boolean;
  solids: Solid[];
  pos: Vec3;
  /** Lifted, for good. */
  open: boolean;
  /** Its bars are solid. An ordinary gate: always `!open`. A way in (`shutsBehind`) also stands open without being lifted. */
  shut: boolean;
  /** A way in: when its closing swing ends, or null while it doesn't swing. */
  swing: number | null;
  /** A way in that is shut: since when he has stood on the ground outside, or null. */
  outside: number | null;
  /** A way in, after a `reset`: `restore` tells the renderers that it stands open, however it was drawn before. */
  redraw: boolean;
  /** Areas of `walks`: those on the court's own floor, and those on either side of the bars. */
  home: readonly number[];
  sides: readonly number[];
  /** Every gate of its court, itself included: they lift together. Empty for an ordinary gate that is its court's only one. */
  mates: readonly Gate[];
  /** A `quiet` court: seconds he has been alive in it since the last kill, and the members then living. */
  sinceKill: number;
  living: number;
  /** Sim time since which nobody has been counted, or null while somebody is. */
  clearSince: number | null;
  floor: CourtFloor;
  /** The same over everything its members count on (see `ways`). */
  ways?: CourtFloor;
  /** Stalled: seconds without progress before the alert, seconds since it without an attack or a hit, seconds since the
   *  last alert, and the members' lowest total hp so far. */
  stall: number;
  idle: number;
  /** Seconds since the first alert, attacks and hits or not. */
  called: number;
  sinceAlert: number;
  lowHp: number;
  /** Per living member: since when, and how, it has been lost to the court (see `lost`). */
  lost: Map<number, { why: string; since: number; at: Vec3 }>;
  /** Per living member: since when it has been outside the footprint with the player inside, hits or not. */
  away: Map<number, number>;
  /** Per member called while he was beyond the searched ground: when that was. Gone once he is back on it. */
  calledAt: Map<number, number>;
  /** A keepers' gate: each keeper's post, and how long he has been on one spot off it (see `stranded`). */
  posts: Map<number, Vec3>;
  still: Map<number, { at: Vec3; fought: number; since: number; lost: boolean }>;
  /** How often running he was put back, and when last; the keepers let go after that. */
  back: Map<number, { tries: number; at: number; ok: boolean; from: Vec3 }>;
  released: Set<number>;
  /** `BarredGatesOptions.held` at the last `step`. */
  held: readonly number[];
  /** Whom it waited for at the last `step`: nobody else holds it. Null before the first. */
  holders: readonly Actor[] | null;
  /** Those of `holders` who are not in its court (`inCourt`). Always empty for a gate with keepers: they stand anywhere. */
  outsiders: ReadonlySet<number>;
  /** What has been asked about each member's place (see `place`). */
  places: WeakMap<Actor, Place>;
}
/** A member's place, and the answers that depend on it alone. They stand while his position, his body's feet and head, the moving
 *  solids (`dynamicVersion`) and the number of solids are exactly these; the terrain never changes in play. */
interface Place {
  x: number;
  y: number;
  z: number;
  lo: number;
  hi: number;
  moved: number;
  solids: number;
  /** `openToCourt`; no solid round his mid-body; on the court's floor or its ways. Undefined: not asked yet. */
  open: boolean | undefined;
  free: boolean | undefined;
  footing: boolean | undefined;
  /** The ways `footing` was asked of, if it came to them: they are made anew once a way in has turned. */
  ways: CourtFloor | undefined;
}
const NOBODY: ReadonlySet<number> = new Set();
const NONE: readonly number[] = [];
/** What the game's HUD side reads of a gate. `ids`: all its members, those who fell before a reload included. `open`: lifted for
 *  good; `shut`: it bars the way now (neither: a way in that stands open, or is still swinging shut). */
export type GateFacts = Readonly<Pick<Gate, 'def' | 'ids' | 'open' | 'shut' | 'held' | 'holders' | 'outsiders'>> & { readonly released: ReadonlySet<number> };

/** The authored spawns a gate waits for: its `groups`, minus every boss, boss group and escort. */
export function memberIds(level: Pick<Level, 'forts' | 'spawns'>, gate: Pick<BarredGate, 'groups' | 'only'>): Set<number> {
  const spawns = level.spawns.enemies;
  const bossIds = new Set(level.forts.map((f) => f.bossSpawnId));
  const fortIds = new Set(level.forts.map((f) => f.id));
  const isBoss = (s: (typeof spawns)[number]) => bossIds.has(s.id) || s.kind === 'shogun' || s.boss !== undefined;
  const bossGroups = new Set(spawns.filter(isBoss).map((s) => s.groupId));
  const out = new Set<number>();
  for (const s of spawns) {
    if (!gate.groups.includes(s.groupId) || s.id >= RUNTIME_ID) continue;
    if (gate.only && !gate.only.includes(s.id)) continue;
    if (isBoss(s) || bossGroups.has(s.groupId) || (s.fortId !== undefined && fortIds.has(s.fortId))) continue;
    out.add(s.id);
  }
  return out;
}

/**
 * Level faults in who the gates wait for (level tests should expect none; the game logs them as errors and still loads):
 *   - nobody to wait for: the gate would open by itself;
 *   - a hidden blade or bandit: no alert raises it, so it would hold the gate until the player happens to find it;
 *   - a gate with `keepers`: one who hides (the marks would give him away), or whose post lies outside the court;
 *   - a way in (`shutsBehind`) whose box reaches out of its court (he would count as inside where he is not), whose own bar
 *     stands in the court (in the gateway he would count as inside), that has `keepers` (they stand anywhere: it would wait
 *     for ever), whose `quiet` is not that of its court's other gates, or whose court has no ordinary gate: no way out.
 */
export function barredGateProblems(level: Pick<Level, 'forts' | 'spawns' | 'barredGates'>): string[] {
  const out: string[] = [];
  for (const g of level.barredGates ?? []) {
    const ids = memberIds(level, g);
    // (an id with no spawn is left to the level's own test: a practice start takes earlier enemies out before this runs)
    for (const id of g.only ?? []) if (!ids.has(id) && level.spawns.enemies.some((e) => e.id === id)) out.push(`[barred gate ${g.id}] names #${id}, who is not counted in groups ${g.groups.join(', ')}`);
    if (!ids.size) out.push(`[barred gate ${g.id}] waits for nobody: no counted spawn in groups ${g.groups.join(', ')}`);
    const deaf = level.spawns.enemies.filter((e) => ids.has(e.id) && e.ambush && (e.class === undefined || e.class === 'blade' || e.class === 'bandit'));
    if (g.keepers)
      for (const e of level.spawns.enemies) {
        if (!ids.has(e.id)) continue;
        if (e.ambush || e.class === 'phantom') out.push(`[barred gate ${g.id}] marks a hidden enemy as its keeper: enemy ${e.id}`);
        if (![g.court, ...(g.ground ?? [])].some((c) => e.pos.x >= c.min.x && e.pos.x <= c.max.x && e.pos.z >= c.min.z && e.pos.z <= c.max.z)) out.push(`[barred gate ${g.id}] has a keeper posted outside its court: enemy ${e.id}`);
      }
    const s = g.shutsBehind;
    if (s) {
      const { min, max } = g.court;
      if (s.min.x < min.x - EPS || s.max.x > max.x + EPS || s.min.z < min.z - EPS || s.max.z > max.z + EPS) out.push(`[barred gate ${g.id}] shuts behind him from outside its court: \`shutsBehind\` reaches past \`court\``);
      if (g.bar.some((b) => touches(b, { min: { ...min, y: -Infinity }, max: { ...max, y: Infinity } }))) out.push(`[barred gate ${g.id}] its bar stands inside its court: end the court at the gate's inner face`);
      if (g.keepers) out.push(`[barred gate ${g.id}] shuts behind him and has keepers: a way in can't have both`);
      if (level.barredGates!.some((o) => sameCourt(o, g) && !!o.quiet !== !!g.quiet)) out.push(`[barred gate ${g.id}] \`quiet\` is not the same on every gate of its court`);
      if (!level.barredGates!.some((o) => !o.shutsBehind && sameCourt(o, g))) out.push(`[barred gate ${g.id}] shuts behind him with no way out: no ordinary gate has the same \`court\` and \`groups\``);
    }
    if (deaf.length) out.push(`[barred gate ${g.id}] waits for hidden blades or bandits that no alert can raise: ${deaf.map((e) => `enemy ${e.id}`).join(', ')}`);
  }
  return out;
}

/** Inside the closed box. False for a NaN position, so a broken body never holds a gate. */
const inBox = (p: Vec3, b: Box3): boolean => p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;

/** Inside the box's footprint, at any height (a player in mid-jump is still in the court). False for a NaN position. */
const inXZ = (p: Vec3, b: Box3): boolean => p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z;

/** Do two boxes overlap (faces that only meet do not)? */
const touches = (a: Box3, b: Box3): boolean => a.min.x < b.max.x && a.max.x > b.min.x && a.min.y < b.max.y && a.max.y > b.min.y && a.min.z < b.max.z && a.max.z > b.min.z;

/** The same ids, in any order; absent (everyone in the groups) is only the same as absent. */
const sameIds = (a?: readonly number[], b?: readonly number[]): boolean => (a && b ? a.every((q) => b.includes(q)) && b.every((q) => a.includes(q)) : a === b);
/** Two gates of one court: the same box, and they wait for the same people. */
export const sameCourt = (a: BarredGate, b: BarredGate): boolean =>
  (['x', 'y', 'z'] as const).every((k) => a.court.min[k] === b.court.min[k] && a.court.max[k] === b.court.max[k]) && sameIds(a.groups, b.groups) && sameIds(a.only, b.only);

/** Are its bars solid with nobody about: at a load, and after a death? */
const startsShut = (g: Pick<Gate, 'def' | 'open'>): boolean => !g.open && !g.def.shutsBehind;

/** Is he within POST_M of his post (or has he none)? */
function atPost(g: Pick<Gate, 'posts'>, a: Actor): boolean {
  const post = g.posts.get(a.id);
  return !post || (Math.hypot(a.pos.x - post.x, a.pos.z - post.z) <= POST_M && Math.abs(a.pos.y - post.y) <= POST_M);
}

function unionCentre(boxes: readonly Box3[]): Vec3 {
  const mid = (k: 'x' | 'y' | 'z') => (Math.min(...boxes.map((b) => b.min[k])) + Math.max(...boxes.map((b) => b.max[k]))) / 2;
  return { x: mid('x'), y: mid('y'), z: mid('z') };
}

/** The court and what its members count on beside it: EDGE_M out, down into a moat, up onto a wall-walk. */
function waysBox({ min, max }: Box3): Box3 {
  return { min: { x: min.x - EDGE_M, y: min.y - WAYS_M, z: min.z - EDGE_M }, max: { x: max.x + EDGE_M, y: max.y + WAYS_M, z: max.z + EDGE_M } };
}
const boxKey = ({ min, max }: Box3): string => `${min.x},${min.y},${min.z},${max.x},${max.y},${max.z}`;

/** The connected floor areas `p` stands on (or within a low prop of); empty = off the court's reachable floor. */
export type CourtFloor = (p: Vec3) => ReadonlySet<number>;

/**
 * The court's reachable floor: a flood fill from every standable cell at floor height, over slopes, steps and one easy hop,
 * inside the court's footprint and height band. A closed-off pocket at floor height is its own area: a member in it still
 * counts (the gate is held rather than given away), and the stalled rule opens the gate.
 */
export function courtFloor(ph: PhysicsWorld, court: Box3, floorY = court.min.y + COURT_BELOW, hop = HOP): CourtFloor {
  const nx = Math.max(1, Math.ceil((court.max.x - court.min.x) / CELL));
  const nz = Math.max(1, Math.ceil((court.max.z - court.min.z) / CELL));
  const X = (i: number) => court.min.x + (i + 0.5) * CELL;
  const Z = (j: number) => court.min.z + (j + 0.5) * CELL;
  const minNormalY = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
  /** Room for a body at height `y`, from a step above the feet (the next stair tread is no wall). */
  const room = (x: number, y: number, z: number) => ph.isFree({ min: { x: x - 0.25, y: y + STEP + 0.01, z: z - 0.25 }, max: { x: x + 0.25, y: y + 1.7, z: z + 0.25 } });
  /** Per cell: the heights a walker can stand at, inside the band. */
  const tops: number[][] = [];
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = X(i);
      const z = Z(j);
      const ys = new Set<number>();
      const t = ph.terrain.height(x, z);
      if (t >= court.min.y && t <= court.max.y && ph.terrain.normal(x, z).y >= minNormalY) ys.add(t);
      for (const s of ph.querySolids({ min: { x: x - 0.01, y: court.min.y, z: z - 0.01 }, max: { x: x + 0.01, y: court.max.y, z: z + 0.01 } }))
        if (!s.slideTop && s.box.max.y <= court.max.y && s.box.max.y > t) ys.add(s.box.max.y);
      tops.push([...ys].filter((y) => room(x, y, z)));
    }
  const reach: Map<number, number>[] = tops.map(() => new Map()); // height → area
  const queue: [number, number, number][] = [];
  let area = 0;
  const visit = (i: number, j: number, y: number) => {
    const r = reach[j * nx + i];
    if (r.has(y)) return;
    r.set(y, area);
    queue.push([i, j, y]);
  };
  const flood = () => {
    for (let q = queue.pop(); q; q = queue.pop()) {
      const [i, j, y] = q;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di;
        const b = j + dj;
        if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
        for (const y2 of tops[b * nx + a]) if (Math.abs(y2 - y) <= hop) visit(a, b, y2);
        // right beside a block nobody has room to stand, so that cell is empty: the hop goes over it, to the next one, where a
        // body at the higher of the two heights fits through (a wall between them stops it)
        if (tops[b * nx + a].length) continue;
        const c = a + di;
        const d = b + dj;
        if (c < 0 || d < 0 || c >= nx || d >= nz) continue;
        for (const y2 of tops[d * nx + c]) if (Math.abs(y2 - y) <= hop && room(X(a), Math.max(y, y2), Z(b))) visit(c, d, y2);
      }
    }
  };
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++)
      for (const y of tops[j * nx + i]) {
        if (Math.abs(y - floorY) > STEP || reach[j * nx + i].has(y)) continue;
        area++;
        visit(i, j, y);
        flood();
      }
  return packedFloor(reach, nx, nz, court.min.x, court.min.z);
}

/** What `courtFloor` keeps for its answers: each cell's heights and their areas in flat arrays. (A Map per cell, and the search's own
 *  lists with them, held 80 MB for the garden's and the palace's courts. Its own function, so that nothing of the search stays alive.) */
function packedFloor(reach: readonly ReadonlyMap<number, number>[], nx: number, nz: number, x0: number, z0: number): CourtFloor {
  const from = new Uint32Array(reach.length + 1); // cell k's entries: from[k] up to from[k + 1]
  reach.forEach((r, k) => (from[k + 1] = from[k] + r.size));
  const ys = new Float64Array(from[reach.length]);
  const areas = new Uint32Array(ys.length);
  let e = 0;
  for (const r of reach) for (const [y, area] of r) (ys[e] = y), (areas[e++] = area);
  return (p) => {
    const out = new Set<number>();
    const n = Math.ceil(FLOOR_SLACK / CELL);
    const ci = Math.floor((p.x - x0) / CELL);
    const cj = Math.floor((p.z - z0) / CELL);
    for (let j = Math.max(0, cj - n); j <= Math.min(nz - 1, cj + n); j++)
      for (let i = Math.max(0, ci - n); i <= Math.min(nx - 1, ci + n); i++) {
        if (Math.hypot(x0 + (i + 0.5) * CELL - p.x, z0 + (j + 0.5) * CELL - p.z) > FLOOR_SLACK) continue;
        for (let k = from[j * nx + i]; k < from[j * nx + i + 1]; k++) if (Math.abs(ys[k] - p.y) <= FLOOR_SLACK) out.add(areas[k]);
      }
    return out;
  };
}

const floors = new WeakMap<PhysicsWorld, Map<string, CourtFloor>>();
/** The court's reachable floor, made once per world and box (≈ 45 ms for 84 × 24 m: ask at load, not mid-fight). */
export function courtFloorOf(ph: PhysicsWorld, court: Box3): CourtFloor {
  let m = floors.get(ph);
  if (!m) floors.set(ph, (m = new Map()));
  const { min, max } = court;
  const k = `${min.x},${min.y},${min.z},${max.x},${max.y},${max.z}`;
  let f = m.get(k);
  if (!f) m.set(k, (f = courtFloor(ph, court)));
  return f;
}

/** Per actor and court: since when it has been out of reach, why, where it was then, and when it was last looked at. */
interface OutClock {
  since: number;
  why: string;
  at: Vec3;
  seen: number;
}
const outClocks = new WeakMap<Actor, Map<CourtFloor, OutClock>>();

/** Why a member inside the court has stopped counting (out of the player's reach for OUT_S in a row), or null. */
function outOfReach(w: { physics: PhysicsWorld; time: number }, court: Box3, a: Actor): string | null {
  const floor = courtFloorOf(w.physics, court);
  let m = outClocks.get(a);
  // (withdrawn for want of a place: no body, only the place it is kept at, so nothing can wall it in; it counts while it lives)
  if ((a as Alertable).withdrawn?.()) {
    m?.delete(floor);
    return null;
  }
  const stuck = !w.physics.isFree(midBody(a));
  if (!stuck && floor(a.pos).size) {
    m?.delete(floor);
    return null;
  }
  if (!m) outClocks.set(a, (m = new Map()));
  const o = m.get(floor);
  // a new clock: the first time, after nobody looked for a while, or while a body inside a wall is still moving through it
  if (!o || w.time - o.seen > LOOK_GAP_S || (stuck && Math.hypot(a.pos.x - o.at.x, a.pos.y - o.at.y, a.pos.z - o.at.z) > STUCK_MOVE)) {
    m.set(floor, { since: w.time, why: stuck ? 'stuck inside a wall' : 'off the reachable floor', at: { ...a.pos }, seen: w.time });
    return null;
  }
  o.seen = w.time;
  return w.time - o.since >= OUT_S - EPS ? o.why : null;
}

/**
 * Does this member still hold the FLOOR of its court right now? The test enemy code asks for a hidden group's `armAfter` (a
 * court needs no gate): hp left, feet inside the closed `court` box, and not out of the player's reach (off the court's
 * reachable floor, or stuck inside a solid) for OUT_S in a row. A body nobody can see or hit counts. It is stricter than the
 * gates' own count on purpose: a red stuck on a roof must not keep the next group from rising, while a gate waits for him.
 * Call it every step for every member (it runs the member's clock); callers of the same step get the same answer. The
 * caller decides who is a member, passes only actors still in the sim, and waits LIFT_CLEAR_S with nobody holding.
 * `court` needs the BarredGate shape: y from floor − 0.5 to floor + 3. `w` is a SimContext or a Sim.
 */
export function holdsCourt(w: { physics: PhysicsWorld; time: number }, court: Box3, a: Actor): boolean {
  return a.hp() > 0 && inBox(a.pos, court) && outOfReach(w, court, a) === null;
}

export class BarredGates {
  private readonly gates: Gate[];
  private bars: Solid[] = [];
  private readonly reported = new WeakSet<Actor>();
  /** Sim time of each actor's last attack begun, and of its last hit taken or dealt. */
  private readonly attacked = new Map<number, number>();
  private readonly struck = new Map<number, number>();
  private recompose: () => void;
  private last: number;
  private readonly warn: (message: string) => void;
  private readonly putBack: (enemyId: number, woken: boolean) => boolean;
  private readonly held: (gateId: number) => readonly number[];
  private readonly waits: (enemyId: number) => boolean;
  private readonly alarm: (groupId: number) => boolean;
  /** The ground around the courts and the keepers' posts, every bar down (absent: no gates), and its areas joined through the
   *  open gates. `grounds`: the courts' share of it. */
  private walks?: WalkAreas;
  private grounds: Box3[] = [];
  private joined = new Joined(0);
  /** The gates that wait for this id: `Gate.ids` turned round, once. */
  private readonly waiting = new Map<number, Gate[]>();
  /** Each closed gate's own among the figures, for this step alone (see `own`). Null: not gone through yet, or they may have changed. */
  private mustered: Map<Gate, Actor[]> | null = null;
  /** Off only in barredGatesStill.test.ts: every question about a place is then asked on every step. */
  private remember = true;

  constructor(
    private readonly sim: Sim,
    opts: BarredGatesOptions = {},
  ) {
    const saved = new Set(opts.opened ?? []);
    let solidId = FIRST_SOLID_ID;
    const warn = opts.warn ?? ((m: string) => console.warn(m));
    this.warn = (m) => {
      warn(m);
      this.mustered = null; // (whoever listens may have changed the figures; so may `putBack`, which a warning always follows)
    };
    this.putBack = opts.putBack ?? (() => false);
    this.held = opts.held ?? (() => NONE);
    this.waits = opts.waits ?? (() => false);
    this.alarm = opts.alarm ?? (() => false);
    this.last = sim.time;
    this.gates = (sim.level.barredGates ?? []).map((def) => ({
      def,
      floor: def.keepers ? () => new Set<number>() : courtFloorOf(sim.physics, def.court), // (keepers: no floor rule, no flood)
      ids: memberIds(sim.level, def),
      room: !!sim.level.battles?.some((b) => b.room && def.groups.includes(b.groupId)),
      solids: def.bar.map((box): Solid => ({ id: solidId++, box, material: 'wood', tag: 'gate', slideTop: true })),
      pos: unionCentre(def.bar.length ? def.bar : [def.court]),
      open: saved.has(def.id) && (!def.keepers || !!opts.staysOpen?.includes(def.id)), // (any other keepers' gate opens in restore(), if none of them lives)
      shut: false, // (this and `mates`: below)
      swing: null,
      outside: null,
      redraw: false,
      home: [],
      sides: [],
      mates: [],
      sinceKill: 0,
      living: Infinity,
      clearSince: null,
      stall: 0,
      idle: 0,
      called: 0,
      sinceAlert: 0,
      lowHp: Infinity,
      lost: new Map(),
      away: new Map(),
      calledAt: new Map(),
      posts: new Map(def.keepers ? sim.level.spawns.enemies.map((e) => [e.id, { ...e.pos }] as const) : []),
      still: new Map(),
      back: new Map(),
      released: new Set(),
      held: NONE,
      holders: null,
      outsiders: NOBODY,
      places: new WeakMap(),
    }));
    for (const g of this.gates) {
      g.shut = startsShut(g);
      // (keepers count by a rule of their own: their gate never lifts with one that lets its members go)
      const court = this.gates.filter((q) => sameCourt(q.def, g.def) && !q.def.keepers === !g.def.keepers);
      if (court.length > 1 || g.def.shutsBehind) g.mates = court;
      for (const id of g.ids) {
        const others = this.waiting.get(id);
        if (others) others.push(g);
        else this.waiting.set(id, [g]);
      }
    }
    // until composeWith(): the bars are the whole dynamic list (a resume pose is validated against them at boot)
    this.recompose = () => sim.physics.setDynamicSolids(this.bars.slice());
    if (!this.gates.length) return;
    this.search();
    this.rebuild();
    // (a resumed level has its dead removed, so an empty court there is no fault)
    if (!opts.opened) for (const p of barredGateProblems(sim.level)) (opts.error ?? ((m: string) => console.error(m)))(p);
    sim.events.on('enemyTelegraph', (e) => {
      this.attacked.set(e.enemyId, sim.time);
      const a = sim.actors.find((x) => x.id === e.enemyId);
      // (before the first alert the last clock isn't running: nothing to hold back, and nothing to work out mid-fight)
      if (a) for (const g of this.gates) if (!g.open && g.stall >= STALL_ALERT_S - EPS && g.ids.has(a.id) && this.onHisFloor(g, a)) g.idle = 0;
    });
    sim.events.on('hit', (e) => {
      for (const id of [e.targetId, e.attackerId]) {
        this.struck.set(id, sim.time);
        for (const g of this.gates) if (g.ids.has(id)) g.idle = 0;
      }
    });
    sim.events.on('playerRespawn', () => {
      for (const g of this.gates) {
        g.stall = g.idle = g.called = g.sinceKill = 0;
        g.lowHp = Infinity;
        this.reopen(g, true); // (he is back outside: never locked out of the fight; after a `reset` there is nothing to open)
      }
    });
  }

  /** Hand the dynamic-solid list to its one owner: `recompose` rebuilds it, reading `solids()`. */
  composeWith(recompose: () => void): void {
    this.recompose = recompose;
  }

  /** The bars still down. */
  solids(): readonly Solid[] {
    return this.bars;
  }

  /** Has it lifted, for good? */
  isOpen(gateId: number): boolean {
    return this.gates.some((g) => g.def.id === gateId && g.open);
  }

  /** What a renderer draws, without waiting for an event: 'lifted' = open for good (also right after a load, from the save);
   *  `left` = seconds until a swing ends. Null: no such gate. */
  stateOf(gateId: number): { state: 'barred' | 'open' | 'shutting' | 'shut' | 'lifted'; left?: number } | null {
    const g = this.gates.find((q) => q.def.id === gateId);
    if (!g) return null;
    if (g.open) return { state: 'lifted' };
    if (!g.def.shutsBehind) return { state: 'barred' };
    if (g.shut) return { state: 'shut' };
    return g.swing === null ? { state: 'open' } : { state: 'shutting', left: Math.max(0, g.swing - this.sim.time) };
  }

  /** Every gate, open or shut. */
  facts(): readonly GateFacts[] {
    return this.gates;
  }

  /** Lifted gate ids, ascending (RunSave.opened). */
  openedIds(): number[] {
    return this.gates.filter((g) => g.open).map((g) => g.def.id).sort((a, b) => a - b);
  }

  /**
   * After a death the world goes back to the last save point: every gate not in `opened` (the point's `openedIds`) bars again,
   * and everything the gates remember of the enemies of before is forgotten. Call it once those have left the simulation. The
   * bars are solid from here, so the place he comes back to is validated against them; the player himself must be put there
   * before the next sim step (his body may lie in a gateway). Then spawn the point's enemies and call `restore()`: until then a
   * court is empty. No event (`worldReset` carries the ids). Returns the gates that shut, ascending:
   * they are drawn barred, so a way in is never one of them. It stands open again, and `restore()` says so.
   */
  reset(opened: Iterable<number>): number[] {
    const keep = new Set(opened);
    const shut: number[] = [];
    for (const g of this.gates) {
      if (g.open && !keep.has(g.def.id)) {
        g.open = false;
        if (!g.def.shutsBehind) shut.push(g.def.id);
      }
      g.redraw = !!g.def.shutsBehind;
      g.shut = startsShut(g);
      g.swing = g.outside = null;
      g.clearSince = null;
      g.held = NONE;
      g.holders = null; // (nobody has been counted yet)
      g.outsiders = NOBODY;
      g.stall = g.idle = g.called = g.sinceAlert = g.sinceKill = 0;
      g.lowHp = g.living = Infinity;
      for (const m of [g.lost, g.away, g.calledAt, g.still, g.back, g.released]) m.clear();
    }
    this.struck.clear();
    this.attacked.clear();
    this.rebuild();
    return shut.sort((a, b) => a - b);
  }

  /**
   * A saved run was loaded: call once, after the enemies are spawned and the renderers listen, before the first sim step (and
   * likewise after `reset()`, once the save point's enemies are in).
   * Still-barred gates whose court is already empty lift at once (everyone stands at an authored pose: nobody is in
   * mid-leap), then every open gate emits its one `restored` snapshot. After a `reset` a way
   * in that has not lifted emits `barredGateShut` 'open', `restored`, however it stood before; on a load there is none.
   */
  restore(): void {
    for (const g of this.gates) if (!g.open && g.def.only?.length !== 0 && !(g.def.keepers ? this.keepers(g) : this.counted(g)).length && !(g.def.keepers && this.held(g.def.id).length)) {
      g.open = true;
      g.shut = false;
    }
    this.rebuild();
    for (const g of this.gates) {
      if (g.open) this.emit(g, true);
      else if (g.redraw) this.emitShut(g, { state: 'open', restored: true });
      g.redraw = false;
    }
  }

  /** Call once per sim step, after Sim.step (and after a resume has settled the roster). */
  step(): void {
    const now = this.sim.time;
    const dt = Math.max(0, now - this.last);
    this.last = now;
    if (!this.bars.length && this.gates.every((g) => g.open)) return;
    this.mustered = null; // (a listener that threw may have left the last step's)
    // (every way in first: the gates of one court then judge the same bars)
    for (const g of this.gates) {
      if (g.open || !g.def.shutsBehind) continue;
      if (g.shut) this.lockedOut(g, now);
      else this.shutting(g, now);
    }
    // a court lifts as one, after all its gates have counted: with the first one's bars gone, a member behind them could walk in
    // again and hold the second
    const due = new Set<Gate>();
    const lift = (g: Gate) => {
      if (!g.mates.length) this.lift(g);
      for (const q of g.mates) due.add(q);
    };
    for (const g of this.gates) {
      if (g.open || g.def.only?.length === 0) continue; // (an empty list is a fault, reported at load: it stays shut)
      const holders = g.def.keepers ? this.keepers(g, this.own(g)) : this.counted(g, this.own(g));
      g.holders = holders;
      if (g.def.keepers) g.held = this.held(g.def.id);
      const out = g.def.keepers ? [] : holders.filter((a) => !this.inCourt(g, a));
      g.outsiders = out.length ? new Set(out.map((a) => a.id)) : NOBODY;
      const stalled = !g.def.keepers && this.stalled(g, dt, holders); // (also while nobody counts: a member hopping over the edge can't slow it)
      if (!holders.length && !g.held.length) {
        g.clearSince ??= now;
        if (now - g.clearSince >= LIFT_CLEAR_S - EPS) lift(g);
        continue;
      }
      g.clearSince = null;
      if (stalled) {
        this.warn(`[barred gate ${g.def.id}] FAULT, opened by the watchdog: no way between the player and its members, and no attack for ${STALL_OPEN_S} s; still counted: ${holders.map(describe).join(', ')}`);
        lift(g);
      }
    }
    for (const g of due) if (!g.open) this.lift(g);
    this.mustered = null;
  }

  /** Its members among the figures, in their order, dead ones too. Only for the gates' own turns in `step`: the figures are gone
   *  through once for all of them, and once more after anything that may have changed them (a warning, a lift, an alert). */
  private own(g: Gate): readonly Actor[] {
    if (!this.mustered) {
      this.mustered = new Map<Gate, Actor[]>(this.gates.filter((q) => !q.open).map((q) => [q, []]));
      for (const a of this.sim.actors) {
        const its = this.waiting.get(a.id);
        if (its) for (const q of its) this.mustered.get(q)?.push(a);
      }
    }
    return this.mustered.get(g)!;
  }

  /** A way in that is not solid (contract: `shutsBehind`): it waits, swings, and turns solid. */
  private shutting(g: Gate, now: number): void {
    const p = this.sim.player;
    if (g.swing === null) {
      if (g.def.shutsAtAlarm && !g.def.groups.some((id) => this.alarm(id))) return;
      if (!p?.alive() || !inBox(p.pos, g.def.shutsBehind!) || !this.grounded(p) || !this.mayShut(g, this.counted(g))) return;
      const shutIn = g.def.shutTime ?? SHUT_TIME_S;
      g.swing = now + shutIn;
      this.emitShut(g, { state: 'shutting', shutIn });
      return;
    }
    // (counted anew, through the doorway that is still open: a step ago one just outside may not have counted yet)
    const held = this.counted(g);
    if (!held.length) return this.reopen(g); // (nobody left to be shut in with)
    if (now < g.swing - EPS) return;
    // (he may be in mid-jump by now, anywhere over the court)
    if (!p?.alive() || !inXZ(p.pos, g.def.court) || !this.mayShut(g, held)) return this.reopen(g);
    this.setBars(g, true); // the collision goes first, then the event
    this.emitShut(g, { state: 'shut' });
  }

  /** Somebody to fight, all of them in the court with him, and no body in the gateway: a living one (hp, not alive(): a vanished
   *  assassin stands there too), or a dead one that still lies there. */
  private mayShut(g: Gate, held: readonly Actor[]): boolean {
    return held.length > 0 && held.every((a) => inXZ(a.pos, g.def.court)) && !this.sim.actors.some((a) => (a.hp() > 0 || lies(a)) && g.def.bar.some((b) => touches(a.bounds(), b)));
  }

  /** Never shut out: over the wall, knocked out or put back outside while the way in is shut, he could reach nobody and no
   *  clock would run. On the ground outside for OUTSIDE_S, it opens to him; walking in shuts it again. */
  private lockedOut(g: Gate, now: number): void {
    const p = this.sim.player;
    if (!p?.alive() || inXZ(p.pos, g.def.court) || !this.grounded(p)) {
      g.outside = null;
      return;
    }
    g.outside ??= now;
    if (now - g.outside >= OUTSIDE_S - EPS) this.reopen(g);
  }

  private grounded(p: Actor): boolean {
    return p.pos.y - this.sim.physics.groundHeight(p.pos.x, p.pos.z, p.pos.y + GROUNDED).y <= GROUNDED;
  }

  /** Open a way in that is shut or swinging (not a lift: it shuts the next time he walks in). Any other gate: nothing. */
  private reopen(g: Gate, restored = false): void {
    if (g.open || !g.def.shutsBehind || (!g.shut && g.swing === null)) return;
    this.setBars(g, false);
    this.emitShut(g, { state: 'open', ...(restored ? { restored } : {}) });
  }

  /** A way in turns solid, or stands open; its swing is over. */
  private setBars(g: Gate, solid: boolean): void {
    g.swing = g.outside = null;
    if (g.shut === solid) return;
    g.shut = solid;
    this.rebuild();
  }

  /** `quiet`: do the 90 s run now? Only while a counted member knows of him, or he is not sneaking. */
  private loud(holders: readonly Actor[]): boolean {
    const b = this.sim.player!.bounds();
    return b.max.y - b.min.y > CROUCH_HEIGHT + 0.05 || holders.some((a) => a.awareness() !== 'unaware');
  }

  private counted(g: Gate, among: readonly Actor[] = this.sim.actors): Actor[] {
    return among.filter((a) => {
      if (!g.ids.has(a.id) || !(a.hp() > 0)) return false;
      const why = this.lost(g, a);
      if (!why) return true;
      if (!this.reported.has(a)) {
        this.reported.add(a);
        this.warn(`[barred gate ${g.def.id}] no longer waits for ${describe(a)}: ${why}`);
      }
      return false;
    });
  }

  /** Why a living member no longer holds its gate, or null while it does. Runs its clock: call it every step. */
  private lost(g: Gate, a: Actor): string | null {
    const now = this.sim.time;
    const { x, y, z } = a.pos;
    const inside = this.inCourt(g, a);
    const him = this.sim.player;
    const since = (m: Map<number, number>) => now - (m.get(a.id) ?? -Infinity);
    const fighting = since(this.struck) < FIGHT_S - EPS || since(this.attacked) < FIGHT_S - EPS;
    const withdrawn = !!(a as Alertable).withdrawn?.(); // (no body, only the place it is kept at)
    // (the player by the same measure as a member: up on the court's wall-walk, before its second gate, he waits just as well)
    const away = !withdrawn && Number.isFinite(x + y + z) && !inside && !!him?.alive() && this.inCourt(g, him);
    // asked on every step: time in which he had a way back is no time without one (on unknown ground only the watchdog gives him up)
    const way = away ? this.wayIn(g, a) : false;
    const cutOff = away && way === false;
    // called while nobody knew a way for him: no hit gives him more time than this, only known ground (or the player gone out) does
    if (way !== null) g.calledAt.delete(a.id);
    else if (now - (g.calledAt.get(a.id) ?? Infinity) >= STALL_OPEN_S - EPS) return `beyond the searched ground, and not back ${STALL_OPEN_S} s after the call`;
    if (!cutOff) g.away.delete(a.id);
    else if (!g.away.has(a.id)) g.away.set(a.id, now);
    else if (now - g.away.get(a.id)! >= AWAY_MAX_S - EPS) return `outside the court for ${AWAY_MAX_S} s`;
    let why: string | null = null;
    let need = OUT_S;
    if (!Number.isFinite(x + y + z) || y < this.sim.physics.terrainHeight(x, z) - FALLEN_M) why = 'fallen out of the world';
    else if (withdrawn) why = null;
    else if (!inside) {
      if (!fighting && cutOff) why = 'outside the court';
      need = AWAY_S;
    } else if (!fighting) {
      const at = this.place(g, a);
      if (!this.free(a, at)) why = 'stuck inside a wall';
      else if (!g.room && inBox(a.pos, g.def.court) && !this.footing(g, a, at)) why = 'off the reachable floor';
    }
    if (!why) {
      g.lost.delete(a.id);
      return null;
    }
    return this.lostFor(g, a, why, need);
  }

  /** His place as it is now: the one remembered, or a new one of which nothing has been asked. Whatever depends on the time, the
   *  fight or the player does not belong in it. */
  private place(g: Gate, a: Actor): Place {
    const { x, y, z } = a.pos;
    const b = a.bounds();
    const lo = b.min.y;
    const hi = b.max.y;
    const moved = this.sim.physics.dynamicVersion();
    const solids = this.sim.level.solids.length;
    const was = this.remember ? g.places.get(a) : undefined;
    if (was && was.x === x && was.y === y && was.z === z && was.lo === lo && was.hi === hi && was.moved === moved && was.solids === solids) return was;
    const now: Place = { x, y, z, lo, hi, moved, solids, open: undefined, free: undefined, footing: undefined, ways: undefined };
    g.places.set(a, now);
    return now;
  }

  private free(a: Actor, at: Place): boolean {
    return (at.free ??= this.sim.physics.isFree(midBody(a)));
  }

  /** (The ways only for one off the court's floor, as the first question makes them.) */
  private footing(g: Gate, a: Actor, at: Place): boolean {
    if (at.footing === undefined || (at.ways && at.ways !== g.ways)) {
      at.footing = g.floor(a.pos).size > 0;
      if (!at.footing) at.footing = (at.ways = this.ways(g))(a.pos).size > 0;
    }
    return at.footing;
  }

  /** `why`, once it has held for `need` seconds without a break; null until then. */
  private lostFor(g: Gate, a: Actor, why: string, need: number): string | null {
    const now = this.sim.time;
    const { x, y, z } = a.pos;
    const o = g.lost.get(a.id);
    // (a new clock for a new reason, and while a body inside a wall is still moving through it)
    if (!o || o.why !== why || (why === 'stuck inside a wall' && Math.hypot(x - o.at.x, y - o.at.y, z - o.at.z) > STUCK_MOVE)) {
      g.lost.set(a.id, { why, since: now, at: { x, y, z } });
      return null;
    }
    return now - o.since >= need - EPS ? `${why} for ${need} s` : null;
  }

  /** The keepers who hold their gate: every one who lives, wherever he is. One who is lost is put back on his post, and let go
   *  only when that has failed PUT_BACK_TRIES times running. */
  private keepers(g: Gate, among: readonly Actor[] = this.sim.actors): Actor[] {
    const now = this.sim.time;
    const held = among.filter((a) => g.ids.has(a.id) && a.hp() > 0 && !g.released.has(a.id));
    return held.filter((a) => {
      const why = this.keeperLost(g, a);
      const b = g.back.get(a.id) ?? { tries: 0, at: -Infinity, ok: true, from: a.pos };
      if (!why) {
        // (a try that found no room has moved nobody: it counts until he is home or free, or `stranded` has found him a way there)
        if (b.tries && (b.ok ? now - b.at >= SETTLED_S && !g.lost.has(a.id) : atPost(g, a) || this.freed(g, a, b.from))) g.back.delete(a.id);
        return true;
      }
      if (b.tries < PUT_BACK_TRIES) {
        g.lost.delete(a.id);
        g.still.delete(a.id);
        const tried = { tries: b.tries + 1, at: now, ok: true, from: { ...a.pos } };
        g.back.set(a.id, tried);
        const ok = (tried.ok = this.putBack(a.id, this.struck.has(a.id) || this.attacked.has(a.id) || a.awareness() !== 'unaware'));
        this.warn(`[barred gate ${g.def.id}] its keeper is lost (${why}): ${describe(a)}; ${ok ? 'put back on his post' : 'no room at his post'}`);
        if (ok || b.tries + 1 < PUT_BACK_TRIES) return true;
      }
      g.released.add(a.id);
      this.warn(`[barred gate ${g.def.id}] FAULT, it lets its keeper go: ${describe(a)}, ${why}`);
      return false;
    });
  }

  /** Why a living keeper is lost, or null while he is not. Runs his clocks: call it every step. */
  private keeperLost(g: Gate, a: Actor): string | null {
    const { x, y, z } = a.pos;
    const fought = Math.max(this.struck.get(a.id) ?? -Infinity, this.attacked.get(a.id) ?? -Infinity);
    if (!Number.isFinite(x + y + z) || y < this.sim.physics.terrainHeight(x, z) - FALLEN_M) return this.lostFor(g, a, 'fallen out of the world', OUT_S);
    if (this.sim.time - fought >= FIGHT_S - EPS && !this.free(a, this.place(g, a))) return this.lostFor(g, a, 'stuck inside a wall', OUT_S);
    g.lost.delete(a.id);
    return this.stranded(g, a, fought) ? `off his post for ${STRANDED_S} s with no way back on foot` : null;
  }

  /** Off his post, on one spot and out of any fight for STRANDED_S, with no way on foot to it. Where the player is does not
   *  matter: from a perch he could otherwise wait the gate open. */
  private stranded(g: Gate, a: Actor, fought: number): boolean {
    const now = this.sim.time;
    const post = g.posts.get(a.id);
    const o = g.still.get(a.id);
    if (!o || !post || atPost(g, a) || this.waits(a.id) || this.hovers(a) || o.fought !== fought || Math.hypot(a.pos.x - o.at.x, a.pos.y - o.at.y, a.pos.z - o.at.z) > STUCK_MOVE) {
      g.still.set(a.id, { at: { ...a.pos }, fought, since: now, lost: false });
      return false;
    }
    if (o.lost || now - o.since < STRANDED_S - EPS) return o.lost;
    o.lost = !canWalkToPost(this.sim.physics, a.pos, post);
    if (!o.lost) {
      o.since = now; // (he can walk home: asked again only after another STRANDED_S)
      g.back.delete(a.id);
    }
    return o.lost;
  }

  /** Has he left the spot where he was stuck, and does he stand on ground from which he can walk to his post? Moving alone is no
   *  recovery. Nothing is searched here; beyond the searched ground nobody knows, so there he has to come home. */
  private freed(g: Gate, a: Actor, from: Vec3): boolean {
    const post = g.posts.get(a.id);
    // (put this way round, a broken position has been left as soon as he has a sound one)
    if (!this.walks || !post || Math.hypot(a.pos.x - from.x, a.pos.y - from.y, a.pos.z - from.z) <= STUCK_MOVE) return false;
    return this.grounded(a) && this.sim.physics.isFree(midBody(a)) && this.connected(this.walks.at(a.pos), this.walks.at(post));
  }

  private hovers(a: Actor): boolean {
    const b = a.bounds();
    if (this.sim.physics.terrainHeight(a.pos.x, a.pos.z) > a.pos.y - HOVER_M) return false;
    return this.sim.physics.isFree({ min: { x: b.min.x, y: a.pos.y - HOVER_M, z: b.min.z }, max: { x: b.max.x, y: a.pos.y - 0.02, z: b.max.z } });
  }

  /** Over the court's footprint, or just past its edge and open to it. */
  private inCourt(g: Gate, a: Actor): boolean {
    const { min, max } = g.def.court;
    const { x, z } = a.pos;
    return inXZ(a.pos, g.def.court) || (x >= min.x - EDGE_M && x <= max.x + EDGE_M && z >= min.z - EDGE_M && z <= max.z + EDGE_M && this.openToCourt(g, a));
  }

  /** Is there nothing solid (a wall, the gate's own bars) between this body and the nearest edge of its court? One free line, at
   *  the middle of the body or at its head, is enough: a battlement he looks over is no wall. */
  private openToCourt(g: Gate, a: Actor): boolean {
    const at = this.place(g, a);
    if (at.open !== undefined) return at.open;
    const { min, max } = g.def.court;
    const { x, z } = a.pos;
    const edge = { x: Math.min(Math.max(x, min.x), max.x), z: Math.min(Math.max(z, min.z), max.z) };
    return (at.open = [(at.lo + at.hi) / 2, at.hi - 0.1].some((y) => this.sim.physics.lineOfSight({ x, y, z }, { x: edge.x, y, z: edge.z })));
  }

  /** Advance the stalled clocks (alerting the court when the first runs out); true when the gate must open. */
  private stalled(g: Gate, dt: number, holders: readonly Actor[]): boolean {
    let hp = 0;
    let living = 0;
    for (const a of this.own(g)) // (asked again: a warning of `counted` may have changed them)
      if (a.hp() > 0) {
        hp += a.hp();
        living++;
      }
    if (living < g.living) g.sinceKill = 0;
    g.living = living;
    if (hp < g.lowHp - EPS) {
      g.lowHp = hp;
      g.stall = g.idle = g.called = 0;
      return false;
    }
    const p = this.sim.player;
    if (!p?.alive() || !inBox(p.pos, g.def.court)) return false;
    if (g.def.quiet) g.sinceKill += dt;
    if (g.stall < STALL_ALERT_S - EPS) {
      if (g.def.quiet && g.sinceKill >= QUIET_KILL_S - EPS) g.stall = STALL_ALERT_S;
      else if (!g.def.quiet || this.loud(holders)) g.stall += dt;
      if (g.stall < STALL_ALERT_S - EPS) return false;
      g.idle = g.called = 0;
      g.sinceAlert = Infinity;
    } else if (!holders.some((a) => (a as Alertable).withdrawn?.())) {
      // (withdrawn for want of a place: he steps out, they rise)
      g.idle += dt;
      g.called += dt;
    }
    g.sinceAlert += dt;
    if (g.sinceAlert >= REALERT_S - EPS) {
      g.sinceAlert = 0;
      const ctx = this.sim.context(emptyInput(), FIXED_DT);
      for (const a of holders) {
        (a as Alertable).notice?.(ctx, { ...p.pos }, 'group');
        if (!this.inCourt(g, a) && !g.calledAt.has(a.id) && this.wayIn(g, a) === null) g.calledAt.set(a.id, this.sim.time);
      }
      this.mustered = null; // (an alert is heard by others)
    }
    if (g.idle < STALL_OPEN_S - EPS && g.called < STALL_MAX_S - EPS) return false;
    // (up on a prop: wait until he is back on the floor)
    return g.floor(p.pos).size > 0 && this.ways(g)(p.pos).size > 0 && !holders.some((a) => this.onHisFloor(g, a) || (this.inCourt(g, a) ? this.canWalkToHim(a, p) : this.wayIn(g, a) === true));
  }

  /** Is there a way on foot between the player and this member: over the court's floor, down into its moat, up onto its walks,
   *  through its doorways? With him up on a prop: does the member stand on ground that has such a way at all? */
  private onHisFloor(g: Gate, a: Actor): boolean {
    const ways = this.ways(g);
    const its = ways(a.pos);
    const his = this.sim.player ? ways(this.sim.player.pos) : its;
    return its.size > 0 && (!his.size || [...its].some((k) => his.has(k)));
  }

  /** The court's ways on foot, with the bars round it as they stand now. The search takes ≈ 0.1 s, so `prepareWays` makes it behind the
   *  loading veil for every way they can stand, and in play one is only looked up; one nobody foresaw is still searched for, and kept. */
  private ways(g: Gate): CourtFloor {
    return (g.ways ??= this.waysNow(g.def.court));
  }
  private waysNow(court: Box3): CourtFloor {
    const box = waysBox(court);
    // (two gates may have the same bar: what counts is what stands there, not whose it is)
    const stand = new Set(this.sim.physics.dynamicSolids().filter((s) => boxesOverlap(s.box, box)).map((s) => (s.tag === 'gate' ? boxKey(s.box) : `${s.id}:${boxKey(s.box)}`)));
    const key = [boxKey(court), ...[...stand].sort()].join('|');
    let ways = this.known.get(key);
    if (!ways) this.known.set(key, (ways = courtFloor(this.sim.physics, box, court.min.y + COURT_BELOW, WAYS_HOP)));
    return ways;
  }
  private readonly known = new Map<string, CourtFloor>();

  /** BEHIND THE LOADING VEIL, once everything movable is in the world: every court's `ways`, with its way out shut and any other bar that
   *  reaches it (its way in, a neighbour's) both down and gone. Yields after each court. (A gate with keepers never asks for them.) */
  *prepareWays(): Generator<void> {
    const { physics } = this.sim;
    const done = new Set<string>();
    for (const { def } of this.gates) {
      if (def.keepers || done.has(boxKey(def.court))) continue;
      done.add(boxKey(def.court));
      const box = waysBox(def.court);
      const now = physics.dynamicSolids();
      const others = now.filter((s) => !this.bars.includes(s));
      const own = this.gates.filter((g) => !g.def.shutsBehind && !g.def.keepers && boxKey(g.def.court) === boxKey(def.court)).flatMap((g) => g.solids);
      const turn = new Map<string, Solid>(); // (by place: two gates may share a bar)
      for (const g of this.gates) for (const s of g.solids) if (!own.includes(s) && boxesOverlap(s.box, box)) turn.set(boxKey(s.box), s);
      const groups = [...new Set(this.gates.map((g) => g.solids.filter((s) => turn.get(boxKey(s.box)) === s)).filter((l) => l.length))];
      for (let k = 0; k < 1 << groups.length; k++) {
        physics.setDynamicSolids([...others, ...own, ...groups.filter((_, i) => k & (1 << i)).flat()]);
        this.waysNow(def.court);
      }
      physics.setDynamicSolids([...now]);
      yield;
    }
  }

  /** Can a member outside the court get back to its own floor, through the gates that are not barred now? One in the air flies;
   *  null = nobody knows: he is beyond the ground searched for the courts (a keeper's post far off has its own, which needn't
   *  reach here). */
  private wayIn(g: Gate, a: Actor): boolean | null {
    if (!this.walks || !this.free(a, this.place(g, a))) return false; // (stuck in a wall)
    if (this.hovers(a)) return true;
    if (!this.walks.covers(a.pos) || !this.grounds.some((b) => inXZ(a.pos, b))) return null;
    return this.connected(this.walks.at(a.pos), g.home);
  }

  /** The same for a member inside: to the player. (Asked for the court's floor, a closed-off cell at floor height would do, and so
   *  would hanging in the air over the court: neither may hold off the watchdog.) */
  private canWalkToHim(a: Actor, him: Actor): boolean {
    return !!this.walks && this.connected(this.walks.at(a.pos), this.walks.at(him.pos));
  }

  private connected(from: readonly number[], to: readonly number[]): boolean {
    return from.some((k) => to.some((q) => this.joined.of(k) === this.joined.of(q)));
  }

  /** The one search of the ground (`WalkAreas`), with every bar down, a way in's too. `rebuild` then sets the bars as they are.
   *  A court with keepers may be a whole maze, 200 m wide: with WALK_M round it that is 870,000 cells, against 70,000 for each
   *  post. So only the posts' surroundings are searched there. */
  private search(): void {
    const courts = this.gates.filter((g) => !g.def.keepers);
    const round = ({ min, max }: Box3): Box3 => ({
      min: { x: min.x - WALK_M, y: min.y - WAYS_M, z: min.z - WALK_M },
      max: { x: max.x + WALK_M, y: max.y + WAYS_M, z: max.z + WALK_M },
    });
    this.grounds = courts.map((g) => round(g.def.court));
    const posts = this.gates.flatMap((g) => [...g.posts].filter(([id]) => g.ids.has(id)).map(([, p]) => round({ min: p, max: p })));
    this.sim.physics.setDynamicSolids(this.gates.flatMap((g) => g.solids));
    const walks = new WalkAreas(this.sim.physics, [...this.grounds, ...posts]);
    this.walks = walks;
    for (const g of courts) {
      const { min, max } = g.def.court;
      const floorY = min.y + COURT_BELOW;
      g.home = walks.inside({ min: { ...min, y: floorY - STEP }, max: { ...max, y: floorY + STEP } });
    }
    for (const g of this.gates) g.sides = this.besideBars(g, walks); // (a keepers' gate is a way through as well)
  }

  /** The areas on either side of a gate's bars: right beside them, or at the first footing farther out with
   *  nothing solid before it. */
  private besideBars(g: Gate, walks: WalkAreas): number[] {
    const ph = this.sim.physics;
    const out = new Set<number>();
    for (const { min, max } of g.def.bar) {
      const through = max.x - min.x < max.z - min.z ? 'x' : 'z';
      const across = through === 'x' ? 'z' : 'x';
      for (const side of [-1, 1])
        for (const f of ACROSS) {
          const from = { x: 0, y: min.y + 1, z: 0 };
          from[across] = min[across] + (max[across] - min[across]) * f;
          from[through] = side < 0 ? min[through] - BESIDE_M : max[through] + BESIDE_M;
          for (let d = 0; d <= FOOTING_M; d += CELL) {
            const p = { ...from };
            p[through] += side * d;
            if (d > 0 && !ph.lineOfSight(from, p)) break; // (a wall: what lies behind it is not this gate's)
            p.y = ph.groundHeight(p.x, p.z, min.y + WAYS_HOP).y;
            const at = Math.abs(p.y - min.y) <= WAYS_HOP ? walks.at(p) : []; // (a moat's floor is no footing)
            for (const k of at) out.add(k);
            if (at.length) break;
          }
        }
    }
    return [...out];
  }

  private lift(g: Gate): void {
    const barred = g.shut; // (a way in that stands open, or has not shut yet: nothing to lift, drawn open at once)
    g.open = true;
    g.shut = false;
    g.swing = g.outside = null;
    g.holders = [];
    g.outsiders = NOBODY;
    this.rebuild(); // the collision goes first, then the event
    this.emit(g, !barred);
  }

  private emit(g: Gate, restored: boolean): void {
    this.sim.events.emit('barredGate', { gateId: g.def.id, pos: { ...g.pos }, liftIn: g.def.liftTime ?? LIFT_TIME_S, ...(restored ? { restored } : {}), ...(!restored && g.released.size ? { released: [...g.released].sort((a, b) => a - b) } : {}) });
    this.mustered = null; // (whoever listens may have changed the figures)
  }

  private emitShut(g: Gate, e: Pick<GameEvents['barredGateShut'], 'state' | 'shutIn' | 'restored'>): void {
    this.sim.events.emit('barredGateShut', { gateId: g.def.id, pos: { ...g.pos }, ...e });
  }

  private rebuild(): void {
    this.bars = this.gates.filter((g) => g.shut).flatMap((g) => g.solids);
    this.joined = new Joined(this.walks?.count ?? 0);
    for (const g of this.gates) if (!g.shut) for (const k of g.sides) this.joined.join(k, g.sides[0]);
    this.recompose();
    for (const g of this.gates) g.ways = undefined; // (a bar has turned: they may lead elsewhere now)
  }
}

/**
 * Can a keeper walk from `from` to his post: over floor, slopes, steps and one plain jump, within 30 m beside the two and 12 m
 * above and below them? One flood per call (≈ 0.1 to 0.4 s): the gates ask it only of a keeper who already looks stranded. A
 * level's test can ask it of every place his fights may take him.
 */
export function canWalkToPost(ph: PhysicsWorld, from: Vec3, post: Vec3): boolean {
  const lo = (k: 'x' | 'y' | 'z', m: number) => Math.min(from[k], post[k]) - m;
  const hi = (k: 'x' | 'y' | 'z', m: number) => Math.max(from[k], post[k]) + m;
  const ways = courtFloor(ph, { min: { x: lo('x', 30), y: lo('y', WAYS_M), z: lo('z', 30) }, max: { x: hi('x', 30), y: hi('y', WAYS_M), z: hi('z', 30) } }, post.y, WAYS_HOP);
  const home = ways(post);
  return [...ways(from)].some((k) => home.has(k));
}

/** The mechanics' EnemyActor.notice (every enemy class has it): 'group' = a squadmate's shout, alert at once. */
type Alertable = Actor & {
  notice?(ctx: SimContext, at: Vec3, reason: 'group'): void;
  /** A white assassin of a court that has withdrawn only because no place lets it reach the player (src/mechanics/phantom). */
  withdrawn?(): boolean;
};

/** Does a dead body still lie there? (The classes say so themselves, each in its own way; it is gone after a few seconds.) */
function lies(a: Actor): boolean {
  const b = a as Actor & { corpseExpired?(): boolean; gone?(): boolean };
  return a.hp() <= 0 && (b.corpseExpired ? !b.corpseExpired() : b.gone ? !b.gone() : false);
}

/** A 10 cm cube at the middle of the body: inside a solid only when the body is well into it, never from brushing a wall. */
function midBody(a: Actor): Box3 {
  const b = a.bounds();
  const y = (b.min.y + b.max.y) / 2;
  const r = 0.05;
  return { min: { x: a.pos.x - r, y: y - r, z: a.pos.z - r }, max: { x: a.pos.x + r, y: y + r, z: a.pos.z + r } };
}

const describe = (a: Actor): string => `enemy ${a.id} at (${a.pos.x.toFixed(1)}, ${a.pos.y.toFixed(1)}, ${a.pos.z.toFixed(1)}), hp ${a.hp()}`;
