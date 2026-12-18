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
