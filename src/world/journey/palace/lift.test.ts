// THE PALACE GOES UP IN ONE PIECE: with the new valley's lift every solid, zone, enemy, checkpoint, barred gate and terrain point from z 752
// north is the one built without it, only higher by the lift, and so is the fort's graph. So the tests that measure the building may do it
// at the heights it is built at (`asBuilt`, `lift.testkit.ts`). South of that line the two levels differ on purpose: the outer wall's feet
// go deeper and the ground before it is reshaped; its tops go up with the rest.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../../core/contract';
import { buildJourney } from '../../ascent/journey';
import { NORTH_LIFT_OF } from '../../northLift';
import { fortGraph, palaceLift } from './graph';
import { asBuilt } from './lift.testkit';

const T = { timeout: 600_000 };
/** the first row of what goes up unchanged */
const Z0 = 752;
/** the ground compared: the palace and what lies round it */
const GROUND = { x0: -110, x1: 176, z1: 985 };
const WALL_TAGS = ['curtain', 'curtain-tower', 'g0-gatehouse', 'g0-gatehouse-lintel', 'water-gate', 'fortress-coping'];

/** a copy with every number rounded to 1e-6, those under a key named `y` moved by `dy` first */
function moved(v: unknown, dy: number, key = ''): unknown {
  if (typeof v === 'number') return Math.round((key === 'y' ? v + dy : v) * 1e6) / 1e6;
  if (Array.isArray(v)) return v.map((q) => moved(q, dy));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, q]) => [k, moved(q, dy, k)]));
  return v;
}

interface Piece { kind: string; id: number; tag: string; z: number; data: unknown }
function pieces(L: Level): Piece[] {
  return [
    ...L.solids.map((s) => ({ kind: 'solid', id: s.id, tag: s.tag ?? s.material, z: s.box.min.z, data: s })),
    ...L.zones.map((s) => ({ kind: 'zone', id: s.id, tag: s.tag ?? s.kind, z: s.box.min.z, data: s })),
    ...L.spawns.enemies.map((e) => ({ kind: 'enemy', id: e.id, tag: e.class ?? e.kind, z: e.pos.z, data: e })),
    ...L.checkpoints.map((c) => ({ kind: 'checkpoint', id: c.id, tag: c.name ?? '', z: c.pos.z, data: c })),
    ...(L.barredGates ?? []).map((g) => ({ kind: 'gate', id: g.id, tag: g.look ?? '', z: g.court.min.z, data: g })),
  ].filter((p) => p.z >= Z0);
}

/** every piece from `Z0` north that is not the same in both levels once the lifted one is put down by `up`: its kind, id and tag */
function differences(lifted: Level, low: Level, up: number): string[] {
  // (by kind and id; should two pieces share one, both are in its text, so none is lost)
  const read = (L: Level, dy: number) => {
    const all = new Map<string, { name: string; text: string }>();
    for (const p of pieces(L)) {
      const key = `${p.kind} ${p.id}`, had = all.get(key);
      all.set(key, { name: `${key} (${p.tag})`, text: `${had?.text ?? ''}${JSON.stringify(moved(p.data, dy))}` });
    }
    return all;
  };
  const a = read(lifted, -up), b = read(low, 0), out: string[] = [];
  for (const [key, q] of b) {
    const p = a.get(key);
    if (!p) out.push(`${q.name}: not on the lifted level`);
    else if (p.text !== q.text) out.push(`${q.name}: not the same piece ${up} m higher`);
  }
  for (const [key, p] of a) if (!b.has(key)) out.push(`${p.name}: only on the lifted level`);
  return out;
}

describe.each([1, 2, 3])('the palace goes up as one piece, seed %i', (seed) => {
  let lifted: Level, low: Level, up: number;
  beforeAll(() => {
    lifted = buildJourney(seed);
    low = asBuilt(() => buildJourney(seed));
    up = palaceLift(lifted);
  }, T.timeout);

  it("the lift read from the building is the valley's own, on a copy too; 0 without it", T, () => {
    expect(up).toBeGreaterThan(0);
    expect(up).toBe(NORTH_LIFT_OF.get(lifted)!.dy);
    expect(palaceLift(structuredClone(lifted))).toBe(up);
    expect(palaceLift(low)).toBe(0);
  });

  it('every solid, zone, enemy, checkpoint and barred gate is the same piece, higher by the lift', T, () => {
    const kinds = pieces(low).map((p) => p.kind);
    for (const kind of ['solid', 'zone', 'enemy', 'checkpoint', 'gate']) expect(kinds, 'something of each kind is compared').toContain(kind);
    const bad = differences(lifted, low, up);
    expect(bad.slice(0, 8), `${bad.length} pieces differ`).toEqual([]);
  });

  it('every point of the ground is higher by the lift', T, () => {
    const t = lifted.terrain, u = low.terrain, bad: string[] = [];
    expect([t.cols, t.cellSize, t.originX, t.originZ, t.heights.length]).toEqual([u.cols, u.cellSize, u.originX, u.originZ, u.heights.length]);
    let points = 0;
    for (let i = 0; i < t.heights.length; i++) {
      const x = t.originX + (i % t.cols) * t.cellSize, z = t.originZ + Math.floor(i / t.cols) * t.cellSize;
      if (z < Z0 || z > GROUND.z1 || x < GROUND.x0 || x > GROUND.x1) continue;
      points++;
      const d = t.heights[i] - u.heights[i];
      if (!(Math.abs(d - up) <= 1e-4)) bad.push(`(${x}, ${z}): ${d.toFixed(4)} m higher`);
    }
    expect(points).toBeGreaterThan(1000);
    expect(bad.slice(0, 8), `${bad.length} of ${points} points`).toEqual([]);
  });

  it("the outer wall's tops go up with it (its feet may go deeper)", T, () => {
    for (const tag of WALL_TAGS) {
      const tops = (L: Level, dy: number) => L.solids.filter((s) => s.tag === tag).map((s) => [s.id, moved(s.box.max.y + dy, 0)]);
      expect(tops(low, 0).length, tag).toBeGreaterThan(0);
      expect(tops(lifted, 0), tag).toEqual(tops(low, up));
    }
  });

  it("the fort's graph goes up with it", T, () => {
    const g = fortGraph(low);
    expect(g.spaces.length).toBeGreaterThan(0);
    expect(moved(fortGraph(lifted), 0)).toEqual(moved(g, up));
  });

  if (seed === 1)
    it('the controls: one solid 12 m lower, one enemy half a metre higher, one zone gone: each is named, and nothing else', T, () => {
      const sunk = structuredClone(lifted), wall = sunk.solids.find((s) => s.tag === 'court-wall' && s.box.min.z >= Z0)!;
      wall.box.min.y -= 12;
      wall.box.max.y -= 12;
      expect(differences(sunk, low, up)).toEqual([`solid ${wall.id} (court-wall): not the same piece ${up} m higher`]);

      const hung = structuredClone(lifted), foe = hung.spawns.enemies.find((e) => e.class === 'blade' && e.pos.z >= Z0)!;
      foe.pos.y += 0.5;
      expect(differences(hung, low, up)).toEqual([`enemy ${foe.id} (blade): not the same piece ${up} m higher`]);

      const short = structuredClone(lifted), at = short.zones.findIndex((z) => z.box.min.z >= Z0), [zone] = short.zones.splice(at, 1);
      expect(at).toBeGreaterThanOrEqual(0);
      expect(differences(short, low, up)).toEqual([`zone ${zone.id} (${zone.tag ?? zone.kind}): not on the lifted level`]);
    });
});
