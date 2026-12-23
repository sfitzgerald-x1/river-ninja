// THE EARTH BANK OUTSIDE THE PALACE's EAST WALLS, and the brook beside it (the mechanics lead, 2026-12-23; the Movement Audit's measurements): along the drill
// yard's east wall (coping 79.7) the ground stood at 69.2 – 69.7, the east ward's two blades follow the player there, and off a launched one his feet come 7.2 m
// over where he stands: 2.8 m under the coping, where 3.5 is asked for.
//  (1) THE BANK: from the low wall to the brook's slope, and north to where the rock begins, nothing stands over 68.9. Only ever lower, by 0.9 m at most. What
//      is higher than `rock` closes the ward at z 840 and stays.
//  (2) THE BROOK BY THE MILL, where those two cross it: 0.91 m deep there and 0.95 beside the low wall. The coming rule for all enemies has them refuse water over
//      0.9 (today only the Bandit King does): this lands ahead of it. Its bed comes up to `deep` under its surface from z 778, clear of the fall's lip (z 774), to
//      840, so that they are not left with one ford; and the player wades there, where he swam. Only ever higher, and always under water.
// Two switches, so that the ward's fights can be compared with either and without. A step of the palace's own ground, after the west hillside: before anything of
// the palace is built, so its walls' feet follow. Stretched coordinates.
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { RELIEF_OF } from './ascent/build';
import type { StretchRecord } from './stretch';
import { RiverIndex } from './water';

export const PALACE_BANK_ON = { on: true };
export const PALACE_BROOK_ON = { on: true };
export const PALACE_BANK = { x0: 60, x1: 70, z0: 774, z1: 840, y: 68.9, rock: 70, edge: { z: 772, x0: 64, more: 0.6 } };
export const PALACE_BROOK = { x0: 72, x1: 82, z0: 778, z1: 840, deep: 0.75 };
export interface PalaceBankRecord { bank: number[]; brook: number[]; removed: { solids: number[]; decor: number }; seated: number; structures: string[] }
export const PALACE_BANK_OF = new WeakMap<Level, PalaceBankRecord>();

/** the ground alone, in place: the vertices each of the two changed */
export function shapePalaceBank(level: Pick<Level, 'terrain' | 'rivers'>): { bank: number[]; brook: number[] } {
  const t = level.terrain;
  const cs = t.cellSize;
  const at = (x: number, z: number) => Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
  const bank: number[] = [], brook: number[] = [];
  const [B, W] = [PALACE_BANK, PALACE_BROOK];
  const edge: [i: number, down: number][] = [];
  if (PALACE_BANK_ON.on)
    for (let z = B.z0; z <= B.z1; z += cs) for (let x = B.x0; x <= B.x1; x += cs) {
      const i = at(x, z);
      if (t.heights[i] <= B.y + 0.005 || t.heights[i] > B.rock) continue;
      if (z === B.z0 && x >= B.edge.x0) edge.push([at(x, B.edge.z), t.heights[i] - B.y + B.edge.more]);
      t.heights[i] = B.y;
      bank.push(i);
    }
  // (the south end, over the fall's pool: the points before it go down with it and a little more, so that it stays the sheer edge it was:
  //  flatter, it is a strip he can walk down onto and not back up, gates.test.ts (1c). Not x 62: that one would tip the ground inside the water yard towards the low wall)
  for (const [i, down] of edge) if (B.edge.more > 0) (t.heights[i] -= down), bank.push(i);
  if (PALACE_BROOK_ON.on) {
    const rivers = level.rivers.map((r) => new RiverIndex(r));
    for (let z = W.z0; z <= W.z1; z += cs) for (let x = W.x0; x <= W.x1; x += cs) {
      const i = at(x, z);
      for (const r of rivers) {
        const surface = r.surfaceAt(x, z);
        if (surface === null || t.heights[i] >= surface - W.deep - 0.005) continue;
        t.heights[i] = surface - W.deep;
        if (brook[brook.length - 1] !== i) brook.push(i);
      }
    }
  }
  return { bank, brook };
}

export function applyPalaceBank(level: Level, rec: StretchRecord): void {
  const { bank, brook } = shapePalaceBank(level);
  if (!bank.length && !brook.length) return;
  const t = level.terrain;
  const cs = t.cellSize;
  const hf = new Heightfield(t);
  const changed = new Set([...bank, ...brook]);
  const onCell = (x: number, z: number) => {
    const c = Math.floor((x - t.originX) / cs), r = Math.floor((z - t.originZ) / cs);
    return [0, 1].some((a) => [0, 1].some((b) => c + a < t.cols && changed.has((r + b) * t.cols + c + a)));
  };
  const replaced = (rec.replaced ??= []);
  const by = "the bank outside the palace's east walls";
  const removed = { solids: [] as number[], decor: 0 };
  const structures: string[] = [];
  level.solids = level.solids.filter((s) => {
    const { min: a, max: b } = s.box;
    let on = false;
    for (let x = a.x; x < b.x + 0.5 && !on; x += 0.5) for (let z = a.z; z < b.z + 0.5 && !on; z += 0.5) on = onCell(Math.min(x, b.x), Math.min(z, b.z));
    if (!on) return true;
    if (s.tag === 'trunk' || (s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'))) {
      removed.solids.push(s.id);
      replaced.push({ kind: 'solid', id: s.id, by, removed: true });
      return false;
    }
    structures.push(`#${s.id} ${s.tag ?? s.material}`);
    return true;
  });
  // (reeds and grass go with the ground they stand on; under the north rock's new foot they are gone)
  let seated = 0;
  level.decor = level.decor.filter((d) => {
    if (!onCell(d.pos.x, d.pos.z)) return true;
    const gone = hf.slopeDeg(d.pos.x, d.pos.z) > 35;
    replaced.push(gone ? { kind: 'decor', id: d.id, by, removed: true } : { kind: 'decor', id: d.id, by });
    if (gone) return removed.decor++, false;
    d.pos.y = hf.height(d.pos.x, d.pos.z);
    seated++;
    return true;
  });
  const info = RELIEF_OF.get(level);
  if (info) {
    const prev = info.extraFeature;
    info.extraFeature = (x, z) => prev?.(x, z) || [-cs, 0, cs].some((a) => [-cs, 0, cs].some((b) => onCell(x + a, z + b)));
  }
  PALACE_BANK_OF.set(level, { bank, brook, removed, seated, structures });
}
