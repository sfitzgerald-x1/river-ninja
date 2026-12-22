// NOWHERE TO REST ON THE ROCK OVER THE MAZE'S GATES (the Mechanics Lead, 2026-12-22): once the toll gate is open he can jump at it from the
// King's fort, and from there the ridges lead past the seal. The REAL player is set down, and dropped from 1.2 m, on every spot over the
// stones and a metre round them, the strips beside the stones and the inner corners between them included: he comes to rest on none, he hangs
// from none, and where the game has to put him back it is on the side he was dropped on.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { buildJourney } from '../ascent/journey';
import { afterLate } from '../ascent/afterLate';
import { capDrops, realPlayer } from '../realTries.testkit';
import { SAKURA_GROUND_ON } from '../sakuraGround';
import { longForm } from './mode';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON } from './sakuraMaze';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const T = 1_800_000;
/** his radius */
const R = 0.35;
/** over this he is up on the rock (the fort's highest place is 16.0; the court and the yard lie at 4 to 7) */
const UP = 16.5;
const GATES = [
  { name: 'the toll gate', x0: S.toll.x0, x1: S.toll.x1, z0: S.toll.into[0], z1: S.toll.into[1] },
  { name: 'the water gate', x0: S.water.into[0], x1: S.water.into[1], z0: S.water.z0, z1: S.water.z1 },
];

/** where the gates' rock meets the ridges' last stones, searched at a tenth of a metre: a pocket millimetres wide holds him when he SLIDES in */
const JOINTS = [
  { name: 'the toll gate, south joint', x0: S.toll.x0, x1: S.toll.x1, z0: S.toll.into[0], z1: S.toll.into[0] + 0.6 },
  { name: 'the toll gate, north joint', x0: S.toll.x0, x1: S.toll.x1, z0: S.toll.into[1] - 0.6, z1: S.toll.into[1] },
  { name: 'the water gate, west joint', x0: S.water.into[0], x1: S.water.into[0] + 0.6, z0: S.water.z0, z1: S.water.z1 },
  { name: 'the water gate, east joint', x0: S.water.into[1] - 1.6, x1: S.water.into[1], z0: S.water.z0, z1: S.water.z1 },
];

for (const seed of SEEDS)
  describe(`the rock over the maze's gates, seed ${seed}`, () => {
    const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
    let level: Level;
    beforeAll(() => {
      SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
      level = buildJourney(seed);
    }, T);
    afterAll(() => { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = was; });

    it.each([...GATES, ...JOINTS])('$name: set down or dropped anywhere on it, he never stays', (g) => {
      const sim = new Sim(level), p = createPlayer({ spawn: { x: 48, y: 8, z: -178 }, yaw: 0 });
      sim.add(p);
      const back: { x: number; z: number }[] = [];
      sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') back.push({ x: e.pos.x, z: e.pos.z }); });
      const tall = level.solids.filter((q) => q.box.max.y > UP && q.box.max.x > g.x0 - 3 && q.box.min.x < g.x1 + 3 && q.box.max.z > g.z0 - 3 && q.box.min.z < g.z1 + 3).map((q) => q.box);
      // (the Lead's definition: a REST is half a second on his feet, not moved off; to hang from an edge is a fault at once)
      const faults: string[] = [], step = GATES.includes(g) ? 0.2 : 0.1;
      const ends: string[] = [];
      const where: string[] = [];
      let last = { x: 0, y: 0, z: 0 };
      let [spots, returns, longest] = [0, 0, 0];
      for (let x = g.x0 - 1; x <= g.x1 + 1 + 1e-9; x += step)
        for (let z = g.z0 - 1; z <= g.z1 + 1 + 1e-9; z += step) {
          // (what bears him: the highest thing under his whole footprint, 0.35 m round him; lower, he would stand inside a stone. Beside a taller
          // stone he is moved off its side first, so the strip along it and the corners between two are tried with his body against them)
          const beside = [x, z];
          for (let n = 0; n < 4; n++) for (const b of tall) {
            const own = sim.physics.groundHeight(beside[0], beside[1]).y;
            if (b.max.y <= own + 0.03) continue;
            const [qx, qz] = [Math.max(b.min.x, Math.min(b.max.x, beside[0])), Math.max(b.min.z, Math.min(b.max.z, beside[1]))], d = Math.hypot(beside[0] - qx, beside[1] - qz);
            if (d > 1e-6 && d < R) { beside[0] = qx + ((beside[0] - qx) * R) / d; beside[1] = qz + ((beside[1] - qz) * R) / d; }
          }
          let top = -Infinity;
          for (let a = 0; a < 16; a++) for (const m of [0, 0.17, 0.34]) top = Math.max(top, sim.physics.groundHeight(beside[0] + Math.cos((a * Math.PI) / 8) * m, beside[1] + Math.sin((a * Math.PI) / 8) * m).y);
          if (top < UP) continue;
          for (const over of [0.02, 1.2]) {
            spots++;
            back.length = 0;
            // (put there directly, out of the air over the yard: `respawn` would first look for a place off the stone itself, and move him)
            p.respawn({ x: 48, y: 12, z: -178 }, sim.context(emptyInput(), FIXED_DT));
            for (let i = 0; i < 3; i++) sim.step(emptyInput(), FIXED_DT);
            Object.assign(p.pos, { x: beside[0], y: top + over, z: beside[1] });
            Object.assign(p.vel, { x: 0, y: 0, z: 0 });
            // (how high an edge he may grab counts from the last ground he stood on: here from where he starts, or a hang up there would be missed)
            (p.body as unknown as { kickBaseY: number }).kickBaseY = top + over;
            back.length = 0;
            let [still, k, held] = [0, 0, ''];
            for (; k < 300; k++) {
              last = { ...p.pos };
              sim.step(emptyInput(), FIXED_DT);
              if (back.length || p.pos.y < UP) break;
              const hang = p.body.mode === 'ledgeHang';
              still = p.body.grounded || hang ? still + 1 : 0;
              if (still >= (hang ? 3 : 30)) { held = hang ? 'hangs' : 'rests'; break; }
            }
            longest = Math.max(longest, k * FIXED_DT);
            const at = `${over > 1 ? 'dropped' : 'set down'} at (${beside[0].toFixed(2)}, ${top.toFixed(2)}, ${beside[1].toFixed(2)})`;
            if (held) faults.push(`${at}: ${held} at (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)})`);
            else if (k >= 300) faults.push(`${at}: still up there after 5 s`);
            if (back.length) {
              returns++;
              where.push(`${over > 1 ? 'd' : 's'}(${beside[0].toFixed(2)}, ${top.toFixed(2)}, ${beside[1].toFixed(2)}) stuck at (${last.x.toFixed(2)}, ${last.y.toFixed(2)}, ${last.z.toFixed(2)})`);
              ends.push(`(${back[0].x.toFixed(0)}, ${back[0].z.toFixed(0)})`);
              // (the fort's side of the toll gate is west of it; the stream's far side of the water gate is north)
              // (on the middle line itself he has come from neither)
              const [was, now, mid] = g.name.startsWith('the toll') ? [beside[0], back[0].x, (g.x0 + g.x1) / 2] : [beside[1], back[0].z, (g.z0 + g.z1) / 2];
              const far = Math.abs(was - mid) > R && was > mid !== now > mid;
              if (far) faults.push(`${at}: put back on the far side, (${back[0].x.toFixed(1)}, ${back[0].z.toFixed(1)})`);
            }
          }
        }
      console.log(`GATE ROCK seed ${seed}, ${g.name}: ${spots} tries, ${faults.length} faults, ${returns} put back at ${[...new Set(ends)].slice(0, 5).join(' ')}, off it within ${longest.toFixed(1)} s${faults.length ? `; first: ${faults.slice(0, 6).join(' | ')}` : ''}`);
      if (where.length) console.log(`GATE ROCK put back from: ${where.join(' | ')}`);
      expect(spots).toBeGreaterThan(GATES.includes(g) ? 1500 : 600);
      expect(returns, 'the game had to put him back (the Captain: none)').toBe(0);
      expect(faults).toEqual([]);
    }, T);

    // (the shared test, `realTries.testkit.ts`: dropped with speed too, and with every move he has left; a single tick on his feet up there is a fault)
    it.each(GATES)('$name: the shared drops, from the fort’s side', (g) => {
      const sim = new Sim(level), { p } = realPlayer(sim);
      const caps = level.solids.filter((q) => q.tag === 'ledge-cap' && q.box.min.x >= g.x0 - 0.01 && q.box.max.x <= g.x1 + 0.01 && q.box.min.z >= g.z0 - 0.01 && q.box.max.z <= g.z1 + 0.01 && !afterLate(level).has(q.id)).map((q) => q.box);
      expect(caps).toHaveLength(12);
      const from = { x: 28, y: sim.physics.groundHeight(28, -145).y, z: -145 };
      // (the way out of the fort is open once the keeper has fallen: only beyond the King's seal, north, may the game never put him)
      const r = capDrops(sim, p, caps, 4, (q) => q.y > UP, { grid: 1.2, back: { from, ok: (q) => q.z < -112 && q.z > -262 && q.y < UP } });
      const share = Math.max(...r.pieces.map((q) => q.returns / Math.max(1, q.drops)));
      console.log(`GATE DROPS seed ${seed}, ${g.name}: ${r.drops} drops (${r.unplaced} with no clear start), ${r.touched} touched, ${r.moves} moves, ${r.doubles} double jumps; ${r.footholds.length} footholds, ${r.rescued} put back at ${[...r.backAt].slice(0, 5).map(([k, n]) => `${k} x ${n}`).join(', ') || 'nowhere'} (${(share * 100).toFixed(1)} % at most on one stone, stuck ${(r.longest * FIXED_DT).toFixed(1)} s at most); highest ${r.highest.toFixed(1)}, rests at y ${r.rest.y.toFixed(1)}${r.faults.length ? `; ${r.faults.length} faults, first: ${r.faults.slice(0, 5).join(' | ')}` : ''}`);
      expect(r.faults).toEqual([]);
      expect(r.touched / r.drops).toBeGreaterThan(0.8);
    }, T);
  });
