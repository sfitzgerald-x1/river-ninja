// The battles of a level (shared/battle.ts), run by the game: one step() per sim step. It keeps each attempt's clock and says which
// group is to start over and which battle is won; taking the members out and spawning them fresh is the game's (then forgetSquad).
import type { Actor, Battle, BattleView, Level, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { battleOf, onGround, setBattleAsleep, setBattleWon } from '../shared/battle';
import { isBossActor } from '../shared/enemy';
import { WispCoven, type Escort } from '../wisp';
import { squadFor } from './squad';
// (imported by its own path, not through ./index: the wisps import that)

export const BATTLE = {
  /** s outside its ground, added up over one attempt (stepping back in gives none of it back), after which it is as it was. */
  outside: 10,
  /** s after a boss's fight is over before the battles wake. */
  wakeAfter: 3,
} as const;

type Member = Actor & { hp?(): number; maxHp?(): number; awareness?(): string };

export class Battles {
  private readonly runs: { spec: Battle; ids: ReadonlySet<number>; report: BattleView; coven: WispCoven | null; escorts: (Escort & { pos: Vec3; dead: boolean })[]; /** he died in this attempt: nobody wins it any more, until restart() */ lost: boolean }[];
  private physics: PhysicsWorld | null = null;
  private bossUntil = -Infinity;
  constructor(level: Level) {
    const groups = [...new Set(level.spawns.enemies.map((e) => e.groupId))];
    this.runs = groups.flatMap((groupId) => {
      const spec = battleOf(level, groupId);
      if (!spec) return [];
      const ids = level.spawns.enemies.filter((e) => e.groupId === groupId).map((e) => e.id), report: BattleView = { groupId: spec.groupId, state: 'waiting', outside: 0 };
      const ground = spec.ground;
      const coven = spec.wisps && ground
        ? new WispCoven({
          id: ids[0], // (whose they are: only that there is someone is ever read)
          battleGroup: spec.groupId,
          alive: () => report.state === 'fighting',
          wispQuiet: () => false,
          plannedCuts: () => [],
          wispInCourt: (p) => onGround(ground, p.x, p.z),
          wispSquad: () => (this.physics ? squadFor(this.physics, spec.groupId) : null),
        }, spec.wisps.from)
        : null;
      const escorts = ids.map((id) => ({ id, pos: { x: 0, y: 0, z: 0 }, dead: false, isDead(): boolean { return this.dead; } }));
      if (coven) report.wisps = { risen: 0, of: ids.length + 1 };
      return [{ spec, ids: new Set(ids), report, coven, escorts, lost: false }];
    });
  }

  /**
   * The groups to start over (`reset`) and those whose last member has just fallen (`won`).
   * A `reset` is NOT a rewind for heals: the game brings the members back and does not call combat's `forgetKills` for them. Within one
   * life of the world each member heals him at most once, however often its battle starts over; only a death or a reload clears that
   * (else he kills one with a finisher, steps out for ten seconds, and does it again).
   */
  step(ctx: SimContext): { reset: number[]; won: number[] } {
    const out = { reset: [] as number[], won: [] as number[] };
    this.physics = ctx.physics;
    // A BOSS'S FIGHT OUTRANKS A HEART BATTLE: while one is on, every battle not yet won sleeps. One he had begun starts over as it falls
    // asleep, so no half-fought battle waits behind the boss.
    if (ctx.actors.some((a) => isBossActor(a) && (a as Member).hp!() > 0 && a.bossInfo().engaged)) this.bossUntil = ctx.time + BATTLE.wakeAfter;
    const asleep = ctx.time < this.bossUntil - 1e-9;
    for (const { spec, report, coven } of this.runs) {
      if (!spec.ground || report.state === 'won' || asleep === (report.state === 'asleep')) continue;
      if (report.state === 'fighting') {
        coven?.end(ctx, true);
        out.reset.push(spec.groupId);
      }
      this.restart(spec.groupId);
      if (asleep) report.state = 'asleep';
      setBattleAsleep(ctx.physics, spec.groupId, asleep);
    }
    for (const run of this.runs) {
      const { spec, ids, report, coven, escorts } = run;
      if (report.state === 'won' || report.state === 'asleep') continue;
      const here = ctx.actors.filter((a): a is Member => ids.has(a.id));
      // (hp, not alive(): a white between two portals is there)
      const left = here.filter((a) => (a.hp ? a.hp() > 0 : a.alive()));
      if (!here.length && report.state === 'waiting') continue; // (not in the sim yet)
      if (report.state === 'waiting') {
        if (left.length === ids.size && !left.some((a) => a.awareness?.() === 'alert' || (a.hp && a.maxHp && a.hp() < a.maxHp()))) continue;
        report.state = 'fighting';
        coven?.arm(ctx.time);
      }
      for (const e of escorts) e.dead = !left.some((a) => a.id === e.id);
      // he has died: it is lost, also when the last one falls with him, until the game's rewind restarts it; its wisps go
      if (!ctx.player?.alive()) run.lost = true;
      if (run.lost) {
        coven?.end(ctx, true);
        continue;
      }
      if (coven) {
        coven.update(ctx, escorts, true);
        report.wisps!.risen = coven.risenNow();
      }
      if (!left.length && !coven?.pending(escorts)) {
        report.state = 'won';
        setBattleWon(ctx.physics, spec.groupId, true);
        out.won.push(spec.groupId);
        continue;
      }
      const p = ctx.player;
      if (!spec.ground || !p || !p.alive() || onGround(spec.ground, p.pos.x, p.pos.z)) continue;
      report.outside += ctx.dt;
      if (report.outside < BATTLE.outside - 1e-9) continue;
      coven?.end(ctx, true);
      this.restart(spec.groupId);
      out.reset.push(spec.groupId);
    }
    return out;
  }
  /** As before the first attempt (its reset; the game's own after a death). */
  restart(groupId: number): void {
    for (const r of this.runs) if (r.spec.groupId === groupId) {
      r.lost = false;
      Object.assign(r.report, { state: 'waiting', outside: 0 });
      if (r.report.wisps) r.report.wisps.risen = 0;
      r.coven?.forget();
    }
  }
  /** A saved run: this battle was won before. */
  setWon(world: PhysicsWorld, groupId: number): void {
    setBattleWon(world, groupId, true);
    for (const r of this.runs) if (r.spec.groupId === groupId) Object.assign(r.report, { state: 'won', outside: 0 }, r.report.wisps && { wisps: { risen: r.report.wisps.of, of: r.report.wisps.of } });
  }
  reports(): readonly Readonly<BattleView>[] {
    return this.runs.map((r) => r.report);
  }
}
