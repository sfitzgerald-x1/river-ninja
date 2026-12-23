// THE RIVER THROUGH THE GORGE (the terrain coder's `valleyGorge.ts`), on the built valley; seed 1, or 1–12 with `JOURNEY_LONG=1`:
//  - THE RECORDS: one waterfall, from under the fortress's water gate; its lip on the end of the upper river, its foot at the
//    head of the river below, which runs through the gorge and past the cliff to the old fall as one record: no fall at the cliff;
//  - NOBODY GETS UP THE RIVER (the climb, the broad slope on the east side, is the way up the cliff: a try that takes it ends there,
//    counted apart): the real player with every move he has, with and without Phase and Berserk, from the lower river
//    and both its banks, heading for the waterfall, never stands on the raised ground and never comes to the waterfall's foot: the
//    gorge's boundary water sets him back, unhurt, below the cliff. Prints the moves, the tries and the best height;
//  - HE CAN ALWAYS GET OUT of the lower river: from its middle every 6 m from the old fall's brink to the cliff, by walking or
//    swimming alone, onto the floor of either bank. (By the old fall, south of z 552, the west side is the closed ridge that
//    keeps him from getting round the Ronin: there he goes a few metres upstream first. At the brook's mouth he
//    bears to its north bank: straight up the brook he would walk against the plank bridge.)
import { describe, expect, it } from 'vitest';
import type { Action } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { Rng } from '../core/math';
import { riverSample } from '../core/physics';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';
import { inp } from '../mechanics/player/testkit';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { NORTH_LIFT } from './northLift';
import { VALLEY_GORGE } from './valleyGorge';
import { kit, MOVES } from './valleyMoves.testkit';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const TRIES = longForm() ? 12 : 8;
const TICKS = 420;

describe('the river through the gorge', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, { timeout: 3_600_000 }, () => {
      const L = buildJourney(seed);
      L.spawns.enemies = [];
      const bad: string[] = [];
      const falls = L.falls!.filter((f) => f.lip.z > NORTH_LIFT.z - 2 && f.lip.z < VALLEY_GORGE.lip + 2 && f.lip.x > 56 && f.lip.x < 106);
      expect(falls).toHaveLength(1);
      const f = falls[0];
      const upper = L.rivers.find((r) => r.flow > 0 && Math.abs(r.surfaceY[r.surfaceY.length - 1] - f.lip.y) < 0.5 && Math.hypot(r.points[r.points.length - 1].x - f.lip.x, r.points[r.points.length - 1].y - f.lip.z) <= r.widths[r.widths.length - 1] / 2 + 1);
      if (Math.abs(f.lip.z - VALLEY_GORGE.lip) > 0.5) bad.push(`the waterfall stands at z ${f.lip.z}`);
      const gorge = L.rivers.find((r) => r.flow > 0 && Math.abs(r.surfaceY[0] - f.foot.y) < 0.5 && Math.hypot(r.points[0].x - f.foot.x, r.points[0].y - f.foot.z) <= r.widths[0] / 2 + 2.5);
      if (!upper) bad.push('no reach ends at the lip');
      if (!gorge) bad.push('no reach starts at the foot');
      // (one river from the waterfall's foot to the old fall: `gorgeRiver.ts`)
      const lower = gorge;
      if (lower && lower.points[lower.points.length - 1].y > 548) bad.push(`the river below ends at z ${lower.points[lower.points.length - 1].y}`);
      const rows: string[] = [];
      for (const phase of [false, true]) {
        const sim = new Sim(L);
        const p = createPlayer({ spawn: { x: 77, y: 61.6, z: 640 }, yaw: 0, combat: kit(phase), maxHp: 999 });
        sim.add(p);
        const tally: string[] = [];
        let best = { y: -Infinity, by: '' };
        let sent = 0;
        let far = -Infinity;
        let climbed = 0;
        let strayed = '';
        const was = { x: 0, y: 0, z: 0 };
        const back: { x: number; y: number; z: number }[] = [];
        sim.events.on('playerReturned', (e) => back.push({ ...e.pos }));
        for (const [name, move] of Object.entries(MOVES)) {
          if (!phase && /phase|berserk/.test(name)) continue;
          let up = 0;
          for (let n = 0; n < TRIES; n++) {
            const rng = new Rng(seed * 1009 + n * 97 + name.length * 13 + (phase ? 7 : 0));
            // (the pool, the shallows, and the banks just beside the water, by turns)
            const x = 77 + [rng.range(-4, 4), rng.range(-4, 4), -rng.range(7, 13), rng.range(7, 13)][n % 4];
            const z = n % 4 === 0 ? rng.range(652, 655.5) : rng.range(630, 653);
            p.respawn({ x, y: sim.physics.groundHeight(x, z).y + 0.02, z }, sim.context(emptyInput(), FIXED_DT));
            back.length = 0;
            const hp = p.hp();
            const aimX = rng.range(62, 90);
            for (let k = 0; k < TICKS; k++) {
              const m = move(k, { rng, side: n % 2 ? 1 : -1, grounded: p.motor.grounded, vy: p.vel.y, swim: p.motor.mode === 'swim' });
              sim.step(inp({ yaw: Math.atan2(aimX - p.pos.x, NORTH_LIFT.z + 40 - p.pos.z) + (m.yaw ?? 0), down: m.down, pressed: m.pressed }), FIXED_DT);
              if (p.pos.y > best.y) best = { y: p.pos.y, by: `${name}, try ${n}, at (${p.pos.x.toFixed(1)}, ${p.pos.z.toFixed(1)})` };
              if (p.pos.y < 68) far = Math.max(far, p.pos.z);
              if (back.length) {
                sent++;
                // (off the climb's side into the gorge: back on the climb, the last ground he had)
                const own = back[0].x >= NORTH_LIFT.climb.x0 && back[0].z <= NORTH_LIFT.climb.z1;
                if (own) strayed += ` from (${was.x.toFixed(1)}, ${was.y.toFixed(1)}, ${was.z.toFixed(1)}) to (${back[0].x.toFixed(1)}, ${back[0].y.toFixed(1)}, ${back[0].z.toFixed(1)});`;
                else if (back[0].z > NORTH_LIFT.z || back[0].y > 68) bad.push(`${name}, try ${n}: set back at (${back[0].x.toFixed(1)}, ${back[0].y.toFixed(1)}, ${back[0].z.toFixed(1)})`);
                if (p.hp() !== hp) bad.push(`${name}, try ${n}: the water cost him ${hp - p.hp()}`);
                break;
              }
              if (p.motor.grounded && p.pos.y > 66 && p.pos.x >= NORTH_LIFT.climb.x0 && p.pos.z > NORTH_LIFT.climb.z0 && p.pos.z <= NORTH_LIFT.climb.z1) {
                climbed++;
                break;
              }
              Object.assign(was, p.pos);
              // (up: on the raised ground, or at the waterfall)
              if ((p.pos.z > NORTH_LIFT.z - 0.5 && p.pos.y > 72 && p.motor.grounded) || p.pos.z > VALLEY_GORGE.z1 - 6) {
                up++;
                bad.push(`${phase ? 'with' : 'without'} Phase, ${name}, try ${n}: up at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}), tick ${k}`);
                break;
              }
            }
          }
          tally.push(`${name} ${up}/${TRIES}`);
        }
        rows.push(`${phase ? 'with Phase and Berserk' : 'without'}: ${tally.join(', ')}; highest feet ${best.y.toFixed(2)} by ${best.by}; furthest up the gorge z ${far.toFixed(1)}; set back ${sent} times${strayed ? `, onto the climb:${strayed}` : ''}; took the climb ${climbed} times`);
      }
      // GETTING OUT
      let n = 0;
      let slowest = 0;
      if (lower) {
        const sim = new Sim(L);
        const p = createPlayer({ spawn: { x: 0, y: 100, z: 0 }, yaw: 0, maxHp: 999 });
        sim.add(p);
        for (let z = 548; z <= 654; z += 6) {
          let mid = 77;
          let near = Infinity;
          for (let x = 60; x <= 92; x += 0.5) {
            const s = riverSample(lower, x, z);
            if (s && s.dist < near) [near, mid] = [s.dist, x];
          }
          for (const dir of [1, -1]) {
            p.respawn({ x: mid, y: sim.physics.terrainHeight(mid, z) + 0.02, z }, sim.context(emptyInput(), FIXED_DT));
            let k = 0;
            const out = () => p.motor.grounded && !sim.physics.waterAt(p.pos.x, p.pos.z) && Math.abs(p.pos.x - mid) > 5;
            for (; k < 900 && !out(); k++) sim.step(inp({ yaw: p.pos.z < 555 && z < 552 ? 0 : (dir * Math.PI) / 2 + (dir < 0 && z > 616 && z < 626 ? 0.35 : 0), down: ['forward'] as Action[] }), FIXED_DT);
            n++;
            slowest = Math.max(slowest, k * FIXED_DT);
            if (k >= 900) bad.push(`from the river at z ${z} he does not get out ${dir > 0 ? 'east' : 'west'}: at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
          }
        }
      }
      console.log(`GORGE RIVER seed ${seed}: lip (${f.lip.x.toFixed(1)}, ${f.lip.y.toFixed(2)}, ${f.lip.z}), drop ${f.drop.toFixed(2)}, ${(f.halfWidth * 2).toFixed(1)} m wide; ${TRIES} tries a move, ${(TICKS * FIXED_DT).toFixed(0)} s each\n  ${rows.join('\n  ')}\n  out of the river: ${n} walks, the slowest ${slowest.toFixed(1)} s; faults ${bad.length}${bad.length ? ': ' + bad.slice(0, 12).join('; ') : ''}`);
      expect(bad.slice(0, 20)).toEqual([]);
    });
});
