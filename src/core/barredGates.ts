// Barred gates (Level.barredGates; contract: BarredGate, GameEvents.barredGate). Owned by the captain.
// Each gate's bars are solid from load and lift once, for good, when its court has no COUNTED member left.
//
// COUNTED: an authored spawn of one of the gate's `groups` (never a boss, his group or his escorts; never a runtime actor)
// that is in the sim, has hp left, and has its feet inside the closed `court` box. It reads hp(), not alive(): a vanished
// phantom is bodyless and still counts.
//
// LIFT: after LIFT_CLEAR_S in a row with nobody counted, so an enemy in mid-leap over the floor band can't open it early.
//
// NEVER SOFTLOCKED (user: "is there a chance that a gate could ever get softlocked by an enemy falling out of bounds?").
// An enemy that dies, falls, leaves, is knocked out or is removed fails the counted test. An enemy INSIDE the band that the
// player can't reach still passes it, so two watchdogs cover those; each logs a warning naming the gate and the members:
//   - EMBEDDED: a member whose mid-body has been inside a solid or the terrain for EMBEDDED_S in a row is not counted;
//   - STALLED: STALL_S of the player being alive in the court without progress opens the gate. Progress is the members' total
//     remaining hp reaching a NEW LOW, which can only happen finitely often, so every gate opens in bounded time whatever
//     the enemies do. The clock pauses while he is dead or outside, and restarts when he respawns.
//
// Bars are `slideTop` (nobody stands on one; a drawbridge's `bar` boxes are its raised deck, so it carries the flag exactly
// while raised) and tagged 'gate' with no `group`: the player's stuck-recovery never crosses one, and no fort claims it.
import type { Actor, BarredGate, Level, Solid } from './contract';
import type { Box3, Vec3 } from './math';
import type { Sim } from './sim';

/** Seconds in a row without a counted member before a gate lifts. */
export const LIFT_CLEAR_S = 1;
/** Seconds in a row a member's mid-body must be inside a solid or the terrain before it stops counting. */
export const EMBEDDED_S = 5;
/** Seconds the player is alive in the court, without the members' total hp reaching a new low, before the gate opens. */
export const STALL_S = 90;
/** Default `BarredGate.liftTime`. */
export const LIFT_TIME_S = 1.2;
/** Actor ids from here up are runtime actors (Sim.nextId): never counted. */
const RUNTIME_ID = 10_000;
/** Bars' solid ids (GateController uses 900,000 and up). */
const FIRST_SOLID_ID = 910_000;
const EPS = 1e-9;

export interface BarredGatesOptions {
  /** Gate ids lifted in the saved run: open from construction. Unknown ids are ignored. */
  opened?: Iterable<number>;
  /** Where watchdog openings are reported. Default: console.warn. */
  warn?: (message: string) => void;
}

interface Gate {
  def: BarredGate;
  ids: ReadonlySet<number>;
  solids: Solid[];
  pos: Vec3;
  open: boolean;
  /** Sim time since which nobody has been counted, or null while somebody is. */
  clearSince: number | null;
  /** Stalled watchdog: seconds without progress, and the lowest total hp so far. */
  stall: number;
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

/** Inside the closed box. False for a NaN position, so a broken body never holds a gate. */
const inBox = (p: Vec3, b: Box3): boolean => p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;

function unionCentre(boxes: readonly Box3[]): Vec3 {
  const mid = (k: 'x' | 'y' | 'z') => (Math.min(...boxes.map((b) => b.min[k])) + Math.max(...boxes.map((b) => b.max[k]))) / 2;
  return { x: mid('x'), y: mid('y'), z: mid('z') };
}

export class BarredGates {
  private readonly gates: Gate[];
  private bars: Solid[] = [];
  /** Member actor → sim time since which its mid-body has been inside a solid. */
  private readonly embedded = new Map<Actor, number>();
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
    this.gates = (sim.level.barredGates ?? []).map((def) => ({
      def,
      ids: memberIds(sim.level, def),
      solids: def.bar.map((box): Solid => ({ id: solidId++, box, material: 'wood', tag: 'gate', slideTop: true })),
      pos: unionCentre(def.bar.length ? def.bar : [def.court]),
      open: saved.has(def.id),
      clearSince: null,
      stall: 0,
      lowHp: Infinity,
    }));
    // until composeWith(): the bars are the whole dynamic list (a resume pose is validated against them at boot)
    this.recompose = () => sim.physics.setDynamicSolids(this.bars.slice());
    if (this.gates.length) this.rebuild();
    sim.events.on('playerRespawn', () => {
      for (const g of this.gates) {
        g.stall = 0;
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
    this.trackEmbedded(now);
    for (const g of this.gates) {
      if (g.open) continue;
      const holders = this.counted(g);
      if (!holders.length) {
        g.clearSince ??= now;
        if (now - g.clearSince >= LIFT_CLEAR_S - EPS) this.lift(g);
        continue;
      }
      g.clearSince = null;
      if (this.stalled(g, dt)) {
        this.warn(`[barred gate ${g.def.id}] opened by the watchdog: ${STALL_S} s with the player in the court and no progress; still counted: ${holders.map(describe).join(', ')}`);
        this.lift(g);
      }
    }
  }

  private counted(g: Gate): Actor[] {
    return this.sim.actors.filter((a) => g.ids.has(a.id) && a.hp() > 0 && inBox(a.pos, g.def.court) && !this.isEmbedded(a));
  }

  private isEmbedded(a: Actor): boolean {
    const since = this.embedded.get(a);
    return since !== undefined && this.sim.time - since >= EMBEDDED_S - EPS;
  }

  private trackEmbedded(now: number): void {
    const seen = new Set<Actor>();
    for (const a of this.sim.actors) {
      const g = this.gates.find((x) => !x.open && x.ids.has(a.id) && inBox(a.pos, x.def.court));
      if (!g || !(a.hp() > 0) || this.sim.physics.isFree(midBody(a))) continue;
      seen.add(a);
      if (!this.embedded.has(a)) this.embedded.set(a, now);
      if (this.isEmbedded(a) && !this.reported.has(a)) {
        this.reported.add(a);
        this.warn(`[barred gate ${g.def.id}] no longer waits for ${describe(a)}: inside a wall for ${EMBEDDED_S} s`);
      }
    }
    for (const a of this.embedded.keys()) if (!seen.has(a)) this.embedded.delete(a);
  }

  /** Advance the stalled clock; true when it runs out. */
  private stalled(g: Gate, dt: number): boolean {
    let hp = 0;
    for (const a of this.sim.actors) if (g.ids.has(a.id) && a.hp() > 0) hp += a.hp();
    if (hp < g.lowHp - EPS) {
      g.lowHp = hp;
      g.stall = 0;
      return false;
    }
    const p = this.sim.player;
    const c = g.def.court;
    // in the court's footprint, at any height above its floor (he may be up on a wall looking for the last one)
    if (p?.alive() && p.pos.y >= c.min.y && p.pos.x >= c.min.x && p.pos.x <= c.max.x && p.pos.z >= c.min.z && p.pos.z <= c.max.z) g.stall += dt;
    return g.stall >= STALL_S - EPS;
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

/** A 10 cm cube at the middle of the body: inside a solid only when the body is well into it, never from brushing a wall. */
function midBody(a: Actor): Box3 {
  const b = a.bounds();
  const y = (b.min.y + b.max.y) / 2;
  const r = 0.05;
  return { min: { x: a.pos.x - r, y: y - r, z: a.pos.z - r }, max: { x: a.pos.x + r, y: y + r, z: a.pos.z + r } };
}

const describe = (a: Actor): string => `enemy ${a.id} at (${a.pos.x.toFixed(1)}, ${a.pos.y.toFixed(1)}, ${a.pos.z.toFixed(1)}), hp ${a.hp()}`;
