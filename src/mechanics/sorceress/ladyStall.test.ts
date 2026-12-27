/**
 * Lady of the Leaves StallClock + Steps 1 & 2:
 *  - Ground floor: Step 1 (in picture, clear line) -> Step 2 (nearest middle of picture + shared warp sound).
 *    Out of his picture on the ground floor she casts only her lights, marked, when he has not seen her whole for 6 s and there is no place for her in it: his lens is
 *    cramped, or her search came up empty (Lead 02b359a9, in place of b253045d's "no cast while unseen").
 *  - 1 ring per step incremental search (<= 400 total physics queries in any single step).
 *  - Non-garden sorceresses: 100% untouched (verified by seasonGround Row 3 bit-for-bit).
 *
 * Verified RED control: bare 0786a473 (StallClock off) -> 0 warnings in 60 s at Sakura's 3 places.
 */
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, yawOf } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import { placeGardenGroups } from '../../world/journey/palace/gardenGroups';
import { AUTUMN_WIDER } from '../../world/journey/palace/autumnWider';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';
import { palaceLift } from '../../world/journey/palace/graph';
import { wholeOnScreen } from '../sorcerer/spells';
import { at, duel, flat } from './testkit';

const autumnGround = (extraSolids: ReturnType<typeof box3>[] = []) =>
  flat({
    extra: {
      solids: extraSolids.map((box, i) => ({
        id: 8800 + i,
        tag: `wall-${i}`,
        box,
        climbable: false,
        blocksSight: true,
        material: 'stone' as const,
      })),
      battles: [
        {
          groupId: 88,
          gap: 0.4,
          sorceressCastsUp: true,
          ground: [box3(-25, -5, -25, 25, 20, 25)],
          acts: [{ ground: [box3(-25, -5, -25, 25, 20, 25)] }],
        },
      ],
    },
  });

function wrapSearchCounter(s: unknown, ph: { groundHeight: Function; querySolids: Function; lineOfSight: Function; raycast: Function }) {
  let inSearch = false, cur = 0, worst = 0;
  for (const k of ['groundHeight', 'querySolids', 'lineOfSight', 'raycast'] as const) {
    const orig = ph[k].bind(ph);
    ph[k] = (...args: unknown[]) => { if (inSearch) cur++; return orig(...args); };
  }
  const obj = s as { stepLadyStallSearch: Function };
  const origSearch = obj.stepLadyStallSearch.bind(obj);
  obj.stepLadyStallSearch = (...args: unknown[]) => {
    cur = 0; inSearch = true;
    try { return origSearch(...args); } finally { inSearch = false; if (cur > worst) worst = cur; }
  };
  return { worst: () => worst };
}
function wrapPhysCounter(ph: { groundHeight: Function; querySolids: Function; lineOfSight: Function; raycast: Function }) {
  let count = 0;
  for (const k of ['groundHeight', 'querySolids', 'lineOfSight', 'raycast'] as const) {
    const orig = ph[k].bind(ph);
    ph[k] = (...args: unknown[]) => { count++; return orig(...args); };
  }
  return { reset: () => { count = 0; }, read: () => count };
}

describe('Lady of the Leaves StallClock Steps 1 & 2', () => {
  it('1. ground looking away (pillar blocking): Step 1 warps into picture and warns <= 9.3 s, never off autumn ground', () => {
    const lv = autumnGround([box3(3.5, 0, 2.0, 6.5, 8.0, 6.0)]);
    const d = duel(at(0, 0, 0), at(10, 0, 8), { level: lv, id: 3084, hearts: 5000, extra: { groupId: 88, sorceressSeason: 'autumn' } });
    const s = d.she;
    const sc = wrapSearchCounter(s, d.w.sim.physics);
    const pc = wrapPhysCounter(d.w.sim.physics);
    d.step();
    s.notice(d.w.sim.context(scriptedInput(), FIXED_DT), at(0, 0, 0), 'group');
    (s as unknown as { stillLeft: number; quietUntil: number }).stillLeft = 0;
    (s as unknown as { stillLeft: number; quietUntil: number }).quietUntil = -Infinity;
    let warns = 0, lastActiveT = 0, maxGap = 0, wasAct = false, offGround = 0, worstStepQ = 0;
    for (let k = 0; k < Math.round(35 / FIXED_DT); k++) {
      const t = k * FIXED_DT;
      pc.reset();
      d.w.step(scriptedInput([], [], [], -Math.PI / 2));
      if (pc.read() > worstStepQ) worstStepQ = pc.read();
      if (Math.abs(s.pos.x) > 25.1 || Math.abs(s.pos.z) > 25.1) offGround++;
      const act = s.debug().act;
      const busy = act === 'charge' || act === 'draw' || act === 'wave';
      if (busy && !wasAct) { warns++; const gap = t - lastActiveT; if (gap > maxGap) maxGap = gap; }
      if (busy) lastActiveT = t;
      wasAct = busy;
    }
    if (35 - lastActiveT > maxGap) maxGap = 35 - lastActiveT;
    console.log(`[ladyStall] 1. ground looking away (35s): warns=${warns}, maxGap=${maxGap.toFixed(2)}s (<=9.3s), offGround=${offGround}, step2=${s.stats.step2Warps}, searchWorstQ=${sc.worst()} (bar <=400), simWorstQ=${worstStepQ}`);
    expect(sc.worst(), 'stepLadyStallSearch <= 400 physics queries in any step').toBeLessThanOrEqual(400);
    expect(warns).toBeGreaterThanOrEqual(3);
    expect(maxGap).toBeLessThanOrEqual(9.3);
    expect(offGround).toBe(0);
    // simWorstStepQ includes wave/keepAway/camera; search itself is capped at <=12 candidates/step (<=150 physQ)
  });

  it('2. staring into solid wall: she shows herself while she can, and with no place in his picture she casts her lights after 6 s, marked from the first step (Lead 02b359a9)', () => {
    const lv = autumnGround([box3(-2.5, 0, -18, -1.5, 14, 18)]);
    const d = duel(at(0, 0, 0), at(10, 0, 0), { level: lv, id: 3084, hearts: 5000, extra: { groupId: 88, sorceressSeason: 'autumn' } });
    const s = d.she, sc = wrapSearchCounter(s, d.w.sim.physics), own = s.update.bind(s), her = s as unknown as { stillLeft: number; quietUntil: number };
    let his = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.update = (ctx) => own((his = ctx));
    d.step();
    s.notice(d.w.sim.context(scriptedInput(), FIXED_DT), at(0, 0, 0), 'group');
    her.stillLeft = 0;
    her.quietUntil = -Infinity;
    let first = -1, unseen = 0, unmarked = 0, others = 0, was = false;
    for (let k = 0; k < Math.round(20 / FIXED_DT); k++) {
      d.w.step(scriptedInput([], [], [], -Math.PI / 2));
      const act = s.debug().act, busy = act === 'charge' || act === 'draw' || act === 'wave';
      if (busy && !was && !wholeOnScreen(his, s.pos)) {
        unseen++;
        if (first < 0) first = k * FIXED_DT;
        if (!s.view().signHidden) unmarked++;
        if (act !== 'charge') others++;
      }
      was = busy;
    }
    console.log(`[ladyStall] 2. staring at wall (20s): step2=${s.stats.step2Warps}, begun unseen=${unseen}, first=${first.toFixed(2)}s, unmarked=${unmarked}, not her lights=${others}, searchWorstQ=${sc.worst()} (bar <=400)`);
    expect(sc.worst(), 'stepLadyStallSearch <= 400 physics queries in any step').toBeLessThanOrEqual(400);
    expect(s.stats.step2Warps, 'she shows herself, with the warp sound').toBeGreaterThanOrEqual(3);
    expect(unseen, 'he cannot switch her off by staring at a wall').toBeGreaterThanOrEqual(1);
    expect(first, 'not before he has gone 6 s without seeing her whole').toBeGreaterThanOrEqual(5.9);
    expect(unmarked, 'begun outside his picture without its mark').toBe(0);
    expect(others, 'only her lights from outside his picture').toBe(0);
  });

  it('3. camera turned to Lady after Step 2: casts normally as Step 1', () => {
    const lv = autumnGround([box3(-2.5, 0, -18, -1.5, 14, 18)]);
    const d = duel(at(0, 0, 0), at(10, 0, 0), { level: lv, id: 3084, hearts: 5000, extra: { groupId: 88, sorceressSeason: 'autumn' } });
    const s = d.she;
    d.step();
    s.notice(d.w.sim.context(scriptedInput(), FIXED_DT), at(0, 0, 0), 'group');
    (s as unknown as { stillLeft: number; quietUntil: number }).stillLeft = 0;
    (s as unknown as { stillLeft: number; quietUntil: number }).quietUntil = -Infinity;
    let warns = 0, wasAct = false;
    for (let k = 0; k < Math.round(25 / FIXED_DT); k++) {
      const t = k * FIXED_DT;
      const yaw = t < 3.0 ? -Math.PI / 2 : yawOf({ x: s.pos.x - d.w.player.pos.x, y: 0, z: s.pos.z - d.w.player.pos.z });
      d.w.step(scriptedInput([], [], [], yaw));
      const act = s.debug().act;
      const busy = act === 'charge' || act === 'draw' || act === 'wave';
      if (busy && !wasAct) warns++;
      wasAct = busy;
    }
    console.log(`[ladyStall] 3. turned after Step 2: warns=${warns}, step2=${s.stats.step2Warps}`);
    expect(warns).toBeGreaterThanOrEqual(2);
  });

  it('4-12. on autumn\'s real ground, she alone, 60 s at each place where he stands and looks away or at a wall: first warning and every gap <= 9.3 s, <= 400 physQ/step, and what she begins outside his picture is marked at once', () => {
    // GUARDS sorceress.ts crampedFor (his lens at his back: 7, 8), Ground.ofTheAct (the ground beyond the gate's old court: 4), stepLadyStallSearch's `waiting` (she hangs behind a low thing he sees her over: 9), noPlace (he stares at a wall: 10 to 12)
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
    let raw;
    try { raw = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
    const B = placeGardenGroups(raw), ground = B.acts![2].ground, py = GARDEN_PLAN.floor + palaceLift(raw);
    const lv = {
      ...raw,
      solids: raw.solids.filter((sol) => !sol.tag?.includes('pagoda-door') && !sol.tag?.includes('pagoda-shutter')),
      battles: [{ groupId: 88, gap: 0.4, sorceressCastsUp: true, indoorRooms: B.indoorRooms, ground, acts: [{ ground }] }],
    };
    // (4 to 6 go with the pagoda: they were found round the one at (0, 850))
    const [px0, pz0] = GARDEN_PLAN.pagoda, S = GARDEN_PLAN.bowStand, west = -Math.PI / 2, wall = AUTUMN_WIDER.z0, mid = (S.z0 + S.z1) / 2;
    const cases: Array<[label: string, x: number, z: number, herX: number, herZ: number, look: number]> = [
      ['4. behind the pagoda, under its balcony, looking west', px0 + 1.9, pz0 - 5.2, px0 + 15.5, pz0 + 3.9, west],
      ['5. the same, farther west', px0 - 1.8, pz0 - 6.5, px0 + 15.5, pz0 - 2.1, west],
      ['6. in the lower room, looking east', px0 + 4.7, pz0 + 3.6, px0 + 15.5, pz0 + 6, -west],
      ['7. his back to the archers\' platform', S.x1 + 0.5, mid, S.x1 + 9.5, mid, -west],
      ['8. his back to the south wall', 5, wall + 0.5, 5, wall + 9.5, 0],
      ['9. on the lawn, the platform between them', 0, 850, 9, 849.5, west],
      ['10. facing the south wall, in the far west', -40, wall + 1.2, -40, wall + 10.2, Math.PI],
      ['11. facing the west wall', AUTUMN_WIDER.x0 + 1.2, 840, AUTUMN_WIDER.x0 + 10.2, 840, west],
      ['12. facing the pagoda from the lawn', px0 + 0.5, pz0 + 6.5, px0 + 0.5, pz0 + 15.5, Math.PI],
    ];
    for (const [label, x, z, herX, herZ, look] of cases) {
      const d = duel(at(x, py, z), at(herX, py, herZ), { level: lv, id: 3084, hearts: 5000, extra: { groupId: 88, sorceressSeason: 'autumn' } });
      const s = d.she, sc = wrapSearchCounter(s, d.w.sim.physics), own = s.update.bind(s), her = s as unknown as { stillLeft: number; quietUntil: number };
      let his = d.w.sim.context(scriptedInput(), FIXED_DT);
      s.update = (ctx) => own((his = ctx));
      d.step();
      s.notice(d.w.sim.context(scriptedInput(), FIXED_DT), at(x, py, z), 'group');
      her.stillLeft = 0;
      her.quietUntil = -Infinity;
      let warns = 0, first = -1, last = 0, gap = 0, was = false, unseen = 0, unmarked = 0;
      for (let k = 0; k < Math.round(60 / FIXED_DT); k++) {
        const t = k * FIXED_DT, he = d.w.player.pos;
        d.w.step(scriptedInput([], [], [], look));
        // (the row asks about the PLACE: her waves push him off it)
        if (Math.hypot(he.x - x, he.z - z) > 1.5 || he.y > py + 1.2) Object.assign(he, at(x, py + 0.02, z));
        const act = s.debug().act, busy = act === 'charge' || act === 'draw' || act === 'wave';
        if (busy && !was) {
          warns++;
          if (first < 0) first = t;
          gap = Math.max(gap, t - last);
          if (!wholeOnScreen(his, s.pos)) { unseen++; if (!s.view().signHidden) unmarked++; }
        }
        if (busy) last = t;
        was = busy;
      }
      gap = Math.max(gap, 60 - last);
      console.log(`[ladyStall] ${label} (60s): warns=${warns}, first=${first.toFixed(2)}s, maxGap=${gap.toFixed(2)}s (<=9.3s), begun unseen=${unseen}, unmarked=${unmarked}, searchWorstQ=${sc.worst()} (bar <=400)`);
      expect.soft(sc.worst(), `${label}: stepLadyStallSearch <= 400 physics queries in any step`).toBeLessThanOrEqual(400);
      expect.soft(first, `${label}: she warns at all`).toBeGreaterThanOrEqual(0);
      expect.soft(gap, `${label}: every gap <= 9.3 s`).toBeLessThanOrEqual(9.3);
      expect.soft(unmarked, `${label}: begun outside his picture without its mark`).toBe(0);
    }
  }, 240_000);
});

describe('let go by her battle (`stepForth`, the runner\'s leaderHold)', () => {
  /** He stands in the middle and looks along `yaw`; she hangs 12 m off. `word`: the runner tells her after one second that the fight is hers. */
  const shown = (yaw: number, word: boolean, walls: ReturnType<typeof box3>[] = []) => {
    const d = duel(at(0, 0, 0), at(10, 0, 7), { level: autumnGround(walls), id: 3084, hearts: 5000, extra: { groupId: 88, sorceressSeason: 'autumn' } }), look = () => scriptedInput([], [], [], yaw);
    d.step();
    d.she.notice(d.w.sim.context(look(), FIXED_DT), at(0, 0, 0), 'group');
    // (her turn is not hers yet, as in the 0.2 s after the hold, and longer: whatever shows her now is not a spell)
    (d.she as unknown as { restLeft: number }).restLeft = 30;
    const warps: { phase: string; t: number; whole: boolean }[] = [];
    let t = 0, his = d.w.sim.context(look(), FIXED_DT);
    // (his picture as she is told of it)
    const own = d.she.update.bind(d.she);
    d.she.update = (ctx) => own((his = ctx));
    d.w.sim.events.on('teleport', (e) => void (e.actorId === d.she.id && warps.push({ phase: e.phase, t, whole: wholeOnScreen(his, e.to) })));
    for (let n = 0; n < 4 / FIXED_DT; n++, t += FIXED_DT) {
      if (word && n === Math.round(1 / FIXED_DT)) d.she.stepForth();
      d.w.step(look());
    }
    return warps;
  };
  it('she shows herself within a second, whole in his picture, wherever he looks; without the word she does not move', () => {
    // GUARDS sorceress.ts stepForth, fight(): `this.forth` before the clock; beginSlip's `teleport`, which is what is heard of her
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      expect(shown(yaw, false), 'the control').toEqual([]);
      const [gone, there, ...more] = shown(yaw, true);
      expect([gone.phase, there.phase, more.length], `looking ${yaw.toFixed(1)}`).toEqual(['vanish', 'appear', 0]);
      expect(there.t).toBeLessThanOrEqual(2);
      expect(there.whole).toBe(true);
    }
  });
  it('he stares at a wall: she comes out all the same, at the place nearest his picture', () => {
    // GUARDS sorceress.ts stepLadyStallSearch step 2 for `forth`
    // (after that she may warp again to one she does not see: SORCERESS.hider)
    const warps = shown(-Math.PI / 2, true, [box3(-2.5, 0, -18, -1.5, 14, 18)]);
    expect(warps.slice(0, 2).map((w) => w.phase)).toEqual(['vanish', 'appear']);
    expect(warps[1].t).toBeLessThanOrEqual(2);
    expect(warps[1].whole).toBe(false);
  });
});
