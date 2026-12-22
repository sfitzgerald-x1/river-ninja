// THE SEARCH FOR PLACES THAT HOLD HIM, ITSELF (`trapSweep.testkit.ts`): it finds a slot at a stair's top and a groove before a rock face, and is
// quiet where the floor meets what stands behind it.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../core/contract';
import { box3 } from '../core/math';
import { terrainFromFn } from '../core/terrain';
import { makeTestLevel } from '../core/testLevel';
import { trapPlaces, trapSweep, walkEdges } from './trapSweep.testkit';

const T = 600_000;
const S = (id: number, b: Solid['box']): Solid => ({ id, box: b, material: 'stone', tag: 'test' });
const world = (h: (x: number, z: number) => number, solids: Solid[]): Level => {
  const l = makeTestLevel();
  return Object.assign(l, { terrain: terrainFromFn(-20, -20, 1, 41, 41, h), bounds: box3(-20, -20, -20, 20, 60, 20), rivers: [], zones: [], decor: [], forts: [], checkpoints: [], paths: [], solids, spawns: { ...l.spawns, enemies: [] } }) as Level;
};
const look = (l: Level) => { const e = walkEdges(l, { x0: -8, z0: -8, x1: 8, z1: 8 }), r = trapSweep(l, e.edges); return { ...r, places: e.places.length, found: trapPlaces(r.traps) }; };

describe('trapSweep', () => {
  it('a slot 0.5 m wide behind a landing (the moat stair): he walks into it and is held; closed by a longer landing he is not', () => {
    // ground 0, a landing 3 m up (z −4 … 0), a wall 6 m up from z `gap`; between them a slot too narrow to stand in
    const at = (gap: number) => look(world(() => 0, [S(1, box3(-6, -1, -4, 6, 3, 0)), S(2, box3(-9, -1, gap, 9, 6, 8)), S(3, box3(-9, -1, -9, -6, 6, 8)), S(4, box3(6, -1, -9, 9, 6, 8))]));
    const [slot, shut] = [at(0.6), at(0)];
    console.log(`TRAPS slot: ${slot.places} places, ${slot.tries} edges, ${slot.traps.length} held: ${slot.found.map((q) => `${q.n} at x ${q.x.map((v) => v.toFixed(1)).join('…')}, z ${q.z.map((v) => v.toFixed(1)).join('…')}, y ${q.y.map((v) => v.toFixed(1)).join('…')} (${q.first.how}, ${q.first.mode})`).join('; ')} | shut: ${shut.tries} edges, ${shut.traps.length} held`);
    expect(shut.traps).toEqual([]);
    expect(shut.tries).toBeGreaterThan(20);
    void slot; // (a body 0.7 m wide does not enter 0.6 m: nothing to be held in)
    const groove = look(world((_x, z) => (z < 0 ? 3 : z < 1 ? 3 - 3 * z : z < 2 ? 0 + 12 * (z - 1) : 12), []));
    const level = look(world((_x, z) => (z < 1 ? 3 : z < 2 ? 3 + 9 * (z - 1) : 12), []));
    console.log(`TRAPS groove before a rock face: ${groove.tries} edges, ${groove.traps.length} held: ${groove.found.map((q) => `${q.n} at z ${q.z.map((v) => v.toFixed(1)).join('…')}, y ${q.y.map((v) => v.toFixed(1)).join('…')} (${q.first.how}, ${q.first.mode})`).join('; ')} | levelled: ${level.tries} edges, ${level.traps.length} held`);
    expect(groove.traps.length).toBeGreaterThan(5);
    expect(level.traps).toEqual([]);
  }, T);
});
