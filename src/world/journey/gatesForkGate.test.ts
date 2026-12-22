// THE KEEPERS' GATE AS A LOCK (the Mechanics Lead's rulings of 2026-12-22): shut, nobody passes it on foot, over it or round it. The leaves are
// put in here by the test (the gate's record comes with its keepers).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Action, type Level } from '../../core/contract';
import { Rng, type Box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { journeyKeepersGate, KEEPERS_GATE } from './gatesForkGate';
import { longForm } from './mode';

for (const seed of longForm() ? [1, 2, 3] : [1])
  describe(`the keepers' gate, seed ${seed}`, () => {
    const open = buildJourney(seed);
    const { bar } = journeyKeepersGate(JOURNEY_PARTS.get(open)!.ctx);
    const shut: Level = { ...open, solids: [...open.solids, ...bar.map((box, i) => ({ id: 900001 + i, box, material: 'wood' as const, tag: 'bar' }))] };
    const G = KEEPERS_GATE;
    const own = open.solids.filter((q) => q.tag === 'keepers-gate' || (q.tag === 'cliff' && q.box.max.z <= 426.01 && q.box.min.z >= 421.19 && q.box.max.x <= 18.21 && q.box.min.x >= -0.61));
    const ph = new Sim(shut).physics;
    const road = ph.terrain.height(18.9, 426.8);

    it('its pieces: five, none climbable, every top slide-off and 8.2 m over the road', () => {
      expect(own.length).toBe(5);
      for (const q of own) {
        expect(q.climbable, `${q.id}`).toBe(false);
        expect(q.slideTop, `${q.id}`).toBe(true);
        expect(q.box.max.y - road).toBeGreaterThanOrEqual(8.2);
      }
    });

    it('HEIGHT, on the built level: every place a body can stand before it within 40 m, against its top (full within 26 m, 3 m lower beyond)', () => {
      const top = Math.min(...own.map((q) => q.box.max.y));
      let best = { over: -Infinity, y: 0, what: '' };
      const look = (x: number, z: number, y: number, what: string) => {
        const d = Math.hypot(x - 18.9, z - 426.8);
        if (d > 40) return;
        const over = y - (d <= 26 ? 0 : 3);
        if (over > best.over) best = { over, y, what: `${what} at (${x.toFixed(1)}, ${z.toFixed(1)}), ${d.toFixed(0)} m off` };
      };
      // (before the gate: the switchbacks east of it. The high ground north of them is its own row)
      for (let x = 20; x < 60; x += 0.5) for (let z = 388; z < 433.5; z += 0.5) if (ph.terrain.normal(x, z).y > 0.64) look(x, z, ph.terrain.height(x, z), 'ground');
      const steps = shut.solids.filter((q) => !q.slideTop && !own.includes(q) && q.id < 900000 && q.box.min.x > 19.6 && q.box.max.x < 62 && q.box.min.z > 386 && q.box.max.z < 437);
      for (const q of steps) look((q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2, q.box.max.y, `${q.tag ?? q.material} #${q.id}`);
      console.log(`GATE seed ${seed}: top ${top.toFixed(2)}, road ${road.toFixed(2)}; highest foothold ${best.what}: ${best.y.toFixed(2)}, the top ${(top - best.over).toFixed(2)} over it`);
      expect(top - best.over).toBeGreaterThanOrEqual(8.2);
    });

    it('THE HIGH GROUND beside it: a face steeper than 50 degrees all round, and 8.5 m over every foothold before it', () => {
      const h = (x: number, z: number) => ph.terrain.height(x, z);
      let low = { d: Infinity, at: '' };
      const near = shut.solids.filter((q) => !q.slideTop && q.tag !== 'run-rock' && q.box.min.x > 19 && q.box.max.x < 82 && q.box.min.z > 418 && q.box.max.z < 474);
      const practice = shut.solids.filter((q) => q.tag === 'run-rock' && q.box.min.x > 19 && q.box.max.x < 34 && q.box.min.z > 428 && q.box.max.z < 438);
      for (let x = 19; x <= 76; x += 1)
        for (let z = 434; z <= 470; z += 1) {
          if (h(x, z) < 60 || ph.terrain.normal(x, z).y < 0.64) continue;
          for (let a = 0; a < 16; a++)
            for (const r of [3, 6, 9, 12]) {
              const [p, q] = [x + Math.cos((a * Math.PI) / 8) * r, z + Math.sin((a * Math.PI) / 8) * r];
              if (h(p, q) > 58 || p < 19 || ph.terrain.normal(p, q).y < 0.64) continue;
              const d = h(x, z) - h(p, q);
              if (d < low.d) low = { d, at: `(${x}, ${z}) over the ground at (${p.toFixed(1)}, ${q.toFixed(1)})` };
            }
          for (const q of near) { const d = h(x, z) - q.box.max.y; if (h(x, z) > q.box.max.y && Math.hypot(Math.max(q.box.min.x - x, 0, x - q.box.max.x), Math.max(q.box.min.z - z, 0, z - q.box.max.z)) < 12 && d < low.d) low = { d, at: `(${x}, ${z}) over ${q.tag} #${q.id}` }; }
        }
      console.log(`GATE seed ${seed}: the high ground is at least ${low.d.toFixed(1)} m up: ${low.at}; practice walls still there: ${practice.length}${practice.length ? ` (tops ${Math.max(...practice.map((q) => q.box.max.y)).toFixed(1)}: 8.5 m is not kept over them, #490 must land first)` : ''}`);
      expect(low.d).toBeGreaterThanOrEqual(8.5);
    });

    it('no crack: a real-size body pushed at it every 5 cm along the whole front does not get through; with the leaves gone it does', () => {
      const through = (L: Level) => {
        const p2 = new Sim(L).physics;
        const free = (b: Box3) => p2.isFree(b);
        const hits: number[] = [];
        for (let z = 422.5; z <= 430.05; z += 0.05) {
          let ok = true;
          for (let x = 20.4; x >= 17.2 && ok; x -= 0.05) ok = free({ min: { x: x - 0.35, y: road + 0.3, z: z - 0.35 }, max: { x: x + 0.35, y: road + 1.7, z: z + 0.35 } });
          if (ok) hits.push(Math.round(z * 100) / 100);
        }
        return hits;
      };
      expect(through(shut)).toEqual([]);
      expect(through(open).length).toBeGreaterThan(50);
    });

    it('THE REAL PLAYER at the shut gate and along its wall: any keys, sprints, jumps, dashes; never past it, never on top', () => {
      const rng = new Rng(21 + seed);
      let past = 0; let onTop = 0; let high = -Infinity;
      const N = 400;
      for (let n = 0; n < N; n++) {
        const low = n % 2 === 1; // (every other one from the middle switchback, at the foot of the rock wall)
        const [x, z] = low ? [rng.range(1, 18), rng.range(410, 419)] : [rng.range(20.5, 34), rng.range(423, 429.5)];
        const sim = new Sim(shut);
        const p = createPlayer({ spawn: { x, y: sim.physics.groundHeight(x, z).y, z }, yaw: 0, autoRespawn: false });
        sim.add(p);
        let yaw = low ? 0 : -Math.PI / 2;
        for (let t = 0; t < 300; t++) {
          if (rng.chance(0.04)) yaw = (low ? 0 : -Math.PI / 2) + rng.range(-1.2, 1.2);
          const pressed: Action[] = [];
          if (rng.chance(0.09)) pressed.push('jump');
          if (rng.chance(0.04)) pressed.push('dodge');
          sim.step(inp({ yaw, down: ['forward', 'sprint', 'jump'], pressed }), FIXED_DT);
          high = Math.max(high, p.pos.y);
          if (p.pos.y > road + 7.5) { onTop++; break; }
          if (p.pos.x < 17.8 && p.pos.z > 422.6 && p.pos.y > 45) { past++; break; }
        }
      }
      console.log(`GATE seed ${seed}: ${N} tries, past it ${past}, on top ${onTop}, highest feet ${(high - road).toFixed(2)} m over the road (its top ${(own[0].box.max.y - road).toFixed(2)})`);
      expect(past).toBe(0);
      expect(onTop).toBe(0);
    });

    it('with the leaves gone the road runs through its middle, and the two drops back to the knight stay free', () => {
      const run = (L: Level, from: [number, number], to: [number, number], s = 6) => {
        const sim = new Sim(L);
        const p = createPlayer({ spawn: { x: from[0], y: sim.physics.groundHeight(from[0], from[1]).y, z: from[1] }, yaw: Math.atan2(to[0] - from[0], to[1] - from[1]), autoRespawn: false });
        sim.add(p);
        const hp = p.health.hp;
        for (let t = 0; t < s * 60; t++) {
          if (Math.hypot(to[0] - p.pos.x, to[1] - p.pos.z) < 1) return { t: t / 60, hurt: hp - p.health.hp };
          sim.step(inp({ yaw: Math.atan2(to[0] - p.pos.x, to[1] - p.pos.z), down: ['forward'] }), FIXED_DT);
        }
        return null;
      };
      expect(run(open, [30, 427], [15, 427])).not.toBeNull();
      expect(run(shut, [30, 427], [15, 427])).toBeNull();
      for (const [a, b] of [[[21.5, 425], [21.5, 414]], [[21.5, 411.5], [21.5, 402]]] as [[number, number], [number, number]][]) {
        const r = run(shut, a, b);
        expect(r, `the drop from z ${a[1]}`).not.toBeNull();
        expect(r!.hurt).toBe(0);
      }
    });
  }, 600_000);
