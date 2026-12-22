// THE GATES' WOOD (leg 3's late structure, `journeyGatesWood`): the play-side rules the Mechanics Lead signs for #482 and
// Sol's review findings, each a row that failed on 097d81ea. Seeds 1–3 (12 in the long form). Each seed is built with the
// wood on and off: the wood may add trees, trunk columns and decor, and change nothing else's sight.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { GATES_WOOD_ON, LEG3 } from './leg3';
import { longForm } from './mode';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const T = { timeout: 1_800_000 };
type P2 = { x: number; z: number };
const segD = (x: number, z: number, pts: P2[]) => {
  let d = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    d = Math.min(d, Math.hypot(x - a.x - t * dx, z - a.z - t * dz));
  }
  return d;
};
const gap = (a: Level['solids'][number]['box'], b: Level['solids'][number]['box']) => Math.max(a.min.x - b.max.x, b.min.x - a.max.x, a.min.z - b.max.z, b.min.z - a.max.z);
const cxz = (s: Level['solids'][number]) => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 });

describe("the gates' wood: no perch, no slot, clear of the gates' line, the rim, the routes and every enemy's sight", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, T, () => {
      GATES_WOOD_ON.on = false;
      const A = buildJourney(seed);
      GATES_WOOD_ON.on = true;
      const B = buildJourney(seed);
      const W = LEG3.wood;
      const trees = B.decor.filter((d) => d.tag === 'gates-wood');
      const key = (x: number, z: number) => `${x.toFixed(3)},${z.toFixed(3)}`;
      const tk = new Set(trees.map((d) => key(d.pos.x, d.pos.z)));
      const trunks = B.solids.filter((s) => s.tag === 'trunk' && tk.has(key(cxz(s).x, cxz(s).z)));
      expect(trunks.length, 'every wood tree has its trunk column').toBe(trees.length);
      // (1a) every trunk the motor refuses: tag 'trunk' (never a standing place), never climbable
      expect(trunks.filter((s) => s.climbable !== false).map((s) => s.id), 'trunks not marked unclimbable').toEqual([]);
      // the line the gates follow (the route: thousand-gates, on along stream-bridge) — Sol's finding 1
      const route = (id: string) => (B.paths ?? []).find((p) => p.id === id && p.surface !== 'boards')?.points ?? [];
      const paving = (B.paths ?? []).find((p) => p.id === 'thousand-gates-paving')!.points;
      const P = JOURNEY_PARTS.get(B)!;
      const lay = (id: string) => (P.ctx.layout.paths.find((p) => p.id === id)?.points ?? []).map(([x, , z]) => ({ x, z }));
      const torii = [...lay('thousand-gates'), ...lay('stream-bridge').slice(1)];
      const lines = [torii, paving];
      void route;
      const nearTrunk = trunks.map((s) => ({ id: s.id, d: Math.min(...lines.map((l) => segD(cxz(s).x, cxz(s).z, l))) })).filter((q) => q.d < W.maple.d[0]);
      expect(nearTrunk, `a trunk < ${W.maple.d[0]} m from the gates' line`).toEqual([]);
      const under = B.decor.filter((d) => d.leg === 3 && ['bush', 'fern', 'moss'].includes(d.tag ?? '') || (d.kind === 'maple' && d.tag === 'shrub')).filter((d) => !A.decor.some((q) => q.kind === d.kind && Math.abs(q.pos.x - d.pos.x) < 1e-6 && Math.abs(q.pos.z - d.pos.z) < 1e-6));
      const nearUnder = under.filter((d) => Math.min(...lines.map((l) => segD(d.pos.x, d.pos.z, l))) < W.under.d[0]).map((d) => `${d.kind}:${d.tag} (${d.pos.x}, ${d.pos.z})`);
      expect(nearUnder, `understory < ${W.under.d[0]} m from the gates' line`).toEqual([]);
      // (2) the true slope under each trunk (two-axis bound over its cell) ≤ the rule — Sol's finding 2
      const t = B.terrain;
      const steep = trunks
        .map((s) => {
          const { x, z } = cxz(s);
          const c = Math.floor((x - t.originX) / t.cellSize);
          const r = Math.floor((z - t.originZ) / t.cellSize);
          const h = (i: number, j: number) => t.heights[(r + j) * t.cols + c + i];
          const gx = Math.max(Math.abs(h(1, 0) - h(0, 0)), Math.abs(h(1, 1) - h(0, 1))) / t.cellSize;
          const gz = Math.max(Math.abs(h(0, 1) - h(0, 0)), Math.abs(h(1, 1) - h(1, 0))) / t.cellSize;
          return { id: s.id, deg: (Math.atan(Math.hypot(gx, gz)) * 180) / Math.PI };
        })
        .filter((q) => q.deg > W.slope);
      expect(steep, `a trunk on ground over ${W.slope}°`).toEqual([]);
      // (1b) no slot of 0.5–1.4 m with any piece over 1.2 m tall; ≥ 2 m from a gate's post; ≥ 2 m (+ r) from a containment line
      const phys = new PhysicsWorld(B);
      const slots: string[] = [];
      let post = Infinity;
      for (const s of trunks)
        for (const o of B.solids) {
          if (o === s) continue;
          const g = gap(s.box, o.box);
          if (o.tag === 'torii-post') post = Math.min(post, g);
          const h = o.box.max.y - phys.terrain.height(cxz(o).x, cxz(o).z);
          if (g >= 0.5 && g <= 1.4 && h > 1.2 && Math.min(s.box.max.y, o.box.max.y) > Math.max(s.box.min.y, o.box.min.y)) slots.push(`#${s.id}↔#${o.id} ${o.tag} ${g.toFixed(2)}`);
        }
      expect(slots, 'a slot of 0.5–1.4 m').toEqual([]);
      expect(post, "the nearest gate post").toBeGreaterThanOrEqual(W.post - 1e-6);
      const info = P.ctx.info;
      const gi = info.grid;
      const containAt = (x: number, z: number) => info.containD[Math.max(0, Math.min(gi.rows - 1, Math.round((z - gi.originZ) / gi.cellSize))) * gi.cols + Math.max(0, Math.min(gi.cols - 1, Math.round((x - gi.originX) / gi.cellSize)))];
      expect(trunks.filter((s) => containAt(cxz(s).x, cxz(s).z) < W.rim + (s.box.max.x - s.box.min.x) / 2 - 1e-6).map((s) => s.id), 'a trunk at a containment line').toEqual([]);
      // (4) off every route's wash, out of every fight ground's 12 × 12 m
      const wash = trunks.filter((s) => P.ctx.layout.paths.some((p) => segD(cxz(s).x, cxz(s).z, p.points.map(([x, , z]) => ({ x, z }))) < (p.width ?? 0) / 2 + W.wash)).map((s) => s.id);
      expect(wash, "a trunk on a route's wash").toEqual([]);
      const fights = P.legs.flatMap((l) => l.checks.fights ?? []);
      expect(trunks.filter((s) => fights.some((f) => Math.abs(cxz(s).x - f.x) <= 6 && Math.abs(cxz(s).z - f.z) <= 6)).map((s) => s.id), "a trunk on a fight ground").toEqual([]);
      // (2, 3) every enemy within 40 m of the wood sees the gates' road exactly as without it, and is seen from it as before
      const physA = new PhysicsWorld(A);
      const samples: P2[] = [];
      for (let i = 1; i < paving.length; i++) {
        const a = paving[i - 1];
        const b = paving[i];
        const L = Math.hypot(b.x - a.x, b.z - a.z);
        for (let s = 0; s < L; s += 2) samples.push({ x: a.x + ((b.x - a.x) * s) / L, z: a.z + ((b.z - a.z) * s) / L });
      }
      const changed: string[] = [];
      let n = 0;
      for (const e of B.spawns.enemies.filter((e) => trees.some((q) => Math.hypot(q.pos.x - e.pos.x, q.pos.z - e.pos.z) <= 40))) {
        const eye = { x: e.pos.x, y: e.pos.y + 1.6, z: e.pos.z };
        const chest = { x: e.pos.x, y: e.pos.y + 1.2, z: e.pos.z };
        for (const q of samples) {
          if (Math.hypot(q.x - e.pos.x, q.z - e.pos.z) > 40) continue;
          const gy = physA.groundHeight(q.x, q.z).y;
          for (const hgt of [0.3, 1.2, 1.7]) {
            const tgt = { x: q.x, y: gy + hgt, z: q.z };
            n++;
            if (physA.lineOfSight(eye, tgt) !== phys.lineOfSight(eye, tgt)) changed.push(`#${e.id} → (${q.x.toFixed(1)}, ${q.z.toFixed(1)}) +${hgt}`);
            if (hgt === 1.7 && physA.lineOfSight(tgt, chest) !== phys.lineOfSight(tgt, chest)) changed.push(`(${q.x.toFixed(1)}, ${q.z.toFixed(1)}) eye → #${e.id}`);
          }
        }
      }
      console.log(`GATES WOOD seed ${seed}: ${trunks.length} trunks; nearest gate post ${post.toFixed(2)} m; sight samples ${n}, changed ${changed.length}`);
      expect(changed, "a sight line over the gates' road the wood changes").toEqual([]);
    });
});
