// THE KEEPERS' GATE AS A LOCK (the Mechanics Lead's rulings of 2026-12-22): shut, nobody passes it on foot, over it or round it; it opens when
// both its keepers have fallen, not one. And who stands where: the two keepers, and the two ninjas who made room for them. The keepers'
// fights are not measured here.
import { beforeAll, describe, expect, it } from 'vitest';
import { barredGateProblems, BarredGates, LIFT_CLEAR_S, memberIds } from '../../core/barredGates';
import { FIXED_DT, type Action, type Actor, type EnemySpawn, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, boxesOverlap, Rng, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { roninPostProblems } from '../../mechanics/wanderer/placement';
import { buildJourney } from '../ascent/journey';
import { gateJointProblems } from '../gateJoints';
import { KEEPERS_GATE, KEEPERS_GATE_ON } from './gatesForkGate';
import { LEG3 } from './leg3';
import { longForm } from './mode';

const G = KEEPERS_GATE;
const { knight, ronin } = G.keepers;
const make = (seed: number, on: boolean): Level => {
  const was = KEEPERS_GATE_ON.on;
  KEEPERS_GATE_ON.on = on;
  try {
    return buildJourney(seed);
  } finally {
    KEEPERS_GATE_ON.on = was;
  }
};
const gateOf = (l: Level) => l.barredGates?.find((g) => g.id === G.id);
const enemy = (l: Level, id: number): EnemySpawn => {
  const found = l.spawns.enemies.filter((e) => e.id === id);
  expect(found.length, `enemy ${id}`).toBe(1);
  return found[0];
};

for (const seed of longForm() ? [1, 2, 3] : [1])
  describe(`the keepers and their gate, seed ${seed}`, () => {
    let L: Level;
    let off: Level;
    let ph: PhysicsWorld;
    beforeAll(() => {
      L = make(seed, true);
      off = make(seed, false);
      ph = new PhysicsWorld(L);
    }, 600_000);

    it('THE TWO KEEPERS: class, post, fixed id, a group of his own; the ronin inside his ground', () => {
      for (const k of [knight, ronin]) {
        const e = enemy(L, k.id);
        expect([e.kind, e.class, e.leg, e.groupId, e.pos.x, e.pos.z, e.yaw]).toEqual(['ninja', k.class, 3, k.group, ...k.at, Math.PI]);
        expect(L.spawns.enemies.filter((q) => q.groupId === k.group).map((q) => q.id), `group ${k.group}`).toEqual([k.id]);
      }
      expect([knight.class, ronin.class]).toEqual(['heavy', 'wanderer']);
      expect(knight.group).not.toBe(ronin.group);
      expect(new Set(L.spawns.enemies.map((e) => e.id)).size, 'an id used twice').toBe(L.spawns.enemies.length);
      expect(enemy(L, ronin.id).ground!.map((b) => ({ x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z }))).toEqual(G.roninGround);
      expect(roninPostProblems(L, ph)).toEqual([]);
      for (const { x0, x1, z0, z1 } of G.roninGround) for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) expect(ph.waterAt(x, z), `the ronin's ground at (${x}, ${z}) is dry`).toBeFalsy();
      for (const e of L.spawns.enemies) if (e.id !== ronin.id) expect(Math.hypot(e.pos.x - ronin.at[0], e.pos.z - ronin.at[1]), `enemy ${e.id} to the ronin's post`).toBeGreaterThanOrEqual(16);
    });

    it('2100 and 2108 made room: the same ninjas in the same groups, 24 m and more from both keepers\' grounds', () => {
      expect(G.moved.map((m) => [m.id, ...m.at])).toEqual([[2100, 114, 422], [2108, 86, 304]]);
      for (const m of G.moved) {
        const [e, was] = [enemy(L, m.id), enemy(off, m.id)];
        expect([e.pos.x, e.pos.z]).toEqual([...m.at]);
        expect({ ...e, pos: 0, yaw: 0 }).toEqual({ ...was, pos: 0, yaw: 0 });
        for (const g of [LEG3.knight, ...G.roninGround]) expect(Math.hypot(Math.max(g.x0 - e.pos.x, 0, e.pos.x - g.x1), Math.max(g.z0 - e.pos.z, 0, e.pos.z - g.z1)), `enemy ${m.id}`).toBeGreaterThanOrEqual(24);
      }
    });

    it('all four stand on open, dry, level ground with room for a body', () => {
      const hf = new Heightfield(L.terrain);
      const bad: string[] = [];
      for (const id of [knight.id, ronin.id, ...G.moved.map((m) => m.id)]) {
        const { x, y, z } = enemy(L, id).pos;
        const g = ph.groundHeight(x, z);
        console.log(`GATE seed ${seed}: enemy ${id} at (${x}, ${y.toFixed(2)}, ${z}), slope ${hf.slopeDeg(x, z).toFixed(1)} degrees`);
        if (g.solid) bad.push(`${id} on ${g.solid.tag ?? g.solid.material}`);
        if (Math.abs(g.y - y) > 0.02) bad.push(`${id} is ${(y - g.y).toFixed(2)} m off the ground`);
        if (hf.slopeDeg(x, z) > 15) bad.push(`${id} on a slope of ${hf.slopeDeg(x, z).toFixed(1)} degrees`);
        if (ph.waterAt(x, z)) bad.push(`${id} in water`);
        if (!ph.isFree(box3(x - 0.5, y + 0.3, z - 0.5, x + 0.5, y + 2, z + 0.5))) bad.push(`${id} has no room to stand`);
      }
      expect(bad).toEqual([]);
    });

    it("the gate's record: one bar that fits its frame, both groups, both posts in its court, clear of every boss's fight", () => {
      const g = gateOf(L)!;
      expect(L.barredGates!.filter((q) => q.id === G.id).length).toBe(1);
      expect([g.keepers, g.look, g.bar.length]).toEqual([true, 'doors', 1]);
      expect([...memberIds(L, g)].sort((a, b) => a - b)).toEqual([knight.id, ronin.id]);
      expect(barredGateProblems(L)).toEqual([]);
      expect(gateJointProblems(L, ph).filter((q) => q.includes(`barred gate ${G.id}'s`))).toEqual([]);
      // (contract, `BarredGate`: neither court nor bar in a boss fort's courtyard, seals or wards, nor within 10 m of its door)
      for (const f of L.forts) {
        const grown = f.gate && box3(f.gate.min.x - 10, f.gate.min.y - 10, f.gate.min.z - 10, f.gate.max.x + 10, f.gate.max.y + 10, f.gate.max.z + 10);
        for (const b of [f.courtyard, f.sealInside, ...(f.seal ?? []), ...(f.wards ?? []), grown]) if (b) expect([g.court, ...g.bar].filter((q) => boxesOverlap(q, b)), `fort ${f.id}`).toEqual([]);
      }
    });

    it('it stays shut while one keeper lives, whichever has fallen, and opens when both have', () => {
      for (const order of [[knight.id, ronin.id], [ronin.id, knight.id]]) {
        const sim = new Sim({ ...L, barredGates: [gateOf(L)!] });
        const warnings: string[] = [];
        const barred = new BarredGates(sim, { warn: (m) => warnings.push(m) });
        const [x, z] = [24, 427];
        sim.add(createPlayer({ spawn: { x, y: sim.physics.groundHeight(x, z).y, z }, yaw: -Math.PI / 2, autoRespawn: false }));
        const hp = new Map<number, number>(order.map((id) => [id, 30]));
        for (const id of order) sim.add(standIn(enemy(L, id), () => hp.get(id)!));
        const lifted: number[] = [];
        sim.events.on('barredGate', (e) => { lifted.push(e.gateId); });
        const run = (s: number) => { for (let t = 0; t < s * 60; t++) { sim.step(emptyInput(), FIXED_DT); barred.step(); } };
        const b = gateOf(L)!.bar[0];
        const mid = { x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 };
        const shut = () => !sim.physics.isFree(box3(mid.x - 0.1, mid.y - 0.1, mid.z - 0.1, mid.x + 0.1, mid.y + 0.1, mid.z + 0.1));
        run(LIFT_CLEAR_S + 2);
        expect([shut(), lifted], 'both alive').toEqual([true, []]);
        hp.set(order[0], 0);
        run(LIFT_CLEAR_S + 2);
        expect([shut(), lifted], `only ${order[0]} has fallen`).toEqual([true, []]);
        hp.set(order[1], 0);
        run(LIFT_CLEAR_S + 0.2);
        expect([shut(), lifted], 'both have fallen').toEqual([false, [G.id]]);
        expect(warnings).toEqual([]);
      }
    });

    it('switched off: no gate, no frame, no keepers, and the two ninjas at their old posts', () => {
      expect(gateOf(off)).toBeUndefined();
      expect(off.solids.filter((q) => q.tag === G.tag)).toEqual([]);
      expect(off.spawns.enemies.filter((e) => e.id === knight.id || e.id === ronin.id || e.groupId === knight.group || e.groupId === ronin.group)).toEqual([]);
      expect([2100, 2108].map((id) => [enemy(off, id).pos.x, enemy(off, id).pos.z])).toEqual([[27, 311], [87, 312]]);
      // (and nobody else is touched by it)
      const mine = new Set<number>([knight.id, ronin.id, ...G.moved.map((m) => m.id)]);
      const others = (l: Level) => l.spawns.enemies.filter((e) => !mine.has(e.id));
      expect(others(L)).toEqual(others(off));
    });
  });

/** a keeper who only stands there: the gate asks for his id, place and health alone */
function standIn(e: EnemySpawn, hp: () => number): Actor {
  const { x, y, z } = e.pos;
  return {
    id: e.id,
    kind: 'ninja',
    faction: 'enemy',
    pos: { x, y, z },
    vel: { x: 0, y: 0, z: 0 },
    yaw: e.yaw,
    bounds: () => box3(x - 0.35, y, z - 0.35, x + 0.35, y + 1.7, z + 0.35),
    alive: () => hp() > 0,
    hp,
    maxHp: () => 30,
    awareness: () => 'unaware',
    update: () => undefined,
  } as unknown as Actor;
}

for (const seed of longForm() ? [1, 2, 3] : [1])
  describe(`the keepers' gate as a lock, seed ${seed}`, () => {
    // (a level's solids hold no bar: those are the gate controller's, so `open` is the level with the gate lifted)
    const open = make(seed, true);
    const { bar } = gateOf(open)!;
    const shut: Level = { ...open, solids: [...open.solids, ...bar.map((box, i) => ({ id: 900001 + i, box, material: 'wood' as const, tag: 'bar' }))] };
    const own = open.solids.filter((q) => q.tag === 'keepers-gate' || (q.tag === 'cliff' && q.box.max.z <= 426.01 && q.box.min.z >= 421.19 && q.box.max.x <= 18.21 && q.box.min.x >= -0.61));
    const ph = new Sim(shut).physics;
    const road = ph.terrain.height(18.9, 426.8);

    it('its pieces: five, none climbable, every top slide-off and 10.4 m over the road (>= 61.4 m, 3.6 m over the north-post kick)', () => {
      expect(own.length).toBe(5);
      for (const q of own) {
        expect(q.climbable, `${q.id}`).toBe(false);
        expect(q.slideTop, `${q.id}`).toBe(true);
        expect(q.box.max.y - road).toBeGreaterThanOrEqual(10.4 - 0.01);
        expect(q.box.max.y).toBeGreaterThanOrEqual(61.4 - 0.01);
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
      const steps = shut.solids.filter((q) => !q.slideTop && q.tag !== 'trunk' && !own.includes(q) && q.id < 900000 && q.box.min.x > 19.6 && q.box.max.x < 62 && q.box.min.z > 386 && q.box.max.z < 437);
      for (const q of steps) look((q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2, q.box.max.y, `${q.tag ?? q.material} #${q.id}`);
      console.log(`GATE seed ${seed}: top ${top.toFixed(2)}, road ${road.toFixed(2)}; highest foothold ${best.what}: ${best.y.toFixed(2)}, the top ${(top - best.over).toFixed(2)} over it`);
      expect(top - best.over).toBeGreaterThanOrEqual(8.2);
    });

    it('THE HIGH GROUND beside it: a face steeper than 50 degrees all round, and 8.2 m over every foothold before it', () => {
      const h = (x: number, z: number) => ph.terrain.height(x, z);
      let low = { d: Infinity, at: '' };
      const near = shut.solids.filter((q) => !q.slideTop && q.tag !== 'trunk' && q.tag !== 'run-rock' && q.box.min.x > 19 && q.box.max.x < 82 && q.box.min.z > 418 && q.box.max.z < 474);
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
      expect(low.d).toBeGreaterThanOrEqual(8.2);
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
      expect(own[0].box.max.y - high).toBeGreaterThanOrEqual(3.6);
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
