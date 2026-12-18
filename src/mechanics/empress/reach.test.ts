// groundTell.reach (VFX, via the captain): the ring is drawn only where it can hurt; the line's lane ends where its fire does.
import { describe, expect, it } from 'vitest';
import { box3, type Vec3 } from '../../core/math';
import { EMPRESS } from '../shared/tuning';
import type { Pattern } from './empress';
import { court, type Court } from './testkit';

const P = { x: 0, y: 0, z: -1 };
const heal = (w: Court) => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
const start = (pat: Pattern) => {
  const w = court({ heavies: false, playerAt: P });
  w.empress.force = pat;
  w.step();
  w.engage();
  return w;
};
const tells = (w: Court) => w.events('groundTell', (p) => p.ownerId === w.empress.id);
function toTell(w: Court) {
  for (let i = 0; i < 700 && !tells(w).length; i++) {
    w.step();
    heal(w);
    Object.assign(w.player.pos, P);
  }
  return tells(w)[0].p as { a: Vec3; b?: Vec3; radius?: number; reach?: number[]; halfWidth?: number };
}

describe('groundTell.reach and the clipped lane', () => {
  it('a ring beside a wall and a pillar: a point at bearing θ, distance d is inside the ring\'s damaging footprint iff d ≤ reach[ray(θ)] (200 points; the neighbouring rays at silhouette edges)', () => {
    const w = start('ring');
    // a wall 3.5 m south of the centre and a pillar 4 m east, closed before the release
    w.sim.physics.setDynamicSolids([
      { id: 9601, box: box3(-6, 0, -4.7, 6, 3, -4.5), material: 'stone' },
      { id: 9602, box: box3(3.5, 0, -1.5, 4.5, 3, -0.5), material: 'wood' },
    ]);
    const g = toTell(w);
    const N = g.reach!.length;
    const c = g.a;
    const ctx = w.ctx();
    // the ring damage's own occlusion test (empress.ts updateEffects): chest height from its centre to the target's chest
    const hurts = (x: number, z: number) => ctx.physics.lineOfSight({ x: c.x, y: c.y + 1.0, z: c.z }, { x, y: ctx.physics.groundHeight(x, z, c.y + 1).y + 1.0, z });
    let bad = 0;
    let n = 0;
    for (let k = 0; k < 200; k++) {
      const th = (2 * Math.PI * ((k * 0.6180339887) % 1));
      const d = 0.3 + ((k * 0.7548776662) % 1) * (EMPRESS.ring.outer - 0.3);
      const x = c.x + Math.cos(th) * d;
      const z = c.z + Math.sin(th) * d;
      if (!ctx.physics.isFree(box3(x - 0.05, c.y + 0.25, z - 0.05, x + 0.05, c.y + 1.2, z + 0.05))) continue; // inside a solid
      n++;
      const i = Math.round((th * N) / (2 * Math.PI)) % N;
      const fits = [i, (i + 1) % N, (i + N - 1) % N].map((j) => d <= g.reach![j] + 1e-6);
      const h = hurts(x, z);
      if (h !== fits[0] && !(fits[1] === h || fits[2] === h)) bad++;
    }
    const short = g.reach!.filter((r) => r < EMPRESS.ring.outer - 1e-6).length;
    console.log(`reach: ${N} rays, ${short} shortened (min ${Math.min(...g.reach!).toFixed(2)} m); ${n} sampled points, ${bad} disagree with the damage test`);
    expect(N).toBe(96);
    expect(short).toBeGreaterThan(0);
    expect(bad).toBe(0);
  });

  it("the line's lane is clipped at a wall across it; its ends match the burning extent within a patch radius", () => {
    const w = start('line');
    w.sim.physics.setDynamicSolids([{ id: 9603, box: box3(5, 0, -4, 5.2, 3, 2), material: 'stone' }]);
    const g = toTell(w);
    w.run(1.2, undefined, () => {
      heal(w);
      Object.assign(w.player.pos, P);
    });
    const a = g.a;
    const b = g.b!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const dir = { x: (b.x - a.x) / len, z: (b.z - a.z) / len };
    const patches = w.events('fireZone', (p) => p.ownerId === w.empress.id).map((e) => e.p as { pos: Vec3; radius: number });
    // the burning extent along the lane (each patch's near / far edge), against the lane's two ends
    const proj = (z: { pos: Vec3 }) => (z.pos.x - a.x) * dir.x + (z.pos.z - a.z) * dir.z;
    const lo = Math.min(...patches.map((z) => proj(z) - z.radius));
    const hi = Math.max(...patches.map((z) => proj(z) + z.radius));
    console.log(`line: a (${a.x.toFixed(2)}, ${a.z.toFixed(2)}) → b (${b.x.toFixed(2)}, ${b.z.toFixed(2)}); lane 0 … ${len.toFixed(2)} m; its fire burns ${lo.toFixed(2)} … ${hi.toFixed(2)} m (${patches.length} patches); the wall is at x 5`);
    expect(Math.max(b.x, a.x)).toBeLessThan(5); // the wall end is clipped (here it is the a end: lineThrough clips both ends from his position)
    expect(Math.abs(lo)).toBeLessThanOrEqual(EMPRESS.line.halfWidth + 1e-6);
    expect(Math.abs(hi - len)).toBeLessThanOrEqual(EMPRESS.line.halfWidth + 1e-6);
  });

  it('an open court: every reach equals the radius and the lane is unclipped; the cost of one reach sample', () => {
    const w = start('ring');
    const g = toTell(w);
    expect(g.reach!.every((r) => Math.abs(r - EMPRESS.ring.outer) < 1e-9)).toBe(true);
    const v = start('line');
    const l = toTell(v);
    const half = EMPRESS.line.length / 2;
    const mid = { x: (l.a.x + l.b!.x) / 2, z: (l.a.z + l.b!.z) / 2 };
    // unclipped: each end runs to its full half-length, or to the court's edge (the lane is kept inside her court)
    const ends = [l.a, l.b!].map((q) => Math.hypot(q.x - P.x, q.z - P.z));
    // cost: one reach sample beside the wall and pillar (the worst case: binary searches) and in the open
    const t = start('ring');
    t.sim.physics.setDynamicSolids([
      { id: 9601, box: box3(-6, 0, -4.7, 6, 3, -4.5), material: 'stone' },
      { id: 9602, box: box3(3.5, 0, -1.5, 4.5, 3, -0.5), material: 'wood' },
    ]);
    const em = t.empress as unknown as { ringReach(ctx: unknown, c: Vec3): number[] };
    const reps = 50;
    let t0 = performance.now();
    for (let i = 0; i < reps; i++) em.ringReach(t.ctx(), P);
    const walled = (performance.now() - t0) / reps;
    t.sim.physics.setDynamicSolids([]);
    t0 = performance.now();
    for (let i = 0; i < reps; i++) em.ringReach(t.ctx(), P);
    const open = (performance.now() - t0) / reps;
    console.log(`open court: reach all ${EMPRESS.ring.outer} m; lane ends ${ends.map((e) => e.toFixed(2)).join(' / ')} m from its centre (half-length ${half}; mid ${mid.x.toFixed(2)}, ${mid.z.toFixed(2)}); one reach sample: ${open.toFixed(3)} ms open, ${walled.toFixed(3)} ms beside a wall and a pillar`);
    for (const e of ends) expect(e).toBeGreaterThanOrEqual(Math.min(half, 13) - 0.11);
  });
});
