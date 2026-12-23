// ZONES THAT ONLY GIVE BACK WHOEVER COMES DOWN BEHIND A WALL (Zone.returnOnly; the Lead, 2026-12-22): who looks AHEAD, through the wall,
// passes over them; a place where a body stands or arrives inside one is refused as ever. On the finished journey: the closed strip outside
// the palace's west walls, 1 m behind the walls' inner faces.
import { describe, expect, it } from 'vitest';
import type { Level, SimContext } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { HILLSIDE } from '../../world/journey/palace/hillsideReturn';
import { landingOk } from '../phantom/appear';
import { MOVE } from '../shared/tuning';
import { NinjaActor } from './ninja';
import { Squad } from './squad';
import { groundTopY, hazardAt, safeFooting, safeTravel, Steering, surfaceTravel } from './steer';

const L = buildJourney(1), bare: Level = { ...L, zones: L.zones.filter((z) => !z.returnOnly) };
const withZones = new PhysicsWorld(L), without = new PhysicsWorld(bare);
const WEST = [-60, -30, 0, 30, 60].map((d) => ({ x: -Math.cos((d * Math.PI) / 180), y: 0, z: Math.sin((d * Math.PI) / 180) }));

/** Places on the floors inside the west walls, 0.4 to 3 m from the inner face. */
function* places(): Generator<{ x: number; y: number; z: number; hall: boolean }> {
  for (const [outer, z0, z1] of HILLSIDE.strips) for (let z = z0 + 1; z < z1 - 1; z += 1.5) for (const d of [0.4, 0.8, 1.5, 3]) {
    const x = outer + 1 + d, g = without.groundHeight(x, z, 74);
    if (Number.isFinite(g.y) && !hazardAt(without, { x, y: g.y, z })) yield { x, y: g.y, z, hall: outer === -42 };
  }
}

describe('return zones behind a wall', () => {
  it('the ways a red looks along at the west walls are as long as with no zone behind them (the hall among them)', () => {
    expect(L.zones.length - bare.zones.length).toBe(HILLSIDE.strips.length);
    let n = 0, hall = 0;
    const off: string[] = [];
    for (const p of places()) for (const dir of WEST) {
      const look = (ph: PhysicsWorld) => {
        const st = new Steering(1);
        st.seek(ph, { pos: { ...p }, vel: { x: 0, y: 0, z: 0 }, grounded: true } as never, { x: p.x + dir.x * 4, y: p.y, z: p.z + dir.z * 4 }, 7.5, 0.3, 1 / 60);
        return JSON.stringify([surfaceTravel(ph, p, dir, 5, 0.6, false), surfaceTravel(ph, p, dir, 2, 0.6, true), safeTravel(ph, p, dir, 2), st.wish, st.jump]);
      };
      n++;
      if (p.hall) hall++;
      const a = look(withZones), b = look(without);
      if (a !== b) off.push(`(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})${p.hall ? ' HALL' : ''}: ${a} instead of ${b}`);
    }
    console.log(`RETURN ONLY: ${n} looks, ${hall} of them in the hall, ${off.length} differ${off.length ? `, first ${off.find((o) => o.includes('HALL')) ?? off[0]}` : ''}`);
    expect(hall).toBeGreaterThan(50);
    expect(off.slice(0, 3)).toEqual([]);
  });
  it('a flank point beside a player and a slot of the ring round him are judged as with no zone behind the wall, he 1 to 3 m from it', () => {
    // (the two questions by themselves, each with only what it reads: the attacker's place, the ring's centre)
    const flank = (NinjaActor.prototype as unknown as { spotOnSurface(this: object, ctx: SimContext, spot: object): boolean }).spotOnSurface;
    const slot = (Squad.prototype as unknown as { stand(this: object, phys: PhysicsWorld, q: object): object | null }).stand;
    let n = 0, off = 0, told = 0, first = '';
    const inZone = { flank: 0, slot: 0 }; // (accepted though a zone reaches there: each of the two questions passes over it by itself)
    for (const p of places()) {
      for (const r of [1.6, 2.6, 5.5]) for (let i = 0; i < 16; i++) {
        const q = { x: p.x + Math.sin((i * Math.PI) / 8) * r, y: p.y, z: p.z + Math.cos((i * Math.PI) / 8) * r };
        const ask = (ph: PhysicsWorld) => `${flank.call({ pos: p, onSurface: () => ({ clipped: false }) }, { physics: ph } as SimContext, q)} ${JSON.stringify(slot.call({ center: p }, ph, q))}`;
        const a = ask(withZones), b = ask(without);
        n++;
        if (hazardAt(withZones, q) && !hazardAt(without, q)) {
          told++;
          if (a.startsWith('true')) inZone.flank++;
          if (!a.endsWith('null')) inZone.slot++;
        }
        if (a !== b) { off++; first ||= `player at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}), spot (${q.x.toFixed(1)}, ${q.z.toFixed(1)}): ${a} instead of ${b}`; }
      }
    }
    console.log(`RETURN ONLY: ${n} spots round a player, ${told} reach into a zone (there ${inZone.flank} flank points and ${inZone.slot} slots pass), ${off} judged differently${first ? `, first ${first}` : ''}`);
    expect(told, 'the row asks through the wall').toBeGreaterThan(100);
    expect(inZone.flank, 'flank points').toBeGreaterThan(0);
    expect(inZone.slot, 'slots').toBeGreaterThan(0);
    expect(first).toBe('');
  });
  it('a place inside one is refused, to stand on and to arrive at', () => {
    const ctx = (ph: PhysicsWorld, level: Level) => ({ physics: ph, level, actors: [], player: null, time: 0, dt: 1 / 60 }) as unknown as SimContext;
    let inside = 0, above = 0, wouldDo = 0;
    const letIn: string[] = [];
    for (const [outer, z0, z1] of HILLSIDE.strips) for (let z = z0 + 1; z < z1 - 1; z += 1) for (let x = outer - 0.6; x > outer - 8; x -= 0.5) {
      const y = without.groundHeight(x, z, HILLSIDE.y1).y;
      if (!Number.isFinite(y) || y > HILLSIDE.y1 - 1) continue;
      inside++;
      const p = { x, y, z };
      expect(hazardAt(withZones, p)).toBe(true);
      // (on the steep rock a corner of the footprint may lie above the zone's top: a body there stands ON that, over the zone, not in it)
      const top = groundTopY(without, x, z, y + MOVE.stepHeight + 0.05);
      if (top - 0.5 >= HILLSIDE.y1) above++;
      else if (safeFooting(withZones, p, x, z)) letIn.push(`(${x.toFixed(1)}, ${y.toFixed(2)}, ${z.toFixed(1)}) with its footprint's top at ${top.toFixed(2)}`);
      expect(landingOk(ctx(withZones, L), p)).toBe(false);
      if (landingOk(ctx(without, bare), p)) wouldDo++;
    }
    console.log(`RETURN ONLY: ${inside} places inside, ${above} with a corner on the rock above the zone, ${wouldDo} of them a white could land on without the zone`);
    expect(letIn).toEqual([]);
    expect(inside - above).toBeGreaterThan(100);
  });
});
