// THE STABLES' GATE (20) KEEPS THE PALACE'S TWO RULES FOR A BARRED GATE (the captain, 2026-12-23; `palace/gates.test.ts` asks them of its own twelve):
//  - (1d) its bar meets its frame over a face and not at an edge only: every side of a leaf and its head lie against the frame, or against the
//    other leaf, over at least 0.25 m of depth;
//  - (3c) its court shares no ground with another gate's, and nobody stands in the wrong one: a fight in one yard never counts for the other's gate.
import { describe, expect, it } from 'vitest';
import type { BarredGate, Level } from '../../core/contract';
import { memberIds } from '../../core/barredGates';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world';

const inside = (b: Box3, p: Vec3): boolean => p.x > b.min.x && p.x < b.max.x && p.y > b.min.y && p.y < b.max.y && p.z > b.min.z && p.z < b.max.z;
const overlap = (a: Box3, b: Box3): boolean => a.min.x < b.max.x && b.min.x < a.max.x && a.min.y < b.max.y && b.min.y < a.max.y && a.min.z < b.max.z && b.min.z < a.max.z;

/** Every edge of a leaf (it shuts a way along z) that has less than 0.25 m of depth against the frame or the other leaf. */
function loose(level: Level, bar: readonly Box3[]): string[] {
  const out: string[] = [];
  bar.forEach((b, i) => {
    const frame = [...level.solids.filter((s) => s.shape !== 'cylinder').map((s) => s.box), ...bar.filter((_, k) => k !== i)];
    const near = frame.filter((f) => overlap(f, box3(b.min.x - 0.1, b.min.y, b.min.z - 0.1, b.max.x + 0.1, b.max.y + 0.1, b.max.z + 0.1)));
    const deep = (x: number, y: number): number => {
      let d = 0;
      for (let z = b.min.z + 0.005; z < b.max.z; z += 0.01) if (near.some((f) => inside(f, { x, y, z }))) d += 0.01;
      return d;
    };
    const check = (what: string, x: number, y: number) => { const d = deep(x, y); if (d < 0.25 - 1e-6) out.push(`leaf ${i}: ${what}: ${d.toFixed(2)} m of depth`); };
    for (let y = b.min.y + 0.6; y < b.max.y; y += 0.25) {
      check(`its low side at y ${y.toFixed(2)}`, b.min.x - 0.01, y);
      check(`its high side at y ${y.toFixed(2)}`, b.max.x + 0.01, y);
    }
    for (let x = b.min.x + 0.1; x < b.max.x; x += 0.25) check(`its head at x ${x.toFixed(2)}`, x, b.max.y + 0.01);
  });
  return out;
}

/** Where gate `g`'s court and the others' run into each other: shared ground, or somebody one gate waits for in the other's court. */
function mixed(level: Level, g: BarredGate): string[] {
  const out: string[] = [], at = (id: number) => level.spawns.enemies.find((e) => e.id === id)!.pos;
  const mine = [...memberIds(level, g)];
  for (const o of level.barredGates!) {
    if (o.id === g.id) continue;
    if (overlap(g.court, o.court)) out.push(`its court and gate ${o.id}'s share ground`);
    for (const id of mine) if (inside(o.court, at(id))) out.push(`${id} stands in gate ${o.id}'s court`);
    for (const id of memberIds(level, o)) {
      if (inside(g.court, at(id))) out.push(`${id} of gate ${o.id} stands in its court`);
      if (mine.includes(id)) out.push(`${id} counts for gate ${o.id} too`);
    }
  }
  return out;
}

describe('the stables’ gate keeps the palace’s rules for a barred gate', () => {
  it.each([1, 2, 3])('seed %i: its bar meets its frame over a face; its court is its own', { timeout: 120_000 }, (seed) => {
    const level = buildJourney(seed), g = level.barredGates!.find((q) => q.id === 20)!;
    expect(g.keepers).toBeTruthy();
    expect(level.barredGates!.length).toBeGreaterThan(1);
    expect(loose(level, g.bar)).toEqual([]);
    expect(mixed(level, g)).toEqual([]);
    expect([...memberIds(level, g)].sort()).toEqual([2250, 2251, 2252, 2253]);
    for (const e of level.spawns.enemies) if (e.groupId === 270) expect(inside(g.court, { ...e.pos, y: e.pos.y + 0.5 }), `${e.id} in his own court`).toBe(true);
    // THE CONTROLS: a leaf 5 cm narrower on both sides, and a court pushed over the next one, are found
    const narrow = g.bar.map((b) => box3(b.min.x + 0.05, b.min.y, b.min.z, b.max.x - 0.05, b.max.y - 0.05, b.max.z));
    const found = loose(level, narrow);
    for (const what of ['low side', 'high side', 'head']) expect(found.some((q) => q.includes(what)), what).toBe(true);
    const other = level.barredGates!.find((q) => q.id !== 20)!;
    expect(mixed(level, { ...g, court: other.court }).length).toBeGreaterThan(0);
  });
});
