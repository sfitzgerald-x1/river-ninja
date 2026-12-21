// I-1 (v), THE FORECOURT: the lead's rows — nothing standable in his court above 79.0 but floor; the slide-off flag only within
// its fence; every tall piece flush to a wall or ≥ 3 m clear; no slot or chimney; the fighting floor and the patio clear but for
// the named pieces; the patio flush (drawn paving); the eighth barred gate; his hall untouched (`hallSealed` runs on its own).
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../../core/contract';
import { PhysicsWorld } from '../../../core/physics';
import { buildJourney } from '../../ascent/journey';
import { drawnProblems, slideTopProblems } from '../../slideTop';
import { longForm } from '../mode';
import { FORECOURT } from './forecourt';
import { palaceSolids, slots } from './stage.testkit';

const SEEDS = longForm() ? [1, 2, 3, 5, 7, 10, 13, 20, 22, 42, 100, 1000] : [1, 2, 3];
const T = { timeout: 3_600_000 };
const TALL = new Set(['forecourt-screen', 'forecourt-gate-pier', 'forecourt-bell-dome', 'lantern-post', 'trunk']);
const NAMED_ON_FLOOR = new Set(['forecourt-gate-pier', 'lantern-post', 'forecourt-lintel', 'forecourt-basin']);

describe('the forecourt (I-1 (v))', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, T, () => {
      const L: Level = buildJourney(seed);
      const F = FORECOURT, C = F.court;
      const inK8 = (s: Solid) => { const cx = (s.box.min.x + s.box.max.x) / 2, cz = (s.box.min.z + s.box.max.z) / 2; return cx > C.x0 + 0.6 && cx < C.x1 - 0.6 && cz > C.z0 + 0.6 && cz < C.z1; };
      // NOTHING STANDABLE IN K8 ABOVE 79.0 but its floor (a flagged top or a trunk is no standing place)
      const high = L.solids.filter((s) => inK8(s) && s.slideTop !== true && s.tag !== 'trunk' && s.box.max.y > F.floor + 1.0 + 1e-6);
      expect(high.map((s) => `#${s.id} ${s.tag} ${s.box.max.y}`)).toEqual([]);
      // K8's walls and posts flagged (ids kept); every tall piece flagged
      const walls = L.solids.filter((s) => (s.tag === 'temple-wall' || s.tag === 'wall-post') && s.box.max.y < 81.5 && s.box.max.x > C.x0 - 0.2 && s.box.min.x < C.x1 + 0.2 && s.box.max.z > C.z0 - 0.2 && s.box.min.z < C.z1 + 0.2);
      expect(walls.length).toBeGreaterThanOrEqual(10);
      expect(walls.filter((s) => s.slideTop !== true).map((s) => s.id)).toEqual([]);
      const { mine } = palaceSolids(L);
      const pieces = mine.filter((s) => s.box.min.z > C.z0 - 1 && s.box.max.x > C.x0 && s.box.min.x < C.x1);
      expect(pieces.filter((s) => TALL.has(s.tag ?? '') && s.tag !== 'trunk' && s.slideTop !== true).map((s) => s.id)).toEqual([]);
      // THE FENCE and no anchor on a cap (the level's own validator rows)
      expect(slideTopProblems(L)).toEqual([]);
      // TALL PIECES FLUSH TO A WALL OR ≥ 3 m CLEAR OF IT (the lead's slot rule)
      const gap = (a: Solid, b: Solid) => Math.hypot(Math.max(a.box.min.x - b.box.max.x, b.box.min.x - a.box.max.x, 0), Math.max(a.box.min.z - b.box.max.z, b.box.min.z - a.box.max.z, 0));
      const wallish = L.solids.filter((s) => s.tag === 'temple-wall' && s.box.max.z > C.z0 - 1 && s.box.min.z < C.z1 + 1.5 && s.box.max.x > C.x0 - 1 && s.box.min.x < C.x1 + 1);
      const near: string[] = [];
      for (const p of pieces.filter((s) => TALL.has(s.tag ?? ''))) for (const w of wallish) { const g = gap(p, w); if (g > 0.01 && g < 3 - 1e-6) near.push(`#${p.id} ${p.tag} ${g.toFixed(2)} m from wall #${w.id}`); }
      expect(near).toEqual([]);
      // no slot 0.5–1.4 m, no chimney, among the forecourt's pieces and what stands by them
      const by = L.solids.filter((s) => s.box.max.x > C.x0 - 2 && s.box.min.x < C.x1 + 2 && s.box.max.z > C.z0 - 2 && s.box.min.z < C.z1 + 2);
      expect(slots(L, pieces, by)).toEqual([]);
      // THE FIGHTING FLOOR AND THE PATIO (x −11 … 11, z 911 … 935): no solid but the named pieces (the gate's piers and posts, the
      // fallen lintel, the basin)
      const inFloor = L.solids.filter((s) => s.box.max.x > -11 && s.box.min.x < 11 && s.box.max.z > 911 && s.box.min.z < 934.9 /* (his hall's face, untouched) */ && s.box.max.y > F.floor + 0.05 && s.box.min.y < F.floor + 3);
      expect(inFloor.filter((s) => !NAMED_ON_FLOOR.has(s.tag ?? '')).map((s) => `#${s.id} ${s.tag}`)).toEqual([]);
      // THE PATIO (drawn paving, flush) and the hall's roof: the drawn records' claims
      const ph = new PhysicsWorld(L);
      expect((L.drawn ?? []).map((d) => d.tag).sort()).toEqual(['forecourt-patio', 'palace-hall-roof']);
      expect(drawnProblems(L, (x, z) => ph.terrainHeight(x, z))).toEqual([]);
      // THE EIGHTH BARRED GATE
      const g = (L.barredGates ?? []).find((q) => q.id === F.gate.id)!;
      expect(g).toBeDefined();
      expect(g.look).toBe('doors');
      expect(g.groups).toEqual([513, 514]);
      expect([g.bar[0].min.x, g.bar[0].max.x, g.bar[0].min.z, g.bar[0].max.z]).toEqual([-5, 5, 934, 935]);
      console.log(`FORECOURT seed ${seed}: ${pieces.length} pieces; K8 walls flagged ${walls.length}; tall pieces ${pieces.filter((s) => TALL.has(s.tag ?? '')).length}`);
    });
});
