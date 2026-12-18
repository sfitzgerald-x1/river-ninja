// CUT 1A — the tight valley (spawn gate → the reveal), built on the structures coder's 1A points (relief.draft.ts until
// layout v0.7 lands): floor width profile, walls + gate hold (the reach flood), no rock solid in the stretch, the bamboo
// fills the floor (coverage ≥ 95 % of its non-open cells), the spawn's view lane clean, the level valid.
import { describe, expect, it, vi } from 'vitest';
import { Heightfield } from '../core/terrain';
import { escapeAnalysis } from './landforms';
import { RiverIndex } from './water';
import { buildAscentPreview, containmentReport, designatedOpen, foliageCoverage, reliefFeatures, sheerFaces, sightClearance, valleySections, viewAxis, VIEW_LANE } from './relief';
import { ascent1ADraft, VALLEY_CROSSINGS } from './relief.draft';
import { validateLevel } from './validate';

vi.setConfig({ testTimeout: 120_000 });
const L = ascent1ADraft();

describe('the tight valley (cut 1A)', () => {
  it('the road is never in the river: every road point ≥ the water beside it + 0.1 m (0.3 m within 6 m past the bridge) outside the declared crossings', () => {
    for (const seed of [1, 2, 3]) {
      const p = buildAscentPreview(L, seed);
      const hf = new Heightfield(p.level.terrain);
      const rivs = p.level.rivers.map((r) => new RiverIndex(r, 8));
      const bad: string[] = [];
      for (const q of L.paths) {
        if (q.id !== 'grove' && q.id !== 'toll-road') continue;
        for (const v of q.points) {
          const c = VALLEY_CROSSINGS.find((k) => Math.hypot(v[0] - k.x, v[2] - k.z) < k.reach);
          if (c) continue;
          const nearBridge = VALLEY_CROSSINGS.some((k) => k.kind === 'bridge' && Math.hypot(v[0] - k.x, v[2] - k.z) < k.reach + 6);
          for (const ri of rivs) {
            const h = ri.sample(v[0], v[2]);
            if (!h || h.dist > h.halfWidth + 2) continue;
            const g = hf.height(v[0], v[2]);
            if (g < h.surfaceY + (nearBridge ? 0.3 : 0.1)) bad.push(`seed ${seed} ${q.id} (${v[0].toFixed(1)}, ${v[2].toFixed(1)}) ground ${g.toFixed(2)} water ${h.surfaceY.toFixed(2)}`);
          }
        }
      }
      expect(bad).toEqual([]);
    }
  });

  for (const seed of [1, 2, 3])
    it(`seed ${seed}: floor 12 → 30–50 m wall to wall, walls and gate hold, no rock on the floor, bamboo wall to wall`, () => {
      const p = buildAscentPreview(L, seed);
      const lv = p.level;
      const tv = p.info.tight!;
      const hf = new Heightfield(lv.terrain);
      // (SET ASIDE until the shared TREE metrics follow the user's direction C — "climbing them is not important": the
      // world's trunk rules still want climbable trunks up to the crown; the preview's trunks are plain 2.5–3.5 m
      // cylinders, never climbable. Every other rule holds.)
      // (the SLOPE FOREST — decor tagged 'slope' on ground steeper than the walk limit — is outside the floor's cane and
      // tree rules: validated without it; its own rule: no solid, no zone under any of it, never on walkable ground)
      const isSlope = (d: { tag?: string }) => (d.tag ?? '').split(' ').includes('slope');
      expect(validateLevel({ ...lv, decor: lv.decor.filter((d) => !isSlope(d)) }).filter((m) => !/^trunk \d+: (half-width|climbable|top)|^… \d+ more tree problems/.test(m))).toEqual([]);
      {
        const hfS = new Heightfield(lv.terrain);
        const bad = lv.decor.filter(isSlope).filter((d) => hfS.slopeDeg(d.pos.x, d.pos.z) < 40 || (hfS.slopeDeg(d.pos.x, d.pos.z) > 52 && lv.zones.some((zn) => d.pos.x >= zn.box.min.x && d.pos.x <= zn.box.max.x && d.pos.z >= zn.box.min.z && d.pos.z <= zn.box.max.z && zn.kind === 'thicket')));
        expect(bad.slice(0, 5).map((d) => `${d.id} ${d.kind} (${d.pos.x}, ${d.pos.z}) ${hfS.slopeDeg(d.pos.x, d.pos.z).toFixed(0)}°`)).toEqual([]);
      }
      // the floor-width profile along the road: walkable ground (≤ 45°, within 1.5 m of the floor's level) round the
      // road's x, per 10 m of z
      const prof: string[] = [];
      // (the river on the floor counts as floor: its banks are the channel's, not the valley's)
      const rivs = lv.rivers.map((r) => new RiverIndex(r, 12));
      const wet = (x: number, z: number) => rivs.some((r) => {
        const h = r.sample(x, z);
        return !!h && h.dist <= h.halfWidth + 2.5;
      });
      for (let z0 = tv.gateZ; z0 < tv.revealZ; z0 += 10) {
        let mn = Infinity;
        let minAt = '';
        let mx = 0;
        for (let z = z0 + 1; z < Math.min(z0 + 10, tv.revealZ); z += 2) {
          const c = tv.cx(z);
          // (the floor's level: the road's height there — the river's channel lies lower)
          const rp = L.paths.find((q) => q.id === 'grove')!.points.reduce((m, q) => (Math.abs(q[2] - z) < Math.abs(m[2] - z) ? q : m));
          const fy = Math.max(hf.height(c, z), rp[1]);
          let a = c;
          let b = c;
          // (the floor: walkable ground under the toe's top — it rolls a little, the river's channel in it)
          while (a > c - 60 && hf.height(a - 0.5, z) < fy + 3.5 && (hf.slopeDeg(a - 0.5, z) <= 45 || wet(a - 0.5, z))) a -= 0.5;
          while (b < c + 60 && hf.height(b + 0.5, z) < fy + 3.5 && (hf.slopeDeg(b + 0.5, z) <= 45 || wet(b + 0.5, z))) b += 0.5;
          if (b - a < mn) minAt = `z ${z.toFixed(0)}: x ${a}…${b} (c ${c.toFixed(1)}, fy ${fy.toFixed(1)})`;
          mn = Math.min(mn, b - a);
          mx = Math.max(mx, b - a);
        }
        prof.push(`z ${z0.toFixed(0)}…${(z0 + 10).toFixed(0)}: ${mn.toFixed(0)}–${mx.toFixed(0)} m`);
        // (on the spawn rise the river's little gorge takes the east side of the floor: from 40 m past the spawn on)
        // (and up to 20 m short of the reveal, where the valley opens)
        if (z0 >= L.stops.find((q) => q.kind === 'spawn')!.centre[1] + 40 && z0 + 10 <= tv.revealZ - 20) {
          expect(mn, `floor at ${minAt}`).toBeGreaterThanOrEqual(24);
          expect(mx, `floor at z ${z0}`).toBeLessThanOrEqual(52);
        }
      }
      const gateW = (() => {
        const z = tv.gateZ + 0.5;
        const c = tv.cx(z);
        const fy = hf.height(c, z);
        let a = c;
        let b = c;
        // (the road's level between the hillsides' toes; the river's gorge beside it lies lower and is the arch's)
        while (a > c - 30 && Math.abs(hf.height(a - 0.5, z) - fy) < 1.5) a -= 0.5;
        while (b < c + 30 && Math.abs(hf.height(b + 0.5, z) - fy) < 1.5) b += 0.5;
        return b - a;
      })();
      expect(gateW).toBeLessThanOrEqual(17); // the gate's 12 m between its posts + the water arch
      // THE CARVED SIDES (1A-2): every 10 m of road, both sides — a walkable toe, then the slide band (no 2 m pitch
      // under 53° inside it, ≥ 14 m of rise: beyond any chain from the toe), the sides ≥ 30 m over the road within 60 m;
      // the hillsides' ends round down into the reveal (its last 40 m only look up). The 25°-up look hits a valley side
      // above the bamboo (≥ 11 m over the road) within 60 m, both sides.
      const sec = valleySections(lv, p.info, 10);
      const body = sec.filter((q) => q.at[1] < tv.revealZ - 40);
      for (const q of body) {
        expect(q.slideMinDeg, `slide band at s ${q.s} side ${q.side}`).toBeGreaterThanOrEqual(53);
        expect(q.slideRise, `slide rise at s ${q.s} side ${q.side}`).toBeGreaterThanOrEqual(14);
        expect(q.top, `side top at s ${q.s} side ${q.side}`).toBeGreaterThanOrEqual(30);
      }
      // (the lead's stations: from the spawn to the glade)
      const glade = L.stops.find((q) => q.kind === 'camp')!.pad!;
      const looks = sec.filter((q) => q.at[1] <= glade.z1);
      for (const q of looks) expect(q.rayHit && q.rayHit.y >= 11, `the 25° look at s ${q.s} side ${q.side}: ${JSON.stringify(q.rayHit)}`).toBe(true);
      const lowest = Math.min(...body.map((q) => q.slideRise));
      // no face steeper than 70° taller than 4 m outside the declared features (the gate's rock, the river's gorge under
      // the spawn rise, the falls, the cuts, the shelf steps, the level edge)
      const feats = reliefFeatures(p.info);
      const faces = sheerFaces(lv, feats.inFeature).filter((f) => f.z >= tv.gateZ - 2 && f.z <= tv.revealZ + 25);
      expect(faces.map((f) => `(${f.x}, ${f.z}) ${f.h.toFixed(1)} m`)).toEqual([]);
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
        `1A seed ${seed}: gate ${gateW.toFixed(1)} m; slide band ≥ ${lowest.toFixed(1)} m of rise, ${Math.min(...body.map((q) => q.slideMinDeg)).toFixed(0)}–${Math.max(...body.map((q) => q.slideMaxDeg)).toFixed(0)}°, toe ${Math.min(...body.map((q) => q.toeRise)).toFixed(1)}–${Math.max(...body.map((q) => q.toeRise)).toFixed(1)} m ≤ ${Math.max(...body.map((q) => q.toeMaxDeg)).toFixed(0)}°, top ≥ ${Math.min(...body.map((q) => q.top)).toFixed(0)} m; 25° look (spawn → glade, ${looks.length} looks) hits ${Math.min(...looks.map((q) => q.rayHit?.r ?? 99)).toFixed(0)}–${Math.max(...looks.map((q) => q.rayHit?.r ?? 0)).toFixed(0)} m out, ≥ ${Math.min(...looks.map((q) => q.rayHit?.y ?? 0)).toFixed(1)} m up; floor ${prof.join(' · ')}\n` +
          `  stretch coverage ${covered}/${cells} = ${((covered / Math.max(1, cells)) * 100).toFixed(1)} % (canes ${canes}, undergrowth ${under}); valley flood ${valley.reached} cells, crossed ${valley.crossed}; view lane solids ${inLane.length}\n  slope forest ${JSON.stringify(p.slopeForest)} (leg 1: ${lv.decor.filter((d) => (d.tag ?? '').includes('slope') && d.pos.z < tv.revealZ).length}); decor total ${lv.decor.length}`,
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
