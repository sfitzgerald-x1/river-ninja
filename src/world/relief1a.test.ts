// CUT 1A — the tight valley (spawn gate → the reveal), built on the structures coder's 1A points (relief.draft.ts until
// layout v0.7 lands): floor width profile, walls + gate hold (the reach flood), no rock solid in the stretch, the bamboo
// fills the floor (coverage ≥ 95 % of its non-open cells), the spawn's view lane clean, the level valid.
import { describe, expect, it, vi } from 'vitest';
import { Heightfield } from '../core/terrain';
import { escapeAnalysis } from './landforms';
import { buildAscentPreview, containmentReport, designatedOpen, foliageCoverage, sightClearance, VALLEY_WALL, viewAxis, VIEW_LANE } from './relief';
import { ascent1ADraft } from './relief.draft';
import { validateLevel } from './validate';

vi.setConfig({ testTimeout: 120_000 });
const L = ascent1ADraft();

describe('the tight valley (cut 1A)', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: floor 12 → 30–50 m wall to wall, walls and gate hold, no rock on the floor, bamboo wall to wall`, () => {
      const p = buildAscentPreview(L, seed);
      const lv = p.level;
      const tv = p.info.tight!;
      const hf = new Heightfield(lv.terrain);
      expect(validateLevel(lv)).toEqual([]);
      // the floor-width profile along the road: walkable ground (≤ 45°, within 1.5 m of the floor's level) round the
      // road's x, per 10 m of z
      const prof: string[] = [];
      for (let z0 = tv.gateZ; z0 < tv.revealZ; z0 += 10) {
        let mn = Infinity;
        let mx = 0;
        for (let z = z0 + 1; z < Math.min(z0 + 10, tv.revealZ); z += 2) {
          const c = tv.cx(z);
          const fy = hf.height(c, z);
          let a = c;
          let b = c;
          while (a > c - 60 && hf.height(a - 0.5, z) < fy + 1.5 && hf.slopeDeg(a - 0.5, z) <= 45) a -= 0.5;
          while (b < c + 60 && hf.height(b + 0.5, z) < fy + 1.5 && hf.slopeDeg(b + 0.5, z) <= 45) b += 0.5;
          mn = Math.min(mn, b - a);
          mx = Math.max(mx, b - a);
        }
        prof.push(`z ${z0.toFixed(0)}…${(z0 + 10).toFixed(0)}: ${mn.toFixed(0)}–${mx.toFixed(0)} m`);
        if (z0 >= tv.gateZ + 20) {
          expect(mn, `floor at z ${z0}`).toBeGreaterThanOrEqual(28);
          expect(mx, `floor at z ${z0}`).toBeLessThanOrEqual(52);
        }
      }
      const gateW = (() => {
        const z = tv.gateZ + 0.5;
        const c = tv.cx(z);
        const fy = hf.height(c, z);
        let a = c;
        let b = c;
        while (a > c - 30 && hf.height(a - 0.5, z) < fy + 1.5) a -= 0.5;
        while (b < c + 30 && hf.height(b + 0.5, z) < fy + 1.5) b += 0.5;
        return b - a;
      })();
      expect(gateW).toBeLessThanOrEqual(14);
      // the walls: a VALLEY_WALL cliff from the floor's edge (≥ 8.2 m over the floor anywhere along the stretch)
      let lowest = Infinity;
      for (let z = tv.gateZ + 2; z < tv.revealZ - 10; z += 4)
        for (const sd of [-1, 1]) {
          const x = tv.cx(z) + sd * (tv.width(z) / 2 + 2.5);
          lowest = Math.min(lowest, hf.height(x, z) - hf.height(tv.cx(z), z));
        }
      expect(lowest, 'wall over the floor').toBeGreaterThanOrEqual(8.2);
      // the reach flood from the spawn: nothing behind the gate, nothing up on the walls
      const cont = containmentReport(lv, L, p.info);
      const valley = cont.find((c) => c.arena === 'valley')!;
      expect(valley.crossed, valley.trail).toBe(false);
      for (const c of cont) expect(c.crossed, `${c.arena}: ${c.trail}`).toBe(false);
      // no rock solid in the stretch (floor and walls): decor stones only
      const rocks = lv.solids.filter((so) => so.material === 'rock' && tv.inStretch((so.box.min.x + so.box.max.x) / 2, (so.box.min.z + so.box.max.z) / 2));
      expect(rocks.map((so) => `${so.id} ${so.tag}`)).toEqual([]);
      // the bamboo fills the floor: ≥ 95 % of its non-open cells carry foliage
      const reach = escapeAnalysis(lv, p.sites, { drops: 0 });
      let cells = 0;
      let covered = 0;
      foliageCoverage(lv, p.info, designatedOpen(p.info, p.water.river), (x, z) => reach.isReachable(x, z), (x, z, cls) => {
        if (!tv.onFloor(x, z) || ['path', 'arena', 'clearing', 'bank', 'line', 'view'].includes(cls)) return;
        cells++;
        if (cls !== 'bare') covered++;
      });
      const canes = lv.decor.filter((d) => d.kind === 'bamboo' && tv.onFloor(d.pos.x, d.pos.z)).length;
      const under = lv.decor.filter((d) => (d.kind === 'grass' || d.kind === 'reeds') && tv.onFloor(d.pos.x, d.pos.z)).length;
      // the spawn's view lane: no solid > 0.5 m within VIEW_LANE of the axis
      const ax = viewAxis(L)!;
      const AL = Math.hypot(ax.to[0] - ax.from[0], ax.to[2] - ax.from[2]);
      const ux = (ax.to[0] - ax.from[0]) / AL;
      const uz = (ax.to[2] - ax.from[2]) / AL;
      const inLane = lv.solids.filter((so) => {
        const cx = (so.box.min.x + so.box.max.x) / 2;
        const cz = (so.box.min.z + so.box.max.z) / 2;
        const t = Math.max(0, Math.min(AL, (cx - ax.from[0]) * ux + (cz - ax.from[2]) * uz));
        return Math.hypot(cx - ax.from[0] - ux * t, cz - ax.from[2] - uz * t) < VIEW_LANE && so.box.max.y - hf.height(cx, cz) > 0.5;
      });
      console.log(
        `1A seed ${seed}: gate ${gateW.toFixed(1)} m; walls ≥ ${lowest.toFixed(1)} m over the floor (VALLEY_WALL ${VALLEY_WALL}); floor ${prof.join(' · ')}\n` +
          `  stretch coverage ${covered}/${cells} = ${((covered / Math.max(1, cells)) * 100).toFixed(1)} % (canes ${canes}, undergrowth ${under}); valley flood ${valley.reached} cells, crossed ${valley.crossed}; view lane solids ${inLane.length}`,
      );
      // THE REVEAL: from the road's last bamboo-edge point (eye 1.6 m) the first fort's camp (its centre 2 m up, its
      // corners at palisade height, 3 m up), and the bridge are in view over the ground
      const road = L.paths.find((q) => q.id === 'grove')!.points;
      const last = road[road.length - 1];
      const eye: [number, number, number] = [last[0], hf.height(last[0], last[2]) + 1.6, last[2]];
      const a1 = L.stops.find((q) => q.boss && q.pad)!.pad!;
      const toll = L.paths.find((q) => q.id === 'toll-road')!.points;
      const bridge = toll[toll.length - 1];
      const targets: [string, [number, number, number]][] = [
        ['camp centre', [(a1.x0 + a1.x1) / 2, hf.height((a1.x0 + a1.x1) / 2, (a1.z0 + a1.z1) / 2) + 2, (a1.z0 + a1.z1) / 2]],
        ...([[a1.x0, a1.z0], [a1.x1, a1.z0], [a1.x0, a1.z1], [a1.x1, a1.z1]] as [number, number][]).map(([x, z], k) => [`camp corner ${k + 1}`, [x, hf.height(x, z) + 3, z]] as [string, [number, number, number]]),
        ['the bridge', [bridge[0], bridge[1] + 1, bridge[2]]],
      ];
      const sight = targets.map(([n, t]) => ({ n, ...sightClearance(lv, eye, t) }));
      console.log(`  reveal from (${last[0]}, ${last[2]}): ${sight.map((q) => `${q.n} ${q.min.toFixed(1)} m`).join(' · ')}`);
      for (const q of sight) expect(q.min, `the reveal: ${q.n} hidden at (${q.at.map((v) => v.toFixed(0))})`).toBeGreaterThan(0.3);
      expect(covered / cells).toBeGreaterThanOrEqual(0.95);
      expect(inLane.map((so) => so.id)).toEqual([]);
    });
});
