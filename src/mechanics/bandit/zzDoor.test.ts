// @ts-nocheck
// PROOF ONLY, never merged, for the Mechanics Lead: which enemies of the journey could be led to the Bandit King's door at (-37, -102), road side, with the seal shut?
//   [door] one line for every enemy within 120 m of the door on the plan: class, post, distance, and the way on foot for his body from his post to the door
//   SECOND ROUND: the seals' leaves are only put in by the game's gate controller; the first round left them out, so the door stood open. Now each way is asked twice,
//   open (control: the first round's answer) and SHUT. And from the court's floor under each archer of the fort, where one struck off her post lands.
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
    const leaves = level.forts.flatMap((f) => (f.seal ?? []).map((box, i) => ({ id: 900000 + f.id * 10 + i, box, material: 'stone', tag: 'seal', group: f.id })));
    const king = leaves.filter((q) => q.group === 1); say(`seed ${seed}: leaves of the King's gate: ${king.map((q) => `(${f(q.box.min.x)}, ${f(q.box.min.y)}, ${f(q.box.min.z)})..(${f(q.box.max.x)}, ${f(q.box.max.y)}, ${f(q.box.max.z)})`).join(' ')}`);
    expect(king.length).toBeGreaterThan(0);
    const starts = near.map(({ e, d }) => ({ name: `${e.id} ${e.boss ?? e.class ?? 'blade'}`, q: foot(e.pos.x, e.pos.y, e.pos.z), d }));
    for (const { e, d } of near) if ((e.class === 'archer') && e.fortId === 1) for (const [dx, dz] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) { const x = e.pos.x + dx, z = e.pos.z + dz, y = ph.terrainHeight(x, z); starts.push({ name: `${e.id} fallen to the ground`, q: { x, y, z }, d }); }
    const rows = new Map(starts.map((q) => [q, []]));
    for (const shut of [false, true]) {
      ph.setDynamicSolids(shut ? leaves : []);
      const P = new Map([1.5, 6].map((drop) => [drop, new GroundPlanner(ph, BODY_SIZE.ninja.radius, BODY_SIZE.ninja.height, drop)]));
      const ans = (a, b, drop) => { const r = P.get(drop).path(a, b, 1.2); return r === null ? 'NONE' : isPartial(r) ? 'partial' : `${r.length}`; };
      for (const q of starts) rows.get(q).push(`${shut ? 'SHUT' : 'open'}: ${[1.5, 6].map((drop) => `drop ${drop} ${at.map((g) => ans(q.q, g, drop)).join(' / ')}`).join(', ')}`);
    }
    for (const q of starts) say(`seed ${seed}: ${q.name} at (${f(q.q.x)}, ${f(q.q.y)}, ${f(q.q.z)}), ${f(q.d)} m | to z -102 / -100 / -104: ${rows.get(q).join(' | ')}`);
    expect(near.length).toBeGreaterThan(4);
  }
}, 3_600_000);
