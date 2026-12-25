// AT ARM'S LENGTH THERE IS NO EDGE (the captain, 25 Dec): a member of the open act who has the player within reach does not lose him half a metre beyond the strip.
import { describe, expect, it } from 'vitest';
import type { Actor, Battle, Level, SimContext, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { EDGE_REACH, EDGE_STATS, edgeBetween, hitCrossesEdge, keepsToEdge, setActiveActGround, setArrivedInAct, setStandsBy, wrongSide, type GardenBattleV2 } from './battle';

// spring x 0..20, summer x 20..40, both z 0..20; the strip is 4 m. The outer edge to the south is z = -4.
const SPRING = [box3(0, -5, 0, 20, 30, 20)], SUMMER = [box3(20, -5, 0, 40, 30, 20)];
const garden = { groupId: 7, ids: [1, 2], ground: [...SPRING, ...SUMMER], strip: 4, acts: [{ ids: [1], ground: SPRING }, { ids: [2], ground: SUMMER }] } as unknown as GardenBattleV2;
const plain = { groupId: 8, ids: [3], ground: [box3(-40, -5, -40, -20, 30, -20)] } as unknown as Battle;
const PLAYER = 100;
function scene(solids: Solid[] = [], more: Battle[] = []) {
  const level = { terrain: terrainFromFn(-80, -80, 4, 41, 41, () => 0), solids, zones: [], rivers: [], bounds: box3(-80, -20, -80, 80, 60, 80), battles: [garden as unknown as Battle, plain, ...more], spawns: { enemies: [] } } as unknown as Level;
  const w = new PhysicsWorld(level);
  setActiveActGround(w, 7, SPRING);
  setArrivedInAct(w, 7, new Set([1]));
  const at = (x: number, z: number, y = 0) => ({ x, y, z });
  const ctx = (px: number, pz: number, py = 0) => ({ level, physics: w, player: { id: PLAYER, pos: at(px, pz, py) } }) as unknown as SimContext;
  const member = (id: number, x: number, z: number, y = 0, groupId = 7) => ({ id, groupId, faction: 'enemy', pos: at(x, z, y) }) as unknown as Actor;
  /** the rule as it stood before: the three conditions without the new one (nobody here waits with a company) */
  const before = (c: SimContext, e: Actor) => wrongSide(w, e, c.player!.pos.x, c.player!.pos.z, true, c.player!.pos.y) && keepsToEdge(w, e);
  return { w, ctx, member, before };
}
const edge = (c: SimContext, e: Actor) => edgeBetween(c, e, c.player!);

describe('at arm’s length there is no edge', () => {
  it('a. half a metre beyond the strip, a metre and a half from him: he sees, and the blow lands; five metres from him: the edge, as before', () => {
    const s = scene(), near = s.member(1, 10, -3), c = s.ctx(10, -4.5);
    expect(s.before(c, near), 'the control: before, an edge lay there').toBe(true);
    expect(edge(c, near)).toBe(false);
    expect(hitCrossesEdge(c, near, PLAYER), 'the same question for his hits').toBe(false);
    const far = s.member(1, 10, 0.5);
    expect(edge(c, far)).toBe(true);
    expect(hitCrossesEdge(c, far, PLAYER)).toBe(true);
  });
  it('b. within reach means 3.5 m, and never farther beyond the strip than that', () => {
    const s = scene(), onEdge = s.member(1, 10, -4);
    expect(edge(s.ctx(10, -4 - EDGE_REACH + 0.1), onEdge)).toBe(false);
    expect(edge(s.ctx(10, -4 - EDGE_REACH - 0.1), onEdge)).toBe(true);
    expect(edge(s.ctx(10 + EDGE_REACH + 0.2, -4.5), onEdge), 'sideways out of reach').toBe(true);
  });
  it('c. only one who fights in the open act: not one who has not arrived, not one who stands by, not one who is beyond the strip himself', () => {
    const s = scene(), c = s.ctx(10, -4.5);
    expect(edge(c, s.member(2, 10, -3)), 'summer’s, who waits for his act').toBe(true);
    const red = s.member(1, 10, -3);
    setStandsBy(s.w, 1, true);
    expect(edge(c, red), 'stands by').toBe(true);
    setStandsBy(s.w, 1, false);
    expect(edge(c, red)).toBe(false);
    expect(edge(s.ctx(10, -6.5), s.member(1, 10, -5)), 'he has strayed beyond the strip himself').toBe(true);
  });
  it('d. not across a height, and not through a wall', () => {
    const s = scene(), red = s.member(1, 10, -3);
    expect(edge(s.ctx(10, -4.5, 2.4), red), '2.4 m above him').toBe(true);
    expect(edge(s.ctx(10, -4.5, 1.2), red), '1.2 m above him').toBe(false);
    const walled = scene([{ id: 1, box: box3(0, -1, -4.3, 20, 6, -4.1), material: 'stone' } as unknown as Solid]);
    const c = walled.ctx(10, -4.8), r = walled.member(1, 10, -3);
    expect(walled.before(c, r)).toBe(true);
    expect(edge(c, r), 'a wall stands between them').toBe(true);
  });
  it('e. a battle without acts or without a strip keeps its edge at any distance', () => {
    const s = scene(), guard = s.member(3, -21, -21, 0, 8);
    expect(edge(s.ctx(-19.5, -21), guard)).toBe(true);
  });
  it('g. only his own battle’s edge is waived: a player on ANOTHER battle’s ground, a metre beyond the strip, is across that battle’s edge', () => {
    const next = { groupId: 9, ids: [4], ground: [box3(0, -5, -15, 20, 30, -4.5)] } as unknown as Battle;
    const s = scene([], [next]), red = s.member(1, 10, -3), c = s.ctx(10, -5.5);
    expect(s.before(c, red)).toBe(true);
    expect(edge(c, red), 'he stands on the next battle’s ground').toBe(true);
    expect(edge(s.ctx(10, -4.2), red), 'the control: beyond the strip and not yet on the other ground').toBe(false);
  });
  it('f. CONTROL: wherever the player stands on the ground or its strip, and wherever no fighting member is within reach, the answer is the old one; the ray is cast only for a neighbour beyond the strip', () => {
    const s = scene(), middle = s.member(1, 10, 10), atEdge = s.member(1, 10, -3);
    EDGE_STATS.reachRays = 0;
    let asked = 0, changed = 0;
    for (let x = -12; x <= 32; x += 0.5) for (let z = -12; z <= 32; z += 0.5) {
      const c = s.ctx(x, z);
      asked += 2;
      if (edge(c, middle) !== s.before(c, middle)) throw new Error(`a member in the middle of the ground: (${x}, ${z}) differs`);
      if (edge(c, atEdge) !== s.before(c, atEdge)) {
        changed++;
        if (Math.hypot(x - 10, z + 3) > EDGE_REACH + 1e-9 || z >= -4) throw new Error(`(${x}, ${z}) changed, and is not a place beyond the strip within reach`);
      }
    }
    expect(changed).toBeGreaterThan(10);
    console.log(`[EDGE-REACH] ${asked} questions, ${changed} answers changed, ${EDGE_STATS.reachRays} rays (one per changed answer and no other)`);
    expect(EDGE_STATS.reachRays).toBe(changed);
  });
});
