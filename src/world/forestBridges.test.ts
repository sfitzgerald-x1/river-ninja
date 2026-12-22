// THE VALLEY's BRIDGES (`forestBridges.ts`), seeds 1–12 with `JOURNEY_LONG=1`, else seed 1. Per bridge:
//  - the shared bridge rule (`bridgeProblems`: the whole water spanned, dry bearing at both ends, a bank within a step);
//  - the REAL player runs across it both ways, down the middle and along each edge, at a sprint: he arrives, never leaves the
//    boards, is never stopped and never drops into the water;
//  - in the water under and beside it he can wade out on either bank;
//  - under a deck too low to walk under there is no place to be caught: whatever he does against it from the water, he wades out after;
//  - the hunters can come for him on every part of a deck in their hunt, and wherever beside it they could without it.
import { describe, expect, it } from 'vitest';
import type { Action, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { huntArrivalExists } from '../mechanics/phantom/phantom';
import { createPlayer } from '../mechanics/player';
import { inp } from '../mechanics/player/testkit';
import { buildJourney } from './ascent/journey';
import { bridgeProblems } from './ascent/validate';
import { addForestBridges, BANK_STEP, FOREST_BRIDGES, FOREST_BRIDGES_OF } from './forestBridges';
import { FOREST_GROUND_ON } from './forestGround';
import { longForm } from './journey/mode';
import { VALLEY_GORGE } from './valleyGorge';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];

/** the valley with its bridges: the finished level's own once the build calls them, else built here on the old floor without
 *  the spur (the new valley's lower ground) */
function valley(seed: number): Level {
  const L = buildJourney(seed);
  if (FOREST_BRIDGES_OF.has(L)) return L;
  FOREST_GROUND_ON.on = false;
  try {
    const M = buildJourney(seed);
    M.solids = M.solids.filter((s) => s.tag !== 'spur-slit' && s.tag !== 'stepping-stone' && s.tag !== 'stream-stone');
    addForestBridges(M);
    return M;
  } finally {
    FOREST_GROUND_ON.on = true;
  }
}

describe("the valley's bridges", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, { timeout: 1_200_000 }, () => {
      const L = valley(seed);
      const hunters = L.spawns.enemies;
      const H: Level = { ...L, spawns: { ...L.spawns, enemies: hunters } };
      L.spawns = { ...L.spawns, enemies: [] };
      const phys = new PhysicsWorld(L);
      const built = FOREST_BRIDGES_OF.get(L)!;
      // (with the gorge, the upper crossing is the broken bridge: `brokenBridge.test.ts`)
      expect(built.map((b) => b.id)).toEqual(FOREST_BRIDGES.filter((b) => !VALLEY_GORGE.on || b.z < VALLEY_GORGE.z0).map((b) => b.id));
      const bad: string[] = [];
      const rule = bridgeProblems(L, phys).filter((m) => built.some((b) => m.startsWith(`bridge deck ${b.solid} `)));
      bad.push(...rule);
      const sim = new Sim(L);
      const p = createPlayer({ spawn: { x: 0, y: 100, z: 0 }, yaw: 0, maxHp: 999 });
      sim.add(p);
      const put = (x: number, z: number) => {
        p.respawn({ x, y: sim.physics.groundHeight(x, z).y + 0.02, z }, sim.context(emptyInput(), FIXED_DT));
        for (let k = 0; k < 6; k++) sim.step(emptyInput(), FIXED_DT);
      };
      for (const b of built) {
        const { min, max } = b.box;
        // (u: along the deck; v: across it; `face`: the yaw along it, up or down)
        const turned = FOREST_BRIDGES.find((q) => q.id === b.id)!.along === 'z';
        const at = (u: number, v: number): [number, number] => (turned ? [v, u] : [u, v]);
        const [u0, u1, v0, v1] = turned ? [min.z, max.z, min.x, max.x] : [min.x, max.x, min.z, max.z];
        const face = (dir: number) => (turned ? (dir > 0 ? 0 : Math.PI) : (dir * Math.PI) / 2);
        const pu = () => (turned ? p.pos.z : p.pos.x);
        const where = () => `(${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`;
        const banks = [u0 - 0.3, u1 + 0.3].map((u) => phys.terrainHeight(...at(u, (v0 + v1) / 2)));
        const step = Math.max(...banks.map((q) => max.y - q));
        if (step > BANK_STEP) bad.push(`${b.id}: ${step.toFixed(2)} m down to a bank`);
        const times: string[] = [];
        for (const dir of [1, -1])
          for (const v of [(v0 + v1) / 2, v0 + 0.5, v1 - 0.5]) {
            const from = dir > 0 ? u0 - 2.5 : u1 + 2.5;
            const to = dir > 0 ? u1 + 2 : u0 - 2;
            put(...at(from, v));
            let slow = 0;
            let wet = false;
            let k = 0;
            for (; k < 600 && (to - pu()) * dir > 0; k++) {
              sim.step(inp({ yaw: face(dir), down: ['forward', 'sprint'] as Action[] }), FIXED_DT);
              if (k > 40 && Math.abs(turned ? p.vel.z : p.vel.x) < 6) slow++;
              if (pu() > u0 + 0.4 && pu() < u1 - 0.4 && p.pos.y < max.y - 0.1) wet = true;
            }
            if (k >= 600 || slow || wet) bad.push(`${b.id}: the run ${dir > 0 ? 'up' : 'down'} ${turned ? 'z along x' : 'x along z'} ${v}: ${k >= 600 ? `stopped at ${where()}` : wet ? 'left the boards' : `slowed for ${slow} ticks`}`);
            times.push((k * FIXED_DT).toFixed(1));
          }
        // (out of the water: from midstream under the deck and 4 m either side of it, to each bank)
        const mid = (u0 + u1) / 2;
        const dry = () => p.motor.grounded && !phys.waterAt(p.pos.x, p.pos.z);
        const wadesOut = (dir: number) => {
          let k = 0;
          for (; k < 900 && !dry(); k++) sim.step(inp({ yaw: face(dir), down: ['forward'] as Action[] }), FIXED_DT);
          return k < 900;
        };
        const [cx, cz] = at(mid, (v0 + v1) / 2);
        const headroom = min.y - phys.terrainHeight(cx, cz);
        for (const v of [v0 - 4, (v0 + v1) / 2, v1 + 4])
          for (const dir of [1, -1]) {
            const under = v > v0 && v < v1;
            if (under && headroom < 1.85) continue;
            const [x, z] = at(mid, v);
            put(x, z);
            if (under) p.respawn({ x, y: phys.terrainHeight(x, z) + 0.02, z }, sim.context(emptyInput(), FIXED_DT));
            if (!wadesOut(dir)) bad.push(`${b.id}: from the water at ${turned ? 'x' : 'z'} ${v} he does not get out ${dir > 0 ? 'up' : 'down'} ${turned ? 'z' : 'x'} (at ${where()})`);
          }
        // (a low deck: at it from the water, both sides, over the water's whole width, by every way of getting under or into it)
        let pushed = 0;
        if (headroom < 1.85) {
          const every = (k: number, n: number, a: Action): Action[] => (k % n === 0 ? [a] : []);
          const ways: Record<string, (k: number) => { down: Action[]; pressed: Action[] }> = {
            walk: () => ({ down: ['forward'], pressed: [] }),
            sneak: () => ({ down: ['forward', 'sneak'], pressed: [] }),
            'sprint and slide': (k) => ({ down: k > 20 ? ['forward', 'sprint', 'sneak'] : ['forward', 'sprint'], pressed: k === 21 ? ['sneak'] : [] }),
            roll: (k) => ({ down: ['forward'], pressed: every(k, 30, 'dodge') }),
            jumps: (k) => ({ down: ['forward', 'jump'], pressed: every(k, 26, 'jump') }),
          };
          for (const side of [1, -1])
            for (let du = -3; du <= 3; du += 0.5) {
              const [x, z] = at(mid + du, side > 0 ? v0 - 2.5 : v1 + 2.5);
              if (!phys.waterAt(x, z)) continue;
              for (const [name, way] of Object.entries(ways)) {
                put(x, z);
                for (let k = 0; k < 120; k++) sim.step(inp({ yaw: turned ? (side * Math.PI) / 2 : side > 0 ? 0 : Math.PI, ...way(k) }), FIXED_DT);
                pushed++;
                // (some ways carry him on past it, as far as the river: only what happens at the bridge counts)
                if (Math.abs((turned ? p.pos.x : p.pos.z) - (v0 + v1) / 2) > 5) continue;
                const got = where();
                const [ox, oy, oz] = [p.pos.x, p.pos.y, p.pos.z];
                const caught = [1, -1].filter((dir) => {
                  p.respawn({ x: ox, y: oy, z: oz }, sim.context(emptyInput(), FIXED_DT));
                  return !wadesOut(dir);
                });
                if (caught.length === 2) bad.push(`${b.id}: ${name} at it from the water ends caught at ${got}`);
              }
            }
        }
        // THE HUNTERS, on it and beside it
        let cells = 0;
        let lost = 0;
        if (turned && huntArrivalExists(H, { x: cx, y: max.y, z: cz })) {
          const without: Level = { ...H, solids: H.solids.filter((s) => s.id !== b.solid) };
          const open = new PhysicsWorld(without);
          for (let u = u0 - 3; u <= u1 + 3; u += 0.5)
            for (let v = v0 - 3; v <= v1 + 3; v += 0.5) {
              const [x, z] = at(u, v);
              const on = u >= u0 && u <= u1 && v >= v0 && v <= v1;
              const y = on ? max.y : phys.groundHeight(x, z).y;
              if (!on && !huntArrivalExists(without, { x, y: open.groundHeight(x, z).y, z })) continue;
              cells++;
              if (huntArrivalExists(H, { x, y, z })) continue;
              lost++;
              bad.push(`${b.id}: no hunter can come for him at (${x}, ${y.toFixed(1)}, ${z})${on ? ', on the deck' : ''}`);
            }
        } else if (turned) bad.push(`${b.id}: no hunter can come for him on its middle`);
        const w = phys.waterAt(cx, cz);
        console.log(`BRIDGE seed ${seed} ${b.id}: x ${min.x} … ${max.x}, z ${min.z} … ${max.z}, top ${max.y.toFixed(2)} over water at ${w?.surfaceY.toFixed(2)} (${w?.depth.toFixed(2)} m deep), ${headroom.toFixed(2)} m from bed to boards; ${pushed} pushes at it from the water; hunters: ${cells - lost}/${cells} places; banks ${banks.map((q) => q.toFixed(2)).join(' / ')}; crossings ${times.join(', ')} s; faults ${bad.length}${bad.length ? ': ' + bad.join('; ') : ''}`);
      }
      expect(bad.slice(0, 20)).toEqual([]);
    });
});
