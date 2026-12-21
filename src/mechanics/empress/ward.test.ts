// BOSS WARD (user: "Boss ward: fire for the Empress, ink veil for the Ronin, only during the fight"): the captain's
// `Fort.wards` become DYNAMIC solids (tag 'ward') round her arena's edge, 0.4 m outside her court's box, floor to + 14 m,
// while her gate is closed. Nothing of hers may ever touch that line: her three seeded fights with ten ward boxes added
// at engage are PER-TICK identical to the same fights without them. (Until the contract's `tag: 'ward'` lands, the
// boxes are plain dynamic solids tagged through a typed cast.)
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { fight } from './bots';
import type { Court } from './testkit';

const WARD_GAP = 0.4;
const WARD_TOP = 14;
const WARD_T = 0.5;

/** Ten ward boxes round her court's box: three along each long (x) edge, two along each short (z) edge. */
export function wardBoxes(court: Box3): Box3[] {
  const g = WARD_GAP;
  const y0 = court.min.y - 2;
  const y1 = court.min.y + WARD_TOP;
  const { min, max } = court;
  const out: Box3[] = [];
  const split = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => [a + ((b - a) * i) / n, a + ((b - a) * (i + 1)) / n] as const);
  // south and north edges (z), spanning the corners
  for (const [a, b] of split(min.x - g - WARD_T, max.x + g + WARD_T, 3)) {
    out.push(box3(a, y0, min.z - g - WARD_T, b, y1, min.z - g));
    out.push(box3(a, y0, max.z + g, b, y1, max.z + g + WARD_T));
  }
  // west and east edges (x)
  for (const [a, b] of split(min.z - g, max.z + g, 2)) {
    out.push(box3(min.x - g - WARD_T, y0, a, min.x - g, y1, b));
    out.push(box3(max.x + g, y0, a, max.x + g + WARD_T, y1, b));
  }
  return out;
}

function addWards(w: Court): Box3[] {
  const court = (w.empress as unknown as { court: Box3 }).court;
  const boxes = wardBoxes(court);
  const phys = w.sim.physics as unknown as { dynamic: Solid[]; setDynamicSolids(l: Solid[]): void };
  const wards = boxes.map((box, i) => ({ id: 97000 + i, material: 'stone', box, tag: 'ward' }) as unknown as Solid);
  phys.setDynamicSolids([...phys.dynamic, ...wards]);
  return boxes;
}

/** One fight's per-tick trace: her pose, act and HP; the player's pose and HP; every guard's pose. */
function trace(seed: number, wards: boolean): { lines: string[]; court: Box3 | null; won: boolean; t: number } {
  const lines: string[] = [];
  let court: Box3 | null = null;
  const r = fight('decent', seed, {
    berserk: true,
    maxTime: 120,
    // (the bot that stops at her fire's edge: a bot that JUMPS her low fire (EMPRESS-FAIR's default) can carry the player
    // past her court's edge into a ward box, where his own jump meets the ward: a different fight for him, not for her)
    jumpFire: false,
    setup: (w) => {
      court = (w.empress as unknown as { court: Box3 }).court;
      if (wards) addWards(w);
    },
    onStep: (w) => {
      const E = w.empress;
      const P = w.real;
      const f = (v: { x: number; y: number; z: number }) => `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`;
      lines.push(`${w.sim.time.toFixed(4)} E ${f(E.pos)} ${E.debug().act} ${E.hp()} P ${f(P.pos)} ${P.hp()} H ${w.heavies.map((h) => `${f(h.pos)}:${h.hp()}`).join(' ')}`);
    },
  });
  return { lines, court, won: r.won, t: r.t };
}

describe('BOSS WARD: nothing of hers touches the ward line', () => {
  it('the ward boxes sit 0.4 m outside her court box, floor to + 14 m, and close the whole perimeter', () => {
    const court = box3(-17, 0, -6, 17, 14, 24);
    const b = wardBoxes(court);
    expect(b).toHaveLength(10);
    for (const x of b) expect(x.max.y).toBeCloseTo(court.min.y + WARD_TOP, 6);
    // a point just outside each edge's middle is inside a ward; her court's own edge is not
    const inside = (p: { x: number; y: number; z: number }) => b.some((x) => p.x > x.min.x && p.x < x.max.x && p.y > x.min.y && p.y < x.max.y && p.z > x.min.z && p.z < x.max.z);
    expect(inside({ x: 0, y: 1, z: court.min.z - WARD_GAP - 0.25 })).toBe(true);
    expect(inside({ x: 0, y: 1, z: court.max.z + WARD_GAP + 0.25 })).toBe(true);
    expect(inside({ x: court.min.x - WARD_GAP - 0.25, y: 1, z: 9 })).toBe(true);
    expect(inside({ x: court.max.x + WARD_GAP + 0.25, y: 1, z: 9 })).toBe(true);
    expect(inside({ x: court.min.x, y: 1, z: 9 })).toBe(false);
  });
  for (const seed of [0, 1, 2])
    it(`seeded fight ${seed}: per-tick identical with ten ward boxes added at engage`, () => {
      const base = trace(seed, false);
      const warded = trace(seed, true);
      const n = Math.min(base.lines.length, warded.lines.length);
      let first = -1;
      for (let i = 0; i < n; i++)
        if (base.lines[i] !== warded.lines[i]) {
          first = i;
          break;
        }
      if (first >= 0) console.log(`[ward] seed ${seed} first difference at tick ${first}:\n  without ${base.lines[first]}\n  with    ${warded.lines[first]}`);
      else console.log(`[ward] seed ${seed}: ${n} ticks identical (${base.won ? 'won' : 'lost'} at ${base.t.toFixed(1)} s); court ${JSON.stringify(base.court)}`);
      expect(first).toBe(-1);
      expect(warded.lines.length).toBe(base.lines.length);
    }, 240000);
});

describe('BOSS WARD: her fire is cut at the ward as at a wall', () => {
  it("a ring centred by the court's south opening: its published reach toward the opening stops at the ward line (nothing burns past it)", async () => {
    const { court } = await import('./testkit');
    const w = court({ heavies: false, playerAt: { x: 0, y: 0, z: -10 } });
    w.step();
    const E = w.empress as unknown as { ringReach(ctx: unknown, c: { x: number; y: number; z: number }): number[] };
    const c = { x: 0, y: 0, z: -12 };
    // ray toward −z (the opening at x −2 … 2, z −16 … −15): ray i points (cos 2πi/N, sin 2πi/N) in XZ
    const rays = E.ringReach(w.ctx(), c);
    const south = Math.round((3 * rays.length) / 4) % rays.length;
    const open = rays[south];
    addWards(w);
    const warded = E.ringReach(w.ctx(), c)[south];
    const toWard = Math.abs(c.z - (-15 - WARD_GAP));
    console.log(`[ward] ring reach toward the south opening: ${open.toFixed(2)} m open, ${warded.toFixed(2)} m with the ward (ward line ${toWard.toFixed(2)} m away)`);
    expect(open).toBeGreaterThan(toWard + 0.5);
    expect(warded).toBeLessThanOrEqual(toWard + 1e-6);
  });
});
