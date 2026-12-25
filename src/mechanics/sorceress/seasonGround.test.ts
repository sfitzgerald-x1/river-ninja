// LADY OF THE LEAVES — STAY ON HER SEASON'S GROUND (Lead 5b7f3187, Sakura 7ccab44a):
// In a battle with `acts`, no dash, warp, flight, or backing away of hers may end or pass off her open act's ground
// (`onActiveGround(..., false)`). If uprooted outside all the same, she calls off any open warning and flies back
// at full speed within 3.5 s from 10 m outside. Non-garden sorceresses & away-from-edge fights are bit-for-bit unchanged.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { onActiveGround } from '../shared/battle';
import { SharedTurn } from '../shared/turn';
import { squadFor } from '../enemies';
import { bodyBox } from '../../core/physics';
import { solid } from '../sorcerer/testkit';
import { at, duel, flat } from './testkit';

const G = 530;
const ACT_BOX = box3(-20, -2, -20, 20, 18, 20);
const OTHER_ACT_BOX = box3(20, -2, -20, 60, 18, 20);

function seasonLevel(withActs: boolean) {
  return flat({
    extra: {
      battles: [
        {
          groupId: G,
          gap: 0.4,
          ground: [ACT_BOX],
          ...(withActs ? { strip: 4, acts: [{ ground: [ACT_BOX] }, { ground: [OTHER_ACT_BOX] }] } : {}),
        },
      ],
    },
  });
}

describe('Lady of the Leaves — stay on her season ground (Lead 5b7f3187)', { timeout: 60_000 }, () => {
  it('1. dash & backing away at the ground edge with player on the strip beyond it: stays strictly inside her open act ground', () => {
    const lv = seasonLevel(true);
    // Player stands on the 4 m strip at x=21.5 (just outside ACT_BOX max.x=20); Lady stands near edge at x=18.5.
    // Wait: to push her AWAY from player toward the +x edge, place player at x=15.5 pushing her east toward x=20!
    const d = duel(at(16.0, 0, 0), at(18.5, 0, 0), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: G, sorceressSeason: 'autumn' },
    });
    const bat = lv.battles![0];
    squadFor(d.w.sim.physics, G).turn = new SharedTurn({ gap: 0.4 });
    const s = d.she;
    d.step();
    s.notice(d.w.sim.context(scriptedInput(), FIXED_DT), at(16.0, 0, 0), 'group');
    let outsideSteps = 0, maxX = -Infinity;
    for (let k = 0; k < Math.round(15 / FIXED_DT); k++) {
      // Player runs straight at her from the west, forcing her to dash / back away near the east edge x=20!
      const dx = s.pos.x - d.w.player.pos.x, dz = s.pos.z - d.w.player.pos.z;
      const dist = Math.hypot(dx, dz) || 1;
      d.step({ x: dx / dist, z: dz / dist }, dist < 2.4 && k % 20 === 0 ? ['attack'] : [], ['sprint']);
      if (s.pos.x > maxX) maxX = s.pos.x;
      if (!onActiveGround(d.w.sim.physics, bat, s.pos.x, s.pos.z, undefined, false)) outsideSteps++;
    }
    console.log(`[seasonGround] 1. edge dash (15 s): maxX=${maxX.toFixed(2)} (edge=20.0), outsideSteps=${outsideSteps}`);
    expect(outsideSteps, 'never leaves her open act ground on dash/warp/retreat').toBe(0);
  });

  it('2. uprooted 10 m outside in the middle of a warning: warning called off, 0 hits, back inside within 3.5 s', () => {
    const lv = seasonLevel(true);
    const d = duel(at(0, 0, 0), at(12, 0, 0), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: G, sorceressSeason: 'autumn' },
    });
    const bat = lv.battles![0];
    squadFor(d.w.sim.physics, G).turn = new SharedTurn({ gap: 0.4 });
    const s = d.she;
    d.step();
    s.notice(d.w.sim.context(scriptedInput(), FIXED_DT), at(0, 0, 0), 'group');
    // Wait until she begins charging a warning
    let uprootAt = -1;
    for (let k = 0; k < Math.round(10 / FIXED_DT); k++) {
      d.step();
      if (s.debug().act === 'charge') {
        s.pos.x = 30.0; // 10 m outside ACT_BOX (max.x = 20)!
        s.pos.z = 0;
        uprootAt = d.w.sim.time;
        break;
      }
    }
    expect(uprootAt, 'began a charge before uproot').toBeGreaterThan(0);
    let hitsAfter = 0, warningCleared = false, backInAt = -1;
    d.w.sim.events.on('hit', (e) => { if (e.targetId === d.w.player.id) hitsAfter++; });
    for (let k = 0; k < Math.round(5 / FIXED_DT); k++) {
      d.step();
      if (k === 1 && s.debug().act === 'none') warningCleared = true;
      if (backInAt < 0 && onActiveGround(d.w.sim.physics, bat, s.pos.x, s.pos.z, undefined, false)) {
        backInAt = d.w.sim.time - uprootAt;
      }
    }
    console.log(`[seasonGround] 2. uprooted 10 m outside mid-charge: warningCleared=${warningCleared}, hitsAfter=${hitsAfter}, backIn=${backInAt.toFixed(2)}s (bar <= 3.5s)`);
    expect(warningCleared, 'warning called off on uproot').toBe(true);
    expect(hitsAfter, '0 hits from called-off warning').toBe(0);
    expect(backInAt, 'back inside her season ground within 3.5 s').toBeGreaterThan(0);
    expect(backInAt).toBeLessThanOrEqual(3.5);
  });

  it('3. non-garden sorceress (no acts): prints baseline trace (bit-for-bit identical to origin/main)', () => {
    const lv = seasonLevel(false);
    const d = duel(at(0, 0, 0), at(12, 0, 0), {
      level: lv,
      id: 3090,
      hearts: 5000,
      extra: { groupId: G },
    });
    squadFor(d.w.sim.physics, G).turn = new SharedTurn({ gap: 0.4 });
    const s = d.she;
    d.step();
    s.notice(d.w.sim.context(scriptedInput(), FIXED_DT), at(0, 0, 0), 'group');
    const trace: string[] = [];
    for (let k = 0; k < Math.round(12 / FIXED_DT); k++) {
      d.step();
      if (k % 30 === 0) trace.push(`${s.pos.x.toFixed(3)},${s.pos.y.toFixed(3)},${s.pos.z.toFixed(3)},${s.debug().act}`);
    }
    expect(trace.join('|'), 'non-garden sorceress bit-for-bit identical to origin/main 4536b2ce4').toBe('12.000,0.233,0.004,none|12.000,3.000,0.004,none|12.000,3.000,0.004,charge|12.000,3.000,0.004,charge|12.000,3.000,0.004,charge|12.000,3.000,0.004,cast|12.000,3.000,0.004,cast|12.000,3.000,0.004,cast|12.000,3.000,0.004,none|12.000,3.000,0.004,none|12.000,3.000,0.004,none|12.000,3.000,0.004,none|12.000,3.000,0.004,none|12.000,3.000,0.004,charge|12.000,3.000,0.004,charge|12.000,3.000,0.004,charge|12.000,3.000,0.004,cast|12.000,3.000,0.004,cast|12.000,3.000,0.004,cast|12.000,3.000,0.004,none|12.000,3.000,0.004,none|12.000,3.000,0.004,none|11.790,3.000,-0.500,none|11.717,3.000,0.194,none');
  });

  it('4. uprooted 10 m outside behind a solid wall: flies round it (0 wall overlaps) and returns within 3.5 s (Lead ae52fff5 #2)', () => {
    const lv = seasonLevel(true);
    // Solid 8 m wide wall at x=24..25, z=-4..4 right between her uproot spot (30, 0) and ACT_BOX (x <= 20)!
    const wall = solid(box3(24, 0, -4, 25, 12, 4), { tag: 'outer-wall' });
    lv.solids.push(wall);
    const d = duel(at(0, 0, 0), at(12, 0, 0), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: G, sorceressSeason: 'autumn' },
    });
    const bat = lv.battles![0];
    squadFor(d.w.sim.physics, G).turn = new SharedTurn({ gap: 0.4 });
    const s = d.she;
    d.step();
    s.notice(d.w.sim.context(scriptedInput(), FIXED_DT), at(0, 0, 0), 'group');
    for (let k = 0; k < 20; k++) d.step();
    s.pos.x = 30.0;
    s.pos.z = 0.0;
    const t0 = d.w.sim.time;
    let wallOverlaps = 0, backInAt = -1;
    for (let k = 0; k < Math.round(5 / FIXED_DT); k++) {
      d.step();
      if (d.w.sim.physics.querySolids(bodyBox({ pos: s.pos, radius: 0.35, height: 1.7 })).some((q) => q.tag === 'outer-wall')) wallOverlaps++;
      if (backInAt < 0 && onActiveGround(d.w.sim.physics, bat, s.pos.x, s.pos.z, undefined, false)) backInAt = d.w.sim.time - t0;
    }
    console.log(`[seasonGround] 4. uprooted behind solid wall: wallOverlaps=${wallOverlaps}, backIn=${backInAt.toFixed(2)}s (bar <= 3.5s)`);
    expect(wallOverlaps, 'never passes through the solid wall on return').toBe(0);
    expect(backInAt, 'returns round the wall within 3.5 s').toBeGreaterThan(0);
    expect(backInAt).toBeLessThanOrEqual(3.5);
  });

  it('5. Start 25 NE pocket bounded on north by season edge (Lead 1aeeab60): red on d12d6411, casts <= 9.3 s & never leaves season ground on cure', () => {
    const ROOM_Y = 4.8;
    const UPPER = box3(-4.88, ROOM_Y - 0.1, -3.95, 4.88, ROOM_Y + 5.0, 3.95);
    const AUTUMN_BOX = box3(-20, -2, -20, 26, 18, 15.5); // north edge caps NE detour (as autumn's z=863 does!)
    const OTHER_BOX = box3(-20, -2, 15.5, 26, 18, 40);
    const lv = flat({
      solids: [
        solid(box3(-5.2, ROOM_Y - 0.4, -4.3, 5.2, ROOM_Y, 4.3), { tag: 'pagoda-floor' }),
        solid(box3(-5.6, ROOM_Y + 4.8, -4.7, 5.6, ROOM_Y + 5.3, 4.7), { tag: 'pagoda-roof' }),
        solid(box3(-5.2, 0, -4.3, -4.88, ROOM_Y + 4.8, 4.3), { tag: 'pagoda-w' }),
        solid(box3(-5.2, 0, -4.3, 5.2, ROOM_Y + 4.8, -3.95), { tag: 'pagoda-s' }),
        solid(box3(-5.2, 0, 3.95, 5.2, ROOM_Y + 4.8, 4.3), { tag: 'pagoda-n' }),
        solid(box3(4.88, 0, -4.3, 5.2, ROOM_Y + 4.8, -1.0), { tag: 'pagoda-es' }),
        solid(box3(4.88, 0, 1.0, 5.2, ROOM_Y + 4.8, 4.3), { tag: 'pagoda-en' }),
        solid(box3(4.88, ROOM_Y + 3.2, -1.0, 5.2, ROOM_Y + 4.8, 1.0), { tag: 'pagoda-lintel' }),
        // NE maple/wall pocket between Lady (12, 13.5) and east doorway, with AUTUMN_BOX ending at z=15.5 behind her!
        solid(box3(5.5, 0, 10.5, 16.5, 10, 11.5), { tag: 'ne-pocket-s' }),
        solid(box3(5.5, 0, 11.5, 6.5, 10, 15.4), { tag: 'ne-pocket-w' }),
        solid(box3(15.5, 0, 11.5, 16.5, 10, 15.4), { tag: 'ne-pocket-e' }),
      ],
      extra: {
        battles: [
          {
            groupId: G,
            gap: 0.4,
            ground: [AUTUMN_BOX],
            strip: 4,
            sorceressCastsUp: true,
            indoorRooms: [UPPER],
            acts: [{ ground: [AUTUMN_BOX] }, { ground: [OTHER_BOX] }],
          },
        ],
      },
    });
    const P = at(2.0, ROOM_Y, 0.0);
    const d = duel(P, at(7, ROOM_Y, 0), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: G, sorceressSeason: 'autumn', fightAt: at(12, 0, 13.5) },
    });
    const bat = lv.battles![0];
    squadFor(d.w.sim.physics, G).turn = new SharedTurn({ gap: 0.4 });
    const s = d.she;
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(7, ROOM_Y, 0), at(12, 0, 13.5));
    s.skipEnter(c0);
    s.notice(c0, P, 'group');
    let firstWarn = -1, lastWarn = 0, maxGap = 0, casts = 0, outsideSteps = 0, wasCharge = false;
    for (let k = 0; k < Math.round(45 / FIXED_DT); k++) {
      Object.assign(d.w.player.pos, P);
      d.step();
      if (!onActiveGround(d.w.sim.physics, bat, s.pos.x, s.pos.z, undefined, false)) outsideSteps++;
      const ch = s.debug().act === 'charge';
      if (ch && !wasCharge) {
        casts++;
        if (firstWarn < 0) firstWarn = d.w.sim.time;
        else maxGap = Math.max(maxGap, d.w.sim.time - lastWarn);
        lastWarn = d.w.sim.time;
      }
      wasCharge = ch;
    }
    console.log(`[seasonGround] 5. Start 25 NE pocket + north season edge (45 s): firstWarn=${firstWarn.toFixed(2)}s, maxGap=${maxGap.toFixed(2)}s, casts=${casts}, outsideSteps=${outsideSteps}, fallbackWarps=${s.stats.indoorFallbackWarps}, flightArrivals=${s.stats.indoorFlightArrivals}`);
    expect(outsideSteps, 'never leaves autumn ground').toBe(0);
    expect(firstWarn, 'first warning <= 9.3 s').toBeGreaterThan(0);
    expect(firstWarn).toBeLessThanOrEqual(9.3);
    expect(maxGap, 'never > 9.3 s between warnings').toBeLessThanOrEqual(9.3);
    expect(casts).toBeGreaterThanOrEqual(5);
  });
});
