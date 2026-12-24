// @ts-nocheck
// PROOF ONLY, never to be merged: on the real journey a planner with ONE floor is the planner of 9cc323c7: the same places, the same routes, the same expansions, the same number of steps a budgeted
// search takes. (twoFloors.test.ts compares the new code with itself.)   [of] lines
import { expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import * as now from './groundPath';
import * as old from './zzGroundPathOld';
const SHAPES = [
  ['knight', (m, p) => m.gentlePlanner(p, 0.5, 2.05, 0.45, true)],
  ['bandit up', (m, p) => m.gentlePlanner(p, 0.35, 1.7, m.GRID.maxRise, true)],
  ['bandit home', (m, p) => m.gentlePlanner(p, 0.35, 1.7, 1.5)],
  ['king', (m, p) => new m.GroundPlanner(p, 0.8, 2.6, 1.6, 1.0)],
  ['king, second look', (m, p) => new m.GroundPlanner(p, 0.8, 2.6, 1.6, 1.0, undefined, true)],
];
it('one floor: as the old file, on the journey', () => {
  const lv = buildJourney(1), C = now.GRID.cell, rnd = (() => { let s = 12345; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648; })();
  const spawns = lv.spawns.enemies.map((e) => e.pos), wrong = [];
  for (const [name, make] of SHAPES) {
    const a = make(now, new PhysicsWorld(lv)), b = make(old, new PhysicsWorld(lv)); let cells = 0, ways = 0, found = 0, calls = 0, exp = 0;
    for (let n = 0; n < spawns.length; n += 6) { const ci = Math.round(spawns[n].x / C), cj = Math.round(spawns[n].z / C);
      for (let i = ci - 6; i <= ci + 6; i++) for (let j = cj - 6; j <= cj + 6; j++) { cells++; const x = JSON.stringify([a.cell(i, j), a.cell(i, j)]), y = JSON.stringify([b.cell(i, j), b.cell(i, j)]); if (x !== y) wrong.push(`${name} cell ${i}, ${j}: ${x} / ${y}`); } }
    for (let q = 0; q < 120; q++) { const s = spawns[Math.floor(rnd() * spawns.length)], at = (r) => { const X = s.x + (rnd() - 0.5) * r, Z = s.z + (rnd() - 0.5) * r; return { x: X, y: a.phys.groundHeight(X, Z, s.y + 3).y, z: Z }; }, from = at(16), to = at(50), dy = q % 3 ? 1 : 1.4;
      ways++; const r = a.path(from, to, dy), o = b.path(from, to, dy); if (JSON.stringify(r) !== JSON.stringify(o) || a.lastExpanded !== b.lastExpanded) wrong.push(`${name} way ${q}: ${a.lastExpanded} / ${b.lastExpanded}`); if (Array.isArray(r)) found++; exp += a.lastExpanded; }
    expect(a.stats(), name).toEqual(b.stats());
    const c = make(now, new PhysicsWorld(lv)), d = make(old, new PhysicsWorld(lv));
    for (let q = 0; q < 24; q++) { const s = spawns[Math.floor(rnd() * spawns.length)], from = { ...s }, to = { x: s.x + (rnd() - 0.5) * 40, y: s.y, z: s.z + (rnd() - 0.5) * 40 }; let r, o, k = 0; do { const t = 1000 * q + k++ / 60; r = c.path(from, to, 1, t); o = d.path(from, to, 1, t); if (JSON.stringify(r) !== JSON.stringify(o)) { wrong.push(`${name} in pieces ${q}, call ${k}`); break; } } while (r === now.PENDING && k < 3000); calls += k; }
    console.log(`[of] ${name}: ${cells} places, ${ways} ways (${found} found, ${exp} expansions), 24 searches in ${calls} steps; differing so far ${wrong.length}`);
  }
  expect(wrong.slice(0, 8)).toEqual([]);
}, 0);
