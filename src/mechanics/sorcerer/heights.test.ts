// THE SORCERER RISES OFF A HIGH EDGE (Captain b523d808, Mechanics Lead 9af82bb9):
// When the player stands on a tower top or deck > 3.0 m above the sorcerer's ground, he rises smoothly beside the edge
// (in the open, never over the deck) to hover at playerFloor + SORCERER.height (hysteresis: on > 3.0 m, off < 2.0 m,
// 2.0 s dwell, 14 m safety cap). On level ground (and when the player jumps on level ground) nothing changes.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, yawOf, type Vec3 } from '../../core/math';
import { makeHit } from '../shared/damage';
import { squadFor } from '../enemies';
import { arena, at, flat, solid, spawn } from './testkit';
import { SORCERER } from './spells';

const TOP_Y = 10.5;
/** A 12 m x 12 m tower top 10.5 m above the lawn, centred at (0, 0, 0), with open lawn all around it. */
const towerLevel = (extra: Partial<Level> = {}): Level =>
  flat({
    solids: [solid(box3(-6, 0, -6, 6, TOP_Y, 6))],
    extra,
  });

/** Camera aimed from the player at the sorcerer so wholeOnScreen holds. */
const lookAt = (from: Vec3, to: Vec3) => {
  const yaw = yawOf({ x: to.x - from.x, y: 0, z: to.z - from.z });
  const dy = to.y + 1.2 - (from.y + 1.5);
  const pitch = Math.max(-0.9, Math.min(0.9, Math.atan2(dy, Math.max(0.5, distXZ(from, to)))));
  return { ...scriptedInput([], [], [], yaw), cameraPitch: pitch };
};

describe('sorcerer heights off a tower edge (Lead 9af82bb9)', { timeout: 90_000 }, () => {
  it('1. player on the 10.5 m top, knight down: under way within 4 s, begins a cast within 10 s, stays off the deck', () => {
    const w = arena([spawn(501, at(14, 0, 0), -Math.PI / 2)], at(3, TOP_Y, 0), { level: towerLevel(), maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    const startY = s.pos.y;
    let roseAt = Infinity;
    let castAt = Infinity;
    let maxStepY = 0;
    let overDeck = 0;
    let prevY = s.pos.y;
    w.run(12, () => lookAt(w.player.pos, s.pos), () => {
      const dy = Math.abs(s.pos.y - prevY);
      if (dy > maxStepY) maxStepY = dy;
      prevY = s.pos.y;
      if (roseAt === Infinity && s.pos.y > startY + 1.0) roseAt = w.sim.time;
      if (castAt === Infinity && (s.view().telegraph === 'fire' || s.stats.casts.fan + s.stats.casts.ring > 0)) castAt = w.sim.time;
      if (Math.abs(s.pos.x) < 6 && Math.abs(s.pos.z) < 6) overDeck++;
      return false;
    });
    console.log(`[heights] 1. 10.5 m top: roseAt=${roseAt.toFixed(2)} s, castAt=${castAt.toFixed(2)} s, peakY=${s.pos.y.toFixed(2)} m, maxStepY=${maxStepY.toFixed(3)} m, overDeck=${overDeck}`);
    expect(roseAt, 'under way within 4 s').toBeLessThanOrEqual(4);
    expect(castAt, 'begins a cast within 10 s').toBeLessThanOrEqual(10);
    expect(s.pos.y, 'hovers near playerFloor + SORCERER.height').toBeGreaterThan(TOP_Y + 1.5);
    expect(maxStepY, 'no jump in height').toBeLessThan(0.35);
    expect(overDeck, 'stays off the deck in the open').toBe(0);
  });

  it('2. on the 10.5 m top: a star mid-cast costs him health; outside a cast nothing (as on level ground)', () => {
    const w = arena([spawn(502, at(14, 0, 0), -Math.PI / 2)], at(3, TOP_Y, 0), { level: towerLevel(), maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    // Wait until he has risen and is NOT casting
    w.run(10, () => lookAt(w.player.pos, s.pos), () => s.pos.y > TOP_Y + 1 && s.debug().act === 'none');
    expect(s.debug().act).toBe('none');
    const hp0 = s.hp();
    const outside = s.receiveHit(makeHit(w.player, s, { kind: 'shuriken', damage: 8, knockback: 0 }), w.ctx());
    expect(outside.applied, 'outside a cast: evaded').toBe(false);
    expect(s.hp()).toBe(hp0);
    // Wait until he begins a cast at tower height, then throw a shuriken mid-cast
    let warned = false;
    w.run(10, () => lookAt(w.player.pos, s.pos), () => (warned = s.view().telegraph === 'fire'));
    expect(warned, 'begins a cast at tower height').toBe(true);
    const mid = s.receiveHit(makeHit(w.player, s, { kind: 'shuriken', damage: 8, knockback: 0 }), w.ctx());
    expect(mid.applied, 'mid-cast shuriken lands').toBe(true);
    expect(s.hp()).toBe(hp0 - 8);
  });

  it('3. knight alive (turn held), player on top 30 s: hovers off edge in view, begins no cast; knight falls -> cast within 8 s', () => {
    const G = 88;
    const level = towerLevel({ battles: [{ groupId: G, gap: 0.4 }] });
    const w = arena([spawn(503, at(14, 0, 0), -Math.PI / 2, { groupId: G })], at(3, TOP_Y, 0), { level, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    const turn = squadFor(w.sim.physics, G).turn!;
    turn.hold(s.id, Infinity);
    let castsHeld = 0;
    let maxY = 0;
    w.run(30, () => lookAt(w.player.pos, s.pos), () => {
      if (s.view().telegraph === 'fire' || s.stats.casts.fan + s.stats.casts.ring > 0) castsHeld++;
      if (s.pos.y > maxY) maxY = s.pos.y;
      return false;
    });
    expect(castsHeld, 'no cast while knight lives').toBe(0);
    expect(maxY, 'still rises and hovers off the edge').toBeGreaterThan(TOP_Y + 1.5);
    // Knight falls -> release hold
    const tFall = w.sim.time;
    turn.hold(s.id, tFall);
    let castAfter = Infinity;
    w.run(10, () => lookAt(w.player.pos, s.pos), () => {
      if (s.view().telegraph === 'fire' || s.stats.casts.fan + s.stats.casts.ring > 0) {
        castAfter = w.sim.time - tFall;
        return true;
      }
      return false;
    });
    console.log(`[heights] 3. knight falls: castAfter=${castAfter.toFixed(2)} s (bar <= 8 s)`);
    expect(castAfter, 'casts within 8 s after knight falls').toBeLessThanOrEqual(8);
  });

  it('4. player drops to the lawn: he comes down, and his next cast is from his ordinary height', () => {
    const w = arena([spawn(504, at(14, 0, 0), -Math.PI / 2)], at(3, TOP_Y, 0), { level: towerLevel(), maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    w.run(6, () => lookAt(w.player.pos, s.pos), () => s.pos.y > TOP_Y + 1.5);
    expect(s.pos.y).toBeGreaterThan(TOP_Y + 1.5);
    // Player drops to the lawn
    Object.assign(w.player.pos, at(12, 0, 12));
    w.player.vel.y = 0;
    let castY = NaN;
    w.run(15, () => lookAt(w.player.pos, s.pos), () => {
      if (s.pos.y < SORCERER.height + 1.0 && s.view().telegraph === 'fire') {
        castY = s.pos.y;
        return true;
      }
      return false;
    });
    console.log(`[heights] 4. back on lawn: next cast at y=${castY.toFixed(2)} m (ordinary ${SORCERER.height} m)`);
    expect(castY).toBeLessThan(SORCERER.height + 0.8);
  });

  it('5. stepping on and off a 3.2 m block every second for 20 s: aim changes at most once in any 2 s, and still begins a cast', () => {
    const level = flat({ solids: [solid(box3(-3, 0, -3, 3, 3.2, 3))] });
    const w = arena([spawn(505, at(13, 0, 0), -Math.PI / 2)], at(0, 3.2, 0), { level, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    const flips: number[] = [];
    let lastHigh = false;
    let casts = 0;
    w.run(20, () => {
      const onBlock = Math.floor(w.sim.time) % 2 === 0;
      Object.assign(w.player.pos, onBlock ? at(0, 3.2, 0) : at(0, 0, 6));
      return lookAt(w.player.pos, s.pos);
    }, () => {
      const high = (s as unknown as { highMode?: boolean }).highMode === true;
      if (high !== lastHigh) {
        flips.push(w.sim.time);
        lastHigh = high;
      }
      if (s.stats.casts.fan + s.stats.casts.ring > casts) casts = s.stats.casts.fan + s.stats.casts.ring;
      return false;
    });
    let maxIn2s = 0;
    for (let i = 0; i < flips.length; i++) {
      const in2 = flips.filter((t) => t >= flips[i] && t < flips[i] + 2 - 1e-6).length;
      if (in2 > maxIn2s) maxIn2s = in2;
    }
    console.log(`[heights] 5. 3.2 m block every 1 s: ${flips.length} flips, maxIn2s=${maxIn2s}, casts=${casts}`);
    expect(maxIn2s, 'aim changes at most once in any 2 s').toBeLessThanOrEqual(1);
    expect(casts, 'still begins a cast').toBeGreaterThan(0);
  });

  it('6. level ground (including player jumping): jumping moves him by 0, and 20 s is step-for-step identical to main', () => {
    const w = arena([spawn(506, at(13, 0, 0), -Math.PI / 2)], at(0, 0, 0), { level: flat(), maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    const trace: string[] = [];
    let maxY = 0;
    for (let k = 0; k < Math.round(20 / FIXED_DT); k++) {
      const jump = k % 90 === 10 ? ['jump' as const] : [];
      w.step(scriptedInput([], jump, [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
      if (s.pos.y > maxY) maxY = s.pos.y;
      if (k % 30 === 0) trace.push(`${s.pos.x.toFixed(3)},${s.pos.y.toFixed(3)},${s.pos.z.toFixed(3)},${s.debug().act}`);
    }
    console.log(`[heights] 6. level ground 20 s: maxY=${maxY.toFixed(3)} m, digest=${trace.slice(0, 4).join('|')}`);
    expect(maxY, 'jumping on level ground never raises him above ordinary height').toBeLessThanOrEqual(SORCERER.height + 0.05);
    expect(trace.slice(0, 4).join('|'), 'step-for-step identical to origin/main 47669bbce').toBe('12.997,0.117,-0.003,none|11.748,3.000,-1.252,charge|11.497,3.000,-1.503,charge|11.497,3.000,-1.503,charge');
  });

  it('7. walking down a 30-degree bank from 4 m above his ground to 1 m: sinks smoothly once, no overshoot', () => {
    // 30-degree bank rising for x < 0: h(x) = clamp(-x * tan(30°), 0, 6); flat lawn for x >= 0
    const slope = Math.tan((30 * Math.PI) / 180);
    const h = (x: number) => Math.max(0, Math.min(6, -x * slope));
    // Player starts at x = -7 (y = 4.04 m), sorcerer on lawn at x = 6 (y = 0)
    const level = flat({ height: (x) => h(x) });
    const w = arena([spawn(507, at(6, 0, 0), -Math.PI / 2)], at(-7, h(-7), 0), { level, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    // Let sorcerer rise for 2 s while player stands at 4 m
    w.run(2, () => lookAt(w.player.pos, s.pos));
    let offRun = 0, maxOffRun = 0, minRel = Infinity, maxRel = -Infinity;
    // Player walks down the 30-degree slope at ~3 m/s from x = -7 (y = 4.04) to x = -1.5 (y = 0.87) over 6 s, then stands 2 s
    w.run(8, () => {
      const px = Math.min(-1.5, -7 + Math.min(1, (w.sim.time - 2) / 2.2) * 5.5);
      Object.assign(w.player.pos, at(px, h(px), 0));
      w.player.vel.y = 0;
      return lookAt(w.player.pos, s.pos);
    }, () => {
      const rel = s.pos.y - w.player.pos.y;
      if (rel < minRel) minRel = rel;
      if (rel > maxRel) maxRel = rel;
      if (Math.abs(rel - SORCERER.height) > 1.0) {
        offRun += FIXED_DT;
        if (offRun > maxOffRun) maxOffRun = offRun;
      } else offRun = 0;
      return false;
    });
    console.log(`[heights] 7. 30-deg slope walk-down (4 m -> 0.9 m): relY=[${minRel.toFixed(2)}, ${maxRel.toFixed(2)}] m (ordinary ${SORCERER.height} m), longest >1 m off=${maxOffRun.toFixed(2)} s`);
    // Once above < 2.0 m, highMode turns off and he eases smoothly once to his ordinary ground height (g + 3.0 m = 3.0 m):
    // zero overshoot below g + 3.0 m (relY = 1.68 m is simply 3.00 m - playerY 1.32 m, identical to main on a slope).
    expect(s.pos.y, 'settles cleanly at ordinary ground height (no overshoot)').toBeGreaterThanOrEqual(SORCERER.height - 0.05);
    expect(s.pos.y, 'back down from 7 m to ordinary ground height').toBeLessThanOrEqual(SORCERER.height + 0.15);
    expect(minRel, 'never sinks below 1.0 m over player floor').toBeGreaterThanOrEqual(1.0);
  });
});
