// THE FORT SHRINE ON THE NEAR SIDE OF THE RIVER (the lead's ruling on the user's bug: "falling in the fort shrine spawned
// me in this weird section, it should take you back across the river"): its resume pose stood in the barracks' west room
// inside the King's fort, armed from the toll bridge — so a death resumed him inside the arena. Now it stands at the
// bridge's east end on open ground facing the bridge, armed as he passes it and across the deck only; and every resume
// shrine is held to `shrineResumeProblems` (open ground, outside every fort, walkable from its zones without a fort).
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { shrineSpotProblem } from '../shrines';
import { ascentMainLine, buildAscent } from './build';
import { buildJourney } from './journey';
import { shrineResumeProblems } from './validate';

const T = { timeout: 1_200_000 };
describe('resume shrines', () => {
  for (const [name, build, seeds] of [['today', buildAscent, [1, 2, 3, 7, 42]], ['the journey', buildJourney, [1, 2, 3]]] as const)
    for (const seed of seeds)
      it(`${name} seed ${seed}: the Fort shrine at the bridge's near end, facing it, armed by the deck only; every shrine passes the resume rule`, T, () => {
        const l = (build as (s: number) => ReturnType<typeof buildAscent>)(seed);
        const cp = l.checkpoints.find((c) => c.shrine && c.name === 'Fort shrine')!;
        expect(cp).toBeTruthy();
        expect([cp.pos.x, cp.pos.z]).toEqual([35, -145]);
        expect(cp.yaw).toBeCloseTo(-Math.PI / 2, 2);
        expect((cp.activateZones ?? []).map((b) => [b.min.x, b.min.z, b.max.x, b.max.z])).toEqual([[18.5, -147.5, 31, -142.5]]);
        const f1 = l.forts.find((f) => f.id === 1)!;
        expect(cp.pos.x > f1.bounds.max.x || cp.pos.x < f1.bounds.min.x || cp.pos.z > f1.bounds.max.z || cp.pos.z < f1.bounds.min.z).toBe(true);
        expect(shrineResumeProblems(l)).toEqual([]);
        // the rule bites: the old pose (the barracks' west room) fails all three of its parts
        const old = { ...cp.pos };
        cp.pos = { x: -10.9, y: 6.02, z: -159.2 };
        const p = shrineResumeProblems(l).join('\n');
        cp.pos = old;
        expect(p).toMatch(/not on open ground/);
        expect(p).toMatch(/inside fort 1/);
        expect(p).toMatch(/not walkable from its activation zone/);
        // (the reviewer's case: the deck zone's west edge widened 18.5 → 17 reaches into the fort — its whole footprint is checked)
        const z0 = cp.activateZones![0];
        const x0 = z0.min.x;
        z0.min.x = 17;
        const q = shrineResumeProblems(l).join('\n');
        z0.min.x = x0;
        expect(q).toMatch(/an activation zone \(x 17…31[^)]*\) reaches into fort 1's box/);
        if (name === 'the journey') {
          // the palace's Forecourt shrine alone may stand 1.5 m from its wall: the same spot under another shrine's name fails
          const fc = l.checkpoints.find((c) => c.name === 'Forecourt shrine')!;
          fc.name = 'Garden gate shrine';
          const n = shrineResumeProblems(l).join('\n');
          fc.name = 'Forecourt shrine';
          expect(n).toMatch(/Garden gate shrine[^\n]*not on open ground[^\n]*1\.59 m away/);
          // and the wider search (70 m) still finds a zone with no way back: the Garden gate's, moved up onto the outer curtain (a
          // sheer wall 18 m over the ground, 40 m of its top with nothing beside it)
          const gg = l.checkpoints.find((c) => c.name === 'Garden gate shrine')!;
          const top = l.solids.find((s) => s.tag === 'curtain' && s.box.min.x < 40 && s.box.max.x > 50)!.box;
          const was = gg.activateZones;
          gg.activateZones = [{ min: { x: 45, y: top.max.y - 0.5, z: top.min.z + 0.5 }, max: { x: 49, y: top.max.y + 3, z: top.max.z - 0.5 } }];
          const w = shrineResumeProblems(l).join('\n');
          gg.activateZones = was;
          expect(w).toMatch(/Garden gate shrine[^\n]*not walkable from its activation zone/);
          expect(shrineResumeProblems(l)).toEqual([]);
        }
        // (the archer exception is the Fort shrine's ALONE: the same stand under any other shrine's name fails on fort 1's post archer)
        const phys = new PhysicsWorld(l);
        const ch = ascentMainLine();
        expect(shrineSpotProblem(l, phys, ch, cp.pos.x, cp.pos.y, cp.pos.z, undefined, [], 'Fort shrine')).toBeNull();
        expect(shrineSpotProblem(l, phys, ch, cp.pos.x, cp.pos.y, cp.pos.z, undefined, [], 'Pond shrine')).toMatch(/enemy \d+ (sees it|[\d.]+ m away)/);
      });
});
