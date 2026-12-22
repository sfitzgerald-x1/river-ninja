// The sakura maze before the Bandit King (sakuraMaze.ts): switched off it changes nothing; switched on, what it plants keeps to
// its own rules. What needs its GROUND (the barrier's crests, the court, the sight lines, the camps' fights) is proved with
// `sakuraGround.ts` on.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildJourney } from '../ascent/journey';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON, sakuraTrail } from './sakuraMaze';

const d2 = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mid = (s: Level['solids'][number]) => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2] as const;

describe('the sakura maze', () => {
  const was = SAKURA_MAZE_ON.on;
  let off: Level, on: Level;
  beforeAll(() => {
    SAKURA_MAZE_ON.on = false; off = buildJourney(1);
    SAKURA_MAZE_ON.on = true; on = buildJourney(1);
  }, 600_000);
  afterAll(() => { SAKURA_MAZE_ON.on = was; });

  it('takes no id from anything already built', () => {
    const now = new Map(on.solids.map((s) => [s.id, s]));
    const gone = off.solids.filter((s) => !now.has(s.id));
    expect(gone.filter((s) => s.tag !== 'trunk')).toEqual([]);
    for (const s of off.solids) if (now.has(s.id)) expect(now.get(s.id)!.box).toEqual(s.box);
    const foes = new Map(on.spawns.enemies.map((e) => [e.id, e]));
    for (const e of off.spawns.enemies) expect(foes.get(e.id)).toEqual(e);
  });

  it('adds seven bandits in three groups, the keeper alone in the gate’s court', () => {
    const had = new Set(off.spawns.enemies.map((e) => e.id));
    const added = on.spawns.enemies.filter((e) => !had.has(e.id));
    expect(added.map((e) => [e.id, e.groupId])).toEqual([[2500, 340], [2501, 340], [2502, 340], [2503, 341], [2504, 341], [2505, 341], [2506, 342]]);
    const gate = on.barredGates!.find((g) => g.groups.includes(S.camps.keeper.group))!;
    const inside = on.spawns.enemies.filter((e) => e.pos.x >= gate.court.min.x && e.pos.x <= gate.court.max.x && e.pos.z >= gate.court.min.z && e.pos.z <= gate.court.max.z);
    expect(inside.map((e) => e.id)).toEqual([2506]);
    expect(gate.groups).toEqual([342]);
  });

  it('keeps every trunk off the trail, and big ones off the insides of its bends', () => {
    const trail = sakuraTrail();
    const had = new Set(off.solids.map((s) => s.id));
    const trunks = on.solids.filter((s) => s.tag === 'trunk' && !had.has(s.id));
    const canes = on.decor.filter((d) => d.kind === 'bamboo').length - off.decor.filter((d) => d.kind === 'bamboo').length;
    console.log(`SAKURA MAZE seed 1: ${trunks.length} cherries, canes ${canes}, decor ${off.decor.length} -> ${on.decor.length}`);
    expect(trunks.length).toBeGreaterThan(150);
    for (const t of trunks) {
      expect(t.climbable).toBe(false);
      const near = Math.min(...trail.map((p) => d2(p, mid(t))));
      expect(near - (t.box.max.x - t.box.min.x) / 2, `trunk ${t.id} at ${mid(t)}`).toBeGreaterThan(S.width / 2 - 0.35);
    }
  });

  it('lays its growth off the trail and clear of every fight and shrine, the trail through it end to end', () => {
    const [g] = on.growths!;
    expect(on.growths).toHaveLength(1);
    for (const id of g.trails) expect(on.paths!.filter((p) => p.id === id && p.points.length >= 2), id).toHaveLength(1);
    const clear = (x: number, z: number) => g.clearings!.some((c) => Math.hypot(c.pos.x - x, c.pos.z - z) <= c.radius);
    const inside = (x: number, z: number) => { let c = false; for (let i = 0, j = g.bounds.length - 1; i < g.bounds.length; j = i++) { const p = g.bounds[i], q = g.bounds[j]; if (p.z > z !== q.z > z && x < ((q.x - p.x) * (z - p.z)) / (q.z - p.z) + p.x) c = !c; } return c; };
    // (every enemy whose post is in its outline stands on clear ground, and so do both shrines)
    for (const e of on.spawns.enemies) if (inside(e.pos.x, e.pos.z)) expect(clear(e.pos.x, e.pos.z), `enemy ${e.id}`).toBe(true);
    for (const c of on.checkpoints) if (c.shrine && inside(c.pos.x, c.pos.z)) expect(clear(c.pos.x, c.pos.z), c.name).toBe(true);
    expect(off.growths).toBeUndefined();
  });

  it('shows the keeper and his gate clear of the player’s own back from the last bend', () => {
    const trail = sakuraTrail(), [post] = S.camps.keeper.men;
    for (let i = 3; i < trail.length - 3; i++) {
      const p = trail[i], away = d2(p, post.at);
      if (p[1] > -136 || away < 8 || away > 20) continue;
      const a = trail[i - 3], b = trail[i + 3], l = d2(a, b), u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      const eye = [p[0] - u[0] * S.camera.back, p[1] - u[1] * S.camera.back], q = [post.at[0] - eye[0], post.at[1] - eye[1]];
      const off = Math.abs(Math.atan2(u[0] * q[1] - u[1] * q[0], u[0] * q[0] + u[1] * q[1])) * (180 / Math.PI);
      expect(off, `from ${p}`).toBeGreaterThan(10);
    }
  });
});
