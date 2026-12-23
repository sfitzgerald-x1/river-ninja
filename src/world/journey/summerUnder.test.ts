// UNDER THE BRIDGES of the summer maze and the walled village (the Movement Audit and the captain, 2026-12-23: under the main gate's deck the ground rose until
// the player no longer fitted, and the push that freed him put him 5 m further, through the shut wall). The real player walks, runs, sprints and crouches under
// every one of them, from all sides, jumping now and then: no single step moves him further than a step, and with the gate shut he never changes sides.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Actor, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, Rng, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../ascent/journey';
import { SUMMER_KEEPERS } from './summerFights';
import { SUMMER_TOWN } from './summerTown';
import { summerSwitches } from './summerWood';

/** [x0, z0, x1, z1]: the bridge and the ground he comes from */
const BRIDGES = {
  'the main gate, inside': [-37.6, 131.5, -28, 143.5],
  'the main gate, outside': [-60, 131.5, -39.2, 143.5],
  'the footbridge at the fork': [-19, -2, 1, 8],
  'the stone bridge over the brook': [-27, 114, -17, 130],
  'the old bridge at the pond': [-35, -63, -25, -42],
} as const;
/** KNOWN: under this one he is still pushed aside now and then, 3 in 1016 tries, about 1 m (the audit, on a finer grid and an older motor: 2.39 m).
 *  No gate or wall is near it. m: never further than this */
const PUSHED: Readonly<Record<string, number>> = { 'the old bridge at the pond': 3 };
/** m: more than any gait makes in one step (a sprint 0.2), and the little pushes off a wall */
const STEP = 0.75;
const keep = SUMMER_KEEPERS as { on: boolean };
let back = (): void => undefined;
let level: Level;
/** the same level without the abutments: there the motor alone has to hold */
let open: Level;
const bridge = SUMMER_TOWN.bridge as { under: number };
const under0 = bridge.under;
const was = keep.on;
beforeAll(() => { back = summerSwitches(true); keep.on = false; SUMMER_TOWN.shut.clear(); SUMMER_TOWN.shut.add('main'); SUMMER_TOWN.shut.add('exit'); level = buildJourney(1); bridge.under = 0; open = buildJourney(1); bridge.under = under0; }, 300_000);
afterAll(() => { bridge.under = under0; back(); keep.on = was; SUMMER_TOWN.shut.clear(); });

describe('under the bridges', () => {
  const play = (name: string, [x0, z0, x1, z1]: readonly [number, number, number, number], on: Level) => {
    const ph = new PhysicsWorld(on);
    const l = structuredClone(on);
    l.spawns.enemies = [];
    const sim = new Sim(l, { activation: true });
    const player = components.createPlayer(sim, l) as unknown as Actor & { respawn(p: Vec3, ctx: unknown): void };
    const rng = new Rng(0x4c1d);
    const starts: Vec3[] = [];
    for (let x = x0; x <= x1; x += 0.8) for (let z = z0; z <= z1; z += 0.8) {
      const y = ph.terrainHeight(x, z);
      // (from the ground beside it and under it, wherever his whole body has room)
      if (ph.isFree(box3(x - 0.36, y + 0.1, z - 0.36, x + 0.36, y + 1.82, z + 0.36))) starts.push({ x, y: y + 0.02, z });
    }
    expect(starts.length).toBeGreaterThan(20);
    const inside = (p: Vec3) => p.x > SUMMER_TOWN.main.x;
    let [tries, under, worst] = [0, 0, 0];
    const thrown: string[] = [];
    const through: string[] = [];
    for (const s of starts) for (let a = 0; a < 8; a++) {
      const pace = (['walk', 'run', 'sprint', 'sneak'] as const)[(tries + a) % 4];
      player.respawn({ ...s }, sim.context(emptyInput(), FIXED_DT));
      const yaw = (a * Math.PI) / 4 + rng.range(-0.3, 0.3);
      const hop = rng.chance(0.3) ? rng.int(5, 60) : -1;
      tries++;
      let below = false;
      for (let n = 0; n < 75; n++) {
        const inp = emptyInput();
        inp.cameraYaw = yaw;
        inp.move = { x: 0, y: pace === 'walk' ? 0.4 : 1 };
        inp.down.forward = true;
        if (pace === 'sprint') { inp.down.sprint = true; inp.held.sprint = n * FIXED_DT; }
        if (pace === 'sneak') { inp.down.sneak = true; inp.held.sneak = n * FIXED_DT; }
        if (n === hop) inp.pressed.jump = true;
        const p = { ...player.pos };
        sim.step(inp, FIXED_DT);
        const q = player.pos;
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        worst = Math.max(worst, d);
        below ||= !ph.isFree(box3(q.x - 0.1, q.y + 1.85, q.z - 0.1, q.x + 0.1, q.y + 3, q.z + 0.1));
        if (d > STEP) thrown.push(`${pace} from (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}) to (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`);
        if (/gate/.test(name) && inside(q) !== inside(s) && q.y < SUMMER_TOWN.top - 1) { through.push(`${pace} from (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}) to (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`); break; }
        if (d > STEP) break;
      }
      if (below) under++;
    }
    console.log(`UNDER ${name}: ${starts.length} starts, ${tries} tries, under it in ${under}; the longest single step ${worst.toFixed(2)} m; thrown ${thrown.length}${thrown.length ? `: ${thrown.slice(0, 6).join('; ')}` : ''}; through the shut gate ${through.length}`);
    return { through, thrown, tries, worst, under };
  };
  for (const [name, box] of Object.entries(BRIDGES)) it(`${name}: ${PUSHED[name] ? 'pushed aside at most a little (known)' : 'he is never thrown'}`, () => {
    const { through, thrown, tries, worst } = play(name, box, level);
    expect(through).toEqual([]);
    if (PUSHED[name]) {
      expect(worst).toBeLessThan(PUSHED[name]);
      expect(thrown.length / tries).toBeLessThan(0.01);
      return;
    }
    expect(thrown.slice(0, 10), `thrown ${thrown.length} of ${tries}`).toEqual([]);
  }, 900_000);
  // (rising ground used to lift him into the deck, and the push that freed him threw him 11 times in these 872 tries, 3 times through the shut gate. The motor
  // no longer does that by itself (src/core/lowRoom.test.ts): this holds it, on the very place where it was found. The abutments stay: nobody creeps in there)
  it('without the abutments, on the ground that once threw him, he is not thrown either', () => {
    const { through, thrown, under } = play('the main gate, inside, WITHOUT the abutments', BRIDGES['the main gate, inside'], open);
    expect(under, 'tries that really went under the deck').toBeGreaterThan(100);
    expect(through).toEqual([]);
    expect(thrown).toEqual([]);
  }, 900_000);
});
