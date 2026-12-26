// THE FORT SHRINE ON THE NEAR SIDE OF THE RIVER (the lead's ruling on the user's bug: "falling in the fort shrine spawned
// me in this weird section, it should take you back across the river"): its resume pose stood in the barracks' west room
// inside the King's fort, armed from the toll bridge — so a death resumed him inside the arena. Now it stands at the
// bridge's east end on open ground facing the bridge, armed as he passes it and across the deck only; and every resume
// shrine is held to `shrineResumeProblems` (open ground, outside every fort, walkable from its zones without a fort).
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { shrineSpotProblem } from '../shrines';
import { SAKURA_MAZE, SAKURA_MAZE_ON } from '../journey/sakuraMaze';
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
        // (with the sakura maze it stands behind the toll gate, beside the deck)
        expect([cp.pos.x, cp.pos.z]).toEqual(name === 'the journey' && SAKURA_MAZE_ON.on ? [...SAKURA_MAZE.shrines.fort] : [35, -145]);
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
          // the palace's Forecourt shrine alone may stand 1.5 m from its wall (now on open ground > 3 m in the reshaped forecourt; verify the rule still bites at 1.90 m under another name)
          const fc = l.checkpoints.find((c) => c.name === 'Forecourt shrine')!;
          const fcPos = { ...fc.pos };
          fc.name = 'Garden gate shrine';
          fc.pos = { x: -20, y: fcPos.y, z: 908.5 };
          const n = shrineResumeProblems(l).join('\n');
          fc.name = 'Forecourt shrine';
          fc.pos = fcPos;
          expect(n).toMatch(/Garden gate shrine[^\n]*not on open ground/);
          // THE LONG SEARCH (70 m) IS THE SANMON SHRINE'S WALL-WALK ZONE'S ALONE: the same zone, its way down over 20 m off, fails under
          // any other shrine's name, and so it does as that shrine's other zone
          const sm = l.checkpoints.find((c) => c.name === 'Sanmon shrine')!, z = sm.activateZones!;
          expect(z.length).toBe(2);
          sm.name = 'Mill shrine';
          const far = shrineResumeProblems(l);
          sm.name = 'Sanmon shrine';
          expect(far.length).toBe(1);
          expect(far[0]).toMatch(/Mill shrine[^\n]*not walkable from its activation zone/);
          sm.activateZones = [z[1], z[0]];
          const other = shrineResumeProblems(l);
          sm.activateZones = z;
          expect(other.length).toBe(1);
          expect(other[0]).toBe(far[0].replace('Mill shrine', 'Sanmon shrine'));
          // and the long search still finds a zone with no way back: that zone, moved up onto the outer curtain (a sheer wall 18 m
          // over the ground, 40 m of its top with nothing beside it)
          const gg = sm;
          const top = l.solids.find((s) => s.tag === 'curtain' && s.box.min.x < 40 && s.box.max.x > 50)!.box;
          const was = gg.activateZones;
          gg.activateZones = [z[0], { min: { x: 45, y: top.max.y - 0.5, z: top.min.z + 0.5 }, max: { x: 49, y: top.max.y + 3, z: top.max.z - 0.5 } }];
          const w = shrineResumeProblems(l).join('\n');
          gg.activateZones = was;
          expect(w).toMatch(/Sanmon shrine[^\n]*not walkable from its activation zone/);
          expect(shrineResumeProblems(l)).toEqual([]);
        }
        // (the archer exception is the Fort shrine's ALONE: the same stand under any other shrine's name fails on fort 1's post archer)
        const phys = new PhysicsWorld(l);
        const ch = ascentMainLine();
        const spot = (as: string) => shrineSpotProblem(l, phys, ch, cp.pos.x, cp.pos.y, cp.pos.z, undefined, [], as);
        if (name === 'the journey' && SAKURA_MAZE_ON.on) {
          // (BEHIND THE SAKURA MAZE'S GATE the general rule does not hold: 11 m from the fort's box, and behind that 10.6 m from the berserker, who keeps the gate and is dead
          //  when it opens. The place is accepted (the Mechanics Lead 18f7cc59, the captain 2799295e), and its quiet is proved by itself, with the gate open and shut:
          //  game/sakuraShrine.test.ts. The rule stays as it is: it still says so here, and another reason first would be news)
          expect(spot('Fort shrine')).toMatch(/^11\.0 m from fort 1's box/);
        } else {
          expect(spot('Fort shrine')).toBeNull();
          expect(spot('Pond shrine')).toMatch(/enemy \d+ (sees it|[\d.]+ m away)/);
        }
      });
});
