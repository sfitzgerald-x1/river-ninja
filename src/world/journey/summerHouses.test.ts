// THE VILLAGE's THREE HOUSES (summerFights.ts `houses`): their roofs are no place to be. Every roof course is dropped on by the real player with
// the shared test, realTries.testkit.ts (from 1.2 m over it, a real touch, then the double jump and the dash he still has, still and at speed): he never
// has a foothold there, and whatever he does after a touch, his feet stay under the tops of the walls by the gates (they are slide-off too: over
// one he needs his feet higher than its top).
import { afterEach, describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import type { Level } from '../../core/contract';
import { buildJourney } from '../ascent/journey';
import { capDrops, realPlayer } from '../realTries.testkit';
import { HOUSE_GROUPS, TOWN_FIGHTS } from './summerFights';
import { SUMMER_TOWN } from './summerTown';
import { townSwitches } from './summerTown.testkit';

const undo: (() => void)[] = [];
afterEach(() => { while (undo.length) undo.pop()!(); SUMMER_TOWN.shut.clear(); });

const roofs = (l: Level) => TOWN_FIGHTS.houses.map((h, k) => ({ name: h.name, courses: l.solids.filter((s) => s.group === HOUSE_GROUPS[k] && s.tag === 'village-roof') }));

describe('the houses by the stone bridge', () => {
  it("leg 2's wide slide-off roofs are exactly these fifteen pieces", () => { // (the fortress's stables, leg 4, have such roofs of their own: stables.ts)
    undo.push(townSwitches(true));
    const l = buildJourney(1);
    const r = roofs(l);
    expect(r.map((q) => q.courses.length)).toEqual([5, 5, 5]);
    expect(l.solids.filter((s) => s.leg === 2 && s.tag === 'village-roof' && s.slideTop).map((s) => s.id).sort()).toEqual(r.flatMap((q) => q.courses.map((s) => s.id)).sort());
    for (const [k, q] of r.entries()) for (const s of q.courses) expect(Math.hypot((s.box.min.x + s.box.max.x) / 2 - TOWN_FIGHTS.houses[k].x, (s.box.min.z + s.box.max.z) / 2 - TOWN_FIGHTS.houses[k].z)).toBeLessThan(0.01);
  }, 120_000);
  for (const seed of [1, 8]) for (const k of [0, 1, 2]) it(`seed ${seed}: the ${TOWN_FIGHTS.houses[k].name}'s roof`, () => {
    undo.push(townSwitches(true));
    SUMMER_TOWN.shut.add('main').add('exit');
    const l = buildJourney(seed);
    SUMMER_TOWN.shut.clear();
    l.spawns.enemies = [];
    const sim = new Sim(l);
    const { courses } = roofs(l)[k];
    const eave = Math.min(...courses.map((s) => s.box.min.y));
    const g = (x: number, z: number) => ({ x, y: sim.physics.groundHeight(x, z, 30).y, z });
    const from = k === 2 ? g(8, 138.5) : g(-22.6, 131);
    // (inside the ring, on the village's side of both gates)
    const inside = (q: { x: number; z: number }) => q.x > -38 && q.x < 60 && q.z > 85 && q.z < 157 && !(q.x < -22 && q.z > 146);
    const { p } = realPlayer(sim);
    const r = capDrops(sim, p, courses.map((s) => s.box), 13, (q) => q.y > eave - 0.2 && courses.some((s) => q.x > s.box.min.x - 0.4 && q.x < s.box.max.x + 0.4 && q.z > s.box.min.z - 0.4 && q.z < s.box.max.z + 0.4),
      { grid: 0.8, back: { from, ok: inside } });
    const walls = l.solids.filter((s) => (s.tag === 'town-wall' || s.tag === 'town-gate-head') && Math.hypot(Math.max(s.box.min.x - TOWN_FIGHTS.houses[k].x, TOWN_FIGHTS.houses[k].x - s.box.max.x, 0), Math.max(s.box.min.z - TOWN_FIGHTS.houses[k].z, TOWN_FIGHTS.houses[k].z - s.box.max.z, 0)) < 45 && s.box.max.y > 30);
    const low = Math.min(...walls.map((s) => s.box.max.y));
    console.log(`HOUSES seed ${seed}, ${TOWN_FIGHTS.houses[k].name}: ${r.touched} of ${r.drops} touched, ${r.unplaced} unplaced, ${r.moves} moves, ${r.doubles} double jumps; highest feet ${r.highest.toFixed(2)}, lowest wall by the gates ${low.toFixed(2)}, roof ${Math.max(...courses.map((s) => s.box.max.y)).toFixed(2)}; footholds ${r.footholds.length}, put back ${r.rescued} (longest ${r.longest} ticks) ${[...r.backAt].map(([a, n]) => `${a} x${n}`).join(' ')}; elsewhere ${r.elsewhere.length}; ${r.faults.length} faults: ${r.faults.slice(0, 4).join(' | ')}`);
    expect(r.touched).toBeGreaterThan(r.drops * 0.8);
    expect(r.doubles).toBeGreaterThan(100);
    expect(r.footholds.length).toBe(0);
    expect(r.highest, 'his feet after a touch, against the lowest wall by the gates').toBeLessThan(low - 0.5);
    expect(r.faults).toEqual([]);
  }, 1_800_000);
});
