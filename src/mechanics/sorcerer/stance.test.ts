// HOW HE MOVES WHILE SORCERER.close IS TRUE (spells.ts CLOSE). The user: "sorcerors now stay at too far of a distance to attack, that
// needs to change": a player who goes for him gets to him and can use the sword. One `it` for each rule, with its figures printed.
// REAL player and REAL combat kit, through the game's camera at rest.
import { afterEach, expect, it, vi } from 'vitest';
import type { Action, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { distXZ, Rng } from '../../core/math';
import { makeHit } from '../shared/damage';
import { FLIGHT } from './flight';
import { CLOSE, SORCERER } from './spells';
import { arena, at, flat, spawn, type Arena } from './testkit';

vi.setConfig({ testTimeout: 600_000 });
const flag = SORCERER as { close: boolean };
afterEach(() => {
  flag.close = true;
});

const SWORD = new Set(['swipe', 'spin', 'heavy', 'launcher', 'sprintSlash', 'legSweep', 'drop']);
const pct = (k: number, n: number) => `${((100 * k) / Math.max(1, n)).toFixed(0)} %`;
const speedOf = (v: Vec3) => Math.hypot(v.x, v.z);
/** `d` m from `c` on the bearing `a`. */
const around = (c: Vec3, a: number, d: number): Vec3 => at(c.x + Math.sin(a) * d, c.y, c.z + Math.cos(a) * d);
/** The camera turned toward him, `down` held (W: straight at him), `pressed` this step. */
const facing = (w: Arena, down: Action[] = [], pressed: Action[] = [], i = 0): InputState => {
  const s = w.sorcerers[i].pos;
  const p = w.player.pos;
  return scriptedInput(down, pressed, [], Math.atan2(s.x - p.x, s.z - p.z));
};
const gap = (w: Arena, i = 0) => distXZ(w.sorcerers[i].pos, w.player.pos);
const casts = (w: Arena, i = 0) => w.sorcerers[i].stats.casts.fan + w.sorcerers[i].stats.casts.ring;
/** One roused sorcerer at the middle of the level, the player `from` m from him on the bearing `a` and never killed. */
const meet = (from: number, a = Math.PI, id = 301, level = flat()): Arena => {
  const w = arena([spawn(id, at(0, 0, 0), a)], around(at(0, 0, 0), a, from), { level, yaw: a + Math.PI, maxHp: 500 });
  w.step();
  w.alertAll();
  return w;
};

it('a player who stands still 20 m away: he comes to 7.5-12.5 m and stays there', () => {
  const w = meet(20);
  let [inside, n, least, most] = [0, 0, Infinity, 0];
  w.run(4, () => facing(w));
  w.run(26, () => facing(w), () => {
    if (w.sorcerers[0].inOpening()) return false;
    const d = gap(w);
    n++;
    if (d >= 7.5 && d <= 12.5) inside++;
    [least, most] = [Math.min(least, d), Math.max(most, d)];
    return false;
  });
  console.log(`[stance] a player who stands still, 30 s: 7.5-12.5 m away ${pct(inside, n)} of the time`
    + ` outside his openings (${least.toFixed(1)}-${most.toFixed(1)} m), ${casts(w)} spells`);
  expect(n).toBeGreaterThan(0);
  expect(inside / n).toBeGreaterThanOrEqual(0.9);
});

it('a player who runs at him from 12 m is within 3 m of him inside 3 s, 20 of 20', () => {
  const took: number[] = [];
  for (let i = 0; i < 20; i++) {
    const w = meet(12, (i * Math.PI) / 10, 301 + i);
    w.run(1.5 + i * 0.37, () => facing(w)); // (another moment of his round each time: drifting, charging, low, rising)
    // (put 12 m from the player, on his post's side: he keeps his ground's limits)
    Object.assign(w.sorcerers[0].pos, around(w.player.pos, Math.atan2(-w.player.pos.x, -w.player.pos.z) + ((i % 5) - 2) * 0.3, 12), { y: w.sorcerers[0].pos.y });
    const t = w.sim.time;
    took.push(w.run(3, () => facing(w, ['forward']), () => gap(w) < 3) ? w.sim.time - t : Infinity);
  }
  const there = took.filter(Number.isFinite);
  console.log(`[stance] run at from 12 m: within 3 m inside 3 s ${there.length} of 20, after ${Math.min(...took).toFixed(2)}-${Math.max(...took).toFixed(2)} s`);
  expect(there).toHaveLength(20);
});

it('giving ground he is slower than a runner, goes a few metres at a time and stays between two goes', () => {
  const G = CLOSE.give;
  let [goes, fastest, outward, farthest, shortest] = [0, 0, 0, 0, Infinity];
  for (let i = 0; i < 6; i++) {
    const w = meet(12, i, 301 + i);
    const s = w.sorcerers[0];
    let was = { ...s.pos };
    let giving = false;
    let gone = 0;
    let ended = -Infinity;
    let dashed = -Infinity;
    // (he runs at him all the time, or comes for 3 s in every 5)
    w.run(40, (t) => facing(w, i % 2 || t % 5 < 3 ? ['forward'] : []), () => {
      const now = w.sim.time;
      const d = gap(w);
      const v = speedOf(s.vel);
      const c = s.debug();
      if (c.darting) dashed = now;
      if (c.giving && !giving) {
        goes++;
        shortest = Math.min(shortest, now - ended);
        gone = 0;
      }
      if (giving && !c.giving) ended = now;
      giving = c.giving;
      if (giving) fastest = Math.max(fastest, v);
      // (the metre in which he stops belongs to the go)
      const stopping = !giving && now - ended < 0.5 && now - dashed > 0.5 && d < CLOSE.keepMin && v > 0.01;
      if (giving || stopping) gone += distXZ(was, s.pos);
      farthest = Math.max(farthest, gone);
      // (whatever he says of himself: no way out from a near player is faster, his dash and the end of it apart)
      if (d < CLOSE.keepMin && d > 0.5 && now - dashed > 1)
        outward = Math.max(outward, (s.vel.x * (s.pos.x - w.player.pos.x) + s.vel.z * (s.pos.z - w.player.pos.z)) / d);
      was = { ...s.pos };
      return false;
    });
  }
  console.log(`[stance] giving ground: ${goes} goes, at most ${fastest.toFixed(2)} m/s (${outward.toFixed(2)}`
    + ` m/s away from the player), at most ${farthest.toFixed(2)} m in one, at least ${shortest.toFixed(2)} s between two`);
  expect(goes).toBeGreaterThan(12);
  expect(Math.max(fastest, outward)).toBeLessThanOrEqual(G.speed + 0.1);
  expect(farthest).toBeLessThanOrEqual(G.far + 0.3);
  expect(shortest).toBeGreaterThanOrEqual(G.hold - 0.05);
});

it('after every spell, fan or ring, he sinks, hangs still, and warns of nothing before he is up again', () => {
  interface Opening { left: number; low: number; still: number; up: boolean }
  const all: Opening[] = [];
  let early = 0;
  const kinds = { fan: 0, ring: 0 };
  // (one who looks at him, one who looks away, one who runs at him now and then)
  const ways: ((w: Arena, t: number) => InputState)[] = [(w) => facing(w), () => scriptedInput([], [], [], 0), (w, t) => facing(w, t % 7 < 2 ? ['forward'] : [])];
  for (const [i, play] of ways.entries()) {
    const w = meet(10, 0, 301 + i);
    const s = w.sorcerers[0];
    let now: Opening | null = null;
    let known = 0;
    w.sim.events.on('enemyTelegraph', (e) => {
      if (e.duration > 0 && now && !now.up) early++;
    });
    w.run(60, (t) => play(w, t), () => {
      if (casts(w) > known) {
        known = casts(w);
        now = { left: w.sim.time, low: NaN, still: 0, up: false };
      }
      if (!now || now.up) return false;
      const low = s.pos.y <= CLOSE.open.low + 0.05;
      if (low && Number.isNaN(now.low)) now.low = w.sim.time - now.left;
      if (low && speedOf(s.vel) < 0.05) now.still += FIXED_DT;
      if ((!Number.isNaN(now.low) && s.pos.y >= SORCERER.height - 0.1) || w.sim.time - now.left > 4) {
        now.up = true;
        all.push(now);
      }
      return false;
    });
    kinds.fan += s.stats.casts.fan;
    kinds.ring += s.stats.casts.ring;
  }
  const lows = all.map((o) => o.low);
  const stills = all.map((o) => o.still);
  console.log(`[stance] ${kinds.fan} fans, ${kinds.ring} rings, ${all.length}`
    + ` openings: low ${Math.min(...lows).toFixed(2)}-${Math.max(...lows).toFixed(2)}`
    + ` s after the spell, still for ${Math.min(...stills).toFixed(2)}-${Math.max(...stills).toFixed(2)}`
    + ` s, ${early} warnings before he was up`);
  expect(kinds.fan).toBeGreaterThan(0);
  expect(kinds.ring).toBeGreaterThan(0);
  for (const o of all) {
    expect(o.low).toBeLessThanOrEqual(0.8);
    expect(o.still).toBeGreaterThanOrEqual(1.2);
  }
  expect(early).toBe(0);
});

it('a hit in his opening hurts and shows, but does not move him, end the opening or lengthen it', () => {
  const lasts: number[] = [];
  for (const hit of [false, true]) {
    const w = meet(10);
    const s = w.sorcerers[0];
    expect(w.run(14, () => facing(w), () => s.view().exposed === true)).toBe(true);
    const from = w.sim.time;
    const left = s.view().exposedLeft!;
    w.run(0.4, () => facing(w));
    const place = { ...s.pos };
    if (hit) {
      s.receiveHit(makeHit(w.player, s, { kind: 'heavy', damage: 10, knockback: 6, heavy: true }), w.ctx());
      expect(s.hp()).toBe(SORCERER.hp - 10);
      w.step(facing(w));
      expect(s.view()).toMatchObject({ anim: 'stagger', exposed: true });
    }
    w.run(3, () => facing(w), () => {
      if (s.view().exposed) expect(distXZ(place, s.pos)).toBeLessThan(0.01);
      return !s.view().exposed;
    });
    lasts.push(w.sim.time - from);
    expect(left).toBeCloseTo(CLOSE.open.still, 1);
  }
  console.log(`[stance] he hangs open for ${lasts[0].toFixed(2)} s, struck in the middle of it for ${lasts[1].toFixed(2)} s`);
  expect(lasts[1]).toBeCloseTo(lasts[0], 1);
});

it('over ground higher than the player stands on he sinks as far as the sword needs, but stays a metre above it', () => {
  for (const rise of [1.5, 3]) {
    const w = meet(10, Math.PI, 301, flat({ height: (_, z) => (z >= -5 ? rise : 0) }));
    const s = w.sorcerers[0];
    let [n, off, least] = [0, 0, Infinity];
    w.run(30, () => facing(w), () => {
      if (!s.view().exposed) return false;
      const g = w.sim.physics.terrainHeight(s.pos.x, s.pos.z);
      n++;
      least = Math.min(least, s.pos.y - g);
      off = Math.max(off, Math.abs(s.pos.y - Math.max(g + 1, Math.min(g, w.player.pos.y) + CLOSE.open.low)));
      return false;
    });
    console.log(`[stance] over ground ${rise} m higher: open for ${(n * FIXED_DT).toFixed(1)} s, never lower than ${least.toFixed(2)} m over it, at most ${off.toFixed(2)} m from where he should hang`);
    expect(n).toBeGreaterThan(0);
    expect(least).toBeGreaterThanOrEqual(1 - 0.02);
    expect(off).toBeLessThan(0.15);
  }
});

// ---------------------------------------------------------------- THE MEASURE
const ANSWER = 0.35; // s from the spell's leaving to the player's answer
const GIVES_UP = 2.9; // s after it: too late, he goes back to his place
/** A player with a sword: he WAITS `from` m away (and steps out of a marked ring), DODGES each spell when it has left, RUNS straight at
 *  him, and strikes from ONE ORDINARY JUMP. */
class Striker {
  openings = 0;
  hits = 0;
  private known = 0;
  private left = -Infinity;
  private struck = false;
  private side: Action = 'left';
  private rolls = false;
  private rolled = false;
  private swung = -Infinity;
  private mark: { at: Vec3; time: number } | null = null;

  constructor(
    private readonly w: Arena,
    private readonly from: number,
    private readonly rng: Rng,
  ) {
    w.sim.events.on('groundTell', (e) => {
      if (e.kind === 'fireRing') this.mark = { at: { ...e.a }, time: w.sim.time };
    });
    w.sim.events.on('hit', (e) => {
      if (e.attackerId !== w.player.id || e.targetId !== w.sorcerers[0].id || !SWORD.has(e.kind) || this.struck || this.since() > 3) return;
      this.struck = true;
      this.hits++;
    });
  }
  /** s since the last spell left him */
  since(): number {
    return this.w.sim.time - this.left;
  }
  input(): InputState {
    const w = this.w;
    if (casts(w) > this.known) {
      this.known = casts(w);
      this.openings++;
      this.left = w.sim.time;
      this.struck = this.rolled = false;
      this.side = this.rng.chance(0.5) ? 'left' : 'right';
      this.rolls = this.rng.chance(0.5);
    }
    const t = this.since();
    if (t < ANSWER) return facing(w);
    if (this.struck || t >= GIVES_UP) return this.wait();
    if (t < ANSWER + (this.rolls ? 0.45 : 0.3)) return this.dodge();
    return this.strike();
  }
  private wait(): InputState {
    const w = this.w;
    const m = this.mark;
    const now = w.sim.time;
    if (m && now - m.time >= ANSWER && now - m.time < 2 && distXZ(w.player.pos, m.at) < SORCERER.ring.outer + 0.5) return facing(w, [this.side]);
    const d = gap(w);
    return facing(w, d > this.from + 0.4 ? ['forward'] : d < this.from - 0.4 ? ['back'] : []);
  }
  private dodge(): InputState {
    const roll = this.rolls && !this.rolled;
    this.rolled = true;
    return facing(this.w, [this.side], roll ? ['dodge'] : []);
  }
  private strike(): InputState {
    const w = this.w;
    const d = gap(w);
    if (w.player.view().grounded) return d < 4.2 ? facing(w, ['forward', 'jump'], ['jump']) : facing(w, ['forward']);
    // (in the air, never a second jump: the sword, once he is within its reach)
    const reach = d < 2.6 && w.sorcerers[0].pos.y - w.player.pos.y < 2.1 && w.sim.time - this.swung > 0.2;
    if (reach) this.swung = w.sim.time;
    return facing(w, ['forward', 'jump'], reach ? ['attack'] : []);
  }
}
function strikeAll(from: number, close: boolean): { openings: number; hits: number; hearts: number } {
  flag.close = close;
  const sum = { openings: 0, hits: 0, hearts: 0 };
  for (let k = 0; k < 10; k++) {
    const rng = new Rng(7001 + k);
    const w = meet(from, rng.next() * Math.PI * 2, 301 + k);
    const s = w.sorcerers[0];
    const b = new Striker(w, from, rng);
    const alive = () => ((s.health.hp = s.health.max), false); // (he outlives every blow: all openings are counted)
    w.run(40, () => b.input(), alive);
    w.run(4, () => b.input(), () => (alive(), b.since() >= 3)); // (the last one to its end)
    sum.openings += b.openings;
    sum.hits += b.hits;
    sum.hearts += w.events('playerDamaged').reduce((n, e) => n + (e.p.amount as number), 0);
  }
  flag.close = true;
  return sum;
}
it('THE MEASURE: who dodges the spell, runs in and strikes from an ordinary jump hits him in 2 of 3 openings from 10 m, 1 of 2 from 12 m', () => {
  const rows = [10, 12].map((from) => ({ from, now: strikeAll(from, true), before: strikeAll(from, false) }));
  for (const { from, now, before } of rows)
    console.log(`[stance] from ${from} m: a sword hit in ${now.hits} of ${now.openings}`
    + ` openings (${now.hearts} hearts lost); with SORCERER.close = false after ${before.hits} of ${before.openings} spells (${before.hearts} hearts lost)`);
  for (const { from, now, before } of rows) {
    expect(now.openings).toBeGreaterThanOrEqual(30);
    expect(now.hits / now.openings).toBeGreaterThanOrEqual(from === 10 ? 2 / 3 : 1 / 2);
    expect(before.openings).toBeGreaterThan(10);
    expect(before.hits / before.openings).toBeLessThan(1 / 3);
  }
});

// ---------------------------------------------------------------- a player who never stops running at him
interface Chase { steps: number; high: number; sum: number; spells: number; charges: number; nearCharge: number; begunNear: number; dashes: number; closest: number }
let chased: Chase | null = null;
/** 60 s from each of 6 starts, run once for both tests below. */
function chase(): Chase {
  if (chased) return chased;
  const c: Chase = { steps: 0, high: 0, sum: 0, spells: 0, charges: 0, nearCharge: 0, begunNear: 0, dashes: 0, closest: Infinity };
  for (let i = 0; i < 6; i++) {
    const w = meet(10 + i * 2, i * 1.1, 301 + i);
    const s = w.sorcerers[0];
    let was = gap(w);
    let act = 'none';
    let known = 0;
    let dashed = -Infinity;
    let dashing = false;
    w.run(60, () => facing(w, ['forward']), () => {
      const d = gap(w);
      const b = s.debug();
      c.steps++;
      c.sum += d;
      if (d < 4 && s.pos.y - w.player.pos.y > 4.55) c.high++;
      // (casting: the step a spell leaves him. The 0.35 s of the pose after it threaten nobody: he is already in his opening)
      if ((b.act === 'charge' || casts(w) > known) && d < CLOSE.breakAt && was < CLOSE.breakAt) c.nearCharge++;
      if (b.act === 'charge' && act !== 'charge') {
        c.charges++;
        if (Math.max(d, was) < CLOSE.castFrom) c.begunNear++;
      }
      if (b.darting && !dashing) {
        c.dashes++;
        c.closest = Math.min(c.closest, w.sim.time - dashed);
      }
      if (b.darting) dashed = w.sim.time;
      [was, act, known, dashing] = [d, b.act, casts(w), b.darting];
      return false;
    });
    c.spells += casts(w);
  }
  return (chased = c);
}
it('he is never charging, and no spell leaves him, with the player nearer than 4 m; he begins none nearer than 5 m', () => {
  const c = chase();
  console.log(`[stance] run at for 6 x 60 s: ${c.charges} charges begun (${c.begunNear}`
    + ` with the player nearer than ${CLOSE.castFrom} m), ${c.spells} spells left him, ${c.nearCharge} steps of charging or casting nearer than ${CLOSE.breakAt} m`);
  expect(c.charges).toBeGreaterThan(0);
  expect(c.nearCharge).toBe(0);
  expect(c.begunNear).toBe(0);
});
it('against that player he hangs out of reach over his head at most 15 % of the time', () => {
  const c = chase();
  console.log(`[stance] run at for 6 x 60 s: within 4 m and higher than 4.55 m ${pct(c.high, c.steps)}`
    + ` of the time, ${(c.sum / c.steps).toFixed(1)} m away on average, ${c.spells}`
    + ` spells, ${c.dashes} dashes (at least ${c.closest.toFixed(2)} s apart)`);
  expect(c.closest).toBeGreaterThanOrEqual(CLOSE.leave.every - 0.05);
  expect(c.high / c.steps).toBeLessThanOrEqual(0.15);
});

it('a charge broken off by a player who gets to him is taken back, and the next one waits', () => {
  for (const away of [false, true]) {
    const w = meet(10);
    const s = w.sorcerers[0];
    const look = () => (away ? scriptedInput([], [], [], Math.PI) : facing(w)); // (looking away: the ring)
    expect(w.run(14, look, () => s.debug().act === 'charge' && s.debug().actT > 0.3)).toBe(true);
    const spell = s.debug().spell;
    const height = s.pos.y;
    Object.assign(s.pos, around(w.player.pos, 0, 3.5), { y: height });
    w.step(look());
    const t = w.sim.time;
    expect(s.debug().act).toBe('none');
    expect(s.casting()).toBe(false);
    expect(s.inOpening()).toBe(false);
    expect(s.pressureFacts().shootingAt).toBeNull();
    expect(w.events('enemyTelegraph').at(-1)!.p.duration).toBe(0);
    expect(w.events('groundTellCancel')).toHaveLength(spell === 'ring' ? 1 : 0);
    Object.assign(s.pos, around(w.player.pos, 0, 10), { y: height });
    expect(w.run(14, look, () => s.debug().act === 'charge')).toBe(true);
    console.log(`[stance] a ${spell} broken off by a player at 3.5 m: the next charge ${(w.sim.time - t).toFixed(2)} s later`);
    expect(w.sim.time - t).toBeGreaterThanOrEqual(SORCERER.ready - 0.05);
  }
});

it('two of him: never both open near the player, and neither charges while the other is open', () => {
  let [both, charging, openings, n] = [0, 0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const w = arena([spawn(301 + k * 2, at(-4, 0, 0)), spawn(302 + k * 2, at(4, 0, 0))], at(0, 0, -12), { maxHp: 500 });
    w.step();
    w.alertAll();
    // (he runs at the one, and after 10 s at the other)
    w.run(60, (t) => facing(w, ['forward'], [], Math.floor(t / 10) % 2), () => {
      const [a, b] = w.sorcerers;
      n++;
      if (a.inOpening() && b.inOpening() && gap(w, 0) < 6 && gap(w, 1) < 6) both++;
      if ((a.inOpening() && b.debug().act === 'charge') || (b.inOpening() && a.debug().act === 'charge')) charging++;
      return false;
    });
    openings += casts(w, 0) + casts(w, 1);
  }
  console.log(`[stance] two of him against a runner, 3 x 60 s: ${openings}`
    + ` openings, both open within 6 m of the player ${pct(both, n)}, one charging in the other's opening ${pct(charging, n)}`);
  expect(openings).toBeGreaterThan(0);
  expect(both).toBe(0);
  expect(charging).toBe(0);
});

it('beside a cliff nothing in the way he moves takes him over it: giving ground, dashing out or sinking, 40 starts', () => {
  let [over, lowest, dashes, spells] = [0, 0, 0, 0];
  for (let i = 0; i < 40; i++) {
    const level = flat({ height: (x, z) => (x > 14 || z < -16 ? -12 : 0) });
    const w = arena([spawn(301 + i, at(4 + (i % 5) * 2, 0, 0))], at(-8 + (i % 4) * 2, 0, ((i % 20) - 10) * 1.5), { level, maxHp: 500 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let low = 0;
    // (the first twenty: he runs at him all the time; the others: 3 s in every 6, so that he casts and sinks at the edge)
    const comes = (t: number) => (i < 20 || t % 6 < 3) && w.player.pos.x < 12 && w.player.pos.z > -14;
    w.run(20, (t) => facing(w, comes(t) ? ['forward'] : []), () => ((low = Math.min(low, w.sim.physics.terrainHeight(s.pos.x, s.pos.z))), false));
    if (low < -FLIGHT.cliff - 1e-6) over++;
    lowest = Math.min(lowest, low);
    dashes += s.stats.darts;
    spells += casts(w);
  }
  console.log(`[stance] a cliff beside him, 20 s: over it in ${over}`
    + ` of 40 starts (lowest ground under him ${lowest.toFixed(2)} m), ${dashes} dashes, ${spells} spells`);
  expect(dashes).toBeGreaterThan(0);
  expect(spells).toBeGreaterThan(0);
  expect(over).toBe(0);
});
