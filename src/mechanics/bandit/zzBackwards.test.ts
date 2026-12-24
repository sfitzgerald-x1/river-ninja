// @ts-nocheck
// PROOF ONLY, never to be merged: spring's walk as built, every way asked as the bandits ask it, from the player down to the one who walks: does a leg lead over a rail?   [bw]
import { expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { GARDEN_PLAN as P } from '../../world/journey/palace/gardenPlan';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import * as hall from '../../world/journey/palace/hallIsFirst';
import { gentlePlanner, GRID } from './groundPath';
const f = (n) => n.toFixed(1), W = (q) => `(${f(q.x)}, ${f(q.y)}, ${f(q.z)})`;
it('garden, asked backwards', () => {
  TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true;
  if (hall.HALL_FIRST_ON) hall.HALL_FIRST_ON.on = true;
  const lv = buildJourney(1), ph = new PhysicsWorld(lv), T = P.tiers, H = T.hole;
  const at = (x, z, from) => ({ x, y: ph.groundHeight(x, z, from).y, z });
  const FLOOR = at(42, 872, 82).y, TOP = { mid: FLOOR + 3.6, high: FLOOR + 6.6 };
  const inHole = (x, z, m) => x > H.x0 - m && x < H.x1 + m && z > H.z0 - m && z < H.z1 + m;
  const spots = [
    ...T.decks.map(({ on, rect: r }, i) => {
      let x = (r.x0 + r.x1) / 2, z = (r.z0 + r.z1) / 2;
      if (inHole(x, z, 0.6)) [x, z] = [72.5, 876];
      return { n: `${on} ${i + 1}`, deck: true, q: at(x, z, TOP[on] + 0.4) };
    }),
    ...[['west', 42, 872], ['plaza', 95, 880], ['lane', 58, 881.5], ['north', 66, 893], ['under the high stage', 60, 877]].map(([n, x, z]) => ({ n, deck: false, q: at(x, z, FLOOR + 1.5) })),
    { n: 'BY THE FAR STEPS', deck: true, q: at(79.5, 870.0, TOP.mid + 0.4) },
  ];
  const rails = lv.solids.filter((s) => s.tag === 'cherry-walk-rail');
  console.log(`[bw] ${rails.length} rails, shedding ${rails.filter((s) => s.slideTop).length}; ${spots.length} spots`);
  expect(rails.length).toBeGreaterThan(10);
  /** The legs, as they are WALKED, whose middle line runs over a rail that stands more than a step over the floor it is walked from, on that storey. */
  const over = (pts) => {
    const bad = [];
    for (let k = 1; k < pts.length; k++) {
      const p = pts[k - 1], q = pts[k];
      for (const { box: b } of rails) {
        if (b.max.y - p.y <= 0.4 || b.min.y > Math.max(p.y, q.y) + 1.6 || b.max.y < Math.min(p.y, q.y)) continue;
        let hit = false;
        for (let s = 0; s <= 100 && !hit; s++) {
          const x = p.x + ((q.x - p.x) * s) / 100, z = p.z + ((q.z - p.z) * s) / 100;
          hit = x > b.min.x + 0.02 && x < b.max.x - 0.02 && z > b.min.z + 0.02 && z < b.max.z - 0.02;
        }
        if (hit) { bad.push(`${W(p)} to ${W(q)}`); break; }
      }
    }
    return bad;
  };
  const pairs = spots.flatMap((a) => spots.filter((b) => b !== a && (a.deck || b.deck)).map((b) => [a, b])); // (a: he who walks, b: the player)
  const sums = {};
  for (const [name, drop, back, turned] of [['forwards', GRID.maxRise, false, false], ['turned, NOT saying so', GRID.maxRise, false, true], ['turned, saying so', GRID.maxRise, true, true]]) {
    const p = gentlePlanner(ph, 0.35, 1.7, drop, true, 2, back), no = [], legs = new Map();
    let faulty = 0, most = 0, sum = 0, t0 = performance.now();
    for (const [a, b] of pairs) {
      const w = turned ? p.path(b.q, a.q, 1) : p.path(a.q, b.q, 1);
      most = Math.max(most, p.lastExpanded); sum += p.lastExpanded;
      if (!Array.isArray(w)) { no.push(`${a.n} > ${b.n}`); continue; }
      const pts = turned ? [b.q, ...w].reverse() : [a.q, ...w];
      const bad = over(pts);
      if (bad.length) faulty++;
      for (const l of bad) legs.set(l, (legs.get(l) ?? 0) + 1);
    }
    sums[name] = { found: pairs.length - no.length, faulty };
    console.log(`[bw] ${name}: ${pairs.length - no.length} of ${pairs.length} ways, ${faulty} of them over a rail; expanded ${sum}, most ${most}; ${(performance.now() - t0).toFixed(0)} ms${no.length ? `; NO WAY: ${no.slice(0, 20).join(', ')}` : ''}`);
    for (const [l, n] of [...legs].sort((x, y) => y[1] - x[1]).slice(0, 12)) console.log(`[bw]    ${name}: ${n} x ${l}`);
  }
  expect(sums['turned, NOT saying so'].faulty, 'the control shows the fault').toBeGreaterThan(0);
  expect(sums['turned, saying so']).toEqual({ found: pairs.length, faulty: 0 });
}, 0);
