// THE GARDEN: acts with their companies, the entrance, the ring of four and the two lanes (battle.ts `Garden`, holdEntrance, releaseEntrance; shared/turn.ts `lanes`, `stage`,
// `farShare`, `pause`). Where only the runner's clocks are in question the people are stand-ins that live, bleed and fall as they are told; the ring, the keepers who wait, the
// break-off, and acts 1 and 3 are the real classes. (Acts 2 and 4 are stand-ins only: bandits and wisps have no part of their own in a battle in acts yet.)
import { describe, expect, it } from 'vitest';
import { fanRun, tideFan } from './tideFan';
import type { Actor, Battle, EnemySpawn, Level, NinjaClass, SimContext } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { angleDiff, box3, distXZ, Rng, yawOf, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import type { ArcherActor } from '../archer';
import { arena } from '../archer/testkit';
import { BERSERKER } from '../berserker/tuning';
import { createCombatKit } from '../combat';
import { onBridgeTogether, setBattleAsleep, arrivedInAct, battleOf, battleProblems, inArena, edgeBetween, heldGround, hitCrossesEdge, onActiveGround, onGround, standsBy, wrongSide, type BattlePassageV2, type BattleWithParts, type GardenActV2, type GardenBattleV2 } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import { arriveOnCap } from '../shared/kinematics';
import { inFrame, inPicture } from '../shared/perception';
import { SharedTurn, TURN, type TurnOpening, type TurnSpec } from '../shared/turn';
import { NINJA } from '../shared/tuning';
import { WANDERER } from '../wanderer/tuning';
import { createWraith } from '../wisp';
import { BATTLE, Battles, cutOffFor, GARDEN, gardenProblems, type ArrivalCall, type BattleStep, type BattleWithPassage, type EntranceCall, type GardenAct, type Member } from './battle';
import type { GardenActV3, HidePlace, HideSignCall } from './battle';
import { FODDER_HP, NinjaActor } from './ninja';
import { BanditActor } from '../bandit/bandit';
import { squadFor } from './squad';
import { WallWave } from './wallWave';
import { slashReach } from './tactics';
import { at, flatLevel, setup, setupReal, solid, spawn, zone, type World } from './testkit';

const PI = Math.PI, G = 90, K2 = 9002, K3 = 9003, K4 = 9004;
const TOWER = [9005, 9006, 9007], CASTER = 9036;
const ids = (from: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + i);
/** Who comes down the walls in each act, and who comes otherwise: act 2 four bandits, the lieutenant and two archers; act 3 the sorcerer; act 4 three wisps. */
const WALL: readonly number[][] = [[], ids(9010, GARDEN.act1WaveSize), [], ids(9030, 6), ids(9040, 4)];
const OTHER: readonly number[][] = [[], [], ids(9020, 7), [CASTER], ids(9044, 3)];
const roster = (act: number): number[] => [...WALL[act], ...OTHER[act]];
const GROUND = [box3(-20, 0, 0, 20, 0, 40)];
const garden = (): Battle => {
  const acts: GardenAct[] = [{}, { keeper: K2, company: OTHER[2] }, { keeper: K3, company: OTHER[3], caster: CASTER }, { keeper: K4, company: OTHER[4] }];
  return {
    groupId: G, gap: 0.4, ground: GROUND, pressing: { max: GARDEN.maxPressing, within: GARDEN.pressWithin },
    acts, waves: [1, 2, 3, 4].map((k) => ({ ids: [...WALL[k]] })), lanes: { far: [...TOWER, 9025, 9026, CASTER, K4] },
  };
};
const levelOf = (b: Battle, enemies: EnemySpawn[], solids: Level['solids'] = []): Level => {
  const l = flatLevel(solids);
  return { ...l, battles: [b as Battle], spawns: { ...l.spawns, enemies } };
};
const sorted = (a: Iterable<number>): number[] => [...a].sort((p, q) => p - q);

interface Man { id: number; hp: number; actor: Actor; off: number }
const man = (id: number, x: number, z: number): Man => {
  const m = { id, hp: 100, off: 0 } as Man;
  m.actor = {
    id, kind: 'ninja', faction: 'enemy', groupId: G, pos: at(x, 0, z), vel: at(0, 0, 0), yaw: 0, alive: () => m.hp > 0, hp: () => m.hp, maxHp: () => 100, awareness: () => 'alert', callOff: () => void m.off++,
    bounds: () => box3(x - 0.4, 0, z - 0.4, x + 0.4, 1.8, z + 0.4), receiveHit: () => ({ applied: false, damage: 0, killed: false }), update: () => {},
  } as unknown as Actor;
  return m;
};
/** The real runner over stand-ins. `climb`: s anybody takes from his call to the floor. Whoever is told to leave is gone in the next step. */
class Play {
  readonly keepers = [K2, K3, K4];
  readonly posts: readonly [number, number, number][] = [...this.keepers.map((id, i): [number, number, number] => [id, i * 4 - 4, 34]), ...TOWER.map((id, i): [number, number, number] => [id, i * 4 - 4, 38])];
  readonly men = new Map<number, Man>(this.posts.map(([id, x, z]) => [id, man(id, x, z)]));
  readonly calls: { wave: number; ids: readonly number[]; t: number }[] = [];
  readonly arrivals: ArrivalCall[] = [];
  readonly entrances: (EntranceCall & { t: number })[] = [];
  readonly offs: number[][] = [];
  readonly w: ReturnType<typeof setup>;
  readonly b: Battles;
  t = 0;
  resets = 0;
  most = { pair: 0, keepers: 0, floor: 0 };
  won: BattleStep | null = null;
  private coming: { id: number; t: number }[] = [];
  constructor(readonly climb = 0.5, solids: Level['solids'] = [], more: Partial<BattleWithParts> = {}) {
    this.w = setup([], at(0, 0, -3), levelOf({ ...garden(), ...more }, this.posts.map(([id, x, z]) => spawn(id, at(x, 0, z), PI, { groupId: G })), solids));
    this.b = new Battles(this.w.sim.level);
  }
  enter(): void {
    Object.assign(this.w.player.pos, { x: 0, y: 0, z: 10 });
  }
  ctx() {
    return { ...this.w.ctx(), time: this.t, dt: FIXED_DT, actors: [this.w.player, ...[...this.men.values()].map((m) => m.actor)] };
  }
  step(): BattleStep {
    for (const q of this.coming.filter((r) => r.t <= this.t)) this.men.set(q.id, man(q.id, (q.id % 10) * 2 - 5, 20));
    this.coming = this.coming.filter((r) => r.t > this.t);
    const out = this.b.step(this.ctx());
    for (const c of out.waves ?? []) this.calls.push({ wave: c.wave, ids: c.ids, t: this.t });
    this.arrivals.push(...(out.arrivals ?? []));
    this.entrances.push(...(out.entrance ?? []).map((e) => ({ ...e, t: this.t })));
    for (const c of [...(out.waves ?? []), ...(out.arrivals ?? [])]) for (const id of c.ids) this.coming.push({ id, t: this.t + this.climb });
    if (this.state() === 'fighting') {
      const kept = this.keepers.filter((id) => this.fights(id)).length;
      this.most.pair = Math.max(this.most.pair, ...(out.waves ?? []).map((c) => c.ids.length), 0);
      this.most.keepers = Math.max(this.most.keepers, kept);
      this.most.floor = Math.max(this.most.floor, this.company().length + this.coming.length + kept);
    }
    for (const { ids: gone } of out.breakOff ?? []) {
      this.offs.push(gone);
      for (const id of gone) this.men.delete(id);
      this.coming = this.coming.filter((q) => !gone.includes(q.id));
    }
    this.resets += out.reset.length;
    if (out.won.length) this.won = out;
    this.t += FIXED_DT;
    return out;
  }
  run(secs: number): void {
    for (let i = 0; i < Math.round(secs / FIXED_DT); i++) this.step();
  }
  /** s until `ok`, looked at after each step; Infinity: not within `max`. */
  until(ok: () => boolean, max: number): number {
    const from = this.t;
    while (this.t - from < max) {
      this.step();
      if (ok()) return this.t - from;
    }
    return Infinity;
  }
  state(): string {
    return this.b.reports()[0].state;
  }
  fights(id: number): boolean {
    return (this.men.get(id)?.hp ?? 0) > 0 && !standsBy(this.w.sim.physics, { id });
  }
  hp(id: number, hp: number): void {
    this.men.get(id)!.hp = hp;
  }
  /** Who is up of the acts' companies. */
  company(): number[] {
    return [...this.men.values()].filter((m) => m.hp > 0 && !this.keepers.includes(m.id) && !TOWER.includes(m.id)).map((m) => m.id);
  }
  /** They fall until `n` of the companies are up. */
  leave(n: number): void {
    const up = this.company();
    for (const id of up.slice(0, Math.max(0, up.length - n))) this.hp(id, 0);
  }
  /** Which acts' walls have been called. */
  waves(): number[] {
    return [...new Set(this.calls.map((c) => c.wave))];
  }
  /** Into act `n`, nobody left of those before it, and the companies on their way for `secs`. */
  to(n: number, secs = 0): this {
    this.enter();
    this.run(this.climb * 2 + 1);
    this.leave(0);
    this.step();
    for (let k = 2; k < n; k++) {
      this.hp(this.keepers[k - 2], 0);
      this.until(() => this.entrances.at(-1)!.act === k + 1, 5);
    }
    this.run(secs);
    return this;
  }
}
const TICKS = 3 * FIXED_DT;

describe('acts and companies', () => {
  it('nothing before he steps on the floor; then act 1 and its first pair in the same step, and every keeper waits', () => {
    // GUARDS battle.ts step(): `garden ? ... this.on(run, ctx.player.pos) : this.meets(...)`; Garden.step: `if (this.act === 0) this.open(...)`
    const p = new Play();
    p.run(2);
    expect([p.state(), p.waves()]).toEqual(['waiting', []]);
    p.enter();
    p.step();
    expect([p.state(), p.calls.map((c) => c.ids), p.entrances]).toEqual(['fighting', [WALL[1].slice(0, GARDEN.waveStep)], []]);
    expect(p.keepers.filter((id) => p.fights(id))).toEqual([]);
    expect(TOWER.every((id) => p.fights(id)), 'the archers on the tower shoot from the start').toBe(true);
  });
  it('the whole of it: act 2 with one of act 1 left; each keeper falls with his company, and 4 s later the next enters', () => {
    const p = new Play();
    p.enter();
    p.run(3);
    expect(sorted(p.company())).toEqual(WALL[1]);
    p.leave(GARDEN.act2AtReds + 1);
    p.run(1);
    // GUARDS Garden.step: `<= GARDEN.act2AtReds`
    expect(p.fights(K2), 'two left').toBe(false);
    p.leave(GARDEN.act2AtReds);
    const last = p.company()[0];
    p.step();
    expect([p.fights(K2), p.entrances.map(({ groupId, act, keeper }) => ({ groupId, act, keeper }))], 'one left').toEqual([true, [{ groupId: G, act: 2, keeper: K2 }]]);
    p.hp(last, 0);
    for (const [act, keeper, next] of [[2, K2, K3], [3, K3, K4], [4, K4, null]] as const) {
      p.run(4);
      expect(sorted(p.company()), `act ${act}`).toEqual(roster(act));
      const out = (p.hp(keeper, 0), p.step());
      if (next === null) {
        // GUARDS Garden.done and Garden.finish (the archers on the tower too)
        expect([p.state(), out.won, out.breakOff?.map((o) => sorted(o.ids))]).toEqual(['won', [G], [sorted([...TOWER, ...roster(act)])]]);
        break;
      }
      // GUARDS Garden.disband
      expect(out.breakOff?.map((o) => sorted(o.ids)), `act ${act}`).toEqual([roster(act)]);
      expect(p.fights(next)).toBe(false);
      // GUARDS Garden.step: `this.fellT >= GARDEN.actGapSec`
      const gap = p.until(() => p.fights(next), 10);
      expect(gap).toBeGreaterThan(GARDEN.actGapSec - TICKS);
      expect(gap).toBeLessThan(GARDEN.actGapSec + TICKS);
      expect(p.entrances.at(-1)).toMatchObject({ act: act + 1, keeper: next });
    }
    // GUARDS Garden.step: the `this.wait(...)` of every keeper whose act has not come; Garden.expects (whoever leaves is not missed)
    expect(p.most).toMatchObject({ pair: GARDEN.waveStep, keepers: 1 });
    expect([p.waves(), [...new Set(p.arrivals.map((a) => a.act))], p.resets]).toEqual([[1, 3, 4], [2, 3, 4], 0]);
    expect(p.arrivals.find((a) => a.act === 3)).toEqual({ groupId: G, act: 3, ids: [CASTER], caster: CASTER });
  });
  it('act 1 untouched: act 2 opens after 40 s', () => {
    // GUARDS Garden.step: `this.actT >= GARDEN.act1FallbackSec`
    const p = new Play();
    p.enter();
    const s = p.until(() => p.fights(K2), 60);
    expect(s).toBeGreaterThan(GARDEN.act1FallbackSec - TICKS);
    expect(s).toBeLessThan(GARDEN.act1FallbackSec + TICKS);
  });
  it('a keeper at half his health brings nobody', () => {
    const p = new Play().to(3, 5), n = p.calls.length;
    p.hp(K3, 40);
    p.leave(1);
    p.run(12);
    expect([p.calls.length, p.arrivals.length]).toEqual([n, 2]);
  });
  it('a keeper falls while his company is still on the wall: who was called is let go, the rest never comes, and nobody is missed', () => {
    // GUARDS Garden.leave: `this.wall.filter`, `!!a || this.called.has(id)`; Garden.expects
    const p = new Play(2).to(3), n = p.calls.length;
    p.step();
    p.hp(K3, 0);
    p.step();
    expect(p.offs.at(-1)!.length).toBe(GARDEN.waveStep + 1);
    expect(p.offs.at(-1)).toEqual([...WALL[3].slice(0, GARDEN.waveStep), CASTER]);
    p.run(8);
    expect(p.calls.slice(n).every((c) => c.wave === 4)).toBe(true);
    expect([p.fights(K4), p.resets]).toEqual([true, 0]);
  });
  it('at most eight on the floor with the keeper: whoever finds no place comes as one falls', () => {
    // GUARDS Garden.call: `room`
    const p = new Play();
    p.enter();
    p.run(3);
    p.leave(1);
    p.run(5);
    const left = p.company().filter((id) => WALL[1].includes(id));
    expect([left.length, p.company().length]).toEqual([1, GARDEN.floorRedsCap - 1]);
    expect(p.arrivals.map((a) => a.ids)).toEqual([OTHER[2].slice(0, 6)]);
    p.hp(left[0], 0);
    p.run(1);
    expect(p.arrivals.map((a) => a.ids)).toEqual([OTHER[2].slice(0, 6), OTHER[2].slice(6)]);
    p.hp(K2, 0);
    p.run(GARDEN.actGapSec + 6);
    expect(sorted(p.company())).toEqual(roster(3));
    p.hp(K3, 0);
    p.run(GARDEN.actGapSec + 6);
    expect(sorted(p.company())).toEqual(roster(4));
    expect(p.most.floor).toBe(GARDEN.floorRedsCap);
    expect(p.most.pair).toBe(GARDEN.waveStep);
  });
  it('a pair waits until the last is over the wall', () => {
    // GUARDS Garden.call: `!coming.some(...)`
    const climb = 2, p = new Play(climb).to(3, 8), down = p.calls.filter((c) => c.wave === 3);
    expect(down.length).toBe(3);
    for (let i = 1; i < down.length; i++) expect(down[i].t - down[i - 1].t).toBeGreaterThan(climb - TICKS);
  });
  it('people who never come hold nothing up for good', () => {
    // GUARDS Garden.coming: `GARDEN.arriveSec`
    const p = new Play(Infinity);
    p.enter();
    const s = p.until(() => p.fights(K2), 60), pairs = GARDEN.act1WaveSize / GARDEN.waveStep;
    expect(s).toBeGreaterThan(GARDEN.arriveSec * pairs - TICKS);
    expect(s).toBeLessThan(GARDEN.arriveSec * pairs + 2 * TICKS);
    expect(p.resets).toBe(0);
  });
  it('ten seconds outside: it starts over from act 1', () => {
    // GUARDS battle.ts restart(): `r.garden?.reset(...)`
    const p = new Play().to(2, 2);
    Object.assign(p.w.player.pos, { z: -5 });
    expect(p.until(() => p.resets > 0, 15)).toBeLessThan(10 + TICKS);
    for (const id of p.company()) p.men.delete(id); // (the game takes the companies out and puts the keepers back)
    p.calls.length = 0;
    p.enter();
    p.step();
    expect([p.waves(), p.fights(K2)]).toEqual([[1], false]);
  });
  it('the level check: a sound one passes; the size of act 1, the floor, one place each, the caster', () => {
    // GUARDS gardenProblems
    const g = garden(), acts = g.acts as GardenAct[];
    expect(gardenProblems(g)).toEqual([]);
    expect(gardenProblems({ groupId: 1, gap: 0.4 })).toEqual([]);
    const problems = (b: Partial<Battle>) => gardenProblems({ ...g, ...b }).length;
    expect(problems({ waves: [{ ids: WALL[1].slice(1) }] })).toBe(1);
    expect(problems({ waves: [{ ids: WALL[1] }, { ids: WALL[1].slice(0, 0) }, { ids: [...WALL[3].slice(1), WALL[1][0]] }] })).toBe(1);
    expect(problems({ acts: [{}, {}, { keeper: K3 }, { keeper: K4 }] })).toBe(1);
    const nine: GardenAct[] = acts.map((a, i) => (i === 1 ? { ...a, company: [...OTHER[2], 9099] } : a));
    expect(problems({ acts: nine })).toBe(1);
    expect(problems({ lanes: { far: TOWER } })).toBe(1);
  });
  it('the acts add up to the design', () => {
    const { act2, act3, act4 } = GARDEN, sum = (o: object) => Object.values(o).reduce((a: number, b: number) => a + b, 0);
    expect([GARDEN.act1WaveSize, sum(act2), sum(act3), sum(act4), GARDEN.towerArchers]).toEqual([4, 7, 7, 7, 3]);
    expect([1, 2, 3, 4].map((k) => roster(k).length)).toEqual([4, 7, 7, 7]);
  });
});

// ------------------------------------------------------------------------------------------------ the entrance
describe('the entrance', () => {
  it('its clocks stand: neither the 10 s outside nor act 1\'s 40 s run on', () => {
    // GUARDS battle.ts step(): `if (run.held) {... continue; }`
    const p = new Play();
    p.enter();
    p.run(10);
    p.b.holdEntrance(p.ctx(), G);
    Object.assign(p.w.player.pos, { z: -5 });
    p.run(45);
    expect([p.resets, p.state(), p.fights(K2), p.b.reports()[0].outside]).toEqual([0, 'fighting', false, 0]);
    p.enter();
    p.b.releaseEntrance(p.ctx(), G);
    const s = p.until(() => p.fights(K2), 60);
    expect(s).toBeGreaterThan(GARDEN.act1FallbackSec - 10 - TICKS);
    expect(s).toBeLessThan(GARDEN.act1FallbackSec - 10 + TICKS);
  });
  it('everybody is called off once and stands by, nobody\'s blow reaches the player; afterwards it is as before, and the next keeper still waits', () => {
    // GUARDS battle.ts freeze() and holdEntrance(): `shut`, `unshield`
    const p = new Play().to(2, 3), he = p.w.player, up = [K2, ...TOWER, ...roster(2)], own = he.receiveHit;
    const blow = (id: number) => deliverHit(p.ctx(), he, makeHit({ id, pos: at(0, 0, 12) }, he, { kind: 'enemySlash', damage: 1, knockback: 0 })).applied;
    p.b.holdEntrance(p.ctx(), G);
    p.b.holdEntrance(p.ctx(), G);
    p.run(1);
    expect(up.map((id) => p.men.get(id)!.off)).toEqual(up.map(() => 1));
    expect(up.filter((id) => p.fights(id))).toEqual([]);
    expect(up.some(blow)).toBe(false);
    let skipped = 0;
    (p.men.get(K2)!.actor as Member).skipEnter = () => void skipped++;
    p.b.releaseEntrance(p.ctx(), G);
    p.b.releaseEntrance(p.ctx(), G);
    expect([skipped, he.receiveHit === own, up.every((id) => p.fights(id)), p.fights(K3), p.fights(K4)]).toEqual([1, true, true, false, false]);
    expect(blow(K2)).toBe(true);
  });
  it('his death or a new attempt ends it too', () => {
    // GUARDS battle.ts dismiss(): `this.thaw(...)`
    const p = new Play().to(2, 3), own = p.w.player.receiveHit;
    p.b.holdEntrance(p.ctx(), G);
    p.b.restart(G);
    expect([p.w.player.receiveHit === own, p.state(), p.fights(K2)]).toEqual([true, 'waiting', true]);
  });
  it('nobody of the new company stands within 6 m of him as it ends, all on their ground; who was there before stays', () => {
    // GUARDS battle.ts clearRoom()
    const p = new Play();
    p.enter();
    p.run(3);
    p.leave(1);
    const old = p.company()[0];
    p.run(3);
    const pos = (id: number) => p.men.get(id)!.actor.pos, near = [K2, 9020, 9021, 9022, old];
    Object.assign(p.w.player.pos, { x: 0, y: 0, z: 2 }); // (the edge of the ground is behind him)
    near.forEach((id, i) => Object.assign(pos(id), { x: i - 2, y: 0, z: i % 2 ? 1 : 4 }));
    Object.assign(pos(K2), { ...p.w.player.pos });
    p.b.holdEntrance(p.ctx(), G);
    p.run(1);
    p.b.releaseEntrance(p.ctx(), G);
    for (const id of [K2, ...p.company().filter((k) => k !== old)]) {
      expect(distXZ(pos(id), p.w.player.pos), `${id}`).toBeGreaterThanOrEqual(GARDEN.entranceClear);
      expect(onGround(GROUND, pos(id).x, pos(id).z), `${id}`).toBe(true);
    }
    expect(pos(old)).toEqual(at(2, 0, 4));
  });
  it('clearRoom skips a slide-off top in the first direction and puts the newcomer on free floor instead', () => {
    // GUARDS battle.ts clearRoom(): `arriveOnCap(ctx.physics, x, y, z, size.radius, size.height)`
    // Place a slide-off post/fence top directly at the first-direction target (0, 0, 8.25) from player at (0, 0, 2)
    const p = new Play(0.5, [{ id: 9999, box: box3(-0.8, 0, 7.6, 0.8, 0.4, 8.9), material: 'wood', slideTop: true }]);
    p.enter();
    p.run(3);
    p.leave(1);
    p.run(3);
    const pos = (id: number) => p.men.get(id)!.actor.pos;
    Object.assign(p.w.player.pos, { x: 0, y: 0, z: 2 });
    Object.assign(pos(K2), { x: 0, y: 0, z: 4 }); // straight +Z away -> first direction lands at (0, 0, 8.25) on the slideTop
    p.b.holdEntrance(p.ctx(), G);
    p.run(1);
    p.b.releaseEntrance(p.ctx(), G);
    const q = pos(K2);
    expect(distXZ(q, p.w.player.pos)).toBeGreaterThanOrEqual(GARDEN.entranceClear);
    expect(arriveOnCap(p.w.sim.physics, q.x, q.y, q.z, BODY_SIZE.ninja.radius, BODY_SIZE.ninja.height)).toBe(false);
    expect(Math.abs(q.x), 'skipped the first direction over the slide-off top').toBeGreaterThan(1);
  });
  it('the turn: paused nobody begins or presses, what was open is over; then the quiet, and the queue as it was', () => {
    // GUARDS turn.ts pause(), resume(), ask(): `this.quietTo`
    const t = new SharedTurn({ gap: 0.4, pressing: { max: 2, within: 6 } });
    t.begin(1, 0, 9);
    for (let i = 1; i <= 30; i++) {
      t.ask(3, i * FIXED_DT);
      if (i > 10) t.ask(2, i * FIXED_DT);
    }
    t.pause(0.5);
    expect([t.current(), t.ask(3, 1), t.mayPress(3, 1, 3)]).toEqual([null, false, false]);
    t.resume(5, 6.5);
    let got = 0, when = NaN;
    for (let i = 1; i < 300 && !got; i++) for (const id of [2, 3]) if (!got && t.ask(id, 5 + i * FIXED_DT)) [got, when] = [id, 5 + i * FIXED_DT];
    expect(got).toBe(3);
    expect(when).toBeGreaterThan(6.5 - 1e-6);
    expect(when).toBeLessThan(6.5 + TICKS);
    expect(t.stats).toMatchObject({ overran: 0, clashes: 0 });
  });
});

// ------------------------------------------------------------------------------------------------ the ring of four, real reds
type Inside = { places: Map<number, unknown> };
/** `n` reds on a circle round him, the act's keeper, and one keeper of an act to come. */
function court(n: number) {
  const he = at(0, 0, 20), round = (r: number, a: number) => at(he.x + Math.sin(a) * r, 0, he.z + Math.cos(a) * r);
  const reds = Array.from({ length: n }, (_, i) => spawn(9101 + i, round(10, ((i + 0.5) * 2 * PI) / n), ((i + 0.5) * 2 * PI) / n + PI, { groupId: G }));
  const keepers = [spawn(9201, round(9, 0), PI, { groupId: G }), spawn(9202, at(0, 0, 38), PI, { groupId: G })];
  const all = [...reds, ...keepers], mine = reds.map((r) => r.id);
  const w = setupReal(all, he, levelOf({ groupId: G, gap: 0.4, ground: GROUND, acts: [{ keeper: 9201 }, { keeper: 9202 }], waves: [{ ids: reds.map((r) => r.id) }], lanes: { far: [] } }, all), 0) as unknown as World;
  for (const m of w.ninjas) if (m.id > 9200) m.health.hp = m.health.max = 5000;
  const b = new Battles(w.sim.level), outs: BattleStep[] = [];
  const step = () => {
    w.player.health.hp = w.player.health.max;
    Object.assign(w.player.pos, he);
    w.step(emptyInput());
    outs.push(b.step(w.ctx()));
  };
  const of = (id: number) => w.ninjas.find((m) => m.id === id)!;
  const far = (id: number) => Math.hypot(of(id).pos.x - w.player.pos.x, of(id).pos.z - w.player.pos.z);
  const kill = (id: number) => deliverHit(w.ctx(), of(id), makeHit(w.player, of(id), { kind: 'swipe', damage: 99999, knockback: 0 }));
  return { w, b, ids: mine, outs, step, of, far, kill, turn: () => squadFor(w.sim.physics, G).turn! };
}

describe('the ring of four', () => {
  it('ten reds and the keeper: four at most have a place, only they begin, the rest hold the ring and come in turn', () => {
    const c = court(10), placed = () => [...(c.turn() as unknown as Inside).places.keys()];
    const without = new Map<number, number>(), had = new Set<number>(), stray: string[] = [];
    let most = 0, inRing = 0, waiting = 0, begun = 0, nearest = Infinity;
    c.w.sim.events.on('enemyTelegraph', (e) => {
      if (!c.ids.includes(e.enemyId)) return;
      begun++;
      // (without a place only the answer of one he has walked up to, who cannot back away)
      if (!placed().includes(e.enemyId) && c.far(e.enemyId) > slashReach() + 0.01) stray.push(`${e.enemyId} at ${c.far(e.enemyId).toFixed(1)} m`);
    });
    for (let i = 0; i < 40 * 60; i++) {
      c.step();
      const in4 = placed();
      most = Math.max(most, in4.length + 1); // (one is the keeper's)
      for (const id of c.ids) {
        if (in4.includes(id)) {
          had.add(id);
          without.set(id, 0);
          continue;
        }
        const s = (without.get(id) ?? 0) + FIXED_DT;
        without.set(id, s);
        if (s < 3) continue; // (on his way out)
        waiting++;
        nearest = Math.min(nearest, c.far(id));
        if (c.far(id) > GARDEN.ring.min - 0.5 && c.far(id) < GARDEN.ring.max + 0.5) inRing++;
      }
    }
    // GUARDS turn.ts mayPress: `const max = kept ? P.max - 1 : P.max`; limit(): `this.ringed ? TURN.pressing`
    expect(most).toBe(GARDEN.maxPressing);
    // GUARDS turn.ts ask: `!owed && this.ringed?.has(id) && !this.places.has(id)`
    expect(begun).toBeGreaterThan(5);
    expect(stray).toEqual([]);
    expect(had.size, 'they take turns').toBeGreaterThan(4); // (seven of the ten have a place on the floor beside the keeper; three stand where they are)
    expect(waiting).toBeGreaterThan(0);
    expect(nearest).toBeGreaterThan(GARDEN.pressWithin);
    expect(inRing / waiting).toBeGreaterThan(0.9);
    // one of the four falls: another steps in
    const before = new Set(placed()), first = placed()[0];
    expect(before.size).toBeGreaterThan(0);
    c.kill(first);
    let stepped = false;
    for (let i = 0; i < 60 && !stepped; i++) {
      c.step();
      stepped = placed().some((id) => !before.has(id));
    }
    // GUARDS turn.ts mayPress: `this.places.size < max && ...`
    expect(stepped).toBe(true);
  });
  it('the act\'s keeper always may, and nobody else is let in beside four', () => {
    // GUARDS turn.ts mayPress: `if (kept && id === this.keeper)` and its makeRoom
    // (reds[0] is the lieutenant: one of the four like the others, not a fifth)
    const K = 1, reds = Array.from({ length: 10 }, (_, i) => 10 + i), ids = new Set(reds), t = new SharedTurn({ gap: 0.4, pressing: { max: 4, within: 6 }, lanes: { far: [] } });
    const ms = reds.map((id, i) => ({ id, d: 9 + i * 0.2, until: -1, turns: 0 }));
    let most = 0, refused = 0, unplaced = 0;
    for (let i = 0; i < 120 / FIXED_DT; i++) {
      const now = i * FIXED_DT, kept = now >= 10; // (he joins them when four reds are at him already)
      t.stage(kept ? K : null, ids);
      if (kept && !t.mayPress(K, now, 2)) refused++;
      for (const m of ms) {
        const may = t.mayPress(m.id, now, m.d);
        if (m.until >= 0) {
          if (now >= m.until) { t.end(m.id, now); m.until = -1; m.turns++; }
          continue;
        }
        const to = may ? 2 : 9;
        m.d += Math.sign(to - m.d) * Math.min(Math.abs(to - m.d), (may ? 4 : 2.6) * FIXED_DT);
        const has = (t as unknown as Inside).places.has(m.id);
        if ((!has || (may && m.d <= 2.01)) && t.ask(m.id, now, false, 0.42)) {
          if (!has) unplaced++;
          m.until = now + 0.5;
          t.begin(m.id, now, now + 0.7);
        }
      }
      if (now < 10 || now > 20) most = Math.max(most, ms.filter((m) => m.d < 6 - 1e-6).length + (kept ? 1 : 0));
    }
    expect([most, refused, unplaced]).toEqual([4, 0, 0]);
    for (const m of ms) expect(m.turns, `${m.id}`).toBeGreaterThan(2);
  });
  it('a keeper whose act has not come: no blow hurts him or makes him join', () => {
    // GUARDS Garden.wait: setCompanyWaits, not setStandsBy (which a blow ends)
    const c = court(3);
    for (let i = 0; i < 60; i++) c.step();
    const k = c.of(9202), hp = k.hp();
    deliverHit(c.w.ctx(), k, makeHit(c.w.player, k, { kind: 'swipe', damage: 10, knockback: 0 }));
    for (let i = 0; i < 120; i++) c.step();
    expect([k.hp(), standsBy(c.w.sim.physics, k), standsBy(c.w.sim.physics, c.of(9201))]).toEqual([hp, true, false]);
    expect(c.w.events('enemyTelegraph', (e) => e.enemyId === 9202).length).toBe(0);
  });
  it('the keeper falls: his reds begin nothing more, in the next act and after it is won', () => {
    // GUARDS Garden.disband and Garden.hush: `turn.hold(id, Infinity)`
    const c = court(5), told = () => c.w.events('enemyTelegraph', (e) => c.ids.includes(e.enemyId as number)).length;
    for (let i = 0; i < 5 * 60; i++) c.step();
    expect(told()).toBeGreaterThan(0);
    c.kill(c.ids[0]);
    c.kill(9201);
    c.step();
    expect(c.outs.at(-1)).toMatchObject({ won: [], breakOff: [{ groupId: G, ids: c.ids.slice(1) }] });
    const before = told();
    for (let i = 0; i < 30; i++) c.step();
    c.kill(9202); // (he still waits: the blow is turned)
    for (let i = 0; i < GARDEN.actGapSec * 60; i++) c.step(); // (with the 30 before: past the gap)
    expect(c.outs.some((o) => o.won.length)).toBe(false);
    expect(c.outs.flatMap((o) => o.entrance ?? []).at(-1)).toEqual({ groupId: G, act: 2, keeper: 9202 });
    for (let i = 0; i < 8 * 60; i++) c.step();
    c.kill(9202);
    c.step();
    expect(c.outs.at(-1)!.won).toEqual([G]);
    expect(c.outs.at(-1)!.breakOff, 'they are named once').toBeUndefined();
    for (let i = 0; i < 5 * 60; i++) c.step();
    expect(told()).toBe(before);
  });
});

// ------------------------------------------------------------------------------------------------ the two lanes
interface Blow { warn: number; hits: number[]; over: number; latest: number }
/** One's attack: s from its start to each hit, to its end, and to its end at the latest. */
const BLOWS: Record<'slash' | 'star' | 'combo' | 'arrow' | 'lights', (r: Rng) => Blow> = {
  slash: () => ({ warn: 0.42, hits: [0.45], over: 0.54, latest: 0.64 }),
  star: (r) => ((s) => ({ warn: 0.45, hits: [s], over: s, latest: 2.15 }))(0.45 + r.range(0.2, 0.7)),
  combo: () => ({ warn: 0.8, hits: [0.8, 1.3], over: 1.4, latest: 1.5 }),
  arrow: (r) => ((s) => ({ warn: 0.9, hits: [s], over: s, latest: 2.6 }))(0.9 + r.range(0.2, 0.9)),
  lights: () => ({ warn: 1.5, hits: [1.5, 2], over: 2.02, latest: 2.6 }),
};
function lanes(seed: number, secs: number, sep: number | undefined, tellsLast: boolean) {
  const r = new Rng(seed), far = [7, 8, 9], t = new SharedTurn({ gap: 0.4, lanes: { far, sep } });
  const kinds: (keyof typeof BLOWS)[][] = [['combo'], ['slash', 'star'], ['slash', 'star'], ['slash'], ['arrow'], ['arrow'], ['lights']];
  const ms = kinds.map((k, i) => ({ id: i < 4 ? i + 1 : i + 3, k, ready: r.range(0, 2), next: BLOWS[k[0]](r), from: -1, hit: 0, off: Infinity }));
  const hits: { id: number; t: number }[] = [], turns = { blade: 0, far: 0 }, most = { blade: 0, far: 0 };
  let both = 0;
  for (let i = 0; i < secs / FIXED_DT; i++) {
    const now = i * FIXED_DT;
    // (the order of updates changes from step to step: it may decide nothing)
    for (let q = 0; q < ms.length; q++) {
      const m = ms[(q + i) % ms.length], lane = far.includes(m.id) ? 'far' : 'blade';
      if (m.from >= 0) {
        const s = now - m.from + 1e-9;
        if (s < m.off) while (m.hit < m.next.hits.length && s >= m.next.hits[m.hit]) {
          hits.push({ id: m.id, t: now });
          m.hit++;
        }
        if (s < Math.min(m.off, m.next.over)) continue;
        t.end(m.id, now);
        Object.assign(m, { from: -1, ready: now + r.range(0.2, 2.5), next: BLOWS[r.pick(m.k)](r) });
      } else if (now >= m.ready && t.ask(m.id, now, false, m.next.warn, tellsLast ? m.next.latest : undefined)) {
        Object.assign(m, { from: now, hit: 0, off: r.chance(0.1) ? r.range(0.1, m.next.over) : Infinity }); // (one in ten is broken off)
        t.begin(m.id, now, now + m.next.latest);
        turns[lane]++;
      }
    }
    const open = (f: boolean) => ms.filter((m) => m.from >= 0 && far.includes(m.id) === f).length;
    most.blade = Math.max(most.blade, open(false));
    most.far = Math.max(most.far, open(true));
    if (open(false) && open(true)) both++;
  }
  let pairs = 0;
  hits.sort((a, b) => a.t - b.t);
  hits.forEach((a, i) => {
    for (let k = i + 1; k < hits.length && hits[k].t - a.t < TURN.laneSepSec - 1e-6; k++) if (hits[k].id !== a.id) pairs++;
  });
  return { pairs, turns, most, both, stats: t.stats };
}

describe('the two lanes', () => {
  it('laneSep belongs to the open act only, not the gap, next act or dismissed attempt', () => {
    const g = garden(), acts = g.acts as GardenAct[], lanes = { ...g.lanes!, sep: 1.2 };
    acts[1] = { ...acts[1], laneSep: 1.5 };
    const p = new Play(0.5, [], { acts, lanes }), turn = squadFor(p.w.sim.physics, G).turn!;
    p.enter();
    p.run(3);
    expect(turn.laneSep).toBe(1.2);
    p.leave(0);
    p.step();
    expect(p.fights(K2)).toBe(true);
    expect(turn.laneSep).toBe(1.5);
    p.run(1);
    expect(turn.laneSep).toBe(1.5);
    p.hp(K2, 0);
    p.step();
    expect(turn.laneSep).toBe(1.2);
    expect(p.until(() => p.fights(K3), 5)).toBeLessThan(5);
    expect(turn.laneSep).toBe(1.2);
    const q = new Play(0.5, [], { acts, lanes }).to(2);
    const other = squadFor(q.w.sim.physics, G).turn!;
    expect(other.laneSep).toBe(1.5);
    q.b.restart(G);
    expect(other.laneSep).toBe(1.2);
  });
  it('acts without laneSep: same calls and turn decisions every step as a runner that never sets it', () => {
    const play = (old: boolean) => {
      const p = new Play(), turn = squadFor(p.w.sim.physics, G).turn!;
      if (old) turn.setLaneSep = () => {};
      p.enter();
      const log = [];
      for (let step = 0; step < 600; step++) {
        if (step === 180) p.leave(0);
        if (step === 300) p.hp(K2, 0);
        const out = p.step();
        if (turn.holds(TOWER[0]) && step % 120 === 80) turn.end(TOWER[0], p.t);
        if (step % 120 < 20 && !turn.holds(TOWER[0]) && turn.ask(TOWER[0], p.t, false, 1, 1)) turn.begin(TOWER[0], p.t, p.t + 1);
        log.push([turn.laneSep, turn.holds(TOWER[0]), turn.ask(K2, p.t, false, 0.5, 0.5), out.waves, out.entrance]);
      }
      expect(log.some((row) => row[1])).toBe(true);
      return log;
    };
    expect(play(false)).toEqual(play(true));
  });
  it('rejects non-finite laneSep or less than the battle’s own separation', () => {
    const g = garden(), acts = g.acts as GardenAct[];
    const problems = (laneSep: number, sep?: number) => {
      acts[1] = { ...acts[1], laneSep };
      return gardenProblems({ ...g, lanes: { ...g.lanes!, sep } });
    };
    for (const n of [NaN, Infinity, TURN.laneSepSec - 0.01]) expect(problems(n)).toHaveLength(1);
    expect(problems(1.1, 1.2)).toHaveLength(1);
    expect(problems(1.2, 1.2)).toEqual([]);
  });
  it('20 fights of 3 minutes: no two hits of different enemies within a second, one warning a lane, and neither lane starves', () => {
    // GUARDS turn.ts apart(): both `sep` comparisons and `h.latest + sep`; `two.starved` (without it one lane starves the other)
    let both = 0, loose = 0;
    for (let s = 1; s <= 20; s++) {
      const f = lanes(s, 180, undefined, s % 2 === 0);
      expect(f.pairs, `seed ${s}`).toBe(0);
      expect(f.most, `seed ${s}`).toEqual({ blade: 1, far: 1 });
      expect(f.stats, `seed ${s}`).toMatchObject({ overran: 0, clashes: 0 });
      expect(Math.min(f.turns.blade, f.turns.far), `seed ${s}: ${JSON.stringify(f.turns)}`).toBeGreaterThan(20);
      both += f.both;
      loose += lanes(s, 30, 0, true).pairs;
    }
    expect(both, 'there are times when both warn').toBeGreaterThan(0);
    expect(loose, 'without the second between them the same enemies do land together').toBeGreaterThan(0);
  });
  it('a blade\'s cut is due: the far lane begins nothing that would land within a second of it', () => {
    // GUARDS turn.ts apart(): `due >= h.latest + sep` and `due >= other.overAt + sep`
    const t = new SharedTurn({ gap: 0.4, lanes: { far: [2] } });
    let cut = NaN, shot = NaN;
    for (let i = 0; i < 300 && Number.isNaN(shot); i++) {
      const now = i * FIXED_DT;
      if (Number.isNaN(cut) && t.ask(1, now, false, 0.8)) t.begin(1, (cut = now), now + 1);
      if (now >= cut + 0.9 - 1e-9) t.end(1, now);
      if (now > cut && t.ask(2, now, false, 0.9)) shot = now;
    }
    expect(shot + 0.9 - (cut + 0.9)).toBeGreaterThan(TURN.laneSepSec - 1e-6);
    expect(shot - cut).toBeLessThan(1 + 2 * TICKS);
  });
  it('a far shot is on its way: a cut that is over a second before it may go first if it says so, any other waits', () => {
    // GUARDS turn.ts apart(): `latest <= h.due - sep`
    for (const [last, early] of [[0.64, true], [undefined, false]] as const) {
      const t = new SharedTurn({ gap: 0.4, lanes: { far: [2] } });
      let shot = NaN, cut = NaN;
      for (let i = 0; i < 400 && Number.isNaN(cut); i++) {
        const now = i * FIXED_DT;
        if (Number.isNaN(shot) && t.ask(2, now, false, 2.5)) t.begin(2, (shot = now), now + 3);
        if (now >= shot + 2.7 - 1e-9) t.end(2, now);
        if (now > shot && t.ask(1, now, false, 0.42, last)) cut = now;
      }
      if (early) expect(cut + 0.64).toBeLessThan(shot + 2.5 - 1 + 1e-6);
      else expect(cut + 0.42).toBeGreaterThan(shot + 2.7 + 1 - 1e-6);
    }
  });
  it('she holds her release while a cut is due, her turn is the longer for it, and both lanes know their own holder', () => {
    // GUARDS turn.ts mayRelease and holds
    const t = new SharedTurn({ gap: 0.4, lanes: { far: [2] } }), flight = 0.3;
    for (let i = 0; i < 2; i++) t.ask(2, i * FIXED_DT, false, 0.9);
    const from = FIXED_DT;
    t.begin(2, from, from + 1.4);
    t.begin(1, from + 0.5, from + 1.1); // (one that asked nobody: whatever else goes wrong, she holds)
    expect([t.holds(1), t.holds(2), t.current()]).toEqual([true, true, 1]);
    let loosed = NaN;
    for (let i = 54; i < 300 && Number.isNaN(loosed); i++) {
      const now = from + i * FIXED_DT;
      if (now >= from + 1 - 1e-9) t.end(1, now);
      if (t.mayRelease(2, now, flight)) loosed = now;
    }
    expect(loosed + flight - (from + 1)).toBeGreaterThan(TURN.laneSepSec - 1e-6);
    expect(loosed + flight - (from + 1)).toBeLessThan(TURN.laneSepSec + TICKS);
    expect([t.stats.overran, t.current()]).toEqual([0, 2]);
    t.end(2, loosed + flight);
    expect(t.current()).toBeNull();
    expect(new SharedTurn({ gap: 0.4 }).mayRelease(2, 1, 0)).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------ the caster's share
/** Act 3's far lane, three archers and the sorcerer, beside two blades, each on the clock of his class: when each far turn began, whose it was, and whether the caster had been waiting. */
function share(seed: number, secs: number, caster: number | null, dies = Infinity) {
  const r = new Rng(seed), S = 9, far = [6, 7, 8, S], t = new SharedTurn({ gap: 0.4, lanes: { far } });
  // (warning, s to its end, to its end at the latest, and from its start to when he is ready again: the sorcerer's 1.2 of charge, 1.4 of flight, 0.35 of release and 3 of rest)
  const kinds: Record<'archer' | 'sorcerer' | 'blade', () => [number, number, number, number]> = {
    archer: () => ((s) => [0.9, s, 2.6, s + r.range(2.2, 3.2)])(0.9 + r.range(0.4, 0.9)),
    sorcerer: () => [1.2, 2.6, 4.2, 4.55],
    blade: () => [0.42, 0.54, 0.64, 0.54 + r.range(0.3, 1.5)],
  };
  const ms = [1, 2, ...far].map((id) => ({ id, kind: id === S ? ('sorcerer' as const) : id < 6 ? ('blade' as const) : ('archer' as const), ready: r.range(0, 1), from: -1, next: kinds.blade() }));
  for (const m of ms) m.next = kinds[m.kind]();
  const turns: { id: number; t: number; hisDue: boolean }[] = [];
  for (let i = 0; i < secs / FIXED_DT; i++) {
    const now = i * FIXED_DT;
    t.farShare(now < dies ? caster : null);
    for (let q = 0; q < ms.length; q++) {
      const m = ms[(q + i) % ms.length];
      if (m.from >= 0) {
        if (now < m.from + m.next[1] - 1e-9) continue;
        t.end(m.id, now);
        Object.assign(m, { ready: m.from + m.next[3], from: -1, next: kinds[m.kind]() });
      } else if (now >= m.ready && (m.id !== S || now < dies)) {
        const waits = m.id !== S && t.waited(S, now) > 3 * FIXED_DT;
        if (!t.ask(m.id, now, false, m.next[0])) continue;
        m.from = now;
        t.begin(m.id, now, now + m.next[2]);
        if (far.includes(m.id)) turns.push({ id: m.id, t: now, hisDue: waits });
      }
    }
  }
  const his = turns.filter((q) => q.id === S).map((q) => q.t);
  return { S, turns, his, longest: Math.max(...his.slice(1).map((q, i) => q - his[i])), stats: t.stats };
}
/** Two far turns running of which neither was his although he was waiting as the second began. */
const passedOver = (f: ReturnType<typeof share>): number => f.turns.filter((q, i) => i > 0 && q.hisDue && q.id !== f.S && f.turns[i - 1].id !== f.S).length;

describe('the caster\'s share of the far lane', () => {
  it('of any two far turns running one is the sorcerer\'s, and he casts at least every 8 s', () => {
    // GUARDS turn.ts pick(): `if (this.farDue(id, now)) return id`
    let without = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const f = share(seed, 120, 9);
      expect(passedOver(f), `seed ${seed}`).toBe(0);
      expect(f.his.length, `seed ${seed}`).toBeGreaterThan(10);
      expect(f.longest, `seed ${seed}`).toBeLessThanOrEqual(8);
      expect(f.turns.some((q) => q.id !== f.S), `seed ${seed}: the archers shoot too`).toBe(true);
      expect(f.stats, `seed ${seed}`).toMatchObject({ overran: 0, clashes: 0 });
      without += passedOver(share(seed, 120, null));
    }
    expect(without, 'without it he is passed over').toBeGreaterThan(0);
  });
  it('he is down: the archers go on as ever', () => {
    const f = share(3, 60, 9, 20), after = f.turns.filter((q) => q.t > 22);
    expect(after.length).toBeGreaterThan(5);
    expect(after.some((q) => q.id === f.S)).toBe(false);
  });
  it('he does not ask, or may begin and does not: nobody else waits for him for long', () => {
    // GUARDS turn.ts farDue(): `f.letAt`
    for (const asks of [false, true]) {
      const t = new SharedTurn({ gap: 0.4, lanes: { far: [1, 9] } }), began: number[] = [];
      t.farShare(9);
      let until = -1;
      for (let i = 0; i < 600; i++) {
        const now = i * FIXED_DT;
        if (asks) t.ask(9, now, false, 1.2);
        if (until >= 0 && now >= until) {
          t.end(1, now);
          until = -1;
        } else if (until < 0 && t.ask(1, now, false, 0.9)) {
          t.begin(1, now, now + 2);
          began.push(now);
          until = now + 1;
        }
      }
      // (a second between two hits of different people, the pause, and what he is let hold it for)
      for (let i = 1; i < began.length; i++) expect(began[i] - began[i - 1], `asks ${asks}`).toBeLessThan(1 + 0.4 + (asks ? TURN.farShareFor : 0) + 2 * TICKS);
      expect(began.length).toBeGreaterThan(3);
    }
  });
});

/** Everybody of `askers` who lives asks `turn` in every step (0.9 s of warning, over after 1 s), right after the runner's own step: whose each turn was, and when. */
function asking(p: Play, turn: SharedTurn, askers: readonly number[]) {
  const grants: { id: number; t: number }[] = [], open = new Map<number, number>(), lives = (id: number) => (p.men.get(id)?.hp ?? 0) > 0;
  const step = (): void => {
    const now = p.t - FIXED_DT;
    for (const [id, until] of open) if (now >= until - 1e-9 || !lives(id)) {
      turn.end(id, now);
      open.delete(id);
    }
    for (const id of askers) {
      if (open.has(id) || !lives(id) || !turn.ask(id, now, false, 0.9)) continue;
      turn.begin(id, now, now + 2);
      open.set(id, now + 1);
      grants.push({ id, t: now });
    }
  };
  /** Whose the turns begun within the next `secs` are. */
  const run = (secs: number, each: () => void = () => {}): number[] => {
    const from = grants.length;
    for (let i = 0; i < Math.round(secs / FIXED_DT); i++) {
      p.step();
      step();
      each();
    }
    return grants.slice(from).map((g) => g.id);
  };
  /** Until an archer has had the last turn and the next is `id`'s by his share. */
  const untilDue = (id: number): boolean => {
    for (let i = 0; i < 10 / FIXED_DT; i++) {
      run(FIXED_DT);
      if (TOWER.includes(grants.at(-1)?.id ?? NaN) && turn.farDue(id, p.t)) return true;
    }
    return false;
  };
  return { grants, step, run, untilDue };
}
/** From his first one on every second turn is `id`'s, and all three archers shoot in between. */
const everySecond = (turns: readonly number[], id: number): void => {
  expect(turns).toContain(id);
  const his = turns.slice(turns.indexOf(id));
  expect(his.length).toBeGreaterThan(7);
  expect(his.map((k) => k === id), his.join()).toEqual(his.map((_, i) => i % 2 === 0));
  expect(sorted(new Set(his.filter((k) => k !== id)))).toEqual(TOWER);
};
/** Nobody has a share: of any `n` turns running each is somebody else's. */
const inTurn = (turns: readonly number[], n: number): void => {
  expect(turns.length).toBeGreaterThan(n);
  for (let i = n; i <= turns.length; i++) expect(new Set(turns.slice(i - n, i)).size, turns.join()).toBe(n);
};

describe('the far keeper\'s share, in an act that names no caster', () => {
  // GUARDS Garden.step: `if (caster === undefined && this.fellT === null)`
  const FAR = [...TOWER, K4];
  const play = (acts: GardenAct[], far: number[] = FAR, climb = 0.5) => {
    const p = new Play(climb, [], { acts, waves: [], lanes: { far } });
    p.enter();
    p.run(1); // (the hold on whoever has just joined is over)
    return { p, turn: squadFor(p.w.sim.physics, G).turn! };
  };
  it('far keeper: placed from the start, he has every second far turn against three archers who always ask, and all of them still shoot', () => {
    const { p, turn } = play([{ keeper: K4 }]);
    everySecond(asking(p, turn, FAR).run(20), K4);
    expect(p.calls.length + p.arrivals.length, 'he was never called').toBe(0);
    expect(turn.stats).toMatchObject({ overran: 0, clashes: 0 });
  });
  it('far keeper: he falls and has no share from that step on, nor has anybody between the acts; then it is the next far keeper\'s, and nobody\'s once the keeper is a blade', () => {
    const { p, turn } = play([{ keeper: K4 }, { keeper: K3 }, { keeper: K2 }], [...FAR, K3]), v = asking(p, turn, [...FAR, K3]);
    for (const [id, next] of [[K4, 2], [K3, 3]] as const) {
      expect(v.untilDue(id), `${id} is due`).toBe(true);
      p.hp(id, 0);
      v.run(FIXED_DT);
      expect(turn.farDue(id, p.t), `${id} is down`).toBe(false);
      const between = v.run(GARDEN.actGapSec - 0.5);
      expect(between.length).toBeGreaterThan(0);
      expect(between.every((k) => TOWER.includes(k)), between.join()).toBe(true);
      v.run(1);
      expect(p.entrances.at(-1)!.act).toBe(next);
      if (next === 2) everySecond(v.run(20), K3);
    }
    inTurn(v.run(10), TOWER.length);
  });
  it('far keeper: while he stands by for his second he has no share, and has it again as he fights', () => {
    const { p, turn } = play([{ keeper: K4, second: K2, ends: 'all' }]), v = asking(p, turn, FAR);
    expect(v.untilDue(K4)).toBe(true);
    for (const hp of [90, 80, 70]) {
      p.hp(K4, hp);
      v.run(FIXED_DT);
    }
    expect([p.fights(K4), turn.farDue(K4, p.t)]).toEqual([false, false]);
    expect(v.run(5)).not.toContain(K4);
    p.hp(K2, 0);
    everySecond(v.run(20), K4);
  });
  it('without a far keeper the turns are, step for step, those of a turn that never heard of a share: a keeper who is a blade, and a second in the far lane who has taken over', () => {
    const second: GardenAct = { keeper: K2, second: K4, ends: 'all' };
    const cases: { act: GardenAct; far: number[]; asks: number[] }[] = [{ act: { keeper: K2 }, far: TOWER, asks: [...TOWER, K2] }, { act: second, far: FAR, asks: FAR }];
    for (const { act, far, asks } of cases) {
      const { p, turn } = play([act], far);
      if (act === second) {
        p.hp(K2, 0);
        p.run(1);
        expect(p.fights(K4)).toBe(true);
      }
      const his = asking(p, turn, asks), plain = asking(p, new SharedTurn({ gap: 0.4, lanes: { far } }), asks);
      his.run(20, plain.step);
      expect(sorted(new Set(his.grants.map((g) => g.id)))).toEqual(sorted(asks));
      expect(his.grants).toEqual(plain.grants);
    }
  });
  it('far keeper beside a named caster: he has no share while that one has not landed, is held or has fallen; landed, it is the caster\'s', () => {
    for (const end of ['held', 'fallen'] as const) {
      const act: GardenAct = { keeper: K4, company: [CASTER], caster: CASTER, casterHold: { caster: CASTER, whileAlive: K4, box: box3(-20, -1, 0, 20, 3, 40) } };
      const { p, turn } = play([act], [...FAR, CASTER], 12), v = asking(p, turn, [...FAR, CASTER]);
      const notHis = () => expect(turn.farDue(K4, p.t), end).toBe(false);
      inTurn(v.run(10, notHis), FAR.length);
      expect(p.men.has(CASTER), 'he is still on his way').toBe(false);
      v.run(4, notHis);
      const turns = v.run(20, notHis);
      expect(turns).toContain(CASTER);
      const his = turns.slice(turns.indexOf(CASTER));
      expect(his.map((k) => k === CASTER), his.join()).toEqual(his.map((_, i) => i % 2 === 0));
      if (end === 'fallen') p.hp(CASTER, 0);
      else p.w.player.grounded = true; // (on the floor, in the hold's box)
      const after = v.run(12, notHis);
      if (end === 'held') expect(heldTo(turn).get(CASTER)).toBe(Infinity);
      expect(after).not.toContain(CASTER);
      inTurn(after, FAR.length);
    }
  });
});

// ------------------------------------------------------------------------------------------------ acts 1 and 3 with the real classes
const who = (id: number, x: number, z: number, cls: NinjaClass = 'blade'): EnemySpawn => ({ id, kind: 'ninja', class: cls, pos: at(x, 0, z), yaw: PI, groupId: G });
const hpOf = (a: Actor) => (a as unknown as { health: { hp: number; max: number; invuln: number } }).health;
/** Real people, all of them there from the start: whoever's act has not come waits at his post. The player stands on his spot, whole, and looks at them through the game's kind of camera. */
function real(people: EnemySpawn[], acts: GardenAct[], waves: { ids: number[] }[], far: number[], more: Partial<BattleWithParts> = {}, solids: Level['solids'] = []) {
  const battle: Battle = { groupId: G, gap: 0.4, ground: GROUND, acts, waves, lanes: { far }, ...more }, he = at(0, 0, 5);
  const w = arena(people, he, { level: levelOf(battle, people, solids), player: 'stub' }), b = new Battles(w.sim.level), outs: BattleStep[] = [];
  const f = {
    w, b, outs, he, look: { yaw: 0 },
    turn: () => squadFor(w.sim.physics, G).turn!,
    of: (id: number) => w.enemies.find((e) => e.id === id)!,
    /** (as far as the runner can tell: a blow could be turned by the ronin's guard) */
    fell(id: number): void {
      hpOf(f.of(id)).hp = 0;
    },
    tells: (...of: number[]) => w.events('enemyTelegraph', (e) => of.includes(e.enemyId as number)),
    /** What the enemies have in the air. */
    air: () => w.sim.projectiles.filter((q) => q.alive() && !q.view().stuck && q.view().owner === 'enemy'),
    camera() {
      const s = Math.sin(f.look.yaw), c = Math.cos(f.look.yaw);
      return Object.assign(scriptedInput([], [], [], f.look.yaw), { cameraPos: at(he.x - s * 4, he.y + 2.6, he.z - c * 4), aimDir: at(s, 0, c), cameraPitch: 0, fovY: PI / 3, aspect: 16 / 9 });
    },
    step(): BattleStep {
      hpOf(w.player).hp = hpOf(w.player).max;
      Object.assign(w.player.pos, he);
      const ctx = w.sim.step(f.camera(), FIXED_DT), out = b.step(ctx);
      outs.push(out);
      return out;
    },
    run(secs: number, each: () => boolean | void = () => {}): boolean {
      for (let i = 0; i < Math.round(secs / FIXED_DT); i++) {
        f.step();
        if (each() === true) return true;
      }
      return false;
    },
  };
  return f;
}
const tower = (): EnemySpawn[] => TOWER.map((id, i) => who(id, i * 5 - 5, 36, 'archer'));

describe('the real classes', () => {
  it('a clipped ring: five reds arriving on one side spread round a 6.25 m tower, without leaving it', () => {
    const company = ids(9720, 5), y = 4, r = 6.25, z = 15;
    const reds = company.map((id, i) => ({ ...who(id, i - 2, z + 4), pos: at(i - 2, y, z + 4), fodder: true }));
    const knight = { ...who(K2, 0, z - 2, 'heavy'), pos: at(0, y, z - 2) };
    const f = real([knight, ...reds], [{ keeper: K2, mains: [K2], company }], [], [],
      { pressing: { max: 1, within: 6 } }, [{ id: 401, material: 'stone', shape: 'cylinder', box: box3(-r, 0, z - r, r, y, z + r) }]);
    Object.assign(f.he, at(0, y, z));
    Object.assign(f.of(K2), { update() {} }); // his place alone, no knockback
    let low = 360, closest = Infinity;
    f.run(8, () => {
      const points = company.map(id => f.of(id).pos);
      for (const q of points) expect(q.y).toBeCloseTo(y, 1);
      if (f.w.sim.time < 5) return;
      const angles = points.map(q => Math.atan2(q.z - z, q.x)).sort((a, b) => a - b);
      const gap = Math.max(...angles.map((a, i) => (angles[i + 1] ?? angles[0] + 2 * PI) - a));
      low = Math.min(low, 360 - gap * 180 / PI);
      for (const [i, q] of points.entries()) for (const other of points.slice(i + 1)) closest = Math.min(closest, distXZ(q, other));
    });
    console.log('[clipped ring] minimum spread, closest pair:', low, closest);
    expect(low).toBeGreaterThanOrEqual(240);
    expect(closest).toBeGreaterThanOrEqual(2);
  });

  it('a watching knight leaves every pressing place to the reds until he engages (`holdsOff`)', () => {
    const fight = (keeper: boolean) => {
      const ids = WALL[3], act: GardenAct = { company: ids, press: 4, maxAlive: 16, ...(keeper ? { keeper: K2, mains: [K2] } : {}) };
      const f = real([who(K2, 0, 38, 'heavy'), ...ids.map((id, i) => who(id, i * 3 - 7.5, 12))], [act], [], []);
      const knight = f.of(K2), watch = { on: true };
      // Only his platform check and movement are simulated. The reds warn for real in both fights.
      Object.assign(knight, { update() {}, holdsOff: () => watch.on });
      let most = 0;
      f.run(25, () => { most = Math.max(most, (f.turn() as unknown as Inside).places.size); });
      return { f, most, watch, warnings: f.tells(...ids).length };
    };
    const none = fight(false), held = fight(true);
    console.log('[battle] red warnings in 25 s, no keeper / watching knight:', none.warnings, held.warnings);
    expect(none.warnings).toBeGreaterThan(0);
    expect([none.most, held.most]).toEqual([4, 4]);
    expect(Math.abs(held.warnings - none.warnings)).toBeLessThanOrEqual(1);
    held.watch.on = false;
    held.f.step();
    const turn = held.f.turn();
    expect([turn.mayPress(K2, held.f.w.sim.time, 2), (turn as unknown as Inside).places.has(K2)]).toEqual([true, false]);
  });

  const actOne = () => real([...tower(), ...WALL[1].map((id, i) => who(id, i * 3 - 4.5, 16)), who(K2, 0, 30)], [{}, { keeper: K2 }], [{ ids: WALL[1] }], TOWER);
  it('act 1: four reds and three archers, one warning a lane, four at most press; three reds down and the keeper enters', () => {
    const f = actOne(), placed = () => (f.turn() as unknown as Inside).places.size;
    let most = 0;
    f.run(15, () => void (most = Math.max(most, placed())));
    expect(f.tells(...WALL[1]).length).toBeGreaterThan(2);
    expect(f.tells(...TOWER).length).toBeGreaterThan(2);
    expect(f.tells(K2).length).toBe(0);
    expect(most).toBeLessThanOrEqual(GARDEN.maxPressing);
    expect(f.turn().stats.clashes).toBe(0);
    for (const id of WALL[1].slice(0, 3)) f.fell(id);
    expect(f.step().entrance).toEqual([{ groupId: G, act: 2, keeper: K2 }]);
    expect(f.run(20, () => f.tells(K2).length > 0)).toBe(true);
  });
  it('an entrance in the middle of it: nothing in the air, no warning, no hit either way; 1.5 s after it nobody has begun yet', () => {
    // GUARDS battle.ts dropShots(), freeze(), releaseEntrance(); turn.ts pause(), resume()
    const f = actOne(), { w } = f;
    expect(f.run(30, () => f.air().length > 0), 'something is on its way to him').toBe(true);
    f.b.holdEntrance(w.ctx(), G);
    expect(f.air().length).toBe(0);
    const all = [...TOWER, ...WALL[1], K2], told = f.tells(...all).length, hits = () => w.events('hit').length, struck = hits();
    f.run(3, () => {
      expect(f.turn().current()).toBeNull();
      expect(f.air().length).toBe(0);
    });
    const red = f.of(WALL[1][0]);
    expect(deliverHit(w.ctx(), red, makeHit(w.player, red, { kind: 'swipe', damage: 10, knockback: 0 })).applied).toBe(false);
    expect([f.tells(...all).length, hits()]).toEqual([told, struck]);
    f.b.releaseEntrance(w.ctx(), G);
    const from = w.sim.time;
    expect(f.run(20, () => f.tells(...all).length > told), 'they go on').toBe(true);
    expect(f.tells(...all)[told].time - from).toBeGreaterThan(GARDEN.graceSec - 2 * FIXED_DT);
  });
  it('act 3: the ronin with four reds, two whites and the sorcerer, who casts among the archers; the Sorceress on the tower is silent; the ronin falls and they break', () => {
    const wall = WALL[3], people = [
      ...tower(), who(K3, 0, 14, 'wanderer'), who(K4, 12, 36, 'sorcerer'), who(CASTER, 5, 23, 'sorcerer'),
      ...wall.map((id, i) => who(id, i * 5 - 12.5, 20 + (i % 2) * 6, i < 4 ? 'blade' : 'phantom')),
    ];
    const f = real(people, [{ keeper: K3, company: [CASTER], caster: CASTER }, { keeper: K4 }], [{ ids: wall }], [...TOWER, CASTER, K4]);
    const placed = () => [...(f.turn() as unknown as Inside).places.keys()];
    let press = 0;
    expect(f.step()).toMatchObject({ entrance: [{ act: 1, keeper: K3 }], arrivals: [{ act: 1, ids: [CASTER], caster: CASTER }], waves: [{ wave: 1, ids: wall.slice(0, 2) }] });
    f.run(40, () => void (press = Math.max(press, placed().filter((id) => id !== K3).length + 1)));
    const count = (...of: number[]) => f.tells(...of).length;
    const farTurns = w3(f.tells(...TOWER, CASTER).map((e) => e.p.enemyId as number));
    console.log(`[garden act 3] 40 s: ronin ${count(K3)}, reds ${count(...wall.slice(0, 4))}, sorcerer ${count(CASTER)}, archers ${count(...TOWER)}; far turns running without him, the most: ${farTurns}`);
    expect(count(K3), 'the ronin').toBeGreaterThan(0);
    expect(count(...wall.slice(0, 4)), 'the reds').toBeGreaterThan(0);
    expect(count(CASTER), 'the sorcerer').toBeGreaterThan(1);
    expect(count(...TOWER), 'the archers').toBeGreaterThan(1);
    // GUARDS Garden.step: `this.wait(ctx, keeper, turn)` of an act that has not come
    expect(count(K4), 'the Sorceress').toBe(0);
    expect(press).toBeLessThanOrEqual(GARDEN.maxPressing);
    expect(f.turn().stats.clashes).toBe(0);
    f.fell(K3);
    expect(f.step().breakOff?.map((o) => sorted(o.ids))).toEqual([sorted([...wall, CASTER])]);
    const told = count(...wall, CASTER);
    const at0 = f.outs.length;
    expect(f.run(GARDEN.actGapSec + 2, () => !!f.outs.at(-1)!.entrance)).toBe(true);
    expect((f.outs.length - at0) * FIXED_DT).toBeGreaterThan(GARDEN.actGapSec - TICKS);
    expect((f.outs.length - at0) * FIXED_DT).toBeLessThan(GARDEN.actGapSec + TICKS);
    f.run(10);
    expect(count(...wall, CASTER)).toBe(told);
  });
});
/** The most far turns running that were not the sorcerer's. (Said, not judged: with the real classes the archers' own budget, archer/pressure.ts, may still refuse him his turn: ACTS_C.md.) */
function w3(ids: number[]): number {
  let most = 0, run = 0;
  for (const id of ids) most = Math.max(most, (run = id === CASTER ? 0 : run + 1));
  return most;
}

// ------------------------------------------------------------------------------------------------ the tower: ground only while one of its archers lives
const BALCONY = [box3(20, 0, 0, 30, 5, 40)];
const whileArchers = (): Partial<BattleWithParts> => ({ groundWhileAlive: [{ boxes: BALCONY, ids: [...TOWER] }] });

describe('the tower is battle ground only while one of its archers lives', () => {
  /** The runner over stand-ins, he on the balcony (off GROUND) and the Sorceress perched there. */
  const up = () => {
    const p = new Play(0.5, [], whileArchers()), she = p.men.get(K4)!.actor;
    Object.assign(she.pos, at(28, 5, 30));
    Object.assign(p.w.player.pos, at(25, 5, 10));
    const outside = () => p.b.reports()[0].outside, world = p.w.sim.physics;
    return { p, she, world, outside, cut: () => edgeBetween(p.ctx(), she, p.w.player) };
  };
  it('one archer lives: it begins there, and the 10 s outside do not run', () => {
    // GUARDS shared/battle.ts onActiveGround(): `parts.some(...)`; battle.ts on(), step() `inside`, closeParts() `every`
    const { p, outside, cut } = up();
    p.step();
    expect(p.state()).toBe('fighting');
    p.run(5);
    p.hp(TOWER[0], 0);
    p.hp(TOWER[1], 0);
    p.run(11);
    expect([p.state(), outside(), p.resets, cut()]).toEqual(['fighting', 0, 0, false]);
  });
  it('the last archer falls, the Sorceress lives up there: outside from the very next step, and it starts over after 10 s', () => {
    // GUARDS battle.ts closeParts(); shared/battle.ts edgeBetween(): `wrongSide(..., true)`
    const { p, she, world, outside, cut } = up();
    p.run(1);
    for (const id of TOWER) p.hp(id, 0);
    p.step();
    expect([outside(), cut()], 'the step of the fall').toEqual([0, true]);
    p.step();
    expect(outside(), 'the next step').toBeCloseTo(FIXED_DT, 9);
    // GUARDS shared/battle.ts wrongSide(): `mine && !his`. She is not astray on her own perch: astray, she would only fly home and never cast (sorcerer.ts)
    expect(wrongSide(world, she, she.pos.x, she.pos.z)).toBe(false);
    p.enter();
    expect(cut(), 'he on the floor: no edge between them').toBe(false);
    Object.assign(p.w.player.pos, at(25, 5, 10));
    const s = p.until(() => p.resets > 0, 15);
    expect(s).toBeGreaterThan(10 - 2 * TICKS);
    expect(s).toBeLessThan(10 + TICKS);
  });
  it('a new attempt gives the balcony back, after the 10 s and after his death', () => {
    // GUARDS battle.ts restart(): `setGroundPartOff(..., false)` and `r.partsOff.clear()`
    const { p, outside, cut } = up();
    const again = () => {
      for (const id of p.company()) p.men.delete(id); // (the game takes the companies out and puts the archers back)
      for (const id of TOWER) p.hp(id, 100);
      p.step();
      expect([p.state(), cut()]).toEqual(['fighting', false]);
      p.run(11);
      expect([p.state(), outside()]).toEqual(['fighting', 0]);
      for (const id of TOWER) p.hp(id, 0);
      p.run(1);
      expect(outside(), 'and it closes again').toBeGreaterThan(0.9);
    };
    p.run(1);
    for (const id of TOWER) p.hp(id, 0);
    expect(p.until(() => p.resets > 0, 15)).toBeLessThan(10 + 2 * TICKS);
    again();
    p.b.restart(G);
    again();
  });
  it('real people: reds and archers fight him up there; the archers dead, no red begins at him and his throw from there does nothing', () => {
    const post = (id: number, x: number, z: number, cls: NinjaClass): EnemySpawn => ({ ...who(id, x, z, cls), pos: at(x, 5, z) }), wall = WALL[1];
    const people = [...TOWER.map((id, i) => post(id, 22 + i * 2, 30, 'archer')), post(K4, 28, 36, 'sorcerer'), ...wall.map((id, i) => who(id, 6 + i * 3, 14))];
    const f = real(people, [{}, { keeper: K4 }], [{ ids: [...wall] }], [...TOWER, K4], whileArchers(), [solid(BALCONY[0])]), { w } = f;
    Object.assign(f.he, at(20.6, 5, 5)); // (at the balcony's rim, over the floor)
    const star = (id: number, from: { x: number; y: number; z: number }): number => {
      const red = f.of(id), hp = hpOf(red).hp;
      deliverHit(w.ctx(), red, { ...makeHit(w.player, red, { kind: 'shuriken', damage: 1, knockback: 0 }), thrownFrom: { ...from } });
      return hp - hpOf(red).hp;
    };
    f.run(0.5);
    expect(star(wall[0], f.he), 'thrown from the balcony').toBeGreaterThan(0);
    // GUARDS shared/battle.ts heldGround(): `everGround(b)`. Off the ground that holds her an archer begins nothing (archer.ts silent)
    expect(f.run(30, () => f.tells(...TOWER).length > 0 && f.tells(...wall).length > 0), 'both begin at him there').toBe(true);
    expect(f.b.reports()[0].outside).toBe(0);
    for (const id of TOWER) f.fell(id);
    f.step();
    const told = f.tells(...wall).length;
    // GUARDS shared/battle.ts hitCrossesEdge() through edgeBetween(). (Another red than before: the star rule turns nobody's first star)
    expect(star(wall[1], f.he), 'from the balcony').toBe(0);
    expect(star(wall[1], at(18, 0, 5)), 'from the floor').toBeGreaterThan(0);
    f.run(8);
    expect(f.tells(...wall).length).toBe(told);
    expect(f.b.reports()[0].outside).toBeGreaterThan(7.9);
    expect(hpOf(f.of(K4)).hp, 'the Sorceress lives').toBeGreaterThan(0);
  });
  it('the level check: a post on the tower is on its ground; whom it waits for must be a member', () => {
    // GUARDS shared/battle.ts partsOf(): `everGround(b)`; battleProblems(): the lines of groundWhileAlive
    const people = TOWER.map((id, i) => who(id, 22 + i * 2, 30, 'archer')), bare: Battle = { groupId: G, gap: 0.4, ground: GROUND };
    const problems = (more: Partial<BattleWithParts>) => battleProblems(levelOf({ ...bare, ...more }, people)).length;
    expect(problems({})).toBe(TOWER.length);
    expect(problems(whileArchers())).toBe(0);
    expect(problems({ groundWhileAlive: [{ boxes: BALCONY, ids: [...TOWER, 9999] }] })).toBe(1);
    expect(problems({ groundWhileAlive: [{ boxes: BALCONY, ids: [] }] })).toBe(1);
  });
  it('without such a part the ground is the very list it was', () => {
    // GUARDS shared/battle.ts everGround(), groundParts(): undefined without parts. (Step for step: every other row of these files)
    const p = new Play();
    expect(heldGround(p.w.sim.physics, p.men.get(TOWER[0])!.actor)).toBe(GROUND);
    p.enter();
    p.run(1);
    for (const id of TOWER) p.hp(id, 0);
    p.run(11);
    expect([p.state(), p.b.reports()[0].outside]).toEqual(['fighting', 0]);
  });
  it('above (Lead 07b4d713): archers dead, standing, jumping and double-jumping under the balcony stay inside and hits count; on the balcony at the same x and z is outside from the next step', () => {
    // GUARDS shared/battle.ts onActiveGround(): `p.above !== undefined` (y >= p.above vs falling through to b.ground)
    const OVERHANG = [box3(10, 0, 10, 20, 0, 20)]; // directly overlaps GROUND (x -20..20, z 0..38)
    const ABOVE = 4; // 1 m below a 5 m balcony floor, clear of double jumps from y=0 (max ~3.3 m)
    const p = new Play(0.5, [], { groundWhileAlive: [{ boxes: OVERHANG, ids: [...TOWER], above: ABOVE }] });
    p.enter();
    p.run(1);
    for (const id of TOWER) p.hp(id, 0);
    p.step(); // last archer falls: next step closes OVERHANG for feet >= ABOVE
    const red = p.men.get(p.company()[0])!.actor;
    // Standing, jumping (y=1.8), and double-jumping (y=3.3) UNDER the balcony at (15, y, 15): never outside, no edge
    for (const y of [0, 1.8, 3.3]) {
      Object.assign(p.w.player.pos, { x: 15, y, z: 15 });
      p.run(1);
      expect(p.b.reports()[0].outside, `under balcony y=${y}`).toBe(0);
      expect(edgeBetween(p.ctx(), red, p.w.player), `under balcony y=${y} no edge`).toBe(false);
    }
    // ON the balcony at the exact same x=15, z=15 (y=5 >= ABOVE=4): outside from the very next step, edge blocks hits
    Object.assign(p.w.player.pos, { x: 15, y: 5, z: 15 });
    p.run(1);
    expect(p.b.reports()[0].outside, 'on balcony y=5 outside clock runs').toBeGreaterThan(0.9);
    expect(edgeBetween(p.ctx(), red, p.w.player), 'on balcony y=5 edge blocks hits').toBe(true);
  });
  it('passage (Lead 1c60b269): door to balcony and back adds 0; 6 s inside adds 3.5 s; in and out every 2 s for 60 s adds 0; throw from inside takes 0', () => {
    // GUARDS battle.ts step(): `passage` free first 2.5 s per visit, outside ground so edgeBetween turns throws
    const ROOM = [box3(20, 0, 10, 26, 0, 18)]; // outside GROUND (x -20..20), below balcony at y=5
    const BAL = [box3(20, 0, 10, 26, 0, 18)];
    const spec: Partial<BattleWithParts & BattleWithPassage> = {
      groundWhileAlive: [{ boxes: BAL, ids: [...TOWER], above: 4 }],
      passage: [{ boxes: ROOM, below: 4, grace: 2.5 }],
    };
    const p = new Play(0.5, [], spec as Partial<BattleWithParts>);
    p.enter();
    p.run(1);
    const red = p.men.get(p.company()[0])!.actor;
    // 1. Door to balcony (~2 s in passage) -> on balcony (at exact y=4 boundary, zero gap) -> back down (~2 s) -> on floor: 0 s outside
    Object.assign(p.w.player.pos, { x: 23, y: 1, z: 14 });
    p.run(2);
    expect(p.b.reports()[0].outside, 'going up (2 s)').toBe(0);
    expect(p.b.away(), 'away() is null during free 2.5 s in passage').toBeNull();
    // Throw from inside the passage is outside battle ground: edgeBetween is true (takes nothing)
    expect(edgeBetween(p.ctx(), red, p.w.player), 'inside passage is outside ground').toBe(true);
    Object.assign(p.w.player.pos, { x: 23, y: 4, z: 14 }); // exact boundary y=4 -> on live tower (archers alive), visit ends
    p.run(1);
    Object.assign(p.w.player.pos, { x: 23, y: 1, z: 14 }); // back down stair (2 s)
    p.run(2);
    p.enter();
    p.run(0.5);
    expect(p.b.reports()[0].outside, 'round trip door -> balcony -> floor adds 0').toBe(0);
    // 2. In and out every 2 s for 60 s adds 0
    for (let k = 0; k < 15; k++) {
      Object.assign(p.w.player.pos, { x: 23, y: 0, z: 14 });
      p.run(2);
      p.enter();
      p.run(2);
    }
    expect(p.b.reports()[0].outside, 'in and out every 2 s for 60 s adds 0').toBe(0);
    // 3. 6 s continuous inside passage adds 3.5 s (6 - 2.5)
    Object.assign(p.w.player.pos, { x: 23, y: 0, z: 14 });
    p.run(6);
    expect(p.b.reports()[0].outside, '6 s inside adds 3.5 s').toBeCloseTo(3.5, 1);
    expect(p.b.away()?.left, 'away() counts down after 2.5 s grace').toBeCloseTo(6.5, 1);
  });
});

// ------------------------------------------------------------------------------------------------ the summer tower's roofs: a passage over the ground
describe('a passage from a height up, over the ground, whose free stretch has to be earned again (Lead 21d0d3b7)', () => {
  /** m a throw begins over his feet. */
  const CHEST = 1.02;
  /** Over the stage itself: GROUND covers the same x and z. */
  const ROOF: BattlePassageV2 = { boxes: [box3(10, 0, 10, 20, 0, 20)], above: 4 };
  const fight = (more: Partial<BattlePassageV2> = {}) => {
    const p = new Play(0.5, [], { passage: [{ ...ROOF, ...more }] } as unknown as Partial<BattleWithParts>);
    p.enter();
    p.run(1);
    return { p, red: p.men.get(p.company()[0])!.actor, roof: (secs: number) => (put(p, 5), p.run(secs)), floor: (secs: number) => (put(p, 0), p.run(secs)) };
  };
  const put = (p: Play, y: number): void => void Object.assign(p.w.player.pos, { x: 15, y, z: 15 });
  const outside = (p: Play): number => p.b.reports()[0].outside;
  it('standing, jumping and double-jumping under it he is on the ground and his hits count; on it, at the same x and z, he is outside', () => {
    // GUARDS shared/battle.ts onActiveGround(): `q.above !== undefined && inPassage(...)` before `b.ground`; inPassage(): `y >= p.above`
    const { p, red } = fight();
    for (const y of [0, 1.8, 3.3]) {
      put(p, y);
      p.run(3);
      expect([outside(p), p.b.away(), edgeBetween(p.ctx(), red, p.w.player), hitCrossesEdge(p.ctx(), red, p.w.player.id)], `under it, y ${y}`).toEqual([0, null, false, false]);
    }
    put(p, 4); // (the very height)
    p.run(2);
    expect([outside(p), p.b.away(), edgeBetween(p.ctx(), red, p.w.player)], 'on it, the free stretch').toEqual([0, null, true]);
    p.run(1.5);
    expect(outside(p), 'and after it').toBeCloseTo(1, 1);
    expect(p.b.away()?.left).toBeCloseTo(9, 1);
  });
  it('a throw from the roof takes nothing although he has come down since; a strike once he is down counts', () => {
    // GUARDS shared/battle.ts hitCrossesEdge() through edgeBetween(): the height of `from`
    const { p, red } = fight(), up = at(15, 5 + CHEST, 15), id = p.w.player.id;
    put(p, 0);
    expect([edgeBetween(p.ctx(), red, { id, pos: up }), hitCrossesEdge(p.ctx(), red, id, up), hitCrossesEdge(p.ctx(), red, id)]).toEqual([true, true, false]);
    put(p, 5);
    expect([hitCrossesEdge(p.ctx(), red, id), hitCrossesEdge(p.ctx(), red, id, at(15, CHEST, 15))], 'thrown from the stage it counts').toEqual([true, false]);
  });
  it('a throw is asked by his feet (Lead ae93a3d8): from the top of a double jump under the roof or the closed balcony it counts, from on top of either it takes nothing', () => {
    // GUARDS shared/battle.ts hitCrossesEdge(): `feetOfThrow(from)`, and its 1e-6 (feet at exactly 4)
    const specs: [string, Partial<BattleWithParts>][] = [
      ['roof', { passage: [ROOF] } as unknown as Partial<BattleWithParts>],
      ['balcony', { groundWhileAlive: [{ boxes: [box3(10, 0, 10, 20, 0, 20)], ids: [...TOWER], above: 4 }] }],
    ];
    for (const [name, more] of specs) {
      const wall = WALL[1], people = [...TOWER.map((id, i) => who(id, i * 5 - 5, 36, 'archer')), who(K4, 0, 38, 'sorcerer'), ...wall.map((id, i) => who(id, i * 3 - 4, 14))];
      const f = real(people, [{}, { keeper: K4 }], [{ ids: [...wall] }], [...TOWER, K4], more);
      f.run(0.5);
      for (const id of TOWER) f.fell(id); // (the balcony closes; to the roof they are nothing)
      f.step();
      // (each red's first star: the star rule turns nobody's first)
      const star = (id: number, feet: number): [boolean, number] => {
        const red = f.of(id), hp = hpOf(red).hp, from = at(15, feet + CHEST, 15), crosses = hitCrossesEdge(f.w.ctx(), red, f.w.player.id, from);
        deliverHit(f.w.ctx(), red, { ...makeHit(f.w.player, red, { kind: 'shuriken', damage: 1, knockback: 0 }), thrownFrom: from });
        return [crosses, hp - hpOf(red).hp];
      };
      for (const feet of [4, 5]) expect(star(wall[1], feet), `on the ${name}, feet ${feet}`).toEqual([true, 0]);
      const [crosses, took] = star(wall[0], 3.3);
      expect(crosses, `under the ${name}, feet 3.3`).toBe(false);
      expect(took, `under the ${name}, feet 3.3`).toBeGreaterThan(0);
      expect(star(wall[1], 0)[1], `from the floor under the ${name}`).toBeGreaterThan(0);
    }
  });
  it('up and down every 3 s for a minute: with `refill` the 10 s are used up and it starts over, without it nothing is added', () => {
    // GUARDS battle.ts step(): `run.passageSpent`
    for (const refill of [4, undefined]) {
      const { p, roof, floor } = fight(refill === undefined ? {} : { refill });
      for (let k = 0; k < 20 && !p.resets; k++) {
        roof(1.5);
        if (!p.resets) floor(1.5);
      }
      expect([p.resets, refill === undefined ? outside(p) : 0], `refill ${refill}`).toEqual([refill === undefined ? 0 : 1, 0]);
    }
  });
  it('one visit of 2 s after 10 s on the ground costs nothing', () => {
    const { p, roof, floor } = fight({ refill: 4 });
    floor(10);
    roof(2);
    expect([outside(p), p.b.away()]).toEqual([0, null]);
    floor(1);
    expect(outside(p)).toBe(0);
  });
  it('a visit before `refill` s on the ground without a break counts, and is told, from its first step; after them it is free again', () => {
    // GUARDS battle.ts step(): `run.passageRefillT` (0 off the ground), `prev === 0`
    const again = (back: (f: ReturnType<typeof fight>) => void): { first: number; left: number | undefined } => {
      const f = fight({ refill: 4 });
      f.roof(1); // (a free stretch begun is a free stretch spent)
      back(f);
      const was = outside(f.p);
      put(f.p, 5);
      f.p.step();
      return { first: outside(f.p) - was, left: f.p.b.away()?.left };
    };
    const soon = again((f) => f.floor(3.9));
    expect(soon.first).toBeCloseTo(FIXED_DT, 9);
    expect(soon.left).toBeCloseTo(10 - FIXED_DT, 9);
    expect(again((f) => f.floor(4))).toEqual({ first: 0, left: undefined });
    const broken = again((f) => {
      f.floor(3);
      Object.assign(f.p.w.player.pos, at(0, 0, -5));
      f.p.step();
      f.floor(3);
    });
    expect(broken.first, 'he left the ground between').toBeCloseTo(FIXED_DT, 9);
  });
});

// ------------------------------------------------------------------------------------------------ the garden by quarters
/** The middle and two quarters: act 1's in the west, act 2's in the east. */
const MID = box3(-4, 0, 0, 4, 0, 40), WEST = box3(-20, 0, 0, -4, 0, 40), EAST = box3(4, 0, 0, 20, 0, 40);
const byQuarters = (more: Partial<GardenBattleV2> = {}): Partial<BattleWithParts> => {
  const sides = [WEST, EAST, WEST, EAST], acts = (garden().acts ?? []).map((a, i): GardenActV2 => ({ ...a, ground: [MID, sides[i]] }));
  return { ground: [MID], acts, ...more } as unknown as Partial<BattleWithParts>;
};
const stand = (p: Play, x: number, z: number, y = 0): void => void Object.assign(p.w.player.pos, { x, y, z });
/** Until when each of them is held. */
const heldTo = (t: SharedTurn): Map<number, number> => (t as unknown as { held: Map<number, number> }).held;
const outsideOf = (p: Play): number => p.b.reports()[0].outside;

describe('the garden by quarters: its grounds', () => {
  it('it begins on the mark in the middle and nowhere else, also when somebody is struck', () => {
    // GUARDS battle.ts step(): `(garden && ... .starts)`; shared/battle.ts onActiveGround(): `if (!act && v2.starts)`; Garden.claim
    const p = new Play(0.5, [], { starts: box3(-1, 0, 9, 1, 0, 11) } as unknown as Partial<BattleWithParts>), she = p.men.get(TOWER[0])!.actor;
    stand(p, 5, 10);
    p.hp(TOWER[0], 50);
    p.run(2);
    expect([p.state(), p.calls.length, edgeBetween(p.ctx(), she, p.w.player), p.b.away()]).toEqual(['waiting', 0, true, null]);
    p.enter();
    p.step();
    expect([p.state(), p.calls.length]).toEqual(['fighting', 1]);
    stand(p, 15, 30);
    p.run(12);
    expect([p.state(), outsideOf(p), edgeBetween(p.ctx(), she, p.w.player)], 'then all of its ground counts').toEqual(['fighting', 0, false]);
    // and a new attempt waits for the mark again
    p.b.restart(G);
    p.run(1);
    expect(p.state()).toBe('waiting');
  });
  /** Act 1 cleared, he in its quarter, and act 2 opened in this step. */
  const crossed = (more: Partial<GardenBattleV2> = {}): Play => {
    const p = new Play(0.5, [], byQuarters(more));
    p.enter();
    p.run(3);
    stand(p, -15, 5);
    p.run(1);
    expect([outsideOf(p), p.b.away()], 'act 1 is his').toEqual([0, null]);
    p.leave(0);
    p.step();
    expect(p.entrances.at(-1)!.act).toBe(2);
    return p;
  };
  it('act 2 has its own quarter; the one he stands in is outside from then on, and he has 4 s to walk over', () => {
    // GUARDS shared/battle.ts onActiveGround(): `act ?? b.ground`; battle.ts step(): `walks`; Garden.open: `this.grace`
    const p = crossed(), k2 = p.men.get(K2)!.actor;
    expect(edgeBetween(p.ctx(), k2, p.w.player), 'the old quarter').toBe(true);
    p.run(GARDEN.actGraceSec - 2 * FIXED_DT);
    expect([outsideOf(p), p.b.away()]).toEqual([0, null]);
    p.run(1);
    expect(outsideOf(p)).toBeGreaterThan(1 - TICKS);
    expect(outsideOf(p)).toBeLessThan(1 + TICKS);
    expect(p.b.away()!.warning).toBeUndefined();
    const was = outsideOf(p);
    stand(p, 15, 20);
    p.run(3);
    expect([outsideOf(p), p.b.away(), edgeBetween(p.ctx(), k2, p.w.player)], 'the new one').toEqual([was, null, false]);
  });
  it('the 4 s are over as soon as he has been there; the strip is not there yet', () => {
    // GUARDS Garden.walksOver: `onGround(this.here(), ...)`, `this.grace = 0`
    const p = crossed({ strip: 4 });
    stand(p, -6, 20);
    p.run(1);
    expect(p.b.away(), 'nothing is said meanwhile').toBeNull();
    stand(p, -15, 5);
    p.run(1);
    expect(outsideOf(p)).toBe(0);
    stand(p, 0, 20);
    p.step();
    stand(p, -15, 5);
    p.run(1);
    expect(outsideOf(p)).toBeCloseTo(1, 1);
  });
  it('the level check looks at every act\'s ground and names it: water, a shrine, a seam', () => {
    // GUARDS shared/battle.ts partsOf(): the acts' parts, `posts`
    const people = [spawn(K2, at(10, 0, 30), PI, { groupId: G })];
    const level = (east = EAST): Level => levelOf({ groupId: G, gap: 0.4, ground: [MID], acts: [{ ground: [MID, WEST] }, { keeper: K2, ground: [MID, east] }] } as unknown as Battle, people);
    const act2 = (l: Level): string => {
      const out = battleProblems(l);
      expect(out.length).toBeGreaterThan(0);
      for (const line of out) expect(line).toContain(`Battle ${G}, act 2:`);
      return out.join('\n');
    };
    expect(battleProblems(level()), 'a post in a quarter is on its ground').toEqual([]);
    expect(act2({ ...level(), zones: [zone('deepWater', box3(10, -2, 10, 12, 0, 12))] })).toContain('water');
    expect(act2({ ...level(), checkpoints: [{ id: 1, pos: at(10, 0, 10), shrine: true, quiet: [box3(9, 0, 9, 11, 0, 11)] }] as unknown as Level['checkpoints'] })).toContain('shrine');
    expect(act2(level(box3(4.5, 0, 0, 20, 0, 40)))).toContain('apart');
  });
  it('the level check: a mark off the ground, a strip of nothing, a second without a keeper', () => {
    // GUARDS gardenProblems: `starts`, `strip`, `second`
    const g = { ...garden(), ...byQuarters() } as unknown as GardenBattleV2, problems = (more: Partial<GardenBattleV2>) => gardenProblems({ ...g, ...more } as unknown as Battle).length;
    expect(problems({ starts: box3(-1, 0, 9, 1, 0, 11), strip: 4 })).toBe(0);
    expect(problems({ starts: box3(9, 0, 9, 11, 0, 11) })).toBe(1);
    expect(problems({ strip: 0 })).toBe(1);
    expect(problems({ acts: g.acts!.map((a, i) => (i ? a : { ...a, second: 9099 })) })).toBe(1);
  });
  it('the level check: a shrine, another battle, a zone that gives back and deep water on the strip, a sentence each; without the strip none is near enough', () => {
    // GUARDS shared/battle.ts stripProblems()
    const ground = [box3(-10, 0, 0, 10, 0, 20)], people = [spawn(K2, at(0, 0, 10), PI, { groupId: G })];
    const level = (strip: number | undefined, more: (l: Level) => Partial<Level>): Level => {
      const l = levelOf({ groupId: G, gap: 0.4, ground, acts: [{ keeper: K2 }], ...(strip === undefined ? {} : { strip }) } as unknown as Battle, people);
      return { ...l, ...more(l) };
    };
    const rows: [string, (l: Level) => Partial<Level>][] = [
      ['the quiet of shrine 1', () => ({ checkpoints: [{ id: 1, pos: at(13, 0, 6), shrine: true, quiet: [box3(12, 0, 5, 15, 3, 8)] }] as unknown as Level['checkpoints'] })],
      ['the ground of battle 91', (l) => ({ battles: [...l.battles!, { groupId: 91, gap: 0.4, ground: [box3(12, 0, 0, 30, 0, 20)] }] })],
      ['a zone that gives him back', () => ({ zones: [{ ...zone('deepWater', box3(12, -2, 5, 16, 0, 8)), returnOnly: true }] })],
      ['water deeper than', () => ({ zones: [zone('deepWater', box3(13, -2, 5, 16, 0, 8))] })],
    ];
    expect(battleProblems(level(4, () => ({})))).toEqual([]);
    for (const [says, more] of rows) {
      expect(battleProblems(level(undefined, more)), says).toEqual([]);
      const out = battleProblems(level(4, more));
      expect(out.length, `${says}: ${out.join(' | ')}`).toBe(1);
      expect(out[0]).toContain(`Battle ${G}: its strip of 4 m`);
      expect(out[0]).toContain(says);
    }
  });
  it('the level check: a zone that gives back and a shrine\'s quiet 1 m beyond an open edge are told, behind a wall on that edge they are not (Lead ae93a3d8)', () => {
    // GUARDS shared/battle.ts openStrip(): `lineOfSight`; its `lowestFloor` (the wall's own top is no floor to look from); stripProblems(): `reached()`
    const people = [spawn(K2, at(0, 0, 10), PI, { groupId: G })], ground = [box3(-10, 0, 0, 10, 0, 20)];
    const problems = (solids: Level['solids'], more: Partial<Level>): string[] =>
      battleProblems({ ...levelOf({ groupId: G, gap: 0.4, ground, acts: [{ keeper: K2 }], strip: 4 } as unknown as Battle, people, solids), ...more });
    const rows: [string, Partial<Level>][] = [
      ['a zone that gives him back', { zones: [{ ...zone('deepWater', box3(11, -2, 5, 16, 0, 8)), returnOnly: true }] }],
      ['the quiet of shrine 1', { checkpoints: [{ id: 1, pos: at(13, 0, 6), shrine: true, quiet: [box3(11, 0, 5, 15, 3, 8)] }] as unknown as Level['checkpoints'] }],
    ];
    for (const [says, more] of rows) {
      expect(problems([], more), `${says}, open`).toEqual([expect.stringContaining(says)]);
      expect(problems([solid(box3(10, 0, -6, 11, 10, 26))], more), `${says}, the ground ends at the 10 m wall's inner face`).toEqual([]);
      expect(problems([solid(box3(9, 0, -6, 10, 10, 26))], more), `${says}, ... at its outer face`).toEqual([]);
      expect(problems([solid(box3(10, 0, -6, 11, 10, 4)), solid(box3(10, 0, 9, 11, 10, 26))], more), `${says}, before a gap in the wall`).toEqual([expect.stringContaining(says)]);
    }
    // Lead 664ad19b: 3 m wall (scalable <= 8.2 m) STILL reported; 9 m wall (> 8.2 m) NOT reported; open deck at 6 m with nothing below STILL reported (low 1 m line free)
    const quiet = { checkpoints: [{ id: 1, pos: at(14, 0, 6), shrine: true, quiet: [box3(12, 0, 5, 16, 3, 8)] }] as unknown as Level['checkpoints'] };
    expect(problems([solid(box3(10, 0, -6, 11, 3, 26))], quiet), '3 m wall does not close strip edge').toEqual([expect.stringContaining('the quiet of shrine 1')]);
    expect(problems([solid(box3(10, 0, -6, 11, 9, 26))], quiet), '9 m wall closes strip edge').toEqual([]);
    expect(problems([solid(box3(9.5, 6, -6, 11.5, 9, 26))], quiet), 'open deck at 6 m leaves 1 m line free').toEqual([expect.stringContaining('the quiet of shrine 1')]);
  });
  it('wraith under passage.above: a throw from feet below above (chest above above) costs her a life (Lead 664ad19b)', () => {
    // GUARDS wisp/wraith.ts receiveHit(): `feetOfThrow(thrown)`
    const ROOF_ABOVE = 4;
    const spec: Battle = { groupId: G, gap: 0.4, ground: GROUND, passage: [{ boxes: [box3(-6, 0, 4, 6, 0, 16)], above: ROOF_ABOVE }] };
    const sp = spawn(9190, at(0, 0, 12), PI, { groupId: G, class: 'wisp', ground: [box3(-10, 0, 0, 10, 4, 20)] });
    const l = levelOf(spec, [sp]);
    const w = setupReal([], at(0, 0, 8), l, 0) as unknown as World;
    const wraith = createWraith(sp, l, { shuriken: createCombatKit().shuriken });
    w.sim.add(wraith);
    w.run(1.5);
    const hpBefore = wraith.hp();
    // Player feet at 3.3 m (< above 4 m), so chest/thrownFrom is 4.32 m (> above 4 m): must STILL count!
    const hit = { ...makeHit(w.player, wraith, { kind: 'shuriken', damage: 20, knockback: 0 }), thrownFrom: at(0, 3.3 + 1.02, 8) };
    const res = deliverHit(w.ctx(), wraith, hit);
    expect(res.applied, 'throw from feet below above counts on wraith').toBe(true);
    expect(wraith.hp(), 'costs wraith a life').toBeLessThan(hpBefore);
  });
  it('before it begins, between two acts and once it is won no clock runs, nothing is said and no edge holds anybody, wherever in the garden he stands', () => {
    // GUARDS battle.ts between(): `claim`, `walks`; shared/battle.ts unbegun()
    const p = new Play(0.5, [], byQuarters({ starts: box3(-1, 0, 9, 1, 0, 11), strip: 4 })), world = p.w.sim.physics, she = p.men.get(TOWER[0])!.actor;
    p.w.sim.level.spawns.enemies.push(spawn(9990, at(0, 0, -10), PI, { groupId: 5 }));
    const stranger = Object.assign(man(9990, 0, -10).actor, { groupId: 5 }), PLACES = [[-15, 20], [0, 20], [15, 20], [-23, 20]] as const;
    const edges = () => [edgeBetween(p.ctx(), she, p.w.player), hitCrossesEdge(p.ctx(), she, p.w.player.id), edgeBetween(p.ctx(), stranger, p.w.player)];
    // 1. off the mark
    for (const [x, z] of PLACES) {
      stand(p, x, z);
      p.run(1);
      expect([p.state(), p.calls.length, p.entrances.length, p.b.away(), outsideOf(p)], `before, ${x}`).toEqual(['waiting', 0, 0, null, 0]);
      expect([edgeBetween(p.ctx(), stranger, p.w.player), wrongSide(world, stranger, x, z), wrongSide(world, stranger, 0, 10)], `before, ${x}: a stranger`).toEqual([false, false, false]);
    }
    p.enter();
    p.run(3);
    expect([p.state(), edgeBetween(p.ctx(), stranger, p.w.player), wrongSide(world, stranger, 0, 10)], 'begun, he is held').toEqual(['fighting', true, true]);
    p.leave(0);
    p.step();
    expect(p.entrances.at(-1)!.act).toBe(2);
    // 2. the 4 s after a keeper's fall (act 2 was the east's)
    stand(p, 15, 20);
    p.run(1);
    const was = outsideOf(p);
    p.hp(K2, 0);
    p.step();
    for (const [x, z] of PLACES) {
      stand(p, x, z);
      p.run(0.75);
      expect([outsideOf(p), p.b.away(), p.entrances.at(-1)!.act], `between, ${x}`).toEqual([was, null, 2]);
      expect(edges().slice(0, 2), `between, ${x}`).toEqual([false, false]);
    }
    stand(p, 15, 5);
    expect(p.until(() => p.entrances.at(-1)!.act === 3, 3)).toBeLessThan(3);
    p.run(GARDEN.actGraceSec + 1);
    expect(outsideOf(p), 'act 3 is the west\'s: the clock runs again').toBeGreaterThan(was + 0.9);
    expect(p.b.away()).not.toBeNull();
    // 3. won
    stand(p, 0, 20);
    p.hp(K3, 0);
    expect(p.until(() => p.entrances.at(-1)!.act === 4, 6)).toBeLessThan(6);
    p.hp(K4, 0);
    p.step();
    expect(p.state()).toBe('won');
    for (const [x, z] of [...PLACES, [40, 20]] as const) {
      stand(p, x, z);
      p.run(3);
      expect([p.state(), p.b.away(), p.resets, ...edges(), wrongSide(world, stranger, 0, 10)], `won, ${x}`).toEqual(['won', null, 0, false, false, false, false]);
    }
  });
  it('the live battles of seed 1: no far keeper inherits the caster’s share, and their ground is the boxes it was, at every height', () => {
    // GUARDS shared/battle.ts onActiveGround(), battleProblems(): each new line asks for its own field first
    const level = buildJourney(1), world = new PhysicsWorld(level);
    expect(battleProblems(level)).toEqual([]);
    expect(level.battles?.length ?? 0).toBeGreaterThan(0);
    const inheritors = level.battles!.flatMap(({ groupId, lanes, acts }) => (acts ?? []).flatMap(({ caster, keeper }, i) =>
      caster === undefined && keeper !== undefined && lanes?.far.includes(keeper) ? [{ groupId, act: i + 1, keeper }] : []));
    console.log('[battle] seed 1 far keepers without a named caster:', inheritors);
    expect(inheritors).toEqual([]);
    const counted = level.battles!.flatMap(({ groupId, acts }) => (acts ?? []).flatMap(({ later }, i) =>
      later?.some(({ when }) => when.kind === 'fallenCount' || when.kind === 'healthAt') ? [{ groupId, act: i + 1 }] : []));
    console.log('[battle] seed 1 counted and health waves:', counted);
    expect(counted).toEqual([]);
    const split = level.battles!.flatMap(({ groupId, acts }) => (acts ?? []).flatMap(({ later }, i) =>
      later?.some(({ when }) => when.kind === 'engagedOn' && when.fallbackBox) ? [{ groupId, act: i + 1 }] : []));
    console.log('[battle] seed 1 acts with a separate siege timer:', split);
    expect(split).toEqual([]);
    for (const raw of level.battles ?? []) {
      const b = battleOf(level, raw.groupId)!, ground = b.ground ?? [], off: string[] = [];
      expect([b.acts, b.starts, b.strip, b.passage, b.groundWhileAlive], `battle ${b.groupId}`).toEqual([undefined, undefined, undefined, undefined, undefined]);
      for (const q of ground) for (let x = q.min.x - 3; x <= q.max.x + 3; x += 0.75) for (let z = q.min.z - 3; z <= q.max.z + 3; z += 0.75) for (const y of [undefined, q.min.y, q.min.y + 8, q.max.y + 5])
        if (onActiveGround(world, b, x, z, y) !== onGround(ground, x, z)) off.push(`(${x}, ${y}, ${z})`);
      expect(off, `battle ${b.groupId}`).toEqual([]);
    }
  }, 60_000);
});

describe('the garden by quarters: the strip', () => {
  it('the arena holds a landed member, not a call, a future keeper on the strip, or anyone between acts or after restart', () => {
    const p = new Play(0.5, [], byQuarters({ strip: 4 })), world = p.w.sim.physics;
    const red = { groupId: G, id: WALL[1][0] }, keeper = p.men.get(K2)!.actor;
    const here = () => [arrivedInAct(world, red), arrivedInAct(world, keeper)];
    expect(here()).toEqual([false, false]);
    p.enter();
    p.step();
    expect(p.calls[0].ids).toContain(red.id);
    expect(here(), 'called but still on the way').toEqual([false, false]);
    p.run(3);
    expect(here()).toEqual([true, false]);
    expect(inArena(world, red, 8, 20)).toBe(true);
    expect(inArena(world, red, 8.01, 20)).toBe(false);
    expect(inArena(world, keeper, 15, 20)).toBe(true);
    p.leave(0);
    p.step();
    expect(here()).toEqual([false, true]);
    expect(inArena(world, keeper, -15, 20)).toBe(false);
    p.hp(K2, 0);
    p.step();
    expect(here()).toEqual([false, false]);
    const next = p.men.get(K3)!.actor;
    p.run(GARDEN.actGapSec + 0.5);
    expect(arrivedInAct(world, next)).toBe(true);
    p.b.restart(G);
    expect(arrivedInAct(world, next)).toBe(false);
  });
  it('on it he is warned from the first step, the clock stands and he is still in the fight; beyond it the clock runs', () => {
    // GUARDS battle.ts step(): `strip` and its awayNow; shared/battle.ts onActiveGround(): `onGround(act, x, z, v2.strip)`
    const p = new Play(0.5, [], byQuarters({ strip: 4 })), warned = (left: number) => ({ groupId: G, left, of: 10, visit: 0, warning: true });
    p.enter();
    p.run(2);
    const red = p.men.get(p.company()[0])!.actor;
    stand(p, -23, 20);
    p.step();
    expect(p.b.away()).toEqual(warned(10));
    p.run(12);
    expect([p.b.away(), outsideOf(p), p.resets, edgeBetween(p.ctx(), red, p.w.player)]).toEqual([warned(10), 0, 0, false]);
    stand(p, -24.5, 20);
    p.run(2);
    const far = p.b.away()!;
    expect(far.warning).toBeUndefined();
    expect(far.left).toBeCloseTo(8, 1);
    expect(far.visit).toBeCloseTo(2, 1);
    expect(edgeBetween(p.ctx(), red, p.w.player)).toBe(true);
    stand(p, -23, 20);
    p.run(2);
    expect(p.b.away(), 'it stands where it was').toEqual(warned(far.left));
    p.enter();
    p.step();
    expect(p.b.away()).toBeNull();
  });
  it('real reds come after him on the strip, and his star wounds them from there', () => {
    // GUARDS shared/battle.ts memberGround(): the strip; heldGround()
    const reds = WALL[1], f = real([...reds.map((id, i) => who(id, i * 3 - 4.5, 12)), who(K2, 0, 36)], [{ ground: GROUND }, { keeper: K2, ground: GROUND }], [{ ids: [...reds] }], [], { strip: 4 } as unknown as Partial<BattleWithParts>);
    f.run(3);
    Object.assign(f.he, at(0, 0, -3));
    const told = f.tells(...reds).length;
    let near = Infinity;
    f.run(20, () => void (near = Math.min(near, ...reds.map((id) => distXZ(f.of(id).pos, f.he)))));
    expect(f.tells(...reds).length).toBeGreaterThan(told);
    expect(near, 'they step out to him').toBeLessThan(3);
    expect(f.b.reports()[0].outside).toBe(0);
    const red = f.of(reds[0]), hp = hpOf(red).hp;
    deliverHit(f.w.ctx(), red, { ...makeHit(f.w.player, red, { kind: 'shuriken', damage: 1, knockback: 0 }), thrownFrom: { ...f.he } });
    expect(hpOf(red).hp).toBeLessThan(hp);
  });
  it('the heaviest blows of a Berserker and a Ronin at the very edge leave him on the strip', () => {
    // GUARDS the 4 m themselves: whoever makes a knockback stronger has to look here
    const R = BERSERKER.rush.knockback, D = WANDERER.draw.knockback, blows: [string, number, number, boolean][] = [
      ['rush', R, 4, true], ['chop', BERSERKER.chop.knockback, 0, true], ['combo', BERSERKER.combo.knockback, 0, false], ['draw', D * 0.7, D * 0.7, true], ['cut', WANDERER.cut.knockback, 0, false],
    ];
    for (const [name, out, side, heavy] of blows) {
      const w = setupReal([], at(0, 0, 0.01), flatLevel(), 0);
      w.run(0.5);
      const from = w.player.pos.z, lift = name === 'rush' || name === 'draw' ? 0.3 * (name === 'rush' ? R : D) : 0.35 * out;
      const hit = { ...makeHit({ id: 9999, pos: at(0, 0, 2) }, w.player, { kind: heavy ? 'enemyRush' : 'enemySlash', damage: 1, heavy, knockback: 0 }), knockback: at(side, lift, -out) };
      expect(deliverHit(w.ctx(), w.player, hit).applied, name).toBe(true);
      let least = from;
      w.run(1.5, emptyInput(), () => void (least = Math.min(least, w.player.pos.z)));
      expect(least, `${name} moves him`).toBeLessThan(from - 0.3);
      expect(onGround(GROUND, 0, least, 4), `${name}: ${least.toFixed(2)}`).toBe(true);
    }
  });
  it('a passage within the strip stays a passage: nothing for 2.5 s, then the clock and the visit begin together', () => {
    // GUARDS shared/battle.ts onActiveGround(): `!b.passage?.some(...)`; battle.ts step(): the passage's `continue` before awayNow
    const p = new Play(0.5, [], { ...byQuarters({ strip: 4 }), passage: [{ boxes: [box3(-26, 0, 10, -20, 0, 18)], below: 4 }] });
    p.enter();
    p.run(1);
    stand(p, -22, 14);
    for (let i = 0; i < Math.round(2.5 / FIXED_DT); i++) {
      p.step();
      expect(p.b.away()).toBeNull();
    }
    p.run(0.5);
    const away = p.b.away()!;
    expect(away.warning).toBeUndefined();
    expect(away.visit).toBeCloseTo(0.5, 1);
    expect(away.visit).toBeCloseTo(outsideOf(p), 9);
  });
  it('a tower whose archers are dead is outside at once, however near the ground it stands', () => {
    // GUARDS shared/battle.ts onActiveGround(): `shut`
    const p = new Play(0.5, [], { ...byQuarters({ strip: 4 }), groundWhileAlive: [{ boxes: [box3(-24, 0, 0, -20, 5, 40)], ids: [...TOWER] }] });
    p.enter();
    p.run(1);
    stand(p, -22, 20, 5);
    p.run(1);
    expect([p.b.away(), outsideOf(p)]).toEqual([null, 0]);
    for (const id of TOWER) p.hp(id, 0);
    p.run(1);
    expect(outsideOf(p)).toBeGreaterThan(0.9);
    expect(p.b.away()!.warning).toBeUndefined();
  });
});

describe('the garden by quarters: the fight goes with him', () => {
  const HERS = 9020, BOW = 9025, MATE = 9026, FAR = -20;
  /** The walk is act 2: its warden K3, and two who have come (they end it too). Act 1 was K2's and HERS's, act 3 is K4's. The ground of all three ends at z 0: beyond it is the river. */
  const acts = (): BigAct[] => [{ keeper: K2, company: [HERS], ground: GROUND }, { keeper: K3, company: [BOW, MATE], ends: 'all', ground: GROUND }, { keeper: K4, ground: GROUND }];
  const play = (more: object = {}, climb = 0.5): Play => new Play(climb, [], { acts: acts(), waves: [], ...more } as unknown as Partial<BattleWithParts>);
  /** Act 2 is open, he has been on its ground, and whoever comes has come (`climb`: Infinity, nobody). */
  const walk = (more: object = {}, climb = 0.5): Play => {
    const p = play(more, climb);
    p.enter();
    p.step();
    p.hp(K2, 0);
    expect(p.until(() => p.entrances.at(-1)!.act === 2, 6)).toBeLessThan(6);
    p.run(GARDEN.actGraceSec + 1);
    expect([p.state(), outsideOf(p), p.b.away()]).toEqual(['fighting', 0, null]);
    return p;
  };
  const place = (p: Play, id: number, x: number, z: number): void => void Object.assign(p.men.get(id)!.actor.pos, { x, z });
  const warn = (p: Play, id: number, duration = 0.9): void => p.w.sim.events.emit('enemyTelegraph', { enemyId: id, pos: { ...p.men.get(id)!.actor.pos }, kind: 'shoot', duration });
  /** From here on the clock runs in every step, and it starts over in the very one that fills the ten seconds. */
  const startsOver = (p: Play, used: number, why = ''): void => {
    p.run(BATTLE.outside - used - FIXED_DT);
    expect([p.resets, p.state()], `${why}: one step short`).toEqual([0, 'fighting']);
    p.step();
    expect([p.resets, p.state()], `${why}: ten seconds`).toEqual([1, 'waiting']);
  };
  /** Only the archer is left of the walk. */
  const lastArcher = (): Play => {
    const p = walk();
    p.hp(K3, 0);
    p.hp(MATE, 0);
    p.step();
    expect([p.state(), p.fights(BOW), p.entrances.at(-1)!.act]).toEqual(['fighting', true, 2]);
    return p;
  };
  const listeners = (p: Play, type: string): number => (p.w.sim.events as unknown as { handlers: Map<string, Set<unknown>> }).handlers.get(type)?.size ?? 0;

  it('two unaware archers just beside him off the ground do not keep the act open', () => {
    const p = walk();
    stand(p, 0, FAR);
    place(p, BOW, 1.9, FAR);
    place(p, MATE, -2.5, FAR);
    for (const id of [BOW, MATE]) Object.assign(p.men.get(id)!.actor, { awareness: () => 'unaware' });
    startsOver(p, 0);
  });
  it('a close follower who loses him stops holding the clock even while searching; a fresh warning still counts', () => {
    const p = lastArcher();
    stand(p, 0, FAR);
    place(p, BOW, 0, FAR + 2);
    p.run(12);
    expect([outsideOf(p), p.resets]).toEqual([0, 0]);
    Object.assign(p.men.get(BOW)!.actor, { awareness: () => 'searching' });
    p.step();
    expect(outsideOf(p)).toBeCloseTo(FIXED_DT, 9);
    warn(p, BOW);
    p.run(GARDEN.followWarnSec);
    expect(outsideOf(p)).toBeCloseTo(FIXED_DT, 9);
    startsOver(p, FIXED_DT);
  });
  it('the last archer of the walk comes after him across the river: within 12 m the clock stands and gives nothing back, beyond that it runs on', () => {
    // GUARDS battle.ts step(): `garden?.follows(ctx, left)`; Garden.follows: GARDEN.followWithin
    const p = lastArcher();
    stand(p, 0, FAR);
    p.run(3);
    const used = outsideOf(p);
    expect(used).toBeCloseTo(3, 9);
    place(p, BOW, 0, FAR + GARDEN.followWithin);
    p.run(30);
    expect([outsideOf(p), p.resets, p.b.away()]).toEqual([used, 0, { groupId: G, left: 10 - used, of: 10, visit: used }]);
    place(p, BOW, 0, FAR + GARDEN.followWithin + 0.1);
    p.step();
    expect(outsideOf(p)).toBeCloseTo(used + FIXED_DT, 9);
    startsOver(p, 3 + FIXED_DT);
  });
  it('... or shoots at him again and again from 50 m: it stands for 4 s from each warning, and not a step longer', () => {
    // GUARDS Garden.watchEngagement: 'enemyTelegraph'; Garden.follows: GARDEN.followWarnSec, whatever the distance
    const p = lastArcher();
    place(p, BOW, 0, 30);
    stand(p, 0, FAR);
    for (let i = 0; i < 10; i++) {
      warn(p, BOW);
      p.run(GARDEN.followWarnSec - 0.5);
    }
    p.run(0.5);
    expect([outsideOf(p), p.resets]).toEqual([0, 0]);
    p.step();
    expect(outsideOf(p)).toBeCloseTo(FIXED_DT, 9);
    warn(p, BOW, 0); // (called off: no warning)
    p.step();
    expect(outsideOf(p)).toBeCloseTo(2 * FIXED_DT, 9);
    startsOver(p, 2 * FIXED_DT);
  });
  it('the warden steps out after him: the clock stands while he lives, and runs from the step of his fall', () => {
    // GUARDS Garden.takesPart: `leads`; Garden.follows: `left`
    const p = walk();
    place(p, K3, 0, FAR + 8);
    stand(p, 0, FAR);
    p.run(15);
    expect([outsideOf(p), p.resets]).toEqual([0, 0]);
    p.hp(K3, 0);
    p.step();
    expect(outsideOf(p)).toBeCloseTo(FIXED_DT, 9);
    startsOver(p, FIXED_DT);
  });
  it('one who has only just come, and never set foot on the ground, counts as well', () => {
    // GUARDS Garden.takesPart: `called`, not `landed`
    const p = walk({}, Infinity);
    p.men.set(BOW, man(BOW, 0, FAR + 8));
    stand(p, 0, FAR);
    p.run(15);
    expect([outsideOf(p), p.resets]).toEqual([0, 0]);
  });
  it('one in plain view beyond 12 m who does nothing holds nothing, nor does anybody near him who has stayed on the ground: ten seconds to the step', () => {
    const p = walk();
    place(p, BOW, 0, -6);
    stand(p, 0, FAR);
    expect(inPicture(p.ctx(), at(0, 0.85, -6))).toBe(true);
    startsOver(p, 0, 'far');
    const q = walk();
    place(q, K3, 0, 1);
    place(q, BOW, 2, 0);
    stand(q, 0, -2);
    startsOver(q, 0, 'inside');
  });
  it('beyond a strip only a warning holds the clock, even with an alert pursuer two metres away', () => {
    const p = walk({ strip: 4 });
    stand(p, 0, -3);
    p.run(1);
    expect(p.b.away()).toEqual({ groupId: G, left: 10, of: 10, visit: 0, warning: true });
    stand(p, 0, -5);
    place(p, K3, 0, -3);
    p.run(2);
    expect(outsideOf(p)).toBeCloseTo(2, 9);
    warn(p, K3);
    p.run(GARDEN.followWarnSec);
    expect(outsideOf(p)).toBeCloseTo(2, 9);
    startsOver(p, 2);
  });
  it('a warning dies with whoever gave it', () => {
    const p = walk();
    stand(p, 0, FAR);
    warn(p, BOW);
    p.run(1);
    expect(outsideOf(p)).toBe(0);
    p.hp(BOW, 0);
    p.step();
    expect(outsideOf(p)).toBeCloseTo(FIXED_DT, 9);
  });
  it('nobody of another season, broken off or in no act holds it, near him or warning', () => {
    // GUARDS Garden.takesPart
    for (const [who, id] of [['broken off with act 1', HERS], ['the keeper of act 3', K4], ['an archer of the tower', TOWER[0]]] as const) {
      const p = walk();
      if (!p.men.has(id)) p.men.set(id, man(id, 0, 0));
      place(p, id, 0, FAR + 5);
      stand(p, 0, FAR);
      warn(p, id);
      startsOver(p, 0, who);
    }
  });
  it('the ten seconds are added up over all his ways out, whatever has stood between', () => {
    const p = walk();
    stand(p, 0, FAR);
    p.run(4);
    warn(p, BOW);
    p.run(GARDEN.followWarnSec);
    expect(outsideOf(p)).toBeCloseTo(4, 9);
    p.enter();
    p.run(2);
    expect(outsideOf(p)).toBeCloseTo(4, 9);
    stand(p, 0, FAR);
    startsOver(p, 4);
  });
  it('the 4 s are the garden\'s own: they stand while an entrance is shown', () => {
    // GUARDS Garden.warnedAt: by `t`
    const p = walk();
    stand(p, 0, FAR);
    warn(p, BOW);
    p.run(1);
    p.b.holdEntrance(p.ctx(), G);
    p.run(10);
    p.b.releaseEntrance(p.ctx(), G);
    p.run(GARDEN.followWarnSec - 1);
    expect(outsideOf(p)).toBe(0);
    p.step();
    expect(outsideOf(p)).toBeCloseTo(FIXED_DT, 9);
  });
  it('acts without a ground of their own: as it was, and nobody listens', () => {
    const p = new Play().to(2, 2);
    place(p, K2, 0, -4);
    stand(p, 0, -5);
    warn(p, K2);
    expect(listeners(p, 'enemyTelegraph')).toBe(0);
    startsOver(p, 0);
  });
  it('one listener while an act is open, none between two, after a new start or once it is won', () => {
    // GUARDS Garden.watchEngagement: `stopWatching`
    const p = play(), n = () => listeners(p, 'enemyTelegraph');
    p.run(1);
    expect(n(), 'not begun').toBe(0);
    p.enter();
    p.step();
    expect(n(), 'act 1').toBe(1);
    p.hp(K2, 0);
    p.step();
    expect(n(), 'between').toBe(0);
    expect(p.until(() => p.entrances.at(-1)!.act === 2, 6)).toBeLessThan(6);
    expect(n(), 'act 2').toBe(1);
    p.run(1);
    for (const id of [K3, BOW, MATE]) p.hp(id, 0);
    p.step();
    expect(n(), 'between').toBe(0);
    expect(p.until(() => p.entrances.at(-1)!.act === 3, 6)).toBeLessThan(6);
    expect(n(), 'act 3').toBe(1);
    p.hp(K4, 0);
    p.step();
    expect([p.state(), n()]).toEqual(['won', 0]);
    const q = walk();
    q.b.restart(G);
    expect(listeners(q, 'enemyTelegraph'), 'a new start').toBe(0);
  });
  it('beside a siege that waits for a blow both are heard, and both are let go', () => {
    // GUARDS Garden.watchEngagement: 'hit' and 'enemyTelegraph' together
    const when = { kind: 'engagedOn' as const, id: K2, box: box3(-20, 0, 0, 20, 4, 40), fallbackBox: box3(-3, 3, 25, 3, 4, 30) };
    const p = play({ acts: [{ keeper: K2, mains: [K2], ground: GROUND, later: [{ ids: [...RES], when }] }], hides: HIDES }), before = listeners(p, 'hit');
    p.enter();
    p.step();
    expect([listeners(p, 'hit') - before, listeners(p, 'enemyTelegraph')]).toEqual([1, 1]);
    stand(p, 0, FAR);
    warn(p, K2);
    p.run(1);
    expect(outsideOf(p)).toBe(0);
    p.enter();
    p.w.sim.events.emit('hit', { attackerId: p.w.player.id, targetId: K2, damage: 1, kind: 'shuriken', pos: at(0, 0, 20), dir: at(0, 0, 1), killed: false, heavy: false });
    expect(p.step().arrivals?.map((a) => a.ids)).toEqual([[...RES]]);
    p.hp(K2, 0);
    p.step();
    expect([p.state(), listeners(p, 'hit') - before, listeners(p, 'enemyTelegraph')]).toEqual(['won', 0, 0]);
  });
});

describe('the garden by quarters: who comes at him', () => {
  it('a Berserker 78 m from the mark comes all the way, though he sees 26 m: alert throughout, and at him within 11 s of his entrance', () => {
    // GUARDS Garden.keepTold (without it he loses him 3.1 s after his entrance, and walks home)
    const FIELD = [box3(-20, 0, -45, 20, 0, 45)], f = real([who(K2, 0, 40, 'berserker')], [{ keeper: K2, ground: FIELD }], [], [], { ground: FIELD, starts: box3(-1, 0, -39, 1, 0, -37) } as unknown as Partial<BattleWithParts>);
    Object.assign(f.he, at(0, 0, -38));
    expect(f.step().entrance).toEqual([{ groupId: G, act: 1, keeper: K2 }]);
    f.b.holdEntrance(f.w.ctx(), G);
    const k = f.of(K2) as Member;
    f.run(k.enter!(f.w.ctx(), at(0, 0, 41), at(0, 0, 40)));
    f.b.releaseEntrance(f.w.ctx(), G);
    expect(distXZ(k.pos, f.he)).toBeGreaterThan(77);
    const from = f.w.sim.time;
    expect(f.run(11, () => {
      expect(k.awareness?.(), `${(f.w.sim.time - from).toFixed(2)} s after it, ${distXZ(k.pos, f.he).toFixed(1)} m off`).toBe('alert');
      return distXZ(k.pos, f.he) <= 4;
    }), `after 11 s he is ${distXZ(k.pos, f.he).toFixed(1)} m off`).toBe(true);
  });
  it('he is told of once a second, on the act\'s ground only; not whoever waits, and not while he is phased', () => {
    // GUARDS Garden.keepTold: `GARDEN.tellSec`, `onActiveGround`, `isPhased`, `this.waiting`
    const p = new Play(0.5, [], byQuarters()).to(2, 1), told = new Map<number, number>();
    for (const id of [K2, K3]) Object.assign(p.men.get(id)!.actor, { notice: () => void told.set(id, (told.get(id) ?? 0) + 1) });
    const words = (secs: number): number => {
      told.clear();
      p.run(secs);
      expect(told.get(K3), 'his act has not come').toBeUndefined();
      return told.get(K2) ?? 0;
    };
    expect(Math.abs(words(5) - 5)).toBeLessThanOrEqual(1);
    stand(p, 0, -5);
    expect(words(3)).toBe(0);
    p.enter();
    expect(words(0.1), 'as he comes back').toBe(1);
    const he = p.w.player as unknown as { stealth(): object }, own = he.stealth;
    he.stealth = () => ({ sneaking: false, hidden: true, noiseRadius: 0, untargetable: true, phased: true });
    expect(words(3)).toBe(0);
    he.stealth = own;
    expect(words(0.1)).toBe(1);
  });
  const up = (f: ReturnType<typeof real>, of: readonly number[]) => of.filter((id) => (f.of(id) as Member).hp!() > 0);
  it('of four archers without couldDraw one at a time may shoot; her turn passes on, and at once when she falls', () => {
    // GUARDS Garden.bows: the original rotation when nobody answers the readiness question.
    const bows = ids(9020, 4), f = real([...bows.map((id, i) => who(id, i * 6 - 9, 30, 'archer')), who(K2, 0, 38)], [{ keeper: K2, company: bows, press: 4 } as GardenAct], [], bows);
    for (const id of bows) Object.assign(f.of(id), { couldDraw: undefined });
    const free = () => up(f, bows).filter((id) => heldTo(f.turn()).get(id) !== Infinity), had = new Set<number>();
    f.run(0.1); // (they are called in the first step and down in the second)
    f.run(25, () => {
      expect(free().length).toBe(1);
      had.add(free()[0]);
    });
    expect(had.size, 'they take turns').toBeGreaterThan(1);
    expect(f.tells(...bows).length).toBeGreaterThan(1);
    for (let left = 3; left > 0; left--) {
      const her = free()[0];
      f.fell(her);
      f.step();
      expect(free().length, `${left} left`).toBe(1);
      expect(free()[0]).not.toBe(her);
    }
  });
  const PAIR = [9044, 9045];
  /** Winter: the ronin pair, two others, and it ends with all of them. */
  const winter = (): Play => {
    const p = new Play(0.5, [], { acts: [{ keeper: K2, second: K3, company: [...PAIR], ends: 'all', press: 2 }], waves: [] } as unknown as Partial<BattleWithParts>);
    p.enter();
    p.step();
    return p;
  };
  const pair = (p: Play) => [p.fights(K2), p.fights(K3)];
  it('one ronin fights and the other stands by: they change after 3 hits, after 12 s, and when he strikes the one who waits', () => {
    // GUARDS Garden.change: `d.hits >=`, `d.t >=`, `struck`; turn.ts limit(): `this.press`
    const p = winter(), turn = () => squadFor(p.w.sim.physics, G).turn!;
    expect([pair(p), heldTo(turn()).get(K3), turn().limit(p.t)?.max]).toEqual([[true, false], Infinity, 2]);
    for (const [hp, still] of [[90, true], [80, true], [70, false]] as const) {
      p.hp(K2, hp);
      p.step();
      expect(pair(p), `at ${hp}`).toEqual([still, !still]);
    }
    expect(heldTo(turn()).get(K2)).toBe(Infinity);
    expect(heldTo(turn()).get(K3)).toBeLessThan(p.t + 1);
    const s = p.until(() => p.fights(K2), 20);
    expect(s).toBeGreaterThan(GARDEN.duelSwapSec - TICKS);
    expect(s).toBeLessThan(GARDEN.duelSwapSec + TICKS);
    expect(pair(p)).toEqual([true, false]);
    const k3 = p.men.get(K3)!.actor;
    expect(deliverHit(p.ctx(), k3, makeHit(p.w.player, k3, { kind: 'swipe', damage: 10, knockback: 0 })).applied, 'he turns that blow').toBe(false);
    p.step();
    expect(pair(p)).toEqual([false, true]);
  });
  it('the one who fights falls and the other takes over; the act is over when everybody of it is down, not its keeper', () => {
    // GUARDS Garden.change: `fallen.has(d.on)`; Garden.done and Garden.allDown
    const p = winter();
    p.run(2);
    p.hp(K2, 0);
    p.step();
    expect([pair(p), p.state(), p.offs]).toEqual([[false, true], 'fighting', []]);
    p.run(GARDEN.actGapSec + 1);
    p.hp(K3, 0);
    p.run(1);
    p.leave(1);
    p.run(5);
    expect([p.state(), p.offs, p.resets]).toEqual(['fighting', [], 0]);
    p.leave(0);
    p.step();
    expect([p.state(), p.won?.won]).toEqual(['won', [G]]);
  });
  it('a new attempt: the keeper fights again, his second stands by, and nobody is held from before', () => {
    // GUARDS Garden.dismiss: setStandsBy(..., false); Garden.reset: `this.duel`
    const p = winter();
    p.run(GARDEN.duelSwapSec + 1);
    expect(pair(p)).toEqual([false, true]);
    p.b.restart(G);
    expect(pair(p)).toEqual([true, true]);
    for (const id of PAIR) p.men.delete(id);
    p.step();
    expect(pair(p)).toEqual([true, false]);
  });
  const whites = ids(9050, 4);
  const snow = (more: Partial<GardenActV2>) => {
    const f = real([who(K2, 0, 38), ...whites.map((id, i) => who(id, i * 8 - 12, 30, 'phantom'))], [{ keeper: K2, company: whites, ...more } as GardenAct], [], []);
    return { f, active: () => up(f, whites).filter((id) => !standsBy(f.w.sim.physics, { id })) };
  };
  it('one white at a time while the keeper lives, two after him; the next comes as one falls', () => {
    // GUARDS Garden.loose: `GARDEN.whitesUp`
    const { f, active } = snow({ ends: 'all' });
    f.run(2, () => expect(active().length).toBe(1));
    f.fell(active()[0]);
    f.step();
    expect(active().length).toBe(1);
    f.fell(K2);
    f.step();
    expect(active().length).toBe(2);
    f.fell(active()[0]);
    f.step();
    expect(active().length).toBe(2);
    expect(f.b.reports()[0].state).toBe('fighting');
  });
  it('without any of the new fields nobody is kept back: all the whites and all the archers at once', () => {
    // GUARDS Garden.quarters
    const { f, active } = snow({});
    f.run(1);
    expect(active()).toEqual(whites);
    const bows = ids(9020, 3), g = real([...bows.map((id, i) => who(id, i * 6 - 6, 30, 'archer')), who(K2, 0, 38)], [{ keeper: K2, company: bows }], [], bows);
    g.run(2);
    expect(bows.filter((id) => heldTo(g.turn()).get(id) === Infinity)).toEqual([]);
  });
  it('groundWhileAlive with act-company archers (Garrison 9b55164c, Lead e2ddeb8e): accepted by battleProblems (unknown id still refused); balcony is outside in spring, ground in autumn while an archer lives, outside again after the last falls and after restart', () => {
    // GUARDS shared/battle.ts battleProblems(): planned ids in acts[k].company; battle.ts syncDeferredParts/closeParts
    const AUTUMN_BOWS = [9085, 9086, 9087, 9088];
    const BALCONY_BOX = [box3(20, 0, 10, 28, 0, 20)];
    const actSpec: Battle = {
      groupId: G,
      gap: 0.4,
      ground: GROUND,
      groundWhileAlive: [{ boxes: BALCONY_BOX, ids: AUTUMN_BOWS, above: 4 }],
      acts: [{ keeper: K2 }, { keeper: K3, company: AUTUMN_BOWS }],
      waves: [],
    };
    const l = levelOf(actSpec, [spawn(K2, at(0, 0, 15), PI, { groupId: G }), spawn(K3, at(0, 0, 20), PI, { groupId: G })]);
    // 1. battleProblems accepts AUTUMN_BOWS in acts[1].company, and still refuses an id neither spawned nor planned
    expect(battleProblems(l).filter((m) => m.includes('groundWhileAlive'))).toEqual([]);
    const bad = levelOf({ ...actSpec, groundWhileAlive: [{ boxes: BALCONY_BOX, ids: [...AUTUMN_BOWS, 9999], above: 4 }] }, l.spawns.enemies);
    expect(battleProblems(bad).filter((m) => m.includes('groundWhileAlive'))).toEqual([expect.stringMatching(/9999, who is not one of its members/)]);
    // 2. Runner: in act 1 (spring, before AUTUMN_BOWS arrive), standing on balcony (y=5 >= above=4) is OUTSIDE
    const w = setup([], at(0, 0, 10), l), b = new Battles(w.sim.level);
    const k2 = man(K2, 0, 15), k3 = man(K3, 0, 20);
    const bows = AUTUMN_BOWS.map((id, i) => man(id, 24, 12 + i * 2));
    let spawnedBows = false;
    const stepAt = (x: number, y: number, z: number, secs: number) => {
      for (let i = 0; i < Math.round(secs * 60); i++) {
        Object.assign(w.player.pos, { x, y, z });
        w.player.vel.y = 0;
        w.step(emptyInput());
        Object.assign(w.player.pos, { x, y, z });
        const actors = [w.player, k2.actor, k3.actor, ...(spawnedBows ? bows.map((m) => m.actor) : [])];
        const res = b.step({ ...w.ctx(), actors });
        if (res.arrivals?.some((a) => a.ids.includes(AUTUMN_BOWS[0]))) spawnedBows = true;
      }
    };
    stepAt(0, 0, 10, 0.2); // start act 1 on GROUND
    expect(b.reports()[0].state).toBe('fighting');
    stepAt(24, 5, 15, 2); // balcony during spring -> outside clock runs!
    expect(b.reports()[0].outside, 'spring: balcony is outside').toBeGreaterThan(1.9);
    // 3. Fall K2 -> act 2 (autumn) opens after actGapSec -> AUTUMN_BOWS arrive -> balcony is GROUND (clock stops)
    k2.hp = 0;
    stepAt(0, 0, 10, GARDEN.actGapSec + 0.5);
    expect(spawnedBows, 'autumn archers arrived').toBe(true);
    const beforeAutumnBalcony = b.reports()[0].outside;
    stepAt(24, 5, 15, 2); // balcony during autumn with archers alive -> GROUND!
    expect(b.reports()[0].outside, 'autumn with archers alive: balcony is ground').toBeCloseTo(beforeAutumnBalcony, 2);
    // 4. Last autumn archer falls -> balcony is OUTSIDE again from the next step
    for (const m of bows) m.hp = 0;
    stepAt(24, 5, 15, 2);
    expect(b.reports()[0].outside, 'after last autumn archer falls: balcony is outside again').toBeGreaterThan(beforeAutumnBalcony + 1.8);
    // 5. After restart (new attempt in spring), balcony is OUTSIDE again until autumn comes
    b.restart(G);
    k2.hp = 100;
    k3.hp = 100;
    for (const m of bows) m.hp = 100;
    spawnedBows = false;
    stepAt(0, 0, 10, 0.2);
    stepAt(24, 5, 15, 2);
    expect(b.reports()[0].outside, 'after restart in spring: balcony is outside again').toBeGreaterThan(1.9);
  });
});

describe('ready bows', () => {
  type Bow = { couldDraw(ctx: SimContext): boolean; tryDraw(ctx: SimContext, P: Vec3, bow: Vec3): boolean };
  /** `n` real archers at their posts, all with a clear line; who of them could draw is `ready` alone (and whoever is not in it does not). */
  const line = (n: number, able: (bows: number[]) => number[], behind = false, screen: Level['solids'] = []) => {
    const bows = ids(9060, n), ready = new Set(able(bows)), z = 24;
    const f = real(bows.map((id, i) => {
      const x = (i - (n - 1) / 2) * 4;
      return { ...who(id, x, z, 'archer'), fodder: behind, guardBox: box3(x - 1.5, 0, z - 1.5, x + 1.5, 3, z + 1.5) };
    }), [{ company: bows, press: 4, maxAlive: 16 } as GardenAct], [], bows, {}, screen);
    for (const id of bows) {
      const her = f.of(id) as unknown as Bow, draw = her.tryDraw.bind(her);
      const stub: Bow = { couldDraw: () => ready.has(id), tryDraw: (...a) => ready.has(id) && draw(...a) };
      Object.assign(her, stub);
    }
    const g = {
      f, bows, ready,
      only(id: number): void {
        ready.clear();
        ready.add(id);
      },
      /** Who may begin a draw. */
      free: () => bows.filter((id) => heldTo(f.turn()).get(id) !== Infinity),
      drew: () => f.tells(...bows).map((e) => e.p.enemyId as number),
      /** Never two draws at once, and none begun under an arrow in the air. */
      step(): void {
        const before = g.drew().length, flying = f.air().length;
        f.step();
        expect(bows.filter((id) => (f.of(id) as unknown as ArcherActor).drawStartedAt() !== null).length, 'draws at once').toBeLessThanOrEqual(1);
        if (g.drew().length > before) expect(flying, 'arrows in the air as a draw begins').toBe(0);
        expect(f.turn().stats).toMatchObject({ clashes: 0, overran: 0 });
      },
      run(secs: number, each: () => boolean | void = () => {}): boolean {
        for (let i = 0; i < Math.round(secs / FIXED_DT); i++) {
          g.step();
          if (each() === true) return true;
        }
        return false;
      },
      /** The next one to draw, within `secs`. */
      next(secs: number): number | undefined {
        const before = g.drew().length;
        g.run(secs, () => g.drew().length > before);
        return g.drew()[before];
      },
    };
    if (behind && !screen.length) f.look.yaw = PI;
    g.run(0.1); // (called in the first step, down in the second)
    return g;
  };

  // Spring under the walk: a board between the camera and the player masks six posts without obstructing a single shot.
  const under = (canShoot: boolean) => {
    const g = line(7, (b) => canShoot ? b : b.slice(0, 6), true, [solid(box3(-2, 1, 2.98, 0.87, 4, 3.02))]);
    const ctx = g.f.w.sim.context(g.f.camera(), FIXED_DT);
    const chest = (id: number) => { const { x, y, z } = g.f.of(id).pos; return at(x, y + BODY_SIZE.ninja.height / 2, z); };
    expect(g.bows.every((id) => inFrame(ctx.input, chest(id)))).toBe(true);
    expect(g.bows.filter((id) => inPicture(ctx, chest(id)))).toEqual([g.bows[6]]);
    return g;
  };
  it('under the walk: six unseen turns without a draw go to six different bows before repeating', () => {
    const g = under(false), held: number[] = [];
    // Simulate a downstream refusal even after the grace. Nomination is still bounded, without a shared turn or a draw.
    for (const id of g.bows) Object.assign(g.f.of(id), { tryDraw: () => false });
    g.run(6 * GARDEN.archerSec, () => {
      const [id] = g.free();
      if (id !== held.at(-1)) held.push(id);
      return held.length === 7;
    });
    expect(g.drew()).toEqual([]);
    expect(held).toEqual([...g.ready, g.bows[0]]);
  });
  it('under the walk: the visible bow cannot shoot; the six behind the boards warn after the grace', () => {
    const g = under(false), held = new Set<number>();
    g.run(6 * GARDEN.archerSec, () => {
      for (const id of g.free()) held.add(id);
      return held.size === 6 && g.drew().length > 0;
    });
    const first = g.f.tells(...g.bows)[0];
    expect(first?.time).toBeGreaterThanOrEqual(TURN.behindGraceSec);
    expect(first.time).toBeLessThanOrEqual(TURN.behindGraceSec + 4);
    expect(first.p.duration).toBeGreaterThanOrEqual(TURN.behindWarningSec);
    expect(held).toEqual(g.ready);
  });
  it('under the walk: the visible bow can shoot, so she goes first and resets the grace', () => {
    const g = under(true), seen = g.bows[6];
    expect(g.free()).toEqual([seen]);
    expect(g.next(3)).toBe(seen);
    g.run(TURN.behindGraceSec);
    expect(g.f.turn().behindWarning(g.bows[0], g.f.w.sim.time)).toBeNull();
    g.ready.delete(seen);
    const from = g.f.w.sim.time;
    expect(g.next(TURN.behindGraceSec + 4)).toBe(g.bows[0]);
    expect(g.f.tells(...g.bows)[g.drew().length - 1].time - from).toBeGreaterThanOrEqual(TURN.behindGraceSec - FIXED_DT);
  });

  it.each([2, 3])('in the picture with %i ready bows, each draws once per round', (n) => {
    const g = line(n, (b) => b, true);
    g.f.look.yaw = 0;
    g.run(30, () => g.drew().length === 3 * n);
    expect(g.drew()).toEqual([...g.bows, ...g.bows, ...g.bows]);
  });
  it.each([false, true])('a visible cornered bow at 1.5 m still jabs (garden nominations: %s)', (nominations) => {
    const id = 9060, archer = { ...who(id, 0, 6.5, 'archer'), fodder: true, guardBox: box3(-0.5, 0, 6, 0.5, 3, 7) };
    const f = real([archer], [{ company: [id], ...(nominations ? { press: 4 } : {}) }], [], [id]);
    const her = f.of(id) as ArcherActor;
    f.run(0.1);
    const ctx = f.w.sim.context(f.camera(), FIXED_DT);
    expect(inPicture(ctx, her.pos)).toBe(true);
    expect(her.couldDraw(ctx)).toBe(false);
    expect(f.turn().heldBack(id, ctx.time + 1), 'only a nomination can keep her on the bench').toBe(nominations);
    f.run(5, () => f.tells(id).length > 0);
    const first = f.tells(id)[0];
    expect(first?.p).toMatchObject({ kind: 'slash', duration: 0.6 });
    console.log(`[ready bows] nominations ${nominations}: jab at ${first.time.toFixed(2)} s`);
  });
  it('nine archers, two of whom could draw: they alternate, and no step of the turn goes to anybody else', () => {
    // GUARDS Garden.bows: `ready = landed.filter(could)`
    const g = line(9, (b) => [b[3], b[7]]), [a, b] = [...g.ready];
    let wasted = 0;
    g.run(20, () => {
      const free = g.free();
      if (free.length !== 1 || !g.ready.has(free[0])) wasted++;
    });
    const drew = g.drew();
    expect(wasted, 'steps in which the turn was not with exactly one who could draw').toBe(0);
    expect(drew.length).toBeGreaterThan(4);
    expect(drew).toEqual(drew.map((_, i) => ((i % 2 === 0) === (drew[0] === a) ? a : b)));
  });
  it('she can no longer draw before she has begun: one step later the turn is with another who could', () => {
    // GUARDS Garden.bows: `!could(b.id)`
    const g = line(3, (b) => [b[0], b[2]]), [her] = g.free(), other = [...g.ready].find((id) => id !== her)!;
    expect([g.free().length, g.ready.has(her), g.drew()]).toEqual([1, true, []]);
    g.only(other);
    g.step();
    expect(g.free()).toEqual([other]);
    expect(g.next(2)).toBe(other);
  });
  it('a draw under way is kept to the end of its arrow; the next is the one who could draw, not the next of the roster', () => {
    // GUARDS Garden.bows: `turn?.holds(b.id)`
    const g = line(3, (b) => [b[0]]), [her, , other] = g.bows;
    expect(g.next(3)).toBe(her);
    g.only(other);
    expect(g.run(3, () => {
      if (!g.f.turn().holds(her)) return true;
      expect(g.free()).toEqual([her]);
      return false;
    }), 'her turn ends').toBe(true);
    expect(g.f.w.releases(her).length, 'she has shot').toBe(1);
    expect(g.next(2)).toBe(other);
  });
  it('nobody could draw for 5 s: the first who can warns within 0.5 s', () => {
    // GUARDS Garden.bows: `joinAt` (no fresh `joinAfter` as she is let go)
    const g = line(4, () => []);
    g.run(5, () => { expect(g.free()).toEqual([]); });
    expect(g.drew()).toEqual([]);
    g.only(g.bows[2]);
    expect(g.next(0.5)).toBe(g.bows[2]);
  });
  it('turning away leaves a full warning after the grace; turning back gives the next draw to the only bow in view', () => {
    const g = line(3, (b) => b, true);
    g.run(10);
    const tells = g.f.tells(...g.bows);
    expect(tells.length).toBeGreaterThan(0);
    expect(tells[0].time).toBeGreaterThanOrEqual(TURN.behindGraceSec);
    expect(tells[0].time).toBeLessThanOrEqual(TURN.behindGraceSec + Number(tells[0].p.duration));
    for (const t of tells) expect(t.p.duration).toBeGreaterThanOrEqual(TURN.behindWarningSec);
    // One end of the line inside his frame, deliberately not the next in the old rotation.
    const last = g.bows.indexOf(g.drew().at(-1)!);
    const right = last !== 1;
    g.f.look.yaw = right ? 1.05 : -1.05;
    const ctx = g.f.w.sim.context(g.f.camera(), FIXED_DT), visible = g.bows[right ? 2 : 0];
    expect(g.bows.filter((id) => inPicture(ctx, g.f.of(id).pos))).toEqual([visible]);
    g.run(3, () => !g.bows.some((id) => g.f.turn().holds(id)));
    expect(g.free()).toEqual([visible]);
    expect(g.next(5)).toBe(visible);
  });
  it('three who always could: each has a turn before anybody has a second, and the longest waiter goes first, whatever the roster says', () => {
    // GUARDS Garden.bows: the comparison of `held`
    const g = line(3, (b) => [b[2]]), [a, b, c] = g.bows;
    // The first three turns go to c, b, a. After a the roster says b, but c has waited longest.
    expect(g.next(15)).toBe(c);
    g.only(b);
    expect(g.next(15)).toBe(b);
    g.only(a);
    expect(g.next(15)).toBe(a);
    g.run(0.1);
    g.ready.add(c);
    g.run(0.1);
    g.ready.add(b);
    expect(g.f.turn().holds(a), 'all three could again while she still draws').toBe(true);
    g.run(25, () => g.drew().length >= 9);
    expect(g.drew().slice(3)).toEqual([c, b, a, c, b, a]);
  });
});

describe('the wave of petals', () => {
  /** Who is first let begin among these, asking in every step, and when; null: nobody. */
  const first = (t: SharedTurn, who: number[], from: number, to: number): { id: number; now: number } | null => {
    for (let now = from; now < to; now += FIXED_DT) for (const id of who) if (t.ask(id, now, false, 0.4, 0.5)) return { id, now };
    return null;
  };
  it('it does not begin while a warning is open in either lane; while it runs neither lane begins one', () => {
    // GUARDS turn.ts mayWave(), beginWave(), endWave(); ask(): `this.waving(now)`; pause(): `this.wave = null`
    const HER = 7, t = new SharedTurn({ gap: 0.4, lanes: { far: [HER, 8] } });
    t.begin(1, 0, 1);
    expect(t.mayWave(HER, 0.1), 'a blade').toBe(false);
    t.end(1, 0.2);
    expect(t.mayWave(HER, 0.3)).toBe(true);
    t.begin(8, 0.3, 1);
    expect(t.mayWave(HER, 0.4), 'an arrow').toBe(false);
    t.end(8, 0.5);
    t.beginWave(HER, 5);
    expect(t.mayWave(9, 0.6), 'one wave at a time').toBe(false);
    expect(first(t, [1, 2, 8], 0.6, 3)).toBeNull();
    t.endWave(8); // (it is not hers)
    expect(first(t, [1, 2, 8], 3, 4)).toBeNull();
    t.endWave(HER);
    const after = first(t, [1, 2, 8], 4, 6)!; // (the second after her hit, less the warning of 0.4 s)
    expect(after.now + 0.4).toBeGreaterThan(4 + TURN.laneSepSec - TICKS);
    expect(after.now + 0.4).toBeLessThan(4 + TURN.laneSepSec + TICKS);
    // it is over by itself at `until`
    t.beginWave(HER, 6);
    const next = first(t, [1, 2], 5, 7)!;
    expect(next.now).toBeGreaterThan(6 - 1e-6);
    expect(next.now).toBeLessThan(6 + TICKS);
    // and an entrance ends it
    t.beginWave(HER, 99);
    t.pause(8);
    t.resume(9);
    expect(t.mayWave(HER, 9.1)).toBe(true);
    expect(t.stats).toMatchObject({ overran: 0, clashes: 0 });
  });
  it('as it breaks it leaves the second between two hits: nobody\'s next one lands sooner, in either lane', () => {
    // GUARDS turn.ts endWave(): `overAt`, `overBy` of both lanes, and `now` left out
    const HER = 7;
    for (const id of [1, 8, HER]) for (const named of [true, false]) {
      const t = new SharedTurn({ gap: 0.4, lanes: { far: [HER, 8] } });
      expect(t.mayWave(HER, 0)).toBe(true);
      t.beginWave(HER, 9);
      let broke = NaN, lands = NaN;
      for (let i = 1; i < 600 && Number.isNaN(lands); i++) {
        const now = i * FIXED_DT;
        if (i === 120) {
          t.mayWave(HER, now); // (the turn's own clock is at this step)
          if (named) t.endWave(HER, now);
          else t.endWave(HER);
          broke = now;
        }
        if ((id !== HER || i >= 120) && t.ask(id, now, false, 0.4, 0.5)) lands = now + 0.4; // (her own wave does not stop her: she asks once it has broken)
      }
      expect(lands - broke, `${id}`).toBeGreaterThan(TURN.laneSepSec - 1e-6);
      expect(lands - broke, `${id}`).toBeLessThan(TURN.laneSepSec + TICKS);
      expect(t.stats.clashes).toBe(0);
    }
  });
  it('begun over an open turn of either lane, or over another wave, it is a clash', () => {
    // GUARDS turn.ts beginWave(): `this.stats.clashes++`
    const HER = 7, fresh = () => new SharedTurn({ gap: 0.4, lanes: { far: [HER, 8] } });
    for (const id of [1, 8]) {
      const t = fresh();
      t.begin(id, 0, 1);
      t.beginWave(HER, 5);
      expect(t.stats.clashes, `${id} holds a turn`).toBe(1);
    }
    const t = fresh();
    expect(t.mayWave(HER, 0)).toBe(true);
    t.beginWave(HER, 5);
    expect(t.stats.clashes).toBe(0);
    t.beginWave(8, 6);
    expect(t.stats.clashes).toBe(1);
    t.endWave(8, 1);
    expect(t.mayWave(HER, 1.1)).toBe(true);
    t.beginWave(HER, 5);
    expect(t.stats.clashes, 'the one before is over').toBe(1);
  });
  it('a real archer\'s arrow is in the air: her turn is still open, and no wave begins until it has ended', () => {
    // GUARDS turn.ts mayWave(): `!this.far?.lane.holder`; archer.ts settleTurn()
    const BOW = TOWER[0], f = real([who(BOW, 0, 34, 'archer')], [{}], [], [BOW]);
    f.of(BOW).notice?.(f.w.ctx(), f.he, 'group');
    let flew = 0;
    expect(f.run(30, () => {
      const may = f.turn().mayWave(K4, f.w.sim.time);
      if (!f.air().length) return flew > 0 && may;
      flew++;
      expect([f.turn().holds(BOW), may], `step ${flew} of its flight`).toEqual([true, false]);
      return false;
    }), 'and then one may').toBe(true);
    expect(flew, 'steps in the air').toBeGreaterThan(5);
    expect(f.turn().stats.overran).toBe(0);
  });
});

// ------------------------------------------------------------------------------------------------ one lane is what it was
/** shared/turn.ts as it stood before the lanes (base 672d07e9), word for word but for the comments. */
interface OldWaiter { since: number; last: number; asked: number; owed: boolean; warning: number }
interface OldPlace { since: number; last: number; served: boolean; leaving: number; far: number }
const EPS = 1e-9;
class OldTurn {
  private holder: { id: number; latest: number } | null = null;
  private freeAt = -Infinity;
  private readonly waiters = new Map<number, OldWaiter>();
  private readonly places = new Map<number, OldPlace>();
  private stepAt = -Infinity;
  private next: number | null = null;
  readonly stats = { turns: 0, overran: 0, clashes: 0 };
  private opening: { quietTo: number; aloneTo: number; first: number | null; longest: boolean } | null = null;
  private inView: ReadonlySet<number> = new Set();
  private readonly held = new Map<number, number>();
  constructor(readonly spec: TurnSpec) {}
  open(now: number, o: TurnOpening): void {
    this.opening = { quietTo: now + o.quiet, aloneTo: now + o.alone, first: o.first ?? null, longest: false };
    this.inView = new Set();
    this.places.clear();
    this.next = null;
  }
  passFirst(): void {
    if (this.opening && this.opening.first !== null) Object.assign(this.opening, { first: null, longest: true });
  }
  look(inView: ReadonlySet<number>): void {
    this.inView = inView;
  }
  hold(id: number, until: number): void {
    this.held.set(id, until);
    this.waiters.delete(id);
    this.places.delete(id);
    if (this.next === id) this.next = null;
  }
  limit(now: number): { max: number; within: number } | undefined {
    return this.early(now) ? TURN.alone : this.spec.pressing;
  }
  private early(now: number) {
    return this.opening && now < this.opening.aloneTo - EPS ? this.opening : null;
  }
  private isHeld(id: number, now: number): boolean {
    const until = this.held.get(id);
    return until !== undefined && now < until - EPS;
  }
  private opens(id: number, now: number): boolean {
    if (this.opening && now < this.opening.quietTo - EPS) return false;
    const o = this.early(now);
    return !o || (this.inView.has(id) && (o.first === null || o.first === id));
  }
  current(): number | null {
    return this.holder?.id ?? null;
  }
  waited(id: number, now: number): number {
    const w = this.waiters.get(id);
    return w && now - w.last <= TURN.lapse + EPS ? now - w.since : 0;
  }
  ask(id: number, now: number, owed = false, warning = 0): boolean {
    this.step(now);
    if (this.isHeld(id, now)) return false;
    const w = this.wait(id, now);
    w.owed = owed || (w.owed && w.asked === now);
    w.asked = now;
    w.warning = warning;
    return this.holder === null && now >= this.freeAt - EPS && this.next === id;
  }
  keep(id: number, now: number): void {
    const w = this.waiters.get(id);
    if (w && now - w.last <= TURN.lapse + EPS) w.last = now;
  }
  begin(id: number, now: number, latest: number): void {
    this.step(now);
    if (this.holder && this.holder.id !== id) this.stats.clashes++;
    this.holder = { id, latest };
    this.next = null;
    this.waiters.delete(id);
    this.stats.turns++;
    if (this.opening) Object.assign(this.opening, { first: null, longest: false });
  }
  end(id: number, now: number): void {
    if (this.holder?.id !== id) return;
    this.holder = null;
    this.freeAt = now + this.spec.gap;
    const p = this.places.get(id);
    if (p) p.served = true;
  }
  drop(id: number, now = this.stepAt): void {
    this.end(id, now);
    this.waiters.delete(id);
    this.places.delete(id);
    if (this.next === id) this.next = null;
  }
  mayPress(id: number, now: number, dist: number): boolean {
    if (this.isHeld(id, now)) return false;
    const P = this.limit(now);
    if (!P) return true;
    this.step(now);
    const first = this.early(now)?.first ?? null;
    if (first !== null && id !== first) {
      this.wait(id, now);
      return false;
    }
    const own = this.places.get(id);
    if (own) {
      own.last = now;
      if (Number.isNaN(own.leaving)) return true;
      if (this.holder?.id === id) {
        own.leaving = now;
        return true;
      }
      if (dist > own.far + 0.2) [own.far, own.leaving] = [dist, now];
      if (dist >= P.within + TURN.clear || now - own.leaving > TURN.backAway) this.places.delete(id);
      return false;
    }
    if (this.places.size < P.max && (id === first || this.firstForPlace(id, now))) {
      this.places.set(id, { since: now, last: now, served: false, leaving: NaN, far: 0 });
      return true;
    }
    this.wait(id, now);
    if (this.places.size >= P.max && ![...this.places.values()].some((p) => !Number.isNaN(p.leaving))) {
      let out: OldPlace | null = null;
      for (const [k, p] of this.places) {
        if (k === this.holder?.id || (!p.served && now - p.since < TURN.pressFor)) continue;
        if (!out || p.since < out.since) out = p;
      }
      if (out) out.leaving = now;
    }
    return false;
  }
  private wait(id: number, now: number): OldWaiter {
    let w = this.waiters.get(id);
    if (!w || now - w.last > TURN.lapse + EPS) this.waiters.set(id, (w = { since: now, last: now, asked: -Infinity, owed: false, warning: 0 }));
    w.last = now;
    return w;
  }
  private firstForPlace(id: number, now: number): boolean {
    const mine = this.waiters.get(id)?.since ?? now;
    for (const [k, w] of this.waiters) {
      if (k === id || this.places.has(k) || w.asked > -Infinity || now - w.last > 2 * FIXED_DT + EPS) continue;
      if (w.since < mine - EPS || (Math.abs(w.since - mine) <= EPS && k < id)) return false;
    }
    return true;
  }
  private step(now: number): void {
    if (now <= this.stepAt + EPS) return;
    const before = this.stepAt;
    this.stepAt = now;
    if (this.holder && now > this.holder.latest + EPS) {
      this.stats.overran++;
      this.end(this.holder.id, now);
    }
    for (const [id, w] of this.waiters) if (now - w.last > TURN.lapse + EPS) this.waiters.delete(id);
    for (const [id, p] of this.places) if (now - p.last > 2 * FIXED_DT + EPS && id !== this.holder?.id) this.places.delete(id);
    this.next = null;
    let best: OldWaiter | null = null;
    const longest = this.early(now)?.longest ?? false;
    for (const [id, w] of this.waiters) {
      if (w.asked < before - EPS || now - w.asked > 2 * FIXED_DT + EPS) continue;
      if (!this.opens(id, now)) continue;
      const longer: number = longest && best ? w.warning - best.warning : 0;
      const earlier: boolean = !best || (Math.abs(longer) > EPS ? longer > 0
        : w.owed !== best.owed ? w.owed : Math.abs(w.since - best.since) > EPS ? w.since < best.since : id < this.next!);
      if (earlier) {
        best = w;
        this.next = id;
      }
    }
  }
}

describe('one lane, no acts: as it was', () => {
  it('the turn answers every question as the old one did, 40 disorderly minutes', () => {
    // GUARDS turn.ts: `!this.far ||` in ask, `this.keeper !== null` and `this.ringed` (null without acts), makeRoom, overrun and pick
    let begun = 0, pressed = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const r = new Rng(seed), spec: TurnSpec = { gap: 0.4, ...(seed % 4 ? { pressing: { max: 1 + (seed % 3), within: 6 } } : {}) };
      const is = new SharedTurn(spec), was = new OldTurn(spec), both = <T>(f: (t: SharedTurn | OldTurn) => T): T => {
        const a = f(is);
        if (!Object.is(a, f(was))) throw new Error(`seed ${seed}: they differ`);
        return a;
      };
      const ms = [1, 2, 3, 4, 5].map((id) => ({ id, d: r.range(2, 10), until: -1, over: 0 }));
      if (seed % 2) both((t) => t.open(0, { quiet: 0.5, alone: 5, ...(seed % 3 ? { first: 2 } : {}) }));
      for (let i = 0; i < 3600; i++) {
        const now = i * FIXED_DT;
        if (i % 30 === 0) {
          const seen = new Set(ms.filter(() => r.chance(0.7)).map((m) => m.id));
          both((t) => t.look(seen));
        }
        if (i === 90 && seed % 5 === 0) both((t) => t.passFirst());
        for (const m of ms) {
          const luck = r.next(), dist = m.d;
          if (luck < 0.001) both((t) => t.drop(m.id, now));
          else if (luck < 0.002) both((t) => t.hold(m.id, now + 1));
          else if (luck < 0.02) both((t) => t.keep(m.id, now));
          if (m.until >= 0) {
            if (now < m.until) continue;
            if (luck < 0.95) both((t) => t.end(m.id, now)); // (else nobody ends it: it overruns)
            [m.until, m.over] = [-1, now + r.range(0, 2)];
            continue;
          }
          const may = both((t) => t.mayPress(m.id, now, dist));
          if (may) pressed++;
          m.d = Math.max(1, m.d + (may ? -4 : m.d < 9 ? 2.6 : 0) * FIXED_DT);
          const owed = r.chance(0.02), warning = r.range(0.3, 1.5);
          if (now < m.over || r.chance(0.05) || !both((t) => t.ask(m.id, now, owed, warning))) continue;
          both((t) => t.begin(m.id, now, now + warning + 0.1));
          m.until = now + warning;
          begun++;
        }
        for (const m of ms) both((t) => t.waited(m.id, now));
        both((t) => t.current());
      }
      expect(is.stats).toEqual(was.stats);
    }
    expect(begun).toBeGreaterThan(400);
    expect(pressed).toBeGreaterThan(400);
  });
  it('a real fight of four reds with its runner, step for step', () => {
    // GUARDS the same, through Squad and the reds; and battle.ts step(): `garden` null
    const fight = (old: boolean) => {
      const battle: Battle = { groupId: G, gap: 0.4, ground: GROUND, pressing: { max: 2, within: 6 } };
      const reds = [[-3, 26], [3, 26], [-6, 28], [6, 28]].map(([x, z], i) => spawn(9301 + i, at(x, 0, z), PI, { groupId: G }));
      const w = setupReal(reds, at(0, 0, 18), levelOf(battle, reds), 0) as unknown as World, b = new Battles(w.sim.level), track: number[] = [];
      if (old) squadFor(w.sim.physics, G).turn = new OldTurn(battle) as unknown as SharedTurn;
      const keys = new Set<string>();
      w.run(0.1);
      for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
      for (let i = 0; i < 20 * 60; i++) {
        w.player.health.hp = w.player.health.max;
        Object.assign(w.player.pos, at(0, 0, 18));
        w.step(emptyInput());
        for (const k of Object.keys(b.step(w.ctx()))) keys.add(k);
        for (const n of w.ninjas) track.push(n.pos.x, n.pos.z);
      }
      return { track, keys: [...keys], tells: w.events('enemyTelegraph').map((e) => [e.p.enemyId, e.time]), state: b.reports()[0].state };
    };
    const is = fight(false);
    expect(is).toEqual(fight(true));
    expect(is.keys).toEqual(['reset', 'won']);
    expect(is.state).toBe('fighting');
    expect(is.tells.length).toBeGreaterThan(5);
  });
});

// ------------------------------------------------------------------------------------------------ the big waves
type BigAct = GardenActV3 & { company?: number[] };
const HIDES: HidePlace[] = [
  { id: 'cane', at: at(-6, 0, 24), exit: at(-5, 0, 20), maxAtOnce: 4, sign: 'bamboo' },
  { id: 'gate', at: at(6, 0, 24), exit: at(3, 0, 20), maxAtOnce: 4, sign: 'door' },
];
/** Play over acts with the new fields; not begun yet. */
const bigPlay = (acts: BigAct[], hides: HidePlace[] = HIDES, climb = 0.5): Play => new Play(climb, [], { acts, waves: [], hides } as unknown as Partial<BattleWithParts>);
const begin = (p: Play): Play => {
  p.enter();
  p.step();
  return p;
};
/** Plays on for `secs`; the signs and cleared acts that were told, with their times. */
const watch = (p: Play, secs: number) => {
  const signs: (HideSignCall & { t: number })[] = [], calls: (ArrivalCall & { t: number })[] = [], acts: { groupId: number; act: number }[] = [];
  let most = 0;
  for (let i = 0; i < Math.round(secs / FIXED_DT); i++) {
    const t = p.t, out = p.step();
    signs.push(...(out.hideSigns ?? []).map((s) => ({ ...s, t })));
    calls.push(...(out.arrivals ?? []).map((a) => ({ ...a, t })));
    acts.push(...(out.actWon ?? []));
    most = Math.max(most, p.company().length + p.keepers.filter((id) => p.fights(id)).length);
  }
  return { signs, calls, acts, most };
};
const FOD = ids(9020, 9), RES = ids(9060, 5);

describe('the garden’s tides', () => {
  const first = ids(9100, 4), next = ids(9104, 4);
  const tides = { of: [first, next], from: ['cane', 'gate'] };
  const play = (more: Partial<BigAct> = {}) => bigPlay([{ keeper: K2, mains: [K2, K3], maxAlive: 16, ends: 'all', tides, ...more }, { keeper: K4 }], HIDES, 0);
  it('only far members of the open act’s tides take sides, until disband, victory or restart', () => {
    for (const how of ['disband', 'win', 'restart', 'no tides']) {
      const act = { keeper: K2, mains: [K2], tides: how === 'no tides' ? undefined : tides };
      const p = new Play(0, [], { acts: how === 'disband' ? [act, { keeper: K4 }] : [act],
        waves: [], hides: HIDES, lanes: { far: [...TOWER, first[3], next[3]] } });
      const turn = squadFor(p.w.sim.physics, G).turn!, calls: number[][] = [], say = turn.farTide.bind(turn);
      turn.farTide = ids => { const far = [...ids]; calls.push(far); say(far); };
      begin(p);
      p.run(0.5);
      expect(calls, how).toEqual(how === 'no tides' ? [] : [[first[3], next[3]]]);
      if (how === 'restart') p.b.restart(G);
      else { p.hp(K2, 0); p.step(); }
      expect(calls, how).toEqual(how === 'no tides' ? [] : [[first[3], next[3]], []]);
    }
  });
  const bridgeFight = () => {
    const way = { ...HIDES[0], by: [at(0, 0, 34)], sign: 'bridge' as const };
    const act = { keeper: K2, maxAlive: 16, tides, ground: [box3(-20, 0, 0, 20, 0, 21)] };
    const p = begin(new Play(0, [], { strip: 4, acts: [act, { keeper: K4 }], waves: [], hides: [way, HIDES[1]] }));
    p.run(3.1);
    const actor = p.men.get(first[0])!.actor, world = p.w.sim.physics;
    Object.assign(actor.pos, at(0, 0, 32));
    Object.assign(p.w.player.pos, at(0, 0, 34));
    return { p, world, actor, box: box3(-2, -1, 28, 2, 3, 36), tide: p.arrivals.find(c => c.ids.includes(first[0]))!.tide! };
  };
  it('a close fighter on the strip gets his own turn immediately without releasing his three companions', () => {
    const { p, actor, world, box, tide } = bridgeFight();
    Object.assign(actor.pos, at(0, 0, 24));
    Object.assign(p.w.player.pos, at(0, 0, 20));
    const turn = squadFor(world, G).turn!;
    turn.hold(actor.id, Infinity);
    tide.handBack(actor.id, true);
    expect(arrivedInAct(world, actor)).toBe(true);
    expect(turn.heldBack(actor.id, p.ctx().time)).toBe(false);
    tide.meet!(box);
    p.step();
    expect(arrivedInAct(world, actor)).toBe(true);
    for (const id of first.slice(1)) expect(arrivedInAct(world, p.men.get(id)!.actor)).toBe(false);
  });
  it('early release and fall do not delay the other three fans or the next sign', () => {
    const { p, actor, world, tide } = bridgeFight();
    Object.assign(p.w.player.pos, at(0, 0, 20));
    Object.assign(actor.pos, at(0, 0, 24));
    tide.handBack(actor.id, true);
    p.hp(actor.id, 0);
    p.step();
    for (const id of first.slice(1)) {
      const other = p.men.get(id)!.actor;
      Object.assign(other, { view: () => ({ ninjaClass: 'blade' }) });
      expect(arrivedInAct(world, other)).toBe(false);
      tide.handBack(id);
      const start = p.t;
      p.step();
      expect(tideFan(other)?.until).toBeCloseTo(start + 1.5, 7);
    }
    p.hp(first[1], 0);
    expect(p.step().hideSigns).toBeUndefined();
    p.hp(first[2], 0);
    expect(p.step().hideSigns?.map(s => s.ids)).toEqual([next]);
    p.hp(first[3], 0);
    expect(watch(p, 3).calls.map(c => c.ids)).toEqual([next]);
  });
  it('a meeting keeps its other three marks and original quiet deadline after one hand-back', () => {
    const { p, actor, world, box, tide } = bridgeFight();
    const marked = (id: number) => onBridgeTogether(world, { id, pos: at(0, 0, 32) }, p.w.player.pos);
    tide.meet!(box);
    p.run(1);
    tide.handBack(actor.id, true);
    expect(marked(actor.id)).toBe(false);
    p.run(2 - FIXED_DT);
    expect(first.slice(1).map(marked)).toEqual([true, true, true]);
    p.step();
    expect(first.slice(1).map(marked)).toEqual([false, false, false]);
    expect(tide.meetingExpired).toBe(true);
  });
  it('bridge edge grid: both feet in the way, marked fighter only, never asleep', () => {
    const { p, actor, world, box, tide } = bridgeFight();
    const ctx = p.ctx();
    const positions = [-2.01, 0, 2.01].flatMap(x => [27, 28, 32, 36, 37].flatMap(z => [0, 4].map(y => at(x, y, z))));
    let changed = 0, asked = 0;
    const inside = (v: Vec3) => Math.abs(v.x) <= 2 && v.z >= 28 && v.z <= 36 && v.y <= 3;
    for (const enemy of [actor, p.men.get(K2)!.actor]) for (const a of positions) for (const him of positions) {
      Object.assign(enemy.pos, a);
      Object.assign(p.w.player.pos, him);
      tide.meet!();
      const before = edgeBetween(ctx, enemy, p.w.player);
      tide.meet!(box);
      const after = edgeBetween(ctx, enemy, p.w.player);
      asked++;
      if (after !== before) changed++;
      expect(after).toBe(before && !(enemy === actor && inside(a) && inside(him)));
      expect(hitCrossesEdge(ctx, enemy, p.w.player.id)).toBe(after);
    }
    expect(changed).toBeGreaterThan(0);
    console.log('bridge edge grid', changed, 'of', asked);
    Object.assign(actor.pos, at(0, 0, 32));
    Object.assign(p.w.player.pos, at(0, 0, 34));
    setBattleAsleep(world, G, true);
    expect(edgeBetween(ctx, actor, p.w.player)).toBe(true);
  });
  it.each(['handBack', 'fall', 'close', 'reset'])('clears the bridge mark on %s', how => {
    const { p, actor, world, box, tide } = bridgeFight();
    const marked = () => onBridgeTogether(world, actor, p.w.player.pos);
    tide.meet!(box);
    expect(marked()).toBe(true);
    if (how === 'handBack') {
      Object.assign(actor.pos, at(0, 0, 20));
      Object.assign(p.w.player.pos, at(0, 0, 18));
      Object.assign(actor, { view: () => ({ ninjaClass: 'blade' }) });
      tide.handBack(actor.id);
    }
    if (how === 'fall') p.hp(actor.id, 0);
    if (how === 'close') p.hp(K2, 0);
    if (how === 'reset') { p.run(10.2); expect(p.resets).toBe(1); }
    else p.step();
    expect(marked()).toBe(false);
  });
  it.each(['quiet', 'warning', 'struck', 'strike', 'unrelated', 'cancel'])('bridge quiet bound: %s', event => {
    const { p, actor, world, box, tide } = bridgeFight();
    tide.meet!(box);
    const marked = () => onBridgeTogether(world, actor, p.w.player.pos);
    expect(marked()).toBe(true);
    p.run(2);
    if (event === 'warning' || event === 'cancel') p.ctx().events.emit('enemyTelegraph', {
      enemyId: first[1], kind: 'shoot', duration: event === 'warning' ? 0.9 : 0, pos: actor.pos,
    });
    if (event === 'struck' || event === 'strike' || event === 'unrelated') p.ctx().events.emit('hit', {
      attackerId: event === 'strike' ? first[2] : p.w.player.id,
      targetId: event === 'strike' ? p.w.player.id : event === 'unrelated' ? K2 : first[3],
      damage: 1, kind: 'swipe', pos: actor.pos, dir: at(0, 0, 1), killed: false, heavy: false,
    });
    p.run((['warning', 'struck', 'strike'].includes(event) ? 3 : 1) - FIXED_DT);
    expect(marked()).toBe(true);
    p.step();
    expect(marked()).toBe(false);
    expect(arrivedInAct(world, actor)).toBe(false);
    tide.meet!(box); // a stale report mustn't immediately pin the same four again
    expect(marked()).toBe(false);
    Object.assign(actor.pos, at(0, 0, 20));
    Object.assign(actor, { view: () => ({ ninjaClass: 'blade' }) });
    p.step();
    expect(arrivedInAct(world, actor)).toBe(false);
    tide.handBack(actor.id);
    p.step();
    expect(arrivedInAct(world, actor)).toBe(true);
  });
  it.each(['strike', 'struck'] as const)('expired bridge needs a real player exchange to reopen: %s', event => {
    const { p, actor, world, box, tide } = bridgeFight();
    const marked = () => onBridgeTogether(world, actor, p.w.player.pos);
    const hit = (attackerId: number, targetId: number, damage: number) => p.ctx().events.emit('hit', {
      attackerId, targetId, damage, kind: 'swipe', pos: actor.pos, dir: at(0, 0, 1), killed: false, heavy: false,
    });
    tide.meet!(box);
    p.run(3);
    expect(marked()).toBe(false);
    hit(K2, actor.id, 1);
    hit(p.w.player.id, actor.id, 0);
    hit(p.w.player.id, K2, 1);
    p.ctx().events.emit('enemyTelegraph', { enemyId: actor.id, kind: 'shoot', duration: 0.9, pos: actor.pos });
    tide.meet!(box);
    expect(marked()).toBe(false);
    if (event === 'strike') hit(first[2], p.w.player.id, 1);
    else hit(p.w.player.id, first[2], 1);
    tide.meet!(box);
    expect(marked()).toBe(true);
    p.run(3);
    expect(marked()).toBe(false);
  });
  it('bridge time: a recent warning, not proximity, stops the ten-second clock', () => {
    const { p, actor, world, box, tide } = bridgeFight();
    tide.meet!(box);
    const outside = () => p.b.reports()[0].outside;
    p.run(2);
    expect(outside()).toBeCloseTo(2, 1);
    for (let n = 0; n < 6; n++) {
      p.ctx().events.emit('enemyTelegraph', { enemyId: actor.id, kind: 'shoot', duration: 0.9, pos: actor.pos });
      p.run(2);
      expect(outside()).toBeCloseTo(2, 1);
      expect(onBridgeTogether(world, actor, p.w.player.pos)).toBe(true);
      expect(arrivedInAct(world, actor)).toBe(false);
    }
    p.run(1); // three seconds quiet ends the meeting, but the warning still stops the outside clock
    expect(onBridgeTogether(world, actor, p.w.player.pos)).toBe(false);
    expect(outside()).toBeCloseTo(2, 1);
    p.run(2);
    expect(outside()).toBeCloseTo(3, 1);
  });
  const last = (p: Play, signs = true) => {
    p.enter();
    expect(p.step().hideSigns?.map(s => s.ids)).toEqual([first]);
    expect(watch(p, 3).calls.map(c => c.ids)).toEqual([first]);
    p.step();
    first.slice(0, 2).forEach(id => p.hp(id, 0));
    expect(p.step().hideSigns).toBeUndefined();
    p.hp(first[2], 0);
    expect(p.step().hideSigns?.map(s => [s.hideId, s.ids, s.forSec])).toEqual(signs ? [['gate', next, 3]] : undefined);
    return p;
  };
  it('signs with one left, appears whole on his fall but not before the three seconds', () => {
    for (const delay of [1, 4]) {
      const p = last(play({ tides: { ...tides, lastManSec: 10 } }));
      expect(watch(p, delay).calls).toEqual([]);
      p.hp(first[3], 0);
      const now = p.t, calls = watch(p, 4).calls;
      expect(calls.map(c => c.ids)).toEqual([next]);
      expect(calls[0].t - now).toBeCloseTo(delay === 1 ? 2 - FIXED_DT : 0, 7);
    }
  });
  it('wall sign waits for four places, not two survivors; all four count before the drop', () => {
    const wall = { ...HIDES[1], sign: 'wall' as const, by: [at(3, 0, 22)] };
    const p = begin(bigPlay([{ keeper: K2, mains: [K2], company: ids(9220, 4), maxAlive: 9, tides: { ...tides, lastManSec: 10 } }, { keeper: K4 }], [HIDES[0], wall], 0));
    p.run(3.2);
    first.slice(0, 2).forEach(id => p.hp(id, 0));
    expect(p.step().hideSigns).toBeUndefined();
    p.hp(first[2], 0);
    expect(watch(p, 4).signs).toEqual([]);
    p.hp(9220, 0);
    const out = p.step();
    expect(out.arrivals?.map(a => a.ids)).toEqual([next]);
    expect(out.hideSigns?.map(s => [s.sign, s.forSec])).toEqual([['wall', 3]]);
    expect(watch(p, 4).calls).toEqual([]);
    expect(p.fights(first[3])).toBe(true);
  });
  it('picks the other exit at sign time and keeps it even after he crosses', () => {
    const p = play({ tides: { ...tides, or: ['gate', null], clear: 8 } });
    p.enter();
    Object.assign(p.w.player.pos, HIDES[0].exit);
    const out = p.step();
    expect(out.hideSigns?.[0].hideId).toBe('gate');
    Object.assign(p.w.player.pos, HIDES[1].exit);
    expect(watch(p, 3).calls[0].hideId).toBe('gate');
  });
  it('accepts exactly 12 m, counts only a double failure, never recounts on refresh', () => {
    for (const z of [8, 20]) {
      const p = play({ maxAlive: 4, tides: { ...tides, or: ['gate', null] } });
      p.enter();
      Object.assign(p.w.player.pos, at(-5, 0, z));
      const sign = p.step().hideSigns![0];
      expect([sign.hideId, !!sign.fallback]).toEqual(['cane', z === 20]);
      Object.assign(p.w.player.pos, at(-5, 0, 10));
      const refresh = watch(p, 3).signs;
      expect(refresh.map(s => [s.hideId, !!s.fallback])).toEqual([['cane', false]]);
    }
  });
  it('defaults to three quiet seconds even with the previous bow still up', () => {
    const p = last(play());
    expect(watch(p, 3 - FIXED_DT).calls).toEqual([]);
    expect(p.step().arrivals?.map(c => c.ids)).toEqual([next]);
  });
  it('entrance: without a shell handBack, release on the first fighting step, never during the film', () => {
    const p = begin(play({ tides: { ...tides, entrance: true } }));
    p.b.holdEntrance(p.ctx(), G);
    p.run(7);
    const blade = p.men.get(first[0])!.actor;
    expect(tideFan(blade)).toBeUndefined();
    p.b.releaseEntrance(p.ctx(), G);
    p.step();
    expect(tideFan(blade)?.until).toBeCloseTo(p.t - FIXED_DT + 1.5, 7);
  });
  it('entrance: two fours and four posts fit beside the keeper without signs', () => {
    const company = ids(9200, 4);
    const p = play({ mains: [K2], company, maxAlive: 13, tides: { ...tides, opening: 2, entrance: true } });
    p.enter();
    const out = p.step();
    expect(out.hideSigns).toBeUndefined();
    expect(out.arrivals?.flatMap(c => c.ids).sort()).toEqual([...first, ...next, ...company].sort());
    p.step();
    expect([K2, ...p.company()]).toHaveLength(13);
  });
  it('tides instead of fallen-count waves: the walk still returns at the direct handoff', () => {
    const company = ids(9200, 2), back = ids(9300, 2);
    const p = begin(play({ company, refill: { ids: back, for: company, to: 2, from: ['gate'] },
      later: [{ ids: [K3], from: ['cane'], when: { kind: 'allFallen', ids: [K2] } }] }));
    p.run(3.5);
    for (const id of [...company, K2]) p.hp(id, 0);
    expect(watch(p, 8).calls.flatMap(c => c.ids)).toEqual(expect.arrayContaining(back));
  });
  it('with three quiet seconds the four appear on the sign, or three seconds after a warning or hit', () => {
    for (const event of ['quiet', 'warning', 'hit']) {
      const p = last(play({ tides: { ...tides, lastManSec: 3 } })), id = first[3];
      p.run(2);
      if (event === 'warning') p.ctx().events.emit('enemyTelegraph', { enemyId: id, kind: 'shoot', duration: 0.9, pos: at(0, 0, 20) });
      if (event === 'hit') p.ctx().events.emit('hit', { attackerId: p.w.player.id, targetId: id, damage: 1, kind: 'shuriken', pos: at(0, 0, 20), dir: at(0, 0, 1), killed: false, heavy: false });
      p.run((event === 'quiet' ? 1 : 3) - FIXED_DT);
      expect(p.arrivals.map(c => c.ids), event).toEqual([first]);
      expect(p.step().arrivals?.map(c => c.ids), event).toEqual([next]);
      expect(p.fights(id)).toBe(true);
    }
  });
  it('ten seconds without a warning or hit, from the change to one; the survivor stays', () => {
    const p = last(play({ tides: { ...tides, lastManSec: 10 } })), id = first[3];
    p.run(9);
    p.ctx().events.emit('enemyTelegraph', { enemyId: id, kind: 'shoot', duration: 0.9, pos: at(0, 0, 20) });
    p.run(9);
    p.ctx().events.emit('hit', { attackerId: p.w.player.id, targetId: id, damage: 1, kind: 'shuriken', pos: at(0, 0, 20), dir: at(0, 0, 1), killed: false, heavy: false });
    p.run(10 - FIXED_DT);
    expect(p.arrivals.map(c => c.ids)).toEqual([first]);
    expect(p.step().arrivals?.map(c => c.ids)).toEqual([next]);
    expect(p.fights(id)).toBe(true);
  });
  it('signs only after the fall and optional pause, then allows the full three seconds', () => {
    for (const after of [0, 2]) {
      const p = last(play({ tides: { ...tides, half: { from: 1, allFallen: [K2], after } } }), false);
      p.hp(first[3], 0);
      expect(watch(p, 12).signs).toEqual([]);
      p.hp(K2, 0);
      if (after) expect(watch(p, after).signs).toEqual([]);
      expect(p.step().hideSigns?.map(s => s.ids)).toEqual([next]);
      expect(watch(p, 3 - FIXED_DT).calls).toEqual([]);
      expect(p.step().arrivals?.map(c => c.ids)).toEqual([next]);
    }
  });
  it('the opening eight leave one between them; refresh his sign without delaying the arrival', () => {
    const third = ids(9108, 4);
    const p = play({ tides: { of: [first, next, third], from: ['cane', 'gate', 'cane'], opening: 2, lastManSec: 10 } });
    p.enter();
    p.step();
    p.run(3.1);
    next.forEach(id => p.hp(id, 0));
    expect(watch(p, 4).signs).toEqual([]);
    first.slice(0, 3).forEach(id => p.hp(id, 0));
    for (let i = 0; i < 4; i++) {
      expect(p.step().hideSigns?.map(s => s.ids)).toEqual([third]);
      if (i < 3) expect(watch(p, 3 - FIXED_DT).signs).toEqual([]);
    }
    p.hp(first[3], 0);
    expect(p.step().arrivals?.map(c => c.ids)).toEqual([third]);
  });
  it.each(['direct', 'door'])('the %s main takes the fourth free place ahead of a ready tide', (way) => {
    const leader = RES[0];
    const p = last(play({ maxAlive: 5, mains: [K2, leader], later: [{ ids: [leader], when: { kind: 'allFallen', ids: [K2] }, ...(way === 'door' ? { from: ['cane'] } : {}) }] }));
    expect(watch(p, 11).calls).toEqual([]); // signed four, only three places free
    p.hp(K2, 0);
    const open = p.step();
    if (way === 'door') {
      expect(open.hideSigns?.map(s => [s.ids, s.forSec])).toEqual([[[leader], 3]]);
      expect(open.arrivals).toBeUndefined();
      expect(watch(p, 3).calls.map(c => c.ids)).toEqual([[leader]]);
    } else expect(open.arrivals?.map(c => c.ids)).toEqual([[leader]]);
    expect(watch(p, 1).calls).toEqual([]);
    p.hp(first[3], 0);
    expect(p.step().arrivals?.map(c => c.ids)).toEqual([next]);
  });
  it('a main due during the opening sign is admitted immediately, not after three seconds', () => {
    const leader = RES[0];
    const p = begin(play({ mains: [K2, leader], later: [{ ids: [leader], when: { kind: 'engagedOn', id: K2, box: GROUND[0], anywaySec: 1 } }] }));
    expect(watch(p, 1 - FIXED_DT).calls).toEqual([]);
    expect(p.step().arrivals?.map(c => c.ids)).toEqual([[leader]]);
    expect(watch(p, 2).calls.map(c => c.ids)).toEqual([first]);
  });
  it('keeps room for four before a refill and a direct later wave; no partial calls', () => {
    const p = last(play({ maxAlive: 6, refill: { ids: [RES[0]], to: 6, from: ['cane'] }, later: [{ ids: [RES[1]], when: { kind: 'allFallen', ids: [K2] } }] }));
    expect(watch(p, 11).calls).toEqual([]); // two mains and one straggler leave just three places
    p.hp(K2, 0);
    const before = watch(p, 3);
    expect(before.signs).toEqual([]);
    expect(before.calls.map(c => c.ids)).toEqual([next]);
    expect(watch(p, 1).calls).toEqual([]);
  });
  it('a new act cannot clear while all four of a tide are still to come; a restart forgets the sign', () => {
    const p = last(play());
    p.hp(first[3], 0);
    p.hp(K2, 0);
    p.hp(K3, 0);
    const out = watch(p, 3);
    expect(out.acts).toEqual([]);
    expect(out.calls.map(c => c.ids)).toEqual([next]);
    p.step();
    next.forEach(id => p.hp(id, 0));
    expect(p.step().actWon).toEqual([{ groupId: G, act: 1 }]);
    const q = last(play());
    q.b.restart(G);
    for (const id of first) q.men.delete(id);
    expect(q.step().hideSigns?.map(s => s.ids)).toEqual([first]);
    expect(watch(q, 3).calls.map(c => c.ids)).toEqual([first]);
  });
  it('a restart after half a second revokes the old mark even on the same actor', () => {
    const p = begin(play());
    p.run(3.5);
    const a = p.men.get(first[0])!.actor;
    const old = tideFan(a)!;
    expect(old.until - p.t).toBeCloseTo(1 - FIXED_DT, 5);
    p.b.restart(G);
    expect(tideFan(a)).toBeUndefined();
    for (const id of first) p.men.delete(id);
    p.step();
    p.run(3);
    expect(fanRun(p.ctx(), a)).toBeDefined();
    expect(tideFan(a)!.until - p.t).toBeCloseTo(1.5 - FIXED_DT, 5);
  });
  it('a direct call cannot slip through between the sign and the last fall', () => {
    const p = last(play({ tides: { ...tides, lastManSec: 10 }, later: [{ ids: [RES[0]], when: { kind: 'allFallen', ids: [K2] } }] }));
    p.hp(K2, 0);
    expect(watch(p, 5).calls).toEqual([]);
    p.hp(first[3], 0);
    expect(p.step().arrivals?.map(c => c.ids)).toEqual([next, [RES[0]]]);
  });
  describe('halfFirst: sand and lake', () => {
    const of = Array.from({ length: 6 }, (_, i) => ids(9100 + i * 4, 4));
    const from = ['cane', 'gate', 'cane', 'gate', 'lake', 'ridge'];
    const winter = { of, from, half: { from: 4, allFallen: [K2] }, halfFirst: { late: 'late' } };
    const hides = [...HIDES, ...['lake', 'ridge', 'late'].map(id => ({ ...HIDES[0], id }))];
    const start = (after = 0, enabled = true, walls = false, maxAlive = 16) => {
      const spec = { ...winter, half: { ...winter.half, after }, halfFirst: enabled ? winter.halfFirst : undefined };
      const p = begin(bigPlay([{ keeper: K2, mains: [K2, K3], ends: 'all', maxAlive, tides: spec }, { keeper: K4 }],
        hides.map((h, i) => walls && i >= 2 ? { ...h, sign: 'wall', by: [at(3, 0, 22)] } : h), 0));
      p.run(3 + FIXED_DT);
      for (let i = 0; i < 2; i++) {
        of[i].forEach(id => p.hp(id, 0));
        expect(p.step().hideSigns?.map(s => s.ids)).toEqual([of[i + 1]]);
        p.run(3 + FIXED_DT);
      }
      expect(p.arrivals.map(c => c.ids)).toEqual(of.slice(0, 3));
      return p;
    };
    it('takes 5 before unsigned 4, waits on 5 for 6, then brings 4 out at the lake', () => {
      const p = start();
      p.hp(K2, 0);
      expect(p.step().hideSigns?.map(s => s.ids)).toEqual([of[4]]);
      expect(watch(p, 3).calls.map(c => c.ids)).toEqual([of[4]]);
      expect(watch(p, 4).signs).toEqual([]);
      for (const k of [4, 5]) {
        of[k].forEach(id => p.hp(id, 0));
        const n = k === 4 ? 5 : 3, hide = k === 4 ? 'ridge' : 'late';
        expect(p.step().hideSigns?.map(s => s.hideId)).toEqual([hide]);
        expect(watch(p, 3).calls.map(c => [c.ids, c.hideId])).toEqual([[of[n], hide]]);
        p.step();
      }
      expect(p.arrivals.map(c => c.ids)).toEqual([0, 1, 2, 4, 5, 3].map(i => of[i]));
    });
    it('honours a signed 4 despite a fresh warning; 5 signs on its arrival tick', () => {
      const p = start();
      of[2].slice(0, 3).forEach(id => p.hp(id, 0));
      expect(p.step().hideSigns?.map(s => s.hideId)).toEqual(['gate']);
      p.run(1);
      p.hp(K2, 0);
      p.ctx().events.emit('enemyTelegraph', { enemyId: of[2][3], kind: 'shoot', duration: 0.9, pos: at(0, 0, 20) });
      expect(watch(p, 2 - FIXED_DT).signs).toEqual([]);
      const out = p.step();
      expect(out.arrivals?.map(c => [c.ids, c.hideId])).toEqual([[of[3], 'gate']]);
      expect(out.hideSigns?.map(s => s.ids)).toEqual([of[4]]);
    });
    it('blocks new sand signs through after, not before the leaders fall; absent stays sequential', () => {
      for (const enabled of [false, true]) {
        const p = start(2, enabled);
        p.hp(K2, 0);
        of[2].forEach(id => p.hp(id, 0));
        expect(watch(p, 2).signs.map(s => s.hideId)).toEqual(enabled ? [] : ['gate']);
        expect(p.step().hideSigns?.map(s => s.hideId) ?? []).toEqual(enabled ? ['lake'] : []);
      }
    });
    it('after all mains fall, two remaining fours take exactly their six seconds, even with 4 up', () => {
      const p = start();
      of[2].forEach(id => p.hp(id, 0));
      p.run(3 + 2 * FIXED_DT);
      p.hp(K2, 0); p.hp(K3, 0);
      expect(p.step().hideSigns?.map(s => s.ids)).toEqual([of[4]]);
      const end = watch(p, 6);
      expect(end.signs.map(s => s.ids)).toEqual([of[5]]);
      expect(end.calls.map(c => c.ids)).toEqual([of[4], of[5]]);
      expect(end.acts).toEqual([]);
    });
    it('wall bodies are their own sign; wait three seconds, then for four free places', () => {
      const p = start(0, true, true, 11);
      p.hp(K2, 0); p.hp(K3, 0);
      expect(p.step().arrivals?.map(c => c.ids)).toEqual([of[4]]);
      expect(watch(p, 4).signs).toEqual([]);
      p.hp(of[2][0], 0);
      const out = p.step();
      expect(out.arrivals?.map(c => c.ids)).toEqual([of[5]]);
      expect(out.hideSigns?.map(s => s.hideId)).toEqual(['ridge']);
      of[2].slice(1).forEach(id => p.hp(id, 0));
      p.hp(of[4][0], 0);
      expect(watch(p, 3 - FIXED_DT).signs).toEqual([]);
      expect(p.step().arrivals?.map(c => [c.hideId, c.ids])).toEqual([['late', of[3]]]);
    });
    it('latches the fall during a split entrance and keeps both fourths ahead of the lake', () => {
      const spec = { ...winter, opening: 2, entrance: true as const, half: { ...winter.half, after: 1 } };
      const p = begin(bigPlay([{ keeper: K2, mains: [K2, K3], ends: 'all', maxAlive: 7, tides: spec }, { keeper: K4 }], hides, 0));
      p.hp(K2, 0);
      expect(watch(p, 2).signs).toEqual([]);
      const sent = p.arrivals.flatMap(c => c.ids);
      expect(sent).not.toContain(of[1][3]);
      sent.forEach(id => p.hp(id, 0));
      expect(p.step().arrivals?.flatMap(c => c.ids)).toEqual(of.slice(0, 2).flat().filter(id => !sent.includes(id)));
      expect(p.step().hideSigns?.map(s => s.ids)).toEqual([of[4]]);
    });
    it('puts every unsigned sand tide behind both lake tides, with original ids, even on an early fall', () => {
      const p = begin(bigPlay([{ keeper: K2, mains: [K2, K3], ends: 'all', maxAlive: 16, tides: winter }, { keeper: K4 }], hides, 0));
      p.run(3 + FIXED_DT);
      p.hp(K2, 0); p.hp(K3, 0);
      const early = watch(p, 9 + FIXED_DT);
      expect(early.signs.map(s => s.hideId)).toEqual(['lake', 'ridge', 'late']);
      expect(early.calls.map(c => c.ids)).toEqual([of[4], of[5], of[1]]);
      expect(watch(p, 1).signs).toEqual([]); // 16 up, not even a door sign
      of[0].forEach(id => p.hp(id, 0));
      of[4].forEach(id => p.hp(id, 0));
      const rest = watch(p, 6 + FIXED_DT);
      expect(rest.signs.map(s => s.hideId)).toEqual(['late', 'late']);
      expect(rest.calls.map(c => c.ids)).toEqual([of[2], of[3]]);
    });
    it('a sand wall already showing keeps its remaining seconds when the lake opens', () => {
      const p = begin(bigPlay([{ keeper: K2, mains: [K2, K3], ends: 'all', tides: winter }, { keeper: K4 }],
        hides.map(h => h.id === 'gate' ? { ...h, sign: 'wall', by: [at(3, 0, 22)] } : h), 0));
      p.run(3 + FIXED_DT);
      of[0].forEach(id => p.hp(id, 0));
      expect(p.step().hideSigns?.map(s => s.ids)).toEqual([of[1]]);
      p.run(1);
      p.hp(K2, 0);
      expect(watch(p, 2 - FIXED_DT).signs).toEqual([]);
      expect(p.step().hideSigns?.map(s => s.ids)).toEqual([of[4]]);
    });
    it('with all mains down, reserves the last three places and signs only as the fourth frees', () => {
      const later = [{ ids: RES.slice(0, 3), when: { kind: 'allFallen' as const, ids: [K2, K3] } }];
      const p = begin(bigPlay([{ keeper: K2, mains: [K2, K3], maxAlive: 7, ends: 'all', later, tides: winter }, { keeper: K4 }], hides, 0));
      p.run(3 + FIXED_DT);
      for (let i = 0; i < 3; i++) { of[i].forEach(id => p.hp(id, 0)); p.run(3 + 2 * FIXED_DT); }
      p.hp(K2, 0); p.hp(K3, 0);
      const waits = watch(p, 2);
      expect([waits.signs, waits.calls]).toEqual([[], []]);
      p.hp(of[3][0], 0);
      expect(p.step().hideSigns?.map(s => s.ids)).toEqual([of[4]]);
      expect(watch(p, 3).calls.map(c => c.ids)).toEqual([of[4]]);
      expect(watch(p, 1).calls).toEqual([]);
      for (const id of of[3].slice(1)) p.hp(id, 0);
      p.hp(of[4][0], 0);
      expect(p.step().hideSigns?.map(s => s.ids)).toEqual([of[5]]);
    });
    it('requires a half and a real late exit for four', () => {
      const problems = (half = true, maxAtOnce = 4) => gardenProblems({ ...garden(), waves: [],
        hides: hides.map(h => h.id === 'late' ? { ...h, maxAtOnce } : h),
        acts: [{ keeper: K2, tides: { ...winter, half: half ? winter.half : undefined } }] });
      expect(problems()).toEqual([]);
      expect(problems(false).length).toBeGreaterThan(0);
      expect(problems(true, 3).length).toBeGreaterThan(0);
    });
  });
  it('rejects partial tides, small exits, unknown exits, repeated members and a cyclic second half', () => {
    const problems = (change: Partial<typeof tides> & { half?: { from: number; allFallen: number[] } }) =>
      gardenProblems({ ...garden(), waves: [], hides: HIDES, acts: [{ keeper: K2, tides: { ...tides, ...change } }] });
    expect(problems({})).toEqual([]);
    expect(problems({ of: [first.slice(1), next] }).length).toBeGreaterThan(0);
    expect(problems({ from: ['gate', 'missing'] }).length).toBeGreaterThan(0);
    expect(problems({ of: [first, first] }).length).toBeGreaterThan(0);
    expect(problems({ half: { from: 1, allFallen: [next[0]] } }).length).toBeGreaterThan(0);
    expect(gardenProblems({ ...garden(), waves: [], hides: HIDES.map(h => ({ ...h, maxAtOnce: 3 })), acts: [{ keeper: K2, tides }] }).length).toBeGreaterThan(0);
  });
  it('opens with two independent signs and lets both fours through together', () => {
    const p = play({ tides: { ...tides, opening: 2 } });
    p.enter();
    expect(p.step().hideSigns?.map(s => s.hideId)).toEqual(tides.from);
    expect(watch(p, 3).calls.map(c => c.ids)).toEqual(tides.of);
  });
});

describe('the big waves: mains', () => {
  const twoMains = (more: Partial<BigAct> = {}) => begin(bigPlay([{ keeper: K2, mains: [K2, K3], company: FOD.slice(0, 4), ...more }, { keeper: K4 }]));
  it('one of two mains falls and it goes on; the other falls, whoever is left runs, and the next act comes after the pause', () => {
    // GUARDS Garden.clear: `musts.every(...)`; Garden.open: `extras`; Garden.disband
    const p = twoMains();
    p.run(1);
    expect([p.fights(K2), p.fights(K3), p.fights(K4), sorted(p.company())]).toEqual([true, true, false, FOD.slice(0, 4)]);
    p.hp(K2, 0);
    p.run(GARDEN.actGapSec + 2);
    expect([p.offs, p.entrances.map((e) => e.act), p.company().length]).toEqual([[], [1], 4]);
    p.hp(K3, 0);
    expect(p.step().breakOff?.map((o) => sorted(o.ids))).toEqual([FOD.slice(0, 4)]);
    expect(p.until(() => p.fights(K4), 10)).toBeGreaterThan(GARDEN.actGapSec - TICKS);
    expect([p.entrances.map((e) => e.act), p.resets]).toEqual([[1, 2], 0]);
  });
  it('the walk and its own relief retire at two remaining reds, not three; an ordinary refill still counts', () => {
    for (const walk of [true, false]) {
      const crowd = FOD.slice(0, 3), reds = FOD.slice(3, 6), ids = RES.slice(0, 3);
      const p = twoMains({ ends: 'all', company: [...crowd, ...reds],
        ...(walk ? { leaves: [...crowd, ...ids] } : {}), refill: { ids, for: crowd, to: 3, from: ['gate'] } });
      p.run(1);
      p.hp(crowd[0], 0);
      p.hp(crowd[1], 0);
      p.hp(K2, 0);
      p.run(GARDEN.hideSignSec + 2);
      expect(sorted(p.company())).toEqual(sorted([crowd[2], ...reds, ...ids.slice(0, 2)]));
      p.hp(K3, 0);
      expect(p.step().actWon).toBeUndefined();
      p.hp(reds[0], 0);
      if (!walk) {
        expect(p.step().actWon).toBeUndefined();
        continue;
      }
      const out = p.step();
      expect(out.actWon).toEqual([{ groupId: G, act: 1 }]);
      expect(out.breakOff?.map(o => sorted(o.ids))).toEqual([sorted([crowd[2], ...reds.slice(1), ...ids.slice(0, 2)])]);
    }
  });
  it('`leaves`: the archers never keep it open, the reds who come back do; at two reds everybody breaks off, and a warning open in that step is called off', () => {
    // GUARDS Garden.clear: `a.leaves`; Garden.leave: callOff + hold
    const bows = FOD.slice(0, 2), reds = FOD.slice(2, 5), back = RES[0];
    const p = twoMains({ ends: 'all', company: [...bows, ...reds], leaves: bows, refill: { ids: [back], for: [reds[0]], to: 1, from: ['gate'] } });
    p.run(1);
    p.hp(reds[0], 0);
    p.hp(K2, 0);
    p.run(GARDEN.hideSignSec + 2);
    expect(sorted(p.company()), 'one came back for the red').toEqual(sorted([...bows, reds[1], reds[2], back]));
    p.hp(K3, 0);
    expect(p.step().actWon, 'three reds are up').toBeUndefined();
    const warns = p.men.get(reds[2])!, turn = squadFor(p.w.sim.physics, G).turn!;
    turn.begin(reds[2], p.t, p.t + 2);
    p.hp(reds[1], 0);
    const out = p.step();
    expect(out.actWon).toEqual([{ groupId: G, act: 1 }]);
    expect(out.breakOff?.map((o) => sorted(o.ids))).toEqual([sorted([...bows, reds[2], back])]);
    expect([warns.off, turn.ask(reds[2], p.t + 5, false, 0.4)], 'called off, and he gets no turn again').toEqual([1, false]);
  });
  it('with `ends: all` the mains are not enough, but two stragglers do not keep it open: they run', () => {
    // GUARDS Garden.clear: `GARDEN.stragglers`
    const p = twoMains({ ends: 'all' });
    p.run(1);
    p.hp(K2, 0);
    p.hp(K3, 0);
    p.run(2);
    expect(p.offs).toEqual([]);
    p.leave(GARDEN.stragglers + 1);
    p.run(1);
    expect(p.offs).toEqual([]);
    p.leave(GARDEN.stragglers);
    p.step();
    expect(p.offs.map((o) => o.length)).toEqual([GARDEN.stragglers]);
  });
  it('the level check: a sound season passes; an unknown hiding place, too many up, a refill without two mains, a main in the refill', () => {
    // GUARDS wavesProblems
    const good: BigAct = { keeper: K2, mains: [K2, K3], company: [...FOD], refill: { ids: RES, to: 6, from: ['cane'] } };
    const problems = (a: BigAct) => gardenProblems({ groupId: G, gap: 0.4, ground: GROUND, hides: HIDES, acts: [a, { keeper: K4 }] } as unknown as Battle).length;
    const ends: BigAct = { ...good, ends: 'all' };
    expect([problems({ ...ends, leaves: [FOD[0], RES[0]] }), problems({ ...good, leaves: [FOD[0]] }) > 0, problems({ ...ends, leaves: [K3] }) > 0, problems({ ...ends, leaves: [999] }) > 0], 'who leaves: in the act, none of its mains, and only where it waits for the others').toEqual([0, true, true, true]);
    expect(problems(good)).toBe(0);
    expect(problems({ ...good, refill: { ids: RES, to: 6, from: ['well'] } })).toBe(1);
    expect(problems({ ...good, maxAlive: GARDEN.maxAliveCap + 1 })).toBe(1);
    expect(problems({ ...good, mains: [K2] })).toBe(1);
    expect(problems({ ...good, mains: [K2, K3, RES[0]] })).toBe(1);
  });
  it('the level check: a refill whose mains can never be up together, and a main whose later wave may never come', () => {
    // GUARDS wavesProblems: comesAfter(), sureToCome()
    const [R1, R2] = ids(9070, 2), refill = { ids: RES, to: 3, from: ['cane'] }, box = box3(-3, 0, 25, 3, 0, 30), OUT = 9999;
    const problems = (a: BigAct, spawned?: number[]) => gardenProblems({ groupId: G, gap: 0.4, ground: GROUND, hides: HIDES, acts: [a, { keeper: K4 }] } as unknown as Battle, spawned);
    const after = (who: number[], fallen: number[]) => ({ ids: who, when: { kind: 'allFallen' as const, ids: fallen } });
    // one main who comes only when the only other has fallen: directly, and through a wave between them
    expect(problems({ keeper: K2, mains: [K2, R1], refill, later: [after([R1], [K2])] })).toEqual([expect.stringContaining('up together')]);
    expect(problems({ keeper: K2, mains: [K2, R1], refill, later: [after([R2], [K2]), after([R1], [R2])] })).toEqual([expect.stringContaining('up together')]);
    // two of them who come together; one who comes while the other lives
    expect(problems({ keeper: K2, mains: [K2, R1, R2], refill, later: [after([R1, R2], [K2])] })).toEqual([]);
    expect(problems({ keeper: K2, mains: [K2, R1], refill, later: [{ ids: [R1], when: { kind: 'engagedOn', id: K2, box } }] })).toEqual([]);
    // a main who waits for somebody who is not there; a member of the level who is in no act will do, another act's keeper will not
    const waits = (id: number): BigAct => ({ keeper: K2, mains: [K2, R1], later: [after([R1], [id])] });
    expect(problems(waits(OUT))).toEqual([expect.stringContaining('may never come')]);
    expect(problems(waits(OUT), [K2, K4, OUT])).toEqual([]);
    expect(problems(waits(K4), [K2, K4, OUT])).toEqual([expect.stringContaining('may never come')]);
    expect(problems({ keeper: K2, mains: [K2, R1], later: [{ ids: [R1], when: { kind: 'engagedOn', id: OUT, box } }] })).toEqual([expect.stringContaining('may never come')]);
  });
  it('the level check: `refill.for` is as long as its `ids`, and `swell.ids` are of the act', () => {
    // GUARDS wavesProblems: `refill.for.length`, `swell?.ids`
    const problems = (more: Partial<BigAct>) => gardenProblems({ groupId: G, gap: 0.4, ground: GROUND, hides: HIDES, acts: [{ keeper: K2, mains: [K2, K3], company: [...FOD], ...more }, { keeper: K4 }] } as unknown as Battle).length;
    const refill = { ids: RES, to: 9, from: ['cane'] }, swell = { of: K2, at: [2 / 3, 1 / 3] as [number, number], caps: [4, 6, 9] as [number, number, number] };
    expect([problems({ refill: { ...refill, for: FOD.slice(0, 5) } }), problems({ refill: { ...refill, for: FOD.slice(0, 4) } })]).toEqual([0, 1]);
    expect([problems({ swell: { ...swell, ids: [...FOD] } }), problems({ swell: { ...swell, ids: [...FOD, 9999] } })]).toEqual([0, 1]);
  });
});

describe('the big waves: the swell', () => {
  const spring = (more: Partial<BigAct> = {}) => begin(bigPlay([{ keeper: K2, mains: [K2], company: [...FOD], swell: { of: K2, at: [2 / 3, 1 / 3], caps: [4, 6, 9] }, ...more }, { keeper: K3 }, { keeper: K4 }]));
  it('four at first, two more below two thirds of his health, three more below one third', () => {
    // GUARDS Garden.send: `swell.caps[...]`
    const p = spring();
    p.run(3);
    expect([p.company().length, p.arrivals.map((a) => a.ids.length)]).toEqual([4, [4]]);
    p.hp(K2, 60);
    p.run(3);
    expect([p.company().length, p.arrivals.map((a) => a.ids.length)]).toEqual([6, [4, 2]]);
    p.hp(K2, 30);
    p.run(3);
    expect([p.company().length, p.arrivals.map((a) => a.ids.length)]).toEqual([9, [4, 2, 3]]);
  });
  it('one falls and the next of the company takes the place; never more up than `maxAlive`, the main among them', () => {
    // GUARDS Garden.send: `fodder`, `room`
    const p = spring({ maxAlive: 6 });
    p.run(1);
    p.leave(3);
    p.run(1);
    expect([p.company().length, p.arrivals.map((a) => a.ids.length)]).toEqual([4, [4, 1]]);
    p.hp(K2, 30);
    expect(watch(p, 4).most).toBe(6);
  });
  it('`swell.ids`: only those are counted and held back, a main among them too, who waits for the second cap', () => {
    // GUARDS Garden.living: `swell`; Garden.send: `swell.ids.includes(id)`, `main && tier === 0`
    const ARCH = ids(9100, 9), LT = 9098, court = () => {
      const p = spring({ mains: [K2, LT], company: [...ARCH, ...FOD, LT], swell: { of: K2, at: [2 / 3, 1 / 3], caps: [4, 6, 9], ids: [...FOD, LT] } });
      p.run(3);
      expect(sorted(p.company())).toEqual([...FOD.slice(0, 4), ...ARCH]);
      return p;
    };
    const p = court();
    for (const id of ARCH) p.hp(id, 0);
    expect(watch(p, 3).calls, 'the archers fall').toEqual([]);
    expect(sorted(p.company())).toEqual(FOD.slice(0, 4));
    p.hp(K2, 60);
    expect(watch(p, 3).calls.map((c) => sorted(c.ids)), 'below two thirds').toEqual([[FOD[4], LT]]);
    p.hp(K2, 30);
    expect(watch(p, 3).calls.map((c) => sorted(c.ids)), 'below one third').toEqual([FOD.slice(5, 8)]);
    expect(p.resets).toBe(0);
    const q = court();
    q.hp(FOD[0], 0);
    expect(watch(q, 3).calls.map((c) => c.ids), 'a place falls free at full health: the next bandit, not the lieutenant').toEqual([[FOD[4]]]);
  });
});

describe('the big waves: the refill and the hiding places', () => {
  const summer = (more: Partial<BigAct> = {}, hides = HIDES) => {
    const p = begin(bigPlay([{ keeper: K2, mains: [K2, K3, K4], company: FOD.slice(0, 2), refill: { ids: RES, to: 6, from: ['cane', 'gate'] }, ...more }], hides));
    p.run(2);
    return p;
  };
  const held = (p: Play, id: number): boolean => (heldTo(squadFor(p.w.sim.physics, G).turn!).get(id) ?? -Infinity) > p.t;
  it('a main falls: in that step the signs, 3 s later those who hid there, as many as are missing, and only once', () => {
    // GUARDS Garden.refill, Garden.emerge: `s.at`
    const p = summer();
    p.hp(K2, 0);
    const t = p.t, first = watch(p, 5);
    expect(first.signs.map(({ hideId, sign, ids: who, forSec }) => [hideId, sign, who, forSec])).toEqual([['cane', 'bamboo', RES.slice(0, 3), 3], ['gate', 'door', RES.slice(3, 4), 3]]);
    expect(first.signs.every((s) => s.t === t)).toBe(true);
    expect(first.signs[0]).toMatchObject({ groupId: G, at: HIDES[0].at, exit: HIDES[0].exit });
    expect(first.calls.map((c) => [c.hideId, c.ids, c.act])).toEqual([['cane', RES.slice(0, 3), 1], ['gate', RES.slice(3, 4), 1]]);
    for (const c of first.calls) expect(Math.abs(c.t - t - GARDEN.hideSignSec)).toBeLessThan(TICKS);
    expect(p.company().length).toBe(6);
    p.leave(1);
    p.hp(K3, 0);
    const second = watch(p, 6);
    expect([second.signs, second.calls, p.state()]).toEqual([[], [], 'fighting']);
  });
  it('no more up than `maxAlive`, no more at once out of a place than it lets, and the next only when those are out', () => {
    // GUARDS Garden.emerge: `room`, `place.maxAtOnce`, `this.coming(who, fallen)`
    const p = summer({ maxAlive: 7 }, [{ ...HIDES[0], maxAtOnce: 2 }]);
    p.hp(K2, 0);
    const w = watch(p, 12);
    expect(w.signs.map((s) => s.ids.length)).toEqual([2, 1]);
    expect(w.signs[1].t - w.signs[0].t).toBeGreaterThan(GARDEN.hideSignSec + p.climb - TICKS);
    expect(w.most).toBe(7);
  });
  it('the last main falls while a sign is shown: nobody comes out', () => {
    // GUARDS Garden.leave: `this.signs`; Garden.refill: `down === mains.length`
    const p = begin(bigPlay([{ keeper: K2, mains: [K2, K3], refill: { ids: RES, to: 3, from: ['cane'] } }, { keeper: K4 }]));
    p.hp(K2, 0);
    expect(watch(p, 1).signs.length).toBe(1);
    p.hp(K3, 0);
    expect(watch(p, 3.5).calls).toEqual([]);
    expect(p.offs).toEqual([]);
  });
  // Run the first reserve as a real red rather than Play's delayed stand-in.
  const arrivingRed = (distance: number, yaw: number) => {
    const p = summer(), id = RES[0], player = p.w.player;
    p.hp(K2, 0);
    expect(p.until(() => p.arrivals.some((c) => c.ids.includes(id)), 6)).toBeLessThan(6);
    const red = setup([spawn(id, at(0, 0, 20), PI, { groupId: G })], player.pos, p.w.sim.level).ninjas[0];
    Object.assign(player.pos, at(0, 0, 20 - distance));
    player.yaw = yaw;
    const turn = squadFor(p.w.sim.physics, G).turn!, landed = p.t;
    const ctx = () => ({ ...p.ctx(), actors: [...p.ctx().actors, red] });
    const step = () => { p.b.step(ctx()); p.t += FIXED_DT; };
    const hit = () => expect(deliverHit(ctx(), red, makeHit(player, red, { kind: 'swipe', damage: 1, knockback: 0 })).applied).toBe(true);
    return { id, turn, player, step, hit, landed, now: () => p.t };
  };
  for (const struck of [false, true]) it(struck ? 'a hit on arrival outside the picture counts as seen' : 'a red in the picture at 2.5 m is seen on arrival', () => {
    const { id, turn, step, hit, landed } = arrivingRed(2.5, struck ? PI : 0);
    if (struck) hit();
    step();
    const deadline = landed + BATTLE.joinAfter;
    expect(heldTo(turn).get(id)).toBeCloseTo(deadline, 8);
    for (let i = 1; i <= Math.round(BATTLE.joinAfter / FIXED_DT); i++) step();
    expect(turn.heldBack(id, deadline - FIXED_DT)).toBe(true);
    expect(turn.heldBack(id, deadline)).toBe(false);
  });
  it('a red behind the player at 6 m still waits for the picture', () => {
    const { id, turn, player, step, now } = arrivingRed(6, PI);
    for (let i = 0; i < 120; i++) step();
    expect(turn.heldBack(id, now())).toBe(true);
    player.yaw = 0;
    for (let i = 0; i < 110; i++) step();
    expect(turn.heldBack(id, now())).toBe(false);
  });
  it('a later player hit releases the unseen red immediately, without another joining delay', () => {
    const { id, turn, step, hit, now } = arrivingRed(2.5, PI);
    for (let i = 0; i < 60; i++) step();
    const atHit = now();
    expect(turn.heldBack(id, atHit)).toBe(true);
    hit();
    step();
    expect(turn.heldBack(id, atHit)).toBe(false);
  });
  it('whoever comes out begins nothing before he has been in the picture for 1.5 s, or there for 4 s', () => {
    // GUARDS Garden.untilSeen: `GARDEN.hideSeenSec`, `GARDEN.hideSeenMax`
    for (const [yaw, s] of [[0, GARDEN.hideSeenSec], [PI, GARDEN.hideSeenMax]] as const) {
      const p = summer(), id = RES[0];
      p.w.player.yaw = yaw;
      p.hp(K2, 0);
      expect(p.until(() => p.company().includes(id), 6)).toBeLessThan(6);
      p.run(s - 0.1);
      expect(held(p, id), `${s} s: before`).toBe(true);
      p.run(0.4);
      expect(held(p, id), `${s} s: after`).toBe(false);
    }
  });
  it('`refill.for`: only whose own man has fallen comes, so nobody shares a post', () => {
    // GUARDS Garden.refill: `fallen.has(posts[i])`
    const ARCH = ids(9100, 9), SPARE = ids(9110, 9), p = begin(bigPlay([{ keeper: K2, mains: [K2, K3], company: ARCH, refill: { ids: SPARE, to: 9, from: ['cane', 'gate'], for: ARCH } }]));
    p.run(2);
    for (const id of ARCH.slice(4)) p.hp(id, 0);
    p.run(1);
    p.hp(K2, 0);
    const w = watch(p, 6);
    expect([w.signs.flatMap((s) => s.ids), w.calls.flatMap((c) => c.ids)]).toEqual([SPARE.slice(4), SPARE.slice(4)]);
    expect(sorted(p.company())).toEqual([...ARCH.slice(0, 4), ...SPARE.slice(4)]);
  });
  it('winter: the wraith falls before the ronins have come, and nobody refills; one ronin falls beside the other, and they do; the other falls, and they do not', () => {
    // GUARDS Garden.refill: `refillSeen`, `up.has(id)`
    const [R1, R2] = ids(9070, 2), p = begin(bigPlay([{ keeper: K2, mains: [K2, R1, R2], refill: { ids: RES, to: 3, from: ['cane'] }, later: [{ ids: [R1, R2], after: 6, when: { kind: 'allFallen', ids: [K2] } }] }]));
    p.run(1);
    p.hp(K2, 0);
    const first = watch(p, 10);
    expect([first.signs, first.calls.map((c) => c.ids)], 'the wraith').toEqual([[], [[R1, R2]]]);
    p.hp(R1, 0);
    const t = p.t, second = watch(p, 5);
    expect(second.signs.map((s) => [s.hideId, s.ids, s.t]), 'the first ronin').toEqual([['cane', RES.slice(0, 3), t]]);
    expect(second.calls.map((c) => [c.hideId, c.ids])).toEqual([['cane', RES.slice(0, 3)]]);
    p.hp(R2, 0);
    const last = watch(p, 5);
    expect([last.signs, last.calls, p.state(), p.resets], 'the second').toEqual([[], [], 'won', 0]);
  });
  it('summer: the knight falls before the sorcerer has come, and nobody refills; he falls beside him, and they do', () => {
    // GUARDS Garden.refill: `up.has(id)`
    const S = 9070, siege = () => {
      const p = bigPlay([{ keeper: K2, mains: [K2, S], refill: { ids: RES, to: 3, from: ['cane'] }, later: [{ ids: [S], after: 2, when: { kind: 'engagedOn', id: K2, box: box3(-3, 0, 25, 3, 0, 30) } }] }]);
      p.w.player.grounded = true;
      return begin(p);
    };
    const a = siege();
    a.hp(K2, 0);
    const alone = watch(a, 6);
    expect([alone.signs, alone.calls.map((c) => c.ids), a.fights(S)]).toEqual([[], [[S]], true]);
    const b = siege();
    b.hp(K2, 80);
    stand(b, 0, 27);
    expect(watch(b, 4).calls.map((c) => c.ids)).toEqual([[S]]);
    b.hp(K2, 0);
    expect(watch(b, 5).signs.map((s) => s.ids)).toEqual([RES.slice(0, 3)]);
  });
});

describe('the big waves: later in the same season', () => {
  it('winter: 6 s after the first main has fallen the lake\'s come, the other mains among them, without an entrance; they fall and it is won', () => {
    // GUARDS Garden.setLater: `allFallen`, `l.after`; Garden.expects (nobody misses a main who has not come yet)
    const lake = ids(9060, 4), p = begin(bigPlay([{ keeper: K2, mains: [K2, lake[0], lake[1]], later: [{ ids: lake, after: 6, when: { kind: 'allFallen', ids: [K2] } }] }]));
    expect(watch(p, 8).calls).toEqual([]);
    p.hp(K2, 0);
    const t = p.t, w = watch(p, 8);
    expect(w.calls.map((c) => c.ids)).toEqual([lake]);
    expect(Math.abs(w.calls[0].t - t - 6)).toBeLessThan(TICKS);
    expect([w.signs, p.entrances.map((e) => e.act), p.state(), p.resets]).toEqual([[], [1], 'fighting', 0]);
    p.hp(lake[0], 0);
    p.run(1);
    expect(p.state()).toBe('fighting');
    p.hp(lake[1], 0);
    p.step();
    expect([p.state(), p.offs.at(-1)]).toEqual(['won', expect.arrayContaining(lake.slice(2))]);
  });
  it('out of a hiding place they have their sign first', () => {
    // GUARDS Garden.setLater: `this.hide(d.ids, d.from)`
    const p = begin(bigPlay([{ keeper: K2, mains: [K2, K3], later: [{ ids: RES.slice(0, 3), from: ['gate'], when: { kind: 'allFallen', ids: [K2] } }] }]));
    p.hp(K2, 0);
    const w = watch(p, 5);
    expect([w.signs.map((s) => [s.hideId, s.ids]), w.calls.map((c) => [c.hideId, c.ids])]).toEqual([[['gate', RES.slice(0, 3)]], [['gate', RES.slice(0, 3)]]]);
  });
  it('summer: he stands on the top and has struck him there, or has stood there for 5 s: once, and without an entrance', () => {
    // GUARDS Garden.setLater: `standsOn`, `struck`, `GARDEN.engagedFallbackSec`
    const siege = () => {
      const p = bigPlay([{ keeper: K2, mains: [K2], later: [{ ids: [...RES], when: { kind: 'engagedOn', id: K2, box: box3(-3, 0, 25, 3, 0, 30) } }] }, { keeper: K3 }]);
      p.w.player.grounded = true;
      return begin(p);
    };
    const a = siege();
    a.hp(K2, 80);
    expect(watch(a, 7).calls, 'struck from below').toEqual([]);
    stand(a, 0, 27);
    expect(watch(a, FIXED_DT).calls.map((c) => c.ids), 'struck, and on the top').toEqual([RES]);
    expect([watch(a, 8).calls, a.entrances.map((e) => e.act)]).toEqual([[], [1]]);
    const b = siege();
    stand(b, 0, 27);
    const t = b.t, w = watch(b, 7);
    expect(w.calls.map((c) => c.ids)).toEqual([RES]);
    expect(Math.abs(w.calls[0].t - t - GARDEN.engagedFallbackSec)).toBeLessThan(TICKS);
  });
  it('summer: the knight is killed on the ground and the player never stands on the top: the siege comes all the same after its `after`, the sorcerer with it', () => {
    // GUARDS Garden.setLater: `this.setOffByFall(l, fallen)`
    const S = 9070, p = bigPlay([{ keeper: K2, mains: [K2, S], later: [{ ids: [S, ...RES], after: 3, when: { kind: 'engagedOn', id: K2, box: box3(-3, 0, 25, 3, 0, 30) } }] }]);
    p.w.player.grounded = true;
    begin(p);
    expect(watch(p, 7).calls).toEqual([]);
    p.hp(K2, 0);
    const t = p.t, w = watch(p, 6);
    expect(w.calls.map((c) => c.ids)).toEqual([[S, ...RES]]);
    expect(Math.abs(w.calls[0].t - t - 3)).toBeLessThan(TICKS);
    expect([p.state(), p.fights(S), p.resets]).toEqual(['fighting', true, 0]);
    p.hp(S, 0);
    p.step();
    expect(p.state()).toBe('won');
  });
  it('anywaySec: they come so long after the act opened wherever he stands, once; the top is still quicker, and a new attempt begins the clock again', () => {
    // GUARDS Garden.setLater: `late`; Garden.reset: `openFor.clear()`
    const S = 9070, wave = [S, ...RES], when = { kind: 'engagedOn' as const, id: K2, box: box3(-20, 0, 0, 20, 4, 40), fallbackBox: box3(-3, 3, 25, 3, 4, 30), anywaySec: 12 };
    const siege = () => begin(bigPlay([{ keeper: K2, mains: [K2, S], later: [{ ids: wave, when }] }]));
    const foot = siege();
    foot.w.player.grounded = true;
    const took = foot.until(() => foot.arrivals.length > 0, 30);
    expect([took > 9, took < 12 + TICKS]).toEqual([true, true]);
    foot.run(20);
    expect(foot.arrivals.map((c) => c.ids), 'once').toEqual([wave]);
    const top = siege();
    top.w.player.grounded = true;
    stand(top, 0, 27, 3);
    expect(Math.abs(top.until(() => top.arrivals.length > 0, 30) - GARDEN.engagedFallbackSec)).toBeLessThan(TICKS);
    const again = siege();
    again.w.player.grounded = true;
    again.run(took - 2);
    again.b.restart(G);
    again.enter();
    again.run(5);
    expect(again.arrivals, 'the seconds of the last attempt are forgotten').toEqual([]);
    expect(again.until(() => again.arrivals.length > 0, 30)).toBeLessThan(12);
  });
  it('summer fallbackBox: the lawn never counts; two seconds on top, ten away, then three bring the siege', () => {
    const S = 9070, wave = [S, ...RES], when = { kind: 'engagedOn' as const, id: K2,
      box: box3(-20, 0, 0, 20, 4, 40), fallbackBox: box3(-3, 3, 25, 3, 4, 30) };
    const siege = () => begin(bigPlay([{ keeper: K2, mains: [K2, S], later: [{ ids: wave, when }] }]));
    const a = siege();
    a.w.player.grounded = true;
    a.run(60);
    expect(a.arrivals).toEqual([]);
    stand(a, 0, 27, 3);
    a.run(2);
    stand(a, 0, 27); // directly below the top
    a.run(10);
    expect(a.arrivals).toEqual([]);
    stand(a, 0, 27, 3);
    const t = a.t, w = watch(a, 4);
    expect(w.calls.map(c => c.ids)).toEqual([wave]);
    expect(Math.abs(w.calls[0].t - t - 3)).toBeLessThan(TICKS);
    const c = siege(), star = (targetId: number, damage: number) => c.ctx().events.emit('hit', {
      attackerId: c.w.player.id, targetId, damage, kind: 'shuriken', pos: at(0, 0, 20), dir: at(0, 0, 1), killed: false, heavy: false,
    });
    star(TOWER[0], 1); // not the knight
    star(K2, 0);
    expect(c.step().arrivals).toBeUndefined();
    star(K2, 1);
    c.b.restart(G); // before the runner consumes that blow
    c.run(1);
    expect(c.arrivals).toEqual([]);
    star(K2, 1);
    expect(c.step().arrivals?.map(o => o.ids)).toEqual([wave]);
    const b = siege();
    b.hp(K2, 0); // lethal first hit: the other main must still arrive
    b.run(7);
    expect(b.arrivals.map(c => c.ids)).toEqual([wave]);
  });
});

describe('the big waves: a later wave by how many have fallen (`fallenCount`)', () => {
  type Later = NonNullable<NonNullable<Battle['acts']>[number]['later']>[number];
  type FallenCount = Extract<Later['when'], { kind: 'fallenCount' }>;
  const ARCH = ids(9100, 9), ALL = [...FOD, ...ARCH], OUT = 9070, HID = RES.slice(0, 3);
  const WHEN: FallenCount = { kind: 'fallenCount', ids: ALL, count: 12, orAll: { ids: FOD, afterSec: 40 } };
  /** K2 waits for the count, K3 and those in hiding for K2's fall. */
  const acts = (when = WHEN): BigAct[] => {
    const fell = { kind: 'allFallen' as const, ids: [K2] };
    return [{ mains: [K2, K3], company: ALL, maxAlive: 18, later: [{ ids: [K2], when }, { ids: [K3], when: fell }], refill: { ids: HID, to: 18, from: ['gate'] } }, { keeper: K4, company: [OUT] }];
  };
  const land = (p: Play): void => {
    p.run(1);
    expect([sorted(p.company()), p.fights(K2), p.fights(K3)]).toEqual([ALL, false, false]);
  };
  const fall = (p: Play, who: number[]): void => who.forEach((id) => p.hp(id, 0));

  it('the keeper comes with the twelfth fall, not the eleventh, and once; with his own fall the second main and the reinforcements, once', () => {
    // GUARDS Garden.setLater: `fallenCount`, `count`
    const p = begin(bigPlay(acts()));
    land(p);
    fall(p, [...FOD.slice(0, 6), ...ARCH.slice(0, 5)]);
    expect([watch(p, 3).calls, p.fights(K2)], 'eleven').toEqual([[], false]);
    fall(p, [ARCH[5]]);
    const twelfth = p.t;
    expect(watch(p, 2).calls.map((c) => [c.ids, c.t]), 'twelve').toEqual([[[K2], twelfth]]);
    fall(p, FOD.slice(6));
    expect([watch(p, 42).calls, p.fights(K2), p.fights(K3)], 'the 40 s do not call him again').toEqual([[], true, false]);
    p.hp(K2, 0);
    const t = p.t, w = watch(p, 10);
    expect(w.signs.map((s) => [s.ids, s.t])).toEqual([[HID, t]]);
    expect(w.calls.map((c) => c.ids)).toEqual([[K3], HID]);
    expect([w.calls[0].t, p.fights(K3), p.state(), p.resets]).toEqual([t, true, 'fighting', 0]);
  });
  /** Bodies the runner never saw alive, as after a sim step in which they came and fell. `copy` -1: a second body under the same id. */
  const drop = (p: Play, who: number[], copy: 1 | -1 = 1): void => who.forEach((id) => {
    const m = man(id, 0, 20);
    m.hp = 0;
    p.men.set(id * copy, m);
  });
  /** The shell, not the fixture's auto-arrival timer, supplies the actors for these calls. */
  const onTheWay = (): Play => {
    const p = begin(bigPlay(acts(), HIDES, Infinity));
    expect(p.arrivals.map((a) => sorted(a.ids))).toEqual([ALL]);
    return p;
  };
  const called = (out: BattleStep) => out.arrivals?.map((a) => a.ids);

  it('who falls in the step he comes, or before he lands, counts, and once though two bodies lie there; the twelfth calls the keeper in that step', () => {
    // GUARDS Battles.step: `run.fallen` of one called and never seen alive
    const p = onTheWay();
    drop(p, [FOD[0]]); // killed between the call and the runner's first sight of him
    drop(p, [FOD[0]], -1);
    const rest = [...FOD.slice(1, 6), ...ARCH.slice(0, 6)];
    for (const id of rest) p.men.set(id, man(id, 0, id === ARCH[5] ? 45 : 20));
    p.step();
    fall(p, rest.slice(0, 10));
    expect(watch(p, 0.1).calls, 'eleven men, twelve bodies').toEqual([]);
    p.hp(ARCH[5], 0); // seen alive but still off the floor
    expect(called(p.step()), 'twelve').toEqual([[K2]]);
    expect(watch(p, 1).calls, 'once').toEqual([]);
  });
  it('two felled as they come through the gate start the 40 s clock with the other seven down; both mains can fall and the act ends', () => {
    const p = onTheWay(), seven = FOD.slice(0, 7);
    for (const id of seven) p.men.set(id, man(id, 0, 20));
    p.run(1);
    fall(p, seven);
    p.step();
    drop(p, FOD.slice(7)); // both dead before the runner sees them
    const ninth = p.t, w = watch(p, 41);
    expect(w.calls.map(c => c.ids)).toEqual([[K2]]);
    expect(w.calls[0].t - ninth).toBeCloseTo(40, 6);
    p.hp(K2, 0);
    expect(called(p.step())).toEqual([[K3]]);
    p.hp(K3, 0);
    expect(p.step().actWon).toEqual([{ groupId: G, act: 1 }]);
  });
  it('a called red felled on arrival gets his replacement; the replacement felled on arrival does not keep the act open', () => {
    const [red, back] = RES, p = begin(bigPlay([{ keeper: K2, mains: [K2, K3], ends: 'all', company: FOD.slice(0, 2),
      later: [{ ids: [red], from: ['gate'], when: { kind: 'healthAt', id: K2, fraction: 0.5 } }],
      refill: { ids: [back], for: [red], to: 1, from: ['gate'] },
    }, { keeper: K4 }], HIDES, Infinity));
    for (const id of FOD.slice(0, 2)) p.men.set(id, man(id, 0, 20)); // two permitted stragglers
    p.hp(K2, 50);
    const group = watch(p, GARDEN.hideSignSec + FIXED_DT);
    expect(group.calls.map(c => c.ids)).toEqual([[red]]);
    drop(p, [red]);
    p.hp(K2, 0);
    const refill = watch(p, GARDEN.hideSignSec + FIXED_DT);
    expect(refill.calls.map(c => c.ids)).toEqual([[back]]);
    drop(p, [back]);
    p.hp(K3, 0);
    const won = p.step().actWon;
    console.log('[battle] healthAt red', group.calls[0].ids, 'refill.for', refill.calls[0].ids, 'act won', won);
    expect(won).toEqual([{ groupId: G, act: 1 }]);
  });
  it('who falls behind the sign, not called yet, is the twelfth', () => {
    // GUARDS Battles.step: `run.fallen` of one whose sign is shown (Garden.signs)
    const p = begin(bigPlay([{ mains: [K2, K3], company: ALL, maxAlive: 18, later: [
      { ids: HID, from: ['gate'], when: { kind: 'allFallen', ids: [FOD[0]] } },
      { ids: [K2], when: { kind: 'fallenCount', ids: [...ALL, ...HID], count: 12 } },
      { ids: [K3], when: { kind: 'allFallen', ids: [K2] } },
    ] }]));
    land(p);
    fall(p, [...FOD.slice(0, 6), ...ARCH.slice(0, 5)]);
    const eleven = p.step();
    expect([eleven.hideSigns?.map((s) => s.ids), called(eleven)]).toEqual([[HID], undefined]);
    drop(p, [HID[0]]);
    expect(called(p.step())).toEqual([[K2]]);
    expect(watch(p, GARDEN.hideSignSec + 1).calls.flatMap((c) => c.ids), 'once').not.toContain(K2);
  });
  it('a new attempt counts from zero, also while the bodies of the old one still lie there', () => {
    // GUARDS Battles.restart: falls before landing are forgotten, and an old body is no new fall
    const p = onTheWay(), old = [...FOD.slice(0, 6), ...ARCH.slice(0, 5)];
    drop(p, old);
    expect(watch(p, 0.1).calls).toEqual([]);
    p.w.player.health.hp = 0;
    expect(p.w.player.alive()).toBe(false);
    p.step();
    p.b.restart(G);
    p.w.player.health.hp = p.w.player.health.max;
    expect(watch(p, 0.2).calls.map((c) => sorted(c.ids)), 'the company anew').toEqual([ALL]);
    drop(p, [ARCH[8]]);
    expect(watch(p, 0.1).calls, 'eleven old, one new').toEqual([]);
    drop(p, old.slice(0, 10));
    expect(watch(p, 0.1).calls, 'eleven new').toEqual([]);
    drop(p, [old[10]]);
    expect(called(p.step()), 'twelve new').toEqual([[K2]]);
  });
  it('`healthAt`: he falls before he lands, and his wave comes in that step, once', () => {
    // GUARDS Battles.step: `run.fallen` as Garden.setOffByFall reads it
    const p = begin(bigPlay([{ keeper: K2, mains: [K2, K3], company: FOD.slice(0, 2), later: [{ ids: [K3], when: { kind: 'healthAt', id: FOD[0], fraction: 0.5 } }] }], HIDES, 8));
    expect(watch(p, 0.1).calls, 'on his way').toEqual([]);
    drop(p, [FOD[0]]);
    drop(p, [FOD[0]], -1);
    expect(called(p.step())).toEqual([[K3]]);
    expect(watch(p, 1).calls, 'once').toEqual([]);
  });
  it('all nine bandits down brings him 40 s after the last of them; a new attempt keeps neither falls nor clock', () => {
    // GUARDS Garden.setLater: `orAll`; Garden.reset
    const p = begin(bigPlay(acts()));
    land(p);
    fall(p, FOD);
    expect(watch(p, 20).calls).toEqual([]);
    p.b.restart(G);
    for (const id of ALL) p.men.delete(id); // (the game takes the company out)
    land(p);
    fall(p, FOD.slice(1));
    expect(watch(p, 45).calls, 'one bandit is left').toEqual([]);
    fall(p, [FOD[0]]);
    const t = p.t, w = watch(p, 45);
    expect(w.calls.map((c) => c.ids), 'just the bandits').toEqual([[K2]]);
    expect(Math.abs(w.calls[0].t - t - 40)).toBeLessThan(TICKS);
  });
  it('a star calls the waiting main over the cap; the whole red group takes the first free places', () => {
    const p = begin(bigPlay([{ mains: [K2], company: ALL, maxAlive: 16, later: [
      { ids: [K2], when: { ...WHEN, orStruck: K2 } },
      { ids: HID, from: ['gate'], when: { ...WHEN, orStruck: K2 } },
    ] }]));
    p.run(1);
    const c = p.ctx(), a = p.men.get(K2)!.actor;
    const hit = deliverHit(c, a, makeHit(p.w.player, a, { kind: 'shuriken', damage: 1, knockback: 0 }));
    expect([hit.deflected, hit.applied, p.men.get(K2)!.hp, p.company().length]).toEqual([true, false, 100, 16]);
    expect(p.step().arrivals?.map(o => o.ids)).toEqual([[K2]]);
    expect(p.fights(K2)).toBe(true);
    let skipped = 0;
    (a as Member).skipEnter = () => skipped++;
    p.b.holdEntrance(p.ctx(), G);
    p.b.releaseEntrance(p.ctx(), G);
    expect(skipped).toBe(1);
    const at = p.t;
    for (const id of FOD.slice(0, 4)) {
      const w = watch(p, 3);
      expect([w.calls, w.signs]).toEqual([[], []]);
      p.hp(id, 0);
    }
    const w = watch(p, GARDEN.hideSignSec + 1);
    console.log('[battle] full walk to red sign (s):', (w.signs[0].t - at).toFixed(2));
    expect(w.calls.map(c => c.ids)).toEqual([HID]);
  });
  it('a skipped health mark or a first lethal hit calls four reds together, before the refill', () => {
    for (const lethal of [false, true]) {
      const four = RES.slice(0, 4), p = begin(bigPlay([{ keeper: K2, mains: [K2, K3], company: ALL, maxAlive: 16,
        later: [{ ids: [K3], when: { kind: 'fallenCount', ids: ALL, count: 1 } },
          { ids: four, from: ['gate'], when: { kind: 'healthAt', id: K2, fraction: 0.5 } }],
        refill: { ids: [OUT], to: 16, from: ['cane'] },
      }]));
      p.run(1);
      p.hp(FOD[0], 0);
      p.run(1);
      p.hp(K2, 51);
      expect(watch(p, 1).signs).toEqual([]);
      p.hp(K2, lethal ? 0 : 49);
      const start = p.t;
      for (const id of FOD.slice(1, lethal ? 4 : 5)) {
        const w = watch(p, 3);
        expect([w.calls, w.signs]).toEqual([[], []]);
        p.hp(id, 0);
      }
      const w = watch(p, GARDEN.hideSignSec + 1);
      expect(w.calls.map(c => c.ids)).toEqual([four]);
      console.log('[battle] health to full group sign (s):', lethal, (w.signs[0].t - start).toFixed(2));
      p.hp(K2, 0);
      expect(watch(p, 3).calls.some(c => c.ids.includes(four[0]))).toBe(false);
    }
  });
  // Spring, 45f870f6. Two wall reds were still choosing after 10 s. The door spent their places
  // while they were waiting (ordinary s7), or signed the next bandit just as they dropped (s11).
  function delayedDrop(pair: number[], seconds: number, cancel = false) {
    const company = ids(9300, 14), relief = ids(3144, 6);
    const p = begin(bigPlay([{ keeper: K2, mains: [K2, K3], maxAlive: 16, company,
      later: [{ ids: pair, when: { kind: 'fallenCount', ids: company, count: 2 } }],
      refill: { ids: relief, to: 18, from: ['gate'], batch: 2 },
    }, { keeper: K4 }], HIDES, Infinity));
    for (const id of company) p.men.set(id, man(id, 0, 20));
    fall(p, company.slice(0, 2));
    expect(p.step().arrivals?.[0].ids).toEqual(pair);
    const wave = new WallWave({ groupId: G, ids: pair, points: [] }, () => { throw Error('no descent yet'); });
    let peak = 0, reserved = 0;
    const released: number[] = [];
    const refillAt = seconds < 11 ? 10 : 9;
    for (let i = 0; i <= Math.round(seconds / FIXED_DT); i++) {
      if (i === Math.round(refillAt / FIXED_DT)) p.hp(K2, 0);
      if (i < Math.round(seconds / FIXED_DT)) wave.step(p.ctx());
      const step = p.step();
      for (const a of step.arrivals ?? []) for (const id of a.ids) {
        released.push(id);
        p.men.set(id, man(id, 0, 20));
      }
      for (const sign of step.hideSigns ?? []) reserved += sign.ids.length;
      if (i === Math.round(seconds / FIXED_DT) && !cancel) for (const id of pair) p.men.set(id, man(id, 0, 20));
      peak = Math.max(peak, [...p.men.values()].filter(m => m.hp > 0 && (m.actor.id === K3 || company.includes(m.actor.id) || relief.includes(m.actor.id) || pair.includes(m.actor.id))).length);
    }
    return { p, peak, reserved, released };
  }
  it('ordinary 7 at 84.23: two late wall reds and the gate refill never make seventeen', () => {
    const q = delayedDrop([3276, 3277], 16);
    expect(q.peak).toBe(16);
    expect(q.released).toHaveLength(1);
  });
  it('ordinary 11 at 56.30: no second bandit signs against the two occupied descent places', () => {
    const q = delayedDrop([3173, 3174], 10.5);
    expect(q.reserved).toBe(1);
    expect(q.peak).toBeLessThanOrEqual(16);
  });
  it('after twenty seconds asking, the game cancels the queued wave and the gate can use its places', () => {
    const q = delayedDrop([3173, 3174], 20, true);
    expect(sorted(q.p.offs.flat())).toEqual([3173, 3174]);
    expect(q.reserved).toBe(3);
  });
  it('refill.own: only the wall bows pass the two whole groups at the gate, and never the cap', () => {
    const main = 9200, lieutenant = 9201, reds = [ids(9210, 3), ids(9220, 3)], bows = ids(9230, 6), bandit = 9240;
    const company = ALL.slice(0, 16), when = { kind: 'allFallen' as const, ids: [main] };
    const p = bigPlay([{ mains: [main, lieutenant], maxAlive: 16, company, later: [
      { ids: [main], when: { kind: 'fallenCount', ids: company, count: 11 } },
      { ids: [lieutenant], when }, ...reds.map(ids => ({ ids, when, from: ['gate'] })),
    ], refill: { ids: [...bows, bandit], for: company.slice(0, 7), own: bows, to: 16, from: ['gate'] } },
    // Keep Play's pre-posted keepers standing by for their own seasons.
    { keeper: K2 }, { keeper: K3 }, { keeper: K4 }]);
    p.enter();
    p.run(1);
    fall(p, company.slice(0, 11));
    p.run(1);
    p.hp(main, 0);
    // Five survivors, the lieutenant and six reserved reds leave just four places for the bows.
    const first = watch(p, 2 * (GARDEN.hideSignSec + 1));
    expect(first.calls.filter(c => !c.hideId).flatMap(c => c.ids)).toEqual([lieutenant, ...bows.slice(0, 4)]);
    expect(first.signs.map(s => s.ids)).toEqual(reds);
    expect(first.calls.filter(c => c.hideId).map(c => c.ids)).toEqual(reds);
    expect(first.calls.find(c => c.ids.includes(bows[0]))!.t).toBeLessThan(first.calls.find(c => c.hideId)!.t);
    fall(p, company.slice(11, 13));
    const second = watch(p, 1);
    expect(second.calls.map(c => [c.hideId, c.ids])).toEqual([[undefined, bows.slice(4)]]);
    expect(second.signs).toEqual([]);
    p.hp(company[13], 0);
    const last = watch(p, GARDEN.hideSignSec + 1);
    expect(last.calls.map(c => [c.hideId, c.ids])).toEqual([['gate', [bandit]]]);
    p.hp(lieutenant, 0);
    expect(p.step().actWon?.length).toBe(1);
    console.log('[battle] refill.own peak including arrivals', p.most.floor, 'gate', [...first.signs, ...last.signs].map(s => s.ids));
    expect(p.most.floor).toBe(16);
  });
  it('a lethal crossing orders both groups before the waiting refill, with no partial group', () => {
    const four = ids(9110, 4), three = ids(9120, 3);
    const p = begin(bigPlay([{ keeper: K2, mains: [K2, K3], maxAlive: 16, company: ALL.slice(0, 14), later: [
      { ids: [K3], when: { kind: 'fallenCount', ids: ALL.slice(0, 14), count: 1 } },
      { ids: four, from: ['gate'], when: { kind: 'healthAt', id: K2, fraction: 0.5 } },
      { ids: three, from: ['cane'], when: { kind: 'allFallen', ids: [K2] } },
    ], refill: { ids: [OUT], to: 16, from: ['gate'] } }]));
    p.run(1);
    p.hp(FOD[0], 0);
    p.run(1);
    p.hp(K2, 0);
    expect(watch(p, 1).signs).toEqual([]);
    fall(p, FOD.slice(1, 3));
    expect(watch(p, GARDEN.hideSignSec + 1).calls.map(c => c.ids)).toEqual([four]);
    const start = p.t;
    for (const id of FOD.slice(3, 6)) {
      expect(watch(p, 3).signs).toEqual([]);
      p.hp(id, 0);
    }
    const w = watch(p, GARDEN.hideSignSec + 1);
    expect(w.calls.map(c => c.ids)).toEqual([three]);
    console.log('[battle] full walk to whole group of three (s):', (w.calls[0].t - start).toFixed(2));
    p.hp(FOD[6], 0);
    expect(watch(p, GARDEN.hideSignSec + 1).calls.map(c => c.ids)).toEqual([[OUT]]);
  });
  it('a mid-fight entrance drops a flying arrow and an active blade, even on an immediate skip', () => {
    const bow = TOWER[0], archer = real([who(bow, 0, 34, 'archer')], [{}], [], [bow]);
    archer.of(bow).notice?.(archer.w.ctx(), archer.he, 'group');
    expect(archer.run(30, () => archer.air().length > 0)).toBe(true);
    archer.run(0.2);
    expect(archer.air().length).toBeGreaterThan(0);
    archer.b.holdEntrance(archer.w.ctx(), G);
    expect(archer.air()).toEqual([]);
    archer.run(1);
    archer.b.releaseEntrance(archer.w.ctx(), G);
    archer.run(1);
    expect(archer.w.events('hit')).toEqual([]);

    for (const kind of ['blade', 'bandit'] as const) {
      const f = real([who(K2, 0, 7, kind)], [{ keeper: K2, later: [{ ids: [OUT], when: { kind: 'fallenCount', ids: [K2], count: 1 } }] }], [], []);
      const a = f.of(K2), he = f.w.player;
      if (!(a instanceof NinjaActor || a instanceof BanditActor)) throw new Error('expected a blade or bandit');
      expect(f.run(12, () => ['strike', 'active'].includes(a.debug().action)), kind).toBe(true);
      const hits = f.w.events('hit').length, swing = () => {
        hpOf(he).invuln = 0; // Only the runner's shield, not immunity from the active frame itself.
        return he.receiveHit(makeHit(a, he, { kind: 'enemySlash', damage: 1, knockback: 0 }), f.w.ctx());
      };
      f.b.holdEntrance(f.w.ctx(), G);
      f.b.releaseEntrance(f.w.ctx(), G);
      expect(swing().applied, kind).toBe(false);
      f.run(0.45);
      expect(f.w.events('hit')).toHaveLength(hits);
      expect(swing().applied).toBe(false);
      f.run(0.1);
      expect(swing().applied).toBe(true);
      expect(f.run(12, () => f.w.events('hit').length > hits)).toBe(true);
    }
  });
  it('the level check: a sound one passes; somebody named twice or of another act, and a count that is none or too high', () => {
    // GUARDS wavesProblems and sureToCome: `fallenCount`
    const problems = (more: Partial<FallenCount> = {}) => gardenProblems({ groupId: G, gap: 0.4, ground: GROUND, hides: HIDES, acts: acts({ ...WHEN, ...more }) } as unknown as Battle);
    expect(problems()).toEqual([]);
    const bad: Partial<FallenCount>[] = [
      { ids: [...ALL, FOD[0]] }, { orAll: { ids: [...FOD, FOD[0]], afterSec: 40 } },
      { ids: [...ALL, OUT] }, { orAll: { ids: [...FOD, OUT], afterSec: 40 } },
      { count: 0 }, { count: 1.5 }, { count: ALL.length + 1 },
    ];
    for (const more of bad) expect(problems(more), JSON.stringify(more)).toContainEqual(expect.stringContaining('act 1'));
  });
});

describe('the big waves: what the save keeps', () => {
  const seasons = () => bigPlay([{ keeper: K2, mains: [K2], company: FOD.slice(0, 2) }, { keeper: K3 }, { keeper: K4 }]);
  it('each act is told once as it is cleared, the last with the win', () => {
    // GUARDS Garden.tellWon in Garden.step and in Battles.step
    const p = begin(seasons());
    p.run(1);
    for (const [k, id] of [[1, K2], [2, K3], [3, K4]] as const) {
      p.hp(id, 0);
      expect(p.step().actWon, `act ${k}`).toEqual([{ groupId: G, act: k }]);
      expect(watch(p, GARDEN.actGapSec + 1).acts).toEqual([]);
    }
    expect(p.state()).toBe('won');
  });
  it('an act without a keeper is cleared as the next one opens', () => {
    // GUARDS Garden.step: `if (this.fellT === null) this.tellWon(...)`
    const p = begin(new Play());
    p.run(3);
    p.leave(GARDEN.act2AtReds);
    expect(p.step().actWon).toEqual([{ groupId: G, act: 1 }]);
    expect(p.entrances.map((e) => e.act)).toEqual([2]);
  });
  it('act 1 is cleared: after a new attempt it opens at act 2, says nothing of act 1, and its keeper, brought back all the same, leaves', () => {
    // GUARDS Battles.setClearedActs; Garden.reset: `this.from = this.fromNext`; Garden.leaveOut
    const p = begin(seasons());
    p.run(1);
    p.hp(K2, 0);
    expect(p.step().actWon).toEqual([{ groupId: G, act: 1 }]);
    p.b.setClearedActs(G, 1);
    p.b.restart(G);
    p.hp(K2, 100);
    p.entrances.length = p.offs.length = 0;
    const out = p.step();
    expect([out.actWon, p.offs, p.entrances.map(({ act, keeper }) => [act, keeper])]).toEqual([undefined, [[K2]], [[2, K3]]]);
    expect([p.fights(K3), p.fights(K4)]).toEqual([true, false]);
    p.run(5);
    p.hp(K3, 0);
    expect(p.step().actWon).toEqual([{ groupId: G, act: 2 }]);
    expect(p.until(() => p.fights(K4), 10)).toBeLessThan(GARDEN.actGapSec + TICKS);
    p.hp(K4, 0);
    p.step();
    expect([p.state(), p.resets]).toEqual(['won', 0]);
  });
  it('told before it begins, with the cleared act\'s keeper not in the game: nobody misses him; 0 is the whole of it again', () => {
    // GUARDS Garden.setCleared; Garden.expects: `this.whose`
    const p = seasons();
    p.men.delete(K2);
    p.b.setClearedActs(G, 1);
    begin(p);
    p.run(5);
    expect([p.entrances.map((e) => e.act), p.offs, p.resets]).toEqual([[2], [], 0]);
    p.b.setClearedActs(G, 0);
    p.b.restart(G);
    p.men.set(K2, man(K2, 0, 34));
    p.step();
    expect(p.entrances.at(-1)).toMatchObject({ act: 1, keeper: K2 });
  });
  it('season 1 is saved and a main of season 2 never arrives: season 2 alone starts over, and `unarrivedResets` says so for good', () => {
    // GUARDS battle.ts step(): `garden.unarrived(id)`; restart() leaves the count; Garden.reset: `this.from = this.fromNext`
    const M = 9070, p = bigPlay([{ keeper: K2, mains: [K2] }, { keeper: K3, mains: [K3, M], company: [M] }, { keeper: K4 }], HIDES, Infinity);
    const count = () => p.b.reports()[0].unarrivedResets;
    p.men.delete(K2);
    p.b.setClearedActs(G, 1);
    begin(p);
    expect([count(), p.entrances.map((e) => e.act), p.arrivals.map((a) => a.ids)]).toEqual([0, [2], [[M]]]);
    p.run(GARDEN.arriveSec);
    expect([count(), p.resets]).toEqual([0, 0]);
    expect(p.until(() => p.resets > 0, 5)).toBeLessThan(5);
    expect([count(), p.resets]).toEqual([1, 1]);
    p.step();
    expect([p.state(), p.entrances.map((e) => e.act), p.arrivals.map((a) => [a.act, a.ids])]).toEqual(['fighting', [2, 2], [[2, [M]], [2, [M]]]]);
    p.b.restart(G);
    expect(count(), 'a restart keeps it').toBe(1);
    // (one who was there and is gone is another fault: it starts over, and this does not count it)
    p.step();
    p.men.delete(K3);
    expect(p.until(() => p.resets > 1, 5)).toBeLessThan(5);
    expect(count()).toBe(1);
  });
});

describe('the big waves: one of many', () => {
  it('a red with `fodder` has 20 health, any other what he had; `debugHp` leaves him alone', () => {
    // GUARDS ninja.ts constructor: `fodder`
    const plain = spawn(9401, at(0, 0, 20), PI), soft = { ...spawn(9402, at(3, 0, 20), PI), fodder: true }, test = { ...spawn(9403, at(6, 0, 20), PI), fodder: true, debugHp: 40 };
    const w = setup([plain, soft, test], at(0, 0, 0), flatLevel());
    expect(w.ninjas.map((n) => [n.hp(), n.maxHp()])).toEqual([[NINJA.hp, NINJA.hp], [FODDER_HP, FODDER_HP], [NINJA.hp, NINJA.hp]]);
    expect(FODDER_HP).toBe(20);
  });
  it('refill obeys the swell cap of the moment: berserker at half health caps bandits at 6 while archers return immediately, and queued bandits emerge once berserker drops below 1/3 (Garrison f32e05d5, Lead d9a53279)', () => {
    // GUARDS Garden.emerge(): `swellRoom = swell.caps[tier] - living().swell`, non-swelling archers bypass held bandits, held bandits stay in `q.ids`
    const ARCH = ids(9501, 4), BAND = ids(9511, 9), LT = 9598;
    const R_ARCH = ids(9531, 4), R_BAND = ids(9541, 9);
    const p = begin(bigPlay([
      {
        keeper: K2,
        mains: [K2, LT],
        company: [...ARCH, ...BAND, LT],
        maxAlive: 16,
        swell: { of: K2, at: [2 / 3, 1 / 3], caps: [4, 6, 9], ids: [...BAND, LT, ...R_BAND] },
        refill: { ids: [...R_ARCH, ...R_BAND], for: [...ARCH, ...BAND], to: 18, from: ['gate'], batch: 4, signSec: 1 },
      },
      { keeper: K3 },
      { keeper: K4 },
    ]));
    const upIn = (list: number[]) => list.filter((id) => (p.men.get(id)?.hp ?? 0) > 0).length;
    p.run(2);
    // Drop berserker to half health (between 2/3 and 1/3 -> tier 1, swell cap = 6; LT + 5 bandits arrive)
    p.hp(K2, 50);
    p.run(3);
    // Kill 6 bandits (leaving 3 alive) + 2 archers, and kill LT -> triggers refill while K2 is at half HP (cap = 6)!
    for (const id of BAND.slice(0, 6)) if (p.men.has(id)) p.hp(id, 0);
    p.run(2);
    for (const id of BAND.slice(0, 6)) if (p.men.has(id)) p.hp(id, 0);
    for (const id of ARCH.slice(0, 2)) p.hp(id, 0);
    p.hp(LT, 0);
    p.run(8);
    // Both fallen archers returned (all 4 archers alive), and bandits are capped at 6 (NOT 9)!
    expect(upIn([...ARCH, ...R_ARCH]), 'all archers restored').toBe(4);
    expect(upIn([...BAND, ...R_BAND]), 'bandits capped at tier-1 swell cap (6) while K2 is at half HP').toBe(6);
    // Drop K2 below 1/3 HP (tier 2, cap = 9) -> remaining queued replacement bandits emerge (not lost)!
    p.hp(K2, 25);
    p.run(8);
    expect(upIn([...BAND, ...R_BAND]), 'remaining queued bandits emerge when K2 drops below 1/3 HP').toBe(9);
  });
});

// ------------------------------------------------------------------------------------------------ fodder warns only inside the player's picture
describe('fodder outside the player\'s picture: the turn', () => {
  const STEPS = Math.round(TURN.behindGraceSec / FIXED_DT);
  it('one is out of it and another in it: 10 s of nothing for him, he keeps his place, and nobody waits for him', () => {
    // GUARDS turn.ts: `unseen` in ask, and in pick (else he is always the next one, and the one in front never begins)
    const t = new SharedTurn({ gap: 0.4 });
    let front = 0;
    for (let i = 0; i < 600; i++) {
      const now = i * FIXED_DT;
      t.setFodderView(new Set([1]), new Set([2]), now);
      expect(t.ask(1, now, i % 2 > 0, TURN.behindWarningSec), `at ${now}`).toBe(false);
      expect(t.behindWarning(1, now)).toBeNull();
      if (i >= 300 && !t.holds(2) && t.ask(2, now, false, 0.5)) {
        t.begin(2, now, now + 1);
        front++;
      }
      if (i % 60 === 59) t.end(2, now);
    }
    expect(front).toBeGreaterThan(2);
    t.end(2, 600 * FIXED_DT);
    expect(t.waited(1, 600 * FIXED_DT)).toBeGreaterThan(9.9);
    // back in the picture he is the longest waiter, and goes first
    let first = 0;
    for (let i = 600; i < 700 && !first; i++) {
      const now = i * FIXED_DT;
      t.setFodderView(new Set(), new Set([1, 2]), now);
      for (const id of [2, 1]) if (!first && t.ask(id, now, false, 0.5)) first = id;
    }
    expect(first).toBe(1);
  });
  it('all of them are out of it: nothing for 3 s, and then only with 0.8 s of warning', () => {
    // GUARDS turn.ts: `behindGraceSec` and `behindWarningSec` in behindWarning and unseen; `allOutSince ??=`
    expect([TURN.behindGraceSec, TURN.behindWarningSec]).toEqual([3, 0.8]);
    const out = new Set([1, 2]), t = new SharedTurn({ gap: 0.4 });
    for (let i = 0; i < STEPS; i++) {
      t.setFodderView(out, new Set(), i * FIXED_DT);
      expect(t.ask(1, i * FIXED_DT, false, TURN.behindWarningSec), `step ${i}`).toBe(false);
      expect(t.behindWarning(1, i * FIXED_DT)).toBeNull();
    }
    for (let i = STEPS; i < STEPS + 60; i++) {
      t.setFodderView(out, new Set(), i * FIXED_DT);
      expect(t.ask(1, i * FIXED_DT, false, 0.5), `too short, step ${i}`).toBe(false);
      expect(t.behindWarning(1, i * FIXED_DT)).toBe(TURN.behindWarningSec);
    }
    // (whoever asks is let begin in the step after, as ever)
    expect([60, 61].map((k) => t.ask(1, (STEPS + k) * FIXED_DT, false, TURN.behindWarningSec))).toEqual([false, true]);
  });
  it('one of them comes into it for a moment, or an entrance is shown: the 3 s begin anew', () => {
    // GUARDS turn.ts: `this.allOutSince = null` in setFodderView and pause
    const out = new Set([1]), t = new SharedTurn({ gap: 0.4 });
    t.setFodderView(out, new Set(), 0);
    expect(t.behindWarning(1, 3)).toBe(TURN.behindWarningSec);
    t.setFodderView(new Set(), new Set([1]), 3);
    t.setFodderView(out, new Set(), 4);
    expect([6.9, 7].map((now) => t.behindWarning(1, now))).toEqual([null, TURN.behindWarningSec]);
    t.pause(8);
    t.resume(9);
    expect(t.behindWarning(1, 20)).toBeNull();
    t.setFodderView(out, new Set(), 20);
    expect([22.9, 23].map((now) => t.behindWarning(1, now))).toEqual([null, TURN.behindWarningSec]);
  });
  it('two lanes: all fodder blades behind him while a fodder archer is in his picture -> after 3 s a blade opens from behind (>= 0.8 s); and the mirror for archers (Lead ff03c227)', () => {
    // GUARDS turn.ts setFodderView(): per-lane `lane.allOutSince`
    const B1 = 1, B2 = 2, A1 = 8, A2 = 9;
    // 1. All fodder blades (B1, B2) behind him, fodder archer A1 in picture: blades' 3 s clock runs independently!
    const t1 = new SharedTurn({ gap: 0.4, lanes: { far: [A1, A2] } });
    for (let i = 0; i < STEPS; i++) {
      const now = i * FIXED_DT;
      t1.setFodderView(new Set([B1, B2]), new Set([A1]), now);
      expect(t1.ask(B1, now, false, TURN.behindWarningSec), `blade before 3 s (${i})`).toBe(false);
      expect(t1.behindWarning(B1, now)).toBeNull();
    }
    const at3 = STEPS * FIXED_DT;
    t1.setFodderView(new Set([B1, B2]), new Set([A1]), at3);
    expect(t1.behindWarning(B1, at3)).toBe(TURN.behindWarningSec);
    expect(t1.ask(B1, at3, false, 0.5), 'blade < 0.8 s refused').toBe(false);
    expect([1, 2].map((k) => t1.ask(B1, at3 + k * FIXED_DT, false, TURN.behindWarningSec)), 'blade >= 0.8 s opens on step after ask').toEqual([false, true]);
    // 2. Mirror: fodder blades (B1) in picture, all fodder archers (A1, A2) outside: far lane's 3 s clock runs independently!
    const t2 = new SharedTurn({ gap: 0.4, lanes: { far: [A1, A2] } });
    for (let i = 0; i < STEPS; i++) {
      const now = i * FIXED_DT;
      t2.setFodderView(new Set([A1, A2]), new Set([B1]), now);
      expect(t2.ask(A1, now, false, TURN.behindWarningSec), `archer before 3 s (${i})`).toBe(false);
      expect(t2.behindWarning(A1, now)).toBeNull();
    }
    t2.setFodderView(new Set([A1, A2]), new Set([B1]), at3);
    expect(t2.behindWarning(A1, at3)).toBe(TURN.behindWarningSec);
    expect(t2.ask(A1, at3, false, 0.5), 'archer < 0.8 s refused').toBe(false);
    expect([1, 2].map((k) => t2.ask(A1, at3 + k * FIXED_DT, false, TURN.behindWarningSec)), 'archer >= 0.8 s opens on step after ask').toEqual([false, true]);
  });
  it('a main enemy is asked nothing of the kind, though fodder has waited longer', () => {
    // GUARDS turn.ts: `this.fodderOut.has(id)` in unseen and behindWarning
    const t = new SharedTurn({ gap: 0.4 });
    let at = -1;
    for (let i = 0; i < 30 && at < 0; i++) {
      const now = i * FIXED_DT;
      t.setFodderView(new Set([1, 2]), new Set(), now);
      expect(t.ask(1, now, false, 0.5)).toBe(false);
      expect(t.behindWarning(3, now)).toBeNull();
      if (i >= 10 && t.ask(3, now, false, 0.42)) at = i;
    }
    expect(at).toBe(11);
  });
});

describe('fodder outside the player\'s picture: real reds and their runner', () => {
  const HE = at(0, 0, 18), FRONT = 9501, BACK = 9502;
  /** Two reds held on their spots within reach of him, and he on his, always whole; `yaw`: where he looks, through the game's kind of camera. */
  const fight = (spots: readonly [number, number][], fodder: boolean) => {
    const battle: Battle = { groupId: G, gap: 0.4, ground: GROUND };
    const reds = spots.map(([x, z], i) => spawn(FRONT + i, at(x, 0, z), z > HE.z ? PI : 0, { groupId: G, ...(fodder ? { fodder } : {}) }));
    const w = setup(reds, HE, levelOf(battle, reds)), b = new Battles(w.sim.level);
    const run = (secs: number, yaw: number): void => {
      const f = at(Math.sin(yaw), 0, Math.cos(yaw)), look = scriptedInput([], [], [], yaw);
      Object.assign(look, { cameraPos: at(HE.x - f.x * 4, 2.6, HE.z - f.z * 4), aimDir: f, cameraPitch: 0, fovY: PI / 3, aspect: 16 / 9 });
      for (let i = 0; i < Math.round(secs / FIXED_DT); i++) {
        w.player.health.hp = w.player.health.max;
        Object.assign(w.player.pos, HE);
        w.ninjas.forEach((n, k) => Object.assign(n.pos, at(spots[k][0], 0, spots[k][1])));
        b.step(w.sim.step(look, FIXED_DT));
      }
    };
    run(FIXED_DT, 0);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const tells = (from = -1) => w.events('enemyTelegraph').filter((e) => e.time > from + EPS).map((e) => ({ id: e.p.enemyId as number, kind: e.p.kind as string, s: e.p.duration as number, t: e.time }));
    return { w, b, run, tells };
  };
  it('one in front of him and one behind: the one behind never warns in 8 s, the one in front goes on', () => {
    // GUARDS battle.ts fodderView; turn.ts `unseen`
    const f = fight([[0, 19.8], [0, 16.2]], true);
    f.run(8, 0);
    expect(f.b.reports()[0].state).toBe('fighting');
    expect(f.tells().filter((q) => q.id === BACK)).toEqual([]);
    const front = f.tells().filter((q) => q.id === FRONT);
    expect(front.length).toBeGreaterThan(1);
    expect(front.filter((q) => q.kind === 'slash').every((q) => q.s === NINJA.slashTelegraph)).toBe(true);
  });
  it('the same two without `fodder`: the one behind warns as ever, and the turn never hears of a picture', () => {
    // GUARDS battle.ts: `run.fodderIds.size > 0` in step and dismiss (the turn without it is the old one, step for step)
    const f = fight([[0, 19.8], [0, 16.2]], false), turn = squadFor(f.w.sim.physics, G).turn!;
    let told = 0;
    turn.setFodderView = () => void told++;
    f.run(8, 0);
    f.b.restart(G);
    expect(f.tells().some((q) => q.id === BACK)).toBe(true);
    expect(f.tells().filter((q) => q.kind === 'slash').every((q) => q.s === NINJA.slashTelegraph)).toBe(true);
    expect(told).toBe(0);
  });
  it('he turns his back on all of them: nothing for 3 s, then a warning of 0.8 s, and the cut no sooner than that', () => {
    // GUARDS ninja.ts slashWarning and `slashTell` (startWindup, runAction 'windup'); the throw given up behind him
    const f = fight([[-0.9, 19.6], [0.9, 19.6]], true);
    f.run(2, 0);
    expect(f.tells().length, 'they do fight').toBeGreaterThan(0);
    const turned = f.w.sim.time;
    f.run(2.9, PI);
    expect(f.tells(turned)).toEqual([]);
    f.run(8, PI);
    const behind = f.tells(turned);
    expect(behind.length).toBeGreaterThan(0);
    expect(behind[0].t).toBeGreaterThanOrEqual(turned + TURN.behindGraceSec - 1e-6);
    for (const q of behind) expect(q.s, `${q.kind} at ${q.t}`).toBeGreaterThanOrEqual(TURN.behindWarningSec);
    const cut = f.w.events('swipe', (p) => p.ownerId === behind[0].id).find((e) => e.time > behind[0].t);
    expect(cut, 'he does strike').toBeDefined();
    expect(cut!.time - behind[0].t).toBeGreaterThanOrEqual(TURN.behindWarningSec - 1e-6);
    // he looks at them again: the ordinary warning
    const back = f.w.sim.time;
    f.run(6, 0);
    expect(f.tells(back + 2 * FIXED_DT).some((q) => q.kind === 'slash' && q.s === NINJA.slashTelegraph)).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------ who stands by in an act (Battle.standBy with `on` and `also` beside `acts`)
describe('summer: the knight and his guard of two stand by on the tower\'s top', () => {
  const KNIGHT = K3, GUARD = [9081, 9082], THREE = [KNIGHT, ...GUARD], OTHERS = FOD.slice(0, 2), S = 9070;
  type Stand = NonNullable<Battle['standBy']>;
  /** Each of the three joins as the player stands on `on`, or as one of the other two is struck. */
  const standers = (on: ReturnType<typeof box3>): Stand => THREE.map((id) => ({ id, on: [on], also: THREE.filter((k) => k !== id) }));
  // ---- stand-ins, all of them in the game from the start: spring is K2 alone, summer the three and two more, then K4. The top is no ground of the battle's own but a part, so nobody up there ever comes
  // down on its floor; `on` reaches over its edge
  const TOP = box3(18, 0, 28, 28, 0, 34);
  const seasons = (more: Partial<BigAct> = {}, standBy: Stand | undefined = standers(TOP)): Play => {
    const acts: BigAct[] = [{ keeper: K2, mains: [K2] }, { keeper: KNIGHT, mains: [KNIGHT], company: [...GUARD, ...OTHERS], ...more }, { keeper: K4 }];
    const p = new Play(Infinity, [], { acts, waves: [], hides: HIDES, groundWhileAlive: [{ boxes: BALCONY, ids: THREE }], ...(standBy ? { standBy } : {}) } as unknown as Partial<BattleWithParts>);
    for (const [id, x, z] of [[KNIGHT, 24, 30], [GUARD[0], 23, 32], [GUARD[1], 25, 32], [OTHERS[0], -6, 20], [OTHERS[1], 6, 20]] as const) p.men.set(id, man(id, x, z));
    p.w.player.grounded = true;
    return p;
  };
  /** Spring's keeper falls, and it is summer. */
  const toSummer = (p: Play): Play => {
    p.hp(K2, 0);
    expect(p.until(() => p.arrivals.some((a) => a.act === 2), GARDEN.actGapSec + 1)).toBeLessThan(GARDEN.actGapSec + 1);
    return p;
  };
  const summer = (more: Partial<BigAct> = {}): Play => toSummer(begin(seasons(more)));
  const awake = (p: Play): number[] => THREE.filter((id) => p.fights(id));
  const holds = (p: Play): (number | undefined)[] => THREE.map((id) => heldTo(squadFor(p.w.sim.physics, G).turn!).get(id));
  const FOREVER = THREE.map(() => Infinity);

  // ---- the real classes on a real top, 3 m up, in an act that is open from the first step
  const DECK = box3(8, 0, 26, 20, 3, 38), ON_DECK = box3(8, 3, 26, 20, 3, 38);
  const top = () => {
    const up = (id: number, x: number, z: number, cls?: NinjaClass): EnemySpawn => ({ ...who(id, x, z, cls), pos: at(x, 3, z) });
    const f = real([up(KNIGHT, 14, 30, 'heavy'), up(GUARD[0], 12, 33), up(GUARD[1], 16, 33)], [{ keeper: KNIGHT, mains: [KNIGHT], company: GUARD } as GardenAct], [], [], { standBy: standers(ON_DECK) }, [solid(DECK)]);
    f.step();
    return { ...f, posts: THREE.map((id) => ({ ...f.of(id).pos })), waits: () => THREE.map((id) => standsBy(f.w.sim.physics, { id })) };
  };

  it('1. summer is open and he is not on the top: for 30 s none of the three takes a step, warns or leaps', () => {
    // GUARDS Garden.holdTo (join, landed), Garden.step: the first of the mains who does not stand by; battle.ts step(): one who stands by in an open act is reminded, and so never walks over to look
    const f = top();
    f.run(30, () => {
      expect(f.waits()).toEqual([true, true, true]);
      THREE.forEach((id, i) => {
        expect(distXZ(f.of(id).pos, f.posts[i]), `${id} keeps his post`).toBeLessThan(0.5);
        expect(Math.abs(f.of(id).pos.y - f.posts[i].y), `${id} stays on the top`).toBeLessThan(0.2);
      });
    });
    expect(f.tells(...THREE)).toEqual([]);
    const p = summer();
    p.run(30);
    expect([awake(p), holds(p), p.resets]).toEqual([[], FOREVER, 0]);
  });
  it('2. his feet are on the top: all three are awake on that very step, and none warns sooner than 0.5 s after', () => {
    // GUARDS battle.ts rules(): `standsOn(p, on)`, `at + BATTLE.joinAfter`
    const f = top();
    f.run(2);
    expect(f.waits()).toEqual([true, true, true]);
    Object.assign(f.he, at(9.5, 3, 27.5));
    f.step();
    const woke = f.w.sim.time;
    expect([f.w.player.view().grounded, f.waits()]).toEqual([true, [false, false, false]]);
    f.run(20);
    const told = f.tells(...THREE);
    expect(told.length, 'they fight').toBeGreaterThan(0);
    expect(told[0].time).toBeGreaterThan(woke + BATTLE.joinAfter - 2 * FIXED_DT);
    // (in the air over it he does not stand on it)
    const p = summer();
    p.w.player.grounded = false;
    stand(p, 24, 29);
    p.run(1);
    expect(awake(p)).toEqual([]);
    p.w.player.grounded = true;
    const t = p.t;
    p.step();
    expect(awake(p)).toEqual(THREE);
    for (const until of holds(p)) expect(until).toBeCloseTo(t + BATTLE.joinAfter, 6);
  });
  it('3. a blow on one of the two reds from off the top: all three are awake on that step', () => {
    // GUARDS battle.ts rules(): `also?.some(hit)`; Garden.open: his mark (setStandsBy) is still there
    const f = top();
    f.run(2);
    const red = f.of(GUARD[0]);
    expect(deliverHit(f.w.ctx(), red, makeHit(f.w.player, red, { kind: 'swipe', damage: 10, knockback: 0 })).applied, 'he turns it').toBe(false);
    f.step();
    expect(f.waits()).toEqual([false, false, false]);
    // (a wound or a fall that no mark tells of does it too)
    for (const hp of [60, 0]) {
      const p = summer();
      p.run(2);
      p.hp(GUARD[1], hp);
      p.step();
      expect(awake(p), `${hp} health`).toEqual(hp ? THREE : [KNIGHT, GUARD[0]]);
    }
  });
  it('4. he walks over the top in spring: nobody wakes, and as summer opens they stand by as ever; nor does an old wound wake them', () => {
    // GUARDS battle.ts rules(): `!garden.inOpenAct(id)`, and `run.had` kept there
    const p = begin(seasons());
    p.run(1);
    stand(p, 24, 29);
    p.run(5);
    expect(awake(p)).toEqual([]);
    p.hp(GUARD[0], 70);
    p.run(1);
    p.enter();
    toSummer(p);
    p.run(30);
    expect([awake(p), holds(p), p.resets]).toEqual([[], FOREVER, 0]);
    stand(p, 24, 29);
    p.step();
    expect(awake(p)).toEqual(THREE);
  });
  it('5. 60 s of standing by: he is a main who has come, whether as the keeper or with the company; nothing starts over, and a main who falls beside him brings the refill', () => {
    // GUARDS Garden.open: `this.admit(...)` of the posted; Garden.step: `!this.posted.has(id)` where the called come down; Garden.refill
    for (const act of [{}, { keeper: undefined, company: [KNIGHT, ...GUARD, ...OTHERS] }]) {
      const p = summer(act);
      p.run(60);
      expect([p.state(), awake(p), p.resets, p.b.reports()[0].unarrivedResets]).toEqual(['fighting', [], 0, 0]);
    }
    const p = seasons({ mains: [KNIGHT, S], company: [...GUARD, ...OTHERS, S], refill: { ids: RES, to: 6, from: ['cane'] } });
    p.men.set(S, man(S, 0, 24));
    toSummer(begin(p));
    p.run(2);
    p.hp(S, 0);
    expect(watch(p, 1).signs.map((s) => s.ids), 'four of six are up').toEqual([RES.slice(0, 2)]);
    expect([p.state(), awake(p)]).toEqual(['fighting', []]);
  });
  it('6. everybody else of the act has fallen: the season goes on, nobody refills, and the three still wake by the top and by a blow', () => {
    // GUARDS battle.ts rules(): `!b.on?.length` where one of those left would join; Garden.clear
    const alone = (): Play => {
      const p = summer({ ends: 'all', mains: [KNIGHT, S], refill: { ids: RES, to: 6, from: ['cane'] }, later: [{ ids: [S], when: { kind: 'engagedOn', id: KNIGHT, box: TOP } }] });
      p.run(1);
      for (const id of OTHERS) p.hp(id, 0);
      const w = watch(p, 15);
      expect([w.signs, w.calls, w.acts, p.offs, p.state(), awake(p), p.resets]).toEqual([[], [], [], [], 'fighting', [], 0]);
      return p;
    };
    const a = alone();
    stand(a, 24, 29);
    a.step();
    expect(awake(a)).toEqual(THREE);
    const b = alone();
    b.hp(GUARD[0], 60);
    b.step();
    expect(awake(b)).toEqual(THREE);
  });
  it('a new attempt: nobody is held or marked from before, and in its summer the three stand by again', () => {
    // GUARDS battle.ts dismiss() and restart(): `run.standing`, `joined`, `had`
    const p = summer();
    stand(p, 24, 29);
    p.step();
    expect(awake(p)).toEqual(THREE);
    p.b.restart(G);
    expect(awake(p), 'before it begins nobody stands by').toEqual(THREE);
    p.hp(K2, 100);
    p.arrivals.length = 0;
    toSummer(begin(p));
    p.run(5);
    expect([awake(p), holds(p)]).toEqual([[], FOREVER]);
  });
  it('7. without anybody who stands by it is as it was, and spring does not differ for summer\'s three', () => {
    // GUARDS every `stands`, `posted` and `garden` branch of standBy in battle.ts: empty, they change nothing. (The rows above in this file, none of which has a standBy, hold it to what it was.)
    const fight = (more: Partial<BattleWithParts>) => {
      const f = real([...tower(), ...WALL[1].map((id, i) => who(id, i * 3 - 4.5, 16)), who(K2, 0, 30)], [{}, { keeper: K2 }], [{ ids: WALL[1] }], TOWER, more), track: number[] = [];
      f.run(15, () => void f.w.enemies.forEach((e) => track.push(e.pos.x, e.pos.y, e.pos.z)));
      return { track, outs: f.outs, tells: f.tells(...TOWER, ...WALL[1], K2).map((e) => [e.p.enemyId, e.time]) };
    };
    const is = fight({});
    expect(is.tells.length).toBeGreaterThan(2);
    expect(fight({ standBy: [] })).toEqual(is);
    const spring = (p: Play) => {
      begin(p);
      const outs = Array.from({ length: 300 }, () => p.step());
      p.hp(K2, 0);
      for (let i = 0; i < 200; i++) outs.push(p.step());
      return outs;
    };
    expect(spring(seasons())).toEqual(spring(seasons({}, [])));
  });
  it('7. the level check: beside acts whoever stands by has a place of his own, `on`, and is of an act; his mates may come with it', () => {
    // GUARDS gardenProblems: `s.on?.length`, `mayStand`; shared/battle.ts battleProblems(): `planned` in the lines of standBy
    const g = garden(), on = [box3(-4, 0, 30, 4, 0, 38)], problems = (b: Partial<Battle>) => gardenProblems({ ...g, ...b });
    expect(problems({ standBy: [{ id: K3, on, also: [CASTER] }, { id: CASTER, on, also: [K3] }] })).toEqual([]);
    expect(problems({ standBy: [{ id: K3, fallen: 1 }] })).toEqual([expect.stringMatching(/standBy 9003 needs a place/)]);
    expect(problems({ standBy: [{ id: K3, on: [] }] })).toEqual([expect.stringMatching(/standBy 9003 needs a place/)]);
    for (const id of [TOWER[0], WALL[3][0]]) expect(problems({ standBy: [{ id, on }] })).toEqual([expect.stringMatching(new RegExp(`standBy ${id} is in none of its acts`))]);
    expect(problems({ wisps: { from: at(0, 0, 0) } })).toEqual([expect.stringMatching(/neither companies nor wisps/)]);
    expect(problems({ companies: [{ ids: [K2], ground: GROUND }] })).toEqual([expect.stringMatching(/neither companies nor wisps/)]);
    // the whole level's: KNIGHT is in groupId G; GUARD are planned act-company members with spawns in level.spawns.enemies
    // (groupId: 0 so they test the `planned` lookup path directly). The top lies on the act's own ground only.
    const QUARTER = [box3(20, 0, 10, 40, 0, 40)], peak = box3(24, 0, 28, 30, 0, 34);
    const guardSpawns = GUARD.map((id, i) => ({ ...who(id, 25 + i, 30), groupId: 0 }));
    const said = (standBy: Stand, company = [...GUARD, ...OTHERS], extraSpawns: EnemySpawn[] = guardSpawns, more: Partial<Battle> = {}) =>
      battleProblems(levelOf({ groupId: G, gap: 0.4, ground: GROUND, acts: [{ keeper: KNIGHT, company, ground: QUARTER }], standBy, ...more }, [who(KNIGHT, 26, 30), ...extraSpawns])).filter((m) => /standBy|stand by/.test(m));
    // 1. standBy with on naming an act-company member (with or without a level.spawns.enemies entry, e.g. Garrison's 3222/3223), box on that act's ground: nothing reported
    expect(said(standers(peak))).toEqual([]);
    expect(said(standers(peak), [...GUARD, ...OTHERS], [])).toEqual([]);
    // 2. neither a member nor planned: reported
    expect(said([...standers(peak), { id: 9999, on: [peak] }])).toEqual([expect.stringMatching(/standBy 9999 is not one of its members/)]);
    expect(said([{ id: KNIGHT, on: [peak], also: [9999] }])).toEqual([expect.stringMatching(/also joins for 9999/)]);
    // 3. an `on` box touching neither Battle.ground nor any act's ground: reported
    expect(said([{ id: KNIGHT, on: [box3(50, 0, 50, 52, 0, 52)] }])).toEqual([expect.stringMatching(/does not touch the battle's ground/)]);
    // 4. every member and every planned id standing by: reported; with one planned id not standing by: not reported
    expect(said(standers(peak), GUARD), 'nobody would be left to fight').toEqual([expect.stringMatching(/all its members stand by/)]);
    // 5. an unseen white of an act's company who has a spawn in the level standing by with `up` set: reported
    const unseenGuard = [{ ...who(GUARD[0], 25, 30, 'phantom'), groupId: 0, ambush: { at: at(25, 0, 30), radius: 8, unseen: true } }, guardSpawns[1]];
    expect(said(standers(peak), [...GUARD, ...OTHERS], unseenGuard, { up: { max: 2 } })).toEqual([expect.stringMatching(/waits unseen in a battle with up/)]);
    // Garrison (eaaf08b7): an act's caster may arrive in a `later` wave (not in `company`) as long as he is in lanes.far
    const laterCasterAct: GardenAct = {
      keeper: K2,
      mains: [K2, K3],
      company: [OTHERS[0]],
      caster: CASTER,
      later: [{ ids: [CASTER], when: { kind: 'allFallen', ids: [OTHERS[0]] } }],
    };
    expect(gardenProblems({ groupId: G, gap: 0.4, ground: GROUND, acts: [laterCasterAct, { keeper: K4 }], lanes: { far: [CASTER] } })).toEqual([]);
    expect(gardenProblems({ groupId: G, gap: 0.4, ground: GROUND, acts: [{ ...laterCasterAct, later: [] }, { keeper: K4 }], lanes: { far: [CASTER] } }))
      .toEqual([expect.stringMatching(new RegExp(`caster ${CASTER} is not in its company or later waves`))]);
  });
});

// ------------------------------------------------------------------------------------------------ stair heads (Battle.acts[k].holds)
describe('fodder off its turn cuts him off (`holds`)', () => {
  const REDS = ids(9601, 4), LEFT = at(-4, 0, 14), RIGHT = at(4, 0, 14);
  /** Four reds of an act, one of them near each point and two between; the player at (0, 5) looks along +z. */
  const cut = (holds: Vec3[] | undefined, spots: readonly [number, number][] = [[-6, 20], [6, 20], [-1, 22], [1, 22]]) => {
    const reds = spots.map(([x, z], i): EnemySpawn => ({ ...who(REDS[i], x, z), fodder: true }));
    const act: GardenAct = { company: reds.map((r) => r.id), ...(holds ? { holds } : {}) };
    const f = real(reds, [act], [], []), world = f.w.sim.physics;
    return { ...f, world, held: () => REDS.map((id) => cutOffFor(world, id)) };
  };
  const some = (held: (Vec3 | null)[]): Vec3[] => held.filter((h): h is Vec3 => h !== null);
  it('two of four take the two points, run there and stand facing him in his view, and never warn; the other two fight', () => {
    // GUARDS battle.ts cutOffs (the nearest, one a point, who has one keeps it); ninja.ts cutsOff, and `cutOffPoint` in askPlace
    const f = cut([LEFT, RIGHT]);
    f.run(1);
    expect(f.held()).toEqual([LEFT, RIGHT, null, null]);
    f.run(9, () => expect(f.held()).toEqual([LEFT, RIGHT, null, null]));
    [LEFT, RIGHT].forEach((h, i) => {
      const a = f.of(REDS[i]);
      expect(distXZ(a.pos, h), `${a.id} is there`).toBeLessThan(0.7);
      expect(Math.abs(angleDiff(a.yaw, yawOf(at(f.he.x - a.pos.x, 0, f.he.z - a.pos.z)))), `${a.id} faces him`).toBeLessThan(0.1);
      expect(inPicture(f.w.ctx(), at(a.pos.x, a.pos.y + 1, a.pos.z)), `${a.id} is in view`).toBe(true);
    });
    expect(f.tells(REDS[0], REDS[1])).toEqual([]);
    expect(f.tells(REDS[2], REDS[3]).length).toBeGreaterThan(0);
  });
  it('never all of them: with two left one holds, the last one left holds nothing; and never more than three', () => {
    // GUARDS battle.ts cutOffs: `fodder.length - 1` and GARDEN.holdMaxCount in `most`
    const f = cut([LEFT, RIGHT, at(0, 0, 16), at(2, 0, 18)]);
    f.run(0.5);
    expect(some(f.held()).length).toBe(GARDEN.holdMaxCount);
    expect(new Set(some(f.held())).size, 'one a point').toBe(GARDEN.holdMaxCount);
    for (const [fallen, holding] of [[REDS[0], 2], [REDS[1], 1], [REDS[2], 0]]) {
      f.fell(fallen);
      f.step();
      expect(some(f.held()).length, `${fallen} has fallen`).toBe(holding);
      expect(cutOffFor(f.world, fallen)).toBeNull();
    }
  });
  it('he walks up to a point: whoever holds it is let go and fights him; the other one stays', () => {
    // GUARDS battle.ts cutOffs: GARDEN.holdMinDist in `free`; ninja.ts cutsOff: false without a point
    const f = cut([LEFT, RIGHT]);
    f.run(4);
    expect(f.held()).toEqual([LEFT, RIGHT, null, null]);
    // (on foot: a jump of 6 m would be a respawn to them)
    const from = { ...f.he }, to = at(-2, 0, 11.2);
    expect(distXZ(to, LEFT)).toBeLessThan(GARDEN.holdMinDist);
    for (let i = 1; i <= 90; i++) {
      Object.assign(f.he, at(from.x + ((to.x - from.x) * i) / 90, 0, from.z + ((to.z - from.z) * i) / 90));
      f.step();
    }
    expect(f.held().slice(0, 2)).toEqual([null, RIGHT]);
    expect(f.run(15, () => f.tells(REDS[0]).length > 0), 'he engages').toBe(true);
    expect(f.tells(REDS[1])).toEqual([]);
  });
  it('no closed ring: a blow reaches who holds a point, he lets go of it at once, and the next one kills him', () => {
    // GUARDS battle.ts cutOffs: `!this.hurt(run, a)`; nobody who holds a point stands by
    const f = cut([LEFT, RIGHT]);
    f.run(4);
    const red = f.of(REDS[0]), blow = (damage: number) => deliverHit(f.w.ctx(), red, makeHit(f.w.player, red, { kind: 'swipe', damage, knockback: 0 }));
    expect([cutOffFor(f.world, red.id), standsBy(f.world, red), red.hp()]).toEqual([LEFT, false, FODDER_HP]);
    expect(blow(5)).toMatchObject({ applied: true, killed: false });
    f.step();
    expect(cutOffFor(f.world, red.id)).toBeNull();
    expect(blow(FODDER_HP)).toMatchObject({ applied: true, killed: true });
    f.step();
    expect([red.alive(), cutOffFor(f.world, red.id)]).toEqual([false, null]);
  });
  it('a point too far, too near or out of his picture is left alone; a new attempt and the win clear them all', () => {
    // GUARDS battle.ts cutOffs: holdMaxDist, holdMinDist, inPicture; dropCutOffs in dismiss
    const f = cut([at(0, 0, 30), at(0, 0, 8), at(12, 0, 3), RIGHT]);
    f.run(0.5, () => expect(some(f.held()).every((h) => distXZ(h, RIGHT) === 0)).toBe(true));
    expect(some(f.held())).toEqual([RIGHT]);
    f.b.restart(G);
    expect(some(f.held())).toEqual([]);
    f.run(0.5);
    expect(some(f.held()), 'and again in the new one').toEqual([RIGHT]);
    f.b.setWon(f.world, G);
    expect(some(f.held())).toEqual([]);
  });
  it('without `holds` nobody is ever given a point, and it is the same fight step for step as with none to take', () => {
    // GUARDS battle.ts step(): `garden?.holds()`; ninja.ts: cutOffPoint null changes nothing in askPlace and step
    const fight = (holds: Vec3[] | undefined) => {
      const f = cut(holds), track: number[] = [];
      f.run(12, () => {
        expect(some(f.held())).toEqual([]);
        for (const id of REDS) track.push(f.of(id).pos.x, f.of(id).pos.z, f.of(id).yaw);
      });
      return { track, tells: f.tells(...REDS).map((e) => [e.p.enemyId, e.p.kind, e.time]) };
    };
    const without = fight(undefined);
    expect(without.tells.length).toBeGreaterThan(0);
    expect(fight([])).toEqual(without);
    expect(fight([at(0, 0, 30)]), 'one out of range').toEqual(without);
  });
  it('camera-turn grace (1.0 s): out of view 0.5 s still held by the same one, back in view keeps it, out of view 1.5 s lets go', () => {
    // GUARDS battle.ts cutOffs: GARDEN.holdGraceSec (`cutOffSeen`)
    const f = cut([LEFT, RIGHT]);
    f.run(1);
    expect(f.held()).toEqual([LEFT, RIGHT, null, null]);
    // Turn camera 180° away (yaw = PI): both points leave the player's picture
    f.look.yaw = PI;
    f.run(0.5);
    expect(f.held(), '0.5 s out of view: still held by the exact same reds').toEqual([LEFT, RIGHT, null, null]);
    // Look back within 1.0 s: refreshes grace so another 0.7 s out of view still keeps them
    f.look.yaw = 0;
    f.run(0.1);
    f.look.yaw = PI;
    f.run(0.7);
    expect(f.held(), 'refreshed by looking back: 0.7 s out of view still held').toEqual([LEFT, RIGHT, null, null]);
    // Stay out of view past 1.0 s (total 1.5 s since last seen): both let go
    f.run(0.8);
    expect(f.held(), '1.5 s out of view: both let go').toEqual([null, null, null, null]);
  });
  // These controls concern the ordinary clock. Both attackers have already spent their first turn.
  function pastArrival(turn: SharedTurn, reds: number[]) {
    for (const [i, id] of reds.entries()) {
      const at = -6 + 2 * i;
      turn.begin(id, at, at + 1);
      turn.end(id, at + 0.5);
    }
  }
  it('garden arrival: the first rear slash may start early but gives the full long warning; the next waits', () => {
    const id = 9612;
    const f = real([{ ...who(id, 0, 1.5), fodder: true }], [{ company: [id] }], [], []);
    f.run(TURN.behindGraceSec - FIXED_DT);
    const tells = f.tells(id);
    expect(tells).toHaveLength(1);
    expect(tells[0].p).toMatchObject({ kind: 'slash', duration: TURN.behindWarningSec });
    const strike = f.w.events('swipe', e => e.ownerId === id)[0];
    expect(strike.time - tells[0].time).toBeGreaterThanOrEqual(TURN.behindWarningSec - 1e-6);
  });
  it('a holder counts as neither in nor out of his picture: two veterans behind him wait 3 s then one warns (≥ 0.8 s), and letting go counts again from that step', () => {
    // GUARDS battle.ts step(): cutOffs() before fodderView(); fodderView(): `run.cutOff.has(a.id)`
    const PT = at(0, 0, 14);
    const ids3 = [9611, 9612, 9613];
    // 9611 right in front at PT (holder in view), 9612 and 9613 behind the player (at z = 1.5, player at z = 5 looking +z)
    const reds: EnemySpawn[] = [
      { ...who(ids3[0], 0, 14), fodder: true },
      { ...who(ids3[1], -1.2, 1.5), fodder: true },
      { ...who(ids3[2], 1.2, 1.5), fodder: true },
    ];
    // One place: both stay behind. With two the second blade flanks into view (next row).
    const f = real(reds, [{ company: ids3, holds: [PT], press: 1 }], [], []);
    pastArrival(f.turn(), ids3.slice(1));
    const world = f.w.sim.physics;
    const tellsOf = (from: number, to: number) =>
      f.tells(ids3[1], ids3[2]).filter((e) => e.time >= from - 1e-6 && e.time <= to + 1e-6);
    // Let 9611 take PT in view while 9612 and 9613 stay behind the player (camera yaw = 0, looking +z)
    f.run(0.5);
    expect(cutOffFor(world, ids3[0]), '9611 holds PT in view').toBe(PT);
    expect(inPicture(f.w.ctx(), at(f.of(ids3[0]).pos.x, 1, f.of(ids3[0]).pos.z)), 'holder is in picture').toBe(true);
    // Before 3 s (TURN.behindGraceSec): neither behind-him red may begin
    f.run(2.2); // t = 2.7 s < 3.0 s
    expect(tellsOf(0, 2.7), 'before 3 s: neither behind him begins').toEqual([]);
    // After 3 s: one of the two behind him begins, with at least 0.8 s (TURN.behindWarningSec) of warning
    const warned = f.run(5.0, () => f.tells(ids3[1], ids3[2]).length > 0);
    expect(warned, 'after 3 s: one behind him begins although holder is in view').toBe(true);
    const first = f.tells(ids3[1], ids3[2])[0];
    expect(first.time, 'not before 3 s').toBeGreaterThanOrEqual(TURN.behindGraceSec - 0.05);
    expect((first.p as { duration?: number }).duration ?? 0, 'warning ≥ 0.8 s').toBeGreaterThanOrEqual(TURN.behindWarningSec - 1e-6);

    // Second part: a holder let go counts in fodderView again from THAT EXACT STEP (resets the 3 s behind-him clock immediately)
    const g = real(reds, [{ company: ids3, holds: [PT], press: 1 }], [], []);
    pastArrival(g.turn(), ids3.slice(1));
    const gw = g.w.sim.physics;
    g.run(2.2); // 9611 holds PT in view; behind-him clock has been running for ~2.2 s (0.8 s from firing)
    expect(cutOffFor(gw, ids3[0])).toBe(PT);
    expect(g.tells(ids3[1], ids3[2])).toEqual([]);
    // Hurt 9611 (5 dmg): on the VERY NEXT STEP cutOffs releases him AND fodderView puts him into `seen`, resetting allOutSince
    const holder = g.of(ids3[0]);
    deliverHit(g.w.ctx(), holder, makeHit(g.w.player, holder, { kind: 'swipe', damage: 5, knockback: 0 }));
    g.step();
    expect(cutOffFor(gw, ids3[0]), 'holder let go on that step').toBeNull();
    // Run another 1.8 s (past t = 3.0 s, to t = 4.0 s) while 9611 stays in view in front: behind-him reds MUST NOT fire!
    g.run(1.8);
    expect(g.tells(ids3[1], ids3[2]), 'holder back in view on that step kept behind-him reds quiet past 3 s').toEqual([]);
  });
  it('with two places the second veteran rear blade flanks into view; only a visible slash warns before grace', () => {
    const PT = at(0, 0, 14);
    const ids3 = [9611, 9612, 9613];
    // 9611 right in front at PT (holder in view), 9612 and 9613 behind the player (at z = 1.5, player at z = 5 looking +z)
    const reds: EnemySpawn[] = [
      { ...who(ids3[0], 0, 14), fodder: true },
      { ...who(ids3[1], -1.2, 1.5), fodder: true },
      { ...who(ids3[2], 1.2, 1.5), fodder: true },
    ];
    const f = real(reds, [{ company: ids3, holds: [PT] }], [], []);
    pastArrival(f.turn(), ids3.slice(1));
    let checked = 0;
    f.run(TURN.behindGraceSec - FIXED_DT, () => {
      const tells = f.tells(...ids3);
      for (const e of tells.slice(checked)) {
        const tell = e.p as { enemyId: number; kind: string; duration: number };
        const n = f.of(tell.enemyId);
        expect(inPicture(f.w.ctx(), at(n.pos.x, 1, n.pos.z))).toBe(true);
        expect(tell).toMatchObject({ kind: 'slash', duration: NINJA.slashTelegraph });
      }
      checked = tells.length;
    });
    expect(f.tells(ids3[2]).length).toBeGreaterThan(0);
  });
  it('only classes reading cutOffFor (reds) take points: a fodder bandit right at the point does not take a hold slot', () => {
    // GUARDS battle.ts cutOffs: `canCutOff === true`
    const B = 9620, R1 = 9621, R2 = 9622;
    const people: EnemySpawn[] = [
      { ...who(B, LEFT.x, LEFT.z, 'bandit'), fodder: true }, // right on LEFT
      { ...who(R1, 0, 20, 'blade'), fodder: true },
      { ...who(R2, 2, 20, 'blade'), fodder: true },
    ];
    const f = real(people, [{ company: [B, R1, R2], holds: [LEFT] }], [], []);
    const world = f.w.sim.physics;
    f.run(1);
    expect(cutOffFor(world, B), 'bandit does not use up the hold point').toBeNull();
    expect(cutOffFor(world, R1), 'nearest red takes LEFT instead').toBe(LEFT);
  });
});

// ------------------------------------------------------------------------------------------------ the leader who stands by at first (Battle.acts[k].leaderHold)
describe('a leader stands by until so many of the act have fallen (`leaderHold`)', () => {
  const REDS = ids(9840, 4), HOLD = { id: CASTER, fallen: REDS, count: 3 };
  /** the sorcerer as the act's keeper, 14 m off in the open, and four reds of his */
  const held = (leaderHold: NonNullable<GardenAct['leaderHold']> | null = HOLD, cls: NinjaClass = 'sorcerer') =>
    real([who(CASTER, 0, 19, cls), ...REDS.map((id, i) => who(id, 8 * i - 12, 30))], [{ keeper: CASTER, mains: [CASTER], company: REDS, ...(leaderHold ? { leaderHold } : {}) }], [], [CASTER]);
  const blow = (f: ReturnType<typeof held>, kind: 'swipe' | 'shuriken' = 'swipe') => deliverHit(f.w.ctx(), f.of(CASTER), makeHit(f.w.player, f.of(CASTER), { kind, damage: 5, knockback: 0, heavy: kind === 'swipe' }));
  const waits = (f: ReturnType<typeof held>) => standsBy(f.w.sim.physics, f.of(CASTER));

  it('he begins nothing until the last of the count falls, and from that step on he is free; without it he casts', () => {
    // GUARDS battle.ts Garden.holdLeader: `h.fallen.filter(...).length < h.count`, `turn?.hold(h.id, ...)`, freeLeader
    const c = held(null);
    expect(c.run(12, () => c.tells(CASTER).length > 0), 'without the hold he casts').toBe(true);
    const f = held();
    f.run(15);
    f.fell(REDS[0]);
    f.fell(REDS[1]);
    f.run(5);
    expect([waits(f), f.tells(CASTER)], 'two of three are down').toEqual([true, []]);
    f.fell(REDS[2]);
    f.step();
    expect(waits(f), 'free in the very step').toBe(false);
    expect(f.run(GARDEN.leaderGathers - 2 * FIXED_DT, () => f.tells(CASTER).length > 0), 'the turn is not his yet').toBe(false);
    expect(f.run(12, () => f.tells(CASTER).length > 0), 'then he fights').toBe(true);
  });

  it('every blow and every star is parried while he waits, none makes him join; free, he can be struck in that step', () => {
    // GUARDS battle.ts Garden.holdLeader: `setStandsBy(ctx.physics, h.id, true)` anew in every step
    const f = held(HOLD, 'blade'); // (a sorcerer would warp out of the last blow)
    f.run(1);
    const hp = f.of(CASTER).hp();
    for (let n = 0; n < 6; n++) {
      expect(blow(f, n % 2 ? 'shuriken' : 'swipe')).toMatchObject({ applied: false, deflected: true });
      f.run(0.5);
      expect([waits(f), f.of(CASTER).hp()], `after blow ${n + 1}`).toEqual([true, hp]);
    }
    expect(f.w.events('deflect', (e) => e.targetId === CASTER && e.guard === true).length, 'each shown and heard as a parry').toBe(6);
    REDS.slice(0, 3).forEach((id) => f.fell(id));
    f.step();
    const hit = blow(f);
    expect([hit.applied, hit.damage > 0]).toEqual([true, true]);
  });

  it('the attempt is over: nobody stays marked', () => {
    // GUARDS battle.ts Garden.dismiss / reset: freeLeader
    const f = held();
    f.run(1);
    expect(waits(f)).toBe(true);
    f.b.restart(G);
    expect(waits(f)).toBe(false);
  });

  it('the check of the level names what cannot be', () => {
    // GUARDS battle.ts gardenProblems: leaderHold
    const told = (leaderHold: NonNullable<GardenAct['leaderHold']>) => gardenProblems({ groupId: G, gap: 0.4, ground: GROUND, acts: [{ keeper: CASTER, mains: [CASTER], company: REDS, leaderHold } as GardenAct], lanes: { far: [CASTER] } });
    expect(told(HOLD)).toEqual([]);
    expect(told({ ...HOLD, id: REDS[0] })).toEqual(expect.arrayContaining([expect.stringMatching(/leaderHold holds 9840, who is not a main/)]));
    expect(told({ ...HOLD, fallen: [...REDS, 9999] })).toEqual([expect.stringMatching(/leaderHold counts 9999, who is not in the act/)]);
    expect(told({ ...HOLD, count: 5 })).toEqual([expect.stringMatching(/leaderHold waits for 5 fallen, but it must be 1 to 4/)]);
  });
});

// ------------------------------------------------------------------------------------------------ tower-top sorcerer hold (Battle.acts[k].casterHold)
describe("summer: the sorcerer holds his casts at a player on the tower's top while the knight lives (`casterHold`)", () => {
  const KNIGHT = K3, TOP_BOX = box3(-12, 2.8, 12, -2, 8, 24);
  const DECK: Level['solids'] = [solid(box3(-12, 0, 12, -2, 3, 24))];
  const ON_TOP = at(-3, 3.01, 16), ON_LAWN = at(-0.5, 0, 16), AT_RIM = at(-1.5, 1.8, 16);
  /** Real heavy (knight) on the 3 m tower top, real sorcerer at (0, 0, 30) in unobstructed view from top, east rim, and lawn. */
  const towerFight = (withHold = true) => {
    const people: EnemySpawn[] = [
      { ...who(KNIGHT, -8, 20, 'heavy'), pos: at(-8, 3, 20) },
      who(CASTER, 0, 30, 'sorcerer'),
    ];
    const act: GardenAct = {
      keeper: KNIGHT,
      mains: [KNIGHT, CASTER],
      company: [CASTER],
      caster: CASTER,
      ...(withHold ? { casterHold: { caster: CASTER, whileAlive: KNIGHT, box: TOP_BOX } } : {}),
    };
    const f = real(people, [act], [], [CASTER], {}, DECK);
    return f;
  };
  const casts = (f: ReturnType<typeof towerFight>) => f.tells(CASTER);

  it('summer fallbackBox: either blow on the lawn brings the siege once; its caster waits for the knight to fall', () => {
    const box = box3(-20, -1, 0, 20, 8, 40);
    for (const knightFirst of [true, false]) {
      const f = real([who(KNIGHT, 0, 18, 'heavy'), who(CASTER, 0, 30, 'sorcerer')], [{
        keeper: KNIGHT, mains: [KNIGHT, CASTER], caster: CASTER, casterHold: { caster: CASTER, whileAlive: KNIGHT, box },
        later: [{ ids: [CASTER], when: { kind: 'engagedOn', id: KNIGHT, box, fallbackBox: TOP_BOX } }],
      }], [], [CASTER], {}, DECK);
      Object.assign(f.he, ON_LAWN);
      f.step();
      const k = f.of(KNIGHT), p = f.w.player, [from, to] = knightFirst ? [k, p] : [p, k];
      // The knight turns a light frontal swipe. Use the player's heavy finisher for an actual wound.
      const hit = deliverHit(f.w.ctx(), to, makeHit(from, to, { kind: 'swipe', damage: 5, knockback: 0, heavy: !knightFirst }));
      expect(hit.damage, knightFirst ? 'the knight struck' : 'the player struck').toBeGreaterThan(0);
      expect(f.step().arrivals?.map(a => a.ids)).toEqual([[CASTER]]);
      f.run(8);
      expect(casts(f)).toEqual([]);
      f.fell(KNIGHT);
      expect(f.run(8, () => casts(f).length > 0)).toBe(true);
      expect(f.outs.flatMap(o => o.arrivals ?? []).map(a => a.ids)).toEqual([[CASTER]]);
    }
  });

  it('1. knight alive, player grounded on the tower top for 30 s: no cast begins, and sorcerer is not marked standsBy', () => {
    // GUARDS battle.ts Garden.holdCaster: `turn.hold(ch.caster, Infinity)` while `casterFloor && !fallen.has(whileAlive)`
    const f = towerFight(true);
    Object.assign(f.he, ON_TOP);
    f.run(30);
    expect(casts(f), 'no sorcerer cast for 30 s on top while knight lives').toEqual([]);
    expect(standsBy(f.w.sim.physics, f.of(CASTER)), 'not counted as standing by').toBe(false);
    expect(f.b.reports()[0].state).toBe('fighting');
  });

  it('2. knight alive, player jumps on the tower top for 10 s: no cast begins (last grounded floor stays inside box)', () => {
    // GUARDS battle.ts Garden.holdCaster: `casterFloor` updated only while `p.view().grounded`
    const f = towerFight(true);
    Object.assign(f.he, ON_TOP);
    f.run(1); // land on the top first so last grounded floor is inside TOP_BOX
    expect(f.w.player.view().grounded).toBe(true);
    // Repeated realistic 2.5 m jumps on the top for 10 s (stays below SORCERER_AI.respawnJump = 6 m)
    for (let k = 0; k < 600; k++) {
      const air = k % 40 < 30;
      Object.assign(f.he, at(ON_TOP.x, air ? 5.5 : ON_TOP.y, ON_TOP.z));
      if (air) {
        (f.w.player as unknown as { grounded: boolean }).grounded = false;
        f.w.player.vel.y = 4;
      }
      f.step();
    }
    expect(casts(f), 'jumping on the top for 10 s never opens a cast').toEqual([]);
  });

  it('3. knight alive, player on the lawn or hanging at the rim: sorcerer casts as today; an open cast finishes if he steps onto the top', () => {
    // GUARDS battle.ts Garden.holdCaster: lawn/rim not held; turn.hold never calls callOff on an active cast
    const f = towerFight(true);
    Object.assign(f.he, ON_LAWN);
    expect(f.run(12, () => casts(f).length > 0), 'on lawn with knight alive: sorcerer casts as today').toBe(true);
    // Hanging at the rim (never grounded on top): still casts
    const g = towerFight(true);
    Object.assign(g.he, ON_LAWN);
    g.run(0.5); // last grounded floor is the lawn (outside TOP_BOX)
    Object.assign(g.he, AT_RIM); // hanging at east rim, airborne
    const rimCast = g.run(12, () => {
      (g.w.player as unknown as { grounded: boolean }).grounded = false;
      g.w.player.vel.y = 0;
      return casts(g).length > 0;
    });
    expect(rimCast, 'hanging at the rim from below: sorcerer still casts').toBe(true);
    // Already-begun cast is NOT cut off when player steps onto the top
    const h = towerFight(true);
    Object.assign(h.he, ON_LAWN);
    expect(h.run(12, () => casts(h).length > 0)).toBe(true);
    Object.assign(h.he, ON_TOP); // step onto top mid-cast
    expect(h.run(4, () => h.air().length > 0), 'open cast finishes and launches projectiles').toBe(true);
  });

  it('4. knight falls while player is on top -> casts within 8 s; stepping off top onto lawn while knight lives -> casts within 8 s', () => {
    // GUARDS battle.ts Garden.holdCaster: release branch `turn.hold(id, ctx.time)` on knight fall and on landing outside box
    const f = towerFight(true);
    Object.assign(f.he, ON_TOP);
    f.run(5);
    expect(casts(f)).toEqual([]);
    // Knight falls while player stays on top
    f.fell(KNIGHT);
    const fellAt = f.w.sim.time;
    expect(f.run(8, () => casts(f).length > 0), 'sorcerer casts within 8 s after knight falls').toBe(true);
    expect(casts(f)[0].time - fellAt).toBeLessThanOrEqual(8);

    // Player leaves top and lands on lawn while knight still lives
    const g = towerFight(true);
    Object.assign(g.he, ON_TOP);
    g.run(5);
    expect(casts(g)).toEqual([]);
    Object.assign(g.he, ON_LAWN); // back on lawn
    const leftAt = g.w.sim.time;
    expect(g.run(8, () => casts(g).length > 0), 'sorcerer casts within 8 s after player lands on lawn').toBe(true);
    expect(casts(g)[0].time - leftAt).toBeLessThanOrEqual(8);
  });

  it('5. level check (gardenProblems): validates both ids, far-lane caster, and ground overlap', () => {
    // GUARDS battle.ts gardenProblems: casterHold validation
    const base = (ch: NonNullable<GardenAct['casterHold']>, more: Partial<GardenAct> = {}, far: number[] = [CASTER]) =>
      gardenProblems({ groupId: G, gap: 0.4, ground: GROUND, acts: [{ keeper: KNIGHT, company: [CASTER], caster: CASTER, casterHold: ch, ...more }, { keeper: K4 }], lanes: { far } });
    expect(base({ caster: CASTER, whileAlive: KNIGHT, box: TOP_BOX })).toEqual([]);
    expect(base({ caster: CASTER, whileAlive: 9999, box: TOP_BOX })).toEqual([expect.stringMatching(/casterHold waits for 9999/)]);
    expect(base({ caster: 9999, whileAlive: KNIGHT, box: TOP_BOX })).toEqual([
      expect.stringMatching(/casterHold holds 9999/),
      expect.stringMatching(/casterHold 9999 is not a far-lane caster/),
    ]);
    expect(base({ caster: KNIGHT, whileAlive: KNIGHT, box: TOP_BOX })).toEqual([expect.stringMatching(/not a far-lane caster/)]);
    expect(base({ caster: CASTER, whileAlive: KNIGHT, box: box3(80, 0, 80, 90, 5, 90) })).toEqual([expect.stringMatching(/casterHold box does not touch its ground/)]);
  });

  it('6. parity: a battle without casterHold plays step for step as on main', () => {
    // GUARDS battle.ts Garden.holdCaster: inert when `casterHold` is absent
    const run = () => {
      const f = towerFight(false);
      Object.assign(f.he, ON_TOP);
      f.run(12);
      return casts(f).map((e) => [e.p.enemyId, e.p.kind, e.time]);
    };
    const a = run();
    expect(a.length, 'without casterHold: sorcerer casts on top as on main').toBeGreaterThan(0);
    expect(run()).toEqual(a);
  });
});

// ------------------------------------------------------------------------------------------------ summer's second white (Battle.acts[k].whitesUp)
describe("summer: the siege's second white (`whitesUp` per act, excess whites stay hidden in their hiding place)", () => {
  const KNIGHT = K3, W1 = 9701, W2 = 9702, B1 = 9703;
  const TOP_BOX = box3(-8, 2.8, 12, 8, 8, 28);
  const DECK: Level['solids'] = [solid(box3(-8, 0, 12, 8, 3, 28))];
  const ON_TOP = at(0, 3.01, 16);
  const TWO_HIDES = [
    { id: 'h1', at: at(-12, 0, 20), exit: at(-10, 0, 20), maxAtOnce: 2, sign: 'bamboo' as const },
    { id: 'h2', at: at(12, 0, 20), exit: at(10, 0, 20), maxAtOnce: 2, sign: 'bamboo' as const },
  ];

  const siege = (whitesUp?: number) => {
    const people: EnemySpawn[] = [
      { ...who(KNIGHT, -3, 24, 'heavy'), pos: at(-3, 3, 24) },
      { ...who(W1, -12, 20, 'phantom'), pos: at(-12, 0, 20) },
      { ...who(W2, 12, 20, 'phantom'), pos: at(12, 0, 20) },
      who(B1, 0, 30, 'blade'),
    ];
    const act: GardenAct = {
      keeper: KNIGHT,
      mains: [KNIGHT],
      company: [B1],
      ground: GROUND,
      later: [{ ids: [W1, W2], from: ['h1', 'h2'], when: { kind: 'engagedOn', id: KNIGHT, box: TOP_BOX, fallbackSec: 0.2 } }],
      ...(whitesUp === undefined ? {} : { whitesUp }),
    };
    const f = real(people, [act], [], [], { hides: TWO_HIDES }, DECK);
    Object.assign(f.he, ON_TOP);
    return f;
  };

  it('1. summer siege (`whitesUp: 2`), player on top 90 s felling nobody: both whites out, under way within 4 s, each warns or reaches view on top within 20 s, never two white warnings open at once', () => {
    // GUARDS battle.ts Garden.whitesLimit / Garden.loose / Garden.emerge: `act.whitesUp`
    const f = siege(2);
    const outAt = new Map<number, number>(), startPos = new Map<number, Vec3>();
    const movedAt = new Map<number, number>(), seenOrWarnedAt = new Map<number, number>();
    const openEnd = new Map<number, number>();
    let twoOpen = false;
    let prevTells = 0;
    for (let i = 0; i < Math.round(90 / FIXED_DT); i++) {
      const step = f.step();
      const t = f.w.sim.time;
      for (const a of step.arrivals ?? []) {
        for (const id of a.ids) if (id === W1 || id === W2) {
          outAt.set(id, t);
          startPos.set(id, { ...f.of(id).pos });
        }
      }
      const tells = f.tells(W1, W2);
      for (let j = prevTells; j < tells.length; j++) {
        const e = tells[j];
        const id = e.p.enemyId as number, dur = (e.p as { duration?: number }).duration ?? 0;
        if (dur > 0) {
          openEnd.set(id, t + dur);
          if (!seenOrWarnedAt.has(id) && outAt.has(id)) seenOrWarnedAt.set(id, t - outAt.get(id)!);
        } else {
          openEnd.delete(id);
        }
      }
      prevTells = tells.length;
      const liveOpen = [...openEnd.entries()].filter(([, until]) => until > t + 1e-6);
      if (liveOpen.length >= 2) twoOpen = true;
      for (const id of [W1, W2]) {
        if (!outAt.has(id)) continue;
        const n = f.of(id);
        const dt = t - outAt.get(id)!;
        if (!movedAt.has(id) && distXZ(n.pos, startPos.get(id)!) > 1) movedAt.set(id, dt);
        if (!seenOrWarnedAt.has(id) && n.pos.y >= 2.5 && inPicture(f.w.ctx(), at(n.pos.x, n.pos.y + 1, n.pos.z))) seenOrWarnedAt.set(id, dt);
      }
    }
    console.log(`[whitesUp] out=${JSON.stringify([...outAt])} moved=${JSON.stringify([...movedAt])} seenOrWarned=${JSON.stringify([...seenOrWarnedAt])} tells=${f.tells(W1, W2).length}`);
    for (const id of [W1, W2]) {
      expect(outAt.has(id), `white ${id} stepped out`).toBe(true);
      expect(standsBy(f.w.sim.physics, { id }), `white ${id} not held waiting in view`).toBe(false);
      expect(movedAt.get(id) ?? Infinity, `white ${id} under way within 4 s`).toBeLessThanOrEqual(4);
      expect(seenOrWarnedAt.get(id) ?? Infinity, `white ${id} warned or on top in view within 20 s`).toBeLessThanOrEqual(20);
    }
    expect(twoOpen, 'never two white warnings open at once').toBe(false);
  });

  it('2. `whitesUp: 1` (default) with two whites in a later wave: second stays hidden (no sign, no arrival) until first falls, then gets sign and steps out', () => {
    // GUARDS battle.ts Garden.emerge: `whiteRoom` keeps excess whites inside their hiding place
    const f = siege(1);
    const signed: number[] = [], arrived: number[] = [];
    const record = (s: BattleStep) => {
      for (const h of s.hideSigns ?? []) signed.push(...h.ids);
      for (const a of s.arrivals ?? []) arrived.push(...a.ids);
    };
    for (let i = 0; i < Math.round(12 / FIXED_DT); i++) record(f.step());
    expect(signed.filter((id) => id === W1 || id === W2), 'only 1st white gets a sign while alive').toEqual([W1]);
    expect(arrived.filter((id) => id === W1 || id === W2), 'only 1st white steps out while alive').toEqual([W1]);
    // 1st white falls: 2nd white now gets its sign and steps out
    f.fell(W1);
    for (let i = 0; i < Math.round(6 / FIXED_DT); i++) record(f.step());
    expect(signed.filter((id) => id === W1 || id === W2), '2nd white gets sign after 1st falls').toEqual([W1, W2]);
    expect(arrived.filter((id) => id === W1 || id === W2), '2nd white steps out after sign').toEqual([W1, W2]);
  });

  it('3. level check (`gardenProblems`) and parity without `whitesUp`', () => {
    // GUARDS battle.ts gardenProblems: whitesUp >= 1 and <= whites in act; inert when absent
    const whiteSet = new Set([W1, W2]);
    const probs = (whitesUp: number) =>
      gardenProblems({ groupId: G, gap: 0.4, ground: GROUND, hides: TWO_HIDES, acts: [{ keeper: KNIGHT, mains: [KNIGHT], company: [B1], later: [{ ids: [W1, W2], from: ['h1', 'h2'], when: { kind: 'engagedOn', id: KNIGHT, box: TOP_BOX } }], whitesUp }, { keeper: K4 }] }, [], whiteSet);
    expect(probs(1)).toEqual([]);
    expect(probs(2)).toEqual([]);
    expect(probs(0)).toEqual([expect.stringMatching(/whitesUp is 0/)]);
    expect(probs(-1)).toEqual([expect.stringMatching(/whitesUp is -1/)]);
    expect(probs(1.5)).toEqual([expect.stringMatching(/whitesUp is 1.5/)]);
    expect(probs(3)).toEqual([expect.stringMatching(/whitesUp is 3, but it has only 2 white/)]);
    // Without whitesUp: behaves identically to whitesUp: 1 (default GARDEN.whitesUp.kept)
    const run = (w?: number) => {
      const f = siege(w);
      const out: number[] = [];
      for (let i = 0; i < Math.round(10 / FIXED_DT); i++) for (const a of f.step().arrivals ?? []) out.push(...a.ids);
      return out;
    };
    expect(run(undefined)).toEqual(run(1));
  });
});

// The next lawn touches this one: wrongSide permits both, but the player would leave the fight past z = -4.
describe('adjoining lawns: arrived blades respect the open act', () => {
  function lawns(count: number) {
    const reds = WALL[1].slice(0, count), next = [box3(-20, 0, -40, 20, 0, 0)];
    const f = real([...reds.map((id, i) => who(id, 3 * (i - (count - 1) / 2), 10)), who(K2, 0, -30)], [
      { ground: GROUND, company: reds, ...(count === 1 ? { ends: 'all' as const } : {}) },
      { keeper: K2, ground: next },
    ], [], [], { strip: 4 });
    f.run(0.25);
    const world = f.w.sim.physics, battle = battleOf(f.w.sim.level, G)!;
    const inside = (p: Vec3) => onActiveGround(world, battle, p.x, p.z, p.y);
    Object.assign(f.he, at(0, 0, -4));
    expect(inside(f.he)).toBe(true);
    const blades = reds.map(id => f.of(id) as NinjaActor);
    for (const a of blades) expect(arrivedInAct(world, a)).toBe(true);
    let tick = 0, goals = 0;
    const warnings: number[] = [];
    f.w.sim.events.on('enemyTelegraph', e => {
      if (!reds.includes(e.enemyId) || e.duration <= 0) return;
      expect(inside(f.of(e.enemyId).pos), 'warning opened beyond the strip').toBe(true);
      warnings.push(tick);
    });
    const step = () => {
      tick++;
      f.step();
      for (const a of blades) {
        const goal = a.debug().goal;
        if (!goal) continue;
        goals++;
        expect(inside(goal), 'pursuit beyond the strip').toBe(true);
      }
    };
    return { f, blades, inside, warnings, step, goals: () => goals };
  }

  it('returns from 3 m beyond the strip within 3 s, even with the player blocking the nearest point', () => {
    const { f, blades: [a], inside, step } = lawns(1);
    Object.assign(a.pos, at(0, 0, -7));
    expect(wrongSide(f.w.sim.physics, a, a.pos.x, a.pos.z)).toBe(false);
    expect(inside(a.pos)).toBe(false);
    for (let i = 0; i < 3 / FIXED_DT && !inside(a.pos); i++) step();
    expect(inside(a.pos)).toBe(true);
  });

  it('keeps pressure on the exact outer edge without choosing a place or opening a warning beyond it', () => {
    const { f, warnings, step, goals } = lawns(4);
    const ticks = 20 / FIXED_DT;
    for (let i = 0; i < ticks; i++) step();
    expect(goals()).toBeGreaterThan(0);
    expect(warnings.length).toBeGreaterThan(0);
    const times = [0, ...warnings, ticks]; // Include initial approach and trailing silence, as in the control.
    expect(Math.max(...times.slice(1).map((t, i) => t - times[i]))).toBeLessThanOrEqual(127);
    expect(f.b.reports()[0].outside).toBe(0);
  });
});
