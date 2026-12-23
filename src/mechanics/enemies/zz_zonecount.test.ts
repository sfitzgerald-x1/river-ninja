// MEASURING ONLY, never merged: with the wall check, how many places round a player beside the palace's west walls lie BEYOND the wall and are
// taken: the squad's (both rings) and the flank points at their real distance, with the return zones as built and without them. All must be 0.
// "Before" is the same question without the clear line (TACTICS.openPlaces off), the zones passed over.
import { expect, it } from 'vitest';
import type { SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { HILLSIDE } from '../../world/journey/palace/hillsideReturn';
import { NinjaActor } from './ninja';
import { Squad } from './squad';
import { hazardAt } from './steer';
import { openTo, ringRadius, slashReach, swipeReach, TACTICS } from './tactics';

const NAMES = ['drill yard', 'lane', 'hall', 'alleys + north-west yard'];
it('counts', { timeout: 600_000 }, () => {
  const flank = (NinjaActor.prototype as unknown as { spotOnSurface(this: object, ctx: SimContext, spot: object): boolean }).spotOnSurface;
  const slot = (Squad.prototype as unknown as { stand(this: object, phys: PhysicsWorld, q: object): { x: number; y: number; z: number } | null }).stand;
  const L = buildJourney(1), built = new PhysicsWorld(L), bare = new PhysicsWorld({ ...L, zones: L.zones.filter((z) => !z.returnOnly) });
  const hold = Math.min(swipeReach() + TACTICS.pincerHoldMargin, slashReach() - 0.15), rings = [ringRadius(), ringRadius() + TACTICS.outerRingStep];
  expect(HILLSIDE.strips.length).toBe(NAMES.length);
  console.log(`COUNT flank points at ${hold.toFixed(2)} m, rings at ${rings.map((r) => r.toFixed(2)).join(' and ')} m`);
  const was = TACTICS.openPlaces;
  HILLSIDE.strips.forEach(([outer, z0, z1], s) => {
    let players = 0, slotAsked = 0, flankAsked = 0;
    const n = { slotBefore: 0, slotBuilt: 0, slotBare: 0, flankBefore: 0, flankBuilt: 0, flankBare: 0 }, ex: string[] = [];
    for (let z = z0 + 1; z < z1 - 1; z += 1) for (const d of [0.4, 0.8, 1, 1.5, 2, 3, 4]) {
      const x = outer + 1 + d, g = built.groundHeight(x, z, 74);
      if (!Number.isFinite(g.y) || hazardAt(built, { x, y: g.y, z })) continue;
      const p = { x, y: g.y, z };
      players++;
      const slotAt = (ph: PhysicsWorld, q: Vec3) => { const at = slot.call({ center: p }, ph, q); return !!at && openTo(ph, p, at); };
      const flankAt = (ph: PhysicsWorld, q: Vec3) => openTo(ph, p, q) && flank.call({ pos: p, onSurface: () => ({ clipped: false }) }, { physics: ph } as SimContext, q);
      for (let i = 0; i < 64; i++) {
        const a = (i * Math.PI) / 32;
        for (const r of [...rings, hold]) {
          const q = { x: x + Math.sin(a) * r, y: p.y, z: z + Math.cos(a) * r }, isFlank = r === hold, ask = isFlank ? flankAt : slotAt;
          if (q.x >= outer) continue; // (beyond the wall's outer face)
          if (isFlank) flankAsked++; else slotAsked++;
          TACTICS.openPlaces = false;
          const before = ask(bare, q);
          TACTICS.openPlaces = true;
          const b = ask(built, q), o = ask(bare, q);
          if (isFlank) { n.flankBefore += +before; n.flankBuilt += +b; n.flankBare += +o; } else { n.slotBefore += +before; n.slotBuilt += +b; n.slotBare += +o; }
          if ((b || o) && ex.length < 3) ex.push(`player (${x.toFixed(1)}, ${p.y.toFixed(1)}, ${z.toFixed(1)}) ${isFlank ? 'flank' : 'slot'} (${q.x.toFixed(1)}, ${q.z.toFixed(1)})`);
        }
      }
    }
    console.log(`COUNT ${NAMES[s]}: ${players} players; squad places beyond the wall ${slotAsked}: before ${n.slotBefore}, now ${n.slotBuilt} with the zones and ${n.slotBare} without; flank points ${flankAsked}: before ${n.flankBefore}, now ${n.flankBuilt} and ${n.flankBare}${ex.length ? `; ${ex.join('; ')}` : ''}`);
  });
  TACTICS.openPlaces = was;
});
