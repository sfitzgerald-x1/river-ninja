// THE GATES' WOOD (leg 3's late structure, `journeyGatesWood`): Sol's findings on #482 and the Mechanics Lead's play-side rules,
// a row each. The limits are written out here, not read from `LEG3.wood`, so the file runs on 097d81ea and fails there for the
// reason each row names. Seeds 1–3 and 7 (Sol's repros are on 1, 3 and 7); 1–12 in the long form. Each seed is built with the
// wood off and on: the wood is what the second build adds.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { GATES_WOOD_ON } from './leg3';
import { longForm } from './mode';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3, 7];
const T = 1_800_000;
const LINE = { trunk: 5, under: 3.4 };
const SLOPE = 35;
type P2 = { x: number; z: number };
type Solid = Level['solids'][number];
type Box = Solid['box'];
const segD = (x: number, z: number, pts: readonly P2[]) => {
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
const gap = (a: Box, b: Box) => Math.max(a.min.x - b.max.x, b.min.x - a.max.x, a.min.z - b.max.z, b.min.z - a.max.z);
const mid = (s: Solid): P2 => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 });
const at = (p: P2) => `(${p.x.toFixed(3)}, ${p.z.toFixed(3)})`;

function build(seed: number) {
  let off: Level;
  GATES_WOOD_ON.on = false;
  try {
    off = buildJourney(seed);
  } finally {
    GATES_WOOD_ON.on = true;
  }
  const on = buildJourney(seed);
  const parts = JOURNEY_PARTS.get(on)!;
  const layout = (id: string): P2[] => (parts.ctx.layout.paths.find((p) => p.id === id)?.points ?? []).map(([x, , z]) => ({ x, z }));
  // every line the gates follow: the torii's route, on along stream-bridge, and the drawn paving
  const lines = [[...layout('thousand-gates'), ...layout('stream-bridge').slice(1)], (on.paths ?? []).find((p) => p.id === 'thousand-gates-paving')!.points];
  return { off, on, parts, lines, trunks: on.solids.slice(off.solids.length), plants: on.decor.slice(off.decor.length) };
}

for (const seed of SEEDS)
  describe(`the gates' wood, seed ${seed}`, () => {
    let b: ReturnType<typeof build>;
    beforeAll(() => void (b = build(seed)), T);
    const lineD = (p: P2) => Math.min(...b.lines.map((l) => segD(p.x, p.z, l)));

    it('only adds: every solid and decor item of the journey without it stays, in its place, and each tree has its column', () => {
      expect(b.on.solids.slice(0, b.off.solids.length)).toEqual(b.off.solids);
      expect(b.on.decor.slice(0, b.off.decor.length)).toEqual(b.off.decor);
      const trees = b.plants.filter((d) => d.tag === 'gates-wood');
      expect(trees.length).toBeGreaterThan(100);
      expect(b.trunks.map((s) => at(mid(s)))).toEqual(trees.map((d) => at(d.pos)));
    });

    it("no trunk within 5 m, no understorey within 3.4 m, of the gates' whole line, stream-bridge included (Sol 1)", () => {
      const trunks = b.trunks.filter((s) => lineD(mid(s)) < LINE.trunk).map((s) => `#${s.id} ${at(mid(s))} ${lineD(mid(s)).toFixed(3)} m`);
      const under = b.plants.filter((d) => d.tag !== 'gates-wood' && lineD(d.pos) < LINE.under).map((d) => `${d.kind}/${d.tag} ${at(d.pos)} ${lineD(d.pos).toFixed(3)} m`);
      expect({ trunks, under }).toEqual({ trunks: [], under: [] });
    });

    it('no trunk on ground over 35°, both axes of its cell combined (Sol 2)', () => {
      const t = b.on.terrain;
      const deg = ({ x, z }: P2) => {
        const c = Math.floor((x - t.originX) / t.cellSize);
        const r = Math.floor((z - t.originZ) / t.cellSize);
        const h = (i: number, j: number) => t.heights[(r + j) * t.cols + c + i];
        const gx = Math.max(Math.abs(h(1, 0) - h(0, 0)), Math.abs(h(1, 1) - h(0, 1))) / t.cellSize;
        const gz = Math.max(Math.abs(h(0, 1) - h(0, 0)), Math.abs(h(1, 1) - h(1, 0))) / t.cellSize;
        return (Math.atan(Math.hypot(gx, gz)) * 180) / Math.PI;
      };
      expect(b.trunks.filter((s) => deg(mid(s)) > SLOPE).map((s) => `#${s.id} ${at(mid(s))} ${deg(mid(s)).toFixed(2)}°`)).toEqual([]);
    });

    it('no climb, over 1.4 m from every tall piece (no slot), ≥ 2 m from a gate post and from a containment line (the lead 1)', () => {
      expect(b.trunks.filter((s) => s.tag !== 'trunk' || s.climbable !== false).map((s) => s.id), 'a trunk the motor may take').toEqual([]);
      const phys = new PhysicsWorld(b.on);
      const slots: string[] = [];
      const posts: string[] = [];
      for (const s of b.trunks)
        for (const o of b.on.solids) {
          if (o === s) continue;
          const g = gap(s.box, o.box);
          if (o.tag === 'torii-post' && g < 2 - 1e-6) posts.push(`#${s.id}↔#${o.id} ${g.toFixed(2)}`);
          if (g > 1.4) continue; // (nor nearer than a slot: a body passes on every side of every trunk)
          const tall = o.box.max.y - phys.terrain.height(mid(o).x, mid(o).z) > 1.2;
          if (tall && Math.min(s.box.max.y, o.box.max.y) > Math.max(s.box.min.y, o.box.min.y)) slots.push(`#${s.id}↔#${o.id} ${o.tag} ${g.toFixed(2)}`);
        }
      expect(slots, 'a trunk within 1.4 m of a piece over 1.2 m tall').toEqual([]);
      expect(posts, 'a trunk under 2 m from a gate post').toEqual([]);
      const { containD, grid: g } = b.parts.ctx.info;
      const clampI = (v: number, n: number) => Math.max(0, Math.min(n - 1, Math.round(v)));
      const rim = ({ x, z }: P2) => containD[clampI((z - g.originZ) / g.cellSize, g.rows) * g.cols + clampI((x - g.originX) / g.cellSize, g.cols)];
      expect(b.trunks.filter((s) => rim(mid(s)) < 2 + (s.box.max.x - s.box.min.x) / 2 - 1e-6).map((s) => `#${s.id} ${at(mid(s))}`), 'a trunk at a containment line').toEqual([]);
    });

    it("off every route's wash and every fight ground's 12 × 12 m (the lead 4)", () => {
      const wash = b.trunks.filter((s) => b.parts.ctx.layout.paths.some((p) => segD(mid(s).x, mid(s).z, p.points.map(([x, , z]) => ({ x, z }))) < (p.width ?? 0) / 2 + 1.5));
      expect(wash.map((s) => `#${s.id} ${at(mid(s))}`), "a trunk on a route's wash").toEqual([]);
      const fights = b.parts.legs.flatMap((l) => l.checks.fights ?? []);
      expect(b.trunks.filter((s) => fights.some((f) => Math.abs(mid(s).x - f.x) <= 6 && Math.abs(mid(s).z - f.z) <= 6)).map((s) => s.id), 'a trunk on a fight ground').toEqual([]);
    });

    it("every enemy within 40 m sees the gates' road, and is seen from it, as without the wood (the lead 2, 3)", () => {
      const was = new PhysicsWorld(b.off);
      const now = new PhysicsWorld(b.on);
      const road = b.lines[1];
      const samples: P2[] = [];
      for (let i = 1; i < road.length; i++) {
        const p = road[i - 1];
        const q = road[i];
        const L = Math.hypot(q.x - p.x, q.z - p.z);
        for (let s = 0; s < L; s += 2) samples.push({ x: p.x + ((q.x - p.x) * s) / L, z: p.z + ((q.z - p.z) * s) / L });
      }
      const changed: string[] = [];
      let n = 0;
      for (const e of b.on.spawns.enemies.filter((q) => b.trunks.some((s) => Math.hypot(mid(s).x - q.pos.x, mid(s).z - q.pos.z) <= 40))) {
        const eye = { x: e.pos.x, y: e.pos.y + 1.6, z: e.pos.z };
        const chest = { x: e.pos.x, y: e.pos.y + 1.2, z: e.pos.z };
        for (const q of samples) {
          if (Math.hypot(q.x - e.pos.x, q.z - e.pos.z) > 40) continue;
          const y = was.groundHeight(q.x, q.z).y;
          for (const h of [0.3, 1.2, 1.7]) {
            const to = { x: q.x, y: y + h, z: q.z };
            n++;
            if (was.lineOfSight(eye, to) !== now.lineOfSight(eye, to)) changed.push(`#${e.id} → ${at(q)} + ${h}`);
            if (h === 1.7 && was.lineOfSight(to, chest) !== now.lineOfSight(to, chest)) changed.push(`${at(q)} eye → #${e.id}`);
          }
        }
      }
      console.log(`GATES WOOD seed ${seed}: ${b.trunks.length} trees (${JSON.stringify(b.parts.legs.flatMap((l) => l.late ?? []).map((a) => a.structures.checks.gatesWood).find(Boolean) ?? {})}); ${n} sight samples, ${changed.length} changed`);
      expect(n).toBeGreaterThan(0);
      expect(changed).toEqual([]);
    });
  });
