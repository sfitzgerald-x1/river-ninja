// @ts-nocheck
// PROBE ONLY, never to be merged: spring's walk in two stages as Garrison has built it (599601a9): does the planner with two floors find the ways up, down and from stage to stage?   [gw]
import { it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { distXZ } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { GARDEN_PLAN as P } from '../../world/journey/palace/gardenPlan';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import * as hall from '../../world/journey/palace/hallIsFirst';
import { gentlePlanner, GRID } from './groundPath';
const f = (n) => n.toFixed(1), W = (q) => `(${f(q.x)}, ${f(q.y)}, ${f(q.z)})`;
it('garden', () => {
  TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true;
  if (hall.HALL_FIRST_ON) hall.HALL_FIRST_ON.on = true;
  const lv = buildJourney(1), ph = new PhysicsWorld(lv), T = P.tiers, H = T.hole;
  const at = (x, z, from) => ({ x, y: ph.groundHeight(x, z, from).y, z });
  const FLOOR = at(42, 872, 82).y, TOP = { mid: FLOOR + 3.6, high: FLOOR + 6.6 };
  const inHole = (x, z, m = 0) => x > H.x0 - m && x < H.x1 + m && z > H.z0 - m && z < H.z1 + m;
  const decks = T.decks.map(({ on, rect: r }, i) => {
    let x = (r.x0 + r.x1) / 2, z = (r.z0 + r.z1) / 2;
    if (inHole(x, z, 0.6)) [x, z] = [72.5, 876]; // (Garrison's place on the great cherry's platform)
    return { n: `${on} ${i + 1}`, on, r, q: at(x, z, TOP[on] + 0.4) };
  });
  console.log(`[gw] the lawn at y ${FLOOR.toFixed(2)}; decks ${decks.map((d) => `${d.n} ${W(d.q)}${Math.abs(d.q.y - TOP[d.on]) > 0.1 ? ' NOT ITS FLOOR' : ''}`).join(', ')}`);
  const lawn = [['west', 42, 872], ['plaza', 95, 880], ['lane', 58, 881.5], ['north', 66, 893], ['under the high stage', 60, 877]].map(([n, x, z]) => [n, at(x, z, FLOOR + 1.5)]);
  console.log(`[gw] on the ground: ${lawn.map(([n, q]) => `${n} ${W(q)}`).join(', ')}`);
  const PAIRS = [['1 lawn, great cherry', at(42, 872, FLOOR + 1.5), at(72.5, 876, TOP.high + 0.4)], ['2 plaza, north arm', at(95, 880, FLOOR + 1.5), at(68, 887, TOP.mid + 0.4)], ['3 south arm, high stage', at(68, 870, TOP.mid + 0.4), at(60, 877, TOP.high + 0.4)]];
  for (const [who, r, h, drop] of [['bandit', 0.35, 1.7, GRID.maxRise], ['bandit home', 0.35, 1.7, 1.5], ['knight', 0.5, 2.05, 0.45]]) for (const floors of [1, 2]) {
    const p = gentlePlanner(ph, r, h, drop, true, floors);
    const way = (a, b) => {
      const w = p.path(a, b, 1);
      if (!Array.isArray(w)) return null;
      let len = 0, y = a.y, jump = 0, o = a;
      for (const q of w) { len += distXZ(o, q); jump = Math.max(jump, Math.abs(q.y - y)); y = q.y; o = q; }
      return { len, jump };
    };
    const run = (name, list) => {
      const no = [], t0 = performance.now();
      let jump = 0;
      for (const [n, a, b] of list) { const w = way(a, b); if (w) jump = Math.max(jump, w.jump); else no.push(n); }
      console.log(`[gw] ${who}, ${floors} floor(s), ${name}: ${list.length - no.length} of ${list.length} ways, highest leg ${jump.toFixed(2)} m, ${(performance.now() - t0).toFixed(0)} ms${no.length ? `; NO: ${no.slice(0, 14).join(', ')}` : ''}`);
    };
    run('ground and decks', decks.flatMap((d) => lawn.flatMap(([n, l]) => [[`up ${n} > ${d.n}`, l, d.q], [`down ${d.n} > ${n}`, d.q, l]])));
    run('deck to deck', decks.flatMap((a) => decks.filter((b) => b !== a).map((b) => [`${a.n} > ${b.n}`, a.q, b.q])));
    for (const [n, a, b] of PAIRS) for (const [m, s, e] of [['there', a, b], ['back', b, a]]) {
      const w = way(s, e);
      console.log(`[gw]    ${who}, ${floors}: ${n}, ${m}: ${W(s)} to ${W(e)}: ${w ? `${w.len.toFixed(1)} m, highest leg ${w.jump.toFixed(2)}` : 'NO WAY'}`);
    }
    if (floors === 2) {
      const odd = [];
      let n = 0, t = 1e6;
      for (const d of decks) for (let i = Math.ceil((d.r.x0 + 0.9) / GRID.cell); i * GRID.cell < d.r.x1 - 0.9; i++) for (let j = Math.ceil((d.r.z0 + 0.9) / GRID.cell); j * GRID.cell < d.r.z1 - 0.9; j++) {
        if (inHole(i * GRID.cell, j * GRID.cell, 0.9)) continue;
        n++;
        p.look(i, j, t++, TOP[d.on]);
        const c = p.look(i, j, t++, TOP[d.on]);
        if (!c?.ok || Math.abs(c.y - TOP[d.on]) > 0.3) odd.push(`${d.n} (${f(i * GRID.cell)}, ${f(j * GRID.cell)}) ${c ? `${c.ok ? 'floor' : 'no floor'} ${f(c.y)}` : '-'}`);
      }
      console.log(`[gw] ${who}: ${n} places on the decks, the planner has not that floor at ${odd.length}: ${odd.slice(0, 14).join('; ')}`);
    }
  }
}, 0);
