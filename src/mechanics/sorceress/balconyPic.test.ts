/**
 * Lady of the Leaves — 'his picture' refused while inFrame=true & wholeOnScreen=false on balcony (Lead b641c4b5).
 * Verified RED on unmodified 7bce10cf:
 *  - Row 1 (inFrame=true, wholeOnScreen=false on balcony): warns=0 in 25 s, balconyLineLostFor=0, outsideSince=Infinity (RED).
 */
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { inFrame } from '../shared/perception';
import { wholeOnScreen } from '../sorcerer/spells';
import { at, duel, flat } from './testkit';

function balconyLevel(withActs: boolean) {
  // Raised balcony platform at y=5.5 m (player stands at (0, 5.5, 0), Lady hovers on lawn at (11, 0, -5))
  const plat = {
    id: 9201,
    tag: 'pagoda-balcony',
    box: box3(-4, 0, -4, 4, 5.5, 4),
    climbable: false,
    blocksSight: true,
    material: 'wood' as const,
  };
  return flat({
    extra: {
      solids: [plat],
      battles: [
        {
          groupId: 92,
          gap: 0.4,
          sorceressCastsUp: true,
          indoorRooms: [box3(-4, 5.5, 4, 4, 10, 10)],
          ground: [box3(-25, -5, -25, 25, 20, 25)],
          ...(withActs ? { acts: [{ ground: [box3(-25, -5, -25, 25, 20, 25)] }] } : {}),
        },
      ],
    },
  });
}

function wrapPhysCounter(ph: { groundHeight: Function; querySolids: Function; lineOfSight: Function; raycast: Function }) {
  let count = 0;
  for (const k of ['groundHeight', 'querySolids', 'lineOfSight', 'raycast'] as const) {
    const orig = ph[k].bind(ph);
    ph[k] = (...args: unknown[]) => { count++; return orig(...args); };
  }
  return { reset: () => { count = 0; }, read: () => count };
}

describe('Lady balcony "his picture" stall cure (Lead b641c4b5)', () => {
  it('1. inFrame=true but clipped by screen edge (!wholeOnScreen) on balcony for 3 s: moves and warns within 9.3 s', () => {
    const lv = balconyLevel(true);
    const d = duel(at(0, 5.5, 0), at(0, 5.5, 0), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 92, sorceressSeason: 'autumn', fightAt: at(12.3, 0, -7.0) },
    });
    const s = d.she;
    const pc = wrapPhysCounter(d.w.sim.physics);
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(0, 5.5, 0), at(12.3, 0, -7.0));
    s.skipEnter(c0);
    s.notice(c0, at(0, 5.5, 0), 'group');
    (s as unknown as { stillLeft: number; quietUntil: number }).stillLeft = 0;
    (s as unknown as { stillLeft: number; quietUntil: number }).quietUntil = -Infinity;
    // Choose a camera yaw that puts Lady right at the edge of the screen: inFrame(pos+1.2) === true, wholeOnScreen(pos) === false!
    // From player (0, 5.5, 0), Lady at (12.3, 3.0, -7.0) is at bearing atan2(12.3, -7.0) = +2.088 rad; offset by -0.68 rad puts her at the screen edge!
    const edgeYaw = Math.atan2(12.3, -7.0);
    let warns = 0, firstWarn = -1, sawEdgeMismatch = false, worstStepQ = 0, sortStepQ = 0;
    for (let k = 0; k < Math.round(25 / FIXED_DT); k++) {
      const t = k * FIXED_DT;
      const xPre = s as unknown as { indoorJob: unknown; upPicLostFor: number };
      const hadJob = !!xPre.indoorJob && xPre.upPicLostFor >= 3.0;
      pc.reset();
      const inp = scriptedInput([], [], [], edgeYaw); inp.cameraPos = { x: -2.0, y: 7.2, z: 1.2 }; inp.cameraPitch = 0.25; d.w.sim.step(inp, FIXED_DT);
      const stepQ = pc.read();
      if (stepQ > worstStepQ) worstStepQ = stepQ;
      if (hadJob && !xPre.indoorJob && stepQ > sortStepQ) sortStepQ = stepQ;
      const x = s as unknown as { lastCtx: Parameters<typeof wholeOnScreen>[0]; outsideSince: number; balconyLineLostFor: number; seen: boolean };
      if (x.lastCtx && inFrame(x.lastCtx.input, { ...s.pos, y: s.pos.y + 1.2 }) && !wholeOnScreen(x.lastCtx, s.pos)) {
        sawEdgeMismatch = true;
      }
      if (k % 60 === 0 && t <= 10.0 && x.lastCtx) {
        const inf = inFrame(x.lastCtx.input, { ...s.pos, y: s.pos.y + 1.2 });
        const wh = wholeOnScreen(x.lastCtx, s.pos);
        console.log(`  [state t=${t.toFixed(1)}s] stage=${s.debug().stage} wait=${s.debug().waiting} seen=${x.seen} inFrame=${inf} whole=${wh} outsideSince=${x.outsideSince === Infinity ? 'Inf' : x.outsideSince.toFixed(2)} balcClock=${x.balconyLineLostFor.toFixed(2)} upPic=${(x as any).upPicLostFor?.toFixed(2)} balc=${(x as any).balcony} y=${s.pos.y.toFixed(2)} spots=${(x as any).indoorSpots?.length}`);
      }
      if (s.debug().act === 'charge') {
        warns++;
        if (firstWarn < 0) firstWarn = t;
      }
    }
    console.log(`[balconyPic] 1. edge-clipped on balcony: sawEdgeMismatch=${sawEdgeMismatch}, firstWarn=${firstWarn.toFixed(2)}s (bar <=9.3s), warns=${warns}, worstStepQ=${worstStepQ}, sortStepQ=${sortStepQ}`);
    expect(sawEdgeMismatch, 'test reproduced inFrame=true && wholeOnScreen=false').toBe(true);
    expect(firstWarn, 'moves and opens warning within 9.3 s').toBeGreaterThanOrEqual(0);
    expect(firstWarn).toBeLessThanOrEqual(9.3);
  });

  it('2. whole on screen on balcony (60 s): casts normally, zero unintended disruption', () => {
    const lv = balconyLevel(true);
    const d = duel(at(0, 5.5, 0), at(0, 5.5, 0), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 92, sorceressSeason: 'autumn', fightAt: at(12.3, 0, -7.0) },
    });
    const s = d.she;
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(0, 5.5, 0), at(12.3, 0, -7.0));
    s.skipEnter(c0);
    s.notice(c0, at(0, 5.5, 0), 'group');
    let casts = 0, wasCharge = false;
    for (let k = 0; k < Math.round(60 / FIXED_DT); k++) {
      d.step(); // camera tracks her directly -> wholeOnScreen === true
      const ch = s.debug().act === 'charge';
      if (ch && !wasCharge) casts++;
      wasCharge = ch;
    }
    console.log(`[balconyPic] 2. whole on screen (60s): casts=${casts}`);
    expect(casts, 'whole on screen unchanged on 60 s (identical to 7bce10cf)').toBe(11);
  });

  it('3. outside acts (non-garden sorceress): step-for-step identical to base 7bce10cf', () => {
    const lv = balconyLevel(false);
    const d = duel(at(0, 5.5, 0), at(0, 5.5, 0), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 92, sorceressSeason: 'autumn', fightAt: at(12.3, 0, -7.0) },
    });
    const s = d.she;
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(0, 5.5, 0), at(12.3, 0, -7.0));
    s.skipEnter(c0);
    s.notice(c0, at(0, 5.5, 0), 'group');
    const edgeYaw = Math.atan2(12.3, -7.0);
    const trace: string[] = [];
    for (let k = 0; k < Math.round(10 / FIXED_DT); k++) {
      const inp = scriptedInput([], [], [], edgeYaw); inp.cameraPos = { x: -2.0, y: 7.2, z: 1.2 }; inp.cameraPitch = 0.25; d.w.sim.step(inp, FIXED_DT);
      if (k % 60 === 0) trace.push(`${s.pos.x.toFixed(2)},${s.pos.y.toFixed(2)},${s.pos.z.toFixed(2)},${s.debug().act}`);
    }
    console.log(`[balconyPic] 3. non-acts digest: ${trace.join('|')}`);
    expect(trace.join('|')).toBe('12.30,3.00,-7.00,none|10.13,3.00,-7.53,none|7.91,3.00,-8.45,none|5.53,3.00,-8.55,none|3.13,3.00,-8.55,none|4.64,3.00,-9.23,none|6.96,3.00,-8.83,none|8.77,3.00,-7.29,none|10.08,3.00,-5.33,none|11.00,3.00,-3.12,none');
  });
});
