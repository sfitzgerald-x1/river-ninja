// WHAT THE SECOND READING FOUND (849193ab): his ring burns only where and when its flame is, and he does not back away up a bank
// the player cannot climb after him.
import { describe, expect, it, vi } from 'vitest';
import type { InputState } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { Ground } from './flight';
import { SORCERER, type Fire } from './spells';
import { arena, at, flat, solid, spawn, type Arena } from './testkit';

vi.setConfig({ testTimeout: 300_000 });
const fireOf = (w: Arena): Fire => (w.sorcerers[0] as unknown as { fire: Fire }).fire;
const facing = (w: Arena, down: string[] = []): InputState => {
  const [s, p] = [w.sorcerers[0].pos, w.player.pos];
  return scriptedInput(down as never, [], [], Math.atan2(s.x - p.x, s.z - p.z));
};
/** m the ground changes across the 3 m round x / z (the test's own arithmetic); a player can stand on 3.58. */
const across = (w: Arena, q: { x: number; z: number }) => {
  const h = (x: number, z: number) => w.sim.physics.terrainHeight(x, z);
  return Math.hypot(h(q.x + 1.5, q.z) - h(q.x - 1.5, q.z), h(q.x, q.z + 1.5) - h(q.x, q.z - 1.5));
};

describe('the ring', () => {
  it('beside a wall it hurts nobody before it has closed to the wall, and then it does', () => {
    const w = arena([spawn(301, at(0, 0, 60))], at(1.05, 0, 0), { level: flat({ solids: [solid(box3(1.42, -1, -6, 3, 3, 6))] }) });
    w.run(0.5);
    const fire = fireOf(w);
    fire.warnRing(w.ctx(), at(0, 0, 0), 0.5);
    const reach = Math.min(...(w.events('groundTell', (e) => e.kind === 'fireRing').at(-1)!.p.reach as number[]));
    fire.light(w.ctx());
    let r = NaN;
    w.run(1, undefined, () => {
      if (!w.events('playerDamaged').length) return false;
      r = fire.ringRadius(w.sim.time);
      return true;
    });
    console.log(`[review] a wall ${reach.toFixed(2)} m from the ring's centre, feet at 1.05 m: hurt with the ring at ${r.toFixed(2)} m`);
    expect(reach).toBeCloseTo(1.42, 1);
    expect(r).toBeLessThanOrEqual(reach + 1e-6);
  });

  it('on a slope it is published only as far as it can hurt; on level ground it keeps its full 2 m', () => {
    for (const deg of [0, 20, 30, 35]) {
      const g = Math.tan((deg * Math.PI) / 180);
      const w = arena([spawn(301, at(0, 0, 60))], at(-20, -20 * g, 0), { level: flat({ height: (x) => x * g }) });
      w.step();
      fireOf(w).warnRing(w.ctx(), at(0, 0, 0), 0.5);
      const reach = w.events('groundTell', (e) => e.kind === 'fireRing').at(-1)!.p.reach as number[];
      let out = 0;
      reach.forEach((r, i) => {
        const a = (2 * Math.PI * i) / reach.length;
        for (let d = 0; d <= r; d += 0.05) {
          const t = w.sim.physics.terrainHeight(Math.cos(a) * d, Math.sin(a) * d);
          if (t < -0.6 - 0.05 || t > 1.8 + 0.05) out++; // (0.05: it is walked by steps of 0.1 m)
        }
      });
      console.log(`[review] a slope of ${deg} degrees: the ring reaches ${Math.min(...reach).toFixed(2)} to ${Math.max(...reach).toFixed(2)} m; ${out} points shown burning where nothing hurts`);
      expect(out).toBe(0);
      if (!deg) for (const r of reach) expect(r).toBe(SORCERER.ring.outer);
    }
  });
});

describe('a bank the player cannot climb', () => {
  const bank = (deg: number) => (x: number) => Math.min(Math.max(0, x - 8) * Math.tan((deg * Math.PI) / 180), 24);
  it('run at from below he does not back away up it, and still casts and comes down', () => {
    for (const deg of [52, 55, 60]) {
      let [steps, on, high, spells, open] = [0, 0, 0, 0, 0];
      for (let i = 0; i < 8; i++) {
        const w = arena([spawn(301 + i, at(3, 0, i - 4))], at(-8, 0, (i - 4) * 2), { level: flat({ height: bank(deg) }), maxHp: 5000 });
        w.step();
        w.alertAll();
        const s = w.sorcerers[0];
        let was = false;
        w.run(40, () => facing(w, ['forward']), () => {
          steps++;
          if (across(w, s.pos) > 3.58 + 0.02) on++;
          high = Math.max(high, w.sim.physics.terrainHeight(s.pos.x, s.pos.z));
          if (s.inOpening() && !was) open++;
          was = s.inOpening();
          return false;
        });
        spells += s.stats.casts.fan + s.stats.casts.ring;
      }
      console.log(`[review] a bank of ${deg} degrees, run at from below, 8 x 40 s: over it ${on} of ${steps} steps, the highest ground under him ${high.toFixed(1)} m; ${spells} spells, ${open} openings`);
      expect(on).toBe(0);
      expect(spells).toBeGreaterThan(8);
      expect(open).toBeGreaterThan(8);
    }
  });

  it('with his post on it he comes off it when he is roused', () => {
    for (const deg of [52, 55, 60]) for (const from of [2, 6, -6]) {
      const h = bank(deg);
      const w = arena([spawn(301, at(14, h(14), 0))], at(from, 0, 0), { level: flat({ height: h }), maxHp: 5000 });
      w.step();
      w.alertAll();
      const s = w.sorcerers[0];
      let since = NaN;
      w.run(12, () => facing(w), () => {
        if (across(w, s.pos) > 3.58 + 0.02) return false;
        since = w.sim.time;
        return true;
      });
      console.log(`[review] his post on a bank of ${deg} degrees, the player ${14 - from} m off: off it ${since.toFixed(1)} s after he is roused`);
      expect(since).toBeLessThan(8);
    }
  });

  it('with his post on it, or beside a drop, he lands there again when he has lost the player, and rests', () => {
    const POSTS: [string, (x: number, z: number) => number, { x: number; z: number }][] = [
      ['on a bank of 55 degrees', bank(55), { x: 14, z: 0 }],
      ['1 m from a drop of 5 m', (x) => (x > 5 ? -5 : 0), { x: 4, z: 0 }],
    ];
    for (const [name, h, p] of POSTS) {
      const w = arena([spawn(301, at(p.x, h(p.x, p.z), p.z))], at(-4, h(-4, 0), 0), { level: flat({ height: h }), maxHp: 5000 });
      const s = w.sorcerers[0];
      w.step();
      w.alertAll();
      w.run(12, () => facing(w));
      const away = Math.hypot(s.pos.x - p.x, s.pos.z - p.z);
      w.player.respawn(at(-70, 0, 0), w.ctx());
      const t = w.sim.time;
      const home = w.run(60, undefined, () => s.awareness() === 'unaware' && s.atRest());
      console.log(`[review] his post ${name}: ${away.toFixed(1)} m from it in the fight; ${home ? `at rest ${(w.sim.time - t).toFixed(1)} s after the player is gone` : 'NEVER at rest again'}, ${Math.hypot(s.pos.x - p.x, s.pos.z - p.z).toFixed(1)} m from it, ${(s.pos.y - w.sim.physics.terrainHeight(s.pos.x, s.pos.z)).toFixed(2)} m over the ground`);
      expect(away).toBeGreaterThan(2);
      expect(home).toBe(true);
      expect(Math.hypot(s.pos.x - p.x, s.pos.z - p.z)).toBeLessThan(0.5);
    }
  });

  it('called 15 m away from such a post and let go again he is home in 20 of 20', () => {
    let home = 0;
    const took: number[] = [];
    for (let i = 0; i < 20; i++) {
      const steep = i % 2 === 0;
      const h = steep ? bank(52 + (i % 5) * 2) : (x: number) => (x > 5 ? -5 : 0);
      const p = steep ? { x: 12 + (i % 3) * 2, z: 0 } : { x: 3.6 + (i % 4) * 0.35, z: 0 };
      const w = arena([spawn(301 + i, at(p.x, h(p.x), p.z))], at(-6, 0, (i - 10) * 0.6), { level: flat({ height: h }), maxHp: 5000 });
      const s = w.sorcerers[0];
      w.step();
      w.alertAll();
      // (he follows a player who backs off along the flat ground, until he is 15 m from his post)
      w.run(30, () => facing(w, ['back']), () => Math.hypot(s.pos.x - p.x, s.pos.z - p.z) >= 15);
      w.player.respawn(at(-70, 0, -40), w.ctx());
      const t = w.sim.time;
      if (w.run(90, undefined, () => s.awareness() === 'unaware' && s.atRest()) && Math.hypot(s.pos.x - p.x, s.pos.z - p.z) < 0.5) home++, took.push(w.sim.time - t);
    }
    console.log(`[review] called 15 m away from a post on a bank or beside a drop and let go: home in ${home} of 20, after ${Math.min(...took).toFixed(1)}-${Math.max(...took).toFixed(1)} s`);
    expect(home).toBe(20);
  });

  it('(as before) single terrace steps stay open to him', () => {
    for (const step of [0.8, 1.7]) {
      const w = arena([spawn(301, at(0, 0, 0))], at(-10, 0, 0), { level: flat({ height: (x) => (x > 6 ? step : 0) }) });
      w.step();
      const far = new Ground(w.level, at(0, 0, 0)).reach(w.ctx(), at(0, 0, 0), { x: 1, z: 0 }, 14);
      console.log(`[review] a terrace step of ${step} m, 6 m before him: he gets ${far.toFixed(1)} m of 14`);
      expect(far).toBeCloseTo(14, 5);
    }
  });
});
