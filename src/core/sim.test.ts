import { describe, expect, it } from 'vitest';
import type { Actor, SimContext } from './contract';
import { Sim } from './sim';
import { makeTestLevel } from './testLevel';

function stub(id: number, onUpdate?: (ctx: SimContext) => void): Actor & { updates: number; isGone: boolean } {
  const a = {
    id, kind: 'ninja', faction: 'enemy', pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0,
    updates: 0, isGone: false,
    bounds: () => ({ min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } }),
    alive: () => true, hp: () => 1, maxHp: () => 1, awareness: () => 'unaware',
    gone: () => a.isGone,
    receiveHit: () => ({ applied: false }),
    update(ctx: SimContext) { a.updates++; onUpdate?.(ctx); },
    view: () => ({}),
  };
  return a as unknown as Actor & { updates: number; isGone: boolean };
}

describe('Sim actor lifecycle', () => {
  it('spawnActor joins after the actor loop (updated from the next step), regardless of the spawner position', () => {
    const sim = new Sim(makeTestLevel());
    const late = stub(2);
    let spawned = false;
    const king = stub(1, (ctx) => { if (!spawned) { spawned = true; ctx.spawnActor(late); } });
    sim.add(stub(0));
    sim.add(king);
    sim.step(undefined, 1 / 60);
    expect(sim.actors.map((a) => a.id)).toEqual([0, 1, 2]);
    expect(late.updates).toBe(0);
    sim.step(undefined, 1 / 60);
    expect(late.updates).toBe(1);
  });

  it('a spawn is invisible to later actors in the same loop, visible to that step\'s projectiles', () => {
    const sim = new Sim(makeTestLevel());
    const late = stub(9);
    let seenByLater = true;
    sim.add(stub(1, (ctx) => ctx.spawnActor(late)));
    sim.add(stub(2, (ctx) => { seenByLater = ctx.actors.includes(late); }));
    const ref = sim.actors;
    let projectileSaw: { same: boolean; present: boolean; updates: number } | null = null;
    sim.projectiles.push({ id: 1, alive: () => false, view: () => ({}) as never,
      update: (ctx: SimContext) => { projectileSaw = { same: ctx.actors === ref, present: ctx.actors.includes(late), updates: late.updates }; } });
    sim.step(undefined, 1 / 60);
    expect(seenByLater).toBe(false);
    expect(projectileSaw).toEqual({ same: true, present: true, updates: 0 });
  });

  it('a registered player with gone() === true and a dead enemy without gone() both remain', () => {
    const sim = new Sim(makeTestLevel());
    const player = stub(1);
    (player as { faction: string }).faction = 'player';
    player.isGone = true;
    const corpse = stub(2);
    (corpse as unknown as { alive: () => boolean }).alive = () => false;
    (corpse as unknown as { gone: undefined }).gone = undefined;
    sim.add(player); sim.add(corpse);
    expect(sim.player).toBe(player);
    sim.step(undefined, 1 / 60);
    expect(sim.actors.map((a) => a.id)).toEqual([1, 2]);
  });

  it('actors whose gone() is true leave after the loop, in place (the array keeps its identity), before projectiles run', () => {
    const sim = new Sim(makeTestLevel());
    const before = stub(0);
    const henchman = stub(1, () => { henchman.isGone = true; });
    const after = stub(2);
    sim.add(before); sim.add(henchman); sim.add(after);
    const ref = sim.actors;
    let projectileSawRemoved = true;
    sim.projectiles.push({ id: 1, alive: () => false, view: () => ({}) as never,
      update: (ctx: SimContext) => { projectileSawRemoved = ctx.actors.includes(henchman); } });
    sim.step(undefined, 1 / 60);
    expect(projectileSawRemoved).toBe(false);
    expect(sim.actors).toBe(ref);
    expect(sim.actors.map((a) => a.id)).toEqual([0, 2]);
    expect(after.updates).toBe(1); // the loop finished before the removal: nobody was skipped
  });
});

describe('Sim activation (Actor.canSleep, ACTIVATION)', () => {
  const DT = 1 / 60;
  const at = (a: Actor, x: number) => { (a.pos as { x: number }).x = x; };
  function world(activation: boolean) {
    const sim = new Sim(makeTestLevel(), { activation });
    const player = stub(1);
    (player as { faction: string }).faction = 'player';
    sim.add(player);
    return sim;
  }
  function sleeper(id: number, x: number, dts: number[], sleepy = { v: true }) {
    const a = stub(id, (ctx) => dts.push(ctx.dt));
    (a as unknown as { canSleep: () => boolean }).canSleep = () => sleepy.v;
    at(a, x);
    return a;
  }

  it('is off by default: every actor updates every step, canSleep or not', () => {
    const sim = world(false);
    const dts: number[] = [];
    const far = sleeper(2, 500, dts);
    sim.add(far);
    for (let i = 0; i < 8; i++) sim.step(undefined, DT);
    expect(far.updates).toBe(8);
    expect(dts.every((d) => d === DT)).toBe(true);
  });

  it('full rate within 60 m; actors without canSleep and canSleep() === false always run', () => {
    const sim = world(true);
    const near = sleeper(2, 30, []);
    const plain = stub(3); at(plain, 500);
    const awake = sleeper(4, 500, [], { v: false });
    sim.add(near); sim.add(plain); sim.add(awake);
    for (let i = 0; i < 12; i++) sim.step(undefined, DT);
    expect([near.updates, plain.updates, awake.updates]).toEqual([12, 12, 12]);
  });

  it('thin tier (60–120 m): every 4th step, staggered by id, ctx.dt = time since last update', () => {
    const sim = world(true);
    const dts: number[] = [];
    const mid = sleeper(5, 90, dts);
    sim.add(mid);
    for (let i = 0; i < 40; i++) sim.step(undefined, DT);
    expect(mid.updates).toBe(10);
    // steady state: four fixed steps per update; total simulated time never exceeds elapsed time
    expect(dts.slice(1).every((d) => Math.abs(d - 4 * DT) < 1e-9)).toBe(true);
    expect(dts.reduce((s, d) => s + d, 0)).toBeLessThanOrEqual(sim.time + 1e-9);
  });

  it('dormant beyond 120 m (no updates), wakes with one fixed step inside 110 m (hysteresis), no catch-up', () => {
    const sim = world(true);
    const dts: number[] = [];
    const far = sleeper(6, 200, dts);
    sim.add(far);
    for (let i = 0; i < 30; i++) sim.step(undefined, DT);
    expect(far.updates).toBe(0);
    at(far, 115); // inside dormant, outside dormant − hysteresis: stays asleep
    for (let i = 0; i < 8; i++) sim.step(undefined, DT);
    expect(far.updates).toBe(0);
    at(far, 105);
    sim.step(undefined, DT);
    expect(far.updates).toBe(1);
    expect(dts[0]).toBe(DT);
  });

  it('eligibility is checked every step: an actor that stops being able to sleep runs at full rate that same step', () => {
    const sim = world(true);
    const sleepy = { v: true };
    const dts: number[] = [];
    const a = sleeper(7, 500, dts, sleepy);
    sim.add(a);
    for (let i = 0; i < 10; i++) sim.step(undefined, DT);
    expect(a.updates).toBe(0);
    sleepy.v = false; // e.g. it heard a noise
    sim.step(undefined, DT);
    expect(a.updates).toBe(1);
    expect(dts[0]).toBe(DT);
  });

  it("'hold' skips the update at any distance (even 0 m); the first step after it runs with that step's dt, in any tier", () => {
    const sim = world(true);
    const held = { v: 'hold' as boolean | 'hold' };
    const nearDts: number[] = [];
    const near = stub(9, (ctx) => nearDts.push(ctx.dt));
    (near as unknown as { canSleep: () => boolean | 'hold' }).canSleep = () => held.v;
    at(near, 0);
    const midDts: number[] = [];
    const mid = stub(10, (ctx) => midDts.push(ctx.dt));
    (mid as unknown as { canSleep: () => boolean | 'hold' }).canSleep = () => held.v;
    at(mid, 90);
    sim.add(near); sim.add(mid);
    // prime the thin-tier actor with real updates first, so it has a last-update time the hold must forget
    held.v = true;
    for (let i = 0; i < 8; i++) sim.step(undefined, DT);
    expect(mid.updates).toBe(2);
    const nearBefore = near.updates;
    const midBefore = mid.updates;
    nearDts.length = 0; midDts.length = 0;
    held.v = 'hold';
    for (let i = 0; i < 20; i++) sim.step(undefined, DT);
    expect([near.updates - nearBefore, mid.updates - midBefore]).toEqual([0, 0]);
    held.v = true; // the cell wakes into LISTENING: ordinary sleepy rules again, from this step
    for (let i = 0; i < 8; i++) sim.step(undefined, DT);
    expect(near.updates - nearBefore).toBe(8);
    expect(nearDts.every((d) => d === DT)).toBe(true);
    expect(mid.updates - midBefore).toBe(2); // thin tier: its normal stagger, every 4th step
    expect(midDts[0]).toBe(DT); // first ACTUAL update: one step's dt, no catch-up on the 20 held steps
  });

  it("'hold' is ignored when activation is off (every actor updates every step)", () => {
    const sim = world(false);
    const a = stub(11);
    (a as unknown as { canSleep: () => 'hold' }).canSleep = () => 'hold';
    sim.add(a);
    for (let i = 0; i < 5; i++) sim.step(undefined, DT);
    expect(a.updates).toBe(5);
  });

  it('player-faction actors and a sim without a player are never thinned', () => {
    const sim = new Sim(makeTestLevel(), { activation: true });
    const lone = sleeper(8, 500, []);
    sim.add(lone);
    for (let i = 0; i < 5; i++) sim.step(undefined, DT);
    expect(lone.updates).toBe(5);
  });
});
