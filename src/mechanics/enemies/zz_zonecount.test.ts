// MEASURING ONLY, never merged: how many places round a player beside the palace's west walls lie BEYOND the wall and are accepted, with the
// return zones refusing them (3173f3e6) and passed over (9dac2b43). The ground and free space are asked as the code asks them.
import { expect, it } from 'vitest';
import type { SimContext } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { HILLSIDE } from '../../world/journey/palace/hillsideReturn';
import { NinjaActor } from './ninja';
import { Squad } from './squad';
import { hazardAt, innerSupport, STEER } from './steer';
import { ringRadius, TACTICS } from './tactics';

const NAMES = ['drill yard', 'lane', 'hall', 'alleys + north-west yard'];
it('counts', { timeout: 600_000 }, () => {
  const flank = (NinjaActor.prototype as unknown as { spotOnSurface(this: object, ctx: SimContext, spot: object): boolean }).spotOnSurface;
  const slot = (Squad.prototype as unknown as { stand(this: object, phys: PhysicsWorld, q: object): { x: number; y: number; z: number } | null }).stand;
  const L = buildJourney(1), ph = new PhysicsWorld(L);
  expect(HILLSIDE.strips.length).toBe(NAMES.length);
  console.log(`COUNT rings at ${ringRadius().toFixed(2)} and ${(ringRadius() + TACTICS.outerRingStep).toFixed(2)} m`);
  HILLSIDE.strips.forEach(([outer, z0, z1], s) => {
    let players = 0;
    const n = { slotAsked: 0, slotOpen: 0, slotStrict: 0, slotHurtsPlayers: 0, flankAsked: 0, flankOpen: 0, flankStrict: 0 };
    const rise: number[] = [], ex: string[] = [];
    for (let z = z0 + 1; z < z1 - 1; z += 1) for (const d of [1, 2, 3, 4]) {
      const x = outer + 1 + d, g = ph.groundHeight(x, z, 74);
      if (!Number.isFinite(g.y) || hazardAt(ph, { x, y: g.y, z })) continue;
      const p = { x, y: g.y, z };
      players++;
      let any = false;
      for (let i = 0; i < 64; i++) {
        const a = (i * Math.PI) / 32;
        for (const r of [ringRadius(), ringRadius() + TACTICS.outerRingStep]) { // (the squad's two rings)
          const q = { x: x + Math.sin(a) * r, y: p.y, z: z + Math.cos(a) * r };
          if (q.x >= outer) continue; // (beyond the wall's outer face)
          n.slotAsked++;
          rise.push(innerSupport(ph, q.x, q.z, p.y + 1) - p.y);
          const at = slot.call({ center: p }, ph, q);
          if (!at) continue;
          n.slotOpen++;
          any = true;
          if (!hazardAt(ph, at, STEER.hazardMargin)) n.slotStrict++;
          if (ex.length < 2) ex.push(`player (${x.toFixed(1)}, ${p.y.toFixed(1)}, ${z.toFixed(1)}) slot (${q.x.toFixed(1)}, ${at.y.toFixed(1)}, ${q.z.toFixed(1)})`);
        }
        for (const r of [1.6, 2.2]) {
          const q = { x: x + Math.sin(a) * r, y: p.y, z: z + Math.cos(a) * r };
          if (q.x >= outer) continue;
          n.flankAsked++;
          if (!flank.call({ pos: p, onSurface: () => ({ clipped: false }) }, { physics: ph } as SimContext, q)) continue;
          n.flankOpen++;
          if (!hazardAt(ph, q)) n.flankStrict++;
        }
      }
      if (any) n.slotHurtsPlayers++;
    }
    rise.sort((a, b) => a - b);
    const at = (f: number) => (rise.length ? rise[Math.floor((rise.length - 1) * f)].toFixed(2) : '-');
    console.log(`COUNT ${NAMES[s]}: ${players} players; slots beyond the wall ${n.slotAsked}, accepted ${n.slotStrict} with the zone, ${n.slotOpen} passed over (for ${n.slotHurtsPlayers} players); flank points beyond ${n.flankAsked}, accepted ${n.flankStrict} and ${n.flankOpen}; ground there against his floor ${at(0)} / ${at(0.5)} / ${at(1)} m; ${ex.join('; ')}`);
  });
});
