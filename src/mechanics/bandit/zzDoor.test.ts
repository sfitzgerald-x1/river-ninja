// @ts-nocheck
// PROOF ONLY, never merged, for the Mechanics Lead: which enemies of the journey could be led to the Bandit King's door at (-37, -102), road side, with the seal shut?
//   [door] one line for every enemy within 120 m of the door on the plan: class, post, distance, and the way on foot for his body from his post to the door
//   (GroundPlanner, no clock; NONE = proven none inside its window, no leap or fall deeper than `drop` counted), and the same way back as a control of the ground
import { expect, it } from 'vitest';
import { BODY_SIZE } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { GroundPlanner, isPartial } from './groundPath';
const say = (s) => console.log(`[door] ${s}`), f = (n) => n.toFixed(1);
it('door', () => {
  for (const seed of [1, 2, 3]) {
    const level = buildJourney(seed), ph = new PhysicsWorld(level), P = new Map(), foot = (x, y, z) => { const g = ph.groundHeight(x, z, y + 1); return { x, y: Number.isFinite(g.y) ? g.y : y, z }; };
    const at = [[-37, -102], [-37, -100], [-37, -104]].map(([x, z]) => { const t = ph.terrainHeight(x, z), g = ph.groundHeight(x, z, t + 0.5); return { x, y: Number.isFinite(g.y) ? Math.max(t, g.y) : t, z }; });
    say(`seed ${seed}: ${level.spawns.enemies.length} enemies; floor at the door ${at.map((q) => `(${q.x}, ${f(q.y)}, ${q.z}) room ${ph.isFree({ min: { x: q.x - 0.4, y: q.y + 0.45, z: q.z - 0.4 }, max: { x: q.x + 0.4, y: q.y + 1.8, z: q.z + 0.4 } })}`).join(' ')}`);
    const near = level.spawns.enemies.map((e) => ({ e, d: Math.hypot(e.pos.x - at[0].x, e.pos.z - at[0].z) })).filter((q) => q.d < 120).sort((a, b) => a.d - b.d);
    for (const drop of [1.5, 6]) if (!P.has(drop)) P.set(drop, new GroundPlanner(ph, BODY_SIZE.ninja.radius, BODY_SIZE.ninja.height, drop));
    const ans = (a, b, drop) => { const r = P.get(drop).path(a, b, 1.2); return r === null ? 'NONE' : isPartial(r) ? 'partial' : `${r.length} points`; };
    for (const { e, d } of near) { const q = foot(e.pos.x, e.pos.y, e.pos.z); say(`seed ${seed}: ${e.id} ${e.boss ?? e.class ?? 'blade'} group ${e.groupId}${e.fortId ? ` fort ${e.fortId}` : ''} at (${f(q.x)}, ${f(q.y)}, ${f(q.z)}), ${f(d)} m | to the door: drop 1.5 ${at.map((g) => ans(q, g, 1.5)).join(' / ')}, drop 6 ${ans(q, at[0], 6)} | back ${ans(at[0], q, 1.5)}`); }
    expect(near.length).toBeGreaterThan(4);
  }
}, 3_600_000);
