// The battles of a level (shared/battle.ts), run by the game: one step() per sim step. It keeps each attempt's clock and says which
// group is to start over and which battle is won; taking the members out and spawning them fresh is the game's (then forgetSquad).
import type { Actor, Battle, BattleView, Level, SimContext } from '../../core/contract';
import { boxCenter, type Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { battleOf, edgeBetween, onGround, setBattleAsleep, setBattleWon, setStandsBy, struckStandingBy } from '../shared/battle';
import { isBossActor } from '../shared/enemy';
import { inPicture } from '../shared/perception';
import { WispCoven, type Escort } from '../wisp';
import { squadFor } from './squad';
// (imported by its own path, not through ./index: the wisps import that)

export const BATTLE = {
  /** s outside its ground, added up over one attempt (stepping back in gives none of it back), after which it is as it was. */
  outside: 10,
  /** s after a boss's fight is over before the battles wake. */
  wakeAfter: 3,
  /** s from the blow, or the other's fall, that makes one who stands by join to the first thing he may begin. */
  joinAfter: 0.5,
  /** s a member may be gone without having fallen before the attempt starts over (the game then brings all of them back). */
  missing: 3,
  /** One from outside who fights on its ground keeps it from waking after a boss's fight: `s` at the longest, and only within `dy` m of the player's height. */
  visitor: { s: 60, dy: 4 },
} as const;

type Member = Actor & { hp?(): number; maxHp?(): number; awareness?(): string; notice?(ctx: SimContext, at: Vec3, reason: 'group'): void; rouse?(ctx: SimContext, at: Vec3): void; callOff?(ctx: SimContext): void };
/** He knows of the player now, also if he lies in wait (rouse: the red; the whites' `notice` springs their group itself). */
const tell = (ctx: SimContext, a: Member, at: Vec3): void => void (a.rouse ? a.rouse(ctx, at) : a.notice?.(ctx, at, 'group'));
interface Run {
  spec: Battle;
  ids: ReadonlySet<number>;
  report: BattleView;
  coven: WispCoven | null;
  escorts: (Escort & { pos: Vec3; dead: boolean })[];
  /** he died in this attempt: nobody wins it any more, until restart() */
  lost: boolean;
  /** sim time this attempt began */
  began: number;
  /** who still stands by in it (Battle.standBy) */
  standing: Set<number>;
  /** s one from outside has kept it from waking (BATTLE.visitor) */
  visited: number;
  /** who has really FALLEN in this attempt: SEEN DEAD here, hp 0, by whatever it was: the player's hand or throw, his fire, a kill zone, a
   *  fall out of the world. All of them leave a body, and the sim keeps the dead. Never concluded from a member's not being there. */
  fallen: Set<number>;
  /** Who has STOOD ALIVE in this attempt, the actor himself and not his id (old and fresh may be there together for a step): only he can fall in it. (A dead one still lying there from the attempt before, because the game has not
   *  brought him back yet, is no fallen of this one: Sol, e441bd46. So this runner needs nothing done between two of its steps.) */
  stood: Set<Actor>;
  /** (without a ground) his health as a NEW attempt found him: nobody is brought back for it, so an old wound is no new blow. Empty in the first attempt: there everybody came whole,
   *  and who is hurt in its very first step has been struck. `again`: this is not the first */
  had: Map<number, number>;
  again: boolean;
  /** s one has been GONE ALIVE: not in the sim, and not seen dead before */
  gone: number;
  /** those of them for whom it has started over already, until they are back; and how many there have ever been. A FAULT of the game wherever
   *  it is not 0: starting over is the net under it, not its cure. */
  away: Set<number>;
  everGone: number;
}

export class Battles {
  private readonly runs: Run[];
  private now = 0;
  private physics: PhysicsWorld | null = null;
  private bossUntil = -Infinity;
  /** BUILT FROM THE LEVEL AS LOADED, BEFORE A SAVE IS APPLIED TO IT (game/runSave.ts applySaveToLevel takes the dead out): the members are counted
   *  here, once. After it, a battle that is won would be missing from the list, its well with it, and one that is not would be won by its
   *  survivors alone. */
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
        }, spec.wisps.from, !!spec.opening)
        : null;
      const escorts = ids.map((id) => ({ id, pos: { x: 0, y: 0, z: 0 }, dead: false, isDead(): boolean { return this.dead; } }));
      if (coven) report.wisps = { risen: 0, of: ids.length + 1 };
      return [{ spec, ids: new Set(ids), report, coven, escorts, lost: false, began: -Infinity, standing: new Set<number>(), fallen: new Set<number>(), stood: new Set<Actor>(), had: new Map<number, number>(), again: false, visited: 0, gone: 0, away: new Set<number>(), everGone: 0 }];
    });
  }

  /**
   * The groups to start over (`reset`) and those whose last member has just fallen (`won`). `ctx` is the sim step's own, with its input:
   * who is in his view as a battle opens is read from the screen it publishes (fovY / aspect).
   * A `reset` is NOT a rewind for heals: the game brings the members back and does not call combat's `forgetKills` for them. Within one
   * life of the world each member heals him at most once, however often its battle starts over; only a death or a reload clears that
   * (else he kills one with a finisher, steps out for ten seconds, and does it again).
   */
  step(ctx: SimContext): { reset: number[]; won: number[] } {
    const out = { reset: [] as number[], won: [] as number[] };
    this.physics = ctx.physics;
    this.now = ctx.time;
    // A BOSS'S FIGHT OUTRANKS A HEART BATTLE: while one is on, every battle not yet won sleeps. One he had begun starts over as it falls
    // asleep, so no half-fought battle waits behind the boss.
    if (ctx.actors.some((a) => isBossActor(a) && (a as Member).hp!() > 0 && a.bossInfo().engaged)) this.bossUntil = ctx.time + BATTLE.wakeAfter;
    const asleep = ctx.time < this.bossUntil - 1e-9;
    for (const run of this.runs) {
      const { spec, report, coven } = run;
      if (report.state === 'won' || asleep === (report.state === 'asleep')) continue;
      // (it does not wake under somebody from outside who fights on its ground: he followed the player there while it slept, and from that step on he would
      // stand beside him blind and not to be hurt, until he goes home. The ronin coder, f7e88f27)
      if (!asleep && spec.ground && run.visited < BATTLE.visitor.s && this.visited(ctx, run)) {
        run.visited += ctx.dt; // (never without end: Sol on 1f1c00bf)
        continue;
      }
      run.visited = 0;
      if (this.over(ctx, run)) continue; // (the last one fell in this very step: it is won below, not put to sleep)
      // (also one not begun yet of which somebody has fallen or is hurt in this step: restart() forgets who has fallen, and nobody would bring
      // him back. The battle would then miss him as one who left alive; the game shell's reader, bb528631)
      const touched = report.state === 'fighting' || ctx.actors.some((a) => run.ids.has(a.id) && ((m: Member) => (m.hp ? m.hp() <= 0 || (!!m.maxHp && m.hp() < m.maxHp()) : !m.alive()))(a as Member));
      if (report.state === 'fighting') coven?.end(ctx, true);
      // (ONE WITHOUT A GROUND SLEEPS TOO, the Lead ed9a51b7: else its members would fight on in the middle of a boss's fight. But nobody is brought back for it: its fallen stay
      // down, its wounded stay wounded, and whoever is left loses sight of him and goes home)
      if (touched && spec.ground) out.reset.push(spec.groupId);
      // (an open warning is over in this very step and the turn free, as where the game takes all of them out to put them back. A shuriken in
      // the air still lands, as everywhere: with a ground it goes too, but only because its thrower is taken out, the Lead 4593d117)
      if (asleep && !spec.ground) for (const a of ctx.actors) if (run.ids.has(a.id)) (a as Member).callOff?.(ctx);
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
      for (const a of here) if (!left.includes(a) && run.stood.has(a)) {
        run.fallen.add(a.id);
        run.away.delete(a.id);
      }
      for (const a of left) {
        run.stood.add(a);
        run.fallen.delete(a.id); // (brought back: one who lives has not fallen, whatever else lies there under his id)
        run.away.delete(a.id);
      }
      // (WITHOUT A GROUND it is only a turn they share: nobody is ever brought back for it, and whoever is not there, dead in the save or gone, has fallen)
      if (!spec.ground) for (const id of ids) if (!left.some((a) => a.id === id)) run.fallen.add(id);
      // ONE IS GONE WITHOUT HAVING FALLEN (or not in the sim yet): the battle neither begins nor is won for it; it starts over after a while, and
      // the game brings him back with the others. So the well neither opens for nothing nor stays shut for good.
      if ([...ids].every((id) => run.fallen.has(id) || left.some((a) => a.id === id))) run.gone = 0;
      else {
        const he = ctx.player, near = !!he?.alive() && !!spec.ground && onGround(spec.ground, he.pos.x, he.pos.z);
        if ((near || report.state === 'fighting') && !run.lost) run.gone += ctx.dt;
        if (run.gone >= BATTLE.missing - 1e-9) {
          for (const id of ids) if (!run.fallen.has(id) && !run.away.has(id) && !left.some((a) => a.id === id)) {
            run.away.add(id);
            run.everGone++;
          }
          coven?.end(ctx, true);
          this.restart(spec.groupId);
          out.reset.push(spec.groupId);
          continue;
        }
        if (report.state === 'waiting') continue;
      }
      if (report.state === 'waiting') {
        const fell = spec.ground ? left.length !== ids.size : here.some((a) => !left.includes(a) && run.stood.has(a));
        if (!spec.ground && run.again) for (const a of left) if (a.hp && !run.had.has(a.id)) run.had.set(a.id, a.hp());
        const struck = fell || left.some((a) => this.hurt(run, a));
        if (!struck && !left.some((a) => a.awareness?.() === 'alert')) continue;
        report.state = 'fighting';
        coven?.arm(ctx.time);
        // HIS FIRST BLOW BEGINS IT FOR ALL OF THEM, in this very step (the Lead, ccbc86c6): else he takes them from behind one after another, as long as each
        // looks away. They know of him, also of one who threw and has stepped out; nobody warns for a moment. (Without a ground they may stand far apart.)
        if (struck && spec.ground && ctx.player) for (const a of left) {
          squadFor(ctx.physics, spec.groupId).turn?.hold(a.id, ctx.time + BATTLE.joinAfter);
          if (a.awareness?.() !== 'alert') tell(ctx, a, { ...ctx.player.pos });
        }
        this.begin(ctx, run, left);
      }
      for (const e of escorts) e.dead = run.fallen.has(e.id);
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
      if (spec.standBy || spec.opening) this.rules(ctx, run, left);
      if (run.fallen.size === ids.size && !coven?.pending(escorts)) {
        report.state = 'won';
        setBattleWon(ctx.physics, spec.groupId, true);
        this.dismiss(ctx.physics, run);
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
  /** Is one who is no member, and not at rest, on its ground? */
  private visited(ctx: SimContext, run: Run): boolean {
    return ctx.actors.some((a) => a !== ctx.player && a.faction === 'enemy' && a.alive() && !run.ids.has(a.id) && ((a as Member).awareness?.() ?? 'unaware') !== 'unaware'
      && onGround(run.spec.ground!, a.pos.x, a.pos.z) && Math.abs(a.pos.y - (ctx.player ?? a).pos.y) <= BATTLE.visitor.dy);
  }
  /** Is it won with this step: he lives, all of them have fallen in this attempt, and no wisp is here or still to rise for one of them? */
  private over(ctx: SimContext, run: Run): boolean {
    // (also one still waiting: a throw from out of their sight may fell its only member before it has begun. With wisps one is always still to rise then)
    if (run.report.state === 'waiting' ? run.coven : run.report.state !== 'fighting') return false;
    if (run.lost || !ctx.player?.alive()) return false;
    for (const id of run.ids) {
      const his = ctx.actors.filter((a): a is Member => a.id === id);
      if (his.some((a) => (a.hp ? a.hp() > 0 : a.alive())) || !(run.fallen.has(id) || his.some((a) => run.stood.has(a)))) return false;
    }
    for (const e of run.escorts) e.dead = true;
    return !run.coven?.pending(run.escorts);
  }
  /** Has he been hurt IN THIS ATTEMPT? Asked wherever a wound counts (it begins, who stands by, who is first): without a ground he may bring an old one, which is no blow (Sol on 3b66d04f). */
  private hurt(run: Run, a: Member): boolean {
    return !!a.hp && !!a.maxHp && a.hp() < (run.had.get(a.id) ?? a.maxHp());
  }
  /** An attempt begins: who stands by, and how it opens. One of them already hurt has been attacked: he stands by no more, nor is he first. */
  private begin(ctx: SimContext, run: Run, left: readonly Member[]): void {
    const { standBy, opening } = run.spec;
    run.began = ctx.time;
    if (!standBy && !opening) return;
    const turn = squadFor(ctx.physics, run.spec.groupId).turn;
    const whole = (id: number) => left.some((a) => a.id === id && !this.hurt(run, a));
    for (const { id } of standBy ?? []) {
      const stands = whole(id);
      setStandsBy(ctx.physics, id, stands);
      if (stands) run.standing.add(id);
      turn?.hold(id, stands ? Infinity : ctx.time + BATTLE.joinAfter);
    }
    if (!opening) return;
    turn?.open(ctx.time, opening);
    if (opening.first !== undefined && !whole(opening.first)) turn?.passFirst();
  }
  /** Each step of it: who joins now, and, as it opens, whom the player sees. */
  private rules(ctx: SimContext, run: Run, left: readonly Member[]): void {
    const { standBy, opening } = run.spec, turn = squadFor(ctx.physics, run.spec.groupId).turn, lives = (id: number) => left.some((a) => a.id === id);
    const join = (id: number, struck: number | null, at: number): void => {
      run.standing.delete(id);
      if (struck === null) setStandsBy(ctx.physics, id, false); // (struck: the mark stays, it turns the rest of that step)
      turn?.hold(id, at + BATTLE.joinAfter);
      // (he may not have noticed the player yet: whoever joins knows of him)
      const he = left.find((a) => a.id === id);
      if (he && ctx.player && he.awareness?.() !== 'alert' && !edgeBetween(ctx, he, ctx.player)) tell(ctx, he, { ...ctx.player.pos });
    };
    for (const { id, fallen } of standBy ?? []) {
      if (!run.standing.has(id)) continue;
      const struck = struckStandingBy(ctx.physics, id), enough = [...run.fallen].filter((k) => k !== id).length >= fallen;
      if (struck !== null || enough) join(id, struck, struck === null || enough ? ctx.time : struck);
    }
    // (when all who are due have joined and everyone alive still stands by: ONE of them joins, or nobody would fight)
    if (left.length && left.every((a) => run.standing.has(a.id))) join(standBy!.find((b) => lives(b.id))!.id, null, ctx.time);
    const p = ctx.player;
    if (!opening || !turn || !p) return;
    if (opening.first !== undefined && !lives(opening.first)) turn.passFirst();
    if (ctx.time > run.began + opening.alone) return;
    const seen = new Set<number>();
    for (const a of [...left, ...(run.coven?.active() ?? [])]) if (inPicture(ctx, boxCenter(a.bounds()))) seen.add(a.id);
    turn.look(seen);
  }
  /** Nobody of this battle stands by. */
  private dismiss(world: PhysicsWorld, run: Run): void {
    for (const { id } of run.spec.standBy ?? []) setStandsBy(world, id, false);
    run.standing.clear();
  }
  /** CharacterView.mourning of this actor (Battle.opening.mourning): 1 until his battle begins, evenly down to 0 over its quiet; undefined:
   *  he is no member of such a battle. */
  mourning(id: number): number | undefined {
    const r = this.runs.find((q) => q.spec.opening?.mourning && q.ids.has(id));
    if (!r) return undefined;
    if (r.report.state === 'waiting' || r.report.state === 'asleep') return 1;
    const quiet = r.spec.opening!.quiet;
    return r.report.state === 'won' || quiet <= 0 ? 0 : Math.max(0, 1 - (this.now - r.began) / quiet);
  }
  /** As before the first attempt (its reset; the game's own after a death). One with a ground that is won stays won: this does nothing to it.
   *  One without a ground begins anew also then: nothing of it is saved, and its members may stand again after a death. */
  restart(groupId: number): void {
    for (const r of this.runs) if (r.spec.groupId === groupId && (r.report.state !== 'won' || !r.spec.ground)) {
      if (this.physics) setBattleAsleep(this.physics, groupId, false); // (a boss still in his fight puts it to sleep again on the next step)
      r.lost = false;
      r.fallen.clear();
      r.stood.clear();
      r.had.clear();
      r.again = true;
      r.gone = 0;
      Object.assign(r.report, { state: 'waiting', outside: 0 });
      if (r.report.wisps) r.report.wisps.risen = 0;
      r.coven?.forget();
      if (this.physics) this.dismiss(this.physics, r);
    }
  }
  /** A saved run: this battle was won before. */
  setWon(world: PhysicsWorld, groupId: number): void {
    setBattleWon(world, groupId, true);
    for (const r of this.runs) if (r.spec.groupId === groupId) {
      Object.assign(r.report, { state: 'won', outside: 0 }, r.report.wisps && { wisps: { risen: r.report.wisps.of, of: r.report.wisps.of } });
      this.dismiss(world, r);
    }
  }
  /** Members gone alive (see Run.gone), per battle. `now` > 0: this battle cannot be fought at the moment. It holds nobody: he may walk off its
   *  ground as ever, and it is asked for again only while he is on it. `ever` > 0: a fault to look into. */
  missing(): { groupId: number; now: number; ever: number }[] {
    return this.runs.map((r) => ({ groupId: r.spec.groupId, now: r.away.size, ever: r.everGone }));
  }
  reports(): readonly Readonly<BattleView>[] {
    return this.runs.map((r) => r.report);
  }
}
