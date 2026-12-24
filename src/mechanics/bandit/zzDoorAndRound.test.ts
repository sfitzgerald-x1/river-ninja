// @ts-nocheck
// PROBE ONLY, never to be merged. (1) Spring's east door: shut, open, shut again, through setDynamicSolids, with the SAME planner all the time. (2) The round guard tower before it is built, solid down to the
// ground: three curved flights, two terraces, a landing onto the open top; eight turns of it to the grid, steeper and steeper; and once without its second flight.   [dr]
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
  // (Garrison, 24 Dec 07:54: the ring from 5.75 to 8.75, solid down to the ground; three flights of 14 steps, 3.5 m each over `deg` degrees; two terraces of 77 degrees; a landing onto the open top at 10.5)
  const CORE = 5.75, OUT = 8.75, MID = 7.25, RISE = 3.5, N = 14, C = 0.25, D = Math.PI / 180, TERRACE = 77 * D, LAND = 14 * D, TOP = 3 * RISE;
  const play = (deg, without = 0) => {
    const turn = deg * D, sums = {}, misses = [], from = [0, turn + TERRACE, 2 * (turn + TERRACE)], end = from[2] + turn;
    for (let q = 0; q < 8; q++) for (const [ox, oz] of [[1, 1], [0, 0], [0.4, 0.7]]) {
      const phi = (q * Math.PI) / 4 + 0.13, list = [];
      const topAt = (x, z) => {
        const r = Math.hypot(x, z); if (r < CORE) return TOP; if (r > OUT) return null;
        let a = Math.atan2(z, x) - phi; a = ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        for (let k = 0; k < 3; k++) { if (a >= from[k] && a < from[k] + turn) return without === k + 1 ? null : k * RISE + ((Math.floor(((a - from[k]) / turn) * N) + 1) * RISE) / N; if (k < 2 && a >= from[k] + turn && a < from[k + 1]) return (k + 1) * RISE; }
        return a < end + LAND ? TOP : null;
      };
      for (let z = -OUT; z < OUT; z += C) { let x0 = null, was = null; for (let x = -OUT; x <= OUT + C; x += C) { const t = x > OUT ? null : topAt(x + C / 2, z + C / 2); if (t !== was) { if (was !== null) list.push(solid(box3(ox + x0, -1, oz + z, ox + x, was, oz + z + C), 'stone')); x0 = x; was = t; } } }
      const ph = new PhysicsWorld(flatLevel(list)), on = (a, y, r = MID) => ({ x: ox + Math.cos(phi + a) * r, y, z: oz + Math.sin(phi + a) * r });
      const S = { foot: on(-0.2, 0), lawn: on(from[1] + 0.3, 0, 12), 'terrace 1': on(turn + TERRACE / 2, RISE), 'terrace 2': on(from[1] + turn + TERRACE / 2, 2 * RISE), landing: on(end + LAND / 2, TOP), 'open top': on(1, TOP, 2) }, names = Object.keys(S);
      for (const [who, r, h, d] of BODIES) for (const floors of [1, 2]) {
        const p = gentlePlanner(ph, r, h, d, true, floors), T = (sums[`${who}, ${floors} floor(s)`] ??= { ways: 0, all: 0, leg: 0, up: 0, most: 0 });
        for (const a of names) for (const b of names) if (a !== b) { T.all++; const w = p.path(S[a], S[b], 1); T.most = Math.max(T.most, p.lastExpanded); if (Array.isArray(w)) { T.ways++; if (a === 'lawn' && b === 'open top') T.up++; let y = S[a].y; for (const v of w) { T.leg = Math.max(T.leg, Math.abs(v.y - y)); y = v.y; } } else misses.push(`${who}, ${floors}: ${a} > ${b}, turn ${q}, centre ${ox}/${oz}`); }
      }
    }
    const len = (r) => f((turn * r) / N);
    console.log(`[dr] round stair${without ? ` WITHOUT FLIGHT ${without} (nobody may reach the top)` : ''}, ${deg} degrees a flight, ${f(turn * MID)} m along the middle, treads ${len(CORE)} inside, ${len(MID)} middle, ${len(OUT)} outside: ${Object.entries(sums).map(([w, T]) => `${w}: ${T.ways} of ${T.all}, lawn to the top ${T.up} of 24, highest leg ${f(T.leg)}, most places ${T.most}`).join(' | ')}${misses.length && !without ? `; NO (${misses.length}): ${misses.slice(0, 12).join('; ')}` : ''}`);
  };
  for (const deg of [54, 48, 42, 36, 30]) play(deg);
  play(54, 2);
}, 0);
