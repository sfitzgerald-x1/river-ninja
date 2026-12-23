// THE ARCHER ON THE HAY BARN, the Mechanics Lead's four conditions (2026-12-22: a player MAY reach him with Phase from the ground):
//   1. the board is no perch: no enemy within 24 m of it in a clear line (he could be thrown at and not get up);
//   2. the barn leads nowhere: ./gatekeepers.test.ts holds it for the yard as it stands, whatever this archer's switch says;
//   3. his distance to the gorge's landing (that he never notices the crossing: ./stablesArcher.test.ts);
//   4. 20 crossings of the yard at a run with ordinary dodging: at most 1 heart lost at the median; at most two archers able to
//      shoot into the yard at once, and no heavy in the same fight.
// The real player and the game's own roster on the finished level, him switched on.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { Rng, yawOf } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { factory } from '../../mechanics/archer/testkit';
import { createCombatKit } from '../../mechanics/combat/kit';
import { createPlayer } from '../../mechanics/player';
import { ARCHER } from '../../mechanics/shared/tuning';
import { spawnEnemies } from '../../mechanics/shared/enemy';
import { buildJourney } from '../ascent/journey';
import { longForm } from './mode';
import { groundAt, STABLES, STABLES_ARCHER } from './stables';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const T = 1_800_000;
const Y = STABLES.yard;
/** dodges the arrows he sees coming, this often (the rest hit him unless they miss) */
const DODGES = 0.7;

// (AT REST while the archer is out: the four gatekeepers hold the yard instead (gatekeepers.ts), the barn has moved and its roof is no
// place to stand. Back with him: STABLES_ARCHER.on)
for (const seed of SEEDS)
  describe.skipIf(!STABLES_ARCHER.on)(`the barn's archer and the yard, seed ${seed}`, () => {
    let L: Level;
    let h: (x: number, z: number) => number;
    let post: { x: number; y: number; z: number };
    const shipped = STABLES_ARCHER.on;
    beforeAll(() => {
      STABLES_ARCHER.on = true;
      try {
        L = buildJourney(seed);
      } finally {
        STABLES_ARCHER.on = shipped;
      }
      h = groundAt(L);
      post = L.spawns.enemies.find((e) => e.id === STABLES.archer)!.pos;
    }, T);

    // (the archer coder's condition: his `nodraw.test.ts` expects 2209 only where he is on the level, so one lost by accident must fail here)
    if (seed === 1)
      it('he is on the level exactly when his switch is on, once', () => {
        const count = (l: Level) => l.spawns.enemies.filter((e) => e.id === STABLES.archer).length;
        expect(count(L), 'switched on').toBe(1);
        try {
          STABLES_ARCHER.on = false;
          expect(count(buildJourney(seed)), 'switched off').toBe(0);
        } finally {
          STABLES_ARCHER.on = shipped;
        }
        expect(count(buildJourney(seed)), 'as shipped').toBe(shipped ? 1 : 0);
      }, T);

    it('1. the board is no perch: no enemy within 24 m of it in a clear line', () => {
      const ph = new PhysicsWorld(L);
      const seen: string[] = [];
      let nearest = Infinity;
      for (const e of L.spawns.enemies) {
        if (e.id === STABLES.archer) continue;
        for (const p of [e.pos, ...(e.patrol ?? [])]) {
          const d = Math.hypot(p.x - post.x, p.y - post.y, p.z - post.z);
          nearest = Math.min(nearest, d);
          if (d <= 24 && ph.lineOfSight({ x: post.x, y: post.y + 1.4, z: post.z }, { x: p.x, y: p.y + 1, z: p.z })) seen.push(`${e.id} ${e.class ?? 'blade'} at ${d.toFixed(1)} m`);
        }
      }
      console.log(`STABLES YARD seed ${seed}: the nearest other enemy stands ${nearest.toFixed(1)} m from the board; the landing's edge (58, 691) is ${Math.hypot(58 - post.x, 691 - post.z).toFixed(1)} m away, its first 10 m ${Math.hypot(48 - post.x, 691 - post.z).toFixed(1)} m`);
      expect(seen).toEqual([]);
    }, T);

    it('5. the archer can be reached without Phase: up the eave from the yard and over the roof\'s steps to his board', () => {
      // the real player with no power: a run at the eave, one jump, the ledge, then on up the courses
      const tries: string[] = [];
      let up = 0;
      for (const [x, z, yaw] of [[8.5, 716, Math.PI / 2], [8.5, 714.5, Math.PI / 2], [8.5, 717.5, Math.PI / 2], [16, 724, Math.PI], [17, 724, Math.PI]] as const) {
        const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] } });
        const p = createPlayer({ spawn: { x, y: h(x, z) + 0.02, z }, yaw, autoRespawn: false });
        sim.add(p);
        const near = () => Math.hypot(Math.max(0, Math.abs(p.pos.x - post.x) - 3.8), Math.max(0, Math.abs(p.pos.z - post.z) - 3.85));
        let jumped = -1;
        let there = false;
        let k = 0;
        for (; k < 600 && !there; k++) {
          const hang = p.motor.mode === 'ledgeHang';
          // (a jump at the eave; up from the ledge; and one on the roof wherever a step stops him: his board stands half a metre over the last)
          const stopped = p.motor.grounded && p.pos.y > post.y - 2.4 && Math.hypot(p.vel.x, p.vel.z) < 0.5 && k % 20 === 0;
          const jump = (jumped < 0 && p.motor.grounded && near() < 1.1) || (hang && k % 10 === 0) || stopped;
          if (jump && jumped < 0) jumped = k;
          const flat = Math.hypot(p.pos.x - post.x, p.pos.z - post.z);
          sim.step(scriptedInput([...(flat > 0.6 ? (['forward'] as const) : []), ...(jumped >= 0 && k - jumped < 14 ? (['jump'] as const) : [])], jump ? ['jump'] : [], [], p.pos.y > post.y - 2.4 ? yawOf({ x: post.x - p.pos.x, y: 0, z: post.z - p.pos.z }) : yaw), FIXED_DT);
          there = p.motor.grounded && flat < 1.2 && p.pos.y > post.y - 0.05;
        }
        up += there ? 1 : 0;
        tries.push(`(${x}, ${z}) ${there ? `up in ${(k * FIXED_DT).toFixed(1)} s` : `ends (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}) ${p.motor.mode}`}`);
      }
      console.log(`STABLES YARD seed ${seed}: to the archer's board without Phase: ${up} of ${tries.length}: ${tries.join('; ')}`);
      expect(up).toBeGreaterThan(0);
    }, T);

    it('4a. at most two archers can shoot into the yard, and no heavy stands in the same fight', () => {
      const ph = new PhysicsWorld(L);
      const pts: { x: number; y: number; z: number }[] = [];
      for (let x = Y.x0; x <= Y.x1; x += 2) for (let z = Y.z0; z <= Y.z1; z += 2) pts.push({ x, y: h(x, z) + 1, z });
      const archers = L.spawns.enemies.filter((e) => e.class === 'archer');
      const most = Math.max(...pts.map((p) => archers.filter((a) => Math.hypot(a.pos.x - p.x, a.pos.y - p.y, a.pos.z - p.z) <= ARCHER.maxRange && ph.lineOfSight({ x: a.pos.x, y: a.pos.y + 1.4, z: a.pos.z }, p)).length));
      const heavies = L.spawns.enemies.filter((e) => e.class === 'heavy' && pts.some((p) => Math.hypot(e.pos.x - p.x, e.pos.z - p.z) <= 25)).map((e) => e.id);
      console.log(`STABLES YARD seed ${seed}: at most ${most} archers see one point of the yard; heavies within 25 m of it: ${heavies.join(', ') || 'none'}`);
      expect(most).toBeLessThanOrEqual(2);
      expect(heavies).toEqual([]);
    }, T);

    it('4b. 20 crossings at a run with ordinary dodging: at most 1 heart at the median, and he does shoot', () => {
      const lost: number[] = [];
      let arrows = 0;
      const stuck: string[] = [];
      for (let k = 0; k < 20; k++) {
        const rng = new Rng(seed * 1000 + k);
        const off = (rng.next() - 0.5) * 3;
        // up the road from the torii to the gate (round the rock face's west end), down it, and across from the paddock's opening to the stalls, both ways
        const ways: [number, number][][] = [
          [[off / 2, 692], [6, 698 + off / 2], [20, 704.5 + off / 4], [26 + off / 2, 719], [25 + off / 2, 738]],
          [[25 + off / 2, 738], [26 + off / 2, 719], [20, 704.5 + off / 4], [6, 698 + off / 2], [off / 2, 692]],
          [[4, 708], [20, 704.5 + off / 4], [29, 708 + off / 3], [35, 717 + off / 3]],
          [[35, 717 + off / 3], [29, 708 + off / 3], [20, 704.5 + off / 4], [4, 708]],
        ];
        const way = ways[k % 4];
        const near = { ...L, spawns: { ...L.spawns, enemies: structuredClone(L.spawns.enemies.filter((e) => Math.hypot(e.pos.x - 26, e.pos.z - 712) <= 55)) } };
        const sim = new Sim(near);
        const kit = createCombatKit();
        const p = createPlayer({ spawn: { x: way[0][0], y: h(way[0][0], way[0][1]), z: way[0][1] }, yaw: 0, combat: kit.combat, autoRespawn: false });
        sim.add(p);
        const enemies = spawnEnemies(near, { ninja: factory }, { shuriken: kit.shuriken }, (a) => sim.add(a));
        let pips = 0;
        sim.events.on('hit', (e) => void (e.targetId === p.id && e.damage > 0 && (pips += e.damage)));
        sim.events.on('throw', (e) => void (e.kind === 'arrow' && arrows++));
        // (he has already been seen from the road: the archer is ready, as for a player who comes back through)
        for (const e of enemies) if (e.id === STABLES.archer) e.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
        const judged = new Map<number, boolean>();
        let leg = 1;
        let steps = 0;
        for (; steps < 25 / FIXED_DT && leg < way.length && p.alive(); steps++) {
          const [tx, tz] = way[leg];
          if (Math.hypot(tx - p.pos.x, tz - p.pos.z) < 1.2) {
            leg++;
            continue;
          }
          let dodge = false;
          for (const q of sim.projectiles) {
            const v = q.view();
            if (v.owner === p.faction || v.stuck) continue;
            const d = Math.hypot(v.pos.x - p.pos.x, v.pos.y - p.pos.y - 1, v.pos.z - p.pos.z);
            const speed = Math.hypot(v.vel.x, v.vel.y, v.vel.z) || 1;
            if (d / speed > 0.22 || judged.has(v.id)) continue;
            judged.set(v.id, rng.next() < DODGES);
            dodge ||= judged.get(v.id)!;
          }
          sim.step(scriptedInput(['forward'], dodge ? ['dodge'] : [], [], yawOf({ x: tx - p.pos.x, y: 0, z: tz - p.pos.z })), FIXED_DT);
        }
        if (leg < way.length && p.alive()) stuck.push(`crossing ${k} stopped at (${p.pos.x.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
        lost.push(p.alive() ? pips : 99);
      }
      const s = [...lost].sort((a, b) => a - b);
      const median = (s[9] + s[10]) / 2;
      console.log(`STABLES YARD seed ${seed}: hearts lost over 20 crossings ${s.join(' ')}; median ${median}; ${arrows} arrows`);
      expect(stuck).toEqual([]);
      expect(arrows).toBeGreaterThan(0);
      expect(median).toBeLessThanOrEqual(1);
    }, T);
  });
