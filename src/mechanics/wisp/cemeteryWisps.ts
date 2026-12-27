import type { Level, SimContext } from '../../core/contract';
import { distXZ, type Vec3 } from '../../core/math';
import { inPicture } from '../shared/perception';
import { cemeteryGraves } from './cemeteryGraves';
import { ghostSpotOk, WISP, WispActor, type WispFlock, type WispHost } from './wisp';

// A procession belongs to this simulation, not to the level (two runs can share a map).
const byWorld = new WeakMap<SimContext['physics'], CemeteryWisps>();

/** The Ronin takes the living, even mid-rise, on the step he engages. No refund to the field. */
export function takeCemeteryWisps(ctx: SimContext): WispActor[] {
  return byWorld.get(ctx.physics)?.take() ?? [];
}

/** The mausoleum's wraith competes for the same warning, not the Ronin's turn. */
export function cemeteryLock(ctx: SimContext): { free(): boolean; claim(id: number): boolean; release(id: number): void } | null {
  return byWorld.get(ctx.physics) ?? null;
}

class WanderingWisp extends WispActor {
  returning?: Vec3;
  picture?: SimContext;
  override update(ctx: SimContext): void {
    if (this.charging()) byWorld.get(ctx.physics)?.renew(this.id);
    this.picture = ctx;
    super.update(ctx);
    this.picture = undefined;
    if (!this.returning) return;
    // Already disarmed. Its last wisp of smoke draws back to the offering as it fades.
    const f = Math.min(1, ctx.dt / this.fadeLeft);
    for (const axis of ['x', 'y', 'z'] as const) this.pos[axis] += (this.returning[axis] - this.pos[axis]) * f;
    this.fadeLeft -= ctx.dt;
  }
  private fadeLeft: number = WISP.dissolve;
}

/** No squad, roster or alarm. The flock lock runs through contact; the next wisp then owes
 * its own WISP.charge.minWarning (one full second), even if it bids on that same step. */
export class CemeteryWisps implements WispFlock {
  readonly leadAim = WISP.charge.leadAim;
  readonly windup = WISP.charge.windup;
  private owner: number | null = null;
  private now = 0;
  private until = 0;
  free(): boolean { return this.owner === null; }
  claim(id: number): boolean {
    if (this.owner !== null && this.owner !== id) return false;
    this.owner = id;
    this.renew(id);
    return true;
  }
  /** Only a holder still updating can extend its lease. An adopted ghost cannot reclaim it. */
  renew(id: number): void { if (this.owner === id) this.until = this.now + 2; }
  release(id: number): void { if (this.owner === id) this.owner = null; }
  chargeFree(w: WanderingWisp): boolean {
    return this.free() && !!w.picture && inPicture(w.picture, { ...w.pos, y: w.pos.y + WISP.chest });
  }
  claimCharge(w: WispActor): void { this.claim(w.id); }
  releaseCharge(w: WispActor): void { this.release(w.id); }

  private readonly up = new Map<WanderingWisp, Vec3>();
  private adopted: WispActor[] = [];
  private readonly host: WispHost;
  private readonly shrines: Vec3[];
  private readonly x0: number;
  private readonly x1: number;
  private readonly z0: number;
  private readonly z1: number;
  private count = 0;
  private cursor = 0;
  private remaining = 0;
  private wait = 3;

  static forLevel(level: Level): CemeteryWisps | undefined {
    const boss = level.spawns.enemies.find(e => e.boss === 'hollowRonin');
    const fort = boss && level.forts.find(f => f.bossSpawnId === boss.id);
    if (!boss || !fort) return;
    const graves = cemeteryGraves(level);
    if (graves.length) return new CemeteryWisps(level, boss.id, fort.id, graves);
  }

  private constructor(level: Level, id: number, readonly fort: number, private readonly graves: Vec3[]) {
    // The outer rows, not the approach or the gate lane. All offerings are 1 m south of their stones.
    const xs = graves.map(p => p.x), zs = graves.map(p => p.z);
    this.x0 = Math.min(...xs) - 1.5; this.x1 = Math.max(...xs) + 1;
    this.z0 = Math.min(...zs) - 1.5; this.z1 = Math.max(...zs) + 2;
    this.shrines = level.checkpoints.filter(c => c.shrine && this.edge(c.pos) < 31 * 31).map(c => c.pos);
    this.host = {
      id, alive: () => true, wispSquad: () => null, wispQuiet: () => false, plannedCuts: () => [],
      wispInCourt: p => this.edge(p) === 0 && !this.quiet(p),
    };
  }

  private edge(p: Vec3): number {
    const x = Math.max(0, this.x0 - p.x, p.x - this.x1), z = Math.max(0, this.z0 - p.z, p.z - this.z1);
    return x * x + z * z;
  }

  private quiet(p: Vec3): boolean {
    return this.shrines.some(s => distXZ(s, p) < 20);
  }

  take(): WispActor[] {
    const live = [...this.up.keys()].filter(w => w.active());
    for (const w of live) this.release(w.id);
    this.up.clear();
    if (live.length) this.adopted = live;
    return live;
  }

  /** After the actor step, with that step's picture and the game's shrine and boss decisions. */
  step(ctx: SimContext, inFight: boolean, beaten: ReadonlySet<number>, rest: boolean): void {
    if (!byWorld.has(ctx.physics)) byWorld.set(ctx.physics, this);
    this.now = ctx.time + ctx.dt;
    if (this.owner !== null && this.now >= this.until) this.owner = null;
    const p = ctx.player;
    const reset = rest || !p?.alive();
    if (reset) { this.count = 0; this.wait = 3; }
    if (!this.up.size && (reset || inFight || this.count === 6)) return;
    const edge = p ? this.edge(p.pos) : Infinity;
    if (!this.up.size && edge > 0) return;
    const leave = reset || inFight || beaten.has(this.fort) || edge > 15 * 15 || !p || this.quiet(p.pos);
    for (const [w, grave] of this.up) {
      if (w.active() && leave) { w.returning = grave; w.dissolve(ctx); }
      if (!w.active()) this.up.delete(w);
    }
    if (leave || !p || edge || this.count === 6) return;
    this.wait -= ctx.dt;
    if (this.wait > 1e-9 || this.up.size === 2) return;
    // Scan at most eight stones in one tick. After an unsuccessful pass, wait before retrying.
    // An unseen visitor can leave the ring before combat. The coven still owns those two.
    if (this.adopted.length) {
      if (this.adopted.some(w => w.active())) return;
      this.adopted = [];
    }
    if (!this.remaining) this.remaining = this.graves.length;
    for (let i = 0; i < 8 && this.remaining; i++) {
      this.remaining--;
      const grave = this.graves[this.cursor];
      this.cursor = (this.cursor + 1) % this.graves.length;
      const d = distXZ(grave, p.pos);
      if (d < 8 || d > 16 || Math.abs(grave.y - p.pos.y) > 3 || this.quiet(grave)) continue;
      if (!inPicture(ctx, { ...grave, y: grave.y + 0.1 }) || !inPicture(ctx, { ...grave, y: grave.y + WISP.chest })) continue;
      if ([...this.up].some(([w, home]) => home === grave || distXZ(w.pos, grave) < 4)) continue;
      if (!ghostSpotOk(ctx, this.host, grave)) continue;
      this.remaining = 0;
      const w = new WanderingWisp(ctx.nextId(), this.host, grave, this, null, p.pos);
      this.up.set(w, grave);
      ctx.spawnActor(w);
      w.publishRise(ctx);
      this.wait = [14, 17, 12, 16, 15, 18][this.count++];
      return;
    }
    if (!this.remaining) this.wait = 0.25;
  }
}
