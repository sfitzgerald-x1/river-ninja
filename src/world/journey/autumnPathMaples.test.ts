// ONLY AUTUMN TREES ALONG THE THOUSAND GATES' PATHS (autumnPathMaples.ts): the finished journey with its switch off and on, seeds 1-3. Every
// field of the level is the same but the kind and seed of the pines it turns; no pine is left by a path or a gate, or in the view from
// the stream; the background keeps its own. The limits are written out here, not read from the module.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildJourney } from '../ascent/journey';
import { inShort, levelDiff } from '../featureOnly.testkit';
import { trunkBaseRadius } from '../trunks';
import { AUTUMN_PATH_MAPLES_ON } from './autumnPathMaples';

const T = 1_800_000;
const R = 15;
const DEN_RING = { x: 62, z: 248, r: 45 };
const PATHS = [
  'thousand-gates', 'thousand-gates-paving', 'stream-bridge', 'waystation-road', 'switchback-1', 'hairpin-1', 'switchback-2', 'hairpin-2', 'switchback-3',
  'far-bank-trail', 'far-bank-end-1', 'far-bank-end-2', 'far-bank-end-3', 'gates-fork-left', 'gates-fork-link', 'gates-fork-top', 'gates-fork-paving', 'fork-footbridge',
];
type P2 = { x: number; z: number };
type Plant = Level['decor'][number];

const make = (seed: number, on: boolean): Level => {
  const was = AUTUMN_PATH_MAPLES_ON.on;
  AUTUMN_PATH_MAPLES_ON.on = on;
  try {
    return buildJourney(seed);
  } finally {
    AUTUMN_PATH_MAPLES_ON.on = was;
  }
};
const inLeg = (p: P2) => p.z >= 240 && p.z <= 440;
const inView = (p: P2) => p.x >= 24 && p.x <= 56 && p.z >= 322 && p.z <= 366;
const inRing = (p: P2) => Math.hypot(p.x - DEN_RING.x, p.z - DEN_RING.z) <= DEN_RING.r;
/** from `p` to the nearest leg-3 path's line or gate, in plan */
const wayOf = (l: Level) => {
  const lines = (l.paths ?? []).filter((p) => PATHS.includes(p.id)).map((p) => p.points);
  const gates = l.decor.filter((d) => d.kind === 'torii' && inLeg(d.pos)).map((d) => d.pos);
  return (p: P2) => {
    let best = Math.min(...gates.map((g) => Math.hypot(g.x - p.x, g.z - p.z)));
    for (const line of lines)
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1], ex = line[i].x - a.x, ez = line[i].z - a.z;
        const t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / (ex * ex + ez * ez || 1)));
        best = Math.min(best, Math.hypot(a.x + ex * t - p.x, a.z + ez * t - p.z));
      }
    return best;
  };
};
const at = (d: Plant) => `${d.kind}/${d.tag ?? ''} ${d.id} (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)})`;

for (const seed of [1, 2, 3])
  describe(`autumn trees along the gates' paths, seed ${seed}`, () => {
    let off: Level, on: Level;
    let way: (p: P2) => number;
    /** [the pine, what stands there now] */
    let turned: [Plant, Plant][];
    /** the pines left in leg 3 */
    let pines: Plant[];
    beforeAll(() => {
      off = make(seed, false);
      on = make(seed, true);
      way = wayOf(on);
      const was = new Map(off.decor.map((d) => [d.id, d]));
      turned = on.decor.flatMap((d): [Plant, Plant][] => { const w = was.get(d.id); return w && w.kind !== d.kind ? [[w, d]] : []; });
      pines = on.decor.filter((d) => d.kind === 'pine' && inLeg(d.pos));
    }, T);
    const background = () => pines.filter((d) => d.leg === 3 && way(d.pos) > R && !inView(d.pos));

    it('turns pines to maples in place: every other field of the level is identical, ids and order too', () => {
      console.log(`PATH MAPLES seed ${seed}: turned ${turned.length} pines to maples, ${background().length} background pines kept`);
      const d = levelDiff(off, on);
      expect(Object.keys(d), inShort(d).join(' | ')).toEqual(['decor']);
      expect([d.decor.added, d.decor.removed, d.decor.other]).toEqual([[], [], undefined]);
      expect(d.decor.changed.filter(([, names]) => !names.includes('kind') || names.some((n) => n !== 'kind' && n !== 'seed'))).toEqual([]);
      expect(turned.length).toBeGreaterThan(0);
      expect(d.decor.changed.length).toBe(turned.length);
      for (const [was, now] of turned) {
        expect([was.kind, was.tag, now.kind], at(was)).toEqual(['pine', 'gates-wood', 'maple']);
        // (World Art's maple 1 or 2; and the trunk it draws is the one that stands there)
        expect(((Math.imul(now.seed ^ (now.seed >>> 16), 0x45d9f3b) >>> 0) >>> 7) % 6, at(now)).toBeLessThan(2);
        expect(trunkBaseRadius(now.kind, now.scale, now.seed), at(now)).toBe(trunkBaseRadius(was.kind, was.scale, was.seed));
      }
    });

    it("no pine within 15 m of a path or a gate (but in the den's green ring), none in the view from the stream", () => {
      const ids = new Set((on.paths ?? []).map((p) => p.id));
      expect(PATHS.filter((id) => !ids.has(id)), 'a path that is not in the level').toEqual([]);
      expect(pines.filter((d) => !inRing(d.pos) && way(d.pos) <= R).map((d) => `${at(d)} ${way(d.pos).toFixed(1)} m`)).toEqual([]);
      expect(pines.filter((d) => inView(d.pos)).map(at)).toEqual([]);
    });

    it("turns none in the den's ring and none further out; the background keeps at least 100 pines", () => {
      expect(turned.filter(([, d]) => inRing(d.pos) || (way(d.pos) > R && !inView(d.pos))).map(([, d]) => at(d))).toEqual([]);
      expect(background().length).toBeGreaterThanOrEqual(100);
    });
  });
