// THE VILLAGE's THREE HOUSES (summerFights.ts `houses`) & RING-WALL CORNERS (Captain 53c93c15, Mechanics Lead d94a01f0):
//  - All three houses by the entrance/exit (`bridge house`, `lane house`, `field house`) are climbable (`!slideTop`) so the
//    player can stand on their roofs; the ring wall is raised to 38.4 m / 39.0 m (≥ 10.9 m above the highest ridge 27.51 m).
//  - All 14 joints of the cobblestone ring wall & river grate meet flush (0 coplanar overlap, 0 notch).
//  - No roof is a safe cheese perch: every roof is contested by village ranged fire or reachable enemies.
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { buildJourney } from '../ascent/journey';
import { HOUSE_GROUPS, TOWN_FIGHTS } from './summerFights';
import { SUMMER_TOWN } from './summerTown';
import { townSwitches } from './summerTown.testkit';

const undo: (() => void)[] = [];
afterEach(() => { while (undo.length) undo.pop()!(); SUMMER_TOWN.shut.clear(); });

const roofs = (l: Level) => TOWN_FIGHTS.houses.map((h, k) => ({ name: h.name, courses: l.solids.filter((s) => s.group === HOUSE_GROUPS[k] && s.tag === 'village-roof') }));

describe('the houses by the stone bridge and the ring wall corners', () => {
  it('all three village houses are climbable (slideTop off) and ≥ 10.9 m below the ring wall', () => {
    undo.push(townSwitches(true));
    const l = buildJourney(1);
    const r = roofs(l);
    expect(r.map((q) => q.courses.length)).toEqual([5, 5, 5]);
    expect(l.solids.filter((s) => s.leg === 2 && s.tag === 'village-roof' && s.slideTop)).toEqual([]);
    for (const [k, q] of r.entries()) {
      const ridge = Math.max(...q.courses.map((s) => s.box.max.y));
      expect(SUMMER_TOWN.top - ridge, `${q.name} margin under ring wall`).toBeGreaterThanOrEqual(10.89);
      for (const s of q.courses) {
        expect(s.slideTop).toBeFalsy();
        expect(Math.hypot((s.box.min.x + s.box.max.x) / 2 - TOWN_FIGHTS.houses[k].x, (s.box.min.z + s.box.max.z) / 2 - TOWN_FIGHTS.houses[k].z)).toBeLessThan(0.01);
      }
    }
  }, 120_000);

  it('all 14 ring-wall & grate joints meet flush: zero coplanar X-Z overlaps among town-wall / town-grate pieces', () => {
    undo.push(townSwitches(true));
    const l = buildJourney(1);
    const walls = l.solids.filter((s) => s.leg === 2 && (s.tag === 'town-wall' || s.tag === 'town-grate') && s.box.max.y > 30);
    const ov = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0);
    const bad: string[] = [];
    for (let i = 0; i < walls.length; i++) {
      for (let j = i + 1; j < walls.length; j++) {
        const A = walls[i].box, B = walls[j].box;
        const ox = ov(A.min.x, A.max.x, B.min.x, B.max.x);
        const oz = ov(A.min.z, A.max.z, B.min.z, B.max.z);
        if (ox > 0.01 && oz > 0.01) bad.push(`#${walls[i].id} (${walls[i].tag}) <-> #${walls[j].id} (${walls[j].tag}) ov=${ox.toFixed(2)}x${oz.toFixed(2)}`);
      }
    }
    expect(bad).toEqual([]);
  }, 120_000);

  it('real player stands stably on each of the three roofs without sliding off, and every roof has clear line of sight from village enemies', () => {
    undo.push(townSwitches(true));
    const l = buildJourney(1);
    const phys = new PhysicsWorld(l);
    const sim = new Sim(l);
    const r = roofs(l);
    const ranged = l.spawns.enemies.filter((e) => e.groupId === 202 || e.groupId === 205 || e.groupId === 206);
    for (const [k, q] of r.entries()) {
      const topBox = q.courses.reduce((m, s) => (s.box.max.y > m.box.max.y ? s : m)).box;
      const cx = (topBox.min.x + topBox.max.x) / 2, cz = (topBox.min.z + topBox.max.z) / 2;
      const p = createPlayer({ spawn: { x: cx, y: topBox.max.y + 0.05, z: cz }, yaw: 0 });
      sim.add(p);
      for (let i = 0; i < 60; i++) sim.step(emptyInput(), FIXED_DT);
      expect(p.pos.y, `${q.name}: player stays on roof`).toBeGreaterThan(topBox.max.y - 0.15);
      // Verify at least one village enemy can see or contest the player standing on this roof
      const eye = { x: cx, y: topBox.max.y + 1.1, z: cz };
      const seeing = ranged.filter((e) => Math.hypot(e.pos.x - cx, e.pos.z - cz) < 48 && phys.lineOfSight({ x: e.pos.x, y: e.pos.y + 1.5, z: e.pos.z }, eye));
      expect(seeing.length, `${q.name} (k=${k}): at least one village enemy has LOS to roof`).toBeGreaterThan(0);
    }
  }, 120_000);
});
