// NOTREE (the trees PR #286): the Empress coming to rest on a 1.8 m trunk's (or a ward's) top does not stay there —
// she slides off by a clear, safe exit (shared offTrunkTop) within 0.5 s, never into a kill volume; her own pillars
// stay ordinary ground.
import { describe, expect, it } from 'vitest';
import type { Solid, Zone } from '../../core/contract';
import { box3 } from '../../core/math';
import { empressCourt } from './court';
import { court } from './testkit';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let nextId = 9500;
const column = (x: number, z: number, tag: string | undefined, r = 0.3): Solid =>
  ({ id: nextId++, box: box3(x - r, 0, z - r, x + r, 1.8, z + r), material: 'wood', shape: 'cylinder', ...(tag ? { tag } : {}) }) as Solid;
const X = 9;
const Z = -9; // a clear corner of the court, away from her pillars, the channel and the walls

function onTop(tag: string | undefined, zones: Zone[] = []) {
  const level = empressCourt({ heavies: false });
  level.solids.push(column(X, Z, tag));
  (level as unknown as { zones: Zone[] }).zones.push(...zones);
  const w = court({ level, stub: true, playerAt: { x: 0, y: 0, z: -40 } });
  w.step();
  const e = w.empress;
  // knocked / fallen onto the top: 0.2 m above it, at rest
  Object.assign(e.pos, { x: X + 0.05, y: 2.0, z: Z });
  Object.assign((e as unknown as Any).vel, { x: 0, y: 0, z: 0 });
  (e as unknown as Any).grounded = false;
  let off = -1;
  let ground = -1;
  let killed = false;
  const R = (e.bounds().max.x - e.bounds().min.x) / 2;
  for (let i = 1; i <= 60; i++) {
    w.step();
    if (!e.alive()) killed = true;
    if (off < 0 && Math.hypot(e.pos.x - X, e.pos.z - Z) > 0.3 + R) off = i / 60;
    if (ground < 0 && e.pos.y < 0.3 && (e as unknown as Any).grounded) ground = i / 60;
  }
  return { e, off, ground, killed };
}

describe('NOTREE: the Empress on a trunk or ward top slides off', () => {
  for (const tag of ['trunk', 'ward'])
    it(`a 1.8 m ${tag} column: off its top within 0.5 s, back on the ground, alive`, () => {
      const r = onTop(tag);
      console.log(`[notree] Empress on a ${tag} top: off after ${r.off.toFixed(2)} s, on the ground at ${r.ground.toFixed(2)} s`);
      expect(r.off).toBeGreaterThan(0);
      expect(r.off).toBeLessThanOrEqual(0.5);
      expect(r.ground).toBeGreaterThan(0);
      expect(r.killed).toBe(false);
    });
  for (const gap of [2.5, 1.5])
  it(`kill volumes ${gap} m from the trunk on three sides: she slides off and never into one${gap < 2 ? ' (tight: the shared exit re-chooses as she moves, so it takes longer — reported, never into one)' : ''}`, () => {
    const kv = (x0: number, z0: number, x1: number, z1: number): Zone => ({ id: nextId++, kind: 'killVolume', box: box3(x0, -1, z0, x1, 0.6, z1) }) as Zone;
    const zones = [kv(X - 6, Z - 6, X + 6, Z - gap), kv(X + gap, Z - gap, X + 6, Z + 6), kv(X - 6, Z - gap, X - gap, Z + 6)];
    const r = onTop('trunk', zones);
    console.log(`[notree] Empress boxed in on three sides at ${gap} m: off after ${r.off.toFixed(2)} s at (${r.e.pos.x.toFixed(2)}, ${r.e.pos.z.toFixed(2)}), killed ${r.killed}`);
    expect(r.killed).toBe(false);
    expect(r.off).toBeGreaterThan(0);
    expect(r.off).toBeLessThanOrEqual(gap < 2 ? 1.0 : 0.5);
    if (gap < 2) expect(r.e.pos.z).toBeGreaterThan(Z); // only the north is clear of them this close
  });
  it('an untagged column of the same size is ground she may stand on (control: her pillars are untouched by the rule)', () => {
    const r = onTop(undefined);
    expect(r.e.pos.y).toBeGreaterThan(1.7);
  });
});
