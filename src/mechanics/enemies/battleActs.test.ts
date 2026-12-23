// THE GARDEN: acts, waves, the ring of four and the two lanes (battle.ts `Garden`, shared/turn.ts `lanes` and `stage`). Where only the runner's clocks are in
// question the keepers and reds are stand-ins that live, bleed and fall as they are told; the ring, the keepers who wait and the break-off are real reds.
import { describe, expect, it } from 'vitest';
import type { Actor, Battle, EnemySpawn, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, Rng } from '../../core/math';
import { standsBy } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import { SharedTurn, TURN, type TurnOpening, type TurnSpec } from '../shared/turn';
import { Battles, GARDEN, gardenProblems, type BattleGarden, type BattleStep } from './battle';
import { squadFor } from './squad';
import { slashReach } from './tactics';
import { at, flatLevel, setup, setupReal, spawn, type World } from './testkit';

const PI = Math.PI, G = 90, K2 = 9002, K3 = 9003, K4 = 9004;
const wave = (k: number): number[] => Array.from({ length: GARDEN.waveSize }, (_, i) => 9000 + k * 10 + i);
const GROUND = [box3(-20, 0, 0, 20, 0, 40)];
const garden = (): BattleGarden => ({
  groupId: G, gap: 0.4, ground: GROUND, pressing: { max: GARDEN.maxPressing, within: GARDEN.pressWithin },
  acts: [{}, { keeper: K2 }, { keeper: K3 }, { keeper: K4 }], waves: [1, 2, 3, 4].map((k) => ({ ids: wave(k) })),
});
const levelOf = (b: BattleGarden, enemies: EnemySpawn[]): Level => {
  const l = flatLevel([]);
  return { ...l, battles: [b as Battle], spawns: { ...l.spawns, enemies } };
};

interface Man { id: number; hp: number; actor: Actor }
const man = (id: number, x: number, z: number): Man => {
  const m = { id, hp: 100 } as Man;
  m.actor = {
    id, kind: 'ninja', faction: 'enemy', groupId: G, pos: at(x, 0, z), vel: at(0, 0, 0), yaw: 0, alive: () => m.hp > 0, hp: () => m.hp, maxHp: () => 100, awareness: () => 'alert',
    bounds: () => box3(x - 0.4, 0, z - 0.4, x + 0.4, 1.8, z + 0.4), receiveHit: () => ({ applied: false, damage: 0, killed: false }), update: () => {},
  } as unknown as Actor;
  return m;
};
/** The real runner over stand-ins. `climb`: s a wave takes from its call to the floor. */
class Play {
  readonly keepers = [K2, K3, K4];
  readonly men = new Map<number, Man>(this.keepers.map((id, i) => [id, man(id, i * 4 - 4, 34)]));
  readonly calls: { wave: number; ids: readonly number[]; t: number }[] = [];
  readonly w = setup([], at(0, 0, -3), levelOf(garden(), this.keepers.map((id, i) => spawn(id, at(i * 4 - 4, 0, 34), PI, { groupId: G }))));
  readonly b = new Battles(this.w.sim.level);
  t = 0;
  resets = 0;
  most = { atOnce: 0, keepers: 0 };
  won: BattleStep | null = null;
  private onWall: { id: number; t: number }[] = [];
  constructor(readonly climb = 0.5) {}
  enter(): void {
    Object.assign(this.w.player.pos, { x: 0, y: 0, z: 10 });
  }
  step(): BattleStep {
    for (const q of this.onWall.filter((r) => r.t <= this.t)) this.men.set(q.id, man(q.id, (q.id % 10) * 2 - 5, 20));
    this.onWall = this.onWall.filter((r) => r.t > this.t);
    const out = this.b.step({ ...this.w.ctx(), time: this.t, dt: FIXED_DT, actors: [this.w.player, ...[...this.men.values()].map((m) => m.actor)] });
    for (const c of out.waves ?? []) {
      this.calls.push({ wave: c.wave, ids: c.ids, t: this.t });
      for (const id of c.ids) this.onWall.push({ id, t: this.t + this.climb });
    }
    this.most.atOnce = Math.max(this.most.atOnce, out.waves?.length ?? 0);
    if (this.state() === 'fighting') this.most.keepers = Math.max(this.most.keepers, this.keepers.filter((id) => this.fights(id)).length);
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
    return this.men.get(id)!.hp > 0 && !standsBy(this.w.sim.physics, { id });
  }
  hp(id: number, hp: number): void {
    this.men.get(id)!.hp = hp;
  }
  /** Reds fall until `n` are up. */
  leave(n: number): void {
    const up = this.reds();
    for (const id of up.slice(0, Math.max(0, up.length - n))) this.hp(id, 0);
  }
  reds(): number[] {
    return [...this.men.values()].filter((m) => m.hp > 0 && !this.keepers.includes(m.id)).map((m) => m.id);
  }
  waves(): number[] {
    return [...new Set(this.calls.map((c) => c.wave))];
  }
}
/** To act 2, two of wave 1 left. */
const actTwo = (climb?: number): Play => {
  const p = new Play(climb);
  p.enter();
  p.run((p.climb * Math.ceil(GARDEN.waveSize / GARDEN.waveStep)) + 0.5);
  p.leave(GARDEN.act2AtReds);
  p.step();
  return p;
};
const TICKS = 3 * FIXED_DT;

describe('acts and waves', () => {
  it('nothing before he steps on the floor; then act 1 and its wave in the same step, and every keeper waits', () => {
    // GUARDS battle.ts step(): `garden ? ... this.on(run, ctx.player.pos) : this.meets(...)`; Garden.step: `if (this.act === 0) this.open(...)` and `n === 0 ||`
    const p = new Play();
    p.run(2);
    expect([p.state(), p.waves()]).toEqual(['waiting', []]);
    p.enter();
    p.step();
    expect([p.state(), p.waves()]).toEqual(['fighting', [1]]);
    expect(p.keepers.filter((id) => p.fights(id))).toEqual([]);
  });
  it('the whole of it: act 2 with two of wave 1 left, each wave at its keeper\'s half, each act 4 s after a fall, won with the last keeper', () => {
    const p = new Play();
    p.enter();
    p.run(3);
    p.leave(GARDEN.act2AtReds + 1);
    p.run(1);
    // GUARDS Garden.step: `living(0) <= GARDEN.act2AtReds`
    expect(p.fights(K2), 'three left').toBe(false);
    p.leave(GARDEN.act2AtReds);
    p.step();
    expect(p.fights(K2), 'two left').toBe(true);
    for (const [k, keeper, next] of [[2, K2, K3], [3, K3, K4], [4, K4, null]] as const) {
      p.hp(keeper, 51);
      p.run(1);
      // GUARDS Garden.halved: `a.hp() <= a.maxHp() * GARDEN.waveAtHealth`
      expect(p.waves().includes(k), `wave ${k} above half`).toBe(false);
      p.hp(keeper, 50);
      p.step();
      expect(p.waves().at(-1), `wave ${k} at half`).toBe(k);
      p.run(2);
      p.leave(4); // (enough on the floor that no wave comes early, few enough for the next)
      p.hp(keeper, 0);
      if (next === null) break;
      // GUARDS Garden.step: `this.fellT! >= GARDEN.actGapSec`
      const gap = p.until(() => p.fights(next), 10);
      expect(gap).toBeGreaterThan(GARDEN.actGapSec - TICKS);
      expect(gap).toBeLessThan(GARDEN.actGapSec + TICKS);
    }
    const left = p.reds();
    p.step();
    // GUARDS Garden.done and Garden.breakOff
    expect([p.state(), p.won?.won, p.won?.breakOff]).toEqual(['won', [G], [{ groupId: G, ids: left }]]);
    expect(left.length).toBe(4);
    // GUARDS Garden.step: the `this.wait(...)` of every keeper whose act has not come
    expect(p.most).toEqual({ atOnce: 1, keepers: 1 });
    expect([p.waves(), p.resets]).toEqual([[1, 2, 3, 4], 0]);
  });
  it('wave 1 untouched: act 2 opens 40 s after act 1', () => {
    // GUARDS Garden.step: `this.actT >= GARDEN.act1FallbackSec`
    const p = new Play();
    p.enter();
    const s = p.until(() => p.fights(K2), 60);
    expect(s).toBeGreaterThan(GARDEN.act1FallbackSec - TICKS);
    expect(s).toBeLessThan(GARDEN.act1FallbackSec + TICKS);
    expect(p.waves()).toEqual([1]);
  });
  it('fewer than three on the floor for 6 s: the act\'s wave comes early, but only the act\'s own', () => {
    // GUARDS Garden.step: `this.fewT >= GARDEN.earlyWaveWaitSec`
    const p = actTwo();
    const s = p.until(() => p.waves().length === 2, 20);
    expect(s).toBeGreaterThan(GARDEN.earlyWaveWaitSec - TICKS);
    expect(s).toBeLessThan(GARDEN.earlyWaveWaitSec + TICKS);
    // GUARDS Garden.step: `n < this.act`
    p.run(1);
    p.leave(0);
    p.run(12);
    expect(p.waves(), 'act 3 is not open').toEqual([1, 2]);
    p.hp(K2, 0);
    expect(p.until(() => p.waves().length === 3, 10)).toBeLessThan(GARDEN.actGapSec + TICKS);
    expect(p.fights(K3)).toBe(true);
  });
  it('three on the floor are enough: none comes early', () => {
    // GUARDS Garden.step: `floor < GARDEN.earlyWaveFloorReds`
    const p = actTwo();
    p.hp(K2, 50);
    p.run(1.5);
    p.leave(GARDEN.earlyWaveFloorReds);
    p.hp(K2, 0);
    p.run(GARDEN.actGapSec + 15);
    expect([p.fights(K3), p.waves()]).toEqual([true, [1, 2]]);
  });
  it('at most eight reds on the floor; a wave descends two at a time as places free below eight (Lead be64d225)', () => {
    // GUARDS Garden.step: `floor < GARDEN.floorRedsCap`, `GARDEN.waveStep` (2 at a time)
    const p = new Play(0.5);
    p.enter();
    p.run(3); // all 6 of wave 1 descend in 3 pairs
    expect(p.reds().length).toBe(6);
    for (const c of p.calls) expect(c.ids.length).toBeLessThanOrEqual(GARDEN.waveStep);
    // Open act 2 via fallback (all 6 of wave 1 still alive on the floor), then half K2 to trigger wave 2
    p.run(GARDEN.act1FallbackSec);
    expect(p.fights(K2)).toBe(true);
    p.hp(K2, 50);
    p.run(3);
    // Only 2 of wave 2 descend to reach floorRedsCap (8); the other 4 wait on the wall
    expect(p.reds().length).toBe(GARDEN.floorRedsCap);
    // Kill 2 reds -> 2 more of wave 2 descend, keeping floor at 8
    p.leave(GARDEN.floorRedsCap - 2);
    p.run(1.5);
    expect(p.reds().length).toBe(GARDEN.floorRedsCap);
    // Kill 4 more -> last 2 of wave 2 descend
    p.leave(GARDEN.floorRedsCap - 4);
    p.run(1.5);
    expect(p.reds().length).toBe(6);
    for (const c of p.calls) expect(c.ids.length).toBeLessThanOrEqual(GARDEN.waveStep);
  });
  it('never two at once: the next waits until the last is over the wall, and nobody still on it is missed', () => {
    // GUARDS Garden.step: `!busy` (`!onWall && !pending.ids.length`); Garden.expects
    const climb = 2, p = actTwo(climb);
    p.hp(K2, 50);
    p.step();
    expect(p.waves()).toEqual([1, 2]);
    const w2Start = p.calls.find((c) => c.wave === 2)!.t;
    p.leave(0);
    p.hp(K2, 0);
    p.run(GARDEN.actGapSec + 0.5);
    p.hp(K3, 50);
    p.until(() => p.waves().length === 3, 20);
    const w3Start = p.calls.find((c) => c.wave === 3)!.t;
    expect(w3Start - w2Start).toBeGreaterThan(climb * 3 - TICKS);
    expect([p.most.atOnce, p.resets]).toEqual([1, 0]);
  });
  it('a wave that never comes holds nothing up for good', () => {
    // GUARDS Garden.step: `this.calledT < GARDEN.arriveSec` in `coming`
    const p = new Play(Infinity);
    p.enter();
    const s = p.until(() => p.fights(K2), 60);
    expect(s).toBeGreaterThan(GARDEN.arriveSec - TICKS);
    expect(s).toBeLessThan(GARDEN.arriveSec + TICKS);
    expect(p.resets).toBe(0);
  });
  it('ten seconds outside: it starts over from act 1', () => {
    // GUARDS battle.ts restart(): `r.garden?.reset()`
    const p = actTwo();
    Object.assign(p.w.player.pos, { z: -5 });
    expect(p.until(() => p.resets > 0, 15)).toBeLessThan(10 + TICKS);
    for (const id of p.reds()) p.men.delete(id); // (the game takes the waves out and puts the keepers back)
    p.calls.length = 0;
    p.enter();
    p.step();
    expect([p.waves(), p.fights(K2)]).toEqual([[1], false]);
  });
  it('the level check: a sound one passes, six to a wave, one place each', () => {
    // GUARDS gardenProblems
    expect(gardenProblems(garden())).toEqual([]);
    expect(gardenProblems({ groupId: 1, gap: 0.4 })).toEqual([]);
    expect(GARDEN.waveSize * GARDEN.maxWaves).toBe(GARDEN.totalWaveReds);
    expect(gardenProblems({ ...garden(), waves: [{ ids: wave(1).slice(1) }] }).length).toBe(1);
    expect(gardenProblems({ ...garden(), waves: [{ ids: wave(1) }, { ids: wave(1) }] }).length).toBe(1);
    expect(gardenProblems({ ...garden(), acts: [{}, {}, { keeper: K3 }, { keeper: K4 }] }).length).toBe(1);
  });
});

// ------------------------------------------------------------------------------------------------ the ring of four, real reds
type Inside = { places: Map<number, unknown> };
/** `n` reds on a circle round him, the act's keeper, and one keeper of an act to come. */
function court(n: number) {
  const he = at(0, 0, 20), round = (r: number, a: number) => at(he.x + Math.sin(a) * r, 0, he.z + Math.cos(a) * r);
  const reds = Array.from({ length: n }, (_, i) => spawn(9101 + i, round(10, ((i + 0.5) * 2 * PI) / n), ((i + 0.5) * 2 * PI) / n + PI, { groupId: G }));
  const keepers = [spawn(9201, round(9, 0), PI, { groupId: G }), spawn(9202, at(0, 0, 38), PI, { groupId: G })];
  const all = [...reds, ...keepers], ids = reds.map((r) => r.id);
  const w = setupReal(all, he, levelOf({ groupId: G, gap: 0.4, ground: GROUND, acts: [{ keeper: 9201 }, { keeper: 9202 }], waves: [{ ids }], lanes: { far: [] } }, all), 0) as unknown as World;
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
  return { w, b, ids, outs, step, of, far, kill, turn: () => squadFor(w.sim.physics, G).turn! };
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
    expect(had.size, 'they take turns').toBeGreaterThan(5);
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
  it('the last keeper falls: it is won, and the reds left begin nothing more', () => {
    // GUARDS Garden.breakOff: `turn?.hold(a.id, Infinity)`
    const c = court(5);
    for (let i = 0; i < 5 * 60; i++) c.step();
    c.kill(9201);
    for (let i = 0; i < 60; i++) c.step();
    c.kill(9202); // (he still waits: the blow is turned)
    c.step();
    expect(c.outs.some((o) => o.won.length)).toBe(false);
    for (const id of c.ids.slice(0, 3)) c.kill(id);
    for (let i = 0; i < 6 * 60; i++) c.step();
    c.kill(9202);
    c.step();
    expect(c.outs.at(-1)).toMatchObject({ won: [G], breakOff: [{ groupId: G, ids: c.ids.slice(3) }] });
    const told = c.w.events('enemyTelegraph').length;
    for (let i = 0; i < 10 * 60; i++) c.step();
    expect(c.w.events('enemyTelegraph').length).toBe(told);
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
