// M-WALL: WALL_RUN_MEASURED cannot drift from the motor silently — a cheap subset always (the rows the level's REQUIRED
// sections lean on, through the same jumpkit.wallRun driver the level's tests use), every maximum behind MEASURE=1
// (one worker, ≈ 30 s), each within 5 %.
import { describe, expect, it } from 'vitest';
import { along, angleWindow, bisect, corner, feature, gorgeCrosses, jumpOffLands, kickLands, minFaceHeight, runnable, slot } from './wallReach';
import { WALL_RUN_MEASURED as T } from './wallReachTable';

const MEASURE = !!(globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE;
const near = (v: number, ref: number) => expect(Math.abs(v - ref)).toBeLessThanOrEqual(Math.max(0.05, Math.abs(ref) * 0.05));
const J = (s: number) => ({ ticks: 3, yaw: 0.1, seed: s });

describe('M-WALL: the wall-run table (always-on subset)', () => {
  it('the run along the face from each entry: length and rise as measured', () => {
    for (const e of ['sprint', 'run', 'jump'] as const) {
      const a = along(e);
      near(a.length, T.run[e].length.max);
      near(a.dy, T.run[e].rise);
      near(a.time, T.run[e].time);
    }
  });
  it('the REQUIRED gorge design widths, wall run alone: 10 m at run speed and 12 m from a sprint — every jittered try crosses', () => {
    for (let s = 1; s <= 10; s++) {
      expect(gorgeCrosses(10, 'run', false, 0, J(s)), `run, seed ${s}`).toBe(true);
      expect(gorgeCrosses(12, 'sprint', false, 0, J(s)), `sprint, seed ${s}`).toBe(true);
    }
    expect(gorgeCrosses(T.gorge.run.same.run.max + 0.5, 'run', false, 0)).toBe(false);
  });
  it('kick away (alone) lands on a deck at the comfortable distance; jump off along (alone) crosses its comfortable gap', () => {
    expect(kickLands(T.kickAway.kick.same.comfortable, 0, false)).toBe(true);
    expect(jumpOffLands(T.jumpOff.run.same.comfortable, 0, false)).toBe(true);
  });
  it('a 4 m slot chains run → kick → run; a 6.5 m slot does not', () => {
    expect(slot(4).runs).toBeGreaterThanOrEqual(2);
    expect(slot(6.5).runs).toBe(1);
    expect(slot(2).maxY).toBeLessThanOrEqual(T.slot.maxFeet + 0.05); // (the lift cap)
  });
  it('runnable: box faces of any tag; never terrain, trunks, cylinders or narrow posts', () => {
    expect(runnable('plaster')).toBe(true);
    expect(runnable('rock')).toBe(true);
    expect(runnable('terrain')).toBe(false);
    expect(runnable('trunk')).toBe(false);
    expect(runnable('cylinder')).toBe(false);
    expect(runnable('post')).toBe(false);
  });
  it('corners end a run; a pilaster stops it; a sill does not', () => {
    expect(corner('outside').mode).toBe('air');
    expect(corner('inside').mode).not.toBe('wallRun');
    expect(feature('pilaster').ranAlong).toBeLessThan(5);
    near(feature('ledge', 1.5).ranAlong, T.shapes.sill);
  });
});

describe.skipIf(!MEASURE)('M-WALL: MEASURE — every maximum re-measured (± 5 %)', () => {
  it('angles, face sizes, gorge, kick, jump off', () => {
    for (const e of ['sprint', 'jump'] as const) {
      const w = angleWindow(e);
      const ref = e === 'jump' ? T.entryAngleDeg.jump : T.entryAngleDeg.ground;
      expect(w).toEqual(ref);
    }
    near(minFaceHeight('sprint'), T.face.minTopGround);
    near(minFaceHeight('jump'), T.face.minTopJump);
    for (const full of [false, true])
      for (const [rel, key] of [[0, 'same'], [-2, 'down2']] as const)
        for (const e of ['jump', 'sprint', 'run'] as const) near(bisect((G) => gorgeCrosses(G, e, full, rel), 2, 45), T.gorge[full ? 'full' : 'run'][key][e].max);
    for (const [rel, key] of [[0, 'same'], [-2, 'down2'], [-4, 'down4']] as const) {
      near(bisect((D) => kickLands(D, rel, false), 1.5, 20), T.kickAway.kick[key].max);
      near(bisect((D) => kickLands(D, rel, true), 1.5, 25), T.kickAway.full[key].max);
    }
    for (const [rel, key] of [[1, 'up1'], [0, 'same'], [-2, 'down2']] as const) {
      near(bisect((G) => jumpOffLands(G, rel, false), 0.5, 25), T.jumpOff.run[key].max);
      near(bisect((G) => jumpOffLands(G, rel, true), 0.5, 25), T.jumpOff.full[key].max);
    }
  });
});
