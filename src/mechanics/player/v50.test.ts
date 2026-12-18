// M-WATER (user, 18:09: "when you transition from pond to river near the waterfall you always lose your footing … make
// sure all water is smooth for when running on it"): the water run follows what a natural river has — a surface step
// between two water records (or along a riffle) up to ± LOCAL.waterRunStep, without a stop or an airborne tick; lips and
// stones just under the surface; record → record; a small cascade; entry from a bank at an angle.
import { describe, expect, it } from 'vitest';
import type { Level, River, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { MOVE } from '../shared/tuning';
import { inp, rig, type Rig } from './testkit';

/** A level: dry banks at y `bank` for z < 0 and beyond `far`, a 2 m-deep river bed between, the rivers given. */
const water = (rivers: River[], opts: { bank?: number; far?: number; bed?: (x: number, z: number) => number; solids?: Solid[] } = {}) => (l: Level) => {
  const bank = opts.bank ?? 0.3;
  const far = opts.far ?? 60;
  l.terrain = terrainFromFn(-40, -40, 0.25, 321, 561, (x, z) => (z < 0 || z > far ? bank : (opts.bed?.(x, z) ?? -2)));
  l.rivers = rivers;
  l.zones = [];
  l.solids = opts.solids ?? [];
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
/** A water record covering exactly the band z0…z1 (a river running ALONG x, so its round end caps are out of the way),
 *  surface `s`. */
const band = (z0: number, z1: number, s: number): River => ({ points: [{ x: -40, y: (z0 + z1) / 2 }, { x: 40, y: (z0 + z1) / 2 }], widths: [z1 - z0, z1 - z0], surfaceY: [s, s], flow: 0 });
/** A sloping record (a riffle) from z0 (surface s0) to z1 (s1), along z, wide; its caps are covered by its neighbours. */
const reach = (z0: number, z1: number, s0: number, s1: number, w = 30): River => ({ points: [{ x: 0, y: z0 }, { x: 0, y: z1 }], widths: [w, w], surfaceY: [s0, s1], flow: 0 });

/** Sprint from the bank (z −6) along +z (yaw / start offset optional); returns the run's record. */
function run(level: (l: Level) => void, o: { yaw?: number; x?: number; z?: number; ticks?: number } = {}) {
  const yaw = o.yaw ?? 0;
  const r: Rig = rig({ x: o.x ?? 0, y: 0.3, z: o.z ?? -6 }, { yaw, level });
  let entered = -1;
  let entrySpeed = 0;
  let minSpeed = Infinity;
  const modes: string[] = [];
  let exited = -1;
  let exitZ = Infinity;
  for (let t = 0; t < (o.ticks ?? 140); t++) {
    r.step({ yaw, down: ['forward', 'sprint'] });
    const m = r.p.body;
    if (entered < 0 && m.skimming) {
      entered = t;
      entrySpeed = Math.hypot(r.p.vel.x, r.p.vel.z);
    }
    if (entered >= 0 && exited < 0) {
      if (!m.skimming) {
        exited = t;
        exitZ = r.p.pos.z;
        modes.push(`${m.mode}${m.grounded ? 'G' : ''}@t${t} y${r.p.pos.y.toFixed(2)} z${r.p.pos.z.toFixed(2)}`);
      } else if (r.p.pos.z < 12) minSpeed = Math.min(minSpeed, Math.hypot(r.p.vel.x, r.p.vel.z));
    }
  }
  return { r, entered, exited, exitZ, entrySpeed, minSpeed, exit: modes[0] ?? 'still running', z: r.p.pos.z };
}

describe('M-WATER (i): a surface step between two water records', () => {
  for (const step of [0.04, 0.08, 0.12, 0.15, -0.04, -0.08, -0.12, -0.15])
    it(`a ${step > 0 ? 'step UP' : 'step DOWN'} of ${Math.abs(step)} m at z 6: the run carries on (no stop, no airborne tick)`, () => {
      // (the second record listed first: waterAt takes the first record covering a point, as the ascent's ribbon did)
      const o = run(water([band(6, 60, step), band(-0.5, 6, 0)]));
      expect(o.entered).toBeGreaterThanOrEqual(0);
      expect(o.exitZ, o.exit).toBeGreaterThan(12); // (the run went on well past the step: only its own budget ends it)
      expect(o.minSpeed).toBeGreaterThan(0.8 * o.entrySpeed);
    });
  it('a riffle: the surface falls 0.15 m over 1 m, then flat — followed', () => {
    const o = run(water([band(-0.5, 6, 0), band(7, 60, -0.15), reach(6, 7, 0, -0.15, 30)]));
    expect(o.exitZ, o.exit).toBeGreaterThan(12);
  });
});

describe('M-WATER (ii): lips and stones just under the surface', () => {
  it('a terrain ridge 0.05 m under the surface across the path: run over it', () => {
    const o = run(water([band(-0.5, 60, 0)], { bed: (_x, z) => (z > 5 && z < 6 ? -0.05 : -2) }));
    expect(o.exitZ, o.exit).toBeGreaterThan(12);
  });
  it('a stone whose top is 0.1 m under the surface in the path: run over it', () => {
    const o = run(water([band(-0.5, 60, 0)], { solids: [{ id: 501, box: box3(-1, -2, 5, 1, -0.1, 6), material: 'stone', tag: 'rock' }] }));
    expect(o.exitZ, o.exit).toBeGreaterThan(12);
  });
});

describe('M-WATER (iii): a small cascade into a lower pool', () => {
  for (const drop of [0.3, 0.6])
    it(`a ${drop} m drop at z 6: airborne at the drop, the run resumes on the lower water with its budget`, () => {
      const r = rig({ x: 0, y: 0.3, z: -6 }, { yaw: 0, level: water([band(-0.5, 6, 0), band(6, 60, -drop)]) });
      let before = false;
      let after = false;
      let swamBefore12 = false;
      for (let t = 0; t < 140; t++) {
        r.step({ yaw: 0, down: ['forward', 'sprint'] });
        const m = r.p.body;
        if (m.skimming && r.p.pos.z < 6) before = true;
        if (m.skimming && r.p.pos.z > 6.5 && Math.abs(r.p.pos.y + drop) < 0.01) after = true;
        if (m.mode === 'swim' && r.p.pos.z < 12) swamBefore12 = true;
      }
      expect(before).toBe(true);
      expect(after).toBe(true); // (the run resumed on the lower water)
      expect(swamBefore12).toBe(false);
    });
});

describe('M-WATER (iv): entry from a bank', () => {
  for (const deg of [0, 30, 50])
    it(`sprinting off a bank 0.3 m above the water at ${deg}° to the shore normal: a run starts`, () => {
      const yaw = (deg * Math.PI) / 180;
      const o = run(water([band(-0.5, 60, 0)]), { yaw, x: -6 * Math.sin(yaw), z: -6 * Math.cos(yaw) });
      expect(o.entered).toBeGreaterThanOrEqual(0);
    });
  it('a bank sloping gently into the water (wade in): a run starts at the waterline', () => {
    const o = run(water([band(-0.5, 60, 0)], { bank: 0.3, bed: (_x, z) => Math.max(-2, 0.3 - z * 0.15) }));
    expect(o.entered).toBeGreaterThanOrEqual(0);
  });
  it(`below skimMinSpeed (${MOVE.skimMinSpeed} m/s) — a run (no sprint) — no water run`, () => {
    const r = rig({ x: 0, y: 0.3, z: -6 }, { yaw: 0, level: water([band(-0.5, 60, 0)]) });
    let ran = false;
    for (let t = 0; t < 90; t++) {
      r.step({ yaw: 0, down: ['forward'] });
      ran ||= r.p.body.skimming;
    }
    expect(ran).toBe(false);
  });
});

describe('M-WATER: joins never climb (the review staircase)', () => {
  /** A flat entry pool (z −0.5…3, surface 0), then flat water records `len` m long, each `rise` m higher than the last
   *  (a staircase of joins). */
  const stairs = (len: number, rise: number, n = 120) => [band(-0.5, 3, 0), ...Array.from({ length: n }, (_, i) => band(3 + i * len, 3 + (i + 1) * len, (i + 1) * rise))];
  for (const [len, hz] of [[0.24, 60], [0.45, 30], [0.24, 30], [0.45, 60]] as const)
    it(`reaches ${len} m long, each 0.15 m higher, at ${hz} Hz: one run gains ≤ 0.15 m from the joins`, () => {
      const lvl = water(stairs(len, 0.15).reverse(), { bed: () => -2 });
      const r = rig({ x: 0, y: 0.3, z: -6 }, { yaw: 0, level: lvl });
      let peak = -Infinity;
      let base = 0;
      let ran = false;
      for (let t = 0; t < 2 * hz; t++) {
        r.sim.step(inp({ yaw: 0, down: ['forward', 'sprint'] }), 1 / hz);
        if (r.p.body.skimming) {
          if (!ran) base = r.p.pos.y; // (the surface the run started on)
          ran = true;
          peak = Math.max(peak, r.p.pos.y);
        }
      }
      expect(ran).toBe(true);
      expect(peak - base).toBeLessThanOrEqual(0.15 + 1e-3);
    });
  it('a real river going UPSTREAM in reaches (each 2 m long, 0.3 m higher): no more than the 20 % rule + 0.15 m in a run', () => {
    // (each reach is itself flat: the slope rule never applies, so the joins alone could climb — they may not beyond 0.15)
    const lvl = water(stairs(2, 0.3, 30).reverse());
    const r = rig({ x: 0, y: 0.3, z: -6 }, { yaw: 0, level: lvl });
    let peak = -Infinity;
    let base = NaN;
    for (let t = 0; t < 150; t++) {
      r.step({ yaw: 0, down: ['forward', 'sprint'] });
      if (r.p.body.skimming) {
        if (Number.isNaN(base)) base = r.p.pos.y;
        peak = Math.max(peak, r.p.pos.y);
      }
    }
    expect(base).not.toBeNaN();
    expect(peak - base).toBeLessThanOrEqual(0.15 + 1e-3);
  });
  it('pond → river (+0.12) → pond: every tick of the run on the water, no airborne tick', () => {
    const o = run(water([band(10, 60, 0), band(5, 10, 0.12), band(-0.5, 5, 0)]));
    expect(o.exitZ, o.exit).toBeGreaterThan(12);
  });
});

describe('M-WATER.1 (review B1): one upward join budget per run', () => {
  /** A gentle entry bank (no lip), sprint from z −6 along +z; records each skim tick's (z, y). */
  const gentle = (rivers: River[], hz = 60) => {
    const r = rig({ x: 0, y: 0.3, z: -6 }, { yaw: 0, level: water(rivers, { bed: (_x, z) => Math.max(-2, 0.3 - (z + 1) * 0.3) }) });
    const ticks: { z: number; y: number }[] = [];
    for (let t = 0; t < 2.5 * hz; t++) {
      r.sim.step(inp({ yaw: 0, down: ['forward', 'sprint'] }), 1 / hz);
      if (r.p.body.skimming) ticks.push({ z: r.p.pos.z, y: r.p.pos.y });
    }
    return ticks;
  };
  for (const hz of [60, 30]) {
    it(`the reviewer's two joins [0 → +0.15 → +0.30] at ${hz} Hz: the first is followed, the second is not`, () => {
      const t = gentle([band(4.45, 55, 0.3), band(4, 4.45, 0.15), band(-1, 4, 0)], hz);
      expect(t.length).toBeGreaterThan(0);
      expect(t.some((k) => Math.abs(k.y - 0.15) < 1e-3)).toBe(true);
      expect(Math.max(...t.map((k) => k.y))).toBeLessThanOrEqual(0.15 + 1e-3);
    });
    it(`ten joins 0.45 m apart, each +0.15 m, at ${hz} Hz: the run gains ≤ 0.15 m`, () => {
      const rivers = [band(-1, 4, 0), ...Array.from({ length: 10 }, (_, i) => band(4 + i * 0.45, i === 9 ? 55 : 4 + (i + 1) * 0.45, (i + 1) * 0.15))].reverse();
      const t = gentle(rivers, hz);
      expect(t.length).toBeGreaterThan(0);
      expect(Math.max(...t.map((k) => k.y))).toBeLessThanOrEqual(0.15 + 1e-3);
    });
  }
  it('a descending join refunds nothing: [0 → +0.15 → 0 → +0.15] — the second rise is not followed', () => {
    const t = gentle([band(12, 55, 0.15), band(8, 12, 0), band(4, 8, 0.15), band(-1, 4, 0)]);
    expect(t.some((k) => k.z > 4.2 && k.z < 7.8 && Math.abs(k.y - 0.15) < 1e-3)).toBe(true); // the first rise
    expect(t.some((k) => k.z > 8.2 && k.z < 11.8 && Math.abs(k.y) < 1e-3)).toBe(true); // the drop
    expect(t.some((k) => k.z > 12.2)).toBe(false); // the second rise ended the run
  });
});
