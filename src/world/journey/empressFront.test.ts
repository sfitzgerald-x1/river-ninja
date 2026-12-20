// HER FRONT GATE CENTRED (the user: "front gate centred"; the world coder's `rn/world-empress-front` moves her gate opening to
// x −22 … −18 on the journey): leg 2's approach on the gate's axis — `spur-top` jogs from the spur stair's top onto x −20
// by z 191 (two quarter turns of R 3.5 m and a straight), centred between the river torii's posts, `court-approach` runs straight up the axis to
// her gate; the court bridge stands on the axis (x −22 … −18) over the same river with dry bearing at both ends; and a real
// body is never stuck along the bridge and both bank ends. On the finished level (`buildJourney`), seed 1 by default.
import { describe, expect, it } from 'vitest';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { PhysicsWorld } from '../../core/physics';
import { bodySurvey } from '../bodySurvey';
import { LEG2 } from './leg2';
import { longForm } from './mode';

const AXIS = -37 + (LEG2.court.gateX[0] + LEG2.court.gateX[1]) / 2;
const SEEDS = longForm() ? [1, 2, 3] : [1];

describe('her front gate centred: the approach on the axis, the bridge on it, nobody stuck', () => {
  for (const seed of SEEDS) {
    const L = buildJourney(seed);
    const leg2 = JOURNEY_PARTS.get(L)!.legs[0];
    const own = (id: string) => leg2.paths.find((p) => p.id === id && p.surface === 'earth')!;

    it(`seed ${seed}: the drawn approach runs on x ${AXIS} from the lead-in's end to her gate, with no kink (its tightest bend ≥ 3.4 m radius: the jog's R 3.5 — 10.5 m sideways in the 7 m before the torii)`, () => {
      expect(leg2.checks.court!.gate.x).toBeCloseTo(AXIS, 6);
      const top = own('spur-top').points;
      const app = own('court-approach').points;
      // (the two meet, on the axis)
      expect(Math.hypot(top[top.length - 1].x - app[0].x, top[top.length - 1].z - app[0].z)).toBeLessThan(1e-6);
      for (const q of app) expect(Math.abs(q.x - AXIS)).toBeLessThan(1e-6);
      expect(app[app.length - 1].z).toBeCloseTo(leg2.checks.court!.gate.z, 6);
      // the whole drawn line from the stair's top: no turn sharper than 12° between consecutive pieces
      // (from the spur stair's last tread: the stair runs along +z)
      const line = [{ x: top[0].x, y: top[0].y, z: top[0].z - 1 }, ...top, ...app.slice(1)];
      // its tightest bend: the radius of the circle through each three consecutive points (straight runs: infinite)
      let tight = Infinity;
      for (let k = 2; k < line.length; k++) {
        const [p, q, r] = [line[k - 2], line[k - 1], line[k]];
        const ab = Math.hypot(q.x - p.x, q.z - p.z);
        const bc = Math.hypot(r.x - q.x, r.z - q.z);
        const ca = Math.hypot(p.x - r.x, p.z - r.z);
        const area2 = Math.abs((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x));
        if (area2 > 1e-9) tight = Math.min(tight, (ab * bc * ca) / (2 * area2));
      }
      const open = (LEG2.court.gateX[1] - LEG2.court.gateX[0] - own('court-approach').width) / 2;
      console.log(`EMPRESS seed ${seed}: axis x ${AXIS}; lead-in ${top.length} points ending (${top[top.length - 1].x}, ${top[top.length - 1].z}); approach to (${app[app.length - 1].x}, ${app[app.length - 1].z}); tightest bend radius ${tight.toFixed(1)} m; the approach (${own('court-approach').width} m) clear of each gate post by ${open.toFixed(2)} m`);
      expect(tight).toBeGreaterThanOrEqual(3.4);
      expect(open).toBeGreaterThan(0.5);
    });

    it(`seed ${seed}: the approach's centre line keeps ≥ 0.9 m from every torii / gate post solid (the river torii's posts, her gatehouse's posts, the wall posts beside it) — it passes centred between them`, () => {
      const line = [...own('spur-top').points, ...own('court-approach').points.slice(1)];
      const posts = L.solids.filter((q) => /^(torii-post|gatehouse|wall-post)$/.test(q.tag ?? '') && q.box.max.x > -32 && q.box.min.x < -8 && q.box.max.z > 182 && q.box.min.z < 222);
      expect(posts.length).toBeGreaterThanOrEqual(4);
      const segD = (b: (typeof posts)[number]['box']) => {
        let m = Infinity;
        for (let k = 1; k < line.length; k++) {
          const p0 = line[k - 1];
          const p1 = line[k];
          const n = Math.max(1, Math.ceil(Math.hypot(p1.x - p0.x, p1.z - p0.z) / 0.1));
          for (let i = 0; i <= n; i++) {
            const x = p0.x + ((p1.x - p0.x) * i) / n;
            const z = p0.z + ((p1.z - p0.z) * i) / n;
            m = Math.min(m, Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z)));
          }
        }
        return m;
      };
      const ds = posts.map((q) => ({ q, d: segD(q.box) }));
      console.log(`EMPRESS seed ${seed}: the approach's centre line from each post: ${ds.map(({ q, d }) => `${q.id} ${q.tag} ${d.toFixed(2)} m`).join(', ')}`);
      for (const { d } of ds) expect(d).toBeGreaterThanOrEqual(0.9);
    });

    it(`seed ${seed}: the court bridge stands on the axis (x −22 … −18) over the river, dry bearing ≥ 1.5 m at both ends`, () => {
      const br = leg2.checks.bridges.find((b) => b.name === 'court-bridge')!.box;
      expect(br.min.x).toBeCloseTo(AXIS - 2, 6);
      expect(br.max.x).toBeCloseTo(AXIS + 2, 6);
      const ph = new PhysicsWorld(L);
      for (const x of [br.min.x + 0.05, AXIS, br.max.x - 0.05]) {
        const wet: number[] = [];
        for (let z = br.min.z - 6; z <= br.max.z + 6; z += 0.1) if (ph.waterAt(x, z)) wet.push(z);
        expect(wet.length).toBeGreaterThan(0);
        expect(wet[0] - br.min.z).toBeGreaterThanOrEqual(1.5);
        expect(br.max.z - wet[wet.length - 1]).toBeGreaterThanOrEqual(1.5);
      }
      // (the deck is one solid on the level, at the box)
      const deck = L.solids.filter((s) => s.tag === 'bridge' && Math.abs(s.box.min.x - br.min.x) < 1e-6 && Math.abs(s.box.max.z - br.max.z) < 1e-6);
      expect(deck.length).toBe(1);
      console.log(`EMPRESS seed ${seed}: court bridge #${deck[0].id} x ${br.min.x}…${br.max.x} z ${br.min.z}…${br.max.z} top ${br.max.y}`);
    });

    it(`seed ${seed}: a real body is never stuck along the bridge and both bank ends`, { timeout: 300000 }, () => {
      const br = leg2.checks.bridges.find((b) => b.name === 'court-bridge')!.box;
      const r = bodySurvey(L, { x0: br.min.x - 3, z0: br.min.z - 4, x1: br.max.x + 3, z1: br.max.z + 4 }, 0.5);
      console.log(`EMPRESS seed ${seed}: body survey over the bridge and its bank ends: ${r.drops} drops, ${r.stuck.length} stuck${r.stuck.length ? `: ${r.stuck.slice(0, 5).join('; ')}` : ''}`);
      expect(r.stuck).toEqual([]);
    });
  }
});
