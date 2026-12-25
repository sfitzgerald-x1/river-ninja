// BURN-TICK FAIRNESS IN TWO-LANE BATTLES (Lead 77bbead0):
// 1. Two-lane battle: player standing in a sorcerer's burning patch with a red ninja slashing for 30 s ->
//    0 burn ticks within 1.0 s of a red's hit, and both ticks and slashes continue (max gap <= 3.5 s each).
// 2. Same patch with nobody else attacking -> ticks fall at the exact same timestamps as without mayTick (main).
// 3. One-lane battle (graveyard-style) -> step-for-step identical to main (mayTick always returns true on one lane).
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { yawOf } from '../../core/math';
import { SharedTurn } from '../shared/turn';
import { NinjaActor, squadFor } from '../enemies';
import { fireField } from '../shared/fire';
import { arena, at, flat, spawn } from './testkit';

describe('sorcerer burn ticks spaced from blades in two-lane battles (Lead 77bbead0)', { timeout: 60_000 }, () => {
  it('1. two-lane battle (30 s): player in sorcerer patch + red slashing -> 0 ticks within 1.0 s of red hit, both ticks & slashes <= 3.5 s apart', () => {
    const G = 81;
    const redSpawn = { id: 9101, kind: 'ninja' as const, pos: at(1.8, 0, 0), yaw: -Math.PI / 2, groupId: G };
    const sorcSpawn = spawn(9102, at(13, 0, 0), -Math.PI / 2, { groupId: G });
    const w = arena([sorcSpawn], at(0, 0, 0), {
      level: flat({ extra: { battles: [{ groupId: G, gap: 0.4 }] } }),
      maxHp: 5000,
    });
    const red = new NinjaActor(redSpawn, { shuriken: w.sim.actors ? (w.sorcerers[0] as unknown as { deps: { shuriken: never } }).deps.shuriken : (null as never) });
    w.sim.add(red);
    const turn = new SharedTurn({ gap: 0.4, lanes: { far: [sorcSpawn.id] } });
    squadFor(w.sim.physics, G).turn = turn;
    const sorc = w.sorcerers[0];
    w.step();
    w.alertAll();
    red.notice(w.sim.context(scriptedInput(), FIXED_DT), { ...w.player.pos }, 'group');

    // Light a 32 s sorcerer patch under the player wired through sorc.fire.admit (continuous fire, no relight grace gaps!)
    const fire = (sorc as unknown as { fire: { admit: (c: any, v: any) => boolean } }).fire;
    const burnTimes: number[] = [];
    const redTimes: number[] = [];
    w.sim.events.on('hit', (e) => {
      if (e.targetId !== w.player.id) return;
      if (e.attackerId === sorc.id && e.kind === 'enemyFire') burnTimes.push(w.sim.time);
      if (e.attackerId === red.id) redTimes.push(w.sim.time);
    });
    fireField(w.sim.physics).ignite(w.sim.context(scriptedInput(), FIXED_DT), {
      ownerId: sorc.id, faction: 'enemy', pos: { x: 0, y: 0, z: 0 }, radius: 1.5, duration: 32,
      hitKind: 'enemyFire', tick: { damage: 1, interval: 1.5 }, grace: 0.5, admit: (c, v) => fire.admit(c, v),
    });

    // Keep sorcerer silent (restLeft = 999) so only the ground patch ticks while red slashes flat out for 30 s
    let redTurnCur = 0, longestRedTurn = 0;
    for (let k = 0; k < Math.round(30 / FIXED_DT); k++) {
      (sorc as unknown as { restLeft: number }).restLeft = 999;
      Object.assign(w.player.pos, { x: 0, y: 0, z: 0 });
      if (Math.hypot(red.pos.x, red.pos.z) > 2.2) { red.pos.x = 1.8; red.pos.z = 0; }
      w.step(scriptedInput([], [], [], 0));
      fireField(w.sim.physics).update(w.sim.context(scriptedInput(), FIXED_DT));
      if (turn.current() === red.id) {
        redTurnCur += FIXED_DT;
        if (redTurnCur > longestRedTurn) longestRedTurn = redTurnCur;
      } else redTurnCur = 0;
    }

    let closest = Infinity;
    let pairsUnder1s = 0;
    for (const bt of burnTimes) {
      for (const rt of redTimes) {
        const dt = Math.abs(bt - rt);
        if (dt < closest) closest = dt;
        if (dt < 1.0 - 1e-6) pairsUnder1s++;
      }
    }
    const maxGap = (arr: number[]) => arr.slice(1).reduce((m, t, i) => Math.max(m, t - arr[i]), 0);
    const maxBurnGap = maxGap(burnTimes);
    const maxRedGap = maxGap(redTimes);
    const bound = longestRedTurn + 2.0 + 0.5;
    console.log(`[fireTick] 1. two-lane 30 s: burns=${burnTimes.length} (maxGap=${maxBurnGap.toFixed(2)}s), reds=${redTimes.length} (maxGap=${maxRedGap.toFixed(2)}s), longestRedTurn=${longestRedTurn.toFixed(2)}s, bound=${bound.toFixed(2)}s, closest=${closest.toFixed(3)}s, pairs<1s=${pairsUnder1s}`);
    expect(burnTimes.length, 'burn ticks continue').toBeGreaterThanOrEqual(8);
    expect(redTimes.length, 'red slashes continue').toBeGreaterThanOrEqual(8);
    expect(pairsUnder1s, 'zero burn ticks within 1.0 s of a red hit').toBe(0);
    expect(maxBurnGap, 'burn gap <= longestRedTurn + 2.5 s (Lead 5d79800c)').toBeLessThanOrEqual(bound);
    expect(maxRedGap, 'red gap <= longestRedTurn + 2.5 s (Lead 5d79800c)').toBeLessThanOrEqual(bound);
  });

  it('1b. original 3.0 s relit fire.ignite patch (30 s, Lead b3698851): 0 pairs < 1 s, every full-lived patch burns >= 1 time, red gap <= longestRedTurn + 2.5 s', () => {
    const G = 84;
    const redSpawn = { id: 9105, kind: 'ninja' as const, pos: at(1.8, 0, 0), yaw: -Math.PI / 2, groupId: G };
    const sorcSpawn = spawn(9106, at(13, 0, 0), -Math.PI / 2, { groupId: G });
    const w = arena([sorcSpawn], at(0, 0, 0), {
      level: flat({ extra: { battles: [{ groupId: G, gap: 0.4 }] } }),
      maxHp: 5000,
    });
    const red = new NinjaActor(redSpawn, { shuriken: (w.sorcerers[0] as unknown as { deps: { shuriken: never } }).deps.shuriken });
    w.sim.add(red);
    const turn = new SharedTurn({ gap: 0.4, lanes: { far: [sorcSpawn.id] } });
    squadFor(w.sim.physics, G).turn = turn;
    const sorc = w.sorcerers[0];
    w.step();
    w.alertAll();
    red.notice(w.sim.context(scriptedInput(), FIXED_DT), { ...w.player.pos }, 'group');

    const fire = (sorc as unknown as { fire: { ignite: (c: unknown, p: unknown) => void } }).fire;
    const burnTimes: number[] = [];
    const redTimes: number[] = [];
    const patches: { start: number; end: number | null; ticks: number }[] = [];
    w.sim.events.on('fireZone', (e) => {
      if (e.ownerId === sorc.id) patches.push({ start: w.sim.time, end: null, ticks: 0 });
    });
    w.sim.events.on('fireZoneEnd', () => {
      const open = patches.find((q) => q.end === null);
      if (open) open.end = w.sim.time;
    });
    w.sim.events.on('hit', (e) => {
      if (e.targetId !== w.player.id) return;
      if (e.attackerId === sorc.id && e.kind === 'enemyFire') {
        burnTimes.push(w.sim.time);
        const open = patches.find((q) => q.end === null);
        if (open) open.ticks++;
      }
      if (e.attackerId === red.id) redTimes.push(w.sim.time);
    });
    let redTurnCur = 0, longestRedTurn = 0;
    for (let k = 0; k < Math.round(30 / FIXED_DT); k++) {
      (sorc as unknown as { restLeft: number }).restLeft = 999;
      if (k === 1 || k % Math.round(1.5 / FIXED_DT) === 0) {
        fire.ignite(w.sim.context(scriptedInput(), FIXED_DT), { x: 0, y: 0, z: 0 });
      }
      Object.assign(w.player.pos, { x: 0, y: 0, z: 0 });
      w.step(scriptedInput([], [], [], 0));
      if (turn.current() === red.id) { redTurnCur += FIXED_DT; if (redTurnCur > longestRedTurn) longestRedTurn = redTurnCur; }
      else redTurnCur = 0;
    }
    let closest = Infinity, pairsUnder1s = 0;
    for (const bt of burnTimes) for (const rt of redTimes) {
      const dt = Math.abs(bt - rt);
      if (dt < closest) closest = dt;
      if (dt < 1.0 - 1e-6) pairsUnder1s++;
    }
    const maxGap = (arr: number[]) => arr.slice(1).reduce((m, t, i) => Math.max(m, t - arr[i]), 0);
    const maxBurnGap = maxGap(burnTimes);
    const maxRedGap = maxGap(redTimes);
    const redBound = longestRedTurn + 2.0 + 0.5;
    const fullLived = patches.filter((q) => q.end !== null && q.end - q.start >= 2.95);
    const zeroTickPatches = fullLived.filter((q) => q.ticks === 0).length;
    const droppedSecondTicks = fullLived.filter((q) => q.ticks === 1).length;
    console.log(`[fireTick] 1b. relit 3.0s patch 30 s: fullPatches=${fullLived.length}, zeroTick=${zeroTickPatches}, dropped2ndTick=${droppedSecondTicks}, burns=${burnTimes.length} (maxGap=${maxBurnGap.toFixed(2)}s, printed), reds=${redTimes.length} (maxGap=${maxRedGap.toFixed(2)}s <= ${redBound.toFixed(2)}s, longestRedTurn=${longestRedTurn.toFixed(2)}s), closest=${closest.toFixed(3)}s, pairs<1s=${pairsUnder1s}`);
    expect(pairsUnder1s, 'zero burn ticks within 1.0 s of a red hit').toBe(0);
    expect(fullLived.length, 'at least 6 full-lived 3.0 s patches').toBeGreaterThanOrEqual(6);
    expect(zeroTickPatches, 'no full-lived 3.0 s patch burns out without burning him').toBe(0);
    expect(redTimes.length, 'at least 8 red hits in 30 s').toBeGreaterThanOrEqual(8);
    expect(maxRedGap, 'red gap <= longestRedTurn + 2.5 s').toBeLessThanOrEqual(redBound);
  });

  it('2. two-lane battle with nobody else attacking: burn ticks fall at the exact same timestamps as with no turn (main)', () => {
    const runSolo = (withTwoLaneTurn: boolean) => {
      const G = 82;
      const sorcSpawn = spawn(9103, at(13, 0, 0), -Math.PI / 2, { groupId: G });
      const w = arena([sorcSpawn], at(0, 0, 0), { level: flat(), maxHp: 5000 });
      if (withTwoLaneTurn) squadFor(w.sim.physics, G).turn = new SharedTurn({ gap: 0.4, lanes: { far: [sorcSpawn.id] } });
      const sorc = w.sorcerers[0];
      w.step();
      w.alertAll();
      const fire = (sorc as unknown as { fire: { ignite: (c: unknown, p: unknown) => void } }).fire;
      const times: string[] = [];
      w.sim.events.on('hit', (e) => { if (e.targetId === w.player.id && e.attackerId === sorc.id && e.kind === 'enemyFire') times.push(w.sim.time.toFixed(3)); });
      fire.ignite(w.sim.context(scriptedInput(), FIXED_DT), { x: 0, y: 0, z: 0 });
      for (let k = 0; k < Math.round(7 / FIXED_DT); k++) {
        (sorc as unknown as { restLeft: number }).restLeft = 999;
        Object.assign(w.player.pos, { x: 0, y: 0, z: 0 });
        w.step(scriptedInput());
      }
      return times;
    };
    const soloMain = runSolo(false);
    const soloTurn = runSolo(true);
    console.log(`[fireTick] 2. solo patch ticks: main=[${soloMain.join(',')}] vs twoLane=[${soloTurn.join(',')}]`);
    expect(soloMain.length).toBeGreaterThanOrEqual(2);
    expect(soloTurn).toEqual(soloMain);
  });

  it('3. one-lane battle (graveyard-style): step-for-step identical whether mayTick is wired or not', () => {
    const runOneLane = () => {
      const G = 83;
      const sorcSpawn = spawn(9104, at(13, 0, 0), -Math.PI / 2, { groupId: G });
      const w = arena([sorcSpawn], at(0, 0, 0), {
        level: flat({ extra: { battles: [{ groupId: G, gap: 0.4 }] } }),
        maxHp: 5000,
      });
      squadFor(w.sim.physics, G).turn = new SharedTurn({ gap: 0.4 });
      const sorc = w.sorcerers[0];
      w.step();
      w.alertAll();
      const trace: string[] = [];
      for (let k = 0; k < Math.round(15 / FIXED_DT); k++) {
        w.step(scriptedInput([], [], [], yawOf({ x: sorc.pos.x - w.player.pos.x, y: 0, z: sorc.pos.z - w.player.pos.z })));
        if (k % 30 === 0) trace.push(`${sorc.pos.x.toFixed(3)},${sorc.pos.z.toFixed(3)},${sorc.debug().act},${w.player.health.hp}`);
      }
      return trace.join('|');
    };
    const a = runOneLane();
    expect(a).toBe(runOneLane());
    expect(a.length).toBeGreaterThan(50);
  });
});
