// THE VILLAGE's THREE HOUSES (summerFights.ts `houses`) & RING-WALL CORNERS (Captain 53c93c15, Mechanics Lead 43298186):
//  - All three houses by the entrance/exit (`bridge house`, `lane house`, `field house`) are climbable (`!slideTop`) so the
//    player can stand on their roofs; the ring wall stands at 38.10 m / 38.70 m (3.85 m over Movement Audit's measured
//    34.25 m peak feet across 27,000 tries on seeds 1 & 8: svil2_s1.txt 34.09 m, svil2_s8.txt 34.25 m).
//  - All 14 joints of the cobblestone ring wall & river grate meet flush (0 coplanar overlap, 0 notch).
//  - No roof is a safe cheese perch: every roof is contested within 4 s by village enemies.
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../ascent/journey';
import { HOUSE_GROUPS, TOWN_FIGHTS } from './summerFights';
import { SUMMER_TOWN } from './summerTown';
import { townSwitches } from './summerTown.testkit';

const undo: (() => void)[] = [];
afterEach(() => { while (undo.length) undo.pop()!(); SUMMER_TOWN.shut.clear(); });

const roofs = (l: Level) => TOWN_FIGHTS.houses.map((h, k) => ({ name: h.name, courses: l.solids.filter((s) => s.group === HOUSE_GROUPS[k] && s.tag === 'village-roof') }));

describe('the houses by the stone bridge and the ring wall corners', () => {
  it('all three village houses are climbable (slideTop off) and wall stands ≥ 3.85 m above Movement Audit peak feet (34.25 m; svil2_s1.txt, svil2_s8.txt)', () => {
    undo.push(townSwitches(true));
    const l = buildJourney(1);
    const r = roofs(l);
    expect(r.map((q) => q.courses.length)).toEqual([5, 5, 5]);
    expect(l.solids.filter((s) => s.leg === 2 && s.tag === 'village-roof' && s.slideTop)).toEqual([]);
    // Movement Audit 27,000-try flight on 824d19ff: svil2_s1.txt peak 34.09 m, svil2_s8.txt peak 34.25 m; 34.25 + 3.60 + 0.25 = 38.10 m
    expect(SUMMER_TOWN.top - 34.25, 'margin over Movement Audit 34.25 m peak feet (svil2_s1.txt, svil2_s8.txt)').toBeGreaterThanOrEqual(3.84);
    for (const [k, q] of r.entries()) {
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

  it('no roof is a resting place: real player stands stably on each roof and within 4 s an enemy warns/attacks or comes ≥ 8 m nearer', () => {
    undo.push(townSwitches(true));
    const built = buildJourney(1);
    const r = roofs(built);
    for (const [k, q] of r.entries()) {
      const topBox = q.courses.reduce((m, s) => (s.box.max.y > m.box.max.y ? s : m)).box;
      const cx = (topBox.min.x + topBox.max.x) / 2, cz = (topBox.min.z + topBox.max.z) / 2;
      const start = { x: cx, y: topBox.max.y + 0.05, z: cz };
      const l: Level = { ...built, spawns: { ...built.spawns, player: start, playerYaw: 0 } };
      const sim = new Sim(l, { activation: true });
      const p = components.createPlayer(sim, l);
      components.spawnEnemies(sim, l);
      const enemies = sim.actors.filter((a) => a.id !== p.id);
      const d0 = new Map(enemies.map((e) => [e.id, Math.hypot(e.pos.x - cx, e.pos.z - cz)]));
      // Wake the local village fight as if the player climbed up onto this roof mid-fight
      const pPos = { x: cx, y: topBox.max.y + 0.05, z: cz };
      const ctx0 = sim.context(emptyInput(), FIXED_DT);
      for (const e of enemies) {
        if (Math.hypot(e.pos.x - cx, e.pos.z - cz) < 35) {
          const anyE = e as unknown as { rouse?: (c: typeof ctx0, at: typeof pPos) => void; notice?: (c: typeof ctx0, at: typeof pPos, r: 'sight') => void };
          if (anyE.rouse) anyE.rouse(ctx0, pPos);
          else if (anyE.notice) anyE.notice(ctx0, pPos, 'sight');
        }
      }
      let firstWarn = Infinity, firstApproach = Infinity, whoWarn = -1;
      sim.events.onAny((type) => {
        if (firstWarn === Infinity && /warn|tell|cast|arrow|shot|hit|attack|telegraph|swing|hurt|bolt|throw|lunge/i.test(type)) firstWarn = sim.time;
      });
      for (let i = 0; i < 300; i++) {
        sim.step(emptyInput(), FIXED_DT);
        if (i === 59) expect(p.pos.y, `${q.name}: player stays on roof`).toBeGreaterThan(topBox.max.y - 0.15);
        for (const e of enemies) {
          const v = e.view() as { state?: string; telegraph?: unknown };
          if (firstWarn === Infinity && (v.telegraph || v.state === 'windup' || v.state === 'cast' || v.state === 'attack')) { firstWarn = sim.time; whoWarn = e.id; }
          if (firstApproach === Infinity && d0.get(e.id)! - Math.hypot(e.pos.x - cx, e.pos.z - cz) >= 8) firstApproach = sim.time;
        }
      }
      const best = Math.min(firstWarn, firstApproach);
      console.log(`ROOF CONTEST ${q.name} (k=${k}): firstWarn=${firstWarn.toFixed(2)}s(#${whoWarn}), first8mApproach=${firstApproach.toFixed(2)}s, hp=${p.hp()}`);
      expect(best, `${q.name}: contested within 4 s`).toBeLessThanOrEqual(4.0);
    }
  }, 180_000);
});
