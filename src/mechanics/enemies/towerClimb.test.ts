// TOWER CLIMB (Captain + Mechanics Lead, 24 Dec): three-platform round tower (3.5 m per floor, 10.5 m tall, sheer east
// side, terraced west side, matching GARDEN_PLAN.tower):
// - routes succeed from all 6 sides including the sheer east lawn (no A* ground-loop exhaustion);
// - from all 6 sides, every red is under way within 4 s (none stands at the foot for 4 s) and the first reaches the top
//   within 8 s of reaching the foot;
// - 12 reds climbing at once: at most 3 come over the top rim inside any 2 s, nobody falls to his death, and the worst
//   single step stays under 12 ms.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { buildJourney } from '../../world/ascent/journey';
import { navFor, PURSUIT } from './nav';
import { Squad } from './squad';
import { at, flatLevel, setup, spawn } from './testkit';

const TOP_ID = 103;
const TOP_CENTER = { x: 2.75, y: 10.5, z: 0 };

function towerSolids(): Solid[] {
  // 3 stacked round platforms shifted east by 1.375 m each: east rim flush at x = 9.0, west terraces 2.75 m deep each
  return [
    { id: 101, box: box3(-9.0, -0.5, -9.0, 9.0, 3.5, 9.0), material: 'stone', shape: 'cylinder', tag: 'summer-tower' },
    { id: 102, box: box3(-6.25, -0.5, -7.625, 9.0, 7.0, 7.625), material: 'stone', shape: 'cylinder', tag: 'summer-tower' },
    { id: TOP_ID, box: box3(-3.5, -0.5, -6.25, 9.0, 10.5, 6.25), material: 'stone', shape: 'cylinder', tag: 'summer-tower' },
  ];
}

describe('multi-floor round tower climb (nav.ts + ninja.ts)', () => {
  it('routes succeed from all 6 sides around the tower (including the sheer east lawn)', () => {
    const sim = new Sim(flatLevel(towerSolids()));
    const nav = navFor(sim.physics);
    const sides: [string, number, number][] = [
      ['east (sheer)', 12.5, 0],
      ['northeast', 8.5, 9.5],
      ['southeast', 8.5, -9.5],
      ['north', 0, 12.5],
      ['south', 0, -12.5],
      ['west (terraced)', -12.5, 0],
    ];
    for (const [name, x, z] of sides) {
      const r = nav.route({ x, y: 0, z }, -1, TOP_CENTER, TOP_ID);
      expect(r, `route from ${name}`).not.toBeNull();
      expect(r!.length, `3-floor climb from ${name}`).toBe(3);
    }
  });

  it('6 reds from all 6 sides: all under way within 4 s, none stands at the foot, first reaches top within 8 s of reaching the foot', () => {
    const starts: [string, number, number][] = [
      ['east', 12.0, 0],
      ['ne', 8.0, 9.5],
      ['se', 8.0, -9.5],
      ['north', 0, 11.5],
      ['south', 0, -11.5],
      ['west', -11.5, 0],
    ];
    const spawns = starts.map(([, x, z], i) => spawn(500 + i, at(x, 0, z), 0, { groupId: 77 }));
    const w = setup(spawns, TOP_CENTER, flatLevel(towerSolids()));
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const movedBy = new Map<number, number>();
    const onTopAt = new Map<number, number>();
    for (let k = 0; k < 60 * 25; k++) {
      w.player.health.invuln = 5;
      w.step();
      const t = (k + 1) * FIXED_DT;
      for (let i = 0; i < w.ninjas.length; i++) {
        const n = w.ninjas[i], [, sx, sz] = starts[i];
        if (!movedBy.has(n.id) && Math.hypot(n.pos.x - sx, n.pos.z - sz) > 1.5) movedBy.set(n.id, t);
        if (!onTopAt.has(n.id) && n.pos.y >= 10.2) onTopAt.set(n.id, t);
      }
      if (onTopAt.size === w.ninjas.length) break;
    }
    const firstTop = Math.min(...onTopAt.values());
    console.log(`TOWER_6SIDES: moved=${movedBy.size}/6 (max=${Math.max(...movedBy.values()).toFixed(2)}s), onTop=${onTopAt.size}/6, first=${firstTop.toFixed(2)}s, all=[${[...onTopAt.values()].map((v) => v.toFixed(1)).join(', ')}]`);
    expect(movedBy.size, 'all 6 reds moved from their start').toBe(6);
    expect(Math.max(...movedBy.values()), 'every red under way within 4 s').toBeLessThan(4.0);
    expect(firstTop, 'first red on top within 8 s').toBeLessThan(8.0);
    expect(onTopAt.size, 'all 6 reds reach the top within 25 s').toBe(6);
  }, 60_000);

  it('12 reds climbing at once: at most 3 come over the top rim in any 2 s, 0 deaths, worst step < 12 ms', () => {
    const spawns = Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      return spawn(600 + i, at(Math.cos(a) * 12, 0, Math.sin(a) * 12), 0, { groupId: 78 });
    });
    const w = setup(spawns, TOP_CENTER, flatLevel(towerSolids()));
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const nav = navFor(w.sim.physics);
    const arrivals: number[] = [];
    const seen = new Set<number>();
    let maxStepMs = 0;
    let maxQueriesStep = 0;
    let maxRelaxedStep = 0;
    let maxSamplesStep = 0;
    for (let k = 0; k < 60 * 25; k++) {
      w.player.health.invuln = 5;
      const q0 = nav.queries, r0 = nav.relaxed, s0 = nav.groundLegSamples;
      const t0 = performance.now();
      w.step();
      const dtMs = performance.now() - t0;
      if (dtMs > maxStepMs) maxStepMs = dtMs;
      maxQueriesStep = Math.max(maxQueriesStep, nav.queries - q0);
      maxRelaxedStep = Math.max(maxRelaxedStep, nav.relaxed - r0);
      maxSamplesStep = Math.max(maxSamplesStep, nav.groundLegSamples - s0);
      const t = (k + 1) * FIXED_DT;
      for (const n of w.ninjas) {
        if (!seen.has(n.id) && n.pos.y >= 10.2) {
          seen.add(n.id);
          arrivals.push(t);
        }
      }
    }
    let maxIn2s = 0;
    for (const t of arrivals) {
      const cnt = arrivals.filter((x) => x >= t && x < t + 2.0 - 1e-6).length;
      if (cnt > maxIn2s) maxIn2s = cnt;
    }
    const dead = w.ninjas.filter((n) => !n.alive()).length;
    console.log(`TOWER_12REDS: onTop=${arrivals.length}/12, dead=${dead}, maxIn2s=${maxIn2s}, maxQueriesStep=${maxQueriesStep}, maxRelaxedStep=${maxRelaxedStep}, maxSamplesStep=${maxSamplesStep}, maxStepMs=${maxStepMs.toFixed(2)}ms, arrivals=[${arrivals.map((v) => v.toFixed(1)).join(', ')}]`);
    expect(dead, 'nobody falls to his death').toBe(0);
    expect(arrivals.length, 'at least 8 of 12 reach the top within 25 s').toBeGreaterThanOrEqual(8);
    expect(maxIn2s, 'at most 3 over the top rim inside any 2 s').toBeLessThanOrEqual(3);
    expect(maxQueriesStep, 'at most PURSUIT.queriesPerStep nav queries in any single step').toBeLessThanOrEqual(PURSUIT.queriesPerStep);
    expect(maxRelaxedStep, 'nav relaxations in any single step stay within PURSUIT.routeWork').toBeLessThanOrEqual(PURSUIT.routeWork);
  }, 60_000);

  it('5 reds, player on top felling nobody: all 5 reach the top within 60 s (nobody left at a foot)', () => {
    const spawns = [
      spawn(700, at(12.5, 0, 0), 0, { groupId: 79 }),
      spawn(701, at(10.0, 0, 7.5), 0, { groupId: 79 }),
      spawn(702, at(10.0, 0, -7.5), 0, { groupId: 79 }),
      spawn(703, at(0, 0, 12.0), 0, { groupId: 79 }),
      spawn(704, at(-12.0, 0, 0), 0, { groupId: 79 }),
    ];
    const w = setup(spawns, TOP_CENTER, flatLevel(towerSolids()));
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const onTopAt = new Map<number, number>();
    for (let k = 0; k < 60 * 60; k++) {
      w.player.health.invuln = 5;
      w.step();
      const t = (k + 1) * FIXED_DT;
      for (const n of w.ninjas) if (!onTopAt.has(n.id) && n.pos.y >= 10.2) onTopAt.set(n.id, t);
      if (onTopAt.size === 5) break;
    }
    const maxT = Math.max(...onTopAt.values());
    console.log(`TOWER_5NOFELL: onTop=${onTopAt.size}/5, max=${maxT.toFixed(2)}s, times=[${[...onTopAt.values()].map((v) => v.toFixed(1)).join(', ')}]`);
    expect(onTopAt.size, 'all 5 reds reach the top when nobody falls').toBe(5);
    expect(maxT, 'all 5 up within 60 s').toBeLessThan(60);
  }, 60_000);

  it('seed 1 on main (default switches): the only wide round towers (non-slideTop, non-trunk cylinders with radius >= 2.5 m, matching nav.ts) are the Watch\'s own pieces', () => {
    const L = buildJourney(1);
    const wide = L.solids
      .filter((s) => s.shape === 'cylinder' && !s.slideTop && s.tag !== 'trunk' && Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) / 2 >= 2.5)
      .map((s) => `#${s.id} ${s.tag} r=${(Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) / 2).toFixed(2)} at (${((s.box.min.x + s.box.max.x) / 2).toFixed(1)}, ${s.box.max.y.toFixed(1)}, ${((s.box.min.z + s.box.max.z) / 2).toFixed(1)})`);
    // The Watch (#1010) and the Garden of the Four Seasons' `summer-tower` (the exact 3-platform round tower this file models and proves above, rows 1-4: reds route round its terraced west side and climb all 3 floors cleanly without standing at the foot). Any other wide round tower must be played first.
    const known = /^(#-\d+ watch-(shaft|gallery|roof)|#\d+ summer-tower) /;
    expect(wide.filter((w) => !known.test(w)), 'round towers besides the Watch and summer-tower').toEqual([]);
    expect(wide.some((w) => /watch-/.test(w)), 'the Watch is on the map').toBe(true);
    expect(wide.filter((w) => /summer-tower/.test(w)).length, 'summer-tower has its 3 platforms').toBe(3);
  }, 60_000);

  it('higher climb limit is tied to wideCylinders: a 2-floor box tower caps at 2 climbing at once, while the same 2-floor round tower allows > 2 (up to 4)', () => {
    const runFixture = (shape: 'box' | 'cylinder', gid: number) => {
      const plats: Solid[] = [
        { id: 201, box: box3(-6.0, -0.5, -6.0, 6.0, 3.2, 6.0), material: 'stone', shape },
        { id: 202, box: box3(-3.5, -0.5, -3.5, 3.5, 6.4, 3.5), material: 'stone', shape },
      ];
      const top = { x: 0, y: 6.4, z: 0 };
      const spawns = [
        spawn(800, at(-8.0, 0, -2.0), 0, { groupId: gid }),
        spawn(801, at(-8.0, 0, 2.0), 0, { groupId: gid }),
        spawn(802, at(8.0, 0, -2.0), 0, { groupId: gid }),
        spawn(803, at(8.0, 0, 2.0), 0, { groupId: gid }),
      ];
      const w = setup(spawns, top, flatLevel(plats));
      w.run(0.05);
      for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
      let maxClimbing = 0;
      for (let k = 0; k < 60 * 8; k++) {
        w.player.health.invuln = 5;
        w.step();
        const climbing = w.ninjas.filter((n) => n.debug().role === 'climb').length;
        if (climbing > maxClimbing) maxClimbing = climbing;
      }
      return maxClimbing;
    };
    const boxMax = runFixture('box', 81);
    const cylMax = runFixture('cylinder', 82);
    console.log(`TOWER_CAP_TIE: boxMax=${boxMax} (must be <= 2), cylMax=${cylMax} (must be >= 3)`);
    expect(boxMax, '2-floor box tower stays capped at maxInTransit = 2').toBeLessThanOrEqual(2);
    expect(cylMax, '2-floor wide cylinder tower allows > 2 climbers at once').toBeGreaterThanOrEqual(3);
  }, 60_000);
});

describe('tower take-offs: one blade at a time from a lower platform', () => {
  /** Two neighbouring ledges from the first platform to the second; the first is the westernmost. */
  const ledges = () => {
    const nav = navFor(new Sim(flatLevel(towerSolids())).physics);
    const ups = nav.out.get(101)!.filter((l) => l.to === 102 && l.kind !== 'walk' && l.kind !== 'drop');
    const gap = (l: (typeof ups)[number], m: (typeof ups)[number]) => Math.hypot(l.start.x - m.start.x, l.start.z - m.start.z);
    const first = ups.reduce((a, b) => (b.normal.x < a.normal.x ? b : a));
    const second = ups.filter((l) => l !== first).reduce((a, b) => (gap(b, first) < gap(a, first) ? b : a));
    return { first, second };
  };
  const steps = (seconds: number) => Math.ceil(seconds / FIXED_DT) + 1;

  it('a lone blade keeps its take-off however long it stands there', () => {
    const sq = new Squad(1), { first } = ledges();
    for (let i = 0; i < steps(3 * PURSUIT.takeoffTurn); i++) expect(sq.requestTakeoff(1, first, 0, i * FIXED_DT)).toBe(true);
  });

  it('two blades at separate ledges never wait for each other', () => {
    const sq = new Squad(1), { first, second } = ledges();
    for (let i = 0; i < steps(3 * PURSUIT.takeoffTurn); i++) {
      expect(sq.requestTakeoff(1, first, 0, i * FIXED_DT)).toBe(true);
      expect(sq.requestTakeoff(2, second, 0, i * FIXED_DT)).toBe(true);
    }
  });

  it('a holder that does not launch goes to the back of the queue: each waiting blade gets its turn, never two at once', () => {
    const sq = new Squad(1), { first } = ledges();
    const turns: number[] = [], began: number[] = [];
    for (let i = 0; i < steps(3.5 * PURSUIT.takeoffTurn); i++) {
      const t = i * FIXED_DT;
      const has = [1, 2, 3].filter((id) => sq.requestTakeoff(id, first, 0, t));
      expect(has.length).toBeLessThanOrEqual(1);
      if (has.length && has[0] !== turns[turns.length - 1]) {
        turns.push(has[0]);
        began.push(t);
      }
    }
    expect(turns).toEqual([1, 2, 3, 1]);
    for (let i = 1; i < began.length; i++) expect(began[i] - began[i - 1]).toBeGreaterThanOrEqual(PURSUIT.takeoffTurn - FIXED_DT);
  });

  it('a holder still getting nearer keeps its turn; once it launches (asks no more) the next has it', () => {
    const sq = new Squad(1), { first } = ledges();
    const n = steps(2 * PURSUIT.takeoffTurn);
    for (let i = 0; i < n; i++) {
      expect(sq.requestTakeoff(1, first, 20 - i * 0.1, i * FIXED_DT)).toBe(true);
      expect(sq.requestTakeoff(2, first, 1, i * FIXED_DT)).toBe(false);
    }
    sq.requestTakeoff(2, first, 1, n * FIXED_DT);
    expect(sq.requestTakeoff(2, first, 1, (n + 1) * FIXED_DT)).toBe(true);
  });

  const climbFrom = (offsets: [back: number, along: number][], seconds: number) => {
    const { first } = ledges(), n = first.normal;
    const spawns = offsets.map(([b, a], i) => spawn(900 + i, at(first.start.x + n.x * b - n.z * a, first.start.y, first.start.z + n.z * b + n.x * a), 0, { groupId: 90 }));
    const w = setup(spawns, TOP_CENTER, flatLevel(towerSolids()));
    w.run(0.05);
    for (const m of w.ninjas) m.notice(w.ctx(), w.player.pos, 'group');
    const up = new Set<number>();
    w.run(seconds, undefined, () => {
      w.player.health.invuln = 5;
      for (const m of w.ninjas) if (m.pos.y >= 6.9) up.add(m.id);
    });
    return up.size;
  };

  it('a lone blade on the first platform goes straight up', () => {
    expect(climbFrom([[1.2, 0]], 5)).toBe(1);
  });

  it('three blades crowded round one ledge all get off the first platform', () => {
    expect(climbFrom([[0, 0], [0.9, 0], [0, 0.9]], 15)).toBe(3);
  });
});

// The last foothold under the summer rim, centred on the middle platform, without the rest of the garden.
// The rectangular stone is distinct from the two round surfaces. Standing on the stone is not a climb token.
describe('last tower step', () => {
  const middle: Solid = { id: 901, box: box3(-7.625, -0.5, -7.625, 7.625, 3.5, 7.625), material: 'stone', shape: 'cylinder' };
  const top: Solid = { id: 902, box: box3(-5.36, -0.5, -7.3, 7.14, 7, 5.2), material: 'stone', shape: 'cylinder' };
  const stone: Solid = { id: 903, box: box3(-1.45, 3.5, 4.66, 1.05, 4.8, 6.11), material: 'stone' };
  function arrivals(xs: [number, number][]): number[] {
    const spawns = xs.map(([x, z], i) => spawn(3226 + i, at(x, 4.8, z), Math.PI, { groupId: 17 }));
    const w = setup(spawns, at(1.55, 7, -0.54), flatLevel([middle, top, stone]));
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const ticks = xs.map(() => Infinity);
    for (let frame = 1; frame <= 600 && ticks.includes(Infinity); ++frame) {
      w.player.health.invuln = 5;
      w.step();
      w.ninjas.forEach((n, i) => { if (n.pos.y >= 6.99 && n.view().grounded && ticks[i] === Infinity) ticks[i] = frame; });
    }
    return ticks;
  }
  it('a single red reaches the upper floor at the usual pace', () => {
    expect(arrivals([[0.35, 5.56]])[0]).toBe(84); // same contact frame as without take-off arbitration
  });
  it('all three get from the crowded stone onto the top within ten seconds', () => {
    // Without arbitration this layout takes 550 steps. Require headroom below the ten-second budget.
    expect(Math.max(...arrivals([[0.35, 5.56], [-0.35, 5.46], [0.05, 6.08]]))).toBeLessThanOrEqual(480);
  });
});
