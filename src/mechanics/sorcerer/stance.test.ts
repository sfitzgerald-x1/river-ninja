// HOW HE MOVES WHILE SORCERER.close IS TRUE (spells.ts CLOSE). The user: "sorcerors now stay at too far of a distance to attack, that
// needs to change": a player who goes for him gets to him and can use the sword. One `it` for each rule, with its figures printed.
// REAL player and REAL combat kit, through the game's camera at rest.
import { afterEach, expect, it, vi } from 'vitest';
import type { Action, InputState, Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { distXZ, Rng } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world';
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

it('a player who runs at him from 12 m is within 3 m of him inside 5 s, 20 of 20 (he backs off while his warning runs, and may dash away once)', () => {
  const took: number[] = [];
  for (let i = 0; i < 20; i++) {
    const w = meet(12, (i * Math.PI) / 10, 301 + i);
    w.run(1.5 + i * 0.37, () => facing(w)); // (another moment of his round each time: drifting, charging, low, rising)
    // (put 12 m from the player, on his post's side: he keeps his ground's limits)
    Object.assign(w.sorcerers[0].pos, around(w.player.pos, Math.atan2(-w.player.pos.x, -w.player.pos.z) + ((i % 5) - 2) * 0.3, 12), { y: w.sorcerers[0].pos.y });
    const t = w.sim.time;
    took.push(w.run(5, () => facing(w, ['forward']), () => gap(w) < 3) ? w.sim.time - t : Infinity);
  }
  const there = took.filter(Number.isFinite);
  console.log(`[stance] run at from 12 m: within 3 m inside 5 s ${there.length} of 20, after ${Math.min(...took).toFixed(2)}-${Math.max(...took).toFixed(2)} s`);
  expect(there).toHaveLength(20);
});

it('giving ground he is slower than a runner, goes a few metres at a time and stays between two goes', () => {
  const G = CLOSE.give;
  let [goes, fastest, outward, farthest, shortest, charging] = [0, 0, 0, 0, Infinity, 0];
  for (let i = 0; i < 6; i++) {
    const w = meet(12, i, 301 + i);
    const s = w.sorcerers[0];
    let was = { ...s.pos };
    let giving = false;
    let gone = 0;
    let ended = -Infinity;
    let dashed = -Infinity;
    let charged = -Infinity;
    // (he runs at him all the time, or comes for 3 s in every 5)
    w.run(40, (t) => facing(w, i % 2 || t % 5 < 3 ? ['forward'] : []), () => {
      const now = w.sim.time;
      const d = gap(w);
      const v = speedOf(s.vel);
      const c = s.debug();
      if (c.darting) dashed = now;
      if (c.act === 'charge') charged = now;
      // (a second after a charge or a dash he may still be carried by it: their own limits are checked below)
      const carried = now - charged < 1 || now - dashed < 1.2;
      if (c.act === 'charge' || c.darting) ended = -Infinity; // (a charge or a dash between them: not two goes in a row)
      if (c.giving && !giving) {
        goes++;
        shortest = Math.min(shortest, now - ended);
        gone = 0;
      }
      if (giving && !c.giving) ended = now;
      giving = c.giving;
      if (giving && !carried) fastest = Math.max(fastest, v);
      // (the metre in which he stops belongs to the go)
      const stopping = !giving && now - ended < 0.5 && now - dashed > 0.5 && d < CLOSE.keepMin && v > 0.01;
      if ((giving || stopping) && !carried) gone += distXZ(was, s.pos);
      farthest = Math.max(farthest, gone);
      // (whatever he says of himself: no way out from a near player is faster, his dash and the end of it apart)
      if (c.act === 'charge' && now - dashed > 1.2) charging = Math.max(charging, v);
      if (d < CLOSE.keepMin && d > 0.5 && !carried)
        outward = Math.max(outward, (s.vel.x * (s.pos.x - w.player.pos.x) + s.vel.z * (s.pos.z - w.player.pos.z)) / d);
      was = { ...s.pos };
      return false;
    });
  }
  console.log(`[stance] giving ground: ${goes} goes, at most ${fastest.toFixed(2)} m/s (${outward.toFixed(2)}`
    + ` m/s away from the player), at most ${farthest.toFixed(2)} m in one, at least ${shortest.toFixed(2)} s between two; charging at most ${charging.toFixed(2)} m/s`);
  expect(charging).toBeLessThanOrEqual(G.charging + 0.1);
  expect(goes).toBeGreaterThan(12);
  expect(Math.max(fastest, outward)).toBeLessThanOrEqual(G.speed + 0.1);
  expect(farthest).toBeLessThanOrEqual(G.far + 0.3);
  expect(shortest).toBeGreaterThanOrEqual(G.hold - 0.05);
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
  /** Shut in by a cage of fire he stays where he is and steps out of the bolts' way; as it falls he runs in */
  private threw = -Infinity;
  private fell = -Infinity;
  private caged(): InputState | null {
    const w = this.w;
    const c = (w.sorcerers[0] as unknown as { fire: { cage: { centre: Vec3; litAt: number | null } | null } }).fire.cage;
    if (!c || c.litAt === null) return null;
    this.fell = c.litAt + SORCERER.cage.stands;
    const last = w.events('throw', (e) => e.ownerId === w.sorcerers[0].id).at(-1);
    if (last) this.threw = last.time;
    const p = w.player.pos;
    const s = w.sorcerers[0].pos;
    const l = Math.hypot(s.x - p.x, s.z - p.z) || 1;
    const right = { x: -(s.z - p.z) / l, z: (s.x - p.x) / l };
    const side: Action = right.x * (c.centre.x - p.x) + right.z * (c.centre.z - p.z) > 0 ? 'right' : 'left';
    const t = w.sim.time - this.threw;
    if (t >= ANSWER && t < ANSWER + 0.3) return facing(w, [this.side]);
    this.side = side;
    return facing(w);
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
    const shut = this.caged();
    if (shut) return shut;
    if (this.left < this.fell) this.left = this.fell;
    const t = this.since();
    if (this.left === this.fell && !this.struck && t < GIVES_UP) return this.strike();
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
function strikeAll(from: number, close: boolean): { openings: number; hits: number; hearts: number; early: number } {
  flag.close = close;
  const sum = { openings: 0, hits: 0, hearts: 0, early: 0 };
  for (let k = 0; k < 10; k++) {
    const rng = new Rng(7001 + k);
    const w = meet(from, rng.next() * Math.PI * 2, 301 + k);
    const s = w.sorcerers[0];
    const b = new Striker(w, from, rng);
    const alive = () => ((s.health.hp = s.health.max), false); // (he outlives every blow: all openings are counted)
    w.sim.events.on('hit', (e) => {
      if (e.targetId === w.player.id && b.since() <= 1.2) sum.early++;
    });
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
    + ` openings (${now.hearts} hearts lost, ${now.early} of them to a spell in flight); with SORCERER.close = false after ${before.hits} of ${before.openings} spells (${before.hearts} hearts lost)`);
  for (const { from, now, before } of rows) {
    expect(now.openings).toBeGreaterThanOrEqual(30);
    expect(now.hits / now.openings).toBeGreaterThanOrEqual(from === 10 ? 2 / 3 : 1 / 2);
    expect(before.openings).toBeGreaterThan(10);
    expect(before.hits / before.openings).toBeLessThan(1 / 3);
  }
});

// ---------------------------------------------------------------- a player who never stops running at him
interface Chase { opened: number; steps: number; high: number; sum: number; spells: number; charges: number; dashes: number; closest: number }
let chased: Chase | null = null;
/** 60 s from each of 6 starts, run once for both tests below. */
function chase(): Chase {
  if (chased) return chased;
  const c: Chase = { opened: 0, steps: 0, high: 0, sum: 0, spells: 0, charges: 0, dashes: 0, closest: Infinity };
  for (let i = 0; i < 6; i++) {
    const w = meet(10 + i * 2, i * 1.1, 301 + i);
    const s = w.sorcerers[0];
    let act = 'none';
    let dashed = -Infinity;
    let dashing = false;
    let open = false;
    w.run(60, () => facing(w, ['forward']), () => {
      const d = gap(w);
      const b = s.debug();
      c.steps++;
      c.sum += d;
      if (d < 4 && s.pos.y - w.player.pos.y > 4.55) c.high++;
      if (b.act === 'charge' && act !== 'charge') {
        c.charges++;
      }
      if (b.darting && !dashing) {
        c.dashes++;
        c.closest = Math.min(c.closest, w.sim.time - dashed);
      }
      if (b.darting) dashed = w.sim.time;
      if (s.inOpening() && !open) (c.opened++, (dashed = -Infinity)); // (after an opening the way out is free)
      open = s.inOpening();
      [act, dashing] = [b.act, b.darting];
      return false;
    });
    c.spells += casts(w);
  }
  return (chased = c);
}
it('against that player he hangs out of reach over his head at most 15 % of the time', () => {
  const c = chase();
  console.log(`[stance] run at for 6 x 60 s: within 4 m and higher than 4.55 m ${pct(c.high, c.steps)}`
    + ` of the time, ${(c.sum / c.steps).toFixed(1)} m away on average, ${c.spells}`
    + ` spells, ${c.opened} openings, ${c.dashes} dashes (at least ${c.closest.toFixed(2)} s apart but for one after an opening)`);
  expect(c.spells / 6).toBeGreaterThanOrEqual(6); // (a minute: a player who only runs at him does not switch him off)
  expect(c.closest).toBeGreaterThanOrEqual(CLOSE.leave.every - 0.05);
  expect(c.high / c.steps).toBeLessThanOrEqual(0.15);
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

it('(measured) a player who only runs at him and strikes from an ordinary jump: how long he lasts and what he costs', () => {
  const rows: { time: number; hearts: number; spells: number }[] = [];
  let [opened, struck] = [0, 0];
  for (let i = 0; i < 20; i++) {
    const w = meet(10 + (i % 4) * 3, i * 1.3, 301 + i);
    const s = w.sorcerers[0];
    let swung = -1;
    let [open, hit] = [false, false];
    w.sim.events.on('hit', (e) => {
      if (e.attackerId === w.player.id && e.targetId === s.id && SWORD.has(e.kind) && open && !hit) (hit = true), struck++;
    });
    const start = w.sim.time;
    w.run(90, (t) => {
      const d = gap(w);
      const up = s.pos.y - w.player.pos.y;
      if (w.player.view().grounded) return d < 4 && up < 3.6 ? facing(w, ['forward', 'jump'], ['jump']) : facing(w, ['forward']);
      const reach = d < 2.6 && up < 2.1 && t - swung > 0.2;
      if (reach) swung = t;
      return facing(w, ['forward', 'jump'], reach ? ['attack'] : []);
    }, () => {
      if (s.inOpening() && !open) opened++, (hit = false);
      open = s.inOpening();
      return s.isDead();
    });
    rows.push({ time: s.isDead() ? w.sim.time - start : Infinity, hearts: w.events('playerDamaged').reduce((n, e) => n + (e.p.amount as number), 0), spells: casts(w) });
  }
  const med = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
  console.log(`[stance] a player who only runs and strikes, 20 fights: he fell in ${rows.filter((r) => Number.isFinite(r.time)).length}, after ${med(rows.map((r) => r.time)).toFixed(1)} s at the median,`
    + ` ${med(rows.map((r) => r.spells))} spells and ${med(rows.map((r) => r.hearts))} hearts lost at the median (most ${Math.max(...rows.map((r) => r.hearts))}); a sword blow in ${struck} of ${opened} openings`);
  expect(struck / opened).toBeGreaterThanOrEqual(0.5);
});

it('his fan can be dodged while he backs off: who changes his course 0.33 s or 0.4 s after the bolts leave loses next to nothing', () => {
  const row = (react: number | null) => {
    let [fans, hearts, burnt, near] = [0, 0, 0, Infinity];
    for (let i = 0; i < 6; i++) {
      const w = meet(12, i * 1.1, 301 + i);
      const s = w.sorcerers[0];
      let known = 0;
      let left = -Infinity;
      // (his bolts are down 1.2 s after they leave him: what hurts later is burning ground)
      w.sim.events.on('hit', (e) => {
        if (e.targetId === w.player.id) w.sim.time - left <= 1.2 ? hearts++ : burnt++;
      });
      w.run(60, (t) => {
        // (he runs at him; when the bolts have left him he breaks off to the side, or does not)
        const since = t - left;
        return react !== null && since >= react && since < react + 0.6 ? facing(w, [i % 2 ? 'left' : 'right'], since < react + 0.02 ? ['dodge'] : []) : facing(w, ['forward']);
      }, () => {
        if (s.stats.casts.fan > known) (known = s.stats.casts.fan), (left = w.sim.time), (near = Math.min(near, gap(w)));
        s.health.hp = s.health.max;
        return false;
      });
      fans += s.stats.casts.fan;
    }
    return { fans, hearts, burnt, near };
  };
  const [none, ordinary, slow] = [row(null), row(0.33), row(0.4)];
  console.log(`[stance] run at for 6 x 60 s, hearts lost to his bolts / fans: never dodging ${none.hearts} / ${none.fans}, 0.33 s after they leave ${ordinary.hearts} / ${ordinary.fans},`
    + ` 0.4 s ${slow.hearts} / ${slow.fans}; to burning ground and rings ${none.burnt}, ${ordinary.burnt}, ${slow.burnt}; the nearest he was as one left ${Math.min(none.near, ordinary.near, slow.near).toFixed(1)} m`);
  expect(none.fans).toBeGreaterThan(5);
  expect(none.hearts / none.fans).toBeGreaterThan(0.6); // (who does not dodge pays)
  for (const r of [ordinary, slow]) expect((r.hearts + r.burnt) / r.fans).toBeLessThanOrEqual(0.15);
});

it('from every distance between 4 and 9 m his fan can be dodged by who sees the bolts leave him', () => {
  const rows: string[] = [];
  let worst = 0;
  for (const from of [4, 5, 6, 7, 8, 9])
    for (const react of [0.33, 0.4]) {
      let [fans, hits] = [0, 0];
      for (let i = 0; i < 12; i++) {
        const w = meet(10, i * 0.5, 301 + i);
        const s = w.sorcerers[0];
        // (held at that distance until the bolts have left him)
        if (!w.run(14, () => facing(w), () => s.debug().act === 'charge' && s.debug().spell === 'fan' && s.debug().actT > SORCERER.charge - 0.1)) continue;
        const y = s.pos.y;
        w.run(0.2, () => facing(w), () => {
          if (!s.stats.casts.fan) Object.assign(s.pos, around(w.player.pos, i * 0.5, from + 0.02), { y });
          return s.stats.casts.fan > 0;
        });
        if (!s.stats.casts.fan) continue;
        fans++;
        const left = w.sim.time;
        const before = w.events('hit', (p) => p.targetId === w.player.id).length;
        w.run(1.6, (t) => {
          const since = t - left;
          return since >= react && since < react + 0.6 ? facing(w, [i % 2 ? 'left' : 'right'], since < react + 0.02 ? ['dodge'] : []) : facing(w);
        });
        if (w.events('hit', (p) => p.targetId === w.player.id).length > before) hits++;
      }
      worst = Math.max(worst, hits / Math.max(1, fans));
      rows.push(`${from} m, ${react} s: ${hits} of ${fans}`);
      expect(fans).toBeGreaterThan(6);
    }
  console.log(`[stance] dodged from a stand after the bolts have left him, hit by: ${rows.join('; ')}`);
  expect(worst).toBeLessThanOrEqual(0.1);
});

// ---------------------------------------------------------------- ON A SLOPE
// The user: "He shouldnt sink down". On level ground he keeps one height (staff.test.ts); where the ground slopes, the height at which a jump reaches
// him was only taken as the player came within 8 m, and he sank by up to 1.7 m before the player's eyes. (Found by the second reading of 75af5ecd)
it('where the ground slopes, up, down or across, and on the ground of his own page, he does not sink in his opening, and a jump reaches him', () => {
  const journey = buildJourney(1);
  const SPOT = { x: -25, z: 10 };
  const slope = (k: number) => (_x: number, z: number) => k * z;
  type Row = { name: string; level: () => Level; o: { x: number; z: number }; dirs: number[] };
  const all = [0, 0.7, Math.PI / 2, 2.4, Math.PI, 3.9, -Math.PI / 2, -0.8];
  const rows: Row[] = [
    { name: 'level', level: () => flat(), o: { x: 0, z: 0 }, dirs: all },
    { name: 'a slope of 1 in 8', level: () => flat({ height: slope(1 / 8) }), o: { x: 0, z: 0 }, dirs: all },
    { name: 'a slope of 1 in 4', level: () => flat({ height: slope(1 / 4) }), o: { x: 0, z: 0 }, dirs: all },
    { name: 'the ground of his page', level: () => journey, o: SPOT, dirs: all },
  ];
  const bad: string[] = [];
  for (const r of rows) {
    let [n, struck, sank, rose, hearts, spells, fights, warned, blind, stood, fell] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    r.dirs.forEach((a, k) => {
      const level = r.level();
      const ph = new PhysicsWorld(level);
      const y = (x: number, z: number) => ph.groundHeight(x, z, ph.terrainHeight(x, z) + 1).y;
      const post = { x: r.o.x, y: y(r.o.x, r.o.z), z: r.o.z };
      const p = { x: post.x + Math.sin(a) * 10, z: post.z + Math.cos(a) * 10 };
      if (Math.abs(y(p.x, p.z) - post.y) > 4 || (ph.waterAt(p.x, p.z)?.depth ?? 0) > 0.3) return;
      const w = arena([spawn(301 + k, post, a)], { x: p.x, y: y(p.x, p.z), z: p.z }, { level, yaw: a + Math.PI, maxHp: 500 });
      w.step();
      w.alertAll();
      fights++;
      const s = w.sorcerers[0];
      const b = new Striker(w, 10, new Rng(7301 + k));
      let from: number | null = null;
      let over: number | null = null; // (m over the ground under him as his warning began)
      let world = 0; // (and in the world)
      w.run(40, () => b.input(), () => {
        s.health.hp = s.health.max;
        const up = s.pos.y - y(s.pos.x, s.pos.z);
        if (s.debug().act !== 'charge') over = null;
        else {
          if (over === null) [over, world] = [up, s.pos.y];
          warned = Math.max(warned, over - up);
          fell = Math.max(fell, world - s.pos.y);
        }
        if (!s.inOpening()) from = null;
        else if (b.since() > 0.5) {
          from ??= s.pos.y;
          sank = Math.max(sank, from - s.pos.y);
          rose = Math.max(rose, s.pos.y - from);
        }
        return false;
      });
      n += b.openings;
      struck += b.hits;
      spells += casts(w);
      hearts += w.events('playerDamaged').length;
      // (a player who simply stands there, 10 m off: is he outside his sight, 30 degrees above him?)
      const v = arena([spawn(301 + k, post, a)], { x: p.x, y: y(p.x, p.z), z: p.z }, { level, yaw: a + Math.PI, maxHp: 500 });
      v.step();
      v.alertAll();
      v.run(3, () => facing(v));
      v.run(17, () => facing(v), () => {
        stood++;
        if (!(v.sorcerers[0] as unknown as { seen: boolean }).seen) blind++;
        return false;
      });
    });
    console.log(`[slope] ${r.name}, ${fights} fights of 40 s, he above, below and beside the player: in his opening he sinks by ${sank.toFixed(2)} m at most and rises by ${rose.toFixed(2)}, in his warning he sinks by ${warned.toFixed(2)} over his ground (in the world by ${fell.toFixed(2)}: he may back off downhill); a player who stands is out of his sight ${pct(blind, stood)}; struck in ${struck} of ${n} openings, ${spells} spells, ${hearts} hearts lost`);
    if (warned > 0.3) bad.push(`${r.name}: sinks ${warned.toFixed(2)} m in his warning`);
    if (sank > 0.1) bad.push(`${r.name}: sinks ${sank.toFixed(2)} m`);
    if (struck / n < 2 / 3) bad.push(`${r.name}: struck in ${struck} of ${n}`);
  }
  expect(bad).toEqual([]);
});

// (the staff does not charge while he flies after the player faster than he gives ground. The lead: who can keep him silent must not be able to
// hurt him meanwhile)
it('a player who sprints a wide circle round his post and throws: how often does he still cast?', () => {
  for (const radius of [14, 18, 20, 22]) {
    let [spells, hits, fell, secs, hearts] = [0, 0, 0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const a = k * 1.6;
      const w = arena([spawn(301 + k, at(0, 0, 0), a)], around(at(0, 0, 0), a, radius), { level: flat(), yaw: a + Math.PI, maxHp: 500 });
      w.step();
      w.alertAll();
      const s = w.sorcerers[0];
      let last = -9;
      w.run(40, (t) => {
        const p = w.player.pos;
        const r = Math.hypot(p.x, p.z) || 1;
        // (his course: round the post, drawn back on to the circle; the camera on the sorcerer)
        const c = { x: p.z / r - (p.x / r) * (r - radius) * 0.3, z: -p.x / r - (p.z / r) * (r - radius) * 0.3 };
        const look = Math.atan2(s.pos.x - p.x, s.pos.z - p.z);
        const off = Math.atan2(c.x, c.z) - look;
        const keys: Action[] = ['sprint'];
        if (Math.cos(off) > 0.38) keys.push('forward');
        if (Math.cos(off) < -0.38) keys.push('back');
        if (Math.sin(off) > 0.38) keys.push('left');
        if (Math.sin(off) < -0.38) keys.push('right');
        const press = t - last > 0.5;
        if (press) last = t;
        return scriptedInput(keys, press ? ['throw'] : [], [], look);
      }, () => !s.alive());
      spells += casts(w);
      hits += w.events('hit', (e) => e.targetId === s.id && e.kind === 'shuriken').length;
      hearts += w.events('playerDamaged').length;
      if (!s.alive()) fell++;
      secs += w.sim.time;
    }
    console.log(`[circle] sprints round his post ${radius} m from it and throws, 4 fights of 40 s at most: ${spells} spells in ${secs.toFixed(0)} s, struck by ${hits} shurikens, he fell in ${fell}, ${hearts} hearts lost`);
  }
});

// (a print, not a bar: the lead asks whether a swimmer reaches him. Only a jump that BEGINS in the water counts as one, and only the sword and the
// stars of a player who is in it or has jumped out of it)
it('(measured) over deep water: does a jump out of it bring the sword to him, and does he cast at the swimmer?', () => {
  const wet = (z: number) => Math.abs(z) < 40;
  const level = () => flat({ height: (_x, z) => (wet(z) ? -3 : 0), extra: { rivers: [{ points: [{ x: -80, y: 0 }, { x: 80, y: 0 }], widths: [80, 80], surfaceY: [-0.2, -0.2], flow: 0 }] as never } });
  const from = { water: { jumps: 0, struck: 0 }, land: { jumps: 0, struck: 0 } };
  let [spells, hearts, stars, near, n, swam] = [0, 0, 0, 0, 0, 0];
  for (let k = 0; k < 6; k++) {
    // (he waits on the bank and fights over the water; the player never leaves it)
    const w = arena([spawn(301 + k, at(0, 0, 42), Math.PI)], at(k - 3, -0.2, 28), { level: level(), yaw: 0, maxHp: 500 });
    w.step();
    w.alertAll();
    const s = w.sorcerers[0];
    let [jumped, swung, thrown] = [-9, -9, -9];
    let last: { jumps: number; struck: number } | null = null;
    let hit = true; // (the last jump has struck him already)
    const inWater = () => wet(w.player.pos.z) && !w.player.view().grounded && w.player.pos.y < 0;
    w.sim.events.on('hit', (e) => {
      if (e.attackerId !== w.player.id || e.targetId !== s.id) return;
      if (e.kind === 'shuriken') {
        if (wet(w.player.pos.z)) stars++;
      } else if (SWORD.has(e.kind) && last && !hit) last.struck++, (hit = true);
    });
    w.run(40, (t) => {
      const d = gap(w);
      const p = w.player.pos;
      const press: Action[] = [];
      if (p.z > 37) return scriptedInput(['forward'], [], [], Math.PI); // (back from the bank)
      if (d < 4 && t - jumped > 0.9 && (inWater() || w.player.view().grounded)) {
        jumped = t;
        last = inWater() ? from.water : from.land;
        last.jumps++;
        hit = false;
        press.push('jump');
      } else if (d < 2.6 && t - swung > 0.25) (swung = t), press.push('attack');
      else if (d > 6 && t - thrown > 1) (thrown = t), press.push('throw');
      return facing(w, d > 1 ? ['forward', 'jump'] : ['jump'], press);
    }, () => {
      s.health.hp = s.health.max;
      n++;
      if (gap(w) < 3) near++;
      if (wet(w.player.pos.z)) swam++;
      return false;
    });
    spells += casts(w);
    hearts += w.events('playerDamaged').length;
  }
  console.log(`[water] a player in water 3 m deep, 6 x 40 s, in it or over it ${pct(swam, n)} of the time, within 3 m of him ${pct(near, n)}: ${from.water.jumps} jumps out of the water, ${from.water.struck} of them struck him; ${from.land.jumps} from land, ${from.land.struck} struck; ${stars} shurikens met him; ${spells} spells, ${hearts} hearts lost`);
  expect(swam / n).toBeGreaterThan(0.9);
});
