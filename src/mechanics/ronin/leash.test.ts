// THE LEASH (the Lead): his leash is the ENCLOSED fight area — the fort's bounds — not the court rectangle inset 2 m from
// his walls. A player fighting along the inside of his walls never starts it; a player beyond the walls still resets him
// as before. In his REAL shrine (buildAscent), no ward (main's shrine: the fallen gaps are open).
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { shrineArena } from './bots';
import { RONIN_HP } from './ronin';
import { engage, setupReal } from './testkit';

/** Engage him, then hold the (unkillable) player at `at` for `seconds`: the bossDisengaged events while he lives. */
function holdAt(at: (l: Level) => Vec3, seconds: number): { resets: number; engaged: boolean } {
  const a = shrineArena(1);
  const level = a.level();
  const w = setupReal(a.spawns(level), a.start(level, { range: (lo: number) => lo } as never), level, 0);
  w.step();
  engage(w);
  let resets = 0;
  w.sim.events.on('bossDisengaged', () => {
    if (w.player.alive()) resets++;
  });
  const hp = (w.player as unknown as { health: { hp: number; max: number } }).health;
  const p = at(level);
  for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
    hp.hp = hp.max; // (the test holds him alive: only the leash may end the fight)
    w.player.pos.x = p.x;
    w.player.pos.z = p.z;
    w.step();
  }
  return { resets, engaged: !!(w.ronin as unknown as { engaged: boolean }).engaged };
}
const fortOf = (l: Level) => l.forts!.find((f) => f.id === l.spawns.enemies.find((e) => e.boss === 'hollowRonin')!.fortId)!;

describe('the Ronin leash is his enclosure, not the court rectangle', () => {
  it('a player in the 2 m strip along the inside of his west wall (outside the court rectangle) for 10 s: no reset', { timeout: 120_000 }, () => {
    const r = holdAt((l) => {
      const f = fortOf(l);
      return { x: f.courtyard.min.x - 1, y: 0, z: (f.courtyard.min.z + f.courtyard.max.z) / 2 };
    }, 10);
    expect(r.resets).toBe(0);
    expect(r.engaged).toBe(true);
  });
  it('a player beyond his walls (outside the fort bounds) still resets him after the leash time, as before', { timeout: 120_000 }, () => {
    const r = holdAt((l) => {
      const f = fortOf(l);
      return { x: f.bounds.min.x - 3, y: 0, z: (f.courtyard.min.z + f.courtyard.max.z) / 2 };
    }, 10);
    expect(r.resets).toBe(1);
  });
});

// THE LEASH's area is the fort's `sealInside` when it has one (the gate controller's "inside": the walls' inner faces).
// A player looping between a wall-gap nook (inside a ward strip's box: the wards never rise on him there) and the
// outside used to chip him for ever (each step out was shorter than the leash time); now nook, doorway, wall top and
// outside all count toward the same leashTime and the loop resets him with his full heal. The band is still "in".
describe('the leash reads sealInside when the fort has one', () => {
  /** His real shrine with the journey's sealInside added in memory (ascent frame: x 30.6–61.4, z 117.6–149.4). */
  function sealed() {
    const a = shrineArena(1);
    const level = a.level();
    const f = fortOf(level);
    (f as { sealInside?: unknown }).sealInside = { min: { x: 30.6, y: f.bounds.min.y, z: 117.6 }, max: { x: 61.4, y: f.bounds.max.y, z: f.bounds.max.z } };
    const w = setupReal(a.spawns(level), a.start(level, { range: (lo: number) => lo } as never), level, 0);
    w.step();
    engage(w);
    return w;
  }
  it('THE NOOK LOOP: 3 s in the west wall-gap nook hitting him, 1 s outside the ring, for 30 s — he resets by 6.x s, and every reset leaves him at full health', { timeout: 120_000 }, () => {
    const w = sealed();
    const php = (w.player as unknown as { health: { hp: number; max: number } }).health;
    const resets: number[] = [];
    const hpAfter: number[] = [];
    w.sim.events.on('bossDisengaged', () => {
      resets.push(w.sim.time);
      hpAfter.push(w.ronin.hp());
    });
    const nook = { x: 30.1, z: 129.5 };
    const outside = { x: 28.0, z: 129.5 };
    const t0 = w.sim.time;
    for (let i = 0; i < Math.round(30 / FIXED_DT); i++) {
      php.hp = php.max;
      const t = (w.sim.time - t0) % 4;
      const at = t < 3 ? nook : outside;
      w.player.pos.x = at.x;
      w.player.pos.z = at.z;
      if (t < 3 && i % 20 === 0) deliverHit(w.ctx(), w.ronin, makeHit(w.player, w.ronin, { kind: 'swipe', damage: 10, knockback: 0 }));
      w.step();
    }
    expect(resets.length).toBeGreaterThanOrEqual(1);
    expect(resets[0] - t0).toBeGreaterThan(5.9);
    expect(resets[0] - t0).toBeLessThan(7.0);
    for (const h of hpAfter) expect(h).toBe(RONIN_HP);
  });
  it('the band along the inside of his walls (inside sealInside, outside the court): still "in" — no reset in 10 s', { timeout: 120_000 }, () => {
    const w = sealed();
    const php = (w.player as unknown as { health: { hp: number; max: number } }).health;
    let resets = 0;
    w.sim.events.on('bossDisengaged', () => resets++);
    for (let i = 0; i < Math.round(10 / FIXED_DT); i++) {
      php.hp = php.max;
      w.player.pos.x = 31.3;
      w.player.pos.z = 124;
      w.step();
    }
    expect(resets).toBe(0);
  });
});

describe('the leash timer drains inside his ring, it does not clear', () => {
  it('THE DOORWAY RHYTHM (the reviewer): 3.5 s just outside the seal in his doorway, a 0.5 s step in across it, every 4 s for 60 s — he resets, at full health after each, no damage carried over', { timeout: 180_000 }, () => {
    const a = shrineArena(1);
    const level = a.level();
    const f = fortOf(level);
    (f as { sealInside?: unknown }).sealInside = { min: { x: 30.6, y: f.bounds.min.y, z: 117.6 }, max: { x: 61.4, y: f.bounds.max.y, z: f.bounds.max.z } };
    const w = setupReal(a.spawns(level), a.start(level, { range: (lo: number) => lo } as never), level, 0);
    w.step();
    engage(w);
    const php = (w.player as unknown as { health: { hp: number; max: number } }).health;
    const resets: number[] = [];
    const hpAfter: number[] = [];
    w.sim.events.on('bossDisengaged', () => {
      resets.push(w.sim.time);
      hpAfter.push(w.ronin.hp());
    });
    const t0 = w.sim.time;
    for (let i = 0; i < Math.round(60 / FIXED_DT); i++) {
      php.hp = php.max;
      const t = (w.sim.time - t0) % 4;
      w.player.pos.x = 41;
      w.player.pos.z = t < 3.5 ? 117.25 : 117.75; // (the doorway, its centre either side of the seal's z 117.6)
      if (i % 30 === 0) deliverHit(w.ctx(), w.ronin, makeHit(w.player, w.ronin, { kind: 'swipe', damage: 10, knockback: 0 }));
      if (!(w.ronin as unknown as { engaged: boolean }).engaged && i % 60 === 0) engage(w); // (he re-engages; the rhythm goes on)
      w.step();
    }
    expect(resets.length).toBeGreaterThanOrEqual(2);
    expect(resets[0] - t0).toBeLessThan(12); // (about 8 s: 3 s accrued a cycle)
    for (const h of hpAfter) expect(h).toBe(RONIN_HP);
  });
});

// THE GATE RULE (the Lead, after the reviewer's 1 s / 3 s rhythm): on a fort with a gate and a seal box the timer drains
// only once the gate is SHUT; inside with the gate still open (a body on its line holds it) it HOLDS. The gate's state is
// set here by the `gate` event, as the game's GateController emits it.
describe('the leash drains only once his gate is shut', () => {
  function sealedWithGate() {
    const a = shrineArena(1);
    const level = a.level();
    const f = fortOf(level);
    (f as { sealInside?: unknown }).sealInside = { min: { x: 30.6, y: f.bounds.min.y, z: 117.6 }, max: { x: 61.4, y: f.bounds.max.y, z: f.bounds.max.z } };
    const w = setupReal(a.spawns(level), a.start(level, { range: (lo: number) => lo } as never), level, 0);
    w.step();
    const gate = (closed: boolean) => w.sim.events.emit('gate', { fortId: f.id, closed } as never);
    const php = (w.player as unknown as { health: { hp: number; max: number } }).health;
    const resets: number[] = [];
    const hpAfter: number[] = [];
    w.sim.events.on('bossDisengaged', () => {
      resets.push(w.sim.time);
      hpAfter.push(w.ronin.hp());
    });
    const leash = () => (w.ronin as unknown as { leashOut: number }).leashOut;
    return { w, gate, php, resets, hpAfter, leash };
  }
  it('THE 1 s / 3 s RHYTHM (the reviewer): 1 s just outside in the doorway, 3 s just inside on the gate line, the gate held open — 60 s: he resets, full health after each', { timeout: 180_000 }, () => {
    const { w, gate, php, resets, hpAfter } = sealedWithGate();
    engage(w);
    gate(false);
    const t0 = w.sim.time;
    for (let i = 0; i < Math.round(60 / FIXED_DT); i++) {
      php.hp = php.max;
      const t = (w.sim.time - t0) % 4;
      w.player.pos.x = 41;
      w.player.pos.z = t < 1 ? 117.22 : 117.75;
      if (i % 30 === 0) deliverHit(w.ctx(), w.ronin, makeHit(w.player, w.ronin, { kind: 'swipe', damage: 10, knockback: 0 }));
      if (!(w.ronin as unknown as { engaged: boolean }).engaged && i % 60 === 0) engage(w);
      w.step();
    }
    expect(resets.length).toBeGreaterThanOrEqual(2);
    expect(resets[0] - t0).toBeLessThan(25); // (six cycles of 1 s out)
    for (const h of hpAfter) expect(h).toBe(RONIN_HP);
  });
  it('a player who walks in normally (engaged inside, the gate shut 1 s later) never accrues: no reset in 15 s', { timeout: 120_000 }, () => {
    const { w, gate, php, resets, leash } = sealedWithGate();
    engage(w);
    gate(false);
    let worst = 0;
    for (let i = 0; i < Math.round(15 / FIXED_DT); i++) {
      php.hp = php.max;
      if (i === 60) gate(true);
      w.player.pos.x = 46;
      w.player.pos.z = 125;
      w.step();
      worst = Math.max(worst, leash());
    }
    expect(resets).toHaveLength(0);
    expect(worst).toBe(0);
  });
  it('a player who engages him by a hit from the approach and walks straight in is NOT reset: the timer fills outside, holds at the open gate, drains once it is shut', { timeout: 120_000 }, () => {
    const { w, gate, php, resets, leash } = sealedWithGate();
    w.player.pos.x = 41;
    w.player.pos.z = 113;
    w.ronin.notice(w.ctx(), { ...w.player.pos }, 'hit'); // (a shuriken from the approach)
    gate(false);
    const path = (t: number) => (t < 2 ? 113 + t * 2.3 : t < 4 ? 117.9 : 118.5); // 2 s outside walking in, 2 s on the gate line, then inside
    const t0 = w.sim.time;
    let atGate = 0;
    for (let i = 0; i < Math.round(12 / FIXED_DT); i++) {
      php.hp = php.max;
      const t = w.sim.time - t0;
      if (Math.abs(t - 4) < FIXED_DT / 2) gate(true);
      w.player.pos.x = 41;
      w.player.pos.z = path(t);
      w.step();
      if (t > 2.2 && t < 3.9) atGate = Math.max(atGate, leash());
    }
    expect(resets).toHaveLength(0);
    expect(atGate).toBeGreaterThan(1.5); // (it filled on the approach and HELD at the open gate)
    expect(leash()).toBe(0); // (and drained once the gate shut)
  });
});
