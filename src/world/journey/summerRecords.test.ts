// LEG 2's RECORDS WITH THE WALLED VILLAGE (summerRoad.ts `townRoad`): what the build keeps about leg 2 (`JOURNEY_PARTS`) says what
// stands on the finished level, so main's own validator (`journeyProblems`) reads the village and not the old road; the build writes into
// none of leg 2's shared constants; and half a village throws. Every printed row starts with `RECORDS`.
import { afterEach, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { FALLS_HILL_ON } from '../fallsHill';
import { LEG2_ROAD } from '../relief.draft';
import { RING_GROUND_ON } from '../ringGround';
import { quietStartProblem, SHRINE } from '../shrines';
import { LEG2, LEG2_ROAD_IDS } from './leg2';
import { TOWN_FIGHTS } from './summerFights';
import { TOWN_ROAD, TOWN_STARTS, TOWN_TAKES } from './summerRoad';
import { SUMMER_TOWN_ON } from './summerTown';
import { SUMMER_WOOD_ON, summerSwitches } from './summerWood';
import { journeyProblems } from './validate';

const undo: (() => void)[] = [];
afterEach(() => { while (undo.length) undo.pop()!(); });
const build = (on: boolean, seed: number): Level => { undo.push(summerSwitches(on)); return buildJourney(seed); };
const leg2Of = (l: Level) => JOURNEY_PARTS.get(l)!.legs.find((q) => q.leg === 2)!;
const problems = (l: Level) => journeyProblems(l, leg2Of(l), JOURNEY_PARTS.get(l)!.ctx);
const print = (what: string, rows: string[]) => console.log([`RECORDS ${what}: ${rows.length} problems`, ...rows.map((q) => `RECORDS   ${q}`)].join('\n'));

describe("leg 2's records with the walled village", () => {
  for (const seed of [1, 8]) {
    it(`seed ${seed}: the validator finds nothing on the finished level`, () => {
      const was = problems(build(false, seed));
      print(`seed ${seed}, all off`, was);
      // (seed 1 is clean on main: `ascent/journey.test.ts`. Seed 8 is not held there: its row is printed)
      if (seed === 1) expect(was).toEqual([]);
      const now = problems(build(true, seed));
      print(`seed ${seed}, all on`, now);
      expect(now).toEqual([]);
    }, 240_000);

    it(`seed ${seed}: every record stands on the level, and nothing that left is in them`, () => {
      const l = build(true, seed);
      const s = leg2Of(l);
      const C = s.checks;
      const by = new Map(l.spawns.enemies.map((e) => [e.id, e]));
      expect(s.squads.map((q) => q.key)).toEqual(['F0', 'J2']);
      expect(s.squads.map((q) => q.members.map((m) => m.id))).toEqual([[2000, 2001], [2005, 2007, 2008, 2010]]);
      for (const q of s.squads) for (const m of q.members) expect(by.get(m.id!), `${m.id}`).toEqual({ ...m, groupId: s.applied!.groups[q.key], leg: 2 });
      expect(Object.keys(s.applied!.groups)).toEqual(['F0', 'J2']);
      expect(C.fights.map((f) => f.key)).toEqual(['F0', 'J2']);
      expect(C.buildings.map((b) => b.name)).not.toEqual(expect.arrayContaining(['farmstead A']));
      expect(C.buildings.map((b) => b.name)).not.toEqual(expect.arrayContaining(['farmstead B']));
      for (const b of C.buildings) expect(l.solids.some((q) => q.group === b.group && q.box.min.x === b.body.min.x && q.box.min.z === b.body.min.z), b.name).toBe(true);
      const shrine = TOWN_FIGHTS.shrines.outside;
      // Updated for renamed outside shrine ('Village gate shrine', Captain bb9f176c)
      expect(C.shrines.map((q) => q.name)).toEqual(['Village gate shrine', 'Spur shrine']);
      for (const q of C.shrines) expect(l.checkpoints.filter((c) => c.shrine && c.name === q.name).map((c) => [c.pos.x, c.pos.z])).toEqual([[q.x, q.z]]);
      for (const c of s.checkpoints) expect(l.checkpoints.find((q) => q.leg === 2 && q.name === c.name), c.name).toMatchObject({ ...c });
      // the camp's archer is reached by climbing her stand
      const archer = by.get(TOWN_FIGHTS.camp.archer.id)!;
      expect(s.routes.map((r) => r.end)).toEqual([archer.pos]);
      expect(C.road.slice(0, TOWN_ROAD.length - 1).map((p) => [p.x, p.z])).toEqual(TOWN_ROAD.slice(0, -1).map((p) => [...p]));

      // THE TWO DEBUG STARTS: on the road, on something to stand on, and quiet
      const ph = new PhysicsWorld(l);
      for (const q of TOWN_STARTS) {
        const at = l.sections!.find((p) => p.id === q.id)!;
        expect(s.sections.find((p) => p.id === q.id)).toEqual(at);
        expect([at.name, at.pos.x, at.pos.z]).toEqual([q.name, ...q.at]);
        expect(Math.abs(ph.groundHeight(at.pos.x, at.pos.z, at.pos.y + 0.3).y - at.pos.y), q.id).toBeLessThan(0.05);
        expect(quietStartProblem(l, ph, at.pos.x, at.pos.y, at.pos.z), q.id).toBeNull();
      }

      // (printed only: the validator names one fault a shrine. Who of the bridge guard has a clear line to it within its 30 m is the next it would name)
      const c = l.checkpoints.find((q) => q.name === shrine.name)!;
      const sees = l.spawns.enemies.filter((e) => Math.hypot(e.pos.x - c.pos.x, e.pos.z - c.pos.z) < SHRINE.sight && ph.lineOfSight({ x: e.pos.x, y: e.pos.y + SHRINE.eye, z: e.pos.z }, { x: c.pos.x, y: c.pos.y + SHRINE.chest, z: c.pos.z }));
      console.log(`RECORDS seed ${seed}: a clear line to the ${shrine.name} within ${SHRINE.sight} m: ${sees.map((e) => `${e.id} from ${Math.hypot(e.pos.x - c.pos.x, e.pos.z - c.pos.z).toFixed(1)} m`).join(', ') || 'nobody'}`);
    }, 240_000);
  }

  it("a build with the village changes none of leg 2's shared constants, and a build without it after that is what it was", () => {
    const shared = () => structuredClone({ leg2: LEG2, ids: LEG2_ROAD_IDS, road: LEG2_ROAD, fights: TOWN_FIGHTS, town: TOWN_ROAD, takes: TOWN_TAKES, starts: TOWN_STARTS });
    const record = (l: Level) => JSON.stringify({ ...leg2Of(l), postStretch: undefined });
    const before = shared();
    const off = record(build(false, 1));
    build(true, 1);
    expect(shared()).toEqual(before);
    expect(record(build(false, 1)) === off, "leg 2's record without the village").toBe(true);
  }, 240_000);

  it('half a village throws, and names the ground that is missing; the wood may stay off', () => {
    const half = (off: { on: boolean }[]) => () => {
      undo.push(summerSwitches(true, false));
      for (const s of off) s.on = false;
      return buildJourney(1);
    };
    expect(half([RING_GROUND_ON])).toThrow(/half a village.*RING_GROUND_ON off/);
    expect(half([FALLS_HILL_ON])).toThrow(/half a village.*FALLS_HILL_ON off/);
    expect(half([RING_GROUND_ON, FALLS_HILL_ON])).toThrow(/RING_GROUND_ON and FALLS_HILL_ON off/);
    expect(half([])).not.toThrow();
    expect(half([SUMMER_TOWN_ON])).not.toThrow(); // (its grounds alone are no harm)
  }, 240_000);

  it('the helper puts the four back as they were, one inside the other too', () => {
    const now = () => [SUMMER_TOWN_ON.on, RING_GROUND_ON.on, FALLS_HILL_ON.on, SUMMER_WOOD_ON.on];
    const were = now();
    const a = summerSwitches(true);
    expect(now()).toEqual([true, true, true, true]);
    const b = summerSwitches(false);
    expect(now()).toEqual([false, false, false, false]);
    b();
    expect(now()).toEqual([true, true, true, true]);
    a();
    expect(now()).toEqual(were);
  });
});
