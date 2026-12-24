// @ts-nocheck
// PROBE ONLY, never to be merged. (1) Spring's east door: shut, open, shut again, through setDynamicSolids, with the SAME planner all the time. (2) A round guard tower's stair before it is built: treads curved round a core,
// open below, 3 m wide, 3.5 m up over `run` m along its middle, a stage, and the next flight; every turn of it to the grid.   [dr]
import { it } from 'vitest';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import * as hall from '../../world/journey/palace/hallIsFirst';
import { gentlePlanner, GRID } from './groundPath';
import { flatLevel, solid } from './testkit';
const f = (n) => n.toFixed(2), BODIES = [['bandit', 0.35, 1.7, GRID.maxRise], ['bandit home', 0.35, 1.7, 1.5], ['knight', 0.5, 2.05, 0.45]];
it('the door', () => {
  TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true; if (hall.HALL_FIRST_ON) hall.HALL_FIRST_ON.on = true;
  const lv = buildJourney(1), leaves = lv.solids.filter((s) => s.tag === 'berserker-gate'); lv.solids = lv.solids.filter((s) => s.tag !== 'berserker-gate');
  console.log(`[dr] ${leaves.length} leaves: ${leaves.map((s) => `x ${f(s.box.min.x)}..${f(s.box.max.x)} z ${f(s.box.min.z)}..${f(s.box.max.z)}`).join(' | ')}`);
  const ph = new PhysicsWorld(lv), at = (x, z) => ({ x, y: ph.groundHeight(x, z, 81.2).y, z }), room = [[109.5, 880], [110.5, 878.5], [110.5, 881.5], [108.5, 879]].map((q) => at(...q)), out = [at(104, 880), at(95, 880), at(42, 872)], deck = { x: 72.5, y: ph.groundHeight(72.5, 876, 87).y, z: 876 };
  const P = BODIES.map(([who, r, h, d]) => [who, gentlePlanner(ph, r, h, d, true, 2)]);
  for (const [state, list] of [['shut', leaves], ['OPEN', []], ['shut again', leaves]]) {
    ph.setDynamicSolids(list);
    for (const [who, p] of P) { let n = 0, all = 0; for (const a of room) for (const b of [...out, deck]) { all += 2; if (Array.isArray(p.path(a, b, 1))) n++; if (Array.isArray(p.path(b, a, 1))) n++; } console.log(`[dr] door ${state}, ${who}: ${n} of ${all} ways between the room behind it and the garden, the high stage among them`); }
  }
}, 0);
it('the round stair', () => {
  const CORE = 4.5, OUT = 7.5, MID = 6, RISE = 3.5, N = 14, C = 0.25, STAGE = 0.5; // (N treads of 0.25 m; a stage of 0.5 rad between two flights)
  for (const run of [5.6, 6.3, 7]) {
    const turn = run / MID, sums = {}, misses = [];
    for (let q = 0; q < 12; q++) for (const [ox, oz] of [[0, 0], [0.4, 0.7], [0.75, 0.2]]) {
      const phi = (q * Math.PI) / 6 + 0.13, list = [], row = (z, x0, x1, top, low) => list.push(solid(box3(ox + x0, low, oz + z, ox + x1, top, oz + z + C), 'stone'));
      const topAt = (x, z) => { const r = Math.hypot(x, z); if (r < CORE) return 100; if (r > OUT) return null; let a = Math.atan2(z, x) - phi; a = ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); if (a < turn) return ((Math.floor((a / turn) * N) + 1) * RISE) / N; if (a < turn + STAGE) return RISE; if (a < 2 * turn + STAGE) return RISE + ((Math.floor(((a - turn - STAGE) / turn) * N) + 1) * RISE) / N; if (a < 2 * turn + 2 * STAGE) return 2 * RISE; return null; };
      for (let z = -OUT; z < OUT; z += C) { let from = null, was = null; for (let x = -OUT; x <= OUT + C; x += C) { const t = x > OUT ? null : topAt(x + C / 2, z + C / 2); if (t !== was) { if (was !== null) row(z, from, x, was === 100 ? 9 : was, was === 100 ? -1 : was - 0.35); from = x; was = t; } } }
      const ph = new PhysicsWorld(flatLevel(list)), on = (a, y, r = MID) => ({ x: ox + Math.cos(phi + a) * r, y, z: oz + Math.sin(phi + a) * r }), foot = on(-0.35, 0), s1 = on(turn + STAGE / 2, RISE), s2 = on(2 * turn + 1.5 * STAGE, 2 * RISE), under = on(1.6 * turn + STAGE, 0, 9);
      for (const [who, r, h, d] of BODIES) { const p = gentlePlanner(ph, r, h, d, true, 2), S = (sums[who] ??= { ways: 0, all: 0, leg: 0 }); for (const [n, a, b] of [['foot > stage 1', foot, s1], ['stage 1 > foot', s1, foot], ['stage 1 > stage 2', s1, s2], ['stage 2 > stage 1', s2, s1], ['lawn > stage 2', under, s2], ['stage 2 > lawn', s2, under]]) { S.all++; const w = p.path(a, b, 1); if (Array.isArray(w)) { S.ways++; let y = a.y; for (const v of w) { S.leg = Math.max(S.leg, Math.abs(v.y - y)); y = v.y; } } else misses.push(`${who} ${n}, turn ${q}, centre ${ox}/${oz}`); } }
    }
    console.log(`[dr] round stair, ${run} m along its middle (tread ${f(run / N)} in the middle, ${f((run / N) * (CORE / MID))} at the core, ${f((run / N) * (OUT / MID))} outside): ${Object.entries(sums).map(([w, S]) => `${w} ${S.ways} of ${S.all}, highest leg ${f(S.leg)}`).join(' | ')}${misses.length ? `; NO: ${misses.slice(0, 14).join('; ')}` : ''}`);
  }
}, 0);
