// Review of flow A, B2.6: the sheer fort towers (no vine) must stay out of reach. The reviewer's two exact repros
// (60 Hz, zero-based ticks) on the world's geometry (origin/rn/world @ ab9f919, via buildRiverValley) plus a search
// around them (± 6 ticks on every press, ± 0.3 rad). VALLEY-FIX: the river valley is gone from the game — each tower
// stands on a FROZEN crop of it (fixtures/, bit-identical physics inside the crop).
import { describe, expect, it } from 'vitest';
import type { Action, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { thawLevel } from '../shared/testing/frozenLevel';
import { VALLEY_HERON } from './fixtures/valleyHeron';
import { VALLEY_KEEP } from './fixtures/valleyKeep';
import { inp } from './testkit';
import { createPlayer } from './index';

interface Repro {
  name: string;
  start: { x: number; y: number; z: number };
  yaw: number;
  jumps: number[];
  dash: number;
  /** [from, to] ticks with yaw + yawOff. */
  turn: [number, number, number];
  /** The tower top the exploit stood on (feet y). */
  top: number;
  /** The frozen crop it stands on. */
  fixture: string;
}
const REPROS: Repro[] = [
  { name: 'Upper Keep tower (14 m)', start: { x: 32, y: 42, z: 222.75 }, yaw: Math.PI / 2, jumps: [82, 105, 160, 183], dash: 123, turn: [82, 109, -0.4], top: 56.01, fixture: VALLEY_KEEP },
  { name: 'Heron tower (12 m)', start: { x: 96.75, y: 20, z: 75 }, yaw: 0, jumps: [77, 100, 155, 178], dash: 118, turn: [77, 104, 0.6], top: 32.001, fixture: VALLEY_HERON },
];

const levels = new Map<string, Level>();
const valley = (r: Repro): Level => {
  let l = levels.get(r.fixture);
  if (!l) levels.set(r.fixture, (l = thawLevel(r.fixture)));
  return l;
};

/** The repro's tower (a sheer plaster face whose top is the exploit's top) stands within 14 m of the start. */
function geometryPresent(r: Repro): boolean {
  const l = valley(r);
  // a tall solid within 8 m ahead whose top is near the exploit's top
  return l.solids.some((s) => !s.climbable && Math.abs(s.box.max.y - r.top) < 1.2 && Math.hypot(Math.max(s.box.min.x - r.start.x, 0, r.start.x - s.box.max.x), Math.max(s.box.min.z - r.start.z, 0, r.start.z - s.box.max.z)) < 14);
}

/**
 * Run the sequence with tick offsets; true when the player ends standing on (or above) the tower top WITHOUT having
 * climbed — the world (v2.2) put a vine strand between the two plaster pieces of each repro face, and climbing it is
 * the intended way up (`viaVine` counts those).
 */
let viaVine = 0;
function runRepro(r: Repro, off: number[] = [0, 0, 0, 0, 0], yawOff = 0, hold = 8): boolean {
  let climbed = false;
  const sim = new Sim(valley(r));
  const p = createPlayer({ spawn: { ...r.start }, yaw: r.yaw });
  sim.add(p);
  const jumps = r.jumps.map((t, i) => t + off[i]);
  const dash = r.dash + off[4];
  for (let i = 0; i < 360; i++) {
    const down: Action[] = ['forward', 'sprint'];
    const pressed: Action[] = [];
    if (jumps.includes(i)) pressed.push('jump');
    if (jumps.some((t) => i >= t && i < t + hold)) down.push('jump');
    if (i === dash) {
      pressed.push('dodge');
      down.push('dodge');
    }
    const yaw = r.yaw + (i >= r.turn[0] && i <= r.turn[1] ? r.turn[2] : 0) + yawOff;
    sim.step(inp({ down, pressed, yaw }), FIXED_DT);
    if (p.motor.mode === 'climb') climbed = true;
    if (p.motor.grounded && p.pos.y >= r.top - 0.3) {
      if (climbed) viaVine++;
      return !climbed;
    }
  }
  return false;
}

describe('sheer towers stay out of reach (review B2.6)', () => {
  for (const r of REPROS) {
    const present = geometryPresent(r);
    it.skipIf(!present)(`${r.name}: the reviewer's exact sequence does not top it (tap and held Space)`, () => {
      expect(runRepro(r, undefined, 0, 1)).toBe(false);
      expect(runRepro(r, undefined, 0, 8)).toBe(false);
    });
    it.skipIf(!present)(`${r.name}: a search around it (± 6 ticks on each press, ± 0.3 rad) never tops it`, () => {
      const rng = new Rng(7);
      let tops = 0;
      for (let n = 0; n < 120; n++) {
        const off = [0, 1, 2, 3, 4].map(() => Math.round(rng.range(-6, 6)));
        if (runRepro(r, off, rng.range(-0.3, 0.3), n % 2 ? 1 : 8)) tops++;
      }
      console.info(`${r.name}: 120 perturbed runs — ${tops} topped without climbing, ${viaVine} reached the top by climbing the vine strand`);
      viaVine = 0;
      expect(tops).toBe(0);
    }, 300_000);
    it(`${r.name}: the tower stands in its frozen crop`, () => expect(present).toBe(true));
  }
});
