// THE HOPS OVER A LINE DO NOT DEPEND ON WHAT WAS FOUND FIRST (Sol on #481 @ 5427a222): the search marks a landing once, from
// the first place that reaches it, so a list read off its tree misses a second place with a hop to the same landing. Pads over
// a pit: S (the start), A and B on the near side, C the one landing past the line.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { reachClosure } from './closure';

type Pad = [string, number, number];
const S: Pad = ['S', 0, 0];
const A: Pad = ['A', -14, 14];
const B: Pad = ['B', 14, 14];
const C: Pad = ['C', 0, 34];
/** 3 × 3 m pads at y 20 over a floor at −40 nobody lives on */
function pads(list: Pad[], more: Solid[] = []): Level {
  const l = makeTestLevel();
  return {
    ...l, terrain: terrainFromFn(-60, -60, 2, 61, 81, () => -40), rivers: [], zones: [{ id: 1, kind: 'killVolume', box: box3(-60, -60, -60, 60, -30, 100) }], checkpoints: [], forts: [], decor: [],
    solids: [...list.map(([tag, x, z], i): Solid => ({ id: i + 1, box: box3(x - 1.5, 10, z - 1.5, x + 1.5, 20, z + 1.5), material: 'stone', tag })), ...more],
  };
}
const dom = { x0: -40, z0: -20, x1: 40, z1: 60 };
const near = (n: { z: number }) => n.z < 24;
const from = (l: Level) => {
  const cl = reachClosure(l, dom, [{ x: 0, y: 20, z: 0 }], [], near);
  return { cl, tags: [...new Set(cl.crossings.map((i) => cl.nodes[i].solid?.tag))].sort() };
};

describe('every place with a hop over a line is found, whatever was found first', () => {
  it('two places share one landing: both are listed, in either order, and each alone', () => {
    // (the start itself is too far from C: 31 m edge to edge)
    expect(from(pads([S, A, C])).tags).toEqual(['A']);
    expect(from(pads([S, B, C])).tags).toEqual(['B']);
    expect(from(pads([S, A, B, C])).tags).toEqual(['A', 'B']);
    expect(from(pads([S, B, A, C])).tags).toEqual(['A', 'B']);
  });

  it('the search’s own tree would hide one of them (what the pin used to read)', () => {
    const l = pads([S, A, B, C]);
    const cl = reachClosure(l, dom, [{ x: 0, y: 20, z: 0 }]);
    const firsts = new Set(cl.nodes.flatMap((n, i) => (cl.reached[i] && cl.parent[i] >= 0 && !near(n) && near(cl.nodes[cl.parent[i]]) ? [cl.nodes[cl.parent[i]].solid?.tag] : [])));
    expect(firsts.size).toBe(1);
  });

  it('it never leaves the near side, lists no place that is only reached from beyond it, and changes nothing without a line', () => {
    // D: on the near side, but only C reaches it (S, A and B are too far)
    const D: Pad = ['D', 30, 22];
    const far: Pad = ['C2', 16, 38];
    const l = pads([S, A, C, far, D]);
    const plain = reachClosure(l, dom, [{ x: 0, y: 20, z: 0 }]);
    expect(plain.nodes.some((n, i) => n.solid?.tag === 'D' && plain.reached[i])).toBe(true);
    expect(plain.crossings).toEqual([]);
    const { cl, tags } = from(l);
    expect(cl.nodes.filter((n, i) => cl.reached[i] && !near(n))).toEqual([]);
    expect(tags).toEqual(['A']);
  });
});
