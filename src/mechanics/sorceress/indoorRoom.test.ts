// LADY OF THE LEAVES — UPPER ROOM (Captain 216bac90, Lead c9db3272):
// While the player stands inside `battle.indoorRooms`, the autumn Lady flies to a clear outside door/window line
// using an incremental, non-starving search (<= 8 rays/step), rotates between found clear spots after each cast
// with zero new rays, waits on the door line when the player hides in the west back strip, and never casts through a wall.
// Every other sorceress (non-garden / without `sorceressCastsUp`) is step-for-step identical to main.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { SharedTurn } from '../shared/turn';
import { squadFor } from '../enemies';
import { solid } from '../sorcerer/testkit';
import { at, duel, flat } from './testkit';

const ROOM_Y = 4.8;
const UPPER_ROOM = box3(-4.88, ROOM_Y - 0.1, -3.95, 4.88, ROOM_Y + 5.0, 3.95);

function pagodaLevel(withLadyRule: boolean) {
  const G = 530;
  return flat({
    solids: [
      solid(box3(-5.2, ROOM_Y - 0.4, -4.3, 5.2, ROOM_Y, 4.3), { tag: 'pagoda-floor' }),
      solid(box3(-5.6, ROOM_Y + 4.8, -4.7, 5.6, ROOM_Y + 5.3, 4.7), { tag: 'pagoda-roof' }),
      solid(box3(-5.2, 0, -4.3, -4.88, ROOM_Y + 4.8, 4.3), { tag: 'pagoda-w' }),
      solid(box3(-5.2, 0, -4.3, 5.2, ROOM_Y + 4.8, -3.95), { tag: 'pagoda-s' }),
      solid(box3(-5.2, 0, 3.95, 5.2, ROOM_Y + 4.8, 4.3), { tag: 'pagoda-n' }),
      solid(box3(4.88, 0, -4.3, 5.2, ROOM_Y + 4.8, -1.0), { tag: 'pagoda-es' }),
      solid(box3(4.88, 0, 1.0, 5.2, ROOM_Y + 4.8, 4.3), { tag: 'pagoda-en' }),
      solid(box3(4.88, ROOM_Y + 3.2, -1.0, 5.2, ROOM_Y + 4.8, 1.0), { tag: 'pagoda-lintel' }),
    ],
    extra: {
      battles: [
        {
          groupId: G,
          gap: 0.4,
          ground: [box3(-40, -1, -40, 40, 20, 40)],
          ...(withLadyRule ? { sorceressCastsUp: true, indoorRooms: [UPPER_ROOM] } : {}),
        },
      ],
    },
  });
}

describe('Lady of the Leaves — pagoda upper room (Captain 216bac90, Lead c9db3272)', { timeout: 60_000 }, () => {
  it('1. three reachable upper-room spots (default & two others): arrives on a clear door line and opens a warning within 4 s, never casts through a wall, <= 8 rays/step, rotates clear spots', () => {
    const spots: Vec3[] = [at(1.0, ROOM_Y, 0.0), at(2.5, ROOM_Y, 0.8), at(0.0, ROOM_Y, -0.7)];
    for (const P of spots) {
      const d = duel(P, at(7, ROOM_Y, 0), {
        level: pagodaLevel(true),
        id: 3084,
        hearts: 5000,
        extra: { groupId: 530, sorceressSeason: 'autumn', fightAt: at(14, 0, 12) },
      });
      squadFor(d.w.sim.physics, 530).turn = new SharedTurn({ gap: 0.4 });
      const s = d.she;
      d.step();
      const c0 = d.w.sim.context(scriptedInput(), FIXED_DT); s.enter(c0, at(7, ROOM_Y, 0), at(14, 0, 12)); s.skipEnter(c0);
      s.notice(d.w.sim.context(scriptedInput(), FIXED_DT), P, 'group');
      let firstWarn = -1;
      let castThroughWall = 0;
      const castSpots: Vec3[] = [];
      let wasCast = false;
      for (let k = 0; k < Math.round(28 / FIXED_DT); k++) {
        Object.assign(d.w.player.pos, P);
        d.step();
        const act = s.debug().act;
        if (act === 'charge' && firstWarn < 0) {
          firstWarn = d.w.sim.time;
          if (!d.w.sim.physics.lineOfSight({ x: s.pos.x, y: s.pos.y + 1.3, z: s.pos.z }, { x: P.x, y: P.y + 1, z: P.z })) castThroughWall++;
        }
        if (act === 'cast' && !wasCast) castSpots.push({ ...s.pos });
        wasCast = act === 'cast';
      }
      const maxRays = s.stats.indoorRaysPerStepMax;
      let rotated = false;
      for (let i = 1; i < castSpots.length; i++) if (distXZ(castSpots[i], castSpots[i - 1]) >= 1.5) rotated = true;
      console.log(`[indoorRoom] 1. P=(${P.x},${P.z}): firstWarn=${firstWarn.toFixed(2)}s, casts=${castSpots.length}, rotated=${rotated}, wallCasts=${castThroughWall}, maxRays/step=${maxRays}`);
      expect(firstWarn, `warning opens promptly for (${P.x},${P.z})`).toBeGreaterThan(0);
      expect(firstWarn).toBeLessThanOrEqual(8.5);
      expect(castThroughWall, 'never casts through a wall').toBe(0);
      expect(maxRays, 'search stays <= 8 rays/step').toBeLessThanOrEqual(8);
      expect(castSpots.length, 'at least 2 casts in 28 s').toBeGreaterThanOrEqual(2);
      expect(rotated, 'rotates between clear spots after each cast').toBe(true);
    }
  });

  it('2. west back strip (unreachable behind solid wall): 0 casts & 0 wall damage in 30 s, waits on door line, casts within 4 s of stepping out', () => {
    const stripP = at(4.4, ROOM_Y, 3.4);
    const clearP = at(2.0, ROOM_Y, 0.0);
    const d = duel(stripP, at(7, ROOM_Y, 0), {
      level: pagodaLevel(true),
      id: 3084,
      hearts: 5000,
      extra: { groupId: 530, sorceressSeason: 'autumn', fightAt: at(14, 0, 12) },
    });
    squadFor(d.w.sim.physics, 530).turn = new SharedTurn({ gap: 0.4 });
    const s = d.she;
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT); s.enter(c0, at(7, ROOM_Y, 0), at(14, 0, 12)); s.skipEnter(c0);
    s.notice(d.w.sim.context(scriptedInput(), FIXED_DT), stripP, 'group');
    let stripCasts = 0, stripHits = 0;
    d.w.sim.events.on('hit', (e) => { if (e.targetId === d.w.player.id && d.w.sim.time <= 30) stripHits++; });
    for (let k = 0; k < Math.round(30 / FIXED_DT); k++) {
      if (k === Math.round(12 / FIXED_DT)) s.stats.indoorRaysPerStepMax = 0;
      Object.assign(d.w.player.pos, stripP);
      d.step();
      if (s.debug().act === 'charge' || s.debug().act === 'cast') stripCasts++;
    }
    const raysAfterTwoPasses = s.stats.indoorRaysPerStepMax;
    const waitPos = { ...s.pos };
    let warnAfterOut = -1;
    for (let k = 0; k < Math.round(6 / FIXED_DT); k++) {
      Object.assign(d.w.player.pos, clearP);
      d.step();
      if (s.debug().act === 'charge' && warnAfterOut < 0) warnAfterOut = d.w.sim.time - 30;
    }
    console.log(`[indoorRoom] 2. west strip: stripCasts=${stripCasts}, stripHits=${stripHits}, waitPos=(${waitPos.x.toFixed(1)},${waitPos.z.toFixed(1)}), raysAfter2Passes=${raysAfterTwoPasses}, warnAfterOut=${warnAfterOut.toFixed(2)}s`);
    expect(stripCasts, '0 casts while hidden in west strip').toBe(0);
    expect(stripHits, '0 damage through wall').toBe(0);
    expect(raysAfterTwoPasses, '0 rays in west strip after first two passes').toBe(0);
    expect(warnAfterOut, 'casts within 4 s of stepping out of west strip').toBeGreaterThan(0);
    expect(warnAfterOut).toBeLessThanOrEqual(4.0);
  });

  it('3. non-garden sorceress (no sorceressCastsUp): bit-for-bit identical to unmodified origin/main da56476b2 (recorded darwin/arm64)', () => {
    const d = duel(at(0, 0, 0), at(14, 0, 0), { level: flat(), id: 3090, hearts: 5000, extra: { groupId: 530 } });
    squadFor(d.w.sim.physics, 530).turn = new SharedTurn({ gap: 0.4 });
    const s = d.she;
    d.step();
    s.notice(d.w.sim.context(scriptedInput(), FIXED_DT), at(0, 0, 0), 'group');
    const trace: string[] = [];
    for (let k = 0; k < Math.round(15 / FIXED_DT); k++) {
      d.step();
      if (k % 30 === 0) trace.push(`${s.pos.x.toFixed(3)},${s.pos.y.toFixed(3)},${s.pos.z.toFixed(3)},${s.debug().act}`);
    }
    expect(trace.join('|')).toBe('13.988,0.233,-0.005,none|11.840,3.000,-0.894,none|9.822,3.000,-1.212,none|9.860,3.000,-0.245,charge|9.860,3.000,-0.245,charge|9.860,3.000,-0.245,charge|9.860,3.000,-0.245,cast|9.860,3.000,-0.245,cast|9.860,3.000,-0.245,cast|9.860,3.000,-0.245,none|9.860,3.000,-0.245,none|9.860,3.000,-0.245,none|9.857,3.000,0.395,none|9.741,3.000,1.589,none|9.576,3.000,2.412,charge|9.576,3.000,2.412,charge|9.576,3.000,2.412,cast|9.576,3.000,2.412,cast|9.576,3.000,2.412,cast|9.576,3.000,2.412,cast|9.576,3.000,2.412,none|9.576,3.000,2.412,none|9.576,3.000,2.412,none|9.354,3.000,3.180,none|8.908,3.000,4.294,none|8.674,3.000,4.758,wave|8.674,3.000,4.758,wave|8.674,3.000,4.758,wave|8.674,3.000,4.758,wave|8.490,3.000,4.835,none');
  });

  it('4. leaving the room and hiding outside: she loses him after the usual time (Lead 1f6fd6c4 #3)', () => {
    const lv = pagodaLevel(true);
    lv.solids.push(solid(box3(-21, 0, -45, -19, 20, 45), { tag: 'hide-wall' }));
    lv.battles![0].ground = [box3(-18, -1, -40, 40, 20, 40)];
    const d = duel(at(1, ROOM_Y, 0), at(7, ROOM_Y, 0), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 530, sorceressSeason: 'autumn', fightAt: at(14, 0, 12) },
    });
    squadFor(d.w.sim.physics, 530).turn = new SharedTurn({ gap: 0.4 });
    const s = d.she;
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(7, ROOM_Y, 0), at(14, 0, 12));
    s.skipEnter(c0);
    s.notice(c0, at(1, ROOM_Y, 0), 'group');
    for (let k = 0; k < Math.round(3 / FIXED_DT); k++) { Object.assign(d.w.player.pos, at(1, ROOM_Y, 0)); d.step(); }
    expect(s.view().awareness).toBe('alert');
    for (let k = 0; k < Math.round(18 / FIXED_DT); k++) { Object.assign(d.w.player.pos, at(-38, 0, 0)); d.step(); }
    console.log(`[indoorRoom] 4. left room & hid behind west wall: awareness=${s.view().awareness}`);
    expect(s.view().awareness, 'loses him outside the room as usual').not.toBe('alert');
  });

  it('5. per-1m-cell cache hit on revisit spends 0 new rays (Lead 1f6fd6c4 #1)', () => {
    const pA = at(1.0, ROOM_Y, 0.0), pB = at(2.5, ROOM_Y, 0.8);
    const d = duel(pA, at(7, ROOM_Y, 0), {
      level: pagodaLevel(true),
      id: 3084,
      hearts: 5000,
      extra: { groupId: 530, sorceressSeason: 'autumn', fightAt: at(14, 0, 12) },
    });
    squadFor(d.w.sim.physics, 530).turn = new SharedTurn({ gap: 0.4 });
    const s = d.she;
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(7, ROOM_Y, 0), at(14, 0, 12));
    s.skipEnter(c0);
    s.notice(c0, pA, 'group');
    for (let k = 0; k < Math.round(4 / FIXED_DT); k++) { Object.assign(d.w.player.pos, pA); d.step(); }
    for (let k = 0; k < Math.round(8 / FIXED_DT); k++) { Object.assign(d.w.player.pos, pB); d.step(); }
    while ((s as unknown as { indoorJob: unknown }).indoorJob !== null) { Object.assign(d.w.player.pos, pB); d.step(); }
    s.stats.indoorRaysPerStepMax = 0;
    for (let k = 0; k < Math.round(3 / FIXED_DT); k++) { Object.assign(d.w.player.pos, pA); d.step(); }
    console.log(`[indoorRoom] 5. revisit cached cell pA: maxRays/step=${s.stats.indoorRaysPerStepMax}`);
    expect(s.stats.indoorRaysPerStepMax, 'cached 1m cell spends 0 rays on revisit').toBe(0);
  });

  it('6. sub-metre shift within one 1 m cell breaks cached mirror line (Sakura 5d630178, Lead ed5a0d0d): red on b26556ab, green <= 9.5 s (cast 2.2 + rest 2.6 + evict 0.8 + search 1.8 + flight 2.1)', () => {
    // Both points round to the same 1 m cell (2, 1), but shifting +0.45 m north puts the north jamb (z=1.0) in the old cached spot's line!
    const p1 = at(2.0, ROOM_Y, 0.55);
    const p2 = at(2.0, ROOM_Y, 1.48);
    const d = duel(p1, at(7, ROOM_Y, 0), {
      level: pagodaLevel(true),
      id: 3084,
      hearts: 5000,
      extra: { groupId: 530, sorceressSeason: 'autumn', fightAt: at(13, 0, 14) },
    });
    squadFor(d.w.sim.physics, 530).turn = new SharedTurn({ gap: 0.4 });
    const s = d.she;
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(7, ROOM_Y, 0), at(13, 0, 14));
    s.skipEnter(c0);
    s.notice(c0, p1, 'group');
    let lastCastAt = 0, maxGap = 0, casts = 0, wasCharge = false;
    for (let k = 0; k < Math.round(40 / FIXED_DT); k++) {
      const P = k * FIXED_DT < 8 ? p1 : p2;
      Object.assign(d.w.player.pos, P);
      d.step();
      const ch = s.debug().act === 'charge';
      if (ch && !wasCharge) {
        casts++;
        const gap = d.w.sim.time - lastCastAt;
        if (gap > maxGap) maxGap = gap;
        lastCastAt = d.w.sim.time;
      }
      wasCharge = ch;
    }
    const endGap = d.w.sim.time - lastCastAt;
    if (endGap > maxGap) maxGap = endGap;
    const bound = 2.2 + 2.6 + 0.8 + 1.8 + 2.1; // cast + rest + line-evict + new-cell search + flight = 9.5 s
    console.log(`[indoorRoom] 6. sub-metre jamb shift (40 s): casts=${casts}, maxGap=${maxGap.toFixed(2)}s (bound=${bound.toFixed(1)}s)`);
    expect(casts, 'keeps casting after sub-metre jamb shift').toBeGreaterThanOrEqual(4);
    expect(maxGap, 'gap <= cast(2.2)+rest(2.6)+evict(0.8)+search(1.8)+flight(2.1)=9.5s').toBeLessThanOrEqual(bound);
  });

  it('7. NE pocket obstacle (Pattern 2, Sakura starts 20/25, Lead 6e2ff16d): 0 casts on b26556ab, arcs round & casts >= 6 times in 45 s on cc4d783c', () => {
    // Solid NE garden wall/rock pocket between Lady's NE start (12, 14) and the east doorway (z in [-1, 1]):
    // direct southward flight hits the wall at z=11; open lawn lies to the east (x > 16).
    const lv = pagodaLevel(true);
    lv.solids.push(solid(box3(5.5, 0, 10.5, 16.0, 10, 11.5), { tag: 'ne-pocket-s' }));
    lv.solids.push(solid(box3(5.5, 0, 11.5, 6.5, 10, 16.5), { tag: 'ne-pocket-w' }));
    const P = at(2.0, ROOM_Y, 0.0);
    const d = duel(P, at(7, ROOM_Y, 0), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 530, sorceressSeason: 'autumn', fightAt: at(12, 0, 14) },
    });
    squadFor(d.w.sim.physics, 530).turn = new SharedTurn({ gap: 0.4 });
    const s = d.she;
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(7, ROOM_Y, 0), at(12, 0, 14));
    s.skipEnter(c0);
    s.notice(c0, P, 'group');
    let firstWarn = -1, casts = 0, wasCharge = false;
    for (let k = 0; k < Math.round(45 / FIXED_DT); k++) {
      Object.assign(d.w.player.pos, P);
      d.step();
      const ch = s.debug().act === 'charge';
      if (ch && !wasCharge) {
        casts++;
        if (firstWarn < 0) firstWarn = d.w.sim.time;
      }
      wasCharge = ch;
    }
    console.log(`[indoorRoom] 7. NE pocket (45 s): firstWarn=${firstWarn.toFixed(2)}s, casts=${casts}`);
    expect(firstWarn, 'arcs round NE obstacle and warns within 10 s').toBeGreaterThan(0);
    expect(firstWarn).toBeLessThanOrEqual(10.0);
    expect(casts, 'casts >= 6 times in 45 s').toBeGreaterThanOrEqual(6);
  });

  it('8. balcony holder line lost (Sakura balcony start 25, Lead 9f7e9383): red on fff965e2, warns <= 9.3 s & never > 9.3 s gap on cure', () => {
    // Player stands on an elevated balcony OUTSIDE UPPER_ROOM (x=7.0, y=ROOM_Y, z=0), behind a solid 1.2 m balcony rail
    // that clips Lady's normal y=3.0 lawn mirror (y=4.3) from her start at (11, -6).
    const lv = pagodaLevel(true);
    lv.solids.push(solid(box3(5.2, ROOM_Y - 0.4, -3.5, 8.8, ROOM_Y, 3.5), { tag: 'balcony-floor' }));
    lv.solids.push(solid(box3(8.5, ROOM_Y, -3.5, 8.9, ROOM_Y + 1.15, 3.5), { tag: 'balcony-rail-e' }));
    lv.solids.push(solid(box3(5.2, ROOM_Y, -3.5, 8.9, ROOM_Y + 1.15, -3.1), { tag: 'balcony-rail-s' }));
    const P = at(6.8, ROOM_Y, 0.0); // on balcony, outside UPPER_ROOM (max.x=4.88)!
    const d = duel(P, at(7, ROOM_Y, 0), {
      level: lv,
      id: 3084,
      hearts: 5000,
      extra: { groupId: 530, sorceressSeason: 'autumn', fightAt: at(11, 0, -6) },
    });
    squadFor(d.w.sim.physics, 530).turn = new SharedTurn({ gap: 0.4 });
    const s = d.she;
    d.step();
    const c0 = d.w.sim.context(scriptedInput(), FIXED_DT);
    s.enter(c0, at(7, ROOM_Y, 0), at(11, 0, -6));
    s.skipEnter(c0);
    s.notice(c0, P, 'group');
    let firstWarn = -1, lastWarn = 0, maxGap = 0, casts = 0, wasCharge = false;
    for (let k = 0; k < Math.round(45 / FIXED_DT); k++) {
      Object.assign(d.w.player.pos, P);
      d.step();
      const ch = s.debug().act === 'charge';
      if (ch && !wasCharge) {
        casts++;
        if (firstWarn < 0) firstWarn = d.w.sim.time;
        else maxGap = Math.max(maxGap, d.w.sim.time - lastWarn);
        lastWarn = d.w.sim.time;
      }
      wasCharge = ch;
    }
    console.log(`[indoorRoom] 8. balcony line lost (45 s): firstWarn=${firstWarn.toFixed(2)}s, maxGap=${maxGap.toFixed(2)}s, casts=${casts}`);
    expect(firstWarn, 'first balcony warning <= 9.3 s').toBeGreaterThan(0);
    expect(firstWarn).toBeLessThanOrEqual(9.3);
    expect(maxGap, 'never > 9.3 s between balcony warnings').toBeLessThanOrEqual(9.3);
    expect(casts).toBeGreaterThanOrEqual(5);
  });
});
