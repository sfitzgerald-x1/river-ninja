// ZONES THAT ONLY GIVE BACK WHOEVER COMES DOWN BEHIND A WALL (Zone.returnOnly; the Lead, 2026-12-22): who looks AHEAD, through the wall,
// passes over them; a place where a body stands or arrives inside one is refused as ever. On the finished journey: the closed strip outside
// the palace's west walls, 1 m behind the walls' inner faces.
import { describe, expect, it } from 'vitest';
import type { Level, SimContext } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { HILLSIDE } from '../../world/journey/palace/hillsideReturn';
import { NORTH_LIFT } from '../../world/northLift';
import { landingOk } from '../phantom/appear';
import { MOVE } from '../shared/tuning';
import { groundTopY, hazardAt, safeFooting, safeTravel, Steering, surfaceTravel } from './steer';

/** the new valley raises the whole palace, its return zones with it */
const LIFT = NORTH_LIFT.on ? NORTH_LIFT.dy : 0, TOP = HILLSIDE.y1 + LIFT;
const L = buildJourney(1), bare: Level = { ...L, zones: L.zones.filter((z) => !z.returnOnly) };
const withZones = new PhysicsWorld(L), without = new PhysicsWorld(bare);
const WEST = [-60, -30, 0, 30, 60].map((d) => ({ x: -Math.cos((d * Math.PI) / 180), y: 0, z: Math.sin((d * Math.PI) / 180) }));

/** Actual built west-hillside return zones on L (templeCourt.ts clips strip 3 at z 853 and extends strip 4 south to winter's west wall at x -58, z 853..897). */
const STRIPS = L.zones.filter((z) => z.tag === HILLSIDE.tag && z.returnOnly).map((z) => [z.box.max.x, z.box.min.z, z.box.max.z] as const);

/** Places on the floors inside the west walls, 0.4 to 3 m from the inner face (including the audience hall and winter's new west wall at x -57). */
function* places(): Generator<{ x: number; y: number; z: number; hall: boolean; garden: boolean }> {
  for (const [outer, z0, z1] of STRIPS) for (let z = z0 + 1; z < z1 - 1; z += 1.5) for (const d of [0.4, 0.8, 1.5, 3]) {
    const x = outer + 1 + d, g = without.groundHeight(x, z, 74 + LIFT);
    if (Number.isFinite(g.y) && !hazardAt(without, { x, y: g.y, z })) yield { x, y: g.y, z, hall: outer === -42, garden: outer === -58 && z >= 853 && z <= 897 };
  }
}

describe('return zones behind a wall', () => {
  it('the ways a red looks along at the west walls are as long as with no zone behind them (the hall and winter wall among them)', () => {
    expect(STRIPS.length).toBe(HILLSIDE.strips.length);
    expect(L.zones.length - bare.zones.length).toBeGreaterThanOrEqual(HILLSIDE.strips.length);
    let n = 0, hall = 0, garden = 0;
    const off: string[] = [];
    for (const p of places()) for (const dir of WEST) {
      const look = (ph: PhysicsWorld) => {
        const st = new Steering(1);
        st.seek(ph, { pos: { ...p }, vel: { x: 0, y: 0, z: 0 }, grounded: true } as never, { x: p.x + dir.x * 4, y: p.y, z: p.z + dir.z * 4 }, 7.5, 0.3, 1 / 60);
        return JSON.stringify([surfaceTravel(ph, p, dir, 5, 0.6, false), surfaceTravel(ph, p, dir, 2, 0.6, true), safeTravel(ph, p, dir, 2), st.wish, st.jump]);
      };
      n++;
      if (p.hall) hall++;
      if (p.garden) garden++;
      const a = look(withZones), b = look(without);
      if (a !== b) off.push(`(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})${p.hall ? ' HALL' : p.garden ? ' GARDEN' : ''}: ${a} instead of ${b}`);
    }
    console.log(`RETURN ONLY: ${n} looks, ${hall} of them in the hall, ${garden} at winter's west wall, ${off.length} differ${off.length ? `, first ${off.find((o) => o.includes('HALL')) ?? off[0]}` : ''}`);
    expect(hall).toBeGreaterThan(50);
    expect(garden).toBeGreaterThan(50);
    expect(off.slice(0, 3)).toEqual([]);
  });
  it('a place inside one is refused, to stand on and to arrive at', () => {
    const ctx = (ph: PhysicsWorld, level: Level) => ({ physics: ph, level, actors: [], player: null, time: 0, dt: 1 / 60 }) as unknown as SimContext;
    let inside = 0, above = 0, wouldDo = 0;
    const letIn: string[] = [];
    for (const [outer, z0, z1] of STRIPS) for (let z = z0 + 1; z < z1 - 1; z += 1) for (let x = outer - 0.6; x > outer - 8; x -= 0.5) {
      const y = without.groundHeight(x, z, TOP).y;
      if (!Number.isFinite(y) || y > TOP - 1) continue;
      inside++;
      const p = { x, y, z };
      expect(hazardAt(withZones, p)).toBe(true);
      // (on the steep rock a corner of the footprint may lie above the zone's top: a body there stands ON that, over the zone, not in it)
      const top = groundTopY(without, x, z, y + MOVE.stepHeight + 0.05);
      if (top - 0.5 >= TOP) above++;
      else if (safeFooting(withZones, p, x, z)) letIn.push(`(${x.toFixed(1)}, ${y.toFixed(2)}, ${z.toFixed(1)}) with its footprint's top at ${top.toFixed(2)}`);
      expect(landingOk(ctx(withZones, L), p)).toBe(false);
      if (landingOk(ctx(without, bare), p)) wouldDo++;
    }
    console.log(`RETURN ONLY: ${inside} places inside, ${above} with a corner on the rock above the zone, ${wouldDo} of them a white could land on without the zone`);
    expect(letIn).toEqual([]);
    expect(inside - above).toBeGreaterThan(100);
  });
});
