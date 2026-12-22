// NO WAY THROUGH A JOINT (`gateJoints.ts`; the lead's rule, 2026-12-22): on the journey every seal, door and barred gate's bar meets its
// frame face to face over at least 25 cm of its depth, or reaches 5 cm into it, and no two pieces of a shut line meet only at an edge.
// Seed 1; JOURNEY_LONG=1: 12 seeds (each builds the journey: 6 s).
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../core/contract';
import { box3, type Box3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { buildJourney } from './ascent/journey';
import { bestFit, closers, edgeJoints, gateJointProblems, JOINT, roundFrameProblems, shapeProblems } from './gateJoints';
import { longForm } from './journey/mode';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const T = 600_000;
const flat = () => 0;
const S = (id: number, box: Box3): Solid => ({ id, box, material: 'stone', tag: 'test' });

describe('gate, seal and door joints', () => {
  for (const seed of SEEDS)
    it(`the journey, seed ${seed}: every seal, door and bar fits its frame; no joint at an edge`, () => {
      const L = buildJourney(seed), ph = new PhysicsWorld(L), ground = (x: number, z: number) => ph.terrainHeight(x, z);
      const C = closers(L).filter((c) => c.kind !== 'ward');
      console.log(`JOINTS seed ${seed}: ${C.map((c) => `${c.name}: ${bestFit(c.box, L.solids, ground).sides.map((s) => `${s.side} ${s.contact.toFixed(2)}${s.overlap ? ` (${s.overlap} in)` : ''}`).join(', ')}`).join(' | ')}`);
      // (three seals; the doors of forts 2 to 4: the King's ruined fort has none)
      expect(C.filter((c) => c.kind === 'seal').length).toBe(3);
      expect(C.filter((c) => c.kind === 'door').length).toBe(3);
      expect(gateJointProblems(L, ph)).toEqual([]);
      // (and no piece of the level, anywhere, is round in a box that is not)
      expect(L.solids.filter((s) => s.shape === 'cylinder').length).toBeGreaterThan(50);
      expect(shapeProblems(L)).toEqual([]);
      if (seed !== 1) return;
      // and it would tell: each seal, door and bar drawn 6 cm back off its frame, sideways or at the top, or thinned to 10 cm where it stands
      // (a bar may run into its posts, gate 1's 15 cm: it is drawn back by that much more, clear of them)
      for (const c of C) {
        const along = bestFit(c.box, L.solids, ground).along, t = along === 'x' ? 'z' : 'x', was = structuredClone(c.box);
        const fails = (change: () => void) => { change(); const n = bestFit(c.box, L.solids, ground).sides.filter((s) => !s.ok).map((s) => s.side); Object.assign(c.box.min, was.min); Object.assign(c.box.max, was.max); return n; };
        const off = c.kind === 'bar' ? 0.36 : 0.06;
        expect(fails(() => { c.box.min[along] += off; }), `${c.name}, low side`).toContain('low');
        expect(fails(() => { c.box.max[along] -= off; }), `${c.name}, high side`).toContain('high');
        expect(fails(() => { c.box.max.y -= off; }), `${c.name}, top`).toContain('top');
        // (a side that reaches 5 cm into its frame is shut however thin the bar is: gate 1's two, in their posts)
        const into = bestFit(c.box, L.solids, ground).sides.filter((s) => s.side !== 'floor' && s.overlap >= JOINT.overlap - 1e-9).length;
        expect(fails(() => { c.box.max[t] = c.box.min[t] + 0.1; }).length, `${c.name}, 10 cm deep`).toBeGreaterThanOrEqual(Math.max(1, 2 - into));
      }
    }, T);

  it('a bar inside its opening passes; one that only meets the edges of its frame, or hangs in a gap, fails', () => {
    // two jambs and a lintel, 1 m deep (z 0 … 1), round an opening x 0 … 4, y 0 … 5
    const frame = [S(1, box3(-2, 0, 0, 0, 8, 1)), S(2, box3(4, 0, 0, 6, 8, 1)), S(3, box3(-2, 5, 0, 6, 8, 1))];
    const bad = (b: Box3) => bestFit(b, frame, flat).sides.filter((s) => !s.ok).map((s) => s.side);
    expect(bad(box3(0, 0, 0.3, 4, 5, 0.7))).toEqual([]); // face to face, 40 cm deep
    expect(bad(box3(0, 0, 0.3, 4, 5, 0.4))).toEqual(['low', 'high', 'top']); // … 10 cm deep
    expect(bad(box3(-0.1, 0, 0.3, 4.1, 5.1, 0.4))).toEqual([]); // 10 cm deep, 10 cm into the frame
    expect(bad(box3(0, 0, -0.4, 4, 5, 0))).toEqual(['low', 'high', 'top']); // in front of the opening, exactly its size: edges only
    expect(bad(box3(-0.3, 0, -0.4, 4.3, 5.3, 0))).toEqual([]); // hung before the wall, flat against it, 30 cm over the opening's edge: lapped
    expect(bad(box3(-0.06, 0, -0.4, 4.06, 5.06, 0))).toEqual([]); // … 6 cm over it
    expect(bad(box3(-0.03, 0, -0.4, 4.03, 5.03, 0))).toEqual(['low', 'high', 'top']); // … 3 cm
    expect(bad(box3(-0.3, 0, -0.5, 4.3, 5.3, -0.1))).toEqual(['low', 'high', 'top']); // … 30 cm, but hung 10 cm off the wall
    expect(bad(box3(0, 0.1, 0.3, 4, 5, 0.7))).toEqual(['floor']); // 10 cm over the ground
  });

  it("Sol's planted leaks: a slot of 15 cm wherever it lies is found, at the sides, above and below; a sliver inside the bar is no overlap; a round post counts by its circle", () => {
    // two jambs, a lintel and a sill, 1 m deep, round an opening x 0 … 4, y 0 … 5; the bar 40 cm deep inside it
    const bar = box3(0, 0, 0.3, 4, 5, 0.7), W = (id: number, x0: number, y0: number, x1: number, y1: number) => S(id, box3(x0, y0, 0, x1, y1, 1));
    const bad = (solids: Solid[]) => bestFit(bar, solids, () => -9).sides.filter((s) => !s.ok).map((s) => s.side);
    const [low, high, top, sill] = [W(1, -2, -1, 0, 8), W(2, 4, -1, 6, 8), W(3, 0, 5, 4, 8), W(4, 0, -1, 4, 0)];
    expect(bad([low, high, top, sill])).toEqual([]);
    for (let k = 0; k < 97; k++) {
      const y = 0.01 + (4.83 * k) / 96, x = 0.01 + (3.83 * k) / 96; // (no step of the check's own grid)
      expect(bad([W(1, -2, -1, 0, y), W(5, -2, y + 0.15, 0, 8), high, top, sill]), `a slot through the low jamb at ${y.toFixed(2)}`).toEqual(['low']);
      expect(bad([low, W(2, 4, -1, 6, y), W(5, 4, y + 0.15, 6, 8), top, sill]), `through the high jamb at ${y.toFixed(2)}`).toEqual(['high']);
      expect(bad([low, high, W(3, 0, 5, x, 8), W(5, x + 0.15, 5, 4, 8), sill]), `through the lintel at ${x.toFixed(2)}`).toEqual(['top']);
      expect(bad([low, high, top, W(4, 0, -1, x, 0), W(5, x + 0.15, -1, 4, 0)]), `through the sill at ${x.toFixed(2)}`).toEqual(['floor']);
    }
    // the low jamb 10 cm away, and a sliver standing inside the bar at that side
    const off = W(1, -2, -1, -0.1, 8), sliver = S(6, box3(0.0005, -1, 0.2, 0.3, 8, 0.8));
    expect(bad([off, high, top, sill])).toEqual(['low']);
    expect(bad([off, sliver, high, top, sill])).toEqual(['low']);
    // two jambs that are blocks by their boxes and still round (the sanmon's: resized posts, `shape` kept): they touch the bar along a line only
    const roundOff = (q: Solid): Solid => ({ ...q, shape: 'cylinder' as const });
    expect(bad([roundOff(S(1, box3(-0.85, -1, 0, 0, 8, 1.4))), roundOff(S(2, box3(4, -1, 0, 4.85, 8, 1.4))), top, sill])).toEqual(['low', 'high']);
    // … and closed again by a bar that runs 15 cm into them (the palace owner's cure for gate 1: posts 0.85 m thick, 6 cm and more at both faces)
    const rounds = [S(1, box3(-0.85, -1, -0.425, 0, 8, 0.425)), S(2, box3(4, -1, -0.425, 4.85, 8, 0.425))].map(roundOff), lid = S(3, box3(-1, 5, -1, 5, 8, 1)), floor = S(4, box3(-1, -1, -1, 5, 0, 1));
    const cured = (into: number) => bestFit(box3(-into, 0, -0.24, 4 + into, 5, 0.26), [...rounds, lid, floor], () => -9).sides.filter((q) => !q.ok).map((q) => q.side);
    expect(cured(0)).toEqual(['low', 'high']);
    expect(cured(0.15)).toEqual([]);
    // (the smallest overlap is told, at the bar's back face, where the post curves away most: 6 cm, not the 15 it runs in)
    const least = bestFit(box3(-0.15, 0, -0.24, 4.15, 5, 0.26), [...rounds, lid, floor], () => -9).sides.find((q) => q.side === 'low')!.overlap;
    expect(least).toBeGreaterThan(0.05);
    expect(least).toBeLessThan(0.07);
    // a round post whose BOX's corner laps the bar by 10 cm and whose circle stays 10 cm clear of it (0.5 m in radius, its middle at x -0.4, z 1.15);
    // the same piece as a real block closes that side
    const block = S(7, box3(-0.9, -1, 0.65, 0.1, 8, 1.65));
    expect(bad([off, roundOff(block), high, top, sill])).toEqual(['low']);
    expect(bad([off, block, high, top, sill])).toEqual([]);
  });

  it('behind a round post the wall must run into it: one that ends at the post touches it along a line and is told', () => {
    // the bar x 0 … 4 with a round post at each side (0.85 m through), walls 0.8 m thick beyond them; `into`: how far a wall's end runs into its post
    const post = (id: number, x0: number): Solid => ({ ...S(id, box3(x0, -1, -0.425, x0 + 0.85, 8, 0.425)), shape: 'cylinder' });
    const at = (into: number, high = 8) => ({
      forts: [], barredGates: [{ id: 9, bar: [box3(-0.15, 0, -0.24, 4.15, 5, 0.26)] }],
      solids: [post(1, -0.85), post(2, 4), S(3, box3(-6, -1, -0.7, -0.85 + into, high, 0.1)), S(4, box3(4.85 - into, -1, -0.7, 10, 8, 0.1))],
    }) as unknown as Level;
    expect(roundFrameProblems(at(0.1), () => -9)).toEqual([]);
    expect(roundFrameProblems(at(0), () => -9).length).toBe(2);
    expect(roundFrameProblems(at(0.01), () => -9).length).toBe(2); // (1 cm in: inside over 0.18 m of its thickness)
    expect(roundFrameProblems(at(0.05), () => -9)).toEqual([]); // (5 cm: 0.30 m)
    expect(roundFrameProblems(at(0.1, 4), () => -9).length).toBe(1); // (one wall ends 1 m under the bar's top)
    // (a flat piece beside the bar's end counts only where it closes the joint itself (Sol on #527): a 4 cm sliver inside the post does not, nor one as
    //  deep as the bar that lies wholly in there; a real jamb there does)
    const plus = (b: Box3) => { const l = at(0); return { ...l, solids: [...l.solids, S(5, b)] } as Level; };
    expect(roundFrameProblems(plus(box3(-0.45, -1, -0.02, -0.41, 8, 0.02)), () => -9).length).toBe(2);
    expect(roundFrameProblems(plus(box3(-0.55, -1, -0.24, -0.1, 8, 0.26)), () => -9).length).toBe(2);
    expect(roundFrameProblems(plus(box3(-2, -1, -0.7, -0.1, 8, 0.7)), () => -9).length).toBe(1);
    // (… and only where it goes on into the wall. Sol's plate: it closes the joint and ends inside the post or just behind it, the wall 0.95 m further off)
    const short = (x0: number, more: Solid[] = []) => { const l = at(0.1); l.solids[2] = S(3, box3(-6, -1, -0.7, -1.8, 8, 0.1)); return { ...l, solids: [...l.solids, S(5, box3(x0, -1, -0.24, -0.1, 8, 0.26)), ...more] } as Level; };
    expect(roundFrameProblems(short(-0.8), () => -9)).toEqual([expect.stringContaining('low side')]);
    expect(roundFrameProblems(short(-1), () => -9)).toEqual([expect.stringContaining('low side')]);
    expect(roundFrameProblems(short(-1.8), () => -9)).toEqual([]); // (the plate reaches the wall, face to face over 34 cm)
    expect(roundFrameProblems(short(-1, [S(6, box3(-1.85, -1, -0.24, -0.95, 8, 0.26))]), () => -9)).toEqual([]); // (by a second plate)
    expect(roundFrameProblems(short(-1, [S(6, box3(-1.4, -1, -0.24, -0.95, 8, 0.26))]), () => -9).length).toBe(1); // (that ends short of it, 0.4 m open)
    expect(roundFrameProblems(short(-1, [S(6, box3(-1.85, -1, 0.1, -0.95, 8, 0.26))]), () => -9).length).toBe(1); // (that meets the first over 16 cm only)
  });

  it('a round post resized into a block is told; a square one, and a real block, are not', () => {
    const at = (b: Box3, shape?: 'cylinder') => shapeProblems({ solids: [{ ...S(1, b), ...(shape ? { shape } : {}) }] } as unknown as Level);
    expect(at(box3(24.13, 60, 787.8, 24.98, 80, 789.2), 'cylinder')[0]).toMatch(/0\.85 × 1\.40 m, but it is round and collides as a post 0\.85 m thick/);
    expect(at(box3(24.13, 60, 787.8, 24.98, 80, 789.2))).toEqual([]);
    expect(at(box3(24.13, 60, 787.8, 24.98, 80, 788.65), 'cylinder')).toEqual([]);
    // (the declared ones: by name and place, not any wall post)
    const tagged = (b: Box3, tag: string, material: Solid['material']) => shapeProblems({ solids: [{ ...S(1, b), tag, material, shape: 'cylinder' }] } as unknown as Level).length;
    const known = box3(-40.4, 0, -78.7, -39.4, 5, -77.94);
    expect([tagged(known, 'wall-post', 'wood'), tagged(box3(0, 0, 0, 1.16, 2, 1.81), 'outcrop', 'rock')]).toEqual([0, 0]);
    expect(tagged(box3(0, 0, 0, 1, 5, 0.76), 'wall-post', 'wood')).toBe(1); // (the same post anywhere else)
    expect([tagged(box3(0, 0, 0, 1, 5, 1.4), 'wall-post', 'wood'), tagged(box3(0, 0, 0, 1.16, 2, 1.81), 'temple-gate-post', 'wood')]).toEqual([1, 1]);
  });

  it('two pieces of a shut line that meet only at a corner are told, unless something stands behind the joint', () => {
    const ward = box3(0, 0, 0, 10, 8, 0.4);
    const level = (solids: Solid[]) => ({ forts: [{ id: 1, wards: [ward] }], barredGates: [], solids }) as unknown as Level;
    expect(edgeJoints(level([S(1, box3(10, 0, 0.4, 10.4, 8, 6))]), flat).length).toBe(1); // corner to corner
    expect(edgeJoints(level([S(1, box3(9.9, 0, 0.3, 10.3, 8, 6))]), flat)).toEqual([]); // 10 cm into each other
    expect(edgeJoints(level([S(1, box3(10, 0, 0, 10.4, 8, 6))]), flat)).toEqual([]); // face to face
    expect(edgeJoints(level([S(1, box3(10, 0, 0.4, 10.4, 8, 6)), S(2, box3(9.5, 0, 0.4, 10, 8, 1))]), flat)).toEqual([]); // a post behind the joint
    // 40 cm of shared height is a seam, 30 cm is not; a round post that only its box brings to the seam does not close it
    expect(edgeJoints(level([S(1, box3(10, 0, 0.4, 10.4, 0.4, 6))]), () => -1).length).toBe(1);
    expect(edgeJoints(level([S(1, box3(10, 0, 0.4, 10.4, 0.3, 6))]), () => -1)).toEqual([]);
    const post = { ...S(3, box3(8.9, 0, 0.42, 9.99, 8, 1.51)), shape: 'cylinder' as const };
    expect(edgeJoints(level([S(1, box3(10, 0, 0.4, 10.4, 8, 6)), post]), flat).length).toBe(1);
    // level seams: a door before its wall, as high as the opening, meets the lintel at one level edge
    const door = box3(0, 0, 0, 4, 5, 0.4), gate = (solids: Solid[]) => ({ forts: [{ id: 1, gate: door }], barredGates: [], solids }) as unknown as Level;
    expect(edgeJoints(gate([S(1, box3(-2, 5, 0.4, 6, 8, 1))]), flat).filter((q) => q.includes('a level edge')).length).toBe(1);
    expect(edgeJoints(gate([S(1, box3(-2, 4.9, 0.4, 6, 8, 1))]), flat)).toEqual([]); // (10 cm lower: face to face)
  });
});
