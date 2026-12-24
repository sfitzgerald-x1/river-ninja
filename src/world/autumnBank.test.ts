// THE EARTH BENCH UNDER THE FAR BANK's TRAIL (`autumnBank.ts`): off, the level as it was; on, only its own two stretches
// (`south-loop` and `north-climb`, with their blind ends), cross-slope <= 6 deg, south-loop grade <= 22 %, no new sheer face
// (> 70 deg, > 4 m), no new blade (`terrainRibs`), no structure on edited cells, and `autumnTrail()` matches `farBankTrail()`.
import { afterEach, describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { RELIEF_OF } from './ascent/build';
import { buildJourney } from './ascent/journey';
import { AUTUMN_BANK, AUTUMN_BANK_BEFORE, AUTUMN_BANK_LAST, AUTUMN_BANK_ON, autumnLines, autumnTrail } from './autumnBank';
import { composeLeg3 } from './journey/compose';
import { journeyFarBank } from './journey/farBank';
import { SAKURA_BANK_BEFORE } from './sakuraBank';
import { farBankTrail } from './journey/farBank';
import { longForm } from './journey/mode';
import { reliefFeatures, sheerFaces, terrainRibs } from './relief';

const SHIPPED = AUTUMN_BANK_ON.on;
afterEach(() => void (AUTUMN_BANK_ON.on = SHIPPED));

const built = (seed: number, on: boolean): Level => {
  AUTUMN_BANK_ON.on = on;
  return buildJourney(seed);
};

function measureLine(hf: Heightfield, pts: readonly [number, number][]) {
  let maxCross = 0, maxGrade = 0;
  for (let k = 1; k < pts.length; k++) {
    const [ax, az] = pts[k - 1], [bx, bz] = pts[k];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) continue;
    const tx = (bx - ax) / len, tz = (bz - az) / len;
    const nx = -tz, nz = tx;
    const steps = Math.max(1, Math.ceil(len));
    for (let s = 0; s <= steps; s++) {
      const u = s / steps, x = ax + (bx - ax) * u, z = az + (bz - az) * u;
      const cross = Math.abs(hf.height(x + nx * 1.2, z + nz * 1.2) - hf.height(x - nx * 1.2, z - nz * 1.2)) / 2.4;
      maxCross = Math.max(maxCross, (Math.atan(cross) * 180) / Math.PI);
    }
    maxGrade = Math.max(maxGrade, Math.abs(hf.height(bx, bz) - hf.height(ax, az)) / len);
  }
  return { maxCross, maxGrade };
}

describe("the earth bench under the far bank's trail", () => {
  it('autumnTrail() matches farBankTrail() point for point', () => {
    expect(autumnTrail()).toEqual(farBankTrail());
  });

  for (const seed of longForm() ? [1, 2, 3] : [1])
    it(`seed ${seed}: cross-slope, grade, bounds, no sheer faces or blades`, () => {
      const off = built(seed, false), was = JSON.stringify(off);
      const on = built(seed, true);
      const { cleared, minSouthX, droppedTrunks, bankDecor } = { ...AUTUMN_BANK_LAST };
      expect(JSON.stringify(built(seed, false)) === was, 'off again after on').toBe(true);

      const t = on.terrain, h0 = new Heightfield(off.terrain), h1 = new Heightfield(t);
      const lines = autumnLines(), all = [...lines.main, ...lines.ends];
      const near = (x: number, z: number) => {
        let d = Infinity;
        for (const pts of all)
          for (let k = 1; k < pts.length; k++) {
            const [ax, az] = pts[k - 1], ex = pts[k][0] - ax, ez = pts[k][1] - az;
            const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
            d = Math.min(d, Math.hypot(ax + ex * u - x, az + ez * u - z));
          }
        return d;
      };

      let moved = 0, maxDy = 0, outside = 0;
      t.heights.forEach((y, i) => {
        const dy = Math.abs(y - off.terrain.heights[i]);
        if (dy <= 0.005) return;
        moved++;
        maxDy = Math.max(maxDy, dy);
        const x = t.originX + (i % t.cols) * t.cellSize, z = t.originZ + Math.floor(i / t.cols) * t.cellSize;
        if (near(x, z) > 25) outside++;
      });

      const south0 = measureLine(h0, lines.main[0]), south1 = measureLine(h1, lines.main[0]);
      const north0 = measureLine(h0, lines.main[1]), north1 = measureLine(h1, lines.main[1]);
      const faces = (l: Level) => sheerFaces(l, reliefFeatures(RELIEF_OF.get(l)!).inFeature).map((f) => `(${f.x}, ${f.z}) ${f.h.toFixed(1)} m`);
      const oldBlades = new Set(terrainRibs(off, reliefFeatures(RELIEF_OF.get(off)!).ribExempt).map((q) => `${q.x},${q.z}`));
      const newBlades = terrainRibs(on, reliefFeatures(RELIEF_OF.get(on)!).ribExempt).filter((q) => !oldBlades.has(`${q.x},${q.z}`)).map((q) => `(${q.x}, ${q.z}) ${q.drop.toFixed(1)} m`);

      console.log(
        `AUTUMN BANK seed ${seed}: ${moved} vertices (max ${maxDy.toFixed(2)} m, outside ${outside}, minSouthX ${minSouthX}, droppedTrunks ${droppedTrunks}, bankDecor ${bankDecor}); ` +
        `south-loop cross ${south0.maxCross.toFixed(1)}°->${south1.maxCross.toFixed(1)}° grade ${(south0.maxGrade * 100).toFixed(0)}%->${(south1.maxGrade * 100).toFixed(0)}%; ` +
        `north-climb cross ${north0.maxCross.toFixed(1)}°->${north1.maxCross.toFixed(1)}° grade ${(north0.maxGrade * 100).toFixed(0)}%->${(north1.maxGrade * 100).toFixed(0)}%; ` +
        `faces ${faces(on).length}, new blades ${newBlades.length}, structures ${cleared?.structures.length ?? 0}`,
      );

      expect(moved).toBeGreaterThan(50);
      expect(outside).toBe(0);
      expect(minSouthX, 'south loop stays clear of pre-ronin camp (x <= 82)').toBeGreaterThanOrEqual(88);
      expect(bankDecor, 'bank dressed with stones, ferns, and shrubs').toBeGreaterThan(20);
      expect(south1.maxCross).toBeLessThanOrEqual(6);
      expect(north1.maxCross).toBeLessThanOrEqual(6);
      expect(south1.maxGrade).toBeLessThanOrEqual(AUTUMN_BANK.maxGrade + 0.03);
      expect(faces(on)).toEqual(faces(off));
      expect(newBlades).toEqual([]);
      expect(cleared?.structures ?? []).toEqual([]);
    }, 600_000);

  it('seed 1: direct preview and composed composeLeg3 carry AUTUMN_BANK_BEFORE over clone and produce identical far-bank decor', () => {
    AUTUMN_BANK_ON.on = true;
    const c3 = composeLeg3(1);
    expect(c3.level.terrain).not.toBe(c3.preview.level.terrain);
    expect(AUTUMN_BANK_BEFORE.has(c3.level.terrain), 'AUTUMN_BANK_BEFORE carried onto cloned terrain').toBe(true);
    expect(SAKURA_BANK_BEFORE.has(c3.level.terrain), 'SAKURA_BANK_BEFORE carried onto cloned terrain').toBe(true);
    const fmt = (d: Pick<Level['decor'][number], 'kind' | 'tag' | 'pos'>) => `${d.kind}|${d.tag ?? ''}|${d.pos.x.toFixed(2)},${d.pos.y.toFixed(2)},${d.pos.z.toFixed(2)}`;
    const fbDirect = journeyFarBank({ ...c3.ctx, terrain: c3.preview.level.terrain });
    const fbComposed = journeyFarBank(c3.ctx);
    expect(fbComposed.decor.length).toBeGreaterThan(4000);
    expect(fbComposed.decor.map(fmt), 'composed vs direct far-bank decor').toEqual(fbDirect.decor.map(fmt));
    // Verify no far-bank tree stands inside a built solid
    const direct = buildJourney(1);
    const built = direct.solids.filter((s) => s.tag !== 'trunk' && s.tag !== 'rock' && s.box.max.z >= 275 && s.box.min.z <= 425 && s.box.max.x >= 60);
    const badTrees = direct.decor.filter(
      (d) =>
        d.tag === 'gates-wood' &&
        d.pos.x >= 60 &&
        d.pos.z >= 275 &&
        d.pos.z <= 425 &&
        built.some((s) => d.pos.x > s.box.min.x && d.pos.x < s.box.max.x && d.pos.z > s.box.min.z && d.pos.z < s.box.max.z),
    );
    expect(badTrees.map((d) => `${d.kind} (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)})`), 'far-bank trees inside built solids').toEqual([]);
  }, 600_000);
});
