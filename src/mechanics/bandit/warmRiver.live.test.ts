// Nightly companion to warmRiver.test.ts: compare the live King in his real journey, not just planner calls.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent';
import { RIVER_NEAR } from './common';
import type { GroundPlanner } from './groundPath';
import { isKing } from './king';

const SECONDS = 40;
const FIELDS = ['y', 'off', 'state', 'top', 'eKnown', 'eOk'] as const;
const PLANNERS = ['planner', 'henchPlanner'] as const;
type Store = Record<(typeof FIELDS)[number], Float32Array | Uint8Array>;
type KingWarm = Record<(typeof PLANNERS)[number], GroundPlanner | null> & { warmed: boolean };
type PlannerBuffers = { nearBuf: { segs: Int32Array; n: number } | null; cellBuf: { segs: Int32Array } | null };
const buffersOf = (p: GroundPlanner) => p as unknown as PlannerBuffers;
const storeOf = (p: GroundPlanner) => (p as unknown as { store: Store }).store;
// Vitest runs this in Node; the game's browser tsconfig does not include Node types.
interface ByteView extends Uint8Array { equals(other: Uint8Array): boolean }
const { Buffer } = globalThis as typeof globalThis & {
  Buffer: { from(buffer: ArrayBufferLike, offset: number, length: number): ByteView };
};
const bytes = (a: Float32Array | Uint8Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

function journeyRun(level: Level, narrowing: boolean) {
  RIVER_NEAR.on = narrowing;
  const sim = new Sim(level, { activation: true });
  const player = components.createPlayer(sim, level) as unknown as { health: { invuln: number } };
  components.spawnEnemies(sim, level);
  const king = sim.actors.find(isKing);
  if (!king) throw new Error('the real journey must spawn a Bandit King');
  return {
    warm: king as unknown as KingWarm,
    step() {
      RIVER_NEAR.on = narrowing;
      player.health.invuln = 5;
      sim.step(emptyInput(), FIXED_DT);
      return king.currentState();
    },
  };
}

describe('live Bandit King planner warm with river-near', () => {
  for (const seed of [1, 2, 3]) {
    it(`journey seed ${seed}: both grids match every tick for ${SECONDS} s with and without narrowing`, { timeout: 600_000 }, () => {
      const level = buildJourney(seed);
      const steps = Math.round(SECONDS / FIXED_DT);
      const was = RIVER_NEAR.on;
      try {
        // One built level, but each run has its own Sim, PhysicsWorld, actors and planner stores.
        const off = journeyRun(level, false);
        const on = journeyRun(level, true);
        const samples = { planner: 0, henchPlanner: 0 };
        const changedOn = { planner: 0, henchPlanner: 0 };
        const originalBuffers = new Map<string, [Int32Array, Int32Array]>();
        for (let tick = 1; tick <= steps; tick++) {
          const offState = off.step();
          const onState = on.step();
          if (offState !== 'dormant' || onState !== 'dormant') {
            throw new Error(`tick ${tick}: expected a dormant King at the journey spawn (off: ${offState}; on: ${onState})`);
          }
          for (const name of PLANNERS) {
            const a = off.warm[name];
            const b = on.warm[name];
            if (!a && !b) continue;
            if (!a || !b) throw new Error(`tick ${tick}, ${name}: planner created on only one run`);
            const sa = storeOf(a);
            const sb = storeOf(b);
            if (sa === sb) throw new Error(`tick ${tick}, ${name}: runs share a planner store`);
            // Native byte comparisons preserve every bit, including Float32 representations. No copies or hashes.
            for (const key of FIELDS) {
              if (!bytes(sa[key]).equals(bytes(sb[key]))) throw new Error(`tick ${tick}, ${name}.${key}: grid differs with narrowing`);
            }
            const sampled = b.stats().sampled;
            if (a.stats().sampled !== sampled) throw new Error(`tick ${tick}, ${name}: sampled different numbers of cells`);
            if (sampled !== samples[name]) changedOn[name]++;
            samples[name] = sampled;

            const disabled = buffersOf(a);
            const { nearBuf, cellBuf } = buffersOf(b);
            if (disabled.nearBuf || disabled.cellBuf) throw new Error(`tick ${tick}, ${name}: narrowing used in the off run`);
            if (!nearBuf || !cellBuf) continue; // hench planner exists before its first warm call
            const old = originalBuffers.get(name);
            if (!old) originalBuffers.set(name, [nearBuf.segs, cellBuf.segs]);
            else if (old[0] !== nearBuf.segs || old[1] !== cellBuf.segs) {
              throw new Error(`tick ${tick}, ${name}: a river buffer was replaced`);
            }
          }
        }
        expect(off.warm.warmed && on.warm.warmed, 'both live warm-ups completed').toBe(true);
        for (const name of PLANNERS) {
          expect(changedOn[name], `${name} warmed over many ticks`).toBeGreaterThan(30);
          const near = buffersOf(on.warm[name]!).nearBuf!;
          expect(near.n, `${name}: narrowing kept river segments`).toBeGreaterThan(0);
          expect(near.n, `${name}: narrowing left out river segments`).toBeLessThan(near.segs.length);
          expect(originalBuffers.has(name), `${name}: both buffers were present`).toBe(true);
        }
        console.log(`[warm river live] journey seed ${seed}: ${steps} ticks compared, ${changedOn.planner} King and ${changedOn.henchPlanner} hench planner sampling ticks`);
      } finally {
        RIVER_NEAR.on = was;
      }
    });
  }
});
