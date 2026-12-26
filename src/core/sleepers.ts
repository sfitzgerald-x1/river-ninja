import { ACTIVATION, type Actor, type GameEvents, type Level, type SimContext } from './contract';
import type { EventBus } from './events';
import type { Box3 } from './math';
import type { PhysicsWorld } from './physics';

/** How long a far sleeper may go unasked (Actor.sleepsOn), and how far off he must be for it. */
export const UNASKED = {
  /** steps: each is asked on every Nth, by the Sim's step count and his id, so that they do not all fall on one. */
  every: 8,
  /** m beyond ACTIVATION.dormant. More than the player gets in `every` steps, for a longer way in one step than `jump` asks everybody. */
  margin: 10,
  /** m in one step. */
  jump: 1,
  /** m on either axis: nobody who is awake is this near him. */
  beside: 6,
} as const;

/** What happens all the time and wakes nobody 130 m off. Every other event has everybody asked again. */
const HARMLESS: ReadonlySet<keyof GameEvents> = new Set<keyof GameEvents>(['footstep', 'jump', 'land', 'splash', 'wallContact', 'shake', 'timeScale', 'checkpoint', 'streak', 'groundTellLit', 'swipeWindow', 'inkSpill']);

type Spot = { x: number; z: number; r: number };

/**
 * WHO NEED NOT BE ASKED in this step whether he may sleep. canSleep looks through his group and his neighbours, for every sleeper on every step.
 * One who said yes far from the player, and whose class takes part (Actor.sleepsOn), is left alone for up to `every` steps, unless something
 * could have changed his answer: then everybody is asked in that same step. In doubt he is asked.
 */
export class Sleepers {
  private step = 0;
  /** something has happened since the last step began */
  private touched = true;
  /** everybody is asked in this step */
  private all = true;
  /** the last step on which he may go unasked */
  private readonly until = new WeakMap<Actor, number>();
  private readonly awake = new WeakSet<Actor>();
  private readonly groupAwakeAt = new Map<number, number>();
  /** what belongs to a group: posts, patrols, triggers, grounds. A group that has nothing here is asked on every step. */
  private readonly spots = new Map<number, Spot[]>();
  /** the lists it was made from: made again when people or a battle are entered later (the garden's seasons) */
  private readonly from: { enemies: unknown; count: number; battles: unknown; battleCount: number } = { enemies: null, count: -1, battles: null, battleCount: -1 };
  private readonly near = new Map<number, { step: number; near: boolean }>();
  private movers: Actor[] = [];
  private moversNow: Actor[] = [];
  private readonly was = { x: 0, y: 0, z: 0, alive: false, list: null as unknown, actors: -1, changes: -1, solids: -1, version: NaN };

  constructor(
    private readonly level: Level,
    private readonly physics: PhysicsWorld,
    events: EventBus<GameEvents>,
  ) {
    events.onAny((type) => {
      if (!HARMLESS.has(type)) this.touched = true;
    });
  }
  /** true: the places had to be entered again. */
  private enter(): boolean {
    const f = this.from, { enemies } = this.level.spawns, battles = this.level.battles, battleCount = battles?.length ?? 0;
    if (f.enemies === enemies && f.count === enemies.length && f.battles === battles && f.battleCount === battleCount) return false;
    Object.assign(f, { enemies, count: enemies.length, battles, battleCount });
    this.spots.clear();
    for (const e of enemies) {
      this.spot(e.groupId, e.pos.x, e.pos.z);
      for (const q of e.patrol ?? []) this.spot(e.groupId, q.x, q.z);
      if (e.ambush) this.spot(e.groupId, e.ambush.at.x, e.ambush.at.z, e.ambush.radius);
      if (e.ambush?.leash) this.ground(e.groupId, e.ambush.leash);
      if (e.guardBox) this.ground(e.groupId, e.guardBox);
    }
    for (const b of battles ?? []) for (const box of b.ground ?? []) this.ground(b.groupId, box);
    return true;
  }
  private spot(group: number, x: number, z: number, r = 0): void {
    const l = this.spots.get(group);
    if (l) l.push({ x, z, r });
    else this.spots.set(group, [{ x, z, r }]);
  }
  private ground(group: number, b: { min: Pick<Box3['min'], 'x' | 'z'>; max: Pick<Box3['max'], 'x' | 'z'> }): void {
    this.spot(group, (b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2, Math.hypot(b.max.x - b.min.x, b.max.z - b.min.z) / 2);
  }

  /** Once per step, before anybody is asked. `changes`: how often somebody has joined or left so far (one of each leaves the number as it was). */
  begin(player: Actor | null, actors: readonly Actor[], changes: number): void {
    const w = this.was, p = player?.pos, alive = !!player?.alive(), version = this.physics.dynamicVersion(), solids = this.physics.level.solids.length;
    this.step++;
    const entered = this.enter();
    this.all = entered || this.touched || !p || !alive || alive !== w.alive || version !== w.version || solids !== w.solids || actors !== w.list || actors.length !== w.actors || changes !== w.changes || Math.hypot(p.x - w.x, p.y - w.y, p.z - w.z) > UNASKED.jump;
    this.touched = false;
    if (p) {
      w.x = p.x;
      w.y = p.y;
      w.z = p.z;
    }
    w.alive = alive;
    w.version = version;
    w.solids = solids;
    w.list = actors;
    w.actors = actors.length;
    w.changes = changes;
    const m = this.movers;
    this.movers = this.moversNow;
    this.moversNow = m;
    m.length = 0;
  }

  /** He sleeps on, and nobody asks him in this step. */
  leaves(a: Actor, ctx: SimContext): boolean {
    if (this.all || this.touched || !a.sleepsOn) return false;
    if ((this.until.get(a) ?? -1) < this.step) return false;
    if ((this.groupAwakeAt.get(groupOf(a)!) ?? -Infinity) >= this.step - 1) return false;
    return a.sleepsOn(ctx);
  }

  /** What he said to canSleep in this step (undefined: he is never asked). */
  said(a: Actor, can: boolean | 'hold' | undefined, player: Actor): void {
    const group = groupOf(a);
    if (!can) {
      if (group !== undefined) this.groupAwakeAt.set(group, this.step);
      this.moversNow.push(a);
      if (!this.awake.has(a)) {
        this.awake.add(a); // (woken: whoever comes after him is asked in this step, the others in the next, as they would hear of it today)
        this.touched = true;
      }
    } else this.awake.delete(a);
    if (!a.sleepsOn) return;
    this.until.delete(a);
    const far = ACTIVATION.dormant + UNASKED.margin;
    if (can !== true || group === undefined || Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) <= far || this.hasSpotNear(group, player, far)) return;
    for (const m of this.movers) if (Math.abs(m.pos.x - a.pos.x) < UNASKED.beside && Math.abs(m.pos.z - a.pos.z) < UNASKED.beside) return;
    const { every } = UNASKED;
    this.until.set(a, this.step + every - 1 - ((this.step + a.id) % every));
  }
  private hasSpotNear(group: number, player: Actor, far: number): boolean {
    const spots = this.spots.get(group);
    if (!spots) return true; // (nothing is known of them: they are asked)
    let n = this.near.get(group);
    if (!n) this.near.set(group, (n = { step: -1, near: false }));
    if (n.step !== this.step) {
      n.step = this.step;
      n.near = spots.some((s) => Math.hypot(s.x - player.pos.x, s.z - player.pos.z) - s.r <= far);
    }
    return n.near;
  }
}

function groupOf(a: Actor): number | undefined {
  return (a as { groupId?: number }).groupId;
}
