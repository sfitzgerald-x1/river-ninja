// BATTLE ARCHER RETREAT KEEPS TO THE ACTIVE ACT'S GROUND (Mechanics Lead 64d6f7b4):
// In a multi-act battle (such as the four-season garden), `memberGround` spans all acts while the player's
// outside clock reads `onActiveGround` (the active act's ground + its strip). An archer backing away must never
// retreat off the active act's ground; at its edge she stops, turns at bay, and fights. Outside a battle: unchanged.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { setActiveActGround, setArrivedInAct } from '../shared/battle';
import { ARCHER } from '../shared/tuning';
import { arena, archerSpawn, at, flatLevel } from './testkit';

const T = { timeout: 60_000 };

describe('battle archer retreat stays on the active act ground (Lead 64d6f7b4)', () => {
  // Four-season battle ground spans z = -30..+30, while the active act (spring) ends at z = +2.0!
  const FULL_GROUND = [box3(-20, -2, -30, 20, 10, 30)];
  const ACT_GROUND = [box3(-20, -2, -30, 20, 10, 2.0)];

  it('chased to the active act ground edge (z = +2): she never crosses it, turns at bay, and warns within ~2 s of reaching the edge', T, () => {
    const B = { groupId: 751, gap: 0.4, ground: FULL_GROUND };
    const L: Level = { ...flatLevel(), battles: [B] };
    const sp = archerSpawn(9871, at(0, 0, 0.5), Math.PI, { groupId: 751 });
    const w = arena([sp], at(0, 0, -2.5), { level: L, player: 'stub' });
    setActiveActGround(w.sim.physics, 751, ACT_GROUND);
    const a = w.archers[0];
    w.run(0.05);
    w.alertAll();
    let maxZ = -Infinity, firstDrawAt = Infinity;
    w.run(6.0, undefined, () => {
      // Player chases 2.5 m south of her, driving her north toward z = +2 edge
      Object.assign(w.player.pos, at(a.pos.x, 0, a.pos.z - 2.5));
      w.alertAll();
      if (a.pos.z > maxZ) maxZ = a.pos.z;
      const e = w.events('enemyTelegraph', (q) => q.enemyId === 9871 && q.kind === 'shoot')[0];
      if (e && firstDrawAt === Infinity) firstDrawAt = w.sim.time;
    });
    const draws = w.events('enemyTelegraph', (q) => q.enemyId === 9871 && q.kind === 'shoot');
    console.log(`[retreat-ground] battle act edge (z<=2): maxZ=${maxZ.toFixed(2)}, firstDrawAt=${firstDrawAt.toFixed(2)}s, draws=${draws.length}, refused=${a.retreatGroundRefused}`);
    expect(maxZ, 'never crosses active act ground edge z=2').toBeLessThanOrEqual(2.05);
    expect(a.retreatGroundRefused, 'act-ground retreat guard fired').toBeGreaterThan(0);
    expect(draws.length, 'turns at bay and shoots').toBeGreaterThan(0);
    expect(firstDrawAt, 'warns promptly after reaching edge').toBeLessThanOrEqual(3.5);
    for (const e of draws) expect(e.p.duration, 'full warning length').toBe(ARCHER.drawTelegraph);
  });

  it('control without a battle: chased from the same spot, she crosses z = +2 and retreatGroundRefused stays 0', T, () => {
    const sp = archerSpawn(9872, at(0, 0, 0.5), Math.PI, { groupId: 752 });
    const w = arena([sp], at(0, 0, -2.5), { level: flatLevel(), player: 'stub' });
    const a = w.archers[0];
    w.run(0.05);
    w.alertAll();
    let maxZ = -Infinity;
    w.run(4.0, undefined, () => {
      Object.assign(w.player.pos, at(a.pos.x, 0, a.pos.z - 2.5));
      w.alertAll();
      if (a.pos.z > maxZ) maxZ = a.pos.z;
    });
    console.log(`[retreat-ground] control (no battle): maxZ=${maxZ.toFixed(2)}, refused=${a.retreatGroundRefused}`);
    expect(maxZ, 'crosses z=2 freely without a battle').toBeGreaterThan(6.0);
    expect(a.retreatGroundRefused, 'refusal never fires outside a battle').toBe(0);
  });

  it('repositioning for a line (planBand / relocate): best line off active act ground is refused, takes best spot on it and shoots', T, () => {
    const B = { groupId: 753, gap: 0.4, ground: FULL_GROUND };
    // Wall blocks direct line from (0, 0, 0.5) to player at (12, 0, 1.5); closest open path around the wall is at z = +4 (off ACT_GROUND z<=2),
    // while the longer open line inside ACT_GROUND is at z = -2.5!
    const wall = { id: 9875, box: box3(5.5, 0, -1.5, 6.5, 3.0, 3.0), material: 'stone' as const };
    const L: Level = { ...flatLevel(), solids: [...flatLevel().solids, wall], battles: [B] };
    const sp = archerSpawn(9873, at(0, 0, 0.5), Math.PI / 2, { groupId: 753 });
    const w = arena([sp], at(12, 0, 1.5), { level: L, player: 'stub' });
    setActiveActGround(w.sim.physics, 753, ACT_GROUND);
    const a = w.archers[0];
    w.run(0.05);
    w.alertAll();
    let maxZ = -Infinity;
    w.run(8.0, undefined, () => {
      Object.assign(w.player.pos, at(12, 0, 1.5));
      w.alertAll();
      if (a.pos.z > maxZ) maxZ = a.pos.z;
    });
    const draws = w.events('enemyTelegraph', (q) => q.enemyId === 9873 && q.kind === 'shoot');
    console.log(`[retreat-ground] reposition around wall (act z<=2): maxZ=${maxZ.toFixed(2)}, final=(${a.pos.x.toFixed(1)},${a.pos.z.toFixed(1)}), draws=${draws.length}, refused=${a.retreatGroundRefused}`);
    expect(maxZ, 'never crosses active act ground edge z=2 while repositioning').toBeLessThanOrEqual(2.05);
    expect(a.retreatGroundRefused, 'act-ground guard fired during repositioning').toBeGreaterThan(0);
    expect(draws.length, 'finds a line on active ground and shoots').toBeGreaterThan(0);
  });

  it('refused repeatedly at the active act ground edge: draws or jabs within 2.5 s of the first refusal (never spins in place)', T, () => {
    const B = { groupId: 754, gap: 0.4, ground: FULL_GROUND };
    const L: Level = { ...flatLevel(), battles: [B] };
    // Player stands 3 m south of her right at the north edge z = 1.9 so every retreat & reposition north is refused
    const sp = archerSpawn(9874, at(0, 0, 1.8), Math.PI, { groupId: 754 });
    const w = arena([sp], at(0, 0, -1.2), { level: L, player: 'stub' });
    setActiveActGround(w.sim.physics, 754, ACT_GROUND);
    const a = w.archers[0];
    w.run(0.05);
    w.alertAll();
    let firstRefusalAt = Infinity, firstActionAt = Infinity;
    w.run(5.0, undefined, () => {
      Object.assign(w.player.pos, at(a.pos.x, 0, a.pos.z - 3.0));
      w.alertAll();
      if (a.retreatGroundRefused > 0 && firstRefusalAt === Infinity) firstRefusalAt = w.sim.time;
      const act = w.events('enemyTelegraph', (q) => q.enemyId === 9874 && (q.kind === 'shoot' || q.kind === 'jab'))[0];
      if (act && firstActionAt === Infinity) firstActionAt = w.sim.time;
    });
    const delta = firstActionAt - firstRefusalAt;
    console.log(`[retreat-ground] repeated edge refusal: firstRefusalAt=${firstRefusalAt.toFixed(2)}s, firstActionAt=${firstActionAt.toFixed(2)}s, delta=${delta.toFixed(2)}s, refused=${a.retreatGroundRefused}`);
    expect(firstRefusalAt, 'refusal fired').toBeLessThan(1.0);
    expect(delta, 'draws or jabs within 2.5 s of first refusal').toBeLessThanOrEqual(2.5);
  });

  it('rev3e: backing off from 1 m inside the northern edge under approach alone stays on the strip (never beyond)', T, () => {
    const B = { groupId: 755, gap: 0.4, ground: FULL_GROUND, strip: 4, acts: [{ ground: ACT_GROUND, company: [9875] }] };
    const L: Level = { ...flatLevel(), battles: [B] };
    const sp = archerSpawn(9875, at(0, 0, 1.0), Math.PI, { groupId: 755 });
    const w = arena([sp], at(0, 0, -2.0), { level: L, player: 'stub' });
    setActiveActGround(w.sim.physics, 755, ACT_GROUND);
    setArrivedInAct(w.sim.physics, 755, new Set([9875]));
    const a = w.archers[0];
    w.run(0.05);
    w.alertAll();
    let maxZ = a.pos.z;
    w.run(6.0, undefined, () => {
      w.player.pos.z = Math.min(5.2, -2.0 + w.sim.time * 1.8);
      w.alertAll();
      if (a.pos.z > maxZ) maxZ = a.pos.z;
    });
    console.log(`[rev3e edge-approach] maxZ=${maxZ.toFixed(2)} (strip<=6.00) checks=${a.actGroundChecks} nearestCalls=${a.actNearestCalls} refused=${a.retreatGroundRefused}`);
    expect(maxZ, 'never steps beyond the strip (z <= 6.05)').toBeLessThanOrEqual(6.05);
    expect(a.actNearestCalls, 'nearestInArena never called while inside').toBe(0);
  });

  it('rev3e: arrived archer placed 2 m beyond the strip walks straight back in and opens no warning until inside', T, () => {
    const B = { groupId: 756, gap: 0.4, ground: FULL_GROUND, strip: 4, acts: [{ ground: ACT_GROUND, company: [9876] }] };
    const L: Level = { ...flatLevel(), battles: [B] };
    const sp = archerSpawn(9876, at(0, 0, 1.0), Math.PI, { groupId: 756 });
    const w = arena([sp], at(0, 0, -10), { level: L, player: 'stub' });
    setActiveActGround(w.sim.physics, 756, ACT_GROUND);
    setArrivedInAct(w.sim.physics, 756, new Set([9876]));
    const a = w.archers[0];
    w.run(0.05);
    a.pos.z = 8.0; // knocked 2 m beyond strip (z = 6)
    w.alertAll();
    let warnsOutside = 0, warnsInside = 0, backInsideAt = Infinity;
    w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId !== 9876) return;
      if (a.pos.z > 6.02) warnsOutside++;
      else warnsInside++;
    });
    w.run(6.0, undefined, () => {
      w.alertAll();
      if (a.pos.z <= 6.02 && backInsideAt === Infinity) backInsideAt = w.sim.time;
    });
    console.log(`[rev3e knockback-return] finalZ=${a.pos.z.toFixed(2)} backInsideAt=${backInsideAt.toFixed(2)}s warnsOutside=${warnsOutside} warnsInside=${warnsInside} checks=${a.actGroundChecks} nearestCalls=${a.actNearestCalls}`);
    expect(backInsideAt, 'returned inside strip within 3 s').toBeLessThanOrEqual(3.0);
    expect(a.pos.z, 'stayed inside strip').toBeLessThanOrEqual(6.05);
    expect(warnsOutside, '0 warnings while outside strip').toBe(0);
    expect(warnsInside, 'warns after returning inside').toBeGreaterThan(0);
  });

  it('rev3e: posted archer who never stood on the act ground stays at her post (actNearestCalls === 0) and warns normally', T, () => {
    const B = { groupId: 757, gap: 0.4, strip: 4, ground: FULL_GROUND, acts: [{ ground: ACT_GROUND, company: [9877] }] };
    const L: Level = { ...flatLevel(), battles: [B] };
    const sp = archerSpawn(9877, at(0, 0, 8.0), Math.PI, { groupId: 757 }); // posted outside act ground+strip
    const w = arena([sp], at(0, 0, -6), { level: L, player: 'stub' });
    setActiveActGround(w.sim.physics, 757, ACT_GROUND);
    setArrivedInAct(w.sim.physics, 757, new Set([9877]));
    const a = w.archers[0];
    w.run(0.05);
    w.alertAll();
    let warns = 0;
    w.sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === 9877) warns++; });
    w.run(5.0, undefined, () => { w.alertAll(); });
    console.log(`[rev3e posted-off-ground] finalZ=${a.pos.z.toFixed(2)} warns=${warns} nearestCalls=${a.actNearestCalls}`);
    expect(a.actNearestCalls, 'never pulled off post when never inside arena').toBe(0);
    expect(warns, 'warns normally from post').toBeGreaterThan(0);
  });
});
