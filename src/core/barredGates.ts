// Barred gates (Level.barredGates; contract: BarredGate, GameEvents.barredGate). Owned by the captain.
// Each gate's bars are solid from load and lift once, for good, when its court has no COUNTED member left.
//
// COUNTED: an authored spawn of one of the gate's `groups` (never a boss, his group or his escorts; never a runtime actor)
// that is in the sim, has hp left, and has its feet inside the closed `court` box. It reads hp(), not alive(): a vanished
// phantom is bodyless and still counts.
//
// LIFT: after LIFT_CLEAR_S in a row with nobody counted, so an enemy in mid-leap over the floor band can't open it early.
//
// NEVER SOFTLOCKED (user: "is there a chance that a gate could ever get softlocked by an enemy falling out of bounds?"), and
// never free for waiting. An enemy that dies, falls, leaves, is knocked out or is removed fails the counted test. For one
// INSIDE the band that the player can't fight (Mechanics Lead's rulings; every case logs a warning naming gate and members):
//   - OUT OF REACH: a member that for OUT_S in a row has been off the court's reachable floor (`courtFloor`, a flood fill of
//     walkable steps and slopes made once at load), or stuck with its mid-body inside a solid, is not counted;
//   - STALLED: after STALL_ALERT_S of the player being alive in the court without progress (the members' total remaining hp
//     reaching a new low), THE COURT TURNS ON HIM: every counted member is alerted to his position through its own
//     `notice`, again every REALERT_S so hiding doesn't help. Only if a further STALL_OPEN_S passes in which no member
//     starts an attack or is hit, AND no counted member stands on floor connected to his, does the gate open. (A heavy
//     that returns to his post, or an ambusher that never rises, can be walked up to and killed: he keeps it shut.)
//     The clocks pause while he is dead or outside the court, and restart when he respawns.
//
// Bars are `slideTop` (nobody stands on one; a drawbridge's `bar` boxes are its raised deck, so it carries the flag exactly
// while raised) and tagged 'gate' with no `group`: the player's stuck-recovery never crosses one, and no fort claims it.
import type { Actor, BarredGate, Level, SimContext, Solid } from './contract';
import { FIXED_DT, MAX_WALK_SLOPE_DEG } from './contract';
import { emptyInput } from './input';
import type { Box3, Vec3 } from './math';
import type { PhysicsWorld } from './physics';
import type { Sim } from './sim';

/** Seconds in a row without a counted member before a gate lifts. */
export const LIFT_CLEAR_S = 1;
/** Seconds in a row a member must be off the reachable floor, or stuck inside a solid, before it stops counting. */
export const OUT_S = 5;
/** Seconds the player is alive in the court without progress before its members are alerted to him. */
export const STALL_ALERT_S = 90;
/** Further seconds without progress, an attack or a hit before the gate opens. */
export const STALL_OPEN_S = 60;
/** How often the members are alerted again during those. */
export const REALERT_S = 10;
/** Default `BarredGate.liftTime`. */
export const LIFT_TIME_S = 1.2;
/** Actor ids from here up are runtime actors (Sim.nextId): never counted. */
const RUNTIME_ID = 10_000;
/** Bars' solid ids (GateController uses 900,000 and up). */
const FIRST_SOLID_ID = 910_000;
const EPS = 1e-9;
/** A stuck body that moves farther than this (m) isn't stuck. */
const STUCK_MOVE = 0.5;
/** Reachable floor: grid (m), step a walker takes, and the slack for a body standing between cells or on a low prop. */
const CELL = 0.3;
const STEP = 0.4;
const FLOOR_SLACK = 0.6;
/** `court.min.y` lies this far under the floor (contract). */
const COURT_BELOW = 0.5;

export interface BarredGatesOptions {
  /** A saved run is being resumed: its lifted gates, open from construction. Unknown ids are ignored. Absent = a fresh run. */
  opened?: Iterable<number>;
  /** Where watchdog openings are reported. Default: console.warn. */
  warn?: (message: string) => void;
  /** Where level faults (`barredGateProblems`) are reported at load. Default: console.error. */
  error?: (message: string) => void;
}

interface Gate {
  def: BarredGate;
  ids: ReadonlySet<number>;
  solids: Solid[];
  pos: Vec3;
  open: boolean;
  /** Sim time since which nobody has been counted, or null while somebody is. */
  clearSince: number | null;
  floor: CourtFloor;
  /** Stalled: seconds without progress before the alert, seconds since it without an attack or a hit, seconds since the
   *  last alert, and the members' lowest total hp so far. */
  stall: number;
  idle: number;
  sinceAlert: number;
  lowHp: number;
}

/** The authored spawns a gate waits for: its `groups`, minus every boss, boss group and escort. */
export function memberIds(level: Pick<Level, 'forts' | 'spawns'>, gate: Pick<BarredGate, 'groups'>): Set<number> {
  const spawns = level.spawns.enemies;
  const bossIds = new Set(level.forts.map((f) => f.bossSpawnId));
  const fortIds = new Set(level.forts.map((f) => f.id));
  const isBoss = (s: (typeof spawns)[number]) => bossIds.has(s.id) || s.kind === 'shogun' || s.boss !== undefined;
  const bossGroups = new Set(spawns.filter(isBoss).map((s) => s.groupId));
  const out = new Set<number>();
  for (const s of spawns) {
    if (!gate.groups.includes(s.groupId) || s.id >= RUNTIME_ID) continue;
    if (isBoss(s) || bossGroups.has(s.groupId) || (s.fortId !== undefined && fortIds.has(s.fortId))) continue;
    out.add(s.id);
  }
  return out;
}

/**
 * Level faults in who the gates wait for (level tests should expect none; the game logs them as errors and still loads):
 *   - nobody to wait for: the gate would open by itself;
 *   - a hidden blade or bandit: no alert raises it, so it would hold the gate until the player happens to find it.
 */
export function barredGateProblems(level: Pick<Level, 'forts' | 'spawns' | 'barredGates'>): string[] {
  const out: string[] = [];
  for (const g of level.barredGates ?? []) {
    const ids = memberIds(level, g);
    if (!ids.size) out.push(`[barred gate ${g.id}] waits for nobody: no counted spawn in groups ${g.groups.join(', ')}`);
    const deaf = level.spawns.enemies.filter((e) => ids.has(e.id) && e.ambush && (e.class === undefined || e.class === 'blade' || e.class === 'bandit'));
    if (deaf.length) out.push(`[barred gate ${g.id}] waits for hidden blades or bandits that no alert can raise: ${deaf.map((e) => `enemy ${e.id}`).join(', ')}`);
  }
  return out;
}

/** Inside the closed box. False for a NaN position, so a broken body never holds a gate. */
const inBox = (p: Vec3, b: Box3): boolean => p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;

function unionCentre(boxes: readonly Box3[]): Vec3 {
  const mid = (k: 'x' | 'y' | 'z') => (Math.min(...boxes.map((b) => b.min[k])) + Math.max(...boxes.map((b) => b.max[k]))) / 2;
  return { x: mid('x'), y: mid('y'), z: mid('z') };
}

/** The connected floor areas `p` stands on (or within a low prop of); empty = off the court's reachable floor. */
export type CourtFloor = (p: Vec3) => ReadonlySet<number>;

/**
 * The court's reachable floor: a flood fill from every standable cell at floor height, over walkable steps and slopes,
 * inside the court's footprint and height band. A closed-off pocket at floor height is its own area: a member in it still
 * counts (the gate is held rather than given away), and the stalled rule opens the gate.
 */
export function courtFloor(ph: PhysicsWorld, court: Box3): CourtFloor {
  const nx = Math.max(1, Math.ceil((court.max.x - court.min.x) / CELL));
  const nz = Math.max(1, Math.ceil((court.max.z - court.min.z) / CELL));
  const X = (i: number) => court.min.x + (i + 0.5) * CELL;
  const Z = (j: number) => court.min.z + (j + 0.5) * CELL;
  const minNormalY = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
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
      // room to stand, from a step above the feet (the next stair tread is no wall)
      tops.push([...ys].filter((y) => ph.isFree({ min: { x: x - 0.25, y: y + STEP + 0.01, z: z - 0.25 }, max: { x: x + 0.25, y: y + 1.7, z: z + 0.25 } })));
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
  const floorY = court.min.y + COURT_BELOW;
  const flood = () => {
    for (let q = queue.pop(); q; q = queue.pop()) {
      const [i, j, y] = q;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di;
        const b = j + dj;
        if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
        for (const y2 of tops[b * nx + a]) if (Math.abs(y2 - y) <= STEP) visit(a, b, y2);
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
  return (p) => {
    const out = new Set<number>();
    const n = Math.ceil(FLOOR_SLACK / CELL);
    const ci = Math.floor((p.x - court.min.x) / CELL);
    const cj = Math.floor((p.z - court.min.z) / CELL);
    for (let j = Math.max(0, cj - n); j <= Math.min(nz - 1, cj + n); j++)
      for (let i = Math.max(0, ci - n); i <= Math.min(nx - 1, ci + n); i++) {
        if (Math.hypot(X(i) - p.x, Z(j) - p.z) > FLOOR_SLACK) continue;
        for (const [y, area] of reach[j * nx + i]) if (Math.abs(y - p.y) <= FLOOR_SLACK) out.add(area);
      }
    return out;
  };
}

export class BarredGates {
  private readonly gates: Gate[];
  private bars: Solid[] = [];
  /** Member actor → since when (sim time) it has been out of reach, why, and where it was then. */
  private readonly out = new Map<Actor, { since: number; why: string; at: Vec3 }>();
  private readonly reported = new WeakSet<Actor>();
  private recompose: () => void;
  private last: number;
  private readonly warn: (message: string) => void;

  constructor(
    private readonly sim: Sim,
    opts: BarredGatesOptions = {},
  ) {
    const saved = new Set(opts.opened ?? []);
    let solidId = FIRST_SOLID_ID;
    this.warn = opts.warn ?? ((m) => console.warn(m));
    this.last = sim.time;
    const floors = new Map<string, CourtFloor>();
    const floorOf = (court: Box3): CourtFloor => {
      const k = JSON.stringify(court); // gates of one court share it
      let f = floors.get(k);
      if (!f) floors.set(k, (f = courtFloor(sim.physics, court)));
      return f;
    };
    this.gates = (sim.level.barredGates ?? []).map((def) => ({
      def,
      floor: floorOf(def.court),
      ids: memberIds(sim.level, def),
      solids: def.bar.map((box): Solid => ({ id: solidId++, box, material: 'wood', tag: 'gate', slideTop: true })),
      pos: unionCentre(def.bar.length ? def.bar : [def.court]),
      open: saved.has(def.id),
      clearSince: null,
      stall: 0,
      idle: 0,
      sinceAlert: 0,
      lowHp: Infinity,
    }));
    // until composeWith(): the bars are the whole dynamic list (a resume pose is validated against them at boot)
    this.recompose = () => sim.physics.setDynamicSolids(this.bars.slice());
    if (!this.gates.length) return;
    this.rebuild();
    // (a resumed level has its dead removed, so an empty court there is no fault)
    if (!opts.opened) for (const p of barredGateProblems(sim.level)) (opts.error ?? ((m: string) => console.error(m)))(p);
    const acted = (id: number) => {
      for (const g of this.gates) if (g.ids.has(id)) g.idle = 0;
    };
    sim.events.on('enemyTelegraph', (e) => acted(e.enemyId));
    sim.events.on('hit', (e) => acted(e.targetId));
    sim.events.on('playerRespawn', () => {
      for (const g of this.gates) {
        g.stall = g.idle = 0;
        g.lowHp = Infinity;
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

  isOpen(gateId: number): boolean {
    return this.gates.some((g) => g.def.id === gateId && g.open);
  }

  /** Lifted gate ids, ascending (RunSave.opened). */
  openedIds(): number[] {
    return this.gates.filter((g) => g.open).map((g) => g.def.id).sort((a, b) => a - b);
  }

  /**
   * A saved run was loaded: call once, after the enemies are spawned and the renderers listen, before the first sim step.
   * Still-barred gates whose court is already empty lift at once (everyone stands at an authored pose: nobody is in
   * mid-leap), then every open gate emits its one `restored` snapshot.
   */
  restore(): void {
    for (const g of this.gates) if (!g.open && !this.counted(g).length) g.open = true;
    this.rebuild();
    for (const g of this.gates) if (g.open) this.emit(g, true);
  }

  /** Call once per sim step, after Sim.step (and after a resume has settled the roster). */
  step(): void {
    const now = this.sim.time;
    const dt = Math.max(0, now - this.last);
    this.last = now;
    if (!this.bars.length && this.gates.every((g) => g.open)) return;
    this.trackOut(now);
    for (const g of this.gates) {
      if (g.open) continue;
      const holders = this.counted(g);
      const stalled = this.stalled(g, dt, holders); // (also while nobody counts: a member hopping over the edge can't slow it)
      if (!holders.length) {
        g.clearSince ??= now;
        if (now - g.clearSince >= LIFT_CLEAR_S - EPS) this.lift(g);
        continue;
      }
      g.clearSince = null;
      if (stalled) {
        this.warn(`[barred gate ${g.def.id}] FAULT, opened by the watchdog: no way between the player and its members, and no attack for ${STALL_OPEN_S} s; still counted: ${holders.map(describe).join(', ')}`);
        this.lift(g);
      }
    }
  }

  private counted(g: Gate): Actor[] {
    return this.sim.actors.filter((a) => g.ids.has(a.id) && a.hp() > 0 && inBox(a.pos, g.def.court) && !this.isOut(a));
  }

  private isOut(a: Actor): boolean {
    const o = this.out.get(a);
    return o !== undefined && this.sim.time - o.since >= OUT_S - EPS;
  }

  private trackOut(now: number): void {
    const seen = new Set<Actor>();
    for (const a of this.sim.actors) {
      const g = this.gates.find((x) => !x.open && x.ids.has(a.id) && inBox(a.pos, x.def.court));
      if (!g || !(a.hp() > 0)) continue;
      const stuck = !this.sim.physics.isFree(midBody(a));
      if (!stuck && g.floor(a.pos).size) continue;
      seen.add(a);
      const why = stuck ? 'stuck inside a wall' : 'off the reachable floor';
      const o = this.out.get(a);
      // (a body inside a wall but on its way through it is not stuck)
      if (!o || (stuck && Math.hypot(a.pos.x - o.at.x, a.pos.y - o.at.y, a.pos.z - o.at.z) > STUCK_MOVE)) this.out.set(a, { since: now, why, at: { ...a.pos } });
      else if (this.isOut(a) && !this.reported.has(a)) {
        this.reported.add(a);
        this.warn(`[barred gate ${g.def.id}] no longer waits for ${describe(a)}: ${why} for ${OUT_S} s`);
      }
    }
    for (const a of this.out.keys()) if (!seen.has(a)) this.out.delete(a);
  }

  /** Advance the stalled clocks (alerting the court when the first runs out); true when the gate must open. */
  private stalled(g: Gate, dt: number, holders: readonly Actor[]): boolean {
    let hp = 0;
    for (const a of this.sim.actors) if (g.ids.has(a.id) && a.hp() > 0) hp += a.hp();
    if (hp < g.lowHp - EPS) {
      g.lowHp = hp;
      g.stall = g.idle = 0;
      return false;
    }
    const p = this.sim.player;
    if (!p?.alive() || !inBox(p.pos, g.def.court)) return false;
    if (g.stall < STALL_ALERT_S - EPS) {
      g.stall += dt;
      if (g.stall < STALL_ALERT_S - EPS) return false;
      g.idle = 0;
      g.sinceAlert = Infinity;
    } else g.idle += dt;
    g.sinceAlert += dt;
    if (g.sinceAlert >= REALERT_S - EPS) {
      g.sinceAlert = 0;
      const ctx = this.sim.context(emptyInput(), FIXED_DT);
      for (const a of holders) (a as Alertable).notice?.(ctx, { ...p.pos }, 'group');
    }
    if (g.idle < STALL_OPEN_S - EPS) return false;
    const his = g.floor(p.pos); // (up on a prop: wait until he is back on the floor)
    return his.size > 0 && !holders.some((a) => [...g.floor(a.pos)].some((k) => his.has(k)));
  }

  private lift(g: Gate): void {
    g.open = true;
    this.rebuild(); // the collision goes first, then the event
    this.emit(g, false);
  }

  private emit(g: Gate, restored: boolean): void {
    this.sim.events.emit('barredGate', { gateId: g.def.id, pos: { ...g.pos }, liftIn: g.def.liftTime ?? LIFT_TIME_S, ...(restored ? { restored } : {}) });
  }

  private rebuild(): void {
    this.bars = this.gates.filter((g) => !g.open).flatMap((g) => g.solids);
    this.recompose();
  }
}

/** The mechanics' EnemyActor.notice (every enemy class has it): 'group' = a squadmate's shout, alert at once. */
type Alertable = Actor & { notice?(ctx: SimContext, at: Vec3, reason: 'group'): void };

/** A 10 cm cube at the middle of the body: inside a solid only when the body is well into it, never from brushing a wall. */
function midBody(a: Actor): Box3 {
  const b = a.bounds();
  const y = (b.min.y + b.max.y) / 2;
  const r = 0.05;
  return { min: { x: a.pos.x - r, y: y - r, z: a.pos.z - r }, max: { x: a.pos.x + r, y: y + r, z: a.pos.z + r } };
}

const describe = (a: Actor): string => `enemy ${a.id} at (${a.pos.x.toFixed(1)}, ${a.pos.y.toFixed(1)}, ${a.pos.z.toFixed(1)}), hp ${a.hp()}`;
