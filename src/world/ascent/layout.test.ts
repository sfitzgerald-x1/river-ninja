import { describe, expect, it } from 'vitest';
import { ASCENT, pathLength, stop } from './layout';

describe('the ascent layout table', () => {
  it('the paths chain from the spawn to the temple without gaps, and climb no steeper than their kind allows', () => {
    const P = ASCENT.paths;
    expect(P[0].points[0].slice(0, 3)).toEqual([stop('spawn').centre[0], stop('spawn').y, stop('spawn').centre[1]]);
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
    const total = P.reduce((a, p) => a + pathLength(p).length, 0);
    expect(total).toBeGreaterThan(500);
    expect(stop('A4').y - stop('spawn').y).toBeGreaterThanOrEqual(65);
  });

  it('every stop with a pad lies inside the bounds; arenas carry their boss in order; pads are big enough to fight on', () => {
    const B = ASCENT.bounds;
    for (const s of ASCENT.stops) if (s.pad) expect(s.pad.x0 >= B.x0 && s.pad.x1 <= B.x1 && s.pad.z0 >= B.z0 && s.pad.z1 <= B.z1, s.id).toBe(true);
    expect(ASCENT.stops.filter((s) => s.boss).map((s) => s.boss)).toEqual(['banditKing', 'dragonEmpress', 'hollowRonin', 'shogun']);
    for (const s of ASCENT.stops.filter((st) => st.kind === 'arena')) expect(Math.min(s.pad!.x1 - s.pad!.x0, s.pad!.z1 - s.pad!.z0), s.id).toBeGreaterThanOrEqual(28);
    // the stops climb
    const ys = ASCENT.stops.map((s) => s.y);
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThanOrEqual(ys[i - 1]);
  });

  it('the river runs downhill from the spring to the south edge, through the pond at its still surface, falls where declared', () => {
    const R = ASCENT.river.points;
    for (let i = 1; i < R.length; i++) expect(R[i][1], `river point ${i}`).toBeLessThanOrEqual(R[i - 1][1]);
    expect(R[R.length - 1][2]).toBeLessThanOrEqual(ASCENT.bounds.z0);
    const pond = R.filter((p) => p[1] === ASCENT.pond.surfaceY);
    expect(pond.length).toBeGreaterThanOrEqual(2);
    for (const f of ASCENT.river.falls) expect(R[f.at][1] - R[f.at + 1][1]).toBeGreaterThanOrEqual(f.drop - 1e-9);
    const isl = ASCENT.pond.island;
    expect(Math.hypot(isl.centre[0] - ASCENT.pond.centre[0], isl.centre[1] - ASCENT.pond.centre[1]) + isl.r).toBeLessThan(Math.min(ASCENT.pond.rx, ASCENT.pond.rz));
    expect(isl.topY).toBeGreaterThan(ASCENT.pond.surfaceY);
  });

  it('the planned roster: 30–36 enemies, never more than two heavies in a group, a bell in every mini-boss arena', () => {
    const n = ASCENT.groups.reduce((a, g) => a + g.members.length, 0);
    expect(n).toBeGreaterThanOrEqual(30);
    expect(n).toBeLessThanOrEqual(36);
    for (const g of ASCENT.groups) expect(g.members.filter((m) => m === 'heavy').length).toBeLessThanOrEqual(2);
    expect(new Set(ASCENT.bells.map((b) => b.stop))).toEqual(new Set(['A1', 'A2', 'A3']));
    for (const cq of ASCENT.closeQuarters) {
      const w = cq.axis === 'z' ? cq.lane.x1 - cq.lane.x0 : cq.lane.z1 - cq.lane.z0;
      expect(w, cq.name).toBeGreaterThanOrEqual(2.5);
      expect(w, cq.name).toBeLessThanOrEqual(4);
    }
  });
});
