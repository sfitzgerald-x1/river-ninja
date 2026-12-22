// THE ARCHER ON THE HAY BARN, the Mechanics Lead's four conditions (2026-12-22: a player MAY reach him with Phase from the ground):
//   1. the board is no perch: no enemy within 24 m of it in a clear line (he could be thrown at and not get up);
//   2. the barn leads nowhere: with Phase and the air dash its board and roofs reach no wall top and no top of the rock face;
//   3. his distance to the gorge's landing (that he never notices the crossing: ./stablesArcher.test.ts);
//   4. 20 crossings of the yard at a run with ordinary dodging: at most 1 heart lost at the median; at most two archers able to
//      shoot into the yard at once, and no heavy in the same fight.
// The real player and the game's own roster on the finished level, him switched on.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { Rng, yawOf } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import { Sim } from '../../core/sim';
import { factory } from '../../mechanics/archer/testkit';
import { createCombatKit } from '../../mechanics/combat/kit';
import { createPlayer } from '../../mechanics/player';
import { ARCHER } from '../../mechanics/shared/tuning';
import { spawnEnemies } from '../../mechanics/shared/enemy';
import { buildJourney } from '../ascent/journey';
import { VALLEY_ROCK_OF } from '../valleyRock';
import { KIT_PHASE } from '../relief';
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

    it('2. the barn leads nowhere: no wall top and no top of the rock face within Phase of it', () => {
      const barn = L.solids.find((s) => s.tag === 'stable-barn')!;
      const from = L.solids.filter((s) => s.tag === 'stable-lookout' || (s.leg === 4 && s.group === barn.group && s.tag === 'village-roof'));
      expect(from.length).toBeGreaterThan(5);
      const walls = L.solids.filter((s) => s.tag === 'curtain' || s.tag === 'curtain-tower');
      expect(VALLEY_ROCK_OF.get(L)).toBeTruthy();
      let wall = Infinity;
      let rock = Infinity;
      // THE ROCK FACE is ground. What he must not reach: its crest — the highest ground across it, all along (south face
      // (58, 703) → (12, 684), then the gorge's rim to the fortress wall) — and any LEDGE on its flank, a place he could stop
      // (51°: just past the steepest ground he stands on) more than 4 m over the yard. The flank itself throws him off
      const hf = new Heightfield(L.terrain);
      const rockTops: { x: number; y: number; z: number }[] = [];
      for (let x = 16; x <= 56; x += 1) {
        const z0 = 684 + ((x - 12) * 19) / 46;
        let best = { x, y: -Infinity, z: 0 };
        for (let z = z0 - 8; z <= z0 + 8; z += 0.5) if (h(x, z) > best.y) best = { x, y: h(x, z), z };
        rockTops.push(best);
      }
      for (let z = 706; z <= 744; z += 1) {
        let best = { x: 0, y: -Infinity, z };
        for (let x = 46; x <= 58; x += 0.5) if (h(x, z) > best.y) best = { x, y: h(x, z), z };
        rockTops.push(best);
      }
      // (under one of the rock's slide-off cap stones there is no place to stop, however level the ground: they lie along the crest and
      // fill the hollows where its two faces meet)
      const caps = L.solids.filter((q) => q.slideTop && q.tag === 'rock-face-cap');
      expect(caps.length).toBeGreaterThan(0);
      const capped = (x: number, y: number, z: number) => caps.some((q) => x > q.box.min.x && x < q.box.max.x && z > q.box.min.z && z < q.box.max.z && q.box.min.y <= y && q.box.max.y > y + 0.1);
      const ledges: { x: number; y: number; z: number }[] = [];
      for (let x = 10; x <= 58; x += 0.5) for (let z = 678; z <= 746; z += 0.5) if (h(x, z) > 79 && hf.slopeDeg(x, z) <= 51 && !capped(x, h(x, z), z) && !rockTops.some((q) => Math.hypot(q.x - x, q.z - z) < 1.5)) ledges.push({ x, y: h(x, z), z });
      const reached: [number, number][] = [];
      const crest = Math.min(...rockTops.map((q) => q.y));
      for (const s of from) {
        const b = s.box;
        for (const w of walls) {
          const d = Math.hypot(Math.max(0, w.box.min.x - b.max.x, b.min.x - w.box.max.x), Math.max(0, w.box.min.z - b.max.z, b.min.z - w.box.max.z));
          wall = Math.min(wall, w.box.max.y - b.max.y - Math.max(0, KIT_PHASE.lip(d)));
        }
        for (const q of rockTops) {
          const d = Math.hypot(Math.max(0, b.min.x - q.x, q.x - b.max.x), Math.max(0, b.min.z - q.z, q.z - b.max.z));
          rock = Math.min(rock, q.y - b.max.y - Math.max(0, KIT_PHASE.lip(d)));
        }
        for (const q of ledges) {
          const d = Math.hypot(Math.max(0, b.min.x - q.x, q.x - b.max.x), Math.max(0, b.min.z - q.z, q.z - b.max.z));
          if (q.y - b.max.y - Math.max(0, KIT_PHASE.lip(d)) < 0.8 && !reached.some(([x, z]) => x === q.x && z === q.z)) reached.push([q.x, q.z]);
        }
      }
      console.log(`STABLES YARD seed ${seed}: beyond his highest reach from the barn: the wall's top by ${wall.toFixed(2)} m, the rock's crest by ${rock.toFixed(2)} m (the crest ${crest.toFixed(1)} m at its lowest, at ${rockTops.filter((q) => q.y === crest).map((q) => `(${q.x}, ${q.z.toFixed(0)})`)[0]}; ${ledges.length} places to stop on its flank)`);
      // (a level half metre in the flank is not yet a place to stop: the real player is set down on each one within reach, still,
      // and it counts only if he is still there, on his feet, three seconds later)
      const holds: string[] = [];
      for (const [x, z] of reached) {
        const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] } });
        const p = createPlayer({ spawn: { x, y: h(x, z) + 0.1, z }, yaw: 0, autoRespawn: false });
        sim.add(p);
        for (let k = 0; k < 180; k++) sim.step(emptyInput(), FIXED_DT);
        const moved = Math.hypot(p.pos.x - x, p.pos.z - z);
        console.log(`STABLES YARD seed ${seed}: set down at (${x}, ${h(x, z).toFixed(1)}, ${z}): 3 s later at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}), ${p.motor.mode}`);
        if (moved < 1 && p.pos.y > h(x, z) - 0.6) holds.push(`(${x}, ${h(x, z).toFixed(1)}, ${z})`);
      }
      expect(holds, 'ledges on the rock within his reach that hold him').toEqual([]);
      expect(Math.min(wall, rock)).toBeGreaterThan(0.8);
    }, T);

    it('2b. the crest stands 9.5 m over every place he can stand in the stables (the lead\'s reach rules, 09:50)', () => {
      const tops = L.solids.filter((s) => s.leg === 4 && !s.slideTop && s.box.min.x > -14 && s.box.max.x < 48 && s.box.min.z > 690 && s.box.max.z < 745 && (/^stable/.test(s.tag ?? '') || s.tag === 'village-roof'));
      expect(tops.length).toBeGreaterThan(15);
      const best = tops.reduce((m, s) => (s.box.max.y > m.box.max.y ? s : m));
      console.log(`STABLES YARD seed ${seed}: the highest standing place is ${best.tag} #${best.id} at y ${best.box.max.y.toFixed(2)}`);
      expect(89.3 - best.box.max.y).toBeGreaterThanOrEqual(9.5);
    });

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
