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

  it('actors whose gone() is true leave after the loop, in place (the array keeps its identity); the player never does', () => {
    const sim = new Sim(makeTestLevel());
    const before = stub(0);
    const henchman = stub(1, () => { henchman.isGone = true; });
    const after = stub(2);
    sim.add(before); sim.add(henchman); sim.add(after);
    const ref = sim.actors;
    sim.step(undefined, 1 / 60);
    expect(sim.actors).toBe(ref);
    expect(sim.actors.map((a) => a.id)).toEqual([0, 2]);
    expect(after.updates).toBe(1); // the loop finished before the removal: nobody was skipped
  });
});
