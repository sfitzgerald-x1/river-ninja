// NO HIT IS LOST AT AN EDGE. The places of a mark leave out where the bolt never comes (mark.ts `meets`); asked a little wrongly that takes away flames, and
// with them hits, from who stands on the lip of a step or a deck and juts out over it (found by the review, twice). So: fans thrown over lips of 0.15 to
// 2.5 m, along them, up and down them, and somebody standing beside the marks, mostly right at the lip and
// beside the very places the mark has left out. Whoever is struck there is harmed, if he stands
// beside a place the mark would have without that question; and nobody is harmed without a place beside him.
import { expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import { box3, Rng } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { MARK, placesOf, type Mark } from './mark';
import { Fire } from './spells';
import { arena, at, flat, solid } from './testkit';

const TRIES = Number((globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.LIPS_TRIES ?? 12);
const beside = (q: readonly number[], p: Vec3): number => {
  let near = Infinity;
  for (let i = 0; i < q.length; i += 3) if (Math.abs(q[i + 1] - p.y) < MARK.storey) near = Math.min(near, Math.hypot(q[i] - p.x, q[i + 2] - p.z));
  return near;
};

it('at the lip of a step or a deck no hit is lost for want of a flame, and none lands without one', { timeout: 300_000 }, () => {
  const all = { stood: 0, harmed: 0, lost: 0, bare: 0 };
  for (const high of [0.15, 0.2, 0.3, 0.4, 0.5, 0.6, 1.2, 2.5]) {
    const sum = { stood: 0, harmed: 0, lost: 0, bare: 0 };
    for (const from of [Math.PI * 1.5, Math.PI / 2, 0]) {
      const rng = new Rng(Math.round(high * 100) * 7 + Math.round(from * 10));
      for (let k = 0; k < TRIES; k++) {
        const stair = high <= 0.6 && k % 3 === 0;
        const level = flat({ solids: Array.from({ length: stair ? 5 : 1 }, (_, i) => solid(box3(i, -2, -30, i === (stair ? 4 : 0) ? 30 : i + 1, high * (i + 1), 30))) });
        const turn = (from || (rng.chance(0.5) ? 0 : Math.PI)) + (rng.next() - 0.5) * 0.9;
        const d = 3 + rng.next() * 8;
        const x0 = (rng.next() - 0.5) * 2.4;
        const palm = at(x0 + Math.sin(turn) * d, 0, Math.cos(turn) * d);
        palm.y = 4.3 + (palm.x > 0 ? high * (stair ? Math.min(5, Math.floor(palm.x) + 1) : 1) : 0);
        const chest = at(x0, (x0 > 0 ? high : 0) + 1.05, 0);
        const thrown = (p: Vec3 | null) => {
          const w = arena([], p ?? at(60, 0, 60), { level });
          for (let i = 0; i < 3; i++) w.step();
          const fire = new Fire(301);
          const bolts = fire.castFan(w.ctx(), palm, chest, at(0, 0, 0), 0, { shuriken: w.kit.shuriken }, 0, palm);
          const marks = bolts.map((b) => (fire as unknown as { marks: Map<number, Mark> }).marks.get(b.id));
          return { w, fire, bolts, now: marks.map((m) => [...(m?.places ?? [])]), whole: marks.map((m) => (m ? placesOf(w.sim.physics, { ...m, path: undefined }) : [])) };
        };
        const dry = thrown(null);
        const one = Math.floor(rng.next() * dry.whole.length);
        const out: number[][] = dry.whole.map((q, n) => q.filter((_, i) => { const j = i - (i % 3); return beside(dry.now[n], { x: q[j], y: q[j + 1], z: q[j + 2] }) > 0.02; }));
        for (let person = 0; person < 4; person++) {
        const left = out.filter((q) => q.length);
        const list = person && left.length ? left[Math.floor(rng.next() * left.length)] : dry.whole[one];
        if (person && !left.length) break;
        let p: Vec3 | null = null;
        for (let t = 0; t < 40 && !p && list.length; t++) {
          const i = 3 * Math.floor((rng.next() * list.length) / 3);
          const [a, r] = [rng.next() * Math.PI * 2, rng.next() * MARK.beside];
          let x = list[i] + Math.sin(a) * r;
          const z = list[i + 2] + Math.cos(a) * r;
          if (t < 25 && (person ? person % 2 : k % 4)) {
            const lip = stair ? Math.max(0, Math.round(x)) : 0;
            if (Math.abs(x - lip) > 0.5) continue;
            x = lip + 0.002 + rng.next() * 0.3;
          }
          const y = dry.w.sim.physics.groundHeight(x, z, list[i + 1] + 0.3).y;
          if (Math.abs(y - list[i + 1]) < MARK.storey && dry.w.sim.physics.isFree(bodyBox({ pos: { x, y: y + 0.05, z }, radius: 0.35, height: 1.6 }))) p = at(x, y, z);
        }
        if (!p) continue;
        const { w, fire, bolts, now, whole } = thrown(p);
        const t0 = w.sim.time;
        for (let i = 0; bolts.some((b) => b.alive()) && i < 160; i++) {
          fire.update(w.ctx());
          w.step();
        }
        sum.stood++;
        for (const e of w.events('projectileImpact', (q) => !!q.onEntity)) {
          const n = bolts.findIndex((b) => b.id === e.p.projectileId);
          if (!e.p.harmless) {
            sum.harmed++;
            if (beside(now[n], p) > MARK.beside + 1e-6) sum.bare++;
          } else if (e.time - t0 > MARK.stood + 0.02 && beside(whole[n], p) <= MARK.beside && beside(now[n], p) > MARK.beside) {
            if (sum.lost++ < 2) console.log(`[lips]   lost: ${high} m, try ${k}${stair ? ' (a stair)' : ''}, he stood at ${p.x.toFixed(3)}, ${p.y.toFixed(2)}, ${p.z.toFixed(3)}`);
          }
        }
        }
      }
    }
    console.log(`[lips] ${high} m: ${sum.stood} stood beside a mark, ${sum.harmed} struck and harmed; lost for want of a flame ${sum.lost}, harmed without one ${sum.bare}`);
    for (const key of Object.keys(all) as (keyof typeof all)[]) all[key] += sum[key];
  }
  expect(all.harmed).toBeGreaterThan(0.4 * all.stood);
  expect(all.stood).toBeGreaterThan(20 * TRIES);
  expect.soft(all.lost).toBe(0);
  expect.soft(all.bare).toBe(0);
});
