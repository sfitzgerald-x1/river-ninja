// @ts-nocheck
// PROBE ONLY, never to be merged: summer's tower as Garrison has built it (7809b705, round core, beams for posts): the ways between the ground, its three stages and its open top; the floors under its solid roofs; the roofs themselves, which are no goal and no start.   [tw]
import { it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { distXZ } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { GARDEN_PLAN as P } from '../../world/journey/palace/gardenPlan';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import * as hall from '../../world/journey/palace/hallIsFirst';
import { gentlePlanner, GRID } from './groundPath';
const f = (n) => n.toFixed(1), W = (q) => `(${f(q.x)}, ${q.y.toFixed(2)}, ${f(q.z)})`;
it('tower', () => {
  TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true;
  if (hall.HALL_FIRST_ON) hall.HALL_FIRST_ON.on = true;
  const ph = new PhysicsWorld(buildJourney(1)), T = P.tower, at = (x, z, from) => ({ x, y: ph.groundHeight(x, z, from).y, z });
  const F = at(95, 880, 82).y, H = [F + 3.5, F + 7, F + 10.5];
  const S = { 'foot of the stair': at(92, 851, F + 1.2), river: at(78, 856, F + 1.2), plaza: at(95, 880, F + 1.2), 'under flight 2': at(80, 845, F + 1.2), 'under flight 3': at(86, 839, F + 1.2), 'under stage 2': at(80, 839, F + 1.2), 'inside the east door': at(104, 880, F + 1.2), 'outside the east door': at(110, 880, F + 1.2), 'stage 1, under its roof': at(80, 851, H[0] + 0.4), 'stage 2, under its roof': at(80, 839, H[1] + 0.4), 'stage 3': at(92, 839, H[2] + 0.4), 'open top': at(87.5, 842.5, H[2] + 0.4), 'pavilion, under its roof': at(83.5, 847.5, H[2] + 0.4) };
  const roofs = T.roofs.map((r, i) => [`roof ${i + 1}`, at((r.rect.x0 + r.rect.x1) / 2, (r.rect.z0 + r.rect.z1) / 2, H[r.on] + 5)]), trunk = at(...T.trunk.at, F + 12);
  console.log(`[tw] the floor at y ${F.toFixed(2)}; ${Object.entries(S).map(([n, q]) => `${n} ${W(q)}`).join(', ')}; ${roofs.map(([n, q]) => `${n} ${W(q)}`).join(', ')}; trunk ${W(trunk)}`);
  for (const [who, r, h, drop] of [['bandit', 0.35, 1.7, GRID.maxRise], ['bandit home', 0.35, 1.7, 1.5], ['knight', 0.5, 2.05, 0.45]]) for (const floors of [1, 2]) {
    const p = gentlePlanner(ph, r, h, drop, true, floors);
    const way = (a, b) => {
      const w = p.path(a, b, 1);
      if (!Array.isArray(w)) return null;
      let len = 0, y = a.y, jump = 0, o = a;
      for (const q of w) { len += distXZ(o, q); jump = Math.max(jump, Math.abs(q.y - y)); y = q.y; o = q; }
      return { len, jump };
    };
    const no = [], N = Object.keys(S); let all = 0, jump = 0; const t0 = performance.now();
    for (const a of N) for (const b of N) if (a !== b) { all++; const w = way(S[a], S[b]); if (w) jump = Math.max(jump, w.jump); else no.push(`${a} > ${b}`); }
    console.log(`[tw] ${who}, ${floors} floor(s): ${all - no.length} of ${all} ways between the ground, the stages and the top, highest leg ${jump.toFixed(2)} m, ${(performance.now() - t0).toFixed(0)} ms${no.length ? `; NO: ${no.slice(0, 20).join(', ')}` : ''}`);
    for (const [a, b] of [['river', 'open top'], ['open top', 'river'], ['foot of the stair', 'stage 1, under its roof'], ['stage 2, under its roof', 'pavilion, under its roof']]) { const w = way(S[a], S[b]); console.log(`[tw]    ${who}, ${floors}: ${a} > ${b}: ${w ? `${w.len.toFixed(1)} m, highest leg ${w.jump.toFixed(2)}` : 'NO WAY'}`); }
    const on = roofs.flatMap(([n, q]) => N.flatMap((s) => { const out = []; for (const [m, a, b] of [[`${s} > ${n}`, S[s], q], [`${n} > ${s}`, q, S[s]]]) { const w = way(a, b); out.push([m, w, p.lastExpanded]); } return out; }));
    console.log(`[tw] ${who}, ${floors} floor(s): the roofs: ${on.filter(([, w]) => !w).length} of ${on.length} refused, most places searched for one refusal ${Math.max(0, ...on.filter(([, w]) => !w).map(([, , n]) => n))}${on.some(([, w]) => w) ? `; A WAY: ${on.filter(([, w]) => w).map(([m]) => m).slice(0, 14).join(', ')}` : ''}`);
    const t = [['open top > trunk', way(S['open top'], trunk)], ['trunk > open top', way(trunk, S['open top'])]]; console.log(`[tw]    ${who}, ${floors}: ${t.map(([n, w]) => `${n}: ${w ? 'way' : 'NO WAY'}`).join(', ')}`);
  }
}, 0);
