import { describe, expect, it } from 'vitest';
import { ASCENT, pathLength, SPAWN_GATE, stop } from './layout';

describe('the ascent layout table', () => {
  it('the paths chain from the spawn gate to the temple without gaps, and climb no steeper than their kind allows', () => {
    const P = ASCENT.paths;
    // the road starts at the closed gate's doors and passes through the spawn (on its straight first leg)
    const sp = stop('spawn');
    const onRoad = P[0].points.some((q, k) => k > 0 && (() => {
      const a = P[0].points[k - 1];
      const dx = q[0] - a[0];
      const dz = q[2] - a[2];
      const t = Math.max(0, Math.min(1, ((sp.centre[0] - a[0]) * dx + (sp.centre[1] - a[2]) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(a[0] + dx * t - sp.centre[0], a[2] + dz * t - sp.centre[1]) < 0.3;
    })());
    expect(onRoad).toBe(true);
    expect(P[0].points[0][2]).toBeLessThan(SPAWN_GATE.z1 + 1);
    for (let i = 1; i < P.length; i++) expect(P[i].points[0], `${P[i - 1].id} → ${P[i].id}`).toEqual(P[i - 1].points[P[i - 1].points.length - 1]);
    for (const p of P)
      for (let k = 1; k < p.points.length; k++) {
        const [ax, ay, az] = p.points[k - 1];
        const [bx, by, bz] = p.points[k];
        const deg = (Math.atan2(Math.abs(by - ay), Math.hypot(bx - ax, bz - az)) * 180) / Math.PI;
        // a walked path ≤ 20°, stairs ≤ 32°; the pond crossing's hops (island ↔ stones) are short steps
        if (p.id === 'pond-crossing') continue;
        expect(deg, `${p.id} leg ${k}`).toBeLessThanOrEqual(p.stairs ? 32 : 20.5);
      }
    // stone stairs: every climbing leg of a stair path is axis-aligned (treads are boxes) and ≤ 25° (rise 0.18, run ≥ 0.385)
    for (const p of P.filter((pp) => pp.stairs))
      for (let k = 1; k < p.points.length; k++) {
        const [ax, ay, az] = p.points[k - 1];
        const [bx, by, bz] = p.points[k];
        const len = Math.hypot(bx - ax, bz - az);
        if (Math.abs(by - ay) / len <= Math.tan((5 * Math.PI) / 180)) continue;
        expect(ax === bx || az === bz, `${p.id} leg ${k} is axis-aligned`).toBe(true);
        expect(Math.abs(by - ay) / len, `${p.id} leg ${k}`).toBeLessThanOrEqual(0.18 / 0.385);
      }
    const total = P.reduce((a, p) => a + pathLength(p).length, 0);
    expect(total).toBeGreaterThan(500);
    expect(stop('A4').y - Math.min(...ASCENT.stops.map((s) => s.y))).toBeGreaterThanOrEqual(65); // (from the valley floor: the spawn stands on a rise)
  });

  it('every stop with a pad lies inside the bounds; arenas carry their boss in order; pads are big enough to fight on', () => {
    const B = ASCENT.bounds;
    for (const s of ASCENT.stops) if (s.pad) expect(s.pad.x0 >= B.x0 && s.pad.x1 <= B.x1 && s.pad.z0 >= B.z0 && s.pad.z1 <= B.z1, s.id).toBe(true);
    expect(ASCENT.stops.filter((s) => s.boss).map((s) => s.boss)).toEqual(['banditKing', 'dragonEmpress', 'hollowRonin', 'shogun']);
    for (const s of ASCENT.stops.filter((st) => st.kind === 'arena')) expect(Math.min(s.pad!.x1 - s.pad!.x0, s.pad!.z1 - s.pad!.z0), s.id).toBeGreaterThanOrEqual(28);
    // the stops climb (after the spawn's rise just inside the gate: the overlook the first leg runs down from)
    const ys = ASCENT.stops.map((s) => s.y);
    for (let i = 2; i < ys.length; i++) expect(ys[i]).toBeGreaterThanOrEqual(ys[i - 1]);
  });

  it('the river runs downhill from the spring to the south edge, through the pond at its still surface, falls where declared', () => {
    const R = ASCENT.river.points;
    for (let i = 1; i < R.length; i++) expect(R[i][1], `river point ${i}`).toBeLessThanOrEqual(R[i - 1][1]);
    expect(R[R.length - 1][2]).toBeLessThanOrEqual(ASCENT.bounds.z0);
    const pond = R.filter((p) => p[1] === ASCENT.pond.surfaceY);
    expect(pond.length).toBeGreaterThanOrEqual(2);
    for (const f of ASCENT.river.falls) {
      expect(R[f.at][1] - R[f.at + 1][1]).toBeGreaterThanOrEqual(f.drop - 1e-9);
      // a near-vertical step: the next point lies ≈ 1.5 m downstream
      expect(Math.hypot(R[f.at + 1][0] - R[f.at][0], R[f.at + 1][2] - R[f.at][2])).toBeLessThanOrEqual(2);
    }
    // no other leg is steeper than a cascade (≤ 1 m per 4 m): the river never makes a walkable gorge past a fall
    for (let i = 0; i + 1 < R.length; i++) {
      if (ASCENT.river.falls.some((f) => f.at === i)) continue;
      expect((R[i][1] - R[i + 1][1]) / Math.hypot(R[i + 1][0] - R[i][0], R[i + 1][2] - R[i][2]), `river leg ${i}`).toBeLessThanOrEqual(0.25);
    }
    const isl = ASCENT.pond.island;
    expect(Math.hypot(isl.centre[0] - ASCENT.pond.centre[0], isl.centre[1] - ASCENT.pond.centre[1]) + isl.r).toBeLessThan(Math.min(ASCENT.pond.rx, ASCENT.pond.rz));
    expect(isl.topY).toBeGreaterThan(ASCENT.pond.surfaceY);
  });

  it('the planned roster: 30–46 enemies (cut 1A adds the grove scout, the road patrol and the two road ambushes), never more than two heavies in a group, a bell in every mini-boss arena', () => {
    const n = ASCENT.groups.reduce((a, g) => a + g.members.length, 0);
    expect(n).toBeGreaterThanOrEqual(30);
    expect(n).toBeLessThanOrEqual(46);
    for (const g of ASCENT.groups) expect(g.members.filter((m) => m === 'heavy').length).toBeLessThanOrEqual(2);
    expect(new Set(ASCENT.bells.map((b) => b.stop))).toEqual(new Set(['A1', 'A2', 'A3']));
    for (const cq of ASCENT.closeQuarters) {
      const w = cq.axis === 'z' ? cq.lane.x1 - cq.lane.x0 : cq.lane.z1 - cq.lane.z0;
      expect(w, cq.name).toBeGreaterThanOrEqual(2.5);
      expect(w, cq.name).toBeLessThanOrEqual(4);
    }
  });
});
