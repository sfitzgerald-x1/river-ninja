// @ts-nocheck
// PROBE ONLY, never to be merged: on the garden as it is built, does the planner with a second floor find the way onto spring's raised path and the ruined tower's floor, and down again?   [gw]
import { it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { distXZ } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import * as plan from '../../world/journey/palace/gardenPlan';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import * as hall from '../../world/journey/palace/hallIsFirst';
import { gentlePlanner, GRID } from './groundPath';
const f = (n) => n.toFixed(1), W = (q) => `(${f(q.x)}, ${f(q.y)}, ${f(q.z)})`;
it('garden', () => {
  TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true; if (hall.HALL_FIRST_ON) hall.HALL_FIRST_ON.on = true;
  const lv = buildJourney(1), ph = new PhysicsWorld(lv), P = Object.values(plan).find((v) => v?.walk?.decks);
  const at = (x, z, from) => ({ x, y: ph.groundHeight(x, z, from).y, z });
  const decks = P.walk.decks.map((r, i) => [`deck ${i + 1}`, at((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, 85.2)]); console.log(`[gw] decks ${decks.map(([n, q]) => `${n} ${W(q)} ground ${f(ph.terrainHeight(q.x, q.z))}`).join(', ')}`);
  const lawn = [['west', 45, 872], ['east', 88, 877], ['inside', 62, 881.5], ['north', 66, 893], ['under the deck', 69, 877]].map(([n, x, z]) => [n, at(x, z, 81.5)]);
  const bodies = [['bandit', 0.35, 1.7, GRID.maxRise], ['bandit home', 0.35, 1.7, 1.5], ['knight', 0.5, 2.05, 0.45]];
  for (const [who, r, h, drop] of bodies) for (const floors of [1, 2]) {
    const p = gentlePlanner(ph, r, h, drop, true, floors), way = (a, b) => { const w = p.path(a, b, 1); if (!Array.isArray(w)) return null; let len = 0, y = a.y, jump = 0, o = a; for (const q of w) { len += distXZ(o, q); jump = Math.max(jump, Math.abs(q.y - y)); y = q.y; o = q; } return { len, jump }; };
    const no = []; let ok = 0, all = 0, jump = 0; const t0 = performance.now();
    for (const [dn, d] of decks) for (const [ln, l] of lawn) for (const up of [true, false]) { all++; const w = up ? way(l, d) : way(d, l); if (w) { ok++; jump = Math.max(jump, w.jump); } else no.push(`${up ? 'up' : 'down'} ${ln} ${dn}`); }
    console.log(`[gw] ${who}, ${floors} floor(s): the raised path ${ok} of ${all} ways, highest leg ${jump.toFixed(2)} m, ${(performance.now() - t0).toFixed(0)} ms${no.length ? `; NO: ${no.slice(0, 16).join(', ')}` : ''}`);
    for (const [name, a, b] of [['garrison: lawn to path', [45, 872, 81.5], [69, 877, 85.2]], ['garrison: path to under its edge', [69, 877, 85.2], [62, 881.5, 81.5]], ['tower up', [57, 848, 81.5], [64, 846.5, 85.2]], ['tower down', [64, 846.5, 85.2], [57, 848, 81.5]]]) { const A = at(...a), Z = at(...b), w = way(A, Z); console.log(`[gw]    ${name}: ${W(A)} to ${W(Z)}: ${w ? `${w.len.toFixed(1)} m, highest leg ${w.jump.toFixed(2)}` : 'NO WAY'}`); }
    if (floors === 2) { const odd = []; for (const [i, r0] of P.walk.decks.entries()) for (let x = Math.ceil((r0.x0 + 0.6) / GRID.cell); x * GRID.cell < r0.x1 - 0.5; x++) for (let z = Math.ceil((r0.z0 + 0.6) / GRID.cell); z * GRID.cell < r0.z1 - 0.5; z++) { p.look(x, z, 1e6 + odd.length + x * 7 + z, 84.5); const c = p.look(x, z, 2e6 + x * 1000 + z, 84.5); if (!c?.ok || Math.abs(c.y - decks[i][1].y) > 0.3) odd.push(`deck ${i + 1} (${f(x * GRID.cell)}, ${f(z * GRID.cell)}) ${c ? `${c.ok ? 'floor' : 'no floor'} ${f(c.y)}` : '-'}`); } console.log(`[gw] ${who}: places on the path where the planner has not its floor: ${odd.length} ${odd.slice(0, 14).join('; ')}`); }
  }
}, 0);
