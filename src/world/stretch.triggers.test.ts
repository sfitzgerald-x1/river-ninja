// EVERY AMBUSH KEEPS ITS TRIGGER (Sol's review of #481 @ 7a2fec3f: the forest's F5 no longer sprang): a group's trigger is a
// place on the ROAD, shared by its members. The stretch moves it with its own ground, never with a member's post. On the
// stretched journey against the same build with the stretch off, for every ambush group:
//  - its trigger is main's, moved by the trigger's own block, and lies as far from the nearest path as on main;
//  - every member carries the same trigger;
//  - every member stands as far from the trigger as on main; one that a post-stretch job re-placed stands within that job's
//    own reach of it (`FOREST_LOOP`: the trigger's radius + `hideBeyond`);
//  - no group is missing, unless its job recorded the omission;
//  - IT SPRINGS: a real player walking its road from 25 m before the trigger to 20 m past it springs the group exactly once
//    (each walk on a copy of the level holding that group alone).
// A group whose trigger and members lie in different blocks is a SPLIT CASE, named in the printed line.
// Seeds 1 and 10 by default (Sol's two); JOURNEY_LONG=1: seeds 1–12.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { components } from '../game/registry';
import { createPlayer } from '../mechanics/player';
import { driveRoute } from '../poc/world/routeDriver';
import { buildJourney } from './ascent/journey';
import { FOREST_LOOP } from './journey/forestLoop';
import { longForm } from './journey/mode';
import { dzOf, JOURNEY_STRETCH, STRETCH_OF } from './stretch';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 10];
type Enemy = Level['spawns']['enemies'][number];

const groups = (L: Level) => {
  const out = new Map<number, Enemy[]>();
  // (not a waiting heavy: he stands at his post in plain sight and springs with no cue — contract `ambush`; palace/garrison.test.ts)
  for (const e of L.spawns.enemies) if (e.ambush?.at && e.class !== 'heavy') out.set(e.groupId, [...(out.get(e.groupId) ?? []), e]);
  return out;
};
const toPath = (L: Level, p: { x: number; z: number }) => {
  let d = Infinity;
  for (const r of L.paths ?? [])
    for (let i = 0; i + 1 < r.points.length; i++) {
      const a = r.points[i];
      const b = r.points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      d = Math.min(d, Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz));
    }
  return d;
};
/** the road through a trigger: its nearest path, a point a metre, from `back` m before it to `on` m past it */
const roadBy = (L: Level, at: { x: number; z: number }, back: number, on: number) => {
  let best: { d: number; i: number; pts: { x: number; z: number }[] } = { d: Infinity, i: 0, pts: [] };
  for (const r of L.paths ?? []) {
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i + 1 < r.points.length; i++) {
      const [a, b] = [r.points[i], r.points[i + 1]];
      const m = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z)));
      for (let n = 0; n < m; n++) pts.push({ x: a.x + ((b.x - a.x) * n) / m, z: a.z + ((b.z - a.z) * n) / m });
    }
    const end = r.points[r.points.length - 1];
    if (end) pts.push({ x: end.x, z: end.z });
    pts.forEach((p, i) => { const d = apart(p, at); if (d < best.d) best = { d, i, pts }; });
  }
  return best.pts.slice(Math.max(0, best.i - back), best.i + on + 1);
};
const walk = (L: Level, group: number, at: { x: number; z: number }) => {
  const lv = structuredClone(L);
  lv.spawns.enemies = lv.spawns.enemies.filter((e) => e.groupId === group);
  const sim = new Sim(lv);
  let springs = 0;
  sim.events.on('ambush', (e) => { if (e.groupId === group) springs++; });
  const route = roadBy(L, at, 25, 20);
  const p = createPlayer({ spawn: { x: route[0].x, y: sim.physics.groundHeight(route[0].x, route[0].z).y, z: route[0].z }, yaw: 0 });
  sim.add(p);
  components.spawnEnemies(sim, sim.level);
  for (let t = 0; t < 30; t++) sim.step(emptyInput(), FIXED_DT);
  const r = driveRoute(sim, p, route, { legTimeout: 20 });
  for (let t = 0; t < 120; t++) sim.step(emptyInput(), FIXED_DT);
  return { springs, from: apart(route[0], at), failure: r.failure };
};
const apart = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

describe('the stretch: every ambush keeps its trigger on its road and beside its members', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      JOURNEY_STRETCH.on = false;
      let a: Level;
      try {
        a = buildJourney(seed);
      } finally {
        JOURNEY_STRETCH.on = true;
      }
      const b = buildJourney(seed);
      const rec = STRETCH_OF.get(b)!;
      const placed = new Map((rec.replaced ?? []).filter((q) => q.kind === 'enemy').map((q) => [q.id, q]));
      const A = groups(a);
      const B = groups(b);
      const bad: string[] = [];
      let members = 0;
      let moved = 0;
      const split: number[] = [];
      const walks: string[] = [];
      for (const [g, was] of A) {
        const now = B.get(g);
        if (!now) {
          if (!was.every((e) => placed.get(e.id)?.removed)) bad.push(`group ${g}: gone, and no job says so`);
          continue;
        }
        const t0 = was[0].ambush!.at;
        const t1 = now[0].ambush!.at;
        const z = t0.z + dzOf(rec.cuts, t0.z);
        if (was.some((e) => dzOf(rec.cuts, e.pos.z) !== dzOf(rec.cuts, t0.z))) split.push(g);
        if (Math.abs(t1.x - t0.x) > 1e-6 || Math.abs(t1.z - z) > 1e-6) bad.push(`group ${g}: trigger at z ${t1.z.toFixed(3)}, its road's is ${z.toFixed(3)}`);
        const [d0, d1] = [toPath(a, t0), toPath(b, t1)];
        if (Math.abs(d1 - d0) > 0.01) bad.push(`group ${g}: trigger ${d1.toFixed(2)} m from the nearest path, on main ${d0.toFixed(2)}`);
        for (const e of now) {
          members++;
          if (apart(e.ambush!.at, t1) > 1e-6) bad.push(`group ${g} #${e.id}: a trigger of its own`);
          const old = was.find((q) => q.id === e.id);
          const d = apart(e.pos, t1);
          if (!old || placed.has(e.id)) {
            moved++;
            const reach = e.ambush!.radius + FOREST_LOOP.hideBeyond + 1e-6;
            if (d > reach) bad.push(`group ${g} #${e.id}: re-placed ${d.toFixed(1)} m from its trigger (≤ ${reach.toFixed(1)})`);
          } else if (Math.abs(d - apart(old.pos, t0)) > 1e-6) bad.push(`group ${g} #${e.id}: ${d.toFixed(1)} m from its trigger, on main ${apart(old.pos, t0).toFixed(1)}`);
        }
      }
      for (const [g, now] of B) {
        const w = walk(b, g, now[0].ambush!.at);
        walks.push(`${g}:${w.springs}`);
        if (w.springs !== 1) bad.push(`group ${g}: a walker on its road springs it ${w.springs} times (from ${w.from.toFixed(1)} m; walk ${w.failure ?? 'done'})`);
      }
      const leashes = b.spawns.enemies.filter((e) => e.ambush?.leash).length;
      console.log(`TRIGGERS seed ${seed}: ${A.size} ambush groups, ${members} members; split from their trigger: ${split.join(', ') || 'none'}; ${moved} member(s) re-placed; springs ${walks.join(' ')}; leash boxes ${leashes}, hunts ${b.hunts?.length ?? 0}; faults ${bad.length}`);
      expect(A.size, 'ambush groups tested').toBeGreaterThan(0);
      expect(bad).toEqual([]);
    }, 600_000);
});
